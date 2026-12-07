import type { Route } from "@playwright/test";

/** A stored task, as the REST API returns it. */
export interface TaskRow {
  id: string;
  user_id: string;
  number: number;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export type SeedTask = Pick<TaskRow, "title" | "status" | "position"> & Partial<TaskRow>;

interface Gate {
  released: Promise<void>;
  release: () => void;
}

/**
 * An in-memory stand-in for the `tasks` table behind PostgREST, for one test. It assigns `number`
 * like the database trigger, answers the reads and writes the app makes, and can be told to fail
 * or hold the next request.
 */
export class TasksBackend {
  rows: TaskRow[] = [];
  /** Every write, in the order it was applied: `PATCH <id> <json body>`, `POST <id>` or `DELETE <id>`. */
  writes: string[] = [];
  /** REST requests that arrived without a guest's token. Must stay empty. */
  unauthenticated: string[] = [];

  #failNextWrite: number | null = null;
  #failLoads: { status: number; times: number } | null = null;
  #holdNextWrite: Gate | null = null;
  #stallNextWrite = false;
  #holdNextLoad: Gate | null = null;

  /** Puts tasks in place before the page loads. */
  seed(tasks: SeedTask[], userId = "any"): void {
    for (const task of tasks) this.#insert({ user_id: userId, ...task });
  }

  /** The next insert or update is refused with this status, and changes nothing. */
  failNextWrite(status = 500): void {
    this.#failNextWrite = status;
  }

  /** The next `times` list reads are refused with this status. */
  failLoads(times: number, status = 500): void {
    this.#failLoads = { status, times };
  }

  /** The next write waits, unapplied and unanswered, until `release()` is called. */
  holdNextWrite(): { release: () => void } {
    this.#holdNextWrite = gate();
    return this.#holdNextWrite;
  }

  /** The next write is never applied and never answered, like a connection that stalls. */
  stallNextWrite(): void {
    this.#stallNextWrite = true;
  }

  /** The next list read waits, unanswered, until `release()` is called. */
  holdNextLoad(): { release: () => void } {
    this.#holdNextLoad = gate();
    return this.#holdNextLoad;
  }

  async handle(route: Route, url: URL): Promise<void> {
    const request = route.request();
    const userId = guestIdOf(request.headers().authorization);
    if (!userId) {
      this.unauthenticated.push(`${request.method()} ${url.pathname}${url.search}`);
      await route.fulfill({ status: 401, json: { code: "PGRST301", message: "raw server text" } });
      return;
    }
    const method = request.method();
    if (method === "GET") {
      await this.#read(route, url, userId);
      return;
    }
    if (method !== "POST" && method !== "PATCH" && method !== "DELETE") {
      await route.fulfill({ status: 405, json: { code: "", message: "raw server text" } });
      return;
    }

    if (this.#stallNextWrite) {
      this.#stallNextWrite = false;
      return;
    }
    const hold = this.#holdNextWrite;
    this.#holdNextWrite = null;
    if (hold) await hold.released;
    if (this.#failNextWrite !== null) {
      const status = this.#failNextWrite;
      this.#failNextWrite = null;
      await route.fulfill({ status, json: { code: "", message: "raw server text" } });
      return;
    }
    if (method === "POST") await this.#create(route, userId);
    else if (method === "DELETE") await this.#delete(route, url, userId);
    else await this.#update(route, url, userId);
  }

  async #read(route: Route, url: URL, userId: string) {
    const id = equals(url, "id");
    const hold = id === null ? this.#holdNextLoad : null;
    if (hold) {
      this.#holdNextLoad = null;
      await hold.released;
    }
    const failing = id === null ? this.#failLoads : null;
    if (failing && failing.times > 0) {
      failing.times -= 1;
      await route.fulfill({
        status: failing.status,
        json: { code: "", message: "raw server text" },
      });
      return;
    }
    const visible = this.rows
      .filter((row) => owns(row, userId) && (id === null || row.id === id))
      .sort((a, b) => a.position - b.position);
    await route.fulfill({ status: 200, json: visible });
  }

  async #create(route: Route, userId: string) {
    const body = route.request().postDataJSON() as Partial<TaskRow>;
    if (body.id && this.rows.some((row) => row.id === body.id)) {
      await route.fulfill({ status: 409, json: { code: "23505", message: "raw server text" } });
      return;
    }
    const row = this.#insert({ ...body, user_id: userId } as SeedTask);
    this.writes.push(`POST ${row.id}`);
    await route.fulfill({ status: 201, json: row });
  }

  async #update(route: Route, url: URL, userId: string) {
    const id = equals(url, "id");
    const body = route.request().postDataJSON() as Partial<TaskRow>;
    const row = this.rows.find((r) => r.id === id && owns(r, userId));
    if (row) {
      Object.assign(row, body, { updated_at: new Date().toISOString() });
      this.writes.push(`PATCH ${row.id} ${JSON.stringify(body)}`);
    }
    if (url.searchParams.has("select")) {
      await route.fulfill({ status: 200, json: row ? [{ id: row.id }] : [] });
    } else {
      await route.fulfill({ status: 204, body: "" });
    }
  }

  async #delete(route: Route, url: URL, userId: string) {
    const id = equals(url, "id");
    const row = this.rows.find((r) => r.id === id && owns(r, userId));
    if (row) {
      this.rows = this.rows.filter((r) => r !== row);
      this.writes.push(`DELETE ${row.id}`);
    }
    await route.fulfill({ status: 200, json: row ? [{ id: row.id }] : [] });
  }

  #insert(task: SeedTask): TaskRow {
    const now = new Date().toISOString();
    const row: TaskRow = {
      id: crypto.randomUUID(),
      user_id: "any",
      description: null,
      priority: "normal",
      due_date: null,
      created_at: now,
      updated_at: now,
      ...task,
      // Like the trigger: always the next number, whatever the client sent.
      number: Math.max(0, ...this.rows.map((r) => r.number)) + 1,
    };
    this.rows.push(row);
    return row;
  }
}

function gate(): Gate {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

/** Seeded rows belong to whichever guest signs in. */
function owns(row: TaskRow, userId: string): boolean {
  if (row.user_id === "any") row.user_id = userId;
  return row.user_id === userId;
}

function equals(url: URL, column: string): string | null {
  const value = url.searchParams.get(column);
  return value?.startsWith("eq.") ? value.slice(3) : null;
}

/** The `sub` of a guest's bearer token, or null for anything else (such as the publishable key). */
function guestIdOf(authorization: string | undefined): string | null {
  const token = authorization?.replace(/^Bearer /, "") ?? "";
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub?: unknown };
    return typeof claims.sub === "string" ? claims.sub : null;
  } catch {
    return null;
  }
}

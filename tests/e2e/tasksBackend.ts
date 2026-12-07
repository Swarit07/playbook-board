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

/** A team member or a label: the same columns. */
export interface NamedRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
}

/** A task's member or label, in either join table. */
export interface JoinRow {
  task_id: string;
  /** `member_id` or `label_id`. */
  ref_id: string;
  user_id: string;
}

/** The tables this fake answers for, under `/rest/v1/`. */
export const TABLES = ["tasks", "team_members", "labels", "task_assignees", "task_labels"] as const;
type Table = (typeof TABLES)[number];

const NAMED = { team_members: "members", labels: "labels" } as const;
const JOINS = {
  task_assignees: { rows: "assignees", ref: "member_id", refers: "team_members" },
  task_labels: { rows: "taskLabels", ref: "label_id", refers: "labels" },
} as const;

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
  /** The `team_members` table. */
  members: NamedRow[] = [];
  /** The `labels` table: names unique per guest, ignoring case. */
  labels: NamedRow[] = [];
  /** The `task_assignees` table. */
  assignees: JoinRow[] = [];
  /** The `task_labels` table. */
  taskLabels: JoinRow[] = [];
  /**
   * Every write, in the order it was applied: `PATCH <id> <json body>`, `POST <id>`,
   * `POST <n> rows` for a multi-row insert, or `DELETE <id>`.
   */
  writes: string[] = [];
  /** REST requests that arrived without a guest's token. Must stay empty. */
  unauthenticated: string[] = [];

  #failNextWrite: number | null = null;
  #failLoads: { status: number; times: number } | null = null;
  #failPeopleLoads: { status: number; times: number } | null = null;
  #holdNextWrite: Gate | null = null;
  #stallNextWrite = false;
  #holdNextLoad: Gate | null = null;

  /** Puts tasks in place before the page loads. */
  seed(tasks: SeedTask[], userId = "any"): void {
    for (const task of tasks) this.#insert({ user_id: userId, ...task });
  }

  /** Puts team members in place before the page loads, oldest first. Returns their ids. */
  seedMembers(names: string[], userId = "any"): string[] {
    return names.map((name) => this.#named(this.members, name, userId));
  }

  /** Puts labels in place before the page loads, oldest first. Returns their ids. */
  seedLabels(names: string[], userId = "any"): string[] {
    return names.map((name) => this.#named(this.labels, name, userId));
  }

  /** The next `times` reads of the team, labels or their links are refused with this status. */
  failPeopleLoads(times: number, status = 500): void {
    this.#failPeopleLoads = { status, times };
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
    const table = url.pathname.replace("/rest/v1/", "") as Table;
    if (method === "GET") {
      if (table === "tasks") await this.#read(route, url, userId);
      else await this.#readPeople(route, url, userId, table);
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
    if (table === "team_members" || table === "labels") {
      await this.#writeNamed(route, url, userId, table, method);
      return;
    }
    if (table === "task_assignees" || table === "task_labels") {
      await this.#writeJoin(route, url, userId, table, method);
      return;
    }
    if (method === "POST") await this.#create(route, url, userId);
    else if (method === "DELETE") await this.#delete(route, url, userId);
    else await this.#update(route, url, userId);
  }

  async #readPeople(route: Route, url: URL, userId: string, table: Table) {
    const failing = this.#failPeopleLoads;
    if (failing && failing.times > 0) {
      failing.times -= 1;
      await route.fulfill({
        status: failing.status,
        json: { code: "", message: "raw server text" },
      });
      return;
    }
    if (table === "team_members" || table === "labels") {
      const id = equals(url, "id");
      const rows = this[NAMED[table]]
        .filter((row) => ownsRow(row, userId) && (id === null || row.id === id))
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      await route.fulfill({ status: 200, json: rows });
      return;
    }
    const join = JOINS[table as keyof typeof JOINS];
    const rows = this[join.rows]
      .filter((row) => ownsRow(row, userId))
      .map((row) => ({ task_id: row.task_id, [join.ref]: row.ref_id }));
    await route.fulfill({ status: 200, json: rows });
  }

  /** Inserts, renames and recolors, and deletes members or labels, like PostgREST. */
  async #writeNamed(
    route: Route,
    url: URL,
    userId: string,
    table: "team_members" | "labels",
    method: string,
  ) {
    const list = this[NAMED[table]];
    const mine = list.filter((row) => ownsRow(row, userId));
    const taken = (name: string, except?: string) =>
      table === "labels" &&
      mine.some((row) => row.id !== except && row.name.toLowerCase() === name.toLowerCase());
    const unique = async () => {
      await route.fulfill({ status: 409, json: { code: "23505", message: "raw server text" } });
    };
    if (method === "POST") {
      const body = route.request().postDataJSON() as Partial<NamedRow>;
      if (list.some((row) => row.id === body.id) || taken(body.name ?? "")) {
        await unique();
        return;
      }
      const row: NamedRow = {
        id: body.id ?? crypto.randomUUID(),
        name: body.name ?? "",
        color: body.color ?? "blue",
        user_id: userId,
        created_at: new Date().toISOString(),
      };
      list.push(row);
      this.writes.push(`POST ${table} ${row.id}`);
      await route.fulfill({ status: 201, json: [{ id: row.id }] });
      return;
    }
    const id = equals(url, "id");
    const row = mine.find((r) => r.id === id);
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as Partial<NamedRow>;
      if (row && body.name !== undefined && taken(body.name, row.id)) {
        await unique();
        return;
      }
      if (row) {
        if (body.name !== undefined) row.name = body.name;
        if (body.color !== undefined) row.color = body.color;
        this.writes.push(`PATCH ${table} ${row.id}`);
      }
      await route.fulfill({ status: 200, json: row ? [{ id: row.id }] : [] });
      return;
    }
    if (row) {
      list.splice(list.indexOf(row), 1);
      // The database's cascade: the row leaves every task.
      for (const join of Object.values(JOINS)) {
        if (join.refers === table) {
          this[join.rows] = this[join.rows].filter((r) => r.ref_id !== row.id);
        }
      }
      this.writes.push(`DELETE ${table} ${row.id}`);
    }
    await route.fulfill({ status: 200, json: row ? [{ id: row.id }] : [] });
  }

  /** Adds (skipping duplicates, checking foreign keys) and removes a task's members or labels. */
  async #writeJoin(
    route: Route,
    url: URL,
    userId: string,
    table: "task_assignees" | "task_labels",
    method: string,
  ) {
    const join = JOINS[table];
    if (method === "DELETE") {
      const taskId = equals(url, "task_id");
      const refs = oneOf(url, join.ref) ?? new Set<string>();
      const before = this[join.rows].length;
      this[join.rows] = this[join.rows].filter(
        (row) => !(ownsRow(row, userId) && row.task_id === taskId && refs.has(row.ref_id)),
      );
      this.writes.push(`DELETE ${table} ${String(before - this[join.rows].length)} rows`);
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    const body = route.request().postDataJSON() as Partial<Record<string, string>>[];
    const wanted = body.map((item) => ({
      task_id: item.task_id ?? "",
      ref_id: item[join.ref] ?? "",
    }));
    const refs = this[NAMED[join.refers]];
    const missing = wanted.some(
      (item) =>
        !this.rows.some((task) => task.id === item.task_id && owns(task, userId)) ||
        !refs.some((ref) => ref.id === item.ref_id && ownsRow(ref, userId)),
    );
    if (missing) {
      // One statement: a foreign key refusal adds none of the rows.
      await route.fulfill({ status: 409, json: { code: "23503", message: "raw server text" } });
      return;
    }
    let added = 0;
    for (const item of wanted) {
      const there = this[join.rows].some(
        (row) => row.task_id === item.task_id && row.ref_id === item.ref_id,
      );
      if (!there) {
        this[join.rows].push({ ...item, user_id: userId });
        added += 1;
      }
    }
    this.writes.push(`POST ${table} ${String(added)} rows`);
    await route.fulfill({ status: 201, body: "" });
  }

  #named(list: NamedRow[], name: string, userId: string): string {
    const row: NamedRow = {
      id: crypto.randomUUID(),
      name,
      color: "blue",
      user_id: userId,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, list.length)).toISOString(),
    };
    list.push(row);
    return row.id;
  }

  async #read(route: Route, url: URL, userId: string) {
    const id = equals(url, "id");
    const except = noneOf(url, "id");
    if (except) {
      const limit = Number(url.searchParams.get("limit") ?? Infinity);
      const others = this.rows.filter((row) => !except.has(row.id) && owns(row, userId));
      await route.fulfill({
        status: 200,
        json: others.slice(0, limit).map((row) => pick(row, url)),
      });
      return;
    }
    const among = oneOf(url, "id");
    if (among) {
      const found = this.rows.filter((row) => among.has(row.id) && owns(row, userId));
      await route.fulfill({ status: 200, json: found.map((row) => pick(row, url)) });
      return;
    }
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

  async #create(route: Route, url: URL, userId: string) {
    const body = route.request().postDataJSON() as Partial<TaskRow> | Partial<TaskRow>[];
    if (Array.isArray(body)) {
      await this.#createMany(route, url, userId, body);
      return;
    }
    if (body.id && this.rows.some((row) => row.id === body.id)) {
      await route.fulfill({ status: 409, json: { code: "23505", message: "raw server text" } });
      return;
    }
    const row = this.#insert({ ...body, user_id: userId } as SeedTask);
    this.writes.push(`POST ${row.id}`);
    await route.fulfill({ status: 201, json: row });
  }

  /** One statement, like PostgREST: a duplicate id refuses every row. */
  async #createMany(route: Route, url: URL, userId: string, body: Partial<TaskRow>[]) {
    if (body.some((task) => this.rows.some((row) => row.id === task.id))) {
      await route.fulfill({ status: 409, json: { code: "23505", message: "raw server text" } });
      return;
    }
    const rows = body.map((task) => this.#insert({ ...task, user_id: userId } as SeedTask));
    this.writes.push(`POST ${String(rows.length)} rows`);
    await route.fulfill({ status: 201, json: rows.map((row) => pick(row, url)) });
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
      // The database's cascade: the task's links go with it.
      this.assignees = this.assignees.filter((r) => r.task_id !== row.id);
      this.taskLabels = this.taskLabels.filter((r) => r.task_id !== row.id);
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

/** Seeded people rows belong to whichever guest signs in, like seeded tasks. */
function ownsRow(row: { user_id: string }, userId: string): boolean {
  if (row.user_id === "any") row.user_id = userId;
  return row.user_id === userId;
}

/** The ids of an `id=in.(a,b)` filter, or null when there is none. */
function oneOf(url: URL, column: string): Set<string> | null {
  const value = url.searchParams.get(column);
  const list = value?.match(/^in\.\((.*)\)$/)?.[1];
  return list === undefined ? null : new Set(list.split(",").map((id) => id.replace(/"/g, "")));
}

/** The ids of an `id=not.in.(a,b)` filter, or null when there is none. */
function noneOf(url: URL, column: string): Set<string> | null {
  const value = url.searchParams.get(column);
  const list = value?.match(/^not\.in\.\((.*)\)$/)?.[1];
  return list === undefined ? null : new Set(list.split(",").map((id) => id.replace(/"/g, "")));
}

/** The row cut to the `select=` columns, or whole when none are asked for. */
function pick(row: TaskRow, url: URL): Partial<TaskRow> {
  const select = url.searchParams.get("select");
  if (!select || select === "*") return row;
  const columns = select.split(",").map((column) => column.trim()) as (keyof TaskRow)[];
  return Object.fromEntries(columns.map((column) => [column, row[column]]));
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

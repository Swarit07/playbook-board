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

/** A subtask, as the REST API returns it. */
export interface SubtaskRow {
  id: string;
  task_id: string;
  user_id: string;
  title: string;
  is_done: boolean;
  position: number;
  created_at: string;
}

/** A comment, as the REST API returns it. */
export interface CommentRow {
  id: string;
  task_id: string;
  user_id: string;
  body: string;
  created_at: string;
}

/** A row of a task's history, written only by the fake's copies of the database's triggers. */
export interface ActivityRow {
  id: number;
  task_id: string;
  user_id: string;
  kind: string;
  detail: Record<string, unknown>;
  created_at: string;
}

/** The tables this fake answers for, under `/rest/v1/`. */
export const TABLES = [
  "tasks",
  "team_members",
  "labels",
  "task_assignees",
  "task_labels",
  "subtasks",
  "comments",
  "task_activity",
] as const;
type Table = (typeof TABLES)[number];

/** The tables a drawer's sections read, each in pages ordered by id. */
const TIMELINE = { subtasks: "subtasks", comments: "comments", task_activity: "activity" } as const;
type TimelineTable = keyof typeof TIMELINE;
const isTimeline = (table: Table): table is TimelineTable => table in TIMELINE;

/** The database's length checks, on the trimmed text, in code points. */
const TEXT_CHECK = { subtasks: ["title", 200], comments: ["body", 4000] } as const;

/** Since 0002: a new or changed description is at most this many code points, untrimmed. */
const DESCRIPTION_CAP = 4000;

/** Since 0002: the only columns a guest may send to subtasks and comments. */
const GRANTED = {
  subtasks: {
    POST: ["id", "task_id", "title", "position"],
    PATCH: ["title", "is_done", "position"],
  },
  comments: { POST: ["id", "task_id", "body"], PATCH: [] },
} as const;

const describedTooLong = (before: string | null | undefined, after: unknown) =>
  typeof after === "string" && after !== before && Array.from(after).length > DESCRIPTION_CAP;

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
  /** The `subtasks` table. */
  subtasks: SubtaskRow[] = [];
  /** The `comments` table. */
  comments: CommentRow[] = [];
  /** The `task_activity` table, written only as the database's triggers write it. */
  activity: ActivityRow[] = [];
  /**
   * The most rows one read returns, like PostgREST's max rows; the board's lists and the drawer's
   * sections page past it. Set it low to make a small board take several pages.
   */
  maxRows = 1000;
  /**
   * Every write, in the order it was applied: `PATCH <id> <json body>`, `POST <id>`,
   * `POST <n> rows` for a multi-row insert, or `DELETE <id>`.
   */
  writes: string[] = [];
  /** Subtask and comment writes refused by the column grants. Must stay empty. */
  refusedColumns: string[] = [];
  /** REST requests that arrived without a guest's token. Must stay empty. */
  unauthenticated: string[] = [];
  /**
   * Which schema the fake behaves like. "0002" (the default): subtask and comment column grants,
   * the description cap, subtask renames and named removals when a member or label is deleted
   * are in the history. "0001": none of that, as before the second migration.
   */
  schema: "0001" | "0002" = "0002";

  #failWrites: { status: number; times: number; after: number } | null = null;
  #failLoads: { status: number; times: number } | null = null;
  #failPeopleLoads: { status: number; times: number } | null = null;
  #holdNextWrite: Gate | null = null;
  #stallNextWrite = false;
  #holdNextLoad: Gate | null = null;
  #failTimelineLoads = new Map<TimelineTable, { status: number; times: number }>();
  #nextActivityId = 1;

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

  /** Puts subtasks on a task before the page loads, in this order. Returns their ids. */
  seedSubtasks(taskId: string, items: { title: string; done?: boolean }[]): string[] {
    const task = this.rows.find((row) => row.id === taskId);
    return items.map(({ title, done = false }, index) => {
      const row: SubtaskRow = {
        id: crypto.randomUUID(),
        task_id: taskId,
        user_id: task?.user_id ?? "any",
        title,
        is_done: done,
        position: (index + 1) * 1000,
        created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      };
      this.subtasks.push(row);
      return row.id;
    });
  }

  /** Puts comments on a task before the page loads, oldest first. */
  seedComments(taskId: string, bodies: string[]): void {
    const task = this.rows.find((row) => row.id === taskId);
    bodies.forEach((body, index) => {
      this.comments.push({
        id: crypto.randomUUID(),
        task_id: taskId,
        user_id: task?.user_id ?? "any",
        body,
        created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      });
    });
  }

  /** The kinds of a task's history, oldest first. */
  activityOf(taskId: string): string[] {
    return this.activity.filter((row) => row.task_id === taskId).map((row) => row.kind);
  }

  /** The next `times` reads of a drawer section's table are refused with this status. */
  failTimelineLoads(table: TimelineTable, times: number, status = 500): void {
    this.#failTimelineLoads.set(table, { status, times });
  }

  /** The next `times` reads of the team, labels or their links are refused with this status. */
  failPeopleLoads(times: number, status = 500): void {
    this.#failPeopleLoads = { status, times };
  }

  /**
   * The next `times` inserts or updates are refused with this status, and change nothing, once
   * the `after` writes before them have gone through.
   */
  failNextWrite(status = 500, times = 1, after = 0): void {
    this.#failWrites = { status, times, after };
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
      else if (isTimeline(table)) await this.#readTimeline(route, url, userId, table);
      else await this.#readPeople(route, url, userId, table);
      return;
    }
    if (table === "task_activity") {
      // The client has select only: no insert, update or delete.
      await route.fulfill({ status: 403, json: { code: "42501", message: "raw server text" } });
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
    const failing = this.#failWrites;
    if (failing && failing.after > 0) failing.after -= 1;
    else if (failing && failing.times > 0) {
      failing.times -= 1;
      await route.fulfill({
        status: failing.status,
        json: { code: "", message: "raw server text" },
      });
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
    if (table === "subtasks" || table === "comments") {
      await this.#writeTimeline(route, url, userId, table, method);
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
      const rows = this[NAMED[table]].filter(
        (row) => ownsRow(row, userId) && (id === null || row.id === id),
      );
      if (id !== null) await route.fulfill({ status: 200, json: rows });
      else await page(route, url, rows, (row) => [row.id], this.maxRows);
      return;
    }
    const join = JOINS[table as keyof typeof JOINS];
    const rows = this[join.rows]
      .filter((row) => ownsRow(row, userId))
      .map((row) => ({ task_id: row.task_id, [join.ref]: row.ref_id }));
    await page(route, url, rows, (row) => [row.task_id, row[join.ref]], this.maxRows);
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
      const links = Object.entries(JOINS)
        .filter(([, join]) => join.refers === table)
        .map(([joinTable, join]) => ({
          joinTable: joinTable as keyof typeof JOINS,
          join,
          gone: this[join.rows].filter((r) => r.ref_id === row.id),
        }));
      // Since 0002 a BEFORE DELETE trigger records the removal from each task, by name, while
      // the row still exists.
      if (this.schema === "0002") {
        for (const { joinTable, gone } of links) {
          for (const link of gone) this.#logJoin(joinTable, "removed", link);
        }
      }
      list.splice(list.indexOf(row), 1);
      // The database's cascade: the row leaves every task. Each link's trigger runs after the
      // row itself is gone: before 0002 its history names no one; since, it records nothing.
      for (const { joinTable, join, gone } of links) {
        this[join.rows] = this[join.rows].filter((r) => r.ref_id !== row.id);
        if (this.schema === "0001") {
          for (const link of gone) this.#logJoin(joinTable, "removed", link);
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
      const gone = this[join.rows].filter(
        (row) => ownsRow(row, userId) && row.task_id === taskId && refs.has(row.ref_id),
      );
      this[join.rows] = this[join.rows].filter((row) => !gone.includes(row));
      for (const row of gone) this.#logJoin(table, "removed", row);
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
        const row = { ...item, user_id: userId };
        this[join.rows].push(row);
        this.#logJoin(table, "added", row);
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
    if (id !== null) {
      const found = this.rows.filter((row) => owns(row, userId) && row.id === id);
      await route.fulfill({ status: 200, json: found });
      return;
    }
    const visible = this.rows.filter((row) => owns(row, userId));
    await page(route, url, visible, (row) => [row.id], this.maxRows);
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
    if (this.schema === "0002" && describedTooLong(null, body.description)) {
      await route.fulfill({ status: 400, json: { code: "23514", message: "raw server text" } });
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
    if (this.schema === "0002" && body.some((task) => describedTooLong(null, task.description))) {
      await route.fulfill({ status: 400, json: { code: "23514", message: "raw server text" } });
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
    if (row && this.schema === "0002" && describedTooLong(row.description, body.description)) {
      await route.fulfill({ status: 400, json: { code: "23514", message: "raw server text" } });
      return;
    }
    if (row) {
      const before = { ...row };
      Object.assign(row, body, { updated_at: new Date().toISOString() });
      this.#logTaskChange(before, row);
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
      // No history is written for them: there is no task left to attach it to.
      this.assignees = this.assignees.filter((r) => r.task_id !== row.id);
      this.taskLabels = this.taskLabels.filter((r) => r.task_id !== row.id);
      this.subtasks = this.subtasks.filter((r) => r.task_id !== row.id);
      this.comments = this.comments.filter((r) => r.task_id !== row.id);
      this.activity = this.activity.filter((r) => r.task_id !== row.id);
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
    this.#log(row.id, row.user_id, "created");
    return row;
  }

  /** Reads a drawer section's rows like readAll asks: by task or not, after an id, in id order. */
  async #readTimeline(route: Route, url: URL, userId: string, table: TimelineTable) {
    const failing = this.#failTimelineLoads.get(table);
    if (failing && failing.times > 0) {
      failing.times -= 1;
      await route.fulfill({
        status: failing.status,
        json: { code: "", message: "raw server text" },
      });
      return;
    }
    const list: { id: string | number; task_id: string; user_id: string }[] = this[TIMELINE[table]];
    const id = equals(url, "id");
    const taskId = equals(url, "task_id");
    const after = url.searchParams.get("id")?.match(/^gt\.(.*)$/)?.[1] ?? null;
    const numeric = table === "task_activity";
    const matching = list
      .filter((row) => ownsRow(row, userId) && this.rows.some((task) => task.id === row.task_id))
      .filter(
        (row) =>
          (id === null || String(row.id) === id) && (taskId === null || row.task_id === taskId),
      )
      .sort((a, b) =>
        numeric ? Number(a.id) - Number(b.id) : String(a.id).localeCompare(String(b.id)),
      );
    const rest = matching.filter(
      (row) =>
        after === null || (numeric ? Number(row.id) > Number(after) : String(row.id) > after),
    );
    const limit = Math.min(Number(url.searchParams.get("limit") ?? Infinity), this.maxRows);
    const page = rest.slice(0, limit);
    const headers: Partial<Record<string, string>> = route.request().headers();
    const counted = /count=exact/.test(headers.prefer ?? "");
    const range = page.length === 0 ? "*" : `0-${String(page.length - 1)}`;
    await route.fulfill({
      status: 200,
      headers: {
        "content-range": `${range}/${counted ? String(matching.length) : "*"}`,
        "access-control-expose-headers": "Content-Range",
      },
      json: page.map((row) => pickColumns(row, url)),
    });
  }

  /** Adds, changes and removes subtasks and adds comments, with the database's checks and triggers. */
  async #writeTimeline(
    route: Route,
    url: URL,
    userId: string,
    table: "subtasks" | "comments",
    method: string,
  ) {
    const refuse = async (status: number, code: string) => {
      await route.fulfill({ status, json: { code, message: "raw server text" } });
    };
    const returning = url.searchParams.has("select");
    if (this.schema === "0002") {
      // Column grants: a column the guest may not send, or any comment update or delete, is a
      // permission error before anything else is checked.
      const allowed: readonly string[] =
        method === "POST" || method === "PATCH" ? GRANTED[table][method] : [];
      const sent =
        method === "POST" || method === "PATCH"
          ? Object.keys(route.request().postDataJSON() as Record<string, unknown>)
          : [];
      const refused =
        (table === "comments" && method !== "POST") || sent.some((key) => !allowed.includes(key));
      if (refused) {
        this.refusedColumns.push(`${method} ${table} ${sent.join(",")}`);
        await refuse(403, "42501");
        return;
      }
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const [column, max] = TEXT_CHECK[table];
      const text = typeof body[column] === "string" ? body[column] : "";
      const id = typeof body.id === "string" ? body.id : crypto.randomUUID();
      const taskId = typeof body.task_id === "string" ? body.task_id : "";
      if (this.subtasks.some((r) => r.id === id) || this.comments.some((r) => r.id === id)) {
        await refuse(409, "23505");
        return;
      }
      if (!this.rows.some((task) => task.id === taskId && owns(task, userId))) {
        await refuse(409, "23503");
        return;
      }
      const length = Array.from(text.trim()).length;
      if (length < 1 || length > max) {
        await refuse(400, "23514");
        return;
      }
      const created_at = new Date().toISOString();
      if (table === "subtasks") {
        const row: SubtaskRow = {
          id,
          task_id: taskId,
          user_id: userId,
          title: text,
          is_done: body.is_done === true,
          position: typeof body.position === "number" ? body.position : 0,
          created_at,
        };
        this.subtasks.push(row);
        this.#log(taskId, userId, "subtask_added", { title: row.title });
      } else {
        this.comments.push({ id, task_id: taskId, user_id: userId, body: text, created_at });
      }
      this.writes.push(`POST ${table} ${id}`);
      await route.fulfill(returning ? { status: 201, json: [{ id }] } : { status: 201, body: "" });
      return;
    }
    if (table !== "subtasks") {
      // The app never edits or deletes a comment.
      await refuse(405, "");
      return;
    }
    const id = equals(url, "id");
    const taskId = equals(url, "task_id");
    const row = this.subtasks.find(
      (r) => r.id === id && (taskId === null || r.task_id === taskId) && ownsRow(r, userId),
    );
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as Partial<SubtaskRow>;
      if (row && body.title !== undefined) {
        const length = Array.from(body.title.trim()).length;
        if (length < 1 || length > TEXT_CHECK.subtasks[1]) {
          await refuse(400, "23514");
          return;
        }
      }
      if (row) {
        const { title: oldTitle, is_done: wasDone } = row;
        Object.assign(row, body);
        if (this.schema === "0002" && row.title !== oldTitle) {
          this.#log(row.task_id, row.user_id, "subtask_renamed", { from: oldTitle, to: row.title });
        }
        if (row.is_done !== wasDone) {
          this.#log(
            row.task_id,
            row.user_id,
            row.is_done ? "subtask_checked" : "subtask_unchecked",
            {
              title: row.title,
            },
          );
        }
        this.writes.push(`PATCH subtasks ${row.id} ${JSON.stringify(body)}`);
      }
      await route.fulfill(
        returning ? { status: 200, json: row ? [{ id: row.id }] : [] } : { status: 204, body: "" },
      );
      return;
    }
    if (row) {
      this.subtasks = this.subtasks.filter((r) => r !== row);
      // The task is there, so the removal is in its history.
      if (this.rows.some((task) => task.id === row.task_id)) {
        this.#log(row.task_id, row.user_id, "subtask_removed", { title: row.title });
      }
      this.writes.push(`DELETE subtasks ${row.id}`);
    }
    await route.fulfill(
      returning ? { status: 200, json: row ? [{ id: row.id }] : [] } : { status: 204, body: "" },
    );
  }

  /** The task trigger: a row for each of these fields that changed; position alone writes none. */
  #logTaskChange(before: TaskRow, after: TaskRow) {
    const changed = (field: keyof TaskRow) => before[field] !== after[field];
    const fromTo = (field: keyof TaskRow) => ({ from: before[field], to: after[field] });
    if (changed("status")) this.#log(after.id, after.user_id, "status_changed", fromTo("status"));
    if (changed("title")) this.#log(after.id, after.user_id, "title_changed", fromTo("title"));
    if (changed("description")) this.#log(after.id, after.user_id, "description_changed");
    if (changed("priority")) {
      this.#log(after.id, after.user_id, "priority_changed", fromTo("priority"));
    }
    if (changed("due_date")) {
      this.#log(after.id, after.user_id, "due_date_changed", fromTo("due_date"));
    }
  }

  /** The assignee and label triggers: the name as it is now, and nothing once the task is gone. */
  #logJoin(table: keyof typeof JOINS, change: "added" | "removed", row: JoinRow) {
    if (!this.rows.some((task) => task.id === row.task_id)) return;
    const join = JOINS[table];
    const name = this[NAMED[join.refers]].find((ref) => ref.id === row.ref_id)?.name ?? null;
    const kind = table === "task_assignees" ? "assignee" : "label";
    this.#log(row.task_id, row.user_id, `${kind}_${change}`, { [join.ref]: row.ref_id, name });
  }

  #log(taskId: string, userId: string, kind: string, detail: Record<string, unknown> = {}) {
    this.activity.push({
      id: this.#nextActivityId++,
      task_id: taskId,
      user_id: userId,
      kind,
      detail,
      created_at: new Date().toISOString(),
    });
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

/** Any row cut to the `select=` columns, or whole when none are asked for. */
function pickColumns(row: object, url: URL): Record<string, unknown> {
  const select = url.searchParams.get("select");
  const record = row as Record<string, unknown>;
  if (!select || select === "*") return record;
  const columns = select.split(",").map((column) => column.trim());
  return Object.fromEntries(columns.map((column) => [column, record[column]]));
}

/** Compares two keys column by column, by code unit, as Postgres orders uuids. */
function compareKeys(a: readonly string[], b: readonly string[]): number {
  for (const [i, value] of a.entries()) {
    const other = b[i] ?? "";
    if (value !== other) return value < other ? -1 : 1;
  }
  return 0;
}

/**
 * The key a page starts after, as readAll sends it: `id=gt.X`, or a join's
 * `or=(task_id.gt.T,and(task_id.eq.T,<ref>.gt.R))`. Null on the first page.
 */
function afterKey(url: URL): string[] | null {
  const id = url.searchParams.get("id")?.match(/^gt\.(.*)$/)?.[1];
  if (id !== undefined) return [id];
  const or = url.searchParams.get("or");
  if (or === null) return null;
  const keyset = /^\(task_id\.gt\.([^,()]+),and\(task_id\.eq\.([^,()]+),\w+\.gt\.([^,()]+)\)\)$/;
  const found = keyset.exec(or);
  if (!found?.[1] || found[1] !== found[2] || !found[3]) {
    throw new Error("The fake backend reads only the keyset `or` filter");
  }
  return [found[1], found[3]];
}

/** Compares two column values: numbers by value, anything else by code unit, as Postgres does. */
function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const text = (value: unknown) =>
    typeof value === "string" || typeof value === "boolean" || typeof value === "number"
      ? String(value)
      : "";
  const [x, y] = [text(a), text(b)];
  return x === y ? 0 : x < y ? -1 : 1;
}

/** The request's `order`, column by column, each ascending unless it says `.desc`. */
function orderOf(url: URL): { column: string; descending: boolean }[] {
  const order = url.searchParams.get("order");
  if (!order) return [];
  return order.split(",").map((part) => {
    const [column = "", direction] = part.split(".");
    return { column, descending: direction === "desc" };
  });
}

/**
 * Answers one page of a list read as PostgREST would: the guest's `rows` after the key in the
 * URL, in the order the request asks for, at most `limit` and `maxRows` of them, with the total
 * when the request asks for an exact count. Rows the order leaves tied come in the order they
 * were stored, as Postgres may return ties in any order: a read that does not order by its whole
 * key can then miss rows or see one twice, here as there.
 */
async function page<R extends object>(
  route: Route,
  url: URL,
  rows: R[],
  keyOf: (row: R) => string[],
  maxRows: number,
): Promise<void> {
  const order = orderOf(url);
  const value = (row: R, column: string) => (row as Record<string, unknown>)[column];
  const byOrder = (a: R, b: R) => {
    for (const { column, descending } of order) {
      const compared = compareValues(value(a, column), value(b, column));
      if (compared !== 0) return descending ? -compared : compared;
    }
    return 0;
  };
  const sorted = [...rows].sort(
    order.length > 0 ? byOrder : (a, b) => compareKeys(keyOf(a), keyOf(b)),
  );
  const after = afterKey(url);
  const rest = after === null ? sorted : sorted.filter((row) => compareKeys(keyOf(row), after) > 0);
  const limit = Math.min(Number(url.searchParams.get("limit") ?? Infinity), maxRows);
  const shown = rest.slice(0, limit);
  const headers: Partial<Record<string, string>> = route.request().headers();
  const counted = /count=exact/.test(headers.prefer ?? "");
  const range = shown.length === 0 ? "*" : `0-${String(shown.length - 1)}`;
  await route.fulfill({
    status: 200,
    headers: {
      "content-range": `${range}/${counted ? String(sorted.length) : "*"}`,
      "access-control-expose-headers": "Content-Range",
    },
    json: shown.map((row) => pickColumns(row, url)),
  });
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

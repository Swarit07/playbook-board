/**
 * A chainable stand-in for the Supabase client over an in-memory database with the same rules
 * as 0001_initial_schema.sql for the tables these tests touch: primary keys, the unique label
 * name ignoring case, the length checks on subtask titles and comment bodies, the foreign keys
 * and the cascades, and the trigger that writes a subtask's activity. One guest only, so Row
 * Level Security is not modelled. Reads honour `order` (one column or several), `gt`, the
 * composite keyset `or` the join reads send, `limit` and `count`, and return at most
 * `state.maxRows` rows, as the API's max-rows setting does. No network.
 *
 * Every request is recorded in `calls`. `intercept` may answer a request itself (a failure, or a
 * held promise) before the database sees it; returning undefined lets the database answer.
 */

export type Result = {
  data: unknown;
  error: { code: string; message: string } | null;
  status: number;
  count?: number | null;
};

export interface Call {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  columns?: string;
  returning?: string;
  values?: unknown;
  options?: { onConflict?: string; ignoreDuplicates?: boolean };
  filters: { column: string; op: "eq" | "in" | "notIn" | "gt" | "or"; value: unknown }[];
  /** The first sort column. */
  order?: { column: string; ascending: boolean };
  /** Every sort column, in order. */
  orders: { column: string; ascending: boolean }[];
  limit?: number;
  count?: string;
  /** Asked for one row, as an object, with `single()`. */
  single?: boolean;
  signal?: AbortSignal;
}

export const RAW = "raw database text that must never be shown";

export const ok = (data: unknown, status = 200): Result => ({ data, error: null, status });
export const failure = (status: number, code = ""): Result => ({
  data: null,
  error: { code, message: RAW },
  status,
});

type Row = Record<string, string>;

export interface SubtaskRecord {
  id: string;
  task_id: string;
  title: string;
  is_done: boolean;
  position: number;
  user_id?: string;
  created_at?: string;
}

export interface CommentRecord {
  id: string;
  task_id: string;
  body: string;
  user_id?: string;
  created_at?: string;
}

export interface ActivityRecord {
  id: number;
  task_id: string;
  kind: string;
  detail: Record<string, unknown>;
  user_id?: string;
  created_at?: string;
}

export interface Db {
  tasks: Row[];
  team_members: Row[];
  labels: Row[];
  task_assignees: Row[];
  task_labels: Row[];
  subtasks: SubtaskRecord[];
  comments: CommentRecord[];
  task_activity: ActivityRecord[];
}

type Loose = Record<string, unknown>;

const REF: Record<string, [string, keyof Db]> = {
  task_assignees: ["member_id", "team_members"],
  task_labels: ["label_id", "labels"],
};

/** Each table's check on a text column: the column and its length, trimmed, as char_length. */
const CHECKS: Record<string, [string, number]> = {
  subtasks: ["title", 200],
  comments: ["body", 4000],
};

/** Tables whose rows belong to a task through a foreign key that cascades. */
const CHILDREN = ["task_assignees", "task_labels", "subtasks", "comments", "task_activity"];

const DEFAULTS: Record<string, Loose> = {
  subtasks: { is_done: false, position: 0 },
};

const emptyDb = (): Db => ({
  tasks: [],
  team_members: [],
  labels: [],
  task_assignees: [],
  task_labels: [],
  subtasks: [],
  comments: [],
  task_activity: [],
});

/** The API's default max rows per request. */
export const MAX_ROWS = 1000;

export function createFakeServer() {
  const db: Db = emptyDb();
  const tables = db as unknown as Record<string, Loose[]>;
  const calls: Call[] = [];
  const state: {
    /** Answers a request itself, or lets the database answer it (undefined, now or later). */
    intercept: (call: Call) => Result | Promise<Result | undefined> | undefined;
    maxRows: number;
  } = {
    intercept: () => undefined,
    maxRows: MAX_ROWS,
  };
  let activityId = 1;

  /** Numbers by value, anything else by code unit, as Postgres orders uuids and ISO times. */
  const compare = (a: unknown, b: unknown) => {
    if (typeof a === "number" && typeof b === "number") return a - b;
    const [x, y] = [String(a), String(b)];
    return x < y ? -1 : x > y ? 1 : 0;
  };

  /** The only `or` the app sends: after a join row's key, `a.gt.X,and(a.eq.X,b.gt.Y)`. */
  const KEYSET = /^(\w+)\.gt\.([^,()]+),and\((\w+)\.eq\.([^,()]+),(\w+)\.gt\.([^,()]+)\)$/;

  const afterKey = (row: Loose, filter: unknown) => {
    const found = KEYSET.exec(String(filter));
    if (!found) throw new Error("The fake server reads only the keyset `or` filter");
    const [, first, value, same, equal, second, next] = found;
    if (first !== same || value !== equal || !first || !second) {
      throw new Error("The keyset `or` filter must name its first column twice, with one value");
    }
    return (
      compare(row[first], value) > 0 || (row[first] === value && compare(row[second], next) > 0)
    );
  };

  const matches = (row: Loose, call: Call) =>
    call.filters.every(({ column, op, value }) => {
      if (op === "eq") return row[column] === value;
      if (op === "gt") return compare(row[column], value) > 0;
      if (op === "or") return afterKey(row, value);
      if (op === "notIn") return !(value as unknown[]).includes(row[column]);
      return (value as unknown[]).includes(row[column]);
    });

  const project = (rows: Loose[], columns?: string) =>
    columns
      ? rows.map((row) =>
          Object.fromEntries(columns.split(",").map((c) => [c.trim(), row[c.trim()]])),
        )
      : rows;

  const taskExists = (id: unknown) => db.tasks.some((task) => task.id === id);

  /** What log_subtask_change writes. */
  function log(taskId: unknown, kind: string, title: unknown) {
    db.task_activity.push({
      id: activityId++,
      task_id: String(taskId),
      user_id: "guest-1",
      kind,
      detail: { title },
      created_at: "2026-12-07T10:00:00Z",
    });
  }

  function cascade(table: string, id: string) {
    if (table === "team_members") {
      db.task_assignees = db.task_assignees.filter((r) => r.member_id !== id);
    }
    if (table === "labels") db.task_labels = db.task_labels.filter((r) => r.label_id !== id);
    if (table === "tasks") {
      for (const child of CHILDREN) {
        tables[child] = (tables[child] ?? []).filter((r) => r.task_id !== id);
      }
    }
  }

  /** The table's length check, as a Postgres check violation. */
  function violatesCheck(table: string, values: Loose): boolean {
    const check = CHECKS[table];
    if (!check) return false;
    const [column, max] = check;
    if (!(column in values)) return false;
    const length = Array.from(String(values[column]).trim()).length;
    return length < 1 || length > max;
  }

  /** The database's answer, applying the change. */
  function execute(call: Call): Result {
    const table = tables[call.table] ?? [];
    switch (call.op) {
      case "select": {
        const found = table.filter((row) => matches(row, call));
        found.sort((a, b) => {
          for (const { column, ascending } of call.orders) {
            const order = compare(a[column], b[column]) * (ascending ? 1 : -1);
            if (order !== 0) return order;
          }
          return 0;
        });
        const rows = found.slice(0, Math.min(call.limit ?? Infinity, state.maxRows));
        return { ...ok(project(rows, call.columns)), count: call.count ? found.length : null };
      }
      case "insert": {
        const row: Loose = {
          user_id: "guest-1",
          created_at: "2026-12-07T10:00:00Z",
          ...DEFAULTS[call.table],
          ...(call.values as Loose),
        };
        if (violatesCheck(call.table, row)) return failure(400, "23514");
        if (table.some((r) => r.id === row.id)) return failure(409, "23505");
        if (
          call.table === "labels" &&
          table.some((r) => String(r.name).toLowerCase() === String(row.name).toLowerCase())
        ) {
          return failure(409, "23505");
        }
        if (CHECKS[call.table] && !taskExists(row.task_id)) return failure(409, "23503");
        table.push(row);
        if (call.table === "subtasks") log(row.task_id, "subtask_added", row.title);
        return ok(project([row], call.returning), 201);
      }
      case "update": {
        const values = call.values as Loose;
        const hit = table.filter((row) => matches(row, call));
        if (violatesCheck(call.table, values)) return failure(400, "23514");
        if (
          call.table === "labels" &&
          typeof values.name === "string" &&
          table.some(
            (r) =>
              !hit.includes(r) &&
              String(r.name).toLowerCase() === String(values.name).toLowerCase(),
          )
        ) {
          return failure(409, "23505");
        }
        for (const row of hit) {
          const wasDone = row.is_done;
          Object.assign(row, values);
          if (call.table === "subtasks" && row.is_done !== wasDone) {
            log(row.task_id, row.is_done ? "subtask_checked" : "subtask_unchecked", row.title);
          }
        }
        return call.returning ? ok(project(hit, call.returning)) : ok(null, 204);
      }
      case "delete": {
        const hit = table.filter((row) => matches(row, call));
        tables[call.table] = table.filter((row) => !hit.includes(row));
        for (const row of hit) {
          if (typeof row.id === "string") cascade(call.table, row.id);
          if (call.table === "subtasks" && taskExists(row.task_id)) {
            log(row.task_id, "subtask_removed", row.title);
          }
        }
        return call.returning ? ok(project(hit, call.returning)) : ok(null, 204);
      }
      case "upsert": {
        const [refColumn, refTable] = REF[call.table] ?? ["", "tasks"];
        const rows = call.values as Loose[];
        for (const row of rows) {
          const refOk = (tables[refTable] ?? []).some((r) => r.id === row[refColumn]);
          if (!taskExists(row.task_id) || !refOk) return failure(409, "23503");
        }
        for (const row of rows) {
          const exists = table.some(
            (r) => r.task_id === row.task_id && r[refColumn] === row[refColumn],
          );
          if (!exists) table.push({ user_id: "guest-1", ...row });
        }
        return ok(null, 201);
      }
    }
  }

  function send(call: Call): Promise<Result> {
    calls.push(call);
    const aborted = new Promise<Result>((resolve) => {
      call.signal?.addEventListener("abort", () => {
        resolve({ data: null, error: { code: "", message: RAW }, status: 0 });
      });
    });
    const answer = Promise.resolve(state.intercept(call))
      .then((intercepted) => intercepted ?? execute(call))
      .then((result) =>
        call.single && Array.isArray(result.data)
          ? { ...result, data: (result.data as unknown[])[0] ?? null }
          : result,
      );
    return Promise.race([answer, aborted]);
  }

  function builder(table: string) {
    const call: Call = { table, op: "select", filters: [], orders: [] };
    const chain = {
      select(columns: string, options?: { count?: string }) {
        if (call.op === "select") call.columns = columns;
        else call.returning = columns;
        if (options?.count) call.count = options.count;
        return chain;
      },
      insert(values: unknown) {
        call.op = "insert";
        call.values = values;
        return chain;
      },
      upsert(values: unknown, options: Call["options"]) {
        call.op = "upsert";
        call.values = values;
        call.options = options;
        return chain;
      },
      update(values: unknown) {
        call.op = "update";
        call.values = values;
        return chain;
      },
      delete() {
        call.op = "delete";
        return chain;
      },
      eq(column: string, value: unknown) {
        call.filters.push({ column, op: "eq", value });
        return chain;
      },
      in(column: string, value: unknown) {
        call.filters.push({ column, op: "in", value });
        return chain;
      },
      not(column: string, operator: string, list: string) {
        if (operator !== "in") throw new Error("The fake server reads only `not in`");
        call.filters.push({ column, op: "notIn", value: list.replace(/^\(|\)$/g, "").split(",") });
        return chain;
      },
      single() {
        call.single = true;
        return chain;
      },
      gt(column: string, value: unknown) {
        call.filters.push({ column, op: "gt", value });
        return chain;
      },
      or(filter: string) {
        call.filters.push({ column: "", op: "or", value: filter });
        return chain;
      },
      order(column: string, options?: { ascending?: boolean }) {
        const order = { column, ascending: options?.ascending ?? true };
        call.order ??= order;
        call.orders.push(order);
        return chain;
      },
      limit(count: number) {
        call.limit = count;
        return chain;
      },
      abortSignal(signal: AbortSignal) {
        call.signal = signal;
        return chain;
      },
      then<A, B>(
        resolve: (value: Result) => A | PromiseLike<A>,
        reject?: (reason: unknown) => B | PromiseLike<B>,
      ) {
        return send(call).then(resolve, reject);
      },
    };
    return chain;
  }

  return {
    db,
    calls,
    state,
    client: { from: builder },
    /** The writes sent, without reads. */
    writes: () => calls.filter((call) => call.op !== "select"),
    /** Applies a request to the database, for an intercept that commits and then loses the answer. */
    commit: (call: Call) => execute(call),
    reset() {
      Object.assign(db, emptyDb());
      calls.length = 0;
      state.intercept = () => undefined;
      state.maxRows = MAX_ROWS;
      activityId = 1;
    },
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

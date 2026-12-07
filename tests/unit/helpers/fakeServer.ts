/**
 * A chainable stand-in for the Supabase client over an in-memory database with the same rules
 * as 0001_initial_schema.sql for the tables these tests touch: primary keys, the unique label
 * name ignoring case, the join tables' foreign keys and the cascades. One guest only, so Row
 * Level Security is not modelled. No network.
 *
 * Every request is recorded in `calls`. `intercept` may answer a request itself (a failure, or a
 * held promise) before the database sees it; returning undefined lets the database answer.
 */

export type Result = {
  data: unknown;
  error: { code: string; message: string } | null;
  status: number;
};

export interface Call {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  columns?: string;
  returning?: string;
  values?: unknown;
  options?: { onConflict?: string; ignoreDuplicates?: boolean };
  filters: { column: string; op: "eq" | "in"; value: unknown }[];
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

export interface Db {
  tasks: Row[];
  team_members: Row[];
  labels: Row[];
  task_assignees: Row[];
  task_labels: Row[];
}

const REF: Record<string, [string, keyof Db]> = {
  task_assignees: ["member_id", "team_members"],
  task_labels: ["label_id", "labels"],
};

export function createFakeServer() {
  const db: Db = { tasks: [], team_members: [], labels: [], task_assignees: [], task_labels: [] };
  const calls: Call[] = [];
  const state: { intercept: (call: Call) => Result | Promise<Result> | undefined } = {
    intercept: () => undefined,
  };

  const matches = (row: Row, call: Call) =>
    call.filters.every(({ column, op, value }) =>
      op === "eq" ? row[column] === value : (value as string[]).includes(row[column] ?? ""),
    );

  const project = (rows: Row[], columns?: string) =>
    columns
      ? rows.map((row) =>
          Object.fromEntries(columns.split(",").map((c) => [c.trim(), row[c.trim()]])),
        )
      : rows;

  function cascade(table: string, id: string) {
    if (table === "team_members") {
      db.task_assignees = db.task_assignees.filter((r) => r.member_id !== id);
    }
    if (table === "labels") db.task_labels = db.task_labels.filter((r) => r.label_id !== id);
    if (table === "tasks") {
      db.task_assignees = db.task_assignees.filter((r) => r.task_id !== id);
      db.task_labels = db.task_labels.filter((r) => r.task_id !== id);
    }
  }

  /** The database's answer, applying the change. */
  function execute(call: Call): Result {
    const table = db[call.table as keyof Db];
    switch (call.op) {
      case "select":
        return ok(
          project(
            table.filter((row) => matches(row, call)),
            call.columns,
          ),
        );
      case "insert": {
        const row: Row = {
          user_id: "guest-1",
          created_at: "2026-12-07T10:00:00Z",
          ...(call.values as Row),
        };
        if (table.some((r) => r.id === row.id)) return failure(409, "23505");
        if (
          call.table === "labels" &&
          table.some((r) => r.name?.toLowerCase() === row.name?.toLowerCase())
        ) {
          return failure(409, "23505");
        }
        table.push(row);
        return ok(project([row], call.returning), 201);
      }
      case "update": {
        const values = call.values as Row;
        const hit = table.filter((row) => matches(row, call));
        if (
          call.table === "labels" &&
          values.name &&
          table.some(
            (r) => !hit.includes(r) && r.name?.toLowerCase() === values.name?.toLowerCase(),
          )
        ) {
          return failure(409, "23505");
        }
        for (const row of hit) Object.assign(row, values);
        return call.returning ? ok(project(hit, call.returning)) : ok(null, 204);
      }
      case "delete": {
        const hit = table.filter((row) => matches(row, call));
        db[call.table as keyof Db] = table.filter((row) => !hit.includes(row));
        for (const row of hit) if (row.id) cascade(call.table, row.id);
        return call.returning ? ok(project(hit, call.returning)) : ok(null, 204);
      }
      case "upsert": {
        const [refColumn, refTable] = REF[call.table] ?? ["", "tasks"];
        const rows = call.values as Row[];
        for (const row of rows) {
          const taskOk = db.tasks.some((t) => t.id === row.task_id);
          const refOk = db[refTable].some((r) => r.id === row[refColumn]);
          if (!taskOk || !refOk) return failure(409, "23503");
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
    const answer = Promise.resolve(state.intercept(call)).then(
      (intercepted) => intercepted ?? execute(call),
    );
    return Promise.race([answer, aborted]);
  }

  function builder(table: string) {
    const call: Call = { table, op: "select", filters: [] };
    const chain = {
      select(columns: string) {
        if (call.op === "select") call.columns = columns;
        else call.returning = columns;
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
      order() {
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
    reset() {
      for (const key of Object.keys(db) as (keyof Db)[]) db[key] = [];
      calls.length = 0;
      state.intercept = () => undefined;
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

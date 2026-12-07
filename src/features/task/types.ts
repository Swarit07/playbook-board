import type { Database } from "../../types/database";

type Tables = Database["public"]["Tables"];

export type Subtask = Tables["subtasks"]["Row"];
export type Comment = Tables["comments"]["Row"];
export type ActivityRow = Tables["task_activity"]["Row"];

/** Subtask titles: 1 to 200 characters, as the database checks them. */
export const SUBTASK_TITLE_MAX = 200;
/** Comment bodies: 1 to 4000 characters, as the database checks them. */
export const COMMENT_MAX = 4000;

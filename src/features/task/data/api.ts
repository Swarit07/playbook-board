import { boardClient } from "../../board/data/client";
import type { ActivityRow, Comment, Subtask } from "../types";
import { PAGE_SIZE, readAll } from "./readAll";

const SUBTASK_COLUMNS = "id, task_id, user_id, title, is_done, position, created_at";
const COMMENT_COLUMNS = "id, task_id, user_id, body, created_at";
const ACTIVITY_COLUMNS = "id, task_id, user_id, kind, detail, created_at";

/*
 * Reads: Row Level Security decides which rows; the client never filters by user. Each read loads
 * every row through readAll, so nothing is cut at the API's row cap.
 */

const countFirst = (first: boolean) => (first ? { count: "exact" as const } : {});

/** Every subtask the guest can read, for the whole board. */
export function fetchSubtasks(): Promise<Subtask[]> {
  return readAll<Subtask>((after, first) => {
    const query = boardClient().from("subtasks").select(SUBTASK_COLUMNS, countFirst(first));
    return (after === null ? query : query.gt("id", after)).order("id").limit(PAGE_SIZE);
  });
}

/** One task's comments. */
export function fetchComments(taskId: string): Promise<Comment[]> {
  return readAll<Comment>((after, first) => {
    const query = boardClient()
      .from("comments")
      .select(COMMENT_COLUMNS, countFirst(first))
      .eq("task_id", taskId);
    return (after === null ? query : query.gt("id", after)).order("id").limit(PAGE_SIZE);
  });
}

/** One task's history, written only by the database's triggers. */
export function fetchActivity(taskId: string): Promise<ActivityRow[]> {
  return readAll<ActivityRow>((after, first) => {
    const query = boardClient()
      .from("task_activity")
      .select(ACTIVITY_COLUMNS, countFirst(first))
      .eq("task_id", taskId);
    return (after === null ? query : query.gt("id", after)).order("id").limit(PAGE_SIZE);
  });
}

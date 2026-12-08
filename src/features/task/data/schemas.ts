import * as z from "zod";
import { storable, UNSAVABLE_TEXT } from "../../../lib/storable";
import { COMMENT_MAX, SUBTASK_TITLE_MAX } from "../types";

export { refusalOf, UNSAVABLE_TEXT, type TextWriteResult } from "../../../lib/storable";

/*
 * Mirrors the database's checks for subtasks and comments; the database stays the authority.
 * Text is trimmed and counted in code points, as char_length counts it, and text the database
 * cannot store at all is refused with UNSAVABLE_TEXT. Nothing else is accepted,
 * so `user_id` can never be sent.
 */

const trimmedText = (max: number) =>
  z
    .string()
    .trim()
    .refine(storable, { error: UNSAVABLE_TEXT })
    .refine((text) => {
      const length = Array.from(text).length;
      return length >= 1 && length <= max;
    });

export const subtaskTitleSchema = trimmedText(SUBTASK_TITLE_MAX);
export const commentBodySchema = trimmedText(COMMENT_MAX);

export const idSchema = z.uuid();
/** Zod 4 numbers refuse NaN and the infinities, so a position is always finite. */
export const positionSchema = z.number();

export const newSubtaskSchema = z
  .object({ id: z.uuid(), task_id: z.uuid(), title: subtaskTitleSchema, position: positionSchema })
  .strict();

export const newCommentSchema = z
  .object({ id: z.uuid(), task_id: z.uuid(), body: commentBodySchema })
  .strict();

export type NewSubtask = z.infer<typeof newSubtaskSchema>;
export type NewComment = z.infer<typeof newCommentSchema>;

/** One subtask column a write may change. */
export type SubtaskPatch = { title: string } | { is_done: boolean } | { position: number };

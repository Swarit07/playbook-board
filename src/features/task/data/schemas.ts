import * as z from "zod";
import { COMMENT_MAX, SUBTASK_TITLE_MAX } from "../types";

/*
 * Mirrors the database's checks for subtasks and comments; the database stays the authority.
 * Text is trimmed and counted in code points, as char_length counts it, and text the database
 * cannot store at all is refused with UNSAVABLE_TEXT. Nothing else is accepted,
 * so `user_id` can never be sent.
 */

/** Shown when text holds a character the database cannot store, so Retry would never succeed. */
export const UNSAVABLE_TEXT =
  "This text has a character that can't be saved. Remove it, then try again.";

/** A surrogate with no partner: with the `u` flag, a paired one reads as one other character. */
const LONE_SURROGATE = /\p{Cs}/u;

/** Postgres text refuses U+0000, and its JSON input refuses a lone surrogate. */
const storable = (text: string) => !text.includes("\u0000") && !LONE_SURROGATE.test(text);

/**
 * What a write made from typed text did: sent; refused because the text has a character that
 * cannot be saved (the field says UNSAVABLE_TEXT and keeps the text); or refused for any other
 * reason (empty or too long, or the list not loaded yet).
 */
export type TextWriteResult = "sent" | "unsavable" | "refused";

/** Why typed text was refused, as a write's result. */
export const refusalOf = (text: string): TextWriteResult =>
  storable(text) ? "refused" : "unsavable";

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

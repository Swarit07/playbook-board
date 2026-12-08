/*
 * Text the database cannot store at all, refused before it is sent, the same way for every
 * field: task titles and descriptions, member and label names, subtask titles and comments.
 */

/** Shown when text holds a character the database cannot store, so Retry would never succeed. */
export const UNSAVABLE_TEXT =
  "This text has a character that can't be saved. Remove it, then try again.";

/** A surrogate with no partner: with the `u` flag, a paired one reads as one other character. */
const LONE_SURROGATE = /\p{Cs}/u;

/** Postgres text refuses U+0000, and its JSON input refuses a lone surrogate. */
export const storable = (text: string) => !text.includes("\u0000") && !LONE_SURROGATE.test(text);

/**
 * What a write made from typed text did: sent; refused because the text has a character that
 * cannot be saved (the field says UNSAVABLE_TEXT and keeps the text); or refused for any other
 * reason (empty or too long, or the list not loaded yet).
 */
export type TextWriteResult = "sent" | "unsavable" | "refused";

/** Why typed text was refused, as a write's result. */
export const refusalOf = (text: string): TextWriteResult =>
  storable(text) ? "refused" : "unsavable";

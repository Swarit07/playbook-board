import { storable, UNSAVABLE_TEXT } from "./storable";

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/**
 * A typed name trimmed and checked: not empty, only characters the database can store, and 1 to
 * `max` characters. Characters are counted as code points, the way the database's `char_length`
 * check counts them.
 */
export function checkName(raw: string, max: number): NameCheck {
  const name = raw.trim();
  if (!name) return { ok: false, error: "Enter a name." };
  if (!storable(name)) return { ok: false, error: UNSAVABLE_TEXT };
  if (Array.from(name).length > max)
    return { ok: false, error: `Use ${String(max)} characters or fewer.` };
  return { ok: true, name };
}

/** Member names: 1 to 60 characters. */
export const MEMBER_NAME_MAX = 60;
/** Label names: 1 to 40 characters. */
export const LABEL_NAME_MAX = 40;

/**
 * Whether two names are the same for uniqueness: labels are unique ignoring case. Lowercased
 * without the browser's locale, closer to the database's lower(); the database stays the judge.
 */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

import { useSyncExternalStore } from "react";
import * as z from "zod";

/**
 * The sample tasks' ids, remembered in this browser per guest, so the board can show a "Demo
 * data" tag while any of them is still there (D15). Nothing about them is stored in the database.
 * Storage that is missing, full or refused means no tag, never an error.
 */

/** More than the sample board ever adds; a stored list past this is not ours. */
export const DEMO_IDS_CAP = 100;

const idsSchema = z.array(z.uuid()).max(DEMO_IDS_CAP);
const NONE: readonly string[] = [];
const keyOf = (guestId: string) => `playbook:demo-tasks:${guestId}`;

/** The last list read for each guest, by its stored text, so reads stay the same object. */
const parsed = new Map<string, { raw: string; ids: readonly string[] }>();
const listeners = new Set<() => void>();

function changed() {
  for (const listener of listeners) listener();
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function remove(key: string) {
  try {
    storage()?.removeItem(key);
  } catch {
    // Nothing to do: the list simply stays unread.
  }
}

/** The remembered ids for a guest. Anything that is not a short list of UUIDs is removed. */
export function readDemoTaskIds(guestId: string): readonly string[] {
  const key = keyOf(guestId);
  let raw: string | null;
  try {
    raw = storage()?.getItem(key) ?? null;
  } catch {
    return NONE;
  }
  if (raw === null) return NONE;
  const cached = parsed.get(key);
  if (cached?.raw === raw) return cached.ids;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const result = idsSchema.safeParse(value);
  if (!result.success) {
    remove(key);
    return NONE;
  }
  parsed.set(key, { raw, ids: result.data });
  return result.data;
}

function write(guestId: string, ids: readonly string[]) {
  const key = keyOf(guestId);
  try {
    if (ids.length === 0) storage()?.removeItem(key);
    // Past the cap, the newest ids are the ones worth keeping.
    else storage()?.setItem(key, JSON.stringify(ids.slice(-DEMO_IDS_CAP)));
  } catch {
    // Storage refused: no tag, no error.
  }
  changed();
}

/** Remembers newly saved sample tasks for this guest. */
export function rememberDemoTasks(guestId: string, ids: readonly string[]): void {
  write(guestId, [...new Set([...readDemoTaskIds(guestId), ...ids])]);
}

/** Forgets remembered ids that are no longer on the board, such as deleted sample tasks. */
export function forgetMissingDemoTasks(guestId: string, onBoard: ReadonlySet<string>): void {
  const remembered = readDemoTaskIds(guestId);
  const kept = remembered.filter((id) => onBoard.has(id));
  if (kept.length !== remembered.length) write(guestId, kept);
}

/** The remembered ids for a guest, re-read whenever they change in this tab. */
export function useDemoTaskIds(guestId: string | null): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => (guestId ? readDemoTaskIds(guestId) : NONE),
  );
}

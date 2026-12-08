/**
 * The mark a deliberate end leaves in this browser: "the guest here ended their session on
 * purpose". It holds no id and no token. With it and no stored session, the app shows Sign in
 * instead of creating a guest unasked; without it, no session means a first visit (D13).
 */
export const ENDED_MARK = "playbook:session-ended";

/** Every key this app keeps in localStorage starts with this, and all of them are guest data. */
const APP_PREFIX = "playbook:";

/** The browser's localStorage, or null where reaching it throws (blocked or private modes). */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isSessionEnded(): boolean {
  try {
    return (storage()?.getItem(ENDED_MARK) ?? null) !== null;
  } catch {
    return false;
  }
}

/** Removed first, so other tabs see a change even if a stale mark was left behind. */
export function markSessionEnded(): void {
  try {
    storage()?.removeItem(ENDED_MARK);
    storage()?.setItem(ENDED_MARK, "1");
  } catch {
    // Storage that refuses writes cannot keep the mark: the next visit counts as a first visit.
  }
}

export function clearSessionEndedMark(): void {
  try {
    storage()?.removeItem(ENDED_MARK);
  } catch {
    // Nothing was kept.
  }
}

/** Removes every key of this app but the mark: sample-task ids and Insights layouts, per guest. */
export function forgetGuestStorage(): void {
  try {
    const keys = storage();
    if (!keys) return;
    const all = Array.from({ length: keys.length }, (_, index) => keys.key(index) ?? "");
    for (const key of all) {
      if (key.startsWith(APP_PREFIX) && key !== ENDED_MARK) keys.removeItem(key);
    }
  } catch {
    // Storage that cannot be read cannot hold anything of the guest's either.
  }
}

/** Replaces this page, so Back cannot return to it. A copy kept for Back is reloaded instead. */
export function replacePage(path: string): void {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  window.location.replace(path);
}

/** Loads this page again from scratch: every store in memory starts empty. */
export function reloadPage(): void {
  window.location.reload();
}

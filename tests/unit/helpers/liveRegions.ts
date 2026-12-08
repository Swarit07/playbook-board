import { afterEach, expect } from "vitest";

const LIVE = '[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])';

let observer: MutationObserver | null = null;
const said: string[] = [];

afterEach(() => {
  observer?.disconnect();
  observer = null;
});

/**
 * Starts recording what live regions say, the way a screen reader hears it: each time a region's
 * text changes to something new and non-empty, that text is said once.
 */
export function recordAnnouncements() {
  said.length = 0;
  const last = new WeakMap<Element, string>();
  for (const region of document.querySelectorAll(LIVE)) {
    last.set(region, region.textContent.trim());
  }
  observer?.disconnect();
  observer = new MutationObserver(() => {
    for (const region of document.querySelectorAll(LIVE)) {
      const text = region.textContent.trim();
      if (text && text !== last.get(region)) said.push(text);
      last.set(region, text);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
}

/** How many times `text` has been said since recording started, once pending mutations land. */
export async function timesSaid(text: string) {
  await Promise.resolve();
  return said.filter((entry) => entry === text).length;
}

/** `text` is in a live region now, and was said exactly once since recording started. */
export async function expectSaidOnce(text: string) {
  const regions = [...document.querySelectorAll(LIVE)].filter(
    (region) => region.textContent.trim() === text,
  );
  expect(regions, `live regions holding "${text}"`).toHaveLength(1);
  expect(await timesSaid(text), `times "${text}" was said`).toBe(1);
}

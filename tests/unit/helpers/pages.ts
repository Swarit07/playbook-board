import type { RouteObject } from "react-router";

/**
 * Loads every page module the routes import lazily. The router renders nothing until the first
 * page's module has loaded, and on a busy machine a module's first import can outlast a `findBy`,
 * so a test loads them before it renders and starts that wait.
 */
export async function loadPages(routes: readonly RouteObject[]): Promise<void> {
  const all = (list: readonly RouteObject[]): RouteObject[] =>
    list.flatMap((route) => [route, ...all(route.children ?? [])]);
  const loads: Promise<unknown>[] = [];
  for (const route of all(routes)) {
    if (typeof route.lazy === "function") loads.push(Promise.resolve(route.lazy()));
  }
  await Promise.all(loads);
}

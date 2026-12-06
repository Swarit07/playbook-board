import type { ReactNode } from "react";

/**
 * App-wide providers, outside the router. The guest session gate mounts here,
 * wrapping `children`, so no route renders before a session exists.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  return children;
}

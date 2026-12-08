/**
 * Navigation state for arriving at the app from outside the chrome, such as Sign in. The chrome
 * mounts fresh then, so its own "focus main after navigation" never runs; this tells it to.
 */
export const ARRIVAL = { arrived: true } as const;

/** Whether a location's state marks an arrival. */
export function isArrival(state: unknown): boolean {
  return (
    typeof state === "object" && state !== null && "arrived" in state && state.arrived === true
  );
}

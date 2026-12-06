import { isAuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";

export type LaunchFailure = "offline" | "unavailable" | "rate_limited" | "disabled" | "unknown";

/** Classifies by connectivity, error class, status and code. Message text is never read. */
export function classifyLaunchFailure(error: unknown, online: boolean): LaunchFailure {
  if (!online) return "offline";
  if (isAuthRetryableFetchError(error)) return error.status === 0 ? "offline" : "unavailable";
  if (isAuthError(error)) {
    if (error.code === "over_request_rate_limit" || error.status === 429) return "rate_limited";
    if (error.code === "anonymous_provider_disabled") return "disabled";
  }
  return "unknown";
}

export const launchFailureCopy: Record<LaunchFailure, string> = {
  offline:
    "You appear to be offline. Playbook needs a connection to start your guest board. Check your connection, then try again.",
  unavailable: "Playbook cannot reach its server right now. Try again in a moment.",
  rate_limited:
    "Too many guest sessions have been started from this network recently. Wait a few minutes, then try again.",
  disabled:
    "Guest sign-in is turned off for this project. Turn on anonymous sign-ins in the Supabase dashboard under Authentication, then try again.",
  unknown: "Something went wrong while starting your guest session. Try again.",
};

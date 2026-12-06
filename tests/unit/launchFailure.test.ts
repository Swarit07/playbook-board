import { AuthApiError, AuthError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { classifyLaunchFailure } from "../../src/features/auth/launchFailure";

describe("classifyLaunchFailure", () => {
  it("is offline when the browser reports no connection, whatever the error", () => {
    expect(classifyLaunchFailure(new Error("anything"), false)).toBe("offline");
  });

  it("is offline when the request never reached the server", () => {
    expect(classifyLaunchFailure(new AuthRetryableFetchError("Failed to fetch", 0), true)).toBe(
      "offline",
    );
  });

  it("is unavailable when the server answered with a 5xx", () => {
    expect(classifyLaunchFailure(new AuthRetryableFetchError("Bad gateway", 502), true)).toBe(
      "unavailable",
    );
  });

  it("is rate limited by code or by status 429", () => {
    expect(classifyLaunchFailure(new AuthApiError("x", 429, "over_request_rate_limit"), true)).toBe(
      "rate_limited",
    );
    expect(classifyLaunchFailure(new AuthApiError("x", 429, undefined), true)).toBe("rate_limited");
  });

  it("is disabled when anonymous sign-ins are turned off", () => {
    expect(
      classifyLaunchFailure(new AuthApiError("x", 422, "anonymous_provider_disabled"), true),
    ).toBe("disabled");
  });

  it("ignores message text", () => {
    expect(
      classifyLaunchFailure(
        new AuthApiError("Anonymous sign-ins are disabled", 400, undefined),
        true,
      ),
    ).toBe("unknown");
    expect(classifyLaunchFailure(new Error("Failed to fetch"), true)).toBe("unknown");
  });

  it("is unknown for anything unrecognised", () => {
    expect(classifyLaunchFailure(new AuthError("x", 400, "validation_failed"), true)).toBe(
      "unknown",
    );
    expect(classifyLaunchFailure("a string", true)).toBe("unknown");
    expect(classifyLaunchFailure(undefined, true)).toBe("unknown");
  });
});

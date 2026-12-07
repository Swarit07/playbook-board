import { describe, expect, it } from "vitest";
import {
  DataRequestError,
  TaskMissingError,
  assertOk,
  classifyDataError,
  describeDataError,
} from "../../src/features/board/data/errors";

const RAW = "permission denied for table tasks (raw database text)";

describe("assertOk", () => {
  it("passes a response without an error", () => {
    expect(() => {
      assertOk({ status: 200, error: null });
    }).not.toThrow();
  });

  it("keeps the status and code but never the raw message", () => {
    try {
      assertOk({ status: 403, error: { code: "42501", message: RAW } as { code: string } });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DataRequestError);
      expect(error).toMatchObject({ status: 403, code: "42501" });
      expect(String(error)).not.toContain(RAW);
      expect(JSON.stringify(error)).not.toContain(RAW);
    }
  });
});

describe("classifyDataError", () => {
  it("is offline when the browser is offline, whatever the error", () => {
    expect(classifyDataError(new DataRequestError(500, ""), false)).toBe("offline");
  });

  it("is offline when the request never reached the server", () => {
    expect(classifyDataError(new DataRequestError(0, ""), true)).toBe("offline");
  });

  it("keeps an expired session apart from a refusal", () => {
    expect(classifyDataError(new DataRequestError(401, "PGRST301"), true)).toBe("session_expired");
    expect(classifyDataError(new DataRequestError(401, ""), true)).toBe("session_expired");
    expect(classifyDataError(new DataRequestError(403, "42501"), true)).toBe("forbidden");
    expect(classifyDataError(new DataRequestError(400, "42501"), true)).toBe("forbidden");
  });

  it("reports a missing task as missing, even offline", () => {
    expect(classifyDataError(new TaskMissingError(), true)).toBe("missing");
    expect(classifyDataError(new TaskMissingError(), false)).toBe("missing");
    expect(describeDataError("move", "missing")).toBe("This task no longer exists.");
  });

  it("is unknown for anything else", () => {
    expect(classifyDataError(new DataRequestError(500, "XX000"), true)).toBe("unknown");
    expect(classifyDataError(new Error(RAW), true)).toBe("unknown");
    expect(classifyDataError(undefined, true)).toBe("unknown");
  });
});

describe("describeDataError", () => {
  it("says what failed and what to do next", () => {
    expect(describeDataError("move", "offline")).toBe(
      "Could not save the move. Check your connection and retry.",
    );
    expect(describeDataError("load", "unknown")).toBe(
      "Could not load your board. Reload to try again.",
    );
  });
});

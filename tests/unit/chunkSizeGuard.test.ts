import { describe, expect, it } from "vitest";
import { CHUNK_LIMIT_BYTES, oversizedChunks } from "../../scripts/chunk-size-guard";

const chunk = (fileName: string, bytes: number) => ({
  type: "chunk" as const,
  fileName,
  code: "x".repeat(bytes),
});

describe("oversizedChunks", () => {
  it("passes chunks at or under the limit", () => {
    expect(oversizedChunks([chunk("index.js", CHUNK_LIMIT_BYTES), chunk("react.js", 1)])).toEqual(
      [],
    );
  });

  it("names each chunk over the limit with its size", () => {
    expect(oversizedChunks([chunk("index.js", 842 * 1024), chunk("zod.js", 84 * 1024)])).toEqual([
      "index.js (842 kB)",
    ]);
  });

  it("ignores assets, however large", () => {
    expect(
      oversizedChunks([{ type: "asset", fileName: "font.woff2" }, chunk("index.js", 10)], 5),
    ).toEqual(["index.js (0 kB)"]);
  });
});

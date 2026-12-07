import type { MutationOptions } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { taskMutationKey, taskWriteScope } from "../../src/features/board/data/mutationSupport";
import { createQueryClient } from "../../src/lib/queryClient";

/** The options a mutation with this key starts from. */
function defaultsFor(mutationKey: readonly unknown[]): MutationOptions {
  const options: MutationOptions = { mutationKey };
  return createQueryClient().defaultMutationOptions(options);
}

describe("createQueryClient", () => {
  it("puts every task write in the shared write scope by its key alone", () => {
    for (const mutationKey of [taskMutationKey, [...taskMutationKey, "update"]]) {
      const options = defaultsFor(mutationKey);
      expect(options.scope).toEqual(taskWriteScope);
      expect(options.retry).toBe(0);
      expect(options.networkMode).toBe("online");
    }
  });

  it("leaves writes that are not task writes out of that scope", () => {
    expect(defaultsFor(["settings"]).scope).toBeUndefined();
  });
});

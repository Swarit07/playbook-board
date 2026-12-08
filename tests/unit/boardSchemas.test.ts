import { describe, expect, it } from "vitest";
import {
  createTaskInputSchema,
  moveTaskInputSchema,
  taskDescriptionSchema,
  taskTitleSchema,
} from "../../src/features/board/data/schemas";
import { NO_NUMBER_YET, hasNumber } from "../../src/features/board/data/types";

describe("task schemas", () => {
  it("accept the four statuses only", () => {
    for (const status of ["todo", "in_progress", "in_review", "done"]) {
      expect(createTaskInputSchema.safeParse({ status }).success).toBe(true);
    }
    expect(createTaskInputSchema.safeParse({ status: "doing" }).success).toBe(false);
  });

  it("trim titles and keep them between 1 and 200 characters", () => {
    expect(taskTitleSchema.parse("  Fix login  ")).toBe("Fix login");
    expect(taskTitleSchema.safeParse("   ").success).toBe(false);
    expect(taskTitleSchema.safeParse("x".repeat(200)).success).toBe(true);
    expect(taskTitleSchema.safeParse("x".repeat(201)).success).toBe(false);
  });

  it("keep a description to 4000 code points, counted untrimmed", () => {
    expect(taskDescriptionSchema.safeParse("😀".repeat(4000)).success).toBe(true);
    expect(taskDescriptionSchema.safeParse("😀".repeat(4001)).success).toBe(false);
    expect(taskDescriptionSchema.safeParse(`${"x".repeat(4000)} `).success).toBe(false);
    expect(taskDescriptionSchema.safeParse(null).success).toBe(true);
  });

  it("require a uuid and a finite position for a move", () => {
    const id = crypto.randomUUID();
    expect(moveTaskInputSchema.safeParse({ id, status: "done", position: 1500 }).success).toBe(
      true,
    );
    expect(moveTaskInputSchema.safeParse({ id: "x", status: "done", position: 1 }).success).toBe(
      false,
    );
    for (const position of [Number.NaN, Infinity]) {
      expect(moveTaskInputSchema.safeParse({ id, status: "done", position }).success).toBe(false);
    }
  });
});

describe("task numbers", () => {
  it("treat the placeholder as no number yet", () => {
    expect(hasNumber({ number: NO_NUMBER_YET })).toBe(false);
    expect(hasNumber({ number: 14 })).toBe(true);
  });
});

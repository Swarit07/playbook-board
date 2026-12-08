import { describe, expect, it } from "vitest";
import {
  UNSAVABLE_TEXT,
  commentBodySchema,
  newCommentSchema,
  newSubtaskSchema,
  positionSchema,
  subtaskTitleSchema,
} from "../../src/features/task/data/schemas";

const ID = "00000000-0000-4000-8000-000000000001";
const TASK = "00000000-0000-4000-8000-000000000002";

describe("subtask and comment schemas mirror the database's checks", () => {
  it("trim a subtask title and accept 1 to 200 code points", () => {
    expect(subtaskTitleSchema.parse("  Draft  ")).toBe("Draft");
    expect(subtaskTitleSchema.safeParse("   ").success).toBe(false);
    expect(subtaskTitleSchema.safeParse("😀".repeat(200)).success).toBe(true);
    expect(subtaskTitleSchema.safeParse("😀".repeat(201)).success).toBe(false);
  });

  it("trim a comment body and accept 1 to 4000 code points, line breaks inside kept", () => {
    expect(commentBodySchema.parse("\n  First line\nSecond line \n")).toBe(
      "First line\nSecond line",
    );
    expect(commentBodySchema.safeParse("\n\t ").success).toBe(false);
    expect(commentBodySchema.safeParse("a".repeat(4000)).success).toBe(true);
    expect(commentBodySchema.safeParse("a".repeat(4001)).success).toBe(false);
  });

  it("refuse text the database cannot store, with copy that says so", () => {
    for (const schema of [subtaskTitleSchema, commentBodySchema]) {
      for (const text of [
        "Before\u0000after",
        "Lone \uD800 high",
        "Lone \uDC00 low",
        "\uDC00\uD800",
      ]) {
        const result = schema.safeParse(text);
        expect(result.success).toBe(false);
        expect(result.error?.issues.map((issue) => issue.message)).toEqual([UNSAVABLE_TEXT]);
      }
      expect(schema.safeParse("Paired 😀 and accents é").success).toBe(true);
    }
    expect(UNSAVABLE_TEXT).toBe(
      "This text has a character that can't be saved. Remove it, then try again.",
    );
  });

  it("send only the columns the database grants: no is_done, created_at or user_id", () => {
    expect(Object.keys(newSubtaskSchema.shape).sort()).toEqual([
      "id",
      "position",
      "task_id",
      "title",
    ]);
    expect(Object.keys(newCommentSchema.shape).sort()).toEqual(["body", "id", "task_id"]);
  });

  it("accept only finite positions", () => {
    expect(positionSchema.safeParse(1500.5).success).toBe(true);
    expect(positionSchema.safeParse(Number.NaN).success).toBe(false);
    expect(positionSchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
  });

  it("accept new rows with uuids and nothing else, so user_id can never be sent", () => {
    const subtask = { id: ID, task_id: TASK, title: "Draft", position: 1000 };
    expect(newSubtaskSchema.safeParse(subtask).success).toBe(true);
    expect(newSubtaskSchema.safeParse({ ...subtask, user_id: ID }).success).toBe(false);
    expect(newSubtaskSchema.safeParse({ ...subtask, task_id: "task-1" }).success).toBe(false);
    const comment = { id: ID, task_id: TASK, body: "Looks good" };
    expect(newCommentSchema.safeParse(comment).success).toBe(true);
    expect(newCommentSchema.safeParse({ ...comment, user_id: ID }).success).toBe(false);
    expect(newCommentSchema.safeParse({ ...comment, id: "not-a-uuid" }).success).toBe(false);
  });
});

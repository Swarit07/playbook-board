import { describe, expect, it } from "vitest";
import { describeActivity } from "../../src/features/task/activity";
import type { ActivityRow } from "../../src/features/task/types";

const names = {
  status: (id: string) =>
    ({ todo: "To Do", in_progress: "In Progress", in_review: "In Review", done: "Done" })[id] ?? id,
};

let nextId = 0;
const row = (kind: string, detail: ActivityRow["detail"] = {}): ActivityRow => {
  nextId += 1;
  return {
    id: nextId,
    task_id: "t1",
    user_id: "guest-1",
    kind,
    detail,
    created_at: "2026-12-07T12:00:00Z",
  };
};
const say = (kind: string, detail?: ActivityRow["detail"]) =>
  describeActivity(row(kind, detail), names);

describe("describeActivity", () => {
  it.each([
    ["created", {}, "Created the task"],
    ["status_changed", { from: "todo", to: "in_progress" }, "Moved from To Do to In Progress"],
    ["title_changed", { from: "Old", to: "New" }, "Renamed from “Old” to “New”"],
    ["description_changed", {}, "Edited the description"],
    [
      "priority_changed",
      { from: "normal", to: "urgent" },
      "Changed priority from Medium to Urgent",
    ],
    ["due_date_changed", { from: null, to: "2026-12-09" }, "Set the due date to Dec 9"],
    [
      "due_date_changed",
      { from: "2026-12-09", to: "2027-01-04" },
      "Moved the due date from Dec 9 to Jan 4, 2027",
    ],
    ["due_date_changed", { from: "2026-12-09", to: null }, "Cleared the due date"],
    ["assignee_added", { member_id: "m1", name: "Ada One" }, "Assigned Ada One"],
    ["assignee_removed", { member_id: "m1", name: "Ada One" }, "Unassigned Ada One"],
    ["label_added", { label_id: "l1", name: "Bug" }, "Added the label Bug"],
    ["label_removed", { label_id: "l1", name: "Bug" }, "Removed the label Bug"],
    ["subtask_added", { title: "Outline" }, "Added the subtask “Outline”"],
    ["subtask_checked", { title: "Outline" }, "Checked off “Outline”"],
    ["subtask_unchecked", { title: "Outline" }, "Unchecked “Outline”"],
    ["subtask_removed", { title: "Outline" }, "Removed the subtask “Outline”"],
    [
      "subtask_renamed",
      { from: "Outline", to: "Draft" },
      "Renamed the subtask “Outline” to “Draft”",
    ],
    ["subtask_renamed", { from: "Outline" }, "Renamed a subtask"],
  ])("%s %j → %s", (kind, detail, expected) => {
    expect(say(kind, detail)).toBe(expected);
  });

  it("covers every kind the database writes", () => {
    const kinds = [
      "created",
      "status_changed",
      "title_changed",
      "description_changed",
      "priority_changed",
      "due_date_changed",
      "assignee_added",
      "assignee_removed",
      "label_added",
      "label_removed",
      "subtask_added",
      "subtask_checked",
      "subtask_unchecked",
      "subtask_removed",
      "subtask_renamed",
    ];
    for (const kind of kinds) expect(say(kind, {})).not.toBe("Updated the task");
  });

  it("gives a safe generic sentence for an unknown kind", () => {
    expect(say("archived", { anything: 1 })).toBe("Updated the task");
  });

  it.each([
    ["status_changed", null, "Changed the status"],
    ["status_changed", { from: 3, to: ["x"] }, "Changed the status"],
    ["title_changed", "oops", "Renamed the task"],
    ["priority_changed", { from: "low", to: "sky-high" }, "Changed the priority"],
    ["due_date_changed", { from: 5, to: "not a date" }, "Changed the due date"],
    ["assignee_added", { name: null }, "Assigned a team member"],
    ["label_removed", [], "Removed a label"],
    ["subtask_checked", { title: 42 }, "Checked off a subtask"],
  ])("malformed %s %j → %s, never a throw", (kind, detail, expected) => {
    expect(say(kind, detail as ActivityRow["detail"])).toBe(expected);
  });

  it("keeps names and titles as plain text", () => {
    expect(say("subtask_added", { title: "<b>bold</b>" })).toBe("Added the subtask “<b>bold</b>”");
  });
});

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Activity } from "../../src/features/task/components/Activity";
import type { ActivityRow } from "../../src/features/task/types";

const now = new Date(2026, 11, 7, 15, 30);
const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
const row = (id: number, kind: string, detail: ActivityRow["detail"], minutesAgo: number) => ({
  id,
  task_id: "t1",
  user_id: "guest-1",
  kind,
  detail,
  created_at: at(minutesAgo),
});

const rows: ActivityRow[] = [
  row(1, "created", {}, 120),
  row(2, "status_changed", { from: "todo", to: "in_progress" }, 30),
  row(3, "subtask_added", { title: "<i>Outline</i>" }, 2),
];

function renderActivity(props: Partial<Parameters<typeof Activity>[0]> = {}) {
  const onRetry = vi.fn();
  render(
    <Activity
      activity={rows}
      isPending={false}
      error={null}
      onRetry={onRetry}
      now={now}
      {...props}
    />,
  );
  return onRetry;
}

describe("Activity", () => {
  it("lists sentences newest first, each with its time", () => {
    renderActivity();
    const list = screen.getByRole("list", { name: "Activity" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("[data-sentence]")?.textContent)).toEqual([
      "Added the subtask “<i>Outline</i>”",
      "Moved from To Do to In Progress",
      "Created the task",
    ]);
    expect(items[0]?.querySelector("i")).toBeNull();
    expect(items[1]?.querySelector("time")).toHaveTextContent("30 minutes ago");
    expect(items[2]?.querySelector("time")).toHaveAttribute("datetime", rows[0]?.created_at);
  });

  it("orders rows created in the same instant by id", () => {
    const same = at(5);
    renderActivity({
      activity: [
        { ...row(8, "label_added", { name: "Bug" }, 5), created_at: same },
        { ...row(9, "assignee_added", { name: "Ada" }, 5), created_at: same },
      ],
    });
    const sentences = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(sentences[0]).toContain("Assigned Ada");
    expect(sentences[1]).toContain("Added the label Bug");
  });

  it("shows loading while the timeline is pending", () => {
    renderActivity({ isPending: true, activity: [] });
    const section = screen.getByRole("region", { name: "Activity" });
    expect(section).toHaveAttribute("aria-busy", "true");
    expect(within(section).getByText("Loading activity…")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Activity" })).toBeNull();
  });

  it("says No activity yet when there is none", () => {
    renderActivity({ activity: [] });
    expect(screen.getByText("No activity yet")).toBeInTheDocument();
  });

  it("shows the error with Retry, which calls back once", () => {
    const onRetry = renderActivity({
      error: "Could not load the activity. Check your connection and retry.",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the activity.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("list", { name: "Activity" })).toBeNull();
  });
});

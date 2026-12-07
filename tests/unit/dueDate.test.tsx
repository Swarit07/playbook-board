import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Board } from "../../src/features/board/components/Board";
import { DueDate } from "../../src/features/board/components/DueDate";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-07";

function shown(dueDate: string, done = false) {
  const { container } = render(<DueDate dueDate={dueDate} today={today} done={done} />);
  const root = container.firstElementChild as HTMLElement;
  return {
    text: root.textContent,
    icon: root.querySelector("svg")?.getAttribute("data-icon") ?? null,
    urgency: root.getAttribute("data-urgency"),
  };
}

describe("DueDate", () => {
  it("overdue: alert icon and the word Overdue", () => {
    const due = shown("2026-12-04");
    expect(due.icon).toBe("alert");
    expect(due.text).toContain("Overdue");
    expect(due.text).toContain("Dec 4");
    expect(due.urgency).toBe("overdue");
  });

  it("today: clock icon and Today", () => {
    const due = shown("2026-12-07");
    expect(due.icon).toBe("clock");
    expect(due.text).toContain("Today");
  });

  it("soon: clock icon and the date, said as due soon", () => {
    const due = shown("2026-12-09");
    expect(due.icon).toBe("clock");
    expect(due.text).toContain("Dec 9");
    expect(due.text).toMatch(/due soon/i);
  });

  it("later: the date alone, no icon", () => {
    const due = shown("2026-12-20");
    expect(due.icon).toBeNull();
    expect(due.text).toBe("Due Dec 20");
  });

  it("the three urgencies differ in text or icon, not only color", () => {
    const variants = ["2026-12-04", "2026-12-07", "2026-12-09"].map((d) => {
      const { icon, text } = shown(d);
      return `${String(icon)}|${String(text).replace(/Dec \d+/, "")}`;
    });
    expect(new Set(variants).size).toBe(3);
  });

  it("a Done task shows the date without urgency", () => {
    const due = shown("2026-12-01", true);
    expect(due.icon).toBeNull();
    expect(due.text).toBe("Due Dec 1");
    expect(due.text).not.toContain("Overdue");
  });
});

describe("TaskCard due date", () => {
  it("shows the due date after the priority", () => {
    render(
      <Board
        tasks={[makeTask({ title: "Dated", due_date: "2099-06-01" })]}
        isPending={false}
        onCreate={() => undefined}
        onMove={() => undefined}
        onOpen={() => undefined}
      />,
    );
    const card = screen.getByRole("article", { name: "Dated" });
    expect(within(card).getByText(/Jun 1, 2099/)).toBeInTheDocument();
  });

  it("shows nothing for a task without a due date", () => {
    render(
      <Board
        tasks={[makeTask({ title: "Undated", due_date: null })]}
        isPending={false}
        onCreate={() => undefined}
        onMove={() => undefined}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole("article", { name: "Undated" })).not.toHaveTextContent(/Due/);
  });
});

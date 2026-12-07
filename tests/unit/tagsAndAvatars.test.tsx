import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "../../src/components/Avatar";
import { AvatarStack } from "../../src/components/AvatarStack";
import { TaskCard } from "../../src/features/board/components/TaskCard";
import { LabelTag } from "../../src/features/labels/components/LabelTag";
import { toLabelColor } from "../../src/lib/colors";
import { makeLabel, makeMember } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

describe("toLabelColor", () => {
  it("keeps the six stored colors and falls back to gray", () => {
    expect(toLabelColor("amber")).toBe("amber");
    expect(toLabelColor("teal")).toBe("gray");
  });
});

describe("LabelTag", () => {
  it("always shows the name, with the label's fill and ink", () => {
    render(<LabelTag label={makeLabel({ name: "Design", color: "orange" })} />);
    const tag = screen.getByText("Design");
    expect(tag).toHaveAttribute("data-color", "orange");
    expect(tag.className).toContain("bg-(--label-orange)");
    expect(tag.className).toContain("text-(--label-orange-ink)");
  });
});

describe("Avatar", () => {
  it("shows initials and is named by the member's name, also as its tooltip", () => {
    render(<Avatar member={makeMember({ name: "Avery Quinn", color: "green" })} />);
    const avatar = screen.getByRole("img", { name: "Avery Quinn" });
    expect(avatar).toHaveTextContent("AQ");
    expect(avatar).toHaveAttribute("title", "Avery Quinn");
    expect(avatar).toHaveAttribute("data-color", "green");
  });
});

describe("AvatarStack", () => {
  const members = ["Ada One", "Bo Two", "Cy Three", "Di Four", "Ed Five"].map((name) =>
    makeMember({ name }),
  );

  it("shows at most three, then +N, and names the hidden ones for screen readers", () => {
    render(<AvatarStack members={members} />);
    const group = screen.getByRole("group", { name: "Assignees" });
    expect(within(group).getAllByRole("img")).toHaveLength(3);
    expect(group).toHaveTextContent("+2");
    expect(within(group).getByText("and 2 more: Di Four, Ed Five")).toHaveClass("sr-only");
  });

  it("shows no count at three or fewer, and nothing at all for none", () => {
    const { container, rerender } = render(<AvatarStack members={members.slice(0, 3)} />);
    expect(screen.getByRole("group")).not.toHaveTextContent("+");
    rerender(<AvatarStack members={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("TaskCard labels and assignees", () => {
  const base = {
    previous: null,
    next: null,
    done: false,
    onMove: () => undefined,
    onOpen: () => undefined,
  };

  it("puts up to two label tags then +N before the key", () => {
    const labels = ["Bug", "Web", "Urgent fix"].map((name) => makeLabel({ name }));
    render(<TaskCard {...base} task={makeTask({ number: 7 })} labels={labels} />);
    const card = screen.getByRole("article");
    const top = within(card).getByText("Bug").closest("[data-slot=top]") as HTMLElement;
    expect(top.textContent).toMatch(/^BugWeb\+1and 1 more: Urgent fix.*7/);
    expect(within(card).queryByText("Urgent fix")).toBeNull();
  });

  it("puts the assignee avatars last in the bottom row", () => {
    const assignees = [makeMember({ name: "Ada One" })];
    render(
      <TaskCard {...base} task={makeTask({ due_date: "2099-06-01" })} assignees={assignees} />,
    );
    const avatar = screen.getByRole("img", { name: "Ada One" });
    const row = avatar.closest("[data-slot=meta]") as HTMLElement;
    expect(row.lastElementChild?.contains(avatar)).toBe(true);
  });

  it("renders no label or assignee wrappers when the task has none", () => {
    render(<TaskCard {...base} task={makeTask({})} />);
    expect(screen.queryByRole("group", { name: "Assignees" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Labels" })).toBeNull();
  });
});

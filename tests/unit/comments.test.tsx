import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommentComposer, CommentList } from "../../src/features/task/components/Comments";
import type { Comment } from "../../src/features/task/types";

const now = new Date(2026, 11, 7, 15, 30);
let nextId = 0;
const comment = (body: string, minutesAgo: number): Comment => {
  nextId += 1;
  const created = new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  return {
    id: `c${String(nextId)}`,
    task_id: "t1",
    user_id: "guest-1",
    body,
    created_at: created,
  };
};

describe("CommentList", () => {
  it("lists comments oldest first, each with a relative time and the exact time", () => {
    const newer = comment("Second", 5);
    const older = comment("First", 90);
    render(<CommentList comments={[newer, older]} now={now} />);
    const list = screen.getByRole("list", { name: "Comments" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("[data-body]")?.textContent)).toEqual([
      "First",
      "Second",
    ]);
    const time = items[1]?.querySelector("time") as HTMLElement;
    expect(time).toHaveAttribute("datetime", newer.created_at);
    expect(time).toHaveAttribute("title", "Dec 7, 2026, 3:25 PM");
    expect(time).toHaveTextContent("5 minutes ago");
    expect(time).toHaveTextContent("Dec 7, 2026, 3:25 PM");
  });

  it("renders markup as plain text and keeps line breaks", () => {
    render(
      <CommentList
        comments={[comment('<img src=x onerror="alert(1)"><b>hi</b>\nnext line', 1)]}
        now={now}
      />,
    );
    const body = document.querySelector("[data-body]") as HTMLElement;
    expect(body.textContent).toBe('<img src=x onerror="alert(1)"><b>hi</b>\nnext line');
    expect(body.querySelector("img, b")).toBeNull();
    expect(body.className).toContain("whitespace-pre-wrap");
  });

  it("says so when there are no comments", () => {
    render(<CommentList comments={[]} now={now} />);
    expect(screen.getByText("No comments yet.")).toBeInTheDocument();
  });
});

describe("CommentComposer", () => {
  const field = () => screen.getByRole("textbox", { name: "Comment" });

  function renderComposer(platform: "mac" | "other" = "other") {
    const onSend = vi.fn();
    render(<CommentComposer onSend={onSend} platform={platform} />);
    return onSend;
  }

  it("sends with Ctrl+Enter, trimmed, once, and clears the field", () => {
    const onSend = renderComposer();
    fireEvent.change(field(), { target: { value: "  Looks good\nShip it  " } });
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("Looks good\nShip it");
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it("sends with Cmd+Enter and names the shortcut for the platform", () => {
    const onSend = renderComposer("mac");
    expect(screen.getByText("⌘ Enter to send")).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: "Done" } });
    fireEvent.keyDown(field(), { key: "Enter", metaKey: true });
    expect(onSend).toHaveBeenCalledWith("Done");
  });

  it("names Ctrl Enter elsewhere", () => {
    renderComposer("other");
    expect(screen.getByText("Ctrl Enter to send")).toBeInTheDocument();
  });

  it("Enter alone makes a new line rather than sending", () => {
    const onSend = renderComposer();
    fireEvent.change(field(), { target: { value: "Line" } });
    const notPrevented = fireEvent.keyDown(field(), { key: "Enter" });
    expect(notPrevented).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("never sends whitespace, by shortcut or button", () => {
    const onSend = renderComposer();
    fireEvent.change(field(), { target: { value: "  \n " } });
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends with the button", () => {
    const onSend = renderComposer();
    fireEvent.change(field(), { target: { value: "Via button" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("Via button");
  });

  it("shows a count near the limit and refuses past it, keeping the text", () => {
    const onSend = renderComposer();
    fireEvent.change(field(), { target: { value: "x".repeat(3800) } });
    expect(screen.queryByText(/\/4000/)).toBeNull();
    fireEvent.change(field(), { target: { value: "x".repeat(3900) } });
    expect(screen.getByText("3900/4000")).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: "x".repeat(4001) } });
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
    expect(onSend).not.toHaveBeenCalled();
    expect(field()).toHaveValue("x".repeat(4001));
    expect(field()).toHaveAccessibleDescription(/Use 4000 characters or fewer/);
  });
});

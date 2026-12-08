import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommentComposer, CommentList } from "../../src/features/task/components/Comments";
import { DescriptionField } from "../../src/features/task/components/DescriptionField";
import type { SectionLoad } from "../../src/features/task/components/sectionLoad";
import { Subtasks } from "../../src/features/task/components/Subtasks";
import { UNSAVABLE_TEXT } from "../../src/features/task/data/schemas";
import type { Subtask } from "../../src/features/task/types";

const loading = (): SectionLoad => ({ isPending: true, error: null, onRetry: vi.fn() });
const failed = (message: string): SectionLoad => ({
  isPending: false,
  error: message,
  onRetry: vi.fn(),
});

const record: Subtask = {
  id: "s1",
  task_id: "t1",
  user_id: "guest-1",
  title: "Record",
  is_done: false,
  position: 1000,
  created_at: "2026-12-01T00:00:00Z",
};

function renderSubtasks(props: Partial<Parameters<typeof Subtasks>[0]> = {}) {
  const calls = {
    onAdd: vi.fn(() => "sent" as const),
    onToggle: vi.fn(),
    onRename: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
  };
  render(<Subtasks subtasks={[]} {...calls} {...props} />);
  return calls;
}

const addField = () => screen.getByRole("textbox", { name: "New subtask" });

function add(title: string) {
  fireEvent.change(addField(), { target: { value: title } });
  fireEvent.submit(addField().closest("form") as HTMLFormElement);
}

describe("the Subtasks section's states", () => {
  it("says it is loading in the list's place, and cannot be added to yet", () => {
    renderSubtasks({ load: loading() });
    expect(screen.getByText("Loading subtasks…")).toBeInTheDocument();
    expect(addField()).toBeDisabled();
  });

  it("says a failed load with a Retry that reads again", () => {
    const load = failed("Could not load the subtasks. Try again in a moment.");
    renderSubtasks({ load });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the subtasks.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(load.onRetry).toHaveBeenCalledTimes(1);
    expect(addField()).toBeDisabled();
  });

  it("says when there are none once loaded", () => {
    renderSubtasks({ load: { isPending: false, error: null, onRetry: vi.fn() } });
    expect(screen.queryByText("Loading subtasks…")).toBeNull();
    expect(addField()).toBeEnabled();
  });

  it("keeps a title the database cannot store and says why at the field", () => {
    const onAdd = vi.fn(() => "unsavable" as const);
    renderSubtasks({ onAdd });
    // A lone surrogate: a text input drops U+0000 itself.
    add("Bad\uD800title");
    // Refused by the name check before the write is asked.
    expect(onAdd).not.toHaveBeenCalled();
    expect(addField()).toHaveValue("Bad\uD800title");
    expect(addField()).toHaveAccessibleDescription(UNSAVABLE_TEXT);
  });

  it("keeps the title when the add is refused", () => {
    renderSubtasks({ onAdd: vi.fn(() => "refused" as const) });
    add("Outline");
    expect(addField()).toHaveValue("Outline");
  });

  it("clears the field once the add is sent", () => {
    renderSubtasks();
    add("Outline");
    expect(addField()).toHaveValue("");
  });

  it("checks a rename before sending it and says why at the field", () => {
    const checkTitle = vi.fn((title: string) => (/\p{Cs}/u.test(title) ? UNSAVABLE_TEXT : null));
    const { onRename } = renderSubtasks({ subtasks: [record], checkTitle });
    fireEvent.click(screen.getByRole("button", { name: "Rename Record" }));
    const field = screen.getByRole("textbox", { name: "Rename Record" });
    fireEvent.change(field, { target: { value: "Bad\uD800" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(onRename).not.toHaveBeenCalled();
    expect(field).toHaveAccessibleDescription(UNSAVABLE_TEXT);
    expect(field).toHaveValue("Bad\uD800");
  });
});

describe("the comments' states", () => {
  it("says the list is loading or failed, with Retry", () => {
    const { rerender } = render(<CommentList comments={[]} load={loading()} />);
    expect(screen.getByText("Loading comments…")).toBeInTheDocument();
    expect(screen.queryByText("No comments yet.")).toBeNull();
    const load = failed("Could not load the comments. Check your connection, then try again.");
    rerender(<CommentList comments={[]} load={load} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Check your connection");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(load.onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("the comment composer", () => {
  const field = () => screen.getByRole("textbox", { name: "Comment" });
  const type = (text: string) => {
    fireEvent.change(field(), { target: { value: text } });
  };
  const sendNow = () => {
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
  };

  it("keeps a comment the database cannot store and says why at the field", () => {
    render(<CommentComposer onSend={() => "unsavable"} platform="other" />);
    type("Bad\u0000body");
    sendNow();
    expect(field()).toHaveValue("Bad\u0000body");
    expect(field()).toHaveAccessibleDescription(new RegExp(UNSAVABLE_TEXT.slice(0, 20)));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    type("Fine now");
    expect(screen.queryByText(UNSAVABLE_TEXT)).toBeNull();
  });

  it("never sends a comment the database cannot store, and says why at the field", () => {
    const onSend = vi.fn(() => "sent" as const);
    render(<CommentComposer onSend={onSend} platform="other" />);
    type("Bad\u0000body");
    sendNow();
    expect(onSend).not.toHaveBeenCalled();
    expect(field()).toHaveValue("Bad\u0000body");
    expect(field()).toHaveAccessibleDescription(new RegExp(UNSAVABLE_TEXT.slice(0, 20)));
  });

  it("keeps the text when the send is refused", () => {
    render(<CommentComposer onSend={() => "refused"} platform="other" />);
    type("Later");
    sendNow();
    expect(field()).toHaveValue("Later");
  });

  it("shows a failed comment as its own block, with Retry and Discard", () => {
    const failedComment = { body: "Looks good", onRetry: vi.fn(), onDiscard: vi.fn() };
    render(<CommentComposer onSend={() => "sent"} failed={failedComment} platform="other" />);
    const block = screen.getByRole("alert");
    expect(block).toHaveTextContent("This comment was not sent.");
    expect(block).toHaveTextContent("Looks good");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(failedComment.onRetry).toHaveBeenCalledTimes(1);
    expect(failedComment.onDiscard).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue("");
  });

  it("never overwrites new typing when a send fails", () => {
    const { rerender } = render(<CommentComposer onSend={() => "sent"} platform="other" />);
    type("First");
    sendNow();
    type("Second, still typing");
    const failedComment = { body: "First", onRetry: vi.fn(), onDiscard: vi.fn() };
    rerender(<CommentComposer onSend={() => "sent"} failed={failedComment} platform="other" />);
    expect(field()).toHaveValue("Second, still typing");
    expect(screen.getByRole("alert")).toHaveTextContent("First");
  });

  it("leaves an empty composer empty when a send fails", () => {
    const { rerender } = render(<CommentComposer onSend={() => "sent"} platform="other" />);
    type("First");
    sendNow();
    const failedComment = { body: "First", onRetry: vi.fn(), onDiscard: vi.fn() };
    rerender(<CommentComposer onSend={() => "sent"} failed={failedComment} platform="other" />);
    expect(field()).toHaveValue("");
  });

  it("keeps a failed comment usable while the comments cannot be added to", () => {
    const failedComment = { body: "Looks good", onRetry: vi.fn(), onDiscard: vi.fn() };
    render(
      <CommentComposer onSend={() => "sent"} disabled failed={failedComment} platform="other" />,
    );
    expect(field()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Looks good");
    const discard = screen.getByRole("button", { name: "Discard" });
    expect(discard).toBeEnabled();
    fireEvent.click(discard);
    expect(failedComment.onDiscard).toHaveBeenCalledTimes(1);
  });
});

describe("the description field", () => {
  const field = () => screen.getByRole("textbox", { name: "Description" });

  it("keeps a description the database cannot store, unsent, and says why under it", () => {
    const onCommit = vi.fn();
    render(<DescriptionField description="Scope" onCommit={onCommit} />);
    fireEvent.change(field(), { target: { value: "Bad\uD800text" } });
    fireEvent.blur(field());

    expect(onCommit).not.toHaveBeenCalled();
    expect(field()).toHaveValue("Bad\uD800text");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAccessibleDescription(UNSAVABLE_TEXT);

    fireEvent.change(field(), { target: { value: "Good text" } });
    expect(screen.queryByText(UNSAVABLE_TEXT)).toBeNull();
    expect(field()).not.toHaveAttribute("aria-invalid");
    fireEvent.blur(field());
    expect(onCommit).toHaveBeenCalledWith("Good text");
  });

  it("keeps a changed description over 4000 characters, unsent, and says why", () => {
    const onCommit = vi.fn();
    render(<DescriptionField description="Scope" onCommit={onCommit} />);
    fireEvent.change(field(), { target: { value: "😀".repeat(4001) } });
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAccessibleDescription("Use 4000 characters or fewer.");
    fireEvent.blur(field());
    expect(onCommit).not.toHaveBeenCalled();
    expect(field()).toHaveValue("😀".repeat(4001));

    fireEvent.change(field(), { target: { value: "😀".repeat(4000) } });
    expect(field()).not.toHaveAttribute("aria-invalid");
    fireEvent.blur(field());
    expect(onCommit).toHaveBeenCalledWith("😀".repeat(4000));
  });

  it("counts the text as sent, untrimmed", () => {
    const onCommit = vi.fn();
    render(<DescriptionField description="Scope" onCommit={onCommit} />);
    fireEvent.change(field(), { target: { value: `${"x".repeat(4000)} ` } });
    fireEvent.blur(field());
    expect(onCommit).not.toHaveBeenCalled();
    expect(field()).toHaveAccessibleDescription("Use 4000 characters or fewer.");
  });

  it("shows a description saved before the cap in full, with no message until it is edited", () => {
    const onCommit = vi.fn();
    const long = "y".repeat(5000);
    render(<DescriptionField description={long} onCommit={onCommit} />);
    expect(field()).toHaveValue(long);
    expect(field()).not.toHaveAttribute("aria-invalid");
    fireEvent.blur(field());
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.change(field(), { target: { value: "y".repeat(4500) } });
    expect(field()).toHaveAccessibleDescription("Use 4000 characters or fewer.");
    fireEvent.blur(field());
    expect(onCommit).not.toHaveBeenCalled();
    expect(field()).toHaveValue("y".repeat(4500));

    fireEvent.change(field(), { target: { value: "y".repeat(3000) } });
    fireEvent.blur(field());
    expect(onCommit).toHaveBeenCalledWith("y".repeat(3000));
  });

  it("shows no message, and keeps its place, when there is nothing to say", () => {
    render(<DescriptionField description="Scope" onCommit={vi.fn()} />);
    expect(field()).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(UNSAVABLE_TEXT)).toBeNull();
  });
});

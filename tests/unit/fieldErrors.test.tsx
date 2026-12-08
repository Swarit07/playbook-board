import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { InlineRename } from "../../src/components/InlineRename";
import { CommentComposer } from "../../src/features/task/components/Comments";
import { DescriptionField } from "../../src/features/task/components/DescriptionField";
import { Subtasks } from "../../src/features/task/components/Subtasks";
import { AddMemberForm } from "../../src/features/team/components/AddMemberForm";
import { UNSAVABLE_TEXT } from "../../src/lib/storable";
import { expectSaidOnce, recordAnnouncements, timesSaid } from "./helpers/liveRegions";

/*
 * Each field says its refusal once through a polite live region, keeps it tied to the field with
 * aria-describedby and aria-invalid, does not say it again when the form is sent again with the
 * same error, and is silent when the error clears.
 */

/** A lone surrogate: a text input drops U+0000 itself, so this is the unsavable character used. */
const BAD = "Bad\uD800name";

const submit = (field: HTMLElement) => {
  fireEvent.submit(field.closest("form") as HTMLFormElement);
};

async function expectTiedAndSaidOnce(field: HTMLElement, message: string, again: () => void) {
  expect(field).toHaveAttribute("aria-invalid", "true");
  // The comment field's description also names its send shortcut, after the error.
  expect(field.getAttribute("aria-describedby")?.split(" ")[0]).toBe(
    screen.getByText(message, { selector: "p" }).id,
  );
  await expectSaidOnce(message);
  again();
  expect(await timesSaid(message)).toBe(1);
}

/** Fixes the text (and, where the error stays until then, sends it): the error goes silently. */
async function expectClearsSilently(field: HTMLElement, message: string, resend = false) {
  fireEvent.change(field, { target: { value: "Fine" } });
  if (resend) submit(field);
  expect(field).not.toHaveAttribute("aria-invalid");
  expect(screen.queryByText(message)).toBeNull();
  expect(await timesSaid(message)).toBe(1);
}

describe("the Team section's Name field", () => {
  const field = () => screen.getByRole("textbox", { name: "Name" });

  it.each([
    ["", "Enter a name."],
    ["x".repeat(61), "Use 60 characters or fewer."],
    [BAD, UNSAVABLE_TEXT],
  ])("says a refusal of %j once", async (value, message) => {
    render(<AddMemberForm onAdd={vi.fn()} nameRef={createRef()} />);
    recordAnnouncements();
    fireEvent.change(field(), { target: { value } });
    submit(field());
    await expectTiedAndSaidOnce(field(), message, () => {
      submit(field());
    });
    await expectClearsSilently(field(), message, true);
  });
});

describe("a rename", () => {
  const field = () => screen.getByRole("textbox", { name: "Rename Ada" });

  it.each([
    ["x".repeat(61), "Use 60 characters or fewer."],
    [BAD, UNSAVABLE_TEXT],
  ])("says a refusal of %j once", async (value, message) => {
    const onDone = vi.fn();
    render(<InlineRename name="Ada" max={60} onSave={vi.fn()} onDone={onDone} />);
    recordAnnouncements();
    fireEvent.change(field(), { target: { value } });
    submit(field());
    await expectTiedAndSaidOnce(field(), message, () => {
      submit(field());
    });
    // A good name closes the form, which takes the error with it.
    fireEvent.change(field(), { target: { value: "Ada Lee" } });
    submit(field());
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("the subtask add field", () => {
  const field = () => screen.getByRole("textbox", { name: "New subtask" });

  it.each([
    ["x".repeat(201), "Use 200 characters or fewer."],
    [BAD, UNSAVABLE_TEXT],
  ])("says a refusal of %j once", async (value, message) => {
    render(
      <Subtasks
        subtasks={[]}
        onAdd={vi.fn(() => "sent" as const)}
        onToggle={vi.fn()}
        onRename={vi.fn()}
        onRemove={vi.fn()}
        onMove={vi.fn()}
      />,
    );
    recordAnnouncements();
    fireEvent.change(field(), { target: { value } });
    submit(field());
    await expectTiedAndSaidOnce(field(), message, () => {
      submit(field());
    });
  });
});

describe("the comment composer", () => {
  const field = () => screen.getByRole("textbox", { name: "Comment" });
  const send = () => {
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
  };

  it("says an unsavable comment once", async () => {
    render(<CommentComposer onSend={vi.fn(() => "sent" as const)} platform="other" />);
    recordAnnouncements();
    fireEvent.change(field(), { target: { value: BAD } });
    send();
    await expectTiedAndSaidOnce(field(), UNSAVABLE_TEXT, send);
    await expectClearsSilently(field(), UNSAVABLE_TEXT);
  });

  it("says a comment over the limit once, as it goes over", async () => {
    render(<CommentComposer onSend={vi.fn(() => "sent" as const)} platform="other" />);
    recordAnnouncements();
    const message = "Use 4000 characters or fewer.";
    fireEvent.change(field(), { target: { value: "x".repeat(4001) } });
    fireEvent.change(field(), { target: { value: "x".repeat(4002) } });
    await expectTiedAndSaidOnce(field(), message, send);
    await expectClearsSilently(field(), message);
  });
});

describe("the description", () => {
  const field = () => screen.getByRole("textbox", { name: "Description" });

  it("says an unsavable description once", async () => {
    render(<DescriptionField description="Scope" onCommit={vi.fn()} />);
    recordAnnouncements();
    fireEvent.change(field(), { target: { value: BAD } });
    fireEvent.blur(field());
    await expectTiedAndSaidOnce(field(), UNSAVABLE_TEXT, () => {
      fireEvent.blur(field());
    });
    await expectClearsSilently(field(), UNSAVABLE_TEXT);
  });
});

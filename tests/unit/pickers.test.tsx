import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LabelPicker } from "../../src/features/labels/components/LabelPicker";
import { AssigneePicker } from "../../src/features/task/components/AssigneePicker";
import type { Member } from "../../src/features/team/types";
import { UNSAVABLE_TEXT } from "../../src/lib/storable";
import { makeLabel, makeMember } from "./helpers/people";

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code, code });
};

const ada = makeMember({ name: "Ada One" });
const bo = makeMember({ name: "Bo Two" });

function renderAssignees(members: Member[], selectedIds: string[] = []) {
  const handlers = { onChange: vi.fn(), onCreate: vi.fn() };
  render(<AssigneePicker members={members} selectedIds={selectedIds} {...handlers} />);
  return handlers;
}

async function openByKeyboard(name: RegExp) {
  const trigger = screen.getByRole("combobox", { name });
  trigger.focus();
  key(trigger, "ArrowDown");
  const search = await screen.findByRole("combobox", { name: "Search assignees" });
  await settled();
  return { trigger, search };
}

describe("AssigneePicker", () => {
  it("names the trigger by the chosen people, or none", () => {
    renderAssignees([ada, bo], [bo.id]);
    expect(screen.getByRole("combobox", { name: "Assignees: Bo Two" })).toBeInTheDocument();
  });

  it("opens by keyboard with the search focused, and lists the team", async () => {
    renderAssignees([ada, bo]);
    const { search } = await openByKeyboard(/^Assignees: none/);
    expect(search).toHaveFocus();
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "AOAda One",
      "BTBo Two",
    ]);
  });

  it("filters by the search and toggles with Enter, staying open", async () => {
    const { onChange } = renderAssignees([ada, bo], [ada.id]);
    const { search } = await openByKeyboard(/^Assignees: Ada One/);
    fireEvent.change(search, { target: { value: "bo" } });
    await settled();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onChange).toHaveBeenCalledWith([ada.id, bo.id]);
    expect(screen.getByRole("combobox", { name: "Search assignees" })).toBeInTheDocument();
  });

  it("shows the chosen ones with a check and aria-selected, and Enter on one removes it", async () => {
    const { onChange } = renderAssignees([ada, bo], [ada.id]);
    const { search } = await openByKeyboard(/^Assignees: Ada One/);
    const option = screen.getByRole("option", { name: /Ada One/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    expect(option.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("option", { name: /Bo Two/ }).querySelector("svg")).toBeNull();
    // The popup opens on the chosen entry.
    expect(search.getAttribute("aria-activedescendant")).toBe(option.id);
    key(search, "Enter");
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("offers to create a name nothing matches, and creates it with Enter", async () => {
    const { onCreate, onChange } = renderAssignees([ada]);
    const { search } = await openByKeyboard(/^Assignees/);
    fireEvent.change(search, { target: { value: "  Cy Three " } });
    await settled();
    expect(screen.getByText("No matches.")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: 'Create "Cy Three"' })).toBeInTheDocument();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onCreate).toHaveBeenCalledWith("Cy Three");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("offers no create while the search matches a name, in any case", async () => {
    renderAssignees([ada]);
    const { search } = await openByKeyboard(/^Assignees/);
    fireEvent.change(search, { target: { value: "ADA" } });
    await settled();
    expect(screen.queryByRole("option", { name: /Create/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Ada One/ })).toBeInTheDocument();
  });

  it("will not create a name over the limit", async () => {
    const { onCreate } = renderAssignees([]);
    const { search } = await openByKeyboard(/^Assignees/);
    fireEvent.change(search, { target: { value: "x".repeat(61) } });
    await settled();
    const option = screen.getByRole("option", { name: "Names are up to 60 characters" });
    expect(option).toHaveAttribute("aria-disabled", "true");
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("will not create a name the database cannot store, and says why", async () => {
    const { onCreate } = renderAssignees([]);
    const { search } = await openByKeyboard(/^Assignees/);
    fireEvent.change(search, { target: { value: "Ada \uD800" } });
    await settled();
    const option = screen.getByRole("option", { name: UNSAVABLE_TEXT });
    expect(option).toHaveAttribute("aria-disabled", "true");
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("says when there is no team yet", async () => {
    renderAssignees([]);
    await openByKeyboard(/^Assignees/);
    expect(screen.getByText(/No team members yet/)).toBeInTheDocument();
  });

  it("Escape closes and returns focus to the trigger", async () => {
    renderAssignees([ada]);
    const { trigger, search } = await openByKeyboard(/^Assignees/);
    key(search, "Escape");
    await waitFor(() => {
      expect(screen.queryByRole("combobox", { name: "Search assignees" })).toBeNull();
    });
    await settled();
    expect(trigger).toHaveFocus();
  });

  it("shows avatars of the chosen people on the trigger", () => {
    renderAssignees([ada, bo], [ada.id, bo.id]);
    const trigger = screen.getByRole("combobox", { name: /^Assignees/ });
    expect(within(trigger).getByText("AO")).toBeInTheDocument();
  });
});

describe("a picker that cannot be used yet", () => {
  const noop = () => undefined;

  it.each([
    ["loading", "Loading…"],
    ["unavailable", "Unavailable"],
  ] as const)(
    "says %s in its name and in words, disabled, and does not open",
    async (status, words) => {
      render(
        <AssigneePicker
          members={[ada]}
          selectedIds={[ada.id]}
          onChange={noop}
          onCreate={noop}
          status={status}
        />,
      );
      const trigger = screen.getByRole("combobox", { name: `Assignees: ${status}` });
      // Still announced, with its state in words rather than color.
      expect(trigger).toHaveTextContent(words);
      expect(trigger).toBeDisabled();
      trigger.focus();
      key(trigger, "ArrowDown");
      fireEvent.click(trigger);
      await settled();
      expect(screen.queryByRole("combobox", { name: "Search assignees" })).toBeNull();
    },
  );

  it.each(["loading", "unavailable"] as const)(
    "disables the label picker and Edit labels while %s",
    (status) => {
      render(
        <LabelPicker
          labels={[makeLabel({ name: "Bug" })]}
          selectedIds={[]}
          onChange={noop}
          onCreate={noop}
          onRename={noop}
          onRecolor={noop}
          onDelete={noop}
          status={status}
        />,
      );
      expect(screen.getByRole("combobox", { name: `Labels: ${status}` })).toBeDisabled();
      // Its name says why, like the picker's.
      expect(screen.getByRole("button", { name: `Edit labels: ${status}` })).toBeDisabled();
    },
  );

  it("works as usual with no status", () => {
    render(<AssigneePicker members={[ada]} selectedIds={[]} onChange={noop} onCreate={noop} />);
    expect(screen.getByRole("combobox", { name: "Assignees: none" })).toBeEnabled();
  });
});

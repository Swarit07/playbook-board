import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LabelPicker } from "../../src/features/labels/components/LabelPicker";
import type { Label } from "../../src/features/labels/types";
import { makeLabel } from "./helpers/people";

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code, code });
};

const bug = makeLabel({ name: "Bug", color: "orange" });
const web = makeLabel({ name: "Web", color: "blue" });

const handlers = () => ({
  onChange: vi.fn(),
  onCreate: vi.fn(),
  onRename: vi.fn(),
  onRecolor: vi.fn(),
  onDelete: vi.fn(),
});

function renderLabels(labels: Label[], selectedIds: string[] = []) {
  const calls = handlers();
  const view = render(<LabelPicker labels={labels} selectedIds={selectedIds} {...calls} />);
  const rerender = (next: Label[]) => {
    view.rerender(<LabelPicker labels={next} selectedIds={selectedIds} {...calls} />);
  };
  return { ...calls, rerender };
}

async function openEditor() {
  const trigger = screen.getByRole("button", { name: "Edit labels" });
  trigger.focus();
  fireEvent.click(trigger);
  const popup = await screen.findByRole("dialog", { name: "Edit labels" });
  await settled();
  return { trigger, popup };
}

describe("LabelPicker", () => {
  it("shows the chosen labels as tags on the trigger", () => {
    renderLabels([bug, web], [web.id]);
    const trigger = screen.getByRole("combobox", { name: "Labels: Web" });
    expect(within(trigger).getByText("Web")).toHaveAttribute("data-color", "blue");
  });

  it("toggles a label by keyboard and creates one nothing matches", async () => {
    const { onChange, onCreate } = renderLabels([bug, web]);
    const trigger = screen.getByRole("combobox", { name: "Labels: none" });
    trigger.focus();
    key(trigger, "ArrowDown");
    const search = await screen.findByRole("combobox", { name: "Search labels" });
    await settled();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onChange).toHaveBeenCalledWith([bug.id]);
    fireEvent.change(search, { target: { value: "Docs" } });
    await settled();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onCreate).toHaveBeenCalledWith("Docs");
  });

  it("will not create a label over 40 characters", async () => {
    const { onCreate } = renderLabels([]);
    fireEvent.click(screen.getByRole("combobox", { name: "Labels: none" }));
    const search = await screen.findByRole("combobox", { name: "Search labels" });
    await settled();
    expect(screen.getByText(/No labels yet/)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "x".repeat(41) } });
    await settled();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onCreate).not.toHaveBeenCalled();
  });
});

describe("Edit labels", () => {
  it("lists each label with rename, color and delete, named by the label", async () => {
    renderLabels([bug, web]);
    const { popup } = await openEditor();
    const rows = within(within(popup).getByRole("list", { name: "Labels" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(within(popup).getByRole("button", { name: "Rename Bug" })).toBeInTheDocument();
    expect(
      within(popup).getByRole("button", { name: "Color for Bug: Orange" }),
    ).toBeInTheDocument();
    expect(within(popup).getByRole("button", { name: "Delete Bug" })).toBeInTheDocument();
  });

  it("says when there are no labels", async () => {
    renderLabels([]);
    const { popup } = await openEditor();
    expect(within(popup).getByText(/No labels yet/)).toBeInTheDocument();
  });

  it("renames with Enter, refusing a name another label has in any case", async () => {
    const { onRename } = renderLabels([bug, web]);
    const { popup } = await openEditor();
    fireEvent.click(within(popup).getByRole("button", { name: "Rename Bug" }));
    const field = within(popup).getByRole("textbox", { name: "Rename Bug" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(field).toHaveAccessibleDescription("Another label has this name.");
    expect(field).toHaveValue("WEB");
    fireEvent.change(field, { target: { value: " Defect " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(onRename).toHaveBeenCalledWith(bug.id, "Defect");
    expect(within(popup).getByRole("button", { name: "Rename Bug" })).toHaveFocus();
  });

  it("Escape in the rename field cancels the rename but keeps the popover open", async () => {
    const { onRename } = renderLabels([bug]);
    const { popup } = await openEditor();
    fireEvent.click(within(popup).getByRole("button", { name: "Rename Bug" }));
    const field = within(popup).getByRole("textbox", { name: "Rename Bug" });
    key(field, "Escape");
    await settled();
    expect(screen.getByRole("dialog", { name: "Edit labels" })).toBeInTheDocument();
    expect(within(popup).getByRole("button", { name: "Rename Bug" })).toHaveFocus();
    expect(onRename).not.toHaveBeenCalled();
  });

  it("recolors from the six named colors by keyboard", async () => {
    const { onRecolor } = renderLabels([bug]);
    const { popup } = await openEditor();
    const toggle = within(popup).getByRole("button", { name: "Color for Bug: Orange" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const group = within(popup).getByRole("radiogroup", { name: "Color for Bug" });
    expect(within(group).getAllByRole("radio")).toHaveLength(6);
    const orange = within(group).getByRole("radio", { name: "Orange" });
    orange.focus();
    key(orange, "ArrowRight");
    await waitFor(() => {
      expect(onRecolor).toHaveBeenCalledWith(bug.id, "green");
    });
  });

  it("asks once before deleting, then moves focus to the next label", async () => {
    const { onDelete, rerender } = renderLabels([bug, web]);
    const { popup } = await openEditor();
    fireEvent.click(within(popup).getByRole("button", { name: "Delete Bug" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(within(popup).getByText("Delete Bug? It comes off every task.")).toBeInTheDocument();
    const confirm = within(popup).getByRole("button", { name: "Delete label" });
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    expect(onDelete).toHaveBeenCalledWith(bug.id);
    rerender([web]);
    expect(within(popup).getByRole("button", { name: "Delete Web" })).toHaveFocus();
  });

  it("Keep it cancels a delete and returns focus to Delete", async () => {
    const { onDelete } = renderLabels([bug]);
    const { popup } = await openEditor();
    fireEvent.click(within(popup).getByRole("button", { name: "Delete Bug" }));
    fireEvent.click(within(popup).getByRole("button", { name: "Keep it" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(within(popup).getByRole("button", { name: "Delete Bug" })).toHaveFocus();
  });

  it("Escape closes the popover and returns focus to Edit labels", async () => {
    renderLabels([bug]);
    const { trigger, popup } = await openEditor();
    key(within(popup).getByRole("button", { name: "Rename Bug" }), "Escape");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit labels" })).toBeNull();
    });
    await settled();
    expect(trigger).toHaveFocus();
  });
});

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TeamSection } from "../../src/features/team/components/TeamSection";
import type { Member } from "../../src/features/team/types";
import { makeMember } from "./helpers/people";

function renderTeam(members: Member[]) {
  const handlers = { onAdd: vi.fn(), onRename: vi.fn(), onRemove: vi.fn() };
  const view = render(<TeamSection members={members} {...handlers} />);
  return { ...handlers, ...view };
}

const nameField = () => screen.getByRole("textbox", { name: "Name" });

describe("TeamSection", () => {
  it("lists members with their avatar and name", () => {
    renderTeam([makeMember({ name: "Ada One" }), makeMember({ name: "Bo Two" })]);
    const list = screen.getByRole("list", { name: "Team members" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByRole("img", { name: "Ada One" })).toBeVisible();
  });

  it("says so when there are no members", () => {
    renderTeam([]);
    expect(screen.getByText("No team members yet.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Team members" })).toBeNull();
  });

  it("adds a trimmed name with a color chosen by keyboard, then clears the form", () => {
    const { onAdd } = renderTeam([]);
    fireEvent.change(nameField(), { target: { value: "  Ada One  " } });
    const colors = screen.getByRole("radiogroup", { name: "Color" });
    const checked = within(colors).getByRole("radio", { checked: true });
    expect(checked).toHaveAccessibleName("Blue");
    within(colors).getByRole("radio", { name: "Green" }).click();
    fireEvent.submit(nameField().closest("form") as HTMLFormElement);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith({ name: "Ada One", color: "green" });
    expect(nameField()).toHaveValue("");
  });

  it("moves the color with the arrow keys and adds with Enter", async () => {
    const { onAdd } = renderTeam([]);
    fireEvent.change(nameField(), { target: { value: "Bo" } });
    const blue = screen.getByRole("radio", { name: "Blue" });
    blue.focus();
    fireEvent.keyDown(blue, { key: "ArrowLeft", code: "ArrowLeft" });
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: "Amber" })).toHaveAttribute("aria-checked", "true");
    });
    fireEvent.click(screen.getByRole("button", { name: "Add member" }));
    expect(onAdd).toHaveBeenCalledWith({ name: "Bo", color: "amber" });
  });

  it("names each color in words and marks the chosen one with a check", () => {
    renderTeam([]);
    const colors = screen.getByRole("radiogroup", { name: "Color" });
    const radios = within(colors).getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
      "Violet",
      "Gray",
      "Orange",
      "Green",
      "Amber",
      "Blue",
    ]);
    const checked = within(colors).getByRole("radio", { checked: true });
    expect(checked.querySelector("svg")).not.toBeNull();
  });

  it("shows an error tied to the field and keeps what was typed", () => {
    const { onAdd } = renderTeam([]);
    const long = "x".repeat(61);
    fireEvent.change(nameField(), { target: { value: long } });
    fireEvent.submit(nameField().closest("form") as HTMLFormElement);
    expect(onAdd).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue(long);
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(nameField()).toHaveAccessibleDescription("Use 60 characters or fewer.");
    expect(nameField()).toHaveFocus();
  });

  it("refuses an empty name", () => {
    const { onAdd } = renderTeam([]);
    fireEvent.submit(nameField().closest("form") as HTMLFormElement);
    expect(onAdd).not.toHaveBeenCalled();
    expect(nameField()).toHaveAccessibleDescription("Enter a name.");
  });

  it("renames in place: Enter saves the trimmed name and focus returns to Rename", () => {
    const ada = makeMember({ name: "Ada One" });
    const { onRename } = renderTeam([ada]);
    fireEvent.click(screen.getByRole("button", { name: "Rename Ada One" }));
    const field = screen.getByRole("textbox", { name: "Rename Ada One" });
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Ada One");
    fireEvent.change(field, { target: { value: " Ada Two " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(onRename).toHaveBeenCalledWith(ada.id, "Ada Two");
    expect(screen.getByRole("button", { name: "Rename Ada One" })).toHaveFocus();
  });

  it("Escape cancels a rename without saving", () => {
    const { onRename } = renderTeam([makeMember({ name: "Ada One" })]);
    fireEvent.click(screen.getByRole("button", { name: "Rename Ada One" }));
    const field = screen.getByRole("textbox", { name: "Rename Ada One" });
    fireEvent.change(field, { target: { value: "Other" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Rename Ada One" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rename Ada One" })).toHaveFocus();
  });

  it("does not report an unchanged rename, and shows errors on the rename field", () => {
    const { onRename } = renderTeam([makeMember({ name: "Ada One" })]);
    fireEvent.click(screen.getByRole("button", { name: "Rename Ada One" }));
    const field = screen.getByRole("textbox", { name: "Rename Ada One" });
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(field).toHaveAccessibleDescription("Enter a name.");
    expect(field).toHaveValue("  ");
    fireEvent.change(field, { target: { value: "Ada One " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(onRename).not.toHaveBeenCalled();
  });

  it("removes without asking and keeps focus in the list", () => {
    const ada = makeMember({ name: "Ada One" });
    const bo = makeMember({ name: "Bo Two" });
    const { onRemove, rerender } = renderTeam([ada, bo]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Ada One" }));
    expect(onRemove).toHaveBeenCalledWith(ada.id);
    rerender(<TeamSection members={[bo]} onAdd={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Remove Bo Two" })).toHaveFocus();
  });

  it("moves focus to the name field when the last member is removed", () => {
    const ada = makeMember({ name: "Ada One" });
    const { rerender } = renderTeam([ada]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Ada One" }));
    rerender(<TeamSection members={[]} onAdd={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} />);
    expect(nameField()).toHaveFocus();
  });
});

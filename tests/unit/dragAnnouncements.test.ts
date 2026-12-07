import { describe, expect, it } from "vitest";
import {
  announceCancel,
  announceDrop,
  announceLift,
  announceMove,
  DRAG_INSTRUCTIONS,
} from "../../src/features/board/components/dragAnnouncements";

const spot = { title: "Fix login bug", column: "In Review", position: 2, total: 4 };

describe("drag announcements", () => {
  it("lift names the card and where it is", () => {
    expect(announceLift(spot)).toBe("Picked up Fix login bug. In Review, position 2 of 4.");
  });

  it("move says where the card would land", () => {
    expect(announceMove(spot)).toBe("Fix login bug: In Review, position 2 of 4.");
  });

  it("drop uses the same form as the arrow buttons", () => {
    expect(announceDrop(spot, true)).toBe("Moved Fix login bug to In Review, position 2 of 4");
  });

  it("a drop in the same place says so", () => {
    expect(announceDrop(spot, false)).toBe(
      "Dropped Fix login bug back in In Review, position 2 of 4",
    );
  });

  it("cancel says the card went back", () => {
    expect(announceCancel(spot)).toBe(
      "Cancelled. Fix login bug is back in In Review, position 2 of 4.",
    );
  });

  it("instructions explain the keyboard path once", () => {
    expect(DRAG_INSTRUCTIONS).toMatch(/Space/);
    expect(DRAG_INSTRUCTIONS).toMatch(/arrow keys/);
    expect(DRAG_INSTRUCTIONS).toMatch(/Escape/);
  });
});

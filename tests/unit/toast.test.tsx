import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "../../src/components/toast/Toaster";
import {
  TOAST_DURATION_MS,
  UNDO_TOAST_DURATION_MS,
  dismissAllToasts,
  showToast,
} from "../../src/components/toast/toastStore";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => {
    dismissAllToasts();
  });
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/**
 * The toast has closed: it is gone, or fading out, silent and out of reach, on its way. Its fade
 * is checked in its own test below.
 */
function expectClosed(text: string) {
  const element = screen.queryByText(text);
  if (element === null) return;
  const leaving = element.closest("[data-leaving]");
  expect(leaving, `"${text}" is still showing`).not.toBeNull();
  expect(leaving).toHaveAttribute("aria-hidden", "true");
  expect(leaving).toHaveAttribute("inert");
}

describe("Toaster", () => {
  it("announces success politely and errors assertively", () => {
    render(<Toaster />);
    act(() => {
      showToast({ tone: "success", message: "Task created." });
      showToast({ tone: "error", message: "Could not save the move." });
    });

    expect(screen.getByRole("status")).toHaveTextContent("Task created.");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save the move.");
    expect(screen.getByRole("region", { name: "Notifications" })).toBeInTheDocument();
  });

  it("shows a quiet toast without announcing it", () => {
    render(<Toaster />);
    act(() => {
      showToast({ tone: "error", message: "Could not save the change.", quiet: true });
    });

    expect(screen.getByText("Could not save the change.")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("disappears after 4.5 seconds, not before", () => {
    expect(TOAST_DURATION_MS).toBe(4500);
    render(<Toaster />);
    act(() => {
      showToast({ tone: "success", message: "Saved." });
    });

    advance(4499);
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    advance(1);
    expectClosed("Saved.");
  });

  it("pauses while hovered and resumes with the time that was left", () => {
    render(<Toaster />);
    act(() => {
      showToast({ tone: "success", message: "Saved." });
    });
    const toast = screen.getByRole("status");

    advance(3000);
    fireEvent.pointerEnter(toast);
    advance(10_000);
    expect(screen.getByText("Saved.")).toBeInTheDocument();

    fireEvent.pointerLeave(toast);
    advance(1499);
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    advance(1);
    expectClosed("Saved.");
  });

  it("pauses while focus is inside it", () => {
    const onAction = vi.fn();
    render(<Toaster />);
    act(() => {
      showToast({ tone: "error", message: "Failed.", action: { label: "Retry", onAction } });
    });
    const retry = screen.getByRole("button", { name: "Retry" });

    act(() => {
      retry.focus();
    });
    advance(10_000);
    expect(screen.getByText("Failed.")).toBeInTheDocument();

    act(() => {
      retry.blur();
    });
    advance(TOAST_DURATION_MS);
    expectClosed("Failed.");
  });

  it("runs Retry once and closes the toast", () => {
    const onAction = vi.fn();
    render(<Toaster />);
    act(() => {
      showToast({ tone: "error", message: "Failed.", action: { label: "Retry", onAction } });
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(onAction).toHaveBeenCalledTimes(1);
    expectClosed("Failed.");
  });

  it("can be dismissed with a named button", () => {
    render(<Toaster />);
    act(() => {
      showToast({ tone: "success", message: "Saved." });
    });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));

    expectClosed("Saved.");
  });

  it("fades out once closed, silent and inert, then leaves the page", () => {
    render(<Toaster />);
    act(() => {
      showToast({ tone: "success", message: "Saved." });
    });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    const leaving = screen.getByText("Saved.").closest("[data-leaving]");
    expect(leaving).not.toBeNull();
    expect(leaving).not.toHaveAttribute("role");
    expect(screen.queryByRole("status")).toBeNull();
    advance(200);
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });

  it("keeps at most three toasts, dropping the oldest", () => {
    render(<Toaster />);
    act(() => {
      for (const n of [1, 2, 3, 4]) showToast({ tone: "success", message: `Toast ${String(n)}` });
    });

    expectClosed("Toast 1");
    expect(screen.getAllByRole("status")).toHaveLength(3);
  });
});

describe("the Undo toast", () => {
  const showUndo = (onAction = vi.fn()) => {
    act(() => {
      showToast({ tone: "success", message: "Task deleted.", action: { label: "Undo", onAction } });
    });
    return onAction;
  };

  it("stays 10 seconds, while other toasts keep theirs", () => {
    expect(UNDO_TOAST_DURATION_MS).toBe(10_000);
    render(<Toaster />);
    showUndo();
    act(() => {
      showToast({ tone: "success", message: "Saved." });
    });
    advance(TOAST_DURATION_MS);
    expectClosed("Saved.");
    advance(UNDO_TOAST_DURATION_MS - TOAST_DURATION_MS - 1);
    expect(screen.getByText("Task deleted.")).toBeInTheDocument();
    advance(1);
    expectClosed("Task deleted.");
  });

  it("names its shortcut on the Undo button", () => {
    render(<Toaster />);
    showUndo();
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(undo).toHaveAttribute("aria-keyshortcuts", "Meta+Z Control+Z");
    expect(undo).toHaveAccessibleDescription(/^(⌘Z|Ctrl Z)$/);
  });

  it("runs once on Ctrl or Cmd+Z and closes", () => {
    render(<Toaster />);
    const onAction = showUndo();
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(onAction).toHaveBeenCalledTimes(1);
    expectClosed("Task deleted.");
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("leaves Ctrl or Cmd+Z to a text field being typed in", () => {
    render(
      <>
        <input aria-label="Notes" />
        <Toaster />
      </>,
    );
    const onAction = showUndo();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Notes" }), { key: "z", ctrlKey: true });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText("Task deleted.")).toBeInTheDocument();
  });

  it("gives Retry toasts no shortcut", () => {
    render(<Toaster />);
    const onAction = vi.fn();
    act(() => {
      showToast({ tone: "error", message: "Failed.", action: { label: "Retry", onAction } });
    });
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Retry" })).not.toHaveAttribute("aria-keyshortcuts");
  });
});

import type { AuthError } from "@supabase/supabase-js";
import { onlineManager, QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts } from "../../src/components/toast/toastStore";
import { createQueryClient } from "../../src/lib/queryClient";

const replacePage = vi.hoisted(() => vi.fn());
vi.mock("../../src/features/auth/page", () => ({ replacePage, reloadPage: vi.fn() }));

const { GuestSessionControl } = await import("../../src/features/auth/GuestSessionControl");
const { GuestSessionContext } = await import("../../src/features/auth/guestContext");
const { releaseWrites } = await import("../../src/features/auth/endSession");
const { sessionView } = await import("../../src/features/auth/sessionView");
const { isSessionEnded } = await import("../../src/features/auth/sessionMark");

let client: QueryClient;

function makeAuth() {
  return { signOut: vi.fn(() => Promise.resolve({ error: null as AuthError | null })) };
}

function renderControl(auth: ReturnType<typeof makeAuth> | null, showLabel = true) {
  client = createQueryClient();
  const guest = auth ? { auth, userId: "guest-1" } : null;
  return render(
    <QueryClientProvider client={client}>
      <GuestSessionContext value={guest}>
        <GuestSessionControl showLabel={showLabel} />
      </GuestSessionContext>
    </QueryClientProvider>,
  );
}

const control = () => screen.getByRole("button", { name: /Start a new guest session/ });

async function openDialog() {
  fireEvent.click(control());
  return screen.findByRole("alertdialog", { name: "Start a new guest session?" });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  releaseWrites();
  dismissAllToasts();
  replacePage.mockReset();
});

describe("GuestSessionControl", () => {
  it("names the guest and the action, also when the sidebar shows icons only", () => {
    renderControl(makeAuth(), false);

    expect(control()).toHaveAccessibleName("Guest Start a new guest session");
    expect(control()).toHaveAttribute("title", "Start a new guest session");
  });

  it("is disabled until a guest session exists", () => {
    renderControl(null);

    expect(control()).toBeDisabled();
  });

  it("asks first, saying plainly what is lost, with Cancel focused", async () => {
    renderControl(makeAuth());

    const dialog = await openDialog();

    expect(dialog).toHaveAccessibleDescription(
      "You'll start again with an empty board. This board and any changes still saving will be gone, and it can't be opened again.",
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    });
  });

  it("Cancel closes it, ends nothing and returns focus to the control", async () => {
    const auth = makeAuth();
    renderControl(auth);
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(control()).toHaveFocus();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("Escape closes it without reaching the sidebar around it", async () => {
    const auth = makeAuth();
    const sidebarKeys = vi.fn();
    client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <GuestSessionContext value={{ auth, userId: "guest-1" }}>
          <div onKeyDown={sidebarKeys}>
            <GuestSessionControl showLabel />
          </div>
        </GuestSessionContext>
      </QueryClientProvider>,
    );
    await openDialog();

    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(sidebarKeys).not.toHaveBeenCalled();
    expect(control()).toHaveFocus();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("keeps focus while open when other code moves it out, as a closing drawer does", async () => {
    client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <GuestSessionContext value={{ auth: makeAuth(), userId: "guest-1" }}>
          <GuestSessionControl showLabel />
          <button type="button">A card behind the dialog</button>
        </GuestSessionContext>
      </QueryClientProvider>,
    );
    await openDialog();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await waitFor(() => {
      expect(cancel).toHaveFocus();
    });

    act(() => {
      screen.getByText("A card behind the dialog").focus();
    });

    expect(cancel).toHaveFocus();
  });

  it("lets a dialog opened on top, such as the command menu, keep focus", async () => {
    client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <GuestSessionContext value={{ auth: makeAuth(), userId: "guest-1" }}>
          <GuestSessionControl showLabel />
          <div role="dialog" aria-label="Command menu">
            <input aria-label="Search tasks or run a command" />
          </div>
        </GuestSessionContext>
      </QueryClientProvider>,
    );
    const search = screen.getByRole("textbox", { name: "Search tasks or run a command" });
    await openDialog();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    });

    act(() => {
      search.focus();
    });

    expect(search).toHaveFocus();
  });

  it("refuses offline inside the dialog and ends nothing", async () => {
    const auth = makeAuth();
    renderControl(auth);
    await openDialog();
    onlineManager.setOnline(false);

    fireEvent.click(screen.getByRole("button", { name: "Start new session" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline.");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(sessionView(client).get().kind).toBe("live");
  });

  it("confirming ends the session and replaces the page with Sign in", async () => {
    const auth = makeAuth();
    renderControl(auth);
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "Start new session" }));

    await waitFor(() => {
      expect(replacePage).toHaveBeenCalledWith("/sign-in");
    });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(isSessionEnded()).toBe(true);
  });

  it("takes focus back when it returns after an end that failed", () => {
    client = createQueryClient();
    act(() => {
      sessionView(client).returnToApp();
    });
    render(
      <QueryClientProvider client={client}>
        <GuestSessionContext value={{ auth: makeAuth(), userId: "guest-1" }}>
          <GuestSessionControl showLabel />
        </GuestSessionContext>
      </QueryClientProvider>,
    );

    expect(control()).toHaveFocus();
  });
});

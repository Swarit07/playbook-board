import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stubCanvas, stubGlyphTokens, stubReducedMotion } from "./helpers/canvas";
import { loadPages } from "./helpers/pages";

/** A configured client whose guest session already exists. */
vi.mock("../../src/lib/supabase", () => ({
  supabase: {
    ok: true,
    client: {
      auth: {
        getSession: () =>
          Promise.resolve({ data: { session: { user: { id: "guest-1" } } }, error: null }),
        signInAnonymously: () => Promise.reject(new Error("a stored session exists")),
        signOut: () => Promise.resolve({ error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
    },
  },
}));

/** The app's own query client, captured so a test can reach its pending deletes. */
const captured = vi.hoisted((): { client: QueryClient | null } => ({ client: null }));
vi.mock("../../src/lib/queryClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/queryClient")>();
  return {
    createQueryClient: () => {
      const client = actual.createQueryClient();
      captured.client = client;
      return client;
    },
  };
});

const { RouteErrorBoundary } = await import("../../src/app/RouteErrorBoundary");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { routes } = await import("../../src/app/routes");

beforeAll(async () => {
  await loadPages(routes);
});

beforeEach(() => {
  stubCanvas();
  stubGlyphTokens();
  stubReducedMotion(true);
});

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

/** Whether leaving the page now would ask first. */
function wouldAsk(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("app shell", () => {
  it("asks before leaving on any route while a delete waits on its Undo", async () => {
    renderAt("/insights");
    expect(await screen.findByRole("heading", { level: 1, name: "Insights" })).toBeInTheDocument();
    expect(wouldAsk()).toBe(false);
    if (!captured.client) throw new Error("the app made no query client");
    const deletes = pendingDeletes(captured.client);

    act(() => {
      deletes.set("00000000-0000-4000-8000-000000000001", { phase: "waiting", toastId: 1 });
    });
    expect(wouldAsk()).toBe(true);

    act(() => {
      deletes.remove("00000000-0000-4000-8000-000000000001");
    });
    expect(wouldAsk()).toBe(false);
  });

  it("keeps asking before leaving on every route while a task write is unsaved", async () => {
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "Board" });
    expect(wouldAsk()).toBe(false);

    act(() => {
      onlineManager.setOnline(false);
    });
    fireEvent.click(await screen.findByRole("button", { name: "New task" }));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", {
        name: "Insights",
      }),
    );

    expect(await screen.findByRole("heading", { level: 1, name: "Insights" })).toBeInTheDocument();
    expect(wouldAsk()).toBe(true);
  });

  it("renders the board inside the chrome at /", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Board" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Board" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Insights" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });

  it("moves between routes from the nav without leaving the app", async () => {
    const router = renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "Board" });

    const nav = screen.getByRole("navigation", { name: "Main" });
    fireEvent.click(within(nav).getByRole("link", { name: "Insights" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Insights" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/insights");
    expect(within(nav).getByRole("link", { name: "Insights" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("sends the sign-in route to the board while a session is live", async () => {
    const router = renderAt("/sign-in");
    expect(await screen.findByRole("heading", { level: 1, name: "Board" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("sends an unknown path to the board", async () => {
    const router = renderAt("/no-such-page");
    expect(await screen.findByRole("heading", { level: 1, name: "Board" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("gives every page route its own error boundary", () => {
    const flatten = (list: RouteObject[]): RouteObject[] =>
      list.flatMap((route) => [route, ...flatten(route.children ?? [])]);
    const pages = flatten(routes).filter((route) => route.lazy);
    expect(pages).toHaveLength(3);
    for (const page of pages) expect(page.ErrorBoundary).toBe(RouteErrorBoundary);
  });
});

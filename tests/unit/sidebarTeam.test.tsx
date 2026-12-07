import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../src/lib/queryClient";
import { stubReducedMotion } from "./helpers/canvas";
import { createFakeServer } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const gate = vi.hoisted(() => ({ ready: false }));
vi.mock("../../src/features/auth/SessionGate", () => ({
  SessionGate: ({ waiting, children }: { waiting: ReactNode; children: ReactNode }) =>
    gate.ready ? children : waiting,
}));

const { ChromeLayout } = await import("../../src/app/layouts");

function renderChrome() {
  const router = createMemoryRouter(
    [{ path: "/", Component: ChromeLayout, children: [{ index: true, element: <p>Page</p> }] }],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const memberReads = () => server.calls.filter((call) => call.table === "team_members");

beforeEach(() => {
  // A desktop window with the sidebar expanded.
  stubReducedMotion(false);
  server.reset();
  server.db.team_members.push({
    id: "00000000-0000-4000-8000-000000000011",
    name: "Ada",
    color: "blue",
    user_id: "guest-1",
    created_at: "2026-12-01T00:00:00Z",
  });
});

describe("the sidebar's team", () => {
  it("is not read while the guest session is still starting", async () => {
    gate.ready = false;
    renderChrome();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeInTheDocument();
    expect(memberReads()).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Team" })).toBeNull();
  });

  it("is read and shown once the session exists", async () => {
    gate.ready = true;
    renderChrome();
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(await within(sidebar).findByText("Ada")).toBeInTheDocument();
    expect(memberReads().length).toBeGreaterThan(0);
  });
});

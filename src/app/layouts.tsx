import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Outlet } from "react-router";
import { GlyphField } from "../components/GlyphField";
import { Toaster } from "../components/toast/Toaster";
import { ConfigMissingCard } from "../features/auth/ConfigMissingCard";
import { SessionGate } from "../features/auth/SessionGate";
import { useUnsavedWritesWarning } from "../features/board/useUnsavedWritesWarning";
import { createQueryClient } from "../lib/queryClient";
import { supabase } from "../lib/supabase";
import { AppShell } from "./AppShell";

/**
 * Every route: the glyph field behind the page, the query cache and the toasts. Without
 * configuration, no route can work.
 */
export function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <UnsavedWritesWarning />
      <GlyphField />
      {supabase.ok ? <Outlet /> : <ConfigMissingCard problems={supabase.problems} />}
      <Toaster />
    </QueryClientProvider>
  );
}

/** Asks before leaving while a task write is unsaved, on any route. Needs the query client. */
function UnsavedWritesWarning() {
  useUnsavedWritesWarning();
  return null;
}

/**
 * Routes that live inside the chrome, once a guest session exists. While it starts, the chrome is
 * already in place and only the page waits, so nothing moves when the session arrives.
 */
export function ChromeLayout() {
  return (
    <SessionGate
      waiting={
        <AppShell>
          <p role="status" className="sr-only">
            Starting your guest session
          </p>
        </AppShell>
      }
    >
      <AppShell commands>
        <Outlet />
      </AppShell>
    </SessionGate>
  );
}

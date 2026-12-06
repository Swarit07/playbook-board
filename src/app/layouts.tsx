import { Outlet } from "react-router";
import { GlyphField } from "../components/GlyphField";
import { ConfigMissingCard } from "../features/auth/ConfigMissingCard";
import { SessionGate } from "../features/auth/SessionGate";
import { supabase } from "../lib/supabase";
import { AppShell } from "./AppShell";

/** Every route: the glyph field behind the page. Without configuration, no route can work. */
export function RootLayout() {
  return (
    <>
      <GlyphField />
      {supabase.ok ? <Outlet /> : <ConfigMissingCard problems={supabase.problems} />}
    </>
  );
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
      <AppShell>
        <Outlet />
      </AppShell>
    </SessionGate>
  );
}

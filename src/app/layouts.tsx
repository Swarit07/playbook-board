import { Outlet } from "react-router";
import { GlyphField } from "../components/GlyphField";
import { AppShell } from "./AppShell";

/** Every route: the glyph field behind the page. */
export function RootLayout() {
  return (
    <>
      <GlyphField />
      <Outlet />
    </>
  );
}

/** Routes that live inside the chrome. */
export function ChromeLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

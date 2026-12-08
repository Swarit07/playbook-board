import { Navigate, type RouteObject } from "react-router";
import { ChromeLayout, RootLayout } from "./layouts";
import type { PageHandle } from "./pages";
import { RouteErrorBoundary } from "./RouteErrorBoundary";

const board: PageHandle = { title: "Board" };
const insights: PageHandle = { title: "Insights" };
const signIn: PageHandle = { title: "Sign in" };

/** Every page is its own chunk, so one page does not weigh on another. */
export const routes: RouteObject[] = [
  {
    Component: RootLayout,
    // While the first page's chunk loads the page stays blank, as before; giving the blank as the
    // fallback tells the router it is meant (it warned that none was given).
    hydrateFallbackElement: <></>,
    children: [
      {
        Component: ChromeLayout,
        children: [
          {
            index: true,
            handle: board,
            ErrorBoundary: RouteErrorBoundary,
            lazy: async () => ({
              Component: (await import("../features/board/BoardPage")).BoardPage,
            }),
          },
          {
            path: "insights",
            handle: insights,
            ErrorBoundary: RouteErrorBoundary,
            lazy: async () => ({
              Component: (await import("../features/insights/InsightsPage")).InsightsPage,
            }),
          },
        ],
      },
      {
        path: "sign-in",
        handle: signIn,
        ErrorBoundary: RouteErrorBoundary,
        lazy: async () => ({ Component: (await import("../features/auth/SignInPage")).SignInPage }),
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { bundleProblems } from "./scripts/publishable-key-guard.ts";

/**
 * Every VITE_ variable is inlined into the bundle. A build that would publish a secret key fails
 * here, before anything is written; the dev server warns and keeps running.
 */
function bundleGuard(): Plugin {
  return {
    name: "playbook-bundle-guard",
    configResolved(config) {
      const problems = bundleProblems(config.env as Record<string, string | undefined>);
      if (problems.length === 0) return;
      if (config.command === "build") throw new Error(problems.join(" "));
      for (const problem of problems) config.logger.warn(problem);
    },
  };
}

export default defineConfig({
  plugins: [bundleGuard(), react(), tailwindcss()],
  preview: { port: 4173, strictPort: true },
  build: {
    rolldownOptions: {
      output: {
        // The libraries change less often than the app, so each gets its own cacheable chunk and
        // the app's entry stays small. Routes are already split by their lazy imports.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "router", test: /node_modules[\\/]react-router[\\/]/ },
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/ },
            { name: "zod", test: /node_modules[\\/]zod[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
  },
});

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { HtmlTagDescriptor, Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { CHUNK_LIMIT_BYTES, oversizedChunks } from "./scripts/chunk-size-guard.ts";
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

/** Fails the build when any JavaScript chunk passes the limit, naming each one that does. */
function chunkSizeGuard(): Plugin {
  return {
    name: "playbook-chunk-size-guard",
    apply: "build",
    generateBundle(_options, bundle) {
      const over = oversizedChunks(Object.values(bundle));
      if (over.length > 0) {
        this.error(`Chunks over ${String(CHUNK_LIMIT_BYTES / 1024)} kB: ${over.join(", ")}.`);
      }
    },
  };
}

/**
 * The origin to open a connection to before the app asks for it: only an https URL, or plain http
 * on this machine, as the app itself accepts. Anything else, unset included, gives none.
 */
export function databaseOrigin(value: string | undefined): string | null {
  try {
    const { protocol, hostname, origin } = new URL(value?.trim() ?? "");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
    return protocol === "https:" || (protocol === "http:" && local) ? origin : null;
  } catch {
    return null;
  }
}

/** The module the first route loads lazily: the board, which every first visit opens. */
const FIRST_PAGE = "/src/features/board/BoardPage.tsx";

/**
 * Hints in the built index.html so the first visit waits less: a connection opened to the
 * database while the scripts load, and the board's chunk, the chunks only it needs and its CSS
 * fetched with the entry rather than after the entry has run. They are hints: nothing runs or
 * applies earlier, and the board stays its own chunk.
 */
function firstLoadHints(): Plugin {
  let origin: string | null = null;
  let base = "/";
  return {
    name: "playbook-first-load-hints",
    apply: "build",
    configResolved(config) {
      origin = databaseOrigin((config.env as Record<string, string | undefined>).VITE_SUPABASE_URL);
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const tags: HtmlTagDescriptor[] = [];
        // supabase-js fetches without credentials, so the request uses the anonymous connection.
        if (origin)
          tags.push({ tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: true } });
        if (!bundle) return tags;
        const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
        const page = chunks.find((chunk) => chunk.facadeModuleId?.endsWith(FIRST_PAGE));
        const entry = chunks.find((chunk) => chunk.isEntry);
        if (!page || !entry) throw new Error(`No chunk for ${FIRST_PAGE} or the entry to preload.`);
        const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
        const reach = (start: string) => {
          const seen = new Set<string>();
          const walk = (name: string) => {
            if (seen.has(name)) return;
            seen.add(name);
            for (const next of byName.get(name)?.imports ?? []) walk(next);
          };
          walk(start);
          return seen;
        };
        // The entry's own imports are already preloaded by Vite.
        const loaded = reach(entry.fileName);
        const needed = [...reach(page.fileName)].filter((name) => !loaded.has(name));
        const css = new Set(
          needed.flatMap((name) => [...(byName.get(name)?.viteMetadata?.importedCss ?? [])]),
        );
        for (const name of needed) {
          tags.push({
            tag: "link",
            attrs: { rel: "modulepreload", crossorigin: true, href: base + name },
            injectTo: "head",
          });
        }
        // Preloaded, not applied: the page's own import adds the stylesheet when it runs.
        for (const name of css) {
          tags.push({
            tag: "link",
            attrs: { rel: "preload", as: "style", crossorigin: true, href: base + name },
            injectTo: "head",
          });
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  plugins: [bundleGuard(), chunkSizeGuard(), firstLoadHints(), react(), tailwindcss()],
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

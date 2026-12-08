import { createClient } from "@supabase/supabase-js";
import type { Database } from "../types/database";
import { guardRequests } from "./requestGuard";

export type SupabaseEnvName = "VITE_SUPABASE_URL" | "VITE_SUPABASE_PUBLISHABLE_KEY";

export interface SupabaseConfigProblem {
  name: SupabaseEnvName;
  reason: "missing" | "invalid" | "not_publishable";
}

export type SupabaseConfig =
  { ok: true; url: string; key: string } | { ok: false; problems: SupabaseConfigProblem[] };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** https anywhere; plain http only for a Supabase stack on this machine. */
function isAllowedUrl(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" || (protocol === "http:" && LOCAL_HOSTS.has(hostname));
  } catch {
    return false;
  }
}

/** Reads the two public settings. Never throws, so a bad setup shows a card instead of a blank page. */
export function readSupabaseConfig(env: Partial<Record<SupabaseEnvName, string>>): SupabaseConfig {
  const url = env.VITE_SUPABASE_URL?.trim() ?? "";
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  const problems: SupabaseConfigProblem[] = [];

  if (!url) problems.push({ name: "VITE_SUPABASE_URL", reason: "missing" });
  else if (!isAllowedUrl(url)) problems.push({ name: "VITE_SUPABASE_URL", reason: "invalid" });
  if (!key) problems.push({ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "missing" });
  else if (!key.startsWith("sb_publishable_")) {
    problems.push({ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "not_publishable" });
  }

  if (problems.length > 0) return { ok: false, problems };
  // The client accepts only "scheme://host"; spellings such as "https:host" pass new URL() but not it.
  return { ok: true, url: new URL(url).origin, key };
}

const config = readSupabaseConfig(import.meta.env);

/**
 * Sessions come only from anonymous sign-in. Reading one from the URL would let a crafted link
 * replace a visitor's guest session with someone else's. Every request goes through the guard,
 * which sends a data request only as this page's guest (`requestGuard.ts`).
 */
const clientOptions = (origin: string) => ({
  auth: { detectSessionInUrl: false },
  global: { fetch: guardRequests(origin) },
});

/** The client, or the configuration problems that kept it from being created. */
export const supabase = config.ok
  ? {
      ok: true as const,
      client: createClient<Database>(config.url, config.key, clientOptions(config.url)),
    }
  : config;

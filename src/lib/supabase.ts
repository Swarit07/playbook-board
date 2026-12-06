import { createClient } from "@supabase/supabase-js";

export type SupabaseEnvName = "VITE_SUPABASE_URL" | "VITE_SUPABASE_PUBLISHABLE_KEY";

export interface SupabaseConfigProblem {
  name: SupabaseEnvName;
  reason: "missing" | "invalid";
}

export type SupabaseConfig =
  { ok: true; url: string; key: string } | { ok: false; problems: SupabaseConfigProblem[] };

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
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
  else if (!isHttpUrl(url)) problems.push({ name: "VITE_SUPABASE_URL", reason: "invalid" });
  if (!key) problems.push({ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "missing" });

  return problems.length > 0 ? { ok: false, problems } : { ok: true, url, key };
}

const config = readSupabaseConfig(import.meta.env);

/** The client, or the configuration problems that kept it from being created. */
export const supabase = config.ok
  ? { ok: true as const, client: createClient(config.url, config.key) }
  : config;

/**
 * Build-time guard for the values Vite inlines into the bundle. Every VITE_ variable ends up in
 * dist/, so a secret key there would be published. Messages name the variable, never its value.
 */

const KEY_NAME = "VITE_SUPABASE_PUBLISHABLE_KEY";
const PUBLISHABLE_PREFIX = "sb_publishable_";
const SECRET_PREFIX = "sb_secret_";

/** Mirrors readSupabaseConfig in src/lib/supabase.ts: unset is allowed, anything set must be publishable. */
export function checkPublishableKey(value: string | undefined): string | null {
  const key = value?.trim() ?? "";
  if (!key || key.startsWith(PUBLISHABLE_PREFIX)) return null;
  return `${KEY_NAME} is not a publishable key (${PUBLISHABLE_PREFIX}…). Refusing to bundle it; never use a secret key.`;
}

/** Any other VITE_ variable that holds a Supabase secret key. */
export function findBundledSecrets(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([name, value]) => name.startsWith("VITE_") && value?.trim().startsWith(SECRET_PREFIX))
    .filter(([name]) => name !== KEY_NAME)
    .map(
      ([name]) => `${name} holds a Supabase secret key (${SECRET_PREFIX}…). Refusing to bundle it.`,
    );
}

/** Every reason the current environment must not be bundled. Empty when it is safe. */
export function bundleProblems(env: Record<string, string | undefined>): string[] {
  const keyProblem = checkPublishableKey(env[KEY_NAME]);
  return [...(keyProblem ? [keyProblem] : []), ...findBundledSecrets(env)];
}

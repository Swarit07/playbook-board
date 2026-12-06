// Fails when a token named in docs/design-system.md is missing from src/styles/tokens.css.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => {
  try {
    return readFileSync(root + path, "utf8");
  } catch {
    console.error(`check-tokens: cannot read ${path}`);
    process.exit(1);
  }
};

const doc = read("docs/design-system.md");
const css = read("src/styles/tokens.css");

const named = new Set();
for (const [, span] of doc.matchAll(/`([^`]+)`/g)) {
  const match = span.match(/^--[a-z0-9-]+$/i);
  if (match) named.add(match[0]);
}

const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
const missing = [...named].filter((token) => !defined.has(token));

if (named.size === 0) {
  console.error("check-tokens: no tokens found in docs/design-system.md");
  process.exit(1);
}
if (missing.length > 0) {
  console.error(
    `check-tokens: ${missing.length} of ${named.size} tokens missing: ${missing.join(", ")}`,
  );
  process.exit(1);
}
console.log(`check-tokens: ${named.size} tokens checked, all present (${defined.size} defined)`);

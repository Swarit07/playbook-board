import { writeFileSync } from "node:fs";
import { GLYPHS } from "../../src/components/glyphFieldEngine.ts";
import { expect, test } from "./fixtures.ts";

/*
 * Contrast for every text and essential-icon colour the design system uses (section 9), measured
 * as the browser resolves the tokens. Glass is composited over two backdrops: the bare canvas, and
 * the lightest the glyph field can make it, which is the canvas under the densest glyph lit as far
 * as --glyph-lit-max allows, averaged over its cell as the glass's blur does. Solid fallbacks and
 * opaque surfaces are measured as they are. Set CONTRAST_TABLE to a path to write the table out.
 */

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

const BODY = 4.5;
const LARGE = 3;

/** Text colours, each with the bar it must clear. */
const FOREGROUNDS: [token: string, bar: number, use: string][] = [
  ["--text-1", BODY, "Primary text"],
  ["--text-description", BODY, "Description text"],
  ["--text-2", BODY, "Secondary text"],
  ["--text-3", BODY, "Hints, counts, placeholders"],
  ["--accent", BODY, "Links, active filter text"],
  ["--danger", BODY, "Overdue, urgent, errors"],
  ["--warning", BODY, "Due today and soon"],
  ["--success", BODY, "Done, confirmations"],
];

/**
 * Where text sits: translucent glass (over both backdrops) or an opaque colour. A surface that
 * only ever carries some colours lists them.
 */
const SURFACES: [token: string, kind: "glass" | "solid", use: string, only?: string[]][] = [
  ["--pane", "glass", "Panes"],
  ["--float", "glass", "Menus, command menu, toasts"],
  ["--drawer-surface", "glass", "Task drawer"],
  ["--signin-surface", "glass", "Sign in card"],
  ["--header", "glass", "Top bar"],
  ["--sidebar", "glass", "Sidebar"],
  ["--card", "solid", "Cards"],
  ["--card-hover", "solid", "Card under the pointer"],
  ["--control-selected", "solid", "Chosen priority segment", ["--text-1"]],
  ["--pane-fallback", "solid", "Pane without blur"],
  ["--float-fallback", "solid", "Menus without blur"],
  ["--header-fallback", "solid", "Top bar without blur"],
];

/** Fixed pairings: ink on its own fill. */
const PAIRS: [fg: string, bg: string, bar: number, use: string][] = [
  ["--accent-ink", "--accent", BODY, "Primary button"],
  ["--label-violet-ink", "--label-violet", BODY, "Label tag"],
  ["--label-gray-ink", "--label-gray", BODY, "Label tag"],
  ["--label-orange-ink", "--label-orange", BODY, "Label tag"],
  ["--label-green-ink", "--label-green", BODY, "Label tag"],
  ["--label-amber-ink", "--label-amber", BODY, "Label tag"],
  ["--label-blue-ink", "--label-blue", BODY, "Label tag"],
];

/** Non-text marks that carry meaning, against the darkest surface they sit on. */
const ICONS: [token: string, use: string][] = [
  ["--accent", "Focus ring"],
  ["--priority-bar", "Lit priority bars"],
  ["--danger", "Urgent bars, overdue icon"],
  ["--warning", "Due-soon icon"],
];

const channel = (value: number) => {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const over = ([r, g, b, a]: Rgba, under: Rgb): Rgb => [
  r * a + under[0] * (1 - a),
  g * a + under[1] * (1 - a),
  b * a + under[2] * (1 - a),
];
const parse = (css: string): Rgba[] =>
  [...css.matchAll(/rgba?\(([^)]+)\)/g)].map((match) => {
    const [r = 0, g = 0, b = 0, a = 1] = match[1].split(/[\s,/]+/).map(Number);
    return [r, g, b, a];
  });
const hex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

test("every text and essential-icon colour clears its contrast bar", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "tokens are the same on every screen");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const names = [
    ...new Set([
      ...FOREGROUNDS.map(([token]) => token),
      ...SURFACES.map(([token]) => token),
      ...PAIRS.flat().filter((item): item is string => typeof item === "string"),
      ...ICONS.map(([token]) => token),
      "--canvas",
      "--glyph-spark",
    ]),
  ].filter((name) => name.startsWith("--"));

  const measured = await page.evaluate(
    async ({ tokens, glyphs }) => {
      const root = getComputedStyle(document.documentElement);
      const probe = document.createElement("div");
      document.body.append(probe);
      const resolved: Record<string, string> = {};
      for (const name of tokens) {
        const raw = root.getPropertyValue(name).trim();
        // A gradient's stops come back as rgba() from a real background-image.
        if (raw.includes("gradient")) {
          probe.style.backgroundImage = `var(${name})`;
          resolved[name] = getComputedStyle(probe).backgroundImage;
          continue;
        }
        probe.style.color = `var(${name})`;
        resolved[name] = getComputedStyle(probe).color;
      }
      probe.remove();

      const size = parseFloat(root.getPropertyValue("--glyph-size"));
      const cell = parseFloat(root.getPropertyValue("--glyph-cell"));
      const stack = root.getPropertyValue("--font-mono").trim();
      const font = `500 ${String(size)}px ${stack}`;
      // Load only the web font the glyphs are drawn in. The stack's local() fallbacks are missing
      // on some systems (no Courier New on Linux), and loading the whole stack rejects there.
      const webFont = stack.split(",")[0] ?? stack;
      await document.fonts.load(`500 ${String(size)}px ${webFont}`, glyphs);
      const canvas = document.createElement("canvas");
      canvas.width = cell;
      canvas.height = cell;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      context.font = font;
      context.textBaseline = "middle";
      let densest = { glyph: "", coverage: 0 };
      for (const glyph of glyphs) {
        context.clearRect(0, 0, cell, cell);
        context.fillStyle = "#fff";
        context.fillText(glyph, 0, cell / 2);
        const pixels = context.getImageData(0, 0, cell, cell).data;
        let ink = 0;
        for (let i = 3; i < pixels.length; i += 4) ink += (pixels[i] ?? 0) / 255;
        const coverage = ink / (cell * cell);
        if (coverage > densest.coverage) densest = { glyph, coverage };
      }
      return {
        resolved,
        densest,
        litMax: parseFloat(root.getPropertyValue("--glyph-lit-max")),
      };
    },
    { tokens: names, glyphs: GLYPHS },
  );

  const color = (name: string): Rgba => {
    const first = parse(measured.resolved[name] ?? "").at(0);
    if (!first) throw new Error(`${name} did not resolve`);
    return first;
  };
  const solid = (name: string): Rgb => {
    const [r, g, b] = color(name);
    return [r, g, b];
  };
  const canvas = solid("--canvas");
  const [sr, sg, sb] = solid("--glyph-spark");
  const lightest = over([sr, sg, sb, measured.litMax * measured.densest.coverage], canvas);

  // Each surface as text sees it: glass gives a colour per backdrop (and per gradient stop).
  const backgrounds = SURFACES.map(([token, kind, use, only]) => {
    const layers = parse(measured.resolved[token] ?? "");
    const shades =
      kind === "solid"
        ? [solid(token)]
        : layers.flatMap((layer) => [over(layer, canvas), over(layer, lightest)]);
    if (shades.length === 0) throw new Error(`${token} did not resolve`);
    return { token, use, shades, only };
  });

  // One row per colour: its lowest ratio over everything it sits on, and where that is.
  const rows: string[] = [];
  const failures: string[] = [];
  const record = (fg: string, results: [on: string, value: number][], bar: number, use: string) => {
    for (const [on, value] of results) {
      if (value < bar) failures.push(`${fg} on ${on}: ${value.toFixed(2)} < ${String(bar)}`);
    }
    const [on, value] = results.reduce((low, next) => (next[1] < low[1] ? next : low));
    rows.push(`| \`${fg}\` | ${use} | ${String(bar)} | ${value.toFixed(2)} | ${on} |`);
  };

  for (const [fg, bar, use] of FOREGROUNDS) {
    const results = backgrounds
      .filter(({ only }) => !only || only.includes(fg))
      .map(({ token, shades }): [string, number] => [
        `\`${token}\``,
        Math.min(...shades.map((shade) => ratio(solid(fg), shade))),
      ]);
    record(fg, results, bar, use);
  }
  for (const [fg, bg, bar, use] of PAIRS) {
    record(fg, [[`\`${bg}\``, ratio(solid(fg), solid(bg))]], bar, use);
  }
  for (const [token, use] of ICONS) {
    const results = backgrounds.map(({ token: on, shades }): [string, number] => [
      `\`${on}\``,
      Math.min(...shades.map((shade) => ratio(solid(token), shade))),
    ]);
    record(token, results, LARGE, use);
  }

  if (process.env.CONTRAST_TABLE) {
    const header = [
      `Lightest backdrop: \`${hex(lightest)}\`, the canvas under "${measured.densest.glyph}" (${(measured.densest.coverage * 100).toFixed(0)}% of its cell) lit to ${String(measured.litMax)}. Darkest: \`${hex(canvas)}\`. Glass is the lower of the two; each ratio is the worst over both backdrops and, for \`--pane\`, both gradient stops.`,
      "",
      "| Colour | Use | Needs | Lowest | On |",
      "| --- | --- | --- | --- | --- |",
    ];
    writeFileSync(process.env.CONTRAST_TABLE, [...header, ...rows].join("\n") + "\n");
  }
  expect(failures).toEqual([]);
});

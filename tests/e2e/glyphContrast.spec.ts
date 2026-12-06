import { expect, test } from "@playwright/test";

/** Tokens as the browser resolved them from tokens.css. */
let tokens: Record<string, string> = {};

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const names = [
      "--canvas",
      "--sidebar",
      "--text-1",
      "--text-2",
      "--glyph-lit",
      "--glyph-spark",
      "--glyph-lit-max",
    ];
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name).trim()]));
  });
});

type Rgb = [number, number, number];

function token(name: string): string {
  const value = tokens[name];
  if (!value) throw new Error(`Missing token ${name}`);
  return value;
}

/** Parses #rrggbb, #rrggbbaa (as the minifier writes it), rgb() and rgba() into channels and alpha. */
function parse(name: string): { rgb: Rgb; alpha: number } {
  const value = token(name);
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  if (hex?.[1]) {
    const digits = hex[1];
    const rgb = [0, 2, 4].map((at) => Number.parseInt(digits.slice(at, at + 2), 16)) as Rgb;
    return { rgb, alpha: hex[2] ? Number.parseInt(hex[2], 16) / 255 : 1 };
  }
  const channels = /^rgba?\(([^)]+)\)$/
    .exec(value)?.[1]
    ?.split(/[\s,/]+/)
    .map(Number);
  if (!channels || channels.length < 3) throw new Error(`${name} is not a color: ${value}`);
  return { rgb: channels.slice(0, 3) as Rgb, alpha: channels[3] ?? 1 };
}

const color = (name: string) => parse(name).rgb;
const alpha = (name: string) => parse(name).alpha;

const over = (top: Rgb, bottom: Rgb, opacity: number): Rgb =>
  top.map((channel, index) => channel * opacity + (bottom[index] ?? 0) * (1 - opacity)) as Rgb;

function luminance(rgb: Rgb): number {
  const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [first, second] = [luminance(a), luminance(b)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** The brightest a glyph stroke can be: the lit or spark color at the cap, over the canvas. */
function brightestStrokes(): Rgb[] {
  const cap = Number(token("--glyph-lit-max"));
  return ["--glyph-lit", "--glyph-spark"].map((name) => over(color(name), color("--canvas"), cap));
}

test.describe("text over the brightest glyph field", () => {
  test("keeps a page title on the bare canvas at 3:1 (large text)", () => {
    for (const stroke of brightestStrokes()) {
      expect(contrast(color("--text-1"), stroke)).toBeGreaterThanOrEqual(3);
    }
  });

  test("keeps secondary nav text on the sidebar at 4.5:1", () => {
    for (const stroke of brightestStrokes()) {
      const behind = over(color("--sidebar"), stroke, alpha("--sidebar"));
      expect(contrast(color("--text-2"), behind)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

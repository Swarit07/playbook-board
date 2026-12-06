import { vi } from "vitest";

export interface FakeContext {
  fillText: ReturnType<typeof vi.fn>;
  /** The globalAlpha in effect at each fillText call. */
  alphas: number[];
  drawImage: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  setTransform: ReturnType<typeof vi.fn>;
  fillStyle: string;
  globalAlpha: number;
  font: string;
  textBaseline: string;
}

/** jsdom has no 2D canvas. Each getContext call returns a recording fake. */
export function stubCanvas(): FakeContext[] {
  const contexts: FakeContext[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    const context: FakeContext = {
      fillText: vi.fn(() => {
        context.alphas.push(context.globalAlpha);
      }),
      alphas: [],
      drawImage: vi.fn(),
      clearRect: vi.fn(),
      setTransform: vi.fn(),
      fillStyle: "",
      globalAlpha: 1,
      font: "",
      textBaseline: "",
    };
    contexts.push(context);
    return context as unknown as CanvasRenderingContext2D;
  });
  return contexts;
}

/** jsdom has no matchMedia. Report the given reduced-motion preference. */
export function stubReducedMotion(reduce: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** The glyph field reads its look from tokens.css, which jsdom does not load. */
export function stubGlyphTokens(): void {
  const root = document.documentElement.style;
  root.setProperty("--glyph-cell", "15px");
  root.setProperty("--glyph-size", "10px");
  root.setProperty("--glyph-fps", "30");
  root.setProperty("--glyph-opacity-min", "0.03");
  root.setProperty("--glyph-opacity-max", "0.06");
  root.setProperty("--glyph-lit-max", "0.55");
  root.setProperty("--glyph-ink", "rgb(190 205 225)");
  root.setProperty("--glyph-lit", "rgb(200 222 255)");
  root.setProperty("--glyph-spark", "rgb(235 244 255)");
  root.setProperty("--font-mono", "monospace");
}

export function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

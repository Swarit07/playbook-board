import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startGlyphField } from "../../src/components/glyphFieldEngine";
import { setVisibility, stubCanvas, stubGlyphTokens, type FakeContext } from "./helpers/canvas";

let contexts: FakeContext[];
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;

beforeEach(() => {
  contexts = stubCanvas();
  stubGlyphTokens();
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    }),
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      frames.delete(id);
    }),
  );
  setVisibility("visible");
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Tokens are inherited, so the canvas must be in the document, as it is in the app. */
function attachedCanvas(): HTMLCanvasElement {
  return document.body.appendChild(document.createElement("canvas"));
}

function runFrame(time: number): void {
  const pending = [...frames.entries()];
  frames.clear();
  for (const [, callback] of pending) callback(time);
}

describe("startGlyphField", () => {
  it("draws one static frame and never animates under reduced motion", () => {
    const canvas = attachedCanvas();
    const stop = startGlyphField(canvas, { reducedMotion: true });

    const [visible, base] = contexts;
    expect(base?.fillText).toHaveBeenCalled();
    expect(visible?.drawImage).toHaveBeenCalledTimes(1);
    expect(requestAnimationFrame).not.toHaveBeenCalled();
    expect(visible?.fillText).not.toHaveBeenCalled();
    expect(Math.min(...(base?.alphas ?? []))).toBeGreaterThanOrEqual(0.03);
    expect(Math.max(...(base?.alphas ?? []))).toBeLessThanOrEqual(0.06);
    stop();
  });

  it("never lights a glyph above the cap, even where lights overlap", () => {
    const stop = startGlyphField(attachedCanvas(), { reducedMotion: false });
    for (let press = 0; press < 5; press++) {
      window.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 200 }));
    }
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 300, clientY: 200 }));
    for (let time = 1000; time < 2000; time += 40) runFrame(time);

    const [visible] = contexts;
    expect(visible?.alphas.length).toBeGreaterThan(0);
    expect(Math.max(...(visible?.alphas ?? []))).toBeLessThanOrEqual(0.55);
    stop();
  });

  it("animates while visible and pauses while the tab is hidden", () => {
    const canvas = attachedCanvas();
    const stop = startGlyphField(canvas, { reducedMotion: false });
    expect(frames.size).toBe(1);

    runFrame(1000);
    expect(frames.size).toBe(1);

    setVisibility("hidden");
    expect(frames.size).toBe(0);
    runFrame(2000);
    expect(frames.size).toBe(0);

    setVisibility("visible");
    expect(frames.size).toBe(1);
    stop();
  });

  it("does not start animating when the tab is already hidden", () => {
    setVisibility("hidden");
    const stop = startGlyphField(attachedCanvas(), { reducedMotion: false });
    expect(frames.size).toBe(0);
    stop();
  });

  it("stops drawing and listening once stopped", () => {
    const stop = startGlyphField(attachedCanvas(), { reducedMotion: false });
    stop();
    expect(frames.size).toBe(0);

    setVisibility("hidden");
    setVisibility("visible");
    expect(frames.size).toBe(0);
  });
});

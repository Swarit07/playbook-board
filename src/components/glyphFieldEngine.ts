/**
 * The glyph field: a grid of dim mono characters lit by three drifting glows,
 * a trail behind the pointer, a ripple on press, and occasional sparkles.
 * Look and frame rate come from the --glyph-* tokens in tokens.css.
 */

export const GLYPHS = ".·:;-=+*%#@/\\|<>[]{}()01xo░▒";

const MAX_PIXEL_RATIO = 2;
const BASE_REFRESH_MS = 900;
const BASE_SWAPS_PER_REFRESH = 60;
const TRAIL_LENGTH = 14;
const RIPPLE_LIFE_S = 1.4;
const RIPPLE_SPEED = 520;
const RIPPLE_WIDTH = 26;
const SPARKS_PER_FRAME = 5;
const SPARK_DECAY = 0.06;
const SPARK_ALPHA = 0.55;
const LIT_THRESHOLD = 0.04;
const GLYPH_INSET_X = 3;
const GLYPH_INSET_Y = 2;

interface Point {
  x: number;
  y: number;
}
interface Ripple extends Point {
  t: number;
}
interface Spark {
  index: number;
  life: number;
}

interface Look {
  cell: number;
  font: string;
  frameMs: number;
  baseMin: number;
  baseRange: number;
  litMax: number;
  ink: string;
  lit: string;
  spark: string;
}

export interface GlyphFieldOptions {
  /** Draw one static frame and never animate. */
  reducedMotion: boolean;
}

function readLook(element: Element): Look {
  const style = getComputedStyle(element);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const number = (name: string) => Number.parseFloat(token(name));
  const baseMin = number("--glyph-opacity-min");
  return {
    cell: number("--glyph-cell"),
    font: `500 ${token("--glyph-size")} ${token("--font-mono")}`,
    frameMs: 1000 / number("--glyph-fps"),
    baseMin,
    baseRange: number("--glyph-opacity-max") - baseMin,
    litMax: number("--glyph-lit-max"),
    ink: token("--glyph-ink"),
    lit: token("--glyph-lit"),
    spark: token("--glyph-spark"),
  };
}

const randomGlyph = () => Math.floor(Math.random() * GLYPHS.length);

/** A stable pseudo-random value in [0, 1) per cell, so the base field does not flicker. */
const cellShade = (index: number) => ((index * 9301 + 49297) % 233280) / 233280;

/**
 * Starts drawing on `canvas`, sized to the window. Returns a function that
 * stops drawing and removes every listener.
 */
export function startGlyphField(canvas: HTMLCanvasElement, options: GlyphFieldOptions): () => void {
  const context = canvas.getContext("2d");
  const base = document.createElement("canvas");
  const baseContext = base.getContext("2d");
  if (!context || !baseContext) return () => undefined;

  const look = readLook(canvas);
  let width = 0;
  let height = 0;
  let columns = 0;
  let rows = 0;
  let grid: number[] = [];
  let sparks: Spark[] = [];
  const trail: Point[] = [];
  let ripples: Ripple[] = [];
  let pointer: Point = { x: -999, y: -999 };
  let frameId = 0;
  let lastFrame = 0;
  let lastBase = 0;

  const glyphAt = (index: number) => GLYPHS.charAt(grid[index] ?? 0);

  const paintBase = () => {
    baseContext.clearRect(0, 0, width, height);
    baseContext.font = look.font;
    baseContext.textBaseline = "top";
    baseContext.fillStyle = look.ink;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        baseContext.globalAlpha = look.baseMin + cellShade(index) * look.baseRange;
        baseContext.fillText(
          glyphAt(index),
          column * look.cell + GLYPH_INSET_X,
          row * look.cell + GLYPH_INSET_Y,
        );
      }
    }
    baseContext.globalAlpha = 1;
  };

  const drawBase = () => {
    context.clearRect(0, 0, width, height);
    context.drawImage(base, 0, 0, width, height);
  };

  const resize = () => {
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    for (const target of [canvas, base]) {
      target.width = Math.round(width * ratio);
      target.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    baseContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    columns = Math.ceil(width / look.cell);
    rows = Math.ceil(height / look.cell);
    grid = Array.from({ length: columns * rows }, randomGlyph);
    paintBase();
    drawBase();
  };

  const brightness = (x: number, y: number, t: number) => {
    const glows = [
      {
        x: width * (0.25 + 0.18 * Math.sin(t * 0.13)),
        y: height * (0.22 + 0.12 * Math.cos(t * 0.11)),
        r: 260,
        a: 0.2,
      },
      {
        x: width * (0.72 + 0.15 * Math.cos(t * 0.09)),
        y: height * (0.55 + 0.2 * Math.sin(t * 0.07)),
        r: 320,
        a: 0.16,
      },
      {
        x: width * (0.5 + 0.3 * Math.sin(t * 0.05 + 2)),
        y: height * (0.85 + 0.1 * Math.cos(t * 0.12)),
        r: 240,
        a: 0.12,
      },
    ];
    let value = 0;
    for (const glow of glows) {
      const dx = x - glow.x;
      const dy = y - glow.y;
      value += glow.a * Math.exp(-(dx * dx + dy * dy) / (0.5 * glow.r * glow.r));
    }
    for (let step = 0; step < trail.length; step += 2) {
      const point = trail[step];
      if (!point) continue;
      const distance = (x - point.x) ** 2 + (y - point.y) ** 2;
      if (distance < 9000) value += 0.35 * (step / trail.length) * Math.exp(-distance / 1800);
    }
    for (const ripple of ripples) {
      const age = t - ripple.t;
      const gap = Math.abs(Math.hypot(x - ripple.x, y - ripple.y) - age * RIPPLE_SPEED);
      if (gap < RIPPLE_WIDTH) value += 0.5 * (1 - age / RIPPLE_LIFE_S) * (1 - gap / RIPPLE_WIDTH);
    }
    return value;
  };

  const draw = (now: number) => {
    const t = now / 1000;
    if (now - lastBase > BASE_REFRESH_MS) {
      for (let swap = 0; swap < BASE_SWAPS_PER_REFRESH; swap++) {
        grid[Math.floor(Math.random() * grid.length)] = randomGlyph();
      }
      paintBase();
      lastBase = now;
    }
    drawBase();

    trail.push({ ...pointer });
    while (trail.length > TRAIL_LENGTH) trail.shift();
    ripples = ripples.filter((ripple) => t - ripple.t < RIPPLE_LIFE_S);

    context.font = look.font;
    context.textBaseline = "top";
    context.fillStyle = look.lit;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = column * look.cell + GLYPH_INSET_X;
        const y = row * look.cell + GLYPH_INSET_Y;
        const value = brightness(x, y, t);
        if (value < LIT_THRESHOLD) continue;
        context.globalAlpha = Math.min(look.litMax, value);
        context.fillText(glyphAt(row * columns + column), x, y);
      }
    }

    for (let added = 0; added < SPARKS_PER_FRAME; added++) {
      sparks.push({ index: Math.floor(Math.random() * grid.length), life: 1 });
    }
    sparks = sparks.filter((spark) => (spark.life -= SPARK_DECAY) > 0);
    context.fillStyle = look.spark;
    for (const spark of sparks) {
      context.globalAlpha = Math.min(look.litMax, spark.life * SPARK_ALPHA);
      context.fillText(
        glyphAt(spark.index),
        (spark.index % columns) * look.cell + GLYPH_INSET_X,
        Math.floor(spark.index / columns) * look.cell + GLYPH_INSET_Y,
      );
    }
    context.globalAlpha = 1;
  };

  const frame = (now: number) => {
    frameId = requestAnimationFrame(frame);
    if (now - lastFrame < look.frameMs) return;
    lastFrame = now;
    draw(now);
  };

  const play = () => {
    if (frameId === 0 && document.visibilityState === "visible") {
      frameId = requestAnimationFrame(frame);
    }
  };
  const pause = () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
  };

  resize();
  if (options.reducedMotion) {
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
    };
  }

  const onVisibility = () => {
    if (document.visibilityState === "visible") play();
    else pause();
  };
  const onPointerMove = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  const onPointerDown = (event: PointerEvent) => {
    ripples.push({ x: event.clientX, y: event.clientY, t: performance.now() / 1000 });
  };

  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  play();

  return () => {
    pause();
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerdown", onPointerDown);
  };
}

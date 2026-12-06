import { useEffect, useRef } from "react";
import { startGlyphField } from "./glyphFieldEngine";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** The animated background behind every route. Decorative: hidden from assistive tech and the pointer. */
export function GlyphField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const query = window.matchMedia(REDUCED_MOTION);
    let stop = startGlyphField(canvas, { reducedMotion: query.matches });
    const restart = () => {
      stop();
      stop = startGlyphField(canvas, { reducedMotion: query.matches });
    };
    query.addEventListener("change", restart);
    return () => {
      query.removeEventListener("change", restart);
      stop();
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      <div className="absolute inset-0 bg-(image:--glyph-vignette)" />
    </div>
  );
}

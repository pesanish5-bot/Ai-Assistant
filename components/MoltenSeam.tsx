"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import type { FaceState } from "@/lib/faceState";

interface MoltenSeamProps {
  state: FaceState;
  /** Latest microphone level 0..1, updated without re-rendering. */
  level: MutableRefObject<number>;
  className?: string;
}

const EMBER = [255, 138, 31] as const;
const MOLTEN = [255, 196, 107] as const;
const ALERT = [255, 90, 60] as const;

/**
 * A thin line of light that shows what Ultron is doing:
 * listening ripples with your voice, thinking sends a bead of light along it,
 * speaking sends pulses outward from the orb, idle glows faintly.
 */
export default function MoltenSeam({ state, level, className }: MoltenSeamProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const drawOnce = useRef<(() => void) | null>(null);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let smoothed = 0;
    let disposed = false;

    const draw = (now: number) => {
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);

      const current = stateRef.current;
      const t = reduced ? 0 : now / 1000;
      const mid = height / 2;
      smoothed += ((current === "listening" ? Math.min(1, level.current * 3) : 0) - smoothed) * 0.18;

      const color = current === "error" ? ALERT : current === "idle" ? EMBER : MOLTEN;
      const strength = current === "idle" ? 0.35 + 0.1 * Math.sin(t * 1.4) : current === "error" ? 0.7 : 0.9;

      // Amplitude envelope: fades at both ends so the seam tapers like a filament.
      const envelope = (x: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, x / width)));

      const yAt = (x: number) => {
        const u = x / width;
        let y = 0;
        if (current === "listening") {
          const amplitude = 1 + smoothed * (mid - 2);
          y = amplitude * (Math.sin(u * 19 - t * 7) * 0.6 + Math.sin(u * 41 + t * 4.3) * 0.4);
        } else if (current === "speaking") {
          // Pulses travel outward from the orb side (left).
          const wave = Math.sin(u * 26 - t * 9) * Math.max(0, Math.sin(u * 3.2 - t * 2.6));
          y = wave * (mid - 3) * (0.55 + 0.45 * Math.sin(t * 5.1));
        } else if (current === "thinking" || current === "transcribing") {
          y = Math.sin(u * 12 - t * 3) * 0.8;
        }
        return mid + y * envelope(x);
      };

      // Glow pass, then the bright core.
      for (const [lineWidth, alpha] of [[6, 0.16], [2.4, 0.5], [1, 1]] as const) {
        context.beginPath();
        for (let x = 0; x <= width; x += 2) {
          if (x === 0) context.moveTo(x, yAt(x));
          else context.lineTo(x, yAt(x));
        }
        const gradient = context.createLinearGradient(0, 0, width, 0);
        const [r, g, b] = color;
        gradient.addColorStop(0, `rgba(${r},${g},${b},0)`);
        gradient.addColorStop(0.15, `rgba(${r},${g},${b},${alpha * strength})`);
        gradient.addColorStop(0.85, `rgba(${r},${g},${b},${alpha * strength})`);
        gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
        context.strokeStyle = gradient;
        context.lineWidth = lineWidth;
        context.lineCap = "round";
        context.stroke();
      }

      if (!reduced && (current === "thinking" || current === "transcribing")) {
        // A bead of light travelling along the seam.
        const x = ((t * 0.55) % 1) * width;
        const bead = context.createRadialGradient(x, yAt(x), 0, x, yAt(x), 14);
        bead.addColorStop(0, "rgba(255,240,214,0.95)");
        bead.addColorStop(0.4, `rgba(${MOLTEN[0]},${MOLTEN[1]},${MOLTEN[2]},0.55)`);
        bead.addColorStop(1, "rgba(255,196,107,0)");
        context.fillStyle = bead;
        context.fillRect(x - 14, 0, 28, height);
      }

      if (!reduced && !disposed && document.visibilityState === "visible") {
        frame = window.requestAnimationFrame(draw);
      }
    };

    const restart = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    };
    drawOnce.current = () => draw(performance.now());
    restart();
    document.addEventListener("visibilitychange", restart);
    return () => {
      disposed = true;
      drawOnce.current = null;
      window.cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [level]);

  // With reduced motion the loop does not run; redraw once per state change.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) drawOnce.current?.();
  }, [state]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

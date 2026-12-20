"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

type Piece = {
  id: number;
  left: number;
  color: string;
  x: number;
  y: number;
  spin: number;
  duration: number;
  size: number;
};

/** Festive but on-palette: brand teal plus warm accents that work on both
    light and dark backgrounds. Decorative only — never carries meaning. */
const COLORS = ["#e84393", "#ffc63d", "#6c5ce7", "#ff8fb8", "#34d399"];

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Deterministic pseudo-random in [0, 1) — render stays pure, and a
    re-render mid-shower doesn't reshuffle the pieces. */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function subscribeToMotionPref(callback: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function prefersReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Dependency-free confetti shower (₹0 constraint: no library). Re-fires each
 * time `burst` increments; renders nothing at rest and stays quiet under
 * prefers-reduced-motion.
 */
export default function Celebrate({ burst }: { burst: number }) {
  // Server snapshot pretends motion is reduced so nothing renders during SSR.
  const reduced = useSyncExternalStore(
    subscribeToMotionPref,
    prefersReducedMotion,
    () => true
  );
  // The last burst whose shower already finished and was cleared.
  const [clearedAt, setClearedAt] = useState(0);

  const pieces = useMemo<Piece[]>(() => {
    if (reduced || burst === 0 || burst <= clearedAt) return [];
    return Array.from({ length: 26 }, (_, i) => {
      const seed = burst * 100 + i;
      return {
        id: seed,
        left: 8 + rand(seed) * 84,
        color: COLORS[i % COLORS.length],
        x: Math.round(rand(seed + 1) * 160 - 80),
        y: Math.round(180 + rand(seed + 2) * 200),
        spin: Math.round(rand(seed + 3) * 540 - 270),
        duration: Math.round(900 + rand(seed + 4) * 500),
        size: Math.round(6 + rand(seed + 5) * 6),
      };
    });
  }, [burst, clearedAt, reduced]);

  useEffect(() => {
    if (burst === 0) return;
    const timer = setTimeout(() => setClearedAt(burst), 1500);
    return () => clearTimeout(timer);
  }, [burst]);

  if (pieces.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          className="animate-confetti absolute rounded-[2px]"
          style={
            {
              left: `${p.left}%`,
              top: "22%",
              width: p.size,
              height: Math.round(p.size * 0.6),
              background: p.color,
              "--confetti-x": `${p.x}px`,
              "--confetti-y": `${p.y}px`,
              "--confetti-spin": `${p.spin}deg`,
              "--confetti-duration": `${p.duration}ms`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

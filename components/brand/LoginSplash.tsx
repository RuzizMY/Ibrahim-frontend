"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { motion, useReducedMotion, type Transition } from "motion/react";
import { cn } from "@/lib/utils";
import { clearSplash, peekSplash } from "@/lib/splash";
import { LOCKUP } from "./logo-paths";

// The logo's own colours (BRAND.md §4). They are fixed artwork, not UI tokens,
// so they do not follow the theme.
const BLUE = "#2563EB";
const LIME = "#C8FF2E";
const WORD = "#FFFFFF";

// Timeline, in seconds: tile pops (0) → bloom spins in (.25) → letters rise
// (.55, staggered) → i-dots drop (1.15) → hold → fade out.
const HOLD_MS = 2100;
const REDUCED_HOLD_MS = 700;
const FADE_MS = 450;

type Phase = "off" | "in" | "out";

const spring: Transition = { type: "spring", stiffness: 260, damping: 18 };

/**
 * Full-screen brand splash played once after a sign-in (see lib/splash.ts).
 * It sits over the app shell, so the dashboard loads underneath it. Any click
 * or key skips it.
 */
export function LoginSplash() {
  // Read the flag in a layout effect: it runs before the first paint, so the
  // dashboard never flashes before the splash, and the server render (always
  // "no splash") still matches the first client render.
  const [phase, setPhase] = useState<Phase>("off");
  const reduce = useReducedMotion();

  useLayoutEffect(() => {
    if (!peekSplash()) return;
    clearSplash();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the sign-in flag, before paint
    setPhase("in");
  }, []);

  // Hold, then fade out. The fade is a CSS transition followed by an unmount,
  // not an exit animation: timers and transitions behave the same everywhere.
  useEffect(() => {
    if (phase === "in") {
      const t = window.setTimeout(
        () => setPhase("out"),
        reduce ? REDUCED_HOLD_MS : HOLD_MS,
      );
      return () => window.clearTimeout(t);
    }
    if (phase === "out") {
      const t = window.setTimeout(() => setPhase("off"), FADE_MS);
      return () => window.clearTimeout(t);
    }
  }, [phase, reduce]);

  const skip = useCallback(() => setPhase((p) => (p === "in" ? "out" : p)), []);

  useEffect(() => {
    if (phase !== "in") return;
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [phase, skip]);

  if (phase === "off") return null;

  return (
    <div
      role="status"
      aria-label="Signed in. Loading Ibrahim"
      onClick={skip}
      style={{ transitionDuration: `${FADE_MS}ms` }}
      className={cn(
        "fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-sidebar transition-opacity ease-in-out",
        phase === "out" && "pointer-events-none opacity-0",
      )}
    >
      {/* a soft blue glow behind the mark — the only decoration */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand/25 blur-[100px]"
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: reduce ? 0 : 1.2, ease: "easeOut" }}
      />

      <motion.svg
        viewBox={LOCKUP.viewBox}
        aria-hidden
        style={{ transitionDuration: `${FADE_MS}ms` }}
        className={cn(
          "relative w-[min(560px,78vw)] transition-transform ease-in",
          phase === "out" && !reduce && "scale-105",
        )}
      >
        {/* tile + open-base slot */}
        <motion.path
          d={LOCKUP.tile}
          fill={BLUE}
          initial={reduce ? false : { scale: 0.4, opacity: 0, rotate: -8 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={spring}
        />

        {/* bloom: spins in from nothing, then settles with a little overshoot */}
        <motion.g
          initial={reduce ? false : { scale: 0, rotate: -240 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ delay: 0.25, duration: 0.9, ease: [0.16, 1.2, 0.3, 1] }}
        >
          {LOCKUP.blades.map((d, i) => (
            <motion.path
              key={i}
              d={d}
              fill={LIME}
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.25 + i * 0.05, duration: 0.2 }}
            />
          ))}
        </motion.g>

        {/* wordmark: each letter rises in turn */}
        {LOCKUP.letters.map((l, i) => (
          <motion.g
            key={i}
            fill={WORD}
            initial={reduce ? false : { y: 36, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ ...spring, delay: 0.55 + i * 0.06 }}
          >
            {l.solid && <path d={l.solid} />}
            {l.rings.map((r, j) => (
              <path key={j} d={r} fillRule="evenodd" />
            ))}
          </motion.g>
        ))}

        {/* the two i-dots drop in last and bounce */}
        {LOCKUP.dots.map((dot, i) => (
          <motion.path
            key={i}
            d={dot.d}
            fill={WORD}
            initial={reduce ? false : { y: -90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{
              type: "spring",
              stiffness: 420,
              damping: 11,
              delay: 1.15 + i * 0.12,
            }}
          />
        ))}
      </motion.svg>
    </div>
  );
}

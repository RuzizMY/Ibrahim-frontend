"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * Screensaver: after IDLE_MS with no mouse, keyboard, wheel or touch input, an
 * aquarium (a reef photo with fish swimming over it) covers the app with the Ibrahim lockup floating in the middle. Any
 * input fades it out again. The page underneath stays mounted and untouched.
 *
 * The photo and fish are fixed artwork (like the logo in LoginSplash),
 * so their colours do not follow the theme tokens.
 */
const IDLE_MS = 2 * 60 * 1000;
const CHECK_MS = 1000;
const FADE_MS = 600;

const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "pointerdown"] as const;

type Phase = "off" | "in" | "out";

type Fish = {
  x: number;
  y: number;
  size: number; // body length in px
  speed: number; // px per second, sign = direction
  phase: number; // tail / bob phase
  bob: number; // vertical bob amplitude
  body: string;
  fin: string;
  stripe: string | null;
  depth: number; // 0 (far) … 1 (near) — draw order + opacity
};


const PALETTE: Array<Pick<Fish, "body" | "fin" | "stripe">> = [
  { body: "#FF8A3D", fin: "#FFB27A", stripe: "#FFFFFF" }, // clownfish
  { body: "#2E7DF6", fin: "#7FB2FF", stripe: "#0B2A6B" }, // blue tang
  { body: "#C8FF2E", fin: "#E6FF9A", stripe: null }, // brand lime
  { body: "#FFD23F", fin: "#FFE89A", stripe: "#2B2B2B" }, // butterflyfish
  { body: "#E0567A", fin: "#F59AB2", stripe: null },
  { body: "#9B6BFF", fin: "#C6AEFF", stripe: "#FFD23F" },
  { body: "#5ED6C9", fin: "#A9F0E8", stripe: null },
  { body: "#F2F4F8", fin: "#C9D2E3", stripe: "#FF8A3D" },
];

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

function makeFish(w: number, h: number, anywhere: boolean): Fish {
  const big = Math.random() < 0.22;
  const size = big ? rand(70, 130) : rand(18, 42);
  const dir = Math.random() < 0.5 ? -1 : 1;
  const speed = (big ? rand(25, 50) : rand(45, 110)) * dir;
  const colors = pick(PALETTE);
  return {
    x: anywhere ? rand(0, w) : dir > 0 ? -size * 2 : w + size * 2,
    y: rand(h * 0.08, h * 0.82),
    size,
    speed,
    phase: rand(0, Math.PI * 2),
    bob: rand(4, 16),
    ...colors,
    depth: big ? rand(0.55, 1) : rand(0.2, 1),
  };
}

function drawFish(ctx: CanvasRenderingContext2D, f: Fish, t: number) {
  const L = f.size;
  const H = L * 0.42;
  const wag = Math.sin(t * (6 + 120 / L) + f.phase) * 0.35;
  const y = f.y + Math.sin(t * 0.8 + f.phase) * f.bob;

  ctx.save();
  ctx.translate(f.x, y);
  if (f.speed < 0) ctx.scale(-1, 1);
  ctx.globalAlpha = 0.45 + f.depth * 0.55;

  // tail
  ctx.save();
  ctx.translate(-L * 0.42, 0);
  ctx.rotate(wag);
  ctx.fillStyle = f.fin;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-L * 0.2, -H * 0.2, -L * 0.32, -H * 0.62);
  ctx.quadraticCurveTo(-L * 0.24, 0, -L * 0.32, H * 0.62);
  ctx.quadraticCurveTo(-L * 0.2, H * 0.2, 0, 0);
  ctx.fill();
  ctx.restore();

  // dorsal + belly fins
  ctx.fillStyle = f.fin;
  ctx.beginPath();
  ctx.moveTo(-L * 0.15, -H * 0.38);
  ctx.quadraticCurveTo(0, -H * 0.95, L * 0.15, -H * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-L * 0.05, H * 0.38);
  ctx.quadraticCurveTo(L * 0.04, H * 0.8 + wag * 4, L * 0.12, H * 0.38);
  ctx.closePath();
  ctx.fill();

  // body
  const grad = ctx.createLinearGradient(0, -H / 2, 0, H / 2);
  grad.addColorStop(0, f.body);
  grad.addColorStop(1, shade(f.body, -0.25));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, L * 0.5, H / 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // stripes
  if (f.stripe) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, L * 0.5, H / 2, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = f.stripe;
    ctx.globalAlpha *= 0.85;
    for (const sx of [-0.18, 0.12]) ctx.fillRect(L * sx, -H, L * 0.07, H * 2);
    ctx.restore();
  }

  // eye
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(L * 0.3, -H * 0.1, Math.max(1.5, L * 0.065), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0B1020";
  ctx.beginPath();
  ctx.arc(L * 0.315, -H * 0.1, Math.max(0.9, L * 0.035), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * (1 + amt))));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function Aquarium({ animate }: { animate: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let fish: Fish[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(40, Math.max(14, (w * h) / 45000)));
      fish = Array.from({ length: count }, () => makeFish(w, h, true));
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    let last = performance.now();
    const start = last;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;

      ctx.clearRect(0, 0, w, h);

      // fish, far ones first
      fish.sort((a, b) => a.depth - b.depth);
      for (let i = 0; i < fish.length; i++) {
        const f = fish[i];
        if (animate) f.x += f.speed * dt * (0.6 + f.depth * 0.4);
        if (f.x > w + f.size * 2.5 || f.x < -f.size * 2.5) fish[i] = makeFish(w, h, false);
        drawFish(ctx, fish[i], animate ? t : 0);
      }

      if (animate) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [animate]);

  return <canvas ref={ref} className="absolute inset-0 size-full" aria-hidden />;
}

export function IdleAquarium() {
  const [phase, setPhase] = useState<Phase>("off");
  const reduce = useReducedMotion();
  const lastActivity = useRef(0);
  const phaseRef = useRef<Phase>("off");
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    lastActivity.current = Date.now();

    const onActivity = () => {
      lastActivity.current = Date.now();
      if (phaseRef.current === "in") setPhase("out");
    };
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { passive: true, capture: true });

    const check = window.setInterval(() => {
      if (phaseRef.current !== "off") return;
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActivity.current >= IDLE_MS) setPhase("in");
    }, CHECK_MS);

    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true });
      window.clearInterval(check);
    };
  }, []);

  useEffect(() => {
    if (phase !== "out") return;
    const t = window.setTimeout(() => setPhase("off"), FADE_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "off") return null;

  return (
    <div
      aria-hidden
      className={cn(
        "fixed inset-0 z-[100] cursor-none overflow-hidden bg-[#03061B] transition-opacity",
        phase === "in" ? "opacity-100 animate-in fade-in duration-1000" : "opacity-0 duration-500",
      )}
    >
      {/* reef photo as the backdrop; the canvas only adds swimming fish over it */}
      {/* eslint-disable-next-line @next/next/no-img-element -- static full-bleed backdrop */}
      <img src="/brand/aquarium.webp" alt="" className="absolute inset-0 size-full object-cover" />
      <Aquarium animate={!reduce} />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <motion.img
          src="/brand/svg/ibrahim-horizontal-reversed.svg"
          alt=""
          className="w-[min(60vw,520px)] drop-shadow-[0_8px_40px_rgba(37,99,235,0.45)]"
          animate={reduce ? undefined : { y: [0, -14, 0], rotate: [0, -1, 0, 1, 0] }}
          transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>
    </div>
  );
}

"use client";

import Image from "next/image";
import {
  archivoBlack,
  bebas,
  instrumentSerif,
  jetbrains,
  playfair,
  spaceGrotesk,
} from "@/lib/auth-fonts";

// Vendored into public/ rather than hotlinked: the login screen is the one page
// that must render with no third party reachable.
const BACKGROUND_IMAGE_URL = "/auth-bg.jpg";

// Six bands, alternating direction. Every row gets its own face, tint and pace
// so nothing lines up into a single moving block.
const MARQUEE_ROWS = [
  {
    word: "Observability",
    direction: "ltr",
    duration: "72s",
    font: playfair.className,
    className: "text-sky-300/80 italic tracking-normal",
  },
  {
    word: "OS Fleet",
    direction: "rtl",
    duration: "58s",
    font: bebas.className,
    className: "text-emerald-300/80 uppercase tracking-wide",
  },
  {
    word: "Analytics",
    direction: "ltr",
    duration: "84s",
    font: jetbrains.className,
    className: "text-amber-300/75 uppercase tracking-tight",
  },
  {
    word: "Cloud",
    direction: "rtl",
    duration: "66s",
    font: instrumentSerif.className,
    className: "text-violet-300/80 tracking-normal",
  },
  {
    word: "Intelligence & Agentic",
    direction: "ltr",
    duration: "95s",
    font: spaceGrotesk.className,
    className: "text-rose-300/75 tracking-tight",
  },
  {
    word: "Operational",
    direction: "rtl",
    duration: "78s",
    font: archivoBlack.className,
    className: "text-cyan-300/70 uppercase tracking-tighter",
  },
] as const;

const REPEATS = 6;

function MarqueeRow({
  word,
  direction,
  duration,
  font,
  className,
}: {
  word: string;
  direction: "ltr" | "rtl";
  duration: string;
  font: string;
  className: string;
}) {
  // Rendered twice: the animation shifts by exactly one copy's width.
  const copy = (
    <div className="flex shrink-0 items-center">
      {Array.from({ length: REPEATS }).map((_, i) => (
        <span key={i} className={`px-6 text-4xl lg:text-5xl ${font} ${className}`}>
          {word}
          <span className="px-6 text-white/20">/</span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="overflow-hidden py-1">
      <div
        className={`auth-marquee-track ${
          direction === "ltr" ? "auth-marquee-ltr" : "auth-marquee-rtl"
        }`}
        style={{ ["--auth-marquee-duration" as string]: duration }}
      >
        {copy}
        {copy}
      </div>
    </div>
  );
}

export function AuthSplitLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-background md:grid-cols-2">
      {/* Left — form, on the §8 grid backdrop with one teal glow behind it. */}
      <div className="relative flex flex-col justify-center overflow-hidden px-6 py-10 sm:px-10 lg:px-16">
        <div aria-hidden className="grid-backdrop pointer-events-none absolute inset-0" />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-48 left-1/2 h-[400px] w-[800px] -translate-x-1/2 rounded-full bg-primary/25 opacity-35 blur-[80px]"
        />
        <div className="relative mx-auto w-full max-w-sm space-y-8">
          <div className="flex items-center gap-2.5">
            <Image
              src="/logo_ibrahim.png"
              alt="Ibrahim"
              width={28}
              height={28}
              className="rounded-full ring-1 ring-border"
              priority
            />
            <span className="text-sm font-semibold tracking-tight text-foreground">Ibrahim</span>
          </div>
          {children}
        </div>
      </div>

      {/* Right — image + marquee. Hidden on phones. */}
      <div className="relative hidden overflow-hidden border-l border-border bg-[#0b1220] md:block">
        <Image
          src={BACKGROUND_IMAGE_URL}
          alt=""
          fill
          sizes="50vw"
          priority
          aria-hidden
          className="object-cover object-center"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-br from-black/80 via-black/50 to-primary/30"
        />

        <div className="relative flex h-full flex-col justify-center gap-3">
          {MARQUEE_ROWS.map((row) => (
            <MarqueeRow
              key={row.word}
              word={row.word}
              direction={row.direction}
              duration={row.duration}
              font={row.font}
              className={row.className}
            />
          ))}
        </div>

        <div className="absolute inset-x-0 bottom-0 p-10">
          <p className="max-w-md text-sm text-white/70">
            One platform for pipelines, deployments, workflows, metrics, logs and alerts — with
            agents that act on what they see.
          </p>
        </div>
      </div>
    </div>
  );
}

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

// Placeholder — swap for the real marketing asset when it lands.
const BACKGROUND_IMAGE_URL =
  "https://images.unsplash.com/photo-1749169491742-6e2b3381ec38?q=80&w=687&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D";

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
        <span
          key={i}
          className={`px-6 text-4xl lg:text-5xl ${font} ${className}`}
        >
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
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-2">
      {/* Left — form */}
      <div className="flex flex-col justify-center px-6 py-10 sm:px-10 lg:px-16">
        <div className="mx-auto w-full max-w-sm space-y-8">
          <div className="flex items-center gap-2">
            <Image
              src="/logo_ibrahim.png"
              alt="Ibrahim"
              width={28}
              height={28}
              className="rounded"
              priority
            />
            <span className="text-sm font-semibold tracking-tight">Ibrahim</span>
          </div>
          {children}
        </div>
      </div>

      {/* Right — image + marquee. Hidden on phones. */}
      <div className="relative hidden overflow-hidden bg-[#0b1220] md:block">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${BACKGROUND_IMAGE_URL}")` }}
          aria-hidden
        />
        <div
          className="absolute inset-0 bg-gradient-to-br from-black/80 via-black/50 to-primary/30"
          aria-hidden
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
            One platform for pipelines, deployments, workflows, metrics, logs and
            alerts — with agents that act on what they see.
          </p>
        </div>
      </div>
    </div>
  );
}

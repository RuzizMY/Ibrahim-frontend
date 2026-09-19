"use client";

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Content card with a teal glow that follows the cursor on hover. */
export function GlowCard({ className, children, onPointerMove, ...props }: ComponentProps<"div">) {
  return (
    <div
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
        onPointerMove?.(e);
      }}
      className={cn(
        "group/glow surface-highlight relative overflow-hidden rounded-lg border border-border bg-card p-6 transition-colors duration-300 hover:border-border-strong",
        className,
      )}
      {...props}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/glow:opacity-100"
        style={{
          background:
            "radial-gradient(320px circle at var(--mx,50%) var(--my,50%), color-mix(in oklab, var(--primary) 8%, transparent), transparent 70%)",
        }}
      />
      <div className="relative">{children}</div>
    </div>
  );
}

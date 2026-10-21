"use client";

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { statusWashClass, type Status } from "./status";

/** Content card. Give it a `status` and it takes a soft fill and hairline in that tone. */
export function GlowCard({
  className,
  children,
  status,
  ...props
}: ComponentProps<"div"> & { status?: Status }) {
  return (
    <div
      className={cn(
        "group/glow surface-highlight relative overflow-hidden rounded-lg border border-border bg-card p-6 transition-colors duration-300 hover:border-border-strong",
        statusWashClass(status),
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

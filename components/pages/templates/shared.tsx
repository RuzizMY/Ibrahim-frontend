"use client";

import { LayoutTemplate } from "lucide-react";
import { cn } from "@/lib/utils";

/** An emoji icon, or the generic template glyph. `icon` is untyped on preview nodes. */
export function TemplateGlyph({ icon, className }: { icon: unknown; className?: string }) {
  const emoji =
    icon && typeof icon === "object" && (icon as { kind?: unknown }).kind === "emoji"
      ? String((icon as { value?: unknown }).value ?? "")
      : "";
  if (emoji) return <span className={cn("shrink-0 leading-none", className)}>{emoji}</span>;
  return <LayoutTemplate className={cn("h-4 w-4 shrink-0 text-muted-foreground", className)} />;
}

/** "project-management" → "Project management" */
export function categoryLabel(slug: string): string {
  const s = slug.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const VAR_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** Mirrors the server's substitution: an undeclared placeholder renders empty. */
export function substitute(value: string, vars: Record<string, string>): string {
  return value.replace(VAR_RE, (_, key: string) => vars[key] ?? "");
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

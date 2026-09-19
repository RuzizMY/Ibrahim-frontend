import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Eyebrow, type Status } from "./status";

const noticeTone: Record<Status, string> = {
  ok: "bg-ok/12 text-ok",
  info: "bg-info/12 text-info",
  warn: "bg-warn/12 text-warn",
  error: "bg-error/12 text-error",
  deploy: "bg-deploy/12 text-deploy",
  neutral: "bg-elev-3 text-muted-foreground",
};

/**
 * Tinted notice strip — state as a 12% tint, never a coloured card (§2.2).
 * The colour is the state; the text says why.
 */
export function Notice({
  tone = "warn",
  icon,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { tone?: Status; icon?: ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-md px-2.5 py-2 text-xs", noticeTone[tone], className)} {...props}>
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-3.5">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Page header (§0 "How to port a page"): eyebrow → title → 13px muted subtitle, actions right. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3 pb-3", className)}>
      <div className="min-w-0">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className={cn("text-2xl font-semibold tracking-tight", eyebrow && "mt-1.5")}>{title}</h1>
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Keyboard hint chip: `⌘S`, `/`. */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-elev-2 px-1 font-sans text-[11px] text-fg-subtle",
        className,
      )}
      {...props}
    />
  );
}

import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Eyebrow, type Status } from "./status";

const noticeTone: Record<Status, string> = {
  ok: "border-ok/15 bg-ok/10 text-ok dark:border-ok/25",
  info: "border-info/15 bg-info/10 text-info dark:border-info/25",
  warn: "border-warn/15 bg-warn/10 text-warn dark:border-warn/25",
  error: "border-error/15 bg-error/10 text-error dark:border-error/25",
  deploy: "border-deploy/15 bg-deploy/10 text-deploy dark:border-deploy/25",
  neutral: "border-border bg-muted/50 text-muted-foreground",
};

/**
 * Tinted notice strip — state as a 10% tint and hairline, never a coloured card.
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
    <div className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-xs", noticeTone[tone], className)} {...props}>
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-3.5">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Page header (STYLING.md §3.4): eyebrow → title → muted one-liner, actions right. */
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
    <div className={cn("flex flex-col gap-3 pb-1 lg:flex-row lg:items-center lg:justify-between", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className="text-2xl leading-tight font-semibold text-balance">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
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
        "pointer-events-none inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none",
        className,
      )}
      {...props}
    />
  );
}

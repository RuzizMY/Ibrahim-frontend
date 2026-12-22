import type { ComponentProps, ReactNode } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { Info } from "lucide-react";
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

/**
 * Page header (STYLING.md §3.4): title (+ optional back-link eyebrow), actions right.
 *
 * The description is for a reader who has nothing on the page yet: it is drawn
 * under the title only when `empty` is true. Otherwise — data present, or still
 * loading — it moves into an ⓘ tooltip beside the title, so space on a laptop or
 * tablet goes to the content and the explanation is still one hover away.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  empty = false,
  actions,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** True when the page has nothing to show yet: the description is drawn in full. */
  empty?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const inline = description != null && empty;
  const tip = description != null && !empty;
  return (
    <div className={cn("flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between", className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate text-lg leading-tight font-semibold tracking-tight">{title}</h1>
          {tip && <InfoTip>{description}</InfoTip>}
        </div>
        {inline && <p className="text-[13px] text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A small ⓘ that shows its children on hover or focus. */
export function InfoTip({
  children,
  label = "About this page",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        aria-label={label}
        className={cn(
          "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        <Info className="size-3.5" />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" align="start" sideOffset={6} className="isolate z-50">
          <Tooltip.Popup className="max-w-xs rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs leading-relaxed text-popover-foreground shadow-md">
            {children}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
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

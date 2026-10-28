import type { ComponentProps, ReactNode } from "react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

/**
 * The Lucent tray (STYLING.md §5.1): a grey `bg-muted/50` shell with a hairline,
 * an optional header sitting ON the tray, and the content in a white panel
 * (`FramePanel`) whose border overlaps the tray's, so the two read as one
 * object. Use for consoles, log viewers, editors, graph canvases, tables and
 * detail-page bodies. The last crumb is the title; earlier crumbs are context.
 */
export function Frame({
  crumbs,
  right,
  bodyClassName,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { crumbs?: ReactNode[]; right?: ReactNode; bodyClassName?: string }) {
  const hasHeader = (crumbs != null && crumbs.length > 0) || right != null;
  const title = crumbs && crumbs.length > 0 ? crumbs[crumbs.length - 1] : null;
  const context = crumbs && crumbs.length > 1 ? crumbs.slice(0, -1) : [];
  return (
    <div
      data-slot="frame"
      className={cn("flex flex-col rounded-xl border border-border bg-muted/50 bg-clip-padding", className)}
      {...props}
    >
      {hasHeader && (
        <div
          data-slot="frame-panel-header"
          className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5 tabular-nums sm:flex-nowrap sm:px-4"
        >
          {title != null && (
            <span className="flex min-w-0 items-baseline gap-1.5 truncate text-sm">
              {context.map((c, i) => (
                <Fragment key={i}>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{c}</span>
                  <span className="hidden text-xs text-muted-foreground/60 sm:inline">/</span>
                </Fragment>
              ))}
              <span data-slot="frame-panel-title" className="truncate font-semibold text-foreground">
                {title}
              </span>
            </span>
          )}
          {right && <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 sm:shrink-0 sm:flex-nowrap">{right}</div>}
        </div>
      )}
      <FramePanel className={cn("space-y-3 p-3 text-sm sm:p-4", !hasHeader && "-mt-px", bodyClassName)}>{children}</FramePanel>
    </div>
  );
}

/** The white card inside a Frame tray — card surface, hairline, shadow-xs. */
export function FramePanel({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="frame-panel"
      className={cn(
        "surface-highlight relative -mx-px -mb-px overflow-hidden rounded-xl border border-border bg-card bg-clip-padding",
        className,
      )}
      {...props}
    />
  );
}

/** Title-left / meta-right header used by panels, widgets and cards. */
export function PanelHeader({
  title,
  meta,
  icon,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3 text-sm", className)}>
      <span className="flex min-w-0 items-center gap-2 font-semibold text-foreground">
        {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
        <span className="truncate">{title}</span>
      </span>
      {meta != null && <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{meta}</span>}
    </div>
  );
}

/** A standalone or nested panel — card surface, hairline, shadow-xs. */
export function Panel({
  title,
  meta,
  icon,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & { title?: ReactNode; meta?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cn("surface-highlight rounded-xl border border-border bg-card p-4", className)} {...props}>
      {title != null && <PanelHeader title={title} meta={meta} icon={icon} />}
      <div className={title != null ? "mt-3" : undefined}>{children}</div>
    </div>
  );
}

/** Compact raised widget — icon header, p-4. */
export function Widget({
  title,
  meta,
  icon,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & { title?: ReactNode; meta?: ReactNode; icon?: ReactNode }) {
  return (
    <div
      className={cn("surface-highlight rounded-xl border border-border bg-card p-4 text-sm", className)}
      {...props}
    >
      {title != null && <PanelHeader title={title} meta={meta} icon={icon} />}
      <div className={title != null ? "mt-4" : undefined}>{children}</div>
    </div>
  );
}

import type { ComponentProps, ReactNode } from "react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

/**
 * Window chrome: 36px title bar with three gray dots and a breadcrumb
 * (workspace / env / resource). Use for consoles, log viewers, editors,
 * graph canvases and detail-page bodies.
 */
export function Frame({
  crumbs,
  right,
  bodyClassName,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { crumbs?: ReactNode[]; right?: ReactNode; bodyClassName?: string }) {
  return (
    <div className={cn("surface-highlight overflow-hidden rounded-xl border border-border bg-card", className)} {...props}>
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-3 py-1.5 tabular-nums text-xs sm:h-9 sm:flex-nowrap sm:px-4 sm:py-0">
        <span className="hidden shrink-0 gap-1.5 sm:flex" aria-hidden>
          <span className="size-2.5 rounded-full bg-elev-3" />
          <span className="size-2.5 rounded-full bg-elev-3" />
          <span className="size-2.5 rounded-full bg-elev-3" />
        </span>
        {crumbs && crumbs.length > 0 && (
          <span className="min-w-0 truncate text-fg-subtle">
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && <span className="px-1.5 text-fg-subtle/60">/</span>}
                <span className={i === crumbs.length - 1 ? "text-muted-foreground" : undefined}>{c}</span>
              </Fragment>
            ))}
          </span>
        )}
        {right && <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 sm:shrink-0 sm:flex-nowrap">{right}</div>}
      </div>
      <div className={cn("space-y-3 p-3 text-[13px] sm:p-4", bodyClassName)}>{children}</div>
    </div>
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
    <div className={cn("flex items-center justify-between gap-3 text-xs", className)}>
      <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
        {icon && <span className="shrink-0 text-fg-subtle [&_svg]:size-4">{icon}</span>}
        <span className="truncate">{title}</span>
      </span>
      {meta != null && <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{meta}</span>}
    </div>
  );
}

/** Nested card inside a frame — elev-2, no highlight. */
export function Panel({
  title,
  meta,
  icon,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & { title?: ReactNode; meta?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cn("rounded-lg border border-border bg-elev-2 p-3.5", className)} {...props}>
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
      className={cn("surface-highlight rounded-lg border border-border bg-card/95 p-4 text-[13px] backdrop-blur-sm", className)}
      {...props}
    >
      {title != null && <PanelHeader title={title} meta={meta} icon={icon} className="text-[13px]" />}
      <div className={title != null ? "mt-4" : undefined}>{children}</div>
    </div>
  );
}

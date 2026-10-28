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
  description,
  right,
  bodyClassName,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { crumbs?: ReactNode[]; description?: ReactNode; right?: ReactNode; bodyClassName?: string }) {
  const hasHeader = (crumbs != null && crumbs.length > 0) || right != null || description != null;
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
          className="flex min-h-10 flex-col gap-3 px-3 py-2.5 tabular-nums sm:flex-row sm:items-center sm:justify-between sm:px-4"
        >
          {title != null && (
            <div className="flex min-w-0 flex-col gap-px text-sm">
              <span className="flex min-w-0 items-baseline gap-1.5 truncate">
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
              {description != null && (
                <span data-slot="frame-panel-description" className="truncate text-muted-foreground">
                  {description}
                </span>
              )}
            </div>
          )}
          {right && (
            <div className="flex max-w-full flex-wrap items-center gap-2 sm:ml-auto sm:shrink-0 sm:flex-nowrap sm:justify-end">{right}</div>
          )}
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

/**
 * Title-left / meta-right header used by panels, widgets and cards: a semibold
 * title with an optional muted description under it (Tempo's "Completion Pace /
 * Tasks completed vs target"), and the meta — a legend, a count, actions — on
 * the right.
 */
export function PanelHeader({
  title,
  description,
  meta,
  icon,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="flex min-w-0 items-center gap-2">
        {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
        <div className="flex min-w-0 flex-col gap-px">
          <span className="truncate font-semibold text-foreground">{title}</span>
          {description != null && <span className="truncate text-muted-foreground">{description}</span>}
        </div>
      </div>
      {meta != null && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 tabular-nums text-xs text-muted-foreground sm:justify-end">
          {meta}
        </div>
      )}
    </div>
  );
}

type TitledProps = Omit<ComponentProps<"div">, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
};

/**
 * A titled card is a tray (STYLING.md §5.1): the header sits on the grey
 * `bg-muted/50` shell and the content is a white `FramePanel` inset into it.
 * Without a title there is nothing to sit on the tray, so it is a plain card.
 */
function TitledCard({
  title,
  description,
  meta,
  icon,
  className,
  bodyClassName,
  children,
  ...props
}: TitledProps & { bodyClassName: string }) {
  if (title == null) {
    return (
      <div className={cn("surface-highlight rounded-xl border border-border bg-card", bodyClassName, className)} {...props}>
        {children}
      </div>
    );
  }
  return (
    <div
      className={cn("flex flex-col rounded-xl border border-border bg-muted/50 bg-clip-padding", className)}
      {...props}
    >
      <PanelHeader title={title} description={description} meta={meta} icon={icon} className="px-4 py-2.5" />
      <FramePanel className={cn("flex-1", bodyClassName)}>{children}</FramePanel>
    </div>
  );
}

/** A standalone or nested panel. Titled → tray + inset panel; untitled → plain card. */
export function Panel(props: TitledProps) {
  return <TitledCard bodyClassName="p-4" {...props} />;
}

/** Compact raised widget — the same tray, with body text at text-sm. */
export function Widget(props: TitledProps) {
  return <TitledCard bodyClassName="p-4 text-sm" {...props} />;
}

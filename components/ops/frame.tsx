import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./notice";

/**
 * The Lucent tray (STYLING.md §5.1): a grey `bg-muted/50` shell with a hairline,
 * an optional header sitting ON the tray, and the content in a white panel
 * (`FramePanel`) whose border overlaps the tray's, so the two read as one
 * object. Use for consoles, log viewers, editors, graph canvases, tables and
 * detail-page bodies. The last crumb is the title. Earlier crumbs are not drawn:
 * the topbar breadcrumb already says where the page is, so a tray repeating
 * `workspace / area /` was a second copy of it. Callers may still pass them.
 *
 * `description` explains the section to a reader who has nothing in it yet: it
 * is drawn under the title only when `empty` is true, otherwise it sits in an ⓘ
 * tooltip beside the title. `detail` is DATA about the section (a count, a
 * window, a source) and is always drawn under the title.
 */
export function Frame({
  crumbs,
  description,
  empty = false,
  detail,
  right,
  bodyClassName,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  crumbs?: ReactNode[];
  description?: ReactNode;
  /** True when the section has nothing to show yet: the description is drawn in full. */
  empty?: boolean;
  /** Data about the section, always visible under the title. */
  detail?: ReactNode;
  right?: ReactNode;
  bodyClassName?: string;
}) {
  const hasHeader = (crumbs != null && crumbs.length > 0) || right != null || description != null || detail != null;
  const title = crumbs && crumbs.length > 0 ? crumbs[crumbs.length - 1] : null;
  return (
    <div
      data-slot="frame"
      className={cn("flex flex-col rounded-xl border border-border bg-muted/50 bg-clip-padding dark:bg-background", className)}
      {...props}
    >
      {hasHeader && (
        <div
          data-slot="frame-panel-header"
          className="flex min-h-10 flex-col gap-2 px-3 py-2 tabular-nums sm:flex-row sm:items-center sm:justify-between sm:px-4"
        >
          {title != null && (
            <div className="flex min-w-0 flex-col gap-px text-sm">
              <SectionTitle title={title} description={description} empty={empty} slot="frame-panel-title" />
              <SectionSubline description={description} empty={empty} detail={detail} slot="frame-panel-description" />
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

/** A section title with the description as an ⓘ tooltip unless the section is empty. */
function SectionTitle({
  title,
  description,
  empty,
  slot,
}: {
  title: ReactNode;
  description?: ReactNode;
  empty: boolean;
  slot?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span data-slot={slot} className="truncate font-semibold text-foreground">
        {title}
      </span>
      {description != null && !empty && (
        <InfoTip label="About this section" className="size-4">
          {description}
        </InfoTip>
      )}
    </span>
  );
}

/** The muted line under a section title: the description on an empty section, then any detail. */
function SectionSubline({
  description,
  empty,
  detail,
  slot,
}: {
  description?: ReactNode;
  empty: boolean;
  detail?: ReactNode;
  slot?: string;
}) {
  return (
    <>
      {description != null && empty && (
        <span data-slot={slot} className="text-muted-foreground">
          {description}
        </span>
      )}
      {detail != null && <span className="truncate text-muted-foreground">{detail}</span>}
    </>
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
 * the right. Same rule as `Frame`: `description` is a tooltip unless `empty`;
 * `detail` is data and always visible.
 */
export function PanelHeader({
  title,
  description,
  empty = false,
  detail,
  meta,
  icon,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  empty?: boolean;
  detail?: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="flex min-w-0 items-center gap-2">
        {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
        <div className="flex min-w-0 flex-col gap-px">
          <SectionTitle title={title} description={description} empty={empty} />
          <SectionSubline description={description} empty={empty} detail={detail} />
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
  empty?: boolean;
  detail?: ReactNode;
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
  empty,
  detail,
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
      className={cn("flex flex-col rounded-xl border border-border bg-muted/50 bg-clip-padding dark:bg-background", className)}
      {...props}
    >
      <PanelHeader title={title} description={description} empty={empty} detail={detail} meta={meta} icon={icon} className="px-4 py-2" />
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

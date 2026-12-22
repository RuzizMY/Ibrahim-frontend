"use client";

// The sidebar view for ONE object (an application, a node, a cluster, a zone)
// instead of a tab row on its page. Opening the object drills the sidebar into
// it: a back arrow, the object's name, a link to the list it came from, then
// every group with all of its pages. On the collapsed rail the same groups become
// flyouts (`entityRailGroups` → Sidebar's NavIconMenu).
//
// A view is addressed one of two ways, chosen per object:
// - a path segment (`/apps/<id>/logs`), the default, where the pathname alone
//   says where you are;
// - a query parameter (`/kubernetes/clusters/<id>?view=workloads`), for pages
//   that already shipped deep links in that shape and must keep them.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, Check, ChevronsUpDown, List, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { groupLabelClass, menuButtonClass } from "@/components/layout/sidebar-parts";
import { StatusDot, type Status } from "@/components/ops";

export interface EntityNavPage {
  /** path mode: "" = the object's root page. query mode: the parameter's value. */
  segment: string;
  label: string;
  icon: LucideIcon;
  /** more segments that light this entry up — one entry standing for pages with a tab row of their own */
  also?: string[];
}

export interface EntityNavGroup {
  label: string;
  icon: LucideIcon;
  pages: EntityNavPage[];
}

/** Query mode — the view lives in `?<param>=`, absent meaning `fallback`. */
export interface EntityNavQuery {
  param: string;
  fallback: string;
  /** maps a raw value (a legacy name, an unknown one) to the view it shows */
  resolve?: (raw: string) => string;
}

export function entityPageHref(base: string, segment: string, query?: EntityNavQuery): string {
  if (query) return segment === query.fallback ? base : `${base}?${query.param}=${encodeURIComponent(segment)}`;
  return segment ? `${base}/${segment}` : base;
}

export function entityPageActive(
  pathname: string,
  search: URLSearchParams | null,
  base: string,
  segment: string,
  query?: EntityNavQuery,
): boolean {
  if (query) {
    if (pathname !== base) return false;
    const raw = search?.get(query.param) ?? query.fallback;
    return (query.resolve ? query.resolve(raw) : raw) === segment;
  }
  const href = entityPageHref(base, segment);
  return segment ? pathname === href || pathname.startsWith(`${href}/`) : pathname === href;
}

/** A page entry is active on its own segment or any of its `also` segments. */
function pageActive(
  pathname: string,
  search: URLSearchParams | null,
  base: string,
  page: EntityNavPage,
  query?: EntityNavQuery,
): boolean {
  return [page.segment, ...(page.also ?? [])].some((seg) => entityPageActive(pathname, search, base, seg, query));
}

/** The groups in the Sidebar's NavGroup shape, for the collapsed rail. */
export function entityRailGroups(
  groups: EntityNavGroup[],
  base: string,
  search: URLSearchParams | null,
  query?: EntityNavQuery,
) {
  return groups.map((g) => ({
    title: g.label,
    icon: g.icon,
    items: g.pages.map((p) => ({
      href: entityPageHref(base, p.segment, query),
      label: p.label,
      icon: p.icon,
      match: (pathname: string) => pageActive(pathname, search, base, p, query),
    })),
  }));
}

/** Render inside a <Suspense> — it reads the search params. */
export function EntitySidebarPanel({
  title,
  base,
  groups,
  pathname,
  listHref,
  listLabel,
  query,
}: {
  title: string;
  /** kept for callers; the panel draws each page's own icon */
  icon?: LucideIcon;
  /** the object's root route, e.g. `/apps/<id>` */
  base: string;
  groups: EntityNavGroup[];
  pathname: string;
  listHref: string;
  /** where Back goes, and its accessible name ("All apps") */
  listLabel: string;
  query?: EntityNavQuery;
}) {
  const search = useSearchParams();
  const href = (segment: string) => entityPageHref(base, segment, query);
  const active = (page: EntityNavPage) => pageActive(pathname, search, base, page, query);

  return (
    <div className="relative flex w-full min-w-0 flex-col p-2">
      {/* Back = up one level: the list this object came from (/apps, /infrastructure, …).
          Navigating there drills the sidebar back to that section by itself. */}
      <div className="mb-2 flex h-8 items-center gap-1.5">
        <Link
          href={listHref}
          title={listLabel}
          aria-label={listLabel}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
        >
          <ArrowLeft aria-hidden />
        </Link>
        <span className="truncate text-sm font-medium text-foreground" title={title}>
          {title}
        </span>
      </div>

      {/* Same shape as the main sidebar's open groups: a plain heading, then full
          rows with their icons — no indented hairline. A one-page group is just
          its row, the way a one-page section is on the main list. */}
      <div className="flex flex-col gap-2">
        {groups.map((group) =>
          group.pages.length === 1 ? (
            <ul key={group.label} className="flex flex-col gap-px">
              <li className="relative">
                <Link
                  href={href(group.pages[0]!.segment)}
                  title={group.label}
                  data-active={active(group.pages[0]!)}
                  className={menuButtonClass}
                >
                  <group.icon aria-hidden />
                  <span>{group.label}</span>
                </Link>
              </li>
            </ul>
          ) : (
            <div key={group.label} className="flex flex-col">
              <div className={groupLabelClass}>{group.label}</div>
              <ul className="flex flex-col gap-px">
                {group.pages.map((p) => (
                  <li key={p.segment} className="relative">
                    <Link href={href(p.segment)} title={p.label} data-active={active(p)} className={menuButtonClass}>
                      <p.icon aria-hidden />
                      <span>{p.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/**
 * One object kind that gets a sidebar view. The Sidebar walks a list of these:
 * the first whose `idFromPath` answers decides the panel, shown while the
 * sidebar is drilled into `section` (the nav group the object's list lives in).
 */
export interface EntityNavDescriptor {
  section: string;
  idFromPath: (pathname: string) => string | null;
  Panel: (props: { id: string; pathname: string }) => ReactNode;
  /** The topbar crumb: the open object's name, and a menu to switch to a sibling. */
  Crumb: (props: { id: string }) => ReactNode;
  /** A hook: called during render, so a descriptor may read its object (e.g. an app's kind). */
  useRailGroups: (id: string, search: URLSearchParams | null) => ReturnType<typeof entityRailGroups>;
}

/**
 * The topbar crumb for an open object — `workspace / billing-api ⌄`. The name
 * names where you are; the menu lists its siblings so switching to another app,
 * node, cluster or zone is one click from any of its pages. A switch lands on
 * the sibling's root page: a deeper path may not exist there (a session id, a
 * view the other object lacks).
 *
 * The list is the caller's query, and it should only run while the menu is open
 * (`onOpenChange` → `enabled`), so no page pays for it up front.
 */
export function EntityCrumb({
  title,
  status,
  currentId,
  items,
  isLoading,
  open,
  onOpenChange,
  hrefFor,
  listHref,
  listLabel,
  noun,
}: {
  title: string;
  /** the open object's state, shown beside its name — a dot, plus the word from sm up */
  status?: { tone: Status; label: string } | null;
  currentId: string;
  items: { id: string; name: string; hint?: string; status?: Status }[];
  isLoading?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hrefFor: (id: string) => string;
  listHref: string;
  listLabel: string;
  /** plural, lowercase: "apps", "nodes" */
  noun: string;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`Switch ${noun}`}
            title={title}
            className="flex h-8 min-w-24 max-w-[55vw] items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent sm:max-w-[28rem] lg:max-w-[36rem]"
          />
        }
      >
        <span className="truncate">{title}</span>
        {status && (
          <span className="flex shrink-0 items-center gap-1.5 text-xs font-normal text-muted-foreground" title={status.label}>
            <StatusDot status={status.tone} className={status.tone === "deploy" ? "animate-pulse" : undefined} />
            <span className="hidden sm:inline">{status.label}</span>
          </span>
        )}
        <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="max-h-[min(24rem,70vh)] w-max min-w-64 max-w-[min(28rem,calc(100vw-1rem))] overflow-y-auto">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground capitalize">{noun}</DropdownMenuLabel>
        {isLoading && (
          <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
            <Loader2 aria-hidden className="size-3.5 animate-spin" />
            Loading…
          </div>
        )}
        {items.map((item) => (
          <DropdownMenuItem key={item.id} render={<Link href={hrefFor(item.id)} />}>
            {item.status && <StatusDot status={item.status} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{item.name}</span>
              {item.hint && <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>}
            </span>
            {item.id === currentId && <Check aria-hidden className="size-4 shrink-0" />}
          </DropdownMenuItem>
        ))}
        {!isLoading && items.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">Nothing else here yet.</p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href={listHref} />}>
          <List aria-hidden />
          {listLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

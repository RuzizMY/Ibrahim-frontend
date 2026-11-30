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
import { ArrowLeft } from "lucide-react";
import { groupLabelClass, menuButtonClass, subButtonClass } from "@/components/layout/sidebar-parts";
import { cn } from "@/lib/utils";

export interface EntityNavPage {
  /** path mode: "" = the object's root page. query mode: the parameter's value. */
  segment: string;
  label: string;
  icon: LucideIcon;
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
      match: (pathname: string) => entityPageActive(pathname, search, base, p.segment, query),
    })),
  }));
}

/** Render inside a <Suspense> — it reads the search params. */
export function EntitySidebarPanel({
  title,
  icon: Icon,
  base,
  groups,
  pathname,
  listHref,
  listLabel,
  query,
}: {
  title: string;
  icon: LucideIcon;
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
  const active = (segment: string) => entityPageActive(pathname, search, base, segment, query);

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
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate text-sm font-medium text-foreground" title={title}>
          {title}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {groups.map((group) =>
          group.pages.length === 1 ? (
            <ul key={group.label} className="flex flex-col gap-px">
              <li className="relative">
                <Link
                  href={href(group.pages[0]!.segment)}
                  data-active={active(group.pages[0]!.segment)}
                  className={menuButtonClass}
                >
                  <group.icon aria-hidden />
                  <span>{group.label}</span>
                </Link>
              </li>
            </ul>
          ) : (
            <div key={group.label} className="flex flex-col">
              <div className={cn(groupLabelClass, "gap-2")}>
                <group.icon aria-hidden />
                <span>{group.label}</span>
              </div>
              <ul className="ml-4 flex flex-col gap-px border-l border-border pl-2">
                {group.pages.map((p) => (
                  <li key={p.segment} className="relative">
                    <Link href={href(p.segment)} data-active={active(p.segment)} className={subButtonClass}>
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
  railGroups: (id: string, search: URLSearchParams | null) => ReturnType<typeof entityRailGroups>;
}

"use client";

// PLAN_12 D4 §18 — the embedded dashboard.
//
// This page runs inside somebody else's product, in an iframe, for a viewer we
// know nothing about. Three things follow from that and shape the whole file.
//
// The token arrives in the URL **fragment**, never the query string: a fragment
// is not sent to the server, so it stays out of access logs and Referer
// headers. It is read once on mount and kept in memory.
//
// There is no session. Every request carries the token instead, and the server
// decides what it means — including the filter values it pins, which arrive
// already applied rather than as something this page is trusted to enforce.
//
// And it is READ-only by construction: the panel frame is handed a fetcher and
// a resolved display config, so it never reaches for a visualization or a
// dashboard endpoint that would need credentials this page does not have.

import { Suspense, useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  DashboardInteractionProvider,
  useDashboardInteraction,
} from "@/components/dashboards/DashboardInteraction";
import { ReadOnlyDashboard } from "@/components/dashboards/ReadOnlyDashboard";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * The host's loader may ask for filter values (`IbrahimEmbed.setFilters`). It is
 * a request like any other: the server still applies whatever the token and the
 * embed pinned on top, so this narrows the view and cannot widen it.
 */
function EmbedFilterBridge() {
  const { setFilterValue } = useDashboardInteraction();
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; filters?: Record<string, unknown> } | null;
      if (!data || data.type !== "ibrahim-embed:filters" || !data.filters) return;
      for (const [id, value] of Object.entries(data.filters)) {
        setFilterValue(id, value as never);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [setFilterValue]);
  return null;
}

/**
 * The token, read from the URL without an effect. `useSyncExternalStore` is the
 * sanctioned way to read a browser value React does not own: the server
 * snapshot is empty, the client snapshot is the live location, and there is no
 * render-then-correct step for hydration to disagree about.
 */
function useUrlToken(): string | null {
  const location = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("hashchange", onChange);
      return () => window.removeEventListener("hashchange", onChange);
    },
    () => `${window.location.hash}\n${window.location.search}`,
    () => "\n",
  );
  return useMemo(() => {
    const [hash = "", search = ""] = location.split("\n");
    const fragment = new URLSearchParams(hash.replace(/^#/, ""));
    // The fragment is the documented placement; the query string is accepted so
    // a host that cannot set one still works, at the cost of the token showing
    // up in their logs.
    return fragment.get("token") ?? new URLSearchParams(search).get("token");
  }, [location]);
}

/** The host may size the frame from our height; nothing else is posted out. */
function useHeightReporter(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || window.parent === window) return;
    const post = () => {
      window.parent.postMessage(
        { type: "ibrahim-embed:height", height: document.documentElement.scrollHeight },
        "*",
      );
    };
    post();
    const observer = new ResizeObserver(post);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [enabled]);
}

function EmbeddedDashboardView() {
  const token = useUrlToken();

  const dashboard = useQuery({
    queryKey: ["embedded-dashboard", token],
    queryFn: () => api.dashboards.embedded.get(token!),
    enabled: !!token,
    retry: false,
  });

  const data = dashboard.data;
  const options = data?.options ?? {};

  useHeightReporter(!!data);

  if (!token) {
    return <Notice text="This embed has no token." />;
  }
  if (dashboard.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-fg-subtle" />
      </div>
    );
  }
  if (dashboard.isError || !data) {
    // Every verification failure looks the same from here on purpose — the
    // server answers the same way for a bad signature and a missing embed, and
    // repeating its reasoning in the UI would undo it.
    return <Notice text="This embedded dashboard is not available. The link may have expired." />;
  }

  return (
    <DashboardInteractionProvider filters={data.filters}>
      <EmbedFilterBridge />
      <div className={cn("space-y-3 p-4", options.theme === "light" && "light")}>
        {!options.hideToolbar && (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight">{data.name}</h1>
              {data.description && (
                <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{data.description}</p>
              )}
            </div>
            {options.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={options.logoUrl} alt="" className="h-7 max-w-32 shrink-0 object-contain" />
            )}
          </div>
        )}

        <ReadOnlyDashboard
          dashboardId={data.id}
          pages={data.pages}
          filters={data.filters}
          hideFilters={options.hideFilters}
          loadOptions={(filterId) => api.dashboards.embedded.filterValues(token, filterId)}
          fetchData={(panelId, body) => api.dashboards.embedded.panelData(token, panelId, body)}
        />
      </div>
    </DashboardInteractionProvider>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <div className="flex h-64 items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
      {text}
    </div>
  );
}

export default function EmbeddedDashboardPage() {
  return (
    <Suspense fallback={null}>
      <EmbeddedDashboardView />
    </Suspense>
  );
}

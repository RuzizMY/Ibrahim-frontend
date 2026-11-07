"use client";

// Kubernetes section nav (docs/KUBE.md "New product structure").
//
// Organised around what a person is trying to do — is everything okay, what is
// running, where does it run, how does traffic reach it, what changed — rather
// than around Kubernetes object kinds. The object browser, shell, access and
// operation audit are all still here, one click away behind "Advanced", the
// same way /security keeps its troubleshooting tools out of the main flow.
//
// Below the tabs sits the persistent scope bar: one cluster and one namespace
// every screen and the command bar inherit (`lib/k8s-scope.ts`).

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AppWindow,
  Boxes,
  ChevronDown,
  Command,
  FileClock,
  FolderTree,
  History,
  KeyRound,
  LayoutDashboard,
  Network,
  Route,
  Search,
  Server,
  TerminalSquare,
  Wrench,
} from "lucide-react";

import { Kbd, StatusDot } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useClusters,
  useClusterWorkloads,
  useK8sResources,
} from "@/hooks/api/useK8s";
import { k8sTone } from "@/components/k8s/shared";
import { useK8sScope } from "@/lib/k8s-scope";
import { environmentOf, kindLabel } from "@/lib/k8s-workloads";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: typeof Boxes;
  match: (p: string) => boolean;
  children?: Array<{
    href: string;
    label: string;
    match: (p: string) => boolean;
  }>;
}

const TABS: Tab[] = [
  {
    href: "/kubernetes",
    label: "Overview",
    icon: LayoutDashboard,
    match: (p) => p === "/kubernetes",
  },
  {
    href: "/kubernetes/applications",
    label: "Applications",
    icon: AppWindow,
    match: (p) => p.startsWith("/kubernetes/applications"),
  },
  {
    href: "/kubernetes/infrastructure",
    label: "Infrastructure",
    icon: Server,
    match: (p) =>
      p.startsWith("/kubernetes/infrastructure") ||
      p.startsWith("/kubernetes/clusters") ||
      p.startsWith("/kubernetes/compare"),
    children: [
      {
        href: "/kubernetes/infrastructure",
        label: "Clusters",
        match: (p) => p.startsWith("/kubernetes/infrastructure"),
      },
      {
        href: "/kubernetes/compare",
        label: "Compare clusters",
        match: (p) => p.startsWith("/kubernetes/compare"),
      },
    ],
  },
  {
    href: "/kubernetes/traffic",
    label: "Traffic",
    icon: Route,
    match: (p) => p.startsWith("/kubernetes/traffic"),
  },
  {
    href: "/kubernetes/changes",
    label: "Changes",
    icon: FileClock,
    match: (p) =>
      p.startsWith("/kubernetes/changes") ||
      p.startsWith("/kubernetes/blueprints"),
    children: [
      {
        href: "/kubernetes/changes",
        label: "Change history",
        match: (p) => p.startsWith("/kubernetes/changes"),
      },
      {
        href: "/kubernetes/blueprints",
        label: "Blueprints",
        match: (p) => p.startsWith("/kubernetes/blueprints"),
      },
    ],
  },
  {
    href: "/kubernetes/search",
    label: "Search",
    icon: Search,
    match: (p) => p.startsWith("/kubernetes/search"),
  },
];

/** Cluster-page views reached through Advanced — every expert control, unchanged. */
export const ADVANCED_VIEWS: Array<{
  view: string;
  label: string;
  hint: string;
  icon: typeof Boxes;
}> = [
  {
    view: "explorer",
    label: "Resource explorer",
    hint: "Every object kind, raw",
    icon: FolderTree,
  },
  {
    view: "events",
    label: "Raw events",
    hint: "What the cluster reported",
    icon: Activity,
  },
  {
    view: "config",
    label: "App settings & storage",
    hint: "ConfigMaps, Secrets, volumes",
    icon: Boxes,
  },
  {
    view: "shell",
    label: "Technical console",
    hint: "Pod shell · kubectl interpreter",
    icon: TerminalSquare,
  },
  {
    view: "access",
    label: "Access bindings",
    hint: "Who may run which verb where",
    icon: KeyRound,
  },
  {
    view: "audit",
    label: "Operation audit",
    hint: "Every change, with who ran it",
    icon: History,
  },
];

export function KubernetesNav() {
  const pathname = usePathname();
  const router = useRouter();
  const clusterId = useK8sScope((s) => s.clusterId);
  const current = TABS.find((tab) => tab.match(pathname));
  const [paletteOpen, setPaletteOpen] = useState(false);

  // `/` opens the command bar — ⌘K is the app-wide launcher, so it is not taken here
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        el &&
        (el.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ||
          el.closest(".monaco-editor"))
      )
        return;
      e.preventDefault();
      setPaletteOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={current?.href ?? null}>
          <TabsList>
            {TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.href}
                  value={tab.href}
                  nativeButton={false}
                  render={<Link href={tab.href} />}
                >
                  <Icon className="size-3.5" />
                  {tab.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" className="ml-auto" />}
          >
            <Wrench className="size-3.5" />
            Advanced
            <ChevronDown className="size-3.5 text-fg-subtle" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {!clusterId && (
              <p className="px-2.5 py-2 text-[11px] text-fg-subtle">
                Pick a cluster in the scope bar to open these.
              </p>
            )}
            {ADVANCED_VIEWS.map((item) => {
              const Icon = item.icon;
              return (
                <DropdownMenuItem
                  key={item.view}
                  disabled={!clusterId}
                  onClick={() =>
                    clusterId &&
                    router.push(
                      `/kubernetes/clusters/${clusterId}?view=${item.view}`,
                    )
                  }
                  className="items-start gap-2.5 py-2"
                >
                  <Icon className="mt-0.5 size-4 text-fg-subtle" />
                  <span className="min-w-0">
                    <span className="block text-[13px] text-foreground">
                      {item.label}
                    </span>
                    <span className="block text-[11px] text-fg-subtle">
                      {item.hint}
                    </span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {current?.children && (
        <div className="flex items-center gap-1">
          {current.children.map((child) => (
            <Link
              key={child.href}
              href={child.href}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs transition-colors",
                child.match(pathname)
                  ? "bg-elev-3 text-foreground"
                  : "text-fg-subtle hover:text-foreground",
              )}
            >
              {child.label}
            </Link>
          ))}
        </div>
      )}
      <ScopeBar onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

const ALL = "__all";

/** `Production / Singapore / payments-cluster / production namespace` — and both ends are pickers. */
function ScopeBar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { clusterId, namespace, setCluster, setNamespace } = useK8sScope();
  const clusters = useClusters();
  const items = clusters.data?.items ?? [];
  const cluster = items.find((c) => c.id === clusterId) ?? null;
  const namespaces = useK8sResources(
    clusterId ?? "",
    "namespaces",
    { limit: 500 },
    Boolean(cluster),
  );

  // a remembered cluster that no longer exists reads as "none picked", never as an error
  useEffect(() => {
    if (clusters.data && clusterId && !cluster) setCluster(null);
  }, [clusters.data, clusterId, cluster, setCluster]);

  const env = cluster
    ? (cluster.labels.environment ??
      cluster.labels.env ??
      environmentOf({}, cluster.name))
    : null;

  const pickCluster = (id: string | null) => {
    setCluster(id);
    // on a cluster page the scope IS the page — follow it
    if (id && pathname.startsWith("/kubernetes/clusters/"))
      router.push(`/kubernetes/clusters/${id}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1.5 text-xs shadow-xs">
      <span className="px-1 text-fg-subtle">Scope</span>
      {env && (
        <span className="rounded-md bg-elev-2 px-2 py-0.5 capitalize text-foreground">
          {env}
        </span>
      )}
      {env && <span className="text-fg-subtle">/</span>}
      {cluster?.region && (
        <>
          <span className="text-muted-foreground">{cluster.region}</span>
          <span className="text-fg-subtle">/</span>
        </>
      )}
      <Select
        value={clusterId ?? ALL}
        onValueChange={(v) => pickCluster(v && v !== ALL ? v : null)}
      >
        <SelectTrigger
          size="sm"
          className="h-7 w-auto min-w-40 border-transparent bg-transparent shadow-none"
        >
          {cluster && <StatusDot status={k8sTone(cluster.status)} />}
          <SelectValue placeholder="All clusters" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All clusters</SelectItem>
          {items.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {cluster && (
        <>
          <span className="text-fg-subtle">/</span>
          <Select
            value={namespace || ALL}
            onValueChange={(v) => setNamespace(v && v !== ALL ? v : "")}
          >
            <SelectTrigger
              size="sm"
              className="h-7 w-auto min-w-40 border-transparent bg-transparent shadow-none"
            >
              <SelectValue placeholder="All team spaces" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All team spaces</SelectItem>
              {(namespaces.data?.items ?? []).map((ns) => (
                <SelectItem key={ns.name} value={ns.name}>
                  {ns.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="hidden text-[11px] text-fg-subtle sm:inline">
            team space = namespace
          </span>
        </>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto h-7 text-muted-foreground"
        onClick={onOpenPalette}
      >
        <Command className="size-3.5" />
        Find or do…
        <Kbd>/</Kbd>
      </Button>
    </div>
  );
}

interface PaletteEntry {
  id: string;
  label: string;
  hint: string;
  icon: typeof Boxes;
  run: () => void;
}

/**
 * "Find Orders API", "Show failed pods", "Restart Checkout API". Commands are
 * navigation into the screens that already do the thing — an action opens its
 * confirmation dialog there, never runs from here.
 */
function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* mounted per opening, so every open starts empty */}
      {open && <PaletteBody onOpenChange={onOpenChange} />}
    </Dialog>
  );
}

function PaletteBody({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { clusterId, namespace } = useK8sScope();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const work = useClusterWorkloads(clusterId, namespace || undefined);

  const entries = useMemo<PaletteEntry[]>(() => {
    const go = (href: string) => () => {
      onOpenChange(false);
      router.push(href);
    };
    const text = q.trim().toLowerCase();
    // "restart checkout" → the verb is the first word, the target the rest
    const [first, ...rest] = text.split(/\s+/);
    const verb =
      first === "restart" || first === "scale" || first === "rollback"
        ? first
        : null;
    const needle = verb ? rest.join(" ") : text;

    const fixed: PaletteEntry[] = [
      {
        id: "attention",
        label: "Show what needs attention",
        hint: "Overview",
        icon: LayoutDashboard,
        run: go("/kubernetes"),
      },
      {
        id: "failed-pods",
        label: "Show failed pods",
        hint: "Search · unhealthy pods, every cluster",
        icon: Search,
        run: go("/kubernetes/search?kind=pods&unhealthy=1"),
      },
      {
        id: "unhealthy",
        label: "Show unhealthy applications",
        hint: "Applications",
        icon: AppWindow,
        run: go("/kubernetes/applications?filter=attention"),
      },
      {
        id: "no-owner",
        label: "Show all workloads with no owner",
        hint: "Applications",
        icon: AppWindow,
        run: go("/kubernetes/applications?filter=no-owner"),
      },
      {
        id: "compare",
        label: "Compare clusters",
        hint: "e.g. production and staging",
        icon: Network,
        run: go("/kubernetes/compare"),
      },
      {
        id: "changes",
        label: "Open latest changes",
        hint: "Change history",
        icon: FileClock,
        run: go("/kubernetes/changes"),
      },
      {
        id: "traffic",
        label: "Check traffic routes",
        hint: "Traffic",
        icon: Route,
        run: go("/kubernetes/traffic"),
      },
    ];
    const matchFixed = fixed.filter(
      (e) => !text || e.label.toLowerCase().includes(text),
    );

    const workloads = work.workloads
      .filter(
        (w) =>
          !needle ||
          w.name.toLowerCase().includes(needle) ||
          w.application.toLowerCase().includes(needle),
      )
      .slice(0, 8)
      .map<PaletteEntry>((w) => {
        const action = verb === "rollback" ? "rollback" : verb;
        const label = verb
          ? `${verb === "restart" ? "Restart" : verb === "scale" ? "Change running copies of" : "Return to previous release of"} ${w.name}`
          : `Find ${w.name}`;
        return {
          id: `w:${w.key}:${verb ?? ""}`,
          label,
          hint: `${kindLabel(w.kind)} · ${w.namespace}`,
          icon: AppWindow,
          run: go(
            `/kubernetes/applications?workload=${encodeURIComponent(w.key)}${action ? `&action=${action}` : ""}`,
          ),
        };
      });

    const search: PaletteEntry[] = text
      ? [
          {
            id: "search",
            label: `Search every cluster for “${q.trim()}”`,
            hint: "Search · resource cache",
            icon: Search,
            run: go(`/kubernetes/search?q=${encodeURIComponent(q.trim())}`),
          },
        ]
      : [];
    return verb
      ? [...workloads, ...search]
      : [...workloads.slice(0, text ? 8 : 0), ...matchFixed, ...search];
  }, [q, work.workloads, router, onOpenChange]);

  const pick = Math.min(active, Math.max(0, entries.length - 1));

  return (
    <DialogContent className="gap-0 p-0 sm:max-w-xl" showCloseButton={false}>
      <DialogTitle className="sr-only">Find or do</DialogTitle>
      <div className="border-b border-border p-2">
        <Input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, entries.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              entries[pick]?.run();
            }
          }}
          placeholder={
            clusterId
              ? "Find an application, or type “restart checkout”…"
              : "Find or do… (pick a cluster to find applications)"
          }
          className="h-9 border-transparent bg-transparent shadow-none"
        />
      </div>
      <div className="max-h-80 overflow-y-auto p-1.5">
        {entries.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-fg-subtle">
            Nothing matches.
          </p>
        )}
        {entries.map((e, i) => {
          const Icon = e.icon;
          return (
            <button
              key={e.id}
              type="button"
              onMouseEnter={() => setActive(i)}
              onClick={e.run}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px]",
                i === pick
                  ? "bg-elev-3 text-foreground"
                  : "text-muted-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0 text-fg-subtle" />
              <span className="truncate">{e.label}</span>
              <span className="ml-auto shrink-0 text-[11px] text-fg-subtle">
                {e.hint}
              </span>
            </button>
          );
        })}
      </div>
    </DialogContent>
  );
}

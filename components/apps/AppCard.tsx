"use client";

// PLAN_6 §5 application card: name · health dot · branch → environment · version.
// The calm surface of §31 — one object per card, no table density, no jargon.

import Link from "next/link";
import {
  Boxes,
  Container,
  Cpu,
  GitBranch,
  Globe,
  Layers,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { GlowCard, Meta, StatusDot, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Application, AppKind, AppStatus } from "@/lib/api/endpoints/applications";

const KIND_ICON: Record<AppKind, LucideIcon> = {
  web: Globe,
  api: Layers,
  static: Globe,
  docker: Container,
  worker: Cpu,
  k8s: Boxes,
};

/** Status is a rollup over deployments + runs — four states, no shades. */
const STATUS_META: Record<AppStatus, { tone: Status; label: string }> = {
  healthy: { tone: "ok", label: "running" },
  deploying: { tone: "deploy", label: "deploying" },
  failed: { tone: "error", label: "failed" },
  never_deployed: { tone: "neutral", label: "not deployed" },
};

function relativeTime(iso: string | null): string {
  if (!iso) return "never";
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return "never";
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function AppCard({
  app,
  onDelete,
}: {
  app: Application;
  onDelete?: (app: Application) => void;
}) {
  const Icon = KIND_ICON[app.kind] ?? Globe;
  const status = STATUS_META[app.status] ?? STATUS_META.never_deployed;
  const branch = app.repo?.defaultBranch ?? app.environments?.[0]?.branchPattern ?? null;
  const environment = app.lastEnvironment ?? app.environments?.slice(-1)[0]?.slot ?? null;

  return (
    <GlowCard status={status.tone} className="group flex h-full flex-col gap-3.5 p-4">
      <div className="flex items-start gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2 text-fg-subtle">
          <Icon className="size-4" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <StatusDot status={status.tone} pulse={app.status === "deploying"} />
            <Link
              href={`/apps/${app.id}`}
              className="block truncate text-[13px] font-medium text-foreground hover:text-primary"
            >
              {app.name}
            </Link>
          </div>
          <p className="mt-0.5 truncate pl-3.5 text-[11px] text-fg-subtle">
            {app.repo?.repo ?? app.description ?? app.slug}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <StatusPill status={status.tone} className="w-[74px] justify-center">
            {status.label}
          </StatusPill>
          {onDelete && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 text-fg-subtle opacity-0 group-hover:opacity-100"
                  />
                }
              >
                <MoreHorizontal className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  className="text-xs cursor-pointer text-error"
                  onClick={() => onDelete(app)}
                >
                  <Trash2 className="size-3.5" />
                  Remove application
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-[11px] text-fg-subtle">
        {branch && (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <GitBranch className="size-3" />
            <span className="truncate">{branch}</span>
            {environment && <span className="text-fg-subtle">→ {environment}</span>}
          </span>
        )}
        <Meta
          className="ml-auto"
          parts={[app.commitSha ? app.commitSha.slice(0, 7) : app.version ?? "—", relativeTime(app.lastDeployedAt)]}
        />
      </div>

      {/* CPU / memory / instances land here in A6 — the card keeps its shape. */}
    </GlowCard>
  );
}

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
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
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
const STATUS_META: Record<AppStatus, { dot: string; label: string; text: string }> = {
  healthy: { dot: "bg-emerald-500", label: "Running", text: "text-emerald-500" },
  deploying: { dot: "bg-amber-500 animate-pulse", label: "Deploying", text: "text-amber-500" },
  failed: { dot: "bg-destructive", label: "Failed", text: "text-destructive" },
  never_deployed: { dot: "bg-muted-foreground/40", label: "Not deployed", text: "text-muted-foreground" },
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
    <Card className="group transition-colors hover:border-primary/40">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-4.5 w-4.5" />
          </div>

          <div className="min-w-0 flex-1">
            <Link href={`/apps/${app.id}`} className="block truncate font-medium hover:text-primary">
              {app.name}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {app.repo?.repo ?? app.description ?? app.slug}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className={cn("h-2 w-2 rounded-full shrink-0", status.dot)} />
            <span className={cn("text-xs", status.text)}>{status.label}</span>
            {onDelete && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground opacity-0 group-hover:opacity-100"
                    />
                  }
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    className="text-xs cursor-pointer text-destructive"
                    onClick={() => onDelete(app)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove application
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {branch && (
            <span className="inline-flex items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5" />
              {branch}
              {environment && <span className="text-muted-foreground/60">→ {environment}</span>}
            </span>
          )}
          <span className="font-mono">
            {app.commitSha ? app.commitSha.slice(0, 7) : app.version ?? "—"}
          </span>
          <span className="ml-auto">{relativeTime(app.lastDeployedAt)}</span>
        </div>

        {/* CPU / memory / instances land here in A6 — the card keeps its shape. */}
      </CardContent>
    </Card>
  );
}

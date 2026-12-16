"use client";

// PLAN_6 §5 application list, as a ledger: one row per Application — what it is,
// where it builds from, where it last went, and the rollup status.

import type { ReactNode } from "react";
import { FrameworkMark, frameworkOf } from "@/components/apps/FrameworkMark";
import { useRouter } from "next/navigation";
import {
  Box,
  Cog,
  Container,
  FileCode2,
  GitBranch,
  Globe,
  MoreHorizontal,
  Ship,
  Trash2,
  Webhook,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/infra-format";
import {
  DotJoin,
  EnvChip,
  IconTile,
  SortHead,
  StatusPill,
  TwoLine,
  ledgerRow,
  useSort,
  type Status,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AppKind, Application, AppStatus } from "@/lib/api/endpoints/applications";

/** Status is a rollup over deployments + runs — four states, no shades. */
const STATUS_META: Record<AppStatus, { tone: Status; label: string; rank: number }> = {
  failed: { tone: "error", label: "failed", rank: 0 },
  deploying: { tone: "deploy", label: "deploying", rank: 1 },
  healthy: { tone: "ok", label: "running", rank: 2 },
  never_deployed: { tone: "neutral", label: "not deployed", rank: 3 },
};

/** What kind of thing runs — the row's icon. An image-only app is a package somebody else built. */
const KIND_ICON: Record<AppKind, ReactNode> = {
  web: <Globe />,
  api: <Webhook />,
  static: <FileCode2 />,
  docker: <Container />,
  worker: <Cog />,
  k8s: <Ship />,
};

const KIND_LABEL: Record<AppKind, string> = {
  web: "Web app",
  api: "API",
  static: "Static site",
  docker: "Container",
  worker: "Worker",
  k8s: "Kubernetes",
};

const branchOf = (app: Application) => app.repo?.defaultBranch ?? app.environments?.[0]?.branchPattern ?? null;
const ENV_ORDER = ["production", "staging", "development", "preview"];
const envRank = (env: string) => {
  const i = ENV_ORDER.indexOf(env);
  return i === -1 ? ENV_ORDER.length : i;
};
/** Every environment serving a healthy release, production first. */
const liveOf = (app: Application) =>
  [...(app.liveEnvironments ?? [])].sort(
    (a, b) => envRank(a.environment) - envRank(b.environment) || a.environment.localeCompare(b.environment),
  );
const envOf = (app: Application) =>
  liveOf(app)[0]?.environment ?? app.lastEnvironment ?? app.environments?.slice(-1)[0]?.slot ?? null;
const sourceOf = (app: Application) =>
  app.config?.image ? `${app.config.image}:${app.config.imageTag ?? "latest"}` : (app.repo?.repo ?? null);

type SortKey = "name" | "source" | "env" | "version" | "deployed" | "status";
const SORT: Record<SortKey, (a: Application) => string | number | null> = {
  name: (a) => a.name.toLowerCase(),
  source: (a) => sourceOf(a)?.toLowerCase() ?? null,
  env: (a) => envOf(a),
  version: (a) => a.version ?? a.commitSha,
  deployed: (a) => (a.lastDeployedAt ? -new Date(a.lastDeployedAt).getTime() : null),
  status: (a) => (STATUS_META[a.status] ?? STATUS_META.never_deployed).rank,
};

export function AppTable({ apps, onDelete }: { apps: Application[]; onDelete?: (app: Application) => void }) {
  const { sorted, sort, toggle } = useSort(apps, SORT, { key: "deployed", dir: "asc" });
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[920px] text-sm">
        <thead>
          <tr>
            <SortHead label="Application" sortKey="name" sort={sort} onSort={toggle} className="w-[30%]" />
            <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
            <SortHead label="Source" sortKey="source" sort={sort} onSort={toggle} />
            <SortHead label="Environment" sortKey="env" sort={sort} onSort={toggle} />
            <SortHead label="Version" sortKey="version" sort={sort} onSort={toggle} />
            <SortHead label="Last deployed" sortKey="deployed" sort={sort} onSort={toggle} />
            <th className="w-10 border-b border-border" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((app) => (
            <AppRow key={app.id} app={app} onDelete={onDelete} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AppRow({ app, onDelete }: { app: Application; onDelete?: (app: Application) => void }) {
  const router = useRouter();
  const status = STATUS_META[app.status] ?? STATUS_META.never_deployed;
  const branch = branchOf(app);
  const source = sourceOf(app);
  const href = `/apps/${app.id}`;
  const framework = frameworkOf(app);

  return (
    <tr
      className={cn(ledgerRow, "group cursor-pointer")}
      onClick={() => router.push(href)}
      onKeyDown={(e) => e.key === "Enter" && router.push(href)}
      tabIndex={0}
    >
      <td>
        <div className="flex min-w-0 items-center gap-3">
          {/* the framework's own logo, bare and large, when we know it; the kind's icon in a tile otherwise */}
          {framework?.mark ? (
            <span className="flex size-9 shrink-0 items-center justify-center">
              <FrameworkMark app={app} className="size-7" />
            </span>
          ) : (
            <IconTile status={app.status === "failed" ? "error" : undefined}>
              {app.config?.image ? <Box /> : (KIND_ICON[app.kind] ?? <Box />)}
            </IconTile>
          )}
          <TwoLine
            className="max-w-[300px]"
            primary={app.name}
            secondary={<DotJoin parts={[framework?.name, KIND_LABEL[app.kind] ?? app.kind, app.description]} />}
          />
        </div>
      </td>
      <td>
        <StatusPill status={status.tone} className="w-[92px] justify-center">
          {status.label}
        </StatusPill>
      </td>
      <td>
        <TwoLine
          className="max-w-[240px]"
          primary={source ?? <span className="text-fg-subtle">—</span>}
          secondary={
            branch && (
              <span className="inline-flex items-center gap-1">
                <GitBranch className="size-3" />
                {branch}
              </span>
            )
          }
        />
      </td>
      <td>
        <EnvCell app={app} />
      </td>
      <td>
        <TwoLine
          primary={<span className="tabular-nums">{app.version ?? "—"}</span>}
          secondary={app.commitSha && <span className="font-mono text-[11px]">{app.commitSha.slice(0, 7)}</span>}
        />
      </td>
      <td>
        <TwoLine
          primary={<span className="tabular-nums">{relativeTime(app.lastDeployedAt)}</span>}
          secondary={
            app.lastDeployedAt &&
            new Date(app.lastDeployedAt).toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          }
        />
      </td>
      <td className="!pl-0 text-right" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {onDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="Actions" />}
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem className="cursor-pointer text-xs text-error" onClick={() => onDelete(app)}>
                <Trash2 className="size-3.5" />
                Remove application
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </td>
    </tr>
  );
}

/**
 * Every environment that is running, not only the one deployed last: a staging
 * deploy leaves production serving. An environment whose newest attempt is still
 * going (or failed) keeps its live chip — the previous release is what answers.
 */
function EnvCell({ app }: { app: Application }) {
  const live = liveOf(app);
  if (live.length === 0) return <EnvChip env={envOf(app)} />;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {live.map((env) => (
        <span
          key={env.environment}
          title={`${env.environment} serving ${env.version} (${env.commitSha.slice(0, 7)}) since ${new Date(
            env.deployedAt,
          ).toLocaleString()}`}
        >
          <EnvChip env={env.environment} />
        </span>
      ))}
    </div>
  );
}

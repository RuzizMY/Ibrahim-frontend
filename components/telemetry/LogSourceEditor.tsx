"use client";

// PLAN_7 T6 — the log source editor.
//
// T1 shipped the desired-state document and left editing it to `curl`. This is the
// form: name · path glob · format · service name · environment · optional application
// binding, written back through `PUT /telemetry/collectors/:nodeId`, which bumps
// `version` and flips the row to `pending`. The agent reconciles on its next heartbeat;
// **Reapply config** (in `CollectorStatus`, above this list) is only the fast path.
//
// The rendered `pipeline.yaml` (or `fluent-bit.conf` / `otelcol.yaml` on an older agent) stays visible under this list's
// Advanced disclosure — PLAN_7 §48: hide the implementation, never lock it away.
//
// Validation here mirrors `schemas.ts` exactly. Not because the browser is a gate — the
// backend is — but because "file sources need a path" is a better answer inline than as
// a 400 after the save.

import { useMemo, useState } from "react";
import { AlertTriangle, FileText, Pencil, Plus, ScrollText, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { EmptyState, Meta, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApplications } from "@/hooks/api/useApplications";
import { usePutNodeCollectors } from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type {
  LogFormat,
  LogSource,
  LogSourceKind,
  NodeCollectors,
  TelemetryPlatform,
} from "@/lib/api/endpoints/telemetry";

// ---------------------------------------------------------------------------
// What a platform can collect
// ---------------------------------------------------------------------------

/**
 * A host cannot be told what it is (the platform is bound at enrollment), so the kind
 * list is derived from it. Offering `docker` on a bare VM would render a tail over a
 * directory that does not exist and report "running" while shipping nothing.
 */
const KINDS_BY_PLATFORM: Record<TelemetryPlatform, LogSourceKind[]> = {
  linux: ["file", "journald"],
  docker: ["file", "journald", "docker"],
  kubernetes: ["kubernetes", "file"],
  windows: ["windows_event", "file"],
};

const KIND_LABELS: Record<LogSourceKind, string> = {
  file: "File or glob",
  journald: "journald",
  docker: "Docker containers",
  kubernetes: "Kubernetes pods",
  windows_event: "Windows Event Log",
};

const KIND_HINTS: Record<LogSourceKind, string> = {
  file: "Tails a path or glob. One tailer per source — overlapping globs ship a line twice.",
  journald: "Reads the systemd journal. Leave the unit empty for everything on the host.",
  docker:
    "Tails every container's json-file log on this host. Container names and images are joined in from the agent's heartbeat.",
  kubernetes:
    "Tails this node's container logs and enriches each line with pod, namespace, labels and container from the API server.",
  windows_event: "Reads one Windows Event Log channel, e.g. Application or System.",
};

const FORMATS: LogFormat[] = [
  "auto",
  "json",
  "docker",
  "cri",
  "journald",
  "syslog",
  "nginx",
  "plain",
];

const MULTILINE = ["go", "java", "python", "ruby", "cri", "docker"] as const;

/** The kinds where nothing on the record supplies a service name, so the form must. */
const NEEDS_SERVICE: LogSourceKind[] = ["file", "journald", "windows_event"];

const NONE = "__none__";

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export function LogSourceEditor({ nodeId, data }: { nodeId: string; data: NodeCollectors }) {
  const put = usePutNodeCollectors(nodeId);
  const [editing, setEditing] = useState<LogSource | null>(null);
  const [open, setOpen] = useState(false);

  const sources = data.sources;

  async function commit(next: LogSource[], message: string) {
    try {
      // full replace, not a patch: the desired state IS the document
      await put.mutateAsync({ sources: next, otlp: data.otlp, resource: data.resource });
      toast.success(message);
      setOpen(false);
      setEditing(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the collector config");
    }
  }

  const save = (source: LogSource) => {
    const exists = sources.some((s) => s.id === source.id);
    return commit(
      exists ? sources.map((s) => (s.id === source.id ? source : s)) : [...sources, source],
      exists ? `Updated "${source.id}" — the host reconciles on its next check-in` : `Added "${source.id}"`,
    );
  };

  const remove = (source: LogSource) =>
    commit(
      sources.filter((s) => s.id !== source.id),
      `Removed "${source.id}" — already-shipped lines stay searchable`,
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-xs font-medium text-foreground">
            <ScrollText className="size-4 text-fg-subtle" />
            Log sources
            {sources.length > 0 && (
              <span className="tabular-nums text-[11px] font-normal text-fg-subtle">{sources.length}</span>
            )}
          </h3>
          <p className="mt-1 text-[13px] text-muted-foreground">
            What this host tails. Saving bumps the config version; the agent picks it up on its
            next heartbeat.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-4" />
          Add log source
        </Button>
      </div>

      {sources.length === 0 ? (
        <EmptyState
          className="rounded-lg border border-border bg-elev-2 py-10"
          icon={<ScrollText />}
          title="No log sources"
          description={
            <>
              Host metrics are already arriving — logs need a source. Add{" "}
              <code className="font-mono text-xs text-foreground">/var/log/*.log</code> or journald
              to start shipping lines to <span className="tabular-nums">/logs</span>.
            </>
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-elev-2">
          {sources.map((source) => (
            <li
              key={source.id}
              className="flex items-start gap-3 px-3.5 py-3 transition-colors duration-200 hover:bg-elev-3"
            >
              <FileText className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{source.id}</span>
                  <Pill className="px-2 py-0 text-[11px]">{KIND_LABELS[source.kind] ?? source.kind}</Pill>
                  <Pill className="px-2 py-0 text-[11px]">{source.format}</Pill>
                </div>
                {source.path || source.unit ? (
                  <p className="truncate text-[11px] text-muted-foreground">
                    {source.path ?? source.unit}
                  </p>
                ) : (
                  <p className="truncate text-[11px] text-muted-foreground">every container on this host</p>
                )}
                <Meta
                  parts={[
                    source.serviceName ? (
                      <span className="text-muted-foreground">{source.serviceName}</span>
                    ) : (
                      "service from the record"
                    ),
                    source.environment,
                    source.appId ? "bound to an application" : null,
                  ]}
                />
              </div>
              <div className="flex shrink-0 gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Edit"
                  onClick={() => {
                    setEditing(source);
                    setOpen(true);
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Remove"
                  disabled={put.isPending}
                  onClick={() => void remove(source)}
                >
                  <Trash2 className="size-3.5 text-error" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <LogSourceDialog
        open={open}
        onOpenChange={setOpen}
        platform={data.platform}
        existing={editing}
        takenIds={sources.filter((s) => s.id !== editing?.id).map((s) => s.id)}
        saving={put.isPending}
        onSave={save}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------

/** `My app logs` → `my-app-logs`, which is what the id regex accepts. */
function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 60);
}

function LogSourceDialog({
  open,
  onOpenChange,
  platform,
  existing,
  takenIds,
  saving,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: TelemetryPlatform;
  existing: LogSource | null;
  takenIds: string[];
  saving: boolean;
  onSave: (source: LogSource) => void | Promise<void>;
}) {
  const kinds = KINDS_BY_PLATFORM[platform] ?? KINDS_BY_PLATFORM.linux;

  const [name, setName] = useState("");
  const [kind, setKind] = useState<LogSourceKind>(kinds[0]);
  const [path, setPath] = useState("");
  const [unit, setUnit] = useState("");
  const [format, setFormat] = useState<LogFormat>("auto");
  const [serviceName, setServiceName] = useState("");
  const [environment, setEnvironment] = useState("production");
  const [appId, setAppId] = useState<string>(NONE);
  const [multiline, setMultiline] = useState<string>(NONE);
  const [touched, setTouched] = useState(false);

  const apps = useApplications({ limit: 100 });

  // remounting on `existing` is what resets the form between "edit A" and "add new"
  const formKey = existing?.id ?? "new";
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (open && loadedKey !== formKey) {
    setLoadedKey(formKey);
    setTouched(false);
    setName(existing?.id ?? "");
    setKind(existing?.kind ?? kinds[0]);
    setPath(existing?.path ?? "");
    setUnit(existing?.unit ?? "");
    setFormat(existing?.format ?? "auto");
    setServiceName(existing?.serviceName ?? "");
    setEnvironment(existing?.environment ?? "production");
    setAppId(existing?.appId ?? NONE);
    setMultiline(existing?.multiline ?? NONE);
  }
  if (!open && loadedKey !== null) setLoadedKey(null);

  const id = existing?.id ?? slugify(name);

  const error = useMemo(() => {
    if (!id) return "A name is required";
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) return "Name must start with a letter or digit";
    if (takenIds.includes(id)) return `"${id}" is already a source on this host`;
    if (kind === "file") {
      if (!path.trim()) return "File sources need a path or glob";
      if (!/^(\/|[A-Za-z]:[\\/])/.test(path.trim())) return "The path must be absolute";
      if (path.split(/[\\/]/).includes("..")) return 'The path must not contain ".."';
    }
    if (kind === "windows_event" && !unit.trim()) return "Pick an Event Log channel";
    if (NEEDS_SERVICE.includes(kind) && !serviceName.trim())
      return "Nothing on these lines supplies a service name — set one";
    if (!environment.trim()) return "An environment is required";
    return null;
  }, [id, takenIds, kind, path, unit, serviceName, environment]);

  function submit() {
    setTouched(true);
    if (error) return;
    void onSave({
      id,
      kind,
      format,
      environment: environment.trim(),
      ...(kind === "file" ? { path: path.trim() } : {}),
      ...(kind === "journald" || kind === "windows_event" ? (unit.trim() ? { unit: unit.trim() } : {}) : {}),
      ...(NEEDS_SERVICE.includes(kind) || serviceName.trim()
        ? { serviceName: serviceName.trim() }
        : {}),
      appId: appId === NONE ? null : appId,
      multiline: multiline === NONE ? null : (multiline as LogSource["multiline"]),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold tracking-tight">
            {existing ? `Edit ${existing.id}` : "Add log source"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Name</Label>
            <Input
              value={name}
              disabled={!!existing}
              placeholder="app-logs"
              onChange={(e) => setName(e.target.value)}
            />
            {!existing && name && id !== name && (
              <p className="text-[11px] text-fg-subtle">
                Stored as <span className="tabular-nums text-foreground">{id}</span>
              </p>
            )}
            {existing && (
              <p className="text-[11px] text-fg-subtle">
                The name is the source id the agent keys its tail offsets on — renaming would
                re-read the file from the top. Delete and re-add to change it.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Kind</Label>
              <Select value={kind} onValueChange={(v) => setKind((v as LogSourceKind) ?? kinds[0])}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Format</Label>
              <Select value={format} onValueChange={(v) => setFormat((v as LogFormat) ?? "auto")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FORMATS.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <p className="rounded-md border border-border bg-elev-2 px-2.5 py-2 text-xs text-muted-foreground">
            {KIND_HINTS[kind]}
          </p>

          {kind === "file" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Path or glob</Label>
              <Input
                value={path}
                placeholder="/var/log/myapp/*.log"
                onChange={(e) => setPath(e.target.value)}
              />
            </div>
          )}

          {kind === "journald" && (
            <div className="space-y-1.5">
              <Label className="text-xs">
                Unit <span className="font-normal text-fg-subtle">(optional)</span>
              </Label>
              <Input
                value={unit}
                placeholder="nginx.service — empty means the whole journal"
                onChange={(e) => setUnit(e.target.value)}
              />
            </div>
          )}

          {kind === "windows_event" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Channel</Label>
              <Input
                value={unit}
                placeholder="Application"
                onChange={(e) => setUnit(e.target.value)}
              />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">
                Service name
                {!NEEDS_SERVICE.includes(kind) && (
                  <span className="font-normal text-fg-subtle"> (optional)</span>
                )}
              </Label>
              <Input
                value={serviceName}
                placeholder={NEEDS_SERVICE.includes(kind) ? "checkout-api" : "from pod labels"}
                disabled={!NEEDS_SERVICE.includes(kind)}
                onChange={(e) => setServiceName(e.target.value)}
              />
              {!NEEDS_SERVICE.includes(kind) && (
                <p className="text-[11px] text-fg-subtle">
                  Each record carries its own — one name here would label every workload on this
                  host identically.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Environment</Label>
              <Input
                value={environment}
                placeholder="production"
                onChange={(e) => setEnvironment(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">
                Multiline <span className="font-normal text-fg-subtle">(optional)</span>
              </Label>
              <Select value={multiline} onValueChange={(v) => setMultiline(v ?? NONE)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {MULTILINE.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">
                Joins stack traces into one record instead of one line per frame.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">
                Application <span className="font-normal text-fg-subtle">(optional)</span>
              </Label>
              <Select value={appId} onValueChange={(v) => setAppId(v ?? NONE)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Not bound" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not bound</SelectItem>
                  {(apps.data?.items ?? []).map((app) => (
                    <SelectItem key={app.id} value={app.id}>
                      {app.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">
                Correlation only — it makes these lines show up on the app&apos;s Logs tab.
              </p>
            </div>
          </div>

          {touched && error && (
            <p className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
              <AlertTriangle className="mt-px size-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving}>
            {existing ? "Save changes" : "Add source"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

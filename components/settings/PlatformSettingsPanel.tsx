"use client";

// docs/PLATFORM_SETTINGS.md P0 (ibrahim-service) — deployment-wide settings stored in the
// database and applied to every API and worker process within a second, no restart.
//
// Precedence per setting: the server's environment → this page → the built-in default.
// A setting the environment sets is shown read-only: remove it from .env (or the Helm
// values) to manage it here. Every change is audited and kept in History.

import { useMemo, useState } from "react";
import { History, Loader2, RotateCcw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Frame, Notice, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePlatformSettingHistory, usePlatformSettingMutations, usePlatformSettings } from "@/hooks/api/usePlatform";
import { isApiError } from "@/lib/api";
import type { PlatformSetting } from "@/lib/api/endpoints/platform";
import { relativeTime } from "@/lib/infra-format";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

/** 2700000 ms → "45 min". Only for display beside the raw value. */
export function humanDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return rs ? `${m} min ${rs} s` : `${m} min`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h} h ${rm} min` : `${h} h`;
}

function shown(s: Pick<PlatformSetting, "unit" | "input">, raw: string): string {
  if (s.input === "boolean") return raw === "true" ? "on" : "off";
  if (s.unit === "ms") return `${raw} ms (${humanDuration(Number(raw))})`;
  return s.unit ? `${raw} ${s.unit}` : raw || "—";
}

export function PlatformSettingsPanel() {
  const q = usePlatformSettings();
  const [historyFor, setHistoryFor] = useState<PlatformSetting | null>(null);
  const groups = useMemo(() => {
    const list = q.data?.settings ?? [];
    return (q.data?.groups ?? []).map((g) => ({ group: g, items: list.filter((s) => s.group === g) })).filter((g) => g.items.length > 0);
  }, [q.data]);

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {q.data?.ignoreDb && (
          <Notice tone="warn">
            Break-glass is on (<span className="font-mono">IBRAHIM_IGNORE_DB_SETTINGS</span>): the server runs on its environment
            and defaults, and ignores everything saved here and every build host.
          </Notice>
        )}
        {q.data?.loadError && (
          <Notice tone="error">The server could not read saved settings ({q.data.loadError}). It is running on its environment and defaults.</Notice>
        )}
        {groups.map(({ group, items }) => (
          <Frame
            key={group}
            crumbs={[group]}
            description={
              group === "Builds"
                ? "Applied to every API and worker process within a second — no restart. A value set in the server’s environment wins and is read-only here."
                : undefined
            }
            bodyClassName="divide-y divide-border"
          >
            {items.map((s) => (
              <SettingRow key={s.key} setting={s} onHistory={() => setHistoryFor(s)} />
            ))}
          </Frame>
        ))}
      </QueryState>
      {historyFor && <HistorySheet setting={historyFor} onClose={() => setHistoryFor(null)} />}
    </div>
  );
}

function SettingRow({ setting: s, onHistory }: { setting: PlatformSetting; onHistory: () => void }) {
  const m = usePlatformSettingMutations();
  const [draft, setDraft] = useState(s.value);
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.trim() !== s.value;
  const busy = (m.set.isPending && m.set.variables?.key === s.key) || (m.reset.isPending && m.reset.variables === s.key);

  // a save elsewhere (or another admin) moved the value: follow it unless mid-edit
  const [seen, setSeen] = useState(s.value);
  if (seen !== s.value) {
    setSeen(s.value);
    if (!dirty) setDraft(s.value);
  }

  async function save() {
    setError(null);
    try {
      await m.set.mutateAsync({ key: s.key, value: draft.trim() });
      toast.success(`${s.label} saved${s.apply === "restart" ? " — takes effect after a restart" : ""}`);
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  async function reset() {
    setError(null);
    try {
      const res = await m.reset.mutateAsync(s.key);
      setDraft(res.setting.value);
      toast.success(`${s.label} back to the default`);
    } catch (err) {
      setError(errText(err, "Could not reset"));
    }
  }

  return (
    <div className="grid gap-3 py-3 first:pt-0 last:pb-0 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-foreground">{s.label}</span>
          {s.source === "env" && <Pill title="Set in the server's environment — remove it there to manage it here">set by environment</Pill>}
          {s.source === "database" && <Pill>changed here</Pill>}
          {s.apply === "restart" && <Pill>needs a restart</Pill>}
        </div>
        <p className="text-[12px] text-muted-foreground">{s.description}</p>
        <p className="text-[11px] text-fg-subtle">
          <span className="font-mono">{s.key}</span> · default {shown(s, s.default)}
        </p>
        {s.invalid && <p className="text-[12px] text-error">A saved value is invalid and was ignored: {s.invalid}</p>}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <ValueInput setting={s} value={draft} onChange={setDraft} disabled={s.pinned || busy} />
          {!s.pinned && dirty && (
            <Button size="sm" onClick={() => void save()} disabled={busy || !draft.trim()}>
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
          )}
          {!s.pinned && !dirty && s.source === "database" && (
            <Button size="icon" variant="ghost" aria-label={`Reset ${s.label} to the default`} title="Back to the default" onClick={() => void reset()} disabled={busy}>
              <RotateCcw className="size-3.5" />
            </Button>
          )}
          <Button size="icon" variant="ghost" aria-label={`History of ${s.label}`} title="History" onClick={onHistory}>
            <History className="size-3.5" />
          </Button>
        </div>
        {s.unit === "ms" && draft.trim() && Number.isFinite(Number(draft)) && (
          <p className="text-[11px] text-muted-foreground">{humanDuration(Number(draft))}</p>
        )}
        {error && <p className="text-[12px] text-error">{error}</p>}
      </div>
    </div>
  );
}

function ValueInput({
  setting: s,
  value,
  onChange,
  disabled,
}: {
  setting: PlatformSetting;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  if (s.input === "boolean" || s.input === "select") {
    const options = s.input === "boolean" ? ["true", "false"] : (s.options ?? []);
    return (
      <Select value={value} onValueChange={(v) => onChange(v ?? "")} disabled={disabled}>
        <SelectTrigger className="h-8 w-full min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {s.input === "boolean" ? (o === "true" ? "On" : "Off") : o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <div className="relative min-w-0 flex-1">
      <Input
        className="h-8 pr-14 font-mono text-xs tabular-nums"
        inputMode={s.input === "number" ? "decimal" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label={s.label}
      />
      {s.unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[11px] text-fg-subtle">{s.unit}</span>}
    </div>
  );
}

function HistorySheet({ setting, onClose }: { setting: PlatformSetting; onClose: () => void }) {
  const q = usePlatformSettingHistory(setting.key);
  const items = q.data?.history ?? [];
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{setting.label} — history</SheetTitle>
          <SheetDescription>Every change made from this page, newest first. Changes to the server’s environment are not listed.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4 text-[13px]">
          <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
            {items.length === 0 ? (
              <p className="text-muted-foreground">Never changed here — it has always followed the {setting.pinned ? "environment" : "default"}.</p>
            ) : (
              <ol className="divide-y divide-border">
                {items.map((h) => (
                  <li key={h.id} className="space-y-0.5 py-2.5 first:pt-0">
                    <p className="text-foreground">
                      {h.oldValue === null ? <span className="text-muted-foreground">default</span> : shown(setting, h.oldValue)}
                      <span className="text-muted-foreground"> → </span>
                      {h.newValue === null ? <span className="text-muted-foreground">back to default</span> : shown(setting, h.newValue)}
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      {h.changedBy?.name ?? h.changedBy?.email ?? "someone"} · {relativeTime(h.changedAt)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </QueryState>
        </div>
      </SheetContent>
    </Sheet>
  );
}

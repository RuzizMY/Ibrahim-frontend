"use client";

// Zone settings + cache purge (CLOUDFLARE.md C2).
//
// Three things here are not generic form rendering:
//
//   - **Plan gates.** Cloudflare reports `editable: false` per setting when the
//     zone's plan excludes it. Those render disabled with the reason, rather than
//     letting the user set a value that silently fails.
//   - **Security downgrades.** Choosing Flexible SSL, TLS 1.0, or Security level
//     "off" weakens the site invisibly — traffic keeps flowing. The server refuses
//     without an acknowledgement; this screen explains what breaks before the save.
//   - **Purge everything.** It sends every subsequent request to the origin at
//     once, so it is a separate, typed confirmation — not a button next to the
//     scoped purges.

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilterChips, Frame, Panel, StatusPill, confirmAction } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  useCloudflareSettings,
  usePurgeCloudflareCache,
  useUpdateCloudflareSettings,
} from "@/hooks/api/useCloudflare";
import type {
  CfZoneSetting,
  PurgeScope,
  SettingGroup,
  SettingWrite,
} from "@/lib/api/endpoints/cloudflare";
import { INLINE_CHIPS } from "@/components/cloudflare/shared";
import { AlertTriangle, Info, Loader2, Lock, Save, Trash2 } from "lucide-react";

const GROUPS: { id: SettingGroup; title: string; description: string }[] = [
  { id: "cache", title: "Caching", description: "What Cloudflare stores, and for how long." },
  { id: "performance", title: "Performance", description: "Protocols and compression at the edge." },
  { id: "security", title: "Security & TLS", description: "How connections are encrypted and screened." },
];

/** Human labels for the TTL numbers Cloudflare accepts. */
function ttlLabel(seconds: number): string {
  if (seconds === 0) return "Respect origin headers";
  if (seconds < 3600) return `${seconds / 60} minutes`;
  if (seconds < 86400) return `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`;
  if (seconds < 2592000) return `${seconds / 86400} day${seconds === 86400 ? "" : "s"}`;
  if (seconds < 31536000) return `${Math.round(seconds / 2592000)} months`;
  return "1 year";
}

export function CachePanel({
  accountId,
  zoneId,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  /** Frame breadcrumb; defaults to `cloudflare / cache & settings`. */
  crumbs?: ReactNode[];
}) {
  const query = useCloudflareSettings(accountId, zoneId);
  const updateM = useUpdateCloudflareSettings(accountId, zoneId);

  // Pending edits, keyed by setting id. Nothing is sent until Save — a CDN
  // setting that applies on every keystroke is a way to break a site by scrolling.
  const [draft, setDraft] = useState<Record<string, string | number>>({});
  const [confirmInsecure, setConfirmInsecure] = useState<SettingWrite[] | null>(null);

  // Drop drafts that the server has since confirmed, so Save does not resend them.
  useEffect(() => {
    if (!query.data) return;
    setDraft((prev) => {
      const next: Record<string, string | number> = {};
      for (const [id, value] of Object.entries(prev)) {
        const live = query.data.items.find((i) => i.id === id);
        if (live && String(live.value) !== String(value)) next[id] = value;
      }
      return next;
    });
  }, [query.data]);

  const items = query.data?.items ?? [];
  const dirty = Object.entries(draft).map(([id, value]) => ({ id, value }));

  // Which pending edits the server will refuse without an acknowledgement.
  const risky = dirty.filter((write) => {
    const spec = items.find((i) => i.id === write.id);
    return spec?.securitySensitive && isDowngrade(write);
  });

  const save = (acknowledgeInsecure = false) => {
    if (dirty.length === 0) return;
    if (risky.length > 0 && !acknowledgeInsecure) {
      setConfirmInsecure(risky);
      return;
    }
    updateM.mutate(
      { items: dirty, acknowledgeInsecure: acknowledgeInsecure || undefined },
      {
        onSuccess: (result) => {
          setConfirmInsecure(null);
          if (result.failed.length === 0) {
            toast.success(`Saved ${result.applied.length} setting${result.applied.length === 1 ? "" : "s"}`);
          } else {
            // Partial success is reported as partial, never as success.
            toast.error(
              `${result.applied.length} saved, ${result.failed.length} failed: ${result.failed
                .map((f) => f.id)
                .join(", ")}`,
            );
          }
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save settings"),
      },
    );
  };

  return (
    <Frame crumbs={crumbs ?? ["cloudflare", "Cache & settings"]}>
      <PurgeCard accountId={accountId} zoneId={zoneId} />

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {GROUPS.map((group) => {
          const groupItems = items.filter((i) => i.group === group.id);
          if (groupItems.length === 0) return null;
          return (
            <Panel key={group.id} title={group.title} meta={group.description.replace(/\.$/, "")}>
              <div className="-my-1 divide-y divide-border">
                {groupItems.map((setting) => (
                  <SettingRow
                    key={setting.id}
                    setting={setting}
                    draft={draft[setting.id]}
                    onChange={(value) =>
                      setDraft((prev) =>
                        String(value) === String(setting.value)
                          ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== setting.id))
                          : { ...prev, [setting.id]: value },
                      )
                    }
                  />
                ))}
              </div>
            </Panel>
          );
        })}

        {/* Save bar — only present when there is something to save */}
        {dirty.length > 0 && (
          <div className="surface-highlight sticky bottom-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border-strong bg-card px-4 py-3">
            <span className="tabular-nums text-[13px] text-foreground">
              {dirty.length} unsaved change{dirty.length === 1 ? "" : "s"}
              {risky.length > 0 && (
                <span className="ml-2 text-warn">
                  · {risky.length} weakens security
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDraft({})}>
                Discard
              </Button>
              <Button size="sm" className="gap-1.5" disabled={updateM.isPending} onClick={() => save()}>
                {updateM.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save changes
              </Button>
            </div>
          </div>
        )}
      </QueryState>

      {/* Security downgrade confirmation */}
      <Dialog open={!!confirmInsecure} onOpenChange={(open) => !open && setConfirmInsecure(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warn" />
              This weakens the site&apos;s security
            </DialogTitle>
            <DialogDescription>
              Traffic will keep flowing and nothing will look broken, which is exactly why this
              needs confirming.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-xs">
            {confirmInsecure?.map((write) => (
              <li key={write.id} className="rounded-md bg-warn/12 px-2.5 py-2 text-warn">
                <span className="font-medium">{items.find((i) => i.id === write.id)?.label}</span>
                <span className="text-muted-foreground"> → {String(write.value)}</span>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{downgradeReason(write)}</p>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmInsecure(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={updateM.isPending} onClick={() => save(true)}>
              {updateM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Apply anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Frame>
  );
}

/** Mirrors the server's `unsafeChange` — kept in sync deliberately, server enforces. */
function isDowngrade(write: SettingWrite): boolean {
  return downgradeReason(write) !== null;
}

function downgradeReason(write: SettingWrite): string | null {
  if (write.id === "ssl" && write.value === "off") return "The site will be served over plain HTTP.";
  if (write.id === "ssl" && write.value === "flexible")
    return "Cloudflare→origin stays unencrypted, so anyone on that path can read the traffic. The browser padlock still appears.";
  if (write.id === "min_tls_version" && (write.value === "1.0" || write.value === "1.1"))
    return `TLS ${write.value} is deprecated and fails most compliance baselines.`;
  if (write.id === "always_use_https" && write.value === "off")
    return "HTTP requests will no longer be redirected to HTTPS.";
  if (write.id === "security_level" && (write.value === "off" || write.value === "essentially_off"))
    return "Cloudflare will stop challenging suspicious visitors.";
  if (write.id === "browser_check" && write.value === "off")
    return "Requests with suspicious or absent user agents will no longer be blocked.";
  return null;
}

function SettingRow({
  setting,
  draft,
  onChange,
}: {
  setting: CfZoneSetting;
  draft: string | number | undefined;
  onChange: (value: string | number) => void;
}) {
  const value = draft ?? setting.value ?? "";
  const changed = draft !== undefined;
  const locked = setting.readOnly || !setting.editable;

  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-foreground">{setting.label}</span>
          {changed && <StatusPill status="info">unsaved</StatusPill>}
          {setting.id === "development_mode" && setting.timeRemaining ? (
            <StatusPill status="warn">{Math.round(setting.timeRemaining / 60)} min left</StatusPill>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{setting.help}</p>
        {locked && (
          <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-fg-subtle">
            <Lock className="h-2.5 w-2.5" />
            {setting.readOnly
              ? "Read-only here — edit it in Cloudflare"
              : "Not available on this zone's plan"}
          </p>
        )}
      </div>

      <div className="w-full shrink-0 sm:w-56">
        {locked ? (
          <p className="truncate text-right text-xs text-muted-foreground">{String(setting.value ?? "—")}</p>
        ) : setting.kind === "toggle" ? (
          <Select value={String(value)} onValueChange={(v) => onChange(v ?? "off")}>
            <SelectTrigger className={cn(changed && "border-info")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
            </SelectContent>
          </Select>
        ) : setting.kind === "enum" ? (
          <Select value={String(value)} onValueChange={(v) => v && onChange(v)}>
            <SelectTrigger className={cn(changed && "border-info")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {setting.options?.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Select value={String(value)} onValueChange={(v) => v && onChange(Number(v))}>
            <SelectTrigger className={cn(changed && "border-info")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {setting.allowedNumbers?.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {ttlLabel(n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
    </div>
  );
}

// ─── Purge ───────────────────────────────────────────────────────────────────

const SCOPE_META: Record<PurgeScope, { label: string; placeholder: string; help: string; enterprise?: boolean }> = {
  files: {
    label: "By URL",
    placeholder: "https://example.com/app.js",
    help: "Absolute URLs, one per line. Up to 30.",
  },
  hosts: {
    label: "By hostname",
    placeholder: "assets.example.com",
    help: "Everything cached for these hostnames. Up to 30.",
  },
  prefixes: {
    label: "By path prefix",
    placeholder: "example.com/assets/",
    help: "Everything under these prefixes.",
    enterprise: true,
  },
  tags: {
    label: "By cache tag",
    placeholder: "product-page",
    help: "Objects your origin tagged with Cache-Tag headers.",
    enterprise: true,
  },
  everything: { label: "Everything", placeholder: "", help: "" },
};

function PurgeCard({ accountId, zoneId }: { accountId: string; zoneId: string }) {
  const purgeM = usePurgeCloudflareCache(accountId, zoneId);
  const [scope, setScope] = useState<Exclude<PurgeScope, "everything">>("files");
  const [raw, setRaw] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  const [typed, setTyped] = useState("");

  const values = raw
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);

  const run = (input: Parameters<typeof purgeM.mutate>[0]) =>
    purgeM.mutate(input, {
      onSuccess: (result) => {
        toast.success(result.message);
        setRaw("");
        setConfirmAll(false);
        setTyped("");
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Purge failed"),
    });

  return (
    <Panel title="Purge cache" meta="purged objects are fetched from your origin again on the next request">
      <div className="space-y-3">
        <FilterChips
          options={(["files", "hosts", "prefixes", "tags"] as const).map((sc) => ({
            value: sc,
            label: (
              <>
                {SCOPE_META[sc].label}
                {SCOPE_META[sc].enterprise && <span className="text-[11px] text-fg-subtle">Enterprise</span>}
              </>
            ),
          }))}
          value={scope}
          onChange={setScope}
          className={INLINE_CHIPS}
        />

        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">{SCOPE_META[scope].label}</Label>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={SCOPE_META[scope].placeholder}
            rows={3}
            className="w-full rounded-md border border-input bg-elev-3 px-3 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <p className="text-[11px] text-fg-subtle">{SCOPE_META[scope].help}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <Button
            size="sm"
            className="gap-1.5"
            disabled={values.length === 0 || purgeM.isPending}
            onClick={async () => {
              const noun = { files: "URL", hosts: "hostname", prefixes: "path prefix", tags: "cache tag" }[scope];
              const n = `${values.length} ${noun}${values.length === 1 ? "" : noun.endsWith("x") ? "es" : "s"}`;
              if (
                !(await confirmAction({
                  title: values.length === 1 ? `Purge ${values[0]} from the cache?` : `Purge ${n} from the cache?`,
                  description:
                    "The next requests for what matches go to your origin until the cache refills, which adds load there.",
                  confirmLabel: "Purge",
                }))
              )
                return;
              run({ scope, values });
            }}
          >
            {purgeM.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Purge {values.length > 0 ? `${values.length} entr${values.length === 1 ? "y" : "ies"}` : ""}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="text-fg-subtle hover:text-error"
            onClick={() => setConfirmAll(true)}
          >
            Purge everything
          </Button>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-fg-subtle">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          Cloudflare meters purges separately from the rest of the API — roughly 1000 per zone per
          day.
        </p>
      </div>

      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-error" />
              Purge the entire zone
            </DialogTitle>
            <DialogDescription>
              Every cached object is dropped at once, so every subsequent request goes to your
              origin until the cache refills. On a busy site that is a traffic spike, not a no-op.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">
              Type <span className="text-foreground">purge everything</span> to confirm
            </Label>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} className="text-sm" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={typed !== "purge everything" || purgeM.isPending}
              onClick={() => run({ scope: "everything", confirmPurgeEverything: true })}
            >
              {purgeM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Purge everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

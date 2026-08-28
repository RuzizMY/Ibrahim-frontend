"use client";

// Cloudflare firewall — custom rules, rate limiting, managed rulesets and the IP
// access list (CLOUDFLARE.md C4).
//
// Not to be confused with `components/settings/FirewallPanel.tsx`, which is the
// platform's own edge-firewall registry (§8.1). This one writes to Cloudflare and
// therefore takes a site down if it is wrong, which drives three choices here:
//
//   - **Nothing saves on change.** Rules are edited into a draft and applied in one
//     write, because Cloudflare replaces the whole phase per save — a per-keystroke
//     write would publish half-finished expressions.
//   - **The diff is shown before the write, not after.** The confirmation lists what
//     will be added, removed, re-ordered and changed. The server computes the same
//     diff and audits it; this is the version the user gets a chance to veto.
//   - **Managed rulesets are never edited, only overridden.** They belong to
//     Cloudflare; the panel exposes on/off and an action override, nothing else.

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Textarea } from "@/components/ui/textarea";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCloudflareAccessRules,
  useCloudflareRules,
  useCreateAccessRule,
  useDeleteAccessRule,
  usePatchRule,
  useReplaceRulePhase,
} from "@/hooks/api/useCloudflare";
import { isApiError } from "@/lib/api";
import type {
  CfAccessMode,
  CfAccessTarget,
  CfRule,
  CfRulePhase,
  CfRulePhaseId,
  CfRuleAction,
  RuleWrite,
} from "@/lib/api/endpoints/cloudflare";
import { ACCESS_MODES, ACCESS_TARGETS, RULE_ACTIONS } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  EyeOff,
  Loader2,
  Plus,
  Save,
  Shield,
  Trash2,
} from "lucide-react";
import { CF_ACCENT } from "./shared";

/** What each action does, in the words a user needs before choosing it. */
const ACTION_HELP: Record<string, string> = {
  block: "Refuse the request outright.",
  challenge: "Interactive challenge — a person passes, most bots do not.",
  js_challenge: "Silent JavaScript challenge.",
  managed_challenge: "Cloudflare picks the lightest challenge that works.",
  log: "Record it and let it through. Safe way to test an expression.",
  skip: "Bypass later phases for matching requests.",
};

const ACTION_TONE: Record<string, string> = {
  block: "text-destructive",
  challenge: "text-amber-500",
  js_challenge: "text-amber-500",
  managed_challenge: "text-amber-500",
  log: "text-muted-foreground",
  skip: "text-muted-foreground",
  execute: "text-foreground",
};

const BLOCKING = new Set(["block", "challenge", "js_challenge", "managed_challenge"]);

/**
 * Mirrors the server's catch-all detection so the warning appears before the click
 * rather than as a 409 after it. The server refusal is the backstop, not the UX —
 * the same split C1 uses for the ACME hazard.
 */
function matchesEverything(expression: string): boolean {
  const n = expression.replace(/\s+/g, "").toLowerCase();
  if (n === "true" || n === "(true)") return true;
  if (/^\(?ip\.src(ne|!=)0\.0\.0\.0\)?$/.test(n)) return true;
  return false;
}

function blocksEverything(rule: RuleWrite): boolean {
  return (rule.enabled ?? true) && BLOCKING.has(rule.action) && matchesEverything(rule.expression);
}

/** A live rule → the editable draft shape, opaque fields carried through intact. */
function toDraft(rule: CfRule): RuleWrite {
  return {
    id: rule.id,
    action: rule.action as CfRuleAction,
    expression: rule.expression,
    description: rule.description,
    enabled: rule.enabled,
    ref: rule.ref,
    actionParameters: rule.actionParameters,
    ratelimit: rule.ratelimit,
  };
}

export function FirewallPanel({ accountId, zoneId }: { accountId: string; zoneId: string }) {
  const query = useCloudflareRules(accountId, zoneId);
  const [phaseId, setPhaseId] = useState<CfRulePhaseId>("http_request_firewall_custom");

  const phases = query.data?.phases ?? [];
  const phase = phases.find((p) => p.phase === phaseId);

  return (
    <div className="space-y-6">
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {phases.length > 0 && (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-0.5 rounded-md bg-muted p-0.5 w-fit">
              {phases.map((p) => (
                <button
                  key={p.phase}
                  onClick={() => setPhaseId(p.phase)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs transition-all",
                    phaseId === p.phase
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground",
                  )}
                >
                  {p.label}
                  {p.rules.length > 0 && (
                    <span className="ml-1.5 text-muted-foreground">{p.rules.length}</span>
                  )}
                </button>
              ))}
            </div>

            {phase?.unavailable ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
                  <EyeOff className="h-7 w-7 text-muted-foreground" />
                  <p className="text-sm font-medium">{phase.label} could not be read</p>
                  <p className="max-w-md text-xs text-muted-foreground">{phase.unavailable}</p>
                </CardContent>
              </Card>
            ) : phase?.replaceable ? (
              <RuleEditor
                key={`${phase.phase}:${phase.version ?? "new"}`}
                accountId={accountId}
                zoneId={zoneId}
                phase={phase}
              />
            ) : phase ? (
              <ManagedRulesets accountId={accountId} zoneId={zoneId} phase={phase} />
            ) : null}
          </div>
        )}
      </QueryState>

      <AccessRulesCard accountId={accountId} zoneId={zoneId} />
    </div>
  );
}

// ─── Custom rules / rate limiting ────────────────────────────────────────────

function RuleEditor({
  accountId,
  zoneId,
  phase,
}: {
  accountId: string;
  zoneId: string;
  phase: CfRulePhase;
}) {
  const replaceM = useReplaceRulePhase(accountId, zoneId);
  const [draft, setDraft] = useState<RuleWrite[]>(() => phase.rules.map(toDraft));
  const [confirming, setConfirming] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  // No sync effect: the parent keys this component on the phase's version, so a
  // save — or someone else's change arriving — remounts it with a fresh draft
  // rather than leaving edits sitting on a version the server will now reject.
  const original = useMemo(() => phase.rules.map(toDraft), [phase.rules]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  const isRateLimit = phase.phase === "http_ratelimit";

  const newCatchAlls = draft.filter(
    (r) => blocksEverything(r) && !phase.rules.find((p) => p.id === r.id)?.blocksEverything,
  );

  // The same three questions the server's diff answers, asked before the write.
  const diff = useMemo(() => {
    const beforeIds = new Set(original.map((r) => r.id));
    const afterIds = new Set(draft.map((r) => r.id).filter(Boolean));
    return {
      added: draft.filter((r) => !r.id || !beforeIds.has(r.id)),
      removed: original.filter((r) => r.id && !afterIds.has(r.id)),
      changed: draft.filter((r) => {
        const prev = original.find((o) => o.id === r.id);
        return prev && JSON.stringify(prev) !== JSON.stringify(r);
      }),
      reordered:
        original
          .map((r) => r.id)
          .filter((id) => afterIds.has(id))
          .join(",") !==
        draft
          .map((r) => r.id)
          .filter((id) => id && beforeIds.has(id))
          .join(","),
    };
  }, [draft, original]);

  const move = (index: number, delta: number) => {
    setDraft((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target] as RuleWrite, next[index] as RuleWrite];
      return next;
    });
  };

  const update = (index: number, patch: Partial<RuleWrite>) =>
    setDraft((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const addRule = () =>
    setDraft((prev) => [
      ...prev,
      isRateLimit
        ? {
            action: "block" as CfRuleAction,
            expression: "(http.request.uri.path contains \"/api/\")",
            enabled: true,
            // Cloudflare's own default characteristics — a rate limit rule without
            // a `ratelimit` block is rejected, so a new one is never left half-built.
            ratelimit: {
              characteristics: ["cf.colo.id", "ip.src"],
              period: 60,
              requests_per_period: 100,
              mitigation_timeout: 600,
            },
          }
        : { action: "block" as CfRuleAction, expression: "", enabled: true },
    ]);

  const save = () => {
    if (newCatchAlls.length > 0 && !acknowledged) return;
    replaceM.mutate(
      {
        phase: phase.phase,
        body: {
          rules: draft,
          expectedVersion: phase.version ?? undefined,
          acknowledgeBlocksEverything: newCatchAlls.length > 0 ? true : undefined,
        },
      },
      {
        onSuccess: (result) => {
          setConfirming(false);
          setAcknowledged(false);
          const d = result.diff;
          toast.success(
            `Applied: ${d.added.length} added, ${d.removed.length} removed, ${d.changed.length} changed${d.reordered ? ", reordered" : ""}`,
          );
        },
        onError: (err) => {
          if (isApiError(err) && err.code === "ruleset_changed") {
            setConfirming(false);
            toast.error("These rules changed in Cloudflare since you loaded them. Reload and re-apply.");
            return;
          }
          toast.error(isApiError(err) ? err.message : "Could not save rules");
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">{phase.label}</CardTitle>
            <CardDescription>{phase.description}</CardDescription>
          </div>
          <Button size="sm" variant="outline" className="gap-1.5 shrink-0" onClick={addRule}>
            <Plus className="h-3.5 w-3.5" />
            Add rule
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {draft.length === 0 && (
            <div className="py-10 text-center">
              <Shield className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-2 text-sm">No rules in this phase.</p>
              <p className="text-xs text-muted-foreground">
                Requests pass straight through to the next phase.
              </p>
            </div>
          )}

          {draft.map((rule, index) => (
            <div
              key={rule.id ?? `new-${index}`}
              className={cn(
                "rounded-lg border px-3 py-3 space-y-2",
                blocksEverything(rule) ? "border-destructive/40 bg-destructive/5" : "border-border/60",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-6 text-xs text-muted-foreground">{index + 1}</span>

                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={rule.enabled ?? true}
                    onChange={(e) => update(index, { enabled: e.target.checked })}
                  />
                  {(rule.enabled ?? true) ? "Enabled" : "Disabled"}
                </label>

                <Select
                  value={rule.action}
                  onValueChange={(v) => update(index, { action: (v ?? "block") as CfRuleAction })}
                >
                  <SelectTrigger className="h-8 w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RULE_ACTIONS.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Input
                  className="h-8 flex-1 min-w-[12rem]"
                  placeholder="Description (optional)"
                  value={rule.description ?? ""}
                  onChange={(e) => update(index, { description: e.target.value })}
                />

                <div className="ml-auto flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === draft.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive"
                    onClick={() => setDraft((prev) => prev.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <Textarea
                className="min-h-[2.5rem] font-mono text-xs"
                rows={2}
                placeholder='e.g. (ip.src eq 203.0.113.1) or (http.request.uri.path contains "/wp-login")'
                value={rule.expression}
                onChange={(e) => update(index, { expression: e.target.value })}
              />

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                <span>{ACTION_HELP[rule.action] ?? ""}</span>
                {rule.ratelimit && (
                  <Badge variant="outline" className="border-border/60">
                    {String(rule.ratelimit.requests_per_period ?? "?")} req /{" "}
                    {String(rule.ratelimit.period ?? "?")}s per client
                  </Badge>
                )}
                {rule.actionParameters && !rule.ratelimit && (
                  <Badge variant="outline" className="border-border/60">
                    carries parameters — preserved on save
                  </Badge>
                )}
              </div>

              {blocksEverything(rule) && (
                <p className="flex items-start gap-1.5 text-[11px] text-destructive">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  This expression matches every request. Saving it {rule.action}s all traffic to the
                  zone.
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {dirty && (
        <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-4 py-3 shadow-lg">
          <span className="text-sm">
            {diff.added.length + diff.removed.length + diff.changed.length} rule change
            {diff.added.length + diff.removed.length + diff.changed.length === 1 ? "" : "s"}
            {diff.reordered && " · reordered"}
            {newCatchAlls.length > 0 && (
              <span className="ml-2 text-destructive">· blocks all traffic</span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDraft(original)}>
              Discard
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => setConfirming(true)}>
              <Save className="h-3.5 w-3.5" />
              Review &amp; apply
            </Button>
          </div>
        </div>
      )}

      {/* Diff confirmation — the veto point before Cloudflare is written to */}
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) {
            setConfirming(false);
            setAcknowledged(false);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Apply {diff.added.length + diff.removed.length + diff.changed.length} change
              {diff.added.length + diff.removed.length + diff.changed.length === 1 ? "" : "s"} to {phase.label}?
            </DialogTitle>
            <DialogDescription>
              This replaces every rule in the phase at Cloudflare, in the order shown.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-72 space-y-3 overflow-y-auto text-xs">
            {diff.added.length > 0 && (
              <DiffGroup title="Added" tone="text-emerald-500" rules={diff.added} />
            )}
            {diff.removed.length > 0 && (
              <DiffGroup title="Removed" tone="text-destructive" rules={diff.removed} />
            )}
            {diff.changed.length > 0 && (
              <DiffGroup title="Changed" tone="text-amber-500" rules={diff.changed} />
            )}
            {diff.reordered && (
              <p className="text-muted-foreground">
                Rule order changed — Cloudflare evaluates them top to bottom.
              </p>
            )}
          </div>

          {newCatchAlls.length > 0 && (
            <label className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2.5 text-xs text-destructive">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              <span>
                I understand this takes the whole site offline: {newCatchAlls.length} rule
                {newCatchAlls.length === 1 ? "" : "s"} match every request to this zone.
              </span>
            </label>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={replaceM.isPending || (newCatchAlls.length > 0 && !acknowledged)}
              className="gap-1.5"
            >
              {replaceM.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Apply to Cloudflare
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DiffGroup({ title, tone, rules }: { title: string; tone: string; rules: RuleWrite[] }) {
  return (
    <div>
      <p className={cn("font-medium", tone)}>{title}</p>
      <ul className="mt-1 space-y-1">
        {rules.map((r, i) => (
          <li key={r.id ?? `x-${i}`} className="flex gap-2">
            <span className={cn("shrink-0", ACTION_TONE[r.action] ?? "")}>{r.action}</span>
            <span className="truncate font-mono text-muted-foreground">{r.expression || "—"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Managed rulesets ────────────────────────────────────────────────────────

/** Cloudflare's own WAF: on/off and an action override. Nothing else is ours to edit. */
function ManagedRulesets({
  accountId,
  zoneId,
  phase,
}: {
  accountId: string;
  zoneId: string;
  phase: CfRulePhase;
}) {
  const patchM = usePatchRule(accountId, zoneId);

  const apply = (ruleId: string, body: Parameters<typeof patchM.mutate>[0]["body"]) =>
    patchM.mutate(
      { phase: phase.phase, ruleId, body },
      {
        onSuccess: () => toast.success("Updated"),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not update"),
      },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{phase.label}</CardTitle>
        <CardDescription>{phase.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {phase.rules.length === 0 && (
          <div className="py-10 text-center">
            <Shield className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-2 text-sm">No managed rulesets are deployed on this zone.</p>
            <p className="text-xs text-muted-foreground">
              Deploy one in the Cloudflare dashboard; it can be tuned from here afterwards.
            </p>
          </div>
        )}

        {phase.rules.map((rule) => (
          <div key={rule.id} className="rounded-lg border border-border/60 px-3 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={patchM.isPending}
                  onChange={(e) => apply(rule.id, { enabled: e.target.checked })}
                />
                {rule.enabled ? "Deployed" : "Off"}
              </label>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">
                  {rule.managed?.rulesetName ?? rule.description ?? "Managed ruleset"}
                </p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {rule.managed?.rulesetId ?? rule.id}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">Override action</span>
                <Select
                  value={rule.managed?.overrides?.action ?? "default"}
                  onValueChange={(v) =>
                    apply(rule.id, {
                      overrides: {
                        ...(rule.managed?.overrides ?? {}),
                        action: v && v !== "default" ? v : undefined,
                      },
                    })
                  }
                >
                  <SelectTrigger className="h-8 w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Cloudflare&apos;s default</SelectItem>
                    {["block", "managed_challenge", "js_challenge", "log"].map((a) => (
                      <SelectItem key={a} value={a}>
                        {a.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {rule.managed?.overrides?.rules && rule.managed.overrides.rules.length > 0 && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {rule.managed.overrides.rules.length} individual rule override
                {rule.managed.overrides.rules.length === 1 ? "" : "s"} set in Cloudflare — kept as-is.
              </p>
            )}
          </div>
        ))}

        <p className="text-[11px] text-muted-foreground">
          These rulesets are maintained by Cloudflare. This screen turns them on or off and
          overrides what they do — it never rewrites their rules.
        </p>
      </CardContent>
    </Card>
  );
}

// ─── IP access rules ─────────────────────────────────────────────────────────

const MODE_TONE: Record<string, string> = {
  block: "border-destructive text-destructive",
  challenge: "border-amber-500 text-amber-500",
  js_challenge: "border-amber-500 text-amber-500",
  managed_challenge: "border-amber-500 text-amber-500",
  whitelist: "border-emerald-500 text-emerald-500",
};

const TARGET_PLACEHOLDER: Record<CfAccessTarget, string> = {
  ip: "203.0.113.10",
  ip6: "2001:db8::1",
  ip_range: "203.0.113.0/24",
  asn: "AS13335",
  country: "MY",
};

function AccessRulesCard({ accountId, zoneId }: { accountId: string; zoneId: string }) {
  const query = useCloudflareAccessRules(accountId, zoneId);
  const createM = useCreateAccessRule(accountId, zoneId);
  const deleteM = useDeleteAccessRule(accountId, zoneId);

  const [mode, setMode] = useState<CfAccessMode>("block");
  const [target, setTarget] = useState<CfAccessTarget>("ip");
  const [value, setValue] = useState("");
  const [notes, setNotes] = useState("");
  const [selfBlock, setSelfBlock] = useState<{ clientIp: string } | null>(null);

  const submit = (acknowledgeSelfBlock = false) => {
    if (!value.trim()) return;
    createM.mutate(
      { mode, target, value: value.trim(), notes: notes.trim() || undefined, acknowledgeSelfBlock },
      {
        onSuccess: () => {
          setValue("");
          setNotes("");
          setSelfBlock(null);
          toast.success("Access rule added");
        },
        onError: (err) => {
          // The one refusal worth a dialog rather than a toast: it is about the
          // person clicking, not about the rule being invalid.
          if (isApiError(err) && err.code === "rule_blocks_you") {
            setSelfBlock({ clientIp: String(err.details?.clientIp ?? "your address") });
            return;
          }
          toast.error(isApiError(err) ? err.message : "Could not add the rule");
        },
      },
    );
  };

  const items = query.data?.items ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">IP access rules</CardTitle>
        <CardDescription>
          Allow or block by address, range, ASN or country. Evaluated before the rules above.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Action</Label>
            <Select value={mode} onValueChange={(v) => setMode((v ?? "block") as CfAccessMode)}>
              <SelectTrigger className="h-8 w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACCESS_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m === "whitelist" ? "allow" : m.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Match</Label>
            <Select value={target} onValueChange={(v) => setTarget((v ?? "ip") as CfAccessTarget)}>
              <SelectTrigger className="h-8 w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACCESS_TARGETS.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1 flex-1 min-w-[10rem]">
            <Label className="text-[11px] text-muted-foreground">Value</Label>
            <Input
              className="h-8 font-mono"
              placeholder={TARGET_PLACEHOLDER[target]}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>

          <div className="space-y-1 flex-1 min-w-[10rem]">
            <Label className="text-[11px] text-muted-foreground">Note</Label>
            <Input
              className="h-8"
              placeholder="why this rule exists"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <Button
            size="sm"
            className="gap-1.5"
            disabled={createM.isPending || !value.trim()}
            onClick={() => submit()}
          >
            {createM.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Add
          </Button>
        </div>

        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={items.length === 0}
          emptyIcon={Shield}
          emptyTitle="No access rules"
          emptyText="Nothing is allowed or blocked by address on this zone."
          onRetry={() => query.refetch()}
        >
          <div className="divide-y divide-border/40">
            {items.map((rule) => (
              <div key={rule.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Badge variant="outline" className={MODE_TONE[rule.mode] ?? "border-border/60"}>
                  {rule.mode === "whitelist" ? "allow" : rule.mode.replace(/_/g, " ")}
                </Badge>
                <span className="font-mono text-xs">{rule.value}</span>
                <span className="text-[11px] text-muted-foreground">{rule.target.replace(/_/g, " ")}</span>
                {rule.notes && <span className="text-xs text-muted-foreground">{rule.notes}</span>}
                {!rule.editable && (
                  <Badge variant="outline" className="border-border/60 text-muted-foreground">
                    {rule.scope}-wide
                  </Badge>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto h-8 w-8 text-destructive"
                  disabled={!rule.editable || deleteM.isPending}
                  onClick={() =>
                    deleteM.mutate(rule.id, {
                      onSuccess: () => toast.success("Access rule removed"),
                      onError: (err) =>
                        toast.error(isApiError(err) ? err.message : "Could not remove the rule"),
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </QueryState>
      </CardContent>

      {/* Self-lockout confirmation */}
      <Dialog open={!!selfBlock} onOpenChange={(open) => !open && setSelfBlock(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>This rule matches you</DialogTitle>
            <DialogDescription>
              You are connecting from {selfBlock?.clientIp}, which this rule
              {mode === "whitelist" ? " allows" : ` ${mode.replace(/_/g, " ")}s`}. Saving it stops
              your own requests to the site — including any attempt to undo it from a browser on
              this network.
            </DialogDescription>
          </DialogHeader>
          <div
            className="rounded-lg border px-3 py-2.5 text-xs"
            style={{ borderColor: `${CF_ACCENT}40` }}
          >
            <span className="font-mono">
              {mode} {target} {value}
            </span>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSelfBlock(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => submit(true)} disabled={createM.isPending}>
              Add it anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

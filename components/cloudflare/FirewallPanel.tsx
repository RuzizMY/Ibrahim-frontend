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

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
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
import { confirmAction, EmptyState, FilterChips, Frame, Meta, Pill, StatusPill, type Status } from "@/components/ops";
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
import { INLINE_CHIPS, Notice } from "./shared";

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
  block: "text-error",
  challenge: "text-warn",
  js_challenge: "text-warn",
  managed_challenge: "text-warn",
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

export function FirewallPanel({
  accountId,
  zoneId,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  /** Frame breadcrumb prefix; defaults to `cloudflare / firewall`. */
  crumbs?: ReactNode[];
}) {
  const query = useCloudflareRules(accountId, zoneId);
  const [phaseId, setPhaseId] = useState<CfRulePhaseId>("http_request_firewall_custom");

  const phases = query.data?.phases ?? [];
  const phase = phases.find((p) => p.phase === phaseId);
  const base = crumbs ?? ["cloudflare", "Firewall"];

  return (
    <div className="space-y-3">
      <Frame crumbs={[...base, phase?.label.toLowerCase() ?? "Rules"]}>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          onRetry={() => query.refetch()}
        >
          {phases.length > 0 && (
            <div className="space-y-3">
              <FilterChips
                options={phases.map((p) => ({
                  value: p.phase,
                  label: p.label,
                  count: p.rules.length > 0 ? p.rules.length : undefined,
                }))}
                value={phaseId}
                onChange={setPhaseId}
                className={INLINE_CHIPS}
              />

              {phase?.unavailable ? (
                <EmptyState
                  icon={<EyeOff />}
                  title={`${phase.label} could not be read`}
                  description={phase.unavailable}
                />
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
      </Frame>

      <AccessRulesCard accountId={accountId} zoneId={zoneId} crumbs={[...base, "IP access rules"]} />
    </div>
  );
}

/** Section title + description inside a frame body, action on the right. */
function SectionHead({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">{title}</p>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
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
    <div className="space-y-3">
      <SectionHead
        title={phase.label}
        description={phase.description}
        action={
          <Button size="xs" variant="outline" className="gap-1.5" onClick={addRule}>
            <Plus className="h-3 w-3" />
            Add rule
          </Button>
        }
      />
      <div className="space-y-2">
          {draft.length === 0 && (
            <EmptyState
              icon={<Shield />}
              title="No rules in this phase"
              description="Requests pass straight through to the next phase."
              className="py-10"
            />
          )}

          {draft.map((rule, index) => (
            <div
              key={rule.id ?? `new-${index}`}
              className={cn(
                "space-y-2 rounded-lg border bg-elev-2 p-3",
                blocksEverything(rule) ? "border-error/40" : "border-border",
                (rule.enabled ?? true) ? "" : "opacity-70",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-6 tabular-nums text-xs text-fg-subtle">{index + 1}</span>

                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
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
                    className="h-8 w-8 text-fg-subtle hover:text-error"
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

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
                <span>{ACTION_HELP[rule.action] ?? ""}</span>
                {rule.ratelimit && (
                  <Pill className="tabular-nums text-[11px]">
                    {String(rule.ratelimit.requests_per_period ?? "?")} req /{" "}
                    {String(rule.ratelimit.period ?? "?")}s per client
                  </Pill>
                )}
                {rule.actionParameters && !rule.ratelimit && (
                  <Pill className="text-[11px]">carries parameters — preserved on save</Pill>
                )}
              </div>

              {blocksEverything(rule) && (
                <Notice tone="error" icon={<AlertTriangle />}>
                  This expression matches every request. Saving it {rule.action}s all traffic to the
                  zone.
                </Notice>
              )}
            </div>
          ))}
      </div>

      {dirty && (
        <div className="surface-highlight sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-strong bg-card px-4 py-3">
          <span className="tabular-nums text-[13px] text-foreground">
            {diff.added.length + diff.removed.length + diff.changed.length} rule change
            {diff.added.length + diff.removed.length + diff.changed.length === 1 ? "" : "s"}
            {diff.reordered && " · reordered"}
            {newCatchAlls.length > 0 && (
              <span className="ml-2 text-error">· blocks all traffic</span>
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
        <DialogContent className="sm:max-w-lg">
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
              <DiffGroup title="Added" tone="text-ok" rules={diff.added} />
            )}
            {diff.removed.length > 0 && (
              <DiffGroup title="Removed" tone="text-error" rules={diff.removed} />
            )}
            {diff.changed.length > 0 && (
              <DiffGroup title="Changed" tone="text-warn" rules={diff.changed} />
            )}
            {diff.reordered && (
              <p className="text-muted-foreground">
                Rule order changed — Cloudflare evaluates them top to bottom.
              </p>
            )}
          </div>

          {newCatchAlls.length > 0 && (
            <label className="flex cursor-pointer items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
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
            <span className="min-w-0 truncate font-mono text-muted-foreground">{r.expression || "—"}</span>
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
    <div className="space-y-3">
      <SectionHead title={phase.label} description={phase.description} />
      <div className="space-y-2">
        {phase.rules.length === 0 && (
          <EmptyState
            icon={<Shield />}
            title="No managed rulesets are deployed on this zone"
            description="Deploy one in the Cloudflare dashboard; it can be tuned from here afterwards."
            className="py-10"
          />
        )}

        {phase.rules.map((rule) => (
          <div key={rule.id} className="rounded-lg border border-border bg-elev-2 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={patchM.isPending}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    const name = rule.managed?.rulesetName ?? rule.description ?? "Managed ruleset";
                    void (async () => {
                      const ok = enabled
                        ? await confirmAction({
                            title: `Deploy ${name} on this zone?`,
                            description: "Cloudflare starts evaluating this managed ruleset against traffic to the zone, with the override action shown here.",
                            confirmLabel: "Deploy",
                          })
                        : await confirmAction({
                            title: `Turn off ${name}?`,
                            description: "Cloudflare stops evaluating this managed ruleset, so the attacks it blocks or challenges reach your origin until it is deployed again.",
                            confirmLabel: "Turn off",
                            tone: "danger",
                            typed: name,
                          });
                      if (ok) apply(rule.id, { enabled });
                    })();
                  }}
                />
                {rule.enabled ? "Deployed" : "Off"}
              </label>

              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-foreground">
                  {rule.managed?.rulesetName ?? rule.description ?? "Managed ruleset"}
                </p>
                <p className="truncate tabular-nums text-[11px] text-fg-subtle">
                  {rule.managed?.rulesetId ?? rule.id}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-fg-subtle">Override action</span>
                <Select
                  value={rule.managed?.overrides?.action ?? "default"}
                  onValueChange={(v) => {
                    const next = v && v !== "default" ? v : undefined;
                    const prev = rule.managed?.overrides?.action;
                    if (next === prev) return;
                    const word = (a: string | undefined) => (a ? a.replace(/_/g, " ") : "Cloudflare's default");
                    const name = rule.managed?.rulesetName ?? rule.description ?? "Managed ruleset";
                    void (async () => {
                      const ok = await confirmAction({
                        title: `Change what ${name} does?`,
                        description: `Every rule in this ruleset will act as "${word(next)}" instead of "${word(prev)}" on matching traffic to this zone.`,
                        confirmLabel: "Change action",
                      });
                      if (!ok) return;
                      apply(rule.id, {
                        overrides: {
                          ...(rule.managed?.overrides ?? {}),
                          action: next,
                        },
                      });
                    })();
                  }}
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
              <p className="mt-2 text-[11px] text-fg-subtle">
                {rule.managed.overrides.rules.length} individual rule override
                {rule.managed.overrides.rules.length === 1 ? "" : "s"} set in Cloudflare — kept as-is.
              </p>
            )}
          </div>
        ))}

      </div>
      <p className="text-[11px] text-fg-subtle">
        These rulesets are maintained by Cloudflare. This screen turns them on or off and
        overrides what they do — it never rewrites their rules.
      </p>
    </div>
  );
}

// ─── IP access rules ─────────────────────────────────────────────────────────

const MODE_TONE: Record<string, Status> = {
  block: "error",
  challenge: "warn",
  js_challenge: "warn",
  managed_challenge: "warn",
  whitelist: "ok",
};

const TARGET_PLACEHOLDER: Record<CfAccessTarget, string> = {
  ip: "203.0.113.10",
  ip6: "2001:db8::1",
  ip_range: "203.0.113.0/24",
  asn: "AS13335",
  country: "MY",
};

function AccessRulesCard({
  accountId,
  zoneId,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  crumbs: ReactNode[];
}) {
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
    <Frame
      crumbs={crumbs}
      right={query.data ? <Meta parts={[`${items.length} rule${items.length === 1 ? "" : "s"}`]} /> : undefined}
    >
        <SectionHead
          title="IP access rules"
          description="Allow or block by address, range, ASN or country. Evaluated before the rules above."
        />
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Action</Label>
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
            <Label className="text-[11px] font-normal text-fg-subtle">Match</Label>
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
            <Label className="text-[11px] font-normal text-fg-subtle">Value</Label>
            <Input
              className="h-8 tabular-nums"
              placeholder={TARGET_PLACEHOLDER[target]}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>

          <div className="space-y-1 flex-1 min-w-[10rem]">
            <Label className="text-[11px] font-normal text-fg-subtle">Note</Label>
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
          <div className="-mx-1 divide-y divide-border">
            {items.map((rule) => (
              <div key={rule.id} className="flex min-h-9 flex-wrap items-center gap-3 px-1 py-1.5 text-xs">
                <StatusPill
                  status={MODE_TONE[rule.mode] ?? "neutral"}
                  className="w-[112px] justify-center"
                >
                  {rule.mode === "whitelist" ? "allow" : rule.mode.replace(/_/g, " ")}
                </StatusPill>
                <span className="tabular-nums text-foreground">{rule.value}</span>
                <span className="text-[11px] text-fg-subtle">{rule.target.replace(/_/g, " ")}</span>
                {rule.notes && <span className="text-muted-foreground">{rule.notes}</span>}
                {!rule.editable && <Pill className="text-[11px]">{rule.scope}-wide</Pill>}
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto h-8 w-8 text-fg-subtle hover:text-error"
                  disabled={!rule.editable || deleteM.isPending}
                  onClick={async () => {
                    const mode = rule.mode === "whitelist" ? "allow" : rule.mode.replace(/_/g, " ");
                    const ok = await confirmAction({
                      title: `Remove the ${mode} rule for ${rule.value}?`,
                      description: `Requests from this ${rule.target.replace(/_/g, " ")} stop getting "${mode}" on this zone and are handled by the zone's other rules.`,
                      confirmLabel: "Remove rule",
                      tone: "danger",
                    });
                    if (!ok) return;
                    deleteM.mutate(rule.id, {
                      onSuccess: () => toast.success("Access rule removed"),
                      onError: (err) =>
                        toast.error(isApiError(err) ? err.message : "Could not remove the rule"),
                    });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </QueryState>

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
          <Notice tone="warn" icon={<AlertTriangle />}>
            {mode} {target} {value}
          </Notice>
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
    </Frame>
  );
}

"use client";

// "New environment", step by step — for somebody who does not run DevOps.
//
// Five short questions, then a page of sentences to check, then ONE request
// (`POST /applications/:id/environments/setup`) that creates the environment,
// copies its settings, adds its web address and starts its first deploy. The
// server reports each step on its own, so the last screen is a checklist —
// a domain that could not be added says so without undoing the settings.
//
// Settings live per SLOT (dev · staging · production), not per environment row.
// So a new environment either gets a slot nobody uses (its own settings) or
// shares one with an existing environment — and then this wizard does not copy
// anything, because writing there would change the other environment too.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  FlaskConical,
  Globe,
  KeyRound,
  Loader2,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Notice } from "@/components/ops";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { attemptHref } from "@/components/apps/useOpenAttempt";
import { toast } from "@/components/api/toast";
import { BranchPatternInput } from "@/components/apps/BranchPicker";
import { DeployTargetPicker } from "@/components/apps/DeployTargetPicker";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import { useAppEnvSetupPreview, useDetectAppDomain, useSetupAppEnvironment } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type {
  AppEnvSlot,
  AppEnvironment,
  EnvSetupPreviewVar,
  EnvSetupResult,
  EnvSetupStepName,
  EnvSetupVar,
} from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const SLOTS: AppEnvSlot[] = ["dev", "staging", "production"];

type PresetId = "testing" | "staging" | "custom";

const PRESETS: { id: PresetId; title: string; name: string; slot: AppEnvSlot; blurb: string; icon: typeof Rocket }[] = [
  {
    id: "testing",
    title: "Testing",
    name: "Testing",
    slot: "dev",
    blurb: "A place to try changes before anyone else sees them.",
    icon: FlaskConical,
  },
  {
    id: "staging",
    title: "Staging",
    name: "Staging",
    slot: "staging",
    blurb: "A copy of the live app, to check a release before it goes out.",
    icon: ShieldCheck,
  },
  {
    id: "custom",
    title: "Something else",
    name: "",
    slot: "staging",
    blurb: "QA, UAT, Demo — give it your own name.",
    icon: Sparkles,
  },
];

const STEPS = ["Purpose", "Server", "Settings", "Web address", "Updates", "Check"] as const;

/** `Pre staging!` → `pre-staging` — the same slug the server uses for suggestions. */
const word = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const looksLikeHost = (v: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(v.trim());

/** What the user decided for one setting from the source environment. */
interface SettingChoice {
  include: boolean;
  /** a value typed for the new environment; undefined = keep the source's value */
  value?: string;
}

export function NewEnvironmentWizard({
  appId,
  projectId,
  environments,
  open,
  onOpenChange,
  onCreated,
}: {
  appId: string;
  /** the CI project — lets the branch field list the repository's branches */
  projectId: string | null | undefined;
  environments: AppEnvironment[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (environment: AppEnvironment) => void;
}) {
  const setup = useSetupAppEnvironment();
  const targetsQuery = useDeployTargets({ limit: 100 });

  const defaultSource =
    environments.find((e) => e.slot === "production") ?? environments[environments.length - 1] ?? null;

  const [step, setStep] = useState(0);
  const [preset, setPreset] = useState<PresetId | null>(null);
  const [name, setName] = useState("");
  const [shareWithId, setShareWithId] = useState<string>("");
  const [branch, setBranch] = useState("");
  const [targetId, setTargetId] = useState<string | null>(null);
  const [fromId, setFromId] = useState<string>("");
  const [choices, setChoices] = useState<Record<string, SettingChoice>>({});
  /** which source `choices` was built from — a refetch of the same one keeps what was typed */
  const [choicesFrom, setChoicesFrom] = useState("");
  const [domain, setDomain] = useState("");
  const [domainTouched, setDomainTouched] = useState(false);
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [deployNow, setDeployNow] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [result, setResult] = useState<EnvSetupResult | null>(null);
  // Kubernetes: its own namespace (the default — apps in one environment then
  // reach each other by the same short name everywhere) or the target's
  const [ownNamespace, setOwnNamespace] = useState(true);
  const [namespace, setNamespace] = useState("");
  const [namespaceTouched, setNamespaceTouched] = useState(false);

  // a reopened wizard starts from the top
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setPreset(null);
    setName("");
    setShareWithId("");
    setBranch("");
    setTargetId(defaultSource?.targetId ?? null);
    setFromId(defaultSource?.id ?? "");
    setChoices({});
    setChoicesFrom("");
    setDomain("");
    setDomainTouched(false);
    setAutoDeploy(true);
    setDeployNow(true);
    setRequiresApproval(false);
    setResult(null);
    setOwnNamespace(true);
    setNamespace("");
    setNamespaceTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = name.trim();
  const duplicate = environments.some((e) => e.name.trim().toLowerCase() === trimmed.toLowerCase());

  // ── which settings set the new environment gets ───────────────────────────
  const usedSlots = new Set(environments.map((e) => e.slot));
  const freeSlots = SLOTS.filter((s) => !usedSlots.has(s));
  const preferred = PRESETS.find((p) => p.id === preset)?.slot ?? "staging";
  const ownSlot: AppEnvSlot | null = !usedSlots.has(preferred) ? preferred : (freeSlots[0] ?? null);
  const shareWith = ownSlot ? null : (environments.find((e) => e.id === shareWithId) ?? null);
  const slot: AppEnvSlot | null = ownSlot ?? shareWith?.slot ?? null;
  const shared = !ownSlot;

  const source = environments.find((e) => e.id === fromId) ?? null;
  // the name is settled once step 1 is passed — before that, every keystroke would be a request
  const previewQuery = useAppEnvSetupPreview(appId, !shared ? fromId || undefined : undefined, trimmed, open && step >= 1);
  const preview = previewQuery.data;
  const vars = useMemo(() => (fromId && !shared ? (preview?.vars ?? []) : []), [preview, fromId, shared]);

  // a fresh source starts with every setting ticked and every suggestion filled in;
  // a refetch of the SAME source keeps what the user already typed
  const previewFrom = preview?.from?.environmentId ?? "";
  useEffect(() => {
    if (!preview) return;
    const sameSource = choicesFrom === previewFrom;
    setChoices((prev) => {
      const next: Record<string, SettingChoice> = {};
      for (const v of preview.vars) {
        next[v.key] = sameSource && prev[v.key] ? prev[v.key]! : { include: true, value: v.hint.suggestedValue ?? undefined };
      }
      return next;
    });
    setChoicesFrom(previewFrom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, previewFrom]);

  // the web address follows the name until somebody types in it
  useEffect(() => {
    if (!domainTouched && preview?.domain.suggestion) setDomain(preview.domain.suggestion);
  }, [preview?.domain.suggestion, domainTouched]);

  const effectiveBranch = branch.trim() || word(trimmed) || "staging";
  const target = (targetsQuery.data?.items ?? []).find((t) => t.id === targetId) ?? null;

  // ── namespace (Kubernetes only) ───────────────────────────────────────────
  const allTargets = targetsQuery.data?.items ?? [];
  const runsOn = target ?? allTargets.find((t) => t.isDefault) ?? (allTargets.length === 1 ? allTargets[0]! : null);
  const targetNamespace =
    typeof runsOn?.config.namespace === "string" && runsOn.config.namespace ? runsOn.config.namespace : "default";
  const asksNamespace = runsOn?.type === "kubernetes" && !shared && !!slot && slot !== "production";
  // join the namespace other apps' environments of this kind already use on this
  // target, else derive one — the same rule as the backend's `suggestedNamespace`
  const joinable = (preview?.namespaces ?? []).find((n) => n.slot === slot && n.targetId === (runsOn?.id ?? null)) ?? null;
  const suggestedNs = joinable?.namespace ?? (slot ? suggestNamespace(targetNamespace, slot) : "");
  useEffect(() => {
    if (!namespaceTouched) setNamespace(suggestedNs);
  }, [suggestedNs, namespaceTouched]);
  const namespaceValue = namespace.trim();
  const namespaceValid = NAMESPACE_RE.test(namespaceValue);
  const sendsNamespace = asksNamespace && ownNamespace && namespaceValue !== targetNamespace;
  const appsInNamespace =
    (preview?.namespaces ?? []).find((n) => n.namespace === namespaceValue && n.targetId === (runsOn?.id ?? null))?.apps ?? [];

  const domainValue = domain.trim();
  const detectQuery = useDetectAppDomain(appId, step === 3 && looksLikeHost(domainValue) ? domainValue.split("/")[0]! : "");

  const included = vars.filter((v) => choices[v.key]?.include);
  const typedFor = (v: EnvSetupPreviewVar) => {
    const c = choices[v.key];
    if (!c?.include || c.value === undefined || c.value === "") return null;
    if (!v.isSecret && c.value === v.value) return null;
    return c.value;
  };
  const changedCount = included.filter((v) => typedFor(v) !== null).length;
  const flaggedKept = included.filter((v) => v.hint.likelyPerEnvironment && typedFor(v) === null);

  // ── step gates ─────────────────────────────────────────────────────────────
  const canNext = [
    !!preset && trimmed.length > 0 && !duplicate && !!slot,
    !asksNamespace || !ownNamespace || namespaceValid,
    true,
    domainValue === "" || looksLikeHost(domainValue),
    true,
    true,
  ][step];

  const submit = () => {
    if (!slot) return;
    const overrides: EnvSetupVar[] = [];
    for (const v of included) {
      const typed = typedFor(v);
      if (typed !== null) overrides.push({ key: v.key, value: typed, isSecret: v.isSecret });
    }
    setup.mutate(
      {
        id: appId,
        body: {
          name: trimmed,
          slot,
          branchPattern: effectiveBranch,
          autoDeploy,
          targetId,
          namespace: sendsNamespace ? namespaceValue : null,
          requiresApproval,
          settings:
            !shared && source && vars.length > 0
              ? { fromEnvironmentId: source.id, keys: included.map((v) => v.key), overrides }
              : null,
          domain: domainValue || null,
          deploy: deployNow,
        },
      },
      {
        onSuccess: (res) => {
          setResult(res);
          onCreated?.(res.environment);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not create the environment"),
      },
    );
  };

  const pickPreset = (id: PresetId) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id)!;
    if (id !== "custom") setName(p.name);
    else if (PRESETS.some((x) => x.name === name)) setName("");
    setRequiresApproval(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{result ? `${result.environment.name} is set up` : "New environment"}</DialogTitle>
          <DialogDescription>
            {result
              ? "Here is what was done. Anything left over can be finished from the environment's tabs."
              : "A second copy of this app — for testing, checking a release, or showing a client."}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <ResultChecklist appId={appId} result={result} />
        ) : (
          <>
            <StepRail step={step} onJump={(i) => i < step && setStep(i)} />

            {step === 0 && (
              <div className="space-y-4">
                <Question title="What is this environment for?" />
                <div className="grid gap-2 sm:grid-cols-3">
                  {PRESETS.map((p) => {
                    const Icon = p.icon;
                    const exists = p.id !== "custom" && environments.some((e) => e.name.toLowerCase() === p.name.toLowerCase());
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={exists}
                        onClick={() => pickPreset(p.id)}
                        className={cn(
                          "rounded-lg border bg-card p-3 text-left transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50",
                          preset === p.id && "border-foreground/60 bg-elev-2",
                        )}
                      >
                        <Icon className="mb-2 size-4 text-muted-foreground" />
                        <div className="text-[13px] font-medium">{p.title}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {exists ? `You already have ${p.name}.` : p.blurb}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {preset && (
                  <div className="space-y-1.5">
                    <Label htmlFor="env-name" className="text-xs">
                      Name
                    </Label>
                    <Input
                      id="env-name"
                      value={name}
                      autoComplete="off"
                      autoFocus={preset === "custom"}
                      placeholder="UAT"
                      maxLength={80}
                      onChange={(e) => setName(e.target.value)}
                    />
                    {duplicate && <p className="text-[11px] text-error">An environment called {trimmed} already exists.</p>}
                  </div>
                )}

                {preset && shared && (
                  <Notice tone="warn">
                    <p>
                      This app already has three separate sets of settings, which is the most it can hold. {trimmed || "This environment"}{" "}
                      will use the same settings as one you already have — a change in one is a change in the other.
                    </p>
                    <Select value={shareWithId || null} onValueChange={(v) => setShareWithId(v ?? "")}>
                      <SelectTrigger className="mt-2 h-8 w-full max-w-xs bg-card text-[13px]">
                        <SelectValue placeholder="Share settings with…" />
                      </SelectTrigger>
                      <SelectContent>
                        {environments.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Notice>
                )}

                {preset && trimmed && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Which code goes into it?</Label>
                    <BranchPatternInput
                      projectId={projectId}
                      value={branch}
                      placeholder={effectiveBranch}
                      className="h-9 w-full font-mono text-xs"
                      onChange={setBranch}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {branch.trim()
                        ? `Code on the ${effectiveBranch} branch.`
                        : `Nothing picked — it will use a branch called "${effectiveBranch}", which may not exist yet.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="space-y-3">
                <Question
                  title={`Where should ${trimmed} run?`}
                  hint={
                    defaultSource?.targetId
                      ? `It starts on the same server as ${defaultSource.name}. Most teams keep it that way.`
                      : "Pick the server or platform it deploys to."
                  }
                />
                <DeployTargetPicker value={targetId} onChange={setTargetId} autoSelectDefault />
                {asksNamespace && (
                  <div className="space-y-2 rounded-lg border bg-card p-3">
                    <p className="text-[13px] font-medium text-foreground">Which namespace?</p>
                    <label className="flex cursor-pointer items-start gap-2 text-[13px]">
                      <input
                        type="radio"
                        className="mt-1"
                        checked={ownNamespace}
                        onChange={() => setOwnNamespace(true)}
                      />
                      <span className="min-w-0 flex-1 space-y-1.5">
                        <span className="block text-foreground">Its own namespace (recommended)</span>
                        <Input
                          value={namespace}
                          disabled={!ownNamespace}
                          onChange={(e) => {
                            setNamespace(e.target.value.toLowerCase());
                            setNamespaceTouched(true);
                          }}
                          className="h-8 max-w-xs font-mono text-xs"
                          aria-label="Namespace"
                        />
                        <span className="block text-[11px] text-muted-foreground">
                          {appsInNamespace.length > 0
                            ? `${appsInNamespace.join(", ")} already run${appsInNamespace.length === 1 ? "s" : ""} here. `
                            : "Created on the first deploy if it does not exist. "}
                          Apps in the same namespace reach each other by short name, so a setting like{" "}
                          <code className="font-mono">http://billing-api:3000</code> stays the same in every environment.
                        </span>
                        {ownNamespace && namespaceValue && !namespaceValid && (
                          <span className="block text-[11px] text-error">
                            Lowercase letters, digits and dashes only, starting and ending with a letter or digit.
                          </span>
                        )}
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 text-[13px]">
                      <input
                        type="radio"
                        className="mt-1"
                        checked={!ownNamespace}
                        onChange={() => setOwnNamespace(false)}
                      />
                      <span>
                        <span className="block text-foreground">
                          Same namespace as production (<code className="font-mono text-xs">{targetNamespace}</code>)
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          Runs beside production with <code className="font-mono">-{slot}</code> added to its name.
                        </span>
                      </span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3">
                <Question
                  title="Settings and secrets"
                  hint="Database addresses, API keys and the like. Copy them from an environment you already have, then change the ones that should be different."
                />
                {shared ? (
                  <Notice tone="info">
                    {trimmed} uses the same settings as {shareWith?.name}. Nothing to copy — edit them on the Environment tab.
                  </Notice>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="text-muted-foreground">Start from</span>
                      <Select value={fromId || "__empty"} onValueChange={(v) => setFromId(!v || v === "__empty" ? "" : v)}>
                        <SelectTrigger className="h-8 w-56 text-[13px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {environments.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {e.name}
                            </SelectItem>
                          ))}
                          <SelectItem value="__empty">Nothing — start empty</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {!fromId ? (
                      <p className="text-xs text-muted-foreground">
                        {trimmed} starts with no settings. Add them later on the Environment tab.
                      </p>
                    ) : previewQuery.isLoading ? (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" /> Reading {source?.name}&apos;s settings…
                      </div>
                    ) : vars.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{source?.name} has no settings to copy.</p>
                    ) : (
                      <SettingsTable
                        vars={vars}
                        choices={choices}
                        sourceName={source?.name ?? ""}
                        envName={trimmed}
                        onChange={(key, c) => setChoices((prev) => ({ ...prev, [key]: { ...prev[key]!, ...c } }))}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3">
                <Question
                  title={`What web address should ${trimmed} have?`}
                  hint={
                    preview?.domain.basedOn
                      ? `Suggested from ${preview.domain.basedOn}. Change it, or leave it empty to add one later.`
                      : "Optional — leave it empty to add one later under Domains."
                  }
                />
                <Input
                  value={domain}
                  placeholder={`${word(trimmed) || "staging"}.example.com`}
                  className="font-mono text-[13px]"
                  onChange={(e) => {
                    setDomain(e.target.value);
                    setDomainTouched(true);
                  }}
                />
                {domainValue && !looksLikeHost(domainValue) && (
                  <p className="text-[11px] text-error">That does not look like a web address — something like staging.shop.com.</p>
                )}
                {looksLikeHost(domainValue) && (
                  <p className="text-xs text-muted-foreground">
                    {detectQuery.isLoading
                      ? "Checking where this domain is managed…"
                      : detectQuery.data?.provider === "cloudflare"
                        ? `Its DNS is on Cloudflare (${detectQuery.data.accountName ?? "connected account"}) — the record will be published for you.`
                        : "After creating, you will get one DNS record to add at your domain provider. HTTPS is set up automatically once it points here."}
                  </p>
                )}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3">
                <Question title="How should it get updates?" />
                <Toggle
                  checked={autoDeploy}
                  onChange={setAutoDeploy}
                  title="Build and deploy automatically"
                  detail={`Every push to ${effectiveBranch} builds and goes live on ${trimmed}.`}
                />
                <Toggle
                  checked={requiresApproval}
                  onChange={setRequiresApproval}
                  title="Ask for approval before each deploy"
                  detail="Someone has to press Approve first. Good for anything customers use."
                />
                <Toggle
                  checked={deployNow}
                  onChange={setDeployNow}
                  title="Deploy it now"
                  detail={
                    requiresApproval
                      ? "It will wait for an approval first."
                      : `Start the first deploy of ${effectiveBranch} as soon as it is created.`
                  }
                />
              </div>
            )}

            {step === 5 && (
              <div className="space-y-3">
                <Question title="Check everything" hint="Press Change on anything that looks wrong." />
                <ul className="divide-y divide-border rounded-lg border bg-card">
                  <Sentence icon={<Sparkles />} onChange={() => setStep(0)}>
                    <b>{trimmed}</b> gets the code on <code className="font-mono text-xs">{effectiveBranch}</code>.
                  </Sentence>
                  <Sentence icon={<Server />} onChange={() => setStep(1)}>
                    It runs on <b>{target ? target.name : "the workspace's default server"}</b>
                    {asksNamespace && (
                      <>
                        , in namespace{" "}
                        <b className="font-mono text-xs">{sendsNamespace ? namespaceValue : targetNamespace}</b>
                        {sendsNamespace && appsInNamespace.length === 0 ? " (created on the first deploy)" : ""}
                      </>
                    )}
                    .
                  </Sentence>
                  <Sentence icon={<KeyRound />} onChange={() => setStep(2)}>
                    {shared ? (
                      <>
                        It shares its settings with <b>{shareWith?.name}</b>.
                      </>
                    ) : !fromId || vars.length === 0 ? (
                      <>It starts with no settings.</>
                    ) : (
                      <>
                        <b>{included.length}</b> of {vars.length} settings are copied from <b>{source?.name}</b>
                        {changedCount > 0 && (
                          <>
                            , <b>{changedCount}</b> with a value of its own
                          </>
                        )}
                        .
                      </>
                    )}
                  </Sentence>
                  <Sentence icon={<Globe />} onChange={() => setStep(3)}>
                    {domainValue ? (
                      <>
                        It opens at <b className="font-mono text-xs">{domainValue}</b>.
                      </>
                    ) : (
                      <>It has no web address yet.</>
                    )}
                  </Sentence>
                  <Sentence icon={<Rocket />} onChange={() => setStep(4)}>
                    {autoDeploy ? "Pushes deploy automatically" : "Deploys only when someone presses Deploy"}
                    {requiresApproval ? ", after an approval" : ""}
                    {deployNow ? ", and the first deploy starts now." : "."}
                  </Sentence>
                </ul>
                {flaggedKept.length > 0 && (
                  <Notice tone="warn">
                    {flaggedKept.length === 1 ? "One setting" : `${flaggedKept.length} settings`} that usually differ keep{" "}
                    {source?.name}&apos;s value: {flaggedKept.map((v) => v.key).join(", ")}.{" "}
                    {trimmed} would then use {source?.name}&apos;s database or services.
                  </Notice>
                )}
              </div>
            )}
          </>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              {step > 0 ? (
                <Button variant="outline" onClick={() => setStep(step - 1)}>
                  <ArrowLeft className="size-3.5" /> Back
                </Button>
              ) : (
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
              )}
              {step < STEPS.length - 1 ? (
                <Button disabled={!canNext} onClick={() => setStep(step + 1)}>
                  {step === 3 && !domainValue ? "Skip" : "Next"} <ArrowRight className="size-3.5" />
                </Button>
              ) : (
                <Button className="cta" disabled={setup.isPending || !slot} onClick={submit}>
                  {setup.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                  Create {trimmed}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── pieces ─────────────────────────────────────────────────────────────────

/** RFC 1123 label — what Kubernetes accepts as a namespace name. */
const NAMESPACE_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

/** Mirrors the backend's `suggestedNamespace` (applications/env-workload.ts). */
function suggestNamespace(targetNamespace: string, slot: string): string {
  const name = !targetNamespace || targetNamespace === "default" ? slot : `${targetNamespace}-${slot}`;
  return name.slice(0, 63).replace(/-+$/, "");
}

function StepRail({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onJump(i)}
            disabled={i >= step}
            className={cn(
              "rounded-md px-2 py-1",
              i === step ? "bg-elev-2 font-medium text-foreground" : i < step ? "text-foreground hover:bg-muted/40" : "text-muted-foreground",
            )}
          >
            <span className="tabular-nums">{i + 1}.</span> {label}
          </button>
          {i < STEPS.length - 1 && <span className="text-muted-foreground/50">›</span>}
        </li>
      ))}
    </ol>
  );
}

function Question({ title, hint }: { title: string; hint?: string }) {
  return (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  detail,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  detail: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 hover:border-border-strong">
      <input type="checkbox" className="mt-0.5 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

function Sentence({ icon, children, onChange }: { icon: React.ReactNode; children: React.ReactNode; onChange: () => void }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
      <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onChange}>
        Change
      </Button>
    </li>
  );
}

function SettingsTable({
  vars,
  choices,
  sourceName,
  envName,
  onChange,
}: {
  vars: EnvSetupPreviewVar[];
  choices: Record<string, SettingChoice>;
  sourceName: string;
  envName: string;
  onChange: (key: string, c: Partial<SettingChoice>) => void;
}) {
  const flagged = vars.filter((v) => v.hint.likelyPerEnvironment).length;
  return (
    <div className="space-y-2">
      {flagged > 0 && (
        <Notice tone="info">
          {flagged === 1 ? "One setting usually differs" : `${flagged} settings usually differ`} between environments — they are at the top.
          Type {envName}&apos;s value, or leave it empty to keep {sourceName}&apos;s.
        </Notice>
      )}
      <ul className="divide-y divide-border rounded-lg border bg-card">
        {vars.map((v) => {
          const c = choices[v.key] ?? { include: true };
          return (
            <li key={v.key} className={cn("space-y-1.5 px-3 py-2", !c.include && "opacity-60")}>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={c.include}
                  onChange={(e) => onChange(v.key, { include: e.target.checked })}
                />
                <span className="font-mono text-xs">{v.key}</span>
                {v.isSecret && <span className="text-[11px] text-muted-foreground">secret</span>}
                {v.hint.likelyPerEnvironment && <span className="text-[11px] text-warn">usually differs</span>}
              </label>
              {c.include && v.hint.likelyPerEnvironment && (
                <div className="space-y-1 pl-6">
                  <Input
                    value={c.value ?? ""}
                    type={v.isSecret ? "password" : "text"}
                    autoComplete="off"
                    placeholder={v.isSecret ? `Keep ${sourceName}'s secret` : (v.value ?? "")}
                    className="h-8 font-mono text-xs"
                    onChange={(e) => onChange(v.key, { value: e.target.value })}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {v.hint.reason}
                    {v.hint.suggestedValue && c.value === v.hint.suggestedValue ? " We filled in a guess — check it." : ""}
                  </p>
                </div>
              )}
              {c.include && !v.hint.likelyPerEnvironment && (
                <p className="pl-6 font-mono text-[11px] text-muted-foreground">
                  {v.isSecret ? "•••••••• (copied as is)" : v.value || '""'}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STEP_LABEL: Record<EnvSetupStepName, string> = {
  environment: "Environment",
  settings: "Settings",
  domain: "Web address",
  deploy: "First deploy",
};

function ResultChecklist({ appId, result }: { appId: string; result: EnvSetupResult }) {
  const fix: Partial<Record<EnvSetupStepName, { href: string; label: string }>> = {
    settings: { href: `/apps/${appId}/environment`, label: "Open settings" },
    domain: { href: `/apps/${appId}/domains`, label: "Open domains" },
    deploy: { href: attemptHref(appId, result.deploy) ?? `/apps/${appId}/deployments`, label: "Open deployments" },
  };
  return (
    <ul className="divide-y divide-border rounded-lg border bg-card">
      {result.steps.map((s) => {
        const Icon = s.status === "done" ? CheckCircle2 : s.status === "failed" ? XCircle : CircleDashed;
        const link = s.status === "failed" ? fix[s.step] : s.step === "deploy" && s.status === "done" ? fix.deploy : undefined;
        return (
          <li key={s.step} className="flex items-start gap-3 px-3 py-2.5">
            <Icon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                s.status === "done" ? "text-ok" : s.status === "failed" ? "text-error" : "text-muted-foreground",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">{STEP_LABEL[s.step]}</div>
              <div className="text-xs text-muted-foreground">{s.message}</div>
            </div>
            {link && (
              <Button variant="outline" size="sm" className="h-7 text-xs" render={<Link href={link.href} />}>
                {s.status === "done" ? "Watch it" : link.label}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

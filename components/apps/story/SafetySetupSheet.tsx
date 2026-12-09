"use client";

// Release readiness setup — "Set up" on the overview's Tests and Security gate rows.
//
// One sheet for both readers. A non-technical one reads the sentences, (for the scan)
// answers one question in words, and presses Apply; a technical one opens "Show the
// pipeline change" and sees the exact steps. Nothing is decided here: the plan comes
// from `GET /applications/:id/safety-setup/:check`, and Apply sends back the version it
// was previewed at so a pipeline edited in the meantime is refused, not overwritten.
//
// The lines on the overview only clear on a NEW release, so a successful apply ends on
// "Build and deploy now" — without that, people assume the setup did not work.

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, Loader2, Rocket } from "lucide-react";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useApplySafetySetup, useDeployApplication, useSafetySetupPlan } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api/errors";
import type { ConfidenceItem, SafetyCheck, ScanGate, ScanLevel } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";
import { cn } from "@/lib/utils";
import { LoadTestSetupSheet } from "./LoadTestSetupSheet";
import { SigningSetupSheet } from "./SigningSetupSheet";

const TITLE: Record<SafetyCheck, string> = {
  tests: "Keep test results with every release",
  scan: "Check every release for security problems",
};

// phase 3 — "only warn me" is where every app starts; the stricter levels are offered
// once the recent builds show they would not stop anything
const LEVELS: { value: ScanLevel; label: string; hint: string }[] = [
  { value: "warn", label: "Only warn me", hint: "Everything is reported; nothing ever stops a release. The place to start." },
  { value: "critical", label: "Block only critical problems", hint: "Lower findings are reported, never block." },
  { value: "high", label: "Block serious problems", hint: "High or critical findings stop the build before anything is published." },
];

/** the pipeline's gate, spelled as the sheet's level */
const GATE_LEVEL: Record<ScanGate, ScanLevel> = { none: "warn", critical: "critical", high: "high" };

/** The small action beside a readiness row; renders nothing when the row needs no setup. */
export function SafetySetupAction({ appId, item }: { appId: string; item: ConfidenceItem }) {
  const [open, setOpen] = useState(false);
  if (!item.setup) return null;
  const { check, gate, suggest } = item.setup;
  // a scan that only reports is a change still to make, not a release still to wait for
  const tighten = check === "scan" && (Boolean(suggest) || (gate === "none" && item.state !== "unknown"));
  const configured = item.setup.configured === true && !tighten;
  // what the button says depends on what is missing: a change, or only a new release / a first run
  const label = tighten
    ? suggest
      ? "Start blocking"
      : "Make stricter"
    : check === "load_test"
      ? configured
        ? "Run it"
        : "Set up"
      : configured
        ? check === "signature"
          ? "Deploy to sign"
          : "Deploy to apply"
        : "Set up";
  const initialLevel: ScanLevel = suggest?.level ?? (tighten ? "critical" : gate ? GATE_LEVEL[gate] : "warn");
  return (
    <>
      <Button size="xs" variant="outline" className="h-6 shrink-0 px-2 text-[11px]" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {check === "signature" ? (
        <SigningSetupSheet appId={appId} open={open} onOpenChange={setOpen} />
      ) : check === "load_test" ? (
        <LoadTestSetupSheet appId={appId} open={open} onOpenChange={setOpen} />
      ) : (
        <SafetySetupSheet
          appId={appId}
          check={check}
          configured={configured}
          initialLevel={initialLevel}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}

export function SafetySetupSheet({
  appId,
  check,
  configured,
  initialLevel = "warn",
  open,
  onOpenChange,
}: {
  appId: string;
  check: SafetyCheck;
  configured: boolean;
  /** scan only — which strictness is selected when the sheet opens */
  initialLevel?: ScanLevel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {/* mounted per opening, so a re-open re-reads the pipeline */}
        {open && (
          <Body appId={appId} check={check} configured={configured} initialLevel={initialLevel} onClose={() => onOpenChange(false)} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Body({
  appId,
  check,
  configured,
  initialLevel,
  onClose,
}: {
  appId: string;
  check: SafetyCheck;
  configured: boolean;
  initialLevel: ScanLevel;
  onClose: () => void;
}) {
  const [level, setLevel] = useState<ScanLevel>(initialLevel);
  const [showYaml, setShowYaml] = useState(false);
  const [applied, setApplied] = useState(configured);
  const plan = useSafetySetupPlan(appId, check, check === "scan" ? level : undefined, !applied);
  const apply = useApplySafetySetup(appId);
  const p = plan.data;

  const onApply = () => {
    if (!p) return;
    apply.mutate(
      { check, hash: p.hash, ...(check === "scan" ? { level } : {}) },
      {
        onSuccess: (r) => {
          if (r.applied) {
            setApplied(true);
            toast.success("Saved to the pipeline");
          } else {
            toast.info(r.plan.sentences[0] ?? "Nothing to change");
          }
        },
        onError: (err) => {
          if (isApiError(err) && err.code === "pipeline_changed") {
            toast.error("The pipeline changed since this was shown — here is the updated change.");
            void plan.refetch();
          } else {
            toast.error(isApiError(err) ? err.message : "Could not save the change");
          }
        },
      },
    );
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle>{TITLE[check]}</SheetTitle>
        <SheetDescription>
          {check === "tests"
            ? "Each release will show how many tests passed, so you know what you are shipping."
            : "Each release will be checked for known vulnerabilities, risky libraries and leaked passwords."}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4 px-4">
        {applied ? (
          <Applied appId={appId} check={check} onClose={onClose} />
        ) : plan.isLoading ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Reading your pipeline…
          </p>
        ) : plan.isError ? (
          <Notice tone="error">{isApiError(plan.error) ? plan.error.message : "Could not read the pipeline."}</Notice>
        ) : p ? (
          <>
            {check === "scan" && p.readiness?.sentence && (
              <Notice tone={p.readiness.suggest ? "ok" : "info"}>{p.readiness.sentence}</Notice>
            )}
            {check === "scan" && p.status !== "no_repository" && (
              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 text-xs font-medium text-foreground">What should happen when a problem is found?</legend>
                {LEVELS.map((l) => (
                  <label
                    key={l.value}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-xs transition-colors",
                      level === l.value ? "border-border-strong bg-elev-2" : "border-border hover:bg-muted/40",
                    )}
                  >
                    <input
                      type="radio"
                      name="scan-level"
                      className="mt-0.5"
                      checked={level === l.value}
                      onChange={() => setLevel(l.value)}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        {l.label}
                        {p.readiness?.current && GATE_LEVEL[p.readiness.current] === l.value && (
                          <span className="font-normal text-muted-foreground">· now</span>
                        )}
                        {p.readiness?.suggest === l.value && <span className="font-normal text-ok">· suggested</span>}
                      </span>
                      <span className="block text-muted-foreground">{l.hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-foreground">
                {p.status === "ready" ? "What will change" : p.status === "repository_file" ? "What to change" : "What we found"}
              </div>
              <ul className="space-y-1.5">
                {p.sentences.map((s, i) => (
                  <li key={i} className="flex items-start gap-2 text-[13px] leading-relaxed text-foreground">
                    <Check className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>

            {p.repoChange && (
              <Notice tone="warn">
                <span className="space-y-1.5">
                  <span className="block">{p.repoChange.summary}</span>
                  {p.repoChange.command && <CopyLine text={p.repoChange.command} />}
                </span>
              </Notice>
            )}
            {p.notes.map((n, i) => (
              <Notice key={i} tone="info">
                {n}
              </Notice>
            ))}

            {p.snippet && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowYaml((v) => !v)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ChevronDown className={cn("size-3.5 transition-transform", !showYaml && "-rotate-90")} />
                  {p.status === "repository_file" ? "Steps to paste" : "Show the pipeline change"}
                </button>
                {(showYaml || p.status === "repository_file") && (
                  <div className="relative mt-2">
                    <pre className="max-h-80 overflow-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] leading-relaxed">
                      {p.snippet}
                    </pre>
                    <CopyButton text={p.snippet} className="absolute right-2 top-2" />
                    {p.status === "ready" && (
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        These steps are added to the stored pipeline — see the whole file on{" "}
                        <Link href={`/apps/${appId}/pipeline?mode=yaml`} className="underline hover:text-foreground">
                          Pipeline → YAML
                        </Link>{" "}
                        after applying.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>

      {!applied && p && (
        <SheetFooter className="flex-row justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {p.status === "ready" ? "Cancel" : "Close"}
          </Button>
          {p.status === "ready" && (
            <Button className="cta" onClick={onApply} disabled={apply.isPending || plan.isFetching}>
              {apply.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Apply to pipeline
            </Button>
          )}
        </SheetFooter>
      )}
    </>
  );
}

/** After saving: the row only clears on a new release, so offer one. */
function Applied({ appId, check, onClose }: { appId: string; check: SafetyCheck; onClose: () => void }) {
  const scope = useAppScope(appId);
  const deploy = useDeployApplication();
  const onDeploy = () =>
    deploy.mutate(
      { id: appId, body: scope.environmentId ? { environmentId: scope.environmentId } : {} },
      {
        onSuccess: (r) => {
          if ("phase" in r && r.phase === "awaiting_approval") toast.info("Sent for approval — approve it on the overview to release");
          else toast.success("Build started");
          onClose();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not start the deploy"),
      },
    );
  return (
    <div className="space-y-3">
      <Notice tone="ok">
        The pipeline is set up. {check === "tests" ? "Test results" : "Scan results"} appear on the next release that is built and
        deployed.
      </Notice>
      <div className="flex flex-wrap gap-2">
        <Button className="cta" onClick={onDeploy} disabled={deploy.isPending}>
          {deploy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
          Build and deploy now
        </Button>
        <Button variant="outline" onClick={onClose}>
          Later
        </Button>
      </div>
    </div>
  );
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      className={cn("size-6", className)}
      aria-label="Copy"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

function CopyLine({ text }: { text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <code className="rounded bg-elev-2 px-1.5 py-0.5 font-mono text-[11px] text-foreground">{text}</code>
      <CopyButton text={text} />
    </span>
  );
}

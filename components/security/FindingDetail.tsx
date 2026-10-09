"use client";

// BURPSUITE Phase 3 — one finding, in the order a reader needs it: how bad,
// where, what was seen, what it means, how to fix it — then the decision.
import Link from "next/link";
import { ExternalLink, LifeBuoy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Meta, Notice, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useOpenSecurityFindingCase, useSecurityFinding, useSecurityRole, useSecurityTarget, useUpdateSecurityFinding } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityConfidence, SecurityFindingStatus, SecuritySeverity, UpdateSecurityFindingInput } from "@/lib/api/endpoints/security";
import { AiAnalysis } from "./AiAnalysis";
import { FindingValidation } from "./FindingValidation";
import {
  CONFIDENCE_HINT,
  EndpointLabel,
  FINDING_STATUSES,
  FINDING_STATUS_HINT,
  FINDING_STATUS_LABEL,
  Field,
  FindingStatusPill,
  SEVERITIES,
  SeverityPill,
  categoryLabel,
  when,
} from "./shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

const CONFIDENCES: SecurityConfidence[] = ["high", "medium", "low"];

/** `source` and `expected` are shown in their own places; the rest is what was observed. */
function observed(evidence: Record<string, unknown>): Record<string, unknown> {
  const { kind: _kind, source: _source, expected: _expected, exchangeId: _exchangeId, ...rest } = evidence;
  return rest;
}

export function FindingDetail({ id }: { id: string }) {
  const { canWrite } = useSecurityRole();
  const { data: finding, isLoading, error } = useSecurityFinding(id);
  const target = useSecurityTarget(finding?.targetId);
  const update = useUpdateSecurityFinding();
  const openCase = useOpenSecurityFindingCase();

  if (isLoading) return <p className="p-4 text-xs text-fg-subtle">Loading…</p>;
  if (error || !finding) return <p className="p-4 text-xs text-error">{message(error, "Could not load the finding")}</p>;

  const patch = (body: UpdateSecurityFindingInput) =>
    update.mutate({ id: finding.id, body }, { onError: (err) => toast.error(message(err, "Could not update the finding")) });

  const raise = () =>
    openCase.mutate(finding.id, {
      onSuccess: (result) => toast.success(result.created ? `${result.case.key} opened` : `Already tracked in ${result.case.key}`),
      onError: (err) => toast.error(message(err, "Could not open a case")),
    });

  // a specification finding names its source as an object; one filed from traffic as "har" / "repeater"
  const rawSource = finding.evidence.source;
  const source = rawSource && typeof rawSource === "object" ? (rawSource as { apiId?: string; version?: string }) : null;
  const exchangeId = typeof finding.evidence.exchangeId === "string" ? finding.evidence.exchangeId : null;
  const expected = typeof finding.evidence.expected === "string" ? finding.evidence.expected : null;
  const seen = observed(finding.evidence);
  const guidance = finding.guidance;

  return (
    <div className="space-y-4 text-[13px]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <SeverityPill severity={finding.severity} />
          <FindingStatusPill status={finding.status} />
          <span className="text-xs text-fg-subtle">{categoryLabel(finding.category)}</span>
        </div>
        <h2 className="mt-2 text-base font-semibold leading-snug text-foreground">{finding.title}</h2>
        <Meta className="mt-1 block" parts={[`first seen ${when(finding.firstSeenAt)}`, `last seen ${when(finding.lastSeenAt)}`]} />
        {finding.regressions > 0 && (
          <Notice tone="warn" className="mt-2">
            Came back after being marked fixed {finding.regressions === 1 ? "once" : `${finding.regressions} times`} — last on {when(finding.lastRegressedAt)}.
          </Notice>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Affected">
          <EndpointLabel method={finding.method} path={finding.path} />
        </Field>
        <Field label="Target">
          <Link href={`/security/targets/${finding.targetId}`} className="hover:underline">
            {target.data?.name ?? "Open target"}
          </Link>
        </Field>
        <Field label="Confidence">
          {finding.confidence} <span className="text-xs text-fg-subtle">— {CONFIDENCE_HINT[finding.confidence]}</span>
        </Field>
        <Field label="OWASP">
          {guidance ? (
            <a href={guidance.owasp.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
              {guidance.owasp.id} {guidance.owasp.name}
              <ExternalLink className="size-3 shrink-0 text-fg-subtle" />
            </a>
          ) : (
            (finding.owasp ?? "—")
          )}
        </Field>
      </div>

      <Panel title="Evidence" meta={source?.version ? `specification ${source.version}` : undefined}>
        {expected && <p className="text-xs text-muted-foreground">{expected}</p>}
        {Object.keys(seen).length > 0 && (
          <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {JSON.stringify(seen, null, 2)}
          </pre>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {source?.apiId && (
            <Link href={`/api-catalog/${source.apiId}`} className="text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Open the API in the catalog
            </Link>
          )}
          {finding.runId && (
            <Link href={`/security/runs/${finding.runId}`} className="text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Run that last saw it
            </Link>
          )}
          {exchangeId && (
            <Link
              href={`/security/traffic?target=${finding.targetId}&exchange=${exchangeId}`}
              className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Open the request in the repeater
            </Link>
          )}
        </div>
      </Panel>

      <Panel title="Impact">
        <p className="text-xs text-muted-foreground">{finding.impact}</p>
        {guidance && <p className="mt-2 text-xs text-muted-foreground">{guidance.impact}</p>}
      </Panel>

      <Panel title="Recommendation">
        <p className="text-xs text-foreground">{finding.recommendation || guidance?.summary}</p>
        {guidance && (
          <>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              {guidance.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="mt-3 text-[11px] text-fg-subtle">How to tell it is fixed</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{guidance.verify}</p>
            {guidance.references.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-xs">
                {guidance.references.map((ref) => (
                  <li key={ref.url}>
                    <a href={ref.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline">
                      {ref.title}
                      <ExternalLink className="size-3 shrink-0 text-fg-subtle" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>

      <FindingValidation finding={finding} target={target.data} />

      <AiAnalysis finding={finding} />

      {finding.replay && (
        <Panel title="Replay hint">
          <p className="break-all font-mono text-xs text-foreground">
            {finding.replay.method && <span className="text-fg-subtle">{finding.replay.method} </span>}
            {finding.replay.url}
          </p>
          <p className="mt-1 text-xs text-fg-subtle">{finding.replay.note}</p>
        </Panel>
      )}

      <Panel title="Decision">
        {canWrite ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <p className="text-[11px] text-fg-subtle">Status</p>
              <Select value={finding.status} onValueChange={(v) => v && v !== finding.status && patch({ status: v as SecurityFindingStatus })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: string) => FINDING_STATUS_LABEL[v as SecurityFindingStatus] ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {FINDING_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {FINDING_STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] text-fg-subtle">Severity</p>
              <Select value={finding.severity} onValueChange={(v) => v && v !== finding.severity && patch({ severity: v as SecuritySeverity })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] text-fg-subtle">Confidence</p>
              <Select value={finding.confidence} onValueChange={(v) => v && v !== finding.confidence && patch({ confidence: v as SecurityConfidence })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONFIDENCES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Only an editor can triage a finding.</p>
        )}
        <p className="mt-2 text-xs text-fg-subtle">{FINDING_STATUS_HINT[finding.status]}. A decision made here survives later runs.</p>

        <div className="mt-3 border-t border-border pt-3">
          {finding.caseId ? (
            <Link href={`/support/cases/${finding.caseId}`} className="inline-flex items-center gap-1.5 text-xs text-foreground hover:underline">
              <LifeBuoy className="size-3.5 text-fg-subtle" />
              Open the support case tracking this
            </Link>
          ) : canWrite ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={raise} disabled={openCase.isPending}>
                {openCase.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <LifeBuoy className="mr-1.5 size-3.5" />}
                Open a support case
              </Button>
              <span className="text-xs text-fg-subtle">
                Creates a security case with the fix steps{finding.status === "open" ? ", and marks this finding accepted" : ""}.
              </span>
            </div>
          ) : null}
        </div>
      </Panel>

      {finding.status === "fixed" && <Notice tone="info">Marked fixed. Run the target again to confirm — a run that still sees it reopens it.</Notice>}
    </div>
  );
}

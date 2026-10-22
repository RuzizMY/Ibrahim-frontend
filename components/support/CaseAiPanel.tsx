"use client";

// PLAN_10 Phase 4 — the case AI panel. Every button is an analysis; nothing
// here changes the case by itself. Applying a triage is the ordinary case
// PATCH, linking a related case is the ordinary case-link POST, publishing a
// knowledge draft is the ordinary assistant context-document POST — so the
// human act, the authorization and the timeline are the same as doing it by hand.
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  GitMerge,
  Link2,
  ListChecks,
  MessageSquareText,
  Search,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, Pill, StatusPill, type Status } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type {
  CaseInvestigation,
  SupportCase,
  CaseAiMetadata,
} from "@/lib/api/endpoints/support";
import type { AssistantCitation } from "@/lib/api/endpoints/assistant";
import {
  useAddSupportCaseLink,
  useCaseAiSummary,
  useCaseCorrelate,
  useCaseInvestigate,
  useCaseProposeKnowledge,
  useCaseTriage,
  useUpdateSupportCase,
} from "@/hooks/api/useSupport";
import {
  useAddAssistantDocument,
  useAssistantActionRequests,
  useScopedAssistantSessions,
} from "@/hooks/api/useAssistant";
import { ActionRequestCard } from "@/components/assistant/AssistantActionRequests";
import { AssistantCitationList } from "@/components/assistant/AssistantCitationList";
import { useAssistantDrawer } from "@/components/assistant/ExplainWithAssistant";
import { PriorityBadge, SeverityBadge, timeAgo } from "./shared";

const aiError = (err: unknown, fallback: string) => {
  if (isApiError(err) && (err.code === "assistant_disabled" || err.code === "no_assistant_model")) {
    toast.error(`${err.message} — configure it on /assistant`);
  } else {
    toast.error(isApiError(err) ? err.message : fallback);
  }
};

/** One block of an AI answer — a chip names what kind of claim it is (fact · inference · recommendation). */
function LabeledList({ label, tone, items }: { label: string; tone: Status; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <StatusPill status={tone}>{label}</StatusPill>
      <ul className="space-y-1">
        {items.map((item, index) => (
          <li key={index} className="text-xs text-muted-foreground">
            · {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CaseAiPanel({ caseRow }: { caseRow: SupportCase }) {
  const ai = ((caseRow.metadata as { ai?: CaseAiMetadata }).ai ?? {}) as CaseAiMetadata;
  const resolved = caseRow.status === "resolved" || caseRow.status === "closed";

  const triage = useCaseTriage();
  const summary = useCaseAiSummary();
  const correlate = useCaseCorrelate();
  const investigate = useCaseInvestigate();
  const proposeKnowledge = useCaseProposeKnowledge();
  const updateCase = useUpdateSupportCase();
  const addLink = useAddSupportCaseLink();
  const addDocument = useAddAssistantDocument();
  const openDrawer = useAssistantDrawer();

  // the investigation answer is shown from the turn that just ran; the stored
  // metadata only points at the session, where the full thread lives
  const [investigation, setInvestigation] = useState<CaseInvestigation | null>(null);
  const [savedKnowledge, setSavedKnowledge] = useState(false);
  // PLAN_10 Phase 7 — a knowledge article is internal unless someone deliberately
  // publishes it to the customer portal. The draft is written for the engineer, so
  // internal is the right default and the choice is made once, at publish time.
  const [portalVisible, setPortalVisible] = useState(false);

  // pending writes the scoped conversation proposed — approve/reject inline
  const scopedSessions = useScopedAssistantSessions({ kind: "support_case", id: caseRow.id });
  const sessionId = scopedSessions.data?.items[0]?.id ?? null;
  const pending = useAssistantActionRequests({
    sessionId: sessionId ?? undefined,
    status: "pending",
    limit: 10,
  });

  const run = <T,>(mutation: { mutateAsync: (id: string) => Promise<T> }, onDone?: (result: T) => void) =>
    mutation
      .mutateAsync(caseRow.id)
      .then((result) => onDone?.(result))
      .catch((err) => aiError(err, "AI request failed"));

  const applyTriage = () => {
    if (!ai.triage) return;
    void updateCase
      .mutateAsync({
        id: caseRow.id,
        body: { type: ai.triage.type, priority: ai.triage.priority, severity: ai.triage.severity },
      })
      .then(() => toast.success("Triage applied"))
      .catch((err) => toast.error(isApiError(err) ? err.message : "Update failed"));
  };

  const linkRelated = (targetId: string, relation: "duplicate" | "related") =>
    void addLink
      .mutateAsync({
        id: caseRow.id,
        body: { kind: relation === "duplicate" ? "duplicate_of" : "related", targetType: "case", targetId },
      })
      .then(() => toast.success("Case linked"))
      .catch((err) => toast.error(isApiError(err) ? err.message : "Link failed"));

  const publishKnowledge = () => {
    const draft = ai.knowledgeDraft;
    if (!draft) return;
    const content = [
      `# ${draft.title}`,
      ``,
      `_From resolved case ${draft.caseKey}_`,
      ``,
      `## Problem`,
      draft.problem,
      draft.rootCause ? `\n## Root cause\n${draft.rootCause}` : "",
      `\n## Resolution`,
      draft.resolution,
      draft.prevention ? `\n## Prevention\n${draft.prevention}` : "",
      draft.tags.length ? `\nTags: ${draft.tags.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    void addDocument
      .mutateAsync({
        title: draft.title,
        content,
        source: "incident",
        visibility: portalVisible ? "portal" : "internal",
      })
      .then(() => {
        setSavedKnowledge(true);
        toast.success(
          portalVisible
            ? "Published to the knowledge base and the customer portal"
            : "Published to the assistant knowledge base",
        );
      })
      .catch((err) => toast.error(isApiError(err) ? err.message : "Publish failed"));
  };

  const triageDiffers =
    ai.triage &&
    (ai.triage.type !== caseRow.type ||
      ai.triage.priority !== caseRow.priority ||
      ai.triage.severity !== caseRow.severity);

  return (
    <Panel title="AI analysis" icon={<Sparkles />} meta="suggestions only">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={triage.isPending} onClick={() => void run(triage)}>
            <ListChecks className="size-3.5" />
            {triage.isPending ? "Triaging…" : "Triage"}
          </Button>
          <Button size="sm" variant="outline" disabled={summary.isPending} onClick={() => void run(summary)}>
            <MessageSquareText className="size-3.5" />
            {summary.isPending ? "Summarizing…" : "Summarize"}
          </Button>
          <Button size="sm" variant="outline" disabled={correlate.isPending} onClick={() => void run(correlate)}>
            <Search className="size-3.5" />
            {correlate.isPending ? "Searching…" : "Find related"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={investigate.isPending}
            onClick={() => void run(investigate, setInvestigation)}
          >
            <Stethoscope className="size-3.5" />
            {investigate.isPending ? "Investigating…" : "Investigate"}
          </Button>
          {resolved && (
            <Button
              size="sm"
              variant="outline"
              disabled={proposeKnowledge.isPending}
              onClick={() => void run(proposeKnowledge, () => setSavedKnowledge(false))}
            >
              <BookOpen className="size-3.5" />
              {proposeKnowledge.isPending ? "Drafting…" : "Propose article"}
            </Button>
          )}
        </div>

        {/* pending AI-proposed changes — approve or reject right here */}
        {(pending.data?.items.length ?? 0) > 0 && (
          <div className="space-y-2">
            {(pending.data?.items ?? []).map((request) => (
              <ActionRequestCard key={request.id} request={request} compact />
            ))}
          </div>
        )}

        {ai.triage && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Triage</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {Math.round(ai.triage.confidence * 100)}% · {timeAgo(ai.triage.at)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill className="h-5 px-2 py-0 text-[11px]">{ai.triage.type}</Pill>
              <PriorityBadge priority={ai.triage.priority} />
              <SeverityBadge severity={ai.triage.severity} />
              {ai.triage.suspectedComponent && (
                <span className="text-xs text-muted-foreground">
                  <span className="text-fg-subtle">→</span> {ai.triage.suspectedComponent}
                </span>
              )}
            </div>
            <LabeledList label="reasons" tone="neutral" items={ai.triage.reasons} />
            {triageDiffers && (
              <Button size="sm" onClick={applyTriage} disabled={updateCase.isPending}>
                <ArrowRight className="size-3.5" />
                Apply classification
              </Button>
            )}
          </div>
        )}

        {ai.summary && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Summary</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">{timeAgo(ai.summary.at)}</span>
            </div>
            <p className="text-xs text-foreground">{ai.summary.summary}</p>
            <LabeledList label="fact" tone="ok" items={ai.summary.facts} />
            <LabeledList label="inference" tone="neutral" items={ai.summary.inferences} />
            <LabeledList label="recommendation" tone="info" items={ai.summary.recommendations} />
          </div>
        )}

        {ai.correlation && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Related cases</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {ai.correlation.candidates} screened · {timeAgo(ai.correlation.at)}
              </span>
            </div>
            {ai.correlation.related.length === 0 ? (
              <p className="text-xs text-muted-foreground">No related cases found.</p>
            ) : (
              ai.correlation.related.map((entry) => (
                <div key={entry.caseId} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/support/cases/${entry.caseId}`}
                      className="text-xs text-foreground transition-colors hover:text-primary"
                    >
                      <span className="tabular-nums text-fg-subtle">{entry.key}</span> · {entry.title}
                    </Link>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums text-[11px] text-fg-subtle">
                      <StatusPill status={entry.relation === "duplicate" ? "warn" : "info"}>{entry.relation}</StatusPill>
                      {Math.round(entry.confidence * 100)}%{entry.reasons[0] ? ` · ${entry.reasons[0]}` : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0"
                    title={entry.relation === "duplicate" ? "Link as duplicate" : "Link as related"}
                    onClick={() => linkRelated(entry.caseId, entry.relation)}
                  >
                    {entry.relation === "duplicate" ? (
                      <GitMerge className="size-3.5" />
                    ) : (
                      <Link2 className="size-3.5" />
                    )}
                  </Button>
                </div>
              ))
            )}
          </div>
        )}

        {(investigation || ai.investigation) && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Investigation</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {investigation
                  ? `${investigation.toolCalls.length} reads · ${(investigation.latencyMs / 1000).toFixed(1)}s`
                  : `last ran ${timeAgo(ai.investigation!.at)}`}
              </span>
            </div>
            {investigation && (
              <>
                <p className="whitespace-pre-wrap text-xs text-muted-foreground">{investigation.answer}</p>
                <AssistantCitationList citations={investigation.citations as AssistantCitation[]} />
              </>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                openDrawer(
                  { kind: "support_case", id: caseRow.id, label: `${caseRow.key} — ${caseRow.title}` },
                  { title: "Case assistant" },
                )
              }
            >
              Continue in assistant
            </Button>
          </div>
        )}

        {ai.knowledgeDraft && resolved && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">Knowledge draft</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">{timeAgo(ai.knowledgeDraft.at)}</span>
            </div>
            <p className="text-xs font-medium text-foreground">{ai.knowledgeDraft.title}</p>
            <p className="text-xs text-muted-foreground">{ai.knowledgeDraft.problem}</p>
            {ai.knowledgeDraft.rootCause && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Root cause:</span> {ai.knowledgeDraft.rootCause}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Resolution:</span> {ai.knowledgeDraft.resolution}
            </p>
            {ai.knowledgeDraft.prevention && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Prevention:</span> {ai.knowledgeDraft.prevention}
              </p>
            )}
            {savedKnowledge ? (
              <StatusPill status="ok">published{portalVisible ? " · visible to customers" : ""}</StatusPill>
            ) : (
              <div className="space-y-2">
                <label className="flex items-start gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 shrink-0 accent-primary"
                    checked={portalVisible}
                    onChange={(e) => setPortalVisible(e.target.checked)}
                  />
                  <span>
                    Also publish to the customer portal. The draft is written for engineers — read it
                    for customer names and internal detail first.
                  </span>
                </label>
                <Button size="sm" onClick={publishKnowledge} disabled={addDocument.isPending}>
                  <BookOpen className="size-3.5" />
                  {addDocument.isPending ? "Publishing…" : "Publish to knowledge base"}
                </Button>
              </div>
            )}
          </div>
        )}

        {!ai.triage && !ai.summary && !ai.correlation && !investigation && !ai.investigation && (
          <p className="text-[11px] text-fg-subtle">
            Runs on the workspace assistant model. Analyses are suggestions — nothing changes until you apply it.
          </p>
        )}
      </div>
    </Panel>
  );
}

"use client";

// BURPSUITE Phase 5 — the AI analyst's commentary on one finding. Always shown
// apart from the finding's own facts and labelled with the model that wrote it:
// it explains and suggests, and decides nothing.
import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Meta, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useExplainSecurityFinding, useSecurityRole, useSuggestSecurityFix } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityAiStamp, SecurityFinding } from "@/lib/api/endpoints/security";
import { when } from "./shared";

/** One sentence for the three ways the assistant can be unavailable, instead of a raw error code. */
export const aiError = (err: unknown, fallback: string): string => {
  if (!isApiError(err)) return fallback;
  if (err.code === "assistant_disabled") return "The assistant is turned off for this workspace.";
  if (err.code === "ai_output_invalid") return "The model did not give a usable answer. Try again, or choose a stronger assistant model.";
  return err.message;
};

/** "AI · model · when" — on everything a model wrote. */
export function AiStamp({ stamp }: { stamp: SecurityAiStamp }) {
  return <Meta parts={["AI-generated", stamp.modelName, when(stamp.generatedAt)]} />;
}

function Block({ label, children }: { label: string; children: string }) {
  if (!children) return null;
  return (
    <div>
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export function AiAnalysis({ finding }: { finding: SecurityFinding }) {
  const { canWrite } = useSecurityRole();
  const explain = useExplainSecurityFinding();
  const fix = useSuggestSecurityFix();
  const [stack, setStack] = useState(finding.ai.remediation?.stack ?? "");
  const { explanation, remediation, priority } = finding.ai;

  const onExplain = () => explain.mutate(finding.id, { onError: (err) => toast.error(aiError(err, "Could not explain the finding")) });
  const onFix = () => fix.mutate({ id: finding.id, stack: stack.trim() || undefined }, { onError: (err) => toast.error(aiError(err, "Could not suggest a fix")) });

  if (!canWrite && !explanation && !remediation && !priority) return null;

  return (
    <Panel title="AI analyst" icon={<Sparkles />} meta="commentary — it changes nothing">
      <div className="space-y-4">
        {priority && (
          <div>
            <p className="text-xs text-foreground">
              Ranked <span className="tabular-nums font-medium">#{priority.rank}</span> of <span className="tabular-nums">{priority.of}</span> to deal with first
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{priority.reason}</p>
            <AiStamp stamp={priority} />
          </div>
        )}

        <div className="space-y-2">
          {explanation ? (
            <>
              <p className="text-xs text-foreground">{explanation.summary}</p>
              <Block label="Why it matters here">{explanation.whyItMatters}</Block>
              <Block label="Likely cause">{explanation.likelyCause}</Block>
              <Block label="How to verify the fix">{explanation.howToVerify}</Block>
              {explanation.falsePositiveSignals.length > 0 && (
                <div>
                  <p className="text-[11px] text-fg-subtle">It may not be a real issue if</p>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                    {explanation.falsePositiveSignals.map((signal) => (
                      <li key={signal}>{signal}</li>
                    ))}
                  </ul>
                </div>
              )}
              <AiStamp stamp={explanation} />
            </>
          ) : (
            canWrite && <p className="text-xs text-fg-subtle">Ask for a plain-language explanation of this finding, specific to this endpoint.</p>
          )}
          {canWrite && (
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onExplain} disabled={explain.isPending}>
              {explain.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
              {explanation ? "Explain again" : "Explain this finding"}
            </Button>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          {remediation && (
            <>
              <p className="text-xs text-foreground">{remediation.summary}</p>
              {remediation.steps.length > 0 && (
                <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
                  {remediation.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              )}
              {remediation.code && (
                <div>
                  <p className="text-[11px] text-fg-subtle">Suggested code · {remediation.code.language} — review before using</p>
                  <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{remediation.code.snippet}</pre>
                </div>
              )}
              {remediation.regressionTest && (
                <div>
                  <p className="text-[11px] text-fg-subtle">Regression test</p>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
                    {remediation.regressionTest}
                  </pre>
                </div>
              )}
              <Meta parts={[`effort: ${remediation.effort}`, remediation.stack ? `for ${remediation.stack}` : "generic", "AI-generated", remediation.modelName, when(remediation.generatedAt)]} />
            </>
          )}
          {canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              <Input className="h-8 w-56 text-xs" value={stack} onChange={(e) => setStack(e.target.value)} placeholder="Your stack, e.g. Express + Prisma" maxLength={120} />
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onFix} disabled={fix.isPending}>
                {fix.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
                {remediation ? "Suggest again" : "Suggest a fix"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

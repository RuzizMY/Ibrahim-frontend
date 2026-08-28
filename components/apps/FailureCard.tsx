"use client";

// PLAN_6 A3 §14 — the deployment failure card.
//
// The screen a beginner meets when a deploy breaks: WHAT happened, WHY it
// happened, WHAT TO DO, then — and only then — the technical logs. The stack
// trace is never the first thing on the page.
//
// "Fix Automatically" runs the action stored on the failure row. The button
// asks for the one thing the platform cannot know (a variable's value) and,
// on production, for the environment name typed back (§38 Rule 8).

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Loader2, ScrollText, Sparkles, TriangleAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/api/toast";
import { useAutofixFailure } from "@/hooks/api/useApplications";
import type { AppEnvironment, AppFailure } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

/** Human name for a rule code — the code itself is for support, not for users. */
const CAUSE_LABEL: Record<string, string> = {
  missing_env_var: "Missing configuration",
  db_connection_refused: "Database unreachable",
  port_mismatch: "Wrong port",
  oom_killed: "Out of memory",
  node_capacity: "No capacity",
  disk_full: "Disk full",
  registry_auth_failed: "Registry rejected",
  image_pull_failed: "Image not pulled",
  build_script_missing: "Build command missing",
  dependency_install_failed: "Dependencies failed",
  test_failed: "Tests failed",
  crash_on_boot: "Crashed on start",
  health_check_timeout: "Never became healthy",
  unknown: "Unrecognised error",
};

export function FailureCard({
  appId,
  failure,
  environments,
  className,
}: {
  appId: string;
  failure: AppFailure;
  /** used to name the environment in the production confirmation */
  environments?: AppEnvironment[];
  className?: string;
}) {
  const [value, setValue] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const autofix = useAutofixFailure();

  const fix = failure.fix;
  const needsValue = fix?.needs?.includes("value") ?? false;
  const environment = environments?.find((e) => e.id === failure.environmentId);
  const isProduction = environment?.slot === "production";
  const resolved = !!failure.resolvedAt;

  const logsHref = `/apps/${appId}/logs?${new URLSearchParams({
    mode: "technical",
    ...(failure.deploymentId ? { deploymentId: failure.deploymentId } : {}),
    ...(failure.runId ? { runId: failure.runId } : {}),
  }).toString()}`;

  const canFix =
    !!fix?.action && !resolved && (!needsValue || value.trim().length > 0) && (!isProduction || confirmText.length > 0);

  const runFix = () => {
    if (!fix?.action) return;
    autofix.mutate(
      {
        id: appId,
        failureId: failure.id,
        body: {
          ...(needsValue ? { value } : {}),
          ...(isProduction && environment ? { confirmEnvironment: confirmText } : {}),
        },
      },
      {
        onSuccess: (result) => {
          setValue("");
          setConfirmText("");
          toast.success(result.message);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Could not apply the fix"),
      },
    );
  };

  return (
    <Card className={cn("border-destructive/50", className)}>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-destructive" />
          <CardTitle className="text-sm text-destructive">Deployment failed</CardTitle>
          <Badge variant="outline" className="border-destructive/60 text-destructive">
            {CAUSE_LABEL[failure.cause] ?? failure.cause.replace(/_/g, " ")}
          </Badge>
          {failure.confidence === 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-500">
              <TriangleAlert className="h-3.5 w-3.5" />
              not recognised
            </span>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {new Date(failure.createdAt).toLocaleString()}
          </span>
        </div>
        <p className="text-base text-foreground">{failure.what}</p>
      </CardHeader>

      <CardContent className="space-y-5">
        {failure.why && (
          <Section title="What happened">
            <p className="text-sm text-muted-foreground">{failure.why}</p>
          </Section>
        )}

        {fix?.text && (
          <Section title="Recommended fix">
            <p className="text-sm text-muted-foreground">{fix.text}</p>
          </Section>
        )}

        {resolved && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 text-xs text-emerald-500">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {failure.resolvedBy?.result ?? "Fix applied."}{" "}
              {failure.resolvedAt && (
                <span className="text-emerald-500/70">({new Date(failure.resolvedAt).toLocaleString()})</span>
              )}
            </span>
          </div>
        )}

        {fix?.action && !resolved && (
          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            {needsValue && (
              <div className="space-y-1.5">
                <Label htmlFor={`fix-value-${failure.id}`} className="text-xs">
                  {typeof fix.params?.key === "string" ? String(fix.params.key) : "Value"}
                </Label>
                <Input
                  id={`fix-value-${failure.id}`}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="Value to store for this environment"
                  autoComplete="off"
                />
                <p className="text-xs text-muted-foreground">
                  Stored for {environment?.name ?? "this environment"}. Secret-looking names are written to the
                  vault and never shown again.
                </p>
              </div>
            )}

            {isProduction && environment && (
              <div className="space-y-1.5">
                <Label htmlFor={`fix-confirm-${failure.id}`} className="text-xs text-amber-500">
                  This changes {environment.name}. Type “{environment.name}” to confirm.
                </Label>
                <Input
                  id={`fix-confirm-${failure.id}`}
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder={environment.name}
                  autoComplete="off"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!canFix || autofix.isPending} onClick={runFix}>
                {autofix.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {fix.label ?? "Fix Automatically"}
              </Button>
              <Button variant="outline" size="sm" render={<Link href={logsHref} />}>
                <ScrollText className="h-3.5 w-3.5" />
                View technical logs
              </Button>
            </div>
          </div>
        )}

        {!fix?.action && (
          <Button variant="outline" size="sm" render={<Link href={logsHref} />}>
            <ScrollText className="h-3.5 w-3.5" />
            View technical logs
          </Button>
        )}

        {failure.logTail.length > 0 && (
          <details className="group rounded-lg border border-border/60">
            <summary className="flex cursor-pointer items-center gap-2 p-3 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5" />
              What we matched on ({failure.logTail.length} lines)
            </summary>
            <pre className="max-h-64 overflow-auto border-t border-border/60 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {failure.logTail.join("\n")}
            </pre>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

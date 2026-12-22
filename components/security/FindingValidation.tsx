"use client";

// BURPSUITE Phase 7 — "is this still there?" Re-runs the one check behind a
// finding. It answers; it does not triage: nothing here marks a finding fixed.
import { useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useSecurityRole, useSecuritySettings, useValidateSecurityFinding } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityFinding, SecurityTarget } from "@/lib/api/endpoints/security";
import { ValidationPill, when } from "./shared";

export function FindingValidation({ finding, target }: { finding: SecurityFinding; target: SecurityTarget | undefined }) {
  const { canWrite } = useSecurityRole();
  const settings = useSecuritySettings();
  const validate = useValidateSecurityFinding();
  const [confirming, setConfirming] = useState(false);
  const [production, setProduction] = useState(false);

  const validation = finding.validation;
  const pending = validation?.status === "pending";
  // filed by a person from a request: no rule raised it, so no rule can re-check it
  const byHand = typeof finding.evidence.exchangeId === "string";
  const scanner = settings.data?.limits.scanners?.find((s) => s.category === finding.category);
  // a check with a scanner is answered by a request; every other one by the specification
  const sends = !!scanner;
  const isProduction = target?.environment === "production";
  const productionOff = sends && isProduction && settings.data?.allowProductionActive === false;

  const run = (confirmed: boolean) =>
    validate.mutate(
      { id: finding.id, ...(confirmed ? { confirmActive: true, ...(isProduction ? { confirmProduction: production } : {}) } : {}) },
      {
        onSuccess: (next) => {
          setConfirming(false);
          const status = next.validation?.status;
          if (status === "pending") toast.info("Checking — the result appears here when the request has been answered");
          else if (status === "still_present") toast.info("Still there");
          else if (status === "not_reproduced") toast.success("Not reproduced");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not check the finding"),
      },
    );

  return (
    <Panel title="Check again" meta={validation ? <ValidationPill status={validation.status} /> : undefined}>
      {validation ? (
        <>
          <p className="text-xs text-muted-foreground">{validation.detail}</p>
          <p className="mt-1 text-[11px] text-fg-subtle">
            {pending ? `asked ${when(validation.requestedAt)}` : `checked ${when(validation.settledAt ?? validation.requestedAt)}`}
            {validation.runId && (
              <>
                {" · "}
                <Link href={`/security/runs/${validation.runId}`} className="underline underline-offset-2 hover:text-foreground">
                  the run that checked
                </Link>
              </>
            )}
          </p>
          {validation.status === "not_reproduced" && finding.status !== "fixed" && (
            <p className="mt-2 text-xs text-fg-subtle">One check that did not show it is evidence, not a decision — mark the finding fixed below when you are satisfied.</p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Re-runs only the check that raised this finding and records whether it still shows. It does not change the finding&apos;s status.
        </p>
      )}

      {byHand ? (
        <p className="mt-2 text-xs text-fg-subtle">This finding was filed by hand from a request. Replay that request in the repeater to see whether it still shows.</p>
      ) : !canWrite ? null : confirming ? (
        <div className="mt-3 space-y-2">
          <Notice tone="warn">
            This sends {scanner && scanner.maxRequests > 1 ? `up to ${scanner.maxRequests} requests` : "one request"} to{" "}
            <span className="break-all font-mono">{target?.baseUrl ?? "the target"}</span>: {scanner?.sends ?? "an unauthenticated read"}, no credentials.
          </Notice>
          {isProduction && (
            <Notice tone="warn">
              <label className="flex cursor-pointer items-start gap-2">
                <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={production} onChange={(e) => setProduction(e.target.checked)} />
                <span>This is a production target. I understand the request goes to a live system.</span>
              </label>
            </Notice>
          )}
          <div className="flex gap-2">
            <Button size="sm" className="h-8 text-xs" onClick={() => run(true)} disabled={validate.isPending || (isProduction && !production)}>
              {validate.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Send and check
            </Button>
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setConfirming(false)} disabled={validate.isPending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : productionOff ? (
        <p className="mt-2 text-xs text-fg-subtle">Checking this sends a request, and this workspace does not allow requests to production targets.</p>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 h-8 text-xs"
          disabled={pending || validate.isPending || settings.isLoading}
          onClick={() => (sends ? setConfirming(true) : run(false))}
        >
          {pending || validate.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
          {pending ? "Checking…" : validation ? "Check again" : "Check whether it is still there"}
        </Button>
      )}
    </Panel>
  );
}

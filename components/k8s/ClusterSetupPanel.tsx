"use client";

// Cluster setup (KUBERNETES.md §28) — a checklist with Fix buttons.
//
// Between "Test passes" and "an app answers on its domain" there were seven
// things to do outside Ibrahim. Each is a line here: a check the SERVER ran,
// and beside it a Fix, the manual steps, or the reason a fix is unavailable.
//
// Nothing on this panel writes to a cluster by itself. A fix asks the server for
// a PLAN and hands it to the dialogs that already ship — the manifest apply
// dialog or the Helm install dialog — so every write gets the same dry run,
// diff and audit as one made by hand. The one exception is an uploaded
// certificate, whose private key must not sit in a manifest editor.

import { useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw, Wrench } from "lucide-react";

import { toast } from "@/components/api/toast";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Frame, Meta, StatusDot, confirmAction, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useClusterSetup, useClusterSetupFix, useClusterSetupRouting } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { ClusterSetup, SetupCheck, SetupCheckStatus, SetupFixPlan } from "@/lib/api/endpoints/k8s";

import { ApplyManifestDialog, type OpenObjectTarget } from "./ApplyManifestDialog";
import { HelmReleaseDialog, type HelmInstallPreset } from "./HelmReleaseDialog";
import { EntryPointDialog, HttpsSetupDialog, TraefikSetupDialog } from "./ClusterSetupDialogs";
import { Notice } from "./shared";

const TONE: Record<SetupCheckStatus, Status> = { ok: "ok", warn: "warn", fail: "error", unknown: "neutral" };
const WORD: Record<SetupCheckStatus, string> = { ok: "ready", warn: "check", fail: "missing", unknown: "unknown" };

/** What a plan opens, and what is stored on the target once it has been applied. */
type Pending =
  | { kind: "manifest"; plan: Extract<SetupFixPlan, { kind: "manifest" }>; after?: () => Promise<unknown> }
  | { kind: "helm"; plan: Extract<SetupFixPlan, { kind: "helm" }>; after?: () => Promise<unknown> }
  | { kind: "helm-upgrade"; plan: Extract<SetupFixPlan, { kind: "helm-upgrade" }>; after?: () => Promise<unknown> };

const errorText = (err: unknown): string => (isApiError(err) ? err.message : "The request failed");

export function ClusterSetupPanel({
  clusterId,
  namespaces = [],
  crumbs,
  onOpenObject,
}: {
  clusterId: string;
  namespaces?: string[];
  crumbs?: string[];
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const setup = useClusterSetup(clusterId);
  const fix = useClusterSetupFix(clusterId);
  const routing = useClusterSetupRouting(clusterId);

  const [pending, setPending] = useState<Pending | null>(null);
  const [dialog, setDialog] = useState<"traefik" | "https" | "entry" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const data = setup.data;

  /** Ask for a plan and open the dialog that runs it. Errors are the server's own sentence. */
  const plan = async (
    input: Parameters<typeof fix.mutateAsync>[0],
    after?: () => Promise<unknown>,
  ): Promise<boolean> => {
    try {
      const result = await fix.mutateAsync(input);
      if (result.kind === "manifest") setPending({ kind: "manifest", plan: result, after });
      else if (result.kind === "helm") setPending({ kind: "helm", plan: result, after });
      else if (result.kind === "helm-upgrade") setPending({ kind: "helm-upgrade", plan: result, after });
      else if (result.kind === "done") toast.success(result.message);
      return true;
    } catch (err) {
      toast.error(errorText(err), "Could not prepare the fix");
      return false;
    }
  };

  const applied = async () => {
    try {
      await pending?.after?.();
    } catch (err) {
      toast.error(errorText(err), "Applied, but the target was not updated");
    }
    void setup.refetch();
  };

  const runFix = async (check: SetupCheck) => {
    if (!check.fix) return;
    if (check.fix.id === "traefik") return setDialog("traefik");
    if (check.fix.id === "https") return setDialog("https");
    if (check.fix.id === "entry") return setDialog("entry");
    setBusy(check.id);
    await plan({ fix: check.fix.id });
    setBusy(null);
  };

  const preset = (p: Extract<SetupFixPlan, { kind: "helm" }>): HelmInstallPreset => ({
    title: p.title,
    repoId: p.repoId,
    chart: p.chart,
    version: p.version,
    releaseName: p.releaseName,
    namespace: p.namespace,
    createNamespace: p.createNamespace,
    values: p.values,
  });

  return (
    <>
      <Frame
        crumbs={crumbs ?? ["cluster", "Setup"]}
        right={
          <div className="flex items-center gap-2">
            {data && <Meta parts={[`${data.summary.ok} of ${data.summary.total} ready`]} />}
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label="Re-run the checks"
              disabled={setup.isFetching}
              onClick={() => void setup.refetch()}
            >
              {setup.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        {setup.isLoading ? (
          <p className="flex items-center gap-2 px-4 py-6 text-xs text-fg-subtle">
            <Loader2 className="size-3.5 animate-spin" /> Checking the cluster…
          </p>
        ) : setup.isError || !data ? (
          <div className="p-3">
            <Notice tone="error">{errorText(setup.error)}</Notice>
          </div>
        ) : (
          <>
            {!data.target && (
              <div className="border-b border-border p-3">
                <Notice tone="info">
                  This cluster was not adopted from a deploy target, so the namespace, HTTPS and pull-secret lines have
                  nothing to check. They fill in for a cluster created from a Kubernetes target under Apps → Settings.
                </Notice>
              </div>
            )}
            <ul className="divide-y divide-border">
              {data.checks.map((check) => (
                <CheckRow
                  key={check.id}
                  check={check}
                  busy={busy === check.id || (fix.isPending && busy === check.id)}
                  onFix={() => void runFix(check)}
                />
              ))}
            </ul>
            {data.target && data.ingressClasses.length > 0 && (
              // §28 CS1 — the class is per TARGET now; the env value is only the default
              <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2.5 text-xs">
                <span className="text-fg-subtle">Ingress class for {data.target.name}</span>
                <Select
                  value={data.routing.source.ingressClass === "target" ? data.routing.ingressClass : ""}
                  onValueChange={async (v) => {
                    const next = v ?? "";
                    const current = data.routing.source.ingressClass === "target" ? data.routing.ingressClass : "";
                    if (next === current) return;
                    // the Select shows the server's value, so cancelling leaves the old class on screen
                    if (
                      !(await confirmAction({
                        title: `Change the ingress class for ${data.target!.name}?`,
                        description: `Ingresses for applications on this target will use ${
                          next ? `the ${next} class` : "the default class"
                        }. If that controller does not serve their domains, they stop being reachable.`,
                        confirmLabel: "Change class",
                      }))
                    )
                      return;
                    routing.mutate(
                      { ingressClass: next },
                      { onError: (err) => toast.error(errorText(err), "Could not change the ingress class") },
                    );
                  }}
                >
                  <SelectTrigger size="sm" className="w-56" disabled={routing.isPending}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">
                      {data.routing.source.ingressClass === "env"
                        ? `Platform default (${data.routing.ingressClass})`
                        : "The cluster's default"}
                    </SelectItem>
                    {data.ingressClasses.map((c) => (
                      <SelectItem key={c.name} value={c.name}>
                        {c.name}
                        {c.isDefault ? " (cluster default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </>
        )}
      </Frame>

      {data && dialog === "traefik" && (
        <TraefikSetupDialog
          setup={data}
          pending={fix.isPending}
          onClose={() => setDialog(null)}
          onSubmit={async (answers) => {
            const ok = await plan(
              { fix: "traefik", ...answers },
              // storable per target only when there is one; a bare cluster just gets the controller
              data.target ? () => routing.mutateAsync({ ingressClass: data.addons.traefik.ingressClass }) : undefined,
            );
            if (ok) setDialog(null);
          }}
        />
      )}

      {data && dialog === "entry" && (
        <EntryPointDialog
          setup={data}
          saving={routing.isPending}
          planning={fix.isPending}
          onClose={() => setDialog(null)}
          onAddress={async (address) => {
            try {
              await routing.mutateAsync({ entryAddress: address });
              toast.success(
                address ? `App domains now point at ${address}` : "App domains follow what the cluster reports",
              );
              setDialog(null);
            } catch (err) {
              toast.error(errorText(err), "Could not save the address");
            }
          }}
          onLoadBalancer={async () => {
            if (await plan({ fix: "entry-loadbalancer" })) setDialog(null);
          }}
        />
      )}

      {data && dialog === "https" && (
        <HttpsSetupDialog
          clusterId={clusterId}
          setup={data}
          planning={fix.isPending}
          onClose={() => setDialog(null)}
          onChanged={() => void setup.refetch()}
          onInstallCertManager={async () => {
            if (await plan({ fix: "cert-manager" })) setDialog(null);
          }}
          onIssuer={async (email, staging) => {
            const ok = await plan({ fix: "cluster-issuer", email, staging }, () =>
              routing.mutateAsync({ tls: { mode: "acme", clusterIssuer: data.addons.certManager.clusterIssuer } }),
            );
            if (ok) setDialog(null);
          }}
        />
      )}

      <ApplyManifestDialog
        clusterId={clusterId}
        open={pending?.kind === "manifest"}
        onClose={() => setPending(null)}
        initialManifest={pending?.kind === "manifest" ? pending.plan.manifest : ""}
        defaultNamespace={pending?.kind === "manifest" ? pending.plan.defaultNamespace : undefined}
        namespaces={namespaces}
        title={pending?.kind === "manifest" ? pending.plan.title : undefined}
        description={
          pending?.kind === "manifest" && pending.plan.warnings.length
            ? pending.plan.warnings.join(" ")
            : "Generated by cluster setup. Preview it, then apply — nothing is written until you do."
        }
        onOpenObject={onOpenObject}
        onApplied={() => void applied()}
      />

      <HelmReleaseDialog
        clusterId={clusterId}
        target={
          pending?.kind === "helm"
            ? { op: "install", preset: preset(pending.plan) }
            : pending?.kind === "helm-upgrade"
              ? {
                  op: "upgrade",
                  name: pending.plan.releaseName,
                  namespace: pending.plan.namespace,
                  source: pending.plan.source,
                  values: pending.plan.values,
                }
              : null
        }
        namespaces={namespaces}
        onClose={() => setPending(null)}
        onOpenObject={onOpenObject}
        onApplied={() => void applied()}
        notes={pending?.kind === "helm" || pending?.kind === "helm-upgrade" ? pending.plan.warnings : undefined}
      />
    </>
  );
}

function CheckRow({ check, busy, onFix }: { check: SetupCheck; busy: boolean; onFix: () => void }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <StatusDot status={TONE[check.status]} className="mt-1.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-[13px] text-foreground">
            {check.title}
            <span className="sr-only"> — {WORD[check.status]}</span>
          </p>
          <p className="text-xs text-muted-foreground">{check.detail}</p>
          {check.manual && check.manual.length > 0 && (
            <div className="space-y-1.5 pt-0.5">
              {check.manual.map((line) =>
                // a command gets a copy button; an instruction is a sentence
                /^(kubectl|helm) /.test(line) ? (
                  <CopyBlock key={line} text={line} label="Run on the control plane" />
                ) : (
                  <p key={line} className="text-xs text-fg-subtle">
                    · {line}
                  </p>
                ),
              )}
            </div>
          )}
          {check.fix && !check.fix.available && check.fix.unavailableReason && (
            <p className="text-xs text-fg-subtle">
              {check.fix.label} is unavailable: {check.fix.unavailableReason}
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 pl-4 sm:pl-0">
        {check.link && (
          <Link href={check.link.href} className="text-xs text-primary hover:underline">
            {check.link.label}
          </Link>
        )}
        {check.fix && (
          <Button
            variant="outline"
            size="sm"
            disabled={!check.fix.available || busy}
            title={check.fix.available ? undefined : check.fix.unavailableReason}
            onClick={onFix}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Wrench className="size-3.5" />}
            {check.fix.label}
          </Button>
        )}
      </div>
    </li>
  );
}

/** "Setup 4/7" — for a target row. Reads the same checklist the panel does. */
export function setupSummaryTone(setup: ClusterSetup): Status {
  if (setup.checks.some((c) => c.status === "fail")) return "error";
  if (setup.checks.some((c) => c.status === "warn" || c.status === "unknown")) return "warn";
  return "ok";
}

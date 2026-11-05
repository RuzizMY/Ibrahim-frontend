"use client";

// PENTEST — security engines. Ibrahim owns the control plane (scope, approval,
// findings); each EXTERNAL engine — Nuclei, ZAP, Strix, … — is a provider the
// orchestrator drives through the isolated execution plane. This screen is where
// an admin turns one on. The built-in engine (`ibrahim-native`) is always
// available and is not listed here.
//
// Capabilities are read from the engine itself, so a card states what the engine
// does rather than letting the operator claim it. Enabling, and setting an
// engine's LLM credential, is admin-only — the server enforces it either way;
// this screen only offers the action to someone who may take it.
import { useState } from "react";
import { Boxes, Brain, FileCode2, FlaskConical, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, Frame, Notice, PageHeader, Pill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import {
  useSecurityProviders,
  useSecurityRole,
  useSecuritySettings,
  useUpdateSecurityProvider,
  useUpdateSecuritySettings,
} from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityProvider, SecurityProviderIntegration, SecurityRunMode } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

const INTEGRATION_LABEL: Record<SecurityProviderIntegration, string> = {
  cli_docker: "Docker",
  rest: "REST",
  graphql: "GraphQL",
};

const MODE_LABEL: Record<SecurityRunMode, string> = {
  passive: "passive",
  safe_active: "active",
  agentic: "agentic",
};

/** What an engine does, as capability pills — never a claim the operator makes. */
function CapabilityPills({ provider }: { provider: SecurityProvider }) {
  const { capabilities: c } = provider;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {c.modes.map((m) => (
        <Pill key={m}>{MODE_LABEL[m]}</Pill>
      ))}
      {c.whiteBox && (
        <Pill className="gap-1">
          <FileCode2 className="size-3" />
          white-box
        </Pill>
      )}
      {c.needsModel && (
        <Pill className="gap-1">
          <Brain className="size-3" />
          needs LLM
        </Pill>
      )}
      {c.mutatesState && (
        <Pill className="gap-1 bg-warn/12 text-warn">
          <ShieldAlert className="size-3" />
          can mutate state
        </Pill>
      )}
      <Pill className="bg-elev-2 text-fg-subtle">{INTEGRATION_LABEL[c.integration]}</Pill>
    </div>
  );
}

function ProviderCard({ provider }: { provider: SecurityProvider }) {
  const { canApprove } = useSecurityRole();
  const update = useUpdateSecurityProvider();
  const [credential, setCredential] = useState("");

  const { enabled, capabilities } = provider;
  const needsCredential = capabilities.needsModel && enabled && !provider.hasModelCredential && !credential.trim();

  const mutate = (body: { enabled: boolean; modelCredentialRef?: string }, done?: string) =>
    update.mutate(
      { id: provider.id, body },
      {
        onSuccess: () => {
          if (done) toast.success(done);
          setCredential("");
        },
        onError: (err) => toast.error(message(err, "Could not update the engine")),
      },
    );

  const toggle = () => {
    const ref = credential.trim();
    mutate({ enabled: !enabled, ...(ref ? { modelCredentialRef: ref } : {}) }, enabled ? `${provider.name} disabled` : `${provider.name} enabled`);
  };

  const saveCredential = () => mutate({ enabled: true, modelCredentialRef: credential.trim() }, "Credential saved");

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <p className="font-medium text-foreground">{provider.name}</p>
            {enabled ? <Pill className="bg-ok/12 text-ok">enabled</Pill> : <Pill className="bg-elev-2 text-fg-subtle">off</Pill>}
            <span className="truncate font-mono text-[11px] text-fg-subtle" title={provider.version}>
              {provider.version}
            </span>
          </div>
          <CapabilityPills provider={provider} />
        </div>
        {canApprove && (
          <Button
            variant={enabled ? "outline" : "default"}
            size="sm"
            className="h-7 shrink-0 text-xs"
            role="switch"
            aria-checked={enabled}
            onClick={toggle}
            disabled={update.isPending}
          >
            {update.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            {enabled ? "Disable" : "Enable"}
          </Button>
        )}
      </div>

      {capabilities.needsModel && (
        <div className="space-y-1.5 border-t border-border pt-3">
          <Label htmlFor={`cred-${provider.id}`} className="text-xs">
            Model credential reference
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={`cred-${provider.id}`}
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
              className="h-8 font-mono text-xs"
              spellCheck={false}
              disabled={!canApprove}
              placeholder={provider.hasModelCredential ? "•••••••• (set — type to replace)" : "vault reference"}
            />
            {canApprove && enabled && (
              <Button variant="outline" size="sm" className="h-8 shrink-0 text-xs" onClick={saveCredential} disabled={!credential.trim() || update.isPending}>
                Save
              </Button>
            )}
          </div>
          <p className="text-xs text-fg-subtle">
            This engine drives an LLM. The reference points at a vaulted credential; the key itself never reaches the browser.
          </p>
        </div>
      )}

      {needsCredential && (
        <Notice tone="warn">
          This engine needs an LLM credential. It is enabled, but runs fail until one is set above.
        </Notice>
      )}
    </div>
  );
}

function ProductionSwitch() {
  const { canApprove } = useSecurityRole();
  const { data, isLoading } = useSecuritySettings();
  const update = useUpdateSecuritySettings();
  const allowed = data?.allowProductionActive ?? false;

  const toggle = () =>
    update.mutate(
      { allowProductionActive: !allowed },
      {
        onSuccess: () => toast.success(allowed ? "Active checks against production blocked" : "Active checks against production allowed"),
        onError: (err) => toast.error(message(err, "Could not change the setting")),
      },
    );

  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-4">
      <div className="space-y-1">
        <p className="font-medium text-foreground">Active checks against production</p>
        <p className="text-xs text-muted-foreground">
          The one switch that lets an active run send requests to a target marked <span className="font-mono">production</span>. Off, every active run
          against production is refused, whoever starts it and however it was confirmed.
        </p>
      </div>
      {canApprove && !isLoading && (
        <Button
          variant={allowed ? "outline" : "default"}
          size="sm"
          className="h-7 shrink-0 text-xs"
          role="switch"
          aria-checked={allowed}
          onClick={toggle}
          disabled={update.isPending}
        >
          {update.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
          {allowed ? "Block" : "Allow"}
        </Button>
      )}
    </div>
  );
}

export default function SecuritySettingsPage() {
  const slug = useWorkspaceSlug();
  const { canApprove } = useSecurityRole();
  const { data, isLoading, error } = useSecurityProviders();
  const providers = data?.items ?? [];

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <PageHeader
        eyebrow="security · advanced · settings"
        title="Settings"
        description="How this workspace runs security checks: which external engines are enabled, and whether a live check may reach production."
      />

      {!canApprove && <Notice tone="info">These settings are read-only for your role. An admin enables engines and changes the production switch.</Notice>}

      <Frame crumbs={[slug, "security", "settings", "production safety"]}>
        <ProductionSwitch />
      </Frame>

      <Frame
        crumbs={[slug, "security", "settings", "security engines"]}
        bodyClassName="space-y-3"
        right={<FlaskConical className="size-4 text-fg-subtle" />}
      >
        <p className="text-xs text-muted-foreground">
          Ibrahim keeps the scope, approval and findings; an engine only performs the assessment inside an isolated worker whose egress is held to the
          approved target. The built-in engine is always available and is not listed here.
        </p>
        {isLoading && <p className="text-xs text-fg-subtle">Loading engines…</p>}
        {error && <p className="text-xs text-error">{message(error, "Could not load engines")}</p>}
        {!isLoading && !error && providers.length === 0 && (
          <EmptyState icon={<Boxes />} title="No engines" description="No external security engine is implemented in this deployment." />
        )}
        {providers.map((p) => (
          <ProviderCard key={p.id} provider={p} />
        ))}
      </Frame>
    </div>
  );
}

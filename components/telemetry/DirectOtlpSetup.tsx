"use client";

// PLAN_7 T6 — "Direct OTLP": telemetry from an application with no agent beside it.
//
// The other three onboarding paths install a data plane on a host. This one installs
// nothing: the app's own OpenTelemetry SDK exports straight to the ingest entrypoint,
// authenticated by a workspace API token scoped to `ingest:telemetry` and nothing else.
// That scope is write-only by design — a leaked exporter token can add documents, never
// read one.
//
// The endpoint is read from the plane rather than derived from the API origin, because
// ingest is its own process (decision D5) and in a split deployment it is a different
// host from the API this page talks to.

import { useState } from "react";
import { KeyRound, Loader2, Settings2, ShieldCheck } from "lucide-react";

import { toast } from "@/components/api/toast";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Panel, Pill, StatusDot, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useCreateApiToken } from "@/hooks/api/useApiTokens";
import {
  useTelemetryArrival,
  useTelemetryIngestInfo,
  useTraceArrival,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";

export function DirectOtlpSetup() {
  const info = useTelemetryIngestInfo();
  const create = useCreateApiToken();

  const [name, setName] = useState("otlp-exporter");
  const [serviceName, setServiceName] = useState("checkout-api");
  const [environment, setEnvironment] = useState("production");
  const [token, setToken] = useState<string | null>(null);

  // only start asking once there is a credential to send with — before that the
  // question is "did you configure it yet", which the user is still answering.
  // Both signals, because an SDK wired for logs only would otherwise never flip.
  const traces = useTraceArrival(!!token);
  const logs = useTelemetryArrival([], !!token);
  const receiving = traces.data?.received === true || logs.data?.received === true;

  // the SDK appends /v1/<signal> itself, so this is `…/otlp`, never the bare API base
  const base = info.data?.otlpEndpoint ?? "";
  const grpcEndpoint = info.data?.grpc ?? null;
  const secret = token ?? "<your ingest token>";

  const shared = [
    `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer ${secret}`,
    `OTEL_SERVICE_NAME=${serviceName || "my-service"}`,
    `OTEL_RESOURCE_ATTRIBUTES=deployment.environment=${environment || "production"}`,
  ];

  const env = [
    `OTEL_EXPORTER_OTLP_ENDPOINT=${base || "https://ibrahim.example.com/api/v1/otlp"}`,
    // the SDK default — stated anyway so a copied block survives an env that overrode it
    `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`,
    ...shared,
  ].join("\n");

  const grpcEnv = grpcEndpoint
    ? [`OTEL_EXPORTER_OTLP_ENDPOINT=${grpcEndpoint}`, `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`, ...shared].join("\n")
    : null;

  async function mint() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Name the token so it can be revoked later");
      return;
    }
    try {
      const created = await create.mutateAsync({ name: trimmed, scopes: ["ingest:telemetry"] });
      setToken(created.token);
      toast.success("Ingest token created — it is shown once");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the ingest token");
    }
  }

  return (
    <div className="space-y-4 text-[13px]">
      <div className="flex items-start gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
        <div className="space-y-1">
          <p className="text-xs font-medium text-foreground">No agent, no install</p>
          <p className="text-muted-foreground">
            Your application&apos;s OpenTelemetry SDK exports directly. Use this when you cannot
            put an agent on the host — a managed platform, a serverless function, someone
            else&apos;s Kubernetes. Host metrics and file logs still need an agent; this path
            carries only what the app itself emits.
          </p>
        </div>
      </div>

      {/* ── the credential ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs">
          <KeyRound className="size-4 text-fg-subtle" />
          <h3 className="font-medium text-foreground">Ingest token</h3>
          <Pill className="py-0 text-[11px]">ingest:telemetry</Pill>
        </div>

        {token ? (
          <>
            <CopyBlock text={token} label="Token — shown once" />
            <p className="text-[11px] text-fg-subtle">
              Store it now; it cannot be retrieved again. Revoke it any time under Settings → API
              Tokens. The scope grants write on telemetry ingest and read on nothing.
            </p>
          </>
        ) : (
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Token name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button onClick={mint} disabled={create.isPending}>
              {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Create token
            </Button>
          </div>
        )}
      </div>

      <Separator />

      {/* ── the exporter config ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs">
          <Settings2 className="size-4 text-fg-subtle" />
          <h3 className="font-medium text-foreground">Exporter configuration</h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Service name</Label>
            <Input value={serviceName} onChange={(e) => setServiceName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Environment</Label>
            <Input value={environment} onChange={(e) => setEnvironment(e.target.value)} />
          </div>
        </div>

        <CopyBlock text={env} label="Environment variables" />
        <p className="text-[11px] text-fg-subtle">
          Every OpenTelemetry SDK reads these. The endpoint is the base URL — the SDK appends{" "}
          <code className="font-mono text-xs text-foreground">/v1/traces</code>, <code className="font-mono text-xs text-foreground">/v1/logs</code>{" "}
          and <code className="font-mono text-xs text-foreground">/v1/metrics</code> itself. Metrics are normalised into
          the same store the host charts already read, so no second metric backend appears.{" "}
          <code className="font-mono text-xs text-foreground">http/json</code> works on the same endpoint too.
        </p>

        {grpcEnv && (
          <>
            <CopyBlock text={grpcEnv} label="Or over gRPC" />
            <p className="text-[11px] text-fg-subtle">
              Same token, same documents. An <code className="font-mono text-xs text-foreground">http://</code> gRPC
              endpoint is plaintext — most SDKs also want{" "}
              <code className="font-mono text-xs text-foreground">OTEL_EXPORTER_OTLP_INSECURE=true</code> for it.
            </p>
          </>
        )}

        {info.data && (
          <Panel title="Endpoints">
            <div className="grid gap-3 sm:grid-cols-2">
              <Endpoint label="Traces" url={info.data.endpoints.traces} />
              <Endpoint label="Logs" url={info.data.endpoints.logs} />
              <Endpoint label="Metrics" url={info.data.endpoints.metrics} />
              <Endpoint label="Plain log batches" url={info.data.endpoints.rawLogs} />
              {info.data.grpc && <Endpoint label="OTLP/gRPC" url={info.data.grpc} />}
            </div>
          </Panel>
        )}
      </div>

      <Separator />

      {/* ── did it work ── */}
      <div className="flex items-center gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
        <StatusDot status={receiving ? "ok" : token ? "warn" : "neutral"} pulse={!receiving && !!token} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-foreground">
            {receiving
              ? "Receiving telemetry"
              : token
                ? "Waiting for the first export"
                : "Not exporting yet"}
          </p>
          <p className="text-[11px] text-fg-subtle">
            {receiving ? (
              <>
                Open <span className="text-muted-foreground">/traces</span> to see the waterfall, or{" "}
                <span className="text-muted-foreground">/observe</span> → Detected to promote the service.
              </>
            ) : token ? (
              "Restart the application with the variables above. The first export lands within a batch interval — 5s on most SDK defaults."
            ) : (
              "Create a token, set the variables above, and restart the application."
            )}
          </p>
        </div>
        <StatusPill
          status={receiving ? "ok" : token ? "warn" : "neutral"}
          className="w-[74px] justify-center"
        >
          {receiving ? "receiving" : token ? "waiting" : "idle"}
        </StatusPill>
      </div>
    </div>
  );
}

function Endpoint({ label, url }: { label: string; url: string }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <p className="truncate text-xs text-foreground" title={url}>
        {url}
      </p>
    </div>
  );
}

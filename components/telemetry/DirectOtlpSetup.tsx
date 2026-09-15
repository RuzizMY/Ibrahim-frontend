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
import { CheckCircle2, KeyRound, Loader2, Radio, ShieldCheck } from "lucide-react";

import { toast } from "@/components/api/toast";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Badge } from "@/components/ui/badge";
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
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-md border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">No agent, no install</p>
          <p>
            Your application&apos;s OpenTelemetry SDK exports directly. Use this when you cannot
            put an agent on the host — a managed platform, a serverless function, someone
            else&apos;s Kubernetes. Host metrics and file logs still need an agent; this path
            carries only what the app itself emits.
          </p>
        </div>
      </div>

      {/* ── the credential ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Ingest token</h3>
          <Badge variant="outline" className="border-border/60 font-mono text-muted-foreground">
            ingest:telemetry
          </Badge>
        </div>

        {token ? (
          <>
            <CopyBlock text={token} label="Token — shown once" />
            <p className="text-xs text-muted-foreground">
              Store it now; it cannot be retrieved again. Revoke it any time under Settings → API
              Tokens. The scope grants write on telemetry ingest and read on nothing.
            </p>
          </>
        ) : (
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label className="text-xs">Token name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button onClick={mint} disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create token
            </Button>
          </div>
        )}
      </div>

      <Separator />

      {/* ── the exporter config ── */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Exporter configuration</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Service name</Label>
            <Input value={serviceName} onChange={(e) => setServiceName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Environment</Label>
            <Input value={environment} onChange={(e) => setEnvironment(e.target.value)} />
          </div>
        </div>

        <CopyBlock text={env} label="Environment variables" />
        <p className="text-xs text-muted-foreground">
          Every OpenTelemetry SDK reads these. The endpoint is the base URL — the SDK appends{" "}
          <span className="font-mono">/v1/traces</span>, <span className="font-mono">/v1/logs</span>{" "}
          and <span className="font-mono">/v1/metrics</span> itself. Metrics are normalised into
          the same store the host charts already read, so no second metric backend appears.{" "}
          <span className="font-mono">http/json</span> works on the same endpoint too.
        </p>

        {grpcEnv && (
          <>
            <CopyBlock text={grpcEnv} label="Or over gRPC" />
            <p className="text-xs text-muted-foreground">
              Same token, same documents. An <span className="font-mono">http://</span> gRPC
              endpoint is plaintext — most SDKs also want{" "}
              <span className="font-mono">OTEL_EXPORTER_OTLP_INSECURE=true</span> for it.
            </p>
          </>
        )}

        {info.data && (
          <div className="grid gap-1 rounded-md border border-border/60 bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <Endpoint label="Traces" url={info.data.endpoints.traces} />
            <Endpoint label="Logs" url={info.data.endpoints.logs} />
            <Endpoint label="Metrics" url={info.data.endpoints.metrics} />
            <Endpoint label="Plain log batches" url={info.data.endpoints.rawLogs} />
            {info.data.grpc && <Endpoint label="OTLP/gRPC" url={info.data.grpc} />}
          </div>
        )}
      </div>

      <Separator />

      {/* ── did it work ── */}
      <div className="flex items-center gap-3 rounded-md border border-border/60 p-3">
        {receiving ? (
          <>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            <div className="text-sm">
              <p className="font-medium text-emerald-500">Receiving telemetry</p>
              <p className="text-xs text-muted-foreground">
                Open <span className="font-mono">/traces</span> to see the waterfall, or{" "}
                <span className="font-mono">/observe</span> → Detected to promote the service.
              </p>
            </div>
          </>
        ) : (
          <>
            <Radio
              className={`h-5 w-5 ${token ? "animate-pulse text-amber-500" : "text-muted-foreground"}`}
            />
            <div className="text-sm">
              <p className="font-medium">
                {token ? "Waiting for the first export" : "Not exporting yet"}
              </p>
              <p className="text-xs text-muted-foreground">
                {token
                  ? "Restart the application with the variables above. The first export lands within a batch interval — 5s on most SDK defaults."
                  : "Create a token, set the variables above, and restart the application."}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Endpoint({ label, url }: { label: string; url: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="truncate font-mono text-foreground" title={url}>
        {url}
      </p>
    </div>
  );
}

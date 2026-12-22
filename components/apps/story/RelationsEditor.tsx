"use client";

// docs/APPS.md "application identity contract" — every relationship this app
// has, with where it came from and how sure we are. Derived ones come from rows
// other modules own and can only be REJECTED here (the row they came from is
// untouched; restoring is one click). Manual ones fill what no row says — a
// database, a third-party API — and can be removed.

import { useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Frame, Meta, Notice, Pill, StatusDot } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useAddAppRelation,
  useAppRelations,
  useApplication,
  useRejectAppRelation,
  useRemoveAppRelation,
} from "@/hooks/api/useApplications";
import {
  RELATION_ENTITY_TYPES,
  RELATION_KINDS,
  type AppRelation,
  type RelationEntityType,
  type RelationKind,
} from "@/lib/api/endpoints/applications";
import { isApiError } from "@/lib/api";

const KIND_LABEL: Record<RelationKind, string> = {
  runs_on: "runs on",
  routes_through: "routes through",
  depends_on: "depends on",
  tests: "tested by",
  scans: "scanned by",
  observed_as: "observed as",
  built_by: "built by",
};

const TYPE_LABEL: Record<RelationEntityType, string> = {
  deploy_target: "Deploy target",
  k8s_cluster: "Kubernetes cluster",
  k8s_workload: "Kubernetes workload",
  cloud_account: "Cloud account",
  cloud_resource: "Cloud resource",
  cloudflare_zone: "Cloudflare zone",
  hostname: "Hostname",
  observe_service: "Monitored service",
  telemetry_service: "Telemetry service",
  security_target: "Security target",
  load_test: "Load test",
  pipeline: "Pipeline",
  external_service: "External service",
};

const ALL = "__all__";

export function RelationsEditor({ appId }: { appId: string }) {
  const app = useApplication(appId).data;
  const query = useAppRelations(appId);
  const reject = useRejectAppRelation();
  const remove = useRemoveAppRelation();
  const envName = (id: string | null) =>
    id ? (app?.environments?.find((e) => e.id === id)?.name ?? "an environment") : "every environment";

  const fail = (err: unknown) => toast.error(isApiError(err) ? err.message : "That did not save");

  const row = (r: AppRelation, rejected: boolean) => (
    <li key={r.key} className="flex flex-wrap items-start gap-3 border-b border-border px-1 py-2 text-xs last:border-b-0">
      <StatusDot status={rejected ? "neutral" : r.confidence >= 90 ? "ok" : "warn"} className="mt-1.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-fg-subtle">{KIND_LABEL[r.kind]}</span>
          <span className={rejected ? "text-fg-subtle line-through" : "text-foreground"}>{r.entity.name}</span>
          <Pill className="px-1.5 py-0 text-[10px]">{TYPE_LABEL[r.entity.type]}</Pill>
        </div>
        <Meta
          className="mt-0.5 block text-[11px]"
          parts={[r.evidence, envName(r.environmentId), `${r.source}${r.confidence < 100 ? ` · ${r.confidence}% confident` : ""}`]}
        />
      </div>
      {rejected ? (
        <Button variant="ghost" size="xs" onClick={() => remove.mutate({ id: appId, key: r.key }, { onError: fail })}>
          <RotateCcw className="size-3" />
          Restore
        </Button>
      ) : r.manual ? (
        <Button variant="ghost" size="xs" onClick={() => remove.mutate({ id: appId, key: r.key }, { onError: fail })}>
          <X className="size-3" />
          Remove
        </Button>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => reject.mutate({ id: appId, key: r.key }, { onError: fail })}>
          <X className="size-3" />
          Not right
        </Button>
      )}
    </li>
  );

  return (
    <div className="space-y-3">
      <Frame crumbs={[app?.slug ?? "application", "Relationships"]} right={<Meta parts={["by stable id, never by name"]} />}>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={(query.data?.relations.length ?? 0) === 0}
          emptyTitle="No relationships yet"
          className="py-8"
        >
          <ul className="-mx-1">{query.data?.relations.map((r) => row(r, false))}</ul>
        </QueryState>
        {(query.data?.rejected.length ?? 0) > 0 && (
          <div className="pt-3">
            <div className="mb-1 text-[11px] text-fg-subtle">Rejected — hidden from the overview and the map</div>
            <ul className="-mx-1">{query.data!.rejected.map((r) => row(r, true))}</ul>
          </div>
        )}
        {(query.data?.gaps ?? []).map((g) => (
          <Notice key={g} tone="neutral" className="mt-2">
            {g}
          </Notice>
        ))}
      </Frame>
      <AddRelation appId={appId} environments={app?.environments ?? []} />
    </div>
  );
}

function AddRelation({ appId, environments }: { appId: string; environments: { id: string; name: string }[] }) {
  const add = useAddAppRelation();
  const [kind, setKind] = useState<RelationKind>("depends_on");
  const [type, setType] = useState<RelationEntityType>("external_service");
  const [env, setEnv] = useState<string>(ALL);
  const [name, setName] = useState("");
  const [entityId, setEntityId] = useState("");
  const [evidence, setEvidence] = useState("");

  const submit = () =>
    add.mutate(
      {
        id: appId,
        body: {
          kind,
          entityType: type,
          entityId: entityId.trim() || name.trim(),
          entityName: name.trim(),
          environmentId: env === ALL ? null : env,
          evidence: evidence.trim(),
        },
      },
      {
        onSuccess: () => {
          toast.success("Relationship added");
          setName("");
          setEntityId("");
          setEvidence("");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add it"),
      },
    );

  return (
    <Frame crumbs={["Add a relationship"]} right={<Meta parts={["for what no row says — a database, a third-party API"]} />}>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Select value={kind} onValueChange={(v) => v && setKind(v as RelationKind)}>
          <SelectTrigger className="w-full" aria-label="Relationship">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RELATION_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={type} onValueChange={(v) => v && setType(v as RelationEntityType)}>
          <SelectTrigger className="w-full" aria-label="What it is">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RELATION_ENTITY_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {TYPE_LABEL[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={env} onValueChange={(v) => setEnv(v ?? ALL)}>
          <SelectTrigger className="w-full" aria-label="Environment">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every environment</SelectItem>
            {environments.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input placeholder="Name (e.g. Orders DB)" value={name} onChange={(e) => setName(e.target.value)} />
        <Input
          placeholder="Stable id (service.name, ARN, row id) — defaults to the name"
          value={entityId}
          onChange={(e) => setEntityId(e.target.value)}
        />
        <Input placeholder="Why — the evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
      </div>
      <div className="pt-3">
        <Button size="sm" disabled={!name.trim() || add.isPending} onClick={submit}>
          <Plus className="size-3.5" />
          Add relationship
        </Button>
      </div>
    </Frame>
  );
}

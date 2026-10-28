"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Notice, StatusPill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useModel, useTestModel, useUpdateModel } from "@/hooks/api/useModels";
import type { Model, ModelSource, UpdateModelInput } from "@/lib/api/endpoints/models";
import { SOURCE_KIND_LABEL, toModelFields } from "@/lib/models";
import {
  DetailsFields,
  GitFields,
  GovernanceFields,
  LineageFields,
  MetricsFields,
  PredictionContract,
  RegistryFields,
  SchemaCard,
  SourceFields,
  useModelFormState,
} from "@/components/models/model-form";

function asId(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

/**
 * Edit a registered model. `PATCH /models/:id` is a partial update, so this sends
 * only what changed — in particular the source, because writing it back re-derives
 * `status` (an untouched upload source would flip a ready model to `deploying`) and
 * an omitted `apiKey` is what tells the backend to keep the vaulted credential.
 */
export default function EditModelPage() {
  const params = useParams();
  const id = asId(params?.id as string | string[] | undefined);
  const modelQuery = useModel(id);
  const model = modelQuery.data;

  return (
    <div className="@container mx-auto w-full max-w-5xl space-y-5 p-4 lg:p-6">
      <div>
        <Link
          href={`/models/${id}`}
          className="flex w-fit items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to model
        </Link>
        <Eyebrow className="mt-3">ml · models · edit</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">
          {model ? model.name : "Edit Model"}
        </h1>
        {model && (
          <p className="mt-1 text-[13px] text-muted-foreground">
            {SOURCE_KIND_LABEL[model.source.kind]} · v{model.version} · {model.slug}
          </p>
        )}
      </div>

      <QueryState
        isLoading={modelQuery.isLoading}
        isError={modelQuery.isError}
        error={modelQuery.error}
        isEmpty={!modelQuery.isLoading && !model}
        onRetry={() => modelQuery.refetch()}
        emptyTitle="Model not found"
        emptyText="This registry entry may have been removed or you may not have access."
      >
        {/* keyed on the row so the form state is seeded once, from real data */}
        {model && <ModelEditor key={model.id} model={model} />}
      </QueryState>
    </div>
  );
}

/** Provider source without the read-only / write-only bits, for an equality check. */
function comparableSource(source: ModelSource): string {
  if (source.kind !== "provider") return JSON.stringify(source);
  return JSON.stringify({
    kind: source.kind,
    provider: source.provider,
    modelId: source.modelId,
    baseUrl: source.baseUrl ?? "",
  });
}

function ModelEditor({ model }: { model: Model }) {
  const router = useRouter();
  const update = useUpdateModel();
  const test = useTestModel();
  const form = useModelFormState(model);
  const [saved, setSaved] = useState(false);

  const buildPatch = (): UpdateModelInput => {
    const body: UpdateModelInput = {};

    if (form.name.trim() !== model.name) body.name = form.name.trim();

    const description = form.description.trim();
    if (description !== (model.description ?? "")) body.description = description || null;

    const task = form.task.trim();
    if (task !== (model.task ?? "")) body.task = task || null;

    const inputs = toModelFields(form.inputs);
    if (JSON.stringify(inputs) !== JSON.stringify(model.inputs)) body.inputs = inputs;

    const outputs = toModelFields(form.outputs);
    if (JSON.stringify(outputs) !== JSON.stringify(model.outputs)) body.outputs = outputs;

    const rate = Number(form.rateLimitRps);
    if (Number.isInteger(rate) && rate > 0 && rate !== model.rateLimitRps) body.rateLimitRps = rate;

    const registry = form.buildRegistry();
    if (JSON.stringify(registry) !== JSON.stringify(model.registry ?? null)) body.registry = registry;

    // a new key alone is a change: it replaces the vaulted one for the same endpoint
    const source = form.buildSource();
    const keyChanged = source.kind === "provider" && typeof source.apiKey === "string";
    if (keyChanged || comparableSource(source) !== comparableSource(model.source)) {
      body.source = source;
    }

    return body;
  };

  const handleSave = async () => {
    if (!form.valid || update.isPending) return;
    const body = buildPatch();
    if (Object.keys(body).length === 0) {
      toast.success("Nothing changed.");
      return;
    }
    try {
      const next = await update.mutateAsync({ id: model.id, body });
      setSaved(true);
      form.setApiKey("");
      toast.success(`Saved ${next.name}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the model.");
    }
  };

  const rateInvalid =
    form.rateLimitRps.trim().length > 0 &&
    !(Number.isInteger(Number(form.rateLimitRps)) && Number(form.rateLimitRps) > 0);

  return (
    <div className="space-y-6">
      {model.apiEnabled && (
        <Notice tone="warn">
          The prediction API is live. Changing the schemas or the source takes effect on the next call —
          callers sending the old shape will start failing.
        </Notice>
      )}

      <DetailsFields form={form} mode="edit" />
      <RegistryFields form={form} mode="edit" />
      <GitFields form={form} mode="edit" />
      <LineageFields form={form} mode="edit" />
      <SourceFields form={form} mode="edit" />

      <SchemaCard
        mode="edit"
        title="Input Schema"
        description="Fields the caller sends. Image / audio / file inputs switch the API to multipart uploads."
        fields={form.inputs}
        setFields={form.setInputs}
        addLabel="Add input field"
      />
      <SchemaCard
        mode="edit"
        title="Output Schema"
        description="Fields returned in the prediction response."
        fields={form.outputs}
        setFields={form.setOutputs}
        addLabel="Add output field"
      />

      <MetricsFields form={form} mode="edit" />
      <GovernanceFields form={form} mode="edit" />
      <PredictionContract form={form} mode="edit" />

      <div className="flex flex-wrap items-center justify-end gap-2 pb-6">
        {rateInvalid && (
          <span className="mr-auto text-xs text-error">Rate limit must be a whole number above 0.</span>
        )}
        {saved && model.source.kind === "provider" && (
          <Button
            variant="outline"
            onClick={() => test.mutate(model.id)}
            disabled={test.isPending}
            title="Probe the saved endpoint with its vaulted credential"
          >
            {test.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
            Test saved connection
          </Button>
        )}
        {test.data && (
          <StatusPill status={test.data.status === "ok" ? "ok" : test.data.status === "error" ? "error" : "warn"}>
            {test.data.status === "ok"
              ? `reachable · ${test.data.models.length} model(s)`
              : (test.data.error?.code ?? test.data.status)}
          </StatusPill>
        )}
        <Link href={`/models/${model.id}`}>
          <Button variant="outline">Cancel</Button>
        </Link>
        <Button
          className="cta"
          disabled={!form.valid || rateInvalid || update.isPending}
          onClick={handleSave}
        >
          {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}

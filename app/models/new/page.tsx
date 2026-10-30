"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useCreateModel } from "@/hooks/api/useModels";
import type { CreateModelInput } from "@/lib/api/endpoints/models";
import { toModelFields } from "@/lib/models";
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

/** Register a model version. The form itself lives in `components/models/model-form.tsx`,
 *  so `/models/[id]/edit` renders the same controls over the same state. */
export default function NewModelPage() {
  const router = useRouter();
  const create = useCreateModel();
  const form = useModelFormState();

  const canRegister = form.valid && !create.isPending;

  const handleRegister = async () => {
    if (!canRegister) return;
    const body: CreateModelInput = {
      name: form.name.trim(),
      slug: form.slug || undefined,
      description: form.description.trim() || undefined,
      task: form.task || undefined,
      version: form.version.trim() || undefined,
      source: form.buildSource(),
      inputs: toModelFields(form.inputs),
      outputs: toModelFields(form.outputs),
      registry: form.buildRegistry(),
    };
    try {
      const model = await create.mutateAsync(body);
      toast.success(`Registered ${model.name}.`);
      router.push("/models");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not register model.");
    }
  };

  return (
    <div className="@container mx-auto w-full max-w-5xl space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link
            href="/models"
            className="flex w-fit items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Back to models
          </Link>
          <Eyebrow className="mt-3">ml · models · new</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Register Model Version</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Bring your own weights or connect a hosted provider, capture registry metadata, define the I/O
            contract, and prepare a prediction API.
          </p>
        </div>
      </div>

      <DetailsFields form={form} mode="create" />
      <RegistryFields form={form} mode="create" />
      <GitFields form={form} mode="create" />
      <LineageFields form={form} mode="create" />
      <SourceFields form={form} mode="create" />

      <SchemaCard
        mode="create"
        title="Input Schema"
        description="Fields the caller sends. Image / audio / file inputs switch the API to multipart uploads."
        fields={form.inputs}
        setFields={form.setInputs}
        addLabel="Add input field"
      />
      <SchemaCard
        mode="create"
        title="Output Schema"
        description="Fields returned in the prediction response."
        fields={form.outputs}
        setFields={form.setOutputs}
        addLabel="Add output field"
      />

      <MetricsFields form={form} mode="create" />
      <GovernanceFields form={form} mode="create" />
      <PredictionContract form={form} mode="create" />

      <div className="flex justify-end gap-2 pb-6">
        <Link href="/models">
          <Button variant="outline">Cancel</Button>
        </Link>
        <Button className="cta" disabled={!canRegister} onClick={handleRegister}>
          {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Register Version
        </Button>
      </div>
    </div>
  );
}

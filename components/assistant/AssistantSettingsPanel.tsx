"use client";

import { AlertTriangle, Check, Loader2, ServerCog, Cloud, Minus, Plus, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  useAssistantContextStatus,
  useAssistantSettings,
  useAssistantTools,
  useUpdateAssistantSettings,
} from "@/hooks/api/useAssistant";
import { useModelProviders, useModels } from "@/hooks/api/useModels";
import type { Model, ModelProviderMeta } from "@/lib/api/endpoints/models";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Windows an operator actually picks; 0 is the keep-forever default (PLAN_9 N5). */
const RETENTION_CHOICES = [
  { days: 0, label: "Forever" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];

/**
 * Which registry model answers, and whether a hosted one is allowed to.
 *
 * The list is the model registry filtered to provider-backed rows whose provider
 * has a chat API — there is deliberately no endpoint or key field here: the
 * registry row is the only place a model endpoint is configured.
 */
export function AssistantSettingsPanel() {
  const settings = useAssistantSettings();
  const update = useUpdateAssistantSettings();
  const models = useModels({ limit: 100 });
  const providers = useModelProviders();
  const tools = useAssistantTools();
  const context = useAssistantContextStatus();

  const byKind = new Map<string, ModelProviderMeta>(
    (providers.data?.items ?? []).map((p) => [p.kind, p]),
  );

  const eligible = (models.data?.items ?? []).filter((m) => {
    if (m.source.kind !== "provider") return false;
    return byKind.get(m.source.provider)?.supportsChat ?? false;
  });

  /** Embeddings are a separate capability: a chat model is rarely an embedding model. */
  const embedders = (models.data?.items ?? []).filter((m) => {
    if (m.source.kind !== "provider") return false;
    return byKind.get(m.source.provider)?.supportsEmbeddings ?? false;
  });

  const current = settings.data;
  const error = update.error && isApiError(update.error) ? update.error.message : null;

  return (
    <div className="space-y-5 p-4 text-sm">
      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Assistant model</h4>
          {(models.isLoading || providers.isLoading) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        </header>

        {eligible.length === 0 && !models.isLoading && (
          <p className="text-xs text-muted-foreground">
            No chat-capable model is registered. Add an Ollama or OpenAI-compatible model in the model registry
            first — the assistant reuses that row, its endpoint and its vaulted key.
          </p>
        )}

        <div className="space-y-1.5">
          {eligible.map((model) => (
            <ModelRow
              key={model.id}
              model={model}
              meta={model.source.kind === "provider" ? byKind.get(model.source.provider) : undefined}
              selected={current?.defaultModelId === model.id}
              disabled={update.isPending}
              onSelect={() => update.mutate({ defaultModelId: model.id })}
            />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Embedding model</h4>
          {context.data && (
            <Badge
              variant="outline"
              className={
                context.data.retrieval === "vector"
                  ? "border-emerald-500 text-emerald-500"
                  : context.data.retrieval === "lexical"
                    ? "border-amber-500 text-amber-500"
                    : "border-border/60 text-muted-foreground"
              }
            >
              {context.data.retrieval === "vector"
                ? "semantic"
                : context.data.retrieval === "lexical"
                  ? "keyword only"
                  : "retrieval off"}
            </Badge>
          )}
        </header>
        <p className="text-[11px] text-muted-foreground">
          Turns your documentation into vectors so the assistant can find the right passage. Without one it
          falls back to keyword matching — usable, but it misses anything phrased differently.
        </p>
        <div className="space-y-1.5">
          {embedders.map((model) => (
            <ModelRow
              key={model.id}
              model={model}
              meta={model.source.kind === "provider" ? byKind.get(model.source.provider) : undefined}
              selected={current?.embeddingModelId === model.id}
              disabled={update.isPending}
              onSelect={() =>
                update.mutate({
                  // clicking the selected one clears it: an embedding model is optional
                  embeddingModelId: current?.embeddingModelId === model.id ? null : model.id,
                })
              }
            />
          ))}
          {embedders.length === 0 && !models.isLoading && (
            <p className="text-xs text-muted-foreground">
              No embeddings-capable model is registered. `nomic-embed-text` or `mxbai-embed-large` on your
              Ollama host is the usual choice.
            </p>
          )}
        </div>
        {/* a swap invalidates every stored vector — say so before the answers get worse */}
        {(context.data?.dimensions.length ?? 0) > 1 && (
          <p className="flex items-start gap-2 rounded-md border border-amber-500/60 bg-amber-500/10 p-2 text-[11px] text-amber-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The index holds vectors of {context.data!.dimensions.join(" and ")} dimensions. Re-index so every
            document is searchable with the model you picked.
          </p>
        )}
        <Stepper
          label="Passages per answer"
          description="How many documentation chunks are pasted into a turn. Zero switches retrieval off."
          value={current?.maxContextChunks ?? 0}
          max={40}
          disabled={update.isPending}
          onChange={(v) => update.mutate({ maxContextChunks: v })}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Data boundary</h4>
        <Toggle
          label="Allow hosted models"
          description="Off keeps every prompt on providers that run on your own infrastructure."
          value={current?.allowCloudModels ?? false}
          disabled={update.isPending}
          onChange={(v) => update.mutate({ allowCloudModels: v })}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Tools</h4>
        <Stepper
          label="Reads per answer"
          description="How many tool calls one turn may make. Zero turns tools off entirely."
          value={current?.maxToolCallsPerTurn ?? 0}
          max={20}
          disabled={update.isPending}
          onChange={(v) => update.mutate({ maxToolCallsPerTurn: v })}
        />
        <div className="space-y-1 rounded-md border border-border/60 p-2">
          <p className="text-[11px] text-muted-foreground">
            {(tools.data?.items.length ?? 0)} read-only tools available — nothing here can change state.
          </p>
          <div className="flex flex-wrap gap-1">
            {(tools.data?.items ?? []).map((tool) => (
              <span
                key={tool.name}
                title={tool.description}
                className="inline-flex items-center gap-1 rounded border border-border/60 px-1.5 py-0.5 text-[11px]"
              >
                <Wrench className="h-2.5 w-2.5 text-muted-foreground" />
                {tool.name}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Availability</h4>
        <Toggle
          label="Assistant enabled"
          description="Off closes every assistant route in this workspace except these settings and its health numbers."
          value={current?.enabled ?? true}
          disabled={update.isPending}
          onChange={(v) => update.mutate({ enabled: v })}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Retention</h4>
        <p className="text-[11px] text-muted-foreground">
          Conversations and their tool calls are kept forever unless you set a window. A sweep deletes
          anything older, and empties out the sessions it leaves behind.
        </p>
        <div className="flex flex-wrap gap-1">
          {RETENTION_CHOICES.map((choice) => (
            <Button
              key={choice.days}
              size="sm"
              variant={(current?.retentionDays ?? 0) === choice.days ? "default" : "outline"}
              className="h-7 px-2 text-[11px]"
              disabled={update.isPending}
              onClick={() => update.mutate({ retentionDays: choice.days })}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      </section>

      {error && (
        <p className="flex items-start gap-2 rounded-md border border-destructive/60 bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

function ModelRow({
  model,
  meta,
  selected,
  disabled,
  onSelect,
}: {
  model: Model;
  meta?: ModelProviderMeta;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const selfHosted = meta?.selfHosted ?? false;
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        "w-full rounded-md border p-2 text-left transition-colors disabled:opacity-60",
        selected ? "border-primary/60 bg-primary/10" : "border-border/60 hover:bg-muted/50",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="truncate text-xs font-medium">{model.name}</span>
        {selected && <Check className="h-3.5 w-3.5 text-primary" />}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <Badge
          variant="outline"
          className={selfHosted ? "border-emerald-500 text-emerald-500" : "border-amber-500 text-amber-500"}
        >
          {selfHosted ? <ServerCog className="mr-1 h-3 w-3" /> : <Cloud className="mr-1 h-3 w-3" />}
          {meta?.label ?? (model.source.kind === "provider" ? model.source.provider : model.source.kind)}
        </Badge>
        {model.source.kind === "provider" && (
          <span className="truncate text-[11px] text-muted-foreground">{model.source.modelId}</span>
        )}
      </div>
    </button>
  );
}

/** Bounded integer setting — the two the assistant exposes behave identically. */
function Stepper({
  label,
  description,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  value: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 p-2">
      <div className="space-y-0.5">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-[11px] text-muted-foreground">{description}</p>
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="outline"
          className="h-7 w-7"
          disabled={disabled || value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
        >
          <Minus className="h-3 w-3" />
        </Button>
        <span className="w-6 text-center text-xs font-medium">{value}</span>
        <Button
          size="icon"
          variant="outline"
          className="h-7 w-7"
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
}

function Toggle({
  label,
  description,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-border/60 p-2">
      <div className="space-y-0.5">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-[11px] text-muted-foreground">{description}</p>
      </div>
      <Button
        size="sm"
        variant={value ? "default" : "outline"}
        disabled={disabled}
        onClick={() => onChange(!value)}
      >
        {value ? "On" : "Off"}
      </Button>
    </div>
  );
}

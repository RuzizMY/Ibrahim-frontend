"use client";

import { useState } from "react";
import { AlertTriangle, Check, Loader2, ServerCog, Cloud, Minus, Plus, Wrench } from "lucide-react";
import { Pill, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  useAssistantContextStatus,
  useAssistantSettings,
  useAssistantTools,
  useUpdateAssistantSettings,
} from "@/hooks/api/useAssistant";
import { useModelProviders, useModels } from "@/hooks/api/useModels";
import type { Model, ModelProviderMeta } from "@/lib/api/endpoints/models";
import type { UpdateAssistantSettingsInput } from "@/lib/api/endpoints/assistant";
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

  /**
   * Edits are collected here and sent once, on Save.
   *
   * Every control used to PUT the moment it was touched, which made picking a
   * model and then correcting the pick two writes and two audit entries — and
   * made a half-configured state (a new model chosen, its tool budget not yet
   * raised) briefly the live one for anyone mid-conversation. A draft is also
   * the only way to abandon a change: with immediate writes, undo meant
   * remembering the old value yourself.
   *
   * A key present with `undefined` is impossible here — `set` always writes a
   * value, and `null` is a real one (it means "follow the deployment" for the
   * clamps, "no embedding model" for that field) — so `!== undefined` is a safe
   * test for "the draft has an opinion about this field".
   */
  const [draft, setDraft] = useState<UpdateAssistantSettingsInput>({});
  const [saved, setSaved] = useState(false);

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

  /** the draft's answer if it has one, otherwise what the server holds */
  const value = <K extends keyof UpdateAssistantSettingsInput>(key: K): UpdateAssistantSettingsInput[K] =>
    draft[key] !== undefined ? draft[key] : (current?.[key] as UpdateAssistantSettingsInput[K]);

  const set = <K extends keyof UpdateAssistantSettingsInput>(key: K, next: UpdateAssistantSettingsInput[K]) => {
    setSaved(false);
    setDraft((prev) => ({ ...prev, [key]: next }));
  };

  const dirty = Object.keys(draft).length > 0;

  const save = () => {
    if (!dirty) return;
    void update
      .mutateAsync(draft)
      // cleared only after the server accepted it: a rejected save must keep the
      // edits on screen, or the person loses what they typed to an error message
      .then(() => {
        setDraft({});
        setSaved(true);
      })
      .catch(() => {});
  };

  return (
    <div className="space-y-5 p-4 text-[13px]">
      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium text-foreground">Assistant model</h4>
          {(models.isLoading || providers.isLoading) && <Loader2 className="size-3.5 animate-spin" />}
        </header>

        {eligible.length === 0 && !models.isLoading && (
          <p className="text-xs text-fg-subtle">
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
              selected={value("defaultModelId") === model.id}
              disabled={update.isPending}
              onSelect={() => set("defaultModelId", model.id)}
            />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium text-foreground">Embedding model</h4>
          {context.data && (
            <StatusPill
              status={
                context.data.retrieval === "vector"
                  ? "ok"
                  : context.data.retrieval === "lexical"
                    ? "warn"
                    : "neutral"
              }
            >
              {context.data.retrieval === "vector"
                ? "semantic"
                : context.data.retrieval === "lexical"
                  ? "keyword only"
                  : "retrieval off"}
            </StatusPill>
          )}
        </header>
        <p className="text-[11px] text-fg-subtle">
          Turns your documentation into vectors so the assistant can find the right passage. Without one it
          falls back to keyword matching — usable, but it misses anything phrased differently.
        </p>
        <div className="space-y-1.5">
          {embedders.map((model) => (
            <ModelRow
              key={model.id}
              model={model}
              meta={model.source.kind === "provider" ? byKind.get(model.source.provider) : undefined}
              selected={value("embeddingModelId") === model.id}
              disabled={update.isPending}
              onSelect={() =>
                // clicking the selected one clears it: an embedding model is optional
                set("embeddingModelId", value("embeddingModelId") === model.id ? null : model.id)
              }
            />
          ))}
          {embedders.length === 0 && !models.isLoading && (
            <p className="text-xs text-fg-subtle">
              No embeddings-capable model is registered. `nomic-embed-text` or `mxbai-embed-large` on your
              Ollama host is the usual choice.
            </p>
          )}
        </div>
        {/* a swap invalidates every stored vector — say so before the answers get worse */}
        {(context.data?.dimensions.length ?? 0) > 1 && (
          <p className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-[11px] text-warn">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            The index holds vectors of {context.data!.dimensions.join(" and ")} dimensions. Re-index so every
            document is searchable with the model you picked.
          </p>
        )}
        <Stepper
          label="Passages per answer"
          description="How many documentation chunks are pasted into a turn. Zero switches retrieval off."
          value={value("maxContextChunks") ?? 0}
          max={40}
          disabled={update.isPending}
          onChange={(v) => set("maxContextChunks", v)}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium text-foreground">Data boundary</h4>
        <Toggle
          label="Allow hosted models"
          description="Off keeps every prompt on providers that run on your own infrastructure."
          value={value("allowCloudModels") ?? false}
          disabled={update.isPending}
          onChange={(v) => set("allowCloudModels", v)}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium text-foreground">Tools</h4>
        <Stepper
          label="Reads per answer"
          description="How many tool calls one turn may make. Zero turns tools off entirely."
          value={value("maxToolCallsPerTurn") ?? 0}
          max={20}
          disabled={update.isPending}
          onChange={(v) => set("maxToolCallsPerTurn", v)}
        />
        <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-2.5">
          <p className="text-[11px] text-fg-subtle">
            {(tools.data?.items.length ?? 0)} read-only tools available — nothing here can change state.
          </p>
          <div className="flex flex-wrap gap-1">
            {(tools.data?.items ?? []).map((tool) => (
              <Pill key={tool.name} title={tool.description} className="gap-1 px-2 text-[11px]">
                <Wrench className="size-2.5 text-fg-subtle" />
                {tool.name}
              </Pill>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium text-foreground">
          How much of a result the model sees
        </h4>
        {/* These three were deployment-wide env values only. They are still the
            default — a workspace that never touches this section behaves exactly
            as it did — but a workspace whose model has a bigger context window
            can raise them without every other workspace on the same server
            moving with it. */}
        <OverrideField
          label="Longest single value"
          description="Characters of any one string in a tool result before it is cut with a marker. Log lines and stack traces are what this is about."
          unit="chars"
          min={100}
          max={20000}
          value={value("toolStringLimit") ?? null}
          fallback={current?.deploymentDefaults?.stringLimit}
          disabled={update.isPending}
          onChange={(v) => set("toolStringLimit", v)}
        />
        <OverrideField
          label="Rows per tool"
          description="Hard ceiling on how many rows one read may return, whatever the model asked for. The model is told how many were dropped."
          unit="rows"
          min={1}
          max={1000}
          value={value("maxToolResultRows") ?? null}
          fallback={current?.deploymentDefaults?.maxResults}
          disabled={update.isPending}
          onChange={(v) => set("maxToolResultRows", v)}
        />
        <OverrideField
          label="Total result bytes per answer"
          description="Budget shared by every tool call in one turn. Raise it only as far as the model's context window can actually take."
          unit="bytes"
          min={1000}
          max={200000}
          value={value("maxToolOutputBytes") ?? null}
          fallback={current?.deploymentDefaults?.maxOutputBytes}
          disabled={update.isPending}
          onChange={(v) => set("maxToolOutputBytes", v)}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium text-foreground">Availability</h4>
        <Toggle
          label="Assistant enabled"
          description="Off closes every assistant route in this workspace except these settings and its health numbers."
          value={value("enabled") ?? true}
          disabled={update.isPending}
          onChange={(v) => set("enabled", v)}
        />
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium text-foreground">Retention</h4>
        <p className="text-[11px] text-fg-subtle">
          Conversations and their tool calls are kept forever unless you set a window. A sweep deletes
          anything older, and empties out the sessions it leaves behind.
        </p>
        <div className="flex flex-wrap gap-1">
          {RETENTION_CHOICES.map((choice) => (
            <button
              key={choice.days}
              type="button"
              aria-pressed={(value("retentionDays") ?? 0) === choice.days}
              className={cn(
                "rounded-md px-2 py-1 text-xs transition-colors duration-200 disabled:opacity-50",
                (value("retentionDays") ?? 0) === choice.days
                  ? "bg-elev-3 text-foreground"
                  : "text-fg-subtle hover:text-foreground",
              )}
              disabled={update.isPending}
              onClick={() => set("retentionDays", choice.days)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <p className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      )}

      {/* Sticky, because the sections above are taller than the drawer: an edit
          made at the top must not need a scroll to find the button that commits
          it. It only appears once there is something to commit. */}
      {dirty && (
        <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
          <span className="flex-1 text-[11px] text-fg-subtle">
            {Object.keys(draft).length} unsaved change{Object.keys(draft).length === 1 ? "" : "s"}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-[11px]"
            disabled={update.isPending}
            onClick={() => setDraft({})}
          >
            Discard
          </Button>
          <Button size="sm" className="h-7 text-[11px]" disabled={update.isPending} onClick={save}>
            {update.isPending ? <Loader2 className="size-3.5 animate-spin" /> : "Save changes"}
          </Button>
        </div>
      )}
      {saved && !dirty && (
        <p className="flex items-center gap-2 text-[11px] text-ok">
          <Check className="size-3.5" />
          Settings saved.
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
        "w-full rounded-lg border p-2.5 text-left transition-colors duration-200 disabled:opacity-60",
        selected ? "border-border-strong bg-elev-3" : "border-border bg-elev-2 hover:border-border-strong",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="truncate text-xs font-medium text-foreground">{model.name}</span>
        {selected && <Check className="ml-auto size-3.5 text-primary" />}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <StatusPill status={(selfHosted ? "ok" : "warn") satisfies Status} className="gap-1">
          {selfHosted ? <ServerCog className="size-3" /> : <Cloud className="size-3" />}
          {meta?.label ?? (model.source.kind === "provider" ? model.source.provider : model.source.kind)}
        </StatusPill>
        {model.source.kind === "provider" && (
          <span className="truncate text-[11px] text-fg-subtle">{model.source.modelId}</span>
        )}
      </div>
    </button>
  );
}

/** Bounded integer setting — the two the assistant exposes behave identically. */
/**
 * A number that may be the deployment's or the workspace's own.
 *
 * `null` is not zero and must never render as one: it means "whatever this
 * server is configured for", so the inherited value is shown as the number it
 * actually resolves to, with the server named as its source. Overriding starts
 * from that number rather than from blank, because the useful edit is almost
 * always "a bit more than the default", and "Use server default" is the only way
 * back — an empty box would be ambiguous between clearing and mid-typing.
 */
function OverrideField({
  label,
  description,
  unit,
  min,
  max,
  value,
  fallback,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  /** null = inheriting the deployment value */
  value: number | null;
  /** what inheriting resolves to; undefined while settings are still loading */
  fallback?: number;
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inherited = value === null;
  const shown = value ?? fallback;

  const commit = (raw: string) => {
    setDraft(null);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.round(Math.min(max, Math.max(min, parsed)));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-elev-2 p-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium text-foreground">{label}</p>
          <p className="text-[11px] text-fg-subtle">{description}</p>
        </div>
        {inherited ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 text-[11px]"
            disabled={disabled || shown === undefined}
            onClick={() => onChange(shown ?? min)}
          >
            Override
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 text-[11px]"
            disabled={disabled}
            onClick={() => {
              setDraft(null);
              onChange(null);
            }}
          >
            Use server default
          </Button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {inherited ? (
          <Pill className="gap-1 px-2 tabular-nums text-[11px]">
            <ServerCog className="size-3 text-fg-subtle" />
            {shown === undefined ? "server default" : `${shown.toLocaleString()} ${unit} · server default`}
          </Pill>
        ) : (
          <>
            <input
              type="number"
              min={min}
              max={max}
              disabled={disabled}
              value={draft ?? String(value)}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={(e) => commit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="h-7 w-28 rounded-md border border-border bg-elev-3 px-2 tabular-nums text-xs"
            />
            <span className="text-[11px] text-fg-subtle">
              {unit} · {min.toLocaleString()}–{max.toLocaleString()}
              {fallback !== undefined && ` · server uses ${fallback.toLocaleString()}`}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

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
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elev-2 p-2.5">
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-[11px] text-fg-subtle">{description}</p>
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="outline"
          className="size-7"
          disabled={disabled || value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
        >
          <Minus className="size-3" />
        </Button>
        <span className="w-6 text-center tabular-nums text-xs font-medium text-foreground">{value}</span>
        <Button
          size="icon"
          variant="outline"
          className="size-7"
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus className="size-3" />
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
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 p-2.5">
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-[11px] text-fg-subtle">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-elev-2 p-0.5">
        {[true, false].map((option) => (
          <button
            key={String(option)}
            type="button"
            aria-pressed={value === option}
            disabled={disabled}
            onClick={() => {
              if (value !== option) onChange(!value);
            }}
            className={cn(
              "rounded px-2 py-0.5 text-[11px] transition-colors duration-200 disabled:opacity-50",
              value === option ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {option ? "On" : "Off"}
          </button>
        ))}
      </div>
    </div>
  );
}

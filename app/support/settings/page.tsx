"use client";

// PLAN_10 Phase 8 — workspace support policy: how long support data is kept, and
// whether unsigned provider webhooks are accepted at all.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryState } from "@/components/api/QueryState";
import { Frame, Panel, StatusPill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { UpdateSupportSettingsInput } from "@/lib/api/endpoints/support";
import {
  useSupportChannels,
  useSupportSettings,
  useUpdateSupportSettings,
} from "@/hooks/api/useSupport";
import { CHANNEL_LABEL, Notice, SupportHeader, useWorkspaceSlug } from "@/components/support/shared";
import { useModelProviders, useModels } from "@/hooks/api/useModels";
import { useAssistantSettings } from "@/hooks/api/useAssistant";

/** Days input where 0 means "keep forever" — spelled out, never left as a bare 0. */
function RetentionField({
  id,
  label,
  description,
  value,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <p className="text-[11px] text-fg-subtle">{description}</p>
      <div className="flex items-center gap-3">
        <Input
          id={id}
          type="number"
          min={0}
          max={3650}
          value={String(value)}
          onChange={(e) => onChange(Math.max(0, Math.min(3650, Number(e.target.value) || 0)))}
          className="w-32 tabular-nums"
        />
        <span className="tabular-nums text-xs text-muted-foreground">
          {value === 0 ? "kept forever" : `deleted after ${value} day${value === 1 ? "" : "s"}`}
        </span>
      </div>
    </div>
  );
}

/** One selectable model (or the "inherit the assistant default" row). */
function ModelChoice({
  label,
  hint,
  selected,
  onSelect,
}: {
  label: string;
  hint: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={
        "flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors duration-200 " +
        (selected
          ? "border-border-strong bg-elev-3"
          : "border-border hover:border-border-strong hover:bg-elev-3")
      }
    >
      <div className="min-w-0">
        <p className={"truncate text-[13px] " + (selected ? "text-foreground" : "text-muted-foreground")}>{label}</p>
        <p className="truncate text-[11px] text-fg-subtle">{hint}</p>
      </div>
      {selected && (
        <StatusPill status="ok" className="w-[74px] justify-center">
          in use
        </StatusPill>
      )}
    </button>
  );
}

export default function SupportSettingsPage() {
  const settingsQuery = useSupportSettings();
  const channelsQuery = useSupportChannels();
  const update = useUpdateSupportSettings();
  const models = useModels();
  const providers = useModelProviders();
  const assistant = useAssistantSettings();

  const settings = settingsQuery.data;
  const [draft, setDraft] = useState<UpdateSupportSettingsInput>({});

  useEffect(() => {
    setDraft({});
  }, [settings?.updatedAt]);

  const value = <K extends keyof UpdateSupportSettingsInput>(key: K): UpdateSupportSettingsInput[K] =>
    draft[key] !== undefined ? draft[key] : (settings?.[key] as UpdateSupportSettingsInput[K]);

  const set = <K extends keyof UpdateSupportSettingsInput>(key: K, next: UpdateSupportSettingsInput[K]) =>
    setDraft((prev) => ({ ...prev, [key]: next }));

  const dirty = Object.keys(draft).length > 0;

  const save = () =>
    void update
      .mutateAsync(draft)
      .then(() => {
        setDraft({});
        toast.success("Support settings saved");
      })
      .catch((err) => toast.error(isApiError(err) ? err.message : "Save failed"));

  const channels = channelsQuery.data?.items ?? [];
  const unverified = channels.filter((c) => c.signatureVerified === false);

  // The same eligibility rule the assistant applies: provider-backed and the
  // provider has a chat API. Anything else cannot answer a triage prompt.
  const providerMeta = new Map((providers.data?.items ?? []).map((p) => [p.kind, p]));
  const chatModels = (models.data?.items ?? []).filter(
    (m) => m.source.kind === "provider" && (providerMeta.get(m.source.provider)?.supportsChat ?? false),
  );
  const selectedModelId = (value("supportModelId") as string | null | undefined) ?? null;
  const assistantDefault = chatModels.find((m) => m.id === assistant.data?.defaultModelId);
  const slug = useWorkspaceSlug();

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · settings"
        title="Support settings"
        description="Retention windows and inbound webhook policy for this workspace."
        actions={
          dirty && (
            <Button size="sm" onClick={save} disabled={update.isPending}>
              {update.isPending ? <Loader2 className="size-4 animate-spin" /> : "Save changes"}
            </Button>
          )
        }
      />

      <QueryState
        isLoading={settingsQuery.isLoading}
        isError={settingsQuery.isError}
        error={settingsQuery.error}
        onRetry={() => settingsQuery.refetch()}
      >
        {settings && (
          <Frame crumbs={[slug, "support", "settings"]} right={dirty ? <StatusPill status="warn">unsaved</StatusPill> : undefined}>
            <div className="grid gap-3 lg:grid-cols-2">
              <Panel title="Data retention" icon={<Trash2 />}>
                <div className="space-y-5">
                  <p className="text-[13px] text-muted-foreground">
                    Both windows default to keeping everything. A support history is evidence in disputes
                    and incident reviews, so nothing is deleted until you say so — and when a sweep does
                    delete something, it writes an audit entry.
                  </p>
                  <RetentionField
                    id="evidence-retention"
                    label="Technical evidence"
                    description="Browser diagnostic reports, screenshots and stored payloads. The case, its conversation and its timeline are untouched."
                    value={Number(value("evidenceRetentionDays") ?? 0)}
                    onChange={(next) => set("evidenceRetentionDays", next)}
                  />
                  <RetentionField
                    id="case-retention"
                    label="Closed cases"
                    description="Whole cases — conversation, timeline, tasks, links and evidence. Only closed and cancelled cases are ever eligible; an open case is live work however old."
                    value={Number(value("closedCaseRetentionDays") ?? 0)}
                    onChange={(next) => set("closedCaseRetentionDays", next)}
                  />
                  {(Number(value("closedCaseRetentionDays") ?? 0) > 0 ||
                    Number(value("evidenceRetentionDays") ?? 0) > 0) && (
                    <Notice>
                      Deletion is permanent and runs on a schedule, not only on save. Anything already
                      past the window goes on the next sweep.
                    </Notice>
                  )}
                </div>
              </Panel>

              <Panel title="Inbound webhook security" icon={<ShieldCheck />}>
                <div className="space-y-4">
                  <p className="text-[13px] text-muted-foreground">
                    A webhook URL proves the caller knows a link. A signature proves they hold the
                    provider&apos;s secret and that the body is unaltered.
                  </p>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Require signed webhooks</Label>
                      <p className="mt-1 text-[11px] text-fg-subtle">
                        Refuse deliveries on channels that carry no verifiable signature. Channels that
                        do have a signing secret are always verified, whether or not this is on.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-primary"
                      checked={Boolean(value("requireWebhookSignature"))}
                      onChange={(e) => set("requireWebhookSignature", e.target.checked)}
                    />
                  </div>

                  {unverified.length > 0 ? (
                    <Notice>
                      <p className="font-medium">
                        {unverified.length} channel{unverified.length === 1 ? "" : "s"} would be refused
                      </p>
                      <ul className="mt-1.5 space-y-1 text-muted-foreground">
                        {unverified.map((channel) => (
                          <li key={channel.id}>
                            · {channel.name} ({CHANNEL_LABEL[channel.kind] ?? channel.kind}) — add{" "}
                            <code className="font-mono text-foreground">{channel.signingSecretKey}</code> to its
                            connector
                          </li>
                        ))}
                      </ul>
                      <Link href="/support/channels" className="mt-1.5 inline-block underline">
                        Open channels
                      </Link>
                    </Notice>
                  ) : (
                    <StatusPill status="ok">every channel can be verified</StatusPill>
                  )}
                </div>
              </Panel>

              <Panel className="lg:col-span-2" title="AI model for support analysis" icon={<Bot />}>
                <div className="space-y-2">
                  <p className="pb-1 text-[13px] text-muted-foreground">
                    Triage, case summaries, correlation and knowledge drafts run on this model —
                    including the ones a workflow&apos;s support action fires. Everything else stays the
                    assistant&apos;s: the kill switch, the self-hosted-only rule and the vaulted
                    credential.
                  </p>
                  {models.isLoading || providers.isLoading ? (
                    <Loader2 className="size-4 animate-spin text-fg-subtle" />
                  ) : chatModels.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No chat-capable model is registered.{" "}
                      <Link href="/models/new" className="underline">
                        Register one
                      </Link>{" "}
                      — an Ollama or OpenAI-compatible endpoint is enough.
                    </p>
                  ) : (
                    <>
                      <ModelChoice
                        label="Use the assistant default"
                        hint={
                          assistantDefault
                            ? `Currently ${assistantDefault.name}`
                            : assistant.data?.defaultModelId
                              ? "The assistant default is set to a model that cannot chat"
                              : "No assistant default is set — support analysis will fail until one is"
                        }
                        selected={!selectedModelId}
                        onSelect={() => set("supportModelId", null)}
                      />
                      {chatModels.map((model) => (
                        <ModelChoice
                          key={model.id}
                          label={model.name}
                          hint={
                            model.source.kind === "provider"
                              ? `${providerMeta.get(model.source.provider)?.label ?? model.source.provider} · ${model.source.modelId}`
                              : ""
                          }
                          selected={selectedModelId === model.id}
                          onSelect={() => set("supportModelId", model.id)}
                        />
                      ))}
                    </>
                  )}
                  {!assistant.isLoading && assistant.data?.enabled === false && (
                    <Notice>
                      The assistant is switched off for this workspace, so no support analysis runs
                      whichever model is picked here.{" "}
                      <Link href="/assistant" className="underline">
                        Assistant settings
                      </Link>
                    </Notice>
                  )}
                </div>
              </Panel>
            </div>
          </Frame>
        )}
      </QueryState>
    </div>
  );
}

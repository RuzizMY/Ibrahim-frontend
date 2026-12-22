"use client";

// Retention for the data stream behind a `.ds-` backing index. A per-index edit dies at
// rollover, so this writes where the stream keeps it: data stream lifecycle on
// Elasticsearch ≥ 8.14, otherwise an ILM policy named in the stream's index template (and
// on its current backing indices). The server picks — this card only says which.

import { useState } from "react";
import { AlertTriangle, Clock, Infinity as InfinityIcon, Loader2, Save } from "lucide-react";

import { toast } from "@/components/api/toast";
import { confirmAction, Notice, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useEsDataStreamRetention,
  useUpdateEsDataStreamRetention,
} from "@/hooks/api/useEsIndexAdmin";
import { isApiError } from "@/lib/api";

const PRESETS = ["7d", "30d", "90d", "365d"];
const DURATION = /^\d+(ms|s|m|h|d)$/;
const UNIT_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** an ES duration in ms, or null when it is not one we can read */
function durationMs(v: string | null | undefined): number | null {
  const m = v?.trim().match(/^(\d+)(ms|s|m|h|d)$/);
  return m ? Number(m[1]) * UNIT_MS[m[2]] : null;
}

export function DataStreamRetention({ sourceId, index }: { sourceId: string; index: string }) {
  const query = useEsDataStreamRetention(sourceId, index);
  const save = useUpdateEsDataStreamRetention(sourceId, index);
  const info = query.data;

  // null = untouched, so the field follows what the cluster reports after a save
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? info?.retention ?? "";
  const setValue = (v: string) => setDraft(v);

  const trimmed = value.trim();
  const invalid = trimmed !== "" && !DURATION.test(trimmed);
  const dirty = (info?.retention ?? "") !== trimmed;

  const apply = async (retention: string | null) => {
    const stream = info?.dataStream ?? index;
    if (retention === null) {
      const ok = await confirmAction({
        title: `Keep ${stream} forever?`,
        description: "Backing indices of this stream stop being deleted, so it keeps growing until data is removed by hand.",
        confirmLabel: "Keep forever",
      });
      if (!ok) return;
    } else {
      // Shorter (or from "kept forever" to any limit) deletes data that exists now;
      // when either side cannot be read, assume it does.
      const next = durationMs(retention);
      const prev = info?.retention ? durationMs(info.retention) : Infinity;
      const shortens = next === null || prev === null || next < prev;
      const ok = shortens
        ? await confirmAction({
            title: `Shorten retention on ${stream} to ${retention}?`,
            description: `Backing indices that rolled over more than ${retention} ago are deleted, including ones that exist now. Deleted indices cannot be recovered.`,
            confirmLabel: "Apply retention",
            tone: "danger",
            typed: stream,
          })
        : await confirmAction({
            title: `Set retention on ${stream} to ${retention}?`,
            description: `Backing indices are deleted ${retention} after they roll over, instead of ${info?.retention}.`,
            confirmLabel: "Apply retention",
          });
      if (!ok) return;
    }
    try {
      const res = await save.mutateAsync(retention);
      setDraft(null);
      toast.success(
        res.dataStream,
        retention ? `Backing indices are deleted ${retention} after rollover` : "Kept forever",
      );
      for (const w of res.warnings) toast.error(w);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update retention");
    }
  };

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Reading data stream retention…
      </div>
    );
  }
  if (query.isError || !info) {
    return (
      <Notice tone="error" icon={<AlertTriangle />}>
        {isApiError(query.error) ? query.error.message : "Could not read the data stream"}
      </Notice>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Clock className="size-3.5 text-fg-subtle" />
        <span className="text-[13px] font-medium text-foreground">Data stream retention</span>
        <Pill className="text-primary">{info.dataStream}</Pill>
        <Pill className="tabular-nums">
          {info.backingIndices} backing {info.backingIndices === 1 ? "index" : "indices"}
        </Pill>
        <Pill>
          {info.mechanism === "dsl"
            ? "data stream lifecycle"
            : info.mechanism === "ilm"
              ? `ILM · ${info.ilmPolicy}`
              : "unmanaged"}
        </Pill>
      </div>

      <p className="text-xs text-muted-foreground">
        {info.mechanism === "none"
          ? "Nothing expires — documents are kept until deleted by hand."
          : info.retention
            ? `Backing indices are deleted ${info.retention} after they roll over.`
            : "Managed, but nothing is deleted — kept forever."}
      </p>

      {info.system ? (
        <Notice tone="info">This is a system data stream; Elasticsearch manages its retention.</Notice>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="30d"
              aria-label="Retention"
              className="w-28 text-sm tabular-nums"
            />
            {PRESETS.map((p) => (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={trimmed === p ? "secondary" : "ghost"}
                onClick={() => setValue(p)}
              >
                {p}
              </Button>
            ))}
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={save.isPending || (info.mechanism !== "none" && !info.retention)}
                onClick={() => void apply(null)}
              >
                <InfinityIcon className="size-3.5" /> Keep forever
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!trimmed || invalid || !dirty || save.isPending}
                onClick={() => void apply(trimmed)}
              >
                {save.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                Apply to stream
              </Button>
            </div>
          </div>
          {invalid && <p className="text-[11px] text-error">Use an ES duration like 30d, 12h or 90m.</p>}

          <p className="text-[11px] leading-snug text-fg-subtle">
            {info.writeMechanism === "dsl"
              ? "Written as the stream's data stream lifecycle — every future backing index inherits it."
              : `${
                  info.dslSupported
                    ? "This stream is on ILM, so"
                    : `Elasticsearch ${info.esVersion ?? ""} has no data stream lifecycle (needs ${info.minDslVersion}), so`
                } retention is written as the ILM policy ${
                  info.ilmPolicyOwned && info.ilmPolicy ? info.ilmPolicy : `${info.dataStream}-retention`
                } (rollover + delete), set on index template ${info.template ?? "—"} and on the current backing indices.`}{" "}
            Shortening it deletes backing indices already older than the new value. Admin only.
          </p>
          {info.writeMechanism === "ilm" && info.templateManaged && (
            <Notice tone="warn" icon={<AlertTriangle />}>
              {info.template} is an Elastic-managed template — a stack upgrade can reinstall it and drop
              the policy. Re-apply after upgrading.
            </Notice>
          )}
        </>
      )}
    </div>
  );
}

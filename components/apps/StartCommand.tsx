"use client";

// The start command and port, editable after the first deploy. Both are baked
// into the stored "Prepare container image" step, so saving one also rewrites
// that step server-side (`imageStep` on the PATCH answer) — this file is the one
// place that turns that answer into words, for the overview row and the
// Settings section alike.

import { useState } from "react";
import Link from "next/link";
import { Info, Loader2, Pencil, Save, TriangleAlert } from "lucide-react";
import { Notice } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/api/toast";
import { useUpdateApplication } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { Application, AppConfig, ImageStepSync } from "@/lib/api/endpoints/applications";

/** What a save did to the image the next build makes, in one sentence. */
export function imageStepMessage(sync: ImageStepSync | undefined): { ok: boolean; text: string } {
  switch (sync?.status) {
    case "updated":
      return { ok: true, text: "Pipeline updated — the next build makes an image with it." };
    case "deferred":
      return { ok: true, text: "The first deploy builds the pipeline with it." };
    case "skipped":
      if (sync.reason === "hand_edited") {
        return {
          ok: false,
          text: "Saved, but the pipeline's Dockerfile was edited by hand, so it was left alone — change its CMD on the Pipeline tab.",
        };
      }
      if (sync.reason === "no_image_step") {
        return {
          ok: false,
          text: "Saved. This app builds no generated image (its own Dockerfile, or it runs outside a container), so the pipeline is unchanged.",
        };
      }
      return { ok: true, text: "Saved." };
    default:
      return { ok: true, text: "Saved — takes effect on the next build." };
  }
}

/**
 * `vite preview` listens on 4173 and on localhost only, so the server adds
 * `--host 0.0.0.0 --port <port> --strictPort` when it writes the image
 * (`reachableViteStart`). Said here so the flags in the build log are not a
 * surprise — the stored command stays as typed.
 */
export function viteHostHint(framework: string | null | undefined, start: string): boolean {
  return framework === "vite" && /\b(vite\s+preview|run\s+preview|pnpm\s+preview|yarn\s+preview|bun\s+preview)\b/.test(start) && !/--host\b/.test(start);
}

function useSaveConfig(appId: string, config: AppConfig) {
  const update = useUpdateApplication();
  const save = async (patch: Partial<AppConfig>): Promise<ImageStepSync | undefined | null> => {
    try {
      // config is replaced whole by the PATCH, so the rest rides along
      const res = await update.mutateAsync({ id: appId, body: { config: { ...config, ...patch } } });
      const msg = imageStepMessage(res.imageStep);
      if (msg.ok) toast.success(msg.text);
      else toast.error(msg.text);
      return res.imageStep;
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save");
      return null;
    }
  };
  return { save, pending: update.isPending };
}

/** The overview's "Start" row: read, then edit in place. */
export function StartCommandRow({ app }: { app: Application }) {
  const { save, pending } = useSaveConfig(app.id, app.config);
  const [draft, setDraft] = useState<string | null>(null);
  const stored = app.config.startCommand ?? "";
  const framework = app.detected.framework ?? app.repo?.framework;

  if (draft === null) {
    return (
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-fg-subtle">Start</span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[11px] tabular-nums text-foreground">{stored || "—"}</span>
          <button
            type="button"
            aria-label="Change start command"
            className="shrink-0 text-fg-subtle hover:text-foreground"
            onClick={() => setDraft(stored)}
          >
            <Pencil className="size-3" />
          </button>
        </span>
      </div>
    );
  }

  const commit = async () => {
    if (draft.trim() === stored) return setDraft(null);
    if ((await save({ startCommand: draft.trim() || null })) !== null) setDraft(null);
  };

  return (
    <div className="space-y-1.5">
      <span className="text-fg-subtle">Start</span>
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          value={draft}
          placeholder="npm start"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void commit();
            if (e.key === "Escape") setDraft(null);
          }}
          className="h-6 min-w-0 flex-1 px-1.5 font-mono text-[11px]"
        />
        <Button size="sm" className="h-6 px-2 text-xs" disabled={pending} onClick={() => void commit()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </div>
      {viteHostHint(framework, draft) && <ViteHint />}
    </div>
  );
}

function ViteHint() {
  return (
    <Notice tone="info" icon={<Info />}>
      The image starts it with <code className="font-mono">--host 0.0.0.0 --port &lt;port&gt; --strictPort</code>,
      so the health check can reach it. Nothing to add here.
    </Notice>
  );
}

const lbl = "text-[11px] font-normal text-fg-subtle";

/**
 * Settings → Run: the start command and the port, saved together. Keyed on the
 * stored values, so a save (or an edit from the overview) resets the draft.
 */
export function RunCommandSettings({ app }: { app: Application }) {
  // outlives the remount, so "left alone" is still on screen after the save
  const [last, setLast] = useState<ImageStepSync | undefined>();
  return (
    <RunCommandForm
      key={`${app.config.startCommand ?? ""}|${app.config.port ?? ""}`}
      app={app}
      last={last}
      onSaved={setLast}
    />
  );
}

function RunCommandForm({
  app,
  last,
  onSaved,
}: {
  app: Application;
  last: ImageStepSync | undefined;
  onSaved: (sync: ImageStepSync | undefined) => void;
}) {
  const { save, pending } = useSaveConfig(app.id, app.config);
  const [start, setStart] = useState(app.config.startCommand ?? "");
  const [port, setPort] = useState(app.config.port ? String(app.config.port) : "");

  const portNum = port ? Number(port) : null;
  const portValid = portNum === null || (Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535);
  const dirty = start.trim() !== (app.config.startCommand ?? "") || portNum !== (app.config.port ?? null);
  const framework = app.detected.framework ?? app.repo?.framework;

  const submit = async () => {
    const res = await save({ startCommand: start.trim() || null, port: portNum });
    if (res !== null) onSaved(res);
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
        <div className="space-y-1.5">
          <Label className={lbl}>Start command</Label>
          <Input
            value={start}
            placeholder="npm start"
            className="font-mono text-xs"
            onChange={(e) => setStart(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label className={lbl}>Port</Label>
          <Input
            value={port}
            inputMode="numeric"
            className="text-sm tabular-nums"
            onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
          />
        </div>
      </div>
      {viteHostHint(framework, start) && <ViteHint />}
      {last?.status === "skipped" && last.reason === "hand_edited" && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          The pipeline&apos;s Dockerfile was edited by hand, so it still runs the old command.{" "}
          <Link href={`/apps/${app.id}/pipeline`} className="underline underline-offset-2">
            Edit the “Prepare container image” step
          </Link>{" "}
          to match.
        </Notice>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-fg-subtle">
          Saving rewrites the generated Dockerfile in the pipeline. The running version keeps its command until the next
          build.
        </p>
        <Button size="sm" disabled={!dirty || !portValid || pending} onClick={() => void submit()}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save
        </Button>
      </div>
    </div>
  );
}

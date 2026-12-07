"use client";

// docs/ANALYTICS.md R4 — the session replay player beside a session's timeline.
//
// Nothing here renders a recording into this page. The recording is rebuilt inside
// `public/rum/player.html`, a separate document whose CSP allows only its own bundled script
// (by hash) and no network at all, and rrweb rebuilds it again inside an iframe sandboxed
// without `allow-scripts`. This component fetches the segments (an audited, short-lived
// grant), decodes them, and posts the events in. A recorded `<script>` or `onerror=` cannot
// run in the reader's browser: lib/rum-replay-exit.test.ts proves it in real Chromium.
//
// No `sandbox` attribute on the frame on purpose: an opaque-origin player would make rrweb's
// own inner frame opaque too, and rrweb has to reach into that frame to rebuild the page.
// The CSP is what holds; the inner sandbox is the second layer.

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { Lock, Pause, Play, ShieldAlert, Video } from "lucide-react";
import { EmptyState, Meta, Notice, Panel } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRumReplay } from "@/hooks/api/useRum";
import { isApiError } from "@/lib/api/errors";
import { STOP_REASON, stopMarker } from "@/lib/rum-replay";
import { fmtMs } from "./shared";

export interface ReplayHandle {
  /** jump the player to an absolute time (epoch ms); opens nothing that is not open */
  seek: (at: number) => void;
}

const SPEEDS = ["1", "2", "4", "8"];

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function ReplayPlayer({
  appId,
  sessionId,
  info,
  onTime,
  ref,
}: {
  appId: string;
  sessionId: string;
  info: { segments: number; bytes: number; canView: boolean } | undefined;
  /** the playhead, so the timeline can follow it */
  onTime?: (at: number | null) => void;
  ref?: Ref<ReplayHandle>;
}) {
  const [open, setOpen] = useState(false);
  const q = useRumReplay(appId, sessionId, open);
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [meta, setMeta] = useState<{ startTime: number; endTime: number } | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("1");
  const [playerError, setPlayerError] = useState<string | null>(null);

  const post = useCallback((msg: object) => {
    frame.current?.contentWindow?.postMessage(msg, window.location.origin);
  }, []);

  useImperativeHandle(ref, () => ({ seek: (t: number) => meta && post({ type: "seek", at: t }) }), [meta, post]);

  // only the player frame, from this origin, is listened to
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin || ev.source !== frame.current?.contentWindow) return;
      const m = ev.data as { type?: string; at?: number; playing?: boolean; startTime?: number; endTime?: number; message?: string };
      if (m.type === "ready") setReady(true);
      else if (m.type === "meta" && typeof m.startTime === "number" && typeof m.endTime === "number")
        setMeta({ startTime: m.startTime, endTime: m.endTime });
      else if (m.type === "time" && typeof m.at === "number") setAt(m.at);
      else if (m.type === "state") setPlaying(!!m.playing);
      else if (m.type === "error") setPlayerError(String(m.message ?? "The recording could not be played"));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (ready && q.data) post({ type: "load", events: q.data.events });
  }, [ready, q.data, post]);

  useEffect(() => {
    onTime?.(open ? at : null);
  }, [at, open, onTime]);

  const markers = useMemo(() => {
    if (!q.data || !meta) return [];
    const span = Math.max(1, meta.endTime - meta.startTime);
    const pos = (t: number) => Math.min(100, Math.max(0, ((t - meta.startTime) / span) * 100));
    const segs = q.data.manifest.segments;
    const missing = new Set([...q.data.manifest.gaps, ...q.data.unreadable]);
    const out: { left: number; label: string; tone: "warn" | "error" }[] = [];
    // a gap sits just before the next segment that did arrive
    for (const s of segs) {
      if (missing.has(s.seq - 1) || q.data.unreadable.includes(s.seq)) {
        out.push({ left: pos(Date.parse(s.at)), label: "Part of the recording is missing here", tone: "warn" });
      }
    }
    const stop = stopMarker(q.data.events);
    if (stop || q.data.manifest.stopped) {
      out.push({
        left: stop ? pos(stop.at) : 100,
        label: STOP_REASON[stop?.reason ?? q.data.manifest.stopped ?? ""] ?? "Recording stopped",
        tone: "error",
      });
    }
    return out;
  }, [q.data, meta]);

  if (!info || info.segments === 0) {
    return (
      <Panel title="Recording">
        <p className="text-sm text-muted-foreground">
          No recording for this session. Replay is off unless an admin turns it on (Install → Session replay), and then only
          sampled sessions are recorded.
        </p>
      </Panel>
    );
  }

  if (!info.canView) {
    return (
      <Panel title="Recording" meta={<Meta parts={[`${info.segments} segments`, fmtBytes(info.bytes)]} />}>
        <EmptyState
          icon={<Lock />}
          title="You can't watch this recording"
          description="Watching how a person used a page needs the role this application's replay settings name (admin by default). API tokens need the view:replay scope."
        />
      </Panel>
    );
  }

  if (!open) {
    return (
      <Panel title="Recording" meta={<Meta parts={[`${info.segments} segments`, fmtBytes(info.bytes)]} />}>
        <EmptyState
          icon={<Video />}
          title="This session was recorded"
          description="Text and input values were masked in the visitor's browser. Opening the recording is written to the audit log with your name."
          action={
            <Button onClick={() => setOpen(true)}>
              <Play /> Watch recording
            </Button>
          }
        />
      </Panel>
    );
  }

  const notFound = isApiError(q.error) && q.error.status === 404;
  const span = meta ? Math.max(1, meta.endTime - meta.startTime) : 0;
  const offset = meta && at != null ? at - meta.startTime : 0;

  return (
    <Panel
      title="Recording"
      meta={<Meta parts={[`${info.segments} segments`, fmtBytes(info.bytes), "viewing is audited"]} />}
    >
      {q.isError ? (
        <Notice tone="error">
          {notFound
            ? "The recording has expired or was erased."
            : isApiError(q.error)
              ? q.error.message
              : "The recording could not be loaded."}
        </Notice>
      ) : (
        <div className="space-y-3">
          {q.data && (q.data.manifest.gaps.length > 0 || q.data.unreadable.length > 0) && (
            <Notice tone="warn">
              {q.data.manifest.gaps.length + q.data.unreadable.length} part
              {q.data.manifest.gaps.length + q.data.unreadable.length === 1 ? " is" : "s are"} missing — the browser never
              delivered them or they could not be read. The player jumps over them; nothing is filled in.
            </Notice>
          )}
          {playerError && <Notice tone="error">{playerError}</Notice>}
          <div className="relative aspect-video w-full overflow-hidden rounded-md border border-border bg-black">
            <iframe
              ref={frame}
              src="/rum/player.html"
              title="Session replay"
              referrerPolicy="no-referrer"
              className="absolute inset-0 size-full"
            />
            {(q.isLoading || !meta) && !playerError && (
              <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Loading recording…</div>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              disabled={!meta}
              aria-label={playing ? "Pause" : "Play"}
              onClick={() => post({ type: playing ? "pause" : "play" })}
            >
              {playing ? <Pause /> : <Play />}
            </Button>
            <div className="relative flex-1">
              <input
                type="range"
                aria-label="Position in the recording"
                className="w-full accent-[var(--brand)]"
                min={0}
                max={span}
                value={Math.min(span, Math.max(0, offset))}
                disabled={!meta}
                onChange={(e) => meta && post({ type: "seek", at: meta.startTime + Number(e.target.value) })}
              />
              {markers.map((m, i) => (
                <span
                  key={i}
                  title={m.label}
                  className={`pointer-events-none absolute top-0 h-full w-0.5 ${m.tone === "error" ? "bg-error" : "bg-warn"}`}
                  style={{ left: `${m.left}%` }}
                />
              ))}
            </div>
            <span className="w-24 text-right text-xs tabular-nums text-muted-foreground">
              {fmtMs(offset)} / {fmtMs(span)}
            </span>
            <Select
              value={speed}
              onValueChange={(v) => {
                const next = v ?? "1";
                setSpeed(next);
                post({ type: "speed", speed: Number(next) });
              }}
            >
              <SelectTrigger size="sm" className="w-20" aria-label="Playback speed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPEEDS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}×
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {markers.some((m) => m.tone === "error") && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldAlert className="size-3.5" />
              {markers.find((m) => m.tone === "error")!.label}
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

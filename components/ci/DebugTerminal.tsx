"use client";

// docs/CI_GAPS.md G7 — "Debug this job". The server re-runs the failed job's
// container up to the step that failed, then this attaches a terminal to it over
// the same ticketed WebSocket shape the node terminal and pod shell use. The
// container outlives the socket (reconnect for a new shell) until it is ended,
// sits idle too long, or reaches its time limit — all on the server.

import { useCallback, useEffect, useRef, useState } from "react";
import { Bug, Loader2, Plug, Square } from "lucide-react";
import { LiveIndicator, Notice, StatusPill } from "@/components/ops";
import { XTermView, type TerminalSize, type XTermHandle } from "@/components/terminal/XTermView";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/api/toast";
import { useDebugSession, useEndDebugSession, useStartDebugSession } from "@/hooks/api/usePipelines";
import { api, isApiError } from "@/lib/api";

const remaining = (iso: string): string => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "0m";
  const m = Math.ceil(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

/** The button, and the dialog it opens. Renders nothing for a job that did not fail. */
export function DebugJobButton({ runId, jobId, jobName }: { runId: string; jobId: string; jobName: string }) {
  const start = useStartDebugSession();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [wsUrl, setWsUrl] = useState<string | null>(null);

  async function open() {
    try {
      const session = await start.mutateAsync({ runId, jobId });
      setSessionId(session.id);
      setWsUrl(session.wsUrl);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start a debug session");
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={open} disabled={start.isPending}>
        {start.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Bug className="size-3.5" />}
        Debug {jobName}
      </Button>
      <Dialog
        open={!!sessionId}
        onOpenChange={(next) => {
          if (!next) {
            setSessionId(null);
            setWsUrl(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-4xl">
          {sessionId && wsUrl && <DebugTerminal sessionId={sessionId} initialWsUrl={wsUrl} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DebugTerminal({ sessionId, initialWsUrl }: { sessionId: string; initialWsUrl: string }) {
  const sessionQ = useDebugSession(sessionId);
  const end = useEndDebugSession();
  const termRef = useRef<XTermHandle | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const session = sessionQ.data;
  const over = session?.status === "ended" || session?.status === "failed";

  const write = useCallback((text: string) => termRef.current?.write(text), []);

  const attach = useCallback(
    (url: string) => {
      socketRef.current?.close();
      termRef.current?.reset();
      const socket = new WebSocket(url);
      socket.onopen = () => {
        setConnected(true);
        const size = termRef.current?.size();
        if (size) socket.send(JSON.stringify({ type: "resize", ...size }));
        termRef.current?.focus();
      };
      socket.onmessage = (e) => write(typeof e.data === "string" ? e.data : "");
      socket.onclose = () => {
        setConnected(false);
        socketRef.current = null;
        write("\r\n\x1b[33m[disconnected]\x1b[0m\r\n");
        void sessionQ.refetch();
      };
      socket.onerror = () => write("\r\n\x1b[31m[socket error]\x1b[0m\r\n");
      socketRef.current = socket;
    },
    [write, sessionQ],
  );

  // attach once on open; closing the dialog drops the socket, never the container
  const attachedOnce = useRef(false);
  useEffect(() => {
    if (attachedOnce.current) return;
    attachedOnce.current = true;
    attach(initialWsUrl);
  }, [attach, initialWsUrl]);
  useEffect(() => () => socketRef.current?.close(), []);

  async function reconnect() {
    try {
      const ticket = await api.pipelines.debug.ticket(sessionId);
      attach(ticket.wsUrl);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not reconnect");
    }
  }

  const send = (frame: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
  };

  return (
    <div className="space-y-3">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Bug className="size-4" />
          Debug {session?.jobName ?? "job"}
          {session && <span className="tabular-nums text-muted-foreground">· build #{session.runNumber}</span>}
        </DialogTitle>
        <DialogDescription>
          The job&apos;s container, with every step before <span className="text-foreground">{session?.failingStep.name ?? "the failing one"}</span>{" "}
          already run. Nothing here publishes, pushes or deploys.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {session && (
          <StatusPill
            status={session.status === "ready" ? "ok" : session.status === "preparing" ? "deploy" : session.status === "failed" ? "error" : "neutral"}
          >
            {session.status}
          </StatusPill>
        )}
        {session && !over && <span className="tabular-nums text-muted-foreground">ends in {remaining(session.expiresAt)}</span>}
        {connected && <LiveIndicator label="attached" />}
        <div className="ml-auto flex gap-2">
          {!connected && !over && (
            <Button variant="outline" size="sm" onClick={reconnect}>
              <Plug className="size-3.5" /> Reconnect
            </Button>
          )}
          {!over && (
            <Button
              variant="outline"
              size="sm"
              disabled={end.isPending}
              onClick={async () => {
                try {
                  await end.mutateAsync(sessionId);
                  socketRef.current?.close();
                  toast.success("Debug session ended — the container is gone");
                } catch (err) {
                  toast.error(isApiError(err) ? err.message : "Could not end the session");
                }
              }}
            >
              <Square className="size-3.5" /> End session
            </Button>
          )}
        </div>
      </div>

      {session && !session.withSecrets && (
        <Notice tone="info">
          No secrets are set in this container — only an admin&apos;s debug session gets the job&apos;s secrets, and a pull
          request never does.
        </Notice>
      )}
      {over && (
        <Notice tone={session?.status === "failed" ? "error" : "neutral"}>
          {session?.status === "failed" ? `Could not prepare: ${session.error}` : `Ended — ${session?.endedReason ?? "over"}.`}
        </Notice>
      )}

      <XTermView
        ref={termRef}
        onData={(data) => send({ type: "stdin", data })}
        onResize={(size: TerminalSize) => send({ type: "resize", ...size })}
        className="h-[420px] overflow-hidden rounded-lg border border-border bg-card p-2"
      />
      <p className="text-[11px] text-muted-foreground">
        The failing step is saved as <code className="font-mono">.ibrahim/failing-step.sh</code>. Closing this window keeps
        the container; it ends after a while with nobody typing, or when you end it. Every session is audited.
      </p>
    </div>
  );
}

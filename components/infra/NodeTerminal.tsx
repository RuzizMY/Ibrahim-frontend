"use client";

// Browser terminal for a node (§14.1 + PLAN_2 P6).
//
// One component over two back-ends: the agent pty (no inbound SSH, no key on the
// plane) and the SSH bridge for hosts without an agent. The server picks when the
// mode is `auto`, and the badge says which one you actually got — "no SSH required"
// is only true for one of them, and the operator should be able to see which.
//
// The view is xterm.js (see components/terminal/XTermView), so escape sequences
// are decoded rather than printed: colour, cursor addressing and the alternate
// screen work, which means vim/htop/less look the same here as over ssh. The
// session is opened with the geometry the emulator actually fitted, so the remote
// program starts at the right size instead of a hardcoded 100x28.
//
// Caveat that is a back-end property, not a view one: mid-session resize reflows
// on the SSH bridge (ssh2 `setWindow`) but the agent pty needs a `node-pty` host,
// otherwise the new size only applies to the next program.

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, Square } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { XTermView, type XTermHandle } from "@/components/terminal/XTermView";
import { Frame, LiveIndicator, StatusPill } from "@/components/ops";
import { useOpenNodeTerminal } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { TerminalOpenInput } from "@/lib/api/endpoints/infra";

type Mode = NonNullable<TerminalOpenInput["mode"]>;

export function NodeTerminal({ nodeId }: { nodeId: string }) {
  const open = useOpenNodeTerminal(nodeId);
  const socketRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTermHandle | null>(null);
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<Mode>("auto");
  const [activeMode, setActiveMode] = useState<"agent" | "ssh" | null>(null);
  const [record, setRecord] = useState(false);

  const write = useCallback((text: string) => termRef.current?.write(text), []);

  const disconnect = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    setConnected(false);
  }, []);

  // a socket left open after the drawer closes is a live root shell nobody is watching
  useEffect(() => () => disconnect(), [disconnect]);

  async function connect() {
    const size = termRef.current?.size() ?? { cols: 100, rows: 28 };
    try {
      const session = await open.mutateAsync({ mode, record, cols: size.cols, rows: size.rows });
      setActiveMode(session.mode);
      termRef.current?.reset();
      const ws = new WebSocket(session.wsUrl);
      socketRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        termRef.current?.focus();
      };
      ws.onmessage = (event) => {
        const text = String(event.data);
        // control frames are JSON; pty output is not, and must not be sniffed for
        // JSON-looking bytes beyond the cheap first-character check
        if (text.startsWith("{")) {
          try {
            const frame = JSON.parse(text) as { type?: string; message?: string; code?: number | null };
            if (frame.type === "error") {
              write(`\r\n\x1b[31m[error] ${frame.message ?? "session failed"}\x1b[0m\r\n`);
              return;
            }
            if (frame.type === "exit") {
              write(`\r\n\x1b[33m[session ended${frame.code != null ? ` (${frame.code})` : ""}]\x1b[0m\r\n`);
              disconnect();
              return;
            }
          } catch {
            // ordinary pty output that happens to start with `{`
          }
        }
        write(text);
      };
      ws.onclose = () => setConnected(false);
      ws.onerror = () => write("\r\n\x1b[31m[socket error]\x1b[0m\r\n");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to open a terminal");
    }
  }

  const send = useCallback((frame: Record<string, unknown>) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(frame));
  }, []);

  const connState = connected
    ? { status: "ok" as const, label: "connected" }
    : open.isPending
      ? { status: "warn" as const, label: "connecting" }
      : activeMode
        ? { status: "error" as const, label: "closed" }
        : null;

  return (
    <Frame
      crumbs={["node", "terminal", activeMode === "ssh" ? "ssh bridge" : activeMode === "agent" ? "agent pty" : mode]}
      right={
        <>
          {activeMode && (
            <StatusPill status={activeMode === "agent" ? "ok" : "warn"}>
              {activeMode === "agent" ? "agent pty" : "ssh bridge"}
            </StatusPill>
          )}
          {connState ? (
            <LiveIndicator status={connState.status} label={connState.label} />
          ) : (
            <span className="tabular-nums text-[11px] text-fg-subtle">idle</span>
          )}
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Transport</Label>
          <Select value={mode} onValueChange={(v) => setMode((v ?? "auto") as Mode)} disabled={connected}>
            <SelectTrigger className="h-8 w-40 bg-elev-2 tabular-nums text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">auto (prefer agent)</SelectItem>
              <SelectItem value="agent">agent pty</SelectItem>
              <SelectItem value="ssh">ssh bridge</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <label className="flex h-8 items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={record}
            disabled={connected}
            onChange={(e) => setRecord(e.target.checked)}
          />
          record transcript
        </label>
        <div className="ml-auto">
          {connected ? (
            <Button size="sm" variant="outline" onClick={disconnect}>
              <Square className="size-3.5" />
              Disconnect
            </Button>
          ) : (
            <Button size="sm" onClick={() => void connect()} disabled={open.isPending}>
              {open.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              Connect
            </Button>
          )}
        </div>
      </div>

      <XTermView
        ref={termRef}
        onData={(data) => {
          if (!connected) return;
          send({ type: "stdin", data });
        }}
        onResize={({ cols, rows }) => {
          if (!connected) return;
          send({ type: "resize", cols, rows });
        }}
        className="h-96 overflow-hidden rounded-lg border border-border bg-card p-2"
      />
      <p className="text-[11px] text-fg-subtle">
        Click the terminal to type. Full-screen programs (vim, htop, less) render normally.
        Resizing the window reflows the running program on the ssh bridge; on the agent pty the
        new size applies from the next program unless the host agent has a real pty available.
      </p>
    </Frame>
  );
}

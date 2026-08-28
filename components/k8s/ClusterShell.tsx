"use client";

// Cluster shell (PLAN_5 K2) — two session kinds over one socket.
//
//   exec     a real pod exec through the API server.
//   kubectl  a server-side command interpreter. It is NOT a kubectl binary: the
//            server understands a finite command set (`help` prints it) and runs
//            each one through the same RBAC gate and operations log as the action
//            buttons. That is the trade — fewer commands, nothing unaudited.
//
// Same shape as the node terminal: an xterm.js view over the session socket, so
// escape sequences from a pod's shell are decoded instead of printed.

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, Square } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { XTermView, type XTermHandle } from "@/components/terminal/XTermView";
import { useOpenK8sExec } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";

type Mode = "kubectl" | "exec";

export function ClusterShell({
  clusterId,
  namespaces,
  /** prefilled when opened from a pod's detail panel */
  initial,
}: {
  clusterId: string;
  namespaces: string[];
  initial?: { namespace: string; pod: string; container?: string };
}) {
  const open = useOpenK8sExec(clusterId);
  const socketRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTermHandle | null>(null);
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<Mode>(initial?.pod ? "exec" : "kubectl");
  const [namespace, setNamespace] = useState(initial?.namespace ?? "");
  const [pod, setPod] = useState(initial?.pod ?? "");
  const [container, setContainer] = useState(initial?.container ?? "");
  const [record, setRecord] = useState(false);

  // xterm owns the scrollback, so there is nothing here to bound or auto-scroll
  const write = useCallback((text: string) => termRef.current?.write(text), []);

  const disconnect = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    setConnected(false);
  }, []);

  // a socket left open behind a closed tab is a live shell nobody is watching
  useEffect(() => () => disconnect(), [disconnect]);

  async function connect() {
    try {
      const size = termRef.current?.size() ?? { cols: 100, rows: 28 };
      const session = await open.mutateAsync({
        mode,
        namespace,
        ...(mode === "exec" ? { pod, ...(container ? { container } : {}) } : {}),
        record,
        cols: size.cols,
        rows: size.rows,
      });
      termRef.current?.reset();
      const socket = new WebSocket(session.wsUrl);
      socket.onopen = () => {
        setConnected(true);
        termRef.current?.focus();
      };
      socket.onmessage = (e) => write(typeof e.data === "string" ? e.data : "");
      socket.onclose = () => {
        setConnected(false);
        socketRef.current = null;
        write("\r\n\x1b[33m[disconnected]\x1b[0m\r\n");
      };
      socket.onerror = () => write("\r\n\x1b[31m[socket error]\x1b[0m\r\n");
      socketRef.current = socket;
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not open the session");
    }
  }

  const sendStdin = (data: string) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: "stdin", data }));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40 space-y-1">
          <Label className="text-xs text-muted-foreground">Session</Label>
          <Select value={mode} onValueChange={(v) => setMode((v ?? "kubectl") as Mode)} disabled={connected}>
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="kubectl">kubectl (interpreter)</SelectItem>
              <SelectItem value="exec">pod exec</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="w-48 space-y-1">
          <Label className="text-xs text-muted-foreground">Namespace</Label>
          <Select value={namespace} onValueChange={(v) => setNamespace(v ?? "")} disabled={connected}>
            <SelectTrigger size="sm">
              <SelectValue placeholder={mode === "exec" ? "required" : "all namespaces"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All namespaces</SelectItem>
              {namespaces.map((ns) => (
                <SelectItem key={ns} value={ns}>
                  {ns}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {mode === "exec" && (
          <>
            <div className="w-48 space-y-1">
              <Label className="text-xs text-muted-foreground">Pod</Label>
              <Input value={pod} onChange={(e) => setPod(e.target.value)} disabled={connected} className="h-8 font-mono text-xs" />
            </div>
            <div className="w-40 space-y-1">
              <Label className="text-xs text-muted-foreground">Container</Label>
              <Input
                value={container}
                onChange={(e) => setContainer(e.target.value)}
                placeholder="first"
                disabled={connected}
                className="h-8 font-mono text-xs"
              />
            </div>
          </>
        )}

        <label className="flex items-center gap-1.5 pb-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} disabled={connected} />
          Record
        </label>

        {connected ? (
          <Button variant="outline" size="sm" onClick={disconnect}>
            <Square className="mr-1.5 h-3.5 w-3.5" />
            Disconnect
          </Button>
        ) : (
          <Button size="sm" onClick={connect} disabled={open.isPending || (mode === "exec" && (!pod || !namespace))}>
            {open.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="mr-1.5 h-3.5 w-3.5" />
            )}
            Connect
          </Button>
        )}

        {connected && (
          <Badge variant="outline" className="border-emerald-500 text-emerald-500">
            {mode === "exec" ? "pod exec" : "interpreter"}
          </Badge>
        )}
      </div>

      <XTermView
        ref={termRef}
        onData={sendStdin}
        className="h-80 overflow-hidden rounded-lg border border-border/60 bg-[#09090b] p-2"
      />
      <p className="text-xs text-muted-foreground">
        Connect, then click the terminal and type. The interpreter understands a fixed command
        set — type <span className="font-semibold">help</span>.
      </p>

    </div>
  );
}

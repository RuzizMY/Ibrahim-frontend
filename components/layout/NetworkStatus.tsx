"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Cable,
  Gauge,
  Loader2,
  RefreshCw,
  Signal,
  Wifi,
  WifiOff,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Re-test cadence — the widget also re-tests when the browser fires `online`.
const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const PROBE_BYTES = 1_000_000; //  1 MB baseline payload
const FAST_PROBE_BYTES = 4_000_000; // 4 MB follow-up when the link looks fast
const FAST_LINK_MS = 400; // baseline finishing under this ⇒ re-measure bigger
const LATENCY_SAMPLES = 3;

// navigator.connection — non-standard, absent in Safari/Firefox, and on desktop
// Chrome `type` is usually undefined even on Wi-Fi. Treated as a hint only.
interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === "undefined") return undefined;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
}

interface Measurement {
  mbps: number;
  latencyMs: number;
  at: number;
}

type Phase = "idle" | "testing" | "done" | "error";

/** Timed download of `bytes` from the origin; returns throughput in Mbit/s. */
async function measureThroughput(bytes: number, latencyMs: number, signal: AbortSignal) {
  const started = performance.now();
  const res = await fetch(`/net-check?bytes=${bytes}&t=${started}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new Error(`net-check ${res.status}`);
  const body = await res.arrayBuffer();
  // Discount one round trip so short transfers aren't dominated by handshake.
  const transferMs = Math.max(performance.now() - started - latencyMs, 1);
  return (body.byteLength * 8) / (transferMs / 1000) / 1_000_000;
}

/** Min of N HEAD round trips — min is far more stable than the mean here. */
async function measureLatency(signal: AbortSignal) {
  let best = Infinity;
  for (let i = 0; i < LATENCY_SAMPLES; i++) {
    const started = performance.now();
    const res = await fetch(`/net-check?t=${started}-${i}`, {
      method: "HEAD",
      cache: "no-store",
      signal,
    });
    if (!res.ok) throw new Error(`net-check ${res.status}`);
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

function qualityClass(mbps: number): string {
  if (mbps >= 25) return "text-emerald-500";
  if (mbps >= 5) return "text-emerald-500";
  if (mbps >= 1.5) return "text-amber-500";
  return "text-destructive";
}

function qualityLabel(mbps: number): string {
  if (mbps >= 25) return "Excellent";
  if (mbps >= 5) return "Good";
  if (mbps >= 1.5) return "Fair";
  return "Poor";
}

function formatMbps(mbps: number): string {
  return mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(1);
}

function formatAgo(at: number, now: number): string {
  const mins = Math.floor((now - at) / 60000);
  if (mins < 1) return "just now";
  if (mins === 1) return "1 min ago";
  if (mins < 60) return `${mins} mins ago`;
  const hours = Math.floor(mins / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
}

/** Human label for the link medium, when the browser is willing to say. */
function mediumLabel(type: string | undefined, online: boolean): string {
  if (!online) return "Offline";
  switch (type) {
    case "wifi":
      return "Wi-Fi";
    case "ethernet":
      return "Ethernet";
    case "cellular":
      return "Cellular";
    case "bluetooth":
      return "Bluetooth";
    case "none":
      return "Offline";
    default:
      return "Online";
  }
}

export function NetworkStatus() {
  // Starts optimistic so the server render and first client render agree;
  // the real value lands in the effect below.
  const [online, setOnline] = useState(true);
  const [medium, setMedium] = useState<string | undefined>(undefined);
  const [effectiveType, setEffectiveType] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<Measurement | null>(null);
  const [now, setNow] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  const runTest = useCallback(async () => {
    if (runningRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setOnline(false);
      setPhase("error");
      return;
    }

    runningRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("testing");

    try {
      const latencyMs = await measureLatency(controller.signal);

      const started = performance.now();
      let mbps = await measureThroughput(PROBE_BYTES, latencyMs, controller.signal);
      // Fast link: 1 MB finished too quickly to be a trustworthy sample.
      if (performance.now() - started < FAST_LINK_MS) {
        mbps = await measureThroughput(FAST_PROBE_BYTES, latencyMs, controller.signal);
      }

      setResult({ mbps, latencyMs, at: Date.now() });
      setNow(Date.now());
      setOnline(true);
      setPhase("done");
    } catch (err) {
      if (controller.signal.aborted) return;
      setPhase("error");
      if (typeof navigator !== "undefined") setOnline(navigator.onLine);
      void err;
    } finally {
      runningRef.current = false;
    }
  }, []);

  // Live online/offline + connection-change tracking.
  useEffect(() => {
    const conn = getConnection();

    const syncConnection = () => {
      setOnline(navigator.onLine);
      setMedium(conn?.type);
      setEffectiveType(conn?.effectiveType);
    };

    const handleOnline = () => {
      syncConnection();
      void runTest();
    };
    const handleOffline = () => {
      abortRef.current?.abort();
      setOnline(false);
      setPhase("error");
    };

    syncConnection();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    conn?.addEventListener?.("change", syncConnection);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      conn?.removeEventListener?.("change", syncConnection);
    };
  }, [runTest]);

  // First run, then every 30 minutes.
  useEffect(() => {
    void runTest();
    const id = window.setInterval(() => void runTest(), CHECK_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      abortRef.current?.abort();
    };
  }, [runTest]);

  // Keeps the "x mins ago" line honest without re-testing.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const testing = phase === "testing";
  const Icon = !online ? WifiOff : medium === "ethernet" ? Cable : Wifi;
  const iconClass = !online
    ? "text-destructive"
    : result
      ? qualityClass(result.mbps)
      : "text-muted-foreground";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="h-8 gap-2 rounded-full border border-border bg-white/5 px-3 text-xs font-normal hover:bg-accent"
            title={
              online
                ? `${mediumLabel(medium, online)}${result ? ` — ${formatMbps(result.mbps)} Mbps` : ""}`
                : "No internet connection"
            }
          />
        }
      >
        <span className="relative flex items-center">
          <Icon className={cn("h-4 w-4", iconClass)} />
          {testing && (
            <Loader2 className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 animate-spin text-primary" />
          )}
        </span>
        <span className="hidden xl:inline tabular-nums">
          {!online
            ? "Offline"
            : result
              ? `${formatMbps(result.mbps)} Mbps`
              : testing
                ? "Testing…"
                : "—"}
        </span>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-72 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className={cn("h-4 w-4", iconClass)} />
            <span className="text-sm font-medium">{mediumLabel(medium, online)}</span>
          </div>
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider",
              online
                ? "border-emerald-500/40 text-emerald-500"
                : "border-destructive/40 text-destructive"
            )}
          >
            {online ? "connected" : "disconnected"}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border/60 bg-muted/40 p-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Gauge className="h-3 w-3" />
              Download
            </div>
            <div
              className={cn(
                "mt-1 text-lg font-semibold tabular-nums",
                result ? qualityClass(result.mbps) : "text-muted-foreground"
              )}
            >
              {result ? formatMbps(result.mbps) : "—"}
              <span className="ml-1 text-[10px] font-normal text-muted-foreground">Mbps</span>
            </div>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/40 p-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Signal className="h-3 w-3" />
              Latency
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {result ? Math.round(result.latencyMs) : "—"}
              <span className="ml-1 text-[10px] font-normal text-muted-foreground">ms</span>
            </div>
          </div>
        </div>

        <dl className="mt-3 space-y-1.5 text-xs">
          {result && (
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Quality</dt>
              <dd className={qualityClass(result.mbps)}>{qualityLabel(result.mbps)}</dd>
            </div>
          )}
          {effectiveType && (
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Reported class</dt>
              <dd className="font-mono uppercase">{effectiveType}</dd>
            </div>
          )}
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Last checked</dt>
            <dd>
              {phase === "error" && !online
                ? "unreachable"
                : result
                  ? formatAgo(result.at, now || result.at)
                  : testing
                    ? "running…"
                    : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Auto-check</dt>
            <dd>every 30 min</dd>
          </div>
        </dl>

        {phase === "error" && (
          <p className="mt-2 text-xs text-destructive">
            {online ? "Speed test failed to reach the server." : "No internet connection."}
          </p>
        )}

        {!medium && online && (
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            Browsers don&apos;t expose whether the link is Wi-Fi on desktop, so the medium
            shows as generic &ldquo;Online&rdquo;. Speed and latency are measured directly.
          </p>
        )}

        <Button
          variant="outline"
          size="sm"
          className="mt-3 w-full gap-2"
          disabled={testing}
          onClick={(e) => {
            e.preventDefault();
            void runTest();
          }}
        >
          {testing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {testing ? "Testing…" : "Test now"}
        </Button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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

// Reachability is checked every 5 minutes — and on the browser's `online` event.
// The check is ONE HEAD request: at this cadence a multi-megabyte throughput
// probe would cost tens of MB an hour to answer a yes/no question. Throughput is
// still measurable, but only when somebody asks for it.
const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const PROBE_BYTES = 1_000_000; //  1 MB baseline payload
const FAST_PROBE_BYTES = 4_000_000; // 4 MB follow-up when the link looks fast
const FAST_LINK_MS = 400; // baseline finishing under this ⇒ re-measure bigger
const LATENCY_SAMPLES = 3;

// How many past checks the panel keeps. 24 at five minutes is two hours of
// history, which is the window in which "it dropped a minute ago" is still a
// useful thing to know.
const HISTORY_LIMIT = 24;
const HISTORY_KEY = "ibrahim.network-history";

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

/** One past reachability check. `latencyMs` is null when it did not answer. */
interface CheckEntry {
  at: number;
  ok: boolean;
  latencyMs: number | null;
}

// ── History, persisted per browser ──────────────────────────────────────────
// The topbar remounts on every full page load, so an in-memory list would show
// "no checks yet" every time the app is opened — which is exactly when somebody
// wants to know whether the connection has been dropping.

function readHistory(): CheckEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is CheckEntry =>
          !!e &&
          typeof e === "object" &&
          typeof (e as CheckEntry).at === "number" &&
          typeof (e as CheckEntry).ok === "boolean",
      )
      .slice(-HISTORY_LIMIT);
  } catch {
    // A private window, cleared site data, or storage blocked outright.
    return [];
  }
}

/** Append to whatever is stored (not to what this tab last rendered) and return it. */
function recordCheck(entry: CheckEntry): CheckEntry[] {
  const next = [...readHistory(), entry].slice(-HISTORY_LIMIT);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage is a convenience here; the in-memory list still renders.
  }
  return next;
}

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
  const mins = Math.floor((Math.max(now, at) - at) / 60000);
  if (mins < 1) return "just now";
  if (mins === 1) return "1 min ago";
  if (mins < 60) return `${mins} mins ago`;
  const hours = Math.floor(mins / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
}

function formatClock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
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
  // the real value lands once the first check answers.
  const [online, setOnline] = useState(true);
  const [medium, setMedium] = useState<string | undefined>(undefined);
  const [effectiveType, setEffectiveType] = useState<string | undefined>(undefined);
  const [history, setHistory] = useState<CheckEntry[]>([]);
  const [speed, setSpeed] = useState<Measurement | null>(null);
  const [speedError, setSpeedError] = useState(false);
  const [speedTesting, setSpeedTesting] = useState(false);
  const [now, setNow] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const checkingRef = useRef(false);

  /** One reachability probe. Records the result whether it answered or not. */
  const runCheck = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const started = performance.now();
    let entry: CheckEntry;

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("offline");
      }
      const res = await fetch(`/net-check?t=${Date.now()}`, {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`net-check ${res.status}`);
      entry = { at: Date.now(), ok: true, latencyMs: performance.now() - started };
    } catch {
      entry = { at: Date.now(), ok: false, latencyMs: null };
    } finally {
      window.clearTimeout(timeout);
      checkingRef.current = false;
    }

    setHistory(recordCheck(entry));
    setOnline(entry.ok);
    setNow(Date.now());
  }, []);

  /** On demand only — this is the expensive one. */
  const runSpeedTest = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSpeedTesting(true);
    setSpeedError(false);

    try {
      const latencyMs = await measureLatency(controller.signal);
      const started = performance.now();
      let mbps = await measureThroughput(PROBE_BYTES, latencyMs, controller.signal);
      // Fast link: 1 MB finished too quickly to be a trustworthy sample.
      if (performance.now() - started < FAST_LINK_MS) {
        mbps = await measureThroughput(FAST_PROBE_BYTES, latencyMs, controller.signal);
      }
      setSpeed({ mbps, latencyMs, at: Date.now() });
      setOnline(true);
    } catch {
      if (!controller.signal.aborted) setSpeedError(true);
    } finally {
      setSpeedTesting(false);
    }
  }, []);

  // Live online/offline + connection-change tracking.
  useEffect(() => {
    const conn = getConnection();

    const syncConnection = () => {
      setMedium(conn?.type);
      setEffectiveType(conn?.effectiveType);
    };

    const handleOnline = () => {
      syncConnection();
      void runCheck();
    };
    // The browser saying "offline" is authoritative and instant — record it
    // rather than waiting up to five minutes for a probe to time out.
    const handleOffline = () => {
      abortRef.current?.abort();
      setOnline(false);
      setHistory(recordCheck({ at: Date.now(), ok: false, latencyMs: null }));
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
  }, [runCheck]);

  // First check on mount, then every 5 minutes. The stored history loads with
  // the first result, so nothing is written to state synchronously here.
  useEffect(() => {
    void runCheck();
    const id = window.setInterval(() => void runCheck(), CHECK_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      abortRef.current?.abort();
    };
  }, [runCheck]);

  // Keeps the "x mins ago" line honest without re-checking.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const last = history[history.length - 1];
  const recent = [...history].reverse();
  const failures = history.filter((e) => !e.ok).length;

  const Icon = !online ? WifiOff : medium === "ethernet" ? Cable : Wifi;
  const iconClass = online ? "text-emerald-500" : "text-destructive";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="h-8 gap-2 rounded-full border border-border bg-muted/50 px-3 text-xs font-normal hover:bg-accent"
            title={
              online
                ? `${mediumLabel(medium, online)} — checked ${last ? formatAgo(last.at, now || last.at) : "just now"}`
                : "No internet connection"
            }
          />
        }
      >
        <Icon className={cn("h-4 w-4", iconClass)} />
        {/* Two states only. A check in flight is not a state worth a spinner —
            it resolves in milliseconds and says nothing the result won't. */}
        <span className="hidden xl:inline">{online ? "Online" : "Offline"}</span>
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
                : "border-destructive/40 text-destructive",
            )}
          >
            {online ? "connected" : "disconnected"}
          </span>
        </div>

        <dl className="mt-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Last checked</dt>
            <dd>{last ? formatAgo(last.at, now || last.at) : "—"}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Round trip</dt>
            <dd className="tabular-nums">
              {last?.latencyMs != null ? `${Math.round(last.latencyMs)} ms` : "—"}
            </dd>
          </div>
          {effectiveType && (
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Reported class</dt>
              <dd className="font-mono uppercase">{effectiveType}</dd>
            </div>
          )}
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Auto-check</dt>
            <dd>every 5 min</dd>
          </div>
        </dl>

        <div className="mt-3 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Past checks
            </span>
            <span className="text-[10px] text-muted-foreground">
              {history.length === 0
                ? "none yet"
                : failures === 0
                  ? `${history.length} ok`
                  : `${failures} of ${history.length} failed`}
            </span>
          </div>

          {history.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              The first check runs as soon as the app loads.
            </p>
          ) : (
            <>
              {/* One tick per check, newest on the right — the shape of the last
                  two hours at a glance, before anyone reads a single row. */}
              <div className="mt-2 flex items-end gap-0.5">
                {history.map((entry) => (
                  <span
                    key={entry.at}
                    title={`${formatClock(entry.at)} · ${entry.ok ? "online" : "offline"}`}
                    className={cn(
                      "h-4 flex-1 rounded-[2px]",
                      entry.ok ? "bg-emerald-500/70" : "bg-destructive/80",
                    )}
                  />
                ))}
              </div>

              <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pr-1">
                {recent.map((entry) => (
                  <li key={entry.at} className="flex items-center justify-between gap-2 text-xs">
                    <span className="tabular-nums text-muted-foreground">
                      {formatClock(entry.at)}
                    </span>
                    <span className="flex items-center gap-2">
                      {entry.latencyMs != null && (
                        <span className="tabular-nums text-muted-foreground">
                          {Math.round(entry.latencyMs)} ms
                        </span>
                      )}
                      <span className={entry.ok ? "text-emerald-500" : "text-destructive"}>
                        {entry.ok ? "online" : "offline"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {/* Throughput is no longer measured on the interval — it would cost
            megabytes an hour to answer a question nobody asked. */}
        <div className="mt-3 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Gauge className="h-3 w-3" />
              Speed
            </div>
            {speed && (
              <div className="flex items-center gap-3 text-xs tabular-nums">
                <span className={qualityClass(speed.mbps)}>
                  {formatMbps(speed.mbps)} Mbps · {qualityLabel(speed.mbps)}
                </span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Signal className="h-3 w-3" />
                  {Math.round(speed.latencyMs)} ms
                </span>
              </div>
            )}
          </div>

          {speedError && (
            <p className="mt-2 text-xs text-destructive">Speed test could not reach the server.</p>
          )}

          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-full gap-2"
            disabled={speedTesting}
            onClick={(e) => {
              e.preventDefault();
              void runSpeedTest();
            }}
          >
            {speedTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {speed ? "Measure again" : "Measure speed"}
          </Button>
        </div>

        {!medium && online && (
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            Browsers don&apos;t expose whether the link is Wi-Fi on desktop, so the medium shows as
            generic &ldquo;Online&rdquo;.
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

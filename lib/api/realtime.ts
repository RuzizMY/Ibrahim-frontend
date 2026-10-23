// SSE realtime helpers. Streams authenticate via a short-lived ticket (EventSource
// cannot set headers), so we mint one with POST /realtime/ticket then open the
// EventSource with ?token=<ticket>. Callers get a close() handle.

import { API_BASE } from "./config";
import { post } from "./client";
import { getActiveWorkspaceId } from "./workspace";

export interface Ticket {
  token: string;
  userId: string;
  channels: string[];
  [key: string]: unknown;
}

export function createTicket(channels: string[]): Promise<Ticket> {
  return post<Ticket>("/realtime/ticket", { body: { channels } });
}

export interface StreamHandlers {
  /** Any named or default event frame. */
  onEvent?: (event: MessageEvent) => void;
  /** Listen to a specific SSE `event:` type. */
  events?: Record<string, (event: MessageEvent) => void>;
  onError?: (event: Event) => void;
  onOpen?: (event: Event) => void;
}

export interface StreamHandle {
  close: () => void;
  source: EventSource;
}

export interface StreamOptions {
  lastEventId?: string;
  workspaceId?: string | null;
  /** Path override for alias streams (e.g. `/alerts/stream`); defaults to `/stream/<channel>`. */
  path?: string;
}

/**
 * Open an authenticated SSE stream on a hub channel. Mints a ticket first, then
 * opens the EventSource. Returns a handle to close it.
 */
export async function openStream(
  channel: string,
  handlers: StreamHandlers,
  opts: StreamOptions = {},
): Promise<StreamHandle> {
  const ticket = await createTicket([channel]);
  const path = opts.path ?? `/stream/${encodeURIComponent(channel)}`;
  const url = new URL(`${API_BASE}${path}`);
  url.searchParams.set("token", ticket.token);
  if (opts.lastEventId) url.searchParams.set("lastEventId", opts.lastEventId);
  const ws = opts.workspaceId ?? getActiveWorkspaceId();
  if (ws) url.searchParams.set("workspaceId", ws);

  const source = new EventSource(url.toString());
  if (handlers.onOpen) source.onopen = handlers.onOpen;
  if (handlers.onError) source.onerror = handlers.onError;
  if (handlers.onEvent) source.onmessage = handlers.onEvent;
  if (handlers.events) {
    for (const [name, cb] of Object.entries(handlers.events)) {
      source.addEventListener(name, cb as EventListener);
    }
  }
  return { close: () => source.close(), source };
}

// Typed channel helpers -------------------------------------------------------

export const alertsStream = (workspaceId: string, handlers: StreamHandlers) =>
  openStream(`alerts:${workspaceId}`, handlers, { workspaceId });

export const notificationsStream = (userId: string, handlers: StreamHandlers) =>
  openStream(`notifications:${userId}`, handlers);

export const workflowRunLogs = (runId: string, handlers: StreamHandlers, lastEventId = "0-0") =>
  openStream(`workflow-run:${runId}`, handlers, { lastEventId });

export const pipelineRunLogs = (runId: string, handlers: StreamHandlers, lastEventId = "0-0") =>
  openStream(`pipeline-run:${runId}`, handlers, { lastEventId });

/** K6_TESTING L0 — `status` · `point` · `log` frames for one performance test run. */
export const loadTestRunStream = (runId: string, handlers: StreamHandlers, lastEventId?: string) =>
  openStream(`loadtest-run:${runId}`, handlers, { lastEventId });

export const deploymentLogs = (deploymentId: string, handlers: StreamHandlers, lastEventId = "0-0") =>
  openStream(`deployment:${deploymentId}`, handlers, { lastEventId });

export const nodeLogs = (requestId: string, handlers: StreamHandlers, lastEventId?: string) =>
  openStream(`node-logs:${requestId}`, handlers, { lastEventId });

/** Command lifecycle for one node: pending → dispatched → ok/failed/rejected/timeout. */
export const nodeCommands = (nodeId: string, handlers: StreamHandlers, lastEventId?: string) =>
  openStream(`node-commands:${nodeId}`, handlers, { lastEventId });

/** Remediation executions across the workspace: started → finished/skipped. */
/**
 * PLAN_7 T2 live tail. A SAMPLED copy of what ingest wrote — the durable path is
 * the queue, so a dropped tail line costs scrollback, never a searchable document.
 */
export const telemetryLogs = (workspaceId: string, handlers: StreamHandlers) =>
  openStream(`telemetry-logs:${workspaceId}`, handlers, { path: "/telemetry/logs/stream" });

export const remediationStream = (workspaceId: string, handlers: StreamHandlers) =>
  openStream(`remediation:${workspaceId}`, handlers, { workspaceId });

/** Live document + metadata for one page: page.blocks, page.meta, page.restored, page.presence. */
export const pageStream = (pageId: string, handlers: StreamHandlers, lastEventId?: string) =>
  openStream(`page:${pageId}`, handlers, { lastEventId });

/**
 * PLAN_6 A2 — one application's deploy timeline: build, package, deploy, health.
 * Live-only by default: the timeline GET already holds the history, and replaying
 * the channel from `0-0` walks the phase through every past attempt on open.
 */
export const applicationStream = (appId: string, handlers: StreamHandlers, lastEventId?: string) =>
  openStream(`app:${appId}`, handlers, { lastEventId });

/** Tree mutations across the workspace: tree.changed. */
export const pageTreeStream = (workspaceId: string, handlers: StreamHandlers) =>
  openStream(`page-tree:${workspaceId}`, handlers, { workspaceId });

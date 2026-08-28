"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, pageStream, pageTreeStream } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { queryKeys } from "./queryKeys";

/**
 * SSE subscription for one page, plus the presence heartbeat.
 *
 * Follows the teardown discipline established by useNodeCommandStream in
 * useInfra.ts: minting a ticket is async, so an unmount during the round trip
 * must not leave an orphaned EventSource behind.
 */

const HEARTBEAT_MS = 20_000;

export interface PresenceEntry {
  userId: string;
  name: string;
  at: number;
}

export interface BlocksFrame {
  version: number;
  clientId: string;
  changed: unknown[];
  deleted: string[];
}

export interface UsePageStreamArgs {
  pageId: string;
  onBlocks?: (frame: BlocksFrame) => void;
  onMeta?: (frame: { version: number; title: string; icon: unknown; cover: unknown }) => void;
  onRestored?: (frame: { version: number }) => void;
}

export function usePageStream({ pageId, onBlocks, onMeta, onRestored }: UsePageStreamArgs) {
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);

  // Handlers change every render; keep them in refs so the stream is opened
  // once per page rather than torn down and rebuilt continuously.
  const handlers = useRef({ onBlocks, onMeta, onRestored });
  handlers.current = { onBlocks, onMeta, onRestored };

  useEffect(() => {
    if (!pageId) return;
    let cancelled = false;
    let close: (() => void) | undefined;

    const parse = <T,>(event: MessageEvent): T | null => {
      try {
        return JSON.parse(event.data) as T;
      } catch {
        return null;
      }
    };

    void (async () => {
      try {
        const handle = await pageStream(pageId, {
          events: {
            "page.blocks": (event) => {
              const frame = parse<BlocksFrame>(event);
              if (frame) handlers.current.onBlocks?.(frame);
            },
            "page.meta": (event) => {
              const frame = parse<{ version: number; title: string; icon: unknown; cover: unknown }>(event);
              if (!frame) return;
              handlers.current.onMeta?.(frame);
              qc.invalidateQueries({ queryKey: queryKeys.page(pageId) });
            },
            "page.restored": (event) => {
              const frame = parse<{ version: number }>(event);
              if (frame) handlers.current.onRestored?.(frame);
            },
            "page.presence": (event) => {
              const frame = parse<PresenceEntry>(event);
              if (!frame) return;
              setPresence((prev) => [...prev.filter((p) => p.userId !== frame.userId), frame]);
            },
          },
        });
        if (cancelled) handle.close();
        else close = handle.close;
      } catch {
        // realtime is best-effort — the editor still saves over REST
      }
    })();

    return () => {
      cancelled = true;
      close?.();
    };
  }, [pageId, qc]);

  // Heartbeat + roster. Sent immediately so the current user shows up without
  // waiting a full interval.
  useEffect(() => {
    if (!pageId) return;
    let stopped = false;

    const beat = async () => {
      try {
        await api.pages.presence.heartbeat(pageId, { name: user?.name ?? "" });
        const roster = await api.pages.presence.list(pageId);
        if (!stopped) setPresence(roster.items);
      } catch {
        // ignore: presence is decoration, never a reason to surface an error
      }
    };

    void beat();
    const timer = setInterval(() => void beat(), HEARTBEAT_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pageId, user?.name]);

  return { presence: presence.filter((p) => p.userId !== user?.id) };
}

/** Workspace-wide tree mutations — refreshes the sidebar without polling. */
export function usePageTreeStream() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const qc = useQueryClient();

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    let close: (() => void) | undefined;

    void (async () => {
      try {
        const handle = await pageTreeStream(workspaceId, {
          events: {
            "tree.changed": () => qc.invalidateQueries({ queryKey: ["pages"] }),
          },
        });
        if (cancelled) handle.close();
        else close = handle.close;
      } catch {
        // best-effort
      }
    })();

    return () => {
      cancelled = true;
      close?.();
    };
  }, [workspaceId, qc]);
}

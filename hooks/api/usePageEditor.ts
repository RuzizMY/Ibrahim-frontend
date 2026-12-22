"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import type { BlockRow, DocBlock } from "@/lib/api";
import { applyRebalance, diffSnapshot, isEmpty } from "@/lib/blocknote/diff";
import { flatten, snapshotFromRows, type FlatBlock } from "@/lib/blocknote/mapping";
import { queryKeys } from "./queryKeys";

/**
 * The autosave engine.
 *
 * Holds a snapshot of what the server is known to have, diffs the editor
 * document against it on a debounce, and sends only the delta. Concurrency is
 * last-write-wins with a page-level version counter — see plans/18-pages.md in
 * the backend repo for why there is no CRDT here.
 */

export type SaveState = "idle" | "saving" | "saved" | "offline" | "conflict" | "error";

const DEBOUNCE_MS = 800;
/** A continuous typist must still checkpoint, so cap how long a save can be deferred. */
const MAX_WAIT_MS = 4000;

export interface UsePageEditorArgs {
  pageId: string;
  initialRows: BlockRow[];
  initialVersion: number;
  /** Reads the editor's current document. Called at save time, never stored. */
  getDocument: () => DocBlock[];
  /** Replace editor content after an unrecoverable conflict. */
  onReload?: (rows: BlockRow[]) => void;
}

export interface UsePageEditor {
  state: SaveState;
  lastSavedAt: Date | null;
  version: number;
  conflict: boolean;
  /** This tab's id — compare against an SSE frame's clientId to drop own echoes. */
  clientId: string;
  /** Call from the editor's onChange. */
  scheduleSave: () => void;
  /** Force an immediate save (blur, navigation, explicit action). */
  flush: () => Promise<void>;
  /** Discard local edits and reload the server's document. */
  reloadFromServer: () => Promise<void>;
  /** Adopt a version observed via SSE, so a remote edit does not cause a 409 loop. */
  noteRemoteVersion: (version: number) => void;
}

export function usePageEditor(args: UsePageEditorArgs): UsePageEditor {
  const { pageId, initialRows, initialVersion, getDocument, onReload } = args;
  const qc = useQueryClient();

  const snapshot = useRef<Map<string, FlatBlock>>(snapshotFromRows(initialRows));
  const baseVersion = useRef<number>(initialVersion);
  const inFlight = useRef(false);
  const dirty = useRef(false);
  const seq = useRef(0);
  const clientId = useRef<string>(
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `c${Date.now()}`,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstQueuedAt = useRef<number | null>(null);
  const conflictRetries = useRef(0);
  const getDoc = useRef(getDocument);
  getDoc.current = getDocument;

  const [state, setState] = useState<SaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [version, setVersion] = useState(initialVersion);

  // Re-seed when the route switches to a different page.
  useEffect(() => {
    snapshot.current = snapshotFromRows(initialRows);
    baseVersion.current = initialVersion;
    setVersion(initialVersion);
    conflictRetries.current = 0;
    setState("idle");
  }, [pageId, initialRows, initialVersion]);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    firstQueuedAt.current = null;
  };

  const save = useCallback(async (): Promise<void> => {
    if (inFlight.current) {
      dirty.current = true;
      return;
    }
    if (conflictRetries.current >= 2) return; // parked until the user resolves it

    const next = flatten(getDoc.current(), snapshot.current);
    const ops = diffSnapshot(snapshot.current, next);
    if (isEmpty(ops)) {
      setState((s) => (s === "saving" ? "saved" : s));
      return;
    }

    inFlight.current = true;
    dirty.current = false;
    setState("saving");

    try {
      const result = await api.pages.blocks.batch(
        pageId,
        { baseVersion: baseVersion.current, clientId: clientId.current, ops },
        // Deterministic per batch, monotonic across batches. Keying on
        // (pageId, baseVersion) would collide whenever a retry carries a
        // different payload at the same version.
        `${clientId.current}:${pageId}:${seq.current++}`,
      );

      snapshot.current = applyRebalance(next, result.rebalanced);
      baseVersion.current = result.version;
      setVersion(result.version);
      setLastSavedAt(new Date());
      setState("saved");
      conflictRetries.current = 0;
      qc.invalidateQueries({ queryKey: queryKeys.pageVersions(pageId), exact: false });
    } catch (err) {
      if (err instanceof ApiError && err.code === "stale_page_version") {
        conflictRetries.current += 1;
        // Refetch the server's rows, re-diff the *current* editor state against
        // them, and try once more. This is what gives LWW a sane shape: our
        // text wins for blocks we touched, theirs survives for blocks we did
        // not. A second failure means someone is actively typing — stop and let
        // the user decide rather than fight them.
        try {
          const fresh = await api.pages.blocks.list(pageId);
          snapshot.current = snapshotFromRows(fresh.items);
          baseVersion.current = fresh.version;
          setVersion(fresh.version);
          inFlight.current = false;
          if (conflictRetries.current < 2) {
            await save();
            return;
          }
          setState("conflict");
        } catch {
          setState("offline");
        }
      } else if (err instanceof ApiError) {
        setState("error");
      } else {
        // network failure — keep the snapshot so the next attempt resends the
        // same delta rather than losing it
        setState("offline");
        dirty.current = true;
      }
    } finally {
      inFlight.current = false;
      if (dirty.current && conflictRetries.current < 2) {
        dirty.current = false;
        void save();
      }
    }
  }, [pageId, qc]);

  const scheduleSave = useCallback(() => {
    if (firstQueuedAt.current === null) firstQueuedAt.current = Date.now();
    const waited = Date.now() - firstQueuedAt.current;
    if (timer.current) clearTimeout(timer.current);
    const delay = Math.min(DEBOUNCE_MS, Math.max(0, MAX_WAIT_MS - waited));
    timer.current = setTimeout(() => {
      clearTimer();
      void save();
    }, delay);
  }, [save]);

  const flush = useCallback(async () => {
    clearTimer();
    await save();
  }, [save]);

  const reloadFromServer = useCallback(async () => {
    const fresh = await api.pages.blocks.list(pageId);
    snapshot.current = snapshotFromRows(fresh.items);
    baseVersion.current = fresh.version;
    setVersion(fresh.version);
    conflictRetries.current = 0;
    setState("idle");
    onReload?.(fresh.items);
  }, [pageId, onReload]);

  /**
   * A remote edit landed. Adopting its version stops the next local save from
   * 409-ing on a base we already know is stale. The remote *content* is not
   * merged into the live editor — that is the CRDT problem, deliberately out of
   * scope; the UI shows a reload banner instead.
   */
  const noteRemoteVersion = useCallback((remote: number) => {
    if (remote > baseVersion.current) {
      baseVersion.current = remote;
      setVersion(remote);
    }
  }, []);

  // Flush on the ways a user leaves a page without blurring the editor.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onUnload = () => {
      if (timer.current) {
        clearTimer();
        void save();
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("beforeunload", onUnload);
      // unmounting mid-edit must not drop the pending delta
      if (timer.current) {
        clearTimeout(timer.current);
        void save();
      }
    };
  }, [flush, save]);

  return {
    state,
    lastSavedAt,
    version,
    conflict: state === "conflict",
    clientId: clientId.current,
    scheduleSave,
    flush,
    reloadFromServer,
    noteRemoteVersion,
  };
}

"use client";

// Node file browser (PLAN_2 P6).
//
// Every action here is a signed command against a live host, so nothing is
// speculative: no prefetch, no refetch-on-focus, no retry. Small reads and writes
// go through the plane; anything large uses a presigned transfer so the bytes
// travel between the browser and object storage directly.

import { useState } from "react";
import {
  ArrowUp,
  Download,
  File as FileIcon,
  Folder,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "@/components/api/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Frame, Panel, ProgressBar, StatusPill, confirmAction, statusTone } from "@/components/ops";
import {
  useDeleteNodeFile,
  useDownloadNodeFile,
  useNodeFileContent,
  useNodeFiles,
  useNodeTransfers,
  useUploadNodeFile,
  type UploadProgress,
} from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";

const parentOf = (path: string): string => {
  const trimmed = path.replace(/\/+$/, "");
  const cut = trimmed.lastIndexOf("/");
  return cut <= 0 ? "/" : trimmed.slice(0, cut);
};

const joinPath = (dir: string, name: string): string => `${dir.replace(/\/+$/, "")}/${name}`;

export function FileBrowser({ nodeId }: { nodeId: string }) {
  const [path, setPath] = useState("/");
  const [pending, setPending] = useState("/");
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);

  const listing = useNodeFiles(nodeId, path);
  const content = useNodeFileContent(nodeId, preview);
  const transfers = useNodeTransfers(nodeId);
  const removeFile = useDeleteNodeFile(nodeId);
  const upload = useUploadNodeFile(nodeId);
  const download = useDownloadNodeFile(nodeId);

  const go = (next: string) => {
    setPath(next);
    setPending(next);
    setPreview(null);
  };

  async function onUpload(file: File) {
    try {
      setProgress({ completed: 0, total: 1 });
      await upload.mutateAsync({ file, path: joinPath(path, file.name), onProgress: setProgress });
      toast.success(`${file.name} delivered to the host`);
      void listing.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setProgress(null);
    }
  }

  async function onDownload(target: string) {
    try {
      const res = await download.mutateAsync(target);
      if (res.downloadUrl) window.open(res.downloadUrl, "_blank", "noopener");
      // the host has to push the object first — the link is live once its command settles
      toast.success("Transfer started — the download opens once the host has pushed it");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Download failed");
    }
  }

  const storageOff = transfers.data && transfers.data.storageConfigured === false;

  const crumbs = path.split("/").filter(Boolean);

  return (
    <Frame
      crumbs={crumbs.length > 0 ? ["/", ...crumbs] : ["/"]}
      right={
        <>
          <Button
            size="icon"
            variant="ghost"
            className="size-7 text-muted-foreground hover:text-foreground"
            onClick={() => void listing.refetch()}
          >
            <RefreshCw className={`size-3.5 ${listing.isFetching ? "animate-spin" : ""}`} />
          </Button>
          {/* the Button primitive has no asChild, so the label styles itself */}
          <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 font-sans text-xs text-foreground transition-colors hover:bg-elev-2">
            <input
              type="file"
              className="hidden"
              disabled={upload.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onUpload(file);
                e.target.value = "";
              }}
            />
            {upload.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Upload
          </label>
        </>
      }
    >
      {/* path bar ------------------------------------------------------------ */}
      <div className="flex items-center gap-2">
        <Button
          size="icon"
          variant="ghost"
          className="size-8 text-muted-foreground hover:text-foreground"
          onClick={() => go(parentOf(path))}
        >
          <ArrowUp className="size-4" />
        </Button>
        <Input
          value={pending}
          onChange={(e) => setPending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go(pending);
          }}
          placeholder="/srv/app"
          className="h-8 bg-elev-2 tabular-nums text-xs"
        />
        <Button size="sm" variant="outline" onClick={() => go(pending)}>
          Open
        </Button>
      </div>

      {progress && (
        <div className="space-y-1.5">
          <ProgressBar
            label="upload"
            pct={progress.total > 0 ? (progress.completed / progress.total) * 100 : 0}
          />
          <p className="text-[11px] tabular-nums text-fg-subtle">
            uploading part {progress.completed} of {progress.total} — a failed part resumes, the finished ones
            are not re-sent
          </p>
        </div>
      )}
      {storageOff && (
        <p className="rounded-md bg-warn/12 px-2.5 py-1.5 text-xs text-warn">
          Object storage is not configured — browse, read, and small writes work; large transfers do not.
        </p>
      )}

      {/* listing -------------------------------------------------------------- */}
      {listing.isLoading ? (
        <div className="flex items-center gap-2 tabular-nums text-[11px] text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" /> asking the host…
        </div>
      ) : listing.isError ? (
        <div className="rounded-lg bg-error/12 p-3 text-xs text-error">
          {isApiError(listing.error) ? listing.error.message : "Failed to list the directory"}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
          {(listing.data?.items ?? []).length === 0 && (
            <p className="px-3 py-3 text-xs text-muted-foreground">Empty directory.</p>
          )}
          <ul className="divide-y divide-border">
            {(listing.data?.items ?? []).map((entry) => (
              <li
                key={entry.name}
                className="group flex h-9 items-center gap-3 px-3 text-xs transition-colors hover:bg-elev-3"
              >
                {entry.type === "dir" ? (
                  <Folder className="size-3.5 shrink-0 text-primary" />
                ) : (
                  <FileIcon className="size-3.5 shrink-0 text-fg-subtle" />
                )}
                <button
                  className="min-w-0 truncate text-left tabular-nums text-foreground hover:underline"
                  onClick={() =>
                    entry.type === "dir" ? go(joinPath(path, entry.name)) : setPreview(joinPath(path, entry.name))
                  }
                >
                  {entry.name}
                </button>
                <span className="ml-auto shrink-0 text-right text-[11px] tabular-nums text-fg-subtle">
                  {entry.size != null ? `${entry.size} B` : ""}
                </span>
                {entry.mode && (
                  <span className="hidden w-20 shrink-0 text-right text-[11px] tabular-nums text-fg-subtle sm:inline">
                    {entry.mode}
                  </span>
                )}
                <div className="flex w-14 shrink-0 items-center justify-end gap-0.5">
                  {entry.type !== "dir" && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-6 text-fg-subtle hover:text-foreground"
                        onClick={() => void onDownload(joinPath(path, entry.name))}
                      >
                        <Download className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-6 text-fg-subtle hover:text-error"
                        onClick={async () => {
                          const target = joinPath(path, entry.name);
                          // deleting a file on a production host is not an undo-able action
                          if (
                            !(await confirmAction({
                              title: `Delete ${entry.name} on this host?`,
                              description: `${target} is removed from the host. This cannot be undone.`,
                              confirmLabel: "Delete",
                              tone: "danger",
                            }))
                          )
                            return;
                          try {
                            await removeFile.mutateAsync(target);
                            toast.success("Deleted");
                            void listing.refetch();
                          } catch (err) {
                            toast.error(isApiError(err) ? err.message : "Delete failed");
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {listing.data?.truncated && (
            <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-warn">
              Listing truncated by the agent — narrow the path.
            </p>
          )}
        </div>
      )}

      {/* preview -------------------------------------------------------------- */}
      {preview && (
        <Panel
          title={<span className="tabular-nums">{preview}</span>}
          meta={
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setPreview(null)}
            >
              Close
            </Button>
          }
        >
          <div className="space-y-2">
            {content.isLoading ? (
              <Loader2 className="size-3.5 animate-spin text-fg-subtle" />
            ) : content.isError ? (
              <p className="text-xs text-error">
                {isApiError(content.error) ? content.error.message : "Failed to read the file"}
              </p>
            ) : (
              <>
                {content.data?.truncated && <StatusPill status="warn">{content.data.truncated}</StatusPill>}
                <pre className="max-h-64 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-5 text-muted-foreground">
                  {content.data?.content ?? ""}
                </pre>
              </>
            )}
          </div>
        </Panel>
      )}

      {/* transfer log ----------------------------------------------------------- */}
      {(transfers.data?.items ?? []).length > 0 && (
        <Panel title="Transfers" meta={(transfers.data?.items ?? []).length}>
          <ul className="-mx-1 divide-y divide-border">
            {(transfers.data?.items ?? []).map((transfer) => (
              <li key={transfer.id} className="flex min-h-9 items-center gap-3 px-1 py-1.5 text-xs">
                <StatusPill status={statusTone(transfer.status)} className="w-[84px] justify-center">
                  {transfer.status}
                </StatusPill>
                <span className="min-w-0 truncate tabular-nums text-foreground">{transfer.path}</span>
                <span className="hidden tabular-nums text-[11px] text-fg-subtle sm:inline">{transfer.direction}</span>
                {transfer.partCount != null && (
                  <span className="ml-auto shrink-0 text-[11px] tabular-nums text-fg-subtle">
                    {transfer.completedParts.length}/{transfer.partCount} parts
                  </span>
                )}
                {transfer.error && <span className="truncate text-error">{transfer.error}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Frame>
  );
}

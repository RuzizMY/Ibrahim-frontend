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

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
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

  return (
    <div className="space-y-4">
      {/* path bar ------------------------------------------------------------ */}
      <div className="flex items-center gap-2">
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => go(parentOf(path))}>
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Input
          value={pending}
          onChange={(e) => setPending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go(pending);
          }}
          placeholder="/srv/app"
          className="h-8 font-mono text-xs"
        />
        <Button size="sm" variant="outline" onClick={() => go(pending)}>
          Open
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => void listing.refetch()}>
          <RefreshCw className={`h-4 w-4 ${listing.isFetching ? "animate-spin" : ""}`} />
        </Button>
        {/* the Button primitive has no asChild, so the label styles itself */}
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs hover:bg-muted/50">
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
          {upload.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          Upload
        </label>
      </div>

      {progress && (
        <p className="text-xs text-muted-foreground">
          uploading part {progress.completed} of {progress.total} — a failed part resumes, the finished ones
          are not re-sent
        </p>
      )}
      {storageOff && (
        <p className="text-xs text-amber-500">
          Object storage is not configured — browse, read, and small writes work; large transfers do not.
        </p>
      )}

      {/* listing -------------------------------------------------------------- */}
      {listing.isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> asking the host…
        </div>
      ) : listing.isError ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          {isApiError(listing.error) ? listing.error.message : "Failed to list the directory"}
        </div>
      ) : (
        <div className="space-y-1">
          {(listing.data?.items ?? []).length === 0 && (
            <p className="text-xs text-muted-foreground">Empty directory.</p>
          )}
          {(listing.data?.items ?? []).map((entry) => (
            <div
              key={entry.name}
              className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-xs"
            >
              {entry.type === "dir" ? (
                <Folder className="h-3.5 w-3.5 text-primary" />
              ) : (
                <FileIcon className="h-3.5 w-3.5 text-muted-foreground" />
              )}
              <button
                className="font-mono hover:underline"
                onClick={() =>
                  entry.type === "dir" ? go(joinPath(path, entry.name)) : setPreview(joinPath(path, entry.name))
                }
              >
                {entry.name}
              </button>
              <span className="text-muted-foreground">{entry.size != null ? `${entry.size} B` : ""}</span>
              {entry.mode && <span className="text-muted-foreground">{entry.mode}</span>}
              {entry.type !== "dir" && (
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={() => void onDownload(joinPath(path, entry.name))}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={async () => {
                      const target = joinPath(path, entry.name);
                      // deleting a file on a production host is not an undo-able action
                      if (!window.confirm(`Delete ${target} on this host? This cannot be undone.`)) return;
                      try {
                        await removeFile.mutateAsync(target);
                        toast.success("Deleted");
                        void listing.refetch();
                      } catch (err) {
                        toast.error(isApiError(err) ? err.message : "Delete failed");
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          ))}
          {listing.data?.truncated && (
            <p className="text-xs text-amber-500">Listing truncated by the agent — narrow the path.</p>
          )}
        </div>
      )}

      {/* preview -------------------------------------------------------------- */}
      {preview && (
        <>
          <Separator />
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Label className="font-mono text-xs">{preview}</Label>
              <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={() => setPreview(null)}>
                Close
              </Button>
            </div>
            {content.isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : content.isError ? (
              <p className="text-xs text-destructive">
                {isApiError(content.error) ? content.error.message : "Failed to read the file"}
              </p>
            ) : (
              <>
                {content.data?.truncated && (
                  <Badge variant="outline" className="border-amber-500 text-amber-500">
                    {content.data.truncated}
                  </Badge>
                )}
                <pre className="max-h-64 overflow-auto rounded-lg border border-border/60 bg-muted/30 p-3 font-mono text-[11px]">
                  {content.data?.content ?? ""}
                </pre>
              </>
            )}
          </div>
        </>
      )}

      {/* transfer log ----------------------------------------------------------- */}
      {(transfers.data?.items ?? []).length > 0 && (
        <>
          <Separator />
          <div className="space-y-1">
            <Label className="text-xs">Transfers</Label>
            {(transfers.data?.items ?? []).map((transfer) => (
              <div
                key={transfer.id}
                className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-xs"
              >
                <Badge
                  variant="outline"
                  className={
                    transfer.status === "completed"
                      ? "border-emerald-500 px-1.5 py-0 text-[10px] text-emerald-500"
                      : transfer.status === "failed"
                        ? "border-destructive px-1.5 py-0 text-[10px] text-destructive"
                        : "border-border px-1.5 py-0 text-[10px] text-muted-foreground"
                  }
                >
                  {transfer.status}
                </Badge>
                <span className="font-mono">{transfer.path}</span>
                <span className="text-muted-foreground">{transfer.direction}</span>
                {transfer.partCount != null && (
                  <span className="text-muted-foreground">
                    {transfer.completedParts.length}/{transfer.partCount} parts
                  </span>
                )}
                {transfer.error && <span className="text-destructive">{transfer.error}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

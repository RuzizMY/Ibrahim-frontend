"use client";

// BURPSUITE Phase 6 — capture by import: a HAR exported from the browser's
// network panel. The file holds every site the browser spoke to, so everything
// outside the target's origin is dropped here, before anything is uploaded.
import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useImportSecurityHar } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityImportResult, SecurityTarget } from "@/lib/api/endpoints/security";
import { SECURITY_DIALOG_WIDE } from "./shared";

/** Characters of one body sent up. The server keeps less; this only keeps the upload small. */
const MAX_BODY_CHARS = 70_000;
const MAX_ENTRIES = 1000;

interface HarEntry {
  request?: { url?: string; postData?: { text?: string } | null };
  response?: { content?: { text?: string; encoding?: string } | null } | null;
}

interface Parsed {
  fileName: string;
  total: number;
  /** entries for the target's origin, bodies trimmed */
  entries: HarEntry[];
}

const trim = (text: string | undefined): string | undefined => (text && text.length > MAX_BODY_CHARS ? text.slice(0, MAX_BODY_CHARS) : text);

function parseHar(fileName: string, text: string, origin: string): Parsed {
  const har = JSON.parse(text) as { log?: { entries?: HarEntry[] } };
  const all = har.log?.entries;
  if (!Array.isArray(all)) throw new Error("This file has no log.entries — is it a HAR?");
  const entries: HarEntry[] = [];
  for (const entry of all) {
    try {
      if (new URL(entry.request?.url ?? "").origin !== origin) continue;
    } catch {
      continue;
    }
    const content = entry.response?.content;
    entries.push({
      ...entry,
      request: { ...entry.request, postData: entry.request?.postData ? { ...entry.request.postData, text: trim(entry.request.postData.text) } : entry.request?.postData },
      // a base64 body cut mid-way no longer decodes, so a long one is left out rather than trimmed
      response: entry.response && {
        ...entry.response,
        content: content && { ...content, text: content.encoding === "base64" && (content.text?.length ?? 0) > MAX_BODY_CHARS ? undefined : trim(content.text) },
      },
    });
  }
  return { fileName, total: all.length, entries };
}

export function ImportHarDialog({ target, onClose }: { target: SecurityTarget; onClose: () => void }) {
  const importHar = useImportSecurityHar();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<SecurityImportResult | null>(null);
  const origin = new URL(target.baseUrl).origin;

  const onFile = async (file: File | undefined) => {
    setParsed(null);
    setProblem(null);
    setResult(null);
    if (!file) return;
    try {
      setParsed(parseHar(file.name, await file.text(), origin));
    } catch (err) {
      setProblem(err instanceof SyntaxError ? "This file is not valid JSON." : err instanceof Error ? err.message : "Could not read the file.");
    }
  };

  const submit = () => {
    if (!parsed) return;
    importHar.mutate(
      { targetId: target.id, har: { log: { entries: parsed.entries.slice(0, MAX_ENTRIES) } } },
      {
        onSuccess: (res) => {
          setResult(res);
          toast.success(`${res.captured} request${res.captured === 1 ? "" : "s"} captured`);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not import the capture"),
      },
    );
  };

  const forTarget = parsed?.entries.length ?? 0;

  return (
    <Dialog open onOpenChange={(next) => !next && !importHar.isPending && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Import captured traffic</DialogTitle>
          <DialogDescription>
            In the browser&apos;s network panel, use the application, then export the requests as a HAR file. Importing sends nothing to the target.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-[13px]">
          <Input type="file" accept=".har,.json,application/json" onChange={(e) => onFile(e.target.files?.[0])} disabled={importHar.isPending} />
          {problem && <Notice tone="error">{problem}</Notice>}

          {parsed && !result && (
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
              <dt className="text-fg-subtle">In the file</dt>
              <dd className="tabular-nums text-foreground">{parsed.total} requests</dd>
              <dt className="text-fg-subtle">To this target</dt>
              <dd className="tabular-nums text-foreground">
                {forTarget} to <span className="font-mono">{origin}</span>
                {forTarget > MAX_ENTRIES && <span className="text-fg-subtle"> · the first {MAX_ENTRIES} are imported</span>}
              </dd>
              <dt className="text-fg-subtle">Left on this device</dt>
              <dd className="tabular-nums text-foreground">{parsed.total - forTarget} to other sites — never uploaded</dd>
            </dl>
          )}
          {parsed && !result && forTarget === 0 && <Notice tone="warn">Nothing in this file was sent to {origin}.</Notice>}

          {result && (
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
              <dt className="text-fg-subtle">Captured</dt>
              <dd className="tabular-nums text-foreground">{result.captured}</dd>
              <dt className="text-fg-subtle">Outside the scope</dt>
              <dd className="tabular-nums text-foreground">{result.outOfScope} — a blocked path, or outside the base URL</dd>
              {result.invalid > 0 && (
                <>
                  <dt className="text-fg-subtle">Not readable</dt>
                  <dd className="tabular-nums text-foreground">{result.invalid}</dd>
                </>
              )}
              {result.overLimit > 0 && (
                <>
                  <dt className="text-fg-subtle">Over the limit</dt>
                  <dd className="tabular-nums text-foreground">{result.overLimit}</dd>
                </>
              )}
            </dl>
          )}

          <p className="text-xs text-fg-subtle">
            Cookies, authorization headers, tokens and keys are removed before a request is stored. A replay signs in with the target&apos;s own
            stored credential instead.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={importHar.isPending}>
            {result ? "Done" : "Cancel"}
          </Button>
          {!result && (
            <Button onClick={submit} disabled={forTarget === 0 || importHar.isPending}>
              {importHar.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Upload className="mr-1.5 size-3.5" />}
              Import {Math.min(forTarget, MAX_ENTRIES)} request{forTarget === 1 ? "" : "s"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

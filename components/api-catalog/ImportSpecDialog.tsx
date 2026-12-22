"use client";

// Spec ingest dialog (PLAN_4 P2): paste, upload a file, fetch a URL, or point at
// a git path. The parse happens server-side — the browser never interprets the
// document, so what the catalog stores is exactly what was submitted.

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useImportSpec } from "@/hooks/api/useApiCatalog";
import type { ImportResult, SpecSource } from "@/lib/api/endpoints/api-catalog";
import { FileUp, Loader2 } from "lucide-react";

type Mode = "paste" | "file" | "url" | "git";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Import into an existing API instead of resolving one by slug. */
  apiId?: string;
  onImported?: (result: ImportResult) => void;
}

const MAX_BYTES = 5 * 1024 * 1024;

export function ImportSpecDialog({ open, onOpenChange, apiId, onImported }: Props) {
  const [mode, setMode] = useState<Mode>("paste");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [filename, setFilename] = useState("");
  const [url, setUrl] = useState("");
  const [provider, setProvider] = useState<"github" | "gitlab">("github");
  const [repo, setRepo] = useState("");
  const [path, setPath] = useState("");
  const [gitRef, setGitRef] = useState("main");
  const fileInput = useRef<HTMLInputElement>(null);

  const importSpec = useImportSpec();

  const reset = () => {
    setContent("");
    setFilename("");
    setUrl("");
    setRepo("");
    setPath("");
    setName("");
  };

  const source = (): SpecSource | null => {
    if (mode === "paste" || mode === "file") {
      if (!content.trim()) return null;
      return { kind: "upload", ...(filename ? { filename } : {}), content };
    }
    if (mode === "url") return url.trim() ? { kind: "url", url: url.trim() } : null;
    if (!repo.trim() || !path.trim()) return null;
    return { kind: "git", provider, repo: repo.trim(), path: path.trim(), ref: gitRef.trim() || "main" };
  };

  const pickFile = async (file: File) => {
    if (file.size > MAX_BYTES) {
      toast.error("Specifications are capped at 5 MB.");
      return;
    }
    setFilename(file.name);
    setContent(await file.text());
  };

  const submit = async () => {
    const src = source();
    if (!src) {
      toast.error("Provide a specification first.");
      return;
    }
    try {
      const result = await importSpec.mutateAsync({
        ...(apiId ? { apiId } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        source: src,
      });
      if (result.unchanged) {
        toast.success("Already up to date — these exact bytes are already stored.");
      } else {
        const { endpoints, schemas } = result.counts;
        toast.success(`Imported ${endpoints} endpoints and ${schemas} schemas.`);
      }
      if (result.warnings.length > 0) {
        toast.error(`${result.warnings.length} parser warning(s) — see the revision detail.`);
      }
      onImported?.(result);
      reset();
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not import the specification.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import specification</DialogTitle>
          <DialogDescription>
            OpenAPI 3.x or Swagger 2.0, JSON or YAML. A revision is identified by its content, so
            re-importing unchanged bytes is a no-op.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!apiId && (
            <div className="space-y-1.5">
              <Label className="text-xs">Name (optional)</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Defaults to the document title"
              />
            </div>
          )}

          <Tabs value={mode} onValueChange={(v) => setMode((v as Mode) ?? "paste")}>
            <TabsList className="group-data-horizontal/tabs:h-8">
              <TabsTrigger value="paste" className="flex-none px-3 text-xs">Paste</TabsTrigger>
              <TabsTrigger value="file" className="flex-none px-3 text-xs">File</TabsTrigger>
              <TabsTrigger value="url" className="flex-none px-3 text-xs">URL</TabsTrigger>
              <TabsTrigger value="git" className="flex-none px-3 text-xs">Git</TabsTrigger>
            </TabsList>

            <TabsContent value="paste" className="pt-3">
              <Textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={"openapi: 3.0.3\ninfo:\n  title: My API\n  version: 1.0.0\npaths: {}"}
                className="h-56 font-mono text-xs leading-5"
              />
            </TabsContent>

            <TabsContent value="file" className="pt-3">
              <input
                ref={fileInput}
                type="file"
                accept=".json,.yaml,.yml,application/json,text/yaml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void pickFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong bg-elev-2 px-4 py-10 text-center transition-colors hover:bg-elev-3"
              >
                <FileUp className="size-5 text-fg-subtle" />
                <span className="text-[13px] text-foreground">
                  {filename || "Choose a .json / .yaml specification"}
                </span>
                <span className="text-[11px] text-fg-subtle">
                  {content ? `${(new Blob([content]).size / 1024).toFixed(1)} KB loaded` : "Up to 5 MB"}
                </span>
              </button>
            </TabsContent>

            <TabsContent value="url" className="space-y-1.5 pt-3">
              <Label className="text-xs">Specification URL</Label>
              <Input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/openapi.json"
              />
              <p className="text-[11px] text-fg-subtle">
                Fetched server-side through the SSRF guard. Private-range hosts need an egress
                allowlist entry.
              </p>
            </TabsContent>

            <TabsContent value="git" className="space-y-3 pt-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Provider</Label>
                  <Select
                    value={provider}
                    onValueChange={(v) => setProvider((v as "github" | "gitlab") ?? "github")}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="github">GitHub</SelectItem>
                      <SelectItem value="gitlab">GitLab</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Ref</Label>
                  <Input value={gitRef} onChange={(e) => setGitRef(e.target.value)} placeholder="main" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Repository</Label>
                <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Path</Label>
                <Input
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="docs/openapi.yaml"
                />
              </div>
              <p className="text-[11px] text-fg-subtle">
                Public repositories only in this phase — the raw file is fetched without credentials.
              </p>
            </TabsContent>
          </Tabs>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importSpec.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={importSpec.isPending}>
            {importSpec.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

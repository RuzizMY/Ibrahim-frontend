"use client";

// PLAN_11 R6 §30 — the files this release keeps serving after the next one ships.
//
// The card exists because the one thing the platform cannot do on the app's
// behalf is point the browser here: `assetPrefix` is baked into the pages at
// BUILD time by the framework's own config. So the base URL is shown, copyable,
// with the single line of config that uses it — and the pipeline already exports
// it as ASSET_PREFIX, so that line needs no editing per release.

import { useState } from "react";
import { Check, Copy, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProjectStaticAssets } from "@/hooks/api/usePipelines";

const kb = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function StaticAssetsCard({ projectId }: { projectId: string }) {
  const { data } = useProjectStaticAssets(projectId);
  const [copied, setCopied] = useState(false);

  const baseUrl = data?.baseUrl ?? "";
  const bundles = data?.bundles ?? [];

  const copy = () => {
    void navigator.clipboard.writeText(baseUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Asset base URL</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg border border-border/60 bg-muted/40 px-2 py-1.5 font-mono text-xs">
            {baseUrl || "—"}
          </code>
          <Button variant="outline" size="sm" disabled={!baseUrl} onClick={copy}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Point your framework at it once and every release is covered — the build already receives it as{" "}
          <span className="font-mono">ASSET_PREFIX</span>. For Next.js that is{" "}
          <span className="font-mono">assetPrefix: process.env.ASSET_PREFIX</span> in{" "}
          <span className="font-mono">next.config.js</span>. Until it is set, pages ask the running app for their own
          files, which is today&apos;s behaviour.
        </p>
      </div>

      {bundles.length === 0 ? (
        <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
          <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Nothing published yet. A build publishes here when the pipeline has a &ldquo;Keep this release&rsquo;s
            files&rdquo; step — it is added automatically for frameworks that produce content-hashed assets.
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          {bundles.map((bundle, i) => (
            <div
              key={bundle.runId}
              className="flex items-center gap-2 rounded-lg border border-border/60 px-2 py-1.5 text-xs"
            >
              {i === 0 ? (
                <Badge variant="outline" className="border-emerald-500 text-[10px] text-emerald-500">
                  current
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px]">
                  kept
                </Badge>
              )}
              <span className="font-mono text-muted-foreground">/{bundle.urlPath}</span>
              <span className="text-muted-foreground">
                {bundle.files} files · {kb(bundle.bytes)}
              </span>
              <span className="ml-auto text-muted-foreground/70">
                {new Date(bundle.publishedAt).toLocaleString()}
              </span>
            </div>
          ))}
          <p className="pt-1 text-[11px] text-muted-foreground">
            A browser still running an older release keeps getting that release&rsquo;s files from here, instead of a
            404 from the pods that replaced it. The oldest bundle is deleted when a new one is published.
          </p>
        </div>
      )}
    </div>
  );
}

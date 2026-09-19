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
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ops";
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
        <span className="text-[11px] text-fg-subtle">Asset base URL</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-md border border-border bg-elev-2 px-2 py-1.5 font-mono text-xs text-foreground">
            {baseUrl || "—"}
          </code>
          <Button variant="outline" size="sm" disabled={!baseUrl} onClick={copy}>
            {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          Point your framework at it once and every release is covered — the build already receives it as{" "}
          <code className="font-mono text-muted-foreground">ASSET_PREFIX</code>. For Next.js that is{" "}
          <code className="font-mono text-muted-foreground">assetPrefix: process.env.ASSET_PREFIX</code> in{" "}
          <code className="font-mono text-muted-foreground">next.config.js</code>. Until it is set, pages ask the running app for their own
          files, which is today&apos;s behaviour.
        </p>
      </div>

      {bundles.length === 0 ? (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-elev-2 p-3.5 text-xs text-muted-foreground">
          <Layers className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
          <span>
            Nothing published yet. A build publishes here when the pipeline has a &ldquo;Keep this release&rsquo;s
            files&rdquo; step — it is added automatically for frameworks that produce content-hashed assets.
          </span>
        </div>
      ) : (
        <div>
          <ul className="-mx-1 divide-y divide-border">
            {bundles.map((bundle, i) => (
              <li key={bundle.runId} className="flex h-9 items-center gap-3 px-1 text-xs">
                <StatusPill status={i === 0 ? "ok" : "neutral"} className="w-[74px] justify-center">
                  {i === 0 ? "current" : "kept"}
                </StatusPill>
                <span className="truncate text-foreground">/{bundle.urlPath}</span>
                <span className="hidden whitespace-nowrap tabular-nums text-[11px] text-fg-subtle sm:inline">
                  {bundle.files} files · {kb(bundle.bytes)}
                </span>
                <span className="ml-auto whitespace-nowrap tabular-nums text-[11px] text-fg-subtle">
                  {new Date(bundle.publishedAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
          <p className="pt-2 text-[11px] text-fg-subtle">
            A browser still running an older release keeps getting that release&rsquo;s files from here, instead of a
            404 from the pods that replaced it. The oldest bundle is deleted when a new one is published.
          </p>
        </div>
      )}
    </div>
  );
}

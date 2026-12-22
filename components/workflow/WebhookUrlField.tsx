"use client";

// The ingress URL for a webhook-triggered workflow.
//
// The token in it is minted server-side on the first save that carries a
// webhook trigger, and survives later saves that keep the type — so the URL is
// only known after a round-trip, never while the trigger is still unsaved.
// `webhookUrl` comes back on the workflow itself; there is nothing to compute
// here.

import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/api/toast";

export function WebhookUrlField({
  url,
  variant = "block",
}: {
  /** `workflow.webhookUrl` — absent until the webhook trigger has been saved */
  url?: string | null;
  /** `inline` fits the canvas toolbar; `block` fits a form card */
  variant?: "block" | "inline";
}) {
  const copy = () => {
    if (!url) return;
    void navigator.clipboard.writeText(url);
    toast.success("Webhook URL copied");
  };

  if (variant === "inline") {
    return url ? (
      <div className="flex items-center gap-1">
        <Input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          title={`POST here to start a run — ${url}`}
          className="h-7 w-44 text-[11px] sm:w-64"
        />
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          onClick={copy}
          title="Copy webhook URL"
        >
          <Copy className="size-3.5" />
        </Button>
      </div>
    ) : (
      <span className="whitespace-nowrap text-[11px] text-fg-subtle">
        Save to generate the URL
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <Label className="text-xs">Webhook URL</Label>
      {url ? (
        <>
          <div className="flex gap-2">
            <Input
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="text-xs"
            />
            <Button variant="outline" size="icon" onClick={copy} title="Copy webhook URL">
              <Copy className="size-3.5" />
            </Button>
          </div>
          <p className="text-[11px] text-fg-subtle">
            <code className="font-mono text-muted-foreground">POST</code> here to start a run — the request body becomes the run context.
            The token is a credential: anyone holding this URL can trigger the workflow.
          </p>
        </>
      ) : (
        <p className="text-[11px] text-fg-subtle">
          Save the workflow — the URL is generated with it.
        </p>
      )}
    </div>
  );
}

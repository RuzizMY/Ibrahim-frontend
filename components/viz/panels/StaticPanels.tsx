"use client";

// PLAN_12 D2 — the furniture: text, image, divider, iframe.
//
// These read no data at all, which is why they carry `queryMode: "static"` on
// the server and never reach a data source. Two rules hold here: the text panel
// renders TEXT, never HTML — a dashboard config is authored by whoever can edit
// the dashboard and viewed by whoever holds the share link, so a config that
// could inject markup would make an editor into a script author for every
// viewer — and an iframe URL must be https, checked again at render because the
// panel is drawn from JSON that may predate the validation.

import { cn } from "@/lib/utils";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import { PanelMessage } from "./shared";

export function TextPanel({ config, height }: PanelRenderProps) {
  const body = config.text?.body ?? "";
  if (!body.trim()) {
    return <PanelMessage text="Write something in the panel settings." height={height} />;
  }
  return (
    <div
      className={cn(
        "h-full overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground",
        config.text?.align === "center" && "text-center",
      )}
    >
      {body}
    </div>
  );
}

export function ImagePanel({ config, height }: PanelRenderProps) {
  const url = config.image?.url;
  if (!url) return <PanelMessage text="Add an image URL in the panel settings." height={height} />;
  return (
    // An arbitrary remote URL cannot go through next/image without allow-listing
    // every host a user might paste; the panel is decoration, not a page-weight
    // concern.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={config.image?.alt ?? ""}
      className={cn("h-full w-full rounded-md", config.image?.fit === "cover" ? "object-cover" : "object-contain")}
    />
  );
}

export function DividerPanel({ config }: PanelRenderProps) {
  const label = config.divider?.label;
  return (
    <div className="flex h-full items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      {label && <span className="shrink-0 text-xs uppercase tracking-wide text-muted-foreground">{label}</span>}
      {label && <span className="h-px flex-1 bg-border" />}
    </div>
  );
}

export function IframePanel({ config, height }: PanelRenderProps) {
  const url = config.iframe?.url;
  if (!url) return <PanelMessage text="Add an https URL in the panel settings." height={height} />;
  if (!url.startsWith("https://")) {
    return <PanelMessage text="Embedded pages must be served over https." height={height} />;
  }
  return (
    <iframe
      src={url}
      title={config.subtitle ?? "Embedded page"}
      className="h-full w-full rounded-md border border-border"
      // The embedded page is a third party: no same-origin access to this app,
      // no top-level navigation, no popups. Scripts are allowed because an
      // embed that cannot run any is rarely worth embedding.
      sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer"
      loading="lazy"
    />
  );
}

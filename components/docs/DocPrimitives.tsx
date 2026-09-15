"use client";

// Building blocks for `/docs`. Kept deliberately small: a section with an anchor,
// a screenshot slot that renders a placeholder until a real image is dropped in,
// a copyable code block, a callout and a numbered step list.

import { useState, type ReactNode } from "react";
import { Check, Copy, ImageIcon, Info, Link2, Lightbulb, Sparkles, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export function DocSection({
  id,
  title,
  eyebrow,
  children,
}: {
  id: string;
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} data-doc-section className="scroll-mt-6 border-t border-border/60 pt-10 first:border-t-0 first:pt-0">
      {eyebrow && (
        <p className="mb-1 text-xs font-medium uppercase tracking-wider text-primary">{eyebrow}</p>
      )}
      <h2 className="group flex items-center gap-2 text-2xl font-semibold tracking-tight">
        {title}
        <a
          href={`#${id}`}
          aria-label={`Link to ${title}`}
          className="opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-foreground"
        >
          <Link2 className="h-4 w-4" />
        </a>
      </h2>
      <div className="mt-4 space-y-4 text-sm leading-relaxed text-muted-foreground [&_strong]:text-foreground">
        {children}
      </div>
    </section>
  );
}

export function DocSubheading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="scroll-mt-6 pt-2 text-base font-semibold text-foreground">
      {children}
    </h3>
  );
}

/**
 * A screenshot slot. Without `src` it draws a dashed placeholder naming the file
 * it expects, so adding the real picture is: save it under `public/docs/`, then
 * pass `src="/docs/<file>"`.
 */
export function DocImage({
  src,
  alt,
  caption,
  file,
  className,
}: {
  src?: string;
  alt: string;
  caption?: string;
  /** Suggested file name under `public/docs/` — shown on the placeholder. */
  file?: string;
  className?: string;
}) {
  return (
    <figure className={cn("space-y-2", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="w-full rounded-xl border border-border/60" />
      ) : (
        <div
          role="img"
          aria-label={`Screenshot placeholder: ${alt}`}
          className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/30 p-6 text-center"
        >
          <ImageIcon className="h-8 w-8 text-muted-foreground/60" />
          <p className="text-sm font-medium text-foreground/80">{alt}</p>
          {file && (
            <code className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
              public/docs/{file}
            </code>
          )}
        </div>
      )}
      {caption && <figcaption className="text-xs text-muted-foreground">{caption}</figcaption>}
    </figure>
  );
}

/** Clipboard write with a brief "copied" flag for the button that triggered it. */
function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — nothing useful to do */
    }
  };
  return { copied, copy };
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const { copied, copy } = useCopy(code);
  return (
    <div className="relative overflow-hidden rounded-lg border border-border/60 bg-muted/50">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">{lang ?? "text"}</span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export type CodeTab = {
  id: string;
  label: string;
  /** One or more code blocks, each with an optional heading such as "1. Install". */
  blocks: { title?: string; lang: string; code: string }[];
  note?: ReactNode;
  /** A ready-to-paste brief for an AI coding assistant; adds a "Copy AI prompt" button. */
  prompt?: string;
};

/** Copies a tab's AI prompt — its own component so the "copied" flag resets per tab. */
function CopyPromptButton({ prompt }: { prompt: string }) {
  const { copied, copy } = useCopy(prompt);
  return (
    <button
      type="button"
      onClick={copy}
      className="flex shrink-0 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Sparkles className="h-3.5 w-3.5" />}
      {copied ? "Prompt copied" : "Copy AI prompt"}
    </button>
  );
}

/** Language / framework switcher over code blocks — one tab visible at a time. */
export function CodeTabs({ tabs }: { tabs: CodeTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const tab = tabs.find((t) => t.id === active) ?? tabs[0];
  if (!tab) return null;
  const panelHeader = tab.prompt && (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
      <p className="text-xs text-muted-foreground">
        Using an AI coding assistant? Copy a prompt with this {tab.label} setup and paste it into your assistant.
      </p>
      <CopyPromptButton key={tab.id} prompt={tab.prompt} />
    </div>
  );
  return (
    <div className="rounded-xl border border-border/60 bg-card">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border/60 p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tab.id}
            onClick={() => setActive(t.id)}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              t.id === tab.id
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="space-y-3 p-3">
        {panelHeader}
        {tab.blocks.map((b, i) => (
          <div key={`${tab.id}-${i}`} className="space-y-1.5">
            {b.title && <p className="text-xs font-medium text-foreground">{b.title}</p>}
            <CodeBlock lang={b.lang} code={b.code} />
          </div>
        ))}
        {tab.note && <div className="text-xs leading-relaxed text-muted-foreground">{tab.note}</div>}
      </div>
    </div>
  );
}

const CALLOUT = {
  note: { icon: Info, className: "border-primary/40 bg-primary/5", iconClass: "text-primary" },
  tip: { icon: Lightbulb, className: "border-emerald-500/40 bg-emerald-500/5", iconClass: "text-emerald-500" },
  warning: { icon: TriangleAlert, className: "border-amber-500/40 bg-amber-500/5", iconClass: "text-amber-500" },
} as const;

export function Callout({
  kind = "note",
  title,
  children,
}: {
  kind?: keyof typeof CALLOUT;
  title?: string;
  children: ReactNode;
}) {
  const { icon: Icon, className, iconClass } = CALLOUT[kind];
  return (
    <div className={cn("flex gap-3 rounded-lg border p-3", className)}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", iconClass)} />
      <div className="space-y-1 text-sm">
        {title && <p className="font-medium text-foreground">{title}</p>}
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-4 [counter-reset:step]">{children}</ol>;
}

export function Step({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <li className="relative pl-9 [counter-increment:step] before:absolute before:left-0 before:top-0 before:flex before:h-6 before:w-6 before:items-center before:justify-center before:rounded-full before:bg-primary/15 before:text-xs before:font-semibold before:text-primary before:content-[counter(step)]">
      <p className="font-medium text-foreground">{title}</p>
      {children && <div className="mt-1.5 space-y-3">{children}</div>}
    </li>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <code className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground">
      {children}
    </code>
  );
}

/** A two-column "term → meaning" table that stays readable at phone width. */
export function DefList({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border/60">
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([term, meaning], i) => (
            <tr key={i} className="border-b border-border/60 last:border-b-0">
              <td className="w-48 whitespace-nowrap bg-muted/30 px-3 py-2 align-top font-medium text-foreground">
                {term}
              </td>
              <td className="px-3 py-2 align-top text-muted-foreground">{meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

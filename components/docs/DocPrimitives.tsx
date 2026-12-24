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
    <section id={id} data-doc-section className="scroll-mt-6 border-t border-border pt-10 first:border-t-0 first:pt-0">
      {eyebrow && <p className="mb-1 text-xs font-medium text-primary">{eyebrow}</p>}
      <h2 className="group flex items-center gap-2 text-xl font-semibold tracking-tight text-balance text-foreground">
        {title}
        <a
          href={`#${id}`}
          aria-label={`Link to ${title}`}
          className="text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground"
        >
          <Link2 className="size-4" />
        </a>
      </h2>
      <div className="mt-4 space-y-4 text-[13px] leading-relaxed text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground">
        {children}
      </div>
    </section>
  );
}

export function DocSubheading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="scroll-mt-6 pt-2 text-sm font-semibold text-foreground">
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
        <img src={src} alt={alt} className="w-full rounded-lg border border-border" />
      ) : (
        <div
          role="img"
          aria-label={`Screenshot placeholder: ${alt}`}
          className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong bg-elev-2 p-6 text-center"
        >
          <ImageIcon className="size-6 text-fg-subtle" />
          <p className="text-[13px] font-medium text-muted-foreground">{alt}</p>
          {file && (
            <code className="rounded-md bg-elev-3 px-2 py-0.5 font-mono text-[11px] text-fg-subtle">
              public/docs/{file}
            </code>
          )}
        </div>
      )}
      {caption && <figcaption className="text-[11px] text-fg-subtle">{caption}</figcaption>}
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
    <div className="relative overflow-hidden rounded-lg border border-border bg-elev-2">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
        <span className="text-[11px] text-fg-subtle">{lang ?? "text"}</span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1 text-[11px] text-fg-subtle transition-colors hover:text-foreground"
        >
          {copied ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 text-muted-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export type CodeTabBlock = {
  title?: string;
  /** Which machine the block runs on — a `RunOn` chip, shown right of the title. */
  where?: ReactNode;
  lang: string;
  code: string;
  /** Placeholders in the code and what to put there. Anything not listed runs as written. */
  replace?: [string, ReactNode][];
};

/** "Replace X with Y" under a code block, so a reader knows exactly what to edit. */
export function ReplaceList({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="rounded-lg border border-border bg-elev-2 px-3 py-2 text-xs">
      <p className="mb-1 font-medium text-foreground">Replace before running — everything else stays as written</p>
      <ul className="space-y-1 text-muted-foreground">
        {items.map(([ph, what]) => (
          <li key={ph} className="flex flex-wrap gap-x-2">
            <code className="font-mono text-foreground">{ph}</code>
            <span>→ {what}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type CodeTab = {
  id: string;
  label: string;
  /** One or more code blocks, each with an optional heading such as "1. Install". */
  blocks: CodeTabBlock[];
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
      className="flex shrink-0 items-center gap-1.5 rounded-md border border-border-strong px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-elev-3"
    >
      {copied ? <Check className="size-3.5 text-ok" /> : <Sparkles className="size-3.5 text-fg-subtle" />}
      {copied ? "Prompt copied" : "Copy AI prompt"}
    </button>
  );
}

/** Language / framework switcher over code blocks — one tab visible at a time. */
export function CodeTabs({
  tabs,
  value,
  onValueChange,
}: {
  tabs: CodeTab[];
  /** Controlled mode: several CodeTabs on one page can share one choice (k3s vs kubeadm). */
  value?: string;
  onValueChange?: (id: string) => void;
}) {
  const [own, setOwn] = useState(tabs[0]?.id);
  const active = value ?? own;
  const setActive = (id: string) => {
    setOwn(id);
    onValueChange?.(id);
  };
  const tab = tabs.find((t) => t.id === active) ?? tabs[0];
  if (!tab) return null;
  const panelHeader = tab.prompt && (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-elev-2 px-3 py-2">
      <p className="text-xs text-muted-foreground">
        Using an AI coding assistant? Copy a prompt with this {tab.label} setup and paste it into your assistant.
      </p>
      <CopyPromptButton key={tab.id} prompt={tab.prompt} />
    </div>
  );
  return (
    <div className="surface-highlight rounded-lg border border-border bg-card">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tab.id}
            onClick={() => setActive(t.id)}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs transition-colors",
              t.id === tab.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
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
            {(b.title || b.where) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {b.title && <p className="text-xs font-medium text-foreground">{b.title}</p>}
                {b.where}
              </div>
            )}
            <CodeBlock lang={b.lang} code={b.code} />
            {b.replace && b.replace.length > 0 && <ReplaceList items={b.replace} />}
          </div>
        ))}
        {tab.note && <div className="text-xs leading-relaxed text-muted-foreground">{tab.note}</div>}
      </div>
    </div>
  );
}

// Notes and tips are neutral; only a warning carries state, so only it is tinted.
const CALLOUT = {
  note: { icon: Info, className: "border border-border bg-elev-2", iconClass: "text-fg-subtle", titleClass: "text-foreground" },
  tip: { icon: Lightbulb, className: "border border-border bg-elev-2", iconClass: "text-fg-subtle", titleClass: "text-foreground" },
  warning: { icon: TriangleAlert, className: "bg-warn/12", iconClass: "text-warn", titleClass: "text-warn" },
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
  const { icon: Icon, className, iconClass, titleClass } = CALLOUT[kind];
  return (
    <div className={cn("flex gap-3 rounded-lg p-3", className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", iconClass)} />
      <div className="space-y-1 text-[13px]">
        {title && <p className={cn("font-medium", titleClass)}>{title}</p>}
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-4 [counter-reset:step]">{children}</ol>;
}

export function Step({ title, where, children }: { title: string; where?: ReactNode; children?: ReactNode }) {
  return (
    <li className="relative pl-9 [counter-increment:step] before:absolute before:left-0 before:top-0 before:flex before:size-6 before:items-center before:justify-center before:rounded-full before:border before:border-border before:bg-elev-3 before:text-xs before:font-medium before:tabular-nums before:text-foreground before:content-[counter(step)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="font-medium text-foreground">{title}</p>
        {where}
      </div>
      {children && <div className="mt-1.5 space-y-3">{children}</div>}
    </li>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-md border border-border bg-elev-2 px-1.5 py-0.5 font-mono text-[12px] text-foreground">
      {children}
    </code>
  );
}

/** A two-column "term → meaning" table that stays readable at phone width. */
export function DefList({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-[13px]">
        <tbody>
          {rows.map(([term, meaning], i) => (
            <tr key={i} className="border-b border-border last:border-b-0">
              <td className="w-32 bg-elev-2 sm:w-48 sm:whitespace-nowrap px-3 py-2 align-top font-medium text-foreground">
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

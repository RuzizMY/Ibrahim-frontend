import { createReactInlineContentSpec } from "@blocknote/react";
import { GitCommitHorizontal } from "lucide-react";

/**
 * A commit reference inside page content.
 *
 * Unlike a support case — where the durable thing is a token in text and the
 * facts live on a link row — a page is a document: it has to render with no
 * network, and it must not change meaning when somebody force-pushes the branch.
 * So the node carries a FROZEN SNAPSHOT of what the picker read, and `sha` +
 * `url` are how a reader goes and looks at the live thing.
 *
 * Every prop is a non-optional string defaulting to "". That is not style:
 * `hashBlock` in lib/blocknote/mapping.ts hashes `stableStringify(props)`, which
 * drops undefined and sorts keys. A prop BlockNote omits when unset would make
 * the live node and the persisted row hash differently, and the autosave diff
 * would then emit an upsert for this block on every save, forever.
 */

const DOT: Record<string, string> = {
  ready: "bg-emerald-500",
  building: "bg-amber-500",
  error: "bg-destructive",
  queued: "bg-muted-foreground",
  canceled: "bg-muted-foreground",
};

export const CommitRefInline = createReactInlineContentSpec(
  {
    type: "commitRef",
    // an atom: no caret inside it, and it deletes as one unit
    content: "none",
    propSchema: {
      projectId: { default: "" },
      sha: { default: "" },
      shortSha: { default: "" },
      /** "org/name" */
      repo: { default: "" },
      branch: { default: "" },
      /** subject line, clipped at insert time */
      message: { default: "" },
      author: { default: "" },
      /** ISO string */
      date: { default: "" },
      /** the provider's permalink */
      url: { default: "" },
      runStatus: { default: "" },
      appName: { default: "" },
    },
  },
  {
    render: ({ inlineContent }) => {
      const p = inlineContent.props;
      const label = p.shortSha || p.sha.slice(0, 7);
      const chip = (
        <span
          title={[p.repo, p.message, p.author].filter(Boolean).join(" · ") || label}
          className="inline-flex items-center gap-1 rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 align-baseline font-mono text-[0.85em] text-foreground"
        >
          <GitCommitHorizontal className="h-3 w-3 text-muted-foreground" />
          {label}
          {p.runStatus && (
            <span className={`h-1.5 w-1.5 rounded-full ${DOT[p.runStatus] ?? DOT.queued}`} />
          )}
        </span>
      );
      if (!p.url) return chip;
      return (
        <a href={p.url} target="_blank" rel="noopener noreferrer">
          {chip}
        </a>
      );
    },
    /** copy/paste and export keep a usable reference rather than an empty span */
    toExternalHTML: ({ inlineContent }) => (
      <a href={inlineContent.props.url}>{inlineContent.props.shortSha || inlineContent.props.sha}</a>
    ),
  },
);

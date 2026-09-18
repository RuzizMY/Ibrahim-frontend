"use client";

import { createReactBlockSpec } from "@blocknote/react";
import { usePageBlockContext } from "./context";

const ICONS = ["💡", "📌", "⚠️", "✅", "❗", "ℹ️", "🔥", "📝"];

/** A highlighted note: emoji + inline text on a tinted panel. Click the emoji to cycle it. */
export const CalloutBlock = createReactBlockSpec(
  {
    type: "callout",
    content: "inline",
    propSchema: {
      icon: { default: "💡" },
    },
  },
  {
    render: function Callout({ block, editor, contentRef }) {
      const { editable } = usePageBlockContext();
      const icon = block.props.icon || "💡";
      const cycle = () => {
        const next = ICONS[(ICONS.indexOf(icon) + 1) % ICONS.length]!;
        editor.updateBlock(block, { props: { icon: next } });
      };
      return (
        <div className="flex w-full items-start gap-3 rounded-lg border border-primary/20 bg-primary/10 px-4 py-3">
          <button
            type="button"
            contentEditable={false}
            disabled={!editable}
            onClick={cycle}
            aria-label="Change callout icon"
            className="mt-0.5 shrink-0 select-none rounded text-lg leading-none enabled:hover:bg-accent/60 disabled:cursor-default"
          >
            {icon}
          </button>
          <div ref={contentRef} className="min-w-0 flex-1 text-foreground" />
        </div>
      );
    },
  },
);

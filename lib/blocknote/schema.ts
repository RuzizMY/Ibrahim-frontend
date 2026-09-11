import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs,
} from "@blocknote/core";
import { CommitRefInline } from "./CommitRefInline";

/**
 * The editor schema, and the seam for custom blocks.
 *
 * Adding a block type here requires **zero backend changes**: `blocks.type` is
 * free-form text and `props`/`content` are opaque jsonb, and the only server
 * function that inspects block internals (`extractText`) walks for text nodes
 * and ignores what it does not recognise.
 *
 * This is where the ops blocks land later — a live SQL/ES query, a dashboard
 * panel, an alert — via `createReactBlockSpec` from @blocknote/react:
 *
 *   export const LiveSqlBlock = createReactBlockSpec(
 *     { type: "liveSql", content: "none",
 *       propSchema: { sourceId: { default: "" }, query: { default: "" } } },
 *     { render: ({ block }) => <LiveSqlPanel {...block.props} /> },
 *   );
 *
 * The reverse direction is handled by `buildTree(rows, knownBlockTypes)` in
 * mapping.ts: a client on an older bundle downgrades types it has never heard
 * of to paragraphs instead of throwing.
 */
export const schema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs },
  inlineContentSpecs: { ...defaultInlineContentSpecs, commitRef: CommitRefInline },
  styleSpecs: { ...defaultStyleSpecs },
});

/** Every block type this bundle can render — the allow-list `buildTree` uses. */
export const knownBlockTypes: ReadonlySet<string> = new Set(Object.keys(schema.blockSchema));

/**
 * The same allow-list, for inline content.
 *
 * Needed for the same reason as `knownBlockTypes` and with a sharper edge:
 * BlockNote throws on an unknown INLINE type too, but nothing downgraded those,
 * so the first page carrying a `commitRef` would white-screen any client still on
 * an older bundle. `buildTree` sanitizes with this.
 */
export const knownInlineTypes: ReadonlySet<string> = new Set(Object.keys(schema.inlineContentSchema));

"use client";

import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import "./blocknote.css";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { BlockNoteView } from "@blocknote/mantine";
import { filterSuggestionItems } from "@blocknote/core";
import {
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
} from "@blocknote/react";
import { GitCommitHorizontal } from "lucide-react";
import { api } from "@/lib/api";
import type { BlockRow, DocBlock } from "@/lib/api";
import { buildTree } from "@/lib/blocknote/mapping";
import { knownBlockTypes, knownInlineTypes, schema } from "@/lib/blocknote/schema";
import { CommitPickerDialog, type PickedCommit } from "@/components/apps/CommitPicker";
import { usePageEditor } from "@/hooks/api/usePageEditor";
import { usePageStream } from "@/hooks/api/usePageStream";
import { useCreateDatabase } from "@/hooks/api/usePageDatabases";
import { PageBlockProvider } from "./blocks/context";
import { LinkedPagePicker, type PickedPage } from "./blocks/LinkedPagePicker";
import { getPageSlashMenuItems, insertPageBlock } from "./blocks/slashItems";
import { ConflictBanner } from "./ConflictBanner";
import { PresenceBar } from "./PresenceBar";
import { SaveIndicator } from "./SaveIndicator";

interface PageEditorProps {
  pageId: string;
  initialRows: BlockRow[];
  initialVersion: number;
  editable: boolean;
}

export default function PageEditor({ pageId, initialRows, initialVersion, editable }: PageEditorProps) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Unknown block types are downgraded to paragraphs — BlockNote throws on
  // types this bundle does not know, so a page containing a newly shipped
  // custom block must not white-screen an older client.
  const initialContent = useMemo(() => {
    const tree = buildTree(initialRows, knownBlockTypes, knownInlineTypes);
    // BlockNote rejects a genuinely empty document
    return tree.length > 0 ? tree : undefined;
  }, [initialRows]);

  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: initialContent as never,
      uploadFile: async (file: File) => {
        const fd = new FormData();
        fd.append("file", file);
        const attachment = await api.pages.attachments.upload(pageId, fd);
        // The stable redirect URL, never a signed S3 URL: BlockNote persists
        // this into the block's props and the document outlives any signature.
        return attachment.url;
      },
    },
    [pageId],
  );

  const getDocument = useCallback(() => editor.document as unknown as DocBlock[], [editor]);

  const [remoteEdit, setRemoteEdit] = useState(false);
  const [commitPicker, setCommitPicker] = useState(false);
  const [pagePicker, setPagePicker] = useState(false);
  const createDatabase = useCreateDatabase();

  /**
   * The chip stores a snapshot rather than an id: a page must render with no
   * network, and must not change meaning when the branch is force-pushed. The
   * trailing space is how the caret escapes an atom node.
   */
  const insertCommit = useCallback(
    (c: PickedCommit) => {
      setCommitPicker(false);
      editor.insertInlineContent([
        {
          type: "commitRef",
          props: {
            projectId: c.projectId,
            sha: c.sha,
            shortSha: c.shortSha,
            repo: c.repo,
            branch: c.branch,
            message: c.message.slice(0, 160),
            author: c.author,
            date: c.date ?? "",
            url: c.url,
            runStatus: c.runStatus,
            appName: c.appName,
          },
        },
        " ",
      ] as never);
    },
    [editor],
  );

  /** The label is a fallback — the card renders the linked page's live title. */
  const insertLinkedPage = useCallback(
    (p: PickedPage) => {
      insertPageBlock(editor, {
        type: "linkedPage",
        props: { pageId: p.id },
        content: [{ type: "text", text: p.title, styles: {} }],
      });
    },
    [editor],
  );

  /** The database is a real page under this one; the block only points at it. */
  const insertInlineDatabase = useCallback(async () => {
    try {
      const db = await createDatabase.mutateAsync({
        parentId: pageId,
        inline: true,
        title: "Untitled database",
      });
      insertPageBlock(editor, { type: "database", props: { databaseId: db.id } });
    } catch {
      // the mutation's error state is enough; nothing was inserted
    }
  }, [createDatabase, editor, pageId]);

  const blockContext = useMemo(() => ({ pageId, editable }), [pageId, editable]);

  const applyServerRows = useCallback(
    (rows: BlockRow[]) => {
      const cursor = editor.getTextCursorPosition();
      const tree = buildTree(rows, knownBlockTypes, knownInlineTypes);
      editor.replaceBlocks(editor.document, (tree.length ? tree : [{ type: "paragraph" }]) as never);
      setRemoteEdit(false);
      // restore the caret only if the block it was anchored to survived
      const anchor = cursor?.block?.id;
      if (anchor && editor.document.some((b) => b.id === anchor)) {
        try {
          editor.setTextCursorPosition(anchor, "end");
        } catch {
          // block exists but is not a valid cursor target (e.g. an image) — ignore
        }
      }
    },
    [editor],
  );

  const save = usePageEditor({
    pageId,
    initialRows,
    initialVersion,
    getDocument,
    onReload: applyServerRows,
  });

  const { presence } = usePageStream({
    pageId,
    // A read-only viewer applies remote frames directly. An *active* editor does
    // not: merging remote deltas into a live ProseMirror state fights the local
    // transaction stack, which is exactly the CRDT problem this milestone
    // defers. Instead we adopt the version (so the next save does not 409) and
    // offer a reload.
    onBlocks: (frame) => {
      // our own save comes back over the wire — never warn a user about themselves
      if (frame.clientId === save.clientId) return;
      save.noteRemoteVersion(frame.version);
      if (editable) setRemoteEdit(true);
      else void save.reloadFromServer();
    },
    onRestored: () => void save.reloadFromServer(),
  });

  useEffect(() => {
    if (!editable) return;
    const handler = () => save.scheduleSave();
    return editor.onChange(handler);
  }, [editor, editable, save]);

  // Must be the *string* form. Given a Theme object BlockNote ignores the app's
  // theme entirely and derives its colour scheme from `prefers-color-scheme`,
  // then stamps a literal `dark` class on `.bn-root` — which re-declares the
  // app's own `--background` / `--foreground` tokens inside the editor and
  // turns the whole block black while the rest of the page is light.
  // Palette overrides now live in blocknote.css instead.
  //
  // Dark-first: this app renders dark by default, so assume dark until
  // next-themes has resolved rather than flashing a light editor.
  const bnTheme = !mounted || resolvedTheme === "dark" ? "dark" : "light";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <PresenceBar items={presence} />
        <SaveIndicator state={save.state} lastSavedAt={save.lastSavedAt} />
      </div>

      {(remoteEdit || save.conflict) && (
        <ConflictBanner
          variant={save.conflict ? "conflict" : "remote-edit"}
          onReload={() => void save.reloadFromServer()}
        />
      )}

      {/* The stock slash menu is turned off and its items re-supplied, because
          mounting a controller beside it would render two menus. The controller
          calls closeMenu() then clearQuery() before the item runs, so the "/" and
          whatever was typed after it are already gone by the time we insert. */}
      <PageBlockProvider value={blockContext}>
        <BlockNoteView
          editor={editor}
          theme={bnTheme}
          editable={editable}
          slashMenu={false}
          onBlur={() => {
            if (editable) void save.flush();
          }}
        >
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={async (query) =>
              filterSuggestionItems(
                [
                  ...getDefaultReactSlashMenuItems(editor),
                  {
                    title: "Commit",
                    subtext: "Reference a commit from an application's repository",
                    aliases: ["commit", "sha", "git", "repo"],
                    group: "References",
                    icon: <GitCommitHorizontal size={18} />,
                    onItemClick: () => setCommitPicker(true),
                  },
                  ...getPageSlashMenuItems(editor, {
                    onLinkPage: () => setPagePicker(true),
                    onInlineDatabase: () => void insertInlineDatabase(),
                  }),
                ],
                query,
              )
            }
          />
        </BlockNoteView>
      </PageBlockProvider>

      <CommitPickerDialog open={commitPicker} onOpenChange={setCommitPicker} onPick={insertCommit} />
      <LinkedPagePicker
        open={pagePicker}
        onOpenChange={setPagePicker}
        onPick={insertLinkedPage}
        excludeId={pageId}
      />
    </div>
  );
}

"use client";

import { createContext, useContext } from "react";

/**
 * What a custom block needs to know about the page it sits on. BlockNote
 * renders block node views through React portals inside <BlockNoteView>, so a
 * provider wrapped around the view reaches every block.
 */
export interface PageBlockContextValue {
  /** the page hosting the editor — a view block's default row source */
  pageId: string;
  editable: boolean;
}

const PageBlockContext = createContext<PageBlockContextValue | null>(null);

export const PageBlockProvider = PageBlockContext.Provider;

/** Outside a provider (never expected in the app) blocks render read-only. */
export function usePageBlockContext(): PageBlockContextValue {
  return useContext(PageBlockContext) ?? { pageId: "", editable: false };
}

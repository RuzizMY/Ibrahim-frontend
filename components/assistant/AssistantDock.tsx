"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Maximize2, Minimize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AssistantScopePanel } from "./AssistantScopePanel";
import { resolvePageScope, type PageScope } from "@/lib/assistant-page-scope";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * The topbar's assistant, docked in the corner.
 *
 * It is deliberately NOT a third assistant surface: it renders the same
 * `AssistantScopePanel` the PLAN_9 N7 "Explain this" drawers render, so a
 * conversation started here is the same session, with the same tools, the same
 * audit trail and the same approval queue, and it is waiting on `/assistant`
 * afterwards.
 *
 * What the dock adds is the subject. An "Explain this" button is pressed *on* a
 * thing and hands over its id; the dock has only the route, so it resolves one
 * (`resolvePageScope`) — which is what makes the server narrow the tool set and
 * read the subject's live state before the model answers, instead of the model
 * being told in prose which page someone is on.
 *
 * The scope is pinned when the dock opens rather than tracked live: re-scoping
 * mid-answer would abandon a streaming turn every time someone clicked a link.
 * When the route moves on, the dock offers the switch instead of taking it.
 */
export function AssistantDock() {
  const pathname = usePathname();
  const open = useLayoutStore((s) => s.isAssistantDockOpen);
  const close = useLayoutStore((s) => s.closeAssistantDock);

  /** the subject the open conversation is about — see the note above */
  const [pinned, setPinned] = useState<PageScope | null>(null);
  /** `window.location.search` sampled when the dock opens; see resolvePageScope */
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);

  const here = useMemo(() => resolvePageScope(pathname, search), [pathname, search]);

  // Opening pins whatever is on screen at that moment. The query string is read
  // here because this is the only instant its value matters, and `useSearchParams`
  // in the app shell would bail every page out of static rendering.
  useEffect(() => {
    if (!open) {
      setPinned(null);
      return;
    }
    const qs = typeof window === "undefined" ? "" : window.location.search;
    setSearch(qs);
    setPinned(resolvePageScope(pathname, qs));
    // pathname is intentionally absent: re-pinning on navigation is the behaviour
    // this state exists to prevent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A client-side navigation changes the query string too, and the "you moved"
  // offer should carry the one on screen now.
  useEffect(() => {
    if (!open) return;
    setSearch(typeof window === "undefined" ? "" : window.location.search);
  }, [open, pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  // The full page IS this conversation, with room for the session list — a dock
  // floating over it would be two views of one thread fighting for the cursor.
  if (!open || pathname.startsWith("/assistant")) return null;

  // What is pinned may no longer be what is on screen. The panel is keyed on the
  // subject, so accepting the switch remounts it onto that subject's own
  // conversation rather than continuing this one under a new label.
  const shown = pinned ?? here;
  const moved = shown.key !== here.key;

  return (
    <div
      className={cn(
        "surface-highlight fixed bottom-4 right-4 z-30 flex flex-col overflow-hidden rounded-xl border border-border-strong bg-card",
        "animate-in fade-in slide-in-from-bottom-4 duration-200",
        expanded
          ? "h-[min(46rem,calc(100vh-5rem))] w-[min(44rem,calc(100vw-2rem))]"
          : "h-[min(34rem,calc(100vh-5rem))] w-[min(26rem,calc(100vw-2rem))]",
      )}
      role="dialog"
      aria-label="Ibrahim assistant"
    >
      {moved && (
        <button
          type="button"
          className="shrink-0 border-b border-border bg-info/12 px-3 py-2 text-left text-[11px] text-info transition-colors duration-200 hover:bg-info/20"
          onClick={() => setPinned(here)}
        >
          You moved to <span className="font-medium">{here.title}</span> — ask about this instead
        </button>
      )}

      <div className="min-h-0 flex-1">
        <AssistantScopePanel
          // the subject is the identity of the conversation: a new one remounts,
          // a new tab on the same subject does not
          key={shown.key}
          scope={shown.scope}
          title={shown.title}
          icon={
            <Image
              src="/logo_ibrahim.png"
              alt="Ibrahim"
              width={64}
              height={64}
              className="h-5 w-5 shrink-0 rounded-md object-cover"
            />
          }
          actions={
            <>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                title={expanded ? "Shrink" : "Expand"}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" className="size-7" title="Close" onClick={close}>
                <X className="size-3.5" />
              </Button>
            </>
          }
        />
      </div>
    </div>
  );
}

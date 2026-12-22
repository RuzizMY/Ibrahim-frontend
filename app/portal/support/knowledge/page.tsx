"use client";

// PLAN_10 Phase 7 — customer-safe help articles.
//
// Only documents an author explicitly published to the portal are searchable
// here, and the search is plain full text: the assistant's semantic retrieval runs
// over the whole knowledge index, internal runbooks included, and pointing it at a
// customer would be one bug away from answering out of one.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronLeft, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ops";
import { api } from "@/lib/api";
import { PortalShell } from "@/components/portal/PortalShell";

function Knowledge() {
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["portal-knowledge", q],
    queryFn: () => api.portal.knowledge(q || undefined),
  });
  const article = useQuery({
    queryKey: ["portal-article", openId],
    queryFn: () => api.portal.article(openId!),
    enabled: Boolean(openId),
  });

  if (openId) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setOpenId(null)}
          className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-3.5" /> All articles
        </button>
        {article.isLoading ? (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </div>
        ) : article.data ? (
          <article className="surface-highlight space-y-3 rounded-lg border border-border bg-card p-4 sm:p-6">
            <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground">{article.data.title}</h1>
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
              {article.data.content}
            </p>
          </article>
        ) : (
          <p className="text-[13px] text-muted-foreground">This article is not available.</p>
        )}
      </div>
    );
  }

  const items = list.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Help articles</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Answers our team has written up. Search before opening a case — it is often faster.
        </p>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
        <Input
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search help articles…"
        />
      </div>

      {list.isLoading && (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Searching…
        </div>
      )}

      {!list.isLoading && items.length === 0 && (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<BookOpen />}
            title="Nothing here yet"
            description={q ? "No article matched that search." : "Published help articles will appear here."}
          />
        </div>
      )}

      {items.length > 0 && (
        <ul className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
          {items.map((item) => (
            <li key={item.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => setOpenId(item.id)}
                className="group flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-elev-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-foreground">{item.title}</p>
                  <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{item.excerpt}</p>
                </div>
                <span className="shrink-0 text-[11px] text-fg-subtle transition-colors group-hover:text-foreground">
                  Read
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PortalKnowledgePage() {
  return (
    <PortalShell active="knowledge">
      <Knowledge />
    </PortalShell>
  );
}

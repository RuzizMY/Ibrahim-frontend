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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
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
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" /> All articles
        </button>
        {article.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : article.data ? (
          <article className="space-y-3">
            <h1 className="text-2xl font-bold tracking-tight">{article.data.title}</h1>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {article.data.content}
            </p>
          </article>
        ) : (
          <p className="text-sm text-muted-foreground">This article is not available.</p>
        )}
      </div>
    );
  }

  const items = list.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Help articles</h1>
        <p className="text-sm text-muted-foreground">
          Answers our team has written up. Search before opening a case — it is often faster.
        </p>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search help articles…"
        />
      </div>

      {list.isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Searching…
        </div>
      )}

      {!list.isLoading && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border/60 py-16 text-center">
          <BookOpen className="h-6 w-6 text-muted-foreground" />
          <p className="font-medium">Nothing here yet</p>
          <p className="text-sm text-muted-foreground">
            {q ? "No article matched that search." : "Published help articles will appear here."}
          </p>
        </div>
      )}

      <div className="space-y-2">
        {items.map((item) => (
          <Card key={item.id} className="cursor-pointer transition-colors hover:bg-muted/30">
            <CardContent className="pt-6" onClick={() => setOpenId(item.id)}>
              <p className="font-medium">{item.title}</p>
              <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{item.excerpt}</p>
              <Button variant="ghost" size="sm" className="mt-2 h-7 px-0">
                Read
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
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

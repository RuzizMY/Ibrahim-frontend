"use client";

// BURPSUITE Phase 6 — a target's traffic: what was captured from a browser and
// what was sent by hand, with the repeater beside it.
import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight, Loader2, Plus, RotateCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, FilterChips, Frame, PageHeader, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useClearSecurityExchanges, useSecurityExchanges, useSecurityRole, useSecurityTarget, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityExchangeSource } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { ImportHarDialog } from "@/components/security/ImportHarDialog";
import { Repeater } from "@/components/security/Repeater";
import { ApprovalPill, HttpStatusPill, when } from "@/components/security/shared";

type SourceFilter = "all" | SecurityExchangeSource;
const ANY = "any";
/** `exchange=new` is a blank request; anything else is a stored exchange's id. */
const NEW = "new";

function Traffic() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const targetId = params.get("target") ?? "";
  const open = params.get("exchange");
  const { canWrite } = useSecurityRole();

  const targets = useSecurityTargets({ limit: 200 });
  const choices = (targets.data?.items ?? []).filter((t) => t.approvalStatus !== "archived" || t.id === targetId);
  const target = useSecurityTarget(targetId || null);

  const [source, setSource] = useState<SourceFilter>("all");
  const [statusClass, setStatusClass] = useState(ANY);
  const [q, setQ] = useState("");
  const [importing, setImporting] = useState(false);
  const clear = useClearSecurityExchanges();

  const list = useSecurityExchanges(
    {
      targetId,
      ...(source === "all" ? {} : { source }),
      ...(statusClass === ANY ? {} : { statusClass: Number(statusClass) }),
      ...(q.trim() ? { q: q.trim() } : {}),
      limit: 200,
    },
    { enabled: !!targetId },
  );
  const items = list.data?.items ?? [];

  const go = (next: { target?: string; exchange?: string | null }) => {
    const sp = new URLSearchParams(params.toString());
    if (next.target !== undefined) {
      sp.set("target", next.target);
      sp.delete("exchange");
    }
    if (next.exchange !== undefined) {
      if (next.exchange) sp.set("exchange", next.exchange);
      else sp.delete("exchange");
    }
    router.replace(`${pathname}?${sp.toString()}`);
  };

  const onClear = async () => {
    if (!target.data) return;
    if (
      !(await confirmAction({
        title: `Delete every captured and sent request of ${target.data.name}?`,
        description: "The whole traffic history of this app is removed. Findings already filed keep their evidence.",
        confirmLabel: "Delete history",
        tone: "danger",
      }))
    )
      return;
    clear.mutate(target.data.id, {
      onSuccess: (res) => {
        toast.info(`${res.removed} exchange${res.removed === 1 ? "" : "s"} deleted`);
        go({ exchange: null });
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not clear the history"),
    });
  };

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <PageHeader
        title="Request history"
        description="Requests captured from a browser session and requests sent by hand, kept per app. Open one to change it, send it again, and compare the answers."
        empty={!targets.isLoading && (choices.length === 0 || (!!targetId && !list.isLoading && !list.error && items.length === 0))}
        actions={
          <div className="w-72">
            <Select value={targetId} onValueChange={(v) => v && go({ target: v })}>
              <SelectTrigger>
                <SelectValue placeholder={targets.isLoading ? "Loading…" : "Choose a target"}>
                  {(v: string) => choices.find((t) => t.id === v)?.name ?? "Choose a target"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {choices.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      <Frame
        crumbs={[slug, "security", "traffic", target.data?.name ?? "Choose a target"]}
        bodyClassName="p-0 space-y-0 sm:p-0"
        right={
          target.data ? (
            <>
              <ApprovalPill status={target.data.approvalStatus} />
              <Link href={`/security/targets/${target.data.id}`} className="text-fg-subtle hover:text-foreground">
                Open target
              </Link>
            </>
          ) : undefined
        }
      >
        {!targetId ? (
          <EmptyState
            icon={<ArrowLeftRight />}
            title={choices.length === 0 && !targets.isLoading ? "No targets yet" : "Choose a target"}
            description={
              choices.length === 0 && !targets.isLoading ? (
                <>
                  Add one under{" "}
                  <Link href="/security/targets" className="underline underline-offset-2">
                    Protected apps
                  </Link>{" "}
                  first. Request history is kept per app, inside its limits.
                </>
              ) : (
                "Traffic is kept per target, inside its scope. Pick one above."
              )
            }
          />
        ) : target.isLoading ? (
          <p className="p-4 text-xs text-fg-subtle">Loading…</p>
        ) : target.error || !target.data ? (
          <p className="p-4 text-xs text-error">{isApiError(target.error) ? target.error.message : "Could not load the target"}</p>
        ) : (
          <>
            <FilterChips
              value={source}
              onChange={setSource}
              options={[
                { value: "all", label: "All" },
                { value: "har", label: "Captured" },
                { value: "repeater", label: "Sent" },
              ]}
              right={
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by path" className="h-8 w-44 text-xs md:text-xs" />
                  <Select value={statusClass} onValueChange={(v) => setStatusClass(v ?? ANY)}>
                    <SelectTrigger className="h-8 w-28 text-xs">
                      <SelectValue>{(v: string) => (v === ANY ? "Any status" : `${v}xx`)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>Any status</SelectItem>
                      {["2", "3", "4", "5"].map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}xx
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {canWrite && (
                    <>
                      <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setImporting(true)}>
                        <Upload className="mr-1.5 size-3.5" />
                        Import HAR
                      </Button>
                      <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => go({ exchange: NEW })}>
                        <Plus className="mr-1.5 size-3.5" />
                        New request
                      </Button>
                      {items.length > 0 && (
                        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" aria-label="Clear this target's history" onClick={onClear} disabled={clear.isPending}>
                          {clear.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              }
            />

            <div className={cn("grid", open && "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:divide-x lg:divide-border")}>
              <div className={cn("min-w-0", open && "max-lg:hidden lg:max-h-[calc(100vh-260px)] lg:overflow-y-auto")}>
                {list.isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
                {list.error && <p className="p-4 text-xs text-error">{isApiError(list.error) ? list.error.message : "Could not load the history"}</p>}
                {!list.isLoading && !list.error && items.length === 0 && (
                  <EmptyState
                    icon={<ArrowLeftRight />}
                    title="No traffic here"
                    description="Import a HAR exported from your browser's network panel, or write a request and send it."
                  />
                )}
                {items.length > 0 && (
                  <ul className="divide-y divide-border">
                    {items.map((e) => (
                      <li key={e.id}>
                        <button
                          type="button"
                          onClick={() => go({ exchange: e.id })}
                          aria-current={e.id === open}
                          className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-elev-2 sm:px-4", e.id === open && "bg-elev-2")}
                        >
                          <HttpStatusPill status={e.status} />
                          <span className="w-14 shrink-0 font-mono text-fg-subtle">{e.method}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={e.url}>
                            {e.path}
                          </span>
                          {e.rootId && <RotateCw className="size-3 shrink-0 text-fg-subtle" aria-label="A replay" />}
                          {e.findingId && <span className="shrink-0 rounded bg-warn/12 px-1.5 py-0.5 text-[10px] text-warn">finding</span>}
                          {!open && (
                            <>
                              <span className="hidden w-16 shrink-0 text-fg-subtle sm:inline">{e.source === "har" ? "captured" : "sent"}</span>
                              <span className="hidden w-16 shrink-0 text-right tabular-nums text-fg-subtle sm:inline">{e.durationMs != null ? `${e.durationMs} ms` : "—"}</span>
                              <span className="hidden w-40 shrink-0 text-right tabular-nums text-fg-subtle md:inline">{when(e.occurredAt)}</span>
                            </>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {list.data?.nextCursor && <p className="border-t border-border px-4 py-2 text-[11px] text-fg-subtle">Showing the latest 200. Filter by path to find older ones.</p>}
              </div>

              {open && (
                <div className="min-w-0">
                  <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs sm:px-4">
                    <span className="font-medium text-foreground">Repeater</span>
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => go({ exchange: null })}>
                      Close
                    </Button>
                  </div>
                  <Repeater target={target.data} exchangeId={open === NEW ? null : open} onSelect={(id) => go({ exchange: id })} />
                </div>
              )}
            </div>
          </>
        )}
      </Frame>

      {importing && target.data && <ImportHarDialog target={target.data} onClose={() => setImporting(false)} />}
    </div>
  );
}

export default function SecurityTrafficPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Traffic />
    </Suspense>
  );
}

"use client";

// K6_TESTING L3 — the hosts this workspace may put load on. A run is refused
// unless its target is a verified application domain or one approved here.
import { useState } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Notice, Panel, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { useApproveLoadTestTarget, useLoadTestTargetCheck, useLoadTestTargets, useRevokeLoadTestTarget } from "@/hooks/api/useLoadTests";
import { isApiError } from "@/lib/api/errors";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

export function TargetsPanel() {
  const { data, isLoading, error } = useLoadTestTargets();
  const approve = useApproveLoadTestTarget();
  const revoke = useRevokeLoadTestTarget();
  // the same roles that govern the egress allow-list: both widen what the workspace may reach
  const admin = useCanGovernEgress();
  const [host, setHost] = useState("");
  const [note, setNote] = useState("");

  const onApprove = async () => {
    try {
      const row = await approve.mutateAsync({ host: host.trim(), note: note.trim() });
      toast.success(`${row.host} approved`);
      setHost("");
      setNote("");
    } catch (err) {
      toast.error(message(err, "Could not approve the host"));
    }
  };

  const items = data?.items ?? [];
  return (
    <div className="space-y-3">
      {data && !data.required && (
        <Notice tone="warn">
          This deployment does not enforce approved targets (LOADTEST_REQUIRE_APPROVED_TARGET is off): a test may be aimed at any
          public host. The list below is recorded but not checked.
        </Notice>
      )}
      <Panel title="Approved destinations" meta={items.length ? `${items.length}` : undefined}>
        <p className="mb-3 text-xs text-fg-subtle">
          A test may load a host that is a verified domain of one of your{" "}
          <Link href="/apps" className="underline underline-offset-2">
            applications
          </Link>
          , or one approved here. Approving a host says this workspace may generate traffic at that machine — approve only what
          you operate or have permission to test. Exact hostnames only: approving <span className="font-mono">api.example.com</span>{" "}
          says nothing about <span className="font-mono">example.com</span>.
        </p>
        {admin ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Input className="h-8 w-64 font-mono text-xs" value={host} placeholder="staging.example.com" onChange={(e) => setHost(e.target.value)} />
            <Input className="h-8 min-w-40 flex-1 text-xs" value={note} placeholder="Why, or whose it is (optional)" onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" className="h-8 text-xs" disabled={!host.trim() || approve.isPending} onClick={onApprove}>
              {approve.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <ShieldCheck className="mr-1.5 size-3.5" />}
              Approve host
            </Button>
          </div>
        ) : (
          <p className="mb-3 text-xs text-muted-foreground">Only a workspace admin can approve or remove a host.</p>
        )}
        {error ? (
          <p className="text-xs text-error">{message(error, "Could not load the approved hosts")}</p>
        ) : isLoading ? (
          <p className="text-xs text-fg-subtle">Loading…</p>
        ) : items.length === 0 ? (
          <EmptyState
            className="py-8"
            icon={<ShieldCheck />}
            title="No destination approved yet"
            description="Verified application domains can already be tested. Anything else needs approving here first."
          />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2 text-xs">
                <span className="w-64 shrink-0 truncate font-mono text-foreground">{t.host}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{t.note}</span>
                <span className="shrink-0 tabular-nums text-fg-subtle">{new Date(t.createdAt).toLocaleDateString()}</span>
                {admin && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title="Remove"
                    disabled={revoke.isPending}
                    onClick={async () => {
                      if (
                        !(await confirmAction({
                          title: `Remove ${t.host}?`,
                          description: "Tests aimed at it will be refused until it is approved again.",
                          confirmLabel: "Remove host",
                          tone: "danger",
                        }))
                      )
                        return;
                      revoke.mutate(t.id, { onError: (err) => toast.error(message(err, "Could not remove the host")) });
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/**
 * Beside the Base URL field: may this host be loaded, and if not, the one click
 * (for an admin) or the one sentence (for anyone else) that changes it. Asked
 * as the target is typed, so the answer comes before Run rather than as its error.
 */
export function TargetApproval({ baseUrl }: { baseUrl: string }) {
  const check = useLoadTestTargetCheck(baseUrl);
  const approve = useApproveLoadTestTarget();
  const admin = useCanGovernEgress();
  const status = check.data;
  if (!status || !status.host || status.basis === "not_required") return null;
  if (status.basis === "verified_domain") {
    return <p className="mt-2 text-xs text-ok">{status.host} is a verified domain of this workspace.</p>;
  }
  if (status.basis === "approved") {
    return <p className="mt-2 text-xs text-ok">{status.host} is an approved test destination.</p>;
  }
  return (
    <Notice tone="warn" className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          <span className="font-mono">{status.host}</span> is not an approved test destination, so the test would be refused. It must be a
          verified domain of one of your apps, or approved by a workspace admin.
        </span>
        {admin ? (
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={approve.isPending}
            onClick={async () => {
              if (
                !(await confirmAction({
                  title: `Approve ${status.host} as a test target?`,
                  description: "This says the workspace may send test traffic to that host.",
                  confirmLabel: "Approve host",
                  typed: status.host ?? undefined,
                }))
              )
                return;
              approve.mutate({ host: status.host! }, { onError: (err) => toast.error(message(err, "Could not approve the host")) });
            }}
          >
            Approve {status.host}
          </Button>
        ) : (
          <Link href="/performance/destinations" className="underline underline-offset-2">
            Ask an admin to approve it
          </Link>
        )}
      </div>
    </Notice>
  );
}

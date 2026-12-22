"use client";

// PLAN_10 Phase 7 — the customer's case list.
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/ops";
import { api, isApiError } from "@/lib/api";
import { PortalShell, PortalStatusBadge, usePortal } from "@/components/portal/PortalShell";
import { timeAgo } from "@/components/support/shared";

const URGENCIES = [
  { value: "low", label: "Low — a question or a nuisance" },
  { value: "normal", label: "Normal — something is not working right" },
  { value: "high", label: "High — we are blocked" },
] as const;

function NewCaseForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"low" | "normal" | "high">("normal");
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => api.portal.createCase({ title: title.trim(), description: description.trim(), urgency }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["portal-cases"] });
      onDone();
    },
    onError: (err) => setError(isApiError(err) ? err.message : "Could not open the case"),
  });

  return (
    <div className="surface-highlight space-y-4 rounded-lg border border-border bg-card p-4 sm:p-6">
        <div className="space-y-1.5">
          <Label htmlFor="case-title">What is happening?</Label>
          <Input
            id="case-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Checkout fails at the payment step"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="case-body">Tell us more</Label>
          <Textarea
            id="case-body"
            rows={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What you were doing, what you expected, and what happened instead."
          />
        </div>
        <div className="space-y-1.5">
          <Label>How urgent is it?</Label>
          <div className="flex flex-col gap-1">
            {URGENCIES.map((option) => (
              <label key={option.value} className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  className="accent-foreground"
                  type="radio"
                  name="urgency"
                  value={option.value}
                  checked={urgency === option.value}
                  onChange={() => setUrgency(option.value)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </div>
        {error && <p className="text-[13px] text-error">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button
            onClick={() => create.mutate()}
            disabled={create.isPending || !title.trim() || !description.trim()}
          >
            {create.isPending ? <Loader2 className="size-4 animate-spin" /> : "Submit"}
          </Button>
        </div>
    </div>
  );
}

function Cases() {
  const { session } = usePortal();
  const [creating, setCreating] = useState(false);
  const cases = useQuery({ queryKey: ["portal-cases"], queryFn: () => api.portal.cases() });

  const items = cases.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Your cases</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Everything you have raised with us, and where each one stands.
          </p>
        </div>
        {session?.settings.allowCaseCreation && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New case
          </Button>
        )}
      </div>

      {creating && <NewCaseForm onDone={() => setCreating(false)} />}

      {cases.isLoading && (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      )}

      {!cases.isLoading && items.length === 0 && !creating && (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<Ticket />}
            title="No cases yet"
            description="When you raise something with us, it will show up here."
          />
        </div>
      )}

      {items.length > 0 && (
        <ul className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
          {items.map((row) => (
            <li key={row.id} className="border-b border-border last:border-b-0">
              <Link
                href={`/portal/support/cases/${row.id}`}
                className="flex min-h-[52px] items-center gap-3 px-4 py-2 transition-colors hover:bg-elev-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-foreground">{row.title}</p>
                  <p className="truncate text-[11px] tabular-nums text-fg-subtle">
                    {row.key} · opened {timeAgo(row.createdAt)}
                    {row.answered ? "" : " · awaiting our first reply"}
                    {row.awaitingYou && <span className="text-warn"> · We are waiting on your reply.</span>}
                  </p>
                </div>
                <PortalStatusBadge status={row.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PortalCasesPage() {
  return (
    <PortalShell active="cases">
      <Cases />
    </PortalShell>
  );
}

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
import { Card, CardContent } from "@/components/ui/card";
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
    <Card>
      <CardContent className="space-y-4 pt-6">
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
              <label key={option.value} className="flex items-center gap-2 text-sm">
                <input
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
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button
            onClick={() => create.mutate()}
            disabled={create.isPending || !title.trim() || !description.trim()}
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Cases() {
  const { session } = usePortal();
  const [creating, setCreating] = useState(false);
  const cases = useQuery({ queryKey: ["portal-cases"], queryFn: () => api.portal.cases() });

  const items = cases.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Your cases</h1>
          <p className="text-sm text-muted-foreground">
            Everything you have raised with us, and where each one stands.
          </p>
        </div>
        {session?.settings.allowCaseCreation && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            <span className="ml-1">New case</span>
          </Button>
        )}
      </div>

      {creating && <NewCaseForm onDone={() => setCreating(false)} />}

      {cases.isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      )}

      {!cases.isLoading && items.length === 0 && !creating && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border/60 py-16 text-center">
          <Ticket className="h-6 w-6 text-muted-foreground" />
          <p className="font-medium">No cases yet</p>
          <p className="text-sm text-muted-foreground">
            When you raise something with us, it will show up here.
          </p>
        </div>
      )}

      <div className="space-y-2">
        {items.map((row) => (
          <Link key={row.id} href={`/portal/support/cases/${row.id}`}>
            <div className="rounded-lg border border-border/60 p-4 transition-colors hover:border-border hover:bg-muted/30">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{row.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.key} · opened {timeAgo(row.createdAt)}
                    {row.answered ? "" : " · awaiting our first reply"}
                  </p>
                </div>
                <PortalStatusBadge status={row.status} />
              </div>
              {row.awaitingYou && (
                <p className="mt-2 text-xs text-amber-500">We are waiting on your reply.</p>
              )}
            </div>
          </Link>
        ))}
      </div>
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

"use client";

// PLAN_10 Phase 1 — shared badges, labels and form sheets for the support domain.
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { toast } from "@/components/api/toast";
import { Notice as OpsNotice, Pill, StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api";
import type {
  CasePriority,
  CaseSeverity,
  CaseStatus,
  CaseType,
  SlaClockState,
  SupportCase,
} from "@/lib/api/endpoints/support";
import {
  CASE_PRIORITIES,
  CASE_SEVERITIES,
  CASE_TYPES,
} from "@/lib/api/endpoints/support";
import { useCreateSupportCase, useSupportCustomers } from "@/hooks/api/useSupport";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useAuthStore } from "@/lib/auth-store";

export const NONE = "__none__";

// ─── labels + status tones ─────────────────────────────────────────────

export const STATUS_LABEL: Record<CaseStatus, string> = {
  new: "New",
  triaged: "Triaged",
  assigned: "Assigned",
  investigating: "Investigating",
  waiting_customer: "Waiting customer",
  waiting_engineering: "Waiting engineering",
  waiting_approval: "Waiting approval",
  resolved: "Resolved",
  closed: "Closed",
  cancelled: "Cancelled",
};

// Tones for the frame look (STYLING_WEB §5.5) — colour is state, so every enum
// maps onto one of the five tones and renders as a tinted StatusPill.
export const STATUS_TONE: Record<CaseStatus, Status> = {
  new: "info",
  triaged: "info",
  assigned: "info",
  investigating: "warn",
  waiting_customer: "warn",
  waiting_engineering: "warn",
  waiting_approval: "warn",
  resolved: "ok",
  closed: "neutral",
  cancelled: "neutral",
};

export const PRIORITY_TONE: Record<CasePriority, Status> = {
  P1: "error",
  P2: "warn",
  P3: "info",
  P4: "neutral",
};

export const SEVERITY_TONE: Record<CaseSeverity, Status> = {
  critical: "error",
  high: "warn",
  medium: "info",
  low: "neutral",
};

export const TYPE_LABEL: Record<CaseType, string> = {
  ticket: "Ticket",
  incident: "Incident",
  problem: "Problem",
  service_request: "Service request",
  question: "Question",
  bug: "Bug",
  security: "Security",
};

export const SLA_TONE: Record<SlaClockState, Status> = {
  none: "neutral",
  ok: "ok",
  at_risk: "warn",
  breached: "error",
  met: "ok",
};

export const SLA_WORD: Record<SlaClockState, string> = {
  none: "no sla",
  ok: "on track",
  at_risk: "at risk",
  breached: "breached",
  met: "met",
};

export function CaseStatusBadge({ status, className }: { status: CaseStatus; className?: string }) {
  return (
    <StatusPill status={STATUS_TONE[status] ?? "neutral"} className={cn("min-w-[74px] justify-center", className)}>
      {(STATUS_LABEL[status] ?? status).toLowerCase()}
    </StatusPill>
  );
}

export function PriorityBadge({ priority, className }: { priority: CasePriority; className?: string }) {
  return (
    <StatusPill status={PRIORITY_TONE[priority] ?? "neutral"} className={cn("w-9 justify-center", className)}>
      {priority}
    </StatusPill>
  );
}

export function SeverityBadge({ severity, className }: { severity: CaseSeverity; className?: string }) {
  return (
    <StatusPill status={SEVERITY_TONE[severity] ?? "neutral"} className={cn("min-w-[60px] justify-center", className)}>
      {severity}
    </StatusPill>
  );
}

/** Worst of the two SLA clocks — the one number an inbox row cares about. */
export function worstSla(c: SupportCase): SlaClockState {
  const rank: Record<SlaClockState, number> = { breached: 4, at_risk: 3, ok: 2, met: 1, none: 0 };
  return rank[c.sla.firstResponse] >= rank[c.sla.resolution] ? c.sla.firstResponse : c.sla.resolution;
}

export function SlaBadge({ state, className }: { state: SlaClockState; className?: string }) {
  if (state === "none") return null;
  return (
    <StatusPill status={SLA_TONE[state]} className={cn("justify-center", className)}>
      SLA {SLA_WORD[state]}
    </StatusPill>
  );
}

// ─── channels (Phase 3) ─────────────────────────────────────────────────────

export const CHANNEL_LABEL: Record<string, string> = {
  manual: "Manual",
  api: "API",
  email: "Email",
  portal: "Portal",
  web_chat: "Web chat",
  browser_sdk: "Browser SDK",
  slack: "Slack",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  teams: "Teams",
};

/** which door a case/message travelled through — a neutral tag, never a brand colour */
export function ChannelBadge({ channel, className }: { channel: string; className?: string }) {
  return (
    <Pill className={cn("h-5 px-2 py-0 text-[11px]", className)}>{CHANNEL_LABEL[channel] ?? channel}</Pill>
  );
}

// ─── time helpers ───────────────────────────────────────────────────────────

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? "ago" : "from now";
  const mins = Math.floor(abs / 60_000);
  if (mins < 1) return diff >= 0 ? "just now" : "in <1m";
  if (mins < 60) return `${mins}m ${suffix}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${suffix}`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ${suffix}`;
  return new Date(iso).toLocaleDateString();
}

// ─── member map ─────────────────────────────────────────────────────────────

/** userId → display name for the active workspace. */
export function useMemberNames(): Map<string, string> {
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const members = useMembers(activeWorkspaceId ?? "");
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members.data?.items ?? []) map.set(m.userId, m.name || m.email);
    return map;
  }, [members.data]);
}

// ─── frame-look helpers (kit candidates — STYLING_WEB Phase 7) ──────────────

export { useWorkspaceSlug } from "@/lib/auth-store";

/** Support pages use the ops page header. */
export { PageHeader as SupportHeader } from "@/components/ops";

/** The ops `Notice`, defaulting to a warning icon. */
export function Notice({ icon, ...props }: ComponentProps<typeof OpsNotice>) {
  return <OpsNotice icon={icon ?? <AlertTriangle />} {...props} />;
}

// ─── new-case sheet ─────────────────────────────────────────────────────────

export function CaseFormSheet({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (id: string) => void;
}) {
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const members = useMembers(activeWorkspaceId ?? "");
  const customers = useSupportCustomers({ limit: 200 });
  const createCase = useCreateSupportCase();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<CaseType>("ticket");
  const [priority, setPriority] = useState<CasePriority>("P3");
  const [severity, setSeverity] = useState<CaseSeverity>("medium");
  const [customerId, setCustomerId] = useState(NONE);
  const [assigneeId, setAssigneeId] = useState(NONE);

  const reset = () => {
    setTitle("");
    setDescription("");
    setType("ticket");
    setPriority("P3");
    setSeverity("medium");
    setCustomerId(NONE);
    setAssigneeId(NONE);
  };

  const submit = async () => {
    if (!title.trim()) {
      toast.error("Title is required");
      return;
    }
    try {
      const created = await createCase.mutateAsync({
        title: title.trim(),
        description,
        type,
        priority,
        severity,
        customerId: customerId === NONE ? null : customerId,
        assigneeId: assigneeId === NONE ? null : assigneeId,
      });
      toast.success(`Case ${created.key} created`);
      reset();
      onOpenChange(false);
      onCreated?.(created.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create case");
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md overflow-y-auto">
        <SheetHeader className="pr-12">
          <SheetTitle>New case</SheetTitle>
          <SheetDescription>Open a support case in this workspace.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          <div className="space-y-1.5">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Checkout fails with HTTP 500" />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="What happened, where, and since when?"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => setType((v as CaseType) ?? "ticket")}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASE_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority((v as CasePriority) ?? "P3")}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASE_PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={(v) => setSeverity((v as CaseSeverity) ?? "medium")}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASE_SEVERITIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Assignee</Label>
              <Select value={assigneeId} onValueChange={(v) => setAssigneeId(v ?? NONE)}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unassigned</SelectItem>
                  {(members.data?.items ?? []).map((m) => (
                    <SelectItem key={m.userId} value={m.userId}>
                      {m.name || m.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Customer</Label>
            <Select value={customerId} onValueChange={(v) => setCustomerId(v ?? NONE)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="No customer" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No customer</SelectItem>
                {(customers.data?.items ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={createCase.isPending}>
              {createCase.isPending ? "Creating…" : "Create case"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

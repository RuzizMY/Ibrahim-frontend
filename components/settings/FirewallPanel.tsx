"use client";

// Edge firewall rules. Workspace-scoped — one rule set guards every application
// that serves traffic, so this sits in settings rather than on any single app.

import { useState } from "react";
import { Loader2, Plus, Shield, Trash2 } from "lucide-react";
import { confirmAction, Frame, KpiTile, Pill, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCreateFirewallRule,
  useDeleteFirewallRule,
  useFirewallRules,
  useUpdateFirewallRule,
} from "@/hooks/api/usePipelines";
import type { FirewallRule } from "@/lib/api/endpoints/pipelines";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

type MatchType = FirewallRule["matchType"];
type FirewallAction = FirewallRule["action"];

const ACTION_TONE: Record<FirewallAction, Status> = {
  block: "error",
  allow: "ok",
  challenge: "warn",
};

const th = "px-3 py-2 font-normal sm:px-4";
const td = "px-3 py-2 align-middle sm:px-4";
const lbl = "text-[11px] font-normal text-fg-subtle";

const MATCH_LABELS: Record<MatchType, string> = {
  ip: "IP / CIDR",
  country: "Country",
  path: "URL Path",
  ua: "User Agent",
};

const PLACEHOLDERS: Record<MatchType, string> = {
  ip: "192.168.1.0/24",
  country: "CN",
  path: "/wp-admin*",
  ua: "BadBot|SpamBot",
};

export function FirewallPanel() {
  const q = useFirewallRules();
  const createM = useCreateFirewallRule();
  const updateM = useUpdateFirewallRule();
  const deleteM = useDeleteFirewallRule();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [matchType, setMatchType] = useState<MatchType>("ip");
  const [matchValue, setMatchValue] = useState("");
  const [action, setAction] = useState<FirewallAction>("block");

  const rules = q.data?.items ?? [];
  const activeCount = rules.filter((r) => r.active).length;
  const totalHits = rules.reduce((sum, r) => sum + r.hits, 0);

  const create = () => {
    if (!name.trim() || !matchValue.trim()) return;
    createM.mutate(
      { name: name.trim(), matchType, matchValue: matchValue.trim(), action, active: true },
      {
        onSuccess: () => {
          setOpen(false);
          setName("");
          setMatchValue("");
          toast.success("Rule created");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not create the rule"),
      },
    );
  };

  return (
    <div className="space-y-3 p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiTile label="Requests blocked" value={totalHits.toLocaleString()} status={totalHits > 0 ? "error" : "neutral"} />
        <KpiTile label="Active rules" value={activeCount} unit={`/ ${rules.length}`} status={activeCount > 0 ? "ok" : "neutral"} />
        <KpiTile label="Total rules" value={rules.length} />
      </div>

      <Frame
        crumbs={["workspace", "settings", "Edge firewall"]}
        right={
          <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
            <Plus className="h-3 w-3" />
            Add rule
          </Button>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          {activeCount} of {rules.length} rules active — applied at the edge, before any application sees the
          request.
        </p>
        <QueryState
          isLoading={q.isLoading}
          isError={q.isError}
          error={q.error}
          isEmpty={rules.length === 0}
          emptyIcon={Shield}
          emptyTitle="No firewall rules"
          emptyText="Add a rule to control incoming traffic."
          onRetry={() => q.refetch()}
        >
          <div className="-mx-3 overflow-x-auto border-t border-border sm:-mx-4">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-elev-2 text-left text-[11px] text-fg-subtle">
                  <th className={th}>rule</th>
                  <th className={th}>match</th>
                  <th className={th}>value</th>
                  <th className={th}>action</th>
                  <th className={cn(th, "text-right")}>hits</th>
                  <th className={th}>active</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr
                    key={rule.id}
                    className={cn(
                      "border-b border-border transition-colors duration-200 last:border-b-0 hover:bg-elev-3",
                      !rule.active && "opacity-50",
                    )}
                  >
                    <td className={cn(td, "text-foreground")}>{rule.name}</td>
                    <td className={td}>
                      <Pill className="px-2 py-0 text-[11px]">{MATCH_LABELS[rule.matchType]}</Pill>
                    </td>
                    <td className={td}>
                      <span className="inline-block max-w-36 truncate align-middle tabular-nums text-muted-foreground">
                        {rule.matchValue}
                      </span>
                    </td>
                    <td className={td}>
                      <StatusPill status={ACTION_TONE[rule.action]} className="w-[74px] justify-center">
                        {rule.action}
                      </StatusPill>
                    </td>
                    <td className={cn(td, "text-right tabular-nums text-muted-foreground")}>
                      {rule.hits.toLocaleString()}
                    </td>
                    <td className={td}>
                      <button
                        type="button"
                        aria-pressed={rule.active}
                        aria-label={rule.active ? `Disable ${rule.name}` : `Enable ${rule.name}`}
                        className={cn(
                          "relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200",
                          rule.active ? "bg-ok" : "bg-elev-3",
                        )}
                        onClick={async () => {
                          const what = `${rule.action} ${MATCH_LABELS[rule.matchType]} ${rule.matchValue}`;
                          const ok = rule.active
                            ? await confirmAction({
                                title: `Disable ${rule.name}?`,
                                description: `The rule (${what}) stops applying, so matching requests reach every application until it is enabled again.`,
                                confirmLabel: "Disable",
                                tone: "danger",
                              })
                            : await confirmAction({
                                title: `Enable ${rule.name}?`,
                                description: `The rule (${what}) starts applying to requests to every application in this workspace.`,
                                confirmLabel: "Enable",
                              });
                          if (!ok) return;
                          updateM.mutate(
                            { id: rule.id, body: { active: !rule.active } },
                            {
                              onError: (err) =>
                                toast.error(isApiError(err) ? err.message : "Update failed"),
                            },
                          );
                        }}
                      >
                        <span
                          className={cn(
                            "inline-block size-3.5 rounded-full bg-foreground transition-transform duration-150",
                            rule.active ? "translate-x-[18px]" : "translate-x-[3px]",
                          )}
                        />
                      </button>
                    </td>
                    <td className={cn(td, "text-right")}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-fg-subtle hover:text-error"
                        disabled={deleteM.isPending}
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: `Delete ${rule.name || "this firewall rule"}?`,
                            description: `The rule (${rule.action} ${MATCH_LABELS[rule.matchType]} ${rule.matchValue}) and its hit count are removed for good; matching requests are no longer ${rule.action === "allow" ? "allowed by it" : rule.action === "block" ? "blocked by it" : "challenged by it"}.`,
                            confirmLabel: "Delete rule",
                            tone: "danger",
                            typed: rule.name || undefined,
                          });
                          if (!ok) return;
                          deleteM.mutate(rule.id, {
                            onSuccess: () => toast.success("Rule deleted"),
                            onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
                          });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </QueryState>
      </Frame>

      <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a firewall rule</DialogTitle>
            <DialogDescription>Control which requests reach your applications.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className={lbl}>Rule name</Label>
              <Input
                value={name}
                placeholder="Block bad IPs"
                className="text-sm"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={lbl}>Match type</Label>
              <Select value={matchType} onValueChange={(v) => setMatchType((v ?? "ip") as MatchType)}>
                <SelectTrigger className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ip">IP address / CIDR</SelectItem>
                  <SelectItem value="country">Country code</SelectItem>
                  <SelectItem value="path">URL path</SelectItem>
                  <SelectItem value="ua">User agent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className={lbl}>Match value</Label>
              <Input
                value={matchValue}
                placeholder={PLACEHOLDERS[matchType]}
                className="tabular-nums text-sm"
                onChange={(e) => setMatchValue(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={lbl}>Action</Label>
              <Select value={action} onValueChange={(v) => setAction((v ?? "block") as FirewallAction)}>
                <SelectTrigger className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">Block</SelectItem>
                  <SelectItem value="challenge">Challenge (CAPTCHA)</SelectItem>
                  <SelectItem value="allow">Allow</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!name.trim() || !matchValue.trim() || createM.isPending}
              onClick={create}
            >
              {createM.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Create rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

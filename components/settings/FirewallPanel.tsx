"use client";

// Edge firewall rules. Workspace-scoped — one rule set guards every application
// that serves traffic, so this sits in settings rather than on any single app.

import { useState } from "react";
import { Ban, CheckCircle2, Loader2, Plus, Shield, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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

const ACTION_CONFIG: Record<FirewallAction, { label: string; cls: string }> = {
  block: { label: "Block", cls: "border-destructive text-destructive" },
  allow: { label: "Allow", cls: "border-emerald-500 text-emerald-500" },
  challenge: { label: "Challenge", cls: "border-amber-500 text-amber-500" },
};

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
    <div className="space-y-6 p-8">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {activeCount} of {rules.length} rules active — applied at the edge, before any application sees the
          request.
        </p>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          Add rule
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Requests blocked", value: totalHits.toLocaleString(), icon: Ban, cls: "text-destructive" },
          { label: "Active rules", value: String(activeCount), icon: CheckCircle2, cls: "text-emerald-500" },
          { label: "Total rules", value: String(rules.length), icon: Shield, cls: "text-amber-500" },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="flex items-center gap-3 p-4">
              <s.icon className={cn("h-7 w-7 shrink-0", s.cls)} />
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="text-xl font-bold">{s.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rule</TableHead>
                <TableHead>Match</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Hits</TableHead>
                <TableHead>Active</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule) => (
                <TableRow key={rule.id} className={cn(!rule.active && "opacity-50")}>
                  <TableCell className="text-sm font-medium">{rule.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs">
                      {MATCH_LABELS[rule.matchType]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <span className="inline-block max-w-36 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                      {rule.matchValue}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("text-xs", ACTION_CONFIG[rule.action].cls)}>
                      {ACTION_CONFIG[rule.action].label}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{rule.hits.toLocaleString()}</TableCell>
                  <TableCell>
                    <button
                      className={cn(
                        "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
                        rule.active ? "bg-emerald-500" : "bg-muted-foreground/30",
                      )}
                      onClick={() =>
                        updateM.mutate(
                          { id: rule.id, body: { active: !rule.active } },
                          {
                            onError: (err) =>
                              toast.error(isApiError(err) ? err.message : "Update failed"),
                          },
                        )
                      }
                    >
                      <span
                        className={cn(
                          "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-150",
                          rule.active ? "translate-x-[18px]" : "translate-x-[3px]",
                        )}
                      />
                    </button>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      disabled={deleteM.isPending}
                      onClick={() =>
                        deleteM.mutate(rule.id, {
                          onSuccess: () => toast.success("Rule deleted"),
                          onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </Card>

      <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a firewall rule</DialogTitle>
            <DialogDescription>Control which requests reach your applications.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Rule name</Label>
              <Input
                value={name}
                placeholder="Block bad IPs"
                className="text-sm"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Match type</Label>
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
              <Label className="text-xs">Match value</Label>
              <Input
                value={matchValue}
                placeholder={PLACEHOLDERS[matchType]}
                className="font-mono text-sm"
                onChange={(e) => setMatchValue(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Action</Label>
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

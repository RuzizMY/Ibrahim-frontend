"use client";

// BURPSUITE Phase 7 — gate verdicts: did a target pass a policy. Asked by a
// pipeline step, a CI script or a person; judged once and kept as judged.
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Loader2, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, Meta, Notice, PageHeader, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { api } from "@/lib/api";
import { queryKeys } from "@/hooks/api/queryKeys";
import { useSecurityGates, useSecurityRole, useSecurityTargets, useStartSecurityGate } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityFailOn, SecurityGate, SecurityGatePolicy, SecurityGateStatus, SecurityTargetListItem } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { SpecChangeList } from "@/components/security/SpecDiffPanel";
import { EndpointLabel, GateStatusPill, SECURITY_DIALOG_WIDE, SEVERITIES, SeverityPill, when } from "@/components/security/shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);
type Filter = "all" | Extract<SecurityGateStatus, "passed" | "failed">;
const FAIL_ON: SecurityFailOn[] = [...SEVERITIES, "none"];

const policyWords = (p: SecurityGatePolicy): string =>
  [
    p.mode === "safe_active" ? "live check" : "safe review",
    p.failOn === "none" ? "never blocks on severity" : `blocks on ${p.failOn}+`,
    p.newOnly ? "new issues only" : null,
    p.failOnRegression ? null : "returning issues allowed",
    p.failOnSpecRegression ? "API description changes block" : null,
  ]
    .filter(Boolean)
    .join(" · ");

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
      <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function EvaluateDialog({ targets, initialTargetId, onDone, onClose }: { targets: SecurityTargetListItem[]; initialTargetId: string; onDone: (gate: SecurityGate) => void; onClose: () => void }) {
  const start = useStartSecurityGate();
  const [targetId, setTargetId] = useState(initialTargetId);
  const [failOn, setFailOn] = useState<SecurityFailOn>("high");
  const [newOnly, setNewOnly] = useState(false);
  const [failOnRegression, setFailOnRegression] = useState(true);
  const [failOnSpecRegression, setFailOnSpecRegression] = useState(false);

  const submit = () =>
    start.mutate(
      { targetId, mode: "passive", failOn, newOnly, failOnRegression, failOnSpecRegression },
      {
        onSuccess: (gate) => {
          if (gate.passed) toast.success("Safe to release");
          else toast.error("Release blocked");
          onDone(gate);
        },
        onError: (err) => toast.error(message(err, "Could not check the release")),
      },
    );

  return (
    <Dialog open onOpenChange={(next) => !next && !start.isPending && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Check if this release is safe</DialogTitle>
          <DialogDescription>Runs a safe review of the app — it reads the API description and sends nothing — then compares every unresolved issue against the rules below.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>App</Label>
            <Select value={targetId} onValueChange={(v) => v && setTargetId(v)}>
              <SelectTrigger>
                <SelectValue placeholder="Choose an app that is ready to check">{(v: string) => targets.find((t) => t.id === v)?.name ?? "Choose an app that is ready to check"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {targets.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Block release when</Label>
            <Select value={failOn} onValueChange={(v) => v && setFailOn(v as SecurityFailOn)}>
              <SelectTrigger>
                <SelectValue>{(v: string) => (v === "none" ? "Never block on severity" : `There is a ${v} issue or worse`)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {FAIL_ON.map((f) => (
                  <SelectItem key={f} value={f}>
                    {f === "none" ? "Never block on severity" : `There is a ${f} issue or worse`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Toggle checked={newOnly} onChange={setNewOnly}>
              Only count issues this check sees for the first time — useful when there is a backlog.
            </Toggle>
            <Toggle checked={failOnRegression} onChange={setFailOnRegression}>
              Block when an issue marked fixed comes back, however serious.
            </Toggle>
            <Toggle checked={failOnSpecRegression} onChange={setFailOnSpecRegression}>
              Block when the newest API description makes security weaker at the level above.
            </Toggle>
          </div>
          <p className="text-xs text-fg-subtle">Issues marked “not a real issue” or “accepted risk” never block a release. A release check that sends requests is started from a pipeline or the API, where the confirmation is written down.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={start.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!targetId || start.isPending}>
            {start.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            Check release
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GateDetail({ id, targetName }: { id: string; targetName: Map<string, string> }) {
  // a pending gate is judged by reading it, so this polls until it is
  const { data: gate, isLoading, error } = useQuery({
    queryKey: queryKeys.securityGate(id),
    queryFn: () => api.security.gates.get(id),
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 2000 : false),
  });
  if (isLoading) return <p className="p-4 text-xs text-fg-subtle">Loading…</p>;
  if (error || !gate) return <p className="p-4 text-xs text-error">{message(error, "Could not load the gate")}</p>;
  const result = gate.result;

  return (
    <div className="space-y-4 text-[13px]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <GateStatusPill status={gate.status} />
          <Link href={`/security/targets/${gate.targetId}`} className="font-medium text-foreground hover:underline">
            {targetName.get(gate.targetId) ?? "App"}
          </Link>
        </div>
        <Meta className="mt-1.5 block" parts={[policyWords(gate.policy), `asked by ${gate.trigger}`, gate.ref, when(gate.createdAt)].filter(Boolean)} />
      </div>

      {gate.status === "pending" && <Notice tone="info">The scan behind this gate is still running. The verdict appears here when it ends.</Notice>}
      {gate.status === "error" && <Notice tone="warn">No verdict: the scan did not finish, and a scan that did not finish proves nothing.</Notice>}

      {result && (
        <Panel title="Why" meta={`${result.considered} unresolved considered`}>
          <ul className="space-y-1 text-xs text-foreground">
            {result.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </Panel>
      )}

      {result && result.blocking.length > 0 && (
        <Panel title="Blocking issues" meta={result.blocking.length}>
          <ul className="-mx-1 divide-y divide-border">
            {result.blocking.map((b) => (
              <li key={b.findingId} className="flex items-start gap-2.5 px-1 py-2">
                <SeverityPill severity={b.severity} />
                <div className="min-w-0 flex-1">
                  <Link href={`/security/findings?finding=${b.findingId}`} className="block text-xs text-foreground hover:underline">
                    {b.title}
                  </Link>
                  <EndpointLabel method={b.method} path={b.path} className="text-[11px]" />
                </div>
                {b.why === "regression" && <span className="shrink-0 rounded bg-warn/12 px-1.5 py-0.5 text-[10px] text-warn">came back</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-fg-subtle">As it stood when the gate was judged. Triage a finding — fix it, or mark it risk accepted — and evaluate again.</p>
        </Panel>
      )}

      {result && result.specChanges.length > 0 && (
        <Panel title="API description changes" meta={result.specChanges.filter((c) => c.blocking).length > 0 ? "some block" : "none block"} className="p-0 [&>div:first-child]:px-3.5 [&>div:first-child]:pt-3.5">
          <SpecChangeList changes={result.specChanges} />
        </Panel>
      )}

      {gate.runId && (
        <Link href={`/security/runs/${gate.runId}`} className="inline-block text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          The scan this gate judged
        </Link>
      )}
    </div>
  );
}

function CiPanel() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Panel title="In an Ibrahim pipeline">
        <pre className="overflow-x-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{`- uses: security-gate
  with:
    target: Checkout API   # name or id of an approved target
    failOn: high
    newOnly: false`}</pre>
        <p className="mt-2 text-xs text-fg-subtle">
          The step fails the job when the gate fails. Add <span className="font-mono">mode: safe_active</span> and <span className="font-mono">confirmActive: true</span> for a gate that sends requests.
        </p>
      </Panel>
      <Panel title="From any other CI">
        <pre className="overflow-x-auto rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{`curl -sS -X POST "$IBRAHIM_URL/api/v1/security/gates" \\
  -H "Authorization: Bearer $IBRAHIM_TOKEN" \\
  -H "X-Workspace-Id: $WORKSPACE_ID" \\
  -H "Content-Type: application/json" \\
  -d '{"targetId":"<target id>","failOn":"high","ref":"'"$GIT_SHA"'"}' \\
  | jq -e '.passed == true'`}</pre>
        <p className="mt-2 text-xs text-fg-subtle">
          The token needs the <span className="font-mono">run:security</span> scope. The request succeeds either way — <span className="font-mono">passed</span> is the verdict.
        </p>
      </Panel>
    </div>
  );
}

function Gates() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const targetId = params.get("target") ?? undefined;
  const openId = params.get("gate");
  const { canWrite } = useSecurityRole();
  const targets = useSecurityTargets({ limit: 200 });
  const [filter, setFilter] = useState<Filter>("all");
  const [evaluating, setEvaluating] = useState(false);
  const { data, isLoading, error } = useSecurityGates({ targetId, ...(filter === "all" ? {} : { status: filter }), limit: 100 });

  const targetItems = useMemo(() => targets.data?.items ?? [], [targets.data]);
  const targetName = useMemo(() => new Map(targetItems.map((t) => [t.id, t.name])), [targetItems]);
  const items = data?.items ?? [];

  const setParam = (key: string, value: string | null) => {
    const sp = new URLSearchParams(params.toString());
    if (value) sp.set(key, value);
    else sp.delete(key);
    router.replace(`${pathname}?${sp.toString()}`);
  };

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <PageHeader
        title="Release checks"
        description="One yes-or-no answer before you ship: check the app, then compare everything unresolved against your rules. Marking an issue as accepted risk stops it blocking."
        empty={!isLoading && !error && filter === "all" && items.length === 0}
        actions={
          canWrite ? (
            <Button size="sm" onClick={() => setEvaluating(true)}>
              <ShieldCheck className="mr-1.5 size-3.5" />
              Check if this release is safe
            </Button>
          ) : undefined
        }
      />

      <AdvancedSection title="Add to your build pipeline" description="Run this check automatically from an Ibrahim pipeline or any other CI.">
        <CiPanel />
      </AdvancedSection>

      <Frame crumbs={[slug, "security", "Release checks"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "failed", label: "Failed" },
            { value: "passed", label: "Passed" },
          ]}
          right={
            targetId ? (
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setParam("target", null)}>
                Target: {targetName.get(targetId) ?? "…"}
                <X className="size-3" />
              </Button>
            ) : undefined
          }
        />
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{message(error, "Could not load release checks")}</p>}
        {!isLoading && !error && items.length === 0 && <EmptyState icon={<ShieldCheck />} title="No release has been checked yet" description="Check one by hand to see the answer, or add it to your build pipeline above." />}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Answer</TableHead>
                <TableHead>App</TableHead>
                <TableHead>Rules</TableHead>
                <TableHead className="text-right">Blocking</TableHead>
                <TableHead>Asked by</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((gate) => (
                <TableRow key={gate.id} className="cursor-pointer" onClick={() => setParam("gate", gate.id)}>
                  <TableCell>
                    <GateStatusPill status={gate.status} />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{targetName.get(gate.targetId) ?? "Target"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{policyWords(gate.policy)}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{gate.result ? gate.result.blocking.length + gate.result.specChanges.filter((c) => c.blocking).length : "—"}</TableCell>
                  <TableCell className="text-xs text-fg-subtle">
                    {gate.trigger}
                    {gate.ref && <span className="ml-1.5 font-mono">{gate.ref}</span>}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums text-fg-subtle">{when(gate.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Frame>

      <Sheet open={!!openId} onOpenChange={(next) => !next && setParam("gate", null)}>
        <SheetContent className="w-full overflow-y-auto p-5 data-[side=right]:sm:max-w-xl">
          <SheetHeader className="p-0 pr-8">
            <SheetTitle className="text-xs font-normal text-fg-subtle">Gate</SheetTitle>
            <SheetDescription className="sr-only">The verdict of one security gate, the policy it was judged against and what blocked it.</SheetDescription>
          </SheetHeader>
          {openId && <GateDetail id={openId} targetName={targetName} />}
        </SheetContent>
      </Sheet>

      {evaluating && (
        <EvaluateDialog
          targets={targetItems.filter((t) => t.approvalStatus === "approved")}
          initialTargetId={targetId ?? ""}
          onClose={() => setEvaluating(false)}
          onDone={(gate) => {
            setEvaluating(false);
            setParam("gate", gate.id);
          }}
        />
      )}
    </div>
  );
}

export default function SecurityGatesPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Gates />
    </Suspense>
  );
}

"use client";

// TRACKER_SYNC.md §6.2 — Create and Link. The frame is generic; the target picker
// is Jira's (project → issue type → the required fields Jira will refuse a create
// without). Everything the dialog cannot fill is ASKED here, so Jira never answers
// "field X is required" after somebody pressed Create.
import { useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { JiraFieldSpec, TrackerConnector, TrackerRecord } from "@/lib/api/endpoints/trackers";
import {
  useCreateTrackerRecord,
  useLinkTrackerRecord,
  useTrackerDescribe,
  useTrackerSearch,
  useTrackerTargets,
} from "@/hooks/api/useTrackers";
import { TrackerMark, TrackerStatusPill } from "./shared";

function ConnectorSelect({
  connectors,
  value,
  onChange,
}: {
  connectors: TrackerConnector[];
  value: string;
  onChange: (id: string) => void;
}) {
  // one connector is not a choice — say which one instead of offering a picker
  if (connectors.length <= 1) return null;
  return (
    <div className="space-y-1.5">
      <Label>Tracker</Label>
      <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger className="w-full text-sm">
          <SelectValue>{(v: string) => connectors.find((c) => c.id === v)?.name ?? "Pick a tracker"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {connectors.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function FieldInput({ spec, value, onChange }: { spec: JiraFieldSpec; value: unknown; onChange: (v: unknown) => void }) {
  switch (spec.kind) {
    case "string":
      return <Input value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className="text-sm" />;
    case "textarea":
      return <Textarea value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} rows={3} className="text-sm" />;
    case "number":
      return <Input type="number" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className="text-sm tabular-nums" />;
    case "date":
      return <Input type="date" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className="text-sm tabular-nums" />;
    case "option":
      return (
        <Select value={(value as string) ?? ""} onValueChange={(v) => onChange(v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue>{(v: string) => spec.allowedValues?.find((a) => a.id === v)?.name ?? "Pick one"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(spec.allowedValues ?? []).map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "options": {
      const picked = new Set(Array.isArray(value) ? (value as string[]) : []);
      return (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {(spec.allowedValues ?? []).map((a) => (
            <label key={a.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={picked.has(a.id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(a.id);
                  else next.delete(a.id);
                  onChange([...next]);
                }}
              />
              {a.name}
            </label>
          ))}
        </div>
      );
    }
    case "unsupported":
      return (
        <Notice tone="warn">
          Ibrahim can&apos;t fill this kind of field. Give it a default value in Jira, or pick another issue type.
        </Notice>
      );
  }
}

export function CreateRecordDialog({
  open,
  onOpenChange,
  caseId,
  caseTitle,
  connectors,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  caseTitle: string;
  connectors: TrackerConnector[];
}) {
  // Mounted only while open (see TrackerCard), so every opening starts from the
  // first connector's defaults without an effect resetting state after the fact.
  const first = connectors[0];
  const [connectorId, setConnectorId] = useState(first?.id ?? "");
  const [projectKey, setProjectKey] = useState(first?.defaultTarget?.projectKey ?? "");
  const [issueTypeId, setIssueTypeId] = useState(first?.defaultTarget?.issueTypeId ?? "");
  const [title, setTitle] = useState(caseTitle);
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const create = useCreateTrackerRecord();

  const connector = connectors.find((c) => c.id === connectorId);

  // changing connector starts over from that connector's defaults
  const pickConnector = (id: string) => {
    const c = connectors.find((x) => x.id === id);
    setConnectorId(id);
    setProjectKey(c?.defaultTarget?.projectKey ?? "");
    setIssueTypeId(c?.defaultTarget?.issueTypeId ?? "");
    setFields({});
  };

  const projects = useTrackerTargets(connectorId, undefined, { enabled: open });
  const described = useTrackerDescribe(open ? connectorId : "", projectKey, issueTypeId || undefined);
  const issueTypes = described.data?.issueTypes ?? [];
  const required = described.data?.requiredFields ?? [];
  const blocked = required.some((f) => f.kind === "unsupported");

  // a default issue type that is not offered in this project would silently fail the create
  const typeKnown = !issueTypeId || issueTypes.length === 0 || issueTypes.some((t) => t.id === issueTypeId);

  const canCreate = !!connectorId && !!projectKey && !!issueTypeId && typeKnown && !blocked && !!title.trim() && !create.isPending;

  const submit = async () => {
    try {
      const res = await create.mutateAsync({
        caseId,
        connectorId,
        target: { projectKey, issueTypeId },
        title: title.trim(),
        fields,
      });
      const name = res.link.key ?? res.link.title;
      toast.success(res.reused ? `${name} already existed for this case — linked it` : `Created ${name}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the issue");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create {connector?.label ?? "Jira"} issue</DialogTitle>
          <DialogDescription>
            The issue links back to this case. The customer conversation stays here.
            {connectors.length === 1 && connector ? ` In ${connector.name}.` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ConnectorSelect connectors={connectors} value={connectorId} onChange={pickConnector} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Project</Label>
              <Select
                value={projectKey}
                onValueChange={(v) => {
                  setProjectKey(v ?? "");
                  setIssueTypeId("");
                  setFields({});
                }}
              >
                <SelectTrigger className="w-full text-sm">
                  <SelectValue>
                    {(v: string) => {
                      const p = projects.data?.items.find((x) => x.id === v);
                      return p ? `${p.name} (${p.id})` : v || (projects.isLoading ? "Loading…" : "Pick a project");
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(projects.data?.items ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} <span className="text-fg-subtle tabular-nums">{p.id}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Issue type</Label>
              <Select
                value={issueTypeId}
                onValueChange={(v) => {
                  setIssueTypeId(v ?? "");
                  setFields({});
                }}
              >
                <SelectTrigger className="w-full text-sm" disabled={!projectKey}>
                  <SelectValue>
                    {(v: string) =>
                      issueTypes.find((t) => t.id === v)?.name ?? (described.isLoading ? "Loading…" : v ? `type ${v}` : "Pick a type")
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {issueTypes.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!typeKnown && (
            <Notice tone="warn">The default issue type is not offered in {projectKey}. Pick one from the list.</Notice>
          )}
          {projects.error && <Notice tone="error">{isApiError(projects.error) ? projects.error.message : "Could not list projects"}</Notice>}
          {described.error && (
            <Notice tone="error">{isApiError(described.error) ? described.error.message : "Could not read the project"}</Notice>
          )}

          <div className="space-y-1.5">
            <Label>Summary</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} className="text-sm" />
          </div>

          {required.length > 0 && (
            <div className="space-y-3 border-t border-border pt-3">
              <p className="text-[11px] text-fg-subtle">Jira requires these for this issue type.</p>
              {required.map((spec) => (
                <div key={spec.id} className="space-y-1.5">
                  <Label>{spec.name}</Label>
                  <FieldInput spec={spec} value={fields[spec.id]} onChange={(v) => setFields((f) => ({ ...f, [spec.id]: v }))} />
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canCreate} className="gap-1.5">
            {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Create issue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResultRow({ rec, onPick, busy }: { rec: TrackerRecord; onPick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-elev-3 disabled:opacity-50"
    >
      <TrackerMark provider="jira" />
      <span className="shrink-0 text-xs font-medium tabular-nums text-foreground">{rec.key}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{rec.title}</span>
      <TrackerStatusPill status={rec.status?.name ?? null} category={rec.status?.category ?? null} />
    </button>
  );
}

export function LinkRecordDialog({
  open,
  onOpenChange,
  caseId,
  connectors,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  connectors: TrackerConnector[];
}) {
  const [connectorId, setConnectorId] = useState(connectors[0]?.id ?? "");
  const [ref, setRef] = useState("");
  const [advanced, setAdvanced] = useState(false);
  // searching is explicit (Enter / button): a JQL per keystroke would spend the
  // connector's rate limit on half-typed words
  const [submitted, setSubmitted] = useState<string | null>(null);
  const link = useLinkTrackerRecord();

  const search = useTrackerSearch(connectorId, submitted ?? "", advanced, { enabled: open && submitted !== null });
  const looksLikeRef = useMemo(() => /^[A-Za-z][A-Za-z0-9_]*-\d+$|^https?:\/\//.test(ref.trim()), [ref]);

  const doLink = async (value: string) => {
    try {
      const res = await link.mutateAsync({ caseId, connectorId, ref: value });
      const name = res.link.key ?? res.link.title;
      toast.success(res.existed ? `${name} was already linked` : `Linked ${name}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not link");
    }
  };

  const onEnter = () => {
    const v = ref.trim();
    if (!advanced && looksLikeRef) void doLink(v);
    else setSubmitted(v);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Link an existing issue</DialogTitle>
          <DialogDescription>
            Paste a key or link, or search. Results come from the connected account, so they may include issues you can&apos;t
            open in Jira yourself.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ConnectorSelect
            connectors={connectors}
            value={connectorId}
            onChange={(id) => {
              setConnectorId(id);
              setSubmitted(null);
            }}
          />
          <div className="flex gap-2">
            <Input
              autoFocus
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onEnter();
              }}
              placeholder={advanced ? 'project = OPS AND status != Done' : "OPS-123, a link, or words to search"}
              className={advanced ? "font-mono text-xs" : "text-sm"}
            />
            <Button variant="outline" onClick={onEnter} disabled={!connectorId || link.isPending} className="gap-1.5">
              {!advanced && looksLikeRef ? "Link" : <><Search className="size-3.5" />Search</>}
            </Button>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
            <input
              type="checkbox"
              checked={advanced}
              onChange={(e) => {
                setAdvanced(e.target.checked);
                setSubmitted(null);
              }}
            />
            Search with JQL
          </label>

          {submitted !== null && (
            <div className="max-h-72 overflow-y-auto">
              {search.isLoading ? (
                <p className="px-2 py-3 text-xs text-fg-subtle">Searching…</p>
              ) : search.error ? (
                <Notice tone="error">{isApiError(search.error) ? search.error.message : "Search failed"}</Notice>
              ) : (search.data?.items ?? []).length === 0 ? (
                <p className="px-2 py-3 text-xs text-fg-subtle">
                  {submitted ? "No issues match." : "No issue updated in the last 30 days."}
                </p>
              ) : (
                <div className="-mx-1">
                  {search.data!.items.map((rec) => (
                    <ResultRow key={rec.remoteId} rec={rec} busy={link.isPending} onPick={() => void doLink(rec.remoteId)} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

"use client";

// TRACKER_SYNC.md §6.2 — Jira's part of the Create dialog: project → issue type →
// the required fields Jira will refuse a create without. Everything the engine
// cannot fill is ASKED here, so Jira never answers "field X is required" after
// somebody pressed Create.
import type { UseQueryResult } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { isApiError } from "@/lib/api";
import type { JiraFieldSpec, JiraTarget, JiraTargetDescription } from "@/lib/api/endpoints/trackers";
import { useTrackerTargets } from "@/hooks/api/useTrackers";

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

/** Can this target be created into, given what Jira said about it? */
export function jiraTargetReady(target: JiraTarget, described: JiraTargetDescription | undefined): boolean {
  if (!target.projectKey || !target.issueTypeId) return false;
  const types = described?.issueTypes ?? [];
  // a default issue type that is not offered in this project would silently fail the create
  if (types.length > 0 && !types.some((t) => t.id === target.issueTypeId)) return false;
  return !(described?.requiredFields ?? []).some((f) => f.kind === "unsupported");
}

export function JiraTargetPicker({
  connectorId,
  target,
  onTarget,
  fields,
  onFields,
  described,
}: {
  connectorId: string;
  target: JiraTarget;
  onTarget: (t: JiraTarget) => void;
  fields: Record<string, unknown>;
  onFields: (f: Record<string, unknown>) => void;
  described: UseQueryResult<JiraTargetDescription>;
}) {
  const projects = useTrackerTargets(connectorId);
  const issueTypes = described.data?.issueTypes ?? [];
  const required = described.data?.requiredFields ?? [];
  const typeKnown = !target.issueTypeId || issueTypes.length === 0 || issueTypes.some((t) => t.id === target.issueTypeId);

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Project</Label>
          <Select
            value={target.projectKey}
            onValueChange={(v) => {
              onTarget({ projectKey: v ?? "", issueTypeId: "" });
              onFields({});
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
            value={target.issueTypeId}
            onValueChange={(v) => {
              onTarget({ ...target, issueTypeId: v ?? "" });
              onFields({});
            }}
          >
            <SelectTrigger className="w-full text-sm" disabled={!target.projectKey}>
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

      {!typeKnown && <Notice tone="warn">The default issue type is not offered in {target.projectKey}. Pick one from the list.</Notice>}
      {projects.error && <Notice tone="error">{isApiError(projects.error) ? projects.error.message : "Could not list projects"}</Notice>}
      {described.error && <Notice tone="error">{isApiError(described.error) ? described.error.message : "Could not read the project"}</Notice>}

      {required.length > 0 && (
        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-[11px] text-fg-subtle">Jira requires these for this issue type.</p>
          {required.map((spec) => (
            <div key={spec.id} className="space-y-1.5">
              <Label>{spec.name}</Label>
              <FieldInput spec={spec} value={fields[spec.id]} onChange={(v) => onFields({ ...fields, [spec.id]: v })} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

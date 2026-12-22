"use client";

// PLAN_12 D5 — row-level and column-level security (§27).
//
// A policy is a RESTRICTION on one dataset for one subject: a role, a person,
// or a signed embed. Two rules shape this editor, and both are visible in it.
//
// **Restrictions compose by AND.** Somebody matched by two policies gets both,
// so adding one can only ever narrow. That is what makes "add a policy" a safe
// thing to do, and it is why the list reads as a stack rather than as options.
//
// **The caller supplies values, never structure.** A row filter names a field
// and an operator that live on the server; the only thing a request contributes
// is a value. `{{claim}}` is how a single embed policy serves a hundred of a
// host's customers — the token carries the value, the policy carries the rule.

import { useMemo, useState } from "react";
import { Eye, EyeOff, Loader2, Plus, Shield, Trash2, UserCheck } from "lucide-react";
import { confirmAction } from "@/components/ops";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCreateDatasetPolicy,
  useDatasetPolicies,
  useDeleteDatasetPolicy,
  useEffectivePolicy,
  useSemanticFields,
  useSimulatePolicy,
} from "@/hooks/api/useAnalytics";
import { isApiError } from "@/lib/api";
import type {
  DatasetPolicy,
  FilterOperator,
  PolicyFilter,
  PolicySubjectType,
} from "@/lib/api/endpoints/analytics";

const SUBJECT_TYPES: PolicySubjectType[] = ["role", "user", "embed"];

const ROLES = ["viewer", "editor", "admin", "owner"] as const;

/** The operators a row policy can express — the planner's set, minus relative_date,
 *  which describes a moving window rather than a permission. */
const OPERATORS: FilterOperator[] = [
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "gt",
  "gte",
  "lt",
  "lte",
  "is_null",
  "is_not_null",
];

const NO_VALUE: FilterOperator[] = ["is_null", "is_not_null"];
const LIST_VALUE: FilterOperator[] = ["in", "not_in"];

const SUBJECT_HELP: Record<PolicySubjectType, string> = {
  role: "Everyone holding this workspace role",
  user: "One person, by user id",
  embed: "A signed embed — its token's rls claim fills {{claim}} values",
};

interface DraftFilter {
  field: string;
  operator: FilterOperator;
  /** raw text; a leading `{{` means a claim reference rather than a literal */
  value: string;
}

const CLAIM_RE = /^\{\{\s*([A-Za-z0-9_.-]{1,64})\s*\}\}$/;

/**
 * Turn the editor's text into what the API takes. A `{{name}}` becomes a claim
 * reference, a comma list becomes an array for `in`/`not_in`, a numeric string
 * stays a number so a `gt` compares numbers rather than text.
 */
function toPolicyFilter(draft: DraftFilter): PolicyFilter {
  const base = { field: draft.field.trim(), operator: draft.operator };
  if (NO_VALUE.includes(draft.operator)) return base;

  const claim = CLAIM_RE.exec(draft.value.trim());
  if (claim) return { ...base, value: { claim: claim[1] } };

  const coerce = (raw: string): string | number | boolean => {
    const text = raw.trim();
    if (text === "true") return true;
    if (text === "false") return false;
    const n = Number(text);
    return text !== "" && Number.isFinite(n) ? n : text;
  };

  if (LIST_VALUE.includes(draft.operator)) {
    return { ...base, value: draft.value.split(",").map(coerce).filter((v) => v !== "") };
  }
  return { ...base, value: coerce(draft.value) };
}

const describeValue = (value: PolicyFilter["value"]): string => {
  if (value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return `{{${value.claim}}}`;
  return String(value);
};

const describeFilter = (filter: PolicyFilter): string =>
  `${filter.field} ${filter.operator.replace(/_/g, " ")} ${describeValue(filter.value)}`.trim();

export function DatasetPoliciesPanel({ datasetId }: { datasetId: string }) {
  const policies = useDatasetPolicies(datasetId);
  const effective = useEffectivePolicy(datasetId);
  const fields = useSemanticFields(datasetId);
  const create = useCreateDatasetPolicy();
  const remove = useDeleteDatasetPolicy();
  const simulate = useSimulatePolicy();

  const [open, setOpen] = useState(false);
  const [subjectType, setSubjectType] = useState<PolicySubjectType>("role");
  const [subjectId, setSubjectId] = useState("viewer");
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<DraftFilter[]>([]);
  const [masked, setMasked] = useState<string[]>([]);
  const [maskSensitive, setMaskSensitive] = useState(false);

  const [simSubjectType, setSimSubjectType] = useState<PolicySubjectType>("role");
  const [simSubjectId, setSimSubjectId] = useState("viewer");
  const [simClaims, setSimClaims] = useState("");

  const dimensions = useMemo(
    () => (fields.data?.items ?? []).filter((f) => f.kind === "dimension"),
    [fields.data],
  );
  const allFields = fields.data?.items ?? [];
  const sensitiveCount = allFields.filter((f) => f.sensitive).length;

  const reset = () => {
    setSubjectType("role");
    setSubjectId("viewer");
    setName("");
    setDrafts([]);
    setMasked([]);
    setMaskSensitive(false);
  };

  const restricts = drafts.length > 0 || masked.length > 0 || maskSensitive;

  const submit = async () => {
    try {
      await create.mutateAsync({
        datasetId,
        body: {
          name: name.trim(),
          subjectType,
          subjectId: subjectId.trim(),
          rowFilter: drafts.filter((d) => d.field.trim() !== "").map(toPolicyFilter),
          maskedFields: masked,
          maskSensitive,
        },
      });
      toast.success("Policy added");
      setOpen(false);
      reset();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not add the policy");
    }
  };

  const runSimulation = async () => {
    let claims: Record<string, unknown> | undefined;
    if (simClaims.trim() !== "") {
      try {
        claims = JSON.parse(simClaims) as Record<string, unknown>;
      } catch {
        toast.error("Claims must be a JSON object, for example {\"branches\":[\"KL\"]}");
        return;
      }
    }
    try {
      await simulate.mutateAsync({
        datasetId,
        ...(simSubjectType === "role" ? { role: simSubjectId } : {}),
        ...(simSubjectType === "user" ? { userId: simSubjectId } : {}),
        ...(simSubjectType === "embed" ? { embedId: simSubjectId } : {}),
        claims,
      });
    } catch (err) {
      // A missing claim is the answer, not an error — it is exactly what the
      // viewer would hit, and seeing it here is why this button exists.
      toast.error(isApiError(err) ? err.message : "Could not simulate");
    }
  };

  return (
    <div className="space-y-6">
      {effective.data?.restricted && (
        <Card className="border-warn/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <EyeOff className="h-4 w-4 text-warn" />
              You are seeing a restricted view
            </CardTitle>
            <CardDescription>
              {effective.data.policyCount} polic{effective.data.policyCount === 1 ? "y" : "ies"} applies to you
              {effective.data.rowFilterCount > 0
                ? `, filtering rows on ${effective.data.rowFilterCount} condition${
                    effective.data.rowFilterCount === 1 ? "" : "s"
                  }`
                : ""}
              {effective.data.maskedFields.length > 0
                ? `. Hidden columns: ${effective.data.maskedFields.join(", ")}`
                : "."}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 sm:flex-row sm:gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-primary" />
              Row and column policies
            </CardTitle>
            <CardDescription>
              Each policy narrows what one subject may read. A person matched by two policies gets both — a
              policy can never widen what a workspace role already allows.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add policy
          </Button>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={policies.isLoading}
            isError={policies.isError}
            error={policies.error}
            isEmpty={(policies.data?.items.length ?? 0) === 0}
            emptyIcon={Shield}
            emptyTitle="No policies"
            emptyText="Everyone who can open this dataset reads all of it. Add a policy to restrict rows or hide columns for a role, a person, or an embed."
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Rows</TableHead>
                  <TableHead>Hidden columns</TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(policies.data?.items ?? []).map((policy: DatasetPolicy) => (
                  <TableRow key={policy.id}>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="font-medium">{policy.name || policy.subjectId}</span>
                        <span className="text-xs text-muted-foreground">
                          <Badge variant="outline" className="mr-1.5">
                            {policy.subjectType}
                          </Badge>
                          {policy.subjectId}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {policy.rowFilter.length === 0 ? (
                        <span className="text-muted-foreground">all rows</span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {policy.rowFilter.map((filter, i) => (
                            <code key={i} className="text-xs text-foreground">
                              {describeFilter(filter)}
                            </code>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {policy.maskSensitive && (
                        <Badge variant="outline" className="mr-1.5 border-warn text-warn">
                          all sensitive
                        </Badge>
                      )}
                      {policy.maskedFields.length > 0 ? (
                        <span className="text-muted-foreground">{policy.maskedFields.join(", ")}</span>
                      ) : policy.maskSensitive ? null : (
                        <span className="text-muted-foreground">none</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          const label = policy.name || policy.subjectId;
                          const ok = await confirmAction({
                            title: `Delete the policy ${label}?`,
                            description: `This widens what the ${policy.subjectType} ${policy.subjectId} can see in this dataset: its row filter and hidden columns stop applying, so they see everything other policies still allow.`,
                            confirmLabel: "Delete policy",
                            tone: "danger",
                            typed: label,
                          });
                          if (!ok) return;
                          try {
                            await remove.mutateAsync({ datasetId, policyId: policy.id });
                            toast.success("Policy removed");
                          } catch (err) {
                            toast.error(isApiError(err) ? err.message : "Could not remove the policy");
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-4 w-4 text-primary" />
            What would they see?
          </CardTitle>
          <CardDescription>
            Resolve the policies for a subject without signing in as them. A claim the token would not carry
            shows up here as the refusal it will be in production.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Subject</Label>
              <Select value={simSubjectType} onValueChange={(v) => setSimSubjectType((v ?? "role") as PolicySubjectType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUBJECT_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{simSubjectType === "role" ? "Role" : simSubjectType === "user" ? "User id" : "Embed id"}</Label>
              {simSubjectType === "role" ? (
                <Select value={simSubjectId} onValueChange={(v) => setSimSubjectId(v ?? "viewer")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={simSubjectId} onChange={(e) => setSimSubjectId(e.target.value)} />
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Claims (JSON)</Label>
              <Input
                value={simClaims}
                onChange={(e) => setSimClaims(e.target.value)}
                placeholder='{"branches":["KL"]}'
              />
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={runSimulation} disabled={simulate.isPending}>
            {simulate.isPending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Eye className="mr-1.5 h-4 w-4" />
            )}
            Resolve
          </Button>
          {simulate.data && (
            <div className="space-y-2 rounded-md border border-border/60 bg-muted/50 p-3 text-sm">
              {!simulate.data.restricted ? (
                <p className="text-muted-foreground">
                  No policy names this subject — they read every row and every column.
                </p>
              ) : (
                <>
                  <p className="font-medium">
                    {simulate.data.policies.length} polic
                    {simulate.data.policies.length === 1 ? "y" : "ies"} apply
                  </p>
                  {simulate.data.rowFilter.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Rows</p>
                      {simulate.data.rowFilter.map((filter, i) => (
                        <code key={i} className="block text-xs">
                          {describeFilter(filter as PolicyFilter)}
                        </code>
                      ))}
                    </div>
                  )}
                  {simulate.data.maskedFields.length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground">Hidden columns</p>
                      <p className="text-xs">{simulate.data.maskedFields.join(", ")}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add a policy</DialogTitle>
            <DialogDescription>
              This narrows what the subject reads on this dataset. It cannot grant anything their workspace
              role does not already allow.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Applies to</Label>
                <Select
                  value={subjectType}
                  onValueChange={(v) => {
                    const next = (v ?? "role") as PolicySubjectType;
                    setSubjectType(next);
                    setSubjectId(next === "role" ? "viewer" : "");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SUBJECT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{SUBJECT_HELP[subjectType]}</p>
              </div>
              <div className="space-y-1.5">
                <Label>{subjectType === "role" ? "Role" : subjectType === "user" ? "User id" : "Embed id"}</Label>
                {subjectType === "role" ? (
                  <Select value={subjectId} onValueChange={(v) => setSubjectId(v ?? "viewer")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {r}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    placeholder="00000000-0000-0000-0000-000000000000"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Name (optional)</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Branch managers see their own branch"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Rows they may read</Label>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setDrafts((d) => [
                      ...d,
                      { field: dimensions[0]?.key ?? "", operator: "equals", value: "" },
                    ])
                  }
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Condition
                </Button>
              </div>
              {drafts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No conditions — this policy restricts columns only, and the subject still reads every row.
                </p>
              ) : (
                <div className="space-y-2">
                  {drafts.map((draft, index) => (
                    <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                      <Select
                        value={draft.field}
                        onValueChange={(v) =>
                          setDrafts((d) => d.map((x, i) => (i === index ? { ...x, field: v ?? "" } : x)))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Field" />
                        </SelectTrigger>
                        <SelectContent>
                          {dimensions.map((f) => (
                            <SelectItem key={f.key} value={f.key}>
                              {f.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={draft.operator}
                        onValueChange={(v) =>
                          setDrafts((d) =>
                            d.map((x, i) => (i === index ? { ...x, operator: (v ?? "equals") as FilterOperator } : x)),
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {OPERATORS.map((op) => (
                            <SelectItem key={op} value={op}>
                              {op.replace(/_/g, " ")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        value={draft.value}
                        disabled={NO_VALUE.includes(draft.operator)}
                        onChange={(e) =>
                          setDrafts((d) => d.map((x, i) => (i === index ? { ...x, value: e.target.value } : x)))
                        }
                        placeholder={
                          LIST_VALUE.includes(draft.operator) ? "KL, JB" : "a value, or {{claim}}"
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setDrafts((d) => d.filter((_, i) => i !== index))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    <code>{"{{branch}}"}</code> reads the value from a signed embed&apos;s <code>rls</code>{" "}
                    claim, so one policy serves every customer an embed is minted for. A token that does not
                    carry the claim is refused — it never falls through to everything.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Columns they may not read</Label>
              <div className="flex flex-wrap gap-1.5">
                {allFields.map((field) => {
                  const active = masked.includes(field.key);
                  return (
                    <button
                      key={field.key}
                      type="button"
                      onClick={() =>
                        setMasked((m) => (active ? m.filter((k) => k !== field.key) : [...m, field.key]))
                      }
                      className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                        active
                          ? "border-destructive bg-destructive/10 text-destructive"
                          : "border-border/60 text-muted-foreground hover:border-border"
                      }`}
                    >
                      {field.label}
                      {field.sensitive && <span className="ml-1 text-warn">•</span>}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setMaskSensitive((v) => !v)}
                className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  maskSensitive ? "border-warn bg-warn/10" : "border-border/60 hover:border-border"
                }`}
              >
                {maskSensitive ? (
                  <EyeOff className="h-4 w-4 text-warn" />
                ) : (
                  <Eye className="h-4 w-4 text-muted-foreground" />
                )}
                <span>
                  Hide every field marked sensitive
                  <span className="ml-1 text-muted-foreground">
                    ({sensitiveCount} today, and any added later)
                  </span>
                </span>
              </button>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!restricts || subjectId.trim() === "" || create.isPending}>
              {create.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Add policy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

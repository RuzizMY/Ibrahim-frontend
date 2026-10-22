"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Database, Code2, Bell, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WebhookUrlField } from "@/components/workflow/WebhookUrlField";
import { Eyebrow, Frame } from "@/components/ops";
import { RuleSectionHeader, helpCls, lblCls, sectionCls } from "@/components/alerts/rule-shared";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useCreateWorkflow, useUpdateWorkflow, useWorkflows } from "@/hooks/api/useWorkflows";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useSavedSearches } from "@/hooks/api/useSavedSearches";
import { useAlertRules } from "@/hooks/api/useAlerts";
import { DUAL_CONTROL_ACTIONS, type CommandAction } from "@/lib/api/endpoints/infra";
import { WORKFLOW_NODE_COMMAND_ACTIONS } from "@/lib/api/endpoints/workflows";
import type { HttpMethod } from "@/lib/api/types";
import type {
  Workflow,
  CreateWorkflowInput,
  UpdateWorkflowInput,
  WorkflowTrigger,
  WorkflowSource,
  WorkflowAction,
  WorkflowQuery,
} from "@/lib/api/endpoints/workflows";
import { isSqlSourceType } from "@/lib/sql-introspect";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const defaultPython = `def transform(data):
    # data holds the source result (or {} when no source is configured)
    return { "summary": "Workflow ran." }`;

const defaultNode = `function transform(data) {
  // data holds the source result (or {} when no source is configured)
  return { summary: "Workflow ran." };
}`;

/** Connector type -> query kind (API referential rule). */
function queryKindFor(type: string): WorkflowQuery["kind"] {
  if (type === "elasticsearch") return "es";
  if (isSqlSourceType(type)) return "sql";
  if (type === "mongodb") return "mongo";
  return "http";
}

/** Simple/scripted workflow editor. `workflow` present = edit, absent = create. */
export function SimpleWorkflowEditor({ workflow }: { workflow?: Workflow | null }) {
  const router = useRouter();
  const createM = useCreateWorkflow();
  const updateM = useUpdateWorkflow();
  const saving = createM.isPending || updateM.isPending;

  const sources = useDataSources().data?.items ?? [];
  const alertRules = useAlertRules().data?.items ?? [];
  const savedSearches = useSavedSearches().data?.items ?? [];
  const nodes = useInfraNodes().data?.items ?? [];
  // A cross-workflow trigger cannot point at the workflow being edited.
  const otherWorkflows = (useWorkflows().data?.items ?? []).filter((w) => w.id !== workflow?.id);

  // ── Seed from an existing workflow (edit) or blank (create).
  const seedTransform = workflow?.transform;
  const seedAction = workflow?.action;
  const [name, setName] = useState(workflow?.name ?? "");
  const [description, setDescription] = useState(workflow?.description ?? "");

  const [triggerType, setTriggerType] = useState<WorkflowTrigger["type"]>(
    workflow?.trigger.type ?? "schedule",
  );
  const [cron, setCron] = useState(
    workflow?.trigger.type === "schedule" ? workflow.trigger.cron : "0 * * * *",
  );
  const [everySeconds, setEverySeconds] = useState(
    workflow?.trigger.type === "interval" ? String(workflow.trigger.everySeconds) : "300",
  );
  const [alertRuleId, setAlertRuleId] = useState(
    workflow?.trigger.type === "alert" ? workflow.trigger.alertRuleId : "",
  );
  const [triggerWorkflowId, setTriggerWorkflowId] = useState(
    workflow?.trigger.type === "workflow" ? workflow.trigger.workflowId : "",
  );
  const [triggerWorkflowOn, setTriggerWorkflowOn] = useState<"success" | "failure" | "any">(
    workflow?.trigger.type === "workflow" ? workflow.trigger.on : "success",
  );

  // Source is a three-way choice; a saved search is not a connection + query.
  const [sourceMode, setSourceMode] = useState<WorkflowSource["type"]>(
    workflow?.source.type ?? "none",
  );
  const [savedSearchId, setSavedSearchId] = useState(
    workflow?.source.type === "saved_search" ? workflow.source.savedSearchId : "",
  );
  const [sourceId, setSourceId] = useState(
    workflow?.source.type === "datasource" ? workflow.source.sourceId : "",
  );
  const [queryText, setQueryText] = useState(() => {
    const s = workflow?.source;
    if (s?.type === "datasource") {
      const q = s.query;
      if (q.kind === "sql") return q.text;
      if (q.kind === "es") return q.dsl ? JSON.stringify(q.dsl, null, 2) : "";
      if (q.kind === "mongo") return q.filter ? JSON.stringify(q.filter, null, 2) : "";
    }
    return "";
  });
  const [queryTarget, setQueryTarget] = useState(() => {
    const s = workflow?.source;
    if (s?.type === "datasource") {
      const q = s.query;
      if (q.kind === "es") return q.index;
      if (q.kind === "mongo") return q.collection;
    }
    return "";
  });

  const [scriptOn, setScriptOn] = useState(seedTransform != null || !workflow);
  const [lang, setLang] = useState<"python" | "nodejs">(seedTransform?.language ?? "python");
  const [code, setCode] = useState(
    seedTransform?.code ?? defaultPython,
  );

  const [actionType, setActionType] = useState<WorkflowAction["type"]>(seedAction?.type ?? "slack");
  const [actionSource, setActionSource] = useState(
    seedAction && "sourceId" in seedAction ? seedAction.sourceId : "",
  );
  const [actionTarget, setActionTarget] = useState(() => {
    const a = seedAction;
    if (a?.type === "slack") return a.channel;
    if (a?.type === "email") return a.to[0] ?? "";
    if (a?.type === "webhook") return a.url;
    if (a?.type === "index") return a.index;
    if (a?.type === "k8s") return a.targetId;
    if (a?.type === "node-command") return a.nodeId;
    return "";
  });
  const [nodeParams, setNodeParams] = useState(() =>
    seedAction?.type === "node-command" && seedAction.params
      ? JSON.stringify(seedAction.params, null, 2)
      : "",
  );
  const [nodeTimeout, setNodeTimeout] = useState(
    seedAction?.type === "node-command" && seedAction.timeoutMs !== undefined
      ? String(seedAction.timeoutMs)
      : "",
  );
  const [nodeCommand, setNodeCommand] = useState<Exclude<CommandAction, "logs">>(
    seedAction?.type === "node-command" ? seedAction.action : "service-status",
  );
  const [k8sOperation, setK8sOperation] = useState(seedAction?.type === "k8s" ? seedAction.operation : "");
  const [k8sPayload, setK8sPayload] = useState(() =>
    seedAction?.type === "k8s" && seedAction.payload ? JSON.stringify(seedAction.payload, null, 2) : "",
  );
  const [actionTemplate, setActionTemplate] = useState(() => {
    const a = seedAction;
    if (a && "template" in a) return a.template;
    if (a?.type === "webhook") return a.bodyTemplate ?? "";
    return "";
  });

  const selectedSource = sources.find((s) => s.id === sourceId);
  const sourceKind = selectedSource ? queryKindFor(selectedSource.type) : null;

  // Connections valid for the chosen action type.
  const actionConnTypes =
    actionType === "slack" ? ["slack"]
      : actionType === "email" ? ["email_smtp", "resend"]
        : actionType === "telegram" ? ["telegram"]
          : actionType === "index" ? ["elasticsearch"]
            : null;
  const actionConns = useMemo(
    () => (actionConnTypes ? sources.filter((s) => actionConnTypes.includes(s.type)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sources, actionConnTypes?.join()],
  );

  function buildQuery(): WorkflowQuery | null {
    if (!selectedSource) return null;
    const kind = queryKindFor(selectedSource.type);
    if (kind === "sql") return { kind: "sql", text: queryText };
    if (kind === "es") {
      let dsl: Record<string, unknown> | undefined;
      try {
        const p = JSON.parse(queryText);
        if (p && typeof p === "object") dsl = p as Record<string, unknown>;
      } catch { /* leave default */ }
      return { kind: "es", index: queryTarget, ...(dsl ? { dsl } : {}) };
    }
    if (kind === "mongo") {
      let filter: Record<string, unknown> | undefined;
      try {
        const p = JSON.parse(queryText);
        if (p && typeof p === "object") filter = p as Record<string, unknown>;
      } catch { /* leave default */ }
      return { kind: "mongo", collection: queryTarget, ...(filter ? { filter } : {}) };
    }
    return { kind: "http" };
  }

  function validate(): string | null {
    if (!name.trim()) return "Workflow name is required.";
    if (triggerType === "alert" && !UUID_RE.test(alertRuleId)) return "Select an alert rule.";
    if (triggerType === "interval" && !(Number(everySeconds) >= 5)) return "Interval must be ≥ 5 seconds.";
    if (triggerType === "workflow" && !UUID_RE.test(triggerWorkflowId)) return "Select an upstream workflow.";
    if (sourceMode === "saved_search" && !UUID_RE.test(savedSearchId)) return "Select a saved search.";
    if (sourceMode === "datasource") {
      if (!UUID_RE.test(sourceId)) return "Select a source connection.";
      const kind = sourceKind;
      if (kind === "sql" && !queryText.trim()) return "Enter a SQL query for the source.";
      if (kind === "es" && !queryTarget.trim()) return "Enter a target index for the source.";
      if (kind === "mongo" && !queryTarget.trim()) return "Enter a collection for the source.";
    }
    if (scriptOn && !code.trim()) return "Transform script is empty.";
    switch (actionType) {
      case "slack":
        if (!UUID_RE.test(actionSource)) return "Select a Slack connection.";
        if (!actionTarget.trim()) return "Enter a Slack channel.";
        break;
      case "email":
        if (!UUID_RE.test(actionSource)) return "Select an email connection.";
        if (!actionTarget.trim()) return "Enter a recipient email.";
        break;
      case "telegram":
        if (!UUID_RE.test(actionSource)) return "Select a Telegram connection.";
        break;
      case "webhook":
        try { new URL(actionTarget); } catch { return "Enter a valid webhook URL."; }
        break;
      case "index":
        if (!UUID_RE.test(actionSource)) return "Select an Elasticsearch connection.";
        if (!actionTarget.trim()) return "Enter a target index.";
        break;
      case "k8s":
        if (!actionTarget.trim()) return "Enter a cluster id.";
        if (!k8sOperation.trim()) return "Enter a Kubernetes operation.";
        if (k8sPayload.trim()) {
          try {
            const p: unknown = JSON.parse(k8sPayload);
            if (!p || typeof p !== "object" || Array.isArray(p)) return "Payload must be a JSON object.";
          } catch {
            return "Payload is not valid JSON.";
          }
        }
        break;
      case "node-command": {
        if (!UUID_RE.test(actionTarget)) return "Select a node.";
        if (nodeParams.trim()) {
          try {
            const p: unknown = JSON.parse(nodeParams);
            if (!p || typeof p !== "object" || Array.isArray(p)) return "Params must be a JSON object.";
          } catch {
            return "Params is not valid JSON.";
          }
        }
        const t = nodeTimeout.trim();
        if (t && !(Number(t) >= 1000 && Number(t) <= 600_000)) return "Timeout must be 1000–600000 ms.";
        break;
      }
    }
    return null;
  }

  function buildInput(): CreateWorkflowInput {
    let trigger: WorkflowTrigger;
    if (triggerType === "interval") trigger = { type: "interval", everySeconds: Number(everySeconds) || 300 };
    else if (triggerType === "webhook") trigger = { type: "webhook" };
    else if (triggerType === "alert") trigger = { type: "alert", alertRuleId, on: "fired" };
    else if (triggerType === "workflow")
      trigger = { type: "workflow", workflowId: triggerWorkflowId, on: triggerWorkflowOn };
    else trigger = { type: "schedule", cron: cron || "0 * * * *" };

    const q = buildQuery();
    const source: WorkflowSource =
      sourceMode === "saved_search"
        ? { type: "saved_search", savedSearchId }
        : sourceMode === "datasource" && q && sourceId
          ? { type: "datasource", sourceId, query: q }
          : { type: "none" };

    let action: WorkflowAction;
    switch (actionType) {
      case "email":
        action = { type: "email", sourceId: actionSource, to: [actionTarget], subject: name, template: actionTemplate };
        break;
      case "telegram":
        action = { type: "telegram", sourceId: actionSource, template: actionTemplate };
        break;
      case "webhook":
        action = { type: "webhook", url: actionTarget, method: "POST" as HttpMethod, bodyTemplate: actionTemplate };
        break;
      case "index":
        action = { type: "index", sourceId: actionSource, index: actionTarget };
        break;
      case "k8s": {
        let payload: Record<string, unknown> | undefined;
        if (k8sPayload.trim()) {
          try {
            payload = JSON.parse(k8sPayload) as Record<string, unknown>;
          } catch { /* validate() already rejected this */ }
        }
        action = { type: "k8s", targetId: actionTarget, operation: k8sOperation, ...(payload ? { payload } : {}) };
        break;
      }
      case "node-command": {
        let params: Record<string, unknown> | undefined;
        if (nodeParams.trim()) {
          try {
            params = JSON.parse(nodeParams) as Record<string, unknown>;
          } catch { /* validate() already rejected this */ }
        }
        action = {
          type: "node-command",
          nodeId: actionTarget,
          action: nodeCommand,
          ...(params ? { params } : {}),
          ...(nodeTimeout.trim() ? { timeoutMs: Number(nodeTimeout) } : {}),
        };
        break;
      }
      case "slack":
      default:
        action = { type: "slack", sourceId: actionSource, channel: actionTarget, template: actionTemplate };
    }

    return {
      name: name.trim(),
      description: description || undefined,
      trigger,
      source,
      transform: scriptOn ? { language: lang, code } : null,
      action,
    };
  }

  async function handleSave() {
    const err = validate();
    if (err) {
      toast.error(err);
      return;
    }
    const input = buildInput();
    try {
      if (workflow) {
        await updateM.mutateAsync({ id: workflow.id, body: input as UpdateWorkflowInput });
        toast.success("Workflow saved");
      } else {
        await createM.mutateAsync(input);
        toast.success("Workflow created");
      }
      router.push("/workflows");
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Failed to save workflow");
    }
  }

  const actionTargetLabel =
    actionType === "webhook" ? "Webhook URL"
      : actionType === "email" ? "Recipient email"
        : actionType === "index" ? "Target index"
          : actionType === "k8s" ? "Cluster ID"
            : actionType === "telegram" ? "Chat ID (optional)"
              : "Slack channel";

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-background">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4 border-b border-border p-3 sm:p-4">
        <div className="min-w-0">
          <Eyebrow>Workflows</Eyebrow>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            {workflow ? "Edit workflow" : "Create workflow"}
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">Scheduler + optional script + action.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={() => router.push("/workflows")}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
            {workflow ? "Save changes" : "Save workflow"}
          </Button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1 p-3 sm:p-4">
        <div className="mx-auto max-w-4xl pb-12">
          <Frame crumbs={["workflows", workflow ? workflow.name || "workflow" : "new", "editor"]}>
          {/* Basic */}
          <section className={sectionCls}>
            <RuleSectionHeader title="Basic information" />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className={lblCls}>Workflow name</Label>
                <Input placeholder="e.g., Daily Error Summary" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className={lblCls}>Description</Label>
                <Input placeholder="What does this workflow do?" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
            </div>
          </section>

          {/* Trigger */}
          <section className={sectionCls}>
            <RuleSectionHeader icon={<Clock />} title="Scheduler / trigger" meta={triggerType} />
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className={lblCls}>Trigger type</Label>
                  <Select value={triggerType} onValueChange={(v) => setTriggerType((v as WorkflowTrigger["type"]) ?? "schedule")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="schedule">Schedule (Cron)</SelectItem>
                      <SelectItem value="interval">Fixed Interval</SelectItem>
                      <SelectItem value="webhook">Webhook</SelectItem>
                      <SelectItem value="alert">On Alert</SelectItem>
                      <SelectItem value="workflow">On Workflow</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {triggerType === "schedule" && (
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Cron expression</Label>
                    <Input className="font-mono text-xs" placeholder="0 * * * *" value={cron} onChange={(e) => setCron(e.target.value)} />
                  </div>
                )}
                {triggerType === "interval" && (
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Every (seconds)</Label>
                    <Input className="tabular-nums" type="number" min={5} value={everySeconds} onChange={(e) => setEverySeconds(e.target.value)} />
                  </div>
                )}
                {triggerType === "webhook" && (
                  <WebhookUrlField
                    // the token belongs to the SAVED trigger — switching the
                    // picker to webhook does not mint one until save
                    url={workflow?.trigger.type === "webhook" ? workflow.webhookUrl : null}
                  />
                )}
                {triggerType === "alert" && (
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Alert rule</Label>
                    <Select value={alertRuleId} onValueChange={(v) => setAlertRuleId(v ?? "")}>
                      <SelectTrigger><SelectValue placeholder={alertRules.length ? "Select an alert rule" : "No alert rules yet"} /></SelectTrigger>
                      <SelectContent>
                        {alertRules.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {triggerType === "workflow" && (
                  <>
                    <div className="space-y-1.5">
                      <Label className={lblCls}>Upstream workflow</Label>
                      <Select value={triggerWorkflowId} onValueChange={(v) => setTriggerWorkflowId(v ?? "")}>
                        <SelectTrigger><SelectValue placeholder={otherWorkflows.length ? "Select a workflow" : "No other workflows yet"} /></SelectTrigger>
                        <SelectContent>
                          {otherWorkflows.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className={lblCls}>Run when upstream</Label>
                      <Select
                        value={triggerWorkflowOn}
                        onValueChange={(v) => setTriggerWorkflowOn((v as "success" | "failure" | "any") ?? "success")}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="success">Succeeds</SelectItem>
                          <SelectItem value="failure">Fails</SelectItem>
                          <SelectItem value="any">Settles (either)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Source */}
          <section className={sectionCls}>
            <RuleSectionHeader icon={<Database />} title="Data source" meta="optional" />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className={lblCls}>Source type</Label>
                <Select
                  value={sourceMode}
                  onValueChange={(v) => setSourceMode((v as WorkflowSource["type"]) ?? "none")}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None — run without fetching data</SelectItem>
                    <SelectItem value="datasource">Connection + query</SelectItem>
                    <SelectItem value="saved_search">Saved search</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {sourceMode === "saved_search" && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>Saved search</Label>
                  <Select value={savedSearchId} onValueChange={(v) => setSavedSearchId(v ?? "")}>
                    <SelectTrigger><SelectValue placeholder={savedSearches.length ? "Select a saved search" : "No saved searches yet"} /></SelectTrigger>
                    <SelectContent>
                      {savedSearches.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className={helpCls}>
                    Re-runs a search saved in Discover; its hits become the script&apos;s <code className="font-mono text-muted-foreground">data</code>.
                  </p>
                </div>
              )}
              {sourceMode === "datasource" && (
              <div className="space-y-1.5">
                <Label className={lblCls}>Source connection</Label>
                <Select value={sourceId || "__none__"} onValueChange={(v) => setSourceId(v === "__none__" ? "" : (v ?? ""))}>
                  <SelectTrigger><SelectValue placeholder="Select a connection" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} ({s.type})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              )}
              {sourceMode === "datasource" && sourceKind && (sourceKind === "es" || sourceKind === "mongo") && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>{sourceKind === "es" ? "Target Index" : "Collection"}</Label>
                  <Input value={queryTarget} onChange={(e) => setQueryTarget(e.target.value)}
                    placeholder={sourceKind === "es" ? "logs-app-production-*" : "events"} />
                </div>
              )}
              {sourceMode === "datasource" && sourceKind && sourceKind !== "http" && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>{sourceKind === "sql" ? "SQL Query" : sourceKind === "es" ? "Query DSL (JSON)" : "Filter (JSON)"}</Label>
                  <Textarea className="font-mono text-xs" value={queryText} onChange={(e) => setQueryText(e.target.value)}
                    placeholder={sourceKind === "sql" ? "SELECT ..." : "{ }"} />
                </div>
              )}
            </div>
          </section>

          {/* Script */}
          <section className={sectionCls}>
            <RuleSectionHeader
              icon={<Code2 />}
              title="Transform script"
              actions={
              <div className="flex flex-wrap items-center justify-end gap-3">
                <Button variant="outline" size="sm" onClick={() => {
                  const next = !scriptOn;
                  setScriptOn(next);
                  if (next && !code.trim()) setCode(lang === "python" ? defaultPython : defaultNode);
                }}>
                  {scriptOn ? "Remove script" : "Add script"}
                </Button>
                {scriptOn && (
                  <Tabs value={lang} onValueChange={(v) => {
                    const l = v as "python" | "nodejs";
                    setLang(l);
                    if (!code.trim() || code === defaultPython || code === defaultNode) {
                      setCode(l === "python" ? defaultPython : defaultNode);
                    }
                  }} className="w-[160px] sm:w-[200px]">
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="python">Python</TabsTrigger>
                      <TabsTrigger value="nodejs">Node.js</TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}
              </div>
              }
            />
            {scriptOn && (
              <div>
                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <div className="flex items-center border-b border-border px-3 py-2">
                    <span className="text-[11px] text-fg-subtle">
                      {lang === "python" ? "transform.py" : "transform.js"}
                    </span>
                  </div>
                  <Textarea
                    className="min-h-[200px] resize-y rounded-none border-none bg-transparent p-3 font-mono text-xs leading-5 text-muted-foreground focus-visible:ring-0"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
                <p className={`${helpCls} mt-2`}>
                  Receives the source result as <code className="font-mono text-muted-foreground">data</code>; the returned object is passed to the action.
                </p>
              </div>
            )}
          </section>

          {/* Action */}
          <section className={sectionCls}>
            <RuleSectionHeader icon={<Bell />} title="Action" meta={actionType} />
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className={lblCls}>Action type</Label>
                  <Select value={actionType} onValueChange={(v) => { setActionType((v as WorkflowAction["type"]) ?? "slack"); setActionSource(""); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="slack">Send Slack Message</SelectItem>
                      <SelectItem value="email">Send Email</SelectItem>
                      <SelectItem value="telegram">Send Telegram</SelectItem>
                      <SelectItem value="webhook">Call Webhook</SelectItem>
                      <SelectItem value="index">Index to Elasticsearch</SelectItem>
                      <SelectItem value="k8s">Kubernetes Operation</SelectItem>
                      <SelectItem value="node-command">Run Agent Command</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {actionConnTypes && (
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Connection</Label>
                    <Select value={actionSource} onValueChange={(v) => setActionSource(v ?? "")}>
                      <SelectTrigger><SelectValue placeholder={actionConns.length ? "Select a connection" : `No ${actionConnTypes.join(" / ")} connections yet`} /></SelectTrigger>
                      <SelectContent>
                        {actionConns.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              {actionType === "node-command" && (
                <>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Node</Label>
                    <Select value={actionTarget} onValueChange={(v) => setActionTarget(v ?? "")}>
                      <SelectTrigger><SelectValue placeholder={nodes.length ? "Select a node" : "No enrolled nodes yet"} /></SelectTrigger>
                      <SelectContent>
                        {nodes.map((n) => <SelectItem key={n.id} value={n.id}>{n.name || n.id}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Command</Label>
                    <Select
                      value={nodeCommand}
                      onValueChange={(v) => setNodeCommand((v as Exclude<CommandAction, "logs">) ?? "service-status")}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {WORKFLOW_NODE_COMMAND_ACTIONS.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {DUAL_CONTROL_ACTIONS.includes(nodeCommand) && (
                      <p className="text-[11px] text-warn">
                        Dual control: needs a per-node opt-in and a second approver, so the run queues
                        this command and waits rather than executing it.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Params (JSON, optional)</Label>
                    <Textarea className="font-mono text-xs" value={nodeParams} onChange={(e) => setNodeParams(e.target.value)}
                      placeholder='{ "service": "nginx" }' />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Timeout (ms, optional)</Label>
                    <Input type="number" min={1000} max={600000} value={nodeTimeout} onChange={(e) => setNodeTimeout(e.target.value)} />
                    <p className={helpCls}>
                      Delivery is queued and signed, not ran — the per-node allowlist and the workspace
                      kill-switch still apply at issue time.
                    </p>
                  </div>
                </>
              )}
              {actionType !== "telegram" && actionType !== "node-command" && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>{actionTargetLabel}</Label>
                  <Input value={actionTarget} onChange={(e) => setActionTarget(e.target.value)}
                    placeholder={actionType === "webhook" ? "https://…" : actionType === "email" ? "team@corp.com" : actionType === "index" ? "workflow-output" : actionType === "k8s" ? "cluster uuid" : "#alerts"} />
                </div>
              )}
              {actionType === "k8s" && (
                <>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Operation</Label>
                    <Input className="font-mono text-xs" value={k8sOperation} onChange={(e) => setK8sOperation(e.target.value)}
                      placeholder="restart_deployment" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lblCls}>Payload (JSON, optional)</Label>
                    <Textarea className="font-mono text-xs" value={k8sPayload} onChange={(e) => setK8sPayload(e.target.value)}
                      placeholder='{ "namespace": "default", "name": "api" }' />
                  </div>
                </>
              )}
              {actionType !== "webhook" && actionType !== "index" && actionType !== "k8s" && actionType !== "node-command" && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>Message template</Label>
                  <Textarea value={actionTemplate} onChange={(e) => setActionTemplate(e.target.value)}
                    placeholder="🚨 {{summary}}" />
                  <p className={helpCls}>
                    Use {"{{variable}}"} to inject values from your script&apos;s return value.
                  </p>
                </div>
              )}
              {actionType === "webhook" && (
                <div className="space-y-1.5">
                  <Label className={lblCls}>Body template</Label>
                  <Textarea className="font-mono text-xs" value={actionTemplate} onChange={(e) => setActionTemplate(e.target.value)} placeholder='{ "text": "{{summary}}" }' />
                </div>
              )}
            </div>
          </section>
          </Frame>
        </div>
      </ScrollArea>
    </div>
  );
}

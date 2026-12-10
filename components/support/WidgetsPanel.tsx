"use client";

// Support widgets — a configured floating button: the reporter's own case list,
// and suggestions (a labelled form whose values start one workflow). The page
// that embeds it proves who its user is with a signature only its server can
// make; the secret is shown once, here, when a widget is created or rotated.
import { useState } from "react";
import { ListPlus, Plus, Sparkles, Trash2, Workflow as WorkflowIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { QueryState } from "@/components/api/QueryState";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { EmptyState, Frame, Meta, Notice, Panel, StatusPill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { API_ORIGIN, isApiError } from "@/lib/api";
import type {
  SupportWidget,
  SupportWidgetField,
  SupportWidgetFieldType,
  SupportWidgetSuggestion,
  SupportWidgetWithSecret,
} from "@/lib/api/endpoints/support";
import { SUPPORT_WIDGET_FIELD_TYPES } from "@/lib/api/endpoints/support";
import type { Workflow } from "@/lib/api/endpoints/workflows";
import {
  useCreateSupportWidget,
  useDeleteSupportWidget,
  useRotateSupportWidgetSecret,
  useSupportWidgets,
  useUpdateSupportWidget,
} from "@/hooks/api/useSupport";
import { useApplications } from "@/hooks/api/useApplications";
import { useWorkflows } from "@/hooks/api/useWorkflows";
import { useWorkspaceSlug } from "@/components/support/shared";

const ANY_APP = "__any__";
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const FIELD_TYPE_LABEL: Record<SupportWidgetFieldType, string> = {
  text: "Text",
  textarea: "Long text",
  number: "Number",
  select: "Choice",
};

const EMBED = (origin: string, widget: SupportWidget) => `<script src="${origin}/support-sdk/support.js"></script>
<script>
  IbrahimSupport.init({
    apiUrl: "${API_ORIGIN}",
    token: "ibr_YOUR_INGEST_TOKEN",          // scope: ingest:support
    widgetId: "${widget.id}",${widget.applicationId ? "" : `\n    applicationId: "YOUR_APP_ID",            // optional — narrows "My cases"`}
    user: { id: currentUser.id, email: currentUser.email, name: currentUser.name },
    userHash: currentUser.supportHash,       // computed on YOUR server, below
  });
</script>`;

const SIGN = (secret: string) => `// Node — run on your server, never in the page
import { createHmac } from "node:crypto";

const supportHash = createHmac("sha256", "${secret}")
  .update(String(user.id))
  .digest("hex");`;

/** Every `ctx.input.<name>` the workflow's definition refers to, in first-seen order. */
function referencedInputs(wf: Workflow): string[] {
  const text = JSON.stringify([wf.tasks ?? wf.compiledTasks, wf.source, wf.transform, wf.action]) ?? "";
  const names = new Set<string>();
  for (const m of text.matchAll(/ctx\.input\.([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1]);
  return [...names];
}

const blankField = (name = ""): SupportWidgetField => ({
  name,
  label: name,
  type: "text",
  required: true,
  placeholder: "",
  options: [],
});

function FieldRow({
  field,
  onChange,
  onRemove,
}: {
  field: SupportWidgetField;
  onChange: (patch: Partial<SupportWidgetField>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-elev-2 p-2.5">
      <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px_auto]">
        <div className="space-y-1">
          <Label className="text-[11px] text-fg-subtle">Label shown to the user</Label>
          <Input value={field.label} placeholder="Policy number" onChange={(e) => onChange({ label: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] text-fg-subtle">Workflow input</Label>
          <Input
            value={field.name}
            placeholder="input1"
            className="font-mono text-xs"
            aria-invalid={field.name !== "" && !FIELD_NAME.test(field.name)}
            onChange={(e) => onChange({ name: e.target.value.trim() })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] text-fg-subtle">Type</Label>
          <Select value={field.type} onValueChange={(v) => onChange({ type: (v ?? "text") as SupportWidgetFieldType })}>
            <SelectTrigger>
              <SelectValue>{(v: string) => FIELD_TYPE_LABEL[v as SupportWidgetFieldType] ?? v}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SUPPORT_WIDGET_FIELD_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {FIELD_TYPE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="ghost" size="icon" className="text-fg-subtle hover:text-error" onClick={onRemove}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      {field.type === "select" && (
        <div className="space-y-1">
          <Label className="text-[11px] text-fg-subtle">Options, one per line</Label>
          <textarea
            value={field.options.join("\n")}
            onChange={(e) => onChange({ options: e.target.value.split("\n") })}
            className="min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none dark:bg-input/30"
          />
        </div>
      )}
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={field.required} onChange={(e) => onChange({ required: e.target.checked })} />
        Required
      </label>
    </div>
  );
}

function SuggestionEditor({
  suggestion,
  workflows,
  onChange,
  onRemove,
}: {
  suggestion: SupportWidgetSuggestion;
  workflows: Workflow[];
  onChange: (patch: Partial<SupportWidgetSuggestion>) => void;
  onRemove: () => void;
}) {
  const workflow = workflows.find((w) => w.id === suggestion.workflowId) ?? null;
  const setField = (index: number, patch: Partial<SupportWidgetField>) =>
    onChange({ fields: suggestion.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) });

  const detect = () => {
    if (!workflow) return;
    const have = new Set(suggestion.fields.map((f) => f.name));
    const found = referencedInputs(workflow).filter((n) => !have.has(n));
    if (found.length === 0) {
      toast.success("Every input this workflow reads is already a field");
      return;
    }
    onChange({ fields: [...suggestion.fields, ...found.map((n) => blankField(n))] });
  };

  return (
    <Panel>
      <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-1.5">
          <Label>Suggestion</Label>
          <Input
            value={suggestion.label}
            placeholder="Update a policy number"
            onChange={(e) => onChange({ label: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Starts workflow</Label>
          <Select value={suggestion.workflowId} onValueChange={(v) => onChange({ workflowId: v ?? "" })}>
            <SelectTrigger>
              <SelectValue placeholder="Select a workflow">
                {(v: string) => workflows.find((w) => w.id === v)?.name ?? "Select a workflow"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {workflows.map((w) => (
                <SelectItem key={w.id} value={w.id}>
                  {w.name}
                  {w.status === "paused" ? " (paused)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="ghost" size="icon" className="text-fg-subtle hover:text-error" onClick={onRemove}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <div className="mt-2 space-y-1.5">
        <Label>Description</Label>
        <Input
          value={suggestion.description}
          placeholder="One line the user reads before filling the form"
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>
      {workflow?.status === "paused" && (
        <Notice className="mt-2">
          This workflow is paused. The widget refuses the request until it is resumed — no case is opened.
        </Notice>
      )}
      <div className="mt-3 space-y-2">
        {suggestion.fields.map((field, index) => (
          <FieldRow
            key={index}
            field={field}
            onChange={(patch) => setField(index, patch)}
            onRemove={() => onChange({ fields: suggestion.fields.filter((_, i) => i !== index) })}
          />
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => onChange({ fields: [...suggestion.fields, blankField()] })}>
            <Plus className="size-3.5" />
            Add field
          </Button>
          <Button size="sm" variant="outline" disabled={!workflow} onClick={detect}>
            <Sparkles className="size-3.5" />
            Fields from the workflow&apos;s inputs
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** What stops a save, in the reader's words — or null. */
function problemWith(name: string, suggestions: SupportWidgetSuggestion[]): string | null {
  if (!name.trim()) return "Name the widget";
  for (const s of suggestions) {
    const label = s.label.trim() || "A suggestion";
    if (!s.label.trim()) return "Every suggestion needs a label";
    if (!s.workflowId) return `${label} needs a workflow`;
    const names = new Set<string>();
    for (const f of s.fields) {
      if (!f.label.trim()) return `${label}: every field needs a label`;
      if (!FIELD_NAME.test(f.name)) return `${label}: "${f.name || "(blank)"}" is not a valid input name`;
      if (names.has(f.name)) return `${label}: "${f.name}" is used twice`;
      names.add(f.name);
      if (f.type === "select" && f.options.every((o) => !o.trim())) return `${label}: ${f.label} needs options`;
    }
  }
  return null;
}

function WidgetDialog({
  widget,
  open,
  onClose,
  onSecret,
}: {
  widget: SupportWidget | null;
  open: boolean;
  onClose: () => void;
  onSecret: (widget: SupportWidgetWithSecret) => void;
}) {
  const create = useCreateSupportWidget();
  const update = useUpdateSupportWidget();
  const apps = useApplications();
  const workflowsQuery = useWorkflows({ limit: 200, sort: "name" });
  const [name, setName] = useState(widget?.name ?? "");
  const [applicationId, setApplicationId] = useState(widget?.applicationId ?? ANY_APP);
  const [suggestions, setSuggestions] = useState<SupportWidgetSuggestion[]>(widget?.suggestions ?? []);

  const workflows = workflowsQuery.data?.items ?? [];
  const appItems = apps.data?.items ?? [];
  const problem = problemWith(name, suggestions);
  const pending = create.isPending || update.isPending;

  const setSuggestion = (index: number, patch: Partial<SupportWidgetSuggestion>) =>
    setSuggestions((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  const submit = async () => {
    if (problem) return;
    const body = {
      name: name.trim(),
      applicationId: applicationId === ANY_APP ? null : applicationId,
      suggestions: suggestions.map((s) => ({
        ...s,
        fields: s.fields.map((f) => ({
          ...f,
          options: f.type === "select" ? f.options.map((o) => o.trim()).filter(Boolean) : [],
        })),
      })),
    };
    try {
      if (widget) {
        await update.mutateAsync({ id: widget.id, body });
        toast.success("Widget saved");
      } else {
        onSecret(await create.mutateAsync(body));
      }
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the widget");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{widget ? "Edit widget" : "New widget"}</DialogTitle>
          <DialogDescription>
            A signed-in user sees their own cases in the widget and can submit a suggestion. Each submission opens a
            case and starts the workflow with the form&apos;s values as its inputs.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} placeholder="Back-office portal" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Application</Label>
              <Select value={applicationId} onValueChange={(v) => setApplicationId(v ?? ANY_APP)}>
                <SelectTrigger>
                  <SelectValue>
                    {(v: string) => (v === ANY_APP ? "Any application" : (appItems.find((a) => a.id === v)?.name ?? v))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_APP}>Any application</SelectItem>
                  {appItems.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">
                Pinned, every case from this widget belongs to that application and the list shows only those.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-medium text-foreground">Suggestions</p>
            {suggestions.map((s, index) => (
              <SuggestionEditor
                key={s.id ?? `new-${index}`}
                suggestion={s}
                workflows={workflows}
                onChange={(patch) => setSuggestion(index, patch)}
                onRemove={() => setSuggestions((list) => list.filter((_, i) => i !== index))}
              />
            ))}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setSuggestions((list) => [...list, { label: "", description: "", workflowId: "", fields: [] }])
              }
            >
              <ListPlus className="size-3.5" />
              Add suggestion
            </Button>
          </div>

          <Notice tone="info">
            A field&apos;s value reaches the workflow as <span className="font-mono">{"{{ctx.input.<name>}}"}</span>,
            typed by somebody outside your team. In SQL, use an <span className="font-mono">sql_exec</span> task and
            write the reference bare — <span className="font-mono">{"WHERE id = {{ctx.input.id}}"}</span> — so the value
            is bound, never pasted into the statement.
          </Notice>

          <div className="flex items-center justify-end gap-3">
            {problem && <span className="text-xs text-fg-subtle">{problem}</span>}
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={pending || !!problem}>
              {pending ? "Saving…" : widget ? "Save" : "Create widget"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SecretDialog({ widget, onClose }: { widget: SupportWidgetWithSecret | null; onClose: () => void }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <Dialog open={!!widget} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Identity secret</DialogTitle>
          <DialogDescription>
            Shown once. Keep it on your server: it is what proves a user id to the widget, so anybody holding it can
            read any user&apos;s cases and submit requests as them.
          </DialogDescription>
        </DialogHeader>
        {widget && (
          <div className="space-y-3">
            <CopyBlock label="Identity secret" text={widget.identitySecret} />
            <CopyBlock label="1 · Sign the user id on your server" text={SIGN(widget.identitySecret)} />
            <CopyBlock label="2 · Pass it to the widget" text={EMBED(origin, widget)} />
            <div className="flex justify-end">
              <Button onClick={onClose}>I have saved it</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function WidgetCard({
  widget,
  appName,
  onEdit,
  onSecret,
}: {
  widget: SupportWidget;
  appName: string | null;
  onEdit: () => void;
  onSecret: (widget: SupportWidgetWithSecret) => void;
}) {
  const update = useUpdateSupportWidget();
  const rotate = useRotateSupportWidgetSecret();
  const remove = useDeleteSupportWidget();
  const [confirm, setConfirm] = useState<"rotate" | "delete" | null>(null);
  const fail = (fallback: string) => (err: unknown) => toast.error(isApiError(err) ? err.message : fallback);

  return (
    <Panel>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-foreground">{widget.name}</p>
          <Meta
            className="mt-1 block"
            parts={[
              appName ?? "any application",
              `${widget.suggestions.length} suggestion${widget.suggestions.length === 1 ? "" : "s"}`,
            ]}
          />
        </div>
        <StatusPill status={widget.enabled ? "ok" : "warn"} className="w-[64px] justify-center">
          {widget.enabled ? "enabled" : "disabled"}
        </StatusPill>
      </div>
      <div className="mt-3 space-y-3">
        <CopyBlock label="widgetId" text={widget.id} />
        {widget.suggestions.length > 0 && (
          <ul className="space-y-1">
            {widget.suggestions.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                <WorkflowIcon className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="truncate">{s.label}</span>
                <span className="text-fg-subtle tabular-nums">
                  {s.fields.length} field{s.fields.length === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {confirm ? (
          <Notice tone={confirm === "delete" ? "error" : "warn"}>
            <p>
              {confirm === "delete"
                ? "Pages embedding this widget lose the case list and its suggestions. Cases already opened are kept."
                : "Every page using the current secret stops showing cases and suggestions until its server signs with the new one."}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={rotate.isPending || remove.isPending}
                onClick={() => {
                  const done = () => setConfirm(null);
                  if (confirm === "delete") void remove.mutateAsync(widget.id).catch(fail("Delete failed")).finally(done);
                  else void rotate.mutateAsync(widget.id).then(onSecret).catch(fail("Rotation failed")).finally(done);
                }}
              >
                {confirm === "delete" ? "Delete widget" : "Rotate secret"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          </Notice>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={onEdit}>
              Edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={update.isPending}
              onClick={async () => {
                if (
                  !(await confirmAction({
                    title: widget.enabled ? `Disable widget ${widget.name}?` : `Enable widget ${widget.name}?`,
                    description: widget.enabled
                      ? "Pages embedding it stop showing the case list and its suggestions until it is enabled again."
                      : "Pages embedding it show the case list and its suggestions again.",
                    confirmLabel: widget.enabled ? "Disable" : "Enable",
                  }))
                )
                  return;
                void update
                  .mutateAsync({ id: widget.id, body: { enabled: !widget.enabled } })
                  .catch(fail("Update failed"));
              }}
            >
              {widget.enabled ? "Disable" : "Enable"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirm("rotate")}>
              Rotate secret
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-fg-subtle hover:text-error"
              onClick={() => setConfirm("delete")}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

export function WidgetsPanel() {
  const slug = useWorkspaceSlug();
  const widgetsQuery = useSupportWidgets();
  const apps = useApplications();
  // `editing === "new"` is the create dialog; keyed so each open starts from that widget's values
  const [editing, setEditing] = useState<SupportWidget | "new" | null>(null);
  const [secret, setSecret] = useState<SupportWidgetWithSecret | null>(null);

  const items = widgetsQuery.data?.items ?? [];
  const appName = (id: string | null) => (id ? ((apps.data?.items ?? []).find((a) => a.id === id)?.name ?? null) : null);

  return (
    <Frame
      crumbs={[slug, "support", "Widgets"]}
      right={
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <Plus className="size-4" />
          New widget
        </Button>
      }
    >
      <QueryState
        isLoading={widgetsQuery.isLoading}
        isError={widgetsQuery.isError}
        error={widgetsQuery.error}
        onRetry={() => widgetsQuery.refetch()}
      >
        {items.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {items.map((w) => (
              <WidgetCard
                key={w.id}
                widget={w}
                appName={appName(w.applicationId)}
                onEdit={() => setEditing(w)}
                onSecret={setSecret}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<WorkflowIcon />}
            title="My cases and one-click requests in the widget"
            description="A widget lets a signed-in user see the cases they submitted and pick a suggestion — a short form that opens a case and starts a workflow with what they typed. They can also copy an earlier request instead of filling it in again."
            action={
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus className="size-4" />
                New widget
              </Button>
            }
          />
        )}
      </QueryState>

      {editing && (
        <WidgetDialog
          key={editing === "new" ? "new" : editing.id}
          widget={editing === "new" ? null : editing}
          open
          onClose={() => setEditing(null)}
          onSecret={setSecret}
        />
      )}
      <SecretDialog widget={secret} onClose={() => setSecret(null)} />
    </Frame>
  );
}

"use client";

// PLAN_12 D6 §22/§24 — the three ways to start a dashboard.
//
// **Blank** is what shipped. **From a template** binds a template's ROLES to
// this dataset's semantic fields, so one Sales template works over anybody's
// schema. **From a sentence** asks the workspace model for a shape.
//
// The AI tab is the one worth reading carefully. The model never writes SQL: it
// answers with panels made of D0 query models, and the server re-resolves every
// field reference against what THIS caller may read before anything is
// returned — the `enforcePipelineInvariants` precedent, where the safety is the
// validator and not the prompt. Whatever did not survive is shown as a warning,
// because a reviewer needs to see what the model got wrong rather than be
// handed a quietly smaller dashboard.

import { useMemo, useState } from "react";
import { AlertTriangle, LayoutDashboard, Loader2, Sparkles, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/api/toast";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useSemanticFields, useGenerateDashboard } from "@/hooks/api/useAnalytics";
import {
  useCreateDashboard,
  useDashboardTemplates,
  useInstantiateTemplate,
} from "@/hooks/api/useDashboards";
import { isApiError } from "@/lib/api";
import type { CreateDashboardInput } from "@/lib/api/endpoints/dashboards";

export function NewDashboardDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const datasets = useDatasets();
  const templates = useDashboardTemplates();
  const createDash = useCreateDashboard();
  const instantiate = useInstantiateTemplate();
  const generate = useGenerateDashboard();

  const [name, setName] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState("");

  const fields = useSemanticFields(datasetId);
  const template = templates.data?.items.find((t) => t.key === templateKey) ?? null;

  const byKind = useMemo(() => {
    const items = fields.data?.items ?? [];
    return {
      dimension: items.filter((f) => f.kind === "dimension"),
      metric: items.filter((f) => f.kind === "metric"),
    };
  }, [fields.data]);

  const reset = () => {
    setName("");
    setDatasetId("");
    setTemplateKey("");
    setBindings({});
    setPrompt("");
    generate.reset();
  };

  const finish = (id: string, message: string) => {
    toast.success(message);
    onOpenChange(false);
    reset();
    onCreated(id);
  };

  const guard = async (run: () => Promise<void>, fallback: string) => {
    try {
      await run();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : fallback);
    }
  };

  const createBlank = () =>
    guard(async () => {
      const created = await createDash.mutateAsync({ name: name.trim() });
      finish(created.id, "Dashboard created");
    }, "Failed to create dashboard");

  const createFromTemplate = () =>
    guard(async () => {
      const created = await instantiate.mutateAsync({
        key: templateKey,
        datasetId,
        bindings,
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      finish(created.id, `Built from the ${template?.name} template`);
    }, "Could not build from that template");

  const createFromProposal = () =>
    guard(async () => {
      if (!generate.data) return;
      // The proposal is sent back through the ordinary create route, which runs
      // the same validator a hand-built dashboard passes. Nothing was stored
      // when the model answered.
      const created = await createDash.mutateAsync(
        generate.data.dashboard as unknown as CreateDashboardInput,
      );
      finish(created.id, "Dashboard created from the proposal");
    }, "Could not create the proposed dashboard");

  const missingRoles = (template?.roles ?? []).filter((r) => r.required && !bindings[r.key]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New dashboard</DialogTitle>
          <DialogDescription>Start blank, from a template, or from a sentence.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="blank" className="space-y-4">
          <TabsList>
            <TabsTrigger value="blank">Blank</TabsTrigger>
            <TabsTrigger value="template">From a template</TabsTrigger>
            <TabsTrigger value="ai">From a sentence</TabsTrigger>
          </TabsList>

          <TabsContent value="blank" className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-dash-name">Name</Label>
              <Input
                id="new-dash-name"
                placeholder="e.g. Production Overview"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && name.trim()) void createBlank();
                }}
              />
            </div>
            <DialogFooter>
              <Button onClick={createBlank} disabled={!name.trim() || createDash.isPending}>
                {createDash.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Create
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="template" className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Dataset</Label>
                <Select value={datasetId} onValueChange={(v) => setDatasetId(v ?? "")}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pick a dataset" />
                  </SelectTrigger>
                  <SelectContent>
                    {(datasets.data?.items ?? []).map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Template</Label>
                <Select
                  value={templateKey}
                  onValueChange={(v) => {
                    setTemplateKey(v ?? "");
                    setBindings({});
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pick a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {(templates.data?.items ?? []).map((t) => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {template && (
              <div className="space-y-3 rounded-md border border-border/60 p-3">
                <p className="text-sm text-muted-foreground">{template.description}</p>
                {!datasetId && (
                  <p className="text-xs text-muted-foreground">
                    Pick a dataset to say which of its fields play which part.
                  </p>
                )}
                {datasetId &&
                  template.roles.map((role) => (
                    <div key={role.key} className="grid gap-2 md:grid-cols-[200px_1fr] md:items-center">
                      <div>
                        <Label className="text-sm">
                          {role.label}
                          {!role.required && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              optional
                            </Badge>
                          )}
                        </Label>
                        <p className="text-xs text-muted-foreground">{role.description}</p>
                      </div>
                      <Select
                        value={bindings[role.key] ?? ""}
                        onValueChange={(v) =>
                          setBindings((b) => {
                            if (!v) {
                              const { [role.key]: _drop, ...rest } = b;
                              return rest;
                            }
                            return { ...b, [role.key]: v };
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={`Pick a ${role.kind}`} />
                        </SelectTrigger>
                        <SelectContent>
                          {byKind[role.kind].map((f) => (
                            <SelectItem key={f.key} value={f.key}>
                              {f.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
              </div>
            )}

            <DialogFooter>
              <Button
                onClick={createFromTemplate}
                disabled={!template || !datasetId || missingRoles.length > 0 || instantiate.isPending}
              >
                {instantiate.isPending ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <LayoutDashboard className="mr-1.5 h-4 w-4" />
                )}
                {missingRoles.length > 0
                  ? `Pick a field for ${missingRoles[0].label}`
                  : "Build it"}
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="ai" className="space-y-4">
            <div className="space-y-1.5">
              <Label>Dataset</Label>
              <Select value={datasetId} onValueChange={(v) => setDatasetId(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Pick a dataset" />
                </SelectTrigger>
                <SelectContent>
                  {(datasets.data?.items ?? []).map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>What should it show?</Label>
              <Textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="monthly revenue, order count, and the top 10 products"
              />
              <p className="text-xs text-muted-foreground">
                The model only sees the field names you can read on this dataset. It never writes SQL, and
                every field it names is re-checked against your own access before anything comes back.
              </p>
            </div>

            <Button
              variant="outline"
              onClick={() =>
                guard(async () => {
                  await generate.mutateAsync({ datasetId, prompt: prompt.trim() });
                }, "Could not generate a dashboard")
              }
              disabled={!datasetId || prompt.trim().length < 3 || generate.isPending}
            >
              {generate.isPending ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="mr-1.5 h-4 w-4" />
              )}
              Propose a dashboard
            </Button>

            {generate.data && (
              <div className="space-y-3 rounded-md border border-border/60 p-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <span className="text-sm font-medium">{generate.data.dashboard.name}</span>
                  {generate.data.model && (
                    <Badge variant="outline" className="text-[10px]">
                      {generate.data.model.name}
                    </Badge>
                  )}
                </div>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {generate.data.dashboard.panels.map((panel, i) => {
                    const p = panel as { title: string; inline?: { type?: string } };
                    return (
                      <li key={i} className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {p.inline?.type ?? "panel"}
                        </Badge>
                        {p.title}
                      </li>
                    );
                  })}
                </ul>
                {generate.data.warnings.length > 0 && (
                  <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/5 p-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-500">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Adjusted before you saw it
                    </div>
                    {generate.data.warnings.map((warning, i) => (
                      <p key={i} className="text-xs text-muted-foreground">
                        {warning}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <DialogFooter>
              <Button onClick={createFromProposal} disabled={!generate.data || createDash.isPending}>
                {createDash.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Create it
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

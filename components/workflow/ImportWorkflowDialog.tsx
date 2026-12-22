"use client";

// WORKFLOW_DAG W7 — migration wedge.
//
// Paste an Airflow DAG, a Prefect flow, or a definition in our own YAML. The
// import is a TEXT parse on the server, never an execution, so pasting someone
// else's DAG file cannot run their Python.
//
// The dialog always previews first. A best-effort translation has operators it
// could not map, and an import that quietly created a workflow would hide
// exactly the list the operator needs to read before trusting it.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useImportWorkflow } from "@/hooks/api/useWorkflows";
import type { ImportFormat, WorkflowImportResult } from "@/lib/api/endpoints/workflows";
import { Pill, StatusPill } from "@/components/ops";

const FORMATS: Array<{ value: ImportFormat; label: string; hint: string }> = [
  { value: "airflow", label: "Airflow DAG", hint: "Operators, dependencies, schedule and catchup are read from the file." },
  { value: "prefect", label: "Prefect flow", hint: "Tasks import as a chain — Prefect encodes order in Python control flow." },
  { value: "yaml", label: "Ibrahim YAML", hint: "A definition exported from the code tier." },
];

export function ImportWorkflowDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [format, setFormat] = useState<ImportFormat>("airflow");
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [result, setResult] = useState<WorkflowImportResult | null>(null);
  const runImport = useImportWorkflow();

  const preview = async () => {
    setResult(null);
    try {
      setResult(
        await runImport.mutateAsync({ format, source, name: name.trim() || undefined, create: false }),
      );
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not read that file");
    }
  };

  const create = async () => {
    try {
      const res = await runImport.mutateAsync({
        format,
        source,
        name: name.trim() || undefined,
        create: true,
      });
      toast.success("Imported — review it on the canvas, then enable it");
      onOpenChange(false);
      if (res.workflow) router.push(`/workflows/${res.workflow.id}/edit`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not import that file");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <Download className="size-4 text-fg-subtle" />
            Import a workflow
          </DialogTitle>
          <DialogDescription>
            The file is parsed, never executed. Anything that does not translate becomes a clearly
            named stub plus a warning — nothing is dropped silently.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Format</Label>
              <Select
                value={format}
                onValueChange={(v) => {
                  setFormat(((v as ImportFormat) ?? "airflow") as ImportFormat);
                  setResult(null);
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FORMATS.map((f) => (
                    <SelectItem key={f.value} value={f.value} className="text-xs">
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">
                {FORMATS.find((f) => f.value === format)?.hint}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">
                Name <span className="font-normal text-fg-subtle">(optional)</span>
              </Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Taken from the file when blank"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Paste the file</Label>
            <Textarea
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setResult(null);
              }}
              rows={12}
              className="font-mono text-[11px]"
              placeholder={
                format === "airflow"
                  ? 'with DAG(dag_id="nightly", schedule="@daily") as dag:\n    extract = PythonOperator(task_id="extract", ...)\n    extract >> load'
                  : format === "prefect"
                    ? "@task\ndef load():\n    ...\n\n@flow\ndef main():\n    load()"
                    : "name: Nightly load\ntrigger:\n  type: schedule\n  cron: 0 2 * * *\ntasks: []"
              }
            />
          </div>

          {result && (
            <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Pill className="px-2 py-0 text-[11px] tabular-nums">
                  {result.stats.tasks} task{result.stats.tasks === 1 ? "" : "s"}
                </Pill>
                <Pill className="px-2 py-0 text-[11px] tabular-nums">
                  {result.stats.edges} dependenc{result.stats.edges === 1 ? "y" : "ies"}
                </Pill>
                {result.stats.stubs > 0 && (
                  <StatusPill status="warn" className="tabular-nums">
                    {result.stats.stubs} stub{result.stats.stubs === 1 ? "" : "s"} to fill in
                  </StatusPill>
                )}
              </div>
              {result.warnings.length > 0 && (
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {result.warnings.map((w) => (
                    <p key={w} className="flex items-start gap-1.5 text-[11px] text-warn">
                      <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                      {w}
                    </p>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-fg-subtle">
                It will be created <span className="font-medium text-muted-foreground">paused</span> — a translation of someone
                else&apos;s DAG should not start firing on a schedule the moment it lands.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={preview}
            disabled={!source.trim() || runImport.isPending}
          >
            {runImport.isPending && <Loader2 className="mr-2 size-3.5 animate-spin" />}
            Preview
          </Button>
          <Button size="sm" onClick={create} disabled={!result || runImport.isPending}>
            Import as paused
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

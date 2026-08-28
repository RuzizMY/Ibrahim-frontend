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
import { Badge } from "@/components/ui/badge";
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
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="h-4 w-4" />
            Import a workflow
          </DialogTitle>
          <DialogDescription>
            The file is parsed, never executed. Anything that does not translate becomes a clearly
            named stub plus a warning — nothing is dropped silently.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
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
              <p className="text-[11px] text-muted-foreground">
                {FORMATS.find((f) => f.value === format)?.hint}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Name (optional)</Label>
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
            <div className="rounded-md border border-border/60 bg-muted/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-[10px]">
                  {result.stats.tasks} task{result.stats.tasks === 1 ? "" : "s"}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {result.stats.edges} dependenc{result.stats.edges === 1 ? "y" : "ies"}
                </Badge>
                {result.stats.stubs > 0 && (
                  <Badge variant="outline" className="border-amber-500 text-amber-500 text-[10px]">
                    {result.stats.stubs} stub{result.stats.stubs === 1 ? "" : "s"} to fill in
                  </Badge>
                )}
              </div>
              {result.warnings.length > 0 && (
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {result.warnings.map((w) => (
                    <p key={w} className="flex items-start gap-1.5 text-[11px] text-amber-500">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      {w}
                    </p>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                It will be created <span className="font-medium">paused</span> — a translation of someone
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
            {runImport.isPending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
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

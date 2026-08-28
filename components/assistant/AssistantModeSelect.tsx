"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AssistantMode } from "@/lib/api/endpoints/assistant";

/** PLAN_9 §5 modes — the mode scopes the prompt (and, from N3, the default tool set). */
export const ASSISTANT_MODES: { value: AssistantMode; label: string; hint: string }[] = [
  { value: "ops", label: "Operations", hint: "General investigation across systems" },
  { value: "logs", label: "Logs", hint: "Search, summarize and explain logs" },
  { value: "metrics", label: "Metrics", hint: "Time series, SLOs and anomalies" },
  { value: "traces", label: "Traces", hint: "Distributed traces and bottlenecks" },
  { value: "datasource", label: "Data sources", hint: "Configure, test and debug connectors" },
  { value: "model_registry", label: "Model registry", hint: "Model metadata, stages and risk" },
  { value: "incident", label: "Incident", hint: "Alert triage and response plan" },
  { value: "analysis", label: "Analysis", hint: "Cross-source correlation" },
  { value: "workflow_builder", label: "Workflow builder", hint: "Draft workflows and automations" },
  { value: "dashboard_builder", label: "Dashboard builder", hint: "Draft dashboards and panels" },
];

export const modeLabel = (mode: string): string =>
  ASSISTANT_MODES.find((m) => m.value === mode)?.label ?? mode;

export function AssistantModeSelect({
  value,
  onChange,
  disabled,
}: {
  value: AssistantMode;
  onChange: (mode: AssistantMode) => void;
  disabled?: boolean;
}) {
  return (
    // @base-ui Select hands back `string | null` — never pass the raw value through
    <Select value={value} onValueChange={(v) => onChange((v as AssistantMode) ?? "ops")} disabled={disabled}>
      <SelectTrigger className="h-8 text-xs w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ASSISTANT_MODES.map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

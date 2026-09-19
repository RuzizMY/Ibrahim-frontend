"use client";

// What a mock route ACCEPTS. Declaring inputs is what lets the canned response
// echo them ({{query.q}}, {{path.id}}, {{body.user.name}}, {{rawBody}}) and,
// with validation on, lets the route refuse a call that forgot one.

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/ops";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MOCK_REQUEST_BODY_TYPES,
  defaultRequestSpec,
  pathParamNames,
  routeRequest,
  type MockParam,
  type MockParamIn,
  type MockRequestBodyType,
  type MockRoute,
} from "@/lib/api-mock";
import { cn } from "@/lib/utils";
import { ArrowDownToLine, Plus, Trash2 } from "lucide-react";

const PARAM_IN: { value: MockParamIn; label: string }[] = [
  { value: "query", label: "Query" },
  { value: "path", label: "Path" },
  { value: "header", label: "Header" },
];

/** Bodies that carry named fields — the ones a required-field list applies to. */
const FIELD_BODIES: MockRequestBodyType[] = ["json", "form-data", "x-www-form-urlencoded"];
const TEXT_BODIES: MockRequestBodyType[] = ["json", "raw", "xml"];

export function RequestInputsCard({ route, patch }: { route: MockRoute; patch: (p: Partial<MockRoute>) => void }) {
  const spec = routeRequest(route);
  const set = (p: Partial<typeof spec>) => patch({ request: { ...spec, ...p } });

  const declaredPathParams = new Set(spec.params.filter((p) => p.in === "path").map((p) => p.name));
  const missingPathParams = pathParamNames(route.path).filter((n) => !declaredPathParams.has(n));

  const addParam = (partial: Partial<MockParam> = {}) =>
    set({ params: [...spec.params, { name: "", in: "query", required: false, example: "", ...partial }] });

  return (
    <Panel title="Request">
        <p className="-mt-1 text-[13px] text-muted-foreground">
          What callers may send. Echo any of it from the response body with{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{query.q}}"}</code>,{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{path.id}}"}</code>,{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{body.user.name}}"}</code> or{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{rawBody}}"}</code>.
        </p>
      <div className="mt-4 space-y-5">
        {/* ── Params ── */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-fg-subtle">Query, path and header parameters</span>
            {missingPathParams.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={() =>
                  set({
                    params: [
                      ...spec.params,
                      ...missingPathParams.map((name) => ({ name, in: "path" as const, required: true, example: "" })),
                    ],
                  })
                }
              >
                <ArrowDownToLine className="size-3" /> Add {missingPathParams.length} from path
              </Button>
            )}
          </div>

          {spec.params.length === 0 ? (
            <p className="text-xs text-fg-subtle">No declared parameters — the route accepts anything.</p>
          ) : (
            spec.params.map((p, i) => (
              <div key={i} className="flex items-center gap-2 group">
                <Input
                  value={p.name}
                  onChange={(e) => set({ params: spec.params.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)) })}
                  placeholder="name"
                  className="h-7 text-xs flex-1"
                  spellCheck={false}
                />
                <Select
                  value={p.in}
                  onValueChange={(v) =>
                    set({ params: spec.params.map((x, idx) => (idx === i ? { ...x, in: (v as MockParamIn) ?? "query" } : x)) })
                  }
                >
                  <SelectTrigger className="h-7 text-xs w-24"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PARAM_IN.map((o) => (
                      <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={p.example}
                  onChange={(e) => set({ params: spec.params.map((x, idx) => (idx === i ? { ...x, example: e.target.value } : x)) })}
                  placeholder="example value"
                  className="h-7 text-xs flex-1"
                  spellCheck={false}
                />
                <label className="flex shrink-0 cursor-pointer select-none items-center gap-1 text-[11px] text-fg-subtle">
                  <input
                    type="checkbox"
                    checked={p.required}
                    onChange={(e) => set({ params: spec.params.map((x, idx) => (idx === i ? { ...x, required: e.target.checked } : x)) })}
                    className="size-3.5 rounded accent-primary cursor-pointer"
                  />
                  required
                </label>
                <button
                  onClick={() => set({ params: spec.params.filter((_, idx) => idx !== i) })}
                  className="shrink-0 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))
          )}
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={() => addParam()}>
            <Plus className="size-3" /> Add parameter
          </Button>
        </div>

        {/* ── Body ── */}
        <div className="space-y-2">
          <span className="text-[11px] text-fg-subtle">Request body</span>
          <div className="flex gap-1.5 flex-wrap">
            {MOCK_REQUEST_BODY_TYPES.map((t) => (
              <button
                key={t.value}
                onClick={() => set({ bodyType: t.value })}
                className={cn(
                  "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                  spec.bodyType === t.value
                    ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {TEXT_BODIES.includes(spec.bodyType) && (
            <Textarea
              value={spec.example}
              onChange={(e) => set({ example: e.target.value })}
              className="min-h-[120px] font-mono text-xs leading-5"
              spellCheck={false}
              placeholder={
                spec.bodyType === "json" ? '{ "name": "neo" }' : spec.bodyType === "xml" ? "<user><name>neo</name></user>" : "raw payload"
              }
            />
          )}

          {FIELD_BODIES.includes(spec.bodyType) && (
            <div className="space-y-2">
              <span className="text-[11px] text-fg-subtle">
                {spec.bodyType === "json" ? "Fields the body must carry" : "Form fields"}
              </span>
              {spec.fields.map((f, i) => (
                <div key={i} className="flex items-center gap-2 group">
                  <Input
                    value={f.name}
                    onChange={(e) => set({ fields: spec.fields.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)) })}
                    placeholder="field"
                    className="h-7 text-xs flex-1"
                    spellCheck={false}
                  />
                  <Input
                    value={f.example}
                    onChange={(e) => set({ fields: spec.fields.map((x, idx) => (idx === i ? { ...x, example: e.target.value } : x)) })}
                    placeholder="example value"
                    className="h-7 text-xs flex-1"
                    spellCheck={false}
                  />
                  <label className="flex shrink-0 cursor-pointer select-none items-center gap-1 text-[11px] text-fg-subtle">
                    <input
                      type="checkbox"
                      checked={f.required}
                      onChange={(e) => set({ fields: spec.fields.map((x, idx) => (idx === i ? { ...x, required: e.target.checked } : x)) })}
                      className="size-3.5 rounded accent-primary cursor-pointer"
                    />
                    required
                  </label>
                  <button
                    onClick={() => set({ fields: spec.fields.filter((_, idx) => idx !== i) })}
                    className="shrink-0 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={() => set({ fields: [...spec.fields, { name: "", required: false, example: "" }] })}
              >
                <Plus className="size-3" /> Add field
              </Button>
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
          <input
            type="checkbox"
            checked={spec.validate}
            onChange={(e) => set({ validate: e.target.checked })}
            className="size-3.5 rounded accent-primary cursor-pointer"
          />
          <span className={spec.validate ? "text-foreground" : "text-muted-foreground"}>
            Refuse a request missing a required input (400) instead of answering
          </span>
        </label>

        {(spec.params.length > 0 || spec.bodyType !== "none" || spec.validate) && (
          <button
            onClick={() => patch({ request: defaultRequestSpec() })}
            className="text-[11px] text-fg-subtle transition-colors hover:text-error"
          >
            Clear declaration
          </button>
        )}
      </div>
    </Panel>
  );
}

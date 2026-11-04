"use client";

// Variables in the New Application wizard.
//
// One list, and one question per row: where is this value needed? A running
// application reads its environment; a build reads build secrets; some values
// (anything a bundler inlines, like NEXT_PUBLIC_*) are needed by both. Those are
// two stores on two screens after creation, and asking "which screen" of
// somebody who has not deployed yet was the confusing part — so here it is a
// choice beside the value, and the server files each one where it belongs.
//
// Nothing is sent until Create: the rows ride in the create request, so there is
// no half-configured application left behind by an abandoned wizard.

import { useState } from "react";
import { Eye, EyeOff, FileUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfigImportDialog, type ImportedVar } from "@/components/apps/ConfigImportDialog";
import type { AppVarScope, CreateAppVar } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export interface WizardVar extends CreateAppVar {
  /** the scope was picked by hand, so typing a key no longer moves it */
  scopeTouched?: boolean;
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Prefixes a bundler inlines at build time — the value must exist during the build too. */
const BUILD_INLINED = /^(NEXT_PUBLIC_|NUXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_|GATSBY_|EXPO_PUBLIC_)/;

const suggestedScope = (key: string, canBuild: boolean): AppVarScope =>
  canBuild && BUILD_INLINED.test(key) ? "both" : "runtime";

const SCOPES: { id: AppVarScope; label: string; title: string }[] = [
  { id: "runtime", label: "Runtime", title: "Given to the running application, in every environment" },
  { id: "build", label: "Build", title: "A build secret — available while the pipeline builds, not to the running app" },
  { id: "both", label: "Both", title: "Needed while building and while running, e.g. NEXT_PUBLIC_* values" },
];

/** "auto" keeps the per-key prefix rule; the rest apply one scope to every imported row. */
type ImportScope = "auto" | AppVarScope;

const IMPORT_SCOPES: { id: ImportScope; label: string; title: string }[] = [
  { id: "auto", label: "By name", title: "NEXT_PUBLIC_*, VITE_* and similar go to both; everything else to runtime" },
  ...SCOPES,
];

/** Rows worth sending: a key was typed. */
export const filledVars = (vars: WizardVar[]): CreateAppVar[] =>
  vars
    .filter((v) => v.key.trim().length > 0)
    .map((v) => ({ key: v.key.trim(), value: v.value, isSecret: v.isSecret, scope: v.scope }));

export const invalidVarKey = (vars: WizardVar[]): string | null =>
  vars.map((v) => v.key.trim()).find((k) => k.length > 0 && !KEY_RE.test(k)) ?? null;

export function variablesSummary(vars: WizardVar[]): string {
  const filled = filledVars(vars);
  if (filled.length === 0) return "Variables: none yet — add them now or later";
  const build = filled.filter((v) => v.scope !== "runtime").length;
  const runtime = filled.filter((v) => v.scope !== "build").length;
  return `Variables: ${filled.length} — ${runtime} for the running app, ${build} for the build`;
}

export function NewAppVariables({
  value,
  onChange,
  canBuild,
}: {
  value: WizardVar[];
  onChange: (next: WizardVar[]) => void;
  /** false when no repository is connected: there is no build to give a secret to */
  canBuild: boolean;
}) {
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const [importing, setImporting] = useState(false);
  const [importScope, setImportScope] = useState<ImportScope>("auto");

  const update = (index: number, patch: Partial<WizardVar>) =>
    onChange(value.map((v, i) => (i === index ? { ...v, ...patch } : v)));

  const applyImport = (imported: ImportedVar[]) => {
    const next = [...value];
    for (const v of imported) {
      const at = next.findIndex((d) => d.key.trim() === v.key);
      const row: WizardVar =
        importScope === "auto" || !canBuild
          ? { ...v, scope: suggestedScope(v.key, canBuild) }
          : // picked for the whole file, so it counts as chosen by hand
            { ...v, scope: importScope, scopeTouched: true };
      if (at >= 0) next[at] = row;
      else next.push(row);
    }
    onChange(next);
    setImporting(false);
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Runtime values go to the running application in every environment created here. Build values become
        build secrets for the pipeline. You can change either later under Settings.
        {!canBuild && " No repository is connected, so there is no build — everything here is runtime."}
      </p>

      <div className="space-y-2">
        {value.map((row, index) => {
          const shown = reveal[index] ?? false;
          const key = row.key.trim();
          // a build secret is always vaulted, so "plain" would be a promise we do not keep
          const forcedSecret = row.scope === "build";
          const secret = forcedSecret || row.isSecret;
          return (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <Input
                value={row.key}
                placeholder="DATABASE_URL"
                className={cn("w-full font-mono text-xs sm:w-52", key && !KEY_RE.test(key) && "border-error")}
                onChange={(e) =>
                  update(index, {
                    key: e.target.value,
                    ...(row.scopeTouched ? {} : { scope: suggestedScope(e.target.value.trim(), canBuild) }),
                  })
                }
              />
              <Input
                value={row.value}
                type={secret && !shown ? "password" : "text"}
                placeholder="value"
                className="min-w-40 flex-1 font-mono text-xs"
                onChange={(e) => update(index, { value: e.target.value })}
              />
              <div className="flex overflow-hidden rounded-md border border-border">
                {SCOPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={s.title}
                    disabled={!canBuild && s.id !== "runtime"}
                    onClick={() => update(index, { scope: s.id, scopeTouched: true })}
                    className={cn(
                      "px-2 py-1 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                      row.scope === s.id
                        ? "bg-elev-3 text-foreground"
                        : "text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <Button
                variant={secret ? "outline" : "ghost"}
                size="xs"
                disabled={forcedSecret}
                className={cn("w-14", secret && "border-transparent bg-warn/12 text-warn hover:bg-warn/20 hover:text-warn")}
                onClick={() => update(index, { isSecret: !row.isSecret })}
                title={
                  forcedSecret
                    ? "A build secret is always stored in the vault"
                    : secret
                      ? "Stored in the vault"
                      : "Stored in plain text"
                }
              >
                {secret ? "secret" : "plain"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={!secret}
                onClick={() => setReveal((prev) => ({ ...prev, [index]: !shown }))}
                title={shown ? "Hide what you typed" : "Show what you typed"}
              >
                {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-fg-subtle hover:text-error"
                onClick={() => {
                  onChange(value.filter((_, i) => i !== index));
                  setReveal({});
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...value, { key: "", value: "", isSecret: false, scope: "runtime" }])}
        >
          <Plus className="h-3.5 w-3.5" />
          Add variable
        </Button>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <FileUp className="h-3.5 w-3.5" />
          Import file
        </Button>
      </div>

      {/* parsed in the browser; the rows land in this list, not on the server */}
      <ConfigImportDialog
        open={importing}
        onOpenChange={setImporting}
        onImport={applyImport}
        existingKeys={value.map((v) => v.key.trim()).filter(Boolean)}
        destination="the new application"
        extra={
          canBuild && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Use these for</span>
              <div className="flex overflow-hidden rounded-md border border-border">
                {IMPORT_SCOPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={s.title}
                    onClick={() => setImportScope(s.id)}
                    className={cn(
                      "px-2 py-1 text-[11px] transition-colors",
                      importScope === s.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <span className="text-fg-subtle">
                {importScope === "build"
                  ? "Build secrets only — the running app will not see them."
                  : importScope === "both"
                    ? "Given to the build and to the running app."
                    : importScope === "runtime"
                      ? "The running app only."
                      : "Each row can still be changed after import."}
              </span>
            </div>
          )
        }
      />
    </div>
  );
}

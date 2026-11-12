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
import type { CreateAppVar, EnvExample } from "@/lib/api/endpoints/applications";
import {
  ImportScopePicker,
  VarScopeToggle,
  importedScope,
  suggestedScope,
  type ImportScope,
} from "@/components/apps/var-scope";
import { cn } from "@/lib/utils";

export interface WizardVar extends CreateAppVar {
  /** the scope was picked by hand, so typing a key no longer moves it */
  scopeTouched?: boolean;
  /** listed from the repository's example file — left empty, it is not created */
  fromExample?: boolean;
}

/** An example row nobody filled in: a name the repo mentions, not a value somebody chose. */
const unfilledExample = (v: WizardVar) => v.fromExample && v.value === "";

/**
 * Lay a detection's example keys over the wizard's rows. Rows somebody typed or
 * filled in are kept as they are; example rows still empty from an EARLIER
 * detect (another root directory) are dropped, since they named another folder.
 */
export function mergeExampleVars(vars: WizardVar[], example: EnvExample | null | undefined, canBuild: boolean): WizardVar[] {
  const kept = vars.filter((v) => !unfilledExample(v));
  if (!example) return kept;
  const have = new Set(kept.map((v) => v.key.trim()));
  const added: WizardVar[] = example.keys
    .filter((k) => !have.has(k.key))
    .map((k) => ({
      key: k.key,
      value: "",
      isSecret: k.secret,
      scope: suggestedScope(k.key, canBuild),
      fromExample: true,
    }));
  return [...kept, ...added];
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Rows worth sending: a key was typed. */
export const filledVars = (vars: WizardVar[]): CreateAppVar[] =>
  vars
    .filter((v) => v.key.trim().length > 0 && !unfilledExample(v))
    .map((v) => ({ key: v.key.trim(), value: v.value, isSecret: v.isSecret, scope: v.scope }));

export const invalidVarKey = (vars: WizardVar[]): string | null =>
  vars.map((v) => v.key.trim()).find((k) => k.length > 0 && !KEY_RE.test(k)) ?? null;

export function variablesSummary(vars: WizardVar[]): string {
  const filled = filledVars(vars);
  const waiting = vars.filter(unfilledExample).length;
  const ask = waiting > 0 ? ` · ${waiting} from the example file still need a value` : "";
  if (filled.length === 0)
    return waiting > 0 ? `Variables: ${waiting} listed by the example file need a value` : "Variables: none yet — add them now or later";
  const build = filled.filter((v) => v.scope !== "runtime").length;
  const runtime = filled.filter((v) => v.scope !== "build").length;
  return `Variables: ${filled.length} — ${runtime} for the running app, ${build} for the build${ask}`;
}

export function NewAppVariables({
  value,
  onChange,
  canBuild,
  example,
}: {
  value: WizardVar[];
  onChange: (next: WizardVar[]) => void;
  /** what detection read from the repository's example file, for the note above the rows */
  example?: EnvExample | null;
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
      const row: WizardVar = {
        ...v,
        scope: importedScope(importScope, v.key, canBuild),
        // picked for the whole file, so it counts as chosen by hand
        scopeTouched: importScope !== "auto" && canBuild,
      };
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
        build secrets for the pipeline. You can change either later under Settings → Variables & environments.
        {!canBuild && " No repository is connected, so there is no build — everything here is runtime."}
      </p>
      {example && value.some((v) => v.fromExample) && (
        <p className="rounded-md bg-info/10 px-2.5 py-2 text-xs text-info">
          Listed from <span className="font-mono">{example.file}</span> in the repository — names only, its values are
          never read. Fill in what this app needs; a row left empty is not created.
          {example.truncated && " The file lists more than 200 names, so only the first 200 are shown."}
        </p>
      )}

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
                placeholder={row.fromExample ? "value — leave empty to skip" : "value"}
                className="min-w-40 flex-1 font-mono text-xs"
                onChange={(e) => update(index, { value: e.target.value })}
              />
              <VarScopeToggle
                value={row.scope}
                canBuild={canBuild}
                onChange={(scope) => update(index, { scope, scopeTouched: true })}
              />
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
        extra={canBuild && <ImportScopePicker value={importScope} onChange={setImportScope} />}
      />
    </div>
  );
}

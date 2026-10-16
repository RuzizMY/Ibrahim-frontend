"use client";

// PLAN_13 S1 — WHERE it runs × HOW it runs, asked once, in one place.
//
// `deploy_targets` has always answered which machine. Nothing answered what runs
// on it, so every hint in the product said "container" while the ssh and agent
// drivers were executing arbitrary shell and the deploy runner was exporting
// `$IBRAHIM_ARTIFACT_URL` to nobody. A bare deploy — pm2, systemd, a venv — was
// shipped and unreachable because no screen asked the second question.
//
// It stays as quiet as it honestly can be. The workspace default answers WHERE,
// `container` answers HOW, and a beginner sees two sentences and no controls. The
// operator opens the same component and gets the whole surface, including their
// own script.

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DeployTargetPicker } from "@/components/apps/DeployTargetPicker";
import { useRuntimeCatalog } from "@/hooks/api/useApplications";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import { api } from "@/lib/api";
import type { AppConfig, AppDetected, AppRuntime, ScriptRecipe } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export interface RunPlacementValue {
  targetId: string | null;
  config: AppConfig;
}

/**
 * The half of the config this component does not edit but the generated script
 * is written FROM. Without it the preview is a script for `npm start` on 3000
 * whatever the application is.
 */
export type RunPlacementApp = Pick<AppConfig, "startCommand" | "installCommand" | "port" | "pythonVersion"> & {
  /** a Next standalone build changes what the script starts and installs */
  detected?: Pick<AppDetected, "framework" | "nextStandalone">;
};

export function RunPlacement({
  slug,
  app,
  value,
  onChange,
  disabled,
  allowNone = false,
  autoSelectDefault = false,
  className,
}: {
  /** used only to generate a preview script; a wizard passes its draft slug */
  slug: string;
  /** how the application starts, as currently entered — read, never changed here */
  app?: RunPlacementApp;
  value: RunPlacementValue;
  onChange: (next: RunPlacementValue) => void;
  disabled?: boolean;
  allowNone?: boolean;
  autoSelectDefault?: boolean;
  className?: string;
}) {
  const catalog = useRuntimeCatalog();
  const targets = useDeployTargets({ limit: 100 });
  const target = (targets.data?.items ?? []).find((t) => t.id === value.targetId) ?? null;
  const runtime: AppRuntime = value.config.runtime ?? "container";

  const setConfig = (patch: Partial<AppConfig>) => onChange({ ...value, config: { ...value.config, ...patch } });

  /**
   * What THIS target can honour. A target that is not picked yet constrains
   * nothing — offering every runtime and refusing one later is worse than
   * offering the ones that can work.
   */
  const allowed: AppRuntime[] = useMemo(() => {
    if (!target || !catalog.data) return catalog.data?.runtimes.map((r) => r.id) ?? ["container"];
    return catalog.data.byTarget[target.type] ?? ["container"];
  }, [target, catalog.data]);

  // A target change can strip the runtime out from under the app. Correcting it
  // here rather than letting the server refuse the save keeps the two controls
  // honest about each other; the alternative is a form that looks valid and 400s.
  useEffect(() => {
    if (!target || !catalog.data) return;
    if (allowed.includes(runtime)) return;
    onChange({ ...value, config: { ...value.config, runtime: allowed[0] ?? "container" } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id, allowed.join(","), runtime]);

  return (
    <div className={cn("space-y-5", className)}>
      <Field label="Where it runs" hint="The machine or account we deploy onto. Once per workspace, not once per app.">
        <DeployTargetPicker
          value={value.targetId}
          onChange={(targetId) => onChange({ ...value, targetId })}
          disabled={disabled}
          allowNone={allowNone}
          autoSelectDefault={autoSelectDefault}
        />
      </Field>

      <Field label="How it runs" hint="What actually starts on that machine.">
        {catalog.isLoading ? (
          <div className="flex items-center gap-2 text-xs text-fg-subtle">
            <Loader2 className="size-3.5 animate-spin" />
            Loading runtimes…
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {(catalog.data?.runtimes ?? []).map((r) => {
              const ok = allowed.includes(r.id);
              const active = runtime === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  disabled={disabled || !ok}
                  onClick={() => setConfig({ runtime: r.id })}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors duration-200",
                    active
                      ? "border-primary/60 bg-elev-3"
                      : "border-border bg-elev-2 hover:border-border-strong hover:bg-elev-3",
                    !ok && "cursor-not-allowed opacity-40 hover:border-border hover:bg-elev-2",
                  )}
                >
                  <p className="text-[13px] font-medium text-foreground">{r.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{r.summary}</p>
                  {!ok && target && (
                    // said out loud rather than hidden: "why can't I pick that"
                    // is the question a disabled control always raises
                    <p className="mt-1.5 text-[11px] text-warn">A {target.type} target cannot run this.</p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Field>

      {runtime === "script" && (
        <ScriptRuntimeFields slug={slug} app={app} value={value} onChange={onChange} disabled={disabled} />
      )}

      {runtime === "static" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Build output folder" hint="What the build writes, relative to the project root.">
            <Input
              className="h-8 max-w-sm text-[13px]"
              disabled={disabled}
              placeholder="dist"
              value={value.config.outputDir ?? ""}
              onChange={(e) => setConfig({ outputDir: e.target.value || null })}
            />
          </Field>
          <Field label="Web root on the host" hint="A folder the web server on that machine already serves.">
            <Input
              className="h-8 max-w-sm text-[13px]"
              disabled={disabled}
              placeholder={`/var/www/${slug}`}
              value={value.config.webRoot ?? ""}
              onChange={(e) => setConfig({ webRoot: e.target.value || null })}
            />
          </Field>
        </div>
      )}
    </div>
  );
}

/**
 * The recipe, the install directory, and the script itself.
 *
 * The script is EDITABLE and the generated one is only a starting point: the
 * whole reason this runtime exists is that the operator knows something about
 * their host that we do not.
 *
 * What is shown and what is stored are two things. Until somebody types in the
 * box, `deployScript` stays absent and the box shows a PREVIEW of what the
 * server will write from the final config — so a start command changed after
 * this panel was opened cannot leave a stale script behind, and a recipe nobody
 * picked stays the server's to choose (a JVM start command gets the Java one).
 * Typing makes the script theirs; "Reset" hands it back.
 */
function ScriptRuntimeFields({
  slug,
  app,
  value,
  onChange,
  disabled,
}: {
  slug: string;
  app?: RunPlacementApp;
  value: RunPlacementValue;
  onChange: (next: RunPlacementValue) => void;
  disabled?: boolean;
}) {
  const catalog = useRuntimeCatalog();
  const [preview, setPreview] = useState<{ script: string; recipe: ScriptRecipe | null } | null>(null);
  const [generating, setGenerating] = useState(false);
  const setConfig = (patch: Partial<AppConfig>) => onChange({ ...value, config: { ...value.config, ...patch } });

  const chosen = value.config.scriptRecipe;
  const recipe: ScriptRecipe = chosen ?? preview?.recipe ?? "pm2";
  const edited = typeof value.config.deployScript === "string";
  const { installDir } = value.config;
  const { startCommand, installCommand, port, pythonVersion } = app ?? {};
  const framework = app?.detected?.framework ?? null;
  const nextStandalone = app?.detected?.nextStandalone ?? false;

  // only the newest answer counts — a slow reply to an older keystroke must not
  // overwrite the preview for what is on screen now
  const latest = useRef(0);
  useEffect(() => {
    if (chosen === "custom") return;
    const ticket = ++latest.current;
    const timer = setTimeout(() => {
      setGenerating(true);
      api.applications
        .runtimeScript({
          slug,
          config: {
            startCommand,
            installCommand,
            port,
            pythonVersion,
            installDir,
            runtime: "script",
            scriptRecipe: chosen,
          },
          detected: { framework, nextStandalone },
        })
        .then((res) => {
          if (ticket === latest.current) setPreview({ script: res.script, recipe: res.recipe ?? chosen ?? null });
        })
        // a preview that could not be fetched must not clear what is there
        .catch(() => {})
        .finally(() => {
          if (ticket === latest.current) setGenerating(false);
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [slug, chosen, startCommand, installCommand, port, pythonVersion, installDir, framework, nextStandalone]);

  const pick = (next: ScriptRecipe) => {
    // `custom` generates nothing on purpose — a script somebody did not ask for
    // is a script they have to read before they can delete it
    if (next === "custom") return setConfig({ scriptRecipe: next, deployScript: value.config.deployScript ?? "" });
    // another recipe is another script: an edit made to the previous one does
    // not carry over, and neither does the empty box `custom` leaves behind
    setConfig({ scriptRecipe: next, deployScript: undefined });
  };

  return (
    <div className="space-y-4 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="How the process is supervised">
          <Select
            value={recipe}
            disabled={disabled}
            onValueChange={(v) => pick((v ?? "pm2") as ScriptRecipe)}
          >
            <SelectTrigger className="h-8 w-full max-w-sm text-[13px]">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {(catalog.data?.recipes ?? []).map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-[11px] text-fg-subtle">
            {catalog.data?.recipes.find((r) => r.id === recipe)?.summary}
          </p>
        </Field>
        <Field label="Where releases land" hint="One folder per app, one subfolder per version.">
          <Input
            className="h-8 max-w-sm text-[13px]"
            disabled={disabled}
            placeholder={`/opt/ibrahim/${slug}`}
            value={value.config.installDir ?? ""}
            onChange={(e) => setConfig({ installDir: e.target.value || null })}
          />
        </Field>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label className="text-[13px] font-medium text-foreground">Deploy script</label>
          {recipe !== "custom" && edited && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled || generating}
              onClick={() => setConfig({ deployScript: undefined })}
            >
              {generating ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              Reset to generated
            </Button>
          )}
        </div>
        <Textarea
          rows={12}
          spellCheck={false}
          disabled={disabled}
          className="font-mono text-xs"
          placeholder={"# runs on the host after every successful build\ncurl -fsSL \"$IBRAHIM_ARTIFACT_URL\" -o release.tar"}
          value={value.config.deployScript ?? (recipe === "custom" ? "" : (preview?.script ?? ""))}
          onChange={(e) => setConfig({ deployScript: e.target.value })}
        />
        {recipe !== "custom" && (
          <p className="mt-1.5 text-[11px] text-fg-subtle">
            {edited
              ? "This is your script now. It is used as written and no longer follows the start command or port."
              : "Written for you from the start command and port, and kept in step with them. Edit it to make it yours."}
          </p>
        )}
        <p className="mt-1.5 text-[11px] text-fg-subtle">
          Runs on the target after each successful build. The build&apos;s files arrive as{" "}
          <span>$IBRAHIM_ARTIFACT_URL</span>, alongside{" "}
          <span>$IBRAHIM_VERSION</span>, <span>$IBRAHIM_APP_ID</span> and
          your environment variables.
        </p>
        {recipe === "custom" && !value.config.deployScript?.trim() && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-warn">
            <TriangleAlert className="size-3.5" />
            A deploy needs a script here, or it will fail with nothing to run.
          </p>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="text-[13px] font-medium text-foreground">{label}</label>
      {hint && <p className="mb-1.5 text-[11px] text-fg-subtle">{hint}</p>}
      <div className={hint ? "" : "mt-1.5"}>{children}</div>
    </div>
  );
}

"use client";

// Release readiness setup — "Set up" on the overview's Load test row.
//
// Prefilled from what the platform already knows: the environment's verified web
// address (so the target is approved without asking anyone), the pages real users
// opened most (RUM, last 7 days), and gentle load. A non-technical reader picks where
// and how hard in words and presses "Create and run"; a technical one opens
// "Fine-tune" for the numbers. The test is created and run through the shipped
// /performance routes — caps, target approval and the production confirmation all
// apply there — and `watch.appId` ties it to this app so the overview row fills in.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Loader2, Play, Plus, X } from "lucide-react";
import { confirmAction, Notice, StatusPill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLoadTestGate, useLoadTestSetup } from "@/hooks/api/useApplications";
import { useCreateLoadTest, useRunLoadTest } from "@/hooks/api/useLoadTests";
import { isApiError } from "@/lib/api/errors";
import type { LoadTestSetup } from "@/lib/api/endpoints/applications";
import type { LoadTestDefinition, LoadTestStep } from "@/lib/api/endpoints/loadtests";
import { relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

const PRESETS = [
  { id: "gentle", label: "An ordinary day", hint: "10 people at once for about 2 minutes. Safe to run any time.", users: 10, ramp: 30, hold: 90 },
  { id: "busy", label: "A busy day", hint: "50 people at once for about 5 minutes.", users: 50, ramp: 60, hold: 240 },
  { id: "peak", label: "A launch or a sale", hint: "200 people at once for about 10 minutes. Expect it to find limits.", users: 200, ramp: 120, hold: 480 },
] as const
type PresetId = (typeof PRESETS)[number]["id"];

export function LoadTestSetupSheet({ appId, open, onOpenChange }: { appId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {open && <Body appId={appId} onClose={() => onOpenChange(false)} />}
      </SheetContent>
    </Sheet>
  );
}

function Body({ appId, onClose }: { appId: string; onClose: () => void }) {
  const setup = useLoadTestSetup(appId, true);
  return (
    <>
      <SheetHeader>
        <SheetTitle>Check how the app holds up under load</SheetTitle>
        <SheetDescription>
          Ibrahim sends many visitors at once to your app and reports whether pages stayed fast and error-free — before your real users find out.
        </SheetDescription>
      </SheetHeader>
      {setup.isLoading ? (
        <p className="flex items-center gap-2 px-4 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Reading what we know about this app…
        </p>
      ) : setup.isError || !setup.data ? (
        <div className="px-4">
          <Notice tone="error">{isApiError(setup.error) ? setup.error.message : "Could not prepare a load test."}</Notice>
        </div>
      ) : (
        <Wizard appId={appId} setup={setup.data} onClose={onClose} />
      )}
    </>
  );
}

function Wizard({ appId, setup, onClose }: { appId: string; setup: LoadTestSetup; onClose: () => void }) {
  const router = useRouter();
  const create = useCreateLoadTest();
  const run = useRunLoadTest();
  const gate = useLoadTestGate(appId);

  const [mode, setMode] = useState<"existing" | "new">(setup.existing.length ? "existing" : "new");
  const [envId, setEnvId] = useState<string | null>(setup.suggestedEnvironmentId);
  const [picked, setPicked] = useState<string[]>(setup.paths.slice(0, 4).map((p) => p.path));
  const [extra, setExtra] = useState("");
  const [preset, setPreset] = useState<PresetId>("gentle");
  const [tune, setTune] = useState(false);
  const [p95, setP95] = useState(setup.defaults.p95Ms);
  const [errPct, setErrPct] = useState(setup.defaults.errorRatePct);
  const [name, setName] = useState(setup.suggestedName);
  const [gateOn, setGateOn] = useState(true);
  const [confirm, setConfirm] = useState("");

  const env = setup.environments.find((e) => e.id === envId) ?? null;
  const isProd = env?.slot === "production";
  const p = PRESETS.find((x) => x.id === preset)!;
  const paths = useMemo(() => [...new Set(picked)], [picked]);
  const busy = create.isPending || run.isPending || gate.isPending;
  const prodConfirmed = !isProd || confirm.trim() === env?.name;

  const addPath = () => {
    const v = extra.trim();
    if (!v) return;
    const path = v.startsWith("/") ? v : `/${v}`;
    setPicked((x) => [...x, path]);
    setExtra("");
  };

  const definition = (): LoadTestDefinition | null => {
    if (!env?.url) return null;
    const steps: LoadTestStep[] = paths.map((path, i) => ({
      id: `page-${i + 1}`,
      name: (setup.paths.find((x) => x.path === path)?.label ?? path).slice(0, 80),
      method: "GET",
      url: path,
      headers: [],
      query: [],
      body: { mode: "none", content: "", form: [] },
      expectStatus: null,
      // a person reads a page before opening the next
      thinkSeconds: 1,
      auth: "inherit",
      extract: [],
      assertions: [],
    }));
    return {
      environment: env.testEnvironment,
      target: { baseUrl: env.url, extraHosts: [] },
      steps,
      load: {
        startVus: 0,
        stages: [
          { seconds: p.ramp, target: p.users },
          { seconds: p.hold, target: p.users },
          { seconds: 15, target: 0 },
        ],
      },
      thresholds: [
        { metric: "p95", op: "<", value: p95 },
        { metric: "error_rate", op: "<", value: errPct },
      ],
      variables: [],
      auth: { type: "none" },
      data: null,
      watch: { service: "", appId, nodeId: null, serviceId: null },
      browser: { vus: 1, steps: [] },
    };
  };

  // `production` is the TEST's own environment, never the form's selection: an
  // existing staging test must not inherit a production pick in the create form.
  // Only callers that already had the environment name typed back pass true.
  const startRun = (testId: string, environmentName: string, production: boolean) =>
    run.mutate(
      { id: testId, body: production ? { confirmProduction: true } : {} },
      {
        onSuccess: (r) => {
          toast.success(`Load test started on ${environmentName}`);
          onClose();
          // the run page streams progress; the overview row fills in when it finishes
          router.push(`/performance/runs/${r.id}`);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not start the run"),
      },
    );

  // the same question the create path asks: production needs its name typed back
  const runExisting = async (t: { id: string; name: string; environment: string | null }) => {
    const envName = t.environment ?? "its environment";
    const production = t.environment === "production";
    const ok = await confirmAction(
      production
        ? {
            title: `Run ${t.name} against production?`,
            description: "This sends extra traffic to the site your real users are on, starting now.",
            confirmLabel: "Run against production",
            tone: "danger",
            typed: "production",
          }
        : {
            title: `Run ${t.name} against ${envName}?`,
            description: `Starts the load test now and sends its load at ${envName}.`,
            confirmLabel: "Run now",
          },
    );
    if (!ok) return;
    startRun(t.id, envName, production);
  };

  const onCreate = (andRun: boolean) => {
    const def = definition();
    if (!def || !env) return;
    create.mutate(
      { name: name.trim() || setup.suggestedName, mode: "builder", definition: def },
      {
        onSuccess: (test) => {
          const finish = () => (andRun ? startRun(test.id, env.name, isProd) : (toast.success("Load test created"), onClose()));
          if (gateOn && env.canGate) {
            gate.mutate(
              { testId: test.id, environmentId: env.id, hash: setup.pipelineHash },
              {
                onSuccess: (g) => {
                  if (g.status === "updated") toast.success(`It will also run after every deploy to ${env.name}`);
                  finish();
                },
                onError: (err) => {
                  toast.error(
                    `The test was created, but it could not be added to the pipeline: ${isApiError(err) ? err.message : "unknown error"}`,
                  );
                  finish();
                },
              },
            );
          } else finish();
        },
        onError: (err) =>
          toast.error(
            isApiError(err) && err.code === "test_name_taken"
              ? "A test with that name already exists — change the name under Fine-tune."
              : isApiError(err)
                ? err.message
                : "Could not create the test",
          ),
      },
    );
  };

  const withUrl = setup.environments.filter((e) => e.url);

  return (
    <>
      <div className="space-y-5 px-4">
        {setup.existing.length > 0 && (
          <div className="flex gap-1 rounded-md border border-border p-0.5 text-xs">
            {(["existing", "new"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn("flex-1 rounded px-2 py-1", mode === m ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {m === "existing" ? `Run an existing test (${setup.existing.length})` : "Create a new one"}
              </button>
            ))}
          </div>
        )}

        {mode === "existing" ? (
          <ul className="space-y-2">
            {setup.existing.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-xs">
                <div className="min-w-0">
                  <Link href={`/performance/tests/${t.id}`} className="font-medium text-foreground hover:underline">
                    {t.name}
                  </Link>
                  <div className="text-muted-foreground">
                    {t.environment ?? "—"} · {t.lastRunAt ? `last run ${relativeTime(t.lastRunAt)}` : "never run"}
                  </div>
                </div>
                <Button size="xs" variant="outline" disabled={run.isPending} onClick={() => void runExisting(t)}>
                  <Play className="size-3" /> Run now
                </Button>
              </li>
            ))}
          </ul>
        ) : withUrl.length === 0 ? (
          <Notice tone="warn">
            None of this app&apos;s environments has a web address yet, so there is nothing to send visitors to. Add a domain on{" "}
            <Link href={`/apps/${appId}/domains`} className="underline">
              Domains
            </Link>{" "}
            first.
          </Notice>
        ) : (
          <>
            <Section title="Where should we test?">
              {setup.environments.map((e) => (
                <Choice
                  key={e.id}
                  checked={envId === e.id}
                  disabled={!e.url}
                  onSelect={() => setEnvId(e.id)}
                  label={
                    <>
                      {e.name}
                      {e.slot === "production" && (
                        <StatusPill status="warn" className="ml-2">
                          real users
                        </StatusPill>
                      )}
                    </>
                  }
                  hint={e.url ?? "No web address yet"}
                />
              ))}
              {isProd && (
                <Notice tone="warn">
                  This sends extra traffic to the site your real users are on. Type <strong>{env?.name}</strong> to confirm.
                  <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-2 h-8" placeholder={env?.name} />
                </Notice>
              )}
            </Section>

            <Section
              title="Which pages?"
              hint={setup.rumUsed && setup.paths.some((x) => x.source === "rum") ? "Picked from the pages your real users open most." : undefined}
            >
              {[...new Set([...setup.paths.map((x) => x.path), ...picked])].map((path) => {
                const known = setup.paths.find((x) => x.path === path);
                const on = picked.includes(path);
                return (
                  <label key={path} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1 text-xs hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setPicked((x) => (on ? x.filter((y) => y !== path) : [...x, path]))}
                    />
                    <span className="font-mono text-[11px] text-foreground">{path}</span>
                    {known?.label && known.label !== path && <span className="text-muted-foreground">{known.label}</span>}
                    {known?.views != null && (
                      <span className="ml-auto tabular-nums text-muted-foreground">{known.views.toLocaleString()} views</span>
                    )}
                    {!known && (
                      <button type="button" className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setPicked((x) => x.filter((y) => y !== path))}>
                        <X className="size-3" />
                      </button>
                    )}
                  </label>
                );
              })}
              <div className="flex gap-2 pt-1">
                <Input
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addPath())}
                  placeholder="/another/page"
                  className="h-8 font-mono text-xs"
                />
                <Button size="sm" variant="outline" className="h-8" onClick={addPath}>
                  <Plus className="size-3.5" /> Add
                </Button>
              </div>
            </Section>

            <Section title="How busy should it get?">
              {PRESETS.map((x) => (
                <Choice key={x.id} checked={preset === x.id} onSelect={() => setPreset(x.id)} label={x.label} hint={x.hint} />
              ))}
            </Section>

            <p className="text-[13px] leading-relaxed text-foreground">
              It passes if 95% of pages answer in under <strong>{p95.toLocaleString()} ms</strong> and fewer than <strong>{errPct}%</strong> of
              requests fail.
            </p>

            {env?.canGate && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2 text-xs">
                <input type="checkbox" className="mt-0.5" checked={gateOn} onChange={(e) => setGateOn(e.target.checked)} />
                <span>
                  <span className="block font-medium text-foreground">Run it after every deploy to {env.name}</span>
                  <span className="block text-muted-foreground">
                    Adds a step to the pipeline right after that deploy. If the test fails, the release stops there.
                  </span>
                </span>
              </label>
            )}

            <div>
              <button type="button" onClick={() => setTune((v) => !v)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <ChevronDown className={cn("size-3.5 transition-transform", !tune && "-rotate-90")} />
                Fine-tune
              </button>
              {tune && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <Field label="Test name" className="sm:col-span-2">
                    <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8" maxLength={120} />
                  </Field>
                  <Field label="p95 must be under (ms)">
                    <Input type="number" min={1} value={p95} onChange={(e) => setP95(Math.max(1, Number(e.target.value) || 0))} className="h-8" />
                  </Field>
                  <Field label="Failed requests under (%)">
                    <Input
                      type="number"
                      min={0}
                      step={0.1}
                      value={errPct}
                      onChange={(e) => setErrPct(Math.max(0, Number(e.target.value) || 0))}
                      className="h-8"
                    />
                  </Field>
                  <p className="text-[11px] text-muted-foreground sm:col-span-2">
                    Everything else — headers, logins, request bodies, scripts — can be edited on the test after it is created.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {mode === "new" && withUrl.length > 0 && (
        <SheetFooter className="flex-row justify-end gap-2">
          <Button variant="outline" onClick={() => onCreate(false)} disabled={busy || !env?.url || paths.length === 0}>
            Create only
          </Button>
          <Button className="cta" onClick={() => onCreate(true)} disabled={busy || !env?.url || paths.length === 0 || !prodConfirmed}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            Create and run
          </Button>
        </SheetFooter>
      )}
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium text-foreground">{title}</legend>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}

function Choice({
  checked,
  disabled,
  onSelect,
  label,
  hint,
}: {
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  label: React.ReactNode;
  hint: string;
}) {
  return (
    <label
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3 py-2 text-xs transition-colors",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
        checked ? "border-border-strong bg-elev-2" : "border-border hover:bg-muted/40",
      )}
    >
      <input type="radio" className="mt-0.5" checked={checked} disabled={disabled} onChange={onSelect} />
      <span className="min-w-0">
        <span className="flex items-center font-medium text-foreground">{label}</span>
        <span className="block truncate text-muted-foreground">{hint}</span>
      </span>
      {checked && <Check className="ml-auto size-3.5 shrink-0 text-muted-foreground" />}
    </label>
  );
}

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("space-y-1 text-[11px] text-muted-foreground", className)}>
      <span className="block">{label}</span>
      {children}
    </label>
  );
}

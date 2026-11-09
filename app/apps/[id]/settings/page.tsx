"use client";

// Application settings — the build-side configuration that used to live only on
// the standalone /pipelines page: where pushes go (read-only; set per environment) and extra branch rules, build concurrency, the webhook
// URL, build-time secrets, the per-environment stop/start switch, and the
// destructive paths (deleting the application, and separately the underlying CI
// project, which is NOT what removing the application does).
//
// Runtime environment variables are per-environment and stay under Environment;
// what lives here is what the *builder* needs, not what the process reads.

import { use, useEffect, useMemo, useState, type ReactNode } from "react";
import { ObjectAccess } from "@/components/teams/ObjectAccess";
import Link from "next/link";
import { ArrowLeft, ArrowRight, GitBranch, KeyRound, Loader2, Plus, Save, Trash2, TriangleAlert,
  FileUp,
} from "lucide-react";
import { EmptyState, Frame } from "@/components/ops";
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
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { BranchPatternInput, BranchPicker } from "@/components/apps/BranchPicker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfigImportDialog, type ImportedVar } from "@/components/apps/ConfigImportDialog";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { StaticAssetsCard } from "@/components/apps/StaticAssetsCard";
import { HostJobsCard, OidcIssuerCard } from "@/components/apps/HostJobsCard";
import { PreviewsCard } from "@/components/apps/PreviewsCard";
import { RunCommandSettings } from "@/components/apps/StartCommand";
import { WebhookSetup } from "@/components/apps/WebhookSetup";
import { useApplication, useDeleteApplication, useUpdateApplication } from "@/hooks/api/useApplications";
import { AppPowerCard } from "@/components/apps/AppPowerCard";
import {
  useDeleteProject,
  useDeleteProjectSecret,
  useProject,
  useProjectSecrets,
  useSetProjectSecret,
  useUpdateProject,
} from "@/hooks/api/usePipelines";
import type { BranchRule } from "@/lib/api/endpoints/pipelines";
import { isApiError } from "@/lib/api";
import { useRouter } from "next/navigation";

const lbl = "text-[11px] font-normal text-fg-subtle";

/** Frame body heading: 12px title, 13px muted description. */
function SectionTitle({ title, icon, children }: { title: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-2 text-xs font-medium text-foreground">
        {icon && <span className="shrink-0 text-fg-subtle [&_svg]:size-4">{icon}</span>}
        {title}
      </p>
      {children && <p className="mt-0.5 text-[13px] text-muted-foreground">{children}</p>}
    </div>
  );
}

export default function ApplicationSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const appQuery = useApplication(id);
  const app = appQuery.data;
  const projectId = app?.projectId ?? "";
  const projectQuery = useProject(projectId);
  const project = projectQuery.data;

  const updateAppM = useUpdateApplication();
  const updateProjectM = useUpdateProject();
  const deleteProjectM = useDeleteProject();
  const deleteAppM = useDeleteApplication();

  // ── application identity ──
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  useEffect(() => {
    if (app) {
      setName(app.name);
      setDescription(app.description ?? "");
    }
  }, [app]);

  // ── build settings ──
  const [defaultBranch, setDefaultBranch] = useState("");
  const [team, setTeam] = useState("");
  const [concurrencyLimit, setConcurrencyLimit] = useState("1");
  const [autoCancel, setAutoCancel] = useState(false);
  const [branchRules, setBranchRules] = useState<BranchRule[]>([]);
  useEffect(() => {
    if (project) {
      setDefaultBranch(project.defaultBranch);
      setTeam(project.team ?? "");
      setConcurrencyLimit(String(project.concurrencyLimit ?? 1));
      setAutoCancel(!!project.autoCancelSuperseded);
      setBranchRules(project.branchRules ?? []);
    }
  }, [project]);

  // A rule naming one of this app's environments is that environment's branch —
  // set on Environments, re-derived by the server on every environment write, so
  // it is shown here read-only. Only rules for other environments are edited here.
  const appSlots = (app?.environments ?? []).map((e) => e.slot as string);
  const ownsSlot = (slot: string) => appSlots.includes(slot);
  const environmentChoices = Array.from(
    new Set([
      ...(["dev", "staging", "production"] as const).filter((slot) => !ownsSlot(slot)),
      ...branchRules.map((r) => r.environment).filter((env) => env && !ownsSlot(env)),
    ]),
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteApp, setConfirmDeleteApp] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  const saveApp = () =>
    updateAppM.mutate(
      { id, body: { name: name.trim(), description: description.trim() } },
      {
        onSuccess: () => toast.success("Application updated"),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save"),
      },
    );

  const saveBuild = () => {
    if (!projectId) return;
    const limit = Number(concurrencyLimit);
    updateProjectM.mutate(
      {
        id: projectId,
        body: {
          defaultBranch: defaultBranch.trim() || undefined,
          team: team.trim() || undefined,
          concurrencyLimit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
          autoCancelSuperseded: autoCancel,
          // owned rules go back as stored; the server keeps them in step with the environments
          branchRules: branchRules.filter(
            (r) => ownsSlot(r.environment) || (r.pattern.trim() && r.environment.trim()),
          ),
        },
      },
      {
        onSuccess: () => toast.success("Build settings saved"),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save"),
      },
    );
  };

  const deleteProject = () => {
    if (!projectId) return;
    deleteProjectM.mutate(projectId, {
      onSuccess: () => {
        toast.success("Pipeline deleted");
        setConfirmDelete(false);
        router.push("/apps");
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
    });
  };

  const deleteApp = () =>
    deleteAppM.mutate(id, {
      onSuccess: () => {
        toast.success("Application deleted");
        setConfirmDeleteApp(false);
        router.push("/apps");
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
    });

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {app?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <QueryState
        isLoading={appQuery.isLoading}
        isError={appQuery.isError}
        error={appQuery.error}
        onRetry={() => appQuery.refetch()}
      >
        <div className="space-y-6">
          <Frame crumbs={[app?.name ?? "application", "settings", "identity"]}>
            <SectionTitle title="Application">What this thing is called, and what it is for.</SectionTitle>
            <div className="space-y-1.5">
              <Label className={lbl}>Name</Label>
              <Input value={name} className="text-sm" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className={lbl}>Description</Label>
              <Textarea
                value={description}
                rows={2}
                className="text-sm"
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex justify-end">
              <Button size="sm" disabled={updateAppM.isPending || !name.trim()} onClick={saveApp}>
                {updateAppM.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save
              </Button>
            </div>
          </Frame>

          {app && <AppPowerCard appId={id} appName={app.name} environments={app.environments ?? []} />}

          {!projectId ? (
            <Frame crumbs={[app?.name ?? "application", "settings", "build"]}>
              <EmptyState
                icon={<KeyRound />}
                title="No repository connected"
                description="This application deploys a container image, so it has no build settings. Connect a repository to get branch rules, build concurrency and build secrets."
                className="py-10"
              />
            </Frame>
          ) : (
            <>
              <Frame
                crumbs={[app?.name ?? "application", "settings", "build"]}
                right={
                  project?.repo ? (
                    <span className="truncate tabular-nums text-[11px] text-fg-subtle">{project.repo}</span>
                  ) : undefined
                }
                bodyClassName="space-y-4"
              >
                <SectionTitle title="Build">How builds are triggered and how many may run at once.</SectionTitle>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label className={lbl}>Default branch</Label>
                    {/* read off the provider — a typo here silently stops
                        every build, since nothing resolves a branch that is
                        not there until a push arrives */}
                    <BranchPicker
                      projectId={projectId}
                      value={defaultBranch}
                      onChange={setDefaultBranch}
                      allowDefault={false}
                      className="h-9 w-full justify-start text-sm [&>[data-slot=select-value]]:flex-1 [&>[data-slot=select-value]]:text-left"
                    />
                    <p className="text-[11px] text-fg-subtle">
                      Used for detection. Environments on it move with it.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lbl}>Team</Label>
                    <Input
                      value={team}
                      placeholder="unassigned"
                      className="text-sm"
                      onChange={(e) => setTeam(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={lbl}>Concurrent builds</Label>
                    <Input
                      value={concurrencyLimit}
                      type="number"
                      min={1}
                      className="text-sm"
                      onChange={(e) => setConcurrencyLimit(e.target.value)}
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={autoCancel}
                    onChange={(e) => setAutoCancel(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Cancel a running build when a newer commit supersedes it
                </label>
                <p className="-mt-2 pl-5 text-[11px] text-fg-subtle">
                  Pull requests, and branches that deploy nowhere. A branch that ships keeps every build, and a build
                  that has started deploying always finishes.
                </p>

                <div className="space-y-2">
                  <Label className={lbl}>Where pushes go</Label>
                  <p className="text-[11px] text-fg-subtle">
                    Each environment&apos;s branch is set on its own page, so there is one place to change it.
                  </p>
                  {(app?.environments ?? []).length === 0 ? (
                    <p className="text-[11px] text-fg-subtle">No environments yet — only the default branch builds.</p>
                  ) : (
                    <ul className="divide-y divide-border rounded-md border border-border bg-elev-2">
                      {(app?.environments ?? []).map((env) => (
                        <li key={env.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                          <GitBranch className="size-3.5 text-fg-subtle" />
                          <span className="font-mono text-foreground">{env.branchPattern || "—"}</span>
                          <span className="text-fg-subtle">→</span>
                          <span className="text-foreground">{env.name}</span>
                          <span className="text-fg-subtle">· {env.autoDeploy ? "auto-deploy" : "manual deploy"}</span>
                          <Link
                            href={`/apps/${id}/environment?env=${env.slot}`}
                            className="ml-auto inline-flex items-center gap-1 text-fg-subtle hover:text-foreground"
                          >
                            Edit in Environments
                            <ArrowRight className="size-3" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className={lbl}>Extra rules (advanced)</Label>
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={environmentChoices.length === 0}
                      onClick={() =>
                        setBranchRules((prev) => [
                          ...prev,
                          { pattern: "", environment: environmentChoices[0] ?? "", autoDeploy: true },
                        ])
                      }
                    >
                      <Plus className="h-3 w-3" />
                      Rule
                    </Button>
                  </div>
                  <p className="text-[11px] text-fg-subtle">
                    Only for branches that deploy to an environment this app does not have
                    {environmentChoices.length === 0 ? " — every slot is already one of this app's environments" : ""}.
                  </p>
                  {branchRules.map((rule, i) => ownsSlot(rule.environment) ? null : (
                    <div
                      key={i}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-elev-2 px-2 py-1.5"
                    >
                      <BranchPatternInput
                        projectId={projectId}
                        value={rule.pattern}
                        onChange={(next) =>
                          setBranchRules((prev) =>
                            prev.map((r, idx) => (idx === i ? { ...r, pattern: next } : r)),
                          )
                        }
                      />
                      <span className="text-xs text-fg-subtle">→</span>
                      {/* the slots this application does NOT have; a rule
                          stored against something else stays selectable
                          rather than being silently rewritten */}
                      <Select
                        value={rule.environment}
                        onValueChange={(v) =>
                          setBranchRules((prev) =>
                            prev.map((r, idx) => (idx === i ? { ...r, environment: v ?? "" } : r)),
                          )
                        }
                      >
                        <SelectTrigger className="h-8 w-40 text-xs">
                          <SelectValue placeholder="environment" />
                        </SelectTrigger>
                        <SelectContent>
                          {environmentChoices.map((slot) => (
                            <SelectItem key={slot} value={slot}>
                              {slot}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={rule.autoDeploy !== false}
                          className="h-3.5 w-3.5 accent-primary"
                          onChange={(e) =>
                            setBranchRules((prev) =>
                              prev.map((r, idx) => (idx === i ? { ...r, autoDeploy: e.target.checked } : r)),
                            )
                          }
                        />
                        auto-deploy
                      </label>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="ml-auto h-7 w-7 text-fg-subtle hover:text-error"
                        onClick={() => setBranchRules((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>

                {project && <WebhookSetup projectId={project.id} />}

                <div className="flex justify-end">
                  <Button size="sm" disabled={updateProjectM.isPending} onClick={saveBuild}>
                    {updateProjectM.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save build settings
                  </Button>
                </div>
              </Frame>

              {app && (
                <Frame crumbs={[app.name, "settings", "run"]} bodyClassName="space-y-4">
                  <SectionTitle title="Run">
                    What starts the application inside its image, and the port it listens on.
                  </SectionTitle>
                  <RunCommandSettings app={app} />
                </Frame>
              )}

              <BuildSecrets projectId={projectId} appName={app?.name ?? "application"} />

              {/* docs/CI_GAPS.md B6 — one environment per pull request */}
              {app && <PreviewsCard appId={app.id} appName={app.name} projectId={projectId} />}

              {/* docs/CI_GAPS.md G10 — only when the pipeline places a job on a Fleet Agent host */}
              <HostJobsCard projectId={projectId} appName={app?.name ?? "application"} />

              {/* PLAN_11 R6 §30 — the per-release asset store, under the
                  disclosure because a beginner never has to know it exists */}
              <AdvancedSection description="Where this application's built files are served from between releases">
                <StaticAssetsCard projectId={projectId} />
              </AdvancedSection>

              {/* docs/CI_GAPS.md G11 — what a cloud trust policy needs to know about this issuer */}
              <AdvancedSection description="Deploy to AWS, GCP or Azure without a stored key">
                <OidcIssuerCard />
              </AdvancedSection>

            </>
          )}

          {/* docs/TEAMS.md TM3 — who may open this application, and who may deploy to each
              environment (an environment with grants is protected: deploying needs "operate" on it) */}
          {app && (
            <AdvancedSection description="Limit this application, or deploys to one environment, to particular teams or people">
              <div className="space-y-3">
                <ObjectAccess resourceType="application" resourceId={app.id} />
                {(app.environments ?? []).map((e) => (
                  <div key={e.id}>
                    <p className="mb-1 text-[11px] text-fg-subtle">Deploys to {e.name}</p>
                    <ObjectAccess resourceType="environment" resourceId={e.id} />
                  </div>
                ))}
              </div>
            </AdvancedSection>
          )}

          <Frame crumbs={[app?.name ?? "application", "settings", "danger zone"]} bodyClassName="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <SectionTitle title="Delete the application" icon={<TriangleAlert className="text-error" />}>
                Removes this application, its environments and their settings from Ibrahim. What is already
                running keeps running — stop each environment first if it should go offline too. The pipeline
                and deploy service are kept and can be adopted again.
              </SectionTitle>
              <Button
                variant="outline"
                size="sm"
                className="text-error hover:bg-error/12 hover:text-error"
                onClick={() => {
                  setConfirmText("");
                  setConfirmDeleteApp(true);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete application
              </Button>
            </div>
            {projectId && (
              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-5">
                <SectionTitle title="Delete the pipeline" icon={<TriangleAlert className="text-error" />}>
                  Removing the application keeps its pipeline. This deletes the pipeline itself — its build history
                  and configuration go with it, and this application stops being able to build.
                </SectionTitle>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-error hover:bg-error/12 hover:text-error"
                  onClick={() => {
                    setConfirmText("");
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete pipeline
                </Button>
              </div>
            )}
          </Frame>
        </div>
      </QueryState>

      <Dialog open={confirmDeleteApp} onOpenChange={(open) => !open && setConfirmDeleteApp(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{app?.name}”?</DialogTitle>
            <DialogDescription>
              This removes the application, its environments, scaling and domain settings from Ibrahim. It cannot be
              undone. Running instances are not stopped by this.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className={lbl}>
              Type <span className="text-foreground">{app?.name}</span> to confirm
            </Label>
            <Input
              value={confirmText}
              autoComplete="off"
              className="text-sm"
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmDeleteApp(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-error hover:bg-error/12 hover:text-error"
              disabled={!app || confirmText !== app.name || deleteAppM.isPending}
              onClick={deleteApp}
            >
              {deleteAppM.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Delete application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{project?.name}”?</DialogTitle>
            <DialogDescription>
              This permanently deletes the pipeline, its build history and its build secrets. It cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className={lbl}>
              Type <span className="text-foreground">{project?.name}</span> to confirm
            </Label>
            <Input value={confirmText} className="text-sm" onChange={(e) => setConfirmText(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-error hover:bg-error/12 hover:text-error"
              disabled={confirmText !== project?.name || deleteProjectM.isPending}
              onClick={deleteProject}
            >
              {deleteProjectM.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Build secrets ────────────────────────────────────────────────────────────

function BuildSecrets({ projectId, appName }: { projectId: string; appName: string }) {
  const secretsQ = useProjectSecrets(projectId);
  const setM = useSetProjectSecret();
  const delM = useDeleteProjectSecret();
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [importing, setImporting] = useState(false);
  const [importCount, setImportCount] = useState(0);

  // The vault lists `{ id, key }` rows; only the name is ever shown.
  const keys = useMemo(() => (secretsQ.data?.items ?? []).map((s) => s.key), [secretsQ.data]);

  /**
   * A build secret has no draft state — each one is its own PUT — so an import
   * writes them one at a time and reports what actually landed. Sequential on
   * purpose: a partial failure then names the key it stopped on, instead of
   * leaving a dozen parallel writes in an unknown order.
   */
  const importSecrets = async (vars: ImportedVar[]) => {
    setImportCount(vars.length);
    let saved = 0;
    try {
      for (const v of vars) {
        await setM.mutateAsync({ id: projectId, key: v.key, value: v.value });
        saved++;
      }
      toast.success(`${saved} build secret${saved === 1 ? "" : "s"} saved`);
    } catch (err) {
      toast.error(
        `${isApiError(err) ? err.message : "Import failed"} — ${saved} of ${vars.length} saved`,
      );
    } finally {
      setImportCount(0);
      setImporting(false);
    }
  };

  const add = () => {
    if (!key.trim() || !value) return;
    setM.mutate(
      { id: projectId, key: key.trim(), value },
      {
        onSuccess: () => {
          setKey("");
          setValue("");
          toast.success("Secret saved");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the secret"),
      },
    );
  };

  return (
    <Frame
      crumbs={[appName, "settings", "build secrets"]}
      right={
        keys.length > 0 ? (
          <span className="tabular-nums text-[11px] text-fg-subtle">
            {keys.length} {keys.length === 1 ? "secret" : "secrets"}
          </span>
        ) : undefined
      }
    >
      <SectionTitle title="Build secrets" icon={<KeyRound />}>
        Available to the build only — registry credentials, private package tokens. Values never come back out.
        Anything the running app needs belongs under Environment.
      </SectionTitle>
      <QueryState
        isLoading={secretsQ.isLoading}
        isError={secretsQ.isError}
        error={secretsQ.error}
        isEmpty={keys.length === 0}
        emptyIcon={KeyRound}
        emptyTitle="No build secrets"
        onRetry={() => secretsQ.refetch()}
      >
        <ul className="divide-y divide-border rounded-lg border border-border bg-elev-2">
          {keys.map((k) => (
            <li key={k} className="flex h-9 items-center gap-3 px-3 text-xs transition-colors hover:bg-elev-3">
              <span className="flex-1 truncate text-foreground">{k}</span>
              <span className="text-fg-subtle">••••••••</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-fg-subtle hover:text-error"
                disabled={delM.isPending}
                onClick={() =>
                  delM.mutate(
                    { id: projectId, key: k },
                    {
                      onSuccess: () => toast.success("Secret removed"),
                      onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
                    },
                  )
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      </QueryState>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1 space-y-1.5">
          <Label className={lbl}>Key</Label>
          <Input
            value={key}
            placeholder="NPM_TOKEN"
            className="h-8 font-mono text-xs"
            onChange={(e) => setKey(e.target.value)}
          />
        </div>
        <div className="min-w-40 flex-1 space-y-1.5">
          <Label className={lbl}>Value</Label>
          <Input
            value={value}
            type="password"
            className="h-8 font-mono text-xs"
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <Button size="sm" className="h-8" disabled={!key.trim() || !value || setM.isPending} onClick={add}>
          {setM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Add
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          disabled={importCount > 0}
          onClick={() => setImporting(true)}
        >
          {importCount > 0 ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileUp className="h-3.5 w-3.5" />
          )}
          Import file
        </Button>
      </div>

      {/* Same reader as the Environment tab. Everything imported here is a
          secret by definition — the toggle is off, not hidden, so nobody
          thinks a plain build variable is possible and wonders where it went. */}
      <ConfigImportDialog
        open={importing}
        onOpenChange={setImporting}
        onImport={(vars) => void importSecrets(vars)}
        existingKeys={keys}
        alwaysSecret
        destination="the build"
        pending={importCount > 0}
      />
    </Frame>
  );
}

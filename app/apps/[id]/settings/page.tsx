"use client";

// Application settings — the build-side configuration that used to live only on
// the standalone /pipelines page: branch rules, build concurrency, the webhook
// URL, build-time secrets, and the destructive path (deleting the underlying CI
// project, which is NOT what removing the application does).
//
// Runtime environment variables are per-environment and stay under Environment;
// what lives here is what the *builder* needs, not what the process reads.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, KeyRound, Loader2, Plus, Save, Trash2, TriangleAlert,
  FileUp,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { useApplication, useUpdateApplication } from "@/hooks/api/useApplications";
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

  // slots this application actually has, plus any a stored rule already names
  const appSlots = (app?.environments ?? []).map((e) => e.slot as string);
  const environmentChoices = Array.from(
    new Set([
      // before the application loads there is nothing to offer; the three slots
      // are the whole vocabulary, so an empty picker would be worse than them
      ...(appSlots.length > 0 ? appSlots : ["dev", "staging", "production"]),
      ...branchRules.map((r) => r.environment).filter(Boolean),
    ]),
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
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
          branchRules: branchRules.filter((r) => r.pattern.trim() && r.environment.trim()),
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

  return (
    <div className="space-y-6 p-6">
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
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Application</CardTitle>
              <CardDescription>What this thing is called, and what it is for.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Name</Label>
                <Input value={name} className="text-sm" onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Description</Label>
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
            </CardContent>
          </Card>

          {!projectId ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">No repository connected</CardTitle>
                <CardDescription>
                  This application deploys a container image, so it has no build settings. Connect a repository to
                  get branch rules, build concurrency and build secrets.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Build</CardTitle>
                  <CardDescription>
                    How builds are triggered and how many may run at once.
                    {project?.repo && <span className="ml-1 font-mono">{project.repo}</span>}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Default branch</Label>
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
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Team</Label>
                      <Input
                        value={team}
                        placeholder="unassigned"
                        className="text-sm"
                        onChange={(e) => setTeam(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Concurrent builds</Label>
                      <Input
                        value={concurrencyLimit}
                        type="number"
                        min={1}
                        className="text-sm"
                        onChange={(e) => setConcurrencyLimit(e.target.value)}
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={autoCancel}
                      onChange={(e) => setAutoCancel(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Cancel a running build when a newer commit supersedes it
                  </label>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs">Branch rules</Label>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          setBranchRules((prev) => [...prev, { pattern: "", environment: "", autoDeploy: true }])
                        }
                      >
                        <Plus className="h-3 w-3" />
                        Rule
                      </Button>
                    </div>
                    {branchRules.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        No rules — only the default branch builds.
                      </p>
                    )}
                    {branchRules.map((rule, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2">
                        <BranchPatternInput
                          projectId={projectId}
                          value={rule.pattern}
                          onChange={(next) =>
                            setBranchRules((prev) =>
                              prev.map((r, idx) => (idx === i ? { ...r, pattern: next } : r)),
                            )
                          }
                        />
                        <span className="text-xs text-muted-foreground">→</span>
                        {/* the rule names an environment the runner deploys to,
                            so the choices are this application's own slots; a
                            rule stored against something else stays selectable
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
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => setBranchRules((prev) => prev.filter((_, idx) => idx !== i))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  {project?.webhookUrl && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Webhook URL</Label>
                      <div className="flex gap-2">
                        <Input readOnly value={project.webhookUrl} className="font-mono text-xs" />
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => {
                            navigator.clipboard.writeText(project.webhookUrl!);
                            toast.success("Copied");
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Point your git provider at this to build on every push.
                      </p>
                    </div>
                  )}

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
                </CardContent>
              </Card>

              <BuildSecrets projectId={projectId} />

              {/* PLAN_11 R6 §30 — the per-release asset store, under the
                  disclosure because a beginner never has to know it exists */}
              <AdvancedSection description="Where this application's built files are served from between releases">
                <StaticAssetsCard projectId={projectId} />
              </AdvancedSection>

              <Card className="border-destructive/40">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm text-destructive">
                    <TriangleAlert className="h-4 w-4" />
                    Delete the pipeline
                  </CardTitle>
                  <CardDescription>
                    Removing the application keeps its pipeline. This deletes the pipeline itself — its build
                    history and configuration go with it, and this application stops being able to build.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-destructive text-destructive"
                    onClick={() => {
                      setConfirmText("");
                      setConfirmDelete(true);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete pipeline
                  </Button>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </QueryState>

      <Dialog open={confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{project?.name}”?</DialogTitle>
            <DialogDescription>
              This permanently deletes the pipeline, its build history and its build secrets. It cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-xs">
              Type <span className="font-mono">{project?.name}</span> to confirm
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
              className="border-destructive text-destructive"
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

function BuildSecrets({ projectId }: { projectId: string }) {
  const secretsQ = useProjectSecrets(projectId);
  const setM = useSetProjectSecret();
  const delM = useDeleteProjectSecret();
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [importing, setImporting] = useState(false);
  const [importCount, setImportCount] = useState(0);

  const keys = secretsQ.data?.items ?? [];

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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <KeyRound className="h-4 w-4" />
          Build secrets
        </CardTitle>
        <CardDescription>
          Available to the build only — registry credentials, private package tokens. Values never come back out.
          Anything the running app needs belongs under Environment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <QueryState
          isLoading={secretsQ.isLoading}
          isError={secretsQ.isError}
          error={secretsQ.error}
          isEmpty={keys.length === 0}
          emptyIcon={KeyRound}
          emptyTitle="No build secrets"
          onRetry={() => secretsQ.refetch()}
        >
          <div className="divide-y divide-border/50 rounded-lg border border-border/60">
            {keys.map((k) => (
              <div key={k} className="flex items-center gap-2 px-3 py-2">
                <span className="flex-1 truncate font-mono text-xs">{k}</span>
                <span className="font-mono text-xs text-muted-foreground">••••••••</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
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
              </div>
            ))}
          </div>
        </QueryState>

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1 space-y-1.5">
            <Label className="text-xs">Key</Label>
            <Input
              value={key}
              placeholder="NPM_TOKEN"
              className="h-8 font-mono text-xs"
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <div className="min-w-40 flex-1 space-y-1.5">
            <Label className="text-xs">Value</Label>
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
      </CardContent>
    </Card>
  );
}

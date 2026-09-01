"use client";

// PLAN_6 A1 — the New Application wizard (§7, §8) + PLAN_11 R5 (§9, §38).
//
// Four steps: what you are deploying → where the code lives → review what we
// detected → how it gets built. Step three is a REVIEW, not a form: when
// detection is confident the fields are filled and the user presses Create. When
// it is not, the wizard says so and asks, because a confidently wrong build
// command is worse than none.
//
// Step four is R5: the kind picked in step one chooses the starting template,
// and the model may propose a better one — shown as a DIFF against that
// template, because nobody should accept a graph they have not read. With the
// assistant off, the step still completes on the template and says so.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Boxes,
  Check,
  Container,
  Cpu,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  Lock,
  Search,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { DeployTargetPicker } from "@/components/apps/DeployTargetPicker";
import { PipelineDiffList } from "@/components/apps/PipelineDiffList";
import {
  useCreateApplication,
  useDetectRepo,
  useGeneratePipeline,
} from "@/hooks/api/useApplications";
import { useGitBranches, useGitConnections, useGitRepos } from "@/hooks/api/usePipelines";
import type {
  AppEnvSlot,
  AppKind,
  DetectionResult,
  PipelineProposal,
  PipelineTemplate,
} from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const KINDS: { value: AppKind; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "web", label: "Web app", hint: "Server-rendered site or full-stack app", icon: Globe },
  { value: "api", label: "API / backend", hint: "HTTP service with no UI", icon: Layers },
  { value: "static", label: "Static site", hint: "Built to files and served as-is", icon: Globe },
  { value: "docker", label: "Docker image", hint: "You already have a Dockerfile", icon: Container },
  { value: "worker", label: "Background worker", hint: "No port, processes jobs", icon: Cpu },
  { value: "k8s", label: "Kubernetes app", hint: "Deployed into an existing cluster", icon: Boxes },
];

/**
 * R5 §11 — the four shipped templates, in the words the app's Pipeline tab uses
 * for them. Repeated here (rather than fetched) because there is no application
 * to read them off yet: the app does not exist until the last button on the last
 * step.
 */
const TEMPLATES: { id: PipelineTemplate; title: string; summary: string }[] = [
  {
    id: "simple",
    title: "Simple",
    summary: "One job builds, packages and deploys. The shortest path from a push to a running app.",
  },
  {
    id: "automatic",
    title: "Automatic",
    summary: "Tests run in their own job and must pass before anything is deployed.",
  },
  {
    id: "safe",
    title: "Safe",
    summary: "Everything Automatic does, and a human approves the release before it reaches users.",
  },
  {
    id: "enterprise",
    title: "Enterprise",
    summary: "Lint, tests and security scans in parallel, a staging deploy, then an approved production release.",
  },
];

const STEPS = ["What you're deploying", "Where the code lives", "Review configuration", "How it gets built"];

export default function NewApplicationPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);

  // step 1
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AppKind>("web");
  const [kindTouched, setKindTouched] = useState(false);

  // step 2
  const [connectionId, setConnectionId] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [repoSearch, setRepoSearch] = useState("");
  const [skippedSource, setSkippedSource] = useState(false);

  // step 3
  const [detection, setDetection] = useState<DetectionResult | null>(null);
  const [detectFailed, setDetectFailed] = useState<string | null>(null);
  const [installCommand, setInstallCommand] = useState("");
  const [buildCommand, setBuildCommand] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [port, setPort] = useState("");
  const [rootDir, setRootDir] = useState("");
  const [targetId, setTargetId] = useState<string | null>(null);
  const [withStaging, setWithStaging] = useState(false);
  const [withDev, setWithDev] = useState(false);

  // step 4 (R5)
  const [template, setTemplate] = useState<PipelineTemplate>("simple");
  const [templateTouched, setTemplateTouched] = useState(false);
  const [proposal, setProposal] = useState<PipelineProposal | null>(null);
  const [useProposal, setUseProposal] = useState(false);

  const connectionsQuery = useGitConnections();
  const connections = connectionsQuery.data?.items ?? [];
  const reposQuery = useGitRepos(connectionId, repoSearch || undefined);
  const branchesQuery = useGitBranches(connectionId, repo);
  const detectM = useDetectRepo();
  const createM = useCreateApplication();
  const generateM = useGeneratePipeline();

  const repos = useMemo(() => reposQuery.data?.items ?? [], [reposQuery.data]);
  const branches = branchesQuery.data?.items ?? [];

  const applyDetection = (d: DetectionResult) => {
    setDetection(d);
    setDetectFailed(null);
    setRootDir(d.rootDir ?? "");
    if (!kindTouched && d.kind) setKind(d.kind);
    // R5 §9 — the kind and the detected test suite decide where the pipeline
    // starts. A user who has already picked a template keeps theirs.
    if (!templateTouched && d.recommendedTemplate) setTemplate(d.recommendedTemplate);
    // a re-detect invalidates a proposal made against the previous answer
    setProposal(null);
    setUseProposal(false);
    // below the threshold the fields stay empty on purpose — the wizard is asking,
    // not prefilling, and a blank box is an honest way to ask
    if (d.needsReview) {
      setInstallCommand("");
      setBuildCommand("");
      setStartCommand("");
      setPort("");
      return;
    }
    setInstallCommand(d.installCommand ?? "");
    setBuildCommand(d.buildCommand ?? "");
    setStartCommand(d.startCommand ?? "");
    setPort(d.port ? String(d.port) : "");
  };

  const runDetect = (nextRootDir?: string) => {
    if (!connectionId || !repo) return;
    detectM.mutate(
      {
        connectionId,
        repo,
        ref: branch || undefined,
        rootDir: nextRootDir ?? rootDir ?? undefined,
        // R5 §9 — what the user said they are deploying, as a tie-break
        kind: kindTouched ? kind : undefined,
      },
      {
        onSuccess: (d) => {
          applyDetection(d);
          if (!branch) setBranch(d.ref);
        },
        onError: (err) => {
          setDetection(null);
          setDetectFailed(err instanceof Error ? err.message : "Detection failed");
        },
      },
    );
  };

  const goToReview = () => {
    setStep(2);
    if (!skippedSource) runDetect();
  };

  const appConfig = () => ({
    installCommand: installCommand.trim() || null,
    buildCommand: buildCommand.trim() || null,
    startCommand: startCommand.trim() || null,
    port: port.trim() ? Number(port) : null,
    rootDir: rootDir.trim() || undefined,
    dockerfilePath: detection?.dockerfilePath ?? null,
    nodeVersion: detection?.nodeVersion ?? null,
    template,
  });

  /**
   * R5 §38 — ask the model for a pipeline. The application does not exist yet, so
   * this is a preview and nothing else: the definition is re-validated and
   * re-pinned to the real project when it is applied after Create.
   */
  const propose = () => {
    generateM.mutate(
      {
        kind,
        detected: detection ?? undefined,
        config: appConfig(),
        template,
        environmentSlot: "production",
        stagingSlot: withStaging ? "staging" : null,
        branch: branch || "main",
        useModel: true,
      },
      {
        onSuccess: (result) => {
          setProposal(result);
          // a fallback to the template is not a proposal to accept — it IS the
          // template, and accepting it would claim a model wrote it
          setUseProposal(result.source === "model");
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Could not propose a pipeline"),
      },
    );
  };

  const submit = () => {
    if (!name.trim() || createM.isPending || generateM.isPending) return;
    const environments: AppEnvSlot[] = ["production"];
    if (withStaging) environments.push("staging");
    if (withDev) environments.push("dev");

    createM.mutate(
      {
        name: name.trim(),
        kind,
        environments,
        // every environment starts on this target; the first deploy provisions
        // the deploy service against it. Without one, Deploy answers
        // `target_required` and the app has nowhere to run.
        targetId,
        detected: detection ?? undefined,
        config: appConfig(),
        ...(skippedSource || !repo
          ? {}
          : { source: { connectionId, repo, defaultBranch: branch || "main" } }),
      },
      {
        onSuccess: (created) => {
          const accepted = useProposal && proposal?.source === "model" ? proposal : null;
          if (!accepted || !created.projectId) {
            router.push(`/apps/${created.id}`);
            return;
          }
          // the reviewed definition, retargeted to the real project — never
          // re-generated, so what ships is what was on screen
          generateM.mutate(
            {
              appId: created.id,
              template,
              definition: accepted.definition,
              stagingSlot: withStaging ? "staging" : null,
              apply: true,
            },
            {
              onSettled: (_result, err) => {
                if (err) {
                  toast.error(
                    `The application was created, but the proposed pipeline was not saved: ${
                      err instanceof Error ? err.message : "unknown error"
                    }`,
                  );
                }
                router.push(`/apps/${created.id}`);
              },
            },
          );
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create"),
      },
    );
  };

  const canLeaveStep1 = name.trim().length > 0;
  const canLeaveStep2 = skippedSource || (!!connectionId && !!repo);

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Applications
      </Link>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">New Application</h1>
        <p className="text-sm text-muted-foreground">
          Connect a repository and we work out how to build and run it.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex items-center gap-2">
            <button
              onClick={() => i < step && setStep(i)}
              disabled={i > step}
              className={cn(
                "flex items-center gap-2 rounded-full px-3 py-1 text-xs",
                i === step && "bg-primary/15 text-primary",
                i < step && "text-muted-foreground hover:bg-accent cursor-pointer",
                i > step && "text-muted-foreground/50"
              )}
            >
              <span
                className={cn(
                  "flex h-4 w-4 items-center justify-center rounded-full text-[10px]",
                  i < step ? "bg-emerald-500/20 text-emerald-500" : "bg-muted"
                )}
              >
                {i < step ? <Check className="h-2.5 w-2.5" /> : i + 1}
              </span>
              {label}
            </button>
            {i < STEPS.length - 1 && <span className="text-muted-foreground/30">›</span>}
          </div>
        ))}
      </div>

      {/* ── Step 1: kind + name ── */}
      {step === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">What are you deploying?</CardTitle>
            <CardDescription>This decides how we build it. You can change it later.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              {KINDS.map((k) => {
                const Icon = k.icon;
                return (
                  <button
                    key={k.value}
                    onClick={() => {
                      setKind(k.value);
                      setKindTouched(true);
                    }}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                      kind === k.value
                        ? "border-primary/60 bg-primary/5"
                        : "border-border/60 hover:border-primary/40"
                    )}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm">{k.label}</div>
                      <div className="text-xs text-muted-foreground">{k.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Application name</span>
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && canLeaveStep1 && setStep(1)}
                placeholder="e.g. Checkout API"
                className="h-8 text-xs"
              />
            </div>

            <div className="flex justify-end">
              <Button size="sm" disabled={!canLeaveStep1} onClick={() => setStep(1)}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 2: source ── */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Where does the code live?</CardTitle>
            <CardDescription>
              We read the repository to work out how to build it. Nothing is cloned or run.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <QueryState
              isLoading={connectionsQuery.isLoading}
              isError={connectionsQuery.isError}
              error={connectionsQuery.error}
              isEmpty={connections.length === 0}
              emptyIcon={GitBranch}
              emptyTitle="No git connection yet"
              emptyText="Add a GitHub, GitLab or Bitbucket connection in Settings, then come back."
              className="py-8"
            >
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <span className="text-xs text-muted-foreground">Connection</span>
                  <Select
                    value={connectionId}
                    onValueChange={(v) => {
                      setConnectionId(v ?? "");
                      setRepo("");
                      setBranch("");
                    }}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue placeholder="Pick a connection" />
                    </SelectTrigger>
                    <SelectContent>
                      {connections.map((c) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">
                          {c.provider} · {c.accountLogin}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {connectionId && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={repoSearch}
                        onChange={(e) => setRepoSearch(e.target.value)}
                        placeholder="Search repositories…"
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <QueryState
                      isLoading={reposQuery.isLoading}
                      isError={reposQuery.isError}
                      error={reposQuery.error}
                      isEmpty={repos.length === 0}
                      emptyTitle="No repositories"
                      className="py-6"
                    >
                      <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border/60 p-1">
                        {repos.map((r) => (
                          <button
                            key={r.id}
                            onClick={() => {
                              setRepo(r.fullName);
                              setBranch(r.defaultBranch);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs",
                              repo === r.fullName
                                ? "bg-primary/15 text-primary"
                                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                            )}
                          >
                            {r.private && <Lock className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{r.fullName}</span>
                            <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground/70">
                              {r.defaultBranch}
                            </span>
                          </button>
                        ))}
                      </div>
                    </QueryState>
                  </div>
                )}

                {repo && (
                  <div className="space-y-1.5">
                    <span className="text-xs text-muted-foreground">Branch</span>
                    <Select value={branch} onValueChange={(v) => setBranch(v ?? "")}>
                      <SelectTrigger className="h-8 w-full text-xs">
                        <SelectValue placeholder="Default branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branches.map((b) => (
                          <SelectItem key={b.name} value={b.name} className="text-xs">
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </QueryState>

            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSkippedSource(true);
                  setRepo("");
                  setStep(2);
                }}
              >
                Skip — connect later
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setStep(0)}>
                  Back
                </Button>
                <Button
                  size="sm"
                  disabled={!canLeaveStep2}
                  onClick={() => {
                    setSkippedSource(false);
                    goToReview();
                  }}
                >
                  Continue
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 3: review ── */}
      {step === 2 && (
        <div className="space-y-4">
          {!skippedSource && (
            <DetectionCard
              isPending={detectM.isPending}
              detection={detection}
              error={detectFailed}
              repo={repo}
              onRetry={() => runDetect()}
            />
          )}

          {detection?.monorepo && (
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <span>{detection.monorepoNote}</span>
                </div>
                {(detection.monorepoPackages ?? []).length > 0 && (
                  <div className="text-xs text-muted-foreground">
                    Workspaces: <span className="font-mono">{detection.monorepoPackages?.join(", ")}</span>
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-1.5">
                    <span className="text-xs text-muted-foreground">Root directory</span>
                    <Input
                      value={rootDir}
                      onChange={(e) => setRootDir(e.target.value)}
                      placeholder="packages/api"
                      className="h-8 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={detectM.isPending || !rootDir.trim()}
                    onClick={() => runDetect(rootDir.trim())}
                  >
                    Detect again
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Build &amp; run</CardTitle>
              <CardDescription>
                {detection && !detection.needsReview
                  ? "Detected from your repository — change anything that looks wrong."
                  : "Tell us how to build and start this application."}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Field label="Install command" value={installCommand} onChange={setInstallCommand} placeholder="npm install" />
              <Field label="Build command" value={buildCommand} onChange={setBuildCommand} placeholder="npm run build" />
              <Field label="Start command" value={startCommand} onChange={setStartCommand} placeholder="npm run start" />
              <Field label="Port" value={port} onChange={setPort} placeholder="3000" />
              <Field
                label="Root directory"
                value={rootDir}
                onChange={setRootDir}
                placeholder="repository root"
                className="sm:col-span-2"
              />
            </CardContent>
          </Card>

          {/* PLAN_6 × PLAN_7 — said once, here, because it is the one thing a user
              would otherwise go looking for a settings page to turn on */}
          <Card className="border-border/60 bg-muted/20">
            <CardContent className="flex items-start gap-2 p-4 text-xs text-muted-foreground">
              <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>
                Logs, traces and metrics need no setup. Every deploy stamps this application&apos;s identity
                onto the workload, so its output shows up under its own Logs tab and it is monitored as a
                service — from the health check once a domain is live, and from its own telemetry before that.
              </span>
            </CardContent>
          </Card>

          {/* §16 — the deploy target. Asked here because it is the one answer the
              first Deploy cannot invent: it decides which driver provisions the
              deploy service, and there is no default that is right for everyone. */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Where it runs</CardTitle>
              <CardDescription>
                The machine or platform this deploys onto. Every environment starts here — you can point
                staging somewhere else later.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <DeployTargetPicker value={targetId} onChange={setTargetId} allowNone autoSelectDefault />
              {!targetId && (
                <p className="text-xs text-amber-500">
                  Without a target the application is created, but Deploy will refuse until one is set on
                  the Environment tab.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Environments</CardTitle>
              <CardDescription>Production always exists. Add the others if you use them.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked disabled className="accent-primary" />
                Production — deploys {branch || "main"}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={withStaging}
                  onChange={(e) => setWithStaging(e.target.checked)}
                  className="accent-primary"
                />
                Staging
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={withDev}
                  onChange={(e) => setWithDev(e.target.checked)}
                  className="accent-primary"
                />
                Development
              </label>
            </CardContent>
          </Card>

          <div className="flex justify-between">
            <Button variant="outline" size="sm" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button size="sm" disabled={detectM.isPending} onClick={() => setStep(3)}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {/* ── Step 4: pipeline (R5 §9 · §38) ── */}
      {step === 3 && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">How it gets built</CardTitle>
              <CardDescription>
                Every push to {branch || "main"} runs this. You can change it later on the Pipeline tab.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setTemplate(t.id);
                    setTemplateTouched(true);
                    setProposal(null);
                    setUseProposal(false);
                  }}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    template === t.id ? "border-primary/60 bg-primary/5" : "border-border/60 hover:border-primary/40",
                  )}
                >
                  <div className="flex items-center gap-2 text-sm">
                    {t.title}
                    {!templateTouched && detection?.recommendedTemplate === t.id && (
                      <Badge variant="outline" className="border-emerald-500 text-[10px] text-emerald-500">
                        suggested
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{t.summary}</div>
                </button>
              ))}
            </CardContent>
          </Card>

          {/* §38 — the model proposes, the schema decides, the user reads the diff */}
          {!skippedSource && (
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-sm">Tailor it to this repository</CardTitle>
                  <CardDescription>
                    The workspace model proposes changes to the {template} pipeline. You see exactly what it changed
                    before anything is saved.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" disabled={generateM.isPending} onClick={propose}>
                  {generateM.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {proposal ? "Try again" : "Propose"}
                </Button>
              </CardHeader>

              {proposal && (
                <CardContent className="space-y-3">
                  {proposal.source === "model" ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                        Proposed by {proposal.model?.name ?? "the workspace model"}, against the {proposal.template}{" "}
                        template.
                      </div>
                      <PipelineDiffList
                        diff={proposal.diff}
                        emptyText="The model proposed the template unchanged."
                      />
                      {proposal.notes.length > 0 && (
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {proposal.notes.map((note) => (
                            <li key={note}>• {note}</li>
                          ))}
                        </ul>
                      )}
                      {proposal.warnings.length > 0 && (
                        <ul className="space-y-1 text-xs text-amber-500">
                          {proposal.warnings.map((warning) => (
                            <li key={warning} className="flex items-start gap-1.5">
                              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
                              {warning}
                            </li>
                          ))}
                        </ul>
                      )}
                      <label className="flex cursor-pointer items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={useProposal}
                          onChange={(e) => setUseProposal(e.target.checked)}
                          className="accent-primary"
                        />
                        Use this instead of the {proposal.template} template
                      </label>
                    </>
                  ) : (
                    // the assistant being off, unconfigured or wrong is a normal
                    // outcome — the wizard finishes on the template and says so
                    <div className="flex items-start gap-2 text-xs text-muted-foreground">
                      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span>
                        Using the {proposal.template} template — the model was not available
                        {proposal.fallbackReason ? `: ${proposal.fallbackReason}` : "."}
                      </span>
                    </div>
                  )}
                </CardContent>
              )}
            </Card>
          )}

          <div className="flex justify-between">
            <Button variant="outline" size="sm" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button
              size="sm"
              disabled={createM.isPending || generateM.isPending}
              onClick={submit}
            >
              {(createM.isPending || generateM.isPending) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create application
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Detection card ────────────────────────────────────────────────────────

function DetectionCard({
  isPending,
  detection,
  error,
  repo,
  onRetry,
}: {
  isPending: boolean;
  detection: DetectionResult | null;
  error: string | null;
  repo: string;
  onRetry: () => void;
}) {
  if (isPending) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Reading {repo}…
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive/40 bg-destructive/5">
        <CardContent className="flex items-center justify-between gap-3 p-5">
          <div className="flex items-start gap-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span>We could not read {repo}: {error}</span>
          </div>
          <Button size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!detection) return null;

  // detection ran and came back unsure — say so instead of filling boxes with guesses
  if (detection.needsReview) {
    return (
      <Card className="border-amber-500/40 bg-amber-500/5">
        <CardContent className="space-y-2 p-5">
          <div className="flex items-start gap-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              We couldn&apos;t work out how {repo} is built. Fill in the commands below and we will take it
              from there.
            </span>
          </div>
          {(detection.evidence ?? []).length > 0 && (
            <p className="text-xs text-muted-foreground">
              Found: <span className="font-mono">{detection.evidence?.join(", ")}</span>
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-emerald-500/30 bg-emerald-500/5">
      <CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-500" />
          <span className="text-sm">
            Detected <span className="font-medium">{detection.framework}</span>
          </span>
          {detection.packageManager && (
            <Badge variant="outline" className="text-[10px]">
              {detection.packageManager}
            </Badge>
          )}
          {detection.nodeVersion && (
            <Badge variant="outline" className="text-[10px]">
              node {detection.nodeVersion}
            </Badge>
          )}
          {detection.dockerfilePath && (
            <Badge variant="outline" className="border-sky-500 text-[10px] text-sky-500">
              Dockerfile
            </Badge>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {Math.round((detection.confidence ?? 0) * 100)}% confident
          </span>
        </div>
        {(detection.evidence ?? []).length > 0 && (
          <p className="text-xs text-muted-foreground">
            Based on <span className="font-mono">{detection.evidence?.join(", ")}</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 font-mono text-xs"
      />
    </div>
  );
}

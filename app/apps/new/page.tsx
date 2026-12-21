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

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Boxes,
  Check,
  Container,
  Cpu,
  Folder,
  FolderTree,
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
import { Button } from "@/components/ui/button";
import { ChoiceGrid, ChoiceTile, Frame, Panel, PanelHeader, Pill, StatusPill, Widget, confirmEnvironmentAction } from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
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
import { attemptHref } from "@/components/apps/useOpenAttempt";
import { GithubAppConnect, githubAppErrorText } from "@/components/settings/GithubAppConnect";
import { CONNECT_LABELS, OAuthConnect, connectErrorText } from "@/components/settings/OAuthConnect";
import type { ConnectProviderId } from "@/lib/api/endpoints/pipelines";
import { RunPlacement } from "@/components/apps/RunPlacement";
import { RepoFolderBrowser } from "@/components/apps/RepoFolderBrowser";
import {
  NewAppVariables,
  mergeExampleVars,
  filledVars,
  invalidVarKey,
  variablesSummary,
  type WizardVar,
} from "@/components/apps/NewAppVariables";
import { PipelineDiffList } from "@/components/apps/PipelineDiffList";
import {
  useCreateApplication,
  useDeployApplication,
  useDetectRepo,
  useGeneratePipeline,
  useRuntimeCatalog,
} from "@/hooks/api/useApplications";
import { useGitBranches, useGitConnections, useGitRepos } from "@/hooks/api/usePipelines";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import type {
  AppConfig,
  AppEnvSlot,
  AppKind,
  Application,
  DetectionResult,
  DockerfileFacts,
  JavaBuildTool,
  JavaDistribution,
  PipelineProposal,
  PipelineTemplate,
  RepoPackage,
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
 * How a repository becomes something that runs — the three answers the build
 * section used to give through one text field (a Dockerfile path typed or
 * cleared) and a runtime picked two sections further down.
 */
type BuildMethod = "dockerfile" | "image" | "host";

const BUILD_METHODS: { value: BuildMethod; label: string; hint: string }[] = [
  { value: "dockerfile", label: "Repository's Dockerfile", hint: "Its own image, built as written" },
  { value: "image", label: "We build the image", hint: "From the commands below; no Dockerfile needed" },
  { value: "host", label: "Run on the host", hint: "A process under pm2, systemd or your script; no Docker" },
];

/**
 * The server's `NEXT_DEFAULT_START` (ibrahim-service nextjs.ts): a start command
 * that means "run Next's own server". Under `output: 'standalone'` such a command
 * is swapped for the standalone server; anything else is the operator's own.
 */
const NEXT_DEFAULT_START = /^(?:(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+start|(?:npx\s+|pnpm\s+exec\s+)?next\s+start)(?:\s|$)/;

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

// PLAN_13 S3 — two steps, not four. The kind picker that opened the wizard was
// a question detection answers a moment later, and "review configuration" and
// "how it gets built" were two pages of the same confirmation.
const STEPS = ["Pick the source", "Confirm & deploy"];

// The server's own grammar for an image name and a tag (applications/schemas.ts).
// Checked here only so Continue can say no before a round trip does.
const IMAGE_RE = /^[a-z0-9][a-z0-9._-]*(:[0-9]{1,5})?(\/[a-z0-9][a-z0-9._-]*)*$/;
const IMAGE_TAG_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

export default function NewApplicationPage() {
  const router = useRouter();
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [step, setStep] = useState(0);

  // step 1
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [kind, setKind] = useState<AppKind>("web");
  const [kindTouched, setKindTouched] = useState(false);

  // step 2
  const [connectionId, setConnectionId] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [repoSearch, setRepoSearch] = useState("");
  const [skippedSource, setSkippedSource] = useState(false);
  // an image somebody else already built — no repository, nothing to detect
  const [sourceMode, setSourceMode] = useState<"repo" | "image">("repo");
  const [image, setImage] = useState("");
  const [imageTag, setImageTag] = useState("");

  // step 3
  const [detection, setDetection] = useState<DetectionResult | null>(null);
  const [detectFailed, setDetectFailed] = useState<string | null>(null);
  const [installCommand, setInstallCommand] = useState("");
  const [buildCommand, setBuildCommand] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [port, setPort] = useState("");
  // facts read off the repository rather than guesses, so they are prefilled
  // even when the commands are not; blank follows detection
  const [javaVersion, setJavaVersion] = useState("");
  const [pythonVersion, setPythonVersion] = useState("");
  const [javaDistribution, setJavaDistribution] = useState<JavaDistribution | "">("");
  const [healthPath, setHealthPath] = useState("");
  const [rootDir, setRootDir] = useState("");
  // the repository's own Dockerfile; blank means "build it for me"
  const [dockerfilePath, setDockerfilePath] = useState("");
  const [dockerContext, setDockerContext] = useState("");
  // The folder list comes from the detect at the repository root. A detect
  // inside a folder returns none, so it is kept here — keyed by repo — or the
  // picker would vanish the moment a folder was picked.
  const [repoPackages, setRepoPackages] = useState<{
    repo: string;
    items: RepoPackage[];
    other: string[];
    truncated: boolean;
  } | null>(null);
  const [showOtherFolders, setShowOtherFolders] = useState(false);
  const [browseFolders, setBrowseFolders] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  // set once somebody answers the target question themselves — "Decide later"
  // included — so the workspace default never overrides a deliberate choice
  const [targetTouched, setTargetTouched] = useState(false);
  // PLAN_13 S1 — the HOW half of the placement question. `container` is the
  // default and what every application created before PLAN_13 reads as.
  const [placement, setPlacement] = useState<AppConfig>({ runtime: "container" });
  const [withStaging, setWithStaging] = useState(false);
  const [withDev, setWithDev] = useState(false);
  // variables ride in the create request — nothing is stored before Create
  const [vars, setVars] = useState<WizardVar[]>([]);

  // step 4 (R5)
  const [template, setTemplate] = useState<PipelineTemplate>("simple");
  const [templateTouched, setTemplateTouched] = useState(false);
  const [proposal, setProposal] = useState<PipelineProposal | null>(null);
  const [useProposal, setUseProposal] = useState(false);

  const connectionsQuery = useGitConnections();
  const connections = connectionsQuery.data?.items ?? [];
  const reposQuery = useGitRepos(connectionId, repoSearch || undefined);
  const branchesQuery = useGitBranches(connectionId, repo);
  const targets = useDeployTargets({ limit: 100 }).data?.items ?? [];
  // The workspace default (else the only target) is preselected HERE, not by the
  // picker: the picker sits inside a collapsed "Change" row and is not mounted
  // until opened, so the summary used to say "Nowhere to deploy yet" while a
  // default existed. Same rule as DeployTargetPicker / resolveDefaultTargetId.
  const defaultTargetId =
    (targets.find((t) => t.isDefault) ?? (targets.length === 1 ? targets[0] : null))?.id ?? null;
  useEffect(() => {
    if (targetTouched || targetId || !defaultTargetId) return;
    setTargetId(defaultTargetId);
  }, [targetTouched, targetId, defaultTargetId]);
  // Back from "Connect with GitHub": pick the connection it just made, so the
  // repository list is the next thing on screen. Params dropped so a reload is quiet.
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("github_app");
    const error = url.searchParams.get("github_app_error");
    if (!outcome && !error) return;
    const connection = url.searchParams.get("connection");
    if (error) toast.error(githubAppErrorText(error));
    else if (outcome === "connected" && connection) {
      toast.success("GitHub connected — pick a repository");
      // one-shot read of the redirect GitHub sent us back on, after mount (SSR has no URL)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConnectionId(connection);
    } else if (outcome === "requested") {
      toast.success("Install requested — an owner of that GitHub organization has to approve it");
    }
    for (const k of ["github_app", "github_app_error", "connection"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  }, []);

  // Back from "Connect with GitLab / Bitbucket" (docs/CONNECT_APPS.md §4): same, for the OAuth flow.
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("connect");
    const error = url.searchParams.get("connect_error");
    if (!outcome && !error) return;
    const provider = url.searchParams.get("provider");
    const connection = url.searchParams.get("connection");
    if (error) toast.error(connectErrorText(error, provider));
    else if (connection) {
      toast.success(`${CONNECT_LABELS[provider as ConnectProviderId] ?? "Git provider"} connected — pick a repository`);
      // one-shot read of the redirect the provider sent us back on, after mount (SSR has no URL)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConnectionId(connection);
    }
    for (const k of ["connect", "connect_error", "provider", "connection"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  }, []);

  const runtimeCatalog = useRuntimeCatalog();
  const detectM = useDetectRepo();
  const createM = useCreateApplication();
  const deployM = useDeployApplication();
  // set once the application exists: the buttons stay off until the page leaves,
  // so a second press can never create it twice
  const [leaving, setLeaving] = useState(false);
  const generateM = useGeneratePipeline();

  const repos = useMemo(() => reposQuery.data?.items ?? [], [reposQuery.data]);
  const branches = branchesQuery.data?.items ?? [];

  const packages = repoPackages?.repo === repo ? repoPackages.items : [];
  const otherFolders = repoPackages?.repo === repo ? repoPackages.other : [];
  const packagesTruncated = repoPackages?.repo === repo ? repoPackages.truncated : false;
  const pickFolder = (path: string) => {
    setRootDir(path);
    setBrowseFolders(false);
    runDetect(path);
  };

  const applyDetection = (d: DetectionResult) => {
    setDetection(d);
    setDetectFailed(null);
    setRootDir(d.rootDir ?? "");
    setDockerfilePath(d.dockerfilePath ?? "");
    setDockerContext(d.dockerContext ?? "");
    setJavaVersion(d.javaVersion ?? "");
    setPythonVersion(d.pythonVersion ?? "");
    setHealthPath(d.healthPath ?? "");
    // the names the repo's .env.example lists — never its values
    setVars((prev) => mergeExampleVars(prev, d.envExample, !!repo));
    if (!d.rootDir)
      setRepoPackages({
        repo,
        items: d.packages ?? [],
        other: d.otherFolders ?? [],
        truncated: d.packagesTruncated ?? false,
      });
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

  /**
   * Switching build tool is three commands changing together. The test command
   * travels inside the detection, so that is rewritten too — otherwise a Gradle
   * build would still run `mvn test`.
   */
  const pickJavaTool = (tool: JavaBuildTool) => {
    const option = detection?.javaBuildOptions?.find((o) => o.tool === tool);
    if (!detection || !option) return;
    setDetection({ ...detection, framework: option.framework, testCommand: option.testCommand, javaBuildTool: tool });
    setBuildCommand(option.buildCommand ?? "");
    setStartCommand(option.startCommand ?? "");
    // a pipeline proposed for the other tool is not a proposal for this one
    setProposal(null);
    setUseProposal(false);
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
    setStep(1);
    if (!skippedSource) runDetect();
  };

  const fromImage = sourceMode === "image";

  const appConfig = (): AppConfig =>
    fromImage ? imageConfig() : repoConfig();

  // Nothing is built, so nothing about building is sent: a stale build command
  // from an earlier repository attempt would describe an image nobody makes.
  const imageConfig = (): AppConfig => ({
    runtime: "container",
    image: image.trim(),
    imageTag: imageTag.trim() || "latest",
    port: port.trim() ? Number(port) : null,
  });

  const repoConfig = (): AppConfig => ({
    ...placement,
    installCommand: installCommand.trim() || null,
    buildCommand: buildCommand.trim() || null,
    startCommand: startCommand.trim() || null,
    port: port.trim() ? Number(port) : null,
    rootDir: rootDir.trim() || undefined,
    // "" (not null) when the reader cleared a detected Dockerfile: null would
    // fall back to detection and bring it straight back
    dockerfilePath: dockerfilePath.trim() || (detection?.dockerfilePath ? "" : null),
    dockerContext: dockerfilePath.trim() ? dockerContext.trim() : null,
    nodeVersion: detection?.nodeVersion ?? null,
    javaVersion: javaVersion.trim() || null,
    javaDistribution: javaDistribution || null,
    pythonVersion: pythonVersion || null,
    // the server wants a path; "health" typed without its slash still means one
    healthPath: healthPath.trim() ? `/${healthPath.trim().replace(/^\/+/, "")}` : null,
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

  /**
   * The application exists: start its first deploy and open that attempt. Backing
   * out, an approval gate or a refused deploy still leaves an application behind,
   * so each of those lands on its deployments list instead.
   */
  const finish = async (created: Application, deploy: boolean) => {
    const list = `/apps/${created.id}/deployments`;
    const environment = created.environments?.find((e) => e.slot === "production") ?? null;
    if (!deploy || !environment) {
      router.push(list);
      return;
    }
    const confirmEnvironment = await confirmEnvironmentAction(environment, {
      title: `Deploy ${created.name} to ${environment.name}?`,
      description: `${created.name} is created. This starts its first deploy — cancel to deploy it later.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) {
      router.push(list);
      return;
    }
    try {
      const result = await deployM.mutateAsync({
        id: created.id,
        body: { environmentId: environment.id, ...(confirmEnvironment ? { confirmEnvironment } : {}) },
      });
      if (result.phase === "awaiting_approval") toast.info("Sent for approval — approve it on the overview to release");
      router.push(attemptHref(created.id, result) ?? list);
    } catch (err) {
      toast.error(
        `The application was created, but its first deploy did not start: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      );
      router.push(list);
    }
  };

  const submit = (deploy: boolean) => {
    if (!name.trim() || creating) return;
    const badKey = invalidVarKey(vars);
    if (badKey) {
      toast.error(`"${badKey}" is not a valid variable name`);
      return;
    }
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
        detected: fromImage ? undefined : (detection ?? undefined),
        config: appConfig(),
        vars: filledVars(vars),
        ...(fromImage || skippedSource || !repo
          ? {}
          : { source: { connectionId, repo, defaultBranch: branch || "main" } }),
      },
      {
        onSuccess: (created) => {
          setLeaving(true);
          const accepted = useProposal && proposal?.source === "model" ? proposal : null;
          if (!accepted || !created.projectId) {
            void finish(created, deploy);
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
                // without the reviewed pipeline a deploy would build something else
                void finish(created, deploy && !err);
              },
            },
          );
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create"),
      },
    );
  };

  const creating = createM.isPending || generateM.isPending || leaving;
  // a first deploy needs somewhere to run and something to run
  const canDeploy = !!targetId && (fromImage || (!skippedSource && !!repo));

  const canLeaveStep1 = name.trim().length > 0;
  const imageValid =
    IMAGE_RE.test(image.trim()) && (!imageTag.trim() || IMAGE_TAG_RE.test(imageTag.trim()));
  const canLeaveStep2 = fromImage ? imageValid : skippedSource || (!!connectionId && !!repo);
  // only ever used to preview a generated deploy script, so a rough slug is
  // enough — the server assigns the real one
  const slugPreview = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
  const runtimeLabel: Record<string, string> = {
    container: "as a container",
    // a recipe nobody picked is the server's to choose from the start command,
    // so there is no name to print until somebody picks one
    script: placement.scriptRecipe ? `as a process on the host (${placement.scriptRecipe})` : "as a process on the host",
    static: "as static files",
    managed: "by the provider",
  };

  // Read off the state the two controls already keep, not stored beside it: the
  // runtime picker below and this one must never disagree.
  const buildMethod: BuildMethod | null =
    placement.runtime === "script"
      ? "host"
      : (placement.runtime ?? "container") === "container"
        ? dockerfilePath.trim()
          ? "dockerfile"
          : "image"
        : null;
  const pickedTarget = targets.find((t) => t.id === targetId) ?? null;
  // no target yet constrains nothing, as in RunPlacement
  const hostAllowed =
    !pickedTarget ||
    !runtimeCatalog.data ||
    (runtimeCatalog.data.byTarget[pickedTarget.type] ?? ["container"]).includes("script");
  const pickBuildMethod = (next: BuildMethod) => {
    if (next === "host") {
      // a host release is never an image, so a Dockerfile left in the field
      // would only describe a build that does not happen
      setDockerfilePath("");
      // the recipe stays unpicked: the server chooses it from the start command
      // (pm2 for Node, a venv for Python, a unit for a jar), as RunPlacement does
      setPlacement((p) => ({ ...p, runtime: "script" }));
    } else {
      setDockerfilePath(next === "dockerfile" ? detection?.dockerfilePath || dockerfilePath.trim() || "Dockerfile" : "");
      setPlacement((p) => ({ ...p, runtime: "container", scriptRecipe: undefined, deployScript: undefined }));
    }
    setProposal(null);
    setUseProposal(false);
  };

  // nextjs.ts `nextStandaloneOf`, and only where it applies: a repository's own
  // Dockerfile decides how its image starts, standalone or not
  const standaloneDetected = detection?.framework === "nextjs" && detection.nextStandalone === true;
  const standaloneStart = !startCommand.trim() || NEXT_DEFAULT_START.test(startCommand.trim());
  const runsStandalone = standaloneDetected && standaloneStart && buildMethod !== "dockerfile";
  const standaloneNote = !standaloneDetected
    ? null
    : buildMethod === "dockerfile"
      ? "next.config sets output: 'standalone'. The Dockerfile decides how the image starts, so it is used as written."
      : standaloneStart
        ? "next.config sets output: 'standalone', so the start command is replaced by the standalone server (.next/standalone/server.js), with .next/static and public copied in and the server bound to 0.0.0.0. It brings its own node_modules, so nothing is installed where it runs."
        : "next.config sets output: 'standalone', but this start command is your own, so it runs as written and the standalone server is not used.";

  // A committed Dockerfile owns install, build and start, so the wizard shows what
  // it says instead of three boxes the build would ignore. What detection read is
  // only shown for the file it read — a path typed by hand has not been read yet.
  const usesOwnDockerfile = buildMethod === "dockerfile";
  const dockerfileShown =
    usesOwnDockerfile && detection?.dockerfilePath && dockerfilePath.trim() === detection.dockerfilePath
      ? (detection.dockerfile ?? null)
      : null;
  // the readiness check dials this port: a process listening anywhere else is a
  // rollout that times out with the app healthy the whole time
  const exposed = dockerfileShown?.port ?? null;
  const portHint: { hint?: string; warn?: boolean } =
    exposed && port.trim() && Number(port.trim()) !== exposed
      ? { hint: `The Dockerfile exposes ${exposed}; the health check will wait on ${port.trim()}`, warn: true }
      : exposed
        ? { hint: `EXPOSE ${exposed} in the Dockerfile` }
        : port.trim()
          ? { hint: `The app must listen on ${port.trim()} on 0.0.0.0` }
          : {};

  const placementSummary = targetId
    ? `Deploys to ${targets.find((t) => t.id === targetId)?.name ?? "the selected target"} ${
        runtimeLabel[placement.runtime ?? "container"]
      }`
    : "Nowhere to deploy yet — pick where and how it runs";

  return (
    <div className="@container w-full p-3 sm:p-4 space-y-4">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Applications
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New Application</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Connect a repository and we work out how to build and run it — or run an image that already exists.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-1.5">
        {STEPS.map((label, i) => (
          <div key={label} className="flex items-center gap-1.5">
            <button
              onClick={() => i < step && setStep(i)}
              disabled={i > step}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1 text-xs transition-colors duration-200",
                i === step && "bg-elev-3 text-foreground",
                i < step && "cursor-pointer text-fg-subtle hover:text-foreground",
                i > step && "text-fg-subtle/60"
              )}
            >
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full tabular-nums text-[11px]",
                  i < step ? "bg-ok/12 text-ok" : "bg-elev-2 text-fg-subtle"
                )}
              >
                {i < step ? <Check className="size-2.5" /> : i + 1}
              </span>
              {label}
            </button>
            {i < STEPS.length - 1 && <span className="text-fg-subtle/60">›</span>}
          </div>
        ))}
      </div>

      {/* ── Step 1: connect the repository ── */}
      {step === 0 && (
        <Frame crumbs={[workspace?.slug ?? "workspace", "apps", "New application"]} bodyClassName="space-y-5">
          <ChoiceGrid label="What are you deploying?">
            {(
              [
                { id: "repo", icon: GitBranch, title: "Build from a repository", hint: "We read it, build an image and deploy it" },
                { id: "image", icon: Container, title: "Run an existing image", hint: "Debezium, a database, anything already built" },
              ] as const
            ).map((option) => (
              <ChoiceTile
                key={option.id}
                icon={<option.icon />}
                title={option.title}
                hint={option.hint}
                selected={sourceMode === option.id}
                onSelect={() => setSourceMode(option.id)}
              />
            ))}
          </ChoiceGrid>

          <div>
            <PanelHeader
              title={fromImage ? "Which image?" : "Where does the code live?"}
              className="text-[13px]"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {fromImage
                ? "Nothing is built. Each deploy pulls the tag and runs it on the target you pick next."
                : "We read the repository to work out how to build it. Nothing is cloned or run."}
            </p>
          </div>

          {fromImage ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label="Image"
                  value={image}
                  onChange={(v) => {
                    setImage(v);
                    // the last path segment is the name people would have typed
                    if (!nameTouched && IMAGE_RE.test(v.trim())) setName(prettyName(v.trim()));
                  }}
                  placeholder="quay.io/debezium/connect"
                  className="sm:col-span-2"
                />
                <Field label="Tag" value={imageTag} onChange={setImageTag} placeholder="latest" />
              </div>
              {image.trim() && !imageValid && (
                <p className="text-[11px] text-warn">
                  The image name goes without its tag — lowercase, e.g. registry.example.com/team/app — and the
                  tag in its own box.
                </p>
              )}
              <p className="text-[11px] text-fg-subtle">
                A private image must already be pullable from the target: the platform&apos;s own registry
                credentials are not used for an image it did not build.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
            {!connectionsQuery.isLoading && !connections.some((c) => c.authType === "app") && (
              <GithubAppConnect compact returnTo="/apps/new" />
            )}
            {/* GitLab / Bitbucket: shown only once the server has an OAuth application */}
            {!connectionsQuery.isLoading && !connections.some((c) => c.provider === "gitlab" && c.authType === "oauth") && (
              <OAuthConnect compact provider="gitlab" returnTo="/apps/new" />
            )}
            {!connectionsQuery.isLoading && !connections.some((c) => c.provider === "bitbucket" && c.authType === "oauth") && (
              <OAuthConnect compact provider="bitbucket" returnTo="/apps/new" />
            )}
            <QueryState
              isLoading={connectionsQuery.isLoading}
              isError={connectionsQuery.isError}
              error={connectionsQuery.error}
              isEmpty={connections.length === 0}
              emptyIcon={GitBranch}
              emptyTitle="No git connection yet"
              emptyText="Connect GitHub above, or add a GitHub, GitLab or Bitbucket token in Settings, then come back."
              className="py-8"
            >
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <span className="text-xs text-fg-subtle">Connection</span>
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
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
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
                      <div className="max-h-64 space-y-0.5 overflow-y-auto rounded-lg border border-border bg-elev-2 p-1">
                        {repos.map((r) => (
                          <button
                            key={r.id}
                            onClick={() => {
                              setRepo(r.fullName);
                              setBranch(r.defaultBranch);
                              // the repository name is the name people would have
                              // typed; asking first meant asking with no context
                              if (!nameTouched) setName(prettyName(r.fullName));
                            }}
                            className={cn(
                              "flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors duration-200",
                              repo === r.fullName
                                ? "bg-elev-3 text-foreground"
                                : "text-muted-foreground hover:bg-elev-3 hover:text-foreground"
                            )}
                          >
                            {r.private && <Lock className="size-3 shrink-0 text-fg-subtle" />}
                            <span className="truncate">{r.fullName}</span>
                            <span className="ml-auto shrink-0 text-[11px] text-fg-subtle">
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
                    <span className="text-xs text-fg-subtle">Branch</span>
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
            </div>
          )}

            {/* Named last, and prefilled from the repository: asking for a name
                before knowing which repo it is was a question with no context. */}
            <div className="space-y-1.5">
              <span className="text-xs text-fg-subtle">Application name</span>
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(true);
                }}
                onKeyDown={(e) => e.key === "Enter" && canLeaveStep1 && canLeaveStep2 && goToReview()}
                placeholder="e.g. Checkout API"
                className="h-8 text-xs"
              />
            </div>

            <div className="flex items-center justify-between">
              {fromImage ? (
                <span />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSkippedSource(true);
                    setRepo("");
                    setStep(1);
                  }}
                >
                  Skip — connect later
                </Button>
              )}
              <Button
                size="sm"
                className="cta"
                disabled={!canLeaveStep2 || !canLeaveStep1}
                onClick={() => {
                  if (fromImage) {
                    // no repository, so no detection: straight to the review
                    setSkippedSource(true);
                    setRepo("");
                    setDetection(null);
                    setDetectFailed(null);
                    if (!kindTouched) setKind("docker");
                    setPlacement((p) => ({ ...p, runtime: "container" }));
                    setStep(1);
                    return;
                  }
                  setSkippedSource(false);
                  goToReview();
                }}
              >
                Continue
              </Button>
            </div>
        </Frame>
      )}

      {/* ── Step 2: confirm & deploy ──
          PLAN_13 S3. This used to be two steps ("review configuration", "how it
          gets built") on top of a kind picker that step two's detection then
          answered again. It is one page of SENTENCES now: everything detection
          worked out, stated in a line, each with its own Change. A beginner reads
          four lines and presses Create; an operator opens the one that is wrong.
          Nothing was removed — every control is still here, one click in. */}
      {step === 1 && (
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

          {detection && !detection.monorepo && packages.length === 0 && !!connectionId && !!repo && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <FolderTree className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="flex-1">
                  {rootDir.trim() ? `Deploying the ${rootDir.trim()} folder.` : "Deploying from the repository root."}
                </span>
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setBrowseFolders((v) => !v)}>
                  {browseFolders ? "Hide folders" : "Pick another folder"}
                </Button>
              </div>
              {browseFolders && (
                <RepoFolderBrowser
                  connectionId={connectionId}
                  repo={repo}
                  gitRef={branch || detection.ref || "main"}
                  current={rootDir.trim()}
                  onPick={pickFolder}
                />
              )}
            </div>
          )}

          {(detection?.monorepo || packages.length > 0) && (
            <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
              <div className="flex items-start gap-2 text-[13px] text-foreground">
                <FolderTree className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                <span>
                  {rootDir.trim() && detection && !detection.monorepo
                    ? `Deploying the ${rootDir.trim()} folder of this repository.`
                    : (detection?.monorepoNote ?? "This repository holds several packages.")}
                </span>
              </div>
              {detection?.workspace && (
                <div className="text-[11px] text-fg-subtle">
                  Part of a {detection.workspace.packageManager ?? "node"} workspace
                  {detection.workspace.tool ? ` built with ${detection.workspace.tool}` : ""} — dependencies install
                  from the repository root, and the build includes the packages this one imports.
                </div>
              )}
              {packages.length > 0 ? (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {packages.map((p) => {
                    const active = rootDir.trim() === p.path;
                    return (
                      <button
                        key={p.path}
                        disabled={detectM.isPending}
                        onClick={() => pickFolder(p.path)}
                        className={cn(
                          "flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors duration-200",
                          active
                            ? "border-primary/60 bg-elev-3 text-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground",
                          !p.deployable && !active && "opacity-60",
                        )}
                      >
                        <Folder className="size-3.5 shrink-0 text-fg-subtle" />
                        <span className="min-w-0 flex-1 truncate">{p.path}</span>
                        <span className="shrink-0 text-[11px] text-fg-subtle">
                          {p.deployable ? (p.framework ?? p.language ?? "app") : "library"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {(otherFolders.length > 0 || packagesTruncated || !!connectionId) && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-fg-subtle">
                    {packagesTruncated && <span>Only the first 60 folders were checked.</span>}
                    {otherFolders.length > 0 && (
                      <button
                        type="button"
                        className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        onClick={() => setShowOtherFolders((v) => !v)}
                      >
                        {showOtherFolders ? "Hide" : "Show"} {otherFolders.length} other folder
                        {otherFolders.length === 1 ? "" : "s"} with nothing recognized
                      </button>
                    )}
                    {!!connectionId && !!repo && (
                      <button
                        type="button"
                        className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        onClick={() => setBrowseFolders((v) => !v)}
                      >
                        {browseFolders ? "Hide folder browser" : "Not listed? Browse all folders"}
                      </button>
                    )}
                  </div>
                  {showOtherFolders && otherFolders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {otherFolders.map((f) => (
                        <button
                          key={f}
                          type="button"
                          disabled={detectM.isPending}
                          onClick={() => pickFolder(f)}
                          className={cn(
                            "flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
                            rootDir.trim() === f
                              ? "border-primary/60 bg-elev-3 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground",
                          )}
                        >
                          <Folder className="size-3 shrink-0 text-fg-subtle" />
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                  {browseFolders && !!connectionId && !!repo && (
                    <RepoFolderBrowser
                      connectionId={connectionId}
                      repo={repo}
                      gitRef={branch || detection?.ref || "main"}
                      current={rootDir.trim()}
                      onPick={pickFolder}
                    />
                  )}
                </div>
              )}
              {packages.length === 0 && (
                (detection?.monorepoPackages ?? []).length > 0 && (
                  <div className="text-[11px] text-fg-subtle">
                    Workspaces:{" "}
                    <span className="text-muted-foreground">{detection?.monorepoPackages?.join(", ")}</span>
                  </div>
                )
              )}
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1.5">
                  <span className="text-xs text-fg-subtle">
                    {packages.length > 0 ? "Or type a folder" : "Root directory"}
                  </span>
                  <Input
                    value={rootDir}
                    onChange={(e) => setRootDir(e.target.value)}
                    placeholder="apps/web"
                    className="h-8 text-xs"
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={detectM.isPending || rootDir.trim() === (detection?.rootDir ?? "")}
                  onClick={() => runDetect(rootDir.trim())}
                >
                  Detect again
                </Button>
              </div>
            </div>
          )}

          <Frame crumbs={[workspace?.slug ?? "workspace", "apps", "new application", "Review"]}>
            <div>
              <PanelHeader title="Ready to create" className="text-[13px]" />
              <p className="mt-1 text-xs text-muted-foreground">Check each line. Change anything that looks wrong.</p>
            </div>
            <div className="divide-y divide-border">
              {fromImage && (
                <Reveal
                  summary={`Runs ${image.trim()}:${imageTag.trim() || "latest"}${
                    port.trim() ? `, listening on port ${port.trim()}` : ", publishing no port"
                  }`}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label="Image"
                      value={image}
                      onChange={setImage}
                      placeholder="quay.io/debezium/connect"
                      className="sm:col-span-2"
                    />
                    <Field label="Tag" value={imageTag} onChange={setImageTag} placeholder="latest" />
                    <Field label="Port" value={port} onChange={setPort} placeholder="none" />
                    <p className="text-[11px] text-fg-subtle sm:col-span-2">
                      Leave the port empty for something that listens on nothing — a worker, a connector. With
                      a port, it is published on the host and checked after every deploy. The variables below
                      are passed into the container.
                    </p>
                  </div>
                </Reveal>
              )}

              {!fromImage && (
              <Reveal
                summary={
                  buildMethod === "dockerfile"
                    ? `Built from the repository's ${dockerfilePath.trim()}${
                        dockerContext.trim() ? `, inside ${dockerContext.trim()}` : ""
                      }${dockerfileShown?.start ? `, runs ${dockerfileShown.start}` : ""}`
                    : buildCommand.trim() || startCommand.trim() || runsStandalone
                    ? `${KINDS.find((k) => k.value === kind)?.label ?? "App"}, built with ${
                        buildCommand.trim() || "no build step"
                      } and started ${
                        runsStandalone
                          ? "as the Next.js standalone server"
                          : `with ${startCommand.trim() || "its default command"}`
                      }${buildMethod === "host" ? " as a process on the host" : ""}`
                    : "How to build and start it — we could not work this out"
                }
                warn={!dockerfilePath.trim() && !buildCommand.trim() && !startCommand.trim()}
              >
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-xs text-fg-subtle">How is it built?</p>
                    <ChoiceGrid columns={3} label="How is it built?">
                      {BUILD_METHODS.map((m) => {
                        const blocked = m.value === "host" && !hostAllowed;
                        return (
                          <ChoiceTile
                            key={m.value}
                            title={m.label}
                            hint={
                              m.value === "dockerfile" && !detection?.dockerfilePath
                                ? "None found in this repository; name one"
                                : blocked
                                  ? undefined
                                  : m.hint
                            }
                            note={blocked ? `A ${pickedTarget?.type} target cannot run a host process` : undefined}
                            selected={buildMethod === m.value}
                            disabled={blocked}
                            onSelect={() => pickBuildMethod(m.value)}
                          />
                        );
                      })}
                    </ChoiceGrid>
                    {standaloneNote && <p className="mt-2 text-[11px] text-fg-subtle">{standaloneNote}</p>}
                  </div>
                  <div>
                    <p className="mb-2 text-xs text-fg-subtle">What kind of application is this?</p>
                    <ChoiceGrid columns={3} label="What kind of application is this?">
                      {KINDS.map((k) => (
                        <ChoiceTile
                          key={k.value}
                          icon={<k.icon />}
                          title={k.label}
                          hint={k.hint}
                          selected={kind === k.value}
                          onSelect={() => {
                            setKind(k.value);
                            setKindTouched(true);
                          }}
                        />
                      ))}
                    </ChoiceGrid>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">

              {usesOwnDockerfile ? (
                <DockerfileSummary path={dockerfilePath.trim()} facts={dockerfileShown} />
              ) : (
                <>
                  <Field label="Install command" value={installCommand} onChange={setInstallCommand} placeholder="npm install" />
                  <Field
                    label="Build command"
                    value={buildCommand}
                    onChange={setBuildCommand}
                    placeholder="no build step"
                    {...scriptHint(buildCommand, detection?.scripts)}
                  />
                  <Field
                    label="Start command"
                    value={startCommand}
                    onChange={setStartCommand}
                    placeholder="npm run start"
                    {...scriptHint(startCommand, detection?.scripts)}
                  />
                </>
              )}
              <Field
                label="Port"
                value={port}
                onChange={setPort}
                placeholder="3000"
                {...portHint}
              />
              {(detection?.language === "java" || javaVersion.trim()) && (
                <>
                  <PickField
                    label="Java version"
                    value={javaVersion.trim()}
                    onChange={setJavaVersion}
                    unset="Default (21)"
                    options={versionOptions(JAVA_VERSIONS, javaVersion.trim(), detection?.javaVersion).map((v) => ({
                      value: v,
                      label: v === detection?.javaVersion ? `${v} — from the repository` : v,
                    }))}
                  />
                  {(detection?.javaBuildOptions?.length ?? 0) > 0 && (
                    <PickField
                      label="Build tool"
                      value={detection?.javaBuildTool ?? ""}
                      onChange={(v) => pickJavaTool(v as JavaBuildTool)}
                      options={(detection?.javaBuildOptions ?? []).map((o) => ({
                        value: o.tool,
                        label: `${JAVA_TOOL_LABELS[o.tool]}${o.present ? "" : " — not in this repository"}`,
                      }))}
                    />
                  )}
                  <PickField
                    label="JDK"
                    value={javaDistribution}
                    onChange={(v) => setJavaDistribution(v as JavaDistribution | "")}
                    unset="Eclipse Temurin (default)"
                    options={JAVA_DISTRIBUTIONS}
                    hint={dockerfilePath.trim() ? "Not used: this repository's Dockerfile picks its own image." : undefined}
                  />
                </>
              )}
              {(detection?.language === "python" || pythonVersion) && (
                <PickField
                  label="Python version"
                  value={pythonVersion}
                  onChange={setPythonVersion}
                  unset="Default (3.12)"
                  options={versionOptions(PYTHON_VERSIONS, pythonVersion, detection?.pythonVersion).map((v) => ({
                    value: v,
                    label: v === detection?.pythonVersion ? `${v} — from the repository` : v,
                  }))}
                />
              )}
              <Field label="Health check path" value={healthPath} onChange={setHealthPath} placeholder="/health" />
              <div className="flex items-end gap-2 sm:col-span-2">
                <Field
                  label="Root directory"
                  value={rootDir}
                  onChange={setRootDir}
                  placeholder="repository root"
                  className="flex-1"
                />
                {/* typing a folder here used to only store it: the stack stayed
                    whatever the repository root looked like */}
                {!skippedSource && !fromImage && repo && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={detectM.isPending || rootDir.trim() === (detection?.rootDir ?? "")}
                    onClick={() => runDetect(rootDir.trim())}
                  >
                    {detectM.isPending ? "Detecting…" : "Detect again"}
                  </Button>
                )}
              </div>
              {buildMethod !== "host" && (
                <>
                  <Field label="Dockerfile" value={dockerfilePath} onChange={setDockerfilePath} placeholder="none — we write one" />
                  <Field
                    label="Build from folder"
                    value={dockerContext}
                    onChange={setDockerContext}
                    placeholder="repository root"
                  />
                </>
              )}
              <p className="text-[11px] text-fg-subtle sm:col-span-2">
                {buildMethod === "host"
                  ? "No image. The commands above run in the build, the result is shipped to the host, and it is started there as a process."
                  : usesOwnDockerfile
                  ? "Install, build and start all come from the Dockerfile, so there are no commands to set here. Pick “We build the image” to build from commands instead."
                  : "No Dockerfile in use. The commands above run, then the result is packaged into an image for you."}
              </p>
                              </div>
                </div>
              </Reveal>
              )}

              {/* PLAN_13 S1 — WHERE it runs and WHAT runs there, the two halves of
                  one question. The workspace default answers the first and
                  `container` the second, so this line usually needs no opening. */}
              <Reveal
                summary={placementSummary}
                warn={!targetId}
              >
                <RunPlacement
                  slug={slugPreview}
                  app={{
                    startCommand: startCommand.trim() || null,
                    installCommand: installCommand.trim() || null,
                    port: port.trim() ? Number(port) : null,
                    pythonVersion: pythonVersion || null,
                    detected: detection ?? undefined,
                  }}
                  value={{ targetId, config: placement }}
                  onChange={(next) => {
                    if (next.targetId !== targetId) setTargetTouched(true);
                    setTargetId(next.targetId);
                    setPlacement(next.config);
                    // a pipeline proposed for a different runtime is not a
                    // proposal for this one
                    setProposal(null);
                    setUseProposal(false);
                  }}
                  allowNone
                />
                {!targetId && (
                  <p className="mt-2 text-[11px] text-warn">
                    Without a target the application is created, but Deploy will refuse until one is set on the
                    Environment tab.
                  </p>
                )}
              </Reveal>

              {!fromImage && (
              <Reveal
                summary={`Builds on every push to ${branch || "main"}, using the ${
                  TEMPLATES.find((t) => t.id === template)?.title ?? template
                } pipeline`}
              >
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">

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
                    "rounded-lg border p-3 text-left transition-colors duration-200",
                    template === t.id
                      ? "border-primary/60 bg-elev-3"
                      : "border-border bg-elev-2 hover:border-border-strong hover:bg-elev-3",
                  )}
                >
                  <div className="flex items-center gap-2 text-[13px] text-foreground">
                    {t.title}
                    {!templateTouched && detection?.recommendedTemplate === t.id && (
                      <StatusPill status="ok">suggested</StatusPill>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{t.summary}</div>
                </button>
              ))}
                              </div>
          {/* §38 — the model proposes, the schema decides, the user reads the diff */}
          {!skippedSource && (
            <Panel>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">Tailor it to this repository</p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">
                    The workspace model proposes changes to the {template} pipeline. You see exactly what it changed
                    before anything is saved.
                  </p>
                </div>
                <Button variant="outline" size="sm" disabled={generateM.isPending} onClick={propose}>
                  {generateM.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  {proposal ? "Try again" : "Propose"}
                </Button>
              </div>

              {proposal && (
                <div className="mt-3 space-y-3">
                  {proposal.source === "model" ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Sparkles className="size-3.5 text-fg-subtle" />
                        Proposed by {proposal.model?.name ?? "the workspace model"}, against the {proposal.template}{" "}
                        template.
                      </div>
                      <PipelineDiffList
                        diff={proposal.diff}
                        emptyText="The model proposed the template unchanged."
                      />
                      {proposal.notes.length > 0 && (
                        <ul className="space-y-1 text-[11px] text-fg-subtle">
                          {proposal.notes.map((note) => (
                            <li key={note}>• {note}</li>
                          ))}
                        </ul>
                      )}
                      {proposal.warnings.length > 0 && (
                        <ul className="space-y-1 text-[11px] text-warn">
                          {proposal.warnings.map((warning) => (
                            <li key={warning} className="flex items-start gap-1.5">
                              <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                              {warning}
                            </li>
                          ))}
                        </ul>
                      )}
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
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
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
                      <span>
                        Using the {proposal.template} template — the model was not available
                        {proposal.fallbackReason ? `: ${proposal.fallbackReason}` : "."}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}

                </div>
              </Reveal>
              )}

              <Reveal
                summary={`Environments: production${withStaging ? " · staging" : ""}${withDev ? " · development" : ""}`}
              >
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-fg-subtle">
                    <input type="checkbox" checked disabled className="accent-primary" />
                    {fromImage ? "Production" : `Production — deploys ${branch || "main"}`}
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
                </div>
              </Reveal>

              <Reveal summary={variablesSummary(vars)} action="Add">
                <NewAppVariables value={vars} onChange={setVars} canBuild={!skippedSource && !!repo} example={detection?.envExample} />
              </Reveal>
            </div>
          </Frame>

          {/* PLAN_6 × PLAN_7 — said once, here, because it is the one thing a user
              would otherwise go looking for a settings page to turn on */}
          <div className="flex items-start gap-2 rounded-lg border border-border bg-elev-2 p-3.5 text-xs text-muted-foreground">
              <Activity className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
              <span>
                Logs, traces and metrics need no setup. Every deploy stamps this application&apos;s identity
                onto the workload, so its output shows up under its own Logs tab and it is monitored as a
                service — from the health check once a domain is live, and from its own telemetry before that.
              </span>
          </div>

          <div className="flex justify-between">
            <Button variant="outline" size="sm" onClick={() => setStep(0)}>
              Back
            </Button>
            <div className="flex items-center gap-2">
              {canDeploy && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={creating || detectM.isPending}
                  onClick={() => submit(false)}
                >
                  Create without deploying
                </Button>
              )}
              <Button
                size="sm"
                className="cta"
                disabled={creating || detectM.isPending}
                onClick={() => submit(canDeploy)}
              >
                {creating && <Loader2 className="size-3.5 animate-spin" />}
                {canDeploy ? "Create and deploy" : "Create application"}
              </Button>
            </div>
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
      <Widget>
        <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-fg-subtle" />
          Reading {repo}…
        </div>
      </Widget>
    );
  }

  if (error) {
    return (
      <Widget>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2 text-[13px] text-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-error" />
            <span className="min-w-0 break-words">We could not read {repo}: {error}</span>
          </div>
          <Button size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </Widget>
    );
  }

  if (!detection) return null;

  // detection ran and came back unsure — say so instead of filling boxes with guesses
  if (detection.needsReview) {
    return (
      <Widget>
        <div className="space-y-2">
          <div className="flex items-start gap-2 text-[13px] text-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
            <span>
              We couldn&apos;t work out how {repo} is built. Fill in the commands below and we will take it
              from there.
            </span>
          </div>
          {(detection.evidence ?? []).length > 0 && (
            <p className="text-[11px] text-fg-subtle">
              Found: <span className="text-muted-foreground">{detection.evidence?.join(", ")}</span>
            </p>
          )}
        </div>
      </Widget>
    );
  }

  return (
    <Widget>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="size-4 text-ok" />
          <span className="text-[13px] text-muted-foreground">
            Detected <span className="font-medium text-foreground">{detection.frameworkLabel ?? detection.framework}</span>
          </span>
          {detection.packageManager && (
            <Pill className="px-2 py-0 text-[11px]">{detection.packageManager}</Pill>
          )}
          {detection.nodeVersion && (
            <Pill className="px-2 py-0 text-[11px] tabular-nums">node {detection.nodeVersion}</Pill>
          )}
          {detection.javaVersion && (
            <Pill className="px-2 py-0 text-[11px] tabular-nums">java {detection.javaVersion}</Pill>
          )}
          {detection.pythonVersion && (
            <Pill className="px-2 py-0 text-[11px] tabular-nums">python {detection.pythonVersion}</Pill>
          )}
          {detection.dockerfilePath && (
            <Pill className="px-2 py-0 text-[11px]">{detection.dockerfilePath.split("/").pop()}</Pill>
          )}
          {detection.framework === "nextjs" && detection.nextStandalone && (
            <Pill className="px-2 py-0 text-[11px]">standalone</Pill>
          )}
          <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">
            {Math.round((detection.confidence ?? 0) * 100)}% confident
          </span>
        </div>
        {(detection.evidence ?? []).length > 0 && (
          <p className="text-[11px] text-fg-subtle">
            Based on <span className="text-muted-foreground">{detection.evidence?.join(", ")}</span>
          </p>
        )}
      </div>
    </Widget>
  );
}

/** The select's stand-in for "nothing chosen": the build then uses the platform default. */
const UNSET = "default";

/** The interpreters a build image exists for, newest first. */
const PYTHON_VERSIONS = ["3.14", "3.13", "3.12", "3.11", "3.10", "3.9"];

/** The long-term-support JDKs, newest first. */
const JAVA_VERSIONS = ["25", "21", "17", "11", "8"];

const JAVA_TOOL_LABELS: Record<JavaBuildTool, string> = { maven: "Maven", gradle: "Gradle" };

/** Temurin is the default and is offered as the unset choice, so it is not repeated here. */
const JAVA_DISTRIBUTIONS: { value: JavaDistribution; label: string }[] = [
  { value: "corretto", label: "Amazon Corretto" },
  { value: "zulu", label: "Azul Zulu" },
  { value: "liberica", label: "BellSoft Liberica" },
];

/** The offered versions, plus whatever is selected or detected when the list does not have it. */
function versionOptions(offered: string[], ...extra: (string | null | undefined)[]): string[] {
  const all = new Set(offered);
  for (const v of extra) if (v) all.add(v);
  const rank = (v: string) => Number(v.split(".").pop());
  return [...all].sort((a, b) => rank(b) - rank(a));
}

/** A labelled select. `unset` adds a first choice that reads back as "". */
function PickField({
  label,
  value,
  onChange,
  options,
  unset,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  unset?: string;
  hint?: string;
}) {
  const items = unset ? [{ value: UNSET, label: unset }, ...options] : options;
  return (
    <div className="space-y-1.5">
      <span className="text-xs text-fg-subtle">{label}</span>
      <Select
        value={value || (unset ? UNSET : null)}
        onValueChange={(v) => onChange(!v || v === UNSET ? "" : v)}
      >
        <SelectTrigger className="h-8 w-full text-xs tabular-nums">
          {/* the trigger would otherwise print the raw value */}
          <SelectValue placeholder="Pick one">
            {(v: string | null) => items.find((i) => i.value === v)?.label ?? v}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value} className="text-xs tabular-nums">
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-[11px] text-fg-subtle">{hint}</p>}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  className,
  hint,
  warn,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  /** one line under the box: where the value came from, or why it is wrong */
  hint?: string;
  warn?: boolean;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <span className="text-xs text-fg-subtle">{label}</span>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 font-mono text-xs"
      />
      {hint && (
        <p className={cn("truncate font-mono text-[11px]", warn ? "text-warn" : "text-fg-subtle")} title={hint}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** What the repository's Dockerfile builds and runs, in place of commands it makes unused. */
function DockerfileSummary({ path, facts }: { path: string; facts: DockerfileFacts | null }) {
  const rows: [string, string | null][] = facts
    ? [
        ["Image", facts.baseImage],
        ["Runs", facts.start],
        ["Exposes", facts.port ? String(facts.port) : null],
        ["Stages", facts.stages > 1 ? `${facts.stages} — only the last one ships` : null],
      ]
    : [];
  return (
    <div className="space-y-2 rounded-md border border-border bg-elev-2 p-3 sm:col-span-2">
      <p className="text-xs text-fg-subtle">
        Built from <span className="font-mono text-muted-foreground">{path}</span>, as written
      </p>
      {facts ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-fg-subtle">{label}</dt>
              <dd className={cn("truncate font-mono", value ? "text-foreground" : "text-fg-subtle")} title={value ?? undefined}>
                {value ?? (label === "Runs" ? "no CMD or ENTRYPOINT — the base image decides" : "—")}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-[11px] text-fg-subtle">Read when the build runs; detect again to see what it says.</p>
      )}
    </div>
  );
}

/**
 * The package.json script a command runs — `npm run build`, `pnpm build`,
 * `npm start` and `yarn test` all name one. Null for anything else (`node
 * server.js`), which is not a script and needs no explaining.
 */
function scriptNameOf(command: string): string | null {
  const m = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)\s*$/.exec(command.trim());
  if (!m) return null;
  const name = m[1]!;
  return ["install", "ci", "i", "add", "exec", "dlx", "x"].includes(name) ? null : name;
}

/** "package.json → tsc -p ." under a command, or a warning when the script it names is not there. */
function scriptHint(
  command: string,
  scripts: Record<string, string> | undefined,
): { hint?: string; warn?: boolean } {
  const name = scriptNameOf(command);
  if (!name || !scripts) return {};
  const body = scripts[name];
  // `scripts` only carries the names detection used, so silence is not proof of absence for others
  if (body) return { hint: `package.json → ${body}` };
  return ["build", "start", "serve", "test"].includes(name)
    ? { hint: `package.json has no "${name}" script`, warn: true }
    : {};
}

/** "org/checkout-api" → "Checkout Api". A starting point, not a decision. */
function prettyName(fullName: string): string {
  const leaf = fullName.split("/").pop() ?? fullName;
  return leaf
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * One line of the confirmation, and the control behind it.
 *
 * The wizard's job at this point is to be READ, not filled in: detection has
 * already answered, and a form of open boxes invites re-typing what is already
 * right. So each decision states itself in a sentence and opens only when
 * somebody disagrees with it.
 */
function Reveal({
  summary,
  warn,
  action = "Change",
  children,
}: {
  summary: string;
  warn?: boolean;
  /** what the closed control says — "Add" where there is nothing to change yet */
  action?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <p className={cn("text-[13px]", warn ? "text-warn" : "text-muted-foreground")}>{summary}</p>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="shrink-0 text-xs text-primary transition-colors hover:text-primary/80"
        >
          {open ? "Done" : action}
        </button>
      </div>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

"use client";

// Deploy from a screen whose main job is something else (a setup sheet, a
// banner): ask first, the same way the Deploy button does. Production asks for
// its name typed back and sends it as `confirmEnvironment`, which the server
// requires from a browser session.

import { confirmEnvironmentAction } from "@/components/ops";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { useApplication, useDeployApplication } from "@/hooks/api/useApplications";
import type { DeployResult, AwaitingApprovalResult } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";

export function useConfirmedDeploy(appId: string) {
  const scope = useAppScope(appId);
  const app = useApplication(appId).data;
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(appId);
  const envs = app?.environments ?? [];
  // the context bar's environment, else what the server defaults to (production, else the first)
  const environment =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;

  /** Asks, deploys, then opens the attempt it started. Null when the reader backed out. */
  async function deploy(
    opts: { description?: string; onSuccess?: (r: DeployResult | AwaitingApprovalResult) => void; onError?: (e: unknown) => void } = {},
  ) {
    const confirmEnvironment = await confirmEnvironmentAction(environment, {
      title: environment ? `Build and deploy to ${environment.name}?` : "Build and deploy?",
      description:
        opts.description ??
        `Builds the latest commit and replaces what ${environment?.name ?? "the environment"} is running now.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) return null;
    return deployM.mutate(
      {
        id: appId,
        body: {
          ...(environment ? { environmentId: environment.id } : {}),
          ...(confirmEnvironment ? { confirmEnvironment } : {}),
        },
      },
      {
        onSuccess: (result) => {
          opts.onSuccess?.(result);
          openAttempt(result);
        },
        onError: opts.onError,
      },
    );
  }

  return { deploy, isPending: deployM.isPending, environment };
}

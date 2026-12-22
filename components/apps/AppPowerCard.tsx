"use client";

// Stop / start each environment's workload without deleting anything.
//
// The state is read from where the app runs (replicas, the Swarm service, the
// container) every time — there is no stored "stopped" flag — so a row that says
// "stopped" means the target says so. A target that cannot be stopped from here
// (Vercel, Railway, a Fleet Agent, a hand-written ssh script) says why instead
// of offering a button that would do nothing.

import { useState } from "react";
import { Loader2, Play, Power, Square } from "lucide-react";
import { Frame, StatusPill, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import { useAppPower, useSetAppPower } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";

export function AppPowerCard({
  appId,
  appName,
  environments,
}: {
  appId: string;
  appName: string;
  environments: AppEnvironment[];
}) {
  return (
    <Frame crumbs={[appName, "settings", "Power"]} bodyClassName="space-y-3">
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <Power className="size-4 shrink-0 text-fg-subtle" />
          Stop or start
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Stopping takes an environment offline but keeps everything — its configuration, variables, domains and
          release history. Start brings it back as it was. A new deploy while stopped does not start it on Kubernetes or
          Swarm; on an ssh host the deploy script starts the container again.
        </p>
      </div>
      {environments.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">This application has no environments yet.</p>
      ) : (
        <div className="divide-y divide-border rounded-md border border-border">
          {environments.map((env) => (
            <PowerRow key={env.id} appId={appId} environment={env} />
          ))}
        </div>
      )}
    </Frame>
  );
}

function PowerRow({ appId, environment }: { appId: string; environment: AppEnvironment }) {
  const powerQuery = useAppPower(appId, environment.id);
  const power = powerQuery.data;
  const setPowerM = useSetAppPower();
  const [confirming, setConfirming] = useState<"stop" | "start" | null>(null);

  const run = (action: "stop" | "start", confirmEnvironment?: string) =>
    setPowerM.mutate(
      { id: appId, action, body: { environmentId: environment.id, confirmEnvironment } },
      {
        onSuccess: (res) => {
          toast.success(res.message);
          setConfirming(null);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : `Could not ${action}`),
      },
    );

  const request = async (action: "stop" | "start") => {
    if (needsConfirmation(environment)) return setConfirming(action);
    const ok = await confirmAction({
      title: action === "start" ? `Start ${environment.name}?` : `Stop ${environment.name}?`,
      description:
        action === "start"
          ? `${environment.name} comes back with its stored scaling.`
          : `${environment.name} stops serving traffic until it is started again. Nothing is deleted.`,
      confirmLabel: action === "start" ? "Start" : "Stop",
      tone: action === "stop" ? "danger" : "default",
    });
    if (ok) run(action);
  };

  const state = power?.state ?? "unknown";
  const action: "stop" | "start" = state === "stopped" ? "start" : "stop";

  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm text-foreground">{environment.name}</span>
          {powerQuery.isLoading ? (
            <Loader2 className="size-3.5 animate-spin text-fg-subtle" />
          ) : (
            <StatusPill
              status={state === "running" ? "ok" : state === "stopped" ? "warn" : "info"}
              className="w-[74px] justify-center"
            >
              {state}
            </StatusPill>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {power && !power.supported ? power.reason : (power?.detail ?? (powerQuery.isError ? "Could not read the target" : ""))}
        </p>
      </div>
      {power?.supported && (
        <Button
          variant="outline"
          size="sm"
          disabled={setPowerM.isPending}
          className={action === "stop" ? "text-error hover:bg-error/12 hover:text-error" : undefined}
          onClick={() => void request(action)}
        >
          {setPowerM.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : action === "stop" ? (
            <Square className="size-3.5" />
          ) : (
            <Play className="size-3.5" />
          )}
          {action === "stop" ? "Stop" : "Start"}
        </Button>
      )}

      <ConfirmEnvironmentDialog
        environment={environment}
        open={confirming !== null}
        title={confirming === "start" ? `Start ${environment.name}?` : `Stop ${environment.name}?`}
        description={
          confirming === "start"
            ? `${environment.name} comes back with its stored scaling.`
            : `${environment.name} stops serving traffic until it is started again. Nothing is deleted.`
        }
        confirmLabel={confirming === "start" ? "Start" : "Stop"}
        pending={setPowerM.isPending}
        onConfirm={(typed) => confirming && run(confirming, typed)}
        onOpenChange={(open) => !open && setConfirming(null)}
      />
    </div>
  );
}

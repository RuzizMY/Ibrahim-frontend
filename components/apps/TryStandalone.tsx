"use client";

// "Try standalone" — one setting, `config.tryStandalone`, for a Next.js app whose
// next.config does not set `output: 'standalone'`. The pipeline then builds it as a
// standalone server and ships only the files the server loads; when the build
// cannot make one it packages the usual image (backend `applications/slim-image.ts`).
// Offered from the "Suggested from your builds" card and kept in Settings → Run, so
// whoever turned it on can see it and turn it off.

import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useUpdateApplication } from "@/hooks/api/useApplications";
import { queryKeys } from "@/hooks/api/queryKeys";
import { isApiError } from "@/lib/api";
import type { Application } from "@/lib/api/endpoints/applications";

/** mirrors the backend's `nextStandaloneOf` start rule — a custom server is never tried */
const NEXT_DEFAULT_START = /^(?:(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+start|(?:npx\s+|pnpm\s+exec\s+)?next\s+start)(?:\s|$)/;

export type StandaloneState = "repo" | "on" | "available" | "custom_start" | "not_next";

export function standaloneState(app: Application): StandaloneState {
  if (app.detected?.framework !== "nextjs" || (app.config.runtime ?? "container") !== "container") return "not_next";
  if (app.detected.nextStandalone) return "repo";
  if (app.config.tryStandalone) return "on";
  const start = app.config.startCommand?.trim();
  return !start || NEXT_DEFAULT_START.test(start) ? "available" : "custom_start";
}

function useSetTryStandalone(app: Application) {
  const update = useUpdateApplication();
  const qc = useQueryClient();
  const set = async (on: boolean) => {
    const ok = await confirmAction(
      on
        ? {
            title: `Try a standalone server for ${app.name}?`,
            description:
              "The next build ships only the files the server loads. Pages that read files at runtime (templates, fonts, data files) can break — check them after the deploy. If the build cannot make a standalone server, it ships the usual image.",
            confirmLabel: "Try standalone",
          }
        : {
            title: `Stop trying standalone for ${app.name}?`,
            description: "The next build ships the usual image again. What is running now is untouched.",
            confirmLabel: "Turn off",
          },
    );
    if (!ok) return;
    update.mutate(
      { id: app.id, body: { config: { ...app.config, tryStandalone: on } } },
      {
        onSuccess: () => {
          if (app.projectId) qc.invalidateQueries({ queryKey: queryKeys.ciSuggestions(app.projectId) });
          toast.success(on ? "Standalone is on — it applies from the next build" : "Standalone is off — the next build ships the usual image");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save"),
      },
    );
  };
  return { set, pending: update.isPending };
}

/** The suggestion card's action. */
export function TryStandaloneButton({ app }: { app: Application }) {
  const { set, pending } = useSetTryStandalone(app);
  if (standaloneState(app) !== "available") return null;
  return (
    <Button size="xs" disabled={pending} onClick={() => void set(true)}>
      {pending && <Loader2 className="size-3 animate-spin" />}
      Try standalone
    </Button>
  );
}

/** Settings → Run: the setting itself, for a Next.js app. Renders nothing for anything else. */
export function StandaloneSetting({ app }: { app: Application }) {
  const { set, pending } = useSetTryStandalone(app);
  const state = standaloneState(app);
  if (state === "not_next") return null;
  const text: Record<Exclude<StandaloneState, "not_next">, string> = {
    repo: "next.config sets output: 'standalone', so the image already holds only what the server loads.",
    on: "On. Builds ship a standalone server with only the files it loads, or the usual image when the build cannot make one. Once it works, add output: 'standalone' to next.config to make it permanent.",
    available: "Off. The image carries the whole app folder and its node_modules. A standalone server is usually much smaller and quicker to package.",
    custom_start: "Not available: the start command runs your own server, which a standalone build would bypass.",
  };
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-3">
      <div className="min-w-0 max-w-2xl">
        <p className="text-xs font-medium text-foreground">Standalone Next.js server</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{text[state]}</p>
      </div>
      {(state === "on" || state === "available") && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => void set(state !== "on")}>
          {pending && <Loader2 className="size-3.5 animate-spin" />}
          {state === "on" ? "Turn off" : "Try standalone"}
        </Button>
      )}
    </div>
  );
}

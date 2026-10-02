"use client";

// The repo webhook as part of setup, not as a URL to go and paste somewhere.
// Creating an application installs the hook best-effort and says nothing when
// the provider refuses, so a push that builds nothing had no explanation. This
// is the one place that reads what the provider actually has, tries again on
// request, and prints the provider's reason — the app's Settings tab and
// Settings → Git both mount it.

import { Copy, Loader2, RefreshCw, TriangleAlert, Webhook } from "lucide-react";
import { Notice, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { useInstallProjectWebhook, useProjectWebhook } from "@/hooks/api/usePipelines";
import type { WebhookStatus } from "@/lib/api/endpoints/pipelines";
import { isApiError } from "@/lib/api";

type Tone = "ok" | "warn" | "error" | "info";

/** One word for the state. `installed: null` is "unknown", never "missing". */
export function webhookVerdict(status: WebhookStatus | undefined): { tone: Tone; label: string } {
  if (!status) return { tone: "info", label: "checking" };
  if (status.installed === null) return { tone: "warn", label: "unknown" };
  if (!status.installed) return { tone: "error", label: "missing" };
  if (status.active === false) return { tone: "warn", label: "disabled" };
  if (status.lastDelivery && !status.lastDelivery.ok) return { tone: "warn", label: "failing" };
  return { tone: "ok", label: "installed" };
}

export function WebhookStatusPill({ status, className }: { status: WebhookStatus | undefined; className?: string }) {
  const verdict = webhookVerdict(status);
  return (
    <StatusPill status={verdict.tone} className={className}>
      {verdict.label}
    </StatusPill>
  );
}

/** Install / retry. A refusal comes back as a 200 with a reason, so it is shown in place rather than toasted away. */
export function InstallWebhookButton({
  projectId,
  status,
  size = "sm",
}: {
  projectId: string;
  status: WebhookStatus | undefined;
  size?: "sm" | "xs";
}) {
  const installM = useInstallProjectWebhook();
  if (status?.installed === true) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      className={size === "xs" ? "h-7 px-2 text-xs" : undefined}
      disabled={installM.isPending || !status}
      onClick={() =>
        installM.mutate(projectId, {
          onSuccess: (next) => {
            if (next.installed) toast.success("Webhook installed");
            else toast.error("Webhook was not installed — see the reason shown");
          },
          onError: (err) => toast.error(isApiError(err) ? err.message : "Could not reach the server"),
        })
      }
    >
      {installM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Webhook className="h-3.5 w-3.5" />}
      {status?.installed === null ? "Try to install" : "Install webhook"}
    </Button>
  );
}

/** Why a push is not arriving, in the order somebody would fix it. */
export function WebhookReason({ status }: { status: WebhookStatus }) {
  if (status.reason) {
    return (
      <Notice tone={status.installed === null ? "warn" : "error"} icon={<TriangleAlert />}>
        {status.reason}
      </Notice>
    );
  }
  if (status.installed && status.active === false) {
    return (
      <Notice tone="warn" icon={<TriangleAlert />}>
        The webhook exists but the provider has it switched off. Re-enable it in the repository&apos;s webhook settings.
      </Notice>
    );
  }
  if (status.installed && status.lastDelivery && !status.lastDelivery.ok) {
    return (
      <Notice tone="warn" icon={<TriangleAlert />}>
        The provider&apos;s last delivery failed
        {status.lastDelivery.code ? ` with ${status.lastDelivery.code}` : ""}
        {status.lastDelivery.message ? ` — ${status.lastDelivery.message}` : ""}. It reaches {status.publicUrl.origin};
        check that address is open to the provider.
      </Notice>
    );
  }
  return null;
}

export function WebhookSetup({ projectId }: { projectId: string }) {
  const q = useProjectWebhook(projectId);
  const status = q.data;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-normal text-fg-subtle">Build on push</p>
        {q.isError ? (
          <StatusPill status="warn">unknown</StatusPill>
        ) : (
          <WebhookStatusPill status={status} />
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-fg-subtle"
            disabled={q.isFetching}
            onClick={() => q.refetch()}
          >
            {q.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Check
          </Button>
          <InstallWebhookButton projectId={projectId} status={status} />
        </div>
      </div>

      {q.isError && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          {isApiError(q.error) ? q.error.message : "Could not read the webhook status."}
        </Notice>
      )}

      {status && (
        <>
          <WebhookReason status={status} />
          <div className="flex gap-2">
            <Input readOnly value={status.url} className="tabular-nums text-xs" />
            <Button
              variant="outline"
              size="icon"
              aria-label="Copy webhook URL"
              onClick={() => {
                navigator.clipboard.writeText(status.url);
                toast.success("Copied");
              }}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          <p className="text-[11px] text-fg-subtle">
            {status.installed
              ? "The repository calls this address on every push — nothing to paste."
              : "Installed for you when the token may manage webhooks. Otherwise add this address to the repository by hand."}
          </p>
        </>
      )}
    </div>
  );
}

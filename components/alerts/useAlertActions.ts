"use client";

import { confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { Alert } from "@/lib/api/endpoints/alerts";
import { useAcknowledgeAlert, useResolveAlert, useSilenceAlert } from "@/hooks/api/useAlerts";

/**
 * Acknowledge · silence · resolve, with their confirmations and toasts — the one
 * copy the /alerts feed and the alert detail panel both call.
 */
export function useAlertActions() {
  const ack = useAcknowledgeAlert();
  const resolve = useResolveAlert();
  const silence = useSilenceAlert();

  const acknowledge = async (a: Alert) => {
    try {
      await ack.mutateAsync(a.id);
      toast.success("Alert acknowledged.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Acknowledge failed.");
    }
  };

  const resolveAlert = async (a: Alert, name = "this alert") => {
    if (
      !(await confirmAction({
        title: `Resolve ${name}?`,
        description: "The alert is closed and moves to Resolved; its notifications and escalation stop.",
        confirmLabel: "Resolve",
      }))
    )
      return;
    try {
      await resolve.mutateAsync({ id: a.id });
      toast.success("Alert resolved.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Resolve failed.");
    }
  };

  const silenceAlert = async (a: Alert, name = "this alert") => {
    if (
      !(await confirmAction({
        title: `Silence ${name} for 1 hour?`,
        description: "No notifications for this alert for the next hour. It still shows as open.",
        confirmLabel: "Silence",
      }))
    )
      return;
    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1h from confirming
    try {
      await silence.mutateAsync({ id: a.id, until });
      toast.success("Alert silenced for 1 hour.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Silence failed.");
    }
  };

  return {
    acknowledge,
    resolve: resolveAlert,
    silence: silenceAlert,
    busy: ack.isPending || resolve.isPending || silence.isPending,
  };
}

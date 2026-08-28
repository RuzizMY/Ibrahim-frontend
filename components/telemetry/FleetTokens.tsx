"use client";

// Fleet enrollment tokens — the reusable credential behind a baked image, a Helm
// DaemonSet across N nodes, or an autoscaling group.
//
// The shipped join token is single-use and bound to a node row that already exists
// (`infra_nodes.join_token_hash`, cleared on first register). That is right for "add
// this one server" and unusable for anything where the host does not exist in the
// registry until it boots and every copy of the image carries the same credential.
//
// This panel is the *management* half: minting happens inside the Add data wizard,
// where the install command it belongs to is generated. What is needed afterwards is
// seeing what is still live and killing it — a token sitting in an AMI outlives the
// person who baked it, so revocation has to be one click from the node list.
//
// Renders nothing when the workspace has none. An explainer card on every workspace
// that has never used one is noise, not guidance — same call as `/observe`'s Detected
// section (PLAN_7 T4).

import { useState } from "react";
import { Layers, Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFleetTokens, useRevokeFleetToken } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { FleetToken } from "@/lib/api/endpoints/infra";

export function FleetTokens() {
  const { data } = useFleetTokens();
  const revoke = useRevokeFleetToken();
  const [confirming, setConfirming] = useState<FleetToken | null>(null);
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  async function doRevoke(token: FleetToken) {
    try {
      await revoke.mutateAsync(token.id);
      setConfirming(null);
      toast.success(`"${token.name}" revoked — no new host can enroll with it`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not revoke the token");
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-primary" />
            Fleet enrollment tokens
          </CardTitle>
          <CardDescription>
            Reusable credentials that mint a node row per host. Revoking stops new hosts from
            enrolling; the ones already enrolled keep their own agent tokens and keep reporting.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {items.map((token) => (
            <div
              key={token.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 p-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{token.name}</span>
                  {token.active ? (
                    <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                      active
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-border/60 text-muted-foreground">
                      {token.revokedAt ? "revoked" : token.remaining === 0 ? "exhausted" : "expired"}
                    </Badge>
                  )}
                  {token.environment && (
                    <Badge variant="outline" className="border-border/60 text-muted-foreground">
                      {token.environment}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {token.uses} host{token.uses === 1 ? "" : "s"} enrolled
                  {token.maxUses == null ? " · no cap" : ` of ${token.maxUses}`}
                  {token.expiresAt
                    ? ` · expires ${new Date(token.expiresAt).toLocaleDateString()}`
                    : " · never expires"}
                  {token.lastUsedAt
                    ? ` · last used ${new Date(token.lastUsedAt).toLocaleString()}`
                    : " · never used"}
                </p>
              </div>
              {token.active && (
                <Button variant="outline" size="sm" onClick={() => setConfirming(token)}>
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={!!confirming} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke &ldquo;{confirming?.name}&rdquo;?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>
              No host will be able to enroll with this token again, including one re-imaged from
              a template that still carries it — it will boot and fail to register.
            </p>
            <p>
              The {confirming?.uses ?? 0} host{confirming?.uses === 1 ? "" : "s"} already enrolled
              are unaffected: they hold their own long-lived agent tokens and keep reporting.
            </p>
            <p>This cannot be undone. Roll out a new token instead of restoring this one.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => confirming && doRevoke(confirming)}
            >
              {revoke.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Revoke token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

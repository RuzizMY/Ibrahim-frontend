"use client";

// PLAN_11 R2 §42 — the workspace's image signing key.
//
// Write-only on purpose: the form sets it, the API only ever answers whether one
// exists, and nothing reads it back. It is deliberately NOT a pipeline secret —
// pipeline secrets are injected as environment into every job container, and a
// signing key that any build script can print is not a signing key. Only the
// runner reads it, inside a container of its own, to sign a pushed digest.

import { useState } from "react";
import { KeyRound, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { useRemoveSigningKey, useSetSigningKey, useSigningKeyStatus } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";

export function SigningKeyPanel() {
  const statusQ = useSigningKeyStatus();
  const setM = useSetSigningKey();
  const removeM = useRemoveSigningKey();
  const [privateKey, setPrivateKey] = useState("");
  const [password, setPassword] = useState("");

  const configured = statusQ.data?.configured ?? false;

  const save = () =>
    setM.mutate(
      { privateKey, password: password || undefined },
      {
        onSuccess: () => {
          setPrivateKey("");
          setPassword("");
          toast.success("Signing key stored");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not store the key"),
      },
    );

  return (
    <div className="p-8">
      <QueryState
        isLoading={statusQ.isLoading}
        isError={statusQ.isError}
        error={statusQ.error}
        onRetry={() => statusQ.refetch()}
      >
        <Card className="max-w-2xl">
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm">
                <KeyRound className="h-4 w-4" />
                Image signing
              </CardTitle>
              <CardDescription>
                With a cosign key stored, every image a build pushes is signed by its digest before the release is
                recorded. Without one, nothing changes and no build fails.
              </CardDescription>
            </div>
            {configured && (
              <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                <ShieldCheck className="mr-1 h-3 w-3" />
                key stored
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Private key</Label>
              <Textarea
                rows={6}
                value={privateKey}
                placeholder={
                  configured
                    ? "A key is already stored. Paste a new one to replace it."
                    : "-----BEGIN ENCRYPTED SIGSTORE PRIVATE KEY-----"
                }
                className="font-mono text-xs"
                onChange={(e) => setPrivateKey(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Generated with <span className="font-mono">cosign generate-key-pair</span>. Stored in the vault and
                never returned — this box always starts empty, including when a key is set.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Key password</Label>
              <Input
                type="password"
                value={password}
                placeholder="blank if the key has none"
                className="text-xs"
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button size="sm" disabled={!privateKey.trim() || setM.isPending} onClick={save}>
                {setM.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {configured ? "Replace key" : "Store key"}
              </Button>
              {configured && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-muted-foreground hover:text-destructive"
                  disabled={removeM.isPending}
                  onClick={() =>
                    removeM.mutate(undefined, {
                      onSuccess: () => toast.success("Signing key removed — new builds will not be signed"),
                      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the key"),
                    })
                  }
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Remove
                </Button>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground">
              Signatures are not published to a public transparency log by default — a private image&apos;s repository
              name and digest are not ours to publish on a build&apos;s behalf.
            </p>
          </CardContent>
        </Card>
      </QueryState>
    </div>
  );
}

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
import { confirmAction, Frame, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { useGenerateSigningKey, useRemoveSigningKey, useSetSigningKey, useSigningKeyStatus } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";

const lbl = "text-[11px] font-normal text-fg-subtle";

export function SigningKeyPanel() {
  const statusQ = useSigningKeyStatus();
  const setM = useSetSigningKey();
  const removeM = useRemoveSigningKey();
  const genM = useGenerateSigningKey();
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
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState
        isLoading={statusQ.isLoading}
        isError={statusQ.isError}
        error={statusQ.error}
        onRetry={() => statusQ.refetch()}
      >
        <Frame
          crumbs={["workspace", "settings", "Signing"]}
          right={
            configured ? (
              <StatusPill status="ok" className="gap-1">
                <ShieldCheck className="size-3" />
                key stored
              </StatusPill>
            ) : (
              <StatusPill status="neutral">no key</StatusPill>
            )
          }
          bodyClassName="space-y-4"
        >
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-foreground">
              <KeyRound className="size-4 text-fg-subtle" />
              Image signing
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              With a cosign key stored, every image a build pushes is signed by its digest before the release is
              recorded. Without one, nothing changes and no build fails.
            </p>
          </div>

          {!configured ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-elev-2 px-3 py-2.5">
              <div className="min-w-0 flex-1 text-[13px]">
                <span className="block font-medium text-foreground">Let Ibrahim create one</span>
                <span className="block text-[11px] text-muted-foreground">
                  cosign makes the pair on the server; the private key goes straight to the vault. You get the public key.
                </span>
              </div>
              <Button
                size="sm"
                className="cta"
                disabled={genM.isPending}
                onClick={() =>
                  genM.mutate(
                    {},
                    {
                      onSuccess: () => toast.success("Signing key created"),
                      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not create the key"),
                    },
                  )
                }
              >
                {genM.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Create a signing key
              </Button>
            </div>
          ) : statusQ.data?.publicKey ? (
            <div className="space-y-1.5">
              <Label className={lbl}>Public key — what signatures are checked with</Label>
              <pre className="max-h-40 overflow-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px]">
                {statusQ.data.publicKey}
              </pre>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label className={lbl}>{configured ? "Private key" : "Or paste a key you made yourself"}</Label>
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
            <p className="text-[11px] text-fg-subtle">
              Generated with <code className="font-mono">cosign generate-key-pair</code>. Stored in the vault and
              never returned — this box always starts empty, including when a key is set.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className={lbl}>Key password</Label>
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
                className="text-error hover:bg-error/12 hover:text-error"
                disabled={removeM.isPending}
                onClick={async () => {
                  const ok = await confirmAction({
                    title: "Remove the workspace signing key?",
                    description:
                      "The private key is deleted from the vault and cannot be read back. New builds stop being signed, so anything that verifies image signatures will reject releases built from now on.",
                    confirmLabel: "Remove key",
                    tone: "danger",
                    typed: "remove",
                  });
                  if (!ok) return;
                  removeM.mutate(undefined, {
                    onSuccess: () => toast.success("Signing key removed — new builds will not be signed"),
                    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the key"),
                  });
                }}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Remove
              </Button>
            )}
          </div>

          <p className="text-[11px] text-fg-subtle">
            Signatures are not published to a public transparency log by default — a private image&apos;s repository
            name and digest are not ours to publish on a build&apos;s behalf.
          </p>
        </Frame>
      </QueryState>
    </div>
  );
}

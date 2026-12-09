"use client";

// Release readiness setup — "Set up" on the overview's Signed row.
//
// Signing is a WORKSPACE setting, not a pipeline step: one key signs every app's
// releases, by digest, after the image is pushed. So this sheet is about that one key:
//   - an admin presses "Create a signing key" and cosign makes the pair on the server
//     (the private half goes to the vault and is never shown; the public half is);
//   - anyone else is told it is an admin's one-time job and gets a link to send.
// Uploading a key you made yourself stays on /settings → Signing.

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Loader2, Rocket } from "lucide-react";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useDeployApplication } from "@/hooks/api/useApplications";
import { useGenerateSigningKey, useSigningKeyStatus } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api/errors";
import { useAppScope } from "@/lib/app-context";
import { useAuthStore } from "@/lib/auth-store";

export function SigningSetupSheet({ appId, open, onOpenChange }: { appId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {open && <Body appId={appId} onClose={() => onOpenChange(false)} />}
      </SheetContent>
    </Sheet>
  );
}

function Body({ appId, onClose }: { appId: string; onClose: () => void }) {
  const role = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role);
  const isAdmin = role === "admin" || role === "owner";
  const status = useSigningKeyStatus();
  const generate = useGenerateSigningKey();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const configured = status.data?.configured ?? false;
  const shownKey = publicKey ?? status.data?.publicKey ?? null;

  const onCreate = () =>
    generate.mutate(
      {},
      {
        onSuccess: (r) => {
          setPublicKey(r.publicKey);
          toast.success("Signing key created");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not create the key"),
      },
    );

  return (
    <>
      <SheetHeader>
        <SheetTitle>Sign every release</SheetTitle>
        <SheetDescription>
          A signature proves an image came from your builds and was not changed afterwards. It is set once for the whole workspace.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4 px-4">
        {status.isLoading ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Checking…
          </p>
        ) : configured ? (
          <>
            <Notice tone="ok">
              Signing is set up for this workspace. Every image built from now on is signed after it is published — the next release of this
              app will show as signed.
            </Notice>
            {shownKey && <PublicKey value={shownKey} />}
            <DeployNow appId={appId} onDone={onClose} />
          </>
        ) : (
          <>
            <ul className="space-y-1.5 text-[13px] leading-relaxed text-foreground">
              {[
                "Ibrahim creates a signing key and keeps it locked in the workspace vault. Nobody — including you — sees the private part.",
                "After each image is published, Ibrahim signs it by its content fingerprint, so a changed image no longer matches.",
                "You get the public key, which anyone can use to check a signature.",
              ].map((s) => (
                <li key={s} className="flex items-start gap-2">
                  <Check className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
            {!isAdmin && (
              <Notice tone="info">
                Only a workspace admin can create the key. Send them this page — it is one button for them:{" "}
                <CopyInline text={typeof window === "undefined" ? "" : window.location.href} />
              </Notice>
            )}
            <p className="text-[11px] text-muted-foreground">
              Already have a cosign key? An admin can upload it on{" "}
              <Link href="/settings?tab=signing" className="underline hover:text-foreground">
                Settings → Signing
              </Link>
              .
            </p>
          </>
        )}
      </div>

      {!configured && !status.isLoading && (
        <SheetFooter className="flex-row justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {isAdmin && (
            <Button className="cta" onClick={onCreate} disabled={generate.isPending}>
              {generate.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
              Create a signing key
            </Button>
          )}
        </SheetFooter>
      )}
    </>
  );
}

function PublicKey({ value }: { value: string }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-foreground">Public key</div>
      <div className="relative">
        <pre className="max-h-40 overflow-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] leading-relaxed">{value}</pre>
        <CopyButton text={value} className="absolute right-2 top-2" />
      </div>
      <p className="text-[11px] text-muted-foreground">
        To check an image: <code className="font-mono">cosign verify --key cosign.pub &lt;image&gt;</code>
      </p>
    </div>
  );
}

function DeployNow({ appId, onDone }: { appId: string; onDone: () => void }) {
  const scope = useAppScope(appId);
  const deploy = useDeployApplication();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        className="cta"
        disabled={deploy.isPending}
        onClick={() =>
          deploy.mutate(
            { id: appId, body: scope.environmentId ? { environmentId: scope.environmentId } : {} },
            {
              onSuccess: (r) => {
                if ("phase" in r && r.phase === "awaiting_approval") toast.info("Sent for approval — approve it on the overview to release");
                else toast.success("Build started");
                onDone();
              },
              onError: (err) => toast.error(isApiError(err) ? err.message : "Could not start the deploy"),
            },
          )
        }
      >
        {deploy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
        Build and deploy now
      </Button>
      <Button variant="outline" onClick={onDone}>
        Later
      </Button>
    </div>
  );
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      className={`size-6 ${className ?? ""}`}
      aria-label="Copy"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

function CopyInline({ text }: { text: string }) {
  return (
    <Button
      size="xs"
      variant="outline"
      className="ml-1 h-6"
      onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Link copied"))}
    >
      <Copy className="size-3" /> Copy link
    </Button>
  );
}

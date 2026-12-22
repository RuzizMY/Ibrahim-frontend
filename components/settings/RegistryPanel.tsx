"use client";

// KUBERNETES.md §28 CS4 — the workspace's container registry.
//
// Where built images are pushed to and pulled from. It used to be `REGISTRY_*`
// in the backend's environment: one registry for every workspace, changed by
// restarting the API. Those values are still the default; a workspace that
// names its own registry here uses that instead.
//
// The password is write-only — the box always starts empty, including when one
// is stored — and saving rewrites the pull secret on every Kubernetes target,
// because a secret made with the old credential fails the NEXT deploy at image
// pull rather than now.

import { useState } from "react";
import { Loader2, PackageCheck, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { confirmAction, Frame, Notice, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import {
  useContainerRegistry,
  useRemoveContainerRegistry,
  useSaveContainerRegistry,
  useTestContainerRegistry,
} from "@/hooks/api/useRegistry";
import { isApiError } from "@/lib/api";
import type { PullSecretRefresh, RegistryView } from "@/lib/api/endpoints/registry";

const lbl = "text-[11px] font-normal text-fg-subtle";

export function RegistryPanel() {
  const query = useContainerRegistry();
  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()}>
        {/* keyed by what is stored, so a save or a removal reseeds the form */}
        {query.data && <RegistryForm key={`${query.data.source}:${query.data.server}`} current={query.data} />}
      </QueryState>
    </div>
  );
}

function RegistryForm({ current }: { current: RegistryView }) {
  // admin, the same grade as the egress list: it changes what every deploy pushes to and pulls from
  const canEdit = useCanGovernEgress();
  const save = useSaveContainerRegistry();
  const remove = useRemoveContainerRegistry();
  const test = useTestContainerRegistry();

  const own = current.source === "workspace";
  const [server, setServer] = useState(own ? current.server : "");
  const [pathPrefix, setPathPrefix] = useState(own ? current.pathPrefix : "");
  const [username, setUsername] = useState(own ? current.username : "");
  const [password, setPassword] = useState("");
  const [tested, setTested] = useState<{ ok: boolean; message: string } | null>(null);
  const [refreshed, setRefreshed] = useState<PullSecretRefresh[] | null>(null);

  const body = { server: server.trim(), pathPrefix: pathPrefix.trim(), username: username.trim(), password };
  const example = [server.trim() || "registry.example.com", pathPrefix.trim().replace(/^\/+|\/+$/g, ""), "my-app"]
    .filter(Boolean)
    .join("/");

  const fail = (fallback: string) => (err: unknown) => toast.error(isApiError(err) ? err.message : fallback);

  return (
    <>
      <Frame
        crumbs={["workspace", "settings", "Container registry"]}
        right={
          current.source === "workspace" ? (
            <StatusPill status="ok">this workspace</StatusPill>
          ) : current.source === "env" ? (
            <StatusPill status="info">platform default</StatusPill>
          ) : (
            <StatusPill status="neutral">none</StatusPill>
          )
        }
        bodyClassName="space-y-4"
      >
        <div>
          <p className="flex items-center gap-2 text-xs font-medium text-foreground">
            <PackageCheck className="size-4 text-fg-subtle" />
            Container registry
          </p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Where a build pushes its image and where your servers pull it from.
            {current.source === "env" && (
              <>
                {" "}
                This workspace uses the platform&apos;s registry, <span className="text-foreground">{current.server}</span>.
                Name your own below to use that instead.
              </>
            )}
            {current.source === "none" && " None is configured, so an application that ships as a container cannot deploy yet."}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lbl}>Server</Label>
            <Input
              value={server}
              disabled={!canEdit}
              placeholder="ghcr.io"
              className="text-xs"
              onChange={(e) => {
                setServer(e.target.value);
                setTested(null);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lbl}>Image path prefix</Label>
            <Input
              value={pathPrefix}
              disabled={!canEdit}
              placeholder="my-org"
              className="text-xs"
              onChange={(e) => setPathPrefix(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lbl}>Username</Label>
            <Input
              value={username}
              disabled={!canEdit}
              autoComplete="off"
              className="text-xs"
              onChange={(e) => {
                setUsername(e.target.value);
                setTested(null);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lbl}>Password or access token</Label>
            <Input
              type="password"
              value={password}
              disabled={!canEdit}
              autoComplete="new-password"
              placeholder={own && current.hasPassword ? "stored — leave blank to keep it" : ""}
              className="text-xs"
              onChange={(e) => {
                setPassword(e.target.value);
                setTested(null);
              }}
            />
          </div>
        </div>

        <p className="text-[11px] text-fg-subtle">
          An app called my-app is pushed as <span className="text-muted-foreground">{example}:&lt;commit&gt;</span>. GHCR,
          Docker Hub, GitLab, Harbor and self-hosted registries work with a long-lived token. Amazon ECR is not supported
          yet: its password expires every 12 hours.
        </p>

        {tested && <Notice tone={tested.ok ? "ok" : "error"}>{tested.message}</Notice>}

        {!canEdit ? (
          <p className="text-[11px] text-fg-subtle">Only a workspace admin can change the registry.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={!server.trim() || save.isPending}
              onClick={() =>
                save.mutate(body, {
                  onSuccess: (res) => {
                    setPassword("");
                    setRefreshed(res.pullSecrets);
                    toast.success("Registry saved");
                  },
                  onError: fail("Could not save the registry"),
                })
              }
            >
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!server.trim() || test.isPending}
              onClick={() => test.mutate(body, { onSuccess: setTested, onError: fail("The test failed") })}
            >
              {test.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Test
            </Button>
            {own && (
              <Button
                size="sm"
                variant="outline"
                className="text-error hover:bg-error/12 hover:text-error"
                disabled={remove.isPending}
                onClick={async () => {
                  const ok = await confirmAction({
                    title: `Remove the registry ${current.server}?`,
                    description:
                      "Its stored credential is deleted and builds stop pushing here. The workspace falls back to the platform's registry if one is configured — otherwise container applications cannot deploy — and pull secrets on Kubernetes targets are rewritten.",
                    confirmLabel: "Remove registry",
                    tone: "danger",
                    typed: current.server,
                  });
                  if (!ok) return;
                  remove.mutate(undefined, {
                    onSuccess: (res) => {
                      setRefreshed(res.pullSecrets);
                      toast.success(res.registry.source === "env" ? "Back on the platform's registry" : "Registry removed");
                    },
                    onError: fail("Could not remove the registry"),
                  });
                }}
              >
                <Trash2 className="size-3.5" />
                Remove
              </Button>
            )}
          </div>
        )}
      </Frame>

      {refreshed && refreshed.length > 0 && (
        <Frame crumbs={["pull secrets", "Rewritten"]} bodyClassName="p-0">
          <ul className="divide-y divide-border text-xs">
            {refreshed.map((r) => (
              <li key={r.targetId} className="flex items-start justify-between gap-3 px-4 py-2.5">
                <span className="text-foreground">{r.target}</span>
                <span className={r.error ? "text-error" : "text-muted-foreground"}>
                  {r.error ?? (r.namespaces.length ? r.namespaces.join(", ") : "no namespace yet — written on first deploy")}
                </span>
              </li>
            ))}
          </ul>
        </Frame>
      )}

      <Notice tone="info">
        Changing the registry does not move images already pushed. Rolling back to a release built against the old
        registry still pulls that release&apos;s own image from where it was pushed.
      </Notice>
    </>
  );
}

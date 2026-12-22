"use client";

// BURPSUITE Phase 3 — create or edit a security target: where requests would go,
// what they may touch, and how they authenticate. A new target is a draft; only
// an admin's approval makes it testable.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FilterChips, Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useCatalogApis } from "@/hooks/api/useApiCatalog";
import { useApplicationEnvironments, useApplications } from "@/hooks/api/useApplications";
import { useCreateSecurityTarget, useUpdateSecurityTarget } from "@/hooks/api/useSecurity";
import { isApiError, validationIssues } from "@/lib/api/errors";
import type {
  CreateSecurityTargetInput,
  SecurityAuthKind,
  SecurityEnvironment,
  SecurityMethod,
  SecurityTarget,
} from "@/lib/api/endpoints/security";
import { cn } from "@/lib/utils";
import { AUTH_LABEL, ENVIRONMENTS, METHODS, READ_ONLY_METHODS, SECURITY_DIALOG_WIDE, linesOf } from "./shared";

type Source = "manual" | "catalog_api" | "application_environment";

const describe = (err: unknown, fallback: string): string => {
  const issues = validationIssues(err);
  if (issues.length > 0) return issues.join(" · ");
  return isApiError(err) ? err.message : fallback;
};

export function TargetDialog({
  target,
  onClose,
  onSaved,
}: {
  /** given = edit that target; omitted = create one */
  target?: SecurityTarget;
  onClose: () => void;
  onSaved?: (target: SecurityTarget) => void;
}) {
  const editing = !!target;
  const create = useCreateSecurityTarget();
  const update = useUpdateSecurityTarget();
  const pending = create.isPending || update.isPending;

  const [source, setSource] = useState<Source>("manual");
  const [apiId, setApiId] = useState("");
  const [appId, setAppId] = useState("");
  const [envId, setEnvId] = useState("");
  const [name, setName] = useState(target?.name ?? "");
  const [description, setDescription] = useState(target?.description ?? "");
  const [baseUrl, setBaseUrl] = useState(target?.baseUrl ?? "");
  const [environment, setEnvironment] = useState<SecurityEnvironment>(target?.environment ?? "staging");
  const [methods, setMethods] = useState<SecurityMethod[]>(target?.scope.allowedMethods ?? READ_ONLY_METHODS);
  const [allowed, setAllowed] = useState((target?.scope.allowedPaths ?? []).join("\n"));
  const [blocked, setBlocked] = useState((target?.scope.blockedPaths ?? []).join("\n"));
  const [authKind, setAuthKind] = useState<SecurityAuthKind>(target?.authProfile.kind ?? "none");
  const [authName, setAuthName] = useState(target?.authProfile.name ?? "");
  const [username, setUsername] = useState(target?.authProfile.username ?? "");
  const [secret, setSecret] = useState("");
  const [rps, setRps] = useState(String(target?.rateLimits.requestsPerSecond ?? 5));
  const [concurrency, setConcurrency] = useState(String(target?.rateLimits.concurrency ?? 2));
  const [tags, setTags] = useState((target?.tags ?? []).join(", "));

  const apis = useCatalogApis(undefined);
  const apps = useApplications(undefined, { enabled: !editing && source === "application_environment" });
  const envs = useApplicationEnvironments(source === "application_environment" ? appId || null : null);
  const apiItems = apis.data?.items ?? [];
  const appItems = apps.data?.items ?? [];
  const envItems = envs.data?.items ?? [];

  const toggleMethod = (method: SecurityMethod) =>
    setMethods((current) => (current.includes(method) ? current.filter((m) => m !== method) : METHODS.filter((m) => m === method || current.includes(m))));

  const needsKeyName = authKind === "api_key_header" || authKind === "api_key_query";
  const sourceReady = editing || source === "manual" || (source === "catalog_api" ? !!apiId : !!envId);
  // a catalog target may take its base URL from the specification's servers
  const urlReady = !!baseUrl.trim() || (!editing && source === "catalog_api");
  const ready = !!name.trim() && sourceReady && urlReady && methods.length > 0 && (!needsKeyName || !!authName.trim()) && (authKind !== "basic" || !!username.trim());

  // what an approval is FOR — changing any of these on an approved target withdraws it
  const material =
    editing &&
    target.approvalStatus === "approved" &&
    (baseUrl.trim().replace(/\/+$/, "") !== target.baseUrl ||
      environment !== target.environment ||
      methods.join() !== target.scope.allowedMethods.join() ||
      linesOf(allowed).join("\n") !== target.scope.allowedPaths.join("\n") ||
      linesOf(blocked).join("\n") !== target.scope.blockedPaths.join("\n"));

  const submit = async () => {
    const shared: Omit<CreateSecurityTargetInput, "sourceKind" | "sourceRef"> = {
      name: name.trim(),
      description: description.trim(),
      ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      environment,
      scope: { allowedMethods: methods, allowedPaths: linesOf(allowed), blockedPaths: linesOf(blocked) },
      authProfile: {
        kind: authKind,
        ...(needsKeyName ? { name: authName.trim() } : {}),
        ...(authKind === "basic" ? { username: username.trim() } : {}),
      },
      // blank on an edit = keep the stored credential; the field never shows one
      ...(secret ? { authSecret: secret } : {}),
      rateLimits: { requestsPerSecond: Number(rps) || 5, concurrency: Number(concurrency) || 2 },
      tags: tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    };
    try {
      const saved = editing
        ? await update.mutateAsync({ id: target.id, body: shared })
        : await create.mutateAsync({
            ...shared,
            sourceKind: source,
            ...(source === "catalog_api" ? { sourceRef: apiId } : source === "application_environment" ? { sourceRef: envId } : {}),
          });
      if (editing && target.approvalStatus === "approved" && saved.approvalStatus === "draft") {
        toast.info("Saved. What was approved changed, so the target is a draft again and needs approving.");
      } else {
        toast.success(editing ? "Target saved" : "Target created as a draft");
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast.error(describe(err, "Could not save the target"));
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>{editing ? `Scan settings — ${target.name}` : "New protected app"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Changing the base URL, the scope or the environment of an approved target returns it to draft."
              : "A target starts as a draft. Nothing can run against it until a workspace admin approves it."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
          {!editing && (
            <div className="space-y-1.5">
              <Label>Create from</Label>
              <FilterChips
                className="border-b-0 px-0 py-0 sm:px-0"
                value={source}
                onChange={setSource}
                options={[
                  { value: "manual", label: "Manual URL" },
                  { value: "catalog_api", label: "API catalog" },
                  { value: "application_environment", label: "Application environment" },
                ]}
              />
              {source === "catalog_api" && (
                <>
                  <Select
                    value={apiId}
                    onValueChange={(v) => {
                      setApiId(v ?? "");
                      const picked = apiItems.find((a) => a.id === v);
                      if (picked && !name.trim()) setName(picked.name);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={apis.isLoading ? "Loading…" : "Choose an API"}>
                        {(v: string) => apiItems.find((a) => a.id === v)?.name ?? "Choose an API"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {apiItems.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-fg-subtle">
                    {apiItems.length === 0 && !apis.isLoading
                      ? "No API in the catalog yet — import a specification under API Catalog first."
                      : "The plan is read from the API's current specification, and follows it when a new version is promoted."}
                  </p>
                </>
              )}
              {source === "application_environment" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Select
                      value={appId}
                      onValueChange={(v) => {
                        setAppId(v ?? "");
                        setEnvId("");
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={apps.isLoading ? "Loading…" : "Choose an application"}>
                          {(v: string) => appItems.find((a) => a.id === v)?.name ?? "Choose an application"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {appItems.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={envId}
                      onValueChange={(v) => {
                        setEnvId(v ?? "");
                        const slot = envItems.find((e) => e.id === v)?.slot;
                        if (slot === "production" || slot === "staging") setEnvironment(slot);
                        else if (slot === "dev") setEnvironment("development");
                      }}
                      disabled={!appId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={envs.isLoading ? "Loading…" : "Choose an environment"}>
                          {(v: string) => envItems.find((e) => e.id === v)?.name ?? "Choose an environment"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {envItems.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-xs text-fg-subtle">
                    An environment has no specification, so its plan holds the target-level checks only. Enter the URL it is served at below.
                  </p>
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout API — staging" autoFocus={editing} />
            </div>
            <div className="space-y-1.5">
              <Label>Environment</Label>
              <Select value={environment} onValueChange={(v) => setEnvironment((v ?? "staging") as SecurityEnvironment)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENVIRONMENTS.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {environment === "production" && (
            <Notice tone="warn">
              This is a production target. Passive runs send nothing to it, but anything that does send requests will need an
              admin-level workspace setting before it is allowed here.
            </Notice>
          )}

          <div className="space-y-1.5">
            <Label>Base URL</Label>
            <Input
              className="font-mono text-xs"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={!editing && source === "catalog_api" ? "Leave blank to use the specification's server URL" : "https://staging.example.com"}
            />
            <p className="text-xs text-fg-subtle">
              Test only what you operate or have written permission to test. Private and internal addresses are refused unless the
              workspace has allow-listed the host.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea className="min-h-14 text-xs" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who owns it, and who agreed to it being tested" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Requests per second</Label>
              <Input type="number" min={1} max={50} value={rps} onChange={(e) => setRps(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Concurrency</Label>
              <Input type="number" min={1} max={10} value={concurrency} onChange={(e) => setConcurrency(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Tags</Label>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="payments, external" />
            </div>
          </div>
          </div>

          <div className="min-w-0 space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
            <p className="text-xs font-medium text-foreground">Scope</p>
            <div className="space-y-1.5">
              <Label>Methods a run may send</Label>
              <div className="flex flex-wrap gap-1.5">
                {METHODS.map((method) => {
                  const on = methods.includes(method);
                  return (
                    <button
                      key={method}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleMethod(method)}
                      className={cn(
                        "rounded-md px-2 py-1 font-mono text-xs transition-colors",
                        on ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                      )}
                    >
                      {method}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-fg-subtle">
                Read-only by default. This bounds what may be sent — a passive run still reports what the specification says about
                every method.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Allowed paths</Label>
                <Textarea className="min-h-20 font-mono text-xs" value={allowed} onChange={(e) => setAllowed(e.target.value)} placeholder={"/api/**\n(blank = every path)"} />
              </div>
              <div className="space-y-1.5">
                <Label>Blocked paths</Label>
                <Textarea className="min-h-20 font-mono text-xs" value={blocked} onChange={(e) => setBlocked(e.target.value)} placeholder={"/admin/**\n/payments/*"} />
              </div>
            </div>
            <p className="text-xs text-fg-subtle">
              One pattern per line. <span className="font-mono">*</span> is one path segment, <span className="font-mono">**</span> any depth.
              A blocked path wins over an allowed one.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
            <p className="text-xs font-medium text-foreground">Authentication for test requests</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Method</Label>
                <Select value={authKind} onValueChange={(v) => setAuthKind((v ?? "none") as SecurityAuthKind)}>
                  <SelectTrigger>
                    <SelectValue>{(v: string) => AUTH_LABEL[v as SecurityAuthKind] ?? v}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(AUTH_LABEL) as SecurityAuthKind[]).map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {AUTH_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {needsKeyName && (
                <div className="space-y-1.5">
                  <Label>{authKind === "api_key_header" ? "Header name" : "Query parameter"}</Label>
                  <Input className="font-mono text-xs" value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder={authKind === "api_key_header" ? "X-Api-Key" : "api_key"} />
                </div>
              )}
              {authKind === "basic" && (
                <div className="space-y-1.5">
                  <Label>Username</Label>
                  <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
                </div>
              )}
            </div>
            {authKind !== "none" && (
              <div className="space-y-1.5">
                <Label>{authKind === "basic" ? "Password" : authKind === "bearer" ? "Token" : "Key"}</Label>
                <Input
                  type="password"
                  className="font-mono text-xs"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  autoComplete="new-password"
                  placeholder={target?.authProfile.hasSecret ? "Stored — leave blank to keep it" : "Stored encrypted; never shown again"}
                />
                <p className="text-xs text-fg-subtle">Use a credential made for testing, with the least access that will do.</p>
              </div>
            )}
          </div>

          {material && <Notice tone="warn">Saving this withdraws the approval: the target goes back to draft until an admin approves it again.</Notice>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!ready || pending}>
            {pending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            {editing ? "Save" : "Create draft"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

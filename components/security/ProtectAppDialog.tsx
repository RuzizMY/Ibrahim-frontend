"use client";

// "Protect an app" — the guided way to create a security target. Three steps,
// each one question a non-specialist can answer: which app, where is it safe to
// check, and does this summary look right. Scope, request rate and test
// credentials start from safe defaults (read-only requests, a low rate) and sit
// behind "Advanced scan settings"; the full TargetDialog stays the editor for
// an existing target.
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FilterChips, Notice } from "@/components/ops";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { toast } from "@/components/api/toast";
import { useCatalogApis } from "@/hooks/api/useApiCatalog";
import { useApplicationEnvironments, useApplications } from "@/hooks/api/useApplications";
import { useApproveSecurityTarget, useCreateSecurityTarget, useSecurityRole } from "@/hooks/api/useSecurity";
import { isApiError, validationIssues } from "@/lib/api/errors";
import type { SecurityAuthKind, SecurityEnvironment, SecurityMethod, SecurityTarget } from "@/lib/api/endpoints/security";
import { cn } from "@/lib/utils";
import { AUTH_LABEL, METHODS, READ_ONLY_METHODS, linesOf } from "./shared";

type Source = "application_environment" | "catalog_api" | "manual";

const describe = (err: unknown, fallback: string): string => {
  const issues = validationIssues(err);
  if (issues.length > 0) return issues.join(" · ");
  return isApiError(err) ? err.message : fallback;
};

const STEPS = ["Choose an app", "Where it is safe to check", "Review and start"] as const;

const PLACES: Array<{ value: SecurityEnvironment; label: string; hint: string }> = [
  { value: "staging", label: "Staging", hint: "Recommended — a copy of your app that real customers do not use." },
  { value: "development", label: "Development", hint: "A test or preview copy used while building." },
  { value: "production", label: "Production", hint: "The live app your customers use. Live checks here need an admin to allow them." },
  { value: "custom", label: "Somewhere else", hint: "Any other copy you operate." },
];

export function ProtectAppDialog({ onClose, onSaved }: { onClose: () => void; onSaved?: (target: SecurityTarget) => void }) {
  const { canApprove } = useSecurityRole();
  const create = useCreateSecurityTarget();
  const approve = useApproveSecurityTarget();
  const pending = create.isPending || approve.isPending;

  const [step, setStep] = useState(0);
  const [source, setSource] = useState<Source>("application_environment");
  const [apiId, setApiId] = useState("");
  const [appId, setAppId] = useState("");
  const [envId, setEnvId] = useState("");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [environment, setEnvironment] = useState<SecurityEnvironment>("staging");
  const [owner, setOwner] = useState("");
  const [approveNow, setApproveNow] = useState(true);
  // advanced — safe defaults a beginner never has to see
  const [methods, setMethods] = useState<SecurityMethod[]>(READ_ONLY_METHODS);
  const [allowed, setAllowed] = useState("");
  const [blocked, setBlocked] = useState("");
  const [authKind, setAuthKind] = useState<SecurityAuthKind>("none");
  const [authName, setAuthName] = useState("");
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [rps, setRps] = useState("2");
  const [concurrency, setConcurrency] = useState("1");

  const apis = useCatalogApis(undefined);
  const apps = useApplications(undefined, { enabled: source === "application_environment" });
  const envs = useApplicationEnvironments(source === "application_environment" ? appId || null : null);
  const apiItems = apis.data?.items ?? [];
  const appItems = apps.data?.items ?? [];
  const envItems = envs.data?.items ?? [];

  const needsKeyName = authKind === "api_key_header" || authKind === "api_key_query";
  const readOnly = methods.every((m) => READ_ONLY_METHODS.includes(m));
  // a catalog API may take its address from the specification's servers
  const urlReady = !!baseUrl.trim() || source === "catalog_api";
  const stepReady = [
    !!name.trim() && (source === "manual" ? !!baseUrl.trim() : source === "catalog_api" ? !!apiId : !!envId),
    urlReady,
    methods.length > 0 && (!needsKeyName || !!authName.trim()) && (authKind !== "basic" || !!username.trim()),
  ];

  const toggleMethod = (method: SecurityMethod) =>
    setMethods((current) => (current.includes(method) ? current.filter((m) => m !== method) : METHODS.filter((m) => m === method || current.includes(m))));

  const pickPlace = (place: SecurityEnvironment) => {
    setEnvironment(place);
    // production is approved deliberately, never by default
    setApproveNow(place !== "production");
  };

  const submit = async () => {
    try {
      const saved = await create.mutateAsync({
        name: name.trim(),
        description: owner.trim(),
        ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        environment,
        scope: { allowedMethods: methods, allowedPaths: linesOf(allowed), blockedPaths: linesOf(blocked) },
        authProfile: {
          kind: authKind,
          ...(needsKeyName ? { name: authName.trim() } : {}),
          ...(authKind === "basic" ? { username: username.trim() } : {}),
        },
        ...(secret ? { authSecret: secret } : {}),
        rateLimits: { requestsPerSecond: Number(rps) || 2, concurrency: Number(concurrency) || 1 },
        tags: [],
        sourceKind: source,
        ...(source === "catalog_api" ? { sourceRef: apiId } : source === "application_environment" ? { sourceRef: envId } : {}),
      });
      if (canApprove && approveNow) {
        try {
          const approved = await approve.mutateAsync(saved.id);
          toast.success(`${approved.name} is ready for its first check`);
          onSaved?.(approved);
        } catch (err) {
          toast.error(describe(err, "Saved, but it could not be approved — approve it from the app's page"));
          onSaved?.(saved);
        }
      } else {
        toast.success(canApprove ? "Saved — approve it when you are ready to check it" : "Saved — a workspace admin needs to approve it before it is checked");
        onSaved?.(saved);
      }
      onClose();
    } catch (err) {
      toast.error(describe(err, "Could not save the app"));
    }
  };

  const appName = appItems.find((a) => a.id === appId)?.name;
  const envName = envItems.find((e) => e.id === envId)?.name;
  const place = PLACES.find((p) => p.value === environment)!;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[min(40rem,92vw)]">
        <DialogHeader>
          <DialogTitle>Protect an app</DialogTitle>
          <DialogDescription>Choose an app you own. We will only run checks you approve.</DialogDescription>
        </DialogHeader>

        <ol className="flex items-center gap-2 text-xs">
          {STEPS.map((label, i) => (
            <li key={label} className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums",
                  i < step ? "bg-ok/15 text-ok" : i === step ? "bg-primary text-primary-foreground" : "bg-elev-3 text-fg-subtle",
                )}
              >
                {i < step ? <Check className="size-3" /> : i + 1}
              </span>
              <span className={cn("truncate", i === step ? "text-foreground" : "text-fg-subtle")}>{label}</span>
              {i < STEPS.length - 1 && <span className="h-px w-4 shrink-0 bg-border" />}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Where is the app?</Label>
              <FilterChips
                className="border-b-0 px-0 py-0 sm:px-0"
                value={source}
                onChange={setSource}
                options={[
                  { value: "application_environment", label: "In this workspace" },
                  { value: "catalog_api", label: "In the API catalog" },
                  { value: "manual", label: "Enter its address" },
                ]}
              />
            </div>

            {source === "application_environment" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>App</Label>
                  <Select
                    value={appId}
                    onValueChange={(v) => {
                      setAppId(v ?? "");
                      setEnvId("");
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={apps.isLoading ? "Loading…" : "Choose an app"}>
                        {(v: string) => appItems.find((a) => a.id === v)?.name ?? "Choose an app"}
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
                </div>
                <div className="space-y-1.5">
                  <Label>Which copy of it</Label>
                  <Select
                    value={envId}
                    disabled={!appId}
                    onValueChange={(v) => {
                      setEnvId(v ?? "");
                      const env = envItems.find((e) => e.id === v);
                      if (env?.slot === "production" || env?.slot === "staging") pickPlace(env.slot);
                      else if (env?.slot === "dev") pickPlace("development");
                      if (env && !name.trim()) setName(`${appName ?? "App"} — ${env.name}`);
                    }}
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
                {!apps.isLoading && appItems.length === 0 && (
                  <p className="text-xs text-fg-subtle sm:col-span-2">No apps in this workspace yet — choose another option, or enter the app&apos;s address.</p>
                )}
              </div>
            )}

            {source === "catalog_api" && (
              <div className="space-y-1.5">
                <Label>API</Label>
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
                    : "Checks follow the API's description, and keep up when a new version is published."}
                </p>
              </div>
            )}

            {source === "manual" && (
              <div className="space-y-1.5">
                <Label>Address</Label>
                <Input className="font-mono text-xs" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://staging.example.com" />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout API — staging" />
              <p className="text-xs text-fg-subtle">How it will appear in your list of protected apps.</p>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PLACES.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={environment === p.value}
                  onClick={() => pickPlace(p.value)}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors",
                    environment === p.value ? "border-border-strong bg-elev-3" : "border-border hover:bg-muted/40",
                  )}
                >
                  <span className="block text-[13px] font-medium text-foreground">{p.label}</span>
                  <span className="mt-0.5 block text-xs text-fg-subtle">{p.hint}</span>
                </button>
              ))}
            </div>
            {environment === "production" && (
              <Notice tone="warn">
                Production needs an admin&apos;s approval. A safe review never sends anything to it; live checks stay off until an admin allows them in
                Settings.
              </Notice>
            )}
            {source !== "manual" && (
              <div className="space-y-1.5">
                <Label>Address of this copy</Label>
                <Input
                  className="font-mono text-xs"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={source === "catalog_api" ? "Leave blank to use the address in the API description" : "https://staging.example.com"}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Who owns it (optional)</Label>
              <Textarea className="min-h-14 text-xs" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Team or person responsible, and who agreed to it being checked" />
            </div>
            <p className="text-xs text-fg-subtle">Only check apps you operate or have written permission to test.</p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5 text-[13px]">
              <p className="font-medium text-foreground">{name}</p>
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li>
                  <span className="text-fg-subtle">App · </span>
                  {source === "application_environment" ? `${appName ?? "—"} (${envName ?? "—"})` : source === "catalog_api" ? (apiItems.find((a) => a.id === apiId)?.name ?? "—") : "Entered by address"}
                </li>
                <li>
                  <span className="text-fg-subtle">Where · </span>
                  {place.label}
                  {baseUrl.trim() && <span className="font-mono"> · {baseUrl.trim()}</span>}
                </li>
                <li>
                  <span className="text-fg-subtle">What we will do · </span>
                  {readOnly
                    ? "Only read the app — we will not change or delete any data."
                    : `Test requests may include ${methods.filter((m) => !READ_ONLY_METHODS.includes(m)).join(", ")}, which can change data.`}
                </li>
                <li>
                  <span className="text-fg-subtle">How fast · </span>
                  At most {Number(rps) || 2} request{Number(rps) === 1 ? "" : "s"} a second, so the app is not slowed down.
                </li>
              </ul>
            </div>

            <AdvancedSection title="Advanced scan settings" description="Request types, paths to skip, test sign-in and request rate.">
              <div className="space-y-1.5">
                <Label>Request types a check may send</Label>
                <div className="flex flex-wrap gap-1.5">
                  {METHODS.map((method) => {
                    const on = methods.includes(method);
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleMethod(method)}
                        className={cn("rounded-md px-2 py-1 font-mono text-xs transition-colors", on ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground")}
                      >
                        {method}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-fg-subtle">Read-only (GET, HEAD, OPTIONS) by default.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Only check these paths</Label>
                  <Textarea className="min-h-16 font-mono text-xs" value={allowed} onChange={(e) => setAllowed(e.target.value)} placeholder={"/api/**\n(blank = every path)"} />
                </div>
                <div className="space-y-1.5">
                  <Label>Never check these paths</Label>
                  <Textarea className="min-h-16 font-mono text-xs" value={blocked} onChange={(e) => setBlocked(e.target.value)} placeholder={"/admin/**\n/payments/*"} />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Test sign-in</Label>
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
                {authKind !== "none" && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>{authKind === "basic" ? "Password" : authKind === "bearer" ? "Token" : "Key"}</Label>
                    <Input type="password" className="font-mono text-xs" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" placeholder="Stored encrypted; never shown again" />
                    <p className="text-xs text-fg-subtle">Use a test account with the least access that will do.</p>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Requests per second</Label>
                  <Input type="number" min={1} max={50} value={rps} onChange={(e) => setRps(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>At the same time</Label>
                  <Input type="number" min={1} max={10} value={concurrency} onChange={(e) => setConcurrency(e.target.value)} />
                </div>
              </div>
            </AdvancedSection>

            {canApprove ? (
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <input type="checkbox" className="mt-0.5 size-3.5 accent-primary" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} />
                <span>
                  Approve it now — I own this app or have permission to check it.
                  {environment === "production" && <span className="text-warn"> This is production.</span>}
                </span>
              </label>
            ) : (
              <Notice tone="info">A workspace admin will need to approve this app before it is checked.</Notice>
            )}
          </div>
        )}

        <DialogFooter>
          {step === 0 ? (
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setStep(step - 1)} disabled={pending}>
              Back
            </Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep(step + 1)} disabled={!stepReady[step]}>
              Continue
            </Button>
          ) : (
            <Button className="cta" onClick={submit} disabled={!stepReady.every(Boolean) || pending}>
              {pending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Protect this app
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

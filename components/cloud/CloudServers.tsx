"use client";

// Ported from the public edition (docs/PLAN.md §7A N2) in docs/BARE_HOST.md B0. There it
// sits on the app's Capacity screen; here it is mounted on /apps/[id]/cloud through
// AppServers.tsx, which picks the size since this edition has no Capacity Reports.
// Three pieces:
//
//   AwsConnectDialog   the exact grant: one CloudFormation stack → one role, scoped to
//                      resources tagged ibrahim:managed=true, then a Test that names what
//                      is still missing
//   CreateServerDialog "Create this server" from a report row: the quota preflight runs
//                      before the request can be sent, and the request waits for an admin
//   CloudServersPanel  every server this app asked for, its approval, and the teardown —
//                      plus servers tagged for this workspace that Ibrahim lost track of
//
// Nothing here creates or deletes a cloud resource by itself: every change is a request
// an admin approves (someone other than the requester, unless the workspace has one member).
//
// N4: DigitalOcean is the second cloud. Its connect is a token (DoConnectDialog), and the
// screen says plainly that a DigitalOcean token reaches every Droplet in the team.

import { useMemo, useState } from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Cloud, Download, ExternalLink, Loader2, Server, Trash2 } from "lucide-react";
import { confirmAction, Notice, Panel, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useAdoptOrphan,
  useApproveCloudServer,
  useCloudServerOrphans,
  useCloudServers,
  useConnectAws,
  useConnectDo,
  useDoScopes,
  useRejectCloudServer,
  useRequestCloudServer,
  useServerAccounts,
  useServerPreflight,
  useSetDoToken,
  useSetProvisioningRole,
  useTerminateCloudServer,
  useTestProvisioningAccount,
} from "@/hooks/api/useCloudServers";
import { api } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import type { CloudServer, CloudServerStatus, GrantCheck, ProvisioningAccount, ServerCloud } from "@/lib/api/endpoints/cloud-servers";
import { CONNECTABLE_CLOUDS, ConnectCloudDialog, type ConnectableCloud } from "@/components/cloud/ConnectCloudDialog";

export const CLOUD_LABEL: Record<ServerCloud, string> = {
  aws: "AWS",
  digitalocean: "DigitalOcean",
  linode: "Linode",
  hetzner: "Hetzner",
  vultr: "Vultr",
  gcp: "Google Cloud",
  azure: "Azure",
};
const cloudLabel = (p: string) => CLOUD_LABEL[p as ServerCloud] ?? p;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const usd = (n: number | null) =>
  n === null ? "not priced" : `${n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 })}/month`;

const REGIONS = [
  "us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1",
  "eu-west-1", "eu-west-2", "eu-west-3", "eu-central-1", "eu-north-1",
  "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-northeast-2", "sa-east-1",
];

const STATUS: Record<CloudServerStatus, { tone: Status; word: string }> = {
  pending_create: { tone: "warn", word: "approval" },
  creating: { tone: "deploy", word: "creating" },
  running: { tone: "ok", word: "running" },
  failed: { tone: "error", word: "failed" },
  rejected: { tone: "neutral", word: "rejected" },
  pending_terminate: { tone: "warn", word: "approval" },
  terminating: { tone: "deploy", word: "deleting" },
  terminated: { tone: "neutral", word: "deleted" },
};

/** The signed-in member's id and role in the active workspace — for which buttons to show. */
export function useMe() {
  const { user, workspaces } = useAuth();
  const active = useAuthStore((s) => s.activeWorkspaceId);
  const membership = workspaces.find((w) => w.id === active);
  return { userId: user?.id ?? null, role: membership?.role ?? null };
}

export const isAdmin = (role: string | null) => role === "admin" || role === "owner";

export function Checks({ checks }: { checks: Array<{ label: string; ok: boolean; detail: string; fix?: string }> }) {
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li key={c.label} className="flex items-start gap-2 text-[13px]">
          {c.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-error" />}
          <div className="min-w-0">
            <div className="text-foreground">{c.label}</div>
            <div className="break-words text-xs text-muted-foreground">{c.detail}</div>
            {c.fix && <div className="mt-0.5 break-all font-mono text-[11px] text-fg-subtle">{c.fix}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---- connect ------------------------------------------------------------------------------

export function AwsConnectDialog({
  open,
  onOpenChange,
  account,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** continue a connect that has a stack to create or a role to paste */
  account?: ProvisioningAccount | null;
}) {
  const connect = useConnectAws();
  const setRole = useSetProvisioningRole();
  const test = useTestProvisioningAccount();
  const [name, setName] = useState("Production AWS");
  const [region, setRegion] = useState("us-east-1");
  const [roleArn, setRoleArn] = useState("");
  const [started, setStarted] = useState<ProvisioningAccount | null>(null);
  const [checks, setChecks] = useState<GrantCheck[] | null>(null);
  const current = started ?? account ?? null;
  const steps = current?.connect ?? null;

  const downloadTemplate = async () => {
    try {
      const template = await api.cloudServers.awsTemplate();
      const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${steps?.stackName ?? "ibrahim-provisioning"}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.error(errorText(e), "Download failed");
    }
  };

  const close = (o: boolean) => {
    if (!o) {
      setStarted(null);
      setChecks(null);
      setRoleArn("");
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Connect your AWS account</DialogTitle>
          <DialogDescription>
            One CloudFormation stack makes one role. It can create servers and firewalls tagged{" "}
            <span className="font-mono text-foreground">ibrahim:managed=true</span>, and change or delete only those. Delete the stack to revoke it.
          </DialogDescription>
        </DialogHeader>

        {!current && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="aws-name">Name</Label>
              <Input id="aws-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Region servers are created in</Label>
              <Select value={region} onValueChange={(v) => setRegion(v ?? "us-east-1")}>
                <SelectTrigger className="h-8 w-full text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REGIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                      {r === "us-east-1" ? " · priced in the report" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">The report&apos;s list prices are for us-east-1; elsewhere a server is created but shown as not priced.</p>
            </div>
          </div>
        )}

        {current && steps && (
          <div className="space-y-4 text-[13px]">
            <ol className="list-decimal space-y-3 pl-5 text-muted-foreground">
              <li>
                {steps.quickCreateUrl ? (
                  <>
                    Open the stack in your AWS console (signed in to the account you want to use), tick the IAM acknowledgement and press{" "}
                    <span className="text-foreground">Create stack</span>.
                    <div className="mt-2">
                      <Button size="sm" className="cta" render={<a href={steps.quickCreateUrl} target="_blank" rel="noreferrer" />}>
                        Open CloudFormation <ExternalLink className="ml-1 size-3.5" />
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    Download the template, then in CloudFormation choose <span className="text-foreground">Create stack → Upload a template file</span>{" "}
                    and fill in the two parameters below.
                    <div className="mt-2">
                      <Button size="sm" variant="outline" onClick={downloadTemplate}>
                        <Download className="mr-1 size-3.5" /> Download template
                      </Button>
                    </div>
                  </>
                )}
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-fg-subtle">PlatformPrincipalArn</dt>
                  <dd className="break-all font-mono text-foreground">{steps.principalArn}</dd>
                  <dt className="text-fg-subtle">ExternalId</dt>
                  <dd className="break-all font-mono text-foreground">{steps.externalId}</dd>
                </dl>
              </li>
              <li>
                When the stack finishes, copy its <span className="text-foreground">RoleArn</span> output here.
                <div className="mt-2 flex gap-2">
                  <Input
                    value={roleArn}
                    onChange={(e) => setRoleArn(e.target.value)}
                    placeholder="arn:aws:iam::123456789012:role/ibrahim-provisioning-…"
                    className="font-mono text-xs"
                  />
                  <Button
                    disabled={!roleArn.trim() || setRole.isPending}
                    onClick={() =>
                      setRole.mutate(
                        { accountId: current.id, roleArn: roleArn.trim() },
                        {
                          onSuccess: (r) => {
                            setChecks(r.checks);
                            setStarted(r.account);
                            if (r.ok) toast.success("AWS account ready");
                          },
                          onError: (e) => toast.error(errorText(e), "Not saved"),
                        },
                      )
                    }
                  >
                    {setRole.isPending ? <Loader2 className="size-3.5 animate-spin" /> : "Save & test"}
                  </Button>
                </div>
              </li>
            </ol>
          </div>
        )}

        {current && !steps && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted-foreground">
              {current.name} · {current.region} · <span className="font-mono text-xs">{current.roleArn}</span>
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={test.isPending}
              onClick={() =>
                test.mutate(current.id, { onSuccess: (r) => setChecks(r.checks), onError: (e) => toast.error(errorText(e), "Test failed") })
              }
            >
              {test.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Test again
            </Button>
          </div>
        )}

        {checks && (
          <div className="rounded-md border border-border bg-elev-2 p-3">
            <Checks checks={checks} />
          </div>
        )}

        <DialogFooter>
          {!current ? (
            <Button
              disabled={!name.trim() || connect.isPending}
              onClick={() =>
                connect.mutate(
                  { name: name.trim(), region },
                  { onSuccess: (a) => setStarted(a), onError: (e) => toast.error(errorText(e), "Not connected") },
                )
              }
            >
              {connect.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Continue
            </Button>
          ) : (
            <Button variant="outline" onClick={() => close(false)}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DO_REGIONS = ["nyc1", "nyc3", "sfo2", "sfo3", "tor1", "atl1", "lon1", "ams3", "fra1", "blr1", "sgp1", "syd1"];

export function DoConnectDialog({
  open,
  onOpenChange,
  account,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** replace the token of an account already connected */
  account?: ProvisioningAccount | null;
}) {
  const scopes = useDoScopes(open);
  const connect = useConnectDo();
  const setToken = useSetDoToken();
  const test = useTestProvisioningAccount();
  const [name, setName] = useState("DigitalOcean");
  const [region, setRegion] = useState("fra1");
  const [token, setTokenText] = useState("");
  const [ack, setAck] = useState(false);
  const [checks, setChecks] = useState<GrantCheck[] | null>(null);
  const [done, setDone] = useState<ProvisioningAccount | null>(null);
  const current = done ?? account ?? null;
  const busy = connect.isPending || setToken.isPending || test.isPending;

  const close = (o: boolean) => {
    if (!o) {
      setTokenText("");
      setAck(false);
      setChecks(null);
      setDone(null);
    }
    onOpenChange(o);
  };
  const onResult = (r: { account: ProvisioningAccount; checks: GrantCheck[]; ok: boolean }) => {
    setDone(r.account);
    setChecks(r.checks);
    setTokenText("");
    if (r.ok) toast.success("DigitalOcean account ready");
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{current ? `${current.name} · DigitalOcean` : "Connect DigitalOcean"}</DialogTitle>
          <DialogDescription>
            Ibrahim creates Droplets with an API token. It tags each one <span className="font-mono text-foreground">ibrahim:managed</span> and
            never deletes a Droplet without that tag and this workspace&apos;s.
          </DialogDescription>
        </DialogHeader>

        <Notice tone="warn">
          A DigitalOcean token can&apos;t be limited to the Droplets Ibrahim creates. With delete access, it can delete any Droplet in the team.
          Create a team for Ibrahim alone if you can. Every create and delete still needs an admin&apos;s approval.
        </Notice>

        <div className="space-y-3 text-[13px]">
          <div className="text-muted-foreground">
            In DigitalOcean, open <span className="text-foreground">API → Generate New Token → Custom scopes</span> and tick:
            <div className="mt-1.5 flex flex-wrap gap-1">
              {[...(scopes.data?.scopes.read ?? []), ...(scopes.data?.scopes.write ?? [])].map((sc) => (
                <span key={sc} className="rounded bg-elev-3 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {sc}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-fg-subtle">
              If DigitalOcean adds related read scopes when you tick these, keep them. DigitalOcean has no dry run, so Test can check reads only.
              Ibrahim can confirm create access only by creating the first server you approve.
            </p>
          </div>

          {!current && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="do-name">Name</Label>
                <Input id="do-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Region servers are created in</Label>
                <Select value={region} onValueChange={(v) => setRegion(v ?? "fra1")}>
                  <SelectTrigger className="h-8 w-full text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(scopes.data?.regions ?? DO_REGIONS).map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="do-token">{current ? "New token (optional)" : "Token"}</Label>
            <Input
              id="do-token"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setTokenText(e.target.value)}
              placeholder="dop_v1_…"
              className="font-mono text-xs"
            />
          </div>

          {!current && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              I understand this token can change or delete any Droplet in the team, not only the ones Ibrahim creates.
            </label>
          )}
        </div>

        {checks && (
          <div className="rounded-md border border-border bg-elev-2 p-3">
            <Checks checks={checks} />
          </div>
        )}

        <DialogFooter>
          {current && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => test.mutate(current.id, { onSuccess: onResult, onError: (e) => toast.error(errorText(e), "Test failed") })}
            >
              {test.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Test again
            </Button>
          )}
          {current ? (
            <Button
              disabled={token.trim().length < 20 || busy}
              onClick={() =>
                setToken.mutate(
                  { accountId: current.id, token: token.trim() },
                  { onSuccess: onResult, onError: (e) => toast.error(errorText(e), "Token not saved") },
                )
              }
            >
              {setToken.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Replace token
            </Button>
          ) : (
            <Button
              disabled={!name.trim() || token.trim().length < 20 || !ack || busy}
              onClick={() =>
                connect.mutate(
                  { name: name.trim(), region, token: token.trim(), acknowledgeTokenReach: true },
                  { onSuccess: onResult, onError: (e) => toast.error(errorText(e), "Not connected") },
                )
              }
            >
              {connect.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Connect & test
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- create -------------------------------------------------------------------------------

export interface ServerOption {
  /** the app picker offers AWS and DigitalOcean; other clouds go through the Create a server wizard */
  cloud: "aws" | "digitalocean";
  instanceType: string;
  shape: string;
  monthlyUsd: number | null;
}

export function CreateServerDialog({
  appId,
  environments,
  defaultEnvironmentId,
  reportId,
  option,
  onOpenChange,
}: {
  appId: string;
  environments: AppEnvironment[];
  defaultEnvironmentId: string;
  reportId?: string;
  option: ServerOption | null;
  onOpenChange: (open: boolean) => void;
}) {
  const accounts = useServerAccounts();
  const cloud = option?.cloud ?? "aws";
  const label = CLOUD_LABEL[cloud];
  const onCloud = useMemo(() => (accounts.data?.items ?? []).filter((a) => a.provider === cloud), [accounts.data, cloud]);
  const ready = useMemo(() => onCloud.filter((a) => a.provisioningReady), [onCloud]);
  const configured = accounts.data?.clouds.find((c) => c.cloud === cloud)?.configured ?? false;
  const [accountId, setAccountId] = useState<string | null>(null);
  const [envId, setEnvId] = useState(defaultEnvironmentId);
  const [connectOpen, setConnectOpen] = useState(false);
  const chosen = accountId ?? ready[0]?.id ?? null;
  const pre = useServerPreflight(option ? chosen : null, option?.instanceType ?? null);
  const request = useRequestCloudServer();
  const pending = onCloud.find((a) => a.connect);

  return (
    <>
      <Dialog open={option !== null} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Create {option?.instanceType} in your {label}
            </DialogTitle>
            <DialogDescription>
              Ibrahim checks the account has room first, then asks an admin to approve. Once approved the server boots Ubuntu 24.04, installs the
              agent, and appears under Servers as a place this app can deploy to. Only ports 80 and 443 are open — there is no SSH.
            </DialogDescription>
          </DialogHeader>

          {accounts.data && !configured && (
            <Notice tone="warn">This Ibrahim is not set up to create servers in {label} yet (the operator sets AWS_PROVISIONING_PRINCIPAL_ARN).</Notice>
          )}

          {configured && ready.length === 0 && (
            <div className="space-y-2 text-[13px]">
              <p className="text-muted-foreground">No {label} account is connected for creating servers yet.</p>
              <Button size="sm" variant="outline" onClick={() => setConnectOpen(true)}>
                <Cloud className="mr-1 size-3.5" /> {pending ? `Finish connecting ${pending.name}` : `Connect ${label}`}
              </Button>
            </div>
          )}

          {ready.length > 0 && option && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{label} account</Label>
                  <Select value={chosen} onValueChange={(v) => setAccountId(v ?? null)}>
                    <SelectTrigger className="h-8 w-full text-[13px]">
                      <SelectValue placeholder="Pick an account" />
                    </SelectTrigger>
                    <SelectContent>
                      {ready.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name} · {a.region}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>For environment</Label>
                  <Select value={envId} onValueChange={(v) => setEnvId(v ?? defaultEnvironmentId)}>
                    <SelectTrigger className="h-8 w-full text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {environments.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="rounded-md border border-border bg-elev-2 p-3">
                {pre.isLoading && (
                  <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Checking quota, region and network…
                  </p>
                )}
                {pre.isError && <p className="text-[13px] text-error">{errorText(pre.error)}</p>}
                {pre.data && (
                  <div className="space-y-3">
                    <Checks checks={pre.data.preflight.checks} />
                    <p className="text-[13px] tabular-nums">
                      <span className="text-foreground">{usd(pre.data.price.monthlyUsd)}</span>{" "}
                      <span className="text-xs text-fg-subtle">{pre.data.price.note}</span>
                    </p>
                  </div>
                )}
              </div>
              {environments.find((e) => e.id === envId)?.targetId && (
                <p className="text-xs text-fg-subtle">
                  This environment already deploys somewhere. The new server is added beside it; move the environment onto it from Settings → Environment
                  when it is ready.
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              className="cta"
              disabled={!option || !chosen || !pre.data?.preflight.ok || request.isPending}
              onClick={() =>
                option &&
                chosen &&
                request.mutate(
                  { cloudAccountId: chosen, applicationId: appId, environmentId: envId, instanceType: option.instanceType, reportId },
                  {
                    onSuccess: () => {
                      toast.success("Request sent — an admin approves it below");
                      onOpenChange(false);
                    },
                    onError: (e) => toast.error(errorText(e), "Not requested"),
                  },
                )
              }
            >
              {request.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Ask to create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {cloud === "aws" ? (
        <AwsConnectDialog open={connectOpen} onOpenChange={setConnectOpen} account={pending ?? null} />
      ) : (
        <DoConnectDialog open={connectOpen} onOpenChange={setConnectOpen} />
      )}
    </>
  );
}

// ---- list ---------------------------------------------------------------------------------

export function CloudServersPanel({ appId, onCreate }: { appId?: string; /** C1 — a "Create a server" button in the header */ onCreate?: () => void }) {
  const servers = useCloudServers(appId);
  const accounts = useServerAccounts();
  const me = useMe();
  const approve = useApproveCloudServer();
  const reject = useRejectCloudServer();
  const terminate = useTerminateCloudServer();
  const [connectOpen, setConnectOpen] = useState(false);
  const [doAccount, setDoAccount] = useState<ProvisioningAccount | null>(null);
  const [keyAccount, setKeyAccount] = useState<ProvisioningAccount | null>(null);
  const [orphanAccount, setOrphanAccount] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CloudServer | null>(null);
  const items = servers.data?.items ?? [];
  const ready = (accounts.data?.items ?? []).filter((a) => a.provisioningReady);
  const pending = (accounts.data?.items ?? []).find((a) => a.provider === "aws" && a.connect);

  if (items.length === 0 && ready.length === 0 && !pending) return null;

  const act = (fn: typeof approve, id: string, ok: string) =>
    fn.mutate(id, { onSuccess: () => toast.success(ok), onError: (e) => toast.error(errorText(e), "Refused") });

  return (
    <Panel
      title="Servers in your cloud"
      icon={<Server className="size-4" />}
      meta={
        <span className="flex items-center gap-2">
          {servers.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : `${ready.length} cloud account${ready.length === 1 ? "" : "s"}`}
          {onCreate && (
            <Button size="sm" variant="outline" onClick={onCreate}>
              <Server className="mr-1 size-3.5" /> Create a server
            </Button>
          )}
        </span>
      }
    >
      {pending && (
        <Notice tone="info" className="mb-3">
          {pending.name} is waiting for its CloudFormation stack.{" "}
          <button className="text-foreground underline" onClick={() => setConnectOpen(true)}>
            Finish connecting
          </button>
        </Notice>
      )}

      {items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {appId
            ? "Nothing created for this app yet."
            : "Nothing created yet. Create a server in your own cloud account (AWS, DigitalOcean, Linode, Hetzner, Vultr, Google Cloud or Azure) and it joins this fleet on its own."}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((s) => (
            <ServerRow
              key={s.id}
              server={s}
              canDecide={isAdmin(me.role)}
              isRequester={s.approval?.requestedBy === me.userId}
              busy={approve.isPending || reject.isPending || terminate.isPending}
              onApprove={async () => {
                const creating = s.status === "pending_create";
                const ok = creating
                  ? await confirmAction({
                      title: `Create ${s.name} in ${cloudLabel(s.provider)}?`,
                      description: `Starts a ${s.instanceType} server in ${s.region} on the connected ${cloudLabel(s.provider)} account, billed by ${cloudLabel(s.provider)} at about ${usd(s.monthlyUsd)} a month until it is deleted.`,
                      confirmLabel: `Approve ${usd(s.monthlyUsd)}`,
                    })
                  : await confirmAction({
                      title: `Delete ${s.name} in ${cloudLabel(s.provider)}?`,
                      description: `Destroys the server${s.instanceId ? ` (${s.instanceId})` : ""}, everything on its disk, and the firewall Ibrahim made for it. This cannot be undone.`,
                      confirmLabel: "Approve delete",
                      tone: "danger",
                      typed: s.name,
                    });
                if (!ok) return;
                act(approve, s.id, creating ? "Approved — creating the server" : "Approved — deleting the server");
              }}
              onReject={() => act(reject, s.id, "Rejected")}
              onTerminate={() => (s.instanceId ? setDeleting(s) : terminate.mutate({ id: s.id }, { onError: (e) => toast.error(errorText(e), "Refused") }))}
            />
          ))}
        </ul>
      )}

      {ready.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
            Servers tagged for this workspace that Ibrahim does not track:
            {ready.map((a) => (
              <Button key={a.id} variant="ghost" size="sm" onClick={() => setOrphanAccount(a.id)}>
                Check {a.name}
              </Button>
            ))}
            {ready
              .filter((a) => a.provider === "digitalocean" || (CONNECTABLE_CLOUDS as string[]).includes(a.provider))
              .map((a) => (
                <Button key={`token-${a.id}`} variant="ghost" size="sm" onClick={() => (a.provider === "digitalocean" ? setDoAccount(a) : setKeyAccount(a))}>
                  {a.name} {a.provider === "gcp" ? "key" : a.provider === "azure" ? "credential" : "token"}
                </Button>
              ))}
          </div>
          {orphanAccount && <Orphans accountId={orphanAccount} />}
        </div>
      )}
      <AwsConnectDialog open={connectOpen} onOpenChange={setConnectOpen} account={pending ?? null} />
      <DoConnectDialog open={doAccount !== null} onOpenChange={(o) => !o && setDoAccount(null)} account={doAccount} />
      {keyAccount && (
        <ConnectCloudDialog key={keyAccount.id} cloud={keyAccount.provider as ConnectableCloud} open onOpenChange={(o) => !o && setKeyAccount(null)} account={keyAccount} />
      )}
      {deleting && <TerminateDialog server={deleting} onClose={() => setDeleting(null)} />}
    </Panel>
  );
}

function ServerRow({
  server: s,
  canDecide,
  isRequester,
  busy,
  onApprove,
  onReject,
  onTerminate,
}: {
  server: CloudServer;
  canDecide: boolean;
  isRequester: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onTerminate: () => void;
}) {
  const st = STATUS[s.status];
  const waiting = s.status === "pending_create" || s.status === "pending_terminate";
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2">
          <StatusPill status={st.tone} className="w-[74px] justify-center">
            {st.word}
          </StatusPill>
          <span className="truncate text-[13px] text-foreground">{s.name}</span>
          <span className="text-xs text-fg-subtle tabular-nums">
            {cloudLabel(s.provider)} · {s.instanceType} · {s.region} · {usd(s.monthlyUsd)}
          </span>
        </div>
        <div className="text-xs text-muted-foreground tabular-nums">
          {s.status === "pending_create" && `Waiting for an admin to approve creating it. Nothing exists in ${cloudLabel(s.provider)} yet.`}
          {s.status === "pending_terminate" && "Waiting for an admin to approve deleting it."}
          {s.status === "creating" && `${cloudLabel(s.provider)} is starting the server.`}
          {s.status === "running" &&
            (s.node?.status === "online"
              ? `Agent connected${s.publicIp ? ` · ${s.publicIp}` : ""}.`
              : `Booting and installing the agent${s.publicIp ? ` · ${s.publicIp}` : ""} — usually 2–4 minutes.`)}
          {s.status === "terminating" && `${cloudLabel(s.provider)} is deleting the server and its firewall.`}
          {s.status === "terminated" && "Deleted. Its entry under Servers stays until you remove it."}
          {s.status === "rejected" && "Rejected — nothing was created."}
          {s.instanceId && <span className="ml-1 font-mono text-[11px] text-fg-subtle">{s.instanceId}</span>}
        </div>
        {s.error && <div className="text-xs text-error">{s.error}</div>}
        {s.setup && (
          <div className="text-xs text-fg-subtle">
            {s.setup.presetLabel}
            {s.setup.harden ? " · hardened" : ""} ·{" "}
            {s.setup.ssh.mode === "off" ? "no SSH" : `SSH from ${s.setup.ssh.cidr}${s.setup.ssh.hasKey ? " with your key" : ""}`}
          </div>
        )}
        {s.progress && s.progress.steps.length > 0 && <SetupProgress progress={s.progress} />}
        {waiting && isRequester && !canDecide && <div className="text-xs text-fg-subtle">An admin other than you approves this.</div>}
        {s.node && (
          <Link href={`/infrastructure/nodes/${s.node.id}`} className="text-xs text-primary hover:underline">
            Open server
          </Link>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {waiting && canDecide && (
          <>
            <Button size="sm" disabled={busy} onClick={onApprove}>
              {s.status === "pending_create" ? `Approve ${usd(s.monthlyUsd)}` : "Approve delete"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onReject}>
              Reject
            </Button>
          </>
        )}
        {(s.status === "running" || (s.status === "failed" && !s.instanceId)) && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onTerminate} aria-label="Delete server">
            <Trash2 className="mr-1 size-3.5" /> {s.instanceId ? "Delete" : "Dismiss"}
          </Button>
        )}
      </div>
    </li>
  );
}

const STEP_TONE: Record<string, Status> = { waiting: "neutral", running: "deploy", done: "ok", failed: "error", not_run: "neutral" };
const STEP_WORD: Record<string, string> = { waiting: "waiting", running: "running", done: "done", failed: "failed", not_run: "not run" };

/** docs/BARE_HOST.md C1 — the preset, step by step, as the new host applies it. */
function SetupProgress({ progress }: { progress: NonNullable<CloudServer["progress"]> }) {
  return (
    <ol className="mt-1 space-y-1">
      {progress.steps.map((st) => (
        <li key={st.id} className="flex items-start gap-2 text-xs">
          <StatusPill status={STEP_TONE[st.status] ?? "neutral"} className="w-[74px] shrink-0 justify-center">
            {st.status === "running" ? <Loader2 className="mr-1 size-3 animate-spin" /> : null}
            {STEP_WORD[st.status] ?? st.status}
          </StatusPill>
          <span className="text-foreground">{st.label}</span>
          {st.detail && <span className={st.status === "failed" ? "min-w-0 break-words text-error" : "text-muted-foreground"}>— {st.detail}</span>}
        </li>
      ))}
      {!progress.finishedAt && progress.steps.every((st) => st.status === "waiting") && (
        <li className="text-xs text-muted-foreground">Starts once the agent connects and reports what it can do.</li>
      )}
    </ol>
  );
}

/** Teardown is asked for with the name typed back; an admin other than you still approves it. */
function TerminateDialog({ server, onClose }: { server: CloudServer; onClose: () => void }) {
  const terminate = useTerminateCloudServer();
  const [typed, setTyped] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {server.name}</DialogTitle>
          <DialogDescription>
            Asks to delete the server ({server.instanceId}) and the firewall Ibrahim made for it in {cloudLabel(server.provider)}. An admin approves
            before anything happens, and Ibrahim deletes it only while it still carries this workspace&apos;s tags.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">
            Type <span className="text-foreground">{server.name}</span> to confirm
          </Label>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="bg-error text-background hover:bg-error/90"
            disabled={typed !== server.name || terminate.isPending}
            onClick={() =>
              terminate.mutate(
                { id: server.id, confirm: typed },
                {
                  onSuccess: () => {
                    toast.success("Teardown requested — an admin approves it");
                    onClose();
                  },
                  onError: (e) => toast.error(errorText(e), "Refused"),
                },
              )
            }
          >
            {terminate.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Ask to delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Orphans({ accountId }: { accountId: string }) {
  const orphans = useCloudServerOrphans(accountId);
  const adopt = useAdoptOrphan();
  if (orphans.isLoading) return <p className="mt-2 text-xs text-muted-foreground">Looking…</p>;
  if (orphans.isError) return <p className="mt-2 text-xs text-error">{errorText(orphans.error)}</p>;
  const items = orphans.data?.items ?? [];
  if (items.length === 0) return <p className="mt-2 text-xs text-ok">None — every tagged server is accounted for.</p>;
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((o) => (
        <li key={o.instanceId} className="flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0 truncate tabular-nums">
            <span className="font-mono text-foreground">{o.instanceId}</span> · {o.tags.Name ?? "unnamed"} · {o.instanceType} · {o.state}
            {o.launchedAt ? ` · since ${new Date(o.launchedAt).toLocaleDateString()}` : ""}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={adopt.isPending}
            onClick={() =>
              adopt.mutate(
                { accountId, instanceId: o.instanceId },
                { onSuccess: () => toast.success("Teardown requested — an admin approves it above"), onError: (e) => toast.error(errorText(e), "Refused") },
              )
            }
          >
            Ask to delete
          </Button>
        </li>
      ))}
    </ul>
  );
}

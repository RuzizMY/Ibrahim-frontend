"use client";

// docs/BARE_HOST.md C2 + C3 — connecting Linode, Hetzner, Vultr (one pasted token, like
// DigitalOcean), Google Cloud (a service-account key) and Azure (a service principal) for
// creating servers. One dialog: what to create on the provider's side, how far it reaches,
// then the Test's checks. A credential already connected can be replaced from here.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Notice } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/api/toast";
import { CLOUD_LABEL, Checks } from "@/components/cloud/CloudServers";
import {
  useConnectAzure,
  useConnectGcp,
  useConnectTokenCloud,
  useKeyClouds,
  useSetAzureCredential,
  useSetCloudToken,
  useSetGcpKey,
  useTestProvisioningAccount,
  useTokenClouds,
} from "@/hooks/api/useCloudServers";
import type { GrantCheck, KeyCloud, ProvisioningAccount, TokenCloud } from "@/lib/api/endpoints/cloud-servers";

export type ConnectableCloud = TokenCloud | KeyCloud;
export const CONNECTABLE_CLOUDS: ConnectableCloud[] = ["linode", "hetzner", "vultr", "gcp", "azure"];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isKeyCloud = (c: ConnectableCloud): c is KeyCloud => c === "gcp" || c === "azure";

function Chips({ items }: { items: string[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {items.map((x) => (
        <span key={x} className="rounded bg-elev-3 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
          {x}
        </span>
      ))}
    </div>
  );
}

export function ConnectCloudDialog({
  cloud,
  open,
  onOpenChange,
  account,
}: {
  cloud: ConnectableCloud;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** replace the credential of an account already connected */
  account?: ProvisioningAccount | null;
}) {
  const label = CLOUD_LABEL[cloud];
  const tokenInfo = useTokenClouds(open && !isKeyCloud(cloud));
  const keyInfo = useKeyClouds(open && isKeyCloud(cloud));
  const info = tokenInfo.data?.items.find((x) => x.cloud === cloud) ?? null;
  const regions = isKeyCloud(cloud) ? (keyInfo.data?.[cloud].regions ?? []) : (info?.regions ?? []);

  const connectToken = useConnectTokenCloud();
  const setToken = useSetCloudToken();
  const connectGcp = useConnectGcp();
  const setGcpKey = useSetGcpKey();
  const connectAzure = useConnectAzure();
  const setAzure = useSetAzureCredential();
  const test = useTestProvisioningAccount();

  const [name, setName] = useState(label);
  const [region, setRegion] = useState("");
  const [secret, setSecret] = useState("");
  const [projectId, setProjectId] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [clientId, setClientId] = useState("");
  const [ack, setAck] = useState(false);
  const [checks, setChecks] = useState<GrantCheck[] | null>(null);
  const [done, setDone] = useState<ProvisioningAccount | null>(null);
  const current = done ?? account ?? null;
  const chosenRegion = region || regions[0] || "";
  const busy = [connectToken, setToken, connectGcp, setGcpKey, connectAzure, setAzure, test].some((m) => m.isPending);

  const close = (o: boolean) => {
    if (!o) {
      setSecret("");
      setAck(false);
      setChecks(null);
      setDone(null);
    }
    onOpenChange(o);
  };
  const onResult = (r: { account: ProvisioningAccount; checks: GrantCheck[]; ok: boolean }) => {
    setDone(r.account);
    setChecks(r.checks);
    setSecret("");
    if (r.ok) toast.success(`${label} account ready`);
  };
  const handlers = { onSuccess: onResult, onError: (e: unknown) => toast.error(errorText(e), "Not saved") };

  // what Connect / Replace needs before it is offered
  const secretOk = cloud === "gcp" ? secret.includes('"private_key"') : cloud === "azure" ? secret.trim().length >= 8 : secret.trim().length >= 20;
  const azureIdsOk = cloud !== "azure" || (UUID.test(tenantId.trim()) && UUID.test(clientId.trim()));
  const newOk =
    Boolean(name.trim() && chosenRegion && secretOk && azureIdsOk) &&
    (cloud === "gcp" ? /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId.trim()) : cloud === "azure" ? UUID.test(subscriptionId.trim()) : ack);

  const submitNew = () => {
    const base = { name: name.trim(), region: chosenRegion };
    if (cloud === "gcp") connectGcp.mutate({ ...base, projectId: projectId.trim(), serviceAccountJson: secret.trim() }, handlers);
    else if (cloud === "azure")
      connectAzure.mutate({ ...base, subscriptionId: subscriptionId.trim(), tenantId: tenantId.trim(), clientId: clientId.trim(), clientSecret: secret.trim() }, handlers);
    else connectToken.mutate({ cloud, ...base, token: secret.trim(), acknowledgeTokenReach: true }, handlers);
  };
  const submitReplace = (id: string) => {
    if (cloud === "gcp") setGcpKey.mutate({ accountId: id, serviceAccountJson: secret.trim() }, handlers);
    else if (cloud === "azure") setAzure.mutate({ accountId: id, tenantId: tenantId.trim(), clientId: clientId.trim(), clientSecret: secret.trim() }, handlers);
    else setToken.mutate({ cloud, accountId: id, token: secret.trim() }, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{current ? `${current.name} · ${label}` : `Connect ${label}`}</DialogTitle>
          <DialogDescription>
            {cloud === "azure"
              ? "Each server gets a resource group of its own, made and tagged by Ibrahim. Removing a server deletes that group and nothing else."
              : cloud === "gcp"
                ? "Each server is one instance in the project's default network, labelled ibrahim-managed. Nothing without that label and this workspace's is deleted."
                : `Ibrahim tags everything it creates ibrahim:managed and never deletes a server without that tag and this workspace's.`}
          </DialogDescription>
        </DialogHeader>

        {!isKeyCloud(cloud) && info && <Notice tone="warn">{info.reach} Every create and delete still needs an admin&apos;s approval.</Notice>}

        <div className="space-y-3 text-[13px]">
          <div className="text-muted-foreground">
            {cloud === "gcp" ? (
              <>
                Create a service account in the project, grant it <span className="text-foreground">Compute Instance Admin (v1)</span> and{" "}
                <span className="text-foreground">Compute Security Admin</span> (or a custom role with these), and download a JSON key. Test asks Google
                which of them the key holds.
                <Chips items={keyInfo.data?.gcp.permissions ?? []} />
                <p className="mt-1.5 text-xs text-fg-subtle">
                  Some organisations block service-account keys by policy. Workload Identity Federation is not supported yet.
                </p>
              </>
            ) : cloud === "azure" ? (
              <>
                Register an app in Microsoft Entra ID, add a client secret, and give it <span className="text-foreground">Contributor</span> on the
                subscription — Ibrahim makes a resource group per server, which needs subscription scope. Test asks Azure which of these actions it may take.
                <Chips items={keyInfo.data?.azure.actions ?? []} />
              </>
            ) : info ? (
              <>
                Create it at <span className="text-foreground">{info.createUrl}</span> with:
                <Chips items={info.scopes} />
                <p className="mt-1.5 text-xs text-fg-subtle">
                  {label} has no dry run, so Test checks reads only. The first server you approve confirms create access.
                </p>
              </>
            ) : (
              <Loader2 className="size-3.5 animate-spin" />
            )}
          </div>

          {!current && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cc-name">Name</Label>
                <Input id="cc-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>{cloud === "gcp" ? "Zone servers are created in" : "Region servers are created in"}</Label>
                <Select value={chosenRegion} onValueChange={(v) => setRegion(v ?? "")}>
                  <SelectTrigger className="h-8 w-full text-[13px]">
                    <SelectValue placeholder="Loading…" />
                  </SelectTrigger>
                  <SelectContent>
                    {regions.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {cloud === "gcp" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cc-project">Project id</Label>
                  <Input id="cc-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="my-project-123" className="font-mono text-xs" />
                </div>
              )}
              {cloud === "azure" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cc-sub">Subscription id</Label>
                  <Input id="cc-sub" value={subscriptionId} onChange={(e) => setSubscriptionId(e.target.value)} className="font-mono text-xs" />
                </div>
              )}
            </div>
          )}

          {cloud === "azure" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cc-tenant">Tenant (directory) id</Label>
                <Input id="cc-tenant" value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="font-mono text-xs" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cc-client">Client (application) id</Label>
                <Input id="cc-client" value={clientId} onChange={(e) => setClientId(e.target.value)} className="font-mono text-xs" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cc-secret">
              {cloud === "gcp" ? "Service-account key (JSON)" : cloud === "azure" ? "Client secret" : current ? "New token" : "Token"}
            </Label>
            {cloud === "gcp" ? (
              <Textarea
                id="cc-secret"
                rows={5}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder='{"type": "service_account", …}'
                className="font-mono text-xs"
              />
            ) : (
              <Input id="cc-secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} className="font-mono text-xs" />
            )}
          </div>

          {!current && !isKeyCloud(cloud) && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              I understand this token can change or delete any server on the account, not only the ones Ibrahim creates.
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
            <Button variant="outline" disabled={busy} onClick={() => test.mutate(current.id, { onSuccess: onResult, onError: (e) => toast.error(errorText(e), "Test failed") })}>
              {test.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Test again
            </Button>
          )}
          {current ? (
            <Button disabled={!secretOk || !azureIdsOk || busy} onClick={() => submitReplace(current.id)}>
              {busy && !test.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Replace credential
            </Button>
          ) : (
            <Button disabled={!newOk || busy} onClick={submitNew}>
              {busy ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Connect & test
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

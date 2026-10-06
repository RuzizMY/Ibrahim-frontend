"use client";

// The two questions cluster setup asks before it can plan a fix
// (KUBERNETES.md §28 CS2/CS3). Each dialog only COLLECTS answers: the plan it
// produces is run by the shipped apply / Helm dialogs, with their preview.

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useClusterSetupFix, useClusterSetupRouting } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { ClusterSetup, SetupFixPlan } from "@/lib/api/endpoints/k8s";
import { cn } from "@/lib/utils";

import { ObjectRow, OUTCOME_COPY, Summary } from "./ApplyManifestDialog";
import { Notice } from "./shared";

const errorText = (err: unknown): string => (isApiError(err) ? err.message : "The request failed");

function Choice({
  selected,
  onSelect,
  title,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
        selected ? "border-border-strong bg-elev-3" : "border-border bg-elev-2 hover:border-border-strong",
      )}
    >
      <p className="text-[13px] text-foreground">{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{children}</p>
    </button>
  );
}

// ---- Entry point: where app domains point --------------------------------------

const ADDRESS_PATTERN =
  /^((25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}|([a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i;

/**
 * Two ways a cluster gets a front door. Stating an address writes nothing to the
 * cluster — it is stored on the deploy target and read when a domain is added.
 * Letting the cluster create one is a Helm upgrade, reviewed like any other.
 */
export function EntryPointDialog({
  setup,
  saving,
  planning,
  onClose,
  onAddress,
  onLoadBalancer,
}: {
  setup: ClusterSetup;
  saving: boolean;
  planning: boolean;
  onClose: () => void;
  onAddress: (address: string) => void | Promise<void>;
  onLoadBalancer: () => void | Promise<void>;
}) {
  const stated = setup.routing.entryAddress ?? "";
  const services = setup.controller?.services ?? [];
  const lb = services.find((s) => s.type === "LoadBalancer");
  const [mode, setMode] = useState<"address" | "cluster">("address");
  const [address, setAddress] = useState(stated);

  const cleaned = address.trim().replace(/\.$/, "");
  const invalid = cleaned !== "" && !ADDRESS_PATTERN.test(cleaned);
  const looksLikeUrl = /:\/\/|\//.test(address);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Where app domains point</DialogTitle>
          <DialogDescription>
            When you add a domain to an app, its DNS record points at this cluster&apos;s front door. This is how
            the platform learns where that is.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1">
          <div className="space-y-1.5 rounded-lg border border-border bg-elev-2 px-3 py-2.5 text-xs">
            <p className="text-fg-subtle">On the cluster now</p>
            {services.length === 0 ? (
              <p className="text-muted-foreground">The controller has no Service.</p>
            ) : (
              services.map((s) => (
                <p key={s.name} className="flex flex-wrap items-center gap-2 text-foreground">
                  <span>{s.name}</span>
                  <StatusPill status={s.type === "LoadBalancer" ? (s.externalAddress ? "ok" : "warn") : "info"}>
                    {s.type}
                  </StatusPill>
                  <span className="break-all text-muted-foreground">
                    {s.type === "LoadBalancer" ? (s.externalAddress ?? "address pending") : "no public address of its own"}
                  </span>
                </p>
              ))
            )}
            {setup.controller?.usesHostPort && (
              <p className="text-muted-foreground">It also listens on ports 80 and 443 of its servers.</p>
            )}
          </div>

          <div className="space-y-2">
            <Choice
              selected={mode === "address"}
              onSelect={() => setMode("address")}
              title="I have a load balancer or a fixed IP"
            >
              You made it yourself (for example in the AWS console) and it forwards ports 80 and 443 to this
              cluster. Nothing is changed on the cluster.
            </Choice>
            <Choice
              selected={mode === "cluster"}
              onSelect={() => setMode("cluster")}
              title="Let the cluster create a load balancer"
            >
              The controller&apos;s Service becomes a LoadBalancer and your cloud makes one for it. The address
              is then read automatically.
            </Choice>
          </div>

          {mode === "address" ? (
            <div className="space-y-1.5">
              <Label className="text-xs text-foreground">Public address</Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="my-lb-123456.ap-southeast-1.elb.amazonaws.com"
                className="text-xs"
              />
              <p className="text-[11px] text-fg-subtle">
                A load balancer&apos;s DNS name, or an IP address. A name becomes a CNAME record, an IP an A
                record. Leave empty to go back to what the cluster reports
                {lb?.externalAddress ? ` (${lb.externalAddress})` : ""}.
              </p>
              {invalid && (
                <p className="text-[11px] text-error">
                  {looksLikeUrl
                    ? "Only the name or IP — no http://, port or path."
                    : "That is not an IP address or a hostname."}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <Notice tone="info">
                No AWS key is given to this platform. The cluster itself asks AWS for the load balancer, so the
                permission belongs on the cluster&apos;s servers (an IAM role), and only on clusters you run
                yourself — EKS, GKE, AKS and DigitalOcean have it built in.
              </Notice>
              {setup.controller?.kind !== "traefik" && (
                <Notice tone="warn">
                  This is available for Traefik installed as a Helm release. For another controller, change its
                  Service from the Helm tab.
                </Notice>
              )}
              <p className="text-[11px] text-fg-subtle">
                Next you review the exact change as a Helm upgrade. Nothing is written until you apply it.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {mode === "address" ? (
            <Button disabled={invalid || saving || cleaned === stated} onClick={() => void onAddress(cleaned)}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {cleaned === "" && stated ? "Use what the cluster reports" : "Save address"}
            </Button>
          ) : (
            <Button disabled={planning} onClick={() => void onLoadBalancer()}>
              {planning && <Loader2 className="size-3.5 animate-spin" />}
              Review the change
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- Traefik (CS2) -----------------------------------------------------------

export interface TraefikAnswers {
  nodes: string[];
  exposure: "hostPort" | "loadBalancer";
  address?: string;
}

export function TraefikSetupDialog({
  setup,
  pending,
  onClose,
  onSubmit,
}: {
  setup: ClusterSetup;
  pending: boolean;
  onClose: () => void;
  onSubmit: (answers: TraefikAnswers) => void | Promise<void>;
}) {
  const workers = setup.nodes.filter((n) => !n.controlPlane);
  // the schedulable workers by default; a one-server cluster has only its control plane to offer
  const [picked, setPicked] = useState<string[]>((workers.length ? workers : setup.nodes).map((n) => n.name));
  const [exposure, setExposure] = useState<"hostPort" | "loadBalancer">("hostPort");
  const [address, setAddress] = useState("");

  const pickedNodes = setup.nodes.filter((n) => picked.includes(n.name));
  const controlPlanePicked = pickedNodes.filter((n) => n.controlPlane);
  const defaultAddress = pickedNodes[0]?.address ?? "";

  const toggle = (name: string) =>
    setPicked((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Install Traefik</DialogTitle>
          <DialogDescription>
            An ingress controller is what receives traffic for your domains and hands it to the right app. Two
            answers, then you review exactly what gets installed (chart {setup.addons.traefik.chart}{" "}
            {setup.addons.traefik.version}).
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1">
          <div className="space-y-2">
            <Label className="text-xs text-foreground">Which servers take traffic from the internet?</Label>
            {setup.nodes.length === 0 ? (
              <Notice tone="error">No ready server was found on this cluster.</Notice>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {setup.nodes.map((node) => (
                  <li key={node.name}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs">
                      <input
                        type="checkbox"
                        className="size-3.5 accent-primary"
                        checked={picked.includes(node.name)}
                        onChange={() => toggle(node.name)}
                      />
                      <span className="min-w-0 flex-1 truncate text-foreground">{node.name}</span>
                      <span className="tabular-nums text-fg-subtle">{node.address || "no address"}</span>
                      {node.controlPlane && <StatusPill status="info">control plane</StatusPill>}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {controlPlanePicked.length > 0 && exposure === "hostPort" && (
              <Notice>
                {controlPlanePicked.map((n) => n.name).join(", ")} is a control-plane node. Ports 80 and 443 there are
                often already taken — for example by whatever serves Ibrahim itself — and Traefik would fail to start.
              </Notice>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-foreground">How does traffic reach those servers?</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice selected={exposure === "hostPort"} onSelect={() => setExposure("hostPort")} title="Directly, on ports 80 and 443">
                Traefik listens on the servers themselves. Works anywhere; point DNS at the server&apos;s address.
              </Choice>
              <Choice selected={exposure === "loadBalancer"} onSelect={() => setExposure("loadBalancer")} title="Through a load balancer">
                Only when the cluster can provision one (a cloud controller, or k3s ServiceLB). Otherwise its address
                stays pending.
              </Choice>
            </div>
          </div>

          {exposure === "hostPort" && (
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">
                Address DNS records should point at (optional)
              </Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={defaultAddress || "203.0.113.10"}
                className="h-8 max-w-xs text-xs tabular-nums"
              />
              <p className="text-[11px] text-fg-subtle">
                Left blank, the first chosen server&apos;s own address is used
                {defaultAddress ? ` (${defaultAddress})` : ""}. On a cloud VM that is usually a private address — enter
                the public or Elastic IP instead.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={picked.length === 0 || pending}
            onClick={() => void onSubmit({ nodes: picked, exposure, ...(address.trim() ? { address: address.trim() } : {}) })}
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            Review install
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- HTTPS (CS3) -------------------------------------------------------------

type HttpsChoice = "acme" | "external" | "certificate";

const initialChoice = (setup: ClusterSetup): HttpsChoice =>
  setup.routing.tlsMode === "external" || setup.routing.tlsMode === "certificate" ? setup.routing.tlsMode : "acme";

export function HttpsSetupDialog({
  clusterId,
  setup,
  planning,
  onClose,
  onChanged,
  onInstallCertManager,
  onIssuer,
}: {
  clusterId: string;
  setup: ClusterSetup;
  planning: boolean;
  onClose: () => void;
  /** something was stored or applied from inside this dialog */
  onChanged: () => void;
  onInstallCertManager: () => void | Promise<void>;
  onIssuer: (email: string, staging: boolean) => void | Promise<void>;
}) {
  const fix = useClusterSetupFix(clusterId);
  const routing = useClusterSetupRouting(clusterId);

  const [choice, setChoice] = useState<HttpsChoice>(initialChoice(setup));
  const [email, setEmail] = useState("");
  const [staging, setStaging] = useState(false);
  const [certificate, setCertificate] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [preview, setPreview] = useState<Extract<SetupFixPlan, { kind: "applied" }> | null>(null);
  const [previewedWith, setPreviewedWith] = useState("");
  const [error, setError] = useState<string | null>(null);

  const canInstall = !!setup.can?.createCrd && !!setup.can?.createClusterRole;
  const certKey = `${certificate}\u0000${privateKey}`;
  const previewCurrent = preview !== null && previewedWith === certKey;
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const storeExternal = async () => {
    setError(null);
    try {
      await routing.mutateAsync({ tls: { mode: "external" } });
      toast.success("HTTPS is handled in front of the cluster");
      onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const uploadCertificate = async (dryRun: boolean) => {
    setError(null);
    try {
      const plan = await fix.mutateAsync({
        fix: "certificate",
        certificate,
        privateKey,
        dryRun,
        ...(!dryRun && preview
          ? {
              expected: Object.fromEntries(
                preview.result.objects.filter((o) => o.liveVersion !== null).map((o) => [o.key, o.liveVersion!]),
              ),
            }
          : {}),
      });
      if (plan.kind !== "applied") return;
      if (dryRun) {
        setPreview(plan);
        setPreviewedWith(certKey);
        return;
      }
      if (plan.result.outcome !== "applied") {
        // stale or invalid: nothing was written, and the preview must be re-run
        setPreview(plan);
        setPreviewedWith("");
        return;
      }
      await routing.mutateAsync({ tls: { mode: "certificate" } });
      // the key has done its job; do not keep it in component state a moment longer
      setPrivateKey("");
      toast.success("Certificate installed");
      onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const busy = fix.isPending || routing.isPending || planning;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Set up HTTPS</DialogTitle>
          <DialogDescription>
            One question: who holds the certificate for the domains on{" "}
            {setup.target ? setup.target.name : "this cluster"}?
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[68vh] space-y-3 overflow-y-auto pr-1">
          <div className="grid gap-2">
            <Choice selected={choice === "acme"} onSelect={() => setChoice("acme")} title="Ibrahim gets certificates (Let's Encrypt)">
              Free certificates, issued and renewed automatically per domain. Installs cert-manager on the cluster.
            </Choice>
            <Choice selected={choice === "external"} onSelect={() => setChoice("external")} title="Cloudflare or a load balancer handles HTTPS">
              Something in front of the cluster terminates HTTPS. Nothing is installed.
            </Choice>
            <Choice selected={choice === "certificate"} onSelect={() => setChoice("certificate")} title="I have a certificate">
              A Cloudflare Origin CA certificate or a bought wildcard. It becomes the ingress controller&apos;s default.
            </Choice>
          </div>

          {!setup.target && (
            <Notice>
              No deploy target uses this cluster, so there is nowhere to record this choice. Adopt the cluster from a
              Kubernetes deploy target first.
            </Notice>
          )}

          {choice === "acme" &&
            (!setup.certManagerInstalled ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Step 1 of 2 — install cert-manager {setup.addons.certManager.version}. When its pods are running,
                  come back here for the issuer.
                </p>
                {!canInstall && (
                  <Notice>
                    This kubeconfig may not create CustomResourceDefinitions or ClusterRoles, so cert-manager cannot be
                    installed with it.
                  </Notice>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  cert-manager is installed. Step 2 of 2 — create the issuer
                  {setup.routing.ingressClass ? `, answering challenges through ${setup.routing.ingressClass}` : ""}.
                </p>
                <div className="space-y-1">
                  <Label className="text-[11px] font-normal text-fg-subtle">
                    Email — Let&apos;s Encrypt sends expiry warnings here
                  </Label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ops@example.com"
                    className="h-8 max-w-sm text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    checked={staging}
                    onChange={(e) => setStaging(e.target.checked)}
                  />
                  Use the staging issuer (certificates browsers do not trust — for testing only)
                </label>
                <Notice tone="info">
                  A domain behind a proxied (orange-cloud) Cloudflare record cannot renew this way: the challenge never
                  reaches the cluster. Use one of the other two choices for those.
                </Notice>
              </div>
            ))}

          {choice === "external" && (
            <Notice tone="info">
              App Ingresses will carry no certificate. That requires, in front of the cluster, either Cloudflare with
              SSL mode Full (strict) and an Origin CA certificate on the controller (the third choice), or a load
              balancer listener with its own certificate forwarding to port 80.
            </Notice>
          )}

          {choice === "certificate" && (
            <div className="space-y-2">
              {!setup.controller && <Notice>Install an ingress controller first — the certificate becomes its default.</Notice>}
              {setup.controller && setup.controller.kind !== "traefik" && (
                <Notice>
                  The Secret is created in {setup.controller.namespace}, but making it the default certificate of{" "}
                  {setup.controller.kind} is a controller flag (--default-ssl-certificate) you set yourself.
                </Notice>
              )}
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Certificate (PEM, with its chain)</Label>
                <Textarea
                  value={certificate}
                  onChange={(e) => setCertificate(e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  spellCheck={false}
                  className="max-h-40 min-h-24 font-mono text-xs md:text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Private key (PEM, unencrypted)</Label>
                <Textarea
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder="-----BEGIN PRIVATE KEY-----"
                  spellCheck={false}
                  autoComplete="off"
                  className="max-h-40 min-h-24 font-mono text-xs md:text-xs"
                />
                <p className="text-[11px] text-fg-subtle">
                  The key goes to the cluster only. It is not stored by Ibrahim and is never shown again.
                </p>
              </div>

              {previewCurrent && preview && (
                <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
                  <p className="text-xs text-foreground">
                    {preview.certificate.names.join(", ") || preview.certificate.subject}
                    <span className="text-fg-subtle"> · valid until {preview.certificate.notAfter.slice(0, 10)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <Summary result={preview.result} /> in {preview.secret.namespace}
                  </p>
                  {preview.result.outcome !== "validated" && (
                    <Notice tone={OUTCOME_COPY[preview.result.outcome].tone}>{OUTCOME_COPY[preview.result.outcome].text}</Notice>
                  )}
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {preview.result.objects.map((o) => (
                      <ObjectRow key={o.key} object={o} defaultOpen={o.status === "failed"} />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {choice === "acme" && !setup.certManagerInstalled && (
            <Button disabled={busy || !canInstall} onClick={() => void onInstallCertManager()}>
              {planning && <Loader2 className="size-3.5 animate-spin" />}
              Review cert-manager install
            </Button>
          )}
          {choice === "acme" && setup.certManagerInstalled && (
            <Button disabled={busy || !emailOk || !setup.target} onClick={() => void onIssuer(email.trim(), staging)}>
              {planning && <Loader2 className="size-3.5 animate-spin" />}
              Review issuer
            </Button>
          )}
          {choice === "external" && (
            <Button disabled={busy || !setup.target} onClick={() => void storeExternal()}>
              {routing.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Use this
            </Button>
          )}
          {choice === "certificate" &&
            (previewCurrent && preview?.result.outcome === "validated" ? (
              <Button disabled={busy || !setup.target} onClick={() => void uploadCertificate(false)}>
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                Install certificate
              </Button>
            ) : (
              <Button
                disabled={busy || !certificate.trim() || !privateKey.trim() || !setup.controller}
                onClick={() => void uploadCertificate(true)}
              >
                {fix.isPending && <Loader2 className="size-3.5 animate-spin" />}
                Preview
              </Button>
            ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

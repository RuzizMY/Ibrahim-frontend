"use client";

// docs/BARE_HOST.md B0 — servers Ibrahim creates for an application, in the
// customer's own AWS or DigitalOcean account. The public edition opens the create
// dialog from a Capacity Report's recommendation; the private edition has no
// Capacity module, so the size is picked here from the same list-price catalogue
// the server prices against (sizes outside it are refused there by name).
//
// Shown only where a server can matter to this app: its environment deploys to a
// server (ssh · Fleet Agent), or servers were already made for it. A Kubernetes,
// Swarm, Vercel or Railway app gets nothing here — /infrastructure still creates one.

import { useState } from "react";
import { Server } from "lucide-react";
import { Frame } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CLOUD_LABEL, CloudServersPanel, CreateServerDialog, type ServerOption } from "@/components/cloud/CloudServers";
import { useApplication } from "@/hooks/api/useApplications";
import { useCloudServers } from "@/hooks/api/useCloudServers";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
type ServerCloud = "aws" | "digitalocean";

/** mirrors the backend catalogue (`capacity/prices.ts`) and the AWS role's instance-type allow-list */
const SIZES: Record<"aws" | "digitalocean", Array<{ instanceType: string; shape: string }>> = {
  aws: [
    { instanceType: "t3.small", shape: "2 vCPU · 2 GB (burstable)" },
    { instanceType: "t3.medium", shape: "2 vCPU · 4 GB (burstable)" },
    { instanceType: "t3.large", shape: "2 vCPU · 8 GB (burstable)" },
    { instanceType: "c6i.large", shape: "2 vCPU · 4 GB" },
    { instanceType: "m6i.large", shape: "2 vCPU · 8 GB" },
    { instanceType: "m6i.xlarge", shape: "4 vCPU · 16 GB" },
  ],
  digitalocean: [
    { instanceType: "s-1vcpu-1gb", shape: "1 vCPU · 1 GB" },
    { instanceType: "s-1vcpu-2gb", shape: "1 vCPU · 2 GB" },
    { instanceType: "s-2vcpu-2gb", shape: "2 vCPU · 2 GB" },
    { instanceType: "s-2vcpu-4gb", shape: "2 vCPU · 4 GB" },
    { instanceType: "s-4vcpu-8gb", shape: "4 vCPU · 8 GB" },
    { instanceType: "s-8vcpu-16gb", shape: "8 vCPU · 16 GB" },
  ],
};

/** targets that deploy onto one machine — the only ones a new server can host */
const SERVER_TARGETS = new Set(["ssh", "agent"]);

export function AppServers({ appId }: { appId: string }) {
  const app = useApplication(appId);
  const environments = app.data?.environments ?? [];
  const [cloud, setCloud] = useState<ServerCloud>("digitalocean");
  const [size, setSize] = useState<string>(SIZES.digitalocean[1]!.instanceType);
  const [option, setOption] = useState<ServerOption | null>(null);

  const pick = (c: ServerCloud) => {
    setCloud(c);
    setSize(SIZES[c][1]!.instanceType);
  };
  const chosen = SIZES[cloud].find((s) => s.instanceType === size);

  const servers = useCloudServers(appId);
  const { items: targets } = useScopedRelations(appId, "deploy_target");
  const runsOnServer = targets.some((t) => SERVER_TARGETS.has(t.entity.ref.targetType ?? ""));
  const hasServers = (servers.data?.items.length ?? 0) > 0;
  if (!runsOnServer && !hasServers) return null;

  return (
    <Frame crumbs={["cloud", "Servers Ibrahim created"]}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>Cloud</Label>
            <Select value={cloud} onValueChange={(v) => pick((v ?? "digitalocean") as ServerCloud)}>
              <SelectTrigger className="h-8 w-40 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="digitalocean">{CLOUD_LABEL.digitalocean}</SelectItem>
                <SelectItem value="aws">{CLOUD_LABEL.aws}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Size</Label>
            <Select value={size} onValueChange={(v) => setSize(v ?? size)}>
              <SelectTrigger className="h-8 w-64 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SIZES[cloud].map((s) => (
                  <SelectItem key={s.instanceType} value={s.instanceType}>
                    {s.instanceType} · {s.shape}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!chosen || environments.length === 0}
            onClick={() => chosen && setOption({ cloud, instanceType: chosen.instanceType, shape: chosen.shape, monthlyUsd: null })}
          >
            <Server className="mr-1 size-3.5" /> Create a server…
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          The price and the account&apos;s room are checked before anything is asked for, and an admin approves the request before the
          server is made.
        </p>

        <CloudServersPanel appId={appId} />
      </div>

      {environments.length > 0 && (
        <CreateServerDialog
          key={option ? `${option.cloud}-${option.instanceType}` : "closed"}
          appId={appId}
          environments={environments}
          defaultEnvironmentId={environments[0]!.id}
          option={option}
          onOpenChange={(open) => !open && setOption(null)}
        />
      )}
    </Frame>
  );
}

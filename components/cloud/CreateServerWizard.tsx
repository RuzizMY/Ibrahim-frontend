"use client";

// docs/BARE_HOST.md C1 — "Create a new server": one wizard, opened from /infrastructure →
// Connect and from a cloud account on /cloud. Four steps, each a question the person can
// answer without knowing the cloud:
//
//   1. Where   — the account, and whether it may create a server at all (ok · denied ·
//                unknown, read before anything is offered; denied names what to grant)
//   2. Size    — region and size from the provider, with the list price and the quota
//                preflight for the one picked
//   3. Setup   — SSH (off by default, or from one address with your key; the root
//                password is always locked), a web stack, and hardening
//   4. Review  — a name and the request in sentences
//
// Nothing is created here: the request waits for an admin (someone else unless the
// workspace has one member). Once approved, the server installs the agent, enrolls, and
// the preset is applied step by step — the progress shows on its row.

import { useMemo, useState } from "react";
import { CircleCheck, CircleHelp, CircleX, Cloud, Loader2 } from "lucide-react";
import { toast } from "@/components/api/toast";
import { Notice, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AwsConnectDialog, CLOUD_LABEL, DoConnectDialog } from "@/components/cloud/CloudServers";
import { CONNECTABLE_CLOUDS, ConnectCloudDialog, type ConnectableCloud } from "@/components/cloud/ConnectCloudDialog";
import {
  useMyIp,
  useRequestCloudServer,
  useServerAccounts,
  useServerCapability,
  useServerPreflight,
  useServerSizes,
} from "@/hooks/api/useCloudServers";
import { cn } from "@/lib/utils";
import type { ServerCloud, StackPreset } from "@/lib/api/endpoints/cloud-servers";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const usd = (n: number | null) =>
  n === null ? "not priced" : `${n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 })}/month`;

const PRESETS: Array<{ value: StackPreset; label: string; says: string }> = [
  { value: "none", label: "Nothing — a bare server", says: "Just Ubuntu and the agent. Add software later from the server’s Software tab." },
  { value: "nginx-php", label: "nginx + PHP 8.3", says: "nginx, PHP 8.3 (FPM) and Composer — for Laravel, WordPress or plain PHP sites." },
  { value: "nginx-node", label: "nginx + Node.js 22", says: "nginx in front of Node.js 22 — for apps that listen on a local port." },
  { value: "caddy", label: "Caddy", says: "Caddy, which gets its own HTTPS certificates." },
  { value: "traefik", label: "Traefik", says: "Traefik, for proxying to apps. It does not serve PHP." },
]

const STEPS = ["Where", "Size", "Setup", "Review"] as const;

export function CreateServerWizard({
  open,
  onOpenChange,
  defaultAccountId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** opened from one account on /cloud */
  defaultAccountId?: string;
}) {
  const accounts = useServerAccounts();
  const items = useMemo(() => accounts.data?.items ?? [], [accounts.data]);
  const ready = items.filter((a) => a.provisioningReady);
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string | null>(defaultAccountId ?? null);
  // the first ready account until one is picked
  const accountId = picked ?? ready[0]?.id ?? null;
  const account = ready.find((a) => a.id === accountId) ?? null;
  const [pickedRegion, setRegion] = useState<string | null>(null);
  const region = pickedRegion ?? account?.region ?? null;
  const [size, setSize] = useState<string | null>(null);
  const [sshMode, setSshMode] = useState<"off" | "restricted">("off");
  const [typedCidr, setCidr] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState("");
  const [preset, setPreset] = useState<StackPreset>("nginx-php");
  const [harden, setHarden] = useState(true);
  const [name, setName] = useState("");
  const [connect, setConnect] = useState<ServerCloud | null>(null);

  const cap = useServerCapability(accountId);
  const sizes = useServerSizes(step >= 1 ? accountId : null, region);
  const pre = useServerPreflight(step >= 1 ? accountId : null, size, region ?? undefined);
  const myIp = useMyIp(sshMode === "restricted");
  // prefilled with the address the plane sees, until the person types their own
  const cidr = typedCidr ?? myIp.data?.cidr ?? "";
  const request = useRequestCloudServer();

  const capState = cap.data?.capability.state;
  const chosenSize = sizes.data?.sizes.find((s) => s.name === size) ?? null;
  const cleanName = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const presetInfo = PRESETS.find((p) => p.value === preset)!;

  const canNext = [
    Boolean(account) && (capState === "ok" || capState === "unknown"),
    Boolean(size) && Boolean(pre.data?.preflight.ok),
    sshMode === "off" || Boolean(cidr.trim()),
    Boolean(cleanName),
  ][step];

  function reset() {
    setStep(0);
    setSize(null);
    setName("");
  }

  function submit() {
    if (!account || !size) return;
    request.mutate(
      {
        cloudAccountId: account.id,
        instanceType: size,
        region: region ?? undefined,
        name: cleanName,
        setup: {
          preset,
          harden,
          ssh: {
            mode: sshMode,
            ...(sshMode === "restricted" ? { cidr: cidr.trim() } : {}),
            ...(publicKey.trim() ? { publicKey: publicKey.trim() } : {}),
          },
        },
      },
      {
        onSuccess: () => {
          toast.success("Request sent — an admin approves it, then the server builds itself");
          reset();
          onOpenChange(false);
        },
        onError: (e) => toast.error(errorText(e), "Not requested"),
      },
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create a new server</DialogTitle>
            <DialogDescription>
              In your own cloud account. It boots Ubuntu 24.04, installs the agent and joins this fleet — nothing is created until an admin approves.
            </DialogDescription>
          </DialogHeader>

          <ol className="flex gap-1 text-xs">
            {STEPS.map((label, i) => (
              <li
                key={label}
                className={cn(
                  "flex-1 rounded-md border px-2 py-1 text-center",
                  i === step ? "border-border-strong bg-elev-2 text-foreground" : "border-border text-muted-foreground",
                )}
              >
                {i + 1}. {label}
              </li>
            ))}
          </ol>

          <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1 text-[13px]">
            {step === 0 && (
              <>
                {accounts.isLoading && (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Reading your cloud accounts…
                  </p>
                )}
                {accounts.data && ready.length === 0 && (
                  <Notice tone="info">No cloud account is connected for creating servers yet. Connect one first.</Notice>
                )}
                {ready.length > 0 && (
                  <div className="space-y-1.5">
                    <Label>Cloud account</Label>
                    <Select
                      value={accountId}
                      onValueChange={(v) => {
                        setPicked(v ?? null);
                        setRegion(null);
                        setSize(null);
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pick an account" />
                      </SelectTrigger>
                      <SelectContent>
                        {ready.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} — {CLOUD_LABEL[a.provider]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {account && (
                  <div className="rounded-md border border-border bg-elev-2 p-3">
                    {cap.isLoading && (
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" /> Checking this account may create a server…
                      </p>
                    )}
                    {cap.isError && <p className="text-error">{errorText(cap.error)}</p>}
                    {cap.data && (
                      <div className="flex items-start gap-2">
                        {capState === "ok" ? (
                          <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" />
                        ) : capState === "unknown" ? (
                          <CircleHelp className="mt-0.5 size-4 shrink-0 text-warn" />
                        ) : (
                          <CircleX className="mt-0.5 size-4 shrink-0 text-error" />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-foreground">
                            {capState === "ok"
                              ? "This account may create servers."
                              : capState === "unknown"
                                ? "Nothing refused — confirmed on the first create."
                                : "This account may not create servers."}
                          </p>
                          <p className="break-words text-xs text-muted-foreground">{cap.data.capability.detail}</p>
                          {cap.data.capability.missing && (
                            <p className="text-xs">
                              Grant: <span className="font-mono text-foreground">{cap.data.capability.missing}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  Connect another:
                  <Button size="sm" variant="ghost" onClick={() => setConnect("aws")}>
                    <Cloud className="mr-1 size-3.5" /> AWS
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConnect("digitalocean")}>
                    <Cloud className="mr-1 size-3.5" /> DigitalOcean
                  </Button>
                  {CONNECTABLE_CLOUDS.map((c) => (
                    <Button key={c} size="sm" variant="ghost" onClick={() => setConnect(c)}>
                      <Cloud className="mr-1 size-3.5" /> {CLOUD_LABEL[c]}
                    </Button>
                  ))}
                </div>
              </>
            )}

            {step === 1 && account && (
              <>
                <div className="space-y-1.5">
                  <Label>Region</Label>
                  <Select
                    value={region}
                    onValueChange={(v) => {
                      setRegion(v ?? account.region);
                      setSize(null);
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {account.regions.map((r) => (
                        <SelectItem key={r} value={r}>
                          {r}
                          {r === account.region ? " (the account’s default)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Size</Label>
                  {sizes.isLoading && (
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" /> Reading sizes…
                    </p>
                  )}
                  {sizes.isError && <p className="text-error">{errorText(sizes.error)}</p>}
                  <div className="divide-y divide-border rounded-md border border-border">
                    {(sizes.data?.sizes ?? []).map((s) => (
                      <button
                        key={s.name}
                        type="button"
                        disabled={!s.available}
                        onClick={() => setSize(s.name)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/40 disabled:opacity-50",
                          size === s.name && "bg-elev-2",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <span className={cn("size-3 rounded-full border", size === s.name ? "border-foreground bg-foreground" : "border-border-strong")} />
                          <span className="font-mono text-xs text-foreground">{s.name}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {s.vcpu} vCPU · {s.memoryGb} GB
                          </span>
                        </span>
                        <span className="text-xs tabular-nums text-foreground">{s.available ? usd(s.monthlyUsd) : "not on sale here"}</span>
                      </button>
                    ))}
                  </div>
                  {chosenSize && <p className="text-[11px] text-fg-subtle">{chosenSize.note}</p>}
                </div>
                {size && (
                  <div className="rounded-md border border-border bg-elev-2 p-3">
                    {pre.isLoading && (
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" /> Checking quota, region and network…
                      </p>
                    )}
                    {pre.isError && <p className="text-error">{errorText(pre.error)}</p>}
                    {pre.data && (
                      <ul className="space-y-1.5">
                        {pre.data.preflight.checks.map((c) => (
                          <li key={c.id} className="flex items-start gap-2 text-xs">
                            {c.ok ? <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-ok" /> : <CircleX className="mt-0.5 size-3.5 shrink-0 text-error" />}
                            <span>
                              <span className="text-foreground">{c.label}</span> <span className="text-muted-foreground">— {c.detail}</span>
                              {c.fix && <span className="block break-all font-mono text-[11px] text-fg-subtle">{c.fix}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <div className="space-y-2">
                  <Label>SSH</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ["off", "Off (recommended)", "No SSH port is opened. The agent’s terminal and file browser work without it."],
                        ["restricted", "From one address", "Port 22 opens to one address only, for your own key."],
                      ] as const
                    ).map(([value, label, says]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setSshMode(value)}
                        className={cn(
                          "rounded-md border px-3 py-2 text-left hover:bg-muted/40",
                          sshMode === value ? "border-border-strong bg-elev-2" : "border-border",
                        )}
                      >
                        <span className="block text-foreground">{label}</span>
                        <span className="block text-xs text-muted-foreground">{says}</span>
                      </button>
                    ))}
                  </div>
                  {sshMode === "restricted" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Allowed from</Label>
                      <Input className="font-mono text-xs" value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="203.0.113.7/32" />
                      <p className="text-[11px] text-fg-subtle">
                        Filled with the address Ibrahim sees you at — behind a VPN or proxy that may not be yours. At most a /24.
                      </p>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label className="text-xs">Your public key (optional)</Label>
                    <textarea
                      className="min-h-[56px] w-full rounded-md border border-border bg-transparent p-2 font-mono text-[11px] outline-none focus-visible:border-border-strong"
                      spellCheck={false}
                      value={publicKey}
                      onChange={(e) => setPublicKey(e.target.value)}
                      placeholder="ssh-ed25519 AAAA… you@laptop"
                    />
                    <p className="text-[11px] text-fg-subtle">The root password is always locked, so a key is the only way in over SSH.</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Web stack</Label>
                  <Select value={preset} onValueChange={(v) => setPreset((v ?? "none") as StackPreset)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRESETS.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-fg-subtle">{presetInfo.says}</p>
                </div>

                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={harden} onChange={(e) => setHarden(e.target.checked)} />
                  <span>
                    <span className="block text-foreground">Harden the host</span>
                    <span className="block text-xs text-muted-foreground">
                      Automatic security updates, fail2ban, no root password login over SSH, and a firewall that keeps SSH and the web ports open.
                    </span>
                  </span>
                </label>
              </>
            )}

            {step === 3 && account && (
              <>
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="web-1" />
                  {name && cleanName !== name && <p className="text-[11px] text-fg-subtle">Saved as {cleanName || "—"}</p>}
                </div>
                <ul className="space-y-1.5 rounded-md border border-border bg-elev-2 p-3 text-[13px]">
                  <li>
                    A <span className="font-mono text-xs text-foreground">{size}</span> in{" "}
                    <span className="text-foreground">
                      {account.name} ({CLOUD_LABEL[account.provider]}, {region})
                    </span>{" "}
                    — <span className="tabular-nums text-foreground">{usd(chosenSize?.monthlyUsd ?? null)}</span> list price.
                  </li>
                  <li>
                    {sshMode === "off" ? "No SSH — only ports 80 and 443 are open." : `SSH from ${cidr.trim()}${publicKey.trim() ? " with your key" : " (add a key, or it cannot be used)"}; 80 and 443 for the web.`}{" "}
                    The root password is locked.
                  </li>
                  <li>
                    Then: {harden ? "hardening, " : ""}
                    {presetInfo.value === "none" ? "nothing else installed" : `install ${presetInfo.label}`}.
                  </li>
                  <li className="text-muted-foreground">An admin approves before anything is created. Everything made is tagged so Ibrahim can prove it is its own.</li>
                </ul>
              </>
            )}
          </div>

          <DialogFooter className="items-center">
            {step === 0 && capState === "denied" && (
              <StatusPill status="error" className="mr-auto">
                create not allowed
              </StatusPill>
            )}
            <Button variant="outline" onClick={() => (step === 0 ? onOpenChange(false) : setStep(step - 1))}>
              {step === 0 ? "Cancel" : "Back"}
            </Button>
            {step < STEPS.length - 1 ? (
              <Button disabled={!canNext} onClick={() => setStep(step + 1)}>
                Next
              </Button>
            ) : (
              <Button className="cta" disabled={!canNext || request.isPending} onClick={submit}>
                {request.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : null} Ask to create
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AwsConnectDialog open={connect === "aws"} onOpenChange={(o) => !o && setConnect(null)} account={items.find((a) => a.provider === "aws" && a.connect) ?? null} />
      <DoConnectDialog open={connect === "digitalocean"} onOpenChange={(o) => !o && setConnect(null)} />
      {connect && (CONNECTABLE_CLOUDS as string[]).includes(connect) && (
        <ConnectCloudDialog key={connect} cloud={connect as ConnectableCloud} open onOpenChange={(o) => !o && setConnect(null)} />
      )}
    </>
  );
}

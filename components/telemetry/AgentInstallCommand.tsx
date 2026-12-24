"use client";

// The one command a host runs to join the fleet. Every enrollment screen mounts this —
// the Connect wizard (servers, Docker hosts, clusters) and a rotated join token — so a host is always one paste
// away: no binary to pick, download, copy over and chmod first.
//
// The OS is chosen BEFORE this renders (the enroll form asks), so the command shown is the
// one for that machine; the switcher stays for the person who picked the wrong one.
//
// The script detects the CPU, downloads the newest signed build from THIS plane, checks
// its sha256, installs it and runs `ibrahim-agent install` (enroll → system service).

import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Download } from "lucide-react";

import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { useAgentInstaller } from "@/hooks/api/useInfra";
import {
  AGENT_DOWNLOADS,
  HOST_OS,
  agentDownloadUrl,
  installCommand,
  scriptFor,
  uninstallCommand,
  type HostOs,
} from "@/lib/agent-install";
import { API_BASE } from "@/lib/api/config";
import { cn } from "@/lib/utils";

const CAPABILITIES: { key: "allowScript" | "allowTerminal" | "allowHarden" | "allowWeb" | "allowBackup" | "allowDatabase"; label: string }[] = [
  { key: "allowTerminal", label: "Browser terminal" },
  { key: "allowScript", label: "Run scripts (remediation, deploys)" },
  // docs/BARE_HOST.md H1 — Linux only; the agent reports host.harden when this is set
  { key: "allowHarden", label: "Host hardening (firewall, fail2ban, SSH)" },
  // docs/BARE_HOST.md W1 — Linux only; the agent reports web.nginx when this is set
  { key: "allowWeb", label: "Web hosting (nginx, PHP sites)" },
  { key: "allowBackup", label: "Backups (databases and files to your own storage)" },
  { key: "allowDatabase", label: "Databases (PostgreSQL, MySQL, Redis, Elasticsearch… as Docker containers)" },
];

/** Host features the agent only offers on Linux; never put on a macOS/Windows command. */
const LINUX_ONLY = new Set(["allowHarden", "allowWeb", "allowBackup", "allowDatabase"]);

/** What happens after the paste, per OS — the part that genuinely differs. */
const AFTER: Record<HostOs, { where: string; shell: string; service: string; logs: string }> = {
  linux: {
    where: "/usr/local/bin/ibrahim-agent",
    shell: "Terminal on the Linux host (SSH)",
    service: "a systemd service (ibrahim-agent)",
    logs: "journalctl -u ibrahim-agent -f",
  },
  macos: {
    where: "/usr/local/bin/ibrahim-agent",
    shell: "Terminal on the Mac",
    service: "a launchd daemon (ibrahim-agent)",
    logs: "log stream --predicate 'process == \"ibrahim-agent\"'",
  },
  windows: {
    where: "C:\\Program Files\\Ibrahim\\ibrahim-agent.exe",
    shell: "PowerShell — Run as Administrator",
    service: "the \"Ibrahim infra agent\" Windows service",
    logs: "Get-Service ibrahim-agent",
  },
};

export function AgentInstallCommand({
  joinToken,
  environment,
  os: initialOs = "linux",
  showCapabilities = true,
  reenroll = false,
  className,
}: {
  joinToken: string;
  environment?: string;
  /** the OS the person said this host runs */
  os?: HostOs;
  /** the opt-in host flags; off for a fleet image where they belong in the template */
  showCapabilities?: boolean;
  /** a rotated token: the host already has an identity the script must discard first */
  reenroll?: boolean;
  className?: string;
}) {
  const [os, setOs] = useState<HostOs>(initialOs);
  const [caps, setCaps] = useState({ allowScript: false, allowTerminal: false, allowHarden: false, allowWeb: false, allowBackup: false, allowDatabase: false });
  const [manual, setManual] = useState(false);
  const installer = useAgentInstaller();

  const command = useMemo(
    () =>
      installCommand(scriptFor(os), {
        joinToken,
        environment,
        reenroll,
        ...caps,
        // Linux-only; a box ticked before switching OS must not follow
        allowHarden: caps.allowHarden && os === "linux",
        allowWeb: caps.allowWeb && os === "linux",
        allowBackup: caps.allowBackup && os === "linux",
        allowDatabase: caps.allowDatabase && os === "linux",
      }),
    [os, joinToken, environment, reenroll, caps],
  );

  const releaseOs = os === "macos" ? "darwin" : os;
  const script = os === "windows" ? "install.ps1" : "install.sh";
  const status = installer.data;
  // only warn on a definite answer — a plane the browser cannot reach is a different
  // problem, and the command itself says so on the host
  const missingScript = status ? !status.installers.includes(script) : false;
  const missingBuild = status ? !status.builds.some((b) => b.os === releaseOs && b.version) : false;
  const version = status?.builds.find((b) => b.os === releaseOs && b.version)?.version;
  const after = AFTER[os];
  const osLabel = HOST_OS.find((o) => o.id === os)?.label ?? os;
  const envFlag = environment ? ` --environment ${environment}` : "";
  const downloads = AGENT_DOWNLOADS.filter((d) => d.os === releaseOs);

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Host operating system" className="inline-flex rounded-md border border-border bg-elev-2 p-0.5">
          {HOST_OS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={os === t.id}
              onClick={() => setOs(t.id)}
              className={cn(
                "rounded-[5px] px-2.5 py-1 text-xs transition-colors",
                os === t.id ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {version && <span className="tabular-nums text-[11px] text-fg-subtle">agent {version}</span>}
      </div>

      {(missingScript || missingBuild) && (
        <p className="flex items-start gap-2 rounded-md bg-warn/10 px-2.5 py-2 text-xs text-warn">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            This plane has no {missingScript ? script : `${osLabel} agent build`} to serve yet, so the
            command will stop with that message. An operator publishes one from ibrahim-service with{" "}
            <span className="font-mono">npm run agent:release -- ../agent-go/dist</span> (or sets{" "}
            <span className="font-mono">AGENT_DIST_DIR</span>).
          </span>
        </p>
      )}

      <CopyBlock text={command.text} copyText={command.copy} label={after.shell} />

      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>
          {os === "windows" ? "Open PowerShell as Administrator" : "Open a terminal on the host"} and paste the
          command{os === "windows" ? "" : " (it asks for your sudo password)"}.
        </li>
        <li>
          It downloads the {osLabel} agent from this plane, checks its sha256 and installs it to{" "}
          <span className="font-mono">{after.where}</span>.
        </li>
        <li>
          It enrolls with the token and starts {after.service} — the host appears here as online. Running it
          again is safe; the host keeps its identity.
        </li>
      </ol>
      {os === "windows" && (
        <p className="text-[11px] text-fg-subtle">
          Windows hosts need <span className="font-mono">AGENT_WINDOWS_ENABLED=1</span> on the plane.
        </p>
      )}

      {showCapabilities && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="text-[11px] text-fg-subtle">Also allow</span>
          {CAPABILITIES.filter((c) => !LINUX_ONLY.has(c.key) || os === "linux").map((c) => (
            <label key={c.key} className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--brand)]"
                checked={caps[c.key]}
                onChange={(e) => setCaps((prev) => ({ ...prev, [c.key]: e.target.checked }))}
              />
              {c.label}
            </label>
          ))}
        </div>
      )}

      <div className="rounded-lg border border-border">
        <button
          type="button"
          onClick={() => setManual((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs text-muted-foreground hover:text-foreground"
          aria-expanded={manual}
        >
          No internet on the host, or rather install by hand?
          <ChevronDown className={cn("size-3.5 transition-transform", manual && "rotate-180")} />
        </button>
        {manual && (
          <div className="space-y-3 border-t border-border p-3">
            <p className="text-xs text-muted-foreground">
              Download the {osLabel} binary, copy it to the host, then run its{" "}
              <span className="font-mono">install</span>.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {downloads.map((d) => (
                <a
                  key={`${d.os}-${d.arch}`}
                  href={agentDownloadUrl(d.os, d.arch)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-elev-2 px-2 py-1 text-xs text-muted-foreground hover:border-border-strong hover:text-foreground"
                >
                  <Download className="size-3" />
                  {d.label}
                </a>
              ))}
            </div>
            <CopyBlock
              label="Then, on the host"
              text={
                os === "windows"
                  ? `.\\ibrahim-agent-windows-amd64.exe install --url ${API_BASE} --join-token ${joinToken}${envFlag}`
                  : `sudo install -m 0755 ibrahim-agent-${releaseOs}-<amd64|arm64> /usr/local/bin/ibrahim-agent\nsudo ibrahim-agent install --url ${API_BASE} --join-token ${joinToken}${envFlag}`
              }
            />
            <CopyBlock label="Agent logs" text={after.logs} />
            <CopyBlock label="Remove later" text={uninstallCommand(scriptFor(os))} />
          </div>
        )}
      </div>
    </div>
  );
}

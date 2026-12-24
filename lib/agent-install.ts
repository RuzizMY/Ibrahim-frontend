// The one-line agent install command (ibrahim-service `infra/install-routes.ts`,
// agent-go `install/install.{sh,ps1}`). One builder for every screen that hands a host
// its command — the Connect wizard and a rotated join token — so
// the flags cannot drift between them.

import { API_BASE } from "@/lib/api/config";

export type InstallOs = "unix" | "windows";

/** What a person picks; Linux and macOS share install.sh but not their service manager. */
export type HostOs = "linux" | "macos" | "windows";

export const HOST_OS: { id: HostOs; label: string; detail: string }[] = [
  { id: "linux", label: "Linux", detail: "Ubuntu, Debian, RHEL, Amazon Linux, Alpine… · systemd" },
  { id: "macos", label: "macOS", detail: "Apple silicon or Intel · launchd" },
  { id: "windows", label: "Windows", detail: "Windows Server 2016+ · Windows service" },
];

export const scriptFor = (os: HostOs): InstallOs => (os === "windows" ? "windows" : "unix");

/** Normalize anything an API or form calls an OS ("darwin", "Windows Server"…) to a HostOs. */
export function toHostOs(v: string | null | undefined): HostOs {
  const s = (v ?? "").toLowerCase();
  if (s.startsWith("win")) return "windows";
  if (s === "darwin" || s.startsWith("mac")) return "macos";
  return "linux";
}

export interface InstallOptions {
  joinToken: string;
  environment?: string;
  /** --allow-script: run-script / run-powershell remediation */
  allowScript?: boolean;
  /** --allow-terminal: the browser terminal */
  allowTerminal?: boolean;
  /** --allow-harden: firewall, fail2ban, automatic updates, SSH lockdown (docs/BARE_HOST.md H1) */
  allowHarden?: boolean;
  /** --allow-web: the install catalog, nginx sites, PHP pools (docs/BARE_HOST.md W1) */
  allowWeb?: boolean;
  /** --allow-backup: database + file backups to your own storage (docs/BARE_HOST.md BK) */
  allowBackup?: boolean;
  /** --allow-database: one-click databases as Docker containers */
  allowDatabase?: boolean;
  /** --allowed-paths: file browser prefixes, `:`/`;`/`,` separated */
  allowedPaths?: string;
  /** --reenroll: discard the host's old identity (after a credential rotation) */
  reenroll?: boolean;
}

export interface Command {
  /** wrapped across lines for reading */
  text: string;
  /** one line, what lands on the clipboard — a lost trailing `\` cannot break it */
  copy: string;
}

/** POSIX single-quote, only when needed so the common case stays readable. */
function shq(v: string): string {
  return /^[A-Za-z0-9_.:/@%+=,-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`;
}

/** PowerShell single-quoted literal ('' escapes '). */
function psq(v: string): string {
  return /^[A-Za-z0-9_.:/@%+=,-]+$/.test(v) ? v : `'${v.replace(/'/g, "''")}'`;
}

export function installCommand(os: InstallOs, o: InstallOptions): Command {
  const env = o.environment?.trim();
  const paths = o.allowedPaths?.trim();
  if (os === "windows") {
    const extra: string[] = [];
    if (o.allowScript) extra.push("'--allow-script'");
    if (o.allowTerminal) extra.push("'--allow-terminal'");
    if (o.allowHarden) extra.push("'--allow-harden'");
    if (o.allowWeb) extra.push("'--allow-web'");
    if (o.allowBackup) extra.push("'--allow-backup'");
    if (o.allowDatabase) extra.push("'--allow-database'");
    // always quoted: inside an array a bare `C:\srv;C:\www` would be split at the `;`
    if (paths) extra.push("'--allowed-paths'", `'${paths.replace(/'/g, "''")}'`);
    const lines = [
      `& ([scriptblock]::Create((irm ${API_BASE}/agent/install.ps1)))`,
      `-Url ${API_BASE}`,
      `-JoinToken ${psq(o.joinToken)}`,
      ...(env ? [`-Environment ${psq(env)}`] : []),
      ...(extra.length ? [`-AgentArgs ${extra.join(",")}`] : []),
      ...(o.reenroll ? ["-Reenroll"] : []),
    ];
    return {
      text: lines.map((l, i) => (i === 0 ? l : `  ${l}`)).join(" `\n"),
      copy: lines.join(" "),
    };
  }
  const lines = [
    `curl -fsSL ${API_BASE}/agent/install.sh | sudo sh -s --`,
    `--url ${API_BASE}`,
    `--join-token ${shq(o.joinToken)}`,
    ...(env ? [`--environment ${shq(env)}`] : []),
    ...(o.allowScript ? ["--allow-script"] : []),
    ...(o.allowTerminal ? ["--allow-terminal"] : []),
    ...(o.allowHarden ? ["--allow-harden"] : []),
    ...(o.allowWeb ? ["--allow-web"] : []),
    ...(o.allowBackup ? ["--allow-backup"] : []),
    ...(o.allowDatabase ? ["--allow-database"] : []),
    ...(paths ? [`--allowed-paths ${shq(paths)}`] : []),
    ...(o.reenroll ? ["--reenroll"] : []),
  ];
  return {
    text: lines.map((l, i) => (i === 0 ? l : `  ${l}`)).join(" \\\n"),
    copy: lines.join(" "),
  };
}

/** Uninstall — same script, no token. */
export function uninstallCommand(os: InstallOs): string {
  return os === "windows"
    ? `& ([scriptblock]::Create((irm ${API_BASE}/agent/install.ps1))) -Url ${API_BASE} -Uninstall`
    : `curl -fsSL ${API_BASE}/agent/install.sh | sudo sh -s -- --uninstall`;
}

/** Direct binary links, for the "install by hand" disclosure (air-gapped copy, scp). */
export const AGENT_DOWNLOADS: { label: string; os: string; arch: string }[] = [
  { label: "Linux x86_64", os: "linux", arch: "amd64" },
  { label: "Linux ARM64", os: "linux", arch: "arm64" },
  { label: "macOS Apple silicon", os: "darwin", arch: "arm64" },
  { label: "macOS Intel", os: "darwin", arch: "amd64" },
  { label: "Windows x86_64", os: "windows", arch: "amd64" },
];

export const agentDownloadUrl = (os: string, arch: string): string =>
  `${API_BASE}/agent/download/${os}/${arch}`;

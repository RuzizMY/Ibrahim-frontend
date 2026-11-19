import { describe, expect, it } from "vitest";

import { API_BASE } from "./api/config";
import { installCommand, uninstallCommand } from "./agent-install";

describe("installCommand", () => {
  it("builds a curl | sh one-liner whose copy form is one line", () => {
    const c = installCommand("unix", { joinToken: "ibrjoin_abc", environment: "production" });
    expect(c.copy).toBe(
      `curl -fsSL ${API_BASE}/agent/install.sh | sudo sh -s -- --url ${API_BASE} --join-token ibrjoin_abc --environment production`,
    );
    expect(c.text.split("\n")).toHaveLength(4);
    expect(c.text).toMatch(/ \\\n {2}--url/);
  });

  it("quotes an environment a shell would split, and adds opt-in flags", () => {
    const c = installCommand("unix", {
      joinToken: "t",
      environment: "it's prod",
      allowScript: true,
      allowTerminal: true,
      reenroll: true,
    });
    expect(c.copy).toContain(`--environment 'it'\\''s prod'`);
    expect(c.copy).toContain("--allow-script --allow-terminal");
    expect(c.copy.endsWith("--reenroll")).toBe(true);
  });

  it("builds the PowerShell form with agent flags in -AgentArgs", () => {
    const c = installCommand("windows", {
      joinToken: "ibrjoin_x",
      allowScript: true,
      allowedPaths: "C:\\srv;C:\\www",
    });
    expect(c.copy).toBe(
      `& ([scriptblock]::Create((irm ${API_BASE}/agent/install.ps1))) -Url ${API_BASE} -JoinToken ibrjoin_x -AgentArgs '--allow-script','--allowed-paths','C:\\srv;C:\\www'`,
    );
    expect(c.text).toContain(" `\n  -Url");
  });

  it("uninstall needs no token", () => {
    expect(uninstallCommand("unix")).toContain("--uninstall");
    expect(uninstallCommand("windows")).toContain("-Uninstall");
  });
});

describe("toHostOs", () => {
  it("maps API and form spellings onto the three picker choices", async () => {
    const { toHostOs, scriptFor } = await import("./agent-install");
    expect(toHostOs("darwin")).toBe("macos");
    expect(toHostOs("macos")).toBe("macos");
    expect(toHostOs("windows")).toBe("windows");
    expect(toHostOs("Windows Server 2022")).toBe("windows");
    expect(toHostOs("linux")).toBe("linux");
    expect(toHostOs(undefined)).toBe("linux");
    expect(scriptFor("macos")).toBe("unix");
    expect(scriptFor("windows")).toBe("windows");
  });
});

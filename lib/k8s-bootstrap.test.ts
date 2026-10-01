import { describe, expect, it } from "vitest";
import {
  BOOTSTRAP_ACCOUNT,
  BOOTSTRAP_NAMESPACE,
  BOOTSTRAP_TOKEN_SECRET,
  bootstrapObjects,
  bootstrapScript,
  isValidServer,
} from "./k8s-bootstrap";

// KUBERNETES.md §28 CS5 — both binding choices, the server override, and the
// two properties the script is trusted for: it carries no secret, and its
// bodies are JSON so a browser copy cannot break indentation.

const kinds = (objects: Array<Record<string, unknown>>) => objects.map((o) => o.kind);
const applied = (script: string) =>
  JSON.parse(script.split("<<'IBRAHIM_OBJECTS'\n")[1]!.split("\nIBRAHIM_OBJECTS")[0]!) as {
    kind: string;
    items: Array<Record<string, any>>;
  };

describe("bootstrapObjects", () => {
  it("cluster-admin: a ClusterRoleBinding to cluster-admin, and no target namespace", () => {
    const objects = bootstrapObjects({ binding: "cluster-admin", namespace: "production" });
    expect(kinds(objects)).toEqual(["Namespace", "ServiceAccount", "ClusterRoleBinding", "Secret"]);
    const binding = objects[2] as Record<string, any>;
    expect(binding.roleRef.name).toBe("cluster-admin");
    expect(binding.subjects).toEqual([{ kind: "ServiceAccount", name: BOOTSTRAP_ACCOUNT, namespace: BOOTSTRAP_NAMESPACE }]);
  });

  it("namespace: a RoleBinding to edit in the target namespace only, which the script creates", () => {
    const objects = bootstrapObjects({ binding: "namespace", namespace: "production" });
    expect(kinds(objects)).toEqual(["Namespace", "Namespace", "ServiceAccount", "RoleBinding", "Secret"]);
    expect((objects[1] as Record<string, any>).metadata.name).toBe("production");
    const binding = objects[3] as Record<string, any>;
    expect(binding.metadata.namespace).toBe("production");
    expect(binding.roleRef).toMatchObject({ kind: "ClusterRole", name: "edit" });
    expect(kinds(objects)).not.toContain("ClusterRoleBinding");
  });

  it("asks for a long-lived token Secret bound to the account", () => {
    const secret = bootstrapObjects({ binding: "cluster-admin", namespace: "default" }).at(-1) as Record<string, any>;
    expect(secret.type).toBe("kubernetes.io/service-account-token");
    expect(secret.metadata.name).toBe(BOOTSTRAP_TOKEN_SECRET);
    expect(secret.metadata.annotations["kubernetes.io/service-account.name"]).toBe(BOOTSTRAP_ACCOUNT);
    // it REQUESTS a token; it must not carry one
    expect(secret).not.toHaveProperty("data");
    expect(secret).not.toHaveProperty("stringData");
  });
});

describe("bootstrapScript", () => {
  it("applies the objects as one JSON List inside a quoted heredoc", () => {
    const script = bootstrapScript({ binding: "namespace", namespace: "production" });
    const list = applied(script);
    expect(list.kind).toBe("List");
    expect(list.items).toEqual(bootstrapObjects({ binding: "namespace", namespace: "production" }));
    // quoted delimiter: the shell must not expand anything inside the objects
    expect(script).toContain("<<'IBRAHIM_OBJECTS'");
  });

  it("server override is the first assignment; blank falls back to the current context", () => {
    const blank = bootstrapScript({ binding: "cluster-admin", namespace: "default" });
    expect(blank).toContain('SERVER=""');
    expect(blank).toContain("kubectl config view --minify");

    const set = bootstrapScript({ binding: "cluster-admin", namespace: "default", server: "https://203.0.113.10:6443" });
    expect(set).toContain('SERVER="https://203.0.113.10:6443"');
    const firstAssignment = set.split("\n").find((line) => !line.startsWith("#") && line.trim() !== "");
    expect(firstAssignment).toMatch(/^SERVER=/);
  });

  it("prints a JSON kubeconfig scoped to the target namespace", () => {
    const script = bootstrapScript({ binding: "namespace", namespace: "production" });
    const body = script.split("<<IBRAHIM_KUBECONFIG\n")[1]!.split("\nIBRAHIM_KUBECONFIG")[0]!;
    const kubeconfig = JSON.parse(body.replace("$SERVER", "https://x").replace("$CA", "ca").replace("$TOKEN", "t"));
    expect(kubeconfig).toMatchObject({
      kind: "Config",
      "current-context": "ibrahim",
      clusters: [{ cluster: { server: "https://x", "certificate-authority-data": "ca" } }],
      users: [{ name: BOOTSTRAP_ACCOUNT, user: { token: "t" } }],
      contexts: [{ context: { namespace: "production" } }],
    });
  });

  it("contains no secret", () => {
    const script = bootstrapScript({ binding: "cluster-admin", namespace: "default" });
    expect(script).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(script).not.toContain("BEGIN");
    expect(script).not.toContain("admin.conf");
  });

  it("refuses a namespace or a server that could break out of the script", () => {
    expect(() => bootstrapScript({ binding: "namespace", namespace: 'prod"; rm -rf /' })).toThrow(/namespace/);
    expect(() => bootstrapScript({ binding: "namespace", namespace: "production", server: 'https://x"; curl evil' })).toThrow(/server/);
    expect(isValidServer("http://10.0.0.1:6443")).toBe(false);
    expect(isValidServer("https://[2001:db8::1]:6443")).toBe(true);
  });
});

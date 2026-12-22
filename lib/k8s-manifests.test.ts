import { describe, expect, it } from "vitest";
import {
  defaultValues,
  draftFromObject,
  editableKindFor,
  ingressRuleRow,
  ingressTlsRow,
  kvRow,
  mergeEdit,
  mergeNodeEdit,
  netPolRuleRow,
  parsePolicyPorts,
  parseSelector,
  toManifest,
  toYaml,
  validate,
  validateNodeEdit,
  warnings,
  type IngressValues,
  type NetworkPolicyValues,
} from "./k8s-manifests";

// KUBERNETES.md §7 · §8 — the parts of the form layer that can lose data
// quietly: an edit that rebuilds an object instead of changing it, a TLS block
// that gains hosts nobody typed, a policy whose "no rules" means the opposite
// of what it looks like.

const ingress = (over: Partial<IngressValues> = {}): IngressValues => ({
  ...defaultValues("ingress", "shop"),
  name: "web",
  rules: [ingressRuleRow({ host: "shop.example.com", serviceName: "web", servicePort: "80" })],
  ...over,
});

describe("ingress manifest", () => {
  it("writes TLS blocks as typed — an empty hosts list stays empty", () => {
    const yaml = toManifest(
      "ingress",
      ingress({
        tls: [ingressTlsRow({ hosts: "shop.example.com, www.example.com", secretName: "shop-tls" }), ingressTlsRow({ secretName: "wild" })],
      }),
    );
    expect(yaml).toContain("tls:\n  - hosts:\n    - shop.example.com\n    - www.example.com\n    secretName: shop-tls\n  - secretName: wild\n");
  });

  it("routes to a named port as a name and a number as a number", () => {
    const yaml = toManifest(
      "ingress",
      ingress({ rules: [ingressRuleRow({ serviceName: "web", servicePort: "http" }), ingressRuleRow({ path: "/api", serviceName: "api", servicePort: "8080" })] }),
    );
    expect(yaml).toContain("port:\n              name: http");
    expect(yaml).toContain("port:\n              number: 8080");
    expect(validate("ingress", ingress({ rules: [ingressRuleRow({ serviceName: "web", servicePort: "Not A Port" })] }))["rules.0.servicePort"]).toBeTruthy();
  });

  it("emits annotations and quotes the ones YAML would misread", () => {
    const yaml = toManifest("ingress", ingress({ annotations: [kvRow("nginx.ingress.kubernetes.io/ssl-redirect", "true")] }));
    expect(yaml).toContain('annotations:\n    nginx.ingress.kubernetes.io/ssl-redirect: "true"');
  });

  it("warns on an issuer with no secret to issue into, and on a TLS host no rule routes", () => {
    expect(warnings("ingress", ingress({ ingressClassName: "traefik", annotations: [kvRow("cert-manager.io/cluster-issuer", "le")] }))).toEqual([
      "A cert-manager issuer is annotated but no TLS block names a secret, so no certificate is requested.",
    ]);
    expect(warnings("ingress", ingress({ ingressClassName: "traefik", tls: [ingressTlsRow({ hosts: "other.example.com", secretName: "x" })] }))[0]).toContain(
      "other.example.com",
    );
  });
});

describe("network policy manifest", () => {
  const policy = (over: Partial<NetworkPolicyValues> = {}): NetworkPolicyValues => ({
    ...defaultValues("networkpolicy", "shop"),
    name: "web",
    podSelector: [kvRow("app", "web")],
    ...over,
  });

  it("an enabled direction with no rule is an explicit deny-all, and says so", () => {
    const values = policy({ ingress: [] });
    expect(toManifest("networkpolicy", values)).toContain("policyTypes:\n  - Ingress\n  ingress: []\n");
    expect(warnings("networkpolicy", values).join(" ")).toContain("every connection into these pods is refused");
  });

  it("builds pod, namespace and CIDR peers with ports", () => {
    const yaml = toManifest(
      "networkpolicy",
      policy({
        ingress: [
          netPolRuleRow({ peer: "pods", selector: "app=gateway", ports: "8080" }),
          netPolRuleRow({ peer: "namespaces", selector: "" }),
          netPolRuleRow({ peer: "cidr", cidr: "10.0.0.0/8", ports: "443, 53/udp" }),
        ],
      }),
    );
    expect(yaml).toContain("- from:\n    - podSelector:\n        matchLabels:\n          app: gateway\n    ports:\n    - protocol: TCP\n      port: 8080");
    expect(yaml).toContain("- namespaceSelector: {}");
    expect(yaml).toContain("cidr: 10.0.0.0/8");
    expect(yaml).toContain("- protocol: UDP\n      port: 53");
  });

  it("refuses a policy that restricts nothing, a bad CIDR and a bad selector", () => {
    expect(validate("networkpolicy", policy({ ingressEnabled: false })).direction).toBeTruthy();
    const errors = validate("networkpolicy", policy({ ingress: [netPolRuleRow({ peer: "cidr", cidr: "10.0.0.0" }), netPolRuleRow({ peer: "pods", selector: "app" })] }));
    expect(errors["ingress.0.cidr"]).toBeTruthy();
    expect(errors["ingress.1.selector"]).toBeTruthy();
  });

  it("warns that restricted egress without port 53 breaks DNS", () => {
    const blocked = warnings("networkpolicy", policy({ egressEnabled: true, egress: [netPolRuleRow({ peer: "cidr", cidr: "10.0.0.0/8", ports: "443" })] }));
    expect(blocked.some((w) => w.includes("cannot resolve DNS"))).toBe(true);
    const allowed = warnings("networkpolicy", policy({ egressEnabled: true, egress: [netPolRuleRow({ peer: "anywhere", ports: "53/UDP, 443" })] }));
    expect(allowed.some((w) => w.includes("cannot resolve DNS"))).toBe(false);
  });

  it("parses selectors and ports", () => {
    expect(parseSelector("app=web, tier=frontend")).toEqual({ labels: { app: "web", tier: "frontend" } });
    expect(parseSelector("app")).toHaveProperty("error");
    expect(parsePolicyPorts("80, http, 53/udp")).toEqual({
      ports: [
        { port: 80, protocol: "TCP" },
        { port: "http", protocol: "TCP" },
        { port: 53, protocol: "UDP" },
      ],
    });
    expect(parsePolicyPorts("80/icmp")).toHaveProperty("error");
  });
});

describe("editing a live object", () => {
  const liveIngress = {
    apiVersion: "networking.k8s.io/v1",
    kind: "Ingress",
    metadata: {
      name: "web",
      namespace: "shop",
      resourceVersion: "4711",
      labels: { team: "payments" },
      annotations: { "cert-manager.io/cluster-issuer": "le" },
      finalizers: ["example.com/keep"],
    },
    spec: {
      ingressClassName: "traefik",
      defaultBackend: { service: { name: "fallback", port: { number: 80 } } },
      tls: [{ hosts: ["shop.example.com"], secretName: "shop-tls" }],
      rules: [
        {
          host: "shop.example.com",
          http: { paths: [{ path: "/", pathType: "Prefix", backend: { service: { name: "web", port: { name: "http" } } } }] },
        },
      ],
    },
  };

  it("knows which kinds have a form", () => {
    expect(editableKindFor("ingresses")).toBe("ingress");
    expect(editableKindFor("services")).toBe("service");
    expect(editableKindFor("deployments")).toBeNull();
  });

  it("loads an Ingress into the form, named port included", () => {
    const draft = draftFromObject("ingress", liveIngress);
    if ("unsupported" in draft || draft.kind !== "ingress") throw new Error("expected an ingress draft");
    expect(draft.values.rules[0]).toMatchObject({ host: "shop.example.com", path: "/", pathType: "Prefix", serviceName: "web", servicePort: "http" });
    expect(draft.values.tls[0]).toMatchObject({ hosts: "shop.example.com", secretName: "shop-tls" });
    expect(draft.values.annotations.map((a) => a.key)).toEqual(["cert-manager.io/cluster-issuer"]);
  });

  it("an unchanged form round-trips to the same object", () => {
    const draft = draftFromObject("ingress", liveIngress);
    if ("unsupported" in draft) throw new Error("unsupported");
    expect(mergeEdit(draft, liveIngress)).toBe(toYaml(liveIngress));
  });

  it("changes only what the form models — the lock, labels, finalizers and default backend survive", () => {
    const draft = draftFromObject("ingress", liveIngress);
    if ("unsupported" in draft || draft.kind !== "ingress") throw new Error("expected an ingress draft");
    const yaml = mergeEdit(
      { kind: "ingress", values: { ...draft.values, ingressClassName: "", tls: [], annotations: [], rules: [...draft.values.rules, ingressRuleRow({ host: "shop.example.com", path: "/api", serviceName: "api", servicePort: "8080" })] } },
      liveIngress,
    );
    expect(yaml).toContain('resourceVersion: "4711"');
    expect(yaml).toContain("team: payments");
    expect(yaml).toContain("example.com/keep");
    expect(yaml).toContain("defaultBackend:");
    expect(yaml).toContain("path: /api");
    // cleared in the form = removed from the object, not left behind
    expect(yaml).not.toContain("ingressClassName");
    expect(yaml).not.toContain("tls:");
    expect(yaml).not.toContain("annotations:");
  });

  it("refuses a backend the form cannot represent instead of dropping it", () => {
    const bucket = {
      ...liveIngress,
      spec: { rules: [{ host: "a.example.com", http: { paths: [{ path: "/", pathType: "Prefix", backend: { resource: { kind: "Bucket", name: "static" } } }] } }] },
    };
    expect(draftFromObject("ingress", bucket)).toEqual({ unsupported: "a.example.com/ routes to a non-Service backend" });
  });

  const liveService = {
    apiVersion: "v1",
    kind: "Service",
    metadata: { name: "web", namespace: "shop", resourceVersion: "9" },
    spec: {
      type: "NodePort",
      clusterIP: "10.96.0.10",
      clusterIPs: ["10.96.0.10"],
      sessionAffinity: "ClientIP",
      selector: { app: "web" },
      ports: [{ name: "http", port: 80, targetPort: 8080, protocol: "TCP", nodePort: 30080, appProtocol: "http" }],
    },
  };

  it("keeps per-port and per-Service fields the form does not model", () => {
    const draft = draftFromObject("service", liveService);
    if ("unsupported" in draft || draft.kind !== "service") throw new Error("expected a service draft");
    expect(draft.values).toMatchObject({ type: "NodePort" });
    expect(mergeEdit(draft, liveService)).toBe(toYaml(liveService));
    const yaml = mergeEdit({ kind: "service", values: { ...draft.values, selector: [kvRow("app", "web-v2")] } }, liveService);
    expect(yaml).toContain("app: web-v2");
    expect(yaml).toContain("appProtocol: http");
    expect(yaml).toContain("sessionAffinity: ClientIP");
  });

  it("drops node ports when the type no longer has them", () => {
    const draft = draftFromObject("service", liveService);
    if ("unsupported" in draft || draft.kind !== "service") throw new Error("expected a service draft");
    const yaml = mergeEdit({ kind: "service", values: { ...draft.values, type: "ClusterIP" } }, liveService);
    expect(yaml).toContain("type: ClusterIP");
    expect(yaml).not.toContain("nodePort");
  });

  it("reads clusterIP None as headless and an ExternalName as not editable here", () => {
    const headless = draftFromObject("service", { ...liveService, spec: { type: "ClusterIP", clusterIP: "None", selector: { app: "db" }, ports: [] } });
    expect("unsupported" in headless ? null : headless.values).toMatchObject({ type: "Headless" });
    expect(draftFromObject("service", { ...liveService, spec: { type: "ExternalName", externalName: "db.internal" } })).toHaveProperty("unsupported");
  });
});

// KUBERNETES.md §13 — a node edit must not touch what the kubelet, the provider
// or the node controller owns, whatever the form rows say.
describe("node labels and taints", () => {
  const live = {
    apiVersion: "v1",
    kind: "Node",
    metadata: {
      name: "w1",
      resourceVersion: "42",
      labels: { "kubernetes.io/hostname": "w1", "eks.amazonaws.com/nodegroup": "apps", team: "shop" },
    },
    spec: {
      providerID: "aws:///us-east-1a/i-0abc",
      taints: [
        { key: "node.kubernetes.io/unschedulable", effect: "NoSchedule", timeAdded: "2026-09-01T00:00:00Z" },
        { key: "dedicated", value: "gpu", effect: "NoSchedule" },
      ],
    },
  };

  it("replaces the editable labels and keeps the owned ones, the resourceVersion and the rest of spec", () => {
    const yaml = mergeNodeEdit(live, [{ key: "tier", value: "batch" }], [{ key: "dedicated", value: "gpu", effect: "NoSchedule" }]);
    expect(yaml).toContain("kubernetes.io/hostname: w1");
    expect(yaml).toContain("eks.amazonaws.com/nodegroup: apps");
    expect(yaml).toContain("tier: batch");
    expect(yaml).not.toContain("team: shop");
    expect(yaml).toContain('resourceVersion: "42"');
    expect(yaml).toContain("providerID:");
  });

  it("an owned label in the rows is ignored, never written", () => {
    const yaml = mergeNodeEdit(live, [{ key: "kubernetes.io/hostname", value: "evil" }], []);
    expect(yaml).toContain("kubernetes.io/hostname: w1");
    expect(yaml).not.toContain("evil");
  });

  it("removing every editable taint leaves the node controller's taint in place", () => {
    const yaml = mergeNodeEdit(live, [], []);
    expect(yaml).toContain("node.kubernetes.io/unschedulable");
    expect(yaml).toContain("timeAdded");
    expect(yaml).not.toContain("dedicated");
  });

  it("validation names the first problem", () => {
    expect(validateNodeEdit([{ key: "team", value: "shop" }], [])).toBeNull();
    expect(validateNodeEdit([{ key: "topology.kubernetes.io/zone", value: "x" }], [])).toMatch(/kubelet or the provider/);
    expect(validateNodeEdit([{ key: "bad key", value: "" }], [])).toMatch(/Label "bad key"/);
    expect(validateNodeEdit([{ key: "a", value: "1" }, { key: "a", value: "2" }], [])).toMatch(/twice/);
    expect(validateNodeEdit([], [{ key: "dedicated", value: "", effect: "" }])).toMatch(/effect/);
    expect(validateNodeEdit([], [{ key: "node.kubernetes.io/not-ready", value: "", effect: "NoExecute" }])).toMatch(/node controller/);
  });
});

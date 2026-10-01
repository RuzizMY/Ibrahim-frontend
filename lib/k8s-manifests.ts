// Resource creation wizards (KUBERNETES.md §5) — the pure half.
//
// A form here never talks to the cluster. It produces a manifest, and the
// preview/apply step (server dry-run, diff, apply) decides what happens to it.
// That keeps every rule in this file testable without React, and it means the
// YAML a reader reviews is exactly the YAML that gets sent.
//
// No YAML dependency on the frontend, so `toYaml` below is a small emitter for
// the only shapes a manifest needs: plain objects, arrays, strings, numbers,
// booleans. It quotes conservatively — a string that could be read back as
// anything other than itself is quoted.

export type CreatableKind =
  | "namespace"
  | "deployment"
  | "service"
  | "ingress"
  | "networkpolicy"
  | "configmap"
  | "secret"
  | "hpa"
  | "pdb";

export const CREATABLE_KINDS: Array<{ kind: CreatableKind; label: string; description: string }> = [
  { kind: "namespace", label: "Namespace", description: "A scope for names, quotas and access rules." },
  { kind: "deployment", label: "Deployment", description: "Runs a container image as a set of replicated pods." },
  { kind: "service", label: "Service", description: "A stable address in front of a set of pods." },
  { kind: "ingress", label: "Ingress", description: "Routes outside HTTP(S) traffic to services by host and path." },
  { kind: "networkpolicy", label: "Network policy", description: "Limits which pods, namespaces and addresses may talk to a set of pods." },
  { kind: "configmap", label: "ConfigMap", description: "Plain configuration values and files for pods." },
  { kind: "secret", label: "Secret", description: "Credentials, certificates and registry logins." },
  { kind: "hpa", label: "Horizontal pod autoscaler", description: "Scales a workload's replicas on CPU or memory." },
  { kind: "pdb", label: "Pod disruption budget", description: "Limits how many pods a drain or upgrade may take down." },
];

// ── Form values ────────────────────────────────────────────────────────────

/** One editable row. `id` is only a React key — it never reaches the manifest. */
export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
}

export type ServiceType = "ClusterIP" | "NodePort" | "LoadBalancer" | "Headless";
export type PortProtocol = "TCP" | "UDP";
export type PathType = "Prefix" | "Exact" | "ImplementationSpecific";
export type SecretType = "Opaque" | "kubernetes.io/tls" | "kubernetes.io/dockerconfigjson";
export type HpaTargetKind = "Deployment" | "StatefulSet";
export type PdbMode = "minAvailable" | "maxUnavailable";

export interface ServicePortRow {
  id: string;
  name: string;
  port: string;
  targetPort: string;
  protocol: PortProtocol;
  nodePort: string;
}

export interface IngressRuleRow {
  id: string;
  host: string;
  path: string;
  pathType: PathType;
  serviceName: string;
  servicePort: string;
}

/** One `spec.tls` entry. `hosts` is comma-separated; empty emits no `hosts` key. */
export interface IngressTlsRow {
  id: string;
  hosts: string;
  /** empty = the controller's default certificate */
  secretName: string;
}

export type NetPolPeer = "anywhere" | "pods" | "namespaces" | "cidr";

/** One allow rule. Which of `selector` / `cidr` is read depends on `peer`. */
export interface NetPolRuleRow {
  id: string;
  peer: NetPolPeer;
  /** `app=web,tier=frontend` — pod labels for `pods`, namespace labels for `namespaces` (empty = all) */
  selector: string;
  cidr: string;
  /** `80, 443/UDP, http` — empty = every port */
  ports: string;
}

export interface NamespaceValues {
  name: string;
  labels: KeyValueRow[];
}

export interface DeploymentValues {
  name: string;
  namespace: string;
  image: string;
  replicas: string;
  containerPort: string;
  env: KeyValueRow[];
  cpuRequest: string;
  cpuLimit: string;
  memoryRequest: string;
  memoryLimit: string;
  labels: KeyValueRow[];
  /** also emit a ClusterIP Service in front of the container port */
  alsoService: boolean;
  servicePort: string;
}

export interface ServiceValues {
  name: string;
  namespace: string;
  type: ServiceType;
  selector: KeyValueRow[];
  ports: ServicePortRow[];
}

export interface IngressValues {
  name: string;
  namespace: string;
  ingressClassName: string;
  rules: IngressRuleRow[];
  tls: IngressTlsRow[];
  annotations: KeyValueRow[];
}

export interface NetworkPolicyValues {
  name: string;
  namespace: string;
  /** empty = every pod in the namespace */
  podSelector: KeyValueRow[];
  /** restrict incoming traffic; with no rule, that is "deny all incoming" */
  ingressEnabled: boolean;
  ingress: NetPolRuleRow[];
  egressEnabled: boolean;
  egress: NetPolRuleRow[];
}

export interface ConfigMapValues {
  name: string;
  namespace: string;
  data: KeyValueRow[];
}

export interface SecretValues {
  name: string;
  namespace: string;
  type: SecretType;
  /** emitted under `stringData` — plain text, the API server encodes it */
  data: KeyValueRow[];
}

export interface HpaValues {
  name: string;
  namespace: string;
  targetKind: HpaTargetKind;
  targetName: string;
  minReplicas: string;
  maxReplicas: string;
  cpuPercent: string;
  memoryPercent: string;
}

export interface PdbValues {
  name: string;
  namespace: string;
  selector: KeyValueRow[];
  mode: PdbMode;
  /** an integer or a percentage (`50%`) */
  value: string;
}

export interface FormValuesMap {
  namespace: NamespaceValues;
  deployment: DeploymentValues;
  service: ServiceValues;
  ingress: IngressValues;
  networkpolicy: NetworkPolicyValues;
  configmap: ConfigMapValues;
  secret: SecretValues;
  hpa: HpaValues;
  pdb: PdbValues;
}

export type FormValues<K extends CreatableKind = CreatableKind> = FormValuesMap[K];

/** A kind together with its values — narrows on `kind`. */
export type ResourceDraft = { [K in CreatableKind]: { kind: K; values: FormValuesMap[K] } }[CreatableKind];

let rowSeq = 0;
export function rowId(): string {
  rowSeq += 1;
  return `r${rowSeq}`;
}

export function kvRow(key = "", value = ""): KeyValueRow {
  return { id: rowId(), key, value };
}

export function servicePortRow(partial: Partial<Omit<ServicePortRow, "id">> = {}): ServicePortRow {
  return { id: rowId(), name: "", port: "", targetPort: "", protocol: "TCP", nodePort: "", ...partial };
}

export function ingressRuleRow(partial: Partial<Omit<IngressRuleRow, "id">> = {}): IngressRuleRow {
  return { id: rowId(), host: "", path: "/", pathType: "Prefix", serviceName: "", servicePort: "80", ...partial };
}

export function ingressTlsRow(partial: Partial<Omit<IngressTlsRow, "id">> = {}): IngressTlsRow {
  return { id: rowId(), hosts: "", secretName: "", ...partial };
}

export function netPolRuleRow(partial: Partial<Omit<NetPolRuleRow, "id">> = {}): NetPolRuleRow {
  return { id: rowId(), peer: "pods", selector: "", cidr: "", ports: "", ...partial };
}

/**
 * Annotations people actually reach for, by controller. A starting value, not a
 * schema: the row it adds is an ordinary editable annotation.
 */
export const INGRESS_ANNOTATION_PRESETS: Array<{ group: string; key: string; value: string; description: string }> = [
  { group: "cert-manager", key: "cert-manager.io/cluster-issuer", value: "letsencrypt", description: "Issue the TLS secret through this ClusterIssuer" },
  { group: "nginx", key: "nginx.ingress.kubernetes.io/ssl-redirect", value: "true", description: "Redirect HTTP to HTTPS" },
  { group: "nginx", key: "nginx.ingress.kubernetes.io/proxy-body-size", value: "50m", description: "Largest request body accepted" },
  { group: "nginx", key: "nginx.ingress.kubernetes.io/proxy-read-timeout", value: "120", description: "Seconds to wait for the backend" },
  { group: "nginx", key: "nginx.ingress.kubernetes.io/rewrite-target", value: "/", description: "Rewrite the matched path before forwarding" },
  { group: "nginx", key: "nginx.ingress.kubernetes.io/backend-protocol", value: "HTTPS", description: "Speak HTTPS (or GRPC) to the pods" },
  { group: "traefik", key: "traefik.ingress.kubernetes.io/router.entrypoints", value: "websecure", description: "Which entry points serve this route" },
  { group: "traefik", key: "traefik.ingress.kubernetes.io/router.tls", value: "true", description: "Terminate TLS on this route" },
  { group: "traefik", key: "traefik.ingress.kubernetes.io/router.middlewares", value: "default-redirect@kubernetescrd", description: "Middlewares, as <namespace>-<name>@kubernetescrd" },
  { group: "aws alb", key: "alb.ingress.kubernetes.io/scheme", value: "internet-facing", description: "internet-facing or internal" },
  { group: "aws alb", key: "alb.ingress.kubernetes.io/target-type", value: "ip", description: "Route to pod IPs (ip) or node ports (instance)" },
  { group: "aws alb", key: "alb.ingress.kubernetes.io/listen-ports", value: '[{"HTTP":80},{"HTTPS":443}]', description: "Listener ports" },
  { group: "aws alb", key: "alb.ingress.kubernetes.io/certificate-arn", value: "", description: "ACM certificate ARN for HTTPS" },
  { group: "aws alb", key: "alb.ingress.kubernetes.io/healthcheck-path", value: "/healthz", description: "Target group health check path" },
];

/** The keys a typed Secret must carry. */
export function secretRequiredKeys(type: SecretType): string[] {
  if (type === "kubernetes.io/tls") return ["tls.crt", "tls.key"];
  if (type === "kubernetes.io/dockerconfigjson") return [".dockerconfigjson"];
  return [];
}

export function defaultValues<K extends CreatableKind>(kind: K, namespace = "default"): FormValuesMap[K] {
  const all: { [P in CreatableKind]: () => FormValuesMap[P] } = {
    namespace: () => ({ name: "", labels: [] }),
    deployment: () => ({
      name: "",
      namespace,
      image: "",
      replicas: "1",
      containerPort: "",
      env: [],
      cpuRequest: "100m",
      cpuLimit: "500m",
      memoryRequest: "128Mi",
      memoryLimit: "512Mi",
      labels: [kvRow("app", "")],
      alsoService: false,
      servicePort: "80",
    }),
    service: () => ({
      name: "",
      namespace,
      type: "ClusterIP",
      selector: [kvRow("app", "")],
      ports: [servicePortRow({ port: "80", targetPort: "8080" })],
    }),
    ingress: () => ({ name: "", namespace, ingressClassName: "", rules: [ingressRuleRow()], tls: [], annotations: [] }),
    networkpolicy: () => ({
      name: "",
      namespace,
      podSelector: [kvRow("app", "")],
      ingressEnabled: true,
      ingress: [netPolRuleRow()],
      egressEnabled: false,
      egress: [],
    }),
    configmap: () => ({ name: "", namespace, data: [kvRow()] }),
    secret: () => ({ name: "", namespace, type: "Opaque", data: [kvRow()] }),
    hpa: () => ({
      name: "",
      namespace,
      targetKind: "Deployment",
      targetName: "",
      minReplicas: "1",
      maxReplicas: "5",
      cpuPercent: "80",
      memoryPercent: "",
    }),
    pdb: () => ({ name: "", namespace, selector: [kvRow("app", "")], mode: "minAvailable", value: "1" }),
  };
  return all[kind]() as FormValuesMap[K];
}

// ── Validation primitives ──────────────────────────────────────────────────

const DNS_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DNS_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
const LABEL_NAME = /^([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]$/;
const CPU_QTY = /^\d+(\.\d+)?m?$/;
const MEM_QTY = /^\d+(\.\d+)?(Ki|Mi|Gi|Ti|K|M|G|T)?$/;
const DATA_KEY = /^[-._a-zA-Z0-9]+$/;
const ENV_NAME = /^[-._a-zA-Z][-._a-zA-Z0-9]*$/;
const PORT_NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const INT = /^\d+$/;

function dnsLabelError(v: string, what = "Name"): string | null {
  if (!v) return `${what} is required`;
  if (v.length > 63) return `${what} must be at most 63 characters`;
  if (!DNS_LABEL.test(v)) return `${what} may contain only lowercase letters, digits and '-', and must start and end with a letter or digit`;
  return null;
}

function dnsSubdomainError(v: string, what = "Name"): string | null {
  if (!v) return `${what} is required`;
  if (v.length > 253) return `${what} must be at most 253 characters`;
  if (!DNS_SUBDOMAIN.test(v)) return `${what} may contain only lowercase letters, digits, '-' and '.', and each part must start and end with a letter or digit`;
  return null;
}

/** A Service name is a DNS-1035 label: a DNS label that starts with a letter. */
function serviceNameError(v: string, what = "Name"): string | null {
  const base = dnsLabelError(v, what);
  if (base) return base;
  if (!/^[a-z]/.test(v)) return `${what} must start with a letter`;
  return null;
}

function labelKeyError(k: string): string | null {
  if (!k) return "Key is required";
  const slash = k.indexOf("/");
  const prefix = slash >= 0 ? k.slice(0, slash) : "";
  const name = slash >= 0 ? k.slice(slash + 1) : k;
  if (slash >= 0) {
    if (!prefix) return "Prefix before '/' is empty";
    if (prefix.length > 253 || !DNS_SUBDOMAIN.test(prefix)) return "Prefix must be a DNS subdomain (e.g. example.com)";
  }
  if (!name) return "Name after '/' is empty";
  if (name.length > 63) return "Key name must be at most 63 characters";
  if (!LABEL_NAME.test(name)) return "Key may contain letters, digits, '-', '_' and '.', starting and ending with a letter or digit";
  return null;
}

function labelValueError(v: string): string | null {
  if (!v) return null;
  if (v.length > 63) return "Value must be at most 63 characters";
  if (!LABEL_NAME.test(v)) return "Value may contain letters, digits, '-', '_' and '.', starting and ending with a letter or digit";
  return null;
}

function portError(v: string, required = true): string | null {
  if (!v) return required ? "Port is required" : null;
  if (!INT.test(v)) return "Port must be a whole number";
  const n = Number(v);
  if (n < 1 || n > 65535) return "Port must be between 1 and 65535";
  return null;
}

/** Label/selector rows: key + value rules, keys unique. Writes `${field}.${i}.key|value`. */
function validateLabelRows(rows: KeyValueRow[], field: string, errors: Record<string, string>) {
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const k = r.key.trim();
    const ke = labelKeyError(k);
    if (ke) errors[`${field}.${i}.key`] = ke;
    else if (seen.has(k)) errors[`${field}.${i}.key`] = "Duplicate key";
    seen.add(k);
    const ve = labelValueError(r.value.trim());
    if (ve) errors[`${field}.${i}.value`] = ve;
  });
}

/** ConfigMap / Secret data rows: key charset, keys unique. */
function validateDataRows(rows: KeyValueRow[], field: string, errors: Record<string, string>) {
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const k = r.key.trim();
    if (!k) errors[`${field}.${i}.key`] = "Key is required";
    else if (k.length > 253) errors[`${field}.${i}.key`] = "Key must be at most 253 characters";
    else if (!DATA_KEY.test(k)) errors[`${field}.${i}.key`] = "Key may contain only letters, digits, '-', '_' and '.'";
    else if (k === "." || k === "..") errors[`${field}.${i}.key`] = "Key may not be '.' or '..'";
    else if (seen.has(k)) errors[`${field}.${i}.key`] = "Duplicate key";
    seen.add(k);
  });
}

/** Parse a CPU quantity to millicores; NaN when unparseable. */
function cpuMillis(v: string): number {
  if (!CPU_QTY.test(v)) return NaN;
  return v.endsWith("m") ? Number(v.slice(0, -1)) : Number(v) * 1000;
}

const MEM_FACTOR: Record<string, number> = {
  "": 1,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
};

/** Parse a memory quantity to bytes; NaN when unparseable. */
function memBytes(v: string): number {
  const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(v);
  if (!m) return NaN;
  return Number(m[1]) * MEM_FACTOR[m[2] ?? ""];
}

/** A Service port reference: a number, or an IANA service name (a named port). */
function portRefError(v: string, what = "Port"): string | null {
  if (!v) return `${what} is required`;
  if (INT.test(v)) return portError(v);
  if (v.length > 15 || !PORT_NAME.test(v) || !/[a-z]/.test(v)) return `${what} must be a number or a port name (up to 15 lowercase characters)`;
  return null;
}

function hostError(host: string): string | null {
  const bare = host.startsWith("*.") ? host.slice(2) : host;
  if (bare.length > 253 || !DNS_SUBDOMAIN.test(bare)) return "Host must be a DNS name (lowercase), optionally starting with '*.'";
  return null;
}

export function splitList(v: string): string[] {
  return v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** `app=web,tier=frontend` → pairs, or the first problem found. */
export function parseSelector(v: string): { labels: Record<string, string> } | { error: string } {
  const labels: Record<string, string> = {};
  for (const part of splitList(v)) {
    const eq = part.indexOf("=");
    if (eq < 0) return { error: `"${part}" is not key=value` };
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    const ke = labelKeyError(key);
    if (ke) return { error: `${key || "(empty)"}: ${ke}` };
    const ve = labelValueError(value);
    if (ve) return { error: `${key}: ${ve}` };
    labels[key] = value;
  }
  return { labels };
}

/** `80, 443/UDP, http` → NetworkPolicy ports, or the first problem found. */
export function parsePolicyPorts(v: string): { ports: Array<{ port: number | string; protocol: string }> } | { error: string } {
  const ports: Array<{ port: number | string; protocol: string }> = [];
  for (const part of splitList(v)) {
    const [rawPort = "", rawProto = "TCP"] = part.split("/");
    const protocol = rawProto.trim().toUpperCase();
    if (!["TCP", "UDP", "SCTP"].includes(protocol)) return { error: `"${part}": protocol must be TCP, UDP or SCTP` };
    const e = portRefError(rawPort.trim());
    if (e) return { error: `"${part}": ${e}` };
    ports.push({ port: intOrString(rawPort.trim()), protocol });
  }
  return { ports };
}

const CIDR = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$|^[0-9a-fA-F:]+\/\d{1,3}$/;

function validatePolicyRules(rows: NetPolRuleRow[], field: string, errors: Record<string, string>) {
  rows.forEach((r, i) => {
    if (r.peer === "pods" || r.peer === "namespaces") {
      const parsed = parseSelector(r.selector);
      if ("error" in parsed) errors[`${field}.${i}.selector`] = parsed.error;
      else if (r.peer === "pods" && Object.keys(parsed.labels).length === 0)
        errors[`${field}.${i}.selector`] = "Give at least one label, e.g. app=web";
    }
    if (r.peer === "cidr" && !CIDR.test(r.cidr.trim())) errors[`${field}.${i}.cidr`] = "A CIDR block, e.g. 10.0.0.0/8";
    const ports = parsePolicyPorts(r.ports);
    if ("error" in ports) errors[`${field}.${i}.ports`] = ports.error;
  });
}

function validateNamespaceField(ns: string, errors: Record<string, string>) {
  const e = dnsLabelError(ns.trim(), "Namespace");
  if (e) errors.namespace = e;
}

// ── validate ───────────────────────────────────────────────────────────────

/** Field → message. Row fields are `<field>.<index>.<column>`. Empty = valid. */
export function validate<K extends CreatableKind>(kind: K, values: FormValuesMap[K]): Record<string, string> {
  return validateDraft({ kind, values } as ResourceDraft);
}

function validateDraft(draft: ResourceDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const set = (field: string, msg: string | null) => {
    if (msg) errors[field] = msg;
  };

  switch (draft.kind) {
    case "namespace": {
      const v = draft.values;
      set("name", dnsLabelError(v.name.trim()));
      validateLabelRows(v.labels, "labels", errors);
      break;
    }

    case "deployment": {
      const v = draft.values;
      const name = v.name.trim();
      set("name", dnsSubdomainError(name));
      validateNamespaceField(v.namespace, errors);

      const image = v.image.trim();
      if (!image) errors.image = "Image is required";
      else if (/\s/.test(image)) errors.image = "Image may not contain whitespace";

      if (!INT.test(v.replicas.trim())) errors.replicas = "Replicas must be a whole number (0 or more)";
      set("containerPort", portError(v.containerPort.trim(), false));

      const seen = new Set<string>();
      v.env.forEach((r, i) => {
        const k = r.key.trim();
        if (!k) errors[`env.${i}.key`] = "Variable name is required";
        else if (!ENV_NAME.test(k)) errors[`env.${i}.key`] = "Name may contain letters, digits, '_', '-' and '.', and may not start with a digit";
        else if (seen.has(k)) errors[`env.${i}.key`] = "Duplicate variable";
        seen.add(k);
      });

      const cpuReq = v.cpuRequest.trim();
      const cpuLim = v.cpuLimit.trim();
      const memReq = v.memoryRequest.trim();
      const memLim = v.memoryLimit.trim();
      if (cpuReq && !CPU_QTY.test(cpuReq)) errors.cpuRequest = "Use cores (0.5) or millicores (500m)";
      if (cpuLim && !CPU_QTY.test(cpuLim)) errors.cpuLimit = "Use cores (0.5) or millicores (500m)";
      if (memReq && !MEM_QTY.test(memReq)) errors.memoryRequest = "Use a quantity like 128Mi or 1Gi";
      if (memLim && !MEM_QTY.test(memLim)) errors.memoryLimit = "Use a quantity like 128Mi or 1Gi";
      if (!errors.cpuRequest && !errors.cpuLimit && cpuReq && cpuLim && cpuMillis(cpuReq) > cpuMillis(cpuLim))
        errors.cpuLimit = "Limit must be at least the request";
      if (!errors.memoryRequest && !errors.memoryLimit && memReq && memLim && memBytes(memReq) > memBytes(memLim))
        errors.memoryLimit = "Limit must be at least the request";

      if (v.labels.length === 0) errors.labels = "At least one label is required — the selector is built from them";
      validateLabelRows(v.labels, "labels", errors);
      v.labels.forEach((r, i) => {
        if (!r.value.trim() && !errors[`labels.${i}.value`]) errors[`labels.${i}.value`] = "Selector labels need a value";
      });

      if (v.alsoService) {
        if (!errors.name) set("name", serviceNameError(name, "Name (also used for the Service)"));
        if (!v.containerPort.trim() && !errors.containerPort)
          errors.containerPort = "A container port is required to create a Service";
        set("servicePort", portError(v.servicePort.trim()));
      }
      break;
    }

    case "service": {
      const v = draft.values;
      set("name", serviceNameError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      validateLabelRows(v.selector, "selector", errors);

      if (v.ports.length === 0 && v.type !== "Headless") errors.ports = "At least one port is required";
      const names = new Set<string>();
      v.ports.forEach((p, i) => {
        const pname = p.name.trim();
        if (v.ports.length > 1 && !pname) errors[`ports.${i}.name`] = "Name each port when there is more than one";
        else if (pname && (pname.length > 15 || !PORT_NAME.test(pname) || !/[a-z]/.test(pname)))
          errors[`ports.${i}.name`] = "Up to 15 lowercase letters, digits and '-'";
        else if (pname && names.has(pname)) errors[`ports.${i}.name`] = "Duplicate port name";
        if (pname) names.add(pname);

        set(`ports.${i}.port`, portError(p.port.trim()));
        const tp = p.targetPort.trim();
        if (tp) {
          if (INT.test(tp)) set(`ports.${i}.targetPort`, portError(tp));
          else if (tp.length > 15 || !PORT_NAME.test(tp) || !/[a-z]/.test(tp))
            errors[`ports.${i}.targetPort`] = "A port number, or a named container port (up to 15 lowercase characters)";
        }
        const np = p.nodePort.trim();
        if (np) {
          if (v.type !== "NodePort" && v.type !== "LoadBalancer")
            errors[`ports.${i}.nodePort`] = "Node ports apply only to NodePort and LoadBalancer services";
          else set(`ports.${i}.nodePort`, portError(np));
        }
      });
      break;
    }

    case "ingress": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      const cls = v.ingressClassName.trim();
      if (cls) set("ingressClassName", dnsSubdomainError(cls, "Ingress class"));
      if (v.rules.length === 0) errors.rules = "At least one rule is required";
      v.rules.forEach((r, i) => {
        const host = r.host.trim();
        if (host) set(`rules.${i}.host`, hostError(host));
        const path = r.path.trim();
        if (!path) errors[`rules.${i}.path`] = "Path is required";
        else if (!path.startsWith("/")) errors[`rules.${i}.path`] = "Path must start with '/'";
        else if (/\s/.test(path)) errors[`rules.${i}.path`] = "Path may not contain whitespace";
        set(`rules.${i}.serviceName`, serviceNameError(r.serviceName.trim(), "Service"));
        set(`rules.${i}.servicePort`, portRefError(r.servicePort.trim()));
      });
      v.tls.forEach((t, i) => {
        const bad = splitList(t.hosts).map(hostError).find(Boolean);
        if (bad) errors[`tls.${i}.hosts`] = bad;
        const secret = t.secretName.trim();
        if (secret) set(`tls.${i}.secretName`, dnsSubdomainError(secret, "Secret"));
      });
      const seen = new Set<string>();
      v.annotations.forEach((a, i) => {
        const k = a.key.trim();
        const ke = labelKeyError(k);
        if (ke) errors[`annotations.${i}.key`] = ke;
        else if (seen.has(k)) errors[`annotations.${i}.key`] = "Duplicate key";
        seen.add(k);
      });
      break;
    }

    case "networkpolicy": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      validateLabelRows(v.podSelector, "podSelector", errors);
      if (!v.ingressEnabled && !v.egressEnabled) errors.direction = "Restrict incoming traffic, outgoing traffic, or both";
      if (v.ingressEnabled) validatePolicyRules(v.ingress, "ingress", errors);
      if (v.egressEnabled) validatePolicyRules(v.egress, "egress", errors);
      break;
    }

    case "configmap": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      validateDataRows(v.data, "data", errors);
      break;
    }

    case "secret": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      validateDataRows(v.data, "data", errors);
      const keys = new Set(v.data.map((r) => r.key.trim()));
      const missing = secretRequiredKeys(v.type).filter((k) => !keys.has(k));
      if (missing.length) errors.data = `A ${v.type} secret needs ${missing.map((k) => `'${k}'`).join(" and ")}`;
      if (v.type === "kubernetes.io/dockerconfigjson") {
        const i = v.data.findIndex((r) => r.key.trim() === ".dockerconfigjson");
        if (i >= 0) {
          try {
            JSON.parse(v.data[i].value);
          } catch {
            errors[`data.${i}.value`] = "Must be valid JSON";
          }
        }
      }
      break;
    }

    case "hpa": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      set("targetName", dnsSubdomainError(v.targetName.trim(), "Target"));
      const min = v.minReplicas.trim();
      const max = v.maxReplicas.trim();
      if (!INT.test(min) || Number(min) < 1) errors.minReplicas = "Minimum must be a whole number, at least 1";
      if (!INT.test(max) || Number(max) < 1) errors.maxReplicas = "Maximum must be a whole number, at least 1";
      if (!errors.minReplicas && !errors.maxReplicas && Number(min) > Number(max))
        errors.maxReplicas = "Maximum must be at least the minimum";
      const pct = (field: "cpuPercent" | "memoryPercent", s: string) => {
        if (!s) return;
        if (!INT.test(s) || Number(s) < 1 || Number(s) > 100) errors[field] = "A whole percentage from 1 to 100";
      };
      const cpu = v.cpuPercent.trim();
      const mem = v.memoryPercent.trim();
      pct("cpuPercent", cpu);
      pct("memoryPercent", mem);
      if (!cpu && !mem) errors.cpuPercent = "Set a CPU target, a memory target, or both";
      break;
    }

    case "pdb": {
      const v = draft.values;
      set("name", dnsSubdomainError(v.name.trim()));
      validateNamespaceField(v.namespace, errors);
      if (v.selector.length === 0) errors.selector = "At least one selector label is required";
      validateLabelRows(v.selector, "selector", errors);
      const val = v.value.trim();
      if (!val) errors.value = "A value is required";
      else if (val.endsWith("%")) {
        const n = val.slice(0, -1);
        if (!INT.test(n) || Number(n) > 100) errors.value = "A percentage from 0% to 100%";
      } else if (!INT.test(val)) errors.value = "A whole number of pods, or a percentage like 50%";
      break;
    }
  }
  return errors;
}

// ── warnings ───────────────────────────────────────────────────────────────

/** Not wrong, but worth a second look. Never blocks the preview. */
export function warnings<K extends CreatableKind>(kind: K, values: FormValuesMap[K]): string[] {
  const draft = { kind, values } as ResourceDraft;
  const out: string[] = [];
  switch (draft.kind) {
    case "deployment": {
      const v = draft.values;
      const image = v.image.trim();
      if (image && !/\s/.test(image) && !image.includes("@")) {
        const last = image.slice(image.lastIndexOf("/") + 1);
        const colon = last.lastIndexOf(":");
        if (colon < 0) out.push("The image has no tag, so it resolves to :latest — a restart can pull a different image than the one you tested.");
        else if (last.slice(colon + 1) === "latest") out.push("The :latest tag moves — a restart can pull a different image than the one you tested. Pin a version or a digest.");
      }
      if (!v.cpuLimit.trim() && !v.memoryLimit.trim()) out.push("No resource limits — one busy pod can starve its neighbours on the node.");
      if (!v.cpuRequest.trim()) out.push("No CPU request — a HorizontalPodAutoscaler cannot scale this on CPU utilisation.");
      if (v.replicas.trim() === "0") out.push("Zero replicas creates the Deployment without running anything.");
      break;
    }
    case "service": {
      const v = draft.values;
      if (v.selector.length === 0) out.push("No selector — the Service will have no endpoints until you manage them yourself.");
      v.ports.forEach((p) => {
        const np = p.nodePort.trim();
        if (np && INT.test(np) && (Number(np) < 30000 || Number(np) > 32767))
          out.push(`Node port ${np} is outside the default range (30000–32767); most clusters will refuse it.`);
      });
      if (v.type === "LoadBalancer") out.push("A LoadBalancer Service usually provisions a paid cloud load balancer.");
      break;
    }
    case "ingress": {
      const v = draft.values;
      const ruleHosts = new Set(v.rules.map((r) => r.host.trim()).filter(Boolean));
      const stray = v.tls.flatMap((t) => splitList(t.hosts)).filter((h) => !ruleHosts.has(h));
      if (stray.length) out.push(`TLS lists ${stray.join(", ")}, which no rule routes.`);
      if (v.tls.some((t) => !splitList(t.hosts).length))
        out.push("A TLS block lists no hosts — which hosts the certificate is served for is then up to the controller.");
      const issuer = v.annotations.some((a) => /^cert-manager\.io\/(cluster-)?issuer$/.test(a.key.trim()));
      if (issuer && !v.tls.some((t) => t.secretName.trim()))
        out.push("A cert-manager issuer is annotated but no TLS block names a secret, so no certificate is requested.");
      if (!v.ingressClassName.trim()) out.push("No ingress class — only picked up if the cluster has a default IngressClass.");
      break;
    }
    case "networkpolicy": {
      const v = draft.values;
      if (v.podSelector.length === 0) out.push("An empty pod selector applies this policy to every pod in the namespace.");
      if (v.ingressEnabled && v.ingress.length === 0)
        out.push("Incoming traffic is restricted with no allow rule: every connection into these pods is refused, including the ingress controller's.");
      if (v.egressEnabled) {
        const dns = v.egress.some((r) => !r.ports.trim() || /(^|[,\s])53(\/|,|\s|$)/.test(r.ports));
        if (!dns) out.push("Outgoing traffic is restricted and no rule allows port 53, so these pods cannot resolve DNS names.");
      }
      out.push("A NetworkPolicy only takes effect when the cluster's network plugin enforces it (Calico, Cilium, …). Flannel alone does not.");
      break;
    }
    case "secret":
      out.push("Values are plain text in this form and in the manifest preview. The API server stores them base64-encoded, which is not encryption.");
      break;
    case "hpa": {
      const v = draft.values;
      if (v.minReplicas.trim() === v.maxReplicas.trim() && v.minReplicas.trim())
        out.push("Minimum equals maximum, so the autoscaler can never change the replica count.");
      out.push(`Utilisation targets are a percentage of the containers' requests — the ${v.targetKind} must set them.`);
      break;
    }
    case "pdb": {
      const v = draft.values;
      const val = v.value.trim();
      if (v.mode === "maxUnavailable" && (val === "0" || val === "0%"))
        out.push("maxUnavailable 0 blocks every voluntary eviction — node drains will hang on these pods.");
      if (v.mode === "minAvailable" && val === "100%")
        out.push("minAvailable 100% blocks every voluntary eviction — node drains will hang on these pods.");
      break;
    }
    default:
      break;
  }
  return out;
}

// ── toManifest ─────────────────────────────────────────────────────────────

type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };
type YamlObject = { [key: string]: YamlValue };

function rowsToMap(rows: KeyValueRow[], trimValue = true): YamlObject {
  const out: YamlObject = {};
  for (const r of rows) {
    const k = r.key.trim();
    if (!k) continue;
    out[k] = trimValue ? r.value.trim() : r.value;
  }
  return out;
}

function nonEmpty(o: YamlObject): boolean {
  return Object.keys(o).length > 0;
}

/** A string that is a whole number becomes a number; anything else stays a string. */
function intOrString(v: string): string | number {
  return INT.test(v) ? Number(v) : v;
}

function meta(name: string, namespace?: string, labels?: YamlObject): YamlObject {
  const m: YamlObject = { name: name.trim() };
  if (namespace !== undefined) m.namespace = namespace.trim();
  if (labels && nonEmpty(labels)) m.labels = labels;
  return m;
}

/** DNS label derived from a (possibly dotted) name, for the container name. */
function containerName(name: string): string {
  const n = name.trim().replace(/\./g, "-").slice(0, 63).replace(/-+$/, "");
  return n || "app";
}

function buildDocs(draft: ResourceDraft): YamlObject[] {
  switch (draft.kind) {
    case "namespace": {
      const v = draft.values;
      return [{ apiVersion: "v1", kind: "Namespace", metadata: meta(v.name, undefined, rowsToMap(v.labels)) }];
    }

    case "deployment": {
      const v = draft.values;
      const labels = rowsToMap(v.labels);
      const container: YamlObject = { name: containerName(v.name), image: v.image.trim() };
      const port = v.containerPort.trim();
      if (port) container.ports = [{ containerPort: Number(port), protocol: "TCP" }];
      const env = v.env.filter((r) => r.key.trim()).map((r) => ({ name: r.key.trim(), value: r.value }));
      if (env.length) container.env = env;
      const requests: YamlObject = {};
      const limits: YamlObject = {};
      if (v.cpuRequest.trim()) requests.cpu = v.cpuRequest.trim();
      if (v.memoryRequest.trim()) requests.memory = v.memoryRequest.trim();
      if (v.cpuLimit.trim()) limits.cpu = v.cpuLimit.trim();
      if (v.memoryLimit.trim()) limits.memory = v.memoryLimit.trim();
      const resources: YamlObject = {};
      if (nonEmpty(requests)) resources.requests = requests;
      if (nonEmpty(limits)) resources.limits = limits;
      if (nonEmpty(resources)) container.resources = resources;

      const docs: YamlObject[] = [
        {
          apiVersion: "apps/v1",
          kind: "Deployment",
          metadata: meta(v.name, v.namespace, labels),
          spec: {
            replicas: Number(v.replicas.trim()) || 0,
            selector: { matchLabels: labels },
            template: { metadata: { labels }, spec: { containers: [container] } },
          },
        },
      ];
      if (v.alsoService && port) {
        docs.push({
          apiVersion: "v1",
          kind: "Service",
          metadata: meta(v.name, v.namespace, labels),
          spec: {
            type: "ClusterIP",
            selector: labels,
            ports: [{ name: "http", port: Number(v.servicePort.trim()), targetPort: Number(port), protocol: "TCP" }],
          },
        });
      }
      return docs;
    }

    case "service": {
      const v = draft.values;
      const spec: YamlObject = { type: v.type === "Headless" ? "ClusterIP" : v.type };
      if (v.type === "Headless") spec.clusterIP = "None";
      const selector = rowsToMap(v.selector);
      if (nonEmpty(selector)) spec.selector = selector;
      const ports = v.ports.map((p) => {
        const out: YamlObject = {};
        if (p.name.trim()) out.name = p.name.trim();
        out.port = Number(p.port.trim());
        if (p.targetPort.trim()) out.targetPort = intOrString(p.targetPort.trim());
        out.protocol = p.protocol;
        if (p.nodePort.trim() && (v.type === "NodePort" || v.type === "LoadBalancer"))
          out.nodePort = Number(p.nodePort.trim());
        return out;
      });
      if (ports.length) spec.ports = ports;
      return [{ apiVersion: "v1", kind: "Service", metadata: meta(v.name, v.namespace), spec }];
    }

    case "ingress": {
      const v = draft.values;
      // rules with the same host share one `http.paths` list, in form order
      const byHost = new Map<string, YamlObject[]>();
      for (const r of v.rules) {
        const host = r.host.trim();
        const list = byHost.get(host) ?? [];
        list.push({
          path: r.path.trim(),
          pathType: r.pathType,
          backend: {
            service: {
              name: r.serviceName.trim(),
              port: INT.test(r.servicePort.trim()) ? { number: Number(r.servicePort.trim()) } : { name: r.servicePort.trim() },
            },
          },
        });
        byHost.set(host, list);
      }
      const rules: YamlObject[] = [...byHost.entries()].map(([host, paths]) => {
        const rule: YamlObject = {};
        if (host) rule.host = host;
        rule.http = { paths };
        return rule;
      });
      const spec: YamlObject = {};
      if (v.ingressClassName.trim()) spec.ingressClassName = v.ingressClassName.trim();
      const tls = v.tls.map((t) => {
        const entry: YamlObject = {};
        const hosts = splitList(t.hosts);
        if (hosts.length) entry.hosts = hosts;
        if (t.secretName.trim()) entry.secretName = t.secretName.trim();
        return entry;
      });
      if (tls.length) spec.tls = tls;
      spec.rules = rules;
      const metadata = meta(v.name, v.namespace);
      const annotations = rowsToMap(v.annotations);
      if (nonEmpty(annotations)) metadata.annotations = annotations;
      return [{ apiVersion: "networking.k8s.io/v1", kind: "Ingress", metadata, spec }];
    }

    case "networkpolicy": {
      const v = draft.values;
      const rule = (r: NetPolRuleRow, side: "from" | "to"): YamlObject => {
        const out: YamlObject = {};
        const parsed = parseSelector(r.selector);
        const labels = "labels" in parsed ? parsed.labels : {};
        const selector: YamlObject = nonEmpty(labels) ? { matchLabels: labels } : {};
        if (r.peer === "pods") out[side] = [{ podSelector: selector }];
        else if (r.peer === "namespaces") out[side] = [{ namespaceSelector: selector }];
        else if (r.peer === "cidr") out[side] = [{ ipBlock: { cidr: r.cidr.trim() } }];
        const ports = parsePolicyPorts(r.ports);
        if ("ports" in ports && ports.ports.length) out.ports = ports.ports.map((p) => ({ protocol: p.protocol, port: p.port }));
        return out;
      };
      const selector = rowsToMap(v.podSelector);
      const spec: YamlObject = {
        podSelector: nonEmpty(selector) ? { matchLabels: selector } : {},
        policyTypes: [...(v.ingressEnabled ? ["Ingress"] : []), ...(v.egressEnabled ? ["Egress"] : [])],
      };
      // an enabled direction with no rule is written as an empty list: deny everything that way
      if (v.ingressEnabled) spec.ingress = v.ingress.map((r) => rule(r, "from"));
      if (v.egressEnabled) spec.egress = v.egress.map((r) => rule(r, "to"));
      return [{ apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata: meta(v.name, v.namespace), spec }];
    }

    case "configmap": {
      const v = draft.values;
      const doc: YamlObject = { apiVersion: "v1", kind: "ConfigMap", metadata: meta(v.name, v.namespace) };
      const data = rowsToMap(v.data, false);
      if (nonEmpty(data)) doc.data = data;
      return [doc];
    }

    case "secret": {
      const v = draft.values;
      const doc: YamlObject = { apiVersion: "v1", kind: "Secret", metadata: meta(v.name, v.namespace), type: v.type };
      const data = rowsToMap(v.data, false);
      if (nonEmpty(data)) doc.stringData = data;
      return [doc];
    }

    case "hpa": {
      const v = draft.values;
      const metrics: YamlObject[] = [];
      const resource = (name: string, pct: string): YamlObject => ({
        type: "Resource",
        resource: { name, target: { type: "Utilization", averageUtilization: Number(pct) } },
      });
      if (v.cpuPercent.trim()) metrics.push(resource("cpu", v.cpuPercent.trim()));
      if (v.memoryPercent.trim()) metrics.push(resource("memory", v.memoryPercent.trim()));
      return [
        {
          apiVersion: "autoscaling/v2",
          kind: "HorizontalPodAutoscaler",
          metadata: meta(v.name, v.namespace),
          spec: {
            scaleTargetRef: { apiVersion: "apps/v1", kind: v.targetKind, name: v.targetName.trim() },
            minReplicas: Number(v.minReplicas.trim()),
            maxReplicas: Number(v.maxReplicas.trim()),
            metrics,
          },
        },
      ];
    }

    case "pdb": {
      const v = draft.values;
      return [
        {
          apiVersion: "policy/v1",
          kind: "PodDisruptionBudget",
          metadata: meta(v.name, v.namespace),
          spec: {
            [v.mode]: intOrString(v.value.trim()),
            selector: { matchLabels: rowsToMap(v.selector) },
          },
        },
      ];
    }
  }
}

/**
 * The manifest as YAML. One document per resource; a Deployment with
 * "Also create a Service" yields two joined by `---`.
 */
export function toManifest<K extends CreatableKind>(kind: K, values: FormValuesMap[K]): string {
  return buildDocs({ kind, values } as ResourceDraft)
    .map((d) => toYaml(d))
    .join("---\n");
}

/** Namespace the manifest lands in, or undefined for a cluster-scoped kind. */
export function manifestNamespace<K extends CreatableKind>(kind: K, values: FormValuesMap[K]): string | undefined {
  if (kind === "namespace") return undefined;
  return (values as { namespace: string }).namespace.trim() || undefined;
}

// ── Editing a live object (KUBERNETES.md §7 · §8) ──────────────────────────
//
// The form edits the fields it models ON the live object and leaves the rest of
// it exactly as it was — labels, finalizers, a defaultBackend, session affinity,
// fields this file has never heard of. Rebuilding the object from the form would
// silently drop all of those. What the form cannot represent at all (a path
// that routes to a non-Service backend) is refused, so the YAML editor is used
// instead of a form that would lose it.

export type EditableKind = "ingress" | "service";

/** reader kind (`ingresses`) → the form that can edit it, when there is one */
export function editableKindFor(readerKind: string): EditableKind | null {
  if (readerKind === "ingresses") return "ingress";
  if (readerKind === "services") return "service";
  return null;
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const asList = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const mapToRows = (v: unknown): KeyValueRow[] => Object.entries(asObj(v)).map(([k, val]) => kvRow(k, str(val)));

export type EditDraft =
  | { kind: "ingress"; values: IngressValues }
  | { kind: "service"; values: ServiceValues }
  | { unsupported: string };

export function draftFromObject(kind: EditableKind, object: Obj): EditDraft {
  const metadata = asObj(object.metadata);
  const spec = asObj(object.spec);
  const name = str(metadata.name);
  const namespace = str(metadata.namespace);

  if (kind === "ingress") {
    const rules: IngressRuleRow[] = [];
    for (const rule of asList(spec.rules)) {
      const paths = asList(asObj(rule.http).paths);
      if (paths.length === 0) return { unsupported: `The rule for ${str(rule.host) || "any host"} has no paths` };
      for (const p of paths) {
        const service = asObj(asObj(p.backend).service);
        if (!service.name) return { unsupported: `${str(rule.host) || "*"}${str(p.path)} routes to a non-Service backend` };
        const port = asObj(service.port);
        rules.push(
          ingressRuleRow({
            host: str(rule.host),
            path: str(p.path) || "/",
            pathType: (str(p.pathType) || "ImplementationSpecific") as PathType,
            serviceName: str(service.name),
            servicePort: str(port.number ?? port.name),
          }),
        );
      }
    }
    return {
      kind,
      values: {
        name,
        namespace,
        ingressClassName: str(spec.ingressClassName),
        rules,
        tls: asList(spec.tls).map((t) =>
          ingressTlsRow({ hosts: (Array.isArray(t.hosts) ? t.hosts : []).map(str).join(", "), secretName: str(t.secretName) }),
        ),
        annotations: mapToRows(metadata.annotations),
      },
    };
  }

  const type = str(spec.type) || "ClusterIP";
  if (type === "ExternalName") return { unsupported: "An ExternalName Service is a DNS alias, with no selector or pods to edit here" };
  return {
    kind,
    values: {
      name,
      namespace,
      type: (type === "ClusterIP" && spec.clusterIP === "None" ? "Headless" : type) as ServiceType,
      selector: mapToRows(spec.selector),
      ports: asList(spec.ports).map((p) =>
        servicePortRow({
          name: str(p.name),
          port: str(p.port),
          targetPort: str(p.targetPort),
          protocol: (str(p.protocol) || "TCP") as PortProtocol,
          nodePort: str(p.nodePort),
        }),
      ),
    },
  };
}

/**
 * The live object with the form's fields written onto it, as YAML for a
 * `replace` — `metadata.resourceVersion` rides along untouched, which is what
 * makes the save refuse if somebody else wrote the object in between.
 */
export function mergeEdit(draft: Exclude<EditDraft, { unsupported: string }>, live: Obj): string {
  const out = JSON.parse(JSON.stringify(live)) as Obj;
  const metadata = asObj(out.metadata);
  const spec = asObj(out.spec);
  out.metadata = metadata;
  out.spec = spec;
  const built = asObj(buildDocs(draft as ResourceDraft)[0]!.spec);

  if (draft.kind === "ingress") {
    for (const key of ["ingressClassName", "tls", "rules"]) {
      if (key in built) spec[key] = built[key];
      else delete spec[key];
    }
    const annotations = rowsToMap(draft.values.annotations);
    if (nonEmpty(annotations)) metadata.annotations = annotations;
    else delete metadata.annotations;
    return toYaml(out as YamlObject);
  }

  const v = draft.values;
  const wasHeadless = spec.clusterIP === "None";
  spec.type = built.type;
  if (v.type === "Headless") {
    spec.clusterIP = "None";
    spec.clusterIPs = ["None"];
  } else if (wasHeadless) {
    // leaving headless: the address is the API server's to allocate
    delete spec.clusterIP;
    delete spec.clusterIPs;
  }
  if ("selector" in built) spec.selector = built.selector;
  else delete spec.selector;

  // a port keeps what the form does not model (appProtocol) when it is still the same port
  const livePorts = asList(live.spec ? asObj(live.spec).ports : []);
  const nodePorts = v.type === "NodePort" || v.type === "LoadBalancer";
  const ports = asList(built.ports).map((p) => {
    const base = livePorts.find((l) => (p.name && l.name === p.name) || l.port === p.port) ?? {};
    const merged: Obj = { ...base, ...p };
    if (!("name" in p)) delete merged.name;
    if (!("targetPort" in p)) delete merged.targetPort;
    if (!nodePorts) delete merged.nodePort;
    return merged;
  });
  if (ports.length) spec.ports = ports;
  else delete spec.ports;
  return toYaml(out as YamlObject);
}

// ── YAML emitter ───────────────────────────────────────────────────────────

const RESERVED_WORD = /^(true|false|yes|no|on|off|y|n|null|~)$/i;
const NUMBER_LIKE = /^[-+]?(\.?\d[\d_]*(\.[\d_]*)?([eE][-+]?\d+)?|0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|\.(inf|Inf|INF)|\.(nan|NaN|NAN))$/;
const SPECIAL = /[:#{}[\],&*!|>'"%@`\\]/;
const CONTROL = new RegExp("[\\u0000-\\u0008\\u000b-\\u001f\\u007f\\u0085\\u2028\\u2029\\ufeff]");

/** Does this single-line string need quotes to read back as itself? */
function needsQuotes(s: string): boolean {
  if (s === "") return true;
  if (s !== s.trim() || s.includes("\n")) return true;
  if (SPECIAL.test(s)) return true;
  if (/^[-?]/.test(s)) return true;
  if (RESERVED_WORD.test(s) || NUMBER_LIKE.test(s)) return true;
  if (CONTROL.test(s) || s.includes("\t")) return true;
  return false;
}

/** JSON's double-quoted string is a valid YAML double-quoted scalar. */
function quote(s: string): string {
  return JSON.stringify(s);
}

function scalar(s: string): string {
  return needsQuotes(s) ? quote(s) : s;
}

function yamlKey(k: string): string {
  return needsQuotes(k) ? quote(k) : k;
}

/**
 * A multi-line string after `key:` / `- `: a literal block when every line can
 * survive one (no carriage returns or control characters, and a first line that
 * does not start with a space), otherwise a JSON-quoted string.
 */
function multiline(s: string, indent: string): string {
  // a literal block takes its indentation from the first non-empty line, so
  // that line cannot itself start with whitespace
  const firstText = s.split("\n").find((l) => l !== "") ?? "";
  if (s.includes("\r") || CONTROL.test(s) || /^[ \t]/.test(firstText) || !firstText) return ` ${quote(s)}`;
  const trailing = /\n*$/.exec(s)?.[0].length ?? 0;
  const chomp = trailing === 0 ? "-" : trailing === 1 ? "" : "+";
  const body = trailing > 0 ? s.slice(0, s.length - trailing) : s;
  const lines = body.split("\n").map((l) => (l === "" ? "" : indent + l));
  const extra = trailing > 1 ? "\n".repeat(trailing - 1) : "";
  return ` |${chomp}\n${lines.join("\n")}${extra}`;
}

function isObject(v: YamlValue): v is YamlObject {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** The text after `key:` or `- ` for a scalar / empty collection, with a leading space. */
function inline(v: YamlValue, indent: string): string | null {
  if (v === null) return " null";
  if (typeof v === "number") return ` ${Number.isFinite(v) ? String(v) : quote(String(v))}`;
  if (typeof v === "boolean") return ` ${v}`;
  if (typeof v === "string") return v.includes("\n") ? multiline(v, indent) : ` ${scalar(v)}`;
  if (Array.isArray(v)) return v.length === 0 ? " []" : null;
  return Object.keys(v).length === 0 ? " {}" : null;
}

function emitObject(o: YamlObject, indent: string): string {
  let out = "";
  for (const [k, v] of Object.entries(o)) {
    const head = `${indent}${yamlKey(k)}:`;
    const one = inline(v, indent + "  ");
    if (one !== null) out += `${head}${one}\n`;
    // a sequence under a key sits at the key's own indent (the kubectl style)
    else if (Array.isArray(v)) out += `${head}\n${emitArray(v, indent)}`;
    else out += `${head}\n${emitObject(v as YamlObject, indent + "  ")}`;
  }
  return out;
}

function emitArray(a: YamlValue[], indent: string): string {
  let out = "";
  for (const item of a) {
    const one = inline(item, indent + "  ");
    if (one !== null) {
      out += `${indent}-${one}\n`;
    } else if (Array.isArray(item)) {
      out += `${indent}-\n${emitArray(item, indent + "  ")}`;
    } else {
      // first key rides on the dash line, the rest align under it
      const body = emitObject(item as YamlObject, indent + "  ");
      out += `${indent}- ${body.slice(indent.length + 2)}`;
    }
  }
  return out;
}

// ---- node labels + taints (KUBERNETES.md §13) -------------------------------------------

export interface NodeTaintRow {
  key: string;
  value: string;
  effect: string;
}

export const TAINT_EFFECTS = ["NoSchedule", "PreferNoSchedule", "NoExecute"] as const;

/**
 * Labels the kubelet or the cloud provider writes and re-writes. Editing one is
 * either reverted on the next sync or — worse — believed by a scheduler rule
 * while the machine underneath says otherwise, so the form shows them and does
 * not offer them.
 */
const OWNED_LABEL_PREFIXES = [
  "kubernetes.io/",
  "beta.kubernetes.io/",
  "topology.kubernetes.io/",
  "failure-domain.beta.kubernetes.io/",
  "node.kubernetes.io/",
  "eks.amazonaws.com/",
  "alpha.eksctl.io/",
  "cloud.google.com/",
  "kubernetes.azure.com/",
  "doks.digitalocean.com/",
  "karpenter.sh/",
  "karpenter.k8s.aws/",
  "k8s.io/",
];

export const isOwnedNodeLabel = (key: string): boolean => OWNED_LABEL_PREFIXES.some((p) => key.startsWith(p));

/** `node.kubernetes.io/*` taints (not-ready, unreachable, unschedulable, pressure) belong to the node controller. */
export const isOwnedNodeTaint = (key: string): boolean => key.startsWith("node.kubernetes.io/");

/** The first thing wrong with the rows, or null. The API server stays the final validator. */
export function validateNodeEdit(labels: Array<{ key: string; value: string }>, taints: NodeTaintRow[]): string | null {
  const seen = new Set<string>();
  for (const l of labels) {
    const err = labelKeyError(l.key);
    if (err) return `Label "${l.key}": ${err}`;
    if (isOwnedNodeLabel(l.key)) return `"${l.key}" is written by the kubelet or the provider and cannot be set here`;
    if (l.value && (l.value.length > 63 || !LABEL_NAME.test(l.value))) return `The value of "${l.key}" must be letters, digits, - _ . (63 at most)`;
    if (seen.has(l.key)) return `The label "${l.key}" is listed twice`;
    seen.add(l.key);
  }
  const taintSeen = new Set<string>();
  for (const t of taints) {
    const err = labelKeyError(t.key);
    if (err) return `Taint "${t.key}": ${err}`;
    if (isOwnedNodeTaint(t.key)) return `"${t.key}" is managed by the node controller and cannot be set here`;
    if (t.value && (t.value.length > 63 || !LABEL_NAME.test(t.value))) return `The value of taint "${t.key}" must be letters, digits, - _ . (63 at most)`;
    if (!(TAINT_EFFECTS as readonly string[]).includes(t.effect)) return `Taint "${t.key}" needs an effect`;
    const id = `${t.key}:${t.effect}`;
    if (taintSeen.has(id)) return `The taint ${id} is listed twice`;
    taintSeen.add(id);
  }
  return null;
}

/**
 * The live Node with its editable labels and taints replaced by the rows —
 * for a `replace`, so `resourceVersion` rides along. Owned labels and taints
 * are carried over from the live object untouched, whatever the rows say, and
 * a taint that is still there keeps its `timeAdded`.
 */
export function mergeNodeEdit(live: Obj, labels: Array<{ key: string; value: string }>, taints: NodeTaintRow[]): string {
  const out = JSON.parse(JSON.stringify(live)) as Obj;
  const metadata = asObj(out.metadata);
  const spec = asObj(out.spec);
  out.metadata = metadata;
  out.spec = spec;

  const liveLabels = asObj(asObj(live.metadata).labels) as Record<string, string>;
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(liveLabels)) if (isOwnedNodeLabel(k)) next[k] = v;
  for (const l of labels) if (!isOwnedNodeLabel(l.key)) next[l.key] = l.value;
  if (Object.keys(next).length) metadata.labels = next;
  else delete metadata.labels;

  const liveTaints = asList(asObj(live.spec).taints);
  const kept = liveTaints.filter((t) => isOwnedNodeTaint(String(t.key ?? "")));
  const edited = taints
    .filter((t) => !isOwnedNodeTaint(t.key))
    .map((t) => {
      const before = liveTaints.find((l) => l.key === t.key && l.effect === t.effect) ?? {};
      const merged: Obj = { ...before, key: t.key, effect: t.effect };
      if (t.value) merged.value = t.value;
      else delete merged.value;
      return merged;
    });
  if (kept.length + edited.length) spec.taints = [...kept, ...edited];
  else delete spec.taints;

  return toYaml(out as YamlObject);
}

/** Serialize a plain object/array tree as a YAML document (trailing newline included). */
export function toYaml(value: YamlValue): string {
  if (isObject(value)) return Object.keys(value).length ? emitObject(value, "") : "{}\n";
  if (Array.isArray(value)) return value.length ? emitArray(value, "") : "[]\n";
  const one = inline(value, "  ");
  return `${(one ?? "").trimStart()}\n`;
}

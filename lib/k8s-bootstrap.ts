// KUBERNETES.md §28 CS5 — the first kubeconfig, as a script Ibrahim prints.
//
// The one step that can never be a Fix is the first credential: Ibrahim cannot
// reach a cluster it holds no kubeconfig for. So the New-target dialog prints a
// script to run where `kubectl` is already an admin. It creates a ServiceAccount
// and a long-lived token ON THE CLUSTER and prints a kubeconfig to paste back.
//
// The script contains no secret — it makes one over there — and Ibrahim never
// sees `admin.conf`. Both the objects it applies and the kubeconfig it prints
// are JSON: a copy out of a browser cannot break JSON the way it breaks YAML
// indentation, and kubectl and every kubeconfig reader accept it.

export type BootstrapBinding = "cluster-admin" | "namespace";

export interface BootstrapOptions {
  /** cluster-admin: setup Fixes work. namespace: deploys only, on one namespace. */
  binding: BootstrapBinding;
  /** the target's namespace; created by the script in `namespace` mode */
  namespace: string;
  /** API server address override; blank = the operator's current kubectl context */
  server?: string;
}

export const BOOTSTRAP_NAMESPACE = "ibrahim-system";
export const BOOTSTRAP_ACCOUNT = "ibrahim-deployer";
export const BOOTSTRAP_TOKEN_SECRET = "ibrahim-deployer-token";

const NAMESPACE_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const SERVER_RE = /^https:\/\/[A-Za-z0-9.\-:[\]]+(\/[A-Za-z0-9._~\-/]*)?$/;

export const isValidNamespace = (value: string): boolean => NAMESPACE_RE.test(value);
export const isValidServer = (value: string): boolean => value === "" || SERVER_RE.test(value);

/** The objects the script applies — exported so the dialog can say what it creates. */
export function bootstrapObjects(opts: BootstrapOptions): Array<Record<string, unknown>> {
  const subject = { kind: "ServiceAccount", name: BOOTSTRAP_ACCOUNT, namespace: BOOTSTRAP_NAMESPACE };
  const labels = { "app.kubernetes.io/managed-by": "ibrahim" };
  const namespaceOf = (name: string) => ({ apiVersion: "v1", kind: "Namespace", metadata: { name, labels } });

  const binding =
    opts.binding === "cluster-admin"
      ? {
          apiVersion: "rbac.authorization.k8s.io/v1",
          kind: "ClusterRoleBinding",
          metadata: { name: BOOTSTRAP_ACCOUNT, labels },
          roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: "cluster-admin" },
          subjects: [subject],
        }
      : {
          apiVersion: "rbac.authorization.k8s.io/v1",
          kind: "RoleBinding",
          metadata: { name: BOOTSTRAP_ACCOUNT, namespace: opts.namespace, labels },
          // the built-in `edit` role: workloads, services, ingresses, secrets — and nothing cluster-wide
          roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: "edit" },
          subjects: [subject],
        };

  return [
    namespaceOf(BOOTSTRAP_NAMESPACE),
    // a namespaced binding needs its namespace to exist; cluster-admin can create it later from setup
    ...(opts.binding === "namespace" && opts.namespace !== BOOTSTRAP_NAMESPACE ? [namespaceOf(opts.namespace)] : []),
    { apiVersion: "v1", kind: "ServiceAccount", metadata: { name: BOOTSTRAP_ACCOUNT, namespace: BOOTSTRAP_NAMESPACE, labels } },
    binding,
    {
      apiVersion: "v1",
      kind: "Secret",
      // long-lived on purpose: `kubectl create token` expires in an hour
      type: "kubernetes.io/service-account-token",
      metadata: {
        name: BOOTSTRAP_TOKEN_SECRET,
        namespace: BOOTSTRAP_NAMESPACE,
        labels,
        annotations: { "kubernetes.io/service-account.name": BOOTSTRAP_ACCOUNT },
      },
    },
  ];
}

export function bootstrapScript(opts: BootstrapOptions): string {
  if (!isValidNamespace(opts.namespace)) throw new Error("namespace is not a valid Kubernetes namespace name");
  const server = (opts.server ?? "").trim();
  if (!isValidServer(server)) throw new Error("server must be an https:// address");

  const list = JSON.stringify({ apiVersion: "v1", kind: "List", items: bootstrapObjects(opts) }, null, 2);
  const secret = `kubectl -n ${BOOTSTRAP_NAMESPACE} get secret ${BOOTSTRAP_TOKEN_SECRET}`;

  return `#!/bin/sh
# Ibrahim cluster bootstrap — run where kubectl is already a cluster admin
# (usually the control plane). It creates a ServiceAccount and prints a
# kubeconfig for it. Nothing in this script is a secret.
SERVER="${server}"   # the API server address Ibrahim should dial; blank = this kubectl's current one
set -eu

if [ -z "$SERVER" ]; then
  SERVER=$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')
fi

kubectl apply -f - >&2 <<'IBRAHIM_OBJECTS'
${list}
IBRAHIM_OBJECTS

# the token controller fills the Secret a moment after it is created
TOKEN=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  TOKEN=$(${secret} -o jsonpath='{.data.token}' 2>/dev/null | base64 -d 2>/dev/null || true)
  [ -n "$TOKEN" ] && break
  sleep 1
done
if [ -z "$TOKEN" ]; then
  echo "The service account token was not issued. Check: ${secret}" >&2
  exit 1
fi
CA=$(${secret} -o jsonpath='{.data.ca\\.crt}')

echo "---- copy everything below this line into Ibrahim ----" >&2
cat <<IBRAHIM_KUBECONFIG
{
  "apiVersion": "v1",
  "kind": "Config",
  "current-context": "ibrahim",
  "clusters": [{ "name": "ibrahim", "cluster": { "server": "$SERVER", "certificate-authority-data": "$CA" } }],
  "users": [{ "name": "${BOOTSTRAP_ACCOUNT}", "user": { "token": "$TOKEN" } }],
  "contexts": [{ "name": "ibrahim", "context": { "cluster": "ibrahim", "user": "${BOOTSTRAP_ACCOUNT}", "namespace": "${opts.namespace}" } }]
}
IBRAHIM_KUBECONFIG
`;
}

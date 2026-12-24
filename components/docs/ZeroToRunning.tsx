"use client";

// `/docs` → "Zero to running": one path from empty servers to a deployed app — the
// Kubernetes cluster, Ibrahim on it, the agent (one curl command), the cluster as a
// deploy target, a first app, and a database outside the cluster. Each section is a
// DocSection so the page's TOC and scroll-spy pick it up from ZERO_TO_RUNNING_TOC.
//
// The hostnames are placeholders on purpose (app/api/ingest.example.com): a reader
// following this is installing a NEW plane, so the page's own API_BASE would be wrong.

import { useState, type ReactNode } from "react";
import {
  AppWindow,
  Cloud,
  Container,
  HardDrive,
  Laptop,
  Layers,
  Server,
  ServerCog,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";
import {
  Callout,
  CodeBlock,
  CodeTabs,
  DefList,
  DocSection,
  DocSubheading,
  Kbd,
  ReplaceList,
  Step,
  Steps,
} from "@/components/docs/DocPrimitives";

/** Where the ibrahimctl release lives. `latest/download` always serves the newest install.sh. */
export const IBRAHIMCTL_INSTALL_SH =
  "https://github.com/RuzizMY/Ibrahim-backend/releases/latest/download/install.sh";

/** The single-server Docker Compose installer (Ibrahim-backend/install.sh). */
export const COMPOSE_INSTALL_SH = "https://raw.githubusercontent.com/RuzizMY/Ibrahim-backend/main/install.sh";

const EYEBROW = "Zero to running";

export const ZERO_TO_RUNNING_TOC = [
  { id: "zero-overview", title: "The big picture" },
  { id: "zero-single", title: "Shortcut · One server, one command" },
  { id: "zero-servers", title: "1 · Servers & network" },
  { id: "zero-cluster", title: "2 · Build the cluster" },
  { id: "zero-cluster-ready", title: "3 · Front door, HTTPS & namespaces" },
  { id: "zero-install", title: "4 · Install Ibrahim" },
  { id: "zero-first-login", title: "5 · First account & lock-down" },
  { id: "zero-builds", title: "6 · Registry & build host" },
  { id: "zero-agent", title: "7 · Install the agent" },
  { id: "zero-connect", title: "8 · Connect the cluster" },
  { id: "zero-first-app", title: "9 · Deploy your first app" },
  { id: "zero-outside-db", title: "10 · A database outside the cluster" },
  { id: "zero-checklist", title: "Checklist & common errors" },
];

// ─── where a command runs ──────────────────────────────────────────────────────

/** Every machine a step can run on. Neutral chips: they say WHERE, not a state. */
const MACHINES: Record<Machine, { icon: LucideIcon; label: string; detail: string }> = {
  cp: { icon: ServerCog, label: "Control plane", detail: "The first cluster server — k3s calls it the “server”. kubeadm init runs here." },
  nodes: { icon: Layers, label: "Every cluster node", detail: "The control plane AND every worker, one after the other." },
  worker: { icon: Server, label: "Each worker", detail: "Every extra cluster server that only runs apps — k3s calls it an “agent”." },
  kubectl: { icon: SquareTerminal, label: "Where kubectl works", detail: "Any machine whose kubectl reaches the cluster. The control plane is the easy choice." },
  docker: { icon: Container, label: "Build VM (Docker host)", detail: "A separate VM with plain Docker, NOT part of the cluster. Pipeline builds run here." },
  outside: { icon: HardDrive, label: "Each server outside the cluster", detail: "The build VM, a database VM, any plain VM — never a cluster node." },
  browser: { icon: AppWindow, label: "Browser — Ibrahim", detail: "Clicks in the Ibrahim web app. Nothing to type in a terminal." },
  dns: { icon: Cloud, label: "Cloud console · DNS", detail: "Your cloud provider's console and your DNS provider (Cloudflare, Route 53…)." },
  laptop: { icon: Laptop, label: "Your laptop", detail: "Where you write code and git push from." },
  single: { icon: Server, label: "The one server", detail: "Shortcut only: the single Linux server that runs everything with Docker Compose. No cluster." },
};
type Machine = "cp" | "nodes" | "worker" | "kubectl" | "docker" | "outside" | "browser" | "dns" | "laptop" | "single";

/** "Run on: Control plane" — one or more machine chips. */
function RunOn({ on }: { on: Machine | Machine[] }) {
  const list = Array.isArray(on) ? on : [on];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-fg-subtle">
      Run on
      {list.map((m) => {
        const { icon: Icon, label, detail } = MACHINES[m];
        return (
          <span
            key={m}
            title={detail}
            className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-elev-3 px-1.5 py-0.5 font-medium text-foreground"
          >
            <Icon className="size-3 text-fg-subtle" />
            {label}
          </span>
        );
      })}
    </span>
  );
}

type ClusterKind = "k3s" | "kubeadm";

/** Says which cluster path the page is showing, everywhere the two differ. */
function ClusterNote({ kind }: { kind: ClusterKind }) {
  return (
    <p className="text-xs text-muted-foreground">
      Showing <strong className="text-foreground">{kind}</strong> — switch with the tabs; steps 2 and 3 follow the same
      choice.
    </p>
  );
}

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  history.replaceState(null, "", `#${id}`);
}

function J({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault();
        jump(to);
      }}
      className="text-primary hover:underline"
    >
      {children}
    </a>
  );
}

/** A small header + rows table, same look as the page's troubleshooting table. */
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-elev-2">
      <table className="w-full text-[13px]">
        <thead className="text-left text-[11px] text-fg-subtle">
          <tr className="border-b border-border">
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-b-0">
              {r.map((c, j) => (
                <td key={j} className={j === 0 ? "px-3 py-2 align-top text-foreground" : "px-3 py-2 align-top text-muted-foreground"}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── code ──────────────────────────────────────────────────────────────────────

const K3S_SERVER = `# k3s calls the control plane the "server"
curl -sfL https://get.k3s.io | sh -s - server \\
  --tls-san <PUBLIC_IP_OR_DNS> \\
  --write-kubeconfig-mode 644

sudo kubectl get nodes                               # Ready in about 30 seconds
sudo cat /var/lib/rancher/k3s/server/node-token      # the join token for workers`;

const K3S_WORKER = `# k3s calls a worker an "agent" — same k3s version as the server
curl -sfL https://get.k3s.io | \\
  K3S_URL=https://<SERVER_PRIVATE_IP>:6443 \\
  K3S_TOKEN=<node-token> sh -`;

const K3S_VERIFY = `sudo kubectl get nodes -o wide   # every node Ready, same version`;

const KUBEADM_PREP = `# a. swap off — kubelet will not start while swap is on
sudo swapoff -a
sudo sed -i '/ swap / s/^/#/' /etc/fstab

# b. kernel modules containers need for networking
printf "overlay\\nbr_netfilter\\n" | sudo tee /etc/modules-load.d/k8s.conf
sudo modprobe overlay
sudo modprobe br_netfilter

# c. let the server forward pod traffic
printf "net.ipv4.ip_forward=1\\nnet.bridge.bridge-nf-call-iptables=1\\n" | sudo tee /etc/sysctl.d/k8s.conf
sudo sysctl --system`;

const KUBEADM_REPOS = `K8S=v1.35   # ONE supported minor version for the whole cluster
sudo install -m 0755 -d /etc/apt/keyrings

# Docker's repo — this is where containerd.io comes from
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \\
  | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo "deb [signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \\
$(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list

# Kubernetes repo — the version is part of the URL
curl -fsSL https://pkgs.k8s.io/core:/stable:/$K8S/deb/Release.key \\
  | sudo gpg --dearmor -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
echo "deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] \\
https://pkgs.k8s.io/core:/stable:/$K8S/deb/ /" | sudo tee /etc/apt/sources.list.d/kubernetes.list`;

const KUBEADM_INSTALL = `sudo apt-get update
sudo apt-get install -y containerd.io kubelet kubeadm kubectl
sudo apt-mark hold kubelet kubeadm kubectl          # no surprise upgrades

# the packaged config switches Kubernetes support OFF — replace it
containerd config default | sudo tee /etc/containerd/config.toml >/dev/null
# kubelet uses systemd cgroups, containerd must agree
sudo sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
sudo systemctl restart containerd
sudo systemctl enable containerd kubelet

grep SystemdCgroup /etc/containerd/config.toml     # must print: true`;

const KUBEADM_INIT = `sudo kubeadm init --pod-network-cidr=10.244.0.0/16 \\
  --apiserver-cert-extra-sans=<PUBLIC_IP_OR_DNS>

# let your own user run kubectl
mkdir -p $HOME/.kube
sudo cp /etc/kubernetes/admin.conf $HOME/.kube/config
sudo chown $(id -u):$(id -g) $HOME/.kube/config

# pod network (CNI) — nodes stay NotReady until this is in
kubectl apply -f https://github.com/flannel-io/flannel/releases/latest/download/kube-flannel.yml
kubectl get nodes                                   # Ready after about a minute

# only ONE server? let it run apps too (the trailing "-" REMOVES the taint)
kubectl taint nodes --all node-role.kubernetes.io/control-plane-`;

const KUBEADM_JOIN_PRINT = `# tokens expire after 24 hours, so print a fresh one
kubeadm token create --print-join-command`;

const KUBEADM_JOIN = `# after a · b · c above: paste the line the control plane printed
sudo kubeadm join <CONTROL_PLANE_PRIVATE_IP>:6443 --token <token> \\
  --discovery-token-ca-cert-hash sha256:<hash>`;

const KUBEADM_VERIFY = `kubectl get nodes -o wide        # every node Ready, same version`;

const SA_AND_KUBECONFIG = `kubectl create namespace ibrahim-system
kubectl create serviceaccount ibrahim-deployer -n ibrahim-system

# full admin in every namespace (narrower: the built-in "edit" role, per namespace)
kubectl create clusterrolebinding ibrahim-admin --clusterrole=cluster-admin \\
  --serviceaccount=ibrahim-system:ibrahim-deployer

# a token that does not expire ("kubectl create token" lasts one hour)
kubectl apply -f - <<EOF
{"apiVersion": "v1", "kind": "Secret", "type": "kubernetes.io/service-account-token",
 "metadata": {"name": "ibrahim-deployer-token", "namespace": "ibrahim-system",
   "annotations": {"kubernetes.io/service-account.name": "ibrahim-deployer"}}}
EOF

TOKEN=$(kubectl get secret ibrahim-deployer-token -n ibrahim-system -o jsonpath='{.data.token}' | base64 -d)
CA=$(kubectl config view --raw -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')

# Ibrahim runs IN this cluster  → https://kubernetes.default.svc
# Ibrahim runs somewhere else    → https://<PUBLIC_IP_OR_DNS>:6443 (open 6443 to its IP only)
SERVER=https://kubernetes.default.svc

cat > ibrahim-kubeconfig.yaml <<EOF
{"apiVersion": "v1", "kind": "Config", "current-context": "ibrahim",
 "clusters": [{"name": "prod", "cluster": {"server": "$SERVER", "certificate-authority-data": "$CA"}}],
 "users": [{"name": "ibrahim", "user": {"token": "$TOKEN"}}],
 "contexts": [{"name": "ibrahim", "context": {"cluster": "prod", "user": "ibrahim"}}]}
EOF
cat ibrahim-kubeconfig.yaml      # paste this into Ibrahim, then delete the file`;

const INGRESS_K3S = `kubectl get ingressclass          # "traefik" is already there — nothing to install`;

const INGRESS_KUBEADM = `curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash

helm repo add traefik https://traefik.github.io/charts && helm repo update
helm install traefik traefik/traefik -n traefik --create-namespace \\
  --set deployment.kind=DaemonSet --set service.type=ClusterIP \\
  --set ports.web.hostPort=80 --set ports.websecure.hostPort=443

kubectl get ingressclass          # exactly one line says (default)`;

const CERT_MANAGER = `kubectl apply -f https://github.com/cert-manager/cert-manager/releases/latest/download/cert-manager.yaml
kubectl -n cert-manager rollout status deploy/cert-manager-webhook`;

const ISSUER_HTTP01 = `kubectl apply -f - <<EOF
{"apiVersion": "cert-manager.io/v1", "kind": "ClusterIssuer",
 "metadata": {"name": "letsencrypt"},
 "spec": {"acme": {"server": "https://acme-v02.api.letsencrypt.org/directory",
   "email": "<YOUR_EMAIL>", "privateKeySecretRef": {"name": "letsencrypt-account"},
   "solvers": [{"http01": {"ingress": {"ingressClassName": "traefik"}}}]}}}
EOF`;

const ISSUER_DNS01 = `kubectl -n cert-manager create secret generic cloudflare-api-token \\
  --from-literal=api-token=<CLOUDFLARE_API_TOKEN>

kubectl apply -f - <<EOF
{"apiVersion": "cert-manager.io/v1", "kind": "ClusterIssuer",
 "metadata": {"name": "letsencrypt"},
 "spec": {"acme": {"server": "https://acme-v02.api.letsencrypt.org/directory",
   "email": "<YOUR_EMAIL>", "privateKeySecretRef": {"name": "letsencrypt-account"},
   "solvers": [{"dns01": {"cloudflare": {"apiTokenSecretRef":
     {"name": "cloudflare-api-token", "key": "api-token"}}}}]}}}
EOF`;

const ISSUER_CHECK = `kubectl get clusterissuer letsencrypt      # READY True`;

const PUBLIC_ADDR: [string, ReactNode] = [
  "<PUBLIC_IP_OR_DNS>",
  <>
    the address you reach this server on from outside — <Kbd>203.0.113.10</Kbd> or <Kbd>k8s.example.com</Kbd> (both:
    comma-separated, <Kbd>203.0.113.10,k8s.example.com</Kbd>)
  </>,
];

// ─── the sections ─────────────────────────────────────────────────────────────

export function ZeroToRunning() {
  // One choice for the whole page: steps 2 and 3 show the same cluster path.
  const [cluster, setCluster] = useState<ClusterKind>("k3s");
  const onCluster = (id: string) => setCluster(id === "kubeadm" ? "kubeadm" : "k3s");
  return (
    <>
      <DocSection id="zero-overview" eyebrow={EYEBROW} title="Zero to running — the big picture">
        <p>
          This tutorial takes you from empty Linux servers to a deployed application with logs and metrics: build a
          Kubernetes cluster, install Ibrahim on it, put the agent on your servers, connect the cluster as a deploy
          target and ship your first app. Every step names <strong>which machine</strong> it runs on. Already have a
          cluster? Start at <J to="zero-cluster-ready">step 3</J>. Only want Ibrahim on your laptop? See{" "}
          <J to="getting-started">Getting started</J> instead.
        </p>
        <Table
          head={["Journey", "Path"]}
          rows={[
            ["Your code gets in", "git push → Ibrahim builds the image and records a release → the cluster's API (port 6443) → workers pull the image and run it as pods"],
            ["Your users get in", "Browser → DNS points at a node → ingress (Traefik) matches the domain → Service → pods"],
            ["Telemetry gets back", "Agent on each server and in the cluster → Ibrahim's ingest host → Logs, traces, metrics, Servers"],
          ]}
        />
        <DocSubheading>Which machine — look for the “Run on” label</DocSubheading>
        <p>Every step and every code block says where it runs. The labels mean:</p>
        <Table
          head={["Label", "What it is", "Steps"]}
          rows={[
            [<RunOn key="cp" on="cp" />, MACHINES.cp.detail, "2 · 3 · 4 · 5 · 7 · 8"],
            [<RunOn key="n" on="nodes" />, MACHINES.nodes.detail, "2 (kubeadm only)"],
            [<RunOn key="w" on="worker" />, MACHINES.worker.detail, "2"],
            [<RunOn key="k" on="kubectl" />, MACHINES.kubectl.detail, "3 · 4 · 6 · 7 · 10"],
            [<RunOn key="d" on="docker" />, MACHINES.docker.detail, "6"],
            [<RunOn key="o" on="outside" />, MACHINES.outside.detail, "7"],
            [<RunOn key="b" on="browser" />, MACHINES.browser.detail, "5 · 6 · 7 · 8 · 9 · 10"],
            [<RunOn key="dn" on="dns" />, MACHINES.dns.detail, "1 · 3"],
            [<RunOn key="l" on="laptop" />, MACHINES.laptop.detail, "9"],
            [<RunOn key="s" on="single" />, MACHINES.single.detail, "Shortcut"],
          ]}
        />
        <p>
          One server only? Then the control plane, “every cluster node” and “where kubectl works” are all that same
          server. The build VM can be it too (step 6).
        </p>
        <DocSubheading>Two roles</DocSubheading>
        <DefList
          rows={[
            ["Admin, once", "Steps 1–8: servers, cluster, Ibrahim itself, registry, agents, the deploy target."],
            ["Developer, per app", "Step 9 only: pick a repository, press Create, git push. No kubectl, no YAML, no SSH."],
          ]}
        />
        <DocSubheading>Words you will meet</DocSubheading>
        <DefList
          rows={[
            ["Cluster / node", "The servers Kubernetes runs on. The control plane decides where things run; workers run them."],
            ["Pod", "One running copy of your app. Ibrahim writes a Deployment that keeps N pods alive."],
            ["Service", "One stable address in front of all the pods of an app."],
            ["CNI", "The pod network that lets pods on different nodes talk (Flannel)."],
            ["Ingress controller", "The front door on ports 80/443 that routes a domain to a Service (Traefik)."],
            ["Namespace", "A folder for objects — staging and production live in different ones."],
            ["Kubeconfig", "The credential file Ibrahim uses to talk to the cluster. Kept encrypted in its vault."],
          ]}
        />
      </DocSection>

      <DocSection id="zero-single" eyebrow={EYEBROW} title="Shortcut · One server, one command">
        <p>
          No cluster needed: on one Linux server with Docker (or none — it offers to install it), this runs the whole
          platform with Docker Compose — Postgres, Redis, Elasticsearch, object storage, the API, the worker, the web
          app and Caddy in front. Give it a domain and it gets HTTPS certificates by itself.
        </p>
        <RunOn on="single" />
        <CodeBlock
          lang="bash"
          code={`# HTTPS: point example.com, api.example.com and storage.example.com at the server first
curl -fsSL ${COMPOSE_INSTALL_SH} | sudo sh -s -- --domain example.com --email you@example.com

# trial on a private network: plain HTTP on the server's IP (UI :80, API :8080, storage :9000)
curl -fsSL ${COMPOSE_INSTALL_SH} | sudo sh`}
        />
        <ReplaceList
          items={[
            ["example.com", "your domain — api. and storage. go in front of it automatically"],
            ["you@example.com", "your real address, for Let's Encrypt expiry warnings"],
          ]}
        />
        <p className="text-xs text-muted-foreground">
          Domain on Cloudflare? Set those three records to <strong>DNS only</strong> (grey cloud) for the install, so
          Caddy can get its certificates; switch to the orange cloud afterwards with SSL/TLS on <strong>Full (strict)</strong>.
        </p>
        <DefList
          rows={[
            ["Needs", "Ubuntu/Debian or any Linux with Docker, 4 GB RAM (8 GB recommended), ports 80 and 443 open."],
            ["Lives in", "/opt/ibrahim — docker-compose.yml, Caddyfile and .env. Back up .env: VAULT_MASTER_KEY decrypts every stored secret."],
            ["Upgrade", "Run the same command again. Generated passwords and keys are kept."],
            ["First account", "Open /register on the web app, then close sign-up with --signup off."],
            ["Remove", "sh install.sh uninstall (keeps data) · uninstall --purge (deletes it)."],
          ]}
        />
        <Callout kind="tip" title="When to use the cluster path instead">
          One server is one point of failure. For more than one copy of each role, follow steps 1–4 below.
          Everything after step 4 — the agent, deploy targets, your first app — is the same either way.
        </Callout>
      </DocSection>

      <DocSection id="zero-servers" eyebrow={EYEBROW} title="1 · Servers & network">
        <DefList
          rows={[
            ["Smallest that works", "One Ubuntu 22.04/24.04 VM, 4 vCPU · 8 GB RAM · 80 GB disk, running the cluster, Ibrahim and your apps."],
            ["Recommended", "1 control plane (2 vCPU · 4 GB) + 2 workers sized for your apps + 1 build VM with Docker (step 6) + a managed PostgreSQL such as Supabase."],
            ["Every server", "A unique hostname, and all servers reach each other on a private network."],
            ["DNS", "Three hostnames for Ibrahim — app.example.com, api.example.com, ingest.example.com — and later one per app."],
          ]}
        />
        <Table
          head={["Port", "Open on", "Who needs it"]}
          rows={[
            ["6443 TCP", "Control plane", "Workers, your admin IP — and Ibrahim, only if Ibrahim runs outside this cluster"],
            ["2379–2380", "Control plane", "etcd itself only"],
            ["10250 TCP", "Every node", "The control plane (logs, exec)"],
            ["8472 UDP", "Every node", "Other nodes (Flannel tunnel)"],
            ["80, 443 TCP", "Ingress nodes", "The internet — your users, and Let's Encrypt"],
            ["22 TCP", "Every server", "Your admin IP only"],
          ]}
        />
        <Callout kind="warning" title="Keep 6443 closed to the world">
          On a cloud VM these are security-group rules; on a plain server, <Kbd>ufw</Kbd>. The Kubernetes API is full
          control of everything on the cluster.
        </Callout>
      </DocSection>

      <DocSection id="zero-cluster" eyebrow={EYEBROW} title="2 · Build the cluster">
        <p>
          Both paths give you real, certified Kubernetes, and Ibrahim treats them the same — it only needs a
          kubeconfig. <strong>Use k3s</strong> unless you have a reason not to: it ships the pod network, an ingress
          controller (Traefik) and a load balancer for plain VMs, so steps 1–6 of kubeadm become two commands.
        </p>
        <Table
          head={["", "k3s (recommended)", "kubeadm"]}
          rows={[
            ["Install", "One command", "Prepare, two repos, containerd, init"],
            ["Pod network (CNI)", "Flannel included", "You install it"],
            ["Ingress controller", "Traefik included", "You install it (step 3)"],
            ["Load balancer on plain VMs", "ServiceLB included", "Elastic IP or NLB (step 3)"],
            ["Add a worker", "One command with a token", "kubeadm join with a token"],
            ["Best for", "1–20 servers, small teams, edge", "Learning upstream, full control"],
          ]}
        />
        <p>
          <strong>Pick one tab and stay on it.</strong> The two paths are different installs — never run a k3s command on
          a kubeadm cluster or the other way round. Not sure which you have? <Kbd>systemctl is-active k3s</Kbd> prints{" "}
          <Kbd>active</Kbd> on a k3s server; <Kbd>ls /etc/kubernetes/admin.conf</Kbd> exists on a kubeadm control plane.
        </p>
        <ClusterNote kind={cluster} />
        <CodeTabs
          value={cluster}
          onValueChange={onCluster}
          tabs={[
            {
              id: "k3s",
              label: "k3s (recommended)",
              blocks: [
                { title: "1 · Start the cluster", where: <RunOn on="cp" />, lang: "bash", code: K3S_SERVER, replace: [PUBLIC_ADDR] },
                {
                  title: "2 · Add each worker (skip with one server)",
                  where: <RunOn on="worker" />,
                  lang: "bash",
                  code: K3S_WORKER,
                  replace: [
                    ["<SERVER_PRIVATE_IP>", "the control plane's private IP, e.g. 10.0.0.5"],
                    ["<node-token>", "what the last line of step 1 printed"],
                  ],
                },
                { title: "3 · Check", where: <RunOn on="cp" />, lang: "bash", code: K3S_VERIFY },
              ],
              note: (
                <>
                  <Kbd>--tls-san</Kbd> puts the public address in the API certificate, so calls on it pass the TLS check.
                  Pin a version on both sides with <Kbd>INSTALL_K3S_VERSION=v1.3x.y+k3s1</Kbd>, or leave it out to get
                  the current stable. The server&apos;s own kubeconfig is <Kbd>/etc/rancher/k3s/k3s.yaml</Kbd> — it points
                  at <Kbd>127.0.0.1</Kbd> and is full root, so never paste it into Ibrahim; step 8 makes Ibrahim its own.
                  Want ingress-nginx instead of Traefik? Add <Kbd>--disable traefik</Kbd> to the server.
                </>
              ),
            },
            {
              id: "kubeadm",
              label: "kubeadm",
              blocks: [
                { title: "a · Prepare", where: <RunOn on="nodes" />, lang: "bash", code: KUBEADM_PREP },
                {
                  title: "b · Package sources",
                  where: <RunOn on="nodes" />,
                  lang: "bash",
                  code: KUBEADM_REPOS,
                  replace: [["v1.35", "optional — any supported minor, but the SAME on every node"]],
                },
                { title: "c · containerd and the Kubernetes tools", where: <RunOn on="nodes" />, lang: "bash", code: KUBEADM_INSTALL },
                { title: "d · Start the cluster", where: <RunOn on="cp" />, lang: "bash", code: KUBEADM_INIT, replace: [PUBLIC_ADDR] },
                { title: "e · Print the join command (skip with one server)", where: <RunOn on="cp" />, lang: "bash", code: KUBEADM_JOIN_PRINT },
                {
                  title: "f · Join",
                  where: <RunOn on="worker" />,
                  lang: "bash",
                  code: KUBEADM_JOIN,
                  replace: [["the whole line", "paste exactly what e printed — IP, token and hash are filled in"]],
                },
                { title: "g · Check", where: <RunOn on="cp" />, lang: "bash", code: KUBEADM_VERIFY },
              ],
              note: (
                <>
                  A worker must use the same <Kbd>K8S</Kbd> value as the control plane. A worker needs no kubeconfig, no
                  Flannel install (it runs as a DaemonSet and lands on new nodes by itself) and nothing from Ibrahim.
                  Keep the join command private — it lets a server join. Already ran <Kbd>kubeadm init</Kbd> before a fix?{" "}
                  <Kbd>sudo kubeadm reset -f</Kbd>, then init again; it is safe on an empty cluster.
                </>
              ),
            },
          ]}
        />
        <p>
          Done when <Kbd>kubectl get nodes</Kbd> shows every node <strong>Ready</strong> on the same version.
        </p>
      </DocSection>

      <DocSection id="zero-cluster-ready" eyebrow={EYEBROW} title="3 · Front door, HTTPS & namespaces">
        <p>
          Every command here runs once, on the control plane — not on workers. On k3s use <Kbd>sudo kubectl</Kbd> if plain{" "}
          <Kbd>kubectl</Kbd> says permission denied. A managed cluster (EKS, GKE, AKS) follows the kubeadm tab.
        </p>
        <Steps>
          <Step title="An ingress controller on 80 and 443" where={<RunOn on="kubectl" />}>
            <ClusterNote kind={cluster} />
            <CodeTabs
              value={cluster}
              onValueChange={onCluster}
              tabs={[
                {
                  id: "k3s",
                  label: "k3s (recommended)",
                  blocks: [{ title: "Already installed — just check", lang: "bash", code: INGRESS_K3S }],
                },
                {
                  id: "kubeadm",
                  label: "kubeadm",
                  blocks: [{ title: "Install Traefik on every node's ports 80/443", lang: "bash", code: INGRESS_KUBEADM }],
                  note: "kubeadm ships no ingress controller. This runs Traefik as a DaemonSet on each node's own ports, so no cloud load balancer is needed to start. Run it once — the DaemonSet puts it on every node by itself.",
                },
              ]}
            />
            <Callout kind="note" title="Traefik or ingress-nginx?">
              Ibrahim&apos;s weighted canary works on both. ingress-nginx was retired by its maintainers in 2026 and gets
              no new security fixes, so pick Traefik for a new cluster.
            </Callout>
          </Step>
          <Step title="HTTPS with cert-manager" where={<RunOn on="kubectl" />}>
            <p>Same on k3s and kubeadm. Install it, then make ONE issuer — pick the tab that matches your DNS:</p>
            <CodeBlock lang="bash" code={CERT_MANAGER} />
            <CodeTabs
              tabs={[
                {
                  id: "http01",
                  label: "Plain DNS · Cloudflare grey cloud",
                  blocks: [
                    {
                      title: "Issuer — Let's Encrypt checks port 80 (HTTP-01)",
                      lang: "bash",
                      code: ISSUER_HTTP01,
                      replace: [["<YOUR_EMAIL>", "your real address — Let's Encrypt sends expiry warnings there"]],
                    },
                    { title: "Check", lang: "bash", code: ISSUER_CHECK },
                  ],
                  note: "Use this when DNS points straight at your node: no Cloudflare, or Cloudflare with the record set to DNS only (grey cloud).",
                },
                {
                  id: "dns01",
                  label: "Cloudflare orange cloud (proxied)",
                  blocks: [
                    {
                      title: "Issuer — Let's Encrypt checks a DNS record (DNS-01)",
                      lang: "bash",
                      code: ISSUER_DNS01,
                      replace: [
                        [
                          "<CLOUDFLARE_API_TOKEN>",
                          "Cloudflare → My Profile → API Tokens → Create Token, with Zone · DNS · Edit and Zone · Zone · Read on your domain",
                        ],
                        ["<YOUR_EMAIL>", "your real address — Let's Encrypt sends expiry warnings there"],
                      ],
                    },
                    { title: "Check", lang: "bash", code: ISSUER_CHECK },
                  ],
                  note: (
                    <>
                      Behind the orange cloud Cloudflare answers port 80, not your node, so HTTP-01 is unreliable and
                      renewals fail months later. DNS-01 works with either cloud setting and allows wildcards. Then in{" "}
                      <strong>Cloudflare → SSL/TLS → Overview</strong> set <strong>Full (strict)</strong> — Flexible
                      causes a redirect loop.
                    </>
                  ),
                },
              ]}
            />
            <p>
              Remember the issuer name, <Kbd>letsencrypt</Kbd> — the installer asks for it in step 4, and the deploy
              target in step 8.
            </p>
          </Step>
          <Step title="Namespaces for your apps" where={<RunOn on="kubectl" />}>
            <CodeBlock lang="bash" code={`kubectl create namespace staging\nkubectl create namespace production`} />
            <p>
              Ibrahim creates a namespace for a new environment when it deploys one, but the deploy target&apos;s{" "}
              <strong>Test</strong> needs the target&apos;s namespace to exist.
            </p>
          </Step>
          <Step title="Let the internet reach the nodes" where={<RunOn on="dns" />}>
            <Table
              head={["Option", "How", "Use when"]}
              rows={[
                ["1 · One public IP", "Attach an Elastic IP (or the VM's public IP) to a node; DNS A records point at it", "Start here. That node down means the site is down. On k3s, ServiceLB already listens on every node."],
                ["2 · Network load balancer", "A target group of the nodes on 80 and 443, with health checks", "You need two or more entry nodes"],
                ["3 · Cloud LB controller", "Install your cloud's controller; a LoadBalancer Service creates the LB", "Many services, full automation"],
              ]}
            />
            <p>
              Now point DNS for <Kbd>app.example.com</Kbd>, <Kbd>api.example.com</Kbd> and <Kbd>ingest.example.com</Kbd>{" "}
              at that address. MetalLB in L2 mode does not work inside an AWS VPC — use option 1 or 2 there.
            </p>
          </Step>
        </Steps>
      </DocSection>

      <DocSection id="zero-install" eyebrow={EYEBROW} title="4 · Install Ibrahim on the cluster">
        <p>
          One command installs the whole platform — API, workers, ingest, web app and, if you want them, the data
          stores. Run it where <Kbd>kubectl</Kbd> and <Kbd>helm</Kbd> point at the cluster (the control plane is fine).
          On a bare Linux server with no cluster yet, run it as root and it offers to install a single-node k3s first.
        </p>
        <RunOn on="kubectl" />
        <CodeBlock lang="bash" code={`curl -fsSL ${IBRAHIMCTL_INSTALL_SH} | sh -s -- plane install`} />
        <p>It downloads <Kbd>ibrahimctl</Kbd>, checks its checksum and asks eight questions:</p>
        <DefList
          rows={[
            ["Size", "small (one copy of each role) or ha (two copies, autoscaled, needs 2+ nodes)."],
            ["Web addresses", "app.example.com, api.example.com, ingest.example.com; the ingress class (traefik); HTTPS with the issuer from step 3 (letsencrypt)."],
            ["Database", "In the cluster, or your own PostgreSQL — a Supabase connection string works. Your own needs the vector and pg_trgm extensions."],
            ["Redis", "In the cluster, or your own."],
            ["Object storage", "SeaweedFS in the cluster, or your own S3 / R2 / MinIO / Wasabi bucket."],
            ["Telemetry store", "Elasticsearch or ClickHouse, in the cluster or your own."],
            ["Features", "Which modules to switch on. All by default."],
            ["Sign-up", "Leave the register page open for the first account."],
          ]}
        />
        <p>
          It shows the plan, waits for your yes, then: namespace and Secrets → in-cluster data stores → a database check
          → the platform, with migrations → waits for the API and the web app. When it finishes it prints the address.
        </p>
        <Callout kind="warning" title="Data stores in the cluster are a quick start">
          Each one is a single copy on a single disk with no backups. For data you cannot lose, answer “my own” for the
          database and object storage and let a managed service keep the copies.
        </Callout>
        <Callout kind="tip" title="Repeatable install">
          Put the answers in a file and run <Kbd>ibrahimctl plane install --answers answers.yaml --yes</Kbd> —{" "}
          <Kbd>--dry-run</Kbd> writes the plan and changes nothing. Running <Kbd>plane install</Kbd> again upgrades in
          place, with your previous answers as defaults. See <J to="self-host">Self-host on Kubernetes</J> for the file
          format.
        </Callout>
        <div className="flex flex-wrap items-center gap-3">
          <p>Check it is up:</p>
          <RunOn on="kubectl" />
        </div>
        <CodeBlock
          lang="bash"
          code={`kubectl -n ibrahim get pods                 # all Running
curl -s https://api.example.com/healthz     # {"ok":true}`}
        />
        <p className="text-xs text-muted-foreground">
          Replace <Kbd>api.example.com</Kbd> with your API hostname — here and in every later step.
        </p>
      </DocSection>

      <DocSection id="zero-first-login" eyebrow={EYEBROW} title="5 · First account & lock-down">
        <Steps>
          <Step title="Create the owner account" where={<RunOn on="browser" />}>
            <p>
              Open <Kbd>https://app.example.com/register</Kbd> and create an account and a workspace. The first person in
              a workspace is its owner.
            </p>
          </Step>
          <Step title="Back up the encryption key — now" where={<RunOn on="kubectl" />}>
            <p>It encrypts every stored credential, including the kubeconfig you paste in step 8.</p>
            <CodeBlock lang="bash" code={`kubectl -n ibrahim get secret ibrahim-env -o jsonpath='{.data.VAULT_MASTER_KEY}' | base64 -d`} />
            <p>Store it in a password manager. Losing it means re-entering every credential; leaking it exposes them.</p>
          </Step>
          <Step title="Invite your team, then close sign-up" where={<RunOn on={["browser", "kubectl"]} />}>
            <p>
              <strong>Settings → Members</strong> adds people by email with a role (Owner · Admin · Editor · Viewer). Then
              run <Kbd>ibrahimctl plane install</Kbd> again and answer “no” to sign-up.
            </p>
          </Step>
        </Steps>
        <Callout kind="note" title="Sign-in needs HTTPS and one domain">
          Browser sign-in does not work over plain HTTP, and the web app and API must share a parent domain
          (<Kbd>app.example.com</Kbd> + <Kbd>api.example.com</Kbd>).
        </Callout>
      </DocSection>

      <DocSection id="zero-builds" eyebrow={EYEBROW} title="6 · Registry & build host">
        <p>
          Two things the installer does not set up, and the first deploy needs both: a <strong>registry</strong> where
          builds push images and your nodes pull them, and a <strong>Docker daemon</strong> where pipeline build jobs
          run.
        </p>
        <Steps>
          <Step title="Name the registry" where={<RunOn on="browser" />}>
            <p>
              <strong>Settings → Container registry</strong>: server (for example <Kbd>ghcr.io</Kbd>), an image path
              prefix and a credential with push and pull, then <strong>Test</strong>. Ibrahim writes the pull secret{" "}
              <Kbd>ibrahim-registry</Kbd> into each app namespace itself — you never create one by hand.
            </p>
          </Step>
          <Step title="A build VM with Docker" where={<RunOn on="docker" />}>
            <p>
              A separate small VM on the same private network (2 vCPU · 4 GB · 60 GB disk is plenty to start). It is NOT
              a cluster node — do not run k3s or kubeadm on it.
            </p>
            <CodeBlock
              lang="bash"
              code={`curl -fsSL https://get.docker.com | sudo sh

# listen on the PRIVATE address only, beside the local socket
sudo mkdir -p /etc/systemd/system/docker.service.d
printf '[Service]\\nExecStart=\\nExecStart=/usr/bin/dockerd -H fd:// -H tcp://10.0.0.20:2375\\n' \\
  | sudo tee /etc/systemd/system/docker.service.d/listen.conf
sudo systemctl daemon-reload && sudo systemctl restart docker`}
            />
            <ReplaceList items={[["10.0.0.20", "this build VM's PRIVATE IP (ip -4 addr) — never a public one"]]} />
            <Callout kind="warning" title="Port 2375 is root on the build VM">
              Anyone who reaches it can run any container. Allow it in the firewall or security group from the
              cluster&apos;s nodes only — never from the internet. For TLS on 2376, also set <Kbd>DOCKER_TLS_VERIFY=1</Kbd>{" "}
              and mount the client certificates at <Kbd>DOCKER_CERT_PATH</Kbd>.
            </Callout>
          </Step>
          <Step title="Point Ibrahim's workers at it" where={<RunOn on="kubectl" />}>
            <CodeBlock
              lang="bash"
              code={`kubectl -n ibrahim patch secret ibrahim-env --type merge \\
  -p '{"stringData":{"DOCKER_HOST":"tcp://10.0.0.20:2375"}}'
kubectl -n ibrahim rollout restart deploy`}
            />
            <ReplaceList items={[["10.0.0.20", "the build VM's private IP, same as above"]]} />
            <p>
              After a later <Kbd>plane install</Kbd> upgrade, check the key is still in <Kbd>ibrahim-env</Kbd>. One
              server only? Run Docker on that same server and use its private IP — pods can reach their node.
            </p>
          </Step>
        </Steps>
        <p>
          Prefer to skip containers entirely? An app with the <strong>Script</strong> or <strong>Static</strong> runtime
          on a Fleet Agent or SSH target needs no registry — but a Kubernetes target always runs containers.
        </p>
      </DocSection>

      <DocSection id="zero-agent" eyebrow={EYEBROW} title="7 · Install the agent — one command">
        <p>
          The agent, <Kbd>ibrahim-agent</Kbd>, is one Go binary. It reports host metrics, containers and processes,
          collects logs, receives OpenTelemetry from apps on the same host, and runs only the commands you allow. There
          is nothing to download by hand: the plane serves a signed binary for your OS and CPU.
        </p>
        <Steps>
          <Step title="Get a join token" where={<RunOn on="browser" />}>
            <p>
              <strong>Servers → Connect</strong>, pick what you are connecting and the OS. The wizard prints the
              exact command with your token filled in. <Kbd>ibrjoin_…</Kbd> enrolls one host;{" "}
              <Kbd>ibrfleet_…</Kbd> enrolls many — always use a fleet token for Kubernetes.
            </p>
          </Step>
          <Step title="Every Linux or macOS server outside the cluster — curl" where={<RunOn on="outside" />}>
            <p>The build VM, a database server, any plain VM you want to watch or deploy onto:</p>
            <CodeBlock
              lang="bash"
              code={`curl -fsSL https://api.example.com/api/v1/agent/install.sh | sudo sh -s -- \\
  --url https://api.example.com/api/v1 \\
  --join-token ibrfleet_… \\
  --environment production`}
            />
            <ReplaceList
              items={[
                ["api.example.com", "your API hostname (twice)"],
                ["ibrfleet_…", "the token from the Connect wizard"],
                ["production", "optional — the environment this host belongs to"],
              ]}
            />
            <p>
              The script detects the OS (linux · darwin) and CPU (amd64 · arm64), asks the plane for the latest signed
              release, downloads it, checks the sha256, installs <Kbd>/usr/local/bin/ibrahim-agent</Kbd>, enrolls and
              registers a systemd (Linux) or launchd (macOS) service. Running it again is safe — the host keeps its
              identity and the binary is replaced.
            </p>
            <Table
              head={["Flag", "What it does"]}
              rows={[
                [<Kbd key="1">--allow-script</Kbd>, "Lets the host run approved scripts — needed to deploy onto it as a Fleet Agent target."],
                [<Kbd key="2">--allow-terminal</Kbd>, "Browser terminal and file transfer from the node drawer."],
                [<Kbd key="3">--allow-web</Kbd>, "Web hosting: nginx / Apache / Caddy / Traefik, PHP, sites and certificates."],
                [<Kbd key="4">--allow-harden</Kbd>, "Host hardening: firewall, fail2ban, automatic updates, SSH settings."],
                [<Kbd key="5">--allow-backup</Kbd>, "Database and file backups to your own S3 bucket."],
                [<Kbd key="6">--version v</Kbd>, "Install that release instead of the latest."],
                [<Kbd key="7">--reenroll</Kbd>, "After Rotate credential on the plane: forget this host's identity and enroll again."],
                [<Kbd key="8">--uninstall</Kbd>, "Stop and remove the service and the binary (keeps /etc/ibrahim)."],
              ]}
            />
            <p>
              Windows (PowerShell as Administrator):{" "}
              <Kbd>{"& ([scriptblock]::Create((irm https://api.example.com/api/v1/agent/install.ps1))) -Url https://api.example.com/api/v1 -JoinToken ibrfleet_…"}</Kbd>
            </p>
          </Step>
          <Step title="The Kubernetes cluster — one DaemonSet" where={<RunOn on="kubectl" />}>
            <p>Once, on the control plane — it reaches every node by itself, k3s and kubeadm alike:</p>
            <CodeBlock
              lang="bash"
              code={`curl -fsSL ${IBRAHIMCTL_INSTALL_SH} | sh -s -- kube join \\
  --url https://api.example.com/api/v1 \\
  --join-token ibrfleet_… \\
  --cluster-name prod-cluster      # same name the cluster has in Ibrahim`}
            />
            <ReplaceList
              items={[
                ["api.example.com", "your API hostname"],
                ["ibrfleet_…", "a fleet token — never an ibrjoin_ one"],
                ["prod-cluster", "the cluster's name in Ibrahim (step 8)"],
              ]}
            />
            <p>
              It installs the agent chart with one pod per node, collecting node metrics and every pod&apos;s logs with
              their labels. Add <Kbd>--journald</Kbd> for the nodes&apos; systemd journal and <Kbd>--otlp</Kbd> to accept
              OpenTelemetry from pods on each node. Do not also run the host install.sh on the cluster&apos;s nodes.
            </p>
          </Step>
          <Step title="Confirm" where={<RunOn on="browser" />}>
            <p>
              Within a minute every server shows <strong>online</strong> under <strong>Servers</strong>, and logs
              start arriving in <strong>Logs</strong>. Upgrades later come from <strong>Servers → Updates</strong>,
              staged and rolled back automatically on failure.
            </p>
          </Step>
        </Steps>
      </DocSection>

      <DocSection id="zero-connect" eyebrow={EYEBROW} title="8 · Connect the cluster as a deploy target">
        <p>
          A deploy target answers <strong>where</strong> apps run. Ibrahim needs its own credential for the cluster — a
          service account with a token that does not expire, wrapped in a kubeconfig.
        </p>
        <Callout kind="tip" title="Shortcut">
          <strong>Settings → Deploy targets → New target → Kubernetes → Generate setup script</strong> gives you a script
          that does this block for you and prints the kubeconfig.
        </Callout>
        <Steps>
          <Step title="Make Ibrahim's account and kubeconfig" where={<RunOn on="cp" />}>
            <CodeBlock lang="bash" code={SA_AND_KUBECONFIG} />
            <ReplaceList
              items={[
                [
                  "SERVER=…",
                  <>
                    keep <Kbd>https://kubernetes.default.svc</Kbd> when Ibrahim runs in this cluster (step 4); otherwise{" "}
                    <Kbd>{"https://<PUBLIC_IP_OR_DNS>:6443"}</Kbd>
                  </>,
                ],
              ]}
            />
            <p>
              Ibrahim installed in this same cluster talks to it on <Kbd>https://kubernetes.default.svc</Kbd>, so 6443 never
              has to leave the private network. Test an outside address first with{" "}
              <Kbd>kubectl --kubeconfig ibrahim-kubeconfig.yaml get nodes</Kbd>.
            </p>
          </Step>
          <Step title="Add the target" where={<RunOn on="browser" />}>
            <p>
              <strong>Settings → Deploy targets → New target</strong>: type <strong>Kubernetes</strong>, paste the
              kubeconfig, namespace <Kbd>production</Kbd>, ingress class <Kbd>traefik</Kbd>, HTTPS with the{" "}
              <Kbd>letsencrypt</Kbd> issuer. Press <strong>Test</strong> — it reads the version and namespace and detects
              the ingress — then <strong>Make default</strong>, so new apps land here without asking.
            </p>
          </Step>
          <Step title="Check the cluster's setup list" where={<RunOn on="browser" />}>
            <p>
              <strong>Kubernetes → the cluster → Summary → Setup</strong> lists namespace, ingress controller, HTTPS and
              pull secret, each with a <strong>Fix</strong> that previews before it changes anything. Everything green
              here means the first deploy will get an address and a certificate.
            </p>
          </Step>
        </Steps>
        <Callout kind="warning" title="This file is full admin over the cluster">
          Paste it into Ibrahim (it is stored encrypted), then delete it from disk. Never commit it.
        </Callout>
      </DocSection>

      <DocSection id="zero-first-app" eyebrow={EYEBROW} title="9 · Deploy your first app">
        <p>From here on a developer only uses Ibrahim and git.</p>
        <Steps>
          <Step title="Connect git" where={<RunOn on="browser" />}>
            <p>
              <strong>Settings → Integrations → Git</strong>: <strong>Connect with GitHub</strong> (or GitLab, Bitbucket),
              or paste a token that can read the repository and write webhooks.
            </p>
          </Step>
          <Step title="Create the application" where={<RunOn on="browser" />}>
            <p>
              <strong>My Apps → New application</strong>, pick the repository. Ibrahim detects the framework, build and
              start commands and the port, then shows a page of sentences — “A Next.js app on port 3000 · runs as a
              container · deploys to prod-cluster, namespace production · builds on every push to main” — each with its
              own <strong>Change</strong>. Press <strong>Create and deploy</strong>; that deploy&apos;s own page opens.
            </p>
          </Step>
          <Step title="Push" where={<RunOn on="laptop" />}>
            <p>
              <Kbd>git push</Kbd> to main: the pipeline builds the image on the build host, tests and scans it, pushes it,
              records a release and rolls it onto the cluster. Watch it live on the app&apos;s <strong>Deployments</strong>{" "}
              page.
            </p>
            <Table
              head={["When", "Ibrahim writes into the cluster"]}
              rows={[
                ["App is provisioned", "The pull secret ibrahim-registry in the namespace"],
                ["First deploy", "A Deployment (readiness probe) and a ClusterIP Service"],
                ["Every later deploy", "Only the image on the Deployment changes"],
                ["A domain is added", "An Ingress, plus a certificate from cert-manager"],
                ["Autoscale switched on", "A HorizontalPodAutoscaler"],
                ["A new environment", "Its own namespace (or a suffixed copy beside production)"],
              ]}
            />
          </Step>
          <Step title="Put it on a domain" where={<RunOn on="browser" />}>
            <p>
              <strong>The app → Domains</strong>: add <Kbd>shop.example.com</Kbd>, point its DNS at the ingress address
              from step 3, and the certificate follows.
            </p>
          </Step>
        </Steps>
        <DocSubheading>Day two</DocSubheading>
        <Table
          head={["I want to", "Go to"]}
          rows={[
            ["Read the logs", "The app → Logs → Runtime"],
            ["Run more copies", "The app → Settings → Scaling & storage"],
            ["Undo a bad release", "The app → Deployments → Roll back"],
            ["Promote staging to production", "The app → Deployments → Promote (same image, no rebuild)"],
            ["Set env vars and secrets", "The app → Settings → Environments"],
            ["Look inside the cluster", "Kubernetes → the cluster (admins)"],
          ]}
        />
      </DocSection>

      <DocSection id="zero-outside-db" eyebrow={EYEBROW} title="10 · A database outside the cluster">
        <p>
          Pods can reach any server their node can reach. A PostgreSQL on its own VM (no Docker, no Kubernetes) works as
          long as the network allows it:
        </p>
        <DefList
          rows={[
            ["Network", "Same VPC or peered. Use the private IP; never open the database to the internet."],
            ["Firewall", "Allow 5432 from the WORKERS' security group. The database sees the node's IP, not the pod's — Flannel rewrites it on the way out."],
            ["The database", "Listen on the private IP and allow the node subnet in pg_hba.conf (MySQL: bind-address)."],
          ]}
        />
        <RunOn on="kubectl" />
        <CodeBlock
          lang="bash"
          code={`# 1 · test from a throwaway pod
kubectl run pgtest -n production --rm -it --image=postgres:16 -- \\
  psql "postgresql://app@10.0.2.15:5432/orders"

# 2 · optional — the name "orders-db" instead of an IP (a Service with no pods)
kubectl apply -n production -f - <<EOF
{"apiVersion": "v1", "kind": "Service", "metadata": {"name": "orders-db"},
 "spec": {"ports": [{"port": 5432}]}}
EOF
kubectl apply -n production -f - <<EOF
{"apiVersion": "discovery.k8s.io/v1", "kind": "EndpointSlice", "addressType": "IPv4",
 "metadata": {"name": "orders-db-1", "labels": {"kubernetes.io/service-name": "orders-db"}},
 "ports": [{"port": 5432}], "endpoints": [{"addresses": ["10.0.2.15"]}]}
EOF`}
        />
        <p>
          3 · In Ibrahim, <strong>the app → Settings → Environments</strong>: add the secret{" "}
          <Kbd>DATABASE_URL=postgresql://app:PASSWORD@orders-db:5432/orders</Kbd>. If the database moves, only the
          EndpointSlice changes. Step 2 can also be pasted into <strong>Kubernetes → Apply manifest</strong>, which shows
          a dry-run diff first. Install the agent on the database VM too (step 7) to see its metrics and logs.
        </p>
      </DocSection>

      <DocSection id="zero-checklist" eyebrow={EYEBROW} title="Checklist & common errors">
        <DefList
          rows={[
            [
              "Admin, once",
              <ul key="a" className="list-disc space-y-0.5 pl-4">
                <li>All nodes Ready, same Kubernetes version</li>
                <li>Ingress answers on 80/443, DNS points at it, ClusterIssuer ready</li>
                <li>Ibrahim pods Running, /register worked, vault key backed up, sign-up closed</li>
                <li>Registry tested, DOCKER_HOST set on the workers</li>
                <li>Every server online in Servers</li>
                <li>Deploy target Test passes and it is the default</li>
              </ul>,
            ],
            [
              "Developer, per app",
              <ul key="d" className="list-disc space-y-0.5 pl-4">
                <li>A git connection exists</li>
                <li>App created, first push built and deployed</li>
                <li>Domain added and serving HTTPS</li>
                <li>Scaling set for real traffic</li>
              </ul>,
            ],
          ]}
        />
        <Table
          head={["You see", "Because", "Fix"]}
          rows={[
            ["Unable to locate package kubeadm / containerd.io", "Repos missing — containerd.io is in Docker's repo", "Step 2, kubeadm b"],
            ["unknown service runtime.v1.RuntimeService", "containerd's CRI plugin is off in the packaged config", "Step 2, kubeadm c"],
            ["bridge-nf-call-iptables does not exist · ip_forward not 1", "Kernel module / forwarding not set", "Step 2, kubeadm a"],
            ["Control-plane pods restart every few minutes", "SystemdCgroup is false", "Step 2 c, then kubeadm reset and init"],
            ["Node stays NotReady", "No pod network yet", "Install Flannel (kubeadm d)"],
            ["x509: certificate is valid for …", "Public address missing from the API certificate", "--tls-san / --apiserver-cert-extra-sans"],
            ["Login succeeds, then back to /login", "HTTP, or app and API on different domains", "Step 5 note"],
            ["Deploy target Test fails", "6443 blocked for Ibrahim, address missing from the cert, or namespace missing", "Steps 1, 2, 3"],
            ["First deploy: target_required", "No default deploy target", "Step 8 → Make default"],
            ["Build fails: cannot connect to the Docker daemon", "DOCKER_HOST unset or port blocked from the nodes", "Step 6"],
            ["Pods ImagePullBackOff", "Registry not set, or nodes cannot reach it", "Step 6 → Settings → Container registry → Test"],
            ["Domain has no address or certificate", "Ingress, issuer or DNS not ready", "Kubernetes → cluster → Summary → Setup"],
            ["Agent pods crash-loop with 401", "A one-host ibrjoin_ token was used", "Use an ibrfleet_ token, run kube join again"],
            ["Cluster logs missing on the cluster page", "--cluster-name differs from the cluster's name in Ibrahim", "Run kube join again with the matching name"],
            ["install.sh: run as root", "Piped into sh without sudo", "curl … | sudo sh -s -- …"],
          ]}
        />
      </DocSection>
    </>
  );
}

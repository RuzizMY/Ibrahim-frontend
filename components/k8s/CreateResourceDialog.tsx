"use client";

// Resource creation wizards (KUBERNETES.md §5).
//
// A form that writes a manifest and stops there. Nothing in this dialog talks to
// the cluster: "Preview changes" hands the YAML to the parent, whose preview step
// runs the server dry-run, shows the diff and applies. So the rules live in
// lib/k8s-manifests.ts, and the YAML shown under "Manifest" is byte-for-byte
// what the preview receives.

import { useId, useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  FolderTree,
  Globe,
  KeyRound,
  Layers,
  Network,
  Plus,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CREATABLE_KINDS,
  defaultValues,
  ingressRuleRow,
  kvRow,
  manifestNamespace,
  secretRequiredKeys,
  servicePortRow,
  toManifest,
  validate,
  warnings,
  type ConfigMapValues,
  type CreatableKind,
  type DeploymentValues,
  type HpaValues,
  type IngressRuleRow,
  type IngressValues,
  type KeyValueRow,
  type NamespaceValues,
  type PdbValues,
  type ResourceDraft,
  type SecretType,
  type SecretValues,
  type ServicePortRow,
  type ServiceValues,
} from "@/lib/k8s-manifests";
import { cn } from "@/lib/utils";

import { Notice } from "./shared";

interface Props {
  open: boolean;
  onClose: () => void;
  /** namespaces known on the cluster, for the namespace picker */
  namespaces: string[];
  /** called with the generated YAML; the parent opens the preview/apply dialog */
  onPreview: (manifest: string, defaultNamespace: string | undefined) => void;
  /** preselect a kind (skips the kind picker) */
  initialKind?: CreatableKind;
}

const KIND_ICON: Record<CreatableKind, ReactNode> = {
  namespace: <FolderTree />,
  deployment: <Layers />,
  service: <Network />,
  ingress: <Globe />,
  configmap: <FileText />,
  secret: <KeyRound />,
  hpa: <TrendingUp />,
  pdb: <ShieldCheck />,
};

const labelCls = "text-[11px] font-normal text-fg-subtle";

type ErrFn = (field: string) => string | undefined;

export function CreateResourceDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      {/* mounted per opening, so every open starts from a clean form */}
      {props.open && <CreateResourceBody {...props} />}
    </Dialog>
  );
}

function draftFor(kind: CreatableKind, namespace: string): ResourceDraft {
  return { kind, values: defaultValues(kind, namespace) } as ResourceDraft;
}

function CreateResourceBody({ onClose, namespaces, onPreview, initialKind }: Props) {
  const defaultNs = namespaces.includes("default") ? "default" : (namespaces[0] ?? "default");
  const [draft, setDraft] = useState<ResourceDraft | null>(() =>
    initialKind ? draftFor(initialKind, defaultNs) : null,
  );
  const [attempted, setAttempted] = useState(false);
  const [showManifest, setShowManifest] = useState(false);

  const errors = useMemo(() => (draft ? validate(draft.kind, draft.values) : {}), [draft]);
  const warns = useMemo(() => (draft ? warnings(draft.kind, draft.values) : []), [draft]);
  const manifest = useMemo(() => (draft ? toManifest(draft.kind, draft.values) : ""), [draft]);
  const err: ErrFn = (field) => (attempted ? errors[field] : undefined);
  const errorCount = Object.keys(errors).length;

  const pick = (kind: CreatableKind) => {
    setDraft(draftFor(kind, defaultNs));
    setAttempted(false);
  };

  const back = () => {
    setDraft(null);
    setAttempted(false);
  };

  const submit = () => {
    if (!draft) return;
    setAttempted(true);
    if (errorCount > 0) return;
    onPreview(manifest, manifestNamespace(draft.kind, draft.values));
  };

  const meta = draft ? CREATABLE_KINDS.find((k) => k.kind === draft.kind) : undefined;

  return (
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{meta ? `New ${meta.label.toLowerCase()}` : "Create a resource"}</DialogTitle>
        <DialogDescription>
          {meta
            ? meta.description
            : "Fill in a form to generate a manifest. Nothing is applied until you review the server dry-run."}
        </DialogDescription>
      </DialogHeader>

      <div className="-mx-1 max-h-[70vh] space-y-4 overflow-y-auto px-1">
        {!draft ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {CREATABLE_KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                onClick={() => pick(k.kind)}
                className="flex items-start gap-3 rounded-lg border border-border bg-elev-2 px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-elev-3 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{KIND_ICON[k.kind]}</span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-foreground">{k.label}</span>
                  <span className="block text-xs text-muted-foreground">{k.description}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <KindForm draft={draft} setDraft={setDraft} namespaces={namespaces} err={err} />

            {attempted && errorCount > 0 && (
              <Notice tone="error">
                {errorCount === 1 ? "One field needs attention" : `${errorCount} fields need attention`} before the
                manifest can be previewed.
              </Notice>
            )}

            {warns.length > 0 && (
              <Notice tone="warn">
                <ul className="space-y-1">
                  {warns.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Notice>
            )}

            <div className="rounded-lg border border-border">
              <button
                type="button"
                onClick={() => setShowManifest((s) => !s)}
                className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
              >
                <ChevronRight className={cn("size-3.5 transition-transform", showManifest && "rotate-90")} />
                Manifest
                <span className="ml-auto text-fg-subtle">generated from the form</span>
              </button>
              {showManifest && (
                <pre className="max-h-72 overflow-auto border-t border-border bg-elev-2 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                  {manifest}
                </pre>
              )}
            </div>
          </>
        )}
      </div>

      <DialogFooter>
        {draft && !initialKind && (
          <Button variant="ghost" onClick={back} className="sm:mr-auto">
            <ArrowLeft className="mr-1 size-3.5" />
            Back
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {draft && <Button onClick={submit}>Preview changes</Button>}
      </DialogFooter>
    </DialogContent>
  );
}

// ── Per-kind forms ─────────────────────────────────────────────────────────

function KindForm({
  draft,
  setDraft,
  namespaces,
  err,
}: {
  draft: ResourceDraft;
  setDraft: (d: ResourceDraft) => void;
  namespaces: string[];
  err: ErrFn;
}) {
  switch (draft.kind) {
    case "namespace":
      return (
        <NamespaceForm
          values={draft.values}
          set={(p) => setDraft({ kind: "namespace", values: { ...draft.values, ...p } })}
          err={err}
        />
      );
    case "deployment":
      return (
        <DeploymentForm
          values={draft.values}
          set={(p) => setDraft({ kind: "deployment", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "service":
      return (
        <ServiceForm
          values={draft.values}
          set={(p) => setDraft({ kind: "service", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "ingress":
      return (
        <IngressForm
          values={draft.values}
          set={(p) => setDraft({ kind: "ingress", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "configmap":
      return (
        <ConfigMapForm
          values={draft.values}
          set={(p) => setDraft({ kind: "configmap", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "secret":
      return (
        <SecretForm
          values={draft.values}
          set={(p) => setDraft({ kind: "secret", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "hpa":
      return (
        <HpaForm
          values={draft.values}
          set={(p) => setDraft({ kind: "hpa", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
    case "pdb":
      return (
        <PdbForm
          values={draft.values}
          set={(p) => setDraft({ kind: "pdb", values: { ...draft.values, ...p } })}
          namespaces={namespaces}
          err={err}
        />
      );
  }
}

interface FormProps<V> {
  values: V;
  set: (patch: Partial<V>) => void;
  err: ErrFn;
}

function NameAndNamespace({
  name,
  namespace,
  onName,
  onNamespace,
  namespaces,
  err,
  placeholder,
}: {
  name: string;
  namespace: string;
  onName: (v: string) => void;
  onNamespace: (v: string) => void;
  namespaces: string[];
  err: ErrFn;
  placeholder: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" error={err("name")}>
        <Input value={name} onChange={(e) => onName(e.target.value)} placeholder={placeholder} aria-invalid={!!err("name")} />
      </Field>
      <NamespaceField value={namespace} onChange={onNamespace} namespaces={namespaces} error={err("namespace")} />
    </div>
  );
}

function NamespaceForm({ values, set, err }: FormProps<NamespaceValues>) {
  return (
    <div className="space-y-4">
      <Field label="Name" error={err("name")}>
        <Input
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder="team-payments"
          aria-invalid={!!err("name")}
        />
      </Field>
      <RowsSection label="Labels" error={err("labels")}>
        <KeyValueRows
          rows={values.labels}
          onChange={(labels) => set({ labels })}
          field="labels"
          err={err}
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add label"
        />
      </RowsSection>
    </div>
  );
}

function DeploymentForm({ values, set, namespaces, err }: FormProps<DeploymentValues> & { namespaces: string[] }) {
  // the `app` label follows the name until somebody edits it by hand
  const onName = (name: string) => {
    const labels = values.labels.map((r) =>
      r.key === "app" && (r.value === "" || r.value === values.name) ? { ...r, value: name } : r,
    );
    set({ name, labels });
  };

  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={onName}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web"
      />

      <div className="grid gap-3 sm:grid-cols-[1fr_96px_120px]">
        <Field label="Image" error={err("image")}>
          <Input
            value={values.image}
            onChange={(e) => set({ image: e.target.value })}
            placeholder="ghcr.io/acme/web:1.4.2"
            aria-invalid={!!err("image")}
          />
        </Field>
        <Field label="Replicas" error={err("replicas")}>
          <Input
            type="number"
            min={0}
            value={values.replicas}
            onChange={(e) => set({ replicas: e.target.value })}
            className="tabular-nums"
            aria-invalid={!!err("replicas")}
          />
        </Field>
        <Field label="Container port" error={err("containerPort")}>
          <Input
            type="number"
            min={1}
            max={65535}
            value={values.containerPort}
            onChange={(e) => set({ containerPort: e.target.value })}
            placeholder="optional"
            className="tabular-nums"
            aria-invalid={!!err("containerPort")}
          />
        </Field>
      </div>

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Resources</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="CPU request" error={err("cpuRequest")}>
            <Input value={values.cpuRequest} onChange={(e) => set({ cpuRequest: e.target.value })} placeholder="100m" />
          </Field>
          <Field label="CPU limit" error={err("cpuLimit")}>
            <Input value={values.cpuLimit} onChange={(e) => set({ cpuLimit: e.target.value })} placeholder="500m" />
          </Field>
          <Field label="Memory request" error={err("memoryRequest")}>
            <Input
              value={values.memoryRequest}
              onChange={(e) => set({ memoryRequest: e.target.value })}
              placeholder="128Mi"
            />
          </Field>
          <Field label="Memory limit" error={err("memoryLimit")}>
            <Input
              value={values.memoryLimit}
              onChange={(e) => set({ memoryLimit: e.target.value })}
              placeholder="512Mi"
            />
          </Field>
        </div>
      </div>

      <RowsSection label="Environment variables">
        <KeyValueRows
          rows={values.env}
          onChange={(env) => set({ env })}
          field="env"
          err={err}
          keyPlaceholder="NAME"
          valuePlaceholder="value"
          addLabel="Add variable"
        />
      </RowsSection>

      <RowsSection
        label="Labels"
        hint="Also the pod selector — pods carrying all of these belong to this Deployment."
        error={err("labels")}
      >
        <KeyValueRows
          rows={values.labels}
          onChange={(labels) => set({ labels })}
          field="labels"
          err={err}
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add label"
        />
      </RowsSection>

      <div className="space-y-3 rounded-lg border border-border bg-elev-2 px-3 py-2.5">
        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={values.alsoService}
            onChange={(e) => set({ alsoService: e.target.checked })}
            className="mt-0.5 accent-primary"
          />
          <span className="text-muted-foreground">
            Also create a Service — a ClusterIP Service with the same name, forwarding to the container port.
          </span>
        </label>
        {values.alsoService && (
          <Field label="Service port" error={err("servicePort")} className="w-32">
            <Input
              type="number"
              min={1}
              max={65535}
              value={values.servicePort}
              onChange={(e) => set({ servicePort: e.target.value })}
              className="tabular-nums"
              aria-invalid={!!err("servicePort")}
            />
          </Field>
        )}
      </div>
    </div>
  );
}

const SERVICE_TYPES: ServiceValues["type"][] = ["ClusterIP", "NodePort", "LoadBalancer", "Headless"];

function ServiceForm({ values, set, namespaces, err }: FormProps<ServiceValues> & { namespaces: string[] }) {
  const nodePorts = values.type === "NodePort" || values.type === "LoadBalancer";
  const updatePort = (id: string, patch: Partial<ServicePortRow>) =>
    set({ ports: values.ports.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web"
      />

      <Field label="Type" className="sm:w-1/2">
        <Select value={values.type} onValueChange={(v) => set({ type: (v ?? "ClusterIP") as ServiceValues["type"] })}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SERVICE_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {values.type === "Headless" && (
        <p className="-mt-2 text-[11px] text-fg-subtle">
          A ClusterIP Service with <code className="font-mono">clusterIP: None</code> — DNS returns the pod addresses
          directly.
        </p>
      )}

      <RowsSection label="Selector" hint="Pods carrying all of these labels receive the traffic.">
        <KeyValueRows
          rows={values.selector}
          onChange={(selector) => set({ selector })}
          field="selector"
          err={err}
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add selector"
        />
      </RowsSection>

      <RowsSection label="Ports" error={err("ports")}>
        <div className="space-y-2 overflow-x-auto">
          {values.ports.map((p, i) => (
            <div
              key={p.id}
              className={cn(
                "grid min-w-[440px] items-start gap-2",
                nodePorts ? "grid-cols-[1fr_80px_1fr_84px_84px_28px]" : "grid-cols-[1fr_80px_1fr_84px_28px]",
              )}
            >
              <RowInput value={p.name} onChange={(name) => updatePort(p.id, { name })} placeholder="name" error={err(`ports.${i}.name`)} />
              <RowInput
                value={p.port}
                onChange={(port) => updatePort(p.id, { port })}
                placeholder="port"
                numeric
                error={err(`ports.${i}.port`)}
              />
              <RowInput
                value={p.targetPort}
                onChange={(targetPort) => updatePort(p.id, { targetPort })}
                placeholder="target port"
                error={err(`ports.${i}.targetPort`)}
              />
              <Select
                value={p.protocol}
                onValueChange={(v) => updatePort(p.id, { protocol: (v ?? "TCP") as ServicePortRow["protocol"] })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TCP">TCP</SelectItem>
                  <SelectItem value="UDP">UDP</SelectItem>
                </SelectContent>
              </Select>
              {nodePorts && (
                <RowInput
                  value={p.nodePort}
                  onChange={(nodePort) => updatePort(p.id, { nodePort })}
                  placeholder="node port"
                  numeric
                  error={err(`ports.${i}.nodePort`)}
                />
              )}
              <RemoveButton onClick={() => set({ ports: values.ports.filter((x) => x.id !== p.id) })} />
            </div>
          ))}
          <AddButton onClick={() => set({ ports: [...values.ports, servicePortRow({ protocol: "TCP" })] })}>
            Add port
          </AddButton>
        </div>
      </RowsSection>
    </div>
  );
}

const PATH_TYPES: IngressRuleRow["pathType"][] = ["Prefix", "Exact", "ImplementationSpecific"];

function IngressForm({ values, set, namespaces, err }: FormProps<IngressValues> & { namespaces: string[] }) {
  const updateRule = (id: string, patch: Partial<IngressRuleRow>) =>
    set({ rules: values.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web"
      />

      <Field label="Ingress class (optional)" error={err("ingressClassName")} className="sm:w-1/2">
        <Input
          value={values.ingressClassName}
          onChange={(e) => set({ ingressClassName: e.target.value })}
          placeholder="nginx"
        />
      </Field>

      <RowsSection label="Rules" hint="Rules with the same host are grouped under one host entry." error={err("rules")}>
        <div className="space-y-2">
          {values.rules.map((r, i) => (
            <div key={r.id} className="space-y-2 rounded-lg border border-border bg-elev-2 p-2.5">
              <div className="grid items-start gap-2 grid-cols-[1fr_1fr_28px]">
                <RowInput
                  value={r.host}
                  onChange={(host) => updateRule(r.id, { host })}
                  placeholder="host (empty = any)"
                  error={err(`rules.${i}.host`)}
                />
                <RowInput
                  value={r.path}
                  onChange={(path) => updateRule(r.id, { path })}
                  placeholder="/"
                  error={err(`rules.${i}.path`)}
                />
                <RemoveButton onClick={() => set({ rules: values.rules.filter((x) => x.id !== r.id) })} />
              </div>
              <div className="grid items-start gap-2 grid-cols-[1fr_1fr_88px_28px]">
                <Select
                  value={r.pathType}
                  onValueChange={(v) => updateRule(r.id, { pathType: (v ?? "Prefix") as IngressRuleRow["pathType"] })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PATH_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <RowInput
                  value={r.serviceName}
                  onChange={(serviceName) => updateRule(r.id, { serviceName })}
                  placeholder="service"
                  error={err(`rules.${i}.serviceName`)}
                />
                <RowInput
                  value={r.servicePort}
                  onChange={(servicePort) => updateRule(r.id, { servicePort })}
                  placeholder="port"
                  numeric
                  error={err(`rules.${i}.servicePort`)}
                />
                <span />
              </div>
            </div>
          ))}
          <AddButton onClick={() => set({ rules: [...values.rules, ingressRuleRow()] })}>Add rule</AddButton>
        </div>
      </RowsSection>

      <Field
        label="TLS secret (optional)"
        error={err("tlsSecretName")}
        hint="One kubernetes.io/tls secret covering every host above."
        className="sm:w-1/2"
      >
        <Input
          value={values.tlsSecretName}
          onChange={(e) => set({ tlsSecretName: e.target.value })}
          placeholder="web-tls"
        />
      </Field>
    </div>
  );
}

function ConfigMapForm({ values, set, namespaces, err }: FormProps<ConfigMapValues> & { namespaces: string[] }) {
  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web-config"
      />
      <RowsSection label="Data" hint="A value may be a whole file — it is kept exactly as typed.">
        <KeyValueRows
          rows={values.data}
          onChange={(data) => set({ data })}
          field="data"
          err={err}
          keyPlaceholder="key or file name"
          valuePlaceholder="value"
          addLabel="Add key"
          multiline
        />
      </RowsSection>
    </div>
  );
}

const SECRET_TYPES: SecretType[] = ["Opaque", "kubernetes.io/tls", "kubernetes.io/dockerconfigjson"];

function SecretForm({ values, set, namespaces, err }: FormProps<SecretValues> & { namespaces: string[] }) {
  // a typed Secret needs specific keys — add the missing ones, and replace the
  // rows outright only while nothing has been typed into them
  const onType = (type: SecretType) => {
    const required = secretRequiredKeys(type);
    const untouched = values.data.every((r) => !r.value);
    if (untouched && required.length) {
      set({ type, data: required.map((k) => kvRow(k, "")) });
      return;
    }
    const have = new Set(values.data.map((r) => r.key.trim()));
    set({ type, data: [...values.data, ...required.filter((k) => !have.has(k)).map((k) => kvRow(k, ""))] });
  };

  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web-credentials"
      />
      <Field label="Type" className="sm:w-1/2">
        <Select value={values.type} onValueChange={(v) => onType((v ?? "Opaque") as SecretType)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SECRET_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <RowsSection
        label="Data"
        hint="Type plain text — it is sent as stringData and encoded by the API server."
        error={err("data")}
      >
        <KeyValueRows
          rows={values.data}
          onChange={(data) => set({ data })}
          field="data"
          err={err}
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add key"
          multiline
        />
      </RowsSection>
    </div>
  );
}

function HpaForm({ values, set, namespaces, err }: FormProps<HpaValues> & { namespaces: string[] }) {
  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web"
      />
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <Field label="Target kind">
          <Select
            value={values.targetKind}
            onValueChange={(v) => set({ targetKind: (v ?? "Deployment") as HpaValues["targetKind"] })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Deployment">Deployment</SelectItem>
              <SelectItem value="StatefulSet">StatefulSet</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Target name" error={err("targetName")}>
          <Input
            value={values.targetName}
            onChange={(e) => set({ targetName: e.target.value })}
            placeholder="web"
            aria-invalid={!!err("targetName")}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Min replicas" error={err("minReplicas")}>
          <Input
            type="number"
            min={1}
            value={values.minReplicas}
            onChange={(e) => set({ minReplicas: e.target.value })}
            className="tabular-nums"
          />
        </Field>
        <Field label="Max replicas" error={err("maxReplicas")}>
          <Input
            type="number"
            min={1}
            value={values.maxReplicas}
            onChange={(e) => set({ maxReplicas: e.target.value })}
            className="tabular-nums"
          />
        </Field>
        <Field label="Target CPU %" error={err("cpuPercent")}>
          <Input
            type="number"
            min={1}
            max={100}
            value={values.cpuPercent}
            onChange={(e) => set({ cpuPercent: e.target.value })}
            className="tabular-nums"
          />
        </Field>
        <Field label="Target memory %" error={err("memoryPercent")}>
          <Input
            type="number"
            min={1}
            max={100}
            value={values.memoryPercent}
            onChange={(e) => set({ memoryPercent: e.target.value })}
            placeholder="optional"
            className="tabular-nums"
          />
        </Field>
      </div>
    </div>
  );
}

function PdbForm({ values, set, namespaces, err }: FormProps<PdbValues> & { namespaces: string[] }) {
  return (
    <div className="space-y-4">
      <NameAndNamespace
        name={values.name}
        namespace={values.namespace}
        onName={(name) => set({ name })}
        onNamespace={(namespace) => set({ namespace })}
        namespaces={namespaces}
        err={err}
        placeholder="web"
      />
      <RowsSection label="Selector" hint="The budget covers pods carrying all of these labels." error={err("selector")}>
        <KeyValueRows
          rows={values.selector}
          onChange={(selector) => set({ selector })}
          field="selector"
          err={err}
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add selector"
        />
      </RowsSection>
      <div className="grid gap-3 sm:grid-cols-[180px_140px]">
        <Field label="Budget">
          <Select value={values.mode} onValueChange={(v) => set({ mode: (v ?? "minAvailable") as PdbValues["mode"] })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="minAvailable">minAvailable</SelectItem>
              <SelectItem value="maxUnavailable">maxUnavailable</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Pods or percent" error={err("value")}>
          <Input
            value={values.value}
            onChange={(e) => set({ value: e.target.value })}
            placeholder="1 or 50%"
            className="tabular-nums"
          />
        </Field>
      </div>
      <p className="-mt-2 text-[11px] text-fg-subtle">
        {values.mode === "minAvailable"
          ? "How many matching pods must stay up while a drain or upgrade evicts the rest."
          : "How many matching pods a drain or upgrade may take down at once."}
      </p>
    </div>
  );
}

// ── Small building blocks ──────────────────────────────────────────────────

function Field({
  label,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label className={labelCls}>{label}</Label>
      {children}
      {error ? (
        <p className="text-[11px] text-error">{error}</p>
      ) : hint ? (
        <p className="text-[11px] text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

function RowsSection({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        {hint && <p className="text-[11px] text-fg-subtle">{hint}</p>}
      </div>
      {children}
      {error && <p className="text-[11px] text-error">{error}</p>}
    </div>
  );
}

function NamespaceField({
  value,
  onChange,
  namespaces,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  namespaces: string[];
  error?: string;
}) {
  const listId = useId();
  const isNew = value.trim() !== "" && namespaces.length > 0 && !namespaces.includes(value.trim());
  return (
    <Field
      label="Namespace"
      error={error}
      hint={isNew ? "Not on this cluster yet — create the Namespace first, or the apply will fail." : undefined}
    >
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={listId}
        placeholder="default"
        aria-invalid={!!error}
      />
      <datalist id={listId}>
        {namespaces.map((ns) => (
          <option key={ns} value={ns} />
        ))}
      </datalist>
    </Field>
  );
}

function RowInput({
  value,
  onChange,
  placeholder,
  error,
  numeric,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  error?: string;
  numeric?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={numeric ? "numeric" : undefined}
        className={cn(numeric && "tabular-nums")}
        aria-invalid={!!error}
      />
      {error && <p className="text-[11px] text-error">{error}</p>}
    </div>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onClick} className="text-muted-foreground">
      <Plus className="size-3.5" />
      {children}
    </Button>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" onClick={onClick} aria-label="Remove row">
      <X className="size-3.5" />
    </Button>
  );
}

/**
 * Key/value row editor for labels, selectors, env vars and ConfigMap/Secret
 * data. Errors are read as `<field>.<index>.key|value`, the shape `validate`
 * writes.
 */
function KeyValueRows({
  rows,
  onChange,
  field,
  err,
  keyPlaceholder,
  valuePlaceholder,
  addLabel,
  multiline,
}: {
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  field: string;
  err: ErrFn;
  keyPlaceholder: string;
  valuePlaceholder: string;
  addLabel: string;
  /** values are textareas (ConfigMap / Secret data) */
  multiline?: boolean;
}) {
  const update = (id: string, patch: Partial<KeyValueRow>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      {rows.map((r, i) => {
        const keyErr = err(`${field}.${i}.key`);
        const valueErr = err(`${field}.${i}.value`);
        return (
          <div key={r.id} className={cn("grid items-start gap-2", multiline ? "grid-cols-[120px_1fr_28px] sm:grid-cols-[180px_1fr_28px]" : "grid-cols-[1fr_1fr_28px]")}>
            <div className="min-w-0 space-y-1">
              <Input
                value={r.key}
                onChange={(e) => update(r.id, { key: e.target.value })}
                placeholder={keyPlaceholder}
                aria-invalid={!!keyErr}
              />
              {keyErr && <p className="text-[11px] text-error">{keyErr}</p>}
            </div>
            <div className="min-w-0 space-y-1">
              {multiline ? (
                <Textarea
                  value={r.value}
                  onChange={(e) => update(r.id, { value: e.target.value })}
                  placeholder={valuePlaceholder}
                  className="min-h-9 font-mono text-xs"
                  rows={r.value.includes("\n") ? 4 : 1}
                  aria-invalid={!!valueErr}
                />
              ) : (
                <Input
                  value={r.value}
                  onChange={(e) => update(r.id, { value: e.target.value })}
                  placeholder={valuePlaceholder}
                  aria-invalid={!!valueErr}
                />
              )}
              {valueErr && <p className="text-[11px] text-error">{valueErr}</p>}
            </div>
            <RemoveButton onClick={() => onChange(rows.filter((x) => x.id !== r.id))} />
          </div>
        );
      })}
      <AddButton onClick={() => onChange([...rows, kvRow()])}>{addLabel}</AddButton>
    </div>
  );
}

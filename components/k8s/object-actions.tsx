"use client";

// One place every Kubernetes screen opens an object, runs a verb or edits YAML
// from. The Overview, Applications, Issues and cluster page all render the same
// issue cards and workload rows, and an action from any of them must land on
// the same confirmation dialog — the impact preview and the audit record are
// only a guarantee if there is exactly one way in.

import { useCallback, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { EditObjectDialog, type OpenObjectTarget } from "@/components/k8s/ApplyManifestDialog";
import { OperationDialog, type OperationTarget } from "@/components/k8s/OperationDialog";
import { ResourceDetailPanel } from "@/components/k8s/ResourceDetailPanel";
import type { IssueAction, ObjectRef } from "@/lib/k8s-workloads";
import { useLayoutStore } from "@/lib/store";

export type ShellTarget = { namespace: string; pod: string; container?: string };
type DetailTab = "containers" | "events" | "logs" | "yaml";

export interface ObjectActions {
  openObject: (ref: ObjectRef, opts?: { tab?: DetailTab; previous?: boolean }) => void;
  runVerb: (target: OperationTarget) => void;
  editYaml: (ref: OpenObjectTarget) => void;
  /** dispatch an issue's action */
  runIssueAction: (action: IssueAction, extra?: { currentReplicas?: number }) => void;
  /** the two dialogs — render once, anywhere in the page */
  dialogs: ReactNode;
}

/**
 * `clusterId` may be null (an Overview with no cluster scoped) — then the
 * actions are inert and the caller should not render them.
 *
 * `onOpenShell` / `onNavigateView` are wired by the cluster page; elsewhere the
 * shell and the task views open on the cluster page itself.
 */
export function useObjectActions(
  clusterId: string | null,
  opts?: { onOpenShell?: (t: ShellTarget) => void; onNavigateView?: (view: string) => void },
): ObjectActions {
  const router = useRouter();
  const { setRightPanel } = useLayoutStore();
  const [operation, setOperation] = useState<OperationTarget | null>(null);
  const [editing, setEditing] = useState<OpenObjectTarget | null>(null);
  const onOpenShell = opts?.onOpenShell;
  const onNavigateView = opts?.onNavigateView;

  const toView = useCallback(
    (view: string, extra?: string) => {
      if (onNavigateView) onNavigateView(view);
      else if (clusterId) router.push(`/kubernetes/clusters/${clusterId}?view=${view}${extra ?? ""}`);
    },
    [clusterId, onNavigateView, router],
  );

  const shell = useCallback(
    (t: ShellTarget) => {
      if (onOpenShell) onOpenShell(t);
      else
        toView(
          "shell",
          `&ns=${encodeURIComponent(t.namespace)}&pod=${encodeURIComponent(t.pod)}${t.container ? `&container=${encodeURIComponent(t.container)}` : ""}`,
        );
    },
    [onOpenShell, toView],
  );

  const openObject = useCallback<ObjectActions["openObject"]>(
    (ref, o) => {
      if (!clusterId) return;
      const panel = (r: ObjectRef, tab?: DetailTab, previous?: boolean): ReactNode => (
        <ResourceDetailPanel
          clusterId={clusterId}
          kind={r.kind}
          namespace={r.namespace}
          name={r.name}
          onOpenShell={shell}
          {...(tab ? { initialTab: tab } : {})}
          {...(previous ? { previousLogs: true } : {})}
          onNavigate={(next) => setRightPanel(`${next.kind.replace(/s$/, "")} · ${next.name}`, panel(next))}
        />
      );
      setRightPanel(`${ref.kind.replace(/s$/, "")} · ${ref.name}`, panel(ref, o?.tab, o?.previous));
    },
    [clusterId, setRightPanel, shell],
  );

  const runIssueAction = useCallback<ObjectActions["runIssueAction"]>(
    (action, extra) => {
      const ref = action.ref;
      switch (action.id) {
        case "rollback":
          if (ref) setOperation({ verb: "rollout-undo", kind: ref.kind, namespace: ref.namespace, name: ref.name });
          return;
        case "restart":
          if (ref) setOperation({ verb: "restart", kind: ref.kind, namespace: ref.namespace, name: ref.name });
          return;
        case "scale":
          if (ref)
            setOperation({
              verb: "scale",
              kind: ref.kind,
              namespace: ref.namespace,
              name: ref.name,
              ...(extra?.currentReplicas != null ? { currentReplicas: extra.currentReplicas } : {}),
            });
          return;
        case "maintenance":
          if (ref) setOperation({ verb: "drain", kind: "nodes", namespace: "", name: ref.name });
          return;
        case "logs":
          if (ref) openObject(ref, { tab: "logs" });
          return;
        case "previous-logs":
          if (ref) openObject(ref, { tab: "logs", previous: true });
          return;
        case "yaml":
          if (ref) setEditing(ref);
          return;
        case "open":
          if (ref) openObject(ref);
          return;
        case "machines":
          toView("infrastructure");
          return;
        case "traffic":
          toView("traffic");
          return;
      }
    },
    [openObject, toView],
  );

  const dialogs = clusterId ? (
    <>
      <OperationDialog clusterId={clusterId} target={operation} onClose={() => setOperation(null)} />
      <EditObjectDialog clusterId={clusterId} target={editing} onClose={() => setEditing(null)} />
    </>
  ) : null;

  return { openObject, runVerb: setOperation, editYaml: setEditing, runIssueAction, dialogs };
}

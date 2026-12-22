"use client";

// Persistent Kubernetes scope (docs/KUBE.md "Make context persistent").
//
// One cluster + one namespace that every Kubernetes screen inherits — the
// Applications list, Traffic, Changes, the cluster page and the command bar —
// so a person diagnosing one problem never picks the same cluster twice.
// Kept per browser (localStorage), not per workspace on the server: it is a
// convenience, and a stale id simply reads as "no cluster picked".

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface K8sScopeStore {
  clusterId: string | null;
  /** "" = all namespaces */
  namespace: string;
  setCluster: (id: string | null) => void;
  setNamespace: (ns: string) => void;
}

export const useK8sScope = create<K8sScopeStore>()(
  persist(
    (set, get) => ({
      clusterId: null,
      namespace: "",
      // changing cluster drops the namespace: a namespace name means nothing across clusters
      setCluster: (id) => {
        if (get().clusterId === id) return;
        set({ clusterId: id, namespace: "" });
      },
      setNamespace: (ns) => set({ namespace: ns }),
    }),
    { name: "ibrahim-k8s-scope", storage: createJSONStorage(() => localStorage) },
  ),
);

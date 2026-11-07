"use client";

import { KubernetesNav } from "@/components/k8s/KubernetesNav";

export default function KubernetesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="px-3 pt-3 sm:px-4 sm:pt-4">
        <KubernetesNav />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

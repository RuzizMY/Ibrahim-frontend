"use client";

// The chrome every application view shares: back to the list, the context bar and
// the grouped tabs (AppTabs renders both), then the view.

import type { ReactNode } from "react";
import { AppTabs } from "@/components/apps/AppTabs";
import { PageHeader } from "@/components/ops";

export function AppSection({
  appId,
  title,
  description,
  empty,
  children,
}: {
  appId: string;
  title: string;
  /** explains the view; drawn in full only while `empty`, otherwise behind an ⓘ */
  description?: ReactNode;
  /** the view's data has loaded and is empty */
  empty?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={appId} />
      <PageHeader title={title} description={description} empty={empty} />
      {children}
    </div>
  );
}

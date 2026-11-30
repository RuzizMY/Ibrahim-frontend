"use client";

// The chrome every application view shares: back to the list, the context bar and
// the grouped tabs (AppTabs renders both), then the view.

import type { ReactNode } from "react";
import { Eyebrow } from "@/components/ops";
import { AppTabs } from "@/components/apps/AppTabs";

export function AppSection({
  appId,
  eyebrow,
  title,
  description,
  children,
}: {
  appId: string;
  eyebrow: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={appId} />
      <div className="pb-1">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

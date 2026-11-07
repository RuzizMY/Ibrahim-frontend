"use client";

import { SecurityTabs } from "@/components/security/SecurityTabs";

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="px-3 pt-3 sm:px-4 sm:pt-4">
        <SecurityTabs />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

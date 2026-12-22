"use client";

// The Real users tab row. RUM is ONE sidebar entry (Monitoring → Real users,
// components/apps/AppNav.tsx) and its five pages switch here — the one place an app
// page carries a tab row (CLAUDE.md → "Detail pages navigate from the sidebar").
// Every page keeps its own route, so deep links still resolve; a session's own page
// (`rum/sessions/<id>`) shows Sessions selected. Setup (`rum/install`) is not a tab:
// it is a setting and lives under Settings.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { segment: "rum/overview", label: "Overview" },
  { segment: "rum/sessions", label: "Sessions" },
  { segment: "rum/pages", label: "Pages" },
  { segment: "rum/errors", label: "Errors" },
  { segment: "traffic", label: "Visitors" },
] as const;

export function RumTabs({ appId }: { appId: string }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const base = `/apps/${encodeURIComponent(appId)}`;
  const current = TABS.find((t) => pathname === `${base}/${t.segment}` || pathname.startsWith(`${base}/${t.segment}/`));

  return (
    <Tabs
      value={current?.segment ?? null}
      onValueChange={(v) => {
        if (!v) return;
        // keep `?env=&range=` so the scope follows the reader across tabs
        const qs = search?.toString();
        router.push(`${base}/${v}${qs ? `?${qs}` : ""}`);
      }}
    >
      <TabsList variant="line" aria-label="Real users views">
        {TABS.map((t) => (
          <TabsTrigger key={t.segment} value={t.segment}>
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

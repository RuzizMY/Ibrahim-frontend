"use client";

// Every application view starts by mounting this. The app's navigation lives in
// the sidebar (components/apps/AppNav.tsx) and its scope — environment, live
// version, time range — in the topbar after the app switcher
// (components/apps/AppContextBar.tsx → AppScopeCrumb). What is left here is
// seeding that scope from `?env=&range=`, so a link to any app page can still
// name it. Draws nothing; the name is kept so every app page keeps its import.

import { useSeedAppScope } from "@/components/apps/AppContextBar";

export function AppTabs({ appId }: { appId: string }) {
  useSeedAppScope(appId);
  return null;
}

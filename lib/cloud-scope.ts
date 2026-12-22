"use client";

// The /cloud scope: which connected account the page is looking at. The topbar
// switcher (CloudCrumb) writes it and every /cloud tab reads it, so an account
// is picked once instead of once per tab. Kept per browser like the k8s scope;
// a stale id (account since removed) simply reads as "all accounts".

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface CloudScopeStore {
  /** "" = all accounts */
  accountId: string;
  setAccountId: (id: string) => void;
  /** the account manager dialog — opened from the page header or the switcher's footer */
  accountsOpen: boolean;
  setAccountsOpen: (open: boolean) => void;
}

export const useCloudScope = create<CloudScopeStore>()(
  persist(
    (set) => ({
      accountId: "",
      setAccountId: (id) => set({ accountId: id }),
      accountsOpen: false,
      setAccountsOpen: (open) => set({ accountsOpen: open }),
    }),
    {
      name: "ibrahim-cloud-scope",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ accountId: s.accountId }),
    },
  ),
);

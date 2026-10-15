// Auth hooks: current user + login/register/logout mutations. On success these
// sync the auth store (active workspace) and the ['me'] query cache.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { LoginInput, RegisterInput, UpdateUserPreferencesInput } from "@/lib/api/endpoints/auth";
import { useAuthStore } from "@/lib/auth-store";
import { queryKeys } from "./queryKeys";

export function useMe(enabled = true) {
  const setMe = useAuthStore((s) => s.setMe);
  return useQuery({
    queryKey: queryKeys.me(),
    queryFn: async () => {
      const me = await api.auth.me();
      setMe(me);
      return me;
    },
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

/** The sign-in options this deployment has configured. Public — no session needed. */
export function useAuthProviders() {
  return useQuery({
    queryKey: queryKeys.authProviders(),
    queryFn: () => api.auth.providers(),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api.auth.login(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.me() }),
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterInput) => api.auth.register(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.me() }),
  });
}

/**
 * Signs out. The caller must then LEAVE with a full page load (`redirectUrl`, or
 * `/login?signedOut=1`), and nothing in memory is cleared here on purpose: the page
 * load drops it all, while clearing the session first lets the signed-out guard
 * route to a bare `/login` — where auto-login sends the browser back to the
 * identity provider before its session has been ended, signing straight back in.
 */
export function useLogout() {
  return useMutation({
    mutationFn: () => api.auth.logout(),
    // the one thing that outlives a page load: the remembered workspace choice
    onSuccess: () => useAuthStore.persist.clearStorage(),
  });
}

export function useUpdateUserPreferences() {
  const qc = useQueryClient();
  const setMe = useAuthStore((s) => s.setMe);
  return useMutation({
    mutationFn: (input: UpdateUserPreferencesInput) => api.auth.updatePreferences(input),
    onSuccess: (user) => {
      qc.setQueryData(queryKeys.me(), (current) => {
        if (!current || typeof current !== "object") return current;
        const next = { ...(current as Awaited<ReturnType<typeof api.auth.me>>), user };
        setMe(next);
        return next;
      });
    },
  });
}

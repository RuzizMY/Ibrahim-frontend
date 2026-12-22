"use client";

// Minimal toast system for mutation feedback (no external dep). Push via the
// `toast` helper from anywhere; render <Toaster/> once near the app root.
//
//   import { toast } from "@/components/api/toast";
//   toast.error(isApiError(err) ? err.message : "Failed");

import { create } from "zustand";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastVariant = "error" | "success" | "info";

interface ToastItem {
  id: string;
  message: string;
  title?: string;
  variant: ToastVariant;
}

interface ToastStore {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, "id">) => void;
  dismiss: (id: string) => void;
}

const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  push: (t) => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts, { ...t, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
    }, 5000);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = {
  error: (message: string, title?: string) =>
    useToastStore.getState().push({ message, title, variant: "error" }),
  success: (message: string, title?: string) =>
    useToastStore.getState().push({ message, title, variant: "success" }),
  info: (message: string, title?: string) =>
    useToastStore.getState().push({ message, title, variant: "info" }),
};

const VARIANT_ICON = { error: AlertCircle, success: CheckCircle2, info: Info } as const;
const VARIANT_ACCENT: Record<ToastVariant, string> = {
  error: "text-error",
  success: "text-ok",
  info: "text-info",
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => {
        const Icon = VARIANT_ICON[t.variant];
        return (
          <div
            key={t.id}
            className="flex items-start gap-3 rounded-lg border border-border bg-card p-3 surface-highlight animate-in slide-in-from-bottom-4 duration-200"
          >
            <Icon className={cn("mt-0.5 size-4 shrink-0", VARIANT_ACCENT[t.variant])} />
            <div className="min-w-0 flex-1">
              {t.title && <p className="text-xs font-medium text-foreground">{t.title}</p>}
              <p className="text-[13px] text-muted-foreground break-words">{t.message}</p>
            </div>
            <button
              onClick={() => dismiss(t.id)}
              className="shrink-0 text-fg-subtle transition-colors hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

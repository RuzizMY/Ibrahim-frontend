"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";

// The app has no toast system; database actions need one for results and
// "Undo". Scoped to a provider (DatabaseView, the row panel) rather than
// global so it can be dropped for a shared one later without touching callers.

interface Toast {
  id: number;
  message: string;
  tone: "info" | "error";
  undo?: () => void;
}

interface ToastApi {
  show: (message: string, opts?: { undo?: () => void; tone?: "info" | "error" }) => void;
}

const Ctx = createContext<ToastApi>({ show: () => {} });

export const useToast = () => useContext(Ctx);

const TTL = 6000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const api = useMemo<ToastApi>(
    () => ({
      show: (message, opts) => {
        const id = ++seq.current;
        setToasts((t) => [...t.slice(-2), { id, message, tone: opts?.tone ?? "info", undo: opts?.undo }]);
      },
    }),
    [],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-2">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} dismiss={dismiss} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), TTL);
    return () => clearTimeout(timer);
  }, [toast.id, dismiss]);
  const onDismiss = () => dismiss(toast.id);
  const Icon = toast.tone === "error" ? CircleAlert : CircleCheck;
  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex max-w-sm items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg",
        toast.tone === "error" ? "border-destructive/40" : "border-border",
      )}
    >
      <Icon className={cn("h-4 w-4 shrink-0", toast.tone === "error" ? "text-destructive" : "text-emerald-500")} />
      <span className="flex-1">{toast.message}</span>
      {toast.undo && (
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-muted"
          onClick={() => {
            toast.undo?.();
            onDismiss();
          }}
        >
          Undo
        </button>
      )}
      <button type="button" aria-label="Dismiss" className="text-muted-foreground hover:text-foreground" onClick={onDismiss}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

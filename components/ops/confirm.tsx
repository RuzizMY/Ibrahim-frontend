"use client";

// The one confirmation step for actions that change something real.
//
//   if (!(await confirmAction({ title: "Restart nginx?", description: "…" }))) return;
//
// Three levels (see CLAUDE.md → "Confirm before acting"):
//   High   — production, irreversible, or widens access: pass `typed` (a name the
//            reader must type back). For production, `confirmEnvironmentAction`
//            does this with the environment's name and returns what was typed, so
//            the caller can send it as `confirmEnvironment`.
//   Medium — disruptive but reversible: title + one sentence of impact.
//   Low    — cheap and reversible: no prompt at all.
//
// It is promise-based so a guard is one line at the call site, and it is
// rendered once by <ConfirmHost /> in AppLayout. Never use window.confirm.

import { useState, useSyncExternalStore } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ConfirmOptions {
  title: string;
  /** what will happen — the consequence, in one or two sentences */
  description: React.ReactNode;
  /** evidence below the sentence — a diff summary, a verdict card (block content) */
  details?: React.ReactNode;
  /** the verb on the button: "Restart", "Delete rule" — never "OK" */
  confirmLabel?: string;
  /** `danger` marks a destructive action (warning icon, red button) */
  tone?: "default" | "danger";
  /** High tier: the reader must type this back before the button enables */
  typed?: string;
}

type Pending = ConfirmOptions & { resolve: (typed: string | null) => void };

let current: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function open(opts: ConfirmOptions): Promise<string | null> {
  // a second prompt while one is open cancels the first rather than stacking
  current?.resolve(null);
  return new Promise((resolve) => {
    current = { ...opts, resolve };
    emit();
  });
}

/** Ask before acting. Resolves true when confirmed, false when dismissed. */
export async function confirmAction(opts: ConfirmOptions): Promise<boolean> {
  return (await open(opts)) !== null;
}

/**
 * Ask before an action lands on an application environment. Production asks for
 * its name typed back (the server checks the same thing); anything else is a
 * plain confirm. Resolves to the value to send as `confirmEnvironment`
 * (undefined off production), or null when dismissed.
 */
export async function confirmEnvironmentAction(
  environment: { name: string; slot: string } | null | undefined,
  opts: Omit<ConfirmOptions, "typed">,
): Promise<string | undefined | null> {
  const production = environment?.slot === "production";
  const typed = await open({ ...opts, typed: production ? environment!.name : undefined });
  if (typed === null) return null;
  return production ? typed : undefined;
}

function settle(value: string | null) {
  const p = current;
  current = null;
  emit();
  p?.resolve(value);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Mounted once, in AppLayout. */
export function ConfirmHost() {
  const pending = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  // keyed so each prompt starts with an empty input
  return pending ? <ConfirmPrompt key={pendingKey(pending)} pending={pending} /> : null;
}

const keys = new WeakMap<Pending, number>();
let seq = 0;
function pendingKey(p: Pending) {
  if (!keys.has(p)) keys.set(p, ++seq);
  return keys.get(p)!;
}

function ConfirmPrompt({ pending }: { pending: Pending }) {
  const [value, setValue] = useState("");
  const needs = pending.typed;
  const matches = !needs || value.trim().toLowerCase() === needs.trim().toLowerCase();
  const danger = pending.tone === "danger" || !!needs;

  return (
    <Dialog open onOpenChange={(o) => !o && settle(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {danger && <TriangleAlert className="size-4 shrink-0 text-warn" />}
            {pending.title}
          </DialogTitle>
          <DialogDescription>{pending.description}</DialogDescription>
        </DialogHeader>
        {pending.details && <div className="space-y-3 text-sm">{pending.details}</div>}

        {needs && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (matches) settle(value);
            }}
          >
            <Label htmlFor="confirm-typed" className="text-xs">
              Type <span className="font-medium text-foreground">{needs}</span> to confirm
            </Label>
            <Input
              id="confirm-typed"
              autoFocus
              autoComplete="off"
              placeholder={needs}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </form>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => settle(null)}>
            Cancel
          </Button>
          <Button
            variant={pending.tone === "danger" ? "destructive" : "default"}
            disabled={!matches}
            onClick={() => settle(needs ? value : "")}
          >
            {pending.confirmLabel ?? "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

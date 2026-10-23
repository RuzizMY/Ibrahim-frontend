"use client";

// PLAN_6 A4 §16 — a new environment on an existing application.
//
// The slot is the storage key the backend keeps fixed (dev | staging | production):
// variables and deploy history are keyed on it, so an environment that picks a
// slot another environment already holds SHARES that environment's variables.
// The picker says so out loud instead of letting "Pre-staging" quietly overwrite
// Staging's DATABASE_URL.

import { useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { BranchPatternInput } from "@/components/apps/BranchPicker";
import { useCreateAppEnvironment } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvSlot, AppEnvironment } from "@/lib/api/endpoints/applications";

const SLOTS: { value: AppEnvSlot; label: string }[] = [
  { value: "dev", label: "Development" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
];

/** render order follows the slot, so a new environment lands next to its variable set */
const SLOT_ORDER: Record<AppEnvSlot, number> = { dev: 0, staging: 1, production: 2 };

export function AddEnvironmentDialog({
  appId,
  projectId,
  environments,
  open,
  onOpenChange,
  onCreated,
}: {
  appId: string;
  /** the CI project — lets the branch field list the repository's branches */
  projectId: string | null | undefined;
  environments: AppEnvironment[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (environment: AppEnvironment) => void;
}) {
  const create = useCreateAppEnvironment();
  const firstFree = SLOTS.find((s) => !environments.some((e) => e.slot === s.value))?.value ?? "staging";
  const [name, setName] = useState("");
  const [slot, setSlot] = useState<AppEnvSlot>(firstFree);
  const [branchPattern, setBranchPattern] = useState("");

  // a reopened dialog starts clean, on whichever slot is still free
  useEffect(() => {
    if (open) {
      setName("");
      setSlot(firstFree);
      setBranchPattern("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = name.trim();
  const duplicate = environments.some((e) => e.name.trim().toLowerCase() === trimmed.toLowerCase());
  const sharedWith = environments.filter((e) => e.slot === slot);
  const branch = branchPattern.trim() || trimmed.toLowerCase().replace(/[^a-z0-9/_*-]+/g, "-");
  const valid = trimmed.length > 0 && !duplicate && branch.length > 0;

  const submit = () => {
    if (!valid) return;
    create.mutate(
      {
        id: appId,
        body: { name: trimmed, slot, branchPattern: branch, autoDeploy: false, order: SLOT_ORDER[slot] },
      },
      {
        onSuccess: (env) => {
          toast.success(`${env.name} added — pick its deploy target under Deploy rules`);
          onOpenChange(false);
          onCreated?.(env);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add the environment"),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add environment</DialogTitle>
          <DialogDescription>
            Another place this application deploys to — Pre-staging, QA, UAT. It starts with manual deploys and no
            variables of its own.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="env-name" className="text-xs">
              Name
            </Label>
            <Input
              id="env-name"
              value={name}
              autoComplete="off"
              placeholder="Pre-staging"
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
            />
            {duplicate && <p className="text-[11px] text-error">An environment called {trimmed} already exists.</p>}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Variable set</Label>
            <p className="text-[11px] text-fg-subtle">
              Which variables and deploy history this environment uses. Environments on the same set share them.
            </p>
            <Select value={slot} onValueChange={(v) => setSlot(v as AppEnvSlot)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SLOTS.map((s) => {
                  const taken = environments.filter((e) => e.slot === s.value);
                  return (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                      <span className="text-fg-subtle">
                        {taken.length > 0 ? ` — used by ${taken.map((e) => e.name).join(", ")}` : " — unused"}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {sharedWith.length > 0 ? (
              <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                {sharedWith.map((e) => e.name).join(", ")} already uses this set. Both will read and write the SAME
                variables and deploy history — a change in one is a change in the other.
              </p>
            ) : (
              <p className="text-[11px] text-fg-subtle">Unused — this environment gets its own variables.</p>
            )}
            {slot === "production" && (
              <p className="text-[11px] text-fg-subtle">Changes to it will ask you to type its name first.</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Branch</Label>
            {/* the repository's branches, with a pattern escape hatch for globs */}
            <BranchPatternInput
              key={open ? "open" : "closed"}
              projectId={projectId}
              value={branchPattern}
              placeholder={branch || "pre-staging"}
              className="h-9 w-full font-mono text-xs"
              onChange={setBranchPattern}
            />
            <p className="text-[11px] text-fg-subtle">
              {branchPattern.trim()
                ? "Change it any time."
                : `Nothing picked — it will use "${branch || "…"}", a branch that may not exist yet.`}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!valid || create.isPending} onClick={submit}>
            {create.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Add environment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

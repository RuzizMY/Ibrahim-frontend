"use client";

// PLAN_6 §38 Rule 8 — the production guard, once.
//
// Every write that lands on a production environment (variables, promotion,
// scaling) asks for the environment's name typed back. The backend enforces it
// independently; this is the version the user sees, and it exists in one file so
// a new production write cannot ship with a different, weaker dialog.

import { useEffect, useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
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
import type { AppEnvironment } from "@/lib/api/endpoints/applications";

/** Production is the only slot that asks; everything else applies straight away. */
export const needsConfirmation = (environment?: Pick<AppEnvironment, "slot"> | null): boolean =>
  environment?.slot === "production";

export function ConfirmEnvironmentDialog({
  environment,
  open,
  title,
  description,
  confirmLabel = "Apply",
  pending,
  onConfirm,
  onOpenChange,
}: {
  environment: AppEnvironment;
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  pending?: boolean;
  /** receives the typed name, which the caller sends as `confirmEnvironment` */
  onConfirm: (confirmEnvironment: string) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [typed, setTyped] = useState("");
  // reopening after a mistake should not pre-fill the guard it just failed
  useEffect(() => {
    if (!open) setTyped("");
  }, [open]);

  const matches = typed.trim().toLowerCase() === environment.name.trim().toLowerCase();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlert className="size-4 text-warn" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="confirm-environment" className="text-xs">
            Type <span className="font-medium text-foreground">{environment.name}</span> to confirm
          </Label>
          <Input
            id="confirm-environment"
            value={typed}
            autoComplete="off"
            placeholder={environment.name}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!matches || pending} onClick={() => onConfirm(typed)}>
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Find the app environment a deployment row names (rows carry the slot or the name). */
export function environmentFor(
  environments: AppEnvironment[] | undefined,
  key: string | null | undefined,
): AppEnvironment | null {
  if (!environments || !key) return null;
  return environments.find((e) => e.slot === key) ?? environments.find((e) => e.name === key) ?? null;
}

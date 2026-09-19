import type { ComponentProps } from "react";
import { StatusPill, statusTextClass, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";

// Presentation for HTTP verbs and response codes across the API tools
// (request · runner · mock · catalog). A verb is categorical, not state, so it
// only ever takes a tone as TEXT colour or a 12% chip — never a filled badge.

/** GET info · POST ok · PUT/PATCH warn · DELETE error · anything else neutral. */
export function methodTone(method: string): Status {
  switch (method.toUpperCase()) {
    case "GET":
      return "info";
    case "POST":
      return "ok";
    case "PUT":
    case "PATCH":
      return "warn";
    case "DELETE":
      return "error";
    default:
      return "neutral";
  }
}

/** Text-colour class for a verb (`text-info` …). */
export const methodTextClass = (method: string) => statusTextClass(methodTone(method));

/** The verb as small coloured text — the list/row form. */
export function MethodLabel({ method, className, ...props }: ComponentProps<"span"> & { method: string }) {
  return (
    <span className={cn("shrink-0 text-[11px] font-medium", methodTextClass(method), className)} {...props}>
      {method.toUpperCase()}
    </span>
  );
}

/** The verb as a 12% chip — for headers where it stands alone. */
export function MethodChip({ method, className, ...props }: ComponentProps<"span"> & { method: string }) {
  return (
    <StatusPill status={methodTone(method)} className={cn("justify-center", className)} {...props}>
      {method.toUpperCase()}
    </StatusPill>
  );
}

/**
 * 2xx ok · 3xx info · 4xx warn · 5xx error — also reads `2XX` / `default` spec forms.
 * A numeric status under 100 is a failed send (0 = no response) and reads as error.
 */
export function httpStatusTone(status: number | string | null | undefined): Status {
  if (status == null) return "neutral";
  if (typeof status === "number" && status < 100) return "error";
  const head = String(status).trim().charAt(0);
  if (head === "2") return "ok";
  if (head === "3") return "info";
  if (head === "4") return "warn";
  if (head === "5") return "error";
  return "neutral";
}

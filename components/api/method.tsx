import type { ComponentProps } from "react";
import type { Status } from "@/components/ops";
import { cn } from "@/lib/utils";

// Presentation for HTTP verbs and response codes across the API tools
// (request · runner · mock · catalog). A verb is categorical, not state: each
// gets its own hue (--method-* in globals.css, re-pointed for dark mode and for
// the blue light-mode rail) as TEXT colour or a 12% chip — never a filled badge.

/** Text + chip classes per verb. Spelled out so Tailwind sees every class. */
const METHOD_CLASS: Record<string, { text: string; chip: string }> = {
  GET: { text: "text-method-get", chip: "bg-method-get/12 text-method-get" },
  POST: { text: "text-method-post", chip: "bg-method-post/12 text-method-post" },
  PUT: { text: "text-method-put", chip: "bg-method-put/12 text-method-put" },
  PATCH: { text: "text-method-patch", chip: "bg-method-patch/12 text-method-patch" },
  DELETE: { text: "text-method-delete", chip: "bg-method-delete/12 text-method-delete" },
  HEAD: { text: "text-method-head", chip: "bg-method-head/12 text-method-head" },
  OPTIONS: { text: "text-method-options", chip: "bg-method-options/12 text-method-options" },
};
const METHOD_FALLBACK = { text: "text-muted-foreground", chip: "bg-elev-3 text-muted-foreground" };

const methodClass = (method: string) => METHOD_CLASS[method.toUpperCase()] ?? METHOD_FALLBACK;

/** Text-colour class for a verb (`text-method-get` …). */
export const methodTextClass = (method: string) => methodClass(method).text;

/** The verb as small coloured text — the list/row form. */
export function MethodLabel({ method, className, ...props }: ComponentProps<"span"> & { method: string }) {
  return (
    <span className={cn("shrink-0 text-[11px] font-semibold", methodTextClass(method), className)} {...props}>
      {method.toUpperCase()}
    </span>
  );
}

/** The verb as a 12% chip — for headers where it stands alone. */
export function MethodChip({ method, className, ...props }: ComponentProps<"span"> & { method: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap",
        methodClass(method).chip,
        className,
      )}
      {...props}
    >
      {method.toUpperCase()}
    </span>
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

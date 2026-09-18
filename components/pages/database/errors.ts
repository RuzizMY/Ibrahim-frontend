import { isApiError } from "@/lib/api";

/** One line for a banner or toast; the backend's `reason` detail is the useful part of a 400. */
export function errorMessage(err: unknown): string {
  if (isApiError(err)) {
    if (err.code === "too_many_rows") return "That targets more than 1,000 rows — narrow the filter first.";
    const reason = err.details?.reason;
    return typeof reason === "string" ? `${err.message} (${reason})` : err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}

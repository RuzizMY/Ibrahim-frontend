// Every API error shares one envelope: { error: { code, message, details } }.
// ApiError surfaces the parsed envelope plus the HTTP status for callers/UI.

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

/**
 * The field-level reasons behind a `validation_error`, one line each — zod issues
 * (`{ path, message }`) or Fastify's AJV list (`{ instancePath, message }`). Without
 * them "Request failed schema validation" names no field at all.
 */
export function validationIssues(err: unknown): string[] {
  if (!isApiError(err)) return [];
  const raw = err.details?.issues;
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).map((i) => {
    const issue = (i ?? {}) as { path?: unknown; instancePath?: unknown; message?: unknown };
    const path = Array.isArray(issue.path)
      ? issue.path.join(".")
      : typeof issue.instancePath === "string"
        ? issue.instancePath.replace(/^\//, "").replace(/\//g, ".")
        : "";
    const message = typeof issue.message === "string" ? issue.message : "invalid";
    return path ? `${path}: ${message}` : message;
  });
}

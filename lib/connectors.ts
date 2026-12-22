// Bridge between the settings connector forms (flat FormValues) and the API
// data-source shape (slug/name/type/config/secrets).
//
// The backend validates `config` against a strict per-type zod object and
// `secrets` against the type's declared `secretKeys`. SECRET_KEYS below is the
// single place to adjust if the registry's key names change — everything not
// listed here is sent as `config`.

import { DEFAULT_FORMS, type ConnectorType, type FormValues } from "./data-sources";
import type {
  CreateSourceInput,
  SecretWrites,
  Source,
  UpdateSourceInput,
} from "@/lib/api/endpoints/data-sources";

/** FormValues keys stored as secrets; all other filled keys go to `config`. */
export const SECRET_KEYS: Record<ConnectorType, readonly string[]> = {
  elasticsearch: ["password", "apiKey"],
  postgresql: ["password"],
  mysql: ["password"],
  mariadb: ["password"],
  cockroachdb: ["password"],
  timescaledb: ["password"],
  mssql: ["password"],
  oracle: ["password"],
  firebird: ["password"],
  sql_account: ["password"],
  mongodb: ["uri", "password"],
  bearer: ["token"],
  google_drive: ["serviceAccountJson"],
  aws_s3: ["accessKeyId", "secretAccessKey", "sessionToken"],
  cloudflare_r2: ["accessKeyId", "secretAccessKey"],
  minio: ["accessKeyId", "secretAccessKey"],
  supabase: ["anonKey", "serviceRoleKey", "databaseUrl", "password"],
  telegram: ["botToken", "webhookSecretToken"],
  email_smtp: ["password"],
  resend: ["apiKey"],
  slack: ["botToken", "webhookUrl", "signingSecret"],
  whatsapp: ["accessToken", "phoneNumberId", "appSecret"],
  teams: ["webhookUrl", "securityToken"],
  pagerduty: ["routingKey"],
  apache_fineract: ["username", "password", "clientId", "clientSecret", "accessToken"],
  jira: ["apiToken", "personalAccessToken"],
  notion: ["integrationToken"],
  clickup: ["apiToken"],
};

const FORM_TYPES = new Set<ConnectorType>(Object.keys(DEFAULT_FORMS) as ConnectorType[]);

/** Does the settings UI have a form for this (API) connector type? */
export function isFormConnector(type: string): type is ConnectorType {
  return FORM_TYPES.has(type as ConnectorType);
}

/** slug per backend rule: `^[a-z0-9][a-z0-9-]*$`, ≤64 chars. */
export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || "source";
}

function splitValues(type: ConnectorType, values: FormValues) {
  const secretKeys = new Set(SECRET_KEYS[type]);
  const config: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value == null || value === "") continue;
    if (secretKeys.has(key)) secrets[key] = value;
    else config[key] = value;
  }
  return { config, secrets };
}

export function toCreateInput(name: string, type: ConnectorType, values: FormValues): CreateSourceInput {
  const { config, secrets } = splitValues(type, values);
  return { slug: slugify(name), name: name.trim(), type, config, secrets };
}

export function toUpdateInput(name: string, type: ConnectorType, values: FormValues): UpdateSourceInput {
  const { config, secrets } = splitValues(type, values);
  // Notion's property roles and ClickUp's case-link fields are saved from the
  // Create dialog against the live schema. This form never edits them, so it must
  // not send back the copy it loaded — PATCH merges, and omitting the key keeps
  // whatever is stored now.
  if (type === "notion") delete config.roles;
  if (type === "clickup") delete config.caseLinkFields;
  // same for the sync settings and the registered webhook id, which the sync panel owns
  if (type === "jira" || type === "notion" || type === "clickup") {
    delete config.sync;
    delete config.webhookId;
  }
  // Only non-empty secret fields are sent (replace); blank ones are omitted so
  // the stored value is kept (PATCH semantics).
  return { name: name.trim(), config, secrets: secrets as SecretWrites };
}

/** Pre-save test payload (secrets are plain strings, never persisted). */
export function toTestConfig(type: ConnectorType, values: FormValues) {
  const { config, secrets } = splitValues(type, values);
  return { type, config, secrets };
}

/** Rebuild editable form values from a persisted source (secrets stay blank). */
export function toFormValues(source: Source): FormValues {
  const type = source.type;
  const base: FormValues = isFormConnector(type) ? { ...DEFAULT_FORMS[type] } : {};
  for (const [key, value] of Object.entries(source.config ?? {})) {
    base[key] = value == null ? "" : String(value);
  }
  return base;
}

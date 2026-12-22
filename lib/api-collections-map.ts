// Maps backend API-builder collection DTOs (lib/api/endpoints/api-builder) to the
// UI editing shapes in lib/api-collections, and helpers to build new backend
// items for wholesale putItems updates. Keeps the request/builder pages and the
// sidebar working off a single UI model while persistence stays backend-driven.

import type {
  ApiCollection as ApiCollectionDto,
  CollectionItem as ApiItemDto,
} from "@/lib/api/endpoints/api-builder";
import {
  newApiRequest,
  type ApiCollection,
  type ApiFolder,
  type ApiRequest,
  type HttpMethod,
} from "@/lib/api-collections";

// ── Backend → UI ────────────────────────────────────────────────────────────

/** Non-folder collection items (http | sql). */
type LeafItem = Exclude<ApiItemDto, { type: "folder" }>;

const UI_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
function coerceMethod(m: string): HttpMethod {
  return (UI_METHODS as string[]).includes(m) ? (m as HttpMethod) : "GET";
}

export function apiItemToRequest(item: LeafItem): ApiRequest {
  if (item.type === "sql") {
    return newApiRequest({
      id: item.id,
      name: item.name,
      method: "GET",
      url: "",
      source: "sql",
      sql: { datasourceId: item.datasourceId, query: item.query ?? "" },
    });
  }
  // http
  return newApiRequest({
    id: item.id,
    name: item.name,
    method: coerceMethod(item.method),
    url: item.url ?? "",
    source: "http",
    params: (item.query ?? []).map((kv) => ({ key: kv.name, value: kv.value, enabled: kv.enabled !== false })),
    headers: (item.headers ?? []).map((kv) => ({ key: kv.name, value: kv.value, enabled: kv.enabled !== false })),
    // An item stored before bodyMode existed carries only the string, and reads
    // back as raw text the way it always has.
    body: {
      mode: item.bodyMode ?? (item.body ? "raw" : "none"),
      content: item.body ?? "",
      ...(item.bodyForm
        ? { form: item.bodyForm.map((kv) => ({ key: kv.name, value: kv.value, enabled: kv.enabled !== false })) }
        : {}),
    },
    auth: item.auth ?? { type: "none" },
    postResponse: item.postResponse,
  });
}

/** Flatten a folder's children into a flat request list (nested folders inlined). */
function flattenChildren(children: ApiItemDto[]): ApiRequest[] {
  const out: ApiRequest[] = [];
  for (const c of children) {
    if (c.type === "folder") out.push(...flattenChildren(c.children));
    else out.push(apiItemToRequest(c));
  }
  return out;
}

export function apiCollectionToUi(col: ApiCollectionDto): ApiCollection {
  return {
    id: col.id,
    name: col.name,
    items: col.items.map((i): ApiFolder | ApiRequest =>
      i.type === "folder"
        ? { id: i.id, type: "folder", name: i.name, requests: flattenChildren(i.children) }
        : apiItemToRequest(i),
    ),
  };
}

export function apiCollectionsToUi(cols: ApiCollectionDto[]): ApiCollection[] {
  return cols.map(apiCollectionToUi);
}

// ── UI request → backend item ────────────────────────────────────────────────

export function requestToApiItem(req: ApiRequest): ApiItemDto {
  if (req.source === "sql" && req.sql) {
    return {
      type: "sql",
      id: req.id,
      name: req.name,
      datasourceId: req.sql.datasourceId,
      query: req.sql.query,
    };
  }
  return {
    type: "http",
    id: req.id,
    name: req.name,
    method: coerceMethod(req.method),
    url: req.url,
    headers: req.headers.map((kv) => ({ name: kv.key, value: kv.value, enabled: kv.enabled })),
    query: req.params.map((kv) => ({ name: kv.key, value: kv.value, enabled: kv.enabled })),
    body: req.body.mode === "none" ? undefined : req.body.content,
    bodyMode: req.body.mode,
    bodyForm: req.body.form?.map((kv) => ({ name: kv.key, value: kv.value, enabled: kv.enabled })),
    auth: toItemAuth(req.auth),
    postResponse: req.postResponse,
  };
}

/** Map a UI RequestAuth (loose optionals) to the persisted ItemAuth union. */
export function toItemAuth(auth: ApiRequest["auth"]): Extract<ApiItemDto, { type: "http" }>["auth"] {
  switch (auth.type) {
    case "bearer":
      return { type: "bearer", token: auth.token ?? "" };
    case "basic":
      return { type: "basic", username: auth.username ?? "", password: auth.password ?? "" };
    case "apiKey":
      return { type: "apiKey", key: auth.key ?? "", value: auth.value ?? "", in: auth.in ?? "header" };
    case "oauth2":
      return {
        type: "oauth2",
        accessToken: auth.accessToken,
        tokenUrl: auth.tokenUrl,
        clientId: auth.clientId,
        clientSecret: auth.clientSecret,
        scope: auth.scope,
      };
    default:
      return { type: "none" };
  }
}

export function newFolderItem(id: string, name: string): Extract<ApiItemDto, { type: "folder" }> {
  return { type: "folder", id, name, children: [] };
}

export function newHttpItem(id: string, name: string, method: HttpMethod): Extract<ApiItemDto, { type: "http" }> {
  return { type: "http", id, name, method, url: "", headers: [], query: [], auth: { type: "none" } };
}

/** Return a new items array with `item` appended at root or inside a folder by id. */
export function appendItem(items: ApiItemDto[], folderId: string | null, item: ApiItemDto): ApiItemDto[] {
  if (!folderId) return [...items, item];
  return items.map((it) =>
    it.type === "folder" && it.id === folderId ? { ...it, children: [...it.children, item] } : it,
  );
}

/** Replace an existing item (by id) anywhere in the tree, or append at root if absent. */
export function upsertItem(items: ApiItemDto[], item: ApiItemDto): ApiItemDto[] {
  let found = false;
  const walk = (list: ApiItemDto[]): ApiItemDto[] =>
    list.map((it) => {
      if (it.id === item.id) {
        found = true;
        return item;
      }
      if (it.type === "folder") return { ...it, children: walk(it.children) };
      return it;
    });
  const next = walk(items);
  return found ? next : [...next, item];
}

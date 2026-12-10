"use client";

// BURPSUITE Phase 6 — the repeater: one request, edited by hand and sent to an
// approved target, with every send kept so two answers can be compared. The
// server refuses what the target's scope does not cover; this screen says so
// before the button is pressed.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { FilePlus2, Loader2, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Meta, Notice, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { queryKeys } from "@/hooks/api/queryKeys";
import {
  useDeleteSecurityExchange,
  useReplaySecurityExchange,
  useSecurityExchange,
  useSecurityExchangeHistory,
  useSecurityRole,
  useSecuritySettings,
  useSendSecurityRequest,
} from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityExchange, SecurityMethod, SecurityTarget } from "@/lib/api/endpoints/security";
import { cn } from "@/lib/utils";
import { ExchangeDiff } from "./ExchangeDiff";
import { ExchangeFindingDialog } from "./ExchangeFindingDialog";
import { AUTH_LABEL, EXCHANGE_SOURCE_LABEL, HttpStatusPill, METHODS, REDACTED, bytes, when } from "./shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

const BODYLESS: SecurityMethod[] = ["GET", "HEAD"];
/** Set by the platform on every send; showing them in the editor would suggest they can be changed. */
const OWN_HEADERS = /^(x-ibrahim-security-.*|user-agent|accept)$/;

interface Draft {
  method: SecurityMethod;
  path: string;
  headers: string;
  body: string;
  /** what the stored request held that redaction removed, and a replay will not carry */
  dropped: string[];
}

/** The stored request as an editable draft: what would be sent if nothing were changed. */
function draftOf(target: SecurityTarget, exchange: SecurityExchange | null): Draft {
  if (!exchange) return { method: "GET", path: "/", headers: "", body: "", dropped: [] };
  const dropped: string[] = [];
  const url = new URL(exchange.url);
  for (const [name, value] of [...url.searchParams.entries()]) {
    if (value.includes(REDACTED)) {
      url.searchParams.delete(name);
      dropped.push(`?${name}`);
    }
  }
  const prefix = new URL(target.baseUrl).pathname.replace(/\/+$/, "");
  const path = (url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname) || "/";
  const headers: string[] = [];
  for (const [name, value] of Object.entries(exchange.request.headers)) {
    if (value.includes(REDACTED)) dropped.push(name);
    else if (!OWN_HEADERS.test(name)) headers.push(`${name}: ${value}`);
  }
  const method = (METHODS as string[]).includes(exchange.method) ? (exchange.method as SecurityMethod) : "GET";
  return { method, path: `${path}${url.search}`, headers: headers.join("\n"), body: exchange.request.body ?? "", dropped };
}

/** `name: value` lines → headers, and the lines that are not one. */
function parseHeaders(text: string): { headers: Record<string, string>; bad: string[] } {
  const headers: Record<string, string> = {};
  const bad: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const at = line.indexOf(":");
    const name = at > 0 ? line.slice(0, at).trim() : "";
    if (!name || /\s/.test(name)) bad.push(line.trim());
    else headers[name] = line.slice(at + 1).trim();
  }
  return { headers, bad };
}

/** JSON laid out for reading; anything else as it came. */
function pretty(body: string): string {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return body;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return body;
  }
}

function Headers({ headers }: { headers: Record<string, string> }) {
  const entries = Object.entries(headers);
  if (entries.length === 0) return <p className="text-xs text-fg-subtle">No headers.</p>;
  return (
    <dl className="space-y-0.5 font-mono text-[11px]">
      {entries.map(([name, value]) => (
        <div key={name} className="grid grid-cols-[minmax(0,190px)_1fr] gap-x-3">
          <dt className="truncate text-fg-subtle">{name}</dt>
          <dd className={cn("min-w-0 break-all", value.includes(REDACTED) ? "text-fg-subtle" : "text-muted-foreground")}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Code = ({ children }: { children: string }) => (
  <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{children}</pre>
);

type Tab = "response" | "request" | "compare" | "sends";

function Editor({ target, exchange, onSelect }: { target: SecurityTarget; exchange: SecurityExchange | null; onSelect: (id: string | null) => void }) {
  const qc = useQueryClient();
  const { canWrite, canApprove } = useSecurityRole();
  const settings = useSecuritySettings();
  const send = useSendSecurityRequest();
  const replay = useReplaySecurityExchange();
  const remove = useDeleteSecurityExchange();
  const history = useSecurityExchangeHistory(exchange?.id);

  const initial = useMemo(() => draftOf(target, exchange), [target, exchange]);
  const [method, setMethod] = useState<SecurityMethod>(initial.method);
  const [path, setPath] = useState(initial.path);
  const [headersText, setHeadersText] = useState(initial.headers);
  const [body, setBody] = useState(initial.body);
  const [useCredential, setUseCredential] = useState(false);
  const [production, setProduction] = useState(false);
  const [tab, setTab] = useState<Tab>("response");
  const [against, setAgainst] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);

  const parsed = parseHeaders(headersText);
  const takesBody = !BODYLESS.includes(method);
  const isProduction = target.environment === "production";
  const productionOff = isProduction && settings.data?.allowProductionActive === false;
  const pending = send.isPending || replay.isPending;

  // every reason the server would refuse, said before the request is made
  const blocked = !canWrite
    ? "Only an editor can send requests."
    : target.approvalStatus !== "approved"
      ? `${target.name} is ${target.approvalStatus}. A workspace admin approves a target before anything is sent to it.`
      : !target.scope.allowedMethods.includes(method)
        ? `${method} is not in this target's scope (${target.scope.allowedMethods.join(", ")}). Widening the scope needs a new approval.`
        : !path.startsWith("/")
          ? "The path starts with “/” — it is appended to the target's base URL."
          : parsed.bad.length > 0
            ? `Not a header: ${parsed.bad[0]}`
            : productionOff
              ? `This is a production target, and this workspace does not allow requests to production. ${canApprove ? "You can allow it" : "A workspace admin can allow it"} under Security → Targets → Settings.`
              : null;

  const submit = () => {
    const request = {
      method,
      path,
      headers: parsed.headers,
      body: takesBody && body !== "" ? body : null,
      auth: useCredential ? ("profile" as const) : ("none" as const),
      ...(isProduction ? { confirmProduction: production } : {}),
    };
    const done = {
      onSuccess: (sent: SecurityExchange) => {
        qc.setQueryData(queryKeys.securityExchange(sent.id), sent);
        if (sent.error) toast.error(sent.error);
        onSelect(sent.id);
      },
      onError: (err: unknown) => toast.error(message(err, "The request was not sent")),
    };
    if (exchange) replay.mutate({ id: exchange.id, body: request }, done);
    else send.mutate({ targetId: target.id, ...request }, done);
  };

  const chain = history.data?.items ?? [];
  const position = exchange ? chain.findIndex((e) => e.id === exchange.id) : -1;
  const compareTo = against ?? exchange?.parentId ?? (position > 0 ? chain[position - 1]!.id : null);
  const others = chain.filter((e) => e.id !== exchange?.id);
  const response = exchange?.response ?? null;

  return (
    <div className="space-y-4 p-3 sm:p-4">
      {/* ---- the request ---- */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Select value={method} onValueChange={(v) => v && setMethod(v as SecurityMethod)}>
            <SelectTrigger className="h-8 w-[104px] shrink-0 font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METHODS.map((m) => (
                <SelectItem key={m} value={m} className="font-mono text-xs">
                  {m}
                  {!target.scope.allowedMethods.includes(m) && <span className="ml-1.5 font-sans text-fg-subtle">not in scope</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex h-8 min-w-0 flex-1 items-center rounded-lg border border-input bg-transparent font-mono text-xs dark:bg-input/30">
            <span className="max-w-[45%] shrink-0 truncate pl-2.5 text-fg-subtle" title={target.baseUrl}>
              {target.baseUrl}
            </span>
            <Input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && !blocked && !pending && submit()}
              className="h-full flex-1 border-0 bg-transparent px-1 font-mono text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
              spellCheck={false}
              aria-label="Path and query"
            />
          </div>
          <Button size="sm" className="h-8 shrink-0 text-xs" onClick={submit} disabled={!!blocked || pending || (isProduction && !production)}>
            {pending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Send className="mr-1.5 size-3.5" />}
            Send
          </Button>
        </div>

        <div className={cn("grid gap-2", takesBody && "md:grid-cols-2")}>
          <div className="space-y-1">
            <p className="text-[11px] text-fg-subtle">Headers — one per line, name: value</p>
            <Textarea value={headersText} onChange={(e) => setHeadersText(e.target.value)} rows={4} spellCheck={false} className="min-h-24 font-mono text-xs md:text-xs" placeholder="content-type: application/json" />
          </div>
          {takesBody && (
            <div className="space-y-1">
              <p className="text-[11px] text-fg-subtle">Body</p>
              <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} spellCheck={false} className="min-h-24 font-mono text-xs md:text-xs" />
            </div>
          )}
        </div>

        <label className={cn("flex items-start gap-2 text-xs", target.authProfile.hasSecret ? "cursor-pointer text-muted-foreground" : "text-fg-subtle")}>
          <input
            type="checkbox"
            className="mt-0.5 size-3.5 shrink-0 accent-primary"
            checked={useCredential}
            disabled={!target.authProfile.hasSecret}
            onChange={(e) => setUseCredential(e.target.checked)}
          />
          <span>
            {target.authProfile.hasSecret
              ? `Sign in with the target's stored credential (${AUTH_LABEL[target.authProfile.kind].toLowerCase()}). It is added when the request is sent and never shown or stored here.`
              : "This target has no stored credential, so requests are sent unauthenticated. Add one on the target to sign in."}
          </span>
        </label>

        {initial.dropped.length > 0 && (
          <p className="text-xs text-fg-subtle">
            Not carried over, because they were removed when this request was stored: <span className="font-mono">{initial.dropped.join(", ")}</span>.
          </p>
        )}
        {blocked && <Notice tone={productionOff ? "error" : "warn"}>{blocked}</Notice>}
        {!blocked && isProduction && (
          <Notice tone="warn">
            <label className="flex cursor-pointer items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={production} onChange={(e) => setProduction(e.target.checked)} />
              <span>This is a production target. I understand each request goes to a live system serving real users.</span>
            </label>
          </Notice>
        )}
        <p className="text-[11px] text-fg-subtle">
          One request per send, at most {target.rateLimits.requestsPerSecond} a second. Redirects are recorded, never followed. Each request carries an
          id that ties it to what is stored here.
        </p>
      </div>

      {/* ---- what came back ---- */}
      {exchange && (
        <div className="border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <HttpStatusPill status={exchange.status} />
            <Meta
              parts={[
                EXCHANGE_SOURCE_LABEL[exchange.source] ?? exchange.source,
                exchange.durationMs != null ? `${exchange.durationMs} ms` : null,
                response ? bytes(response.body.length) : null,
                when(exchange.occurredAt),
                chain.length > 1 ? `send ${position + 1} of ${chain.length}` : null,
              ].filter(Boolean)}
            />
            <div className="ml-auto flex items-center gap-1">
              {exchange.findingId ? (
                <Link href={`/security/findings?finding=${exchange.findingId}`} className="px-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
                  Finding on file
                </Link>
              ) : (
                canWrite && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setFiling(true)}>
                    <FilePlus2 className="mr-1.5 size-3.5" />
                    File a finding
                  </Button>
                )
              )}
              {canWrite && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  aria-label="Delete this exchange"
                  disabled={remove.isPending}
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: "Delete this exchange from the history?",
                        description: "The captured request and its response are removed from the history.",
                        confirmLabel: "Delete exchange",
                        tone: "danger",
                      }))
                    )
                      return;
                    remove.mutate(exchange.id, { onSuccess: () => onSelect(null), onError: (err) => toast.error(message(err, "Could not delete the exchange")) });
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-1.5" role="tablist">
            {(
              [
                ["response", "Response"],
                ["request", "Request as sent"],
                ["compare", "Compare"],
                ["sends", `Sends${chain.length > 1 ? ` ${chain.length}` : ""}`],
              ] as Array<[Tab, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={cn("rounded-md px-2 py-1 text-xs transition-colors", tab === value ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground")}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-3">
            {tab === "response" &&
              (response ? (
                <>
                  <Code>{response.body ? pretty(response.body) : "(empty body)"}</Code>
                  {response.bodyTruncated && <p className="text-[11px] text-fg-subtle">Only the start of the body was read and kept.</p>}
                  <Headers headers={response.headers} />
                </>
              ) : (
                <Notice tone={exchange.error ? "error" : "neutral"}>{exchange.error ?? "The browser recorded no response for this request."}</Notice>
              ))}

            {tab === "request" && (
              <>
                <p className="break-all font-mono text-xs text-foreground">
                  <span className="text-fg-subtle">{exchange.method} </span>
                  {exchange.url}
                </p>
                <Headers headers={exchange.request.headers} />
                {exchange.request.body && <Code>{pretty(exchange.request.body)}</Code>}
                <p className="text-[11px] text-fg-subtle">Credentials are removed before a request is stored, so this is evidence and not a copy of a session.</p>
              </>
            )}

            {tab === "compare" &&
              (others.length === 0 ? (
                <p className="text-xs text-fg-subtle">Nothing to compare with yet. Change the request above and send it — every send of it is kept.</p>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-fg-subtle">Against</span>
                    <Select value={compareTo ?? ""} onValueChange={(v) => v && setAgainst(v)}>
                      <SelectTrigger className="h-8 w-72 text-xs">
                        <SelectValue placeholder="Choose a send">
                          {(v: string) => {
                            const i = chain.findIndex((e) => e.id === v);
                            return i < 0 ? "Choose a send" : `Send ${i + 1} · ${chain[i]!.status ?? "no answer"} · ${when(chain[i]!.occurredAt)}`;
                          }}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {others.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            Send {chain.indexOf(e) + 1} · {e.status ?? "no answer"} · {when(e.occurredAt)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {compareTo && <ExchangeDiff id={exchange.id} against={compareTo} />}
                </>
              ))}

            {tab === "sends" && (
              <ul className="divide-y divide-border rounded-md border border-border">
                {chain.map((e, i) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(e.id)}
                      className={cn("flex w-full items-center gap-3 px-2.5 py-1.5 text-left text-xs hover:bg-elev-2", e.id === exchange.id && "bg-elev-2")}
                    >
                      <span className="w-12 shrink-0 tabular-nums text-fg-subtle">#{i + 1}</span>
                      <HttpStatusPill status={e.status} />
                      <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                        {e.method} {e.path}
                      </span>
                      <span className="shrink-0 tabular-nums text-fg-subtle">{e.durationMs != null ? `${e.durationMs} ms` : "—"}</span>
                      <span className="hidden shrink-0 tabular-nums text-fg-subtle sm:inline">{when(e.occurredAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {filing && exchange && (
        <ExchangeFindingDialog
          exchange={exchange}
          onClose={() => setFiling(false)}
          onFiled={(finding) => {
            setFiling(false);
            qc.setQueryData(queryKeys.securityExchange(exchange.id), { ...exchange, findingId: finding.id });
          }}
        />
      )}
    </div>
  );
}

/** `exchangeId` null = a blank request. Keyed by exchange, so opening another starts from its stored request. */
export function Repeater({ target, exchangeId, onSelect }: { target: SecurityTarget; exchangeId: string | null; onSelect: (id: string | null) => void }) {
  const { data, isLoading, error } = useSecurityExchange(exchangeId);
  if (exchangeId && isLoading) return <p className="p-4 text-xs text-fg-subtle">Loading…</p>;
  if (exchangeId && (error || !data)) return <p className="p-4 text-xs text-error">{message(error, "Could not load the exchange")}</p>;
  if (data && data.targetId !== target.id) return <p className="p-4 text-xs text-error">This exchange belongs to another target.</p>;
  return <Editor key={data?.id ?? "new"} target={target} exchange={data ?? null} onSelect={onSelect} />;
}

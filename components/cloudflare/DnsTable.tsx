"use client";

// DNS records for one zone (CLOUDFLARE.md C1).
//
// Two behaviours here are not ordinary CRUD, and both exist because the platform
// publishes records into this same zone for app domains:
//
//   - a record owned by an app is labelled with the app, and its delete is
//     disabled — removing the domain belongs to the app screen, and deleting it
//     here would leave the app pointing at nothing;
//   - turning the orange cloud on for such a record breaks the HTTP-01 challenge
//     its certificate renews with, so that needs an explicit acknowledgement.
//
// The server enforces both; this file makes them visible before the click rather
// than as a surprise 409.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FilterChips, Frame, Meta, Pill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  useCloudflareDns,
  useCreateDnsRecord,
  useDeleteDnsRecord,
  useUpdateDnsRecord,
} from "@/hooks/api/useCloudflare";
import {
  EDITABLE_DNS_TYPES,
  type CfDnsRecord,
  type CreateDnsInput,
  type EditableDnsType,
} from "@/lib/api/endpoints/cloudflare";
import { Notice } from "@/components/cloudflare/shared";
import { AlertTriangle, Cloud, CloudOff, Loader2, Lock, Pencil, Plus, Search, Trash2 } from "lucide-react";

const TYPE_FILTERS = ["all", "A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA"] as const;

/** TTL 1 means "automatic" everywhere in Cloudflare — never show a bare "1". */
function ttlLabel(ttl: number): string {
  if (ttl === 1) return "Auto";
  if (ttl % 3600 === 0) return `${ttl / 3600}h`;
  if (ttl % 60 === 0) return `${ttl / 60}m`;
  return `${ttl}s`;
}

const TTL_OPTIONS = [
  { value: "1", label: "Auto" },
  { value: "60", label: "1 minute" },
  { value: "300", label: "5 minutes" },
  { value: "1800", label: "30 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "86400", label: "1 day" },
];

export function DnsTable({
  accountId,
  zoneId,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  /** Frame breadcrumb; defaults to `cloudflare / dns`. */
  crumbs?: ReactNode[];
}) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string>("all");

  const query = useCloudflareDns(accountId, zoneId, {
    search: search.trim() || undefined,
    type: type === "all" ? undefined : type,
  });

  const [editing, setEditing] = useState<CfDnsRecord | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<CfDnsRecord | null>(null);

  const removeM = useDeleteDnsRecord(accountId, zoneId);

  const handleDelete = () => {
    if (!confirmDelete) return;
    removeM.mutate(confirmDelete.id, {
      onSuccess: () => {
        toast.success(`Deleted ${confirmDelete.name}`);
        setConfirmDelete(null);
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not delete the record"),
    });
  };

  return (
    <>
      <Frame
        crumbs={crumbs ?? ["cloudflare", "dns"]}
        right={
          <>
            {query.data && (
              <Meta parts={[`${query.data.total} record${query.data.total === 1 ? "" : "s"}`]} />
            )}
            <Button size="xs" className="gap-1.5" onClick={() => setAdding(true)}>
              <Plus className="h-3 w-3" />
              Add record
            </Button>
          </>
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        {/* Toolbar */}
        <FilterChips
          options={TYPE_FILTERS.map((t) => ({ value: t, label: t === "all" ? "All" : t }))}
          value={type as (typeof TYPE_FILTERS)[number]}
          onChange={setType}
          className="flex-wrap"
          right={
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name or content"
                className="h-7 w-56 pl-8 text-xs"
              />
            </div>
          }
        />

        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={query.data?.items.length === 0}
          emptyTitle="No records match"
          emptyText="Clear the filter, or add the first record for this zone."
          onRetry={() => query.refetch()}
          className="py-10"
        >
          {query.data && query.data.items.length > 0 && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20 pl-4">type</TableHead>
                    <TableHead>name</TableHead>
                    <TableHead>content</TableHead>
                    <TableHead className="w-20">ttl</TableHead>
                    <TableHead className="w-24">proxy</TableHead>
                    <TableHead className="w-24 pr-4 text-right">actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell className="pl-4">
                        <Pill className="px-2 text-[11px]">{record.type}</Pill>
                      </TableCell>
                      <TableCell className="max-w-[220px]">
                        <div className="truncate text-[13px] text-foreground">{record.name}</div>
                        {record.managedBy && (
                          <Link
                            href={`/apps/${record.managedBy.appId}/domains`}
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            published for an app domain
                          </Link>
                        )}
                        {!record.editable && !record.managedBy && (
                          <span className="text-[11px] text-fg-subtle">
                            read-only — edit this type in Cloudflare
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[280px]">
                        <span className="line-clamp-2 break-all text-xs text-muted-foreground">
                          {record.content}
                          {record.priority !== null && ` (priority ${record.priority})`}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums text-xs text-muted-foreground">
                        {ttlLabel(record.ttl)}
                      </TableCell>
                      <TableCell>
                        {record.proxiable ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-xs",
                              record.proxied ? "text-foreground" : "text-fg-subtle",
                            )}
                          >
                            {record.proxied ? (
                              <Cloud className="h-3.5 w-3.5" />
                            ) : (
                              <CloudOff className="h-3.5 w-3.5" />
                            )}
                            {record.proxied ? "proxied" : "DNS only"}
                          </span>
                        ) : (
                          <span className="text-xs text-fg-subtle">—</span>
                        )}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <div className="flex items-center justify-end gap-0.5">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={!record.editable}
                            title={record.editable ? "Edit" : "This record type is read-only here"}
                            onClick={() => setEditing(record)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-fg-subtle hover:text-error"
                            disabled={!!record.managedBy}
                            title={
                              record.managedBy
                                ? "Remove the domain from its app instead — deleting it here would leave the app pointing at nothing"
                                : "Delete"
                            }
                            onClick={() => setConfirmDelete(record)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {query.data.totalPages > 1 && (
                <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle sm:px-4">
                  Showing {query.data.items.length} of {query.data.total} records. Narrow with the
                  filter above.
                </p>
              )}
            </div>
          )}
        </QueryState>
      </Frame>

      {adding && (
        <RecordDialog
          accountId={accountId}
          zoneId={zoneId}
          record={null}
          onClose={() => setAdding(false)}
        />
      )}
      {editing && (
        <RecordDialog
          accountId={accountId}
          zoneId={zoneId}
          record={editing}
          onClose={() => setEditing(null)}
        />
      )}

      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete DNS record</DialogTitle>
            <DialogDescription>
              {confirmDelete && (
                <>
                  <span className="text-foreground">
                    {confirmDelete.type} {confirmDelete.name}
                  </span>{" "}
                  will stop resolving as soon as caches expire. This cannot be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={removeM.isPending} onClick={handleDelete}>
              {removeM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Create / edit ───────────────────────────────────────────────────────────

function RecordDialog({
  accountId,
  zoneId,
  record,
  onClose,
}: {
  accountId: string;
  zoneId: string;
  record: CfDnsRecord | null;
  onClose: () => void;
}) {
  const createM = useCreateDnsRecord(accountId, zoneId);
  const updateM = useUpdateDnsRecord(accountId, zoneId);

  const [type, setType] = useState<EditableDnsType>(
    (record?.type as EditableDnsType) ?? "A",
  );
  const [name, setName] = useState(record?.name ?? "");
  const [content, setContent] = useState(record?.content ?? "");
  const [ttl, setTtl] = useState(String(record?.ttl ?? 1));
  const [proxied, setProxied] = useState(record?.proxied ?? false);
  const [priority, setPriority] = useState(String(record?.priority ?? 10));
  const [comment, setComment] = useState(record?.comment ?? "");
  const [ackAcme, setAckAcme] = useState(false);

  const proxiable = type === "A" || type === "AAAA" || type === "CNAME";
  const pending = createM.isPending || updateM.isPending;
  const canSave = name.trim().length > 0 && content.trim().length > 0 && !pending;

  // The whole reason this dialog knows about apps: turning the proxy on for a
  // platform-published record stops its certificate renewing, weeks later.
  const breaksAcme =
    !!record?.managedBy &&
    proxied &&
    !record.proxied &&
    record.managedBy.acmeState !== "none" &&
    record.managedBy.acmeState !== "unsupported";

  const submit = () => {
    if (!canSave) return;
    const body: CreateDnsInput = {
      type,
      name: name.trim(),
      content: content.trim(),
      ttl: proxied ? 1 : Number(ttl),
      proxied,
      ...(type === "MX" ? { priority: Number(priority) } : {}),
      ...(comment.trim() ? { comment: comment.trim() } : {}),
    };

    const onSuccess = () => {
      toast.success(record ? `Updated ${body.name}` : `Created ${body.name}`);
      onClose();
    };
    const onError = (err: unknown) =>
      toast.error(isApiError(err) ? err.message : "Could not save the record");

    if (record) {
      updateM.mutate(
        { recordId: record.id, body: { ...body, acknowledgeProxyBreaksAcme: ackAcme || undefined } },
        { onSuccess, onError },
      );
    } else {
      createM.mutate(body, { onSuccess, onError });
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{record ? "Edit DNS record" : "Add DNS record"}</DialogTitle>
          <DialogDescription>
            Changes reach Cloudflare immediately and propagate as caches expire.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Type</Label>
              <Select
                value={type}
                onValueChange={(v) => setType((v as EditableDnsType) ?? "A")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EDITABLE_DNS_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="api.example.com"
                className="text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">
              {type === "CNAME" ? "Target" : type === "TXT" ? "Value" : "Content"}
            </Label>
            <Input
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                type === "A"
                  ? "203.0.113.10"
                  : type === "CNAME"
                    ? "origin.example.com"
                    : type === "MX"
                      ? "mail.example.com"
                      : "value"
              }
              className="tabular-nums text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">TTL</Label>
              <Select value={ttl} onValueChange={(v) => setTtl(v ?? "1")} disabled={proxied}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TTL_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {proxied && (
                <p className="text-[11px] text-fg-subtle">
                  Cloudflare manages TTL for proxied records.
                </p>
              )}
            </div>
            {type === "MX" && (
              <div className="space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Priority</Label>
                <Input
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  type="number"
                  className="tabular-nums text-sm"
                />
              </div>
            )}
          </div>

          {proxiable && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-elev-2 px-3 py-2.5">
              <input
                type="checkbox"
                checked={proxied}
                onChange={(e) => setProxied(e.target.checked)}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-[13px] text-foreground">Proxy through Cloudflare</span>
                <span className="block text-[11px] text-fg-subtle">
                  Hides the origin IP and applies caching and WAF. The origin IP stays visible when off.
                </span>
              </span>
            </label>
          )}

          {breaksAcme && (
            <Notice tone="warn" icon={<AlertTriangle />}>
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={ackAcme}
                  onChange={(e) => setAckAcme(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium">This will stop the certificate renewing</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {record?.managedBy?.domain} is certified through an HTTP-01 challenge answered by
                    the origin. Proxied, Cloudflare answers instead and the renewal fails — silently,
                    weeks from now. Tick to proceed anyway.
                  </span>
                </span>
              </label>
            </Notice>
          )}

          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Comment (optional)</Label>
            <Input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="why this record exists"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSave || (breaksAcme && !ackAcme)} onClick={submit}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {record ? "Save changes" : "Create record"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

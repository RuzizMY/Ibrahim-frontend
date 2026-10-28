"use client";

// PLAN_10 Phase 1 — customer profile: identity, contacts and case history.
import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, LifeBuoy, Mail, Phone, Plus, Trash2, Users } from "lucide-react";
import { Frame, Meta, Panel, Pill, StatusDot } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import {
  useAddSupportContact,
  useDeleteSupportContact,
  useSupportCases,
  useSupportCustomer,
} from "@/hooks/api/useSupport";
import {
  CaseStatusBadge,
  PriorityBadge,
  STATUS_TONE,
  timeAgo,
  useWorkspaceSlug,
} from "@/components/support/shared";

export default function SupportCustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const customer = useSupportCustomer(id);
  const cases = useSupportCases({ customerId: id, limit: 50 });
  const addContact = useAddSupportContact();
  const deleteContact = useDeleteSupportContact();

  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  const cust = customer.data;
  const slug = useWorkspaceSlug();

  const createContact = async () => {
    if (!contactName.trim()) return;
    try {
      await addContact.mutateAsync({
        customerId: id,
        body: { name: contactName.trim(), email: contactEmail.trim() || null },
      });
      setContactName("");
      setContactEmail("");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to add contact");
    }
  };

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <QueryState
        isLoading={customer.isLoading}
        isError={customer.isError}
        error={customer.error}
        onRetry={() => customer.refetch()}
      >
        {cust && (
          <>
            <div className="pb-3">
              <Link
                href="/support/customers"
                className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" />
                Customers
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-semibold tracking-tight">{cust.name}</h1>
                <Pill className={cust.tier === "enterprise" ? "text-foreground" : undefined}>{cust.tier}</Pill>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-4 text-[13px] text-muted-foreground">
                {cust.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="size-3.5 text-fg-subtle" />
                    {cust.email}
                  </span>
                )}
                {cust.phone && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Phone className="size-3.5 text-fg-subtle" />
                    {cust.phone}
                  </span>
                )}
                {cust.company && <span>{cust.company}</span>}
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-3">
              <Frame
                className="lg:col-span-2"
                crumbs={[slug, "support", cust.name, "cases"]}
                right={<Meta parts={[cases.data ? `${cases.data.items.length} cases` : null]} />}
              >
                <QueryState
                  isLoading={cases.isLoading}
                  isError={cases.isError}
                  error={cases.error}
                  isEmpty={(cases.data?.items.length ?? 0) === 0}
                  emptyIcon={LifeBuoy}
                  emptyTitle="No cases"
                  emptyText="This customer has not opened any cases."
                  onRetry={() => cases.refetch()}
                >
                  <ul className="-mx-1">
                    {(cases.data?.items ?? []).map((c) => (
                      <li key={c.id}>
                        <Link
                          href={`/support/cases/${c.id}`}
                          className="group flex h-[52px] items-center gap-3 rounded-md px-2 transition-colors duration-200 hover:bg-elev-3"
                        >
                          <StatusDot status={STATUS_TONE[c.status] ?? "neutral"} />
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2">
                              <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{c.key}</span>
                              <span className="truncate text-[13px] text-foreground transition-colors group-hover:text-primary">
                                {c.title}
                              </span>
                            </p>
                            <Meta className="block truncate" parts={[`opened ${timeAgo(c.createdAt)}`]} />
                          </div>
                          <PriorityBadge priority={c.priority} className="hidden sm:inline-flex" />
                          <CaseStatusBadge status={c.status} className="shrink-0" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </QueryState>
              </Frame>

              <div className="space-y-3">
                <Panel title="Contacts" icon={<Users />} meta={cust.contacts?.length ?? 0}>
                  <ul className="-mx-1">
                    {(cust.contacts ?? []).map((ct) => (
                      <li
                        key={ct.id}
                        className="group flex items-center justify-between gap-2 rounded-md px-1 py-1.5 transition-colors hover:bg-elev-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs text-foreground">{ct.name}</p>
                          <p className="truncate text-[11px] text-fg-subtle">{ct.email ?? ct.phone ?? ct.role ?? ""}</p>
                        </div>
                        <button
                          onClick={() =>
                            void deleteContact
                              .mutateAsync(ct.id)
                              .catch((err) =>
                                toast.error(isApiError(err) ? err.message : "Delete failed"),
                              )
                          }
                          className="opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5 text-fg-subtle hover:text-error" />
                        </button>
                      </li>
                    ))}
                    {(cust.contacts?.length ?? 0) === 0 && (
                      <li className="px-1 text-[13px] text-muted-foreground">No contacts yet.</li>
                    )}
                  </ul>
                  <div className="mt-3 space-y-2 border-t border-border pt-3">
                    <Input
                      className="h-8 text-[13px]"
                      placeholder="Contact name"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                    />
                    <div className="flex items-center gap-2">
                      <Input
                        className="h-8 text-[13px]"
                        placeholder="Email (optional)"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                      <Button size="sm" variant="outline" onClick={() => void createContact()}>
                        <Plus className="size-4" />
                      </Button>
                    </div>
                  </div>
                </Panel>

                {cust.notes && (
                  <Panel title="Notes">
                    <p className="whitespace-pre-wrap text-[13px] text-muted-foreground">{cust.notes}</p>
                  </Panel>
                )}
              </div>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}

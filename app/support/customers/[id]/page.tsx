"use client";

// PLAN_10 Phase 1 — customer profile: identity, contacts and case history.
import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, LifeBuoy, Mail, Phone, Plus, Trash2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  timeAgo,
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
    <div className="p-6 space-y-6">
      <QueryState
        isLoading={customer.isLoading}
        isError={customer.isError}
        error={customer.error}
        onRetry={() => customer.refetch()}
      >
        {cust && (
          <>
            <div className="space-y-3">
              <Link
                href="/support/customers"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Customers
              </Link>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h1 className="text-3xl font-bold tracking-tight">{cust.name}</h1>
                    <Badge
                      variant="outline"
                      className={
                        cust.tier === "enterprise"
                          ? "border-primary text-primary"
                          : "border-border/60 text-muted-foreground"
                      }
                    >
                      {cust.tier}
                    </Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                    {cust.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5" />
                        {cust.email}
                      </span>
                    )}
                    {cust.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" />
                        {cust.phone}
                      </span>
                    )}
                    {cust.company && <span>{cust.company}</span>}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <LifeBuoy className="h-4 w-4" />
                    Cases
                  </CardTitle>
                </CardHeader>
                <CardContent>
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
                    <div className="divide-y divide-border/60">
                      {(cases.data?.items ?? []).map((c) => (
                        <Link
                          key={c.id}
                          href={`/support/cases/${c.id}`}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 hover:bg-muted/50 -mx-2 px-2 rounded-md"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-muted-foreground">{c.key}</span>
                              <span className="truncate text-sm font-medium">{c.title}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              opened {timeAgo(c.createdAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <PriorityBadge priority={c.priority} />
                            <CaseStatusBadge status={c.status} />
                          </div>
                        </Link>
                      ))}
                    </div>
                  </QueryState>
                </CardContent>
              </Card>

              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Users className="h-4 w-4" />
                      Contacts
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      {(cust.contacts ?? []).map((ct) => (
                        <div key={ct.id} className="group flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{ct.name}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {ct.email ?? ct.phone ?? ct.role ?? ""}
                            </p>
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
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                          </button>
                        </div>
                      ))}
                      {(cust.contacts?.length ?? 0) === 0 && (
                        <p className="text-sm text-muted-foreground">No contacts yet.</p>
                      )}
                    </div>
                    <div className="space-y-2 border-t border-border/60 pt-3">
                      <Input
                        className="h-8 text-sm"
                        placeholder="Contact name"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-8 text-sm"
                          placeholder="Email (optional)"
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                        />
                        <Button size="sm" variant="outline" onClick={() => void createContact()}>
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {cust.notes && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Notes</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                        {cust.notes}
                      </p>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}

"use client";

// PLAN_10 Phase 1 — customer directory.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, RefreshCw, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useCreateSupportCustomer, useSupportCustomers } from "@/hooks/api/useSupport";
import { Frame, Meta, Pill } from "@/components/ops";
import { SupportHeader, timeAgo, useWorkspaceSlug } from "@/components/support/shared";

export default function SupportCustomersPage() {
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");

  const args = useMemo(() => ({ q: q.trim() || undefined, limit: 100 }), [q]);
  const customers = useSupportCustomers(args);
  const createCustomer = useCreateSupportCustomer();
  const items = customers.data?.items ?? [];
  const slug = useWorkspaceSlug();

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }
    try {
      await createCustomer.mutateAsync({
        name: name.trim(),
        email: email.trim() || null,
        company: company.trim() || null,
      });
      toast.success("Customer created");
      setName("");
      setEmail("");
      setCompany("");
      setCreateOpen(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create customer");
    }
  };

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · customers"
        title="Customers"
        description="External requesters whose cases land in this workspace."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void customers.refetch()}>
              <RefreshCw className={`size-3.5 ${customers.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              New customer
            </Button>
          </>
        }
      />

      <Frame
        crumbs={[slug, "support", "customers"]}
        right={<Meta parts={[customers.isLoading ? null : `${items.length} customers`]} />}
      >
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input
            className="h-9 pl-9 text-[13px]"
            placeholder="Search name, email or company…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <QueryState
          isLoading={customers.isLoading}
          isError={customers.isError}
          error={customers.error}
          isEmpty={items.length === 0}
          emptyIcon={Users}
          emptyTitle="No customers"
          emptyText="Customers are created here or matched from inbound channels."
          onRetry={() => customers.refetch()}
        >
          <div className="-mx-3 overflow-x-auto border-t border-border sm:-mx-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">name</TableHead>
                  <TableHead>email</TableHead>
                  <TableHead>company</TableHead>
                  <TableHead>tier</TableHead>
                  <TableHead className="pr-4 text-right">added</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((cust) => (
                  <TableRow key={cust.id}>
                    <TableCell className="pl-4">
                      <Link
                        href={`/support/customers/${cust.id}`}
                        className="text-[13px] text-foreground transition-colors hover:text-primary"
                      >
                        {cust.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{cust.email ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{cust.company ?? "—"}</TableCell>
                    <TableCell>
                      <Pill className={cust.tier === "enterprise" ? "text-foreground" : undefined}>{cust.tier}</Pill>
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                      {timeAgo(cust.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </QueryState>
      </Frame>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New customer</DialogTitle>
            <DialogDescription>Add an external requester.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Sdn Bhd" />
            </div>
            <div className="space-y-1.5">
              <Label>Email</Label>
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ops@acme.example"
                type="email"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Company</Label>
              <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={createCustomer.isPending}>
              {createCustomer.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

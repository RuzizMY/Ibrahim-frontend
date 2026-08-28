"use client";

// PLAN_10 Phase 1 — customer directory.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, RefreshCw, Search, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { timeAgo } from "@/components/support/shared";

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
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Customers</h1>
          <p className="text-sm text-muted-foreground">
            External requesters whose cases land in this workspace.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void customers.refetch()}>
            <RefreshCw
              className={`mr-1.5 h-3.5 w-3.5 ${customers.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            New customer
          </Button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-9 pl-9 text-sm"
          placeholder="Search name, email or company…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <Card>
        <CardContent className="pt-6">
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead className="text-right">Added</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((cust) => (
                  <TableRow key={cust.id}>
                    <TableCell>
                      <Link
                        href={`/support/customers/${cust.id}`}
                        className="text-sm font-medium hover:text-primary"
                      >
                        {cust.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {cust.email ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {cust.company ?? "—"}
                    </TableCell>
                    <TableCell>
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
                    </TableCell>
                    <TableCell className="text-right text-sm text-muted-foreground">
                      {timeAgo(cust.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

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

"use client";

// Saved tests — the journeys a workspace keeps to run again. Each row leads with
// whether its last result met the goals; the raw figures follow, translated.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Library } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, Frame, PageHeader } from "@/components/ops";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { useLoadTests } from "@/hooks/api/useLoadTests";
import { RunStatusPill, describeLoad, fmtMs, fmtRate } from "@/components/performance/shared";

export default function SavedTestsPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const { data, isLoading, error } = useLoadTests();
  const items = data?.items ?? [];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Saved tests"
        description="Visitor journeys you can run again — before every launch, or after a change."
        empty={!isLoading && !error && items.length === 0}
        actions={
          <Button onClick={() => router.push("/performance/new")} className="cta">
            <FlaskConical className="mr-1.5 size-4" />
            Test an app
          </Button>
        }
      />
      <Frame crumbs={[slug, "load testing", "Saved tests"]} bodyClassName="p-0 space-y-0 sm:p-0">
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load tests"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<Library />}
            title="No saved tests yet"
            description="Test an app once and it is saved here, ready to run again."
            action={
              <Button onClick={() => router.push("/performance/new")} className="cta">
                Test an app
              </Button>
            }
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Test</TableHead>
                <TableHead>Destination</TableHead>
                <TableHead>Simulated traffic</TableHead>
                <TableHead>Last result</TableHead>
                <TableHead className="text-right" title="95 out of every 100 requests finished within this time">
                  Typical worst-case
                </TableHead>
                <TableHead className="text-right">Failed requests</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((test) => (
                <TableRow key={test.id}>
                  <TableCell>
                    <Link href={`/performance/tests/${test.id}`} className="font-medium text-foreground hover:underline">
                      {test.name}
                    </Link>
                    <p className="text-xs text-fg-subtle">
                      {test.definition.environment} ·{" "}
                      {test.mode === "builder"
                        ? `${test.definition.steps.length} step${test.definition.steps.length === 1 ? "" : "s"} per visitor`
                        : "script"}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-[260px] truncate font-mono text-xs text-muted-foreground">
                    {test.definition.target.baseUrl || "—"}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums text-muted-foreground">
                    {test.mode === "builder" ? describeLoad(test.definition.load) : "set by the script"}
                  </TableCell>
                  <TableCell>
                    {test.lastRun ? (
                      <Link href={`/performance/runs/${test.lastRun.id}`} className="inline-flex items-center gap-2">
                        <RunStatusPill status={test.lastRun.status} />
                        <span className="text-xs tabular-nums text-fg-subtle">#{test.lastRun.number}</span>
                      </Link>
                    ) : (
                      <span className="text-xs text-fg-subtle">not tested yet</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{fmtMs(test.lastRun?.summary?.latency.p95)}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{fmtRate(test.lastRun?.summary?.failedRate)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Frame>
    </div>
  );
}

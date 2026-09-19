"use client";

import Image from "next/image";
import {
  Frame,
  KpiRow,
  KpiTile,
  LiveIndicator,
  StatusPill,
  type Status,
} from "@/components/ops";

// The right half is a still of the product, not a marketing photo: the same
// Frame / KPI / row kit the app is built from (STYLING_WEB.md §5), so the first
// screen somebody sees already looks like the one they land on. Every figure
// here is illustrative and says so.
const FEED: { status: Status; label: string; title: string; meta: string; ago: string }[] = [
  { status: "deploy", label: "deploying", title: "checkout-svc v2.14.0 → production", meta: "canary 40% · eu-west-1", ago: "12s" },
  { status: "ok", label: "passed", title: "api-gateway build #1284", meta: "312 tests · 2m 41s", ago: "1m" },
  { status: "error", label: "firing", title: "p95 latency above 800ms on search-svc", meta: "ALR-1093 · 3 hosts", ago: "4m" },
  { status: "info", label: "run", title: "nightly-rollup workflow finished", meta: "18 tasks · 6m 02s", ago: "9m" },
];

function ProductStill() {
  return (
    <Frame
      crumbs={["acme", "production", "overview"]}
      right={<LiveIndicator />}
      className="w-full max-w-xl"
    >
      <KpiRow>
        <KpiTile label="Services healthy" status="ok" value="42" unit="/ 44" />
        <KpiTile label="Deploys today" status="deploy" value="17" />
        <KpiTile label="Error rate" status="warn" value="0.8" unit="%" />
        <KpiTile label="Open alerts" status="error" value="2" />
      </KpiRow>
      <ul className="rounded-lg border border-border bg-elev-2 px-1">
        {FEED.map((row) => (
          <li
            key={row.title}
            className="flex h-[52px] items-center gap-3 border-b border-border px-2.5 last:border-b-0"
          >
            <StatusPill status={row.status} className="w-[74px] shrink-0 justify-center">
              {row.label}
            </StatusPill>
            <div className="min-w-0 flex-1">
              <p className="truncate text-foreground">{row.title}</p>
              <p className="truncate text-[11px] tabular-nums text-fg-subtle">{row.meta}</p>
            </div>
            <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">{row.ago}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

export function AuthSplitLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-background md:grid-cols-2">
      {/* Left — form, on the §8 grid backdrop with one teal glow behind it. */}
      <div className="relative flex flex-col justify-center overflow-hidden px-6 py-10 sm:px-10 lg:px-16">
        <div aria-hidden className="grid-backdrop pointer-events-none absolute inset-0" />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-48 left-1/2 h-[400px] w-[800px] -translate-x-1/2 rounded-full bg-primary/25 opacity-35 blur-[80px]"
        />
        <div className="relative mx-auto w-full max-w-sm space-y-8">
          <div className="flex items-center gap-2.5">
            <Image
              src="/logo_ibrahim.png"
              alt="Ibrahim"
              width={28}
              height={28}
              className="rounded-full ring-1 ring-border"
              priority
            />
            <span className="text-sm font-semibold tracking-tight text-foreground">Ibrahim</span>
          </div>
          {children}
        </div>
      </div>

      {/* Right — a still of the product. Hidden on phones. */}
      <div className="relative hidden flex-col justify-center gap-6 overflow-hidden border-l border-border bg-card px-10 py-12 md:flex lg:px-14">
        <div aria-hidden className="grid-backdrop pointer-events-none absolute inset-0" />
        <div className="relative space-y-2">
          <p className="text-xs font-medium text-primary">One control room</p>
          <p className="max-w-md text-balance text-2xl font-semibold tracking-tight text-foreground">
            Pipelines, deployments, workflows, metrics, logs and alerts — in one place.
          </p>
          <p className="max-w-md text-[13px] text-muted-foreground">
            With agents that act on what they see.
          </p>
        </div>
        <div className="relative">
          <ProductStill />
          <p className="mt-2 text-[11px] text-fg-subtle">Illustrative figures.</p>
        </div>
      </div>
    </div>
  );
}

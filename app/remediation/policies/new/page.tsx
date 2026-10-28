"use client";

// New remediation policy. A page rather than a dialog: this form is trigger →
// target → an unbounded step list → guards, and it is the last review before a
// robot gets root on your hosts. It deserves the whole viewport.

import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { Eyebrow } from "@/components/ops";
import { PolicyForm } from "@/components/remediation/PolicyForm";

export default function NewPolicyPage() {
  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <Link
        href="/remediation"
        className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        Remediation
      </Link>

      <div className="pb-3">
        <Eyebrow>automation · auto-fix</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">New remediation policy</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Starts in shadow mode — it will log everything it would have done and issue nothing until
          you turn that off.
        </p>
      </div>

      <PolicyForm />
    </div>
  );
}

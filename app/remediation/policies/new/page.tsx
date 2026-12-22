"use client";

// New remediation policy. A page rather than a dialog: this form is trigger →
// target → an unbounded step list → guards, and it is the last review before a
// robot gets root on your hosts. It deserves the whole viewport.

import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { PolicyForm } from "@/components/remediation/PolicyForm";
import { PageHeader } from "@/components/ops";

export default function NewPolicyPage() {
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <Link
        href="/remediation"
        className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        Remediation
      </Link>

      <PageHeader
        title="New remediation policy"
        description="Starts in shadow mode — it will log everything it would have done and issue nothing until you turn that off."
      />

      <PolicyForm />
    </div>
  );
}

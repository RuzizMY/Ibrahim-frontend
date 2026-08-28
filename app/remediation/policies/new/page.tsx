"use client";

// New remediation policy. A page rather than a dialog: this form is trigger →
// target → an unbounded step list → guards, and it is the last review before a
// robot gets root on your hosts. It deserves the whole viewport.

import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { PolicyForm } from "@/components/remediation/PolicyForm";

export default function NewPolicyPage() {
  return (
    <div className="p-6 space-y-6">
      <Link
        href="/remediation"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Remediation
      </Link>

      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">New remediation policy</h1>
        <p className="text-sm text-muted-foreground">
          Starts in shadow mode — it will log everything it would have done and issue nothing until
          you turn that off.
        </p>
      </div>

      <PolicyForm />
    </div>
  );
}

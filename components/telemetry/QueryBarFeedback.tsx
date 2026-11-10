"use client";

// docs/CLICKHOUSE.md §9 — under the platform query bar: the refusal with WHERE it happened, and
// the warnings a response carried. Renders nothing for a store that sends neither (the customer
// Elasticsearch explorer), so it can sit under every query bar.

import { CircleAlert, TriangleAlert } from "lucide-react";

import { Notice } from "@/components/ops";
import { queryBarIssue, queryWarningText } from "@/lib/iql";

export function QueryBarFeedback({
  error,
  warnings,
  query,
}: {
  error: unknown;
  warnings?: string[];
  /** the text that was sent, to point at the character the plane named */
  query: string;
}) {
  const issue = queryBarIssue(error);
  const lines = issue ? [] : [...new Set(warnings ?? [])].map(queryWarningText).filter((l): l is string => !!l);
  if (!issue && lines.length === 0) return null;

  if (issue) {
    const at = issue.position !== undefined && issue.position <= query.length ? issue.position : undefined;
    return (
      <Notice tone="error" icon={<CircleAlert />}>
        <div className="space-y-1">
          {/* the plane's message already names the problem and the fix; the label is the fallback */}
          <p>{issue.message || issue.label}</p>
          {at !== undefined && query && (
            <pre className="overflow-x-auto font-mono text-[11px] leading-4 text-foreground">
              {query}
              {"\n"}
              <span className="text-error">{" ".repeat(at)}^</span>
            </pre>
          )}
        </div>
      </Notice>
    );
  }

  return (
    <Notice tone="warn" icon={<TriangleAlert />}>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </Notice>
  );
}

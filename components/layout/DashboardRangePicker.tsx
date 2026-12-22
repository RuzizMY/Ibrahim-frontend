"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { isTimeRange, TIME_RANGE_LABEL, TIME_RANGES, useTimeRangeStore } from "@/lib/dashboard-range";

/**
 * The dashboard window, in the topbar. One choice drives every windowed number
 * on `/`, `/observe` and `/observe/[id]` (see `lib/time-range.ts`), so no page
 * keeps a picker of its own. `?range=` wins on arrival, then follows the choice.
 */
export function DashboardRangePicker() {
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const fromUrl = search.get("range");

  // a link carrying ?range= opens on that window — once per arrival, not on every render
  const adopted = useRef<string | null>(null);
  useEffect(() => {
    if (fromUrl && adopted.current !== fromUrl && isTimeRange(fromUrl)) {
      adopted.current = fromUrl;
      setRange(fromUrl);
    }
  }, [fromUrl, setRange]);

  function pick(r: (typeof TIME_RANGES)[number]) {
    setRange(r);
    const params = new URLSearchParams(search.toString());
    params.set("range", r);
    adopted.current = r;
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <div
      role="group"
      aria-label="Time range"
      title={`Measured over the ${TIME_RANGE_LABEL[range]}`}
      className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
    >
      <Clock className="mx-1 size-3.5 text-muted-foreground max-sm:hidden" aria-hidden />
      {TIME_RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={range === r}
          onClick={() => pick(r)}
          className={cn(
            "h-6 min-w-8 rounded-md px-1.5 text-xs font-medium tabular-nums transition-colors",
            range === r ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:text-foreground",
            // the narrow topbar keeps the common three
            (r === "15m" || r === "6h") && "max-sm:hidden",
          )}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

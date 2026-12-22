"use client";

// The calendar moved to /activity. Old links (`/calendar?view=month&date=…`) keep
// their query, so a shared week still opens the same week there.
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function CalendarRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/activity${window.location.search}`);
  }, [router]);
  return null;
}

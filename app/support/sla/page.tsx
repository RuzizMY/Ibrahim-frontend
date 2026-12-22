import { redirect } from "next/navigation";

// SLA policies live in /settings → Support.
export default function SupportSlaRedirect() {
  redirect("/settings?tab=support#sla");
}

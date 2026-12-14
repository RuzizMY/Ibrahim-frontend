import { redirect } from "next/navigation";

// Customer portal settings live in /settings → Support.
export default function SupportPortalRedirect() {
  redirect("/settings?tab=support#portal");
}

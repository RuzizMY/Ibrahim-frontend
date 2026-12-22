import { redirect } from "next/navigation";

// Support settings live in /settings → Support, beside the other workspace settings.
export default function SupportSettingsRedirect() {
  redirect("/settings?tab=support");
}

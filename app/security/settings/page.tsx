import { redirect } from "next/navigation";

// Security settings live in /settings → Security, beside the other workspace settings.
export default function SecuritySettingsRedirect() {
  redirect("/settings?tab=security");
}

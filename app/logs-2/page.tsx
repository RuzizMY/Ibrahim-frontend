import { redirect } from "next/navigation";

// `/logs-2` became the Basic tab of `/logs`. Kept as a redirect so old links (and their
// `?range=&f.…` view state, which Basic reads) still land on the same screen.
export default async function Logs2Redirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, v);
  }
  const qs = params.toString();
  redirect(qs ? `/logs?${qs}` : "/logs");
}

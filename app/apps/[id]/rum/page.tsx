import { redirect } from "next/navigation";

// /apps/<id>/rum → the Overview, which has its own segment so the sidebar can tell it
// apart from the other Real users pages (a segment matches every path below it).
export default async function RumIndex({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/apps/${encodeURIComponent(id)}/rum/overview`);
}

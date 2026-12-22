"use client";

// Hosting lives in Settings → General now (one less sidebar entry). The route stays
// as a redirect so old links and bookmarks land on the same content.

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function AppHostingRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => {
    router.replace(`/apps/${id}/settings#hosting`);
  }, [id, router]);
  return (
    <div className="flex h-full items-center justify-center p-10">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}

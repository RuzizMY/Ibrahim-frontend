"use client";

// Folded into Hosting (one page for where an app runs). The route stays as a
// redirect so old links and bookmarks land on the same content.

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function AppKubernetesRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => {
    router.replace(`/apps/${id}/hosting`);
  }, [id, router]);
  return (
    <div className="flex h-full items-center justify-center p-10">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}

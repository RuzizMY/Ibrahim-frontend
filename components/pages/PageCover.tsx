"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PageCover as PageCoverValue } from "@/lib/api";
import { useUploadPageAttachment } from "@/hooks/api/usePages";

/** Full-bleed cover image with a vertical focal-point offset, Notion-style. */
export function PageCover({
  pageId,
  cover,
  editable,
  onChange,
}: {
  pageId: string;
  cover: PageCoverValue | null;
  editable: boolean;
  onChange: (cover: PageCoverValue | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadPageAttachment();
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const attachment = await upload.mutateAsync({ pageId, file });
      onChange({ attachmentId: attachment.id, url: attachment.url, offsetY: 50 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    }
  };

  if (!cover) {
    if (!editable) return null;
    return (
      <div className="px-4 pt-4 sm:px-8 lg:px-12">
        <Button
          variant="ghost"
          size="sm"
          className="text-fg-subtle"
          disabled={upload.isPending}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus className="mr-2 h-3.5 w-3.5" />
          {upload.isPending ? "Uploading…" : "Add cover"}
        </Button>
        {error && <p className="mt-1 text-xs text-error">{error}</p>}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </div>
    );
  }

  return (
    <div className="group relative h-48 w-full overflow-hidden bg-elev-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={cover.url}
        alt=""
        className="h-full w-full object-cover"
        style={{ objectPosition: `50% ${cover.offsetY}%` }}
      />
      {editable && (
        <div className="absolute right-3 top-3 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
          <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            Replace
          </Button>
          <Button variant="outline" size="icon" aria-label="Remove cover" onClick={() => onChange(null)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </div>
      )}
    </div>
  );
}

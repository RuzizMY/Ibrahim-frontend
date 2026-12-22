"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Enter sends, Shift+Enter breaks the line — the convention every chat surface uses. */
export function AssistantComposer({
  onSend,
  onStop,
  disabled,
  pending,
  placeholder,
  notice,
  focusSignal,
}: {
  onSend: (content: string) => void;
  /** present while a streamed turn is running — stopping keeps what already arrived */
  onStop?: () => void;
  disabled?: boolean;
  pending?: boolean;
  placeholder?: string;
  /** shown above the box — e.g. which hosted provider is about to receive the context */
  notice?: string | null;
  /**
   * Any change takes the cursor. A counter rather than a boolean, so starting a
   * second draft from an already-drafting state still focuses.
   */
  focusSignal?: number;
}) {
  const [value, setValue] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focusSignal === undefined || focusSignal === 0) return;
    box.current?.focus();
  }, [focusSignal]);

  const send = () => {
    const content = value.trim();
    if (!content || disabled || pending) return;
    setValue("");
    onSend(content);
  };

  return (
    <div className="shrink-0 space-y-2 border-t border-border p-3 sm:p-4">
      {notice && <p className="rounded-md bg-warn/12 px-2.5 py-1.5 text-[11px] text-warn">{notice}</p>}
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          disabled={disabled}
          placeholder={placeholder ?? "Ask about a service, a deploy, an alert…"}
          className="min-h-16 min-w-0 flex-1 bg-elev-3 text-[13px]"
        />
        {pending && onStop ? (
          <Button onClick={onStop} size="icon" variant="outline" title="Stop generating">
            <Square className="size-4" />
          </Button>
        ) : (
          <Button onClick={send} disabled={disabled || pending || value.trim() === ""} size="icon">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <SendHorizontal className="size-4" />}
          </Button>
        )}
      </div>
    </div>
  );
}

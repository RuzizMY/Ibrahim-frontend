"use client";

import { useState } from "react";
import { Smile, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PageIcon } from "@/lib/api";

// A small curated set beats a full emoji index here: the picker is for page
// icons, and a searchable 3000-emoji grid is a feature of its own.
const EMOJI = [
  "📄", "📝", "📁", "📊", "📈", "🗂️", "📌", "🔖",
  "🚀", "🔥", "⚡", "🛠️", "🐛", "🔍", "🔒", "🔑",
  "✅", "⚠️", "❗", "💡", "🎯", "🧪", "🧭", "🗺️",
  "🖥️", "🗄️", "☁️", "🌐", "📡", "⚙️", "🔔", "📦",
];

export function IconPicker({
  icon,
  onChange,
  disabled,
}: {
  icon: PageIcon | null;
  onChange: (icon: PageIcon | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label="Page icon"
            className="h-12 w-12 text-3xl leading-none"
          >
            {icon?.kind === "emoji" ? (
              <span>{icon.value}</span>
            ) : icon?.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={icon.url} alt="" className="h-8 w-8 rounded object-cover" />
            ) : (
              <Smile className="h-5 w-5 text-muted-foreground" />
            )}
          </Button>
        }
      />
      <DropdownMenuContent className="w-64 p-2">
        <div className="grid grid-cols-8 gap-1">
          {EMOJI.map((value) => (
            <button
              key={value}
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-elev-3"
              onClick={() => {
                onChange({ kind: "emoji", value });
                setOpen(false);
              }}
            >
              {value}
            </button>
          ))}
        </div>
        {icon && (
          <>
            <div className="my-2 h-px bg-border" />
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              Remove icon
            </Button>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

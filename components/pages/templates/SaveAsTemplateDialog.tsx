"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PageDetail } from "@/lib/api";
import { usePageTemplates, useSavePageAsTemplate } from "@/hooks/api/usePageTemplates";
import { cn } from "@/lib/utils";
import { categoryLabel, errorMessage } from "./shared";

/** Category slugs: the server keys templates by these, so normalise what the user types. */
const slugify = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Capture a page (and optionally its subtree and database rows) as a workspace
 * template. Saving always creates a new template; re-capturing into an
 * existing one is "Update from page" in the gallery.
 *
 * Mount it only while open: the form seeds from the page at mount time.
 */
export function SaveAsTemplateDialog({
  page,
  open,
  onOpenChange,
}: {
  page: PageDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useSavePageAsTemplate();
  const { data: catalog } = usePageTemplates();

  const [name, setName] = useState(page.title || "");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("custom");
  const [tags, setTags] = useState("");
  const [includeChildren, setIncludeChildren] = useState(true);
  const [includeRows, setIncludeRows] = useState(true);
  const [savedName, setSavedName] = useState<string | null>(null);

  const categories = [...new Set(["custom", ...(catalog?.categories ?? [])])];

  const close = (next: boolean) => onOpenChange(next);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    save.mutate(
      {
        pageId: page.id,
        name: name.trim(),
        description: description.trim() || undefined,
        category: slugify(category) || "custom",
        icon: page.icon?.kind === "emoji" ? page.icon : null,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        includeChildren,
        includeRows: includeChildren && includeRows,
      },
      { onSuccess: (t) => setSavedName(t.name) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save as template</DialogTitle>
          <DialogDescription>
            Anyone in this workspace can then build a copy of this page from the template gallery.
          </DialogDescription>
        </DialogHeader>

        {savedName ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <Check className="h-8 w-8 text-emerald-500" />
            <p className="text-sm font-medium">Saved “{savedName}”</p>
            <p className="text-sm text-muted-foreground">Find it under “New from template” on the Pages screen.</p>
            <Button variant="outline" className="mt-2" onClick={() => close(false)}>
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="tpl-name">Name</Label>
              <Input id="tpl-name" value={name} required autoFocus onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tpl-desc">Description</Label>
              <Textarea
                id="tpl-desc"
                value={description}
                placeholder="What this template sets up"
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-category">Category</Label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs",
                      slugify(category) === c
                        ? "border-primary/60 bg-primary/15 text-primary"
                        : "border-border/60 text-muted-foreground hover:bg-accent/40",
                    )}
                  >
                    {categoryLabel(c)}
                  </button>
                ))}
              </div>
              <Input
                id="tpl-category"
                value={category}
                placeholder="or type a new one"
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tpl-tags">Tags</Label>
              <Input
                id="tpl-tags"
                value={tags}
                placeholder="comma, separated"
                onChange={(e) => setTags(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Toggle
                checked={includeChildren}
                onChange={setIncludeChildren}
                label="Include subpages"
                hint="Capture the whole tree under this page."
              />
              <Toggle
                checked={includeChildren && includeRows}
                disabled={!includeChildren}
                onChange={setIncludeRows}
                label="Include database rows"
                hint="Keep existing rows as starter content; off keeps only the database structure."
              />
            </div>

            {save.error && <p className="text-sm text-destructive">{errorMessage(save.error, "Could not save the template.")}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending || !name.trim()}>
                {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save template
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", disabled ? "opacity-50" : "cursor-pointer")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-primary"
      />
      <span>
        <span className="block text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PageTemplateSummary } from "@/lib/api";
import {
  useCreateFromTemplate,
  useCreatePageTemplateVersion,
  useDeletePageTemplate,
  usePageTemplate,
} from "@/hooks/api/usePageTemplates";
import { TemplateTree } from "./TemplateTree";
import { TemplateVersionList } from "./TemplateVersionList";
import { TemplateGlyph, categoryLabel, errorMessage, substitute } from "./shared";

/**
 * Right-hand pane of the gallery: what the template builds, the variables it
 * asks for, and the Create button. Mounted with `key={template.id}` so every
 * piece of form state resets when the selection changes.
 */
export function TemplatePreviewPane({
  template,
  parentId,
  onCreated,
  onDeleted,
}: {
  template: PageTemplateSummary;
  parentId: string | null;
  onCreated: (rootPageId: string) => void;
  onDeleted: () => void;
}) {
  const isWorkspace = template.source === "workspace";
  // undefined = latest
  const [version, setVersion] = useState<number | undefined>(undefined);
  const { data: preview, isLoading, error: previewError } = usePageTemplate(template.id, version);

  const variables = preview?.variables ?? template.variables;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const values = useMemo(
    () => Object.fromEntries(variables.map((v) => [v.key, edits[v.key] ?? v.defaultValue ?? ""])),
    [variables, edits],
  );
  const [title, setTitle] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const create = useCreateFromTemplate();
  const remove = useDeletePageTemplate();
  const recapture = useCreatePageTemplateVersion();

  const missing = variables.filter((v) => v.required && !values[v.key]?.trim()).map((v) => v.key);
  const rootTitle = substitute(preview?.rootTitle ?? template.rootTitle, values);

  const submit = () => {
    setAttempted(true);
    if (missing.length > 0) return;
    create.mutate(
      {
        templateId: template.id,
        body: {
          parentId,
          title: title.trim() || undefined,
          variables: values,
          version: isWorkspace ? version : undefined,
        },
        // one key per click: a network retry of THIS click replays the original
        // 201, while a deliberate second click builds a second tree
        idempotencyKey: crypto.randomUUID(),
      },
      { onSuccess: (res) => onCreated(res.rootPage.id) },
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-start gap-3 border-b border-border/60 px-5 py-4">
        <TemplateGlyph icon={template.icon} className="text-3xl" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-foreground">{template.name}</h3>
          <p className="text-xs text-muted-foreground">
            {categoryLabel(template.category)} · {template.pageCount} pages
            {preview ? ` · ${preview.blockCount} blocks` : ""}
            {isWorkspace ? ` · v${version ?? template.version}` : ""}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{template.description}</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <section className="space-y-1.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pages created</h4>
          <div className="rounded-lg border border-border/60 p-1">
            {isLoading && <div className="h-32 animate-pulse rounded-md bg-muted/40" />}
            {previewError && (
              <p className="px-2 py-4 text-sm text-destructive">{errorMessage(previewError, "Could not load the preview.")}</p>
            )}
            {preview && <TemplateTree node={preview.tree} vars={values} />}
          </div>
        </section>

        {isWorkspace && (
          <TemplateVersionList
            templateId={template.id}
            latest={template.version}
            selected={version}
            onSelect={setVersion}
          />
        )}

        {variables.length > 0 && (
          <section className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Details</h4>
            {variables.map((v) => {
              const invalid = attempted && missing.includes(v.key);
              return (
                <div key={v.key} className="space-y-1">
                  <Label htmlFor={`tpl-var-${v.key}`} className="text-xs">
                    {v.label}
                    {v.required && <span className="text-destructive">*</span>}
                  </Label>
                  <Input
                    id={`tpl-var-${v.key}`}
                    value={values[v.key] ?? ""}
                    placeholder={v.defaultValue}
                    aria-invalid={invalid || undefined}
                    onChange={(e) => setEdits((prev) => ({ ...prev, [v.key]: e.target.value }))}
                  />
                  {invalid && <p className="text-xs text-destructive">{v.label} is required.</p>}
                </div>
              );
            })}
          </section>
        )}

        <section className="space-y-1">
          <Label htmlFor="tpl-title" className="text-xs">
            Page title <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input id="tpl-title" value={title} placeholder={rootTitle} onChange={(e) => setTitle(e.target.value)} />
        </section>
      </div>

      <div className="flex items-center gap-2 border-t border-border/60 px-5 py-3">
        {isWorkspace &&
          (confirmDelete ? (
            <>
              <Button
                variant="outline"
                size="sm"
                className="border-destructive text-destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate(template.id, { onSuccess: onDeleted })}
              >
                Confirm delete
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={recapture.isPending}
                title="Capture the source page again as a new version"
                onClick={() => recapture.mutate({ id: template.id, body: {} }, { onSuccess: () => setVersion(undefined) })}
              >
                {recapture.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Update from page
              </Button>
            </>
          ))}

        <div className="ml-auto flex items-center gap-3">
          {(create.error || remove.error || recapture.error) && (
            <p className="max-w-64 truncate text-xs text-destructive">
              {errorMessage(create.error ?? remove.error ?? recapture.error, "Something went wrong.")}
            </p>
          )}
          <Button disabled={create.isPending || !preview} onClick={submit}>
            {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create
          </Button>
        </div>
      </div>
    </div>
  );
}

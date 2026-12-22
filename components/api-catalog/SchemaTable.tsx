"use client";

// Clickable model rendering (PLAN_4 §6). Schema fragments are stored with their
// `$ref`s intact, so a field whose type is another model renders as a link into
// that model rather than an inlined blob — navigating models the way you navigate
// classes in an IDE.

import { Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { asNode, linkedSchema, refName, schemaFields, typeLabel } from "@/lib/api-catalog";
import type { CatalogSchema } from "@/lib/api/endpoints/api-catalog";
import { ChevronRight, Braces } from "lucide-react";

interface SchemaTableProps {
  /** A JSON-schema fragment (a body schema, a parameter schema, a model). */
  schema: unknown;
  schemas: CatalogSchema[];
  onNavigate?: (schema: CatalogSchema) => void;
}

/**
 * One level of an object schema as rows. A `$ref` fragment resolves to the model
 * it points at first, so `{ $ref: "#/…/Pet" }` renders Pet's fields rather than a
 * single opaque row.
 */
export function SchemaTable({ schema, schemas, onNavigate }: SchemaTableProps) {
  const direct = linkedSchema(schema, schemas);
  const node = asNode(schema);
  const isArrayOfRef = Boolean(asNode(node.items).$ref);
  const effective = direct && !node.properties ? direct.definition : schema;
  const fields = schemaFields(effective);

  if (fields.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-elev-2 px-3 py-2.5">
        <span className="text-xs text-muted-foreground">{typeLabel(schema)}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {direct && (
        <button
          type="button"
          onClick={() => onNavigate?.(direct)}
          disabled={!onNavigate}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline disabled:pointer-events-none disabled:text-fg-subtle"
        >
          <Braces className="size-3" />
          {direct.name}
          {isArrayOfRef && "[]"}
        </button>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead className="w-[30%] font-normal text-fg-subtle">field</TableHead>
              <TableHead className="w-[25%] font-normal text-fg-subtle">type</TableHead>
              <TableHead className="font-normal text-fg-subtle">description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.map((field) => {
              const target = linkedSchema(field.schema, schemas);
              return (
                <TableRow key={field.name}>
                  <TableCell className="align-top text-xs text-foreground">
                    {field.name}
                    {field.required && <span className="ml-1 text-error">*</span>}
                  </TableCell>
                  <TableCell className="align-top">
                    {target && onNavigate ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(target)}
                        className="text-xs text-primary hover:underline"
                      >
                        {field.type}
                      </button>
                    ) : (
                      <span className="text-xs text-muted-foreground">{field.type}</span>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-xs text-muted-foreground">
                    {field.description ?? ""}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

interface SchemaDetailProps {
  schema: CatalogSchema;
  schemas: CatalogSchema[];
  onNavigate: (schema: CatalogSchema) => void;
  /** Models that reference this one — the reverse link the raw spec never gives you. */
  usedBy?: CatalogSchema[];
}

export function SchemaDetail({ schema, schemas, onNavigate, usedBy = [] }: SchemaDetailProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{schema.name}</h2>
          <Pill className="text-[11px]">
            {schema.kind}
          </Pill>
        </div>
        <p className="text-[11px] text-fg-subtle">{schema.ref}</p>
        {schema.description && <p className="text-[13px] text-muted-foreground">{schema.description}</p>}
      </div>

      <SchemaTable schema={schema.definition} schemas={schemas} onNavigate={onNavigate} />

      {usedBy.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-foreground">Referenced by</h3>
          <div className="flex flex-wrap gap-2">
            {usedBy.map((s) => (
              <Button
                key={s.id}
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => onNavigate(s)}
              >
                {s.name}
                <ChevronRight className="ml-1 size-3" />
              </Button>
            ))}
          </div>
        </div>
      )}

      {schema.example != null && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-foreground">Example</h3>
          <JsonViewer data={schema.example} initiallyExpanded />
        </div>
      )}
    </div>
  );
}

/** Which stored models mention `ref` anywhere in their definition. */
export function schemasReferencing(ref: string, schemas: CatalogSchema[]): CatalogSchema[] {
  const needle = `"${ref}"`;
  return schemas.filter((s) => s.ref !== ref && JSON.stringify(s.definition ?? {}).includes(needle));
}

export { refName };

"use client";

import { useMemo, useState } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { isApiError } from "@/lib/api";
import { useDatabase, useDatabaseRow, useDatabaseStream, useUpdateRow } from "@/hooks/api";
import { RowActionsButton } from "./actions/RowActions";
import { PropertyCell } from "./cells/PropertyCell";
import { ToastProvider } from "./toast";
import { RowIcon } from "./cells/chips";
import { AddPropertyButton } from "./properties/AddPropertyButton";
import { PropertyEditor } from "./properties/PropertyEditor";
import { PROPERTY_TYPE_META } from "./properties/icons";
import { Popover } from "./ui/Popover";
import { byPosition } from "./viewDefaults";
import { Skeleton } from "@/components/ops";

/**
 * Notion-style property list at the top of a row page: one line per
 * property (label + the same cell editor the table uses). Title and icon are
 * the page's own and stay in PageHeader.
 */
export default function RowPropertiesPanel({
  databaseId,
  rowId,
  editable,
}: {
  databaseId: string;
  rowId: string;
  editable: boolean;
}) {
  const { data: database } = useDatabase(databaseId);
  const { data: row, isLoading } = useDatabaseRow(databaseId, rowId);
  useDatabaseStream(databaseId, database?.pageId);
  const update = useUpdateRow(databaseId);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const properties = useMemo(() => [...(database?.properties ?? [])].sort(byPosition), [database?.properties]);

  if (isLoading || !database) {
    return <Skeleton className="h-20" aria-label="Loading" />;
  }
  if (!row) return null;

  return (
    <ToastProvider>
      <section aria-label="Properties" className="flex flex-col gap-0.5 border-b border-border pb-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <NextLink
            href={`/pages/${database.pageId}`}
            className="flex w-fit items-center gap-1.5 rounded px-1 text-xs text-muted-foreground hover:bg-elev-3 hover:text-foreground"
          >
            <RowIcon icon={database.icon} className="text-xs" />
            {database.title || "Untitled database"}
          </NextLink>
          <RowActionsButton
            database={{ ...database, properties }}
            row={row}
            editable={editable}
            showOpen={false}
            onDeleted={() => router.push(`/pages/${database.pageId}`)}
          />
        </div>
        {properties.map((p) => (
          <div key={p.id} className="grid grid-cols-[minmax(8rem,12rem)_1fr] items-start gap-2">
            <PropertyLabel databaseId={databaseId} propertyId={p.id} editable={editable} />
            <PropertyCell
              databaseId={databaseId}
              property={p}
              schema={properties}
              value={row.properties[p.id]}
              relatedPages={row.relatedPages}
              editable={editable}
              variant="panel"
              onChange={(value) =>
                update.mutate(
                  { rowId, body: { properties: { [p.id]: value } } },
                  {
                    onSuccess: () => setError(null),
                    onError: (err) => setError(isApiError(err) ? err.message : "Could not save the property"),
                  },
                )
              }
            />
          </div>
        ))}
        {editable && (
          <AddPropertyButton
            database={{ ...database, properties }}
            trigger={
              <button
                type="button"
                className="mt-1 flex w-fit items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-elev-3 hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" /> Add a property
              </button>
            }
          />
        )}
        {error && (
          <p role="alert" className="px-1 text-xs text-error">
            {error}
          </p>
        )}
      </section>
    </ToastProvider>
  );
}

function PropertyLabel({ databaseId, propertyId, editable }: { databaseId: string; propertyId: string; editable: boolean }) {
  const { data: database } = useDatabase(databaseId);
  const [open, setOpen] = useState(false);
  const property = database?.properties.find((p) => p.id === propertyId);
  if (!database || !property) return null;
  const Icon = PROPERTY_TYPE_META[property.type].icon;
  const content = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{property.name}</span>
    </>
  );
  const cls = "flex min-h-8 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-left text-sm text-muted-foreground";
  if (!editable) return <div className={cls}>{content}</div>;
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      className="w-80"
      trigger={
        <button type="button" className={`${cls} hover:bg-elev-3 hover:text-foreground`}>
          {content}
        </button>
      }
    >
      <PropertyEditor database={database} property={property} onDeleted={() => setOpen(false)} />
    </Popover>
  );
}

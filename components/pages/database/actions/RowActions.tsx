"use client";

import { useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import {
  Calendar,
  Check,
  CircleDot,
  Copy,
  Ellipsis,
  ExternalLink,
  Link2,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type { Database, DbMutation, DbProperty, DbRow } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/lib/auth-store";
import { todayKey } from "@/lib/page-database/dates";
import { DATE_PRESETS, assignMe, clearProp, dueIn, setTo, unassignMe } from "@/lib/page-database/mutations";
import { OptionPill } from "../cells/chips";
import { byPosition } from "../viewDefaults";
import { useDatabaseActions } from "./useDatabaseActions";

interface RowActionsProps {
  database: Database;
  row: DbRow;
  editable: boolean;
  /** hide "Open" where the row is already open (the row page) */
  showOpen?: boolean;
  /** after a delete — the row page navigates away */
  onDeleted?: () => void;
}

/** "⋯" button with the row quick-action menu. */
export function RowActionsButton({ className, ...props }: RowActionsProps & { className?: string }) {
  const [pickDate, setPickDate] = useState<DbProperty | null>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Actions for ${props.row.title || "Untitled"}`}
              className={className}
              onClick={(e) => e.stopPropagation()}
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52">
          <RowActionItems {...props} onPickDate={setPickDate} />
        </DropdownMenuContent>
      </DropdownMenu>
      <PickDateDialog {...props} property={pickDate} onClose={() => setPickDate(null)} />
    </>
  );
}

/** Right-click anywhere on `children` (a row or card element) for the same menu. */
export function RowContextMenu({ children, ...props }: RowActionsProps & { children: ReactElement }) {
  const [pickDate, setPickDate] = useState<DbProperty | null>(null);
  return (
    <>
      <ContextMenuPrimitive.Root>
        <ContextMenuPrimitive.Trigger render={children} />
        <DropdownMenuContent className="w-52">
          <RowActionItems {...props} onPickDate={setPickDate} />
        </DropdownMenuContent>
      </ContextMenuPrimitive.Root>
      <PickDateDialog {...props} property={pickDate} onClose={() => setPickDate(null)} />
    </>
  );
}

function RowActionItems({
  database,
  row,
  editable,
  showOpen = true,
  onDeleted,
  onPickDate,
}: RowActionsProps & { onPickDate: (p: DbProperty) => void }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.user?.id);
  const actions = useDatabaseActions(database);
  const target = { rowIds: [row.id] };
  const quick = (set: DbMutation[]) => void actions.update(target, set, { quiet: true });

  const props = [...database.properties].sort(byPosition);
  const people = props.filter((p) => p.type === "person");
  const dates = props.filter((p) => p.type === "date");
  const options = props.filter((p) => p.type === "status" || p.type === "select");
  const assigned = (p: DbProperty) => Array.isArray(row.properties[p.id]) && (row.properties[p.id] as string[]).includes(me ?? "");

  const assignItem = (p: DbProperty, label?: string) =>
    assigned(p) ? (
      <DropdownMenuItem key={p.id} onClick={() => quick([unassignMe(p.id)])}>
        <UserMinus /> {label ?? "Unassign me"}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuItem key={p.id} onClick={() => quick([assignMe(p.id)])}>
        <UserPlus /> {label ?? "Assign to me"}
      </DropdownMenuItem>
    );

  return (
    <>
      {showOpen && (
        <DropdownMenuItem onClick={() => router.push(`/pages/${row.id}`)}>
          <ExternalLink /> Open
        </DropdownMenuItem>
      )}

      {editable && people.length === 1 && assignItem(people[0])}
      {editable && people.length > 1 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <UserPlus /> Assign
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            {people.map((p) => assignItem(p, `${assigned(p) ? "Unassign me from" : "Assign me to"} ${p.name}`))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}

      {editable &&
        dates.map((p) => (
          <DropdownMenuSub key={p.id}>
            <DropdownMenuSubTrigger>
              <Calendar /> <span className="truncate">{p.name}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              {DATE_PRESETS.map((d) => (
                <DropdownMenuItem key={d.label} onClick={() => quick([dueIn(p.id, d.offsetDays)])}>
                  {d.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => onPickDate(p)}>Pick date…</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => quick([clearProp(p.id)])}>Clear</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}

      {editable &&
        options.map((p) => (
          <DropdownMenuSub key={p.id}>
            <DropdownMenuSubTrigger>
              <CircleDot /> <span className="truncate">{p.name}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
              {(p.config.options ?? []).map((o) => (
                <DropdownMenuItem key={o.id} onClick={() => quick([setTo(p.id, o.id)])}>
                  <OptionPill name={o.name} color={o.color} />
                  {row.properties[p.id] === o.id && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              {(p.config.options ?? []).length === 0 && (
                <DropdownMenuItem disabled>No options yet</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => quick([clearProp(p.id)])}>Clear</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}

      {(showOpen || editable) && <DropdownMenuSeparator />}
      {editable && (
        <DropdownMenuItem onClick={() => void actions.duplicate(target)}>
          <Copy /> Duplicate
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => void actions.copyLink(row.id)}>
        <Link2 /> Copy link
      </DropdownMenuItem>
      {editable && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={async () => {
              const result = await actions.archive(target);
              if (result) onDeleted?.();
            }}
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

/** "Pick date…" lives outside the menu, which unmounts as soon as an item is chosen. */
function PickDateDialog({
  database,
  row,
  property,
  onClose,
}: RowActionsProps & { property: DbProperty | null; onClose: () => void }) {
  const actions = useDatabaseActions(database);
  const [value, setValue] = useState("");
  const current = property ? (row.properties[property.id] as { start?: string } | undefined)?.start?.slice(0, 10) : undefined;

  return (
    <Dialog
      open={property !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          setValue("");
        }
      }}
    >
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{property?.name ?? "Date"}</DialogTitle>
        </DialogHeader>
        <input
          type="date"
          autoFocus
          aria-label={property?.name ?? "Date"}
          value={value || current || todayKey()}
          onChange={(e) => setValue(e.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30 dark:[color-scheme:dark]"
        />
        <DialogFooter>
          <Button
            onClick={() => {
              if (property) {
                void actions.update({ rowIds: [row.id] }, [setTo(property.id, { start: value || current || todayKey() })], { quiet: true });
              }
              onClose();
              setValue("");
            }}
          >
            Set date
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

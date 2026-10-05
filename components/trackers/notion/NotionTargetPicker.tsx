"use client";

// NOTION.md §6.1 — Notion's part of the Create dialog: which database the row goes
// into, and which of ITS properties plays which role. A Notion database has no
// fixed fields, so the roles are read off the live schema and shown before anything
// is written. The one thing a create cannot do without is the case-link URL column:
// it is the way back to the case and how a retried create finds its own row.
import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { NotionRole, NotionRolesInput, NotionTargetDescription } from "@/lib/api/endpoints/trackers";
import {
  usePrepareTrackerTarget,
  useSaveTrackerTargetSettings,
  useSetTrackerDefaultTarget,
  useTrackerTargets,
} from "@/hooks/api/useTrackers";

const ROLE_LABEL: Record<NotionRole, string> = {
  status: "Status",
  priority: "Priority",
  caseLink: "Case link",
  severity: "Severity",
  opened: "Opened date",
  caseNumber: "Case number",
  key: "Display key",
  assignee: "Assignee",
};
const ROLE_ORDER: NotionRole[] = ["caseLink", "status", "priority", "severity", "opened", "caseNumber", "key", "assignee"];
const NONE = "__none";

function RoleEditor({ connectorId, described }: { connectorId: string; described: NotionTargetDescription }) {
  // Seeded from what the server resolved; remounted (by key) whenever that changes.
  const [roles, setRoles] = useState<Record<NotionRole, string>>(
    () => Object.fromEntries(ROLE_ORDER.map((r) => [r, described.roles[r]?.id ?? ""])) as Record<NotionRole, string>,
  );
  const [done, setDone] = useState<string[]>(described.doneOptions);
  const save = useSaveTrackerTargetSettings();

  const statusProp = described.properties.find((p) => p.id === roles.status);
  // a `select` used as status has no groups, so somebody has to say which options mean done
  const askDone = statusProp?.type === "select" && statusProp.id === described.roles.status?.id;

  const submit = async () => {
    const body: NotionRolesInput = { ...roles };
    if (askDone && done.length > 0) body.doneOptions = done;
    try {
      await save.mutateAsync({ connectorId, dataSourceId: described.dataSourceId, roles: body });
      toast.success(`Saved the property roles for ${described.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the roles");
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
        {ROLE_ORDER.map((role) => {
          const options = described.properties.filter((p) => described.roleTypes[role]?.includes(p.type));
          return (
            <div key={role} className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">{ROLE_LABEL[role]}</Label>
              <Select value={roles[role] || NONE} onValueChange={(v) => setRoles((r) => ({ ...r, [role]: !v || v === NONE ? "" : v }))}>
                <SelectTrigger className="w-full text-xs" disabled={options.length === 0}>
                  <SelectValue>
                    {(v: string) => options.find((p) => p.id === v)?.name ?? (options.length === 0 ? `no ${described.roleTypes[role]?.join(" / ")} property` : "None")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {options.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} <span className="text-fg-subtle">{p.type}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>

      {askDone && (
        <div className="space-y-1">
          <p className="text-[11px] text-fg-subtle">
            “{statusProp.name}” is a select, so Notion does not say which options mean done. Tick them:
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {described.statusOptions.map((o) => (
              <label key={o.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={done.includes(o.id)}
                  onChange={(e) => setDone((d) => (e.target.checked ? [...d, o.id] : d.filter((x) => x !== o.id)))}
                />
                {o.name}
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-fg-subtle">
          {described.stored ? "Saved for this database." : "Detected from the property names and types — save to pin them."}
        </p>
        <Button size="sm" variant="outline" onClick={submit} disabled={save.isPending} className="gap-1.5">
          {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Save roles
        </Button>
      </div>
    </div>
  );
}

export function NotionTargetPicker({
  connectorId,
  dataSourceId,
  onDataSource,
  isDefault,
  described,
}: {
  connectorId: string;
  dataSourceId: string;
  onDataSource: (id: string) => void;
  /** is the picked database already the connector's default */
  isDefault: boolean;
  described: UseQueryResult<NotionTargetDescription>;
}) {
  const targets = useTrackerTargets(connectorId);
  const prepare = usePrepareTrackerTarget();
  const setDefault = useSetTrackerDefaultTarget();
  const d = described.data;
  const items = targets.data?.items ?? [];

  const addColumn = async () => {
    try {
      await prepare.mutateAsync({ connectorId, dataSourceId });
      toast.success(`Added the “${d?.caseLinkName ?? "Ibrahim case"}” property`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not add the property");
    }
  };
  const makeDefault = async () => {
    try {
      await setDefault.mutateAsync({ connectorId, config: { defaultDataSourceId: dataSourceId } });
      toast.success("This database is now preselected");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the default");
    }
  };

  return (
    <>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label>Database</Label>
          {dataSourceId && !isDefault && d && (
            <button type="button" onClick={makeDefault} disabled={setDefault.isPending} className="text-[11px] text-fg-subtle hover:text-foreground">
              Preselect this next time
            </button>
          )}
        </div>
        <Select value={dataSourceId} onValueChange={(v) => onDataSource(v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue>
              {(v: string) => items.find((x) => x.id === v)?.name ?? d?.name ?? (targets.isLoading ? "Loading…" : v ? "a database" : "Pick a database")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {items.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name} {t.hint && <span className="text-fg-subtle">{t.hint}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {targets.isSuccess && items.length === 0 && (
        <Notice tone="info">
          Nothing has been shared with this integration yet. In Notion, open the database → ••• → Connections → add the
          integration, then reopen this dialog.
        </Notice>
      )}
      {targets.error && <Notice tone="error">{isApiError(targets.error) ? targets.error.message : "Could not list databases"}</Notice>}
      {described.error && <Notice tone="error">{isApiError(described.error) ? described.error.message : "Could not read the database"}</Notice>}

      {d && !d.ready && (
        <Notice tone="warn">
          <p>
            {d.name} has no URL property for the case link. A row needs one: it is the way back to this case, and how a retried
            create finds the row it already made.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={addColumn} disabled={prepare.isPending} className="gap-1.5">
              {prepare.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Add “{d.caseLinkName}” property
            </Button>
            <span className="text-[11px]">Adds one column to the database in Notion. You can delete it there.</span>
          </div>
        </Notice>
      )}
      {d?.problems.map((p) => (
        <Notice key={p} tone="warn">
          {p}
        </Notice>
      ))}

      {d && (
        <AdvancedSection
          title="Property roles"
          description={
            ROLE_ORDER.filter((r) => d.roles[r])
              .map((r) => `${ROLE_LABEL[r]} → ${d.roles[r]!.name}`)
              .join(" · ") || "No property is mapped yet."
          }
        >
          <RoleEditor
            key={`${d.dataSourceId}:${ROLE_ORDER.map((r) => d.roles[r]?.id ?? "").join(",")}:${d.doneOptions.join(",")}:${d.stored}`}
            connectorId={connectorId}
            described={d}
          />
        </AdvancedSection>
      )}
    </>
  );
}

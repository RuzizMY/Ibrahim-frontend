"use client";

// TRACKER_SYNC.md §6.2 — Create and Link. The frame is generic; the provider
// supplies only the target picker (`jira/` · `notion/` · `clickup/`)
// and says whether the picked target can take a record yet.
import { useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type {
  ClickUpTarget,
  ClickUpTargetDescription,
  JiraTarget,
  JiraTargetDescription,
  NotionTarget,
  NotionTargetDescription,
  TrackerConnector,
  TrackerKind,
  TrackerRecord,
} from "@/lib/api/endpoints/trackers";
import {
  useCreateTrackerRecord,
  useLinkTrackerRecord,
  useTrackerDescribe,
  useTrackerSearch,
} from "@/hooks/api/useTrackers";
import { ClickUpTargetPicker } from "./clickup/ClickUpTargetPicker";
import { JiraTargetPicker, jiraTargetReady } from "./jira/JiraTargetPicker";
import { NotionTargetPicker } from "./notion/NotionTargetPicker";
import { RECORD_NOUN, TrackerMark, TrackerStatusPill } from "./shared";

function ConnectorSelect({
  connectors,
  value,
  onChange,
}: {
  connectors: TrackerConnector[];
  value: string;
  onChange: (id: string) => void;
}) {
  // one connector is not a choice — say which one instead of offering a picker
  if (connectors.length <= 1) return null;
  return (
    <div className="space-y-1.5">
      <Label>Tracker</Label>
      <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger className="w-full text-sm">
          <SelectValue>{(v: string) => connectors.find((c) => c.id === v)?.name ?? "Pick a tracker"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {connectors.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const jiraDefault = (c: TrackerConnector | undefined): JiraTarget => {
  const t = c?.provider === "jira" ? (c.defaultTarget as JiraTarget | null) : null;
  return { projectKey: t?.projectKey ?? "", issueTypeId: t?.issueTypeId ?? "" };
};
const notionDefault = (c: TrackerConnector | undefined): string =>
  c?.provider === "notion" ? ((c.defaultTarget as NotionTarget | null)?.dataSourceId ?? "") : "";

const clickupDefault = (c: TrackerConnector | undefined): string =>
  c?.provider === "clickup" ? ((c.defaultTarget as ClickUpTarget | null)?.listId ?? "") : "";

/** The words that differ per tracker in the Link dialog — one table instead of a ternary per string. */
const LINK_COPY: Record<TrackerKind, { blurb: string; placeholder: string; advancedLabel: string; advancedPlaceholder: string; empty: string }> = {
  jira: {
    blurb: "Paste a key or link, or search. Results come from the connected account, so they may include issues you can't open in Jira yourself.",
    placeholder: "OPS-123, a link, or words to search",
    advancedLabel: "Search with JQL",
    advancedPlaceholder: "project = OPS AND status != Done",
    empty: "No issue updated in the last 30 days.",
  },
  notion: {
    blurb: "Paste a link to a database row, or search by title. Results come from the integration, so they may include rows you can't open in Notion yourself.",
    placeholder: "A Notion link, or words from the title",
    advancedLabel: "Search the default database with a Notion filter (JSON)",
    advancedPlaceholder: '{"property":"Status","status":{"equals":"Done"}}',
    empty: "No rows in the databases this connector uses.",
  },
  clickup: {
    blurb: "Paste a task link or custom id, or search by name. Results come from the connected account, so they may include tasks you can't open in ClickUp yourself.",
    placeholder: "DEV-12, a ClickUp link, or words from the name",
    advancedLabel: "Search with ClickUp task query parameters (JSON)",
    advancedPlaceholder: '{"statuses":["in progress"],"assignees":["123"]}',
    empty: "No recently updated tasks in the lists this connector uses.",
  },
};

export function CreateRecordDialog({
  open,
  onOpenChange,
  caseId,
  caseTitle,
  connectors,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  caseTitle: string;
  connectors: TrackerConnector[];
}) {
  // Mounted only while open (see TrackerCard), so every opening starts from the
  // first connector's defaults without an effect resetting state after the fact.
  const first = connectors[0];
  const [connectorId, setConnectorId] = useState(first?.id ?? "");
  const [jira, setJira] = useState<JiraTarget>(() => jiraDefault(first));
  const [dataSourceId, setDataSourceId] = useState(() => notionDefault(first));
  const [listId, setListId] = useState(() => clickupDefault(first));
  const [title, setTitle] = useState(caseTitle);
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const create = useCreateTrackerRecord();

  const connector = connectors.find((c) => c.id === connectorId);
  const provider: TrackerKind = connector?.provider ?? "jira";
  const noun = RECORD_NOUN[provider];

  // changing connector starts over from that connector's defaults
  const pickConnector = (id: string) => {
    const c = connectors.find((x) => x.id === id);
    setConnectorId(id);
    setJira(jiraDefault(c));
    setDataSourceId(notionDefault(c));
    setListId(clickupDefault(c));
    setFields({});
  };

  // All are declared; only the active provider's is enabled, so the others cost nothing.
  const jiraDescribed = useTrackerDescribe<JiraTargetDescription>(
    connectorId,
    { projectKey: jira.projectKey, issueTypeId: jira.issueTypeId },
    open && provider === "jira" && !!jira.projectKey,
  );
  const notionDescribed = useTrackerDescribe<NotionTargetDescription>(
    connectorId,
    { dataSourceId },
    open && provider === "notion" && !!dataSourceId,
  );

  const clickupDescribed = useTrackerDescribe<ClickUpTargetDescription>(connectorId, { listId }, open && provider === "clickup" && !!listId);

  const targetReady =
    provider === "notion"
      ? !!dataSourceId && notionDescribed.data?.ready === true
      : provider === "clickup"
        ? !!listId && clickupDescribed.data?.ready === true
        : jiraTargetReady(jira, jiraDescribed.data);
  const canCreate = !!connectorId && targetReady && !!title.trim() && !create.isPending;

  const submit = async () => {
    try {
      const res = await create.mutateAsync({
        caseId,
        connectorId,
        target: provider === "notion" ? { dataSourceId } : provider === "clickup" ? { listId } : jira,
        title: title.trim(),
        fields: provider === "jira" ? fields : {},
      });
      const name = res.link.key ?? res.link.title;
      toast.success(res.reused ? `${name} already existed for this case — linked it` : `Created ${name}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : `Could not create the ${noun}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Create {connector?.label ?? "tracker"} {noun}
          </DialogTitle>
          <DialogDescription>
            The {noun} links back to this case. The customer conversation stays here.
            {connectors.length === 1 && connector ? ` In ${connector.name}.` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ConnectorSelect connectors={connectors} value={connectorId} onChange={pickConnector} />

          {provider === "notion" ? (
            <NotionTargetPicker
              connectorId={connectorId}
              dataSourceId={dataSourceId}
              onDataSource={setDataSourceId}
              isDefault={!!dataSourceId && dataSourceId === notionDefault(connector)}
              described={notionDescribed}
            />
          ) : provider === "clickup" ? (
            <ClickUpTargetPicker
              connectorId={connectorId}
              listId={listId}
              onList={setListId}
              isDefault={!!listId && listId === clickupDefault(connector)}
              described={clickupDescribed}
            />
          ) : (
            <JiraTargetPicker
              connectorId={connectorId}
              target={jira}
              onTarget={setJira}
              fields={fields}
              onFields={setFields}
              described={jiraDescribed}
            />
          )}

          <div className="space-y-1.5">
            <Label>{provider === "jira" ? "Summary" : provider === "clickup" ? "Task name" : "Title"}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} className="text-sm" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canCreate} className="gap-1.5">
            {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Create {noun}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResultRow({ rec, provider, onPick, busy }: { rec: TrackerRecord; provider: TrackerKind; onPick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-elev-3 disabled:opacity-50"
    >
      <TrackerMark provider={provider} />
      {rec.key && <span className="shrink-0 text-xs font-medium tabular-nums text-foreground">{rec.key}</span>}
      <span className={rec.key ? "min-w-0 flex-1 truncate text-xs text-muted-foreground" : "min-w-0 flex-1 truncate text-xs text-foreground"}>
        {rec.title}
      </span>
      <TrackerStatusPill status={rec.status?.name ?? null} category={rec.status?.category ?? null} />
    </button>
  );
}

export function LinkRecordDialog({
  open,
  onOpenChange,
  caseId,
  connectors,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  connectors: TrackerConnector[];
}) {
  const [connectorId, setConnectorId] = useState(connectors[0]?.id ?? "");
  const [ref, setRef] = useState("");
  const [advanced, setAdvanced] = useState(false);
  // searching is explicit (Enter / button): a query per keystroke would spend the
  // connector's rate limit on half-typed words
  const [submitted, setSubmitted] = useState<string | null>(null);
  const link = useLinkTrackerRecord();

  const search = useTrackerSearch(connectorId, submitted ?? "", advanced, { enabled: open && submitted !== null });
  const provider: TrackerKind = connectors.find((c) => c.id === connectorId)?.provider ?? "jira";
  const copy = LINK_COPY[provider];
  const noun = RECORD_NOUN[provider];
  // a Jira key or ClickUp custom id, a Notion page id, or a link to any is a reference, not a search
  const looksLikeRef = useMemo(
    () => /^[A-Za-z][A-Za-z0-9_]*-\d+$|^https?:\/\/|^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(ref.trim()),
    [ref],
  );

  const doLink = async (value: string) => {
    try {
      const res = await link.mutateAsync({ caseId, connectorId, ref: value });
      const name = res.link.key ?? res.link.title;
      toast.success(res.existed ? `${name} was already linked` : `Linked ${name}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not link");
    }
  };

  const onEnter = () => {
    const v = ref.trim();
    if (!advanced && looksLikeRef) void doLink(v);
    else setSubmitted(v);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Link an existing {noun}</DialogTitle>
          <DialogDescription>
            {copy.blurb}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ConnectorSelect
            connectors={connectors}
            value={connectorId}
            onChange={(id) => {
              setConnectorId(id);
              setSubmitted(null);
            }}
          />
          <div className="flex gap-2">
            <Input
              autoFocus
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onEnter();
              }}
              placeholder={advanced ? copy.advancedPlaceholder : copy.placeholder}
              className={advanced ? "font-mono text-xs" : "text-sm"}
            />
            <Button variant="outline" onClick={onEnter} disabled={!connectorId || link.isPending} className="gap-1.5">
              {!advanced && looksLikeRef ? "Link" : <><Search className="size-3.5" />Search</>}
            </Button>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
            <input
              type="checkbox"
              checked={advanced}
              onChange={(e) => {
                setAdvanced(e.target.checked);
                setSubmitted(null);
              }}
            />
            {copy.advancedLabel}
          </label>

          {submitted !== null && (
            <div className="max-h-72 overflow-y-auto">
              {search.isLoading ? (
                <p className="px-2 py-3 text-xs text-fg-subtle">Searching…</p>
              ) : search.error ? (
                <Notice tone="error">{isApiError(search.error) ? search.error.message : "Search failed"}</Notice>
              ) : (search.data?.items ?? []).length === 0 ? (
                <p className="px-2 py-3 text-xs text-fg-subtle">
                  {submitted ? `No ${noun}s match.` : copy.empty}
                </p>
              ) : (
                <div className="-mx-1">
                  {search.data!.items.map((rec) => (
                    <ResultRow key={rec.remoteId} rec={rec} provider={provider} busy={link.isPending} onPick={() => void doLink(rec.remoteId)} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

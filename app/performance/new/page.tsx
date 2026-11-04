"use client";

// K6_TESTING — creating a test is a page, not a modal: there is a target to set,
// a shape to choose, and — the point of this screen — a source to import the
// requests from instead of typing them. A collection, a mock server or an API in
// the catalog already lists the calls a load test would make; this brings them
// across as steps. Everything stays editable on the test screen afterward.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, FileJson, FolderInput, Library, Loader2, PencilLine, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Frame, Notice, PageHeader, Panel } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { useCreateLoadTest } from "@/hooks/api/useLoadTests";
import { useApiCollection, useApiCollections, useMockServer, useMockServers } from "@/hooks/api/useApiBuilder";
import { useCatalogApis, useCatalogEndpoints } from "@/hooks/api/useApiCatalog";
import { catalogEndpointsToSteps, collectionToSteps, mockServerToSteps, type CollectionImport } from "@/lib/loadtest-import";
import { STARTER_SCRIPT, blankDefinition } from "@/components/performance/shared";

type Source = "blank" | "collection" | "mock" | "catalog" | "script";

const SOURCES: Array<{ id: Source; label: string; hint: string; icon: typeof FolderInput }> = [
  { id: "blank", label: "Start blank", hint: "One request to build on", icon: PencilLine },
  { id: "collection", label: "From a collection", hint: "A saved API → Runner collection", icon: FolderInput },
  { id: "mock", label: "From a mock server", hint: "Its routes become steps", icon: Server },
  { id: "catalog", label: "From the API catalog", hint: "Pick operations off a spec", icon: Library },
  { id: "script", label: "Write a script", hint: "k6 JavaScript, by hand", icon: FileJson },
];

/** A compact single-select list used by every source picker. */
function PickList<T>({
  items,
  picked,
  onPick,
  label,
  empty,
  loading,
}: {
  items: T[];
  picked: string;
  onPick: (id: string) => void;
  label: (t: T) => { id: string; name: string; meta?: string };
  empty: string;
  loading: boolean;
}) {
  return (
    <div className="max-h-56 overflow-y-auto rounded-md border border-border">
      {loading ? (
        <p className="p-3 text-xs text-fg-subtle">Loading…</p>
      ) : items.length === 0 ? (
        <p className="p-3 text-xs text-fg-subtle">{empty}</p>
      ) : (
        items.map((t) => {
          const l = label(t);
          return (
            <button
              key={l.id}
              type="button"
              aria-pressed={picked === l.id}
              onClick={() => onPick(l.id)}
              className={cn(
                "flex h-9 w-full items-center justify-between gap-2 px-3 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                picked === l.id ? "bg-elev-3 text-foreground" : "text-muted-foreground",
              )}
            >
              <span className="truncate">{l.name}</span>
              {l.meta && <span className="shrink-0 tabular-nums text-fg-subtle">{l.meta}</span>}
            </button>
          );
        })
      )}
    </div>
  );
}

function ImportPreview({ result }: { result: CollectionImport | null }) {
  if (!result) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-muted-foreground">
        {result.steps.length === 0
          ? "Nothing to import — none of these calls can become a step."
          : `${result.steps.length} step${result.steps.length === 1 ? "" : "s"} will be imported${result.baseUrl ? `, target set to ${result.baseUrl}` : ""}.`}
      </p>
      {result.steps.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-border bg-elev-2 p-2">
          {result.steps.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-xs">
              <span className="w-12 shrink-0 font-mono text-fg-subtle">{s.method}</span>
              <span className="truncate text-muted-foreground" title={s.url}>
                {s.url}
              </span>
            </li>
          ))}
        </ul>
      )}
      {result.secretNames.length > 0 && (
        <Notice tone="info">
          Secret variables {result.secretNames.join(", ")} were named but not copied — set them under Authentication once the test
          opens.
        </Notice>
      )}
      {result.skipped.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-fg-subtle hover:text-foreground">{result.skipped.length} skipped</summary>
          <ul className="mt-1 space-y-0.5 pl-1">
            {result.skipped.map((s, i) => (
              <li key={i} className="text-fg-subtle">
                <span className="text-muted-foreground">{s.name}</span> — {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function NewPerformanceTestPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const create = useCreateLoadTest();

  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [source, setSource] = useState<Source>("blank");

  // one picker is live at a time; each only fetches when its source is chosen
  const [collectionId, setCollectionId] = useState("");
  const [mockId, setMockId] = useState("");
  const [catalogRef, setCatalogRef] = useState("");
  // which catalog operations the reader ticked — defaults to all when a spec loads
  const [catalogOps, setCatalogOps] = useState<Set<string>>(new Set());

  const collections = useApiCollections({ limit: 100 });
  const collection = useApiCollection(source === "collection" ? collectionId : "");
  const mocks = useMockServers({ limit: 100 });
  const mock = useMockServer(source === "mock" ? mockId : "");
  const catalogApis = useCatalogApis({ limit: 100 });
  const catalogEndpoints = useCatalogEndpoints(source === "catalog" ? catalogRef : "");
  const endpoints = catalogEndpoints.data?.items ?? [];

  // a freshly loaded spec starts fully selected; picking a different one resets
  useEffect(() => {
    setCatalogOps(new Set(endpoints.map((e) => e.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogRef, catalogEndpoints.data]);

  const preview = useMemo<CollectionImport | null>(() => {
    if (source === "collection" && collection.data) return collectionToSteps(collection.data, baseUrl);
    if (source === "mock" && mock.data) return mockServerToSteps(mock.data, baseUrl);
    if (source === "catalog" && catalogEndpoints.data) {
      const chosen = endpoints.filter((e) => catalogOps.has(e.id));
      const server = chosen.find((e) => e.servers?.length)?.servers[0] ?? endpoints.find((e) => e.servers?.length)?.servers[0] ?? "";
      return catalogEndpointsToSteps(chosen, server, baseUrl);
    }
    return null;
  }, [source, collection.data, mock.data, catalogEndpoints.data, endpoints, catalogOps, baseUrl]);

  const submit = async () => {
    const mode = source === "script" ? "script" : "builder";
    const def = blankDefinition((baseUrl.trim() || preview?.baseUrl || "").replace(/\/+$/, ""));
    if (mode === "builder" && preview && preview.steps.length > 0) {
      def.steps = preview.steps;
      // keep plain variables the import found, de-duped against the blank set
      def.variables = preview.variables;
    }
    try {
      const test = await create.mutateAsync({
        name: name.trim(),
        mode,
        definition: def,
        script: mode === "script" ? STARTER_SCRIPT : "",
      });
      router.push(`/performance/tests/${test.id}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the test");
    }
  };

  const importing = source === "collection" || source === "mock" || source === "catalog";
  const needsPick =
    (source === "collection" && !collectionId) || (source === "mock" && !mockId) || (source === "catalog" && !catalogRef);
  const blocked = !name.trim() || create.isPending || (importing && (needsPick || (preview != null && preview.steps.length === 0)));

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow={
          <Link href="/performance" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            performance
          </Link>
        }
        title="New performance test"
        description="Name it, say what it hits, and choose where the requests come from. Load profile, thresholds and auth are set on the next screen."
        actions={
          <Button onClick={submit} disabled={blocked} className="cta">
            {create.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
            Create test
          </Button>
        }
      />

      <Frame crumbs={[slug, "performance", "new"]}>
        <Panel title="The basics">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout load test" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label>What to test</Label>
              <Input
                className="font-mono text-xs"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://staging.example.com"
              />
              <p className="text-xs text-fg-subtle">The target every step runs against. An import can fill this in for you.</p>
            </div>
          </div>
        </Panel>

        <Panel title="Where the requests come from">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            {SOURCES.map((s) => {
              const Icon = s.icon;
              const on = source === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSource(s.id)}
                  className={cn(
                    "flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors duration-200",
                    on ? "border-primary bg-elev-3" : "border-border bg-elev-2 hover:border-border-strong",
                  )}
                >
                  <Icon className={cn("size-4", on ? "text-foreground" : "text-fg-subtle")} />
                  <span className={cn("text-xs font-medium", on ? "text-foreground" : "text-muted-foreground")}>{s.label}</span>
                  <span className="text-xs text-fg-subtle">{s.hint}</span>
                </button>
              );
            })}
          </div>

          {source === "collection" && (
            <div className="mt-4">
              <PickList
                items={collections.data?.items ?? []}
                picked={collectionId}
                onPick={setCollectionId}
                label={(c) => ({ id: c.id, name: c.name })}
                empty="No saved collections yet. Build one under API → Runner."
                loading={collections.isLoading}
              />
              {collectionId && collection.isLoading ? (
                <p className="mt-2 text-xs text-fg-subtle">Reading the collection…</p>
              ) : (
                <ImportPreview result={preview} />
              )}
            </div>
          )}

          {source === "mock" && (
            <div className="mt-4">
              <PickList
                items={mocks.data?.items ?? []}
                picked={mockId}
                onPick={setMockId}
                label={(m) => ({ id: m.id, name: m.name, meta: `${m.routes?.length ?? 0} routes` })}
                empty="No mock servers yet. Create one under API → Mock."
                loading={mocks.isLoading}
              />
              {mockId && mock.isLoading ? (
                <p className="mt-2 text-xs text-fg-subtle">Reading the mock server…</p>
              ) : (
                <ImportPreview result={preview} />
              )}
            </div>
          )}

          {source === "catalog" && (
            <div className="mt-4 space-y-3">
              <PickList
                items={catalogApis.data?.items ?? []}
                picked={catalogRef}
                onPick={setCatalogRef}
                label={(a) => ({ id: a.slug, name: a.name })}
                empty="Nothing in the catalog yet. Import a spec under API Catalog."
                loading={catalogApis.isLoading}
              />
              {catalogRef && catalogEndpoints.isLoading ? (
                <p className="text-xs text-fg-subtle">Reading the operations…</p>
              ) : catalogRef && endpoints.length > 0 ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-fg-subtle">
                      {catalogOps.size} of {endpoints.length} operations selected
                    </span>
                    <div className="flex gap-1.5">
                      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setCatalogOps(new Set(endpoints.map((e) => e.id)))}>
                        Select all
                      </Button>
                      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setCatalogOps(new Set())}>
                        Clear
                      </Button>
                    </div>
                  </div>
                  <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border">
                    {endpoints.map((e) => {
                      const on = catalogOps.has(e.id);
                      return (
                        <li key={e.id}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setCatalogOps((prev) => {
                                const next = new Set(prev);
                                if (next.has(e.id)) next.delete(e.id);
                                else next.add(e.id);
                                return next;
                              })
                            }
                            className={cn(
                              "flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                              on ? "text-foreground" : "text-muted-foreground",
                            )}
                          >
                            <span
                              className={cn(
                                "flex size-4 shrink-0 items-center justify-center rounded border",
                                on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
                              )}
                            >
                              {on && <Check className="size-3" />}
                            </span>
                            <span className="w-12 shrink-0 font-mono text-fg-subtle">{e.method}</span>
                            <span className="truncate" title={e.summary ?? e.path}>
                              {e.summary || e.path}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <ImportPreview result={preview} />
                </>
              ) : (
                catalogRef && <p className="text-xs text-fg-subtle">This spec has no operations.</p>
              )}
            </div>
          )}

          {source === "script" && (
            <Notice tone="info" className="mt-4">
              You will land in the script editor with a starter k6 script. Imports are for the request builder, not scripts.
            </Notice>
          )}
        </Panel>
      </Frame>
    </div>
  );
}

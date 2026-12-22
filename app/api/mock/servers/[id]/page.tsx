"use client";

// A mock server's home: its routes as one searchable list. Opening a server from
// the sidebar lands here until a route has been opened on it; after that it
// lands on the last route opened (lib/mock-objects.ts). Switching server or
// route is the topbar's job (components/api/MockCrumb).

import { use, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronRight,
  DatabaseZap,
  FileJson,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { MethodLabel, httpStatusTone } from "@/components/api/method";
import { toast } from "@/components/api/toast";
import { EmptyState, Frame, PageHeader, StatusPill, confirmAction } from "@/components/ops";
import { newSqlRoute, parseOpenApi, routeMode, useMockStore } from "@/lib/api-mock";
import { MOCK_EDITOR, openMockRoute, routeLabel, serverHome } from "@/lib/mock-objects";
import { cn } from "@/lib/utils";

export default function MockServerHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const server = useMockStore((s) => s.servers.find((sv) => sv.id === id) ?? null);
  const { addRoute, renameServer, deleteServer, importRoutes } = useMockStore();

  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState(false);
  const openApiRef = useRef<HTMLInputElement>(null);

  const needle = q.trim().toLowerCase();
  const routes = useMemo(
    () =>
      (server?.routes ?? []).filter(
        (r) => !needle || `${r.method} ${r.name} ${r.path}`.toLowerCase().includes(needle),
      ),
    [server, needle],
  );

  const add = (sql: boolean) => {
    if (!server) return;
    const routeId = addRoute(server.id, sql ? newSqlRoute() : undefined);
    openMockRoute(router.push, server.id, routeId);
  };

  const handleOpenApiFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((text) => {
      const parsed = parseOpenApi(text);
      if (!parsed) {
        toast.error("Not a recognizable OpenAPI 3 / Swagger 2 JSON document");
        return;
      }
      const newId = importRoutes(parsed.name, parsed.routes);
      toast.success(`Imported ${parsed.routes.length} routes into a new server, "${parsed.name}"`);
      router.push(serverHome(newId));
    });
  };

  const remove = async () => {
    if (!server) return;
    const ok = await confirmAction({
      title: `Delete mock server "${server.name}"?`,
      description: "The server and all of its routes are removed.",
      confirmLabel: "Delete server",
      tone: "danger",
    });
    if (!ok) return;
    deleteServer(server.id);
    router.push(MOCK_EDITOR);
  };

  if (!server) {
    return (
      <div className="@container w-full space-y-5 p-3 sm:p-4">
        <EmptyState
          icon={<Server />}
          title="Mock server not found"
          description="It may have been deleted, or it was made in another browser — mock servers are kept in this browser."
          action={<Button variant="outline" onClick={() => router.push(MOCK_EDITOR)}>Open mock servers</Button>}
        />
      </div>
    );
  }

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title={server.name}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => add(false)}>
              <Plus className="size-3.5" />
              Mock route
            </Button>
            <Button variant="outline" size="sm" onClick={() => add(true)}>
              <DatabaseZap className="size-3.5" />
              SQL endpoint
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Server actions" className="size-8" />}>
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => setRenaming(true)}>
                  <Pencil className="size-3.5" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openApiRef.current?.click()}>
                  <Upload className="size-3.5" />
                  Import OpenAPI
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive" onClick={remove}>
                  <Trash2 className="size-3.5" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={openApiRef} type="file" accept=".json,application/json" className="hidden" onChange={handleOpenApiFile} />
          </>
        }
      >
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Server aria-hidden className="size-3.5" />
          <span className="font-mono text-xs">{server.baseUrl}</span>
        </span>
      </PageHeader>

      <Frame
        crumbs={[server.name, "Routes on this server"]}
        description="Every route the server answers. Opening one remembers it, so the sidebar returns you there next time."
        bodyClassName="p-0 space-y-0 sm:p-0"
        right={
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a route"
              className="h-7 w-56 pl-7 text-sm"
            />
          </div>
        }
      >
        <QueryState
          isLoading={false}
          isEmpty={routes.length === 0}
          emptyIcon={FileJson}
          emptyTitle={server.routes.length === 0 ? "No routes yet" : "No route matches"}
          emptyText={server.routes.length === 0 ? "Add a mock route or a SQL endpoint, or import OpenAPI." : "Try another name or path."}
        >
          <ul>
            {routes.map((r) => (
              <li key={r.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => openMockRoute(router.push, server.id, r.id)}
                  className={cn(
                    "group flex h-9 w-full items-center gap-2.5 px-3 text-left text-sm hover:bg-muted/40 sm:px-4",
                    !r.enabled && "opacity-50",
                  )}
                >
                  <MethodLabel method={r.method} className="w-12" />
                  <span className="min-w-0 shrink-0 truncate font-medium">{routeLabel(r)}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{r.path}</span>
                  {!r.enabled && <span className="shrink-0 text-xs text-muted-foreground">disabled</span>}
                  {routeMode(r) === "sql" ? (
                    <DatabaseZap aria-label="SQL endpoint" className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <StatusPill status={httpStatusTone(r.status)} className="w-10 justify-center tabular-nums">
                      {r.status}
                    </StatusPill>
                  )}
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                </button>
              </li>
            ))}
          </ul>
        </QueryState>
      </Frame>

      {renaming && (
        <RenameServerDialog
          name={server.name}
          onClose={() => setRenaming(false)}
          onSave={(name) => renameServer(server.id, name)}
        />
      )}
    </div>
  );
}

function RenameServerDialog({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const submit = () => {
    if (value.trim()) onSave(value.trim());
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename mock server</DialogTitle>
        </DialogHeader>
        <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} className="h-8 text-xs" />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

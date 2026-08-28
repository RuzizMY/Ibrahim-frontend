"use client";

// Git connections are workspace-scoped credentials, not a property of any one
// pipeline — they belong beside the other connectors rather than buried in an
// import wizard. Adding one here is what makes repositories pickable in
// /apps/new.

import { useState } from "react";
import { Github, Loader2, Plus, Trash2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCreateGitConnection,
  useDeleteGitConnection,
  useGitConnections,
} from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";

type Provider = "github" | "gitlab" | "bitbucket";

const PROVIDER_HINTS: Record<Provider, string> = {
  github: "ghp_… — needs repo and read:org",
  gitlab: "glpat-… — needs read_api and read_repository",
  bitbucket: "app password with repository:read",
};

export function GitConnectionsPanel() {
  const q = useGitConnections();
  const createM = useCreateGitConnection();
  const deleteM = useDeleteGitConnection();

  const [provider, setProvider] = useState<Provider>("github");
  const [token, setToken] = useState("");
  const [baseUrl, setBaseUrl] = useState("");

  const connections = q.data?.items ?? [];

  const connect = () => {
    if (!token.trim()) return;
    createM.mutate(
      { provider, authType: "pat", token: token.trim(), baseUrl: baseUrl.trim() || undefined },
      {
        onSuccess: () => {
          setToken("");
          setBaseUrl("");
          toast.success("Git connection added");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not connect"),
      },
    );
  };

  return (
    <div className="space-y-6 p-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Connected accounts</CardTitle>
          <CardDescription>
            Repositories from these accounts can be turned into applications.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <QueryState
            isLoading={q.isLoading}
            isError={q.isError}
            error={q.error}
            isEmpty={connections.length === 0}
            emptyIcon={Github}
            emptyTitle="No git connections"
            emptyText="Add a personal access token below to import repositories."
            onRetry={() => q.refetch()}
          >
            <div className="divide-y divide-border/50">
              {connections.map((c) => (
                <div key={c.id} className="flex items-center gap-3 px-6 py-3">
                  <Github className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{c.accountLogin}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.provider} · {c.authType}
                      {c.baseUrl && <span className="ml-2 font-mono">{c.baseUrl}</span>}
                    </div>
                  </div>
                  {c.scopes.length > 0 && (
                    <Badge variant="outline" className="hidden shrink-0 font-mono text-[10px] sm:inline-flex">
                      {c.scopes.join(" ")}
                    </Badge>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    disabled={deleteM.isPending}
                    onClick={() =>
                      deleteM.mutate(c.id, {
                        onSuccess: () => toast.success("Connection removed"),
                        onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Add a connection</CardTitle>
          <CardDescription>
            The token is stored in the backend vault — it never reaches the browser again.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Provider</Label>
              <Select value={provider} onValueChange={(v) => setProvider((v ?? "github") as Provider)}>
                <SelectTrigger className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="github">GitHub</SelectItem>
                  <SelectItem value="gitlab">GitLab</SelectItem>
                  <SelectItem value="bitbucket">Bitbucket</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Base URL (self-hosted only)</Label>
              <Input
                value={baseUrl}
                placeholder="https://git.internal"
                className="font-mono text-xs"
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Access token</Label>
            <Input
              value={token}
              type="password"
              placeholder={PROVIDER_HINTS[provider]}
              className="font-mono text-xs"
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button size="sm" disabled={!token.trim() || createM.isPending} onClick={connect}>
              {createM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Connect
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

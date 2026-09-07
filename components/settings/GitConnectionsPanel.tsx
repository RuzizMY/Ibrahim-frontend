"use client";

// Git connections are workspace-scoped credentials, not a property of any one
// pipeline — they belong beside the other connectors rather than buried in an
// import wizard. Adding one here is what makes repositories pickable in
// /apps/new. One connection is an ACCOUNT, not a repository: every repo the
// token can see becomes importable, which is why the tile shows the login and
// the granted scopes rather than a repo name.

import { useState } from "react";
import { Github, Gitlab, GitBranch, Link2, Loader2, Plus, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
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

const PROVIDER_META: Record<Provider, { label: string; icon: LucideIcon }> = {
  github: { label: "GitHub", icon: Github },
  gitlab: { label: "GitLab", icon: Gitlab },
  bitbucket: { label: "Bitbucket", icon: GitBranch },
};

export function GitConnectionsPanel() {
  const q = useGitConnections();
  const createM = useCreateGitConnection();
  const deleteM = useDeleteGitConnection();

  const [provider, setProvider] = useState<Provider>("github");
  const [token, setToken] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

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

  const remove = (id: string) => {
    setConfirmId(null);
    deleteM.mutate(id, {
      onSuccess: () => toast.success("Connection removed"),
      onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-8">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-sm">Connected accounts</CardTitle>
              <CardDescription>
                Every repository each account can see is importable as an application — a
                connection is the account, not one repo.
              </CardDescription>
            </div>
            {connections.length > 0 && (
              <Badge variant="outline" className="shrink-0">
                {connections.length} connected
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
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
            <div className="grid gap-3 md:grid-cols-2">
              {connections.map((c) => {
                const meta = PROVIDER_META[c.provider] ?? PROVIDER_META.github;
                const Icon = meta.icon;
                const confirming = confirmId === c.id;
                return (
                  <div
                    key={c.id}
                    className="flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/20 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/60 bg-background">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium" title={c.accountLogin}>
                          {c.accountLogin}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span>{meta.label}</span>
                          <span aria-hidden>·</span>
                          <span className="uppercase">{c.authType}</span>
                          <span aria-hidden>·</span>
                          <span>added {new Date(c.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${c.accountLogin}`}
                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                        disabled={deleteM.isPending}
                        onClick={() => setConfirmId(confirming ? null : c.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    {c.baseUrl && (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Link2 className="h-3 w-3 shrink-0" />
                        <span className="truncate font-mono" title={c.baseUrl}>
                          {c.baseUrl}
                        </span>
                      </div>
                    )}

                    {c.scopes.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {c.scopes.map((scope) => (
                          <Badge
                            key={scope}
                            variant="outline"
                            className="border-border/60 font-mono text-[10px] font-normal text-muted-foreground"
                          >
                            {scope}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {confirming && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2">
                        <span className="text-xs text-muted-foreground">
                          Remove this account? Applications already using it block the delete.
                        </span>
                        <div className="flex gap-2">
                          <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                            Cancel
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={deleteM.isPending}
                            onClick={() => remove(c.id)}
                          >
                            {deleteM.isPending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Remove"
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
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

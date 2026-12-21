"use client";

// docs/CONNECT_APPS.md §4.7 — "Connect AWS": a CloudFormation stack in the customer's
// account makes one read-only role that trusts this deployment with an external id
// minted per connection. The stack reports the role back on its own when the API is
// reachable from AWS; otherwise the person pastes the stack's RoleArn output.

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { Notice } from "@/components/ops";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useAwsConnectPending,
  useAwsConnectStatus,
  usePasteAwsRole,
  useStartAwsConnect,
} from "@/hooks/api/useCloudAccounts";
import { api } from "@/lib/api";
import type {
  AwsConnectStart,
  CloudAccount,
} from "@/lib/api/endpoints/cloud-accounts";

const REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-north-1",
  "ap-south-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ap-northeast-2",
  "sa-east-1",
];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function AwsConnect({
  onConnected,
}: {
  onConnected?: (account: CloudAccount) => void;
}) {
  const status = useAwsConnectStatus();
  const startM = useStartAwsConnect();
  const pasteM = usePasteAwsRole();
  const [name, setName] = useState("Production AWS");
  const [region, setRegion] = useState("us-east-1");
  const [started, setStarted] = useState<AwsConnectStart | null>(null);
  const [roleArn, setRoleArn] = useState("");
  const pending = useAwsConnectPending(started?.id ?? null);
  const done = useRef<string | null>(null);

  const state = pending.data ?? started;
  const accountId = state?.state === "connected" ? state.accountId : null;

  // hand the new row to the caller once, the same way the form does after a save
  useEffect(() => {
    if (!accountId || done.current === accountId) return;
    done.current = accountId;
    api.cloudAccounts
      .get(accountId)
      .then((account) => {
        toast.success(`${account.name} connected`);
        setStarted(null);
        setRoleArn("");
        onConnected?.(account);
      })
      .catch((e) =>
        toast.error(errorText(e), "Connected, but could not load the account"),
      );
  }, [accountId, onConnected]);

  if (!status.data?.configured) return null;

  const downloadTemplate = async () => {
    try {
      const template = await api.cloudAccounts.awsConnect.template();
      const blob = new Blob([JSON.stringify(template, null, 2)], {
        type: "application/json",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${started?.stackName ?? "ibrahim-read"}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.error(errorText(e), "Download failed");
    }
  };

  const start = () =>
    startM.mutate(
      { name: name.trim(), region },
      {
        onSuccess: (s) => setStarted(s),
        onError: (e) => toast.error(errorText(e), "Could not start"),
      },
    );

  const paste = () =>
    started &&
    pasteM.mutate(
      { id: started.id, roleArn: roleArn.trim() },
      { onError: (e) => toast.error(errorText(e), "Not connected") },
    );

  const callback = Boolean(started?.parameters.CallbackUrl);
  const params = started
    ? (Object.entries(started.parameters).filter(([, v]) => v) as Array<
        [string, string]
      >)
    : [];

  return (
    <div className="space-y-1.5">
      <div className="space-y-3 rounded-md border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <IntegrationMark id="aws" label="AWS" className="size-5" />
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-foreground">
              Connect with CloudFormation
            </p>
            <p className="text-[11px] text-fg-subtle">
              One stack makes one read-only role (inventory, cost, metrics). No
              keys leave AWS. Delete the stack to revoke.
            </p>
          </div>
        </div>

        {!started && (
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Account name"
              className="h-8 text-xs"
            />
            <Select
              value={region}
              onValueChange={(v) => setRegion(v ?? "us-east-1")}
            >
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REGIONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              disabled={!name.trim() || startM.isPending}
              onClick={start}
            >
              {startM.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                "Connect AWS"
              )}
            </Button>
          </div>
        )}

        {started && state?.state !== "connected" && (
          <ol className="list-decimal space-y-3 pl-5 text-xs text-muted-foreground">
            <li>
              {started.quickCreateUrl ? (
                <>
                  Open the stack in the AWS console, signed in to the account
                  you want to connect. Tick the IAM acknowledgement and press{" "}
                  <span className="text-foreground">Create stack</span>.
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      render={
                        <a
                          href={started.quickCreateUrl}
                          target="_blank"
                          rel="noreferrer"
                        />
                      }
                    >
                      Open CloudFormation{" "}
                      <ExternalLink className="ml-1 size-3.5" />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  Download the template, then in CloudFormation choose{" "}
                  <span className="text-foreground">
                    Create stack → Upload a template file
                  </span>{" "}
                  with the stack name and parameter values below.
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={downloadTemplate}
                    >
                      <Download className="mr-1 size-3.5" /> Download template
                    </Button>
                  </div>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-fg-subtle">Stack name</dt>
                    <dd className="break-all font-mono text-foreground">
                      {started.stackName}
                    </dd>
                    {params.map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-fg-subtle">{k}</dt>
                        <dd className="break-all font-mono text-foreground">
                          {v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </li>
            <li>
              {callback ? (
                <span className="inline-flex items-center gap-1.5">
                  {state?.state === "waiting" && (
                    <Loader2 className="size-3 animate-spin" />
                  )}
                  The stack reports its role to Ibrahim when it finishes. If
                  nothing happens, paste its{" "}
                  <span className="text-foreground">RoleArn</span> output:
                </span>
              ) : (
                <>
                  When the stack finishes, paste its{" "}
                  <span className="text-foreground">RoleArn</span> output:
                </>
              )}
              <div className="mt-2 flex gap-2">
                <Input
                  value={roleArn}
                  onChange={(e) => setRoleArn(e.target.value)}
                  placeholder="arn:aws:iam::123456789012:role/ibrahim-read-…"
                  className="h-8 font-mono text-xs"
                />
                <Button
                  size="sm"
                  disabled={!roleArn.trim() || pasteM.isPending}
                  onClick={paste}
                >
                  {pasteM.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    "Connect"
                  )}
                </Button>
              </div>
            </li>
          </ol>
        )}

        {state?.state === "failed" && state.error && (
          <Notice tone="error">{state.error}</Notice>
        )}
        {pending.isError && started && (
          <Notice tone="warn">This connection expired. Start again.</Notice>
        )}

        {started && state?.state !== "connected" && (
          <button
            type="button"
            className="text-[11px] text-fg-subtle hover:text-foreground"
            onClick={() => setStarted(null)}
          >
            Start over
          </button>
        )}
      </div>
      <p className="text-[11px] text-fg-subtle">
        Or use a role ARN or access keys below.
      </p>
    </div>
  );
}

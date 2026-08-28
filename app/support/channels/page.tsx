"use client";

// PLAN_10 Phase 3 — channel management. The browser SDK / REST doors ship from
// Phase 2; email/Telegram/Slack/WhatsApp/Teams channels are support_channels
// rows wired to data-source connectors, each with its own inbound webhook URL.
import Link from "next/link";
import { useState } from "react";
import {
  Braces,
  Check,
  Code2,
  Copy,
  KeyRound,
  Mail,
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Slack,
  Trash2,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { API_ORIGIN, isApiError } from "@/lib/api";
import type { SupportChannel, SupportChannelKind } from "@/lib/api/endpoints/support";
import {
  SUPPORT_CHANNEL_KINDS,
  SUPPORT_CHANNEL_SOURCE_TYPES,
} from "@/lib/api/endpoints/support";
import {
  useCreateSupportChannel,
  useDeleteSupportChannel,
  useSupportChannels,
  useTestSupportChannel,
  useUpdateSupportChannel,
} from "@/hooks/api/useSupport";
import { useDataSources } from "@/hooks/api/useDataSources";
import { CHANNEL_LABEL, timeAgo } from "@/components/support/shared";

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-md border border-border/60 bg-muted/40 p-3 pr-12 font-mono text-xs">
        {text}
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-2 top-2 h-7 w-7"
        onClick={() => {
          void navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
    </div>
  );
}

const EMBED_SNIPPET = (origin: string) => `<script src="${origin}/support-sdk/support.js"></script>
<script>
  IbrahimSupport.init({
    apiUrl: "${API_ORIGIN}",
    token: "ibr_YOUR_INGEST_TOKEN",        // scope: ingest:support
    applicationId: "YOUR_APP_ID",          // optional — from /apps
    user: {                                // optional — identifies the reporter
      id: "user-123",
      email: "user@example.com",
      name: "Jane Doe",
    },
    position: "bottom-right",
    color: "#6366f1",
    // Branding — the button is a circle. Omit logoUrl and the widget uses
    // ${origin}/logo_ibrahim.png; pass "" for a plain coloured button.
    logoUrl: "${origin}/logo_ibrahim.png",
    title: "Report a problem",
  });
</script>`;

const API_SNIPPET = `curl -X POST ${API_ORIGIN}/api/v1/support/diagnostics/browser \\
  -H "Authorization: Bearer ibr_YOUR_INGEST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "description": "Checkout fails with HTTP 500",
    "user": { "email": "user@example.com", "name": "Jane" },
    "page": { "url": "https://shop.example/checkout" },
    "errors": [{ "message": "TypeError: x is undefined", "ts": 0 }]
  }'`;

const KIND_ICON: Record<SupportChannelKind, LucideIcon> = {
  email: Mail,
  telegram: Send,
  slack: Slack,
  whatsapp: MessageCircle,
  teams: Users,
};

/** where to paste the webhook URL, per provider */
const KIND_HINT: Record<SupportChannelKind, string> = {
  email:
    "Point your inbound-email service (Resend inbound, Mailgun routes, SES) at the webhook URL as a JSON POST. Replies keep the [SUP-n] subject tag, which threads customer answers back onto the case.",
  telegram:
    "Register the webhook with Telegram: call setWebhook on your bot with this URL. Direct messages to the bot open cases; replies go back into the same chat.",
  slack:
    "In your Slack app, enable Event Subscriptions with this URL and subscribe to message events. The URL-verification handshake is answered automatically. Replies thread when the connector has a bot token.",
  whatsapp:
    "In Meta's WhatsApp configuration, set this URL as the callback and use the channel's verify token (defaults to the webhook token in the URL). Messages to your number open cases keyed by the sender's phone.",
  teams:
    "Development adapter: POST Bot Framework message activities to this URL. Outbound replies broadcast through the connector's incoming-webhook.",
};

function ChannelCard({
  channel,
  sourceName,
}: {
  channel: SupportChannel;
  sourceName: string | null;
}) {
  const update = useUpdateSupportChannel();
  const remove = useDeleteSupportChannel();
  const test = useTestSupportChannel();
  const [showHint, setShowHint] = useState(false);
  const Icon = KIND_ICON[channel.kind] ?? MessageSquare;

  const runTest = async () => {
    try {
      const res = await test.mutateAsync({ id: channel.id });
      if (res.ok) toast.success(`Test delivered (${res.latencyMs}ms)`);
      else toast.error(res.message ?? "Test delivery failed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Test delivery failed");
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Icon className="h-4 w-4" />
              {channel.name}
            </CardTitle>
            <CardDescription>
              {CHANNEL_LABEL[channel.kind] ?? channel.kind}
              {sourceName ? ` · via ${sourceName}` : " · no connector (inbound only)"}
              {channel.lastEventAt ? ` · last message ${timeAgo(channel.lastEventAt)}` : " · no messages yet"}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {/* PLAN_10 Phase 8 — an unsigned door accepts a forged POST as readily
                as a real delivery, so the state is on the card, not buried in settings */}
            {channel.signatureVerified === false && (
              <Badge
                variant="outline"
                className="border-amber-500 text-amber-500"
                title={`Add ${channel.signingSecretKey} to this channel's connector so inbound deliveries can be verified`}
              >
                <ShieldAlert className="mr-1 h-3 w-3" />
                unsigned
              </Badge>
            )}
            {channel.signatureVerified === true && (
              <Badge variant="outline" className="border-emerald-500 text-emerald-500" title="Inbound deliveries are signature-verified">
                <ShieldCheck className="mr-1 h-3 w-3" />
                signed
              </Badge>
            )}
            {channel.enabled ? (
              <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                enabled
              </Badge>
            ) : (
              <Badge variant="outline" className="border-amber-500 text-amber-500">
                disabled
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Inbound webhook URL</p>
            <button
              className="text-xs text-primary hover:underline"
              onClick={() => setShowHint((v) => !v)}
            >
              {showHint ? "hide setup" : "how to connect"}
            </button>
          </div>
          <CopyBlock text={channel.webhookUrl} />
          {showHint && <p className="text-xs text-muted-foreground">{KIND_HINT[channel.kind]}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={test.isPending || !channel.sourceId}
            onClick={() => void runTest()}
          >
            {test.isPending ? "Sending…" : "Send test message"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() =>
              void update
                .mutateAsync({ id: channel.id, body: { enabled: !channel.enabled } })
                .catch((err) => toast.error(isApiError(err) ? err.message : "Update failed"))
            }
          >
            {channel.enabled ? "Disable" : "Enable"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-muted-foreground hover:text-destructive"
            disabled={remove.isPending}
            onClick={() =>
              void remove
                .mutateAsync(channel.id)
                .catch((err) => toast.error(isApiError(err) ? err.message : "Delete failed"))
            }
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ConnectChannelDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateSupportChannel();
  const sources = useDataSources();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SupportChannelKind>("email");
  const [sourceId, setSourceId] = useState<string>("");

  const compatible = (sources.data?.items ?? []).filter((s) =>
    SUPPORT_CHANNEL_SOURCE_TYPES[kind].includes(s.type),
  );

  const submit = async () => {
    if (!name.trim()) return;
    try {
      await create.mutateAsync({
        name: name.trim(),
        kind,
        sourceId: sourceId || null,
      });
      toast.success("Channel connected — paste the webhook URL into the provider");
      setName("");
      setSourceId("");
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create channel");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect a channel</DialogTitle>
          <DialogDescription>
            Inbound messages thread into cases; agents reply through the same door. Outbound
            delivery uses a connector from{" "}
            <Link href="/settings" className="text-primary hover:underline">
              Settings → Connections
            </Link>
            .
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Support inbox, Sales Telegram"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Kind</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                if (!v) return;
                setKind(v as SupportChannelKind);
                setSourceId("");
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUPPORT_CHANNEL_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {CHANNEL_LABEL[k] ?? k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Connector (outbound replies)</Label>
            <Select value={sourceId} onValueChange={(v) => setSourceId(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder={compatible.length ? "Select a connector" : "None available"} />
              </SelectTrigger>
              <SelectContent>
                {compatible.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.type})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {compatible.length === 0
                ? `No ${SUPPORT_CHANNEL_SOURCE_TYPES[kind].join(" / ")} connector yet — add one in Settings, or connect inbound-only now.`
                : `Compatible types: ${SUPPORT_CHANNEL_SOURCE_TYPES[kind].join(", ")}.`}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={create.isPending || !name.trim()}>
              {create.isPending ? "Connecting…" : "Connect"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function SupportChannelsPage() {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const channelsQuery = useSupportChannels();
  const sources = useDataSources();
  const [connectOpen, setConnectOpen] = useState(false);

  const sourceName = (id: string | null) =>
    id ? ((sources.data?.items ?? []).find((s) => s.id === id)?.name ?? null) : null;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Channels</h1>
          <p className="text-sm text-muted-foreground">
            Doors a support case can come through. Every channel lands in the same inbox.
          </p>
        </div>
        <Button onClick={() => setConnectOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          Connect channel
        </Button>
      </div>

      <QueryState
        isLoading={channelsQuery.isLoading}
        isError={channelsQuery.isError}
        error={channelsQuery.error}
        onRetry={() => channelsQuery.refetch()}
      >
        {(channelsQuery.data?.items.length ?? 0) > 0 ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {(channelsQuery.data?.items ?? []).map((ch) => (
              <ChannelCard key={ch.id} channel={ch} sourceName={sourceName(ch.sourceId)} />
            ))}
          </div>
        ) : (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4" />
                    Email · Telegram · Slack · WhatsApp · Teams
                  </CardTitle>
                  <CardDescription>
                    Connect a channel to receive customer messages as cases and reply from the case
                    view through the original channel. Credentials come from the connectors in
                    Settings; each channel gets its own inbound webhook URL.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                  available
                </Badge>
              </div>
            </CardHeader>
          </Card>
        )}
      </QueryState>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Code2 className="h-4 w-4" />
                Browser SDK
              </CardTitle>
              <CardDescription>
                A floating support button for any website. Captures console output, JavaScript
                errors, a network summary, page and browser metadata, and an optional screenshot —
                redacted client-side and again on ingest.
              </CardDescription>
            </div>
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              available
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <KeyRound className="h-4 w-4" />
              1 · Create an ingest token
            </p>
            <p className="text-sm text-muted-foreground">
              In{" "}
              <Link href="/settings" className="text-primary hover:underline">
                Settings → API tokens
              </Link>
              , create a token with only the <code className="rounded bg-muted px-1">ingest:support</code>{" "}
              scope. It is write-only: it can open problem reports and nothing else, so it is safe
              to ship inside customer-facing JavaScript.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">2 · Embed the widget</p>
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <CopyBlock text={EMBED_SNIPPET(origin)} />
              </div>
              <div className="hidden w-40 shrink-0 flex-col items-center gap-2 rounded-lg border border-border/60 bg-muted/30 p-4 sm:flex">
                <div className="flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-full bg-white shadow-lg ring-1 ring-black/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/logo_ibrahim.png"
                    alt="Support widget button"
                    className="h-full w-full rounded-full object-cover"
                  />
                </div>
                <p className="text-center text-[11px] leading-tight text-muted-foreground">
                  Floating button preview — your logo in a circle frame
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">3 · Reports become cases</p>
            <p className="text-sm text-muted-foreground">
              Each report opens a case on the <code className="rounded bg-muted px-1">browser_sdk</code>{" "}
              channel (or appends evidence to an existing one), matches the reporter to a customer
              by email, and shows up in the{" "}
              <Link href="/support/inbox" className="text-primary hover:underline">
                inbox
              </Link>{" "}
              with the full technical evidence attached.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Braces className="h-4 w-4" />
                REST API
              </CardTitle>
              <CardDescription>
                Post diagnostic reports directly — for native apps, backends, or custom widgets.
              </CardDescription>
            </div>
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              available
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <CopyBlock text={API_SNIPPET} />
        </CardContent>
      </Card>

      <ConnectChannelDialog open={connectOpen} onClose={() => setConnectOpen(false)} />
    </div>
  );
}

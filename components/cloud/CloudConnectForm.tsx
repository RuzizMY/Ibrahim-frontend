"use client";

// The provider credential form. Shared by the /cloud connect modal and the
// Cloud tab of /settings, so both write the vault the same way.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Loader2, Plus } from "lucide-react";
import { useCreateCloudAccount } from "@/hooks/api/useCloudAccounts";
import type {
  CloudAccount,
  CloudAccountProvider,
  CloudAccountSecrets,
} from "@/lib/api/endpoints/cloud-accounts";
import { OAuthConnect } from "@/components/settings/OAuthConnect";
import { AwsConnect } from "@/components/cloud/AwsConnect";
import { CLOUD_PROVIDERS, type CloudProviderSpec } from "@/components/cloud/shared";

export function CloudConnectForm({
  initialProvider = "aws",
  lockProvider = false,
  providers = CLOUD_PROVIDERS,
  onCreated,
  className,
}: {
  initialProvider?: CloudAccountProvider;
  /** Hide the provider picker — for provider-specific surfaces like /settings → Cloudflare. */
  lockProvider?: boolean;
  /** Which providers the picker offers — `/cloud` leaves the edge ones out. */
  providers?: CloudProviderSpec[];
  onCreated?: (account: CloudAccount) => void;
  className?: string;
}) {
  const createM = useCreateCloudAccount();

  const [provider, setProvider] = useState<CloudAccountProvider>(initialProvider);
  const [name, setName] = useState("");
  const [config, setConfig] = useState<Record<string, string>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const spec = CLOUD_PROVIDERS.find((p) => p.key === provider)!;

  const selectProvider = (p: CloudAccountProvider) => {
    setProvider(p);
    setConfig({});
    setSecrets({});
    setError(null);
  };

  const requiredSecretsFilled = spec.secrets
    .filter((f) => !f.optional)
    .every((f) => (secrets[f.key] ?? "").trim().length > 0);
  const canSave = name.trim().length > 0 && requiredSecretsFilled && !createM.isPending;

  const handleSave = () => {
    if (!canSave) return;
    // Drop empty optional fields so we never write blank secrets.
    const cleanSecrets: Record<string, string> = {};
    for (const [k, v] of Object.entries(secrets)) if (v.trim()) cleanSecrets[k] = v.trim();
    const cleanConfig: Record<string, string> = {};
    for (const [k, v] of Object.entries(config)) if (v.trim()) cleanConfig[k] = v.trim();

    createM.mutate(
      { name: name.trim(), provider, config: cleanConfig, secrets: cleanSecrets as CloudAccountSecrets },
      {
        onSuccess: (account) => {
          setName("");
          setConfig({});
          setSecrets({});
          setError(null);
          onCreated?.(account);
        },
        onError: (e) => setError(e instanceof Error ? e.message : "Failed to connect account"),
      },
    );
  };

  return (
    <div className={cn("space-y-4", className)}>
      {/* Provider picker */}
      <div className={cn("grid grid-cols-3 gap-1.5", lockProvider && "hidden")}>
        {providers.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={provider === p.key}
            onClick={() => selectProvider(p.key)}
            className={cn(
              "rounded-md border px-2 py-1.5 text-xs transition-colors duration-200",
              provider === p.key
                ? "border-border-strong bg-elev-3 text-foreground"
                : "border-border text-fg-subtle hover:border-border-strong hover:text-foreground",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* docs/CONNECT_APPS.md §4.6 / §4.8 — sign in instead of pasting a token; the form stays */}
      {(provider === "cloudflare" || provider === "digitalocean") && (
        <div className="space-y-1.5">
          <OAuthConnect provider={provider} />
          <p className="text-[11px] text-fg-subtle">
            {provider === "cloudflare" ? "Or use an account id and API token below." : "Or use an API token below."}
          </p>
        </div>
      )}

      {/* docs/CONNECT_APPS.md §4.7 — a CloudFormation read role instead of keys; hidden when not set up here */}
      {provider === "aws" && <AwsConnect onConnected={onCreated} />}

      {/* Name */}
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Account name</span>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Production AWS"
          className="h-8 text-xs"
        />
      </div>

      {/* Config (non-secret) */}
      {spec.config.map((f) => (
        <div key={f.key} className="space-y-1.5">
          <span className="text-xs text-muted-foreground">{f.label}</span>
          <Input
            value={config[f.key] ?? ""}
            onChange={(e) => setConfig((prev) => ({ ...prev, [f.key]: e.target.value }))}
            placeholder={f.placeholder}
            className="h-8 text-xs"
          />
        </div>
      ))}

      {/* Secret fields */}
      {spec.secrets.map((f) =>
        f.textarea ? (
          <div key={f.key} className="space-y-1.5">
            <span className="text-xs text-muted-foreground">
              {f.label}{f.optional && <span className="text-fg-subtle"> (optional)</span>}
            </span>
            <textarea
              value={secrets[f.key] ?? ""}
              onChange={(e) => setSecrets((prev) => ({ ...prev, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              rows={4}
              className="w-full rounded-md border border-input bg-elev-3 px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </div>
        ) : (
          <div key={f.key} className="space-y-1.5">
            <span className="text-xs text-muted-foreground">
              {f.label}{f.optional && <span className="text-fg-subtle"> (optional)</span>}
            </span>
            <Input
              type="password"
              value={secrets[f.key] ?? ""}
              onChange={(e) => setSecrets((prev) => ({ ...prev, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              className="h-8 text-xs"
            />
          </div>
        ),
      )}

      {error && <div className="rounded-md bg-error/12 px-2.5 py-1.5 text-[11px] text-error">{error}</div>}

      <Button size="sm" className="w-full h-8 gap-1.5 text-xs" disabled={!canSave} onClick={handleSave}>
        {createM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
        Connect account
      </Button>
      <div className="text-[11px] leading-relaxed text-fg-subtle">
        Credentials are stored encrypted in the vault and never returned in plaintext except via an audited reveal (admin only).
      </div>
    </div>
  );
}

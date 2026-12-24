// The official mark of a connector, cloud provider or git host.
//
// Brand marks are the exception to "Lucide only" (CLAUDE.md), the same one
// FrameworkMark makes: on a page that lists thirty integrations a reader finds
// Slack by its mark long before they read the word. Marks come from
// `simple-icons` (CC0), imported by name. A few brands asked simple-icons to
// remove theirs (Microsoft, Amazon, Slack, Oracle), so those are drawn here
// from their published shapes. A connector with no public mark (SMTP, a bearer
// token, SQL Account) falls back to a Lucide glyph — never a wrong logo.

import type { ReactNode } from "react";
import {
  siAkamai,
  siApache,
  siBitbucket,
  siClickup,
  siClickhouse,
  siCloudflare,
  siCockroachlabs,
  siDigitalocean,
  siElasticsearch,
  siGithub,
  siGitlab,
  siGooglecloud,
  siGoogledrive,
  siHetzner,
  siJira,
  siMariadb,
  siMinio,
  siMongodb,
  siMysql,
  siNotion,
  siPagerduty,
  siPostgresql,
  siRedis,
  siResend,
  siSupabase,
  siTelegram,
  siTimescale,
  siVultr,
  siWhatsapp,
  type SimpleIcon,
} from "simple-icons";
import { Database, KeyRound, Mail } from "lucide-react";
import { cn } from "@/lib/utils";

/** Relative luminance of a `RRGGBB` hex — to tell a mark that would vanish. */
function luminance(hex: string): number {
  const ch = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

function Simple({ icon, label, className }: { icon: SimpleIcon; label: string; className?: string }) {
  const l = luminance(icon.hex);
  // too dark for the dark theme or too light for the light one → follow the text
  const fill = l < 0.06 || l > 0.85 ? "currentColor" : `#${icon.hex}`;
  return (
    <svg role="img" viewBox="0 0 24 24" aria-label={label} className={className} fill={fill}>
      <title>{label}</title>
      <path d={icon.path} />
    </svg>
  );
}

type Drawn = (p: { className?: string; label: string }) => ReactNode;

const Svg = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <svg role="img" viewBox="0 0 24 24" aria-label={label} className={className} fill="none">
    <title>{label}</title>
    {children}
  </svg>
);

/** Slack's hash: four colours, each a bar and a rounded stub. */
const SlackMark: Drawn = (p) => (
  <Svg {...p}>
    <g strokeLinecap="round" strokeWidth="3.4">
      <path d="M3.6 9.8h5.4M9.8 3.6v1" stroke="#36C5F0" />
      <path d="M14.2 3.6v5.4M20.4 9.8h-1" stroke="#2EB67D" />
      <path d="M20.4 14.2H15M14.2 20.4v-1" stroke="#ECB22E" />
      <path d="M9.8 20.4V15M3.6 14.2h1" stroke="#E01E5A" />
    </g>
  </Svg>
);

/** Microsoft's four squares — used where the product has no public mark of its own. */
const MicrosoftMark: Drawn = (p) => (
  <Svg {...p}>
    <rect x="2" y="2" width="9.5" height="9.5" fill="#F25022" />
    <rect x="12.5" y="2" width="9.5" height="9.5" fill="#7FBA00" />
    <rect x="2" y="12.5" width="9.5" height="9.5" fill="#00A4EF" />
    <rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#FFB900" />
  </Svg>
);

const TeamsMark: Drawn = (p) => (
  <Svg {...p}>
    <circle cx="18.5" cy="6" r="2.6" fill="#7B83EB" />
    <path d="M14 10h7.2c.7 0 1.3.6 1.3 1.3v4.9a3.6 3.6 0 0 1-3.6 3.6h-.3A4.6 4.6 0 0 1 14 15.2Z" fill="#7B83EB" />
    <circle cx="12" cy="5" r="3" fill="#5059C9" />
    <path d="M6.5 9h10c.6 0 1 .4 1 1v6.4a5.6 5.6 0 0 1-11 1.4Z" fill="#5059C9" />
    <rect x="1.5" y="7" width="11" height="11" rx="1.4" fill="#4B53BC" />
    <path d="M4.3 9.9h5.4M7 9.9v5.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
  </Svg>
);

const AzureMark: Drawn = (p) => (
  <Svg {...p}>
    <path d="M8.6 2.6h6.2L8.4 21.4H2.6c-.6 0-1-.6-.8-1.2Z" fill="#0078D4" />
    <path d="M17.6 15.2H9.3l4.3 6.2h7.8c.6 0 1-.6.8-1.2L15.6 3.6c-.2-.6-.8-1-1.4-1h-.4Z" fill="#1490DF" />
  </Svg>
);

const OracleMark: Drawn = (p) => (
  <Svg {...p}>
    <rect x="2.2" y="6.8" width="19.6" height="10.4" rx="5.2" stroke="#C74634" strokeWidth="2.6" />
  </Svg>
);

/** The AWS wordmark with its smile. */
const AwsMark: Drawn = (p) => (
  <Svg {...p}>
    <text
      x="12"
      y="13.2"
      textAnchor="middle"
      fontSize="9.5"
      fontWeight="700"
      fontFamily="Arial, Helvetica, sans-serif"
      fill="currentColor"
    >
      aws
    </text>
    <path d="M4 16.2c4.6 2.8 11.4 2.8 15.6 0" stroke="#FF9900" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M17.6 15.4l2.2.6-.7 2.1" stroke="#FF9900" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** The S3 bucket, in the storage category's green. */
const S3Mark: Drawn = (p) => (
  <Svg {...p}>
    <path d="M3.5 6.5 5.8 19.2c.2 1.3 2.9 2.3 6.2 2.3s6-1 6.2-2.3l2.3-12.7" fill="#7AA116" />
    <ellipse cx="12" cy="6.5" rx="8.5" ry="3" fill="#A6CE39" />
    <ellipse cx="12" cy="6.5" rx="8.5" ry="3" stroke="#5E7E12" strokeWidth="0.8" />
  </Svg>
);

function simple(icon: SimpleIcon): Drawn {
  return function SimpleMark(p) {
    return <Simple icon={icon} {...p} />;
  };
}
function lucide(Icon: typeof Database): Drawn {
  return function GlyphMark({ className }) {
    return <Icon className={cn("text-muted-foreground", className)} />;
  };
}

/**
 * Keyed by connector type (`lib/data-sources.ts`), cloud provider
 * (`CLOUD_PROVIDERS`) and git provider — the ids those lists already carry.
 */
const MARKS: Record<string, Drawn> = {
  // data
  elasticsearch: simple(siElasticsearch),
  postgresql: simple(siPostgresql),
  mysql: simple(siMysql),
  mariadb: simple(siMariadb),
  mssql: MicrosoftMark,
  oracle: OracleMark,
  firebird: lucide(Database),
  sql_account: lucide(Database),
  cockroachdb: simple(siCockroachlabs),
  timescaledb: simple(siTimescale),
  mongodb: simple(siMongodb),
  redis: simple(siRedis),
  clickhouse: simple(siClickhouse),
  bearer: lucide(KeyRound),
  google_drive: simple(siGoogledrive),
  aws_s3: S3Mark,
  cloudflare_r2: simple(siCloudflare),
  minio: simple(siMinio),
  supabase: simple(siSupabase),
  apache_fineract: simple(siApache),
  // notification
  telegram: simple(siTelegram),
  email_smtp: lucide(Mail),
  resend: simple(siResend),
  slack: SlackMark,
  whatsapp: simple(siWhatsapp),
  teams: TeamsMark,
  pagerduty: simple(siPagerduty),
  // tracker
  jira: simple(siJira),
  notion: simple(siNotion),
  clickup: simple(siClickup),
  // cloud
  aws: AwsMark,
  gcp: simple(siGooglecloud),
  azure: AzureMark,
  digitalocean: simple(siDigitalocean),
  linode: simple(siAkamai),
  hetzner: simple(siHetzner),
  vultr: simple(siVultr),
  cloudflare: simple(siCloudflare),
  // git
  github: simple(siGithub),
  gitlab: simple(siGitlab),
  bitbucket: simple(siBitbucket),
};

/** True when `id` has a mark here (a brand logo or its chosen fallback glyph). */
export function hasIntegrationMark(id: string): boolean {
  return id in MARKS;
}

/** The integration's mark. Renders `fallback` (or nothing) for an id with no mark. */
export function IntegrationMark({
  id,
  label,
  className,
  fallback = null,
}: {
  id: string;
  label: string;
  className?: string;
  fallback?: ReactNode;
}) {
  const Mark = MARKS[id];
  if (!Mark) return <>{fallback}</>;
  return <Mark label={label} className={cn("size-5 shrink-0", className)} />;
}

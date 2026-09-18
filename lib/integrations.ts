// ─── Third-party service catalog ────────────────────────────────────────────
// Static list for the Marketplace "Third-Party" tab (UI-only, not backed by the
// API yet). Installable apps come from GET /apps/catalog — see
// lib/api/endpoints/apps.ts.

export type ThirdPartyApp = {
  id: string;
  name: string;
  category: string;
  description: string;
  authType: "OAuth 2.0" | "API Key" | "Bot Token" | "Webhook Secret";
  capabilities: string[];
};

export const thirdPartyApps: ThirdPartyApp[] = [
  { id: "slack", name: "Slack", category: "Messaging", description: "Send alerts and workflow notifications to channels.", authType: "OAuth 2.0", capabilities: ["Alert notifications", "Workflow steps", "Incident channels"] },
  { id: "stripe", name: "Stripe", category: "Payments", description: "Sync payments, customers, and payout data.", authType: "API Key", capabilities: ["Payment sync", "Webhook ingestion", "Revenue dashboards"] },
  { id: "github", name: "GitHub", category: "DevOps", description: "Trigger pipelines from pushes and PRs.", authType: "OAuth 2.0", capabilities: ["CI/CD triggers", "Deploy statuses", "Commit annotations"] },
  { id: "telegram", name: "Telegram", category: "Messaging", description: "Bot notifications for alerts and approvals.", authType: "Bot Token", capabilities: ["Alert notifications", "Approval buttons"] },
  { id: "twilio", name: "Twilio", category: "Communications", description: "SMS and voice call escalation for critical alerts.", authType: "API Key", capabilities: ["SMS escalation", "Voice calls", "On-call paging"] },
  { id: "sendgrid", name: "SendGrid", category: "Email", description: "Transactional email delivery from workflows.", authType: "API Key", capabilities: ["Email steps", "Delivery tracking"] },
  { id: "salesforce", name: "Salesforce", category: "CRM", description: "Two-way sync with Salesforce objects.", authType: "OAuth 2.0", capabilities: ["Object sync", "Report import"] },
  { id: "whatsapp", name: "WhatsApp Business", category: "Messaging", description: "Customer notifications via WhatsApp Cloud API.", authType: "API Key", capabilities: ["Template messages", "Two-way chat webhook"] },
];

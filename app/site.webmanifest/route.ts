import { iconUrl } from "@/lib/brand-icons";

// The web app manifest, generated so its icon URLs carry the same ICON_VERSION as
// the <link> tags in app/layout.tsx — one number to bump, never two to keep in step.
export const dynamic = "force-static";

export function GET() {
  const manifest = {
    name: "Ibrahim — Unified Software Operations Platform",
    short_name: "Ibrahim",
    description: "Pipelines, deployments, workflows, metrics, logs and alerts in one platform.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: "#03061B",
    background_color: "#03061B",
    icons: [
      { src: iconUrl("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: iconUrl("/favicon-16x16.png"), sizes: "16x16", type: "image/png" },
      { src: iconUrl("/favicon-32x32.png"), sizes: "32x32", type: "image/png" },
      { src: iconUrl("/apple-touch-icon.png"), sizes: "180x180", type: "image/png" },
      { src: iconUrl("/android-chrome-192x192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: iconUrl("/android-chrome-512x512.png"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: iconUrl("/maskable-512x512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Alerts", url: "/alerts" },
      { name: "Infrastructure", url: "/infrastructure" },
      { name: "Pipelines", url: "/pipelines" },
      { name: "Workflows", url: "/workflows" },
    ],
  };
  return new Response(JSON.stringify(manifest, null, 2), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}

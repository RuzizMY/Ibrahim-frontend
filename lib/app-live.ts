import type { Deployment } from "@/lib/api/endpoints/deployments";

/**
 * Which deployment each environment is actually serving.
 *
 * The newest row is not the answer: a deploy that fails leaves the previous
 * version running, and a rollback is itself a new healthy deployment. So the live
 * one is the newest `healthy` deployment per environment — derived from the list
 * the page already holds (newest first), and only as complete as that list.
 */
export function liveByEnvironment(deployments: Deployment[]): Map<string, Deployment> {
  const live = new Map<string, Deployment>();
  for (const d of deployments) {
    if (d.status === "healthy" && !live.has(d.environment)) live.set(d.environment, d);
  }
  return live;
}

/** The live deployment of ONE environment — keyed by slot, older rows by name. */
export function liveFor(
  live: Map<string, Deployment>,
  env: { slot: string; name: string } | null | undefined,
): Deployment | null {
  if (!env) return null;
  return live.get(env.slot) ?? live.get(env.name) ?? null;
}

/**
 * Every commit an environment has served (a healthy deployment of it), from the
 * list the page holds. "Was live" reads this — not `run.status`, which only says
 * the build finished, whether or not it deployed anywhere.
 */
export function servedShas(
  deployments: Deployment[],
  env: { slot: string; name: string } | null | undefined,
): Set<string> {
  const shas = new Set<string>();
  if (!env) return shas;
  for (const d of deployments) {
    if (d.status === "healthy" && (d.environment === env.slot || d.environment === env.name) && d.commitSha) {
      shas.add(d.commitSha);
    }
  }
  return shas;
}

/** "3h ago" — coarse on purpose; the exact time is in the title. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

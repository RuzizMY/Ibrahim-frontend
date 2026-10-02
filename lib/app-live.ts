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

/**
 * Commit references inside case text — the browser half.
 *
 * Mirrors `src/modules/support/commit-tokens.ts` in ibrahim-service. The editor
 * writes the token; the SERVER finds it and creates the `support_case_links` row
 * whose snapshot the chip is drawn from. Both halves must agree on the grammar,
 * so the two regexes are byte-identical on purpose.
 */

/** One occurrence, stateless — safe for `.test()`. */
export const COMMIT_TOKEN =
  /\[\[commit:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{7,64})\]\]/i;

/**
 * All occurrences — for `.replace()` and `.matchAll()` only. Never reuse this one
 * with `.test()`: a global regex carries `lastIndex` between calls.
 */
export const COMMIT_TOKEN_G = new RegExp(COMMIT_TOKEN.source, "gi");

export const commitToken = (projectId: string, sha: string) => `[[commit:${projectId}:${sha}]]`;

/** The link row's targetId — byte-identical to the token's payload. */
export const commitTargetId = (projectId: string, sha: string) => `${projectId}:${sha}`;

export const hasCommitToken = (text: string): boolean => COMMIT_TOKEN.test(text);

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "commit"; projectId: string; sha: string; targetId: string };

/**
 * Split a body into text and commit references, in document order.
 *
 * Built from `matchAll` and index arithmetic rather than `String.split` with
 * capture groups: the interleaved array split produces has index math that
 * silently breaks the moment the group count changes.
 */
export function segmentCommitTokens(text: string): Segment[] {
  const out: Segment[] = [];
  let cursor = 0;
  for (const m of text.matchAll(COMMIT_TOKEN_G)) {
    const start = m.index ?? 0;
    if (start > cursor) out.push({ kind: "text", text: text.slice(cursor, start) });
    const projectId = m[1]!.toLowerCase();
    const sha = m[2]!.toLowerCase();
    out.push({ kind: "commit", projectId, sha, targetId: commitTargetId(projectId, sha) });
    cursor = start + m[0].length;
  }
  if (cursor < text.length) out.push({ kind: "text", text: text.slice(cursor) });
  return out;
}

import type { DbFilterCondition, DbFilterGroup, DbFilterNode, DbProperty } from "@/lib/api/endpoints/page-databases";
import { fieldKind, isConditionComplete } from "./operators";

// Immutable edits on a nested AND/OR filter tree. The builder always edits a
// root *group* (a lone condition is wrapped); nodes are addressed by their
// index path from the root, e.g. [2, 0] = first child of the root's third child.

export type Conjunction = "and" | "or";

export const isGroup = (node: DbFilterNode): node is DbFilterGroup => "and" in node || "or" in node;

export const conjunctionOf = (group: DbFilterGroup): Conjunction => ("and" in group ? "and" : "or");

export const childrenOf = (group: DbFilterGroup): DbFilterNode[] => ("and" in group ? group.and : group.or);

export const makeGroup = (conj: Conjunction, children: DbFilterNode[]): DbFilterGroup =>
  conj === "and" ? { and: children } : { or: children };

/** The view's stored filter as an editable root group. */
export function toRootGroup(filter: DbFilterNode | null | undefined): DbFilterGroup {
  if (!filter) return { and: [] };
  return isGroup(filter) ? filter : { and: [filter] };
}

/** Back to what the view stores: null for "no filter", empty nested groups pruned. */
export function fromRootGroup(root: DbFilterGroup): DbFilterNode | null {
  const pruned = prune(root);
  return pruned && isGroup(pruned) && childrenOf(pruned).length === 0 ? null : pruned;
}

function prune(node: DbFilterNode): DbFilterNode | null {
  if (!isGroup(node)) return node;
  const kids = childrenOf(node)
    .map(prune)
    .filter((n): n is DbFilterNode => n !== null);
  if (kids.length === 0) return null;
  return makeGroup(conjunctionOf(node), kids);
}

/** Replace (or remove, when `fn` returns null) the node at `path`. An empty path addresses the root. */
export function updateAt(
  root: DbFilterGroup,
  path: number[],
  fn: (node: DbFilterNode) => DbFilterNode | null,
): DbFilterGroup {
  if (path.length === 0) {
    const next = fn(root);
    return next && isGroup(next) ? next : { and: next ? [next] : [] };
  }
  const [head, ...rest] = path;
  const kids = childrenOf(root);
  const target = kids[head];
  if (target === undefined) return root;
  let replaced: DbFilterNode | null;
  if (rest.length === 0) replaced = fn(target);
  else if (isGroup(target)) replaced = updateAt(target, rest, fn);
  else return root;
  const nextKids = replaced === null ? kids.filter((_, i) => i !== head) : kids.map((k, i) => (i === head ? replaced! : k));
  return makeGroup(conjunctionOf(root), nextKids);
}

/** Append a child to the group at `path`. */
export function appendAt(root: DbFilterGroup, path: number[], child: DbFilterNode): DbFilterGroup {
  return updateAt(root, path, (node) =>
    isGroup(node) ? makeGroup(conjunctionOf(node), [...childrenOf(node), child]) : node,
  );
}

export const removeAt = (root: DbFilterGroup, path: number[]) => updateAt(root, path, () => null);

export function setConjunctionAt(root: DbFilterGroup, path: number[], conj: Conjunction): DbFilterGroup {
  return updateAt(root, path, (node) => (isGroup(node) ? makeGroup(conj, childrenOf(node)) : node));
}

export function countConditions(node: DbFilterNode | null | undefined): number {
  if (!node) return 0;
  if (!isGroup(node)) return 1;
  return childrenOf(node).reduce((n, c) => n + countConditions(c), 0);
}

/**
 * The part of a tree the backend can run: incomplete conditions (and the
 * groups they empty) are dropped. Returns null when nothing is left.
 */
export function completeFilter(node: DbFilterNode | null | undefined, properties: DbProperty[]): DbFilterNode | null {
  if (!node) return null;
  if (!isGroup(node)) {
    const cond = node as DbFilterCondition;
    return isConditionComplete(cond, fieldKind(cond.property, properties)) ? cond : null;
  }
  const kids = childrenOf(node)
    .map((c) => completeFilter(c, properties))
    .filter((c): c is DbFilterNode => c !== null);
  if (kids.length === 0) return null;
  return makeGroup(conjunctionOf(node), kids);
}

/** AND two optional filters together (e.g. the view's filter + "date is empty"). */
export function andFilters(a: DbFilterNode | null | undefined, b: DbFilterNode | null | undefined): DbFilterNode | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return { and: [a, b] };
}

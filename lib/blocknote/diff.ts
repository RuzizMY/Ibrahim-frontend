import type { BlockMove, BlockUpsert } from "@/lib/api";
import type { FlatBlock } from "./mapping";

// Snapshot diff → the ops payload for PATCH /pages/:id/blocks.

export interface BlockOps {
  upserts: BlockUpsert[];
  moves: BlockMove[];
  deletes: string[];
}

export function isEmpty(ops: BlockOps): boolean {
  return ops.upserts.length === 0 && ops.moves.length === 0 && ops.deletes.length === 0;
}

/**
 * Diff the snapshot the server is known to hold against the editor's current
 * state.
 *
 * - `deletes` — in the snapshot, gone from the editor. The server cascades to
 *   descendants, so sending only subtree roots would be enough; we send every
 *   removed id because it is simpler and harmless.
 * - `upserts` — new ids, or ids whose content hash changed. Carries the full
 *   row including position, so a block that both changed *and* moved appears
 *   only here, never in `moves`.
 * - `moves` — content identical, but the parent or position changed.
 */
export function diffSnapshot(prev: Map<string, FlatBlock>, next: Map<string, FlatBlock>): BlockOps {
  const upserts: BlockUpsert[] = [];
  const moves: BlockMove[] = [];
  const deletes: string[] = [];

  for (const id of prev.keys()) {
    if (!next.has(id)) deletes.push(id);
  }

  for (const [id, block] of next) {
    const before = prev.get(id);

    if (!before || before.hash !== block.hash) {
      upserts.push({
        id,
        parentId: block.parentId,
        type: block.type,
        props: block.props,
        content: block.content,
        position: block.position,
      });
      continue;
    }

    if (before.parentId !== block.parentId || before.position !== block.position) {
      moves.push({ id, parentId: block.parentId, position: block.position });
    }
  }

  return { upserts, moves, deletes };
}

/**
 * Fold the server's `rebalanced` positions into a snapshot.
 *
 * Mandatory after every successful batch: the server re-keys a sibling group
 * whenever a client key grows past the length cap or collides, and the next key
 * the client mints is computed from its snapshot. Skipping this would compute
 * positions from keys the server has already discarded.
 */
export function applyRebalance(
  snapshot: Map<string, FlatBlock>,
  rebalanced: Array<{ id: string; position: string }>,
): Map<string, FlatBlock> {
  if (rebalanced.length === 0) return snapshot;
  for (const { id, position } of rebalanced) {
    const block = snapshot.get(id);
    if (block) snapshot.set(id, { ...block, position });
  }
  return snapshot;
}

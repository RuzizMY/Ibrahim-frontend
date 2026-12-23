// Left-to-right stage layout for the pipeline canvas.
//
// A job's COLUMN is how many jobs must finish before it can start (the longest
// chain of `needs` behind it), so jobs that run side by side share a column and
// a job that waits sits to the right of what it waits for. Inside a column jobs
// keep their order in the definition, and every column is centred against the
// tallest one so the arrows between them stay short.
//
// Heights are passed in rather than measured: the canvas draws fixed-height rows,
// so the card's height is known before it renders and the first frame is already
// in the right place (no measure-then-jump).

export interface LayoutJob {
  id: string;
  needs: string[];
  /** the card's height in px */
  height: number;
}

export interface StageLayout {
  positions: Record<string, { x: number; y: number }>;
  /** column index per job — 0 = starts with the build */
  column: Record<string, number>;
  width: number;
  height: number;
}

export interface LayoutOptions {
  cardWidth: number;
  gapX: number;
  gapY: number;
}

/** Longest chain of `needs` behind each job; unknown ids are ignored and a cycle cannot recurse forever. */
export function jobColumns(jobs: { id: string; needs: string[] }[]): Record<string, number> {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // a cycle — the server refuses these; draw it flat rather than hang
    visiting.add(id);
    const job = byId.get(id);
    const d = job ? Math.max(0, ...job.needs.filter((n) => byId.has(n) && n !== id).map((n) => depth(n) + 1)) : 0;
    visiting.delete(id);
    memo.set(id, d);
    return d;
  };
  return Object.fromEntries(jobs.map((j) => [j.id, depth(j.id)]));
}

export function layoutStages(jobs: LayoutJob[], opts: LayoutOptions): StageLayout {
  const column = jobColumns(jobs);
  const columns: LayoutJob[][] = [];
  for (const job of jobs) (columns[column[job.id]!] ??= []).push(job);

  const columnHeight = (col: LayoutJob[] = []) =>
    col.reduce((h, j) => h + j.height, 0) + Math.max(0, col.length - 1) * opts.gapY;
  const height = Math.max(0, ...columns.map(columnHeight));

  const positions: StageLayout["positions"] = {};
  columns.forEach((col = [], index) => {
    let y = (height - columnHeight(col)) / 2;
    for (const job of col) {
      positions[job.id] = { x: index * (opts.cardWidth + opts.gapX), y };
      y += job.height + opts.gapY;
    }
  });

  const count = columns.length;
  return {
    positions,
    column,
    width: count === 0 ? 0 : count * opts.cardWidth + (count - 1) * opts.gapX,
    height,
  };
}

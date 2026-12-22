// Hand-off between result grids (SQL / Mongo / ES) and the spreadsheet page.
//
// Payloads live in localStorage (not sessionStorage) so `window.open` into a new
// tab can read them, and so a refresh of the sheet keeps working. Each sheet also
// stores its edited document under its own key, keeping the imported snapshot and
// the user's edits separate.

const PAYLOAD_PREFIX = "ibrahim-sheet:";
const DOC_PREFIX = "ibrahim-sheet-doc:";
const INDEX_KEY = "ibrahim-sheet-index";
const MAX_SHEETS = 8;
export const MAX_SHEET_ROWS = 20_000;

export interface SheetPayload {
  name: string;
  fields: string[];
  rows: Record<string, unknown>[];
  /** Free-text provenance shown in the sheet header (query, source name, …). */
  origin?: string;
  /** Where the sheet's back link goes — the grid this snapshot came from. */
  backHref?: string;
  backLabel?: string;
  createdAt: string;
}

export interface SheetDoc {
  /** Raw cell text keyed by A1 ref. Formulas keep their leading "=". */
  cells: Record<string, string>;
  rowCount: number;
  colCount: number;
  colWidths: Record<number, number>;
  formats: Record<string, CellFormat>;
}

export interface CellFormat {
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
}

function readIndex(): string[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

/** Track ids newest-first and evict the oldest sheets past MAX_SHEETS. */
function pushIndex(id: string) {
  const next = [id, ...readIndex().filter((x) => x !== id)];
  for (const old of next.slice(MAX_SHEETS)) {
    localStorage.removeItem(PAYLOAD_PREFIX + old);
    localStorage.removeItem(DOC_PREFIX + old);
  }
  localStorage.setItem(INDEX_KEY, JSON.stringify(next.slice(0, MAX_SHEETS)));
}

/** Persist a result set and return the id to open `/sheet?id=<id>` with. */
export function stashSheet(payload: Omit<SheetPayload, "createdAt">): string {
  const id = crypto.randomUUID().slice(0, 8);
  const body: SheetPayload = {
    ...payload,
    rows: payload.rows.slice(0, MAX_SHEET_ROWS),
    createdAt: new Date().toISOString(),
  };
  localStorage.setItem(PAYLOAD_PREFIX + id, JSON.stringify(body));
  pushIndex(id);
  return id;
}

export function readSheetPayload(id: string): SheetPayload | null {
  try {
    const raw = localStorage.getItem(PAYLOAD_PREFIX + id);
    return raw ? (JSON.parse(raw) as SheetPayload) : null;
  } catch {
    return null;
  }
}

export function readSheetDoc(id: string): SheetDoc | null {
  try {
    const raw = localStorage.getItem(DOC_PREFIX + id);
    return raw ? (JSON.parse(raw) as SheetDoc) : null;
  } catch {
    return null;
  }
}

export function writeSheetDoc(id: string, doc: SheetDoc) {
  try {
    localStorage.setItem(DOC_PREFIX + id, JSON.stringify(doc));
  } catch {
    // Quota exceeded — edits stay in memory for this session.
  }
}

export function clearSheetDoc(id: string) {
  localStorage.removeItem(DOC_PREFIX + id);
}

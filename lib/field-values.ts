// The values a calculated field can take, read off its expression.
//
// A field written as `CASE … THEN 'yes' ELSE 'no' END` has a closed set of
// answers, and they are sitting in the expression. Offering them beats asking
// the reader to remember whether it was `no`, `No` or `false`.

const RESULT_LITERAL = /\b(?:THEN|ELSE)\s+'((?:[^']|'')*)'/gi;

/** The distinct string results of a CASE expression, in the order written; empty for anything else. */
export function caseResultValues(expression: string): string[] {
  if (!/^\s*CASE\b/i.test(expression)) return [];
  const out: string[] = [];
  for (const match of expression.matchAll(RESULT_LITERAL)) {
    const value = match[1]!.replace(/''/g, "'");
    if (value !== "" && !out.includes(value)) out.push(value);
  }
  return out;
}

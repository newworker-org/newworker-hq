// How "pnpm check" reads the lines that db/probes/seal.sql prints.

/** True for a line that a probe printed: it starts with the probe's number. */
export function isProbeLine(line: string): boolean {
  return /^p\d\d /.test(line);
}

/**
 * True only for a probe that passed: the line starts with the probe's number, ends in ": ok"
 * (or ": ok (not tested: why)"), and says "LEAK" or "FAIL" nowhere. A failed probe prints what
 * it got, and that text could itself end in ": ok".
 */
export function probePassed(line: string): boolean {
  return /^p\d\d \S.*: ok( \(not tested: [^()]*\))?$/.test(line) && !/: (LEAK|FAIL)\b/.test(line);
}

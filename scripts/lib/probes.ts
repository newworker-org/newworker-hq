// How "pnpm check" reads the lines that db/probes/seal.sql prints.

/** True for a line that a probe printed: it starts with the probe's number, p01 to p999. */
export function isProbeLine(line: string): boolean {
  return /^p\d{2,3} /.test(line);
}

/**
 * True only for a probe that passed: the line starts with the probe's number, ends in ": ok"
 * (or ": ok (not tested: why)"), and says "LEAK" or "FAIL" nowhere. A failed probe prints what
 * it got, and that text could itself end in ": ok".
 */
export function probePassed(line: string): boolean {
  return (
    /^p\d{2,3} \S.*: ok( \(not tested: [^()]*\))?$/.test(line) && !/: (LEAK|FAIL)\b/.test(line)
  );
}

/** The probe's number that starts the line: "p07", "p103". Empty when there is none. */
export function probeId(line: string): string {
  return /^p\d{2,3}(?= )/.exec(line)?.[0] ?? "";
}

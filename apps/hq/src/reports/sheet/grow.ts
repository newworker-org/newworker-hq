// A share of a row, without an inline style (look.test.ts forbids one): a flex item takes `grow-N` of the row,
// N a whole percent, the classes grow-1 to grow-100 being written out in index.css. Two items on one row, with
// `basis-0`, split it N and 100 - N.

/** "grow-0" is written out here so the stylesheet has it too. */
const NONE = "grow-0";

/** The class of a share of 0 to 100, rounded to a whole percent. */
export function grow(percent: number): string {
  const whole = Math.max(0, Math.min(100, Math.round(percent)));
  return whole === 0 ? NONE : `grow-${whole}`;
}

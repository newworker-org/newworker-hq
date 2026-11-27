// Dollars on the screen. Every figure is a sum of run_step.cost_usd (events.md, "Money", rule 7).

/**
 * The cost of one step. Nothing when it cost nothing. Under a cent it keeps its own digits, so
 * a cheap model call is never shown as $0.00: "$0.000007". From a cent up: "$0.42".
 */
export function stepCost(usd: number): string {
  if (!(usd > 0)) return "";
  if (usd >= 0.01) return `$${usd.toFixed(2)}`;
  if (usd < 0.000001) return "<$0.000001";
  return `$${usd.toFixed(6).replace(/0+$/, "")}`;
}

/** The month's spend: "$37.59". Spend under half a cent is "<$0.01", never "$0.00". */
export function spent(usd: number): string {
  if (usd > 0 && usd < 0.005) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

/** A cap as the preview writes it: "$150", or "$12.50" when it has cents. */
export function cap(usd: number): string {
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
}

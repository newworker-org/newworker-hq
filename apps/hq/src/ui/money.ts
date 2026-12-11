// Dollars on the screen. Every figure is a sum of run_step.cost_usd (events.md, "Money", rule 7).

/** The roles that see money (events.md, "Money", rule 7). The service sends no dollars to any other. */
export const MONEY_ROLES: readonly string[] = ["founder", "engineer"];

/**
 * A dollar amount with this many decimals, half up, as the decimal the service sent.
 * A number such as 1.005 is held by the browser as 1.00499999…, so toFixed(2) gives "1.00".
 * Here the number is first written out to ten decimals ("1.0050000000"), which gives back the
 * decimal the service sent, and that text is rounded with whole numbers. Never negative.
 */
export function fixed(usd: number, places: number): string {
  const [whole = "0", tail = ""] = Math.max(0, usd).toFixed(10).split(".");
  const units = BigInt(whole + tail); // in 10^-10 dollars
  const step = 10n ** BigInt(10 - places);
  const rounded = (units + step / 2n) / step;
  if (places === 0) return rounded.toString();
  const text = rounded.toString().padStart(places + 1, "0");
  return `${text.slice(0, -places)}.${text.slice(-places)}`;
}

/**
 * The cost of one step. Nothing when it cost nothing. Under a cent it keeps its own digits, so
 * a cheap model call is never shown as $0.00: "$0.000007". From a cent up: "$0.42".
 */
export function stepCost(usd: number): string {
  if (!(usd > 0)) return "";
  if (usd >= 0.01) return `$${fixed(usd, 2)}`;
  if (usd < 0.0000005) return "<$0.000001";
  return `$${fixed(usd, 6).replace(/0+$/, "")}`;
}

/**
 * The month's spend in cents, half up: "$37.59", "$1.01" for 1.005. A spend under half a cent
 * is "<$0.01", never "$0.00". So 149.995 is "$150.00": the bar counts steps only, and the caps
 * also count money held for calls on their way, so the bar is never what lets a call through.
 */
export function spent(usd: number): string {
  if (usd > 0 && usd < 0.005) return "<$0.01";
  return `$${fixed(usd, 2)}`;
}

/** A cap as the preview writes it: "$150", or "$12.50" when it has cents. Rounded like spent. */
export function cap(usd: number): string {
  const cents = fixed(usd, 2);
  return cents.endsWith(".00") ? `$${cents.slice(0, -3)}` : `$${cents}`;
}

/** Dollars as Turkish writes them on the screen: "400 $", "12,50 $", "1.200 $". Rounded like spent. */
export function dollars(usd: number): string {
  const cents = fixed(usd, 2);
  const [whole = "0", tail = "00"] = cents.split(".");
  const w = Number(whole).toLocaleString("tr-TR");
  return tail === "00" ? `${w} $` : `${w},${tail} $`;
}

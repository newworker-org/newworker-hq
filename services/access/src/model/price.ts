// What a model call costs, from a model_price row. Pure: no database, no provider.
//
// Money is counted exactly, never in floating point. A price is "dollars per million tokens" as
// the database keeps it (numeric, read as text). Every amount here is a whole number of
// atto-dollars (10^-18 dollars) held in a BigInt, so a price with up to 12 decimals times any
// number of tokens comes out exact. The text form written to run_step.cost_usd is exact too.
//
// The rules (docs/contracts/events.md, "Money", and config/models.yaml):
//   - The long tier: a prompt longer than long_from_tokens pays the "_long" prices, for input,
//     output, cache reads and both cache writes. A prompt's length counts all its input tokens,
//     cached ones too.
//   - usd_cache_write is the 5-minute write price, usd_cache_write_1h the 1-hour one.
//   - A price that is needed and missing is never taken as zero: MissingPrice is thrown.

/** One model_price row, every number as the text the database gives. */
export type PriceRow = {
  model: string;
  valid_from: string;
  usd_in: string;
  usd_out: string;
  usd_cache_read: string | null;
  usd_cache_write: string | null;
  usd_cache_write_1h: string | null;
  long_from_tokens: number | null;
  usd_in_long: string | null;
  usd_out_long: string | null;
  usd_cache_read_long: string | null;
  usd_cache_write_long: string | null;
  usd_cache_write_1h_long: string | null;
  /**
   * The batch door's price as a share of every price above, "50" = half (0046, CA4). Null or left out: the model
   * has no batch price, and its calls go the normal way.
   */
  batch_percent?: string | null;
};

/** The tokens of one reply, split the way they are priced. */
export type BilledTokens = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
};

export type Tier = "base" | "long";

type PriceKind = "in" | "out" | "cache_read" | "cache_write" | "cache_write_1h";

/** A price that the call needs is not in the row. */
export class MissingPrice extends Error {
  override name = "MissingPrice";
  constructor(
    readonly model: string,
    readonly column: string,
  ) {
    super(`model_price has no ${column} for ${model}`);
  }
}

const ATTO = 18;
const PRICE_DECIMALS = 12;
const PER_MILLION = 1_000_000n;
/** From units of 10^-12 dollars to atto-dollars. */
const PRICE_UNITS_TO_ATTO = 10n ** BigInt(ATTO - PRICE_DECIMALS);

/**
 * A plain decimal text ("150", "0.125", "1e-3" is not one) as a whole number of units of
 * 10^-decimals. Digits past "decimals" are rounded up or down as asked: money spent is rounded
 * up and a cap down, so a rounding never lets a call through.
 */
export function decimalUnits(text: string, decimals: number, round: "up" | "down"): bigint {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(text.trim());
  if (!m) throw new Error(`"${text}" is not a plain amount of money`);
  const whole = m[1] ?? "0";
  const fraction = m[2] ?? "";
  const kept = fraction.slice(0, decimals).padEnd(decimals, "0");
  let units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(kept || "0");
  if (round === "up" && /[1-9]/.test(fraction.slice(decimals))) units += 1n;
  return units;
}

/** Dollars as atto-dollars. */
export const usdToAtto = (text: string, round: "up" | "down") => decimalUnits(text, ATTO, round);

/** Atto-dollars as a plain decimal text with no trailing zeros, like "0.00309" or "12". */
export function attoToUsd(atto: bigint): string {
  if (atto < 0n) throw new Error("money here is never below zero");
  const digits = atto.toString().padStart(ATTO + 1, "0");
  const whole = digits.slice(0, -ATTO);
  const fraction = digits.slice(-ATTO).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function column(kind: PriceKind, tier: Tier): keyof PriceRow {
  const base = {
    in: "usd_in",
    out: "usd_out",
    cache_read: "usd_cache_read",
    cache_write: "usd_cache_write",
    cache_write_1h: "usd_cache_write_1h",
  } as const;
  return tier === "long" ? (`${base[kind]}_long` as keyof PriceRow) : base[kind];
}

/** atto-dollars per million tokens of this kind in this tier. Throws MissingPrice. */
export function attoPerMillion(row: PriceRow, kind: PriceKind, tier: Tier): bigint {
  const name = column(kind, tier);
  const value = row[name];
  if (typeof value !== "string" || value === "") throw new MissingPrice(row.model, name);
  // 12 decimals of a per-million price is more than any price page prints. A longer one is
  // rounded up, so a call is never priced below its row.
  return decimalUnits(value, PRICE_DECIMALS, "up") * PRICE_UNITS_TO_ATTO;
}

/** The tier a prompt of this many input tokens (cached ones counted) pays. */
export function tierFor(row: PriceRow, promptTokens: number): Tier {
  return row.long_from_tokens !== null && promptTokens > row.long_from_tokens ? "long" : "base";
}

/**
 * What one reply cost, exactly. Throws MissingPrice for a kind of token it has and no price.
 * With "guess", which is only for a reply that is already billed, a missing price is never taken
 * as zero: it is the same kind's base price (in the long tier), or else the dearest input-side
 * price the row has in that tier, or else in the base tier. Each column guessed is named.
 */
export function costOf(
  row: PriceRow,
  tokens: BilledTokens,
  options: { guess?: boolean } = {},
): { atto: bigint; tier: Tier; guessed: string[] } {
  const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;
  const tier = tierFor(row, prompt);
  const parts: [PriceKind, number][] = [
    ["in", tokens.input],
    ["out", tokens.output],
    ["cache_read", tokens.cacheRead],
    ["cache_write", tokens.cacheWrite5m],
    ["cache_write_1h", tokens.cacheWrite1h],
  ];
  const guessed: string[] = [];
  let sum = 0n;
  for (const [kind, count] of parts) {
    if (count === 0) continue;
    let price: bigint;
    try {
      price = attoPerMillion(row, kind, tier);
    } catch (cause) {
      if (!(cause instanceof MissingPrice) || !options.guess) throw cause;
      guessed.push(cause.column);
      price = guessPrice(row, kind, tier);
    }
    sum += BigInt(count) * price;
  }
  // The prices above are per million tokens. Round up: a fraction of an atto-dollar is still spent.
  return { atto: (sum + PER_MILLION - 1n) / PER_MILLION, tier, guessed };
}

/** The larger of two amounts. Math.max does not take a BigInt. */
function larger(a: bigint, b: bigint): bigint {
  if (b > a) return b;
  return a;
}

const INPUT_SIDE: PriceKind[] = ["in", "cache_read", "cache_write", "cache_write_1h"];

function present(row: PriceRow, kind: PriceKind, tier: Tier): bigint | null {
  try {
    return attoPerMillion(row, kind, tier);
  } catch {
    return null;
  }
}

function dearest(row: PriceRow, tier: Tier): bigint | null {
  const found = INPUT_SIDE.map((k) => present(row, k, tier)).filter((p): p is bigint => p !== null);
  return found.length === 0 ? null : found.reduce(larger);
}

function guessPrice(row: PriceRow, kind: PriceKind, tier: Tier): bigint {
  const guess =
    (tier === "long" ? present(row, kind, "base") : null) ??
    (kind === "out" ? null : dearest(row, tier)) ??
    dearest(row, "base");
  // usd_in and usd_out may not be empty in the database, so the base tier always has a price.
  if (guess === null) throw new MissingPrice(row.model, "usd_in");
  return guess;
}

/** Which cache writes a request asks for, from its cache_control marks. */
export type CacheUse = { m5: boolean; h1: boolean };

/**
 * Less than any call with this max_tokens can be refused for: max_tokens at the cheaper output
 * price of the two tiers, and no input at all. Rounded down. If even this passes a cap, the
 * call is refused before its tokens are counted, so nothing at all is sent.
 */
export function leastWorstCase(row: PriceRow, maxTokens: number): bigint {
  const base = attoPerMillion(row, "out", "base");
  const long = present(row, "out", "long");
  const out = long !== null && long < base ? long : base;
  return (BigInt(maxTokens) * out) / PER_MILLION;
}

/**
 * The most a call can cost: every input token at the dearest input-side price it may pay (the
 * plain input price, or a cache write or read the request asks for), and every token up to
 * max_tokens at the output price.
 * Throws MissingPrice for a price the call may need.
 */
export function worstCase(
  row: PriceRow,
  call: { inputTokens: number; maxTokens: number; cache: CacheUse },
): { atto: bigint; tier: Tier } {
  const tier = tierFor(row, call.inputTokens);
  // The kinds of input token this call may pay for. Each needs its price before the call.
  const kinds: PriceKind[] = ["in"];
  if (call.cache.m5) kinds.push("cache_write", "cache_read");
  if (call.cache.h1) kinds.push("cache_write_1h", "cache_read");
  const input = kinds.map((kind) => attoPerMillion(row, kind, tier)).reduce(larger);
  const out = attoPerMillion(row, "out", tier);
  const sum = BigInt(call.inputTokens) * input + BigInt(call.maxTokens) * out;
  return { atto: (sum + PER_MILLION - 1n) / PER_MILLION, tier };
}

const PRICE_COLUMNS_SCALED = [
  "usd_in",
  "usd_out",
  "usd_cache_read",
  "usd_cache_write",
  "usd_cache_write_1h",
  "usd_in_long",
  "usd_out_long",
  "usd_cache_read_long",
  "usd_cache_write_long",
  "usd_cache_write_1h_long",
] as const;
const PERCENT_DECIMALS = 6;

/**
 * The prices of the batch door (events.md, Money rule 6; CA4): every price of the row times batch_percent / 100,
 * exactly, rounded up past 18 decimals so a call is never priced below its row. The provider's cache multipliers
 * stack with the batch discount, so the cache prices take the same share. Null when the row has no batch price.
 * The result has no batch_percent of its own: it is the price, not a second discount.
 */
export function batchPriceOf(row: PriceRow): PriceRow | null {
  const percent = row.batch_percent;
  if (percent === null || percent === undefined || percent === "") return null;
  const share = decimalUnits(percent, PERCENT_DECIMALS, "up");
  const whole = 100n * 10n ** BigInt(PERCENT_DECIMALS);
  if (share <= 0n || share > whole)
    throw new Error(`batch_percent ${percent} is not above 0 and at most 100`);
  const out: PriceRow = { ...row, batch_percent: null };
  for (const name of PRICE_COLUMNS_SCALED) {
    const value = row[name];
    if (typeof value !== "string" || value === "") continue;
    const atto = usdToAtto(value, "up");
    out[name] = attoToUsd((atto * share + whole - 1n) / whole);
  }
  return out;
}

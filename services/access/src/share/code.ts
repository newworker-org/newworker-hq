// The six-digit code of a share link (S4 rule 2). Pure: no Node import, because app.ts imports run on a Worker.

/** The largest multiple of 1,000,000 below 2^32. A value at or above it is drawn again, so no digit is favoured. */
export const CODE_LIMIT = 4_294_000_000;

type Random = (into: Uint32Array) => Uint32Array;

/** Six digits, "000000" to "999999", leading zeros kept, from the platform's cryptographic random source. */
export function sixDigits(random: Random = (a) => crypto.getRandomValues(a)): string {
  const one = new Uint32Array(1);
  for (let tries = 0; tries < 1000; tries++) {
    random(one);
    const value = one[0] as number;
    if (value < CODE_LIMIT) return String(value % 1_000_000).padStart(6, "0");
  }
  // Only a broken random source gets here (a thousand draws all above the limit).
  throw new Error("the random source gave no usable value");
}

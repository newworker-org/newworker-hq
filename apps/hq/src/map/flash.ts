// R4.3 (design 10.4, step 5): a mark that was just found is yellow for 4 s, then fades to its own colour in 600 ms.
// Pure, so it is tested without a browser. With reduced motion it stays yellow 4 s and then is its own colour at once.

export const FLASH_HOLD_MS = 4_000;
export const FLASH_FADE_MS = 600;

type RGB = readonly [number, number, number];

/** The colour of a found dot `ms` after it was found, or null once it is its own colour again. */
export function flashColour(
  base: RGB,
  yellow: RGB,
  ms: number,
  reduced = false,
): [number, number, number] | null {
  if (ms < FLASH_HOLD_MS) return [yellow[0], yellow[1], yellow[2]];
  if (reduced || ms >= FLASH_HOLD_MS + FLASH_FADE_MS) return null;
  const t = (ms - FLASH_HOLD_MS) / FLASH_FADE_MS;
  return [0, 1, 2].map(
    (k) => (yellow[k] as number) + ((base[k] as number) - (yellow[k] as number)) * t,
  ) as [number, number, number];
}

/**
 * The question marks that filled between two reads of the Map: open (a hole) in the one before, answered in this one.
 * By question code; the first read of a page fills nothing (a person who opens the page mid round sees it standing).
 */
export function newlyFound(
  before: readonly { question_code: string }[] | null,
  answered: readonly { question_code: string }[],
): string[] {
  if (before === null) return [];
  const open = new Set(before.map((h) => h.question_code));
  return answered.filter((a) => open.has(a.question_code)).map((a) => a.question_code);
}

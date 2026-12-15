// Asking Sor to open, outside React: the left strip's Sor, the "," key, a question handed over from
// Git or a thing's sheet. The one host (ask/Sor.tsx, SorHost) hears it and opens, or brings forward,
// the window of the Brain the person is in (or of the Brain named), or the HQ's own with its picker.

export type SorRequest = {
  /** Counts up; a request is heard once. */
  n: number;
  /** The Brain asked for; null: the one the person is in. */
  slug: string | null;
  /** A question to ask on arrival ("" for none). */
  text: string;
};

let request: SorRequest = { n: 0, slug: null, text: "" };
const listeners = new Set<() => void>();

/** One Sor a Brain: its window's id. The HQ's own, before a Brain is picked, is "sor-hq". */
export const sorId = (slug: string | null) => (slug === null ? "sor-hq" : `sor-${slug}`);

export function openSor(opts: { slug?: string; text?: string } = {}) {
  request = { n: request.n + 1, slug: opts.slug ?? null, text: opts.text ?? "" };
  for (const tell of listeners) tell();
}

export const sorRequest = {
  get: () => request,
  subscribe(tell: () => void) {
    listeners.add(tell);
    return () => void listeners.delete(tell);
  },
};

/** The chat page's address, at the HQ ("/sor") or in a Brain ("/brains/<slug>/sor"). The conversation is the page there. */
export const isSorPage = (path: string) => /^(?:\/brains\/[^/]+)?\/sor\/?$/.test(path);

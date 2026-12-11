// The verbs and their keys: one table, for the key map, the command bar and the key handler.
// Names and keys are from product/specs/frame.md section 4. The split between the twelve shared
// verbs and "Daha" is the spec's call C9. No two verbs share a key (keys.test.ts).

export type Verb = {
  id: string;
  /** What the screen says. */
  name: string;
  /** "s", "Shift+r", "/". */
  key: string;
  /** The twelve shared verbs are shown first. The rest sit under "Daha". */
  group: "shared" | "more";
  /** A view switch is not a verb, but it takes a key from the same table. */
  view?: boolean;
};

export const VERBS: readonly Verb[] = [
  { id: "ask", name: "Sor", key: ",", group: "shared" },
  { id: "sources", name: "Kaynaklar", key: "s", group: "shared" },
  { id: "keep", name: "Sakla", key: "k", group: "shared" },
  { id: "copy", name: "Kopyala", key: "c", group: "shared" },
  { id: "flag", name: "Yanlış işaretle", key: "w", group: "shared" },
  { id: "fix", name: "Düzelt", key: "e", group: "shared" },
  { id: "approve", name: "Onayla", key: "y", group: "shared" },
  { id: "reject", name: "Reddet", key: "n", group: "shared" },
  { id: "undo", name: "Geri al", key: "z", group: "shared" },
  { id: "reread", name: "Yeniden oku", key: "r", group: "shared" },
  { id: "add", name: "Ekle", key: "a", group: "shared" },
  { id: "details", name: "Ayrıntılar", key: "d", group: "shared" },
  { id: "side-by-side", name: "Yan yana aç", key: "o", group: "more" },
  { id: "pin", name: "Sabitle", key: "p", group: "more" },
  { id: "send-agent", name: "Ajan gönder", key: "b", group: "more" },
  { id: "stop", name: "Durdur", key: ".", group: "more" },
  { id: "rewrite", name: "Yeniden yaz", key: "u", group: "more" },
  { id: "report", name: "Rapor hazırla", key: "Shift+r", group: "more" },
  { id: "replace", name: "Yenisiyle değiştir", key: "v", group: "more" },
  { id: "trust", name: "Güveni değiştir", key: "t", group: "more" },
  { id: "original", name: "Özgün dosya", key: "f", group: "more" },
  { id: "text-original", name: "Metin / Özgün", key: "q", group: "more", view: true },
];

/** Keys of the frame itself. They are not verbs, and no verb may take them. */
export const FRAME_KEYS = [
  { id: "keymap", name: "Tuşlar", key: "?" },
  { id: "find", name: "Git", key: "/" },
  { id: "go", name: "Yere git", key: "g" },
  { id: "let-go", name: "Bırak", key: "Esc" },
] as const;

/** `g` and then a letter goes to a place that exists today. Letters are the first of the name. (call) */
export const PLACES = [
  { id: "home", name: "Bugün", to: "/today", key: "h" },
  { id: "brains", name: "Beyinler", to: "/brains", key: "b" },
  { id: "live", name: "Geçmiş", to: "/live", key: "c" },
  { id: "ask", name: "Konuşma", to: "/ask", key: "s" },
] as const;

/** `g` and then a letter that goes to a place of the Brain on screen (P.2: G then R, Raporlar). */
export const BRAIN_PLACE_KEYS = [
  { id: "reports", name: "Raporlar", place: "reports", key: "r" },
] as const;

/** The key a keydown makes: "s", "Shift+r", "?", ".". Capital letters become Shift+letter. */
export function comboOf(event: Pick<KeyboardEvent, "key" | "shiftKey">): string {
  const { key } = event;
  if (/^\p{L}$/u.test(key)) {
    return event.shiftKey || key !== key.toLowerCase() ? `Shift+${key.toLowerCase()}` : key;
  }
  return key;
}

/** True when the cursor is in a place that takes text. Single letters are dead there. */
export function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "reset", "range", "file"].includes(
      target.type,
    );
  }
  return false;
}

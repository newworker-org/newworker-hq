// Which team a worker belongs to, read from the worker cards themselves (workers/*.yaml, the
// "team:" line), so the screen never keeps a second list. The team words are plain Turkish (call):
// task 1's team strip may bring its own department file; until then these are the nine team words
// of docs/contracts/worker.md.

const cards = import.meta.glob("../../../../workers/*.yaml", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const TEAM_WORD: Record<string, string> = {
  plan: "Planlama ekibi",
  find: "Arama ekibi",
  read: "Okuma ekibi",
  check: "Denetim ekibi",
  think: "Düşünme ekibi",
  meet: "Görüşme ekibi",
  learn: "Öğrenme ekibi",
  intake: "Alım ekibi",
  brain: "Beyin ekibi",
};

const slugOf = (name: string) => name.trim().toLocaleLowerCase("en").replace(/\s+/g, "-");

const TEAM_OF = new Map<string, string>();
for (const text of Object.values(cards)) {
  const worker = /^worker:\s*(\S+)/m.exec(text)?.[1];
  const team = /^team:\s*(\S+)/m.exec(text)?.[1];
  if (worker && team) TEAM_OF.set(slugOf(worker), team);
}

/** "Denetim ekibi" for the Checker. A worker without a card, or a team without a word, gives null. */
export function teamWord(worker: string): string | null {
  const team = TEAM_OF.get(slugOf(worker));
  return team ? (TEAM_WORD[team] ?? null) : null;
}

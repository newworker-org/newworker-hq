// Words from outside, as PostgreSQL can keep them: no zero byte, no half of a character.

export const kept = (text: string) =>
  text.replaceAll("\u0000", "").replace(/\p{Surrogate}/gu, "\ufffd");
export const keptAll = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, v) => (typeof v === "string" ? kept(v) : v));

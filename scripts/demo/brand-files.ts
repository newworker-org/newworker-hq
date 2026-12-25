// The brands of the demo's workspace, read from scripts/demo/brands and moved up to now: the story was written around one
// day, and every day in it is counted from there. A day in a text stands as {11-12}, and as {11-12 de} with its ending.

import { join } from "node:path";
import { z } from "zod";
import type { TeamFile } from "../../services/access/src/customer/forms.js";
import { yaml } from "../../services/access/test/customer/sample.js";

const TOLD_ON = "2026-12-25";
const DAY = 86_400_000;
/** So many days the story has moved since it was written. */
const moved = Math.round(
  (Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(TOLD_ON)) / DAY,
);

/** "11-12" of the story as a day of now. A whole date is older than the story and stays as it is. */
export function dayOf(said: string | null): string | null {
  if (said === null || said.length > 5) return said;
  const at = Date.parse(`${TOLD_ON.slice(0, 4)}-${said}`);
  return new Date(at + moved * DAY).toISOString().slice(0, 10);
}

/** The endings of each month's name, January first: "Ocak’ta", "Eylül’de", "Kasım’dan". */
const ENDINGS = ["ta", "ta", "ta", "da", "ta", "da", "da", "ta", "de", "de", "da", "ta"];
const ending = (month: number, word: string) =>
  `’${ENDINGS[month]}${word.endsWith("n") ? "n" : ""}`;
const words = (text: string) =>
  text.replace(/\{(\d\d-\d\d)(?: (d[ea]n?))?\}/g, (_, day: string, end?: string) => {
    const at = new Date(`${dayOf(day)}T12:00:00Z`);
    const said = new Intl.DateTimeFormat("tr-TR", {
      ...{ day: "numeric", month: "long", timeZone: "UTC" },
    }).format(at);
    return said + (end ? ending(at.getUTCMonth(), end) : "");
  });

const text = z.string().min(1).transform(words);
/** v: its value. p: the label of the person it names. e and on: an event and its day. f and x: why it fell in its check, or
 * why its page could not be opened again. tie: the finding it confirms. */
const more = z
  .strictObject({
    ...{ v: z.coerce.string(), p: z.string(), e: z.string(), on: z.string() },
    ...{ f: text, x: text, tie: z.string() },
  })
  .partial();
const said = z.tuple([z.enum(["full", "half", "none", "unknown"]), z.array(z.string()), text]);
const ruled = z.tuple([z.enum(["yes", "no", "unknown"]), z.array(z.string()), text]);
const brandFile = z.strictObject({
  name: z.string().startsWith("Örnek "),
  site: z.string().endsWith(".example"),
  fields: z.record(z.string(), z.string()),
  mode: z.string(),
  /** The pages: an address, or a path on the brand's own site, its title and its day. */
  src: z.record(z.string(), z.tuple([z.string(), text, z.string().nullable()])),
  /** Places that were read and gave nothing, that let nobody in, and that did not open. */
  bos: z.array(z.string()).default([]),
  kapali: z.array(z.string()).default([]),
  acilmadi: z.array(z.string()).default([]),
  /** [question, page, what it says, the words of the page, more]. In place of the page: "guess" with what it rests on,
   * "yok" and "bilinmiyor" with the places that were looked at. */
  claims: z.array(
    z.union([
      z.tuple([z.string(), z.string(), text, z.union([text, z.array(z.string())])]),
      z.tuple([z.string(), z.string(), text, z.union([text, z.array(z.string())]), more]),
    ]),
  ),
  signals: z.record(z.string(), said),
  stops: z.record(z.string(), ruled),
  reading: z.record(z.string(), z.tuple([text, text, z.array(z.string())])).default({}),
});
export type Brand = z.output<typeof brandFile> & { file: string };

export const BRANDS_FOLDER = join(import.meta.dirname, "brands");
export function brand(file: string): Brand {
  const read = brandFile.safeParse(yaml(join(BRANDS_FOLDER, `${file}.yaml`)));
  if (!read.success) throw new Error(`${file}.yaml: ${z.prettifyError(read.error)}`);
  return { ...read.data, file };
}

/** An address of this brand at a place of the team's list. */
export function addressAt(b: Brand, team: TeamFile, place: string): string {
  const p = team.places?.flatMap((f) => f.places).find((x) => x.key === place);
  if (!p) throw new Error(`${b.name}: there is no place "${place}"`);
  const [host] = p.hosts;
  return host ? `https://${host}/${b.file}` : `https://${b.site}${p.own[0] ?? "/"}`;
}
export const pageAddress = (b: Brand, said: string) =>
  `https://${said.startsWith("/") ? b.site : ""}${said}`;

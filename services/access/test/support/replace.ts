// Shared Örnek rows for the replace-*.test.ts files (step (c), pure parts). Made-up text only.
import { brainKeys } from "../../src/load/owner.js";
import type { FactRow, PaperRow } from "../../src/replace/types.js";

export const OWN = brainKeys("Örnek Yapı A.Ş.", [
  { name: "Örnek Yapı A.Ş.", aliases: ["Örnek Yapı"] },
]);

/** `record.meta` whose owner names these companies (O1's shape). */
export const metaNaming = (...names: string[]) => ({
  owner: { names, bodies: [], build: "owner-1", from: null },
});
export const OWN_META = metaNaming("Örnek Yapı A.Ş.");
export const OTHER_META = metaNaming("Örnek Pazarlama Ltd. Şti.");

export function paper(over: Partial<PaperRow> = {}): PaperRow {
  return {
    recordId: "r-old",
    title: "Örnek Depo Kira Sözleşmesi",
    docKind: "contract",
    docDate: "2025-01-10",
    docDateBasis: "stated",
    meta: OWN_META,
    seenLevel: 1,
    seenAreas: ["O"],
    ...over,
  };
}

export function fact(id: string, over: Partial<FactRow> = {}, paperOver: Partial<PaperRow> = {}) {
  const row: FactRow = {
    id,
    aboutId: "thing-depo",
    section: "contracts",
    statement: "Örnek Depo kirası 40.000 TL",
    quote: "Örnek Depo kirası aylık 40.000 TL'dir",
    passageId: `p-${id}`,
    passageOrder: 0,
    trueFrom: "2025-01-10",
    dateBasis: "stated",
    trueTo: null,
    replaces: null,
    replacedBy: false,
    keyKind: null,
    keyValue: null,
    state: "live",
    trust: "checked",
    paper: paper(paperOver),
    ...over,
  };
  return row;
}

/** The usual pair: the old rent (10 Jan 2025) and a later paper with the new rent (1 Mar 2025). */
export const NEW_BODY =
  "Ek protokol. 1. madde: Örnek Depo kirası 1 Mart 2025 tarihinden itibaren aylık 55.000 TL olarak değiştirilmiştir.";
export const NEW_QUOTE =
  "Örnek Depo kirası 1 Mart 2025 tarihinden itibaren aylık 55.000 TL olarak değiştirilmiştir";
export const oldRent = (over: Partial<FactRow> = {}, p: Partial<PaperRow> = {}) =>
  fact("old", over, p);
export const newRent = (over: Partial<FactRow> = {}, p: Partial<PaperRow> = {}) =>
  fact(
    "new",
    {
      statement: "Örnek Depo kirası 55.000 TL",
      quote: NEW_QUOTE,
      trueFrom: "2025-03-01",
      ...over,
    },
    { recordId: "r-new", title: "Örnek Depo Kira Ek Protokolü", docDate: "2025-02-20", ...p },
  );
export const newPassages = (body = NEW_BODY) => [{ id: "p-new", order: 0, body }];

// The sections of a team's settings, one list for both pages: what each is called, what it says in one line while it is
// closed, and what it opens to. A team that has nothing in a section does not show it.

import type { WorkSettings } from "@hq/contracts";
import type { ReactNode } from "react";
import { usd } from "../say.js";
import { Assumptions } from "./Assumptions.js";
import { Gates } from "./Gates.js";
import { Limits } from "./Limits.js";
import { Outputs, Rules, Services } from "./Lists.js";
import { Places } from "./Places.js";
import { askedCount, isRead, pointsOf, type SectionKey } from "./patch.js";
import { Questions } from "./Questions.js";
import { Scoring } from "./Scoring.js";

export type Section = {
  key: SectionKey;
  name: string;
  /** What stands in it now, in one line. */
  line: (s: WorkSettings) => string;
  /** Its figure in a list of names. */
  n: (s: WorkSettings) => string;
  Body: () => ReactNode;
};
const on = (list: { on: boolean }[]) => list.filter((one) => one.on).length;
const of = (list: { on: boolean }[]) => `${on(list)} / ${list.length}`;
const depthOf = (s: WorkSettings) =>
  s.depth.choices.find((one) => one.key === s.depth.now)?.name ?? "";

const ALL: Section[] = [
  {
    key: "hizmetler",
    name: "Hizmetler",
    line: (s) =>
      on(s.services) === s.services.length
        ? `${s.services.length} hizmetinizin tümü`
        : `${of(s.services)} hizmet`,
    n: (s) => of(s.services),
    Body: Services,
  },
  {
    key: "sorular",
    name: "Sorular ve derinlik",
    line: (s) => `${depthOf(s)}, ${askedCount(s)} soru`,
    n: (s) => String(askedCount(s)),
    Body: Questions,
  },
  {
    key: "kaynaklar",
    name: "Kaynaklar",
    line: (s) => `${s.places.filter(isRead).length} / ${s.places.length} yer açık`,
    n: (s) => `${s.places.filter(isRead).length} / ${s.places.length}`,
    Body: Places,
  },
  {
    key: "kapilar",
    name: "Kapılar ve onaylar",
    line: (s) => {
      const asks = s.gates.filter((gate) => gate.onPass === "ask").length;
      return `${s.gates.length} kapı, ${asks > 0 ? `${asks} tanesi her zaman onay ister` : "hiçbiri her zaman onay istemez"}`;
    },
    n: (s) => String(s.gates.length),
    Body: Gates,
  },
  {
    key: "puanlama",
    name: "Puanlama",
    line: (s) =>
      `Geçme sınırı ${s.score.line}, ${s.score.parts.length} bölümde ${pointsOf(s)} puan`,
    n: (s) => String(s.score.line),
    Body: Scoring,
  },
  {
    key: "varsayimlar",
    name: "Varsayımlar",
    line: (s) => {
      const open = s.assumptions.filter((one) => one.state === "guess").length;
      return `${s.assumptions.length} varsayım, ${open > 0 ? `${open} tanesi onaylanmadı` : "tümü yanıtlandı"}`;
    },
    n: (s) => String(s.assumptions.length),
    Body: Assumptions,
  },
  {
    key: "sinirlar",
    name: "Sınırlar",
    line: ({ limits }) =>
      `Çalışma başına en çok ${usd(limits.runUsd)}, sınırda ${limits.onLimit === "ask" ? "size sorar" : "durur"}`,
    n: ({ limits }) => usd(limits.runUsd),
    Body: Limits,
  },
  {
    key: "ciktilar",
    name: "Çıktılar",
    line: (s) =>
      s.outputs
        .filter((one) => one.on)
        .map((one) => one.name)
        .join(", ") || "Hiçbiri",
    n: (s) => of(s.outputs),
    Body: Outputs,
  },
  {
    key: "kurallar",
    name: "Durdurma kuralları",
    line: (s) => `${of(s.rules)} kural açık`,
    n: (s) => of(s.rules),
    Body: Rules,
  },
];

const HOLDS: Partial<Record<SectionKey, (s: WorkSettings) => unknown[]>> = {
  hizmetler: (s) => s.services,
  kaynaklar: (s) => s.places,
  kapilar: (s) => s.gates,
  puanlama: (s) => s.score.parts,
  varsayimlar: (s) => s.assumptions,
  ciktilar: (s) => s.outputs,
};
/** The sections this team has. A start leaves the stop rules to the team's configuration. */
export const sectionsOf = (s: WorkSettings, once: boolean): Section[] =>
  ALL.filter(({ key }) => !(once && key === "kurallar") && (HOLDS[key]?.(s).length ?? 1) > 0);

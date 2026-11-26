// Invented answers of the access service, in the shapes of @hq/contracts.
// The tests and the screenshot script (scripts/shots.ts) both use them. Nothing here is real.

import type { BrainCard, brainReply, meReply } from "@hq/contracts";
import type { z } from "zod";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const me: z.input<typeof meReply> = {
  person: { id: uuid(1), name: "Örnek Kişi", email: "ornek.kisi@example.com", role: "founder" },
};

function card(n: number, slug: string, name: string, rest: Partial<BrainCard> = {}): BrainCard {
  return {
    id: uuid(n),
    kind: "company",
    slug,
    name,
    state: "target",
    sector: null,
    next_meeting: null,
    claims: 0,
    gaps: 0,
    updated_at: "2026-11-20T09:00:00+03:00",
    ...rest,
  };
}

export const own = card(10, "ornek-sirket", "Örnek Şirket", {
  kind: "own",
  state: "ours",
  claims: 12,
  gaps: 3,
});

/** In the order the contract promises: our own Brain first, then by name. */
export const brains: BrainCard[] = [
  own,
  card(11, "ornek-arsiv", "Örnek Arşiv", { state: "archived" }),
  card(12, "ornek-danismanlik", "Örnek Danışmanlık", {
    sector: "Consulting",
    next_meeting: "2026-12-03",
    claims: 11,
  }),
  card(13, "ornek-enerji", "Örnek Enerji", {
    state: "prospect",
    sector: "Energy",
    next_meeting: "2026-11-30",
    claims: 17,
    gaps: 5,
  }),
  card(14, "ornek-lojistik", "Örnek Lojistik", {
    state: "customer",
    sector: "Logistics",
    next_meeting: "2026-12-08",
    claims: 23,
    gaps: 1,
  }),
  card(15, "ornek-sektor", "Örnek Sektör", { kind: "sector", state: "sector", claims: 4 }),
  card(16, "ornek-yapi", "Örnek Yapı", { sector: "Construction", claims: 9, gaps: 11 }),
];

const section = (code: string, name: string, color: string, pos: number, claims = 0) => ({
  code,
  name,
  color,
  us_only: code === "F",
  pos,
  claims,
});

/** One Brain. The sections are out of order on purpose: the page sorts them by "pos". */
export const brain: z.input<typeof brainReply> = {
  brain: brains[2] as BrainCard,
  summary: null,
  sections: [
    section("H", "Pain", "#E57C84", 5),
    section("I", "Identity", "#E8A562", 1, 7),
    section("F", "Fit", "#58C795", 6),
    section("B", "Business", "#C097E6", 2, 4),
    section("D", "Data", "#6BA6F2", 4),
    section("P", "People", "#FFFFFF", 3),
  ],
};

export const created = card(17, "ornek-sigorta", "Örnek Sigorta", { sector: "Insurance" });

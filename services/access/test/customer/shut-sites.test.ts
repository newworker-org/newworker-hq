// Which sites a case was kept out of, and why (src/customer/shut-sites.ts).

import { describe, expect, it } from "vitest";
import { shutSites } from "../../src/customer/shut-sites.js";

const DAY = "2026-12-20";
const known = {
  closed: ["linkedin.com"],
  sites: [
    {
      ...{ host: "ornek-pazar.example", verdict: "ask" as const, read_on: DAY, says: "Asks." },
      ...{ terms: "https://ornek-pazar.example/kosullar", quote: "İzinsiz alıntı yapılamaz." },
    },
    {
      ...{ host: "ornek-dergi.example", verdict: "open" as const, read_on: DAY, says: "Fine." },
      terms: null,
    },
  ],
  read: [
    {
      ...{ host: "ornek-ambalaj.example", verdict: "ask" as const, why: "copying" as const },
      ...{ address: "https://ornek-ambalaj.example/yasal", sentence: "Kopyalanamaz." },
      day: "2026-12-24",
    },
  ],
  own: [] as string[],
};
const page = (host: string, why: string | null = null) => ({
  ...{ address: `https://${host}/a`, final: null, opened: why ? "shut" : "content", why },
});
const nothing = { address: null, sentence: null, day: null, own: false };

describe("the sites a case was kept out of", () => {
  it("stand once each, with what a person or a program read there", () => {
    const pages = [
      page("haber.ornek-pazar.example", "ask"),
      page("www.ornek-pazar.example", "ask"),
      page("ornek-ambalaj.example", "ask"),
      page("www.linkedin.com", "closed"),
      page("ornek-gazete.example", "terms"),
      page("ornek-radyo.example", "robots"),
    ];
    expect(shutSites(pages, { ...known, own: ["www.ornek-ambalaj.example"] })).toEqual([
      {
        ...{ host: "ornek-ambalaj.example", own: true, why: "copying", sentence: "Kopyalanamaz." },
        ...{ address: "https://ornek-ambalaj.example/yasal", day: "2026-12-24" },
      },
      {
        ...{ host: "ornek-pazar.example", own: false, why: "ask", day: DAY },
        ...{ address: "https://ornek-pazar.example/kosullar" },
        sentence: "İzinsiz alıntı yapılamaz.",
      },
      { ...nothing, host: "linkedin.com", why: "house" },
      { ...nothing, host: "ornek-gazete.example", why: "terms" },
      { ...nothing, host: "ornek-radyo.example", why: "robots" },
    ]);
  });

  it("leave out one that opened later, one that failed, and an address that is no site", () => {
    const pages = [
      ...[page("ornek-dergi.example", "robots_unread"), page("ornek-dergi.example")],
      { ...page("ornek-radyo.example"), opened: "failed", why: "time" },
      page("localhost", "address"),
    ];
    expect(shutSites(pages, known)).toEqual([]);
  });

  it("name the brand's own site also when nobody asked for a page of it, because its terms were read first", () => {
    const own = ["ornek-ambalaj.example"];
    expect(shutSites([], { ...known, own })).toMatchObject([{ own: true, why: "copying" }]);
    expect(shutSites([], { ...known, own: ["ornek-dergi.example"] })).toEqual([]);
    expect(shutSites([], { ...known, own: ["ornek-yeni.example"] })).toEqual([]);
  });

  it("say what stopped us now, where the list has let the site in since", () => {
    expect(shutSites([page("ornek-dergi.example", "ask")], known)).toEqual([]);
    expect(shutSites([page("ornek-dergi.example", "pause")], known)).toEqual([
      { ...nothing, host: "ornek-dergi.example", why: "pause" },
    ]);
  });
});

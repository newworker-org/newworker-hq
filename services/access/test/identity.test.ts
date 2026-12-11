// "Bu mu?" (task R3.1): what a page gives, and the door on a fixture of 20 invented names with same-name traps.
// No network: every site is a page in this file, every search a list in this file.

import { identityReply } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { readIdentityConfig } from "../src/identity/config-file.js";
import { type DoorDeps, identify, outsideOf } from "../src/identity/door.js";
import { robotsAllow } from "../src/identity/fetch-site.js";
import {
  carriesName,
  datesIn,
  legalNamesIn,
  pageText,
  pickLegal,
  readPage,
  sectorOf,
  sinceIn,
} from "../src/identity/page.js";
import type { SearchResult } from "../src/search/types.js";
import { closeFacts } from "../src/work/close-rules.js";
import { beforeSince, pageDay } from "../src/work/site-rules.js";

const config = readIdentityConfig();
const TODAY = "2026-12-11";

type Site = { pages: Record<string, string>; robots?: string; moved?: string };

function html(p: {
  title?: string;
  siteName?: string;
  body?: string;
  ld?: object;
  links?: [string, string][];
}): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${p.title ?? ""}</title>
${p.siteName ? `<meta property="og:site_name" content="${p.siteName}">` : ""}
${p.ld ? `<script type="application/ld+json">${JSON.stringify(p.ld)}</script>` : ""}
<script>var x = "Örnek Gizli A.Ş.";</script></head><body><h1>${p.title ?? ""}</h1>
<p>${p.body ?? ""}</p>${(p.links ?? []).map(([href, text]) => `<a href="${href}">${text}</a>`).join(" ")}
</body></html>`;
}

/** A fetch over the sites given: robots.txt, pages, one redirect; anything else is 404. */
function fakeWeb(sites: Record<string, Site>) {
  const asked: string[] = [];
  const send = async (url: string, _init: RequestInit): Promise<Response> => {
    asked.push(url);
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const site = sites[host];
    if (!site) throw new TypeError("fetch failed");
    if (u.pathname === "/robots.txt") return new Response(site.robots ?? "", { status: 200 });
    if (site.moved && u.pathname === "/")
      return new Response(null, { status: 301, headers: { location: site.moved } });
    const page = site.pages[u.pathname] ?? site.pages[`${u.pathname}/`];
    if (page === undefined) return new Response("yok", { status: 404 });
    return new Response(page, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  };
  return { send, asked };
}

const result = (rank: number, url: string, title: string, snippet = ""): SearchResult => ({
  rank,
  url,
  title,
  snippet,
  pageDate: null,
});

function deps(
  sites: Record<string, Site>,
  results: SearchResult[] | null,
  brains: Record<string, { slug: string; name: string }> = {},
) {
  const web = fakeWeb(sites);
  const queries: string[] = [];
  const d: DoorDeps = {
    config,
    fetch: web.send,
    search:
      results === null
        ? null
        : async (q) => {
            queries.push(q);
            return { results, usd: 0.001 };
          },
    brainOfDomain: async (domain) => brains[domain] ?? null,
    today: TODAY,
  };
  return { d, queries, asked: web.asked };
}

describe("what a page gives", () => {
  it("reads legal names before their ending, stops at a sign or a year, and skips scripts", () => {
    const text = pageText(
      html({
        body: "Veri Sorumlusu: ÖRNEK GAYRİMENKUL PAZARLAMA VE DANIŞMANLIK HİZMETLERİ ANONİM ŞİRKETİ | © 2024 Örnek Yapı A.Ş. Tüm hakları saklıdır. bizim küçük ltd. şti.",
      }),
    );
    const names = legalNamesIn(text, config.legalEndings);
    expect(names).toContain("ÖRNEK GAYRİMENKUL PAZARLAMA VE DANIŞMANLIK HİZMETLERİ ANONİM ŞİRKETİ");
    expect(names).toContain("Örnek Yapı A.Ş.");
    expect(names.some((n) => n.includes("Gizli"))).toBe(false);
    expect(names.some((n) => n.includes("küçük"))).toBe(false);
    expect(pickLegal(["Örnek A.Ş.", "Örnek Yapı A.Ş.", "örnek yapı a.ş."])).toBe("Örnek Yapı A.Ş.");
  });

  it("reads dates in three forms, and the earliest founding year", () => {
    expect(datesIn("12.03.2024, 2025-01-31 ve 5 Kasım 2023; 31.02.2024 yok")).toEqual([
      "2024-03-12",
      "2025-01-31",
      "2023-11-05",
    ]);
    expect(sinceIn("2013'ten beri hizmetinizdeyiz. Kuruluş: 1998")).toBe("1998-01-01");
    expect(sinceIn("Since 2005")).toBe("2005-01-01");
    expect(sinceIn("bugün")).toBeNull();
  });

  it("reads the page: title, site name, JSON-LD legal name and founding date, the newest date, units, links", () => {
    const page = readPage(
      html({
        title: "Örnek Emlak | Satılık ve kiralık konut",
        siteName: "Örnek Emlak",
        ld: {
          "@type": "RealEstateAgent",
          name: "Örnek Emlak",
          legalName: "Örnek Emlak Franchising A.Ş.",
          foundingDate: "2013-04",
        },
        body: "Franchise ağımız 240 ofis. Haber 01.12.2026. Etkinlik 01.01.2027. © 2019-2026",
        links: [
          ["/kvkk", "KVKK"],
          ["https://baska.com/kvkk", "KVKK"],
          ["/urunler", "Ürünler"],
        ],
      }),
      "https://ornek-emlak.com.tr/",
      config,
      TODAY,
    );
    expect(page).toMatchObject({
      title: "Örnek Emlak | Satılık ve kiralık konut",
      name: "Örnek Emlak",
      newest: "2026-12-01",
      copyright: 2026,
      since: "2013-04-01",
      units: true,
      legalLinks: ["https://ornek-emlak.com.tr/kvkk"],
    });
    expect(page.legal[0]).toBe("Örnek Emlak Franchising A.Ş.");
    expect(sectorOf(page.sectorText, config.sectors)).toBe("Gayrimenkul");
  });

  it("a name is on a site only with its words together, or run together in the domain", () => {
    const site = (text: string, domain = "ornek.com") => ({
      domain,
      title: null,
      name: null,
      legal: null,
      text,
    });
    const e = config.legalEndings;
    expect(carriesName("Örnek Yapı", site("biz örnek yapı firmasıyız"), e)).toBe(true);
    expect(carriesName("Örnek Yapı A.Ş.", site("örnek yapı"), e)).toBe(true);
    expect(carriesName("Örnek Yapı", site("örnek bir yapı"), e)).toBe(false);
    expect(carriesName("Örnek Yapı", site("", "ornekyapi.com.tr"), e)).toBe(true);
    expect(carriesName("Örnek Yapı", site("", "ornek-insaat.com"), e)).toBe(false);
  });

  it("robots.txt: our own group first, else *, the longest rule wins", () => {
    expect(robotsAllow("User-agent: *\nDisallow: /", "newworker", "/")).toBe(false);
    expect(
      robotsAllow(
        "User-agent: newworker\nAllow: /\n\nUser-agent: *\nDisallow: /",
        "newworker",
        "/",
      ),
    ).toBe(true);
    expect(robotsAllow("User-agent: *\nDisallow: /gizli", "newworker", "/")).toBe(true);
    expect(robotsAllow("", "newworker", "/")).toBe(true);
  });

  it("a legal name is confirmed outside only by another host that writes its words together", () => {
    const r = [
      result(1, "https://ornekyapi.com.tr/kvkk", "Örnek Yapı Anonim Şirketi"),
      result(2, "https://ornek-rehber.com/firma/1", "Firma", "ÖRNEK YAPI ANONİM ŞİRKETİ, İstanbul"),
    ];
    expect(outsideOf("Örnek Yapı Anonim Şirketi", "ornekyapi.com.tr", r, config.legalEndings)).toBe(
      "ornek-rehber.com",
    );
    expect(outsideOf("Örnek A.Ş.", "ornek.com", r, config.legalEndings)).toBeNull();
    expect(
      outsideOf("Örnek Yapı A.Ş.", "ornek-rehber.com", r.slice(1), config.legalEndings),
    ).toBeNull();
  });
});

// ---------- the door on 20 names ----------

/** A company's own site: its name on the title, its legal name on the KVKK page. */
const own = (name: string, legal: string, extra = ""): Site => ({
  pages: {
    "/": html({
      title: `${name} | Resmi site`,
      siteName: name,
      body: `${name} hakkında. ${extra} © 2025`,
      links: [["/kvkk", "KVKK Aydınlatma"]],
    }),
    "/kvkk": html({ title: "KVKK", body: `Veri Sorumlusu: ${legal} | Adres: İstanbul` }),
  },
});

type Case = {
  label: string;
  name?: string;
  site?: string;
  sites: Record<string, Site>;
  results: SearchResult[] | null;
  /** What the door must say. */
  found: "one" | "some" | "none";
  /** The domains it may show, in order. */
  domains: string[];
  /** A domain that belongs to another company: it may be shown, never as the one. */
  trap?: string;
};

const CASES: Case[] = [
  {
    label: "1 a site that carries the name",
    name: "Örnek Yapı",
    site: "ornekyapi.com.tr",
    sites: { "ornekyapi.com.tr": own("Örnek Yapı", "Örnek Yapı Anonim Şirketi") },
    results: [result(1, "https://ornek-rehber.com/f", "ÖRNEK YAPI ANONİM ŞİRKETİ")],
    found: "one",
    domains: ["ornekyapi.com.tr"],
  },
  {
    label: "2 a site alone, no name",
    site: "https://www.ornek-gida.com/",
    sites: { "ornek-gida.com": own("Örnek Gıda", "Örnek Gıda Sanayi A.Ş.") },
    results: [],
    found: "one",
    domains: ["ornek-gida.com"],
  },
  {
    label: "3 a site of another company with a like name",
    name: "Örnek Lojistik",
    site: "ornek-nakliyat.com",
    sites: {
      "ornek-nakliyat.com": own("Örnek Nakliyat", "Örnek Nakliyat Ltd. Şti."),
      "ornek-lojistik.com.tr": own("Örnek Lojistik", "Örnek Lojistik A.Ş."),
    },
    results: [result(1, "https://ornek-lojistik.com.tr/", "Örnek Lojistik")],
    found: "some",
    domains: ["ornek-nakliyat.com", "ornek-lojistik.com.tr"],
    trap: "ornek-nakliyat.com",
  },
  {
    label: "4 two companies with one name",
    name: "Örnek Tekstil",
    sites: {
      "ornektekstil.com": own("Örnek Tekstil", "Örnek Tekstil A.Ş."),
      "ornek-tekstil-bursa.com": own("Örnek Tekstil Bursa", "Örnek Tekstil Bursa Ltd. Şti."),
    },
    results: [
      result(1, "https://ornektekstil.com/", "Örnek Tekstil"),
      result(2, "https://ornek-tekstil-bursa.com/", "Örnek Tekstil Bursa"),
    ],
    found: "some",
    domains: ["ornektekstil.com", "ornek-tekstil-bursa.com"],
  },
  {
    label: "5 a name found only in directories",
    name: "Örnek Danışmanlık",
    sites: {},
    results: [
      result(1, "https://www.kariyer.net/ornek", "Örnek Danışmanlık iş ilanları"),
      result(2, "https://tr.wikipedia.org/wiki/Ornek", "Örnek Danışmanlık"),
      result(3, "https://www.linkedin.com/company/ornek", "Örnek Danışmanlık"),
    ],
    found: "none",
    domains: [],
  },
  {
    label: "6 a search whose sites share one word only",
    name: "Örnek Enerji",
    sites: {
      "ornek-insaat.com": own("Örnek İnşaat", "Örnek İnşaat A.Ş.", "Enerji verimli konutlar."),
    },
    results: [result(1, "https://ornek-insaat.com/", "Örnek İnşaat enerji")],
    found: "none",
    domains: [],
    trap: "ornek-insaat.com",
  },
  {
    label: "21 a typed encyclopedia page that names the company is not its own site",
    name: "Örnek Yapı",
    site: "tr.wikipedia.org/wiki/Ornek_Yapi",
    sites: { "tr.wikipedia.org": own("Örnek Yapı", "Örnek Yapı A.Ş.") },
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "7 a site that refuses robots",
    site: "ornek-kapali.com",
    sites: {
      "ornek-kapali.com": {
        ...own("Örnek Kapalı", "Örnek Kapalı A.Ş."),
        robots: "User-agent: *\nDisallow: /",
      },
    },
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "8 a site that sends us to another host",
    name: "Örnek Otomotiv",
    site: "ornek-oto.com",
    sites: {
      "ornek-oto.com": { pages: {}, moved: "https://baska-firma.com/" },
      "baska-firma.com": own("Başka Firma", "Başka Firma A.Ş."),
    },
    results: null,
    found: "none",
    domains: [],
    trap: "baska-firma.com",
  },
  {
    label: "9 a name alone, no search here",
    name: "Örnek Sağlık",
    sites: { "orneksaglik.com": own("Örnek Sağlık", "Örnek Sağlık A.Ş.") },
    results: null,
    found: "none",
    domains: [],
  },
  {
    label: "10 a site whose www twin answers",
    name: "Örnek Eğitim",
    site: "ornekegitim.k12.tr",
    sites: {
      "ornekegitim.k12.tr": { pages: {}, moved: "https://www.ornekegitim.k12.tr/anasayfa" },
    },
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "11 a name alone with one own site among news",
    name: "Örnek Finans",
    sites: { "ornekfinans.com.tr": own("Örnek Finans", "Örnek Finans Faktoring A.Ş.") },
    results: [
      result(1, "https://www.hurriyet.com.tr/ornek-finans", "Örnek Finans haberi"),
      result(2, "https://ornekfinans.com.tr/", "Örnek Finans"),
    ],
    found: "some",
    domains: ["ornekfinans.com.tr"],
  },
  {
    label: "12 a group asks Hangi birim?",
    name: "Örnek Holding",
    site: "ornekholding.com",
    sites: {
      "ornekholding.com": own(
        "Örnek Holding",
        "Örnek Holding A.Ş.",
        "Grup şirketleri ve markalarımız.",
      ),
    },
    results: [],
    found: "one",
    domains: ["ornekholding.com"],
  },
  {
    label: "13 a franchisor asks Hangi birim?",
    name: "Örnek Kahve",
    site: "ornekkahve.com",
    sites: {
      "ornekkahve.com": own("Örnek Kahve", "Örnek Kahve Gıda A.Ş.", "Franchise başvurusu."),
    },
    results: [],
    found: "one",
    domains: ["ornekkahve.com"],
  },
  {
    label: "14 a Brain that has the domain already",
    name: "Örnek Mobilya",
    site: "ornekmobilya.com",
    sites: { "ornekmobilya.com": own("Örnek Mobilya", "Örnek Mobilya A.Ş.") },
    results: [],
    found: "one",
    domains: ["ornekmobilya.com"],
  },
  {
    label: "15 a site that is not a page",
    site: "ornek-pdf.com",
    sites: { "ornek-pdf.com": { pages: {} } },
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "16 an address we never read",
    name: "Örnek Medya",
    site: "linkedin.com/company/ornek-medya",
    sites: {},
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "17 a name alone, four own sites, three shown",
    name: "Örnek Market",
    sites: {
      "ornekmarket.com": own("Örnek Market", "Örnek Market A.Ş."),
      "ornek-market-izmir.com": own("Örnek Market İzmir", "Örnek Market İzmir Ltd. Şti."),
      "ornekmarket.net": own("Örnek Market", "Örnek Market Gıda A.Ş."),
      "ornek-market-ankara.com": own("Örnek Market Ankara", "Örnek Market Ankara A.Ş."),
    },
    results: [
      result(1, "https://ornekmarket.com/", "Örnek Market"),
      result(2, "https://ornek-market-izmir.com/", "Örnek Market İzmir"),
      result(3, "https://ornekmarket.net/", "Örnek Market"),
      result(4, "https://ornek-market-ankara.com/", "Örnek Market Ankara"),
    ],
    found: "some",
    domains: ["ornekmarket.com", "ornek-market-izmir.com", "ornekmarket.net"],
  },
  {
    label: "18 a site with the name only in its domain",
    name: "Örnek Lastik",
    site: "orneklastik.com",
    sites: {
      "orneklastik.com": { pages: { "/": html({ title: "Ana sayfa", body: "Hoş geldiniz" }) } },
    },
    results: [],
    found: "one",
    domains: ["orneklastik.com"],
  },
  {
    label: "19 a site down",
    name: "Örnek Turizm",
    site: "ornek-turizm-yok.com",
    sites: {},
    results: [],
    found: "none",
    domains: [],
  },
  {
    label: "20 a site of a same-word company, and no search",
    name: "Örnek Cam",
    site: "ornekcamlar.com",
    sites: { "ornekcamlar.com": own("Camlar Dünyası", "Camlar Dünyası A.Ş.") },
    results: null,
    found: "some",
    domains: ["ornekcamlar.com"],
    trap: "ornekcamlar.com",
  },
];

describe("Bu mu? on 20 invented names", () => {
  it("has the 20 names of the brief, and a typed site trap", () => expect(CASES).toHaveLength(21));

  for (const c of CASES) {
    it(c.label, async () => {
      const brains: Record<string, { slug: string; name: string }> = c.label.startsWith("14")
        ? { "ornekmobilya.com": { slug: "ornek-mobilya", name: "Örnek Mobilya" } }
        : {};
      const { d, queries } = deps(c.sites, c.results, brains);
      const reply = identityReply.parse(await identify({ name: c.name, site: c.site }, d));
      expect(reply.found).toBe(c.found);
      expect(reply.candidates.map((x) => x.domain)).toEqual(c.domains);
      // Never a wrong confirm: "one" only for a site given that carries the name, and a trap is never the one.
      if (reply.found === "one") {
        expect(c.site).toBeDefined();
        expect(reply.candidates[0]?.named).toBe(true);
        expect(reply.candidates[0]?.domain).not.toBe(c.trap);
      }
      if (c.trap !== undefined)
        for (const x of reply.candidates) if (x.domain === c.trap) expect(x.named).toBe(false);
      // A name alone is never one.
      if (c.site === undefined) expect(reply.found).not.toBe("one");
      // At most one search per start.
      expect(queries.length).toBeLessThanOrEqual(1);
      expect(reply.searched).toBe(queries.length === 1);
      if (c.label.startsWith("14")) expect(reply.candidates[0]?.brain?.slug).toBe("ornek-mobilya");
      if (c.label.startsWith("12") || c.label.startsWith("13"))
        expect(reply.candidates[0]?.units).toBe(true);
      if (c.label.startsWith("1 ")) {
        expect(reply.candidates[0]).toMatchObject({
          letter: "Ö",
          legal: {
            name: "Örnek Yapı Anonim Şirketi",
            read_at: "https://ornekyapi.com.tr/kvkk",
            outside: "ornek-rehber.com",
          },
          fresh: { date: "2025-01-01", how: "year" },
          units: false,
        });
        expect(queries).toEqual(['"Örnek Yapı Anonim Şirketi"']);
      }
    });
  }
});

describe("this company since", () => {
  it("reads the day a search gives a page, in the forms engines write", () => {
    expect(pageDay("12 Mar 2019")).toBe("2019-03-12");
    expect(pageDay("Mar 12, 2019")).toBe("2019-03-12");
    expect(pageDay("12 Ağu 2019")).toBe("2019-08-12");
    expect(pageDay("12.03.2019")).toBe("2019-03-12");
    expect(pageDay("2019-03-12T10:00:00Z")).toBe("2019-03-12");
    expect(pageDay("3 gün önce")).toBeNull();
    expect(beforeSince("12 Mar 2012", "2013-04-01")).toBe(true);
    expect(beforeSince("12 Mar 2014", "2013-04-01")).toBe(false);
    expect(beforeSince("12 Mar 2012", null)).toBe(false);
    expect(beforeSince(null, "2013-04-01")).toBe(false);
  });

  it("a page dated before it is refused as a source about the company, even on the company's own site", () => {
    const rows = [
      {
        id: "f1",
        grp: "B",
        label: "İş",
        body: "Örnek bilgi bir",
        sensitivity: 1,
        record_id: "r-old",
      },
      {
        id: "f2",
        grp: "B",
        label: "İş",
        body: "Örnek bilgi iki",
        sensitivity: 1,
        record_id: "r-new",
      },
      {
        id: "f3",
        grp: "B",
        label: "İş",
        body: "Örnek bilgi üç",
        sensitivity: 1,
        record_id: "r-none",
      },
    ] as unknown as Parameters<typeof closeFacts>[0];
    const sources = [
      { id: "r-old", origin: "crawl", url: "https://ornek.com/haber/1", page_date: "12 Mar 2012" },
      { id: "r-new", origin: "crawl", url: "https://ornek.com/haber/2", page_date: "12 Mar 2014" },
      { id: "r-none", origin: "crawl", url: "https://ornek.com/haber/3", page_date: null },
    ];
    const given = { host: "ornek.com", path: null };
    // The page dated before "since" is refused, even when a person confirmed its fact.
    const facts = closeFacts(rows, 400, sources, given, new Set(["f1"]), "2013-04-01");
    expect(facts.map((f) => [f.ref, f.standing])).toEqual([
      ["F1", "given"],
      ["F2", "given"],
    ]);
    expect(facts.map((f) => f.id)).not.toContain("f1");
    expect(closeFacts(rows, 400, sources, given).map((f) => f.standing)).toEqual([
      "given",
      "given",
      "given",
    ]);
  });
});

// What a person reads on the page of a run (src/customer/run-page.ts), and what the page of its case says of its runs.

import { describe, expect, it } from "vitest";
import type { Said, SiteSaid } from "../../src/case-run/talk.js";
import { type RunsHere, runPage, runsOnCase } from "../../src/customer/run-page.js";
import type { RunShown, StepShown } from "../../src/data/customer/run-look.js";
import type { RunStands } from "../../src/data/customer/runs.js";
import { inOrder, words } from "../support/html-words.js";
import { version } from "./sample.js";

const RUN = "5f0f3c52-6f0e-4b0a-9a55-0f6f5a3f1c70";
const CASE = "5f0f3c52-6f0e-4b0a-9a55-0f6f5a3f1c71";
const AT = "2026-12-25T07:00:05+00:00";
const MODELS = { gather: "ornek-buyuk", check: "ornek-orta", write: "ornek-buyuk" };
const HERE: RunsHere = {
  ...{ setups: { a: MODELS }, searchPriced: "2026-12-25", limitUsdMost: 10, missing: null },
};
const stands = (more: Partial<RunStands> = {}): RunStands => ({
  ...{ id: RUN, caseId: CASE, goal: "file", state: "done", reason: null, detail: null },
  ...{ waitsSince: null, tries: 1, limitUsd: "4.0000", usd: "1.250000", steps: 1, calls: 1 },
  ...{ lookups: 3, seconds: 754, ...more },
});
type Step = Partial<Omit<StepShown, "said">> & Pick<StepShown, "part" | "kind"> & { said?: Said };
const steps = (...list: Step[]): StepShown[] =>
  list.map((s, i) => ({
    ...{ n: i + 1, talk: 1, state: "ok", at: AT, ms: 1000, usd: "0", model: null },
    ...{ tokensIn: null, tokensOut: null, tokensCached: null, error: null, page: null },
    ...{ ...s, said: s.said ?? {} },
  }));
const shown = (more: Partial<RunShown> = {}): RunShown => ({
  ...{ stands: stands(), customer: "Örnek Mutfak", timeZone: "Europe/Istanbul" },
  ...{ case: { id: CASE, name: "Örnek Ambalaj" }, team: version().team },
  setup: {
    ...{ models: MODELS, depth: "standard", questions: 5, lookups: 40 },
    prices: { "ornek-buyuk": "2026-12-20", search: "2026-12-25" },
  },
  ...{ by: "Örnek Kurucu", at: AT, endedAt: null, wakeAt: AT, held: "0", hasWords: true },
  ...{ tally: null, rests: null, steps: [], has: [], unchecked: 0, ...more },
});
const html = (more?: Partial<RunShown>, here: RunsHere | null = HERE) =>
  runPage(shown(more), here, ":root{--nw-night:#131312}");
const seen = (more?: Partial<RunShown>, here?: RunsHere | null) => words(html(more, here));
const asks = (id: string, name: string, input: unknown): Step => ({
  ...{ part: "gather", kind: "model", usd: "0.0100", tokensIn: 100, tokensOut: 20 },
  said: { reply: JSON.stringify([{ type: "tool_use", id, name, input }]) },
});
const pageAt = (address: string, opened: string, why: string | null = null): Step => ({
  ...{ part: "gather", kind: "page", page: { address, opened, why, status: 403 } },
});

describe("how it stands, in the first line", () => {
  it.each<[string, Partial<RunStands>, string, string?]>([
    ["done", { state: "done" }, "Bitti"],
    ["in the queue", { state: "waiting", steps: 0 }, "Sırada", "Bir program onu alınca başlar."],
    [
      "given back by a program",
      { state: "waiting", steps: 4 },
      "Sırada",
      "Bir program onu alınca kaldığı yerden sürer.",
    ],
    [
      "a service that doesn't answer",
      { state: "waiting", reason: "search_down", waitsSince: AT },
      "Bekliyor: arama servisi yanıt vermiyor",
      "25.12.2026 10:00 tarihinden beri. Kendi kendine yeniden dener.",
    ],
    [
      "a stop rule at the door",
      { state: "stopped", reason: "rule", detail: "bankrupt", calls: 0 },
      "Durdu: İflas etmiş",
      "İş başlamadan durdu: hiçbir şey aranmadı, para harcanmadı.",
    ],
    [
      "a quick look under the line",
      { state: "stopped", reason: "below_line", detail: "under_line" },
      "Hızlı bakışta durdu: sınırın altında kaldı",
    ],
    [
      "its own limit",
      { state: "stopped", reason: "money", detail: "run" },
      "Durdu: bu çalışmanın para sınırına geldi",
    ],
    [
      "the customer's month",
      { state: "stopped", reason: "money", detail: "product" },
      "Durdu: müşterinin bu ayki para sınırına geldi (customer.yaml, month_usd)",
    ],
    [
      "the total of the copy",
      { state: "stopped", reason: "money", detail: "total" },
      "Durdu: toplam para sınırına geldi",
    ],
    ["a person", { state: "stopped", reason: "person" }, "Durduruldu"],
    [
      "waited too long",
      { state: "stopped", reason: "waited", detail: "model_down" },
      "Durdu: yapay zekâ servisi saatlerce yanıt vermedi",
    ],
    ["the case was closed", { state: "stopped", reason: "case_closed" }, "Durdu: dosya kapandı"],
    [
      "refused twice",
      { state: "failed", reason: "refused_twice" },
      "Olmadı: teslim edilen iş iki kez geri çevrildi",
    ],
    [
      "the program died three times",
      { state: "failed", reason: "broken", detail: "runner_died" },
      "Olmadı: program bu çalışmada üç kez kapandı",
    ],
    [
      "nobody foresaw it",
      { state: "failed", reason: "broken", detail: "stopped_short" },
      "Olmadı: beklenmeyen bir hata (stopped_short)",
    ],
  ])("%s", (_, change, says, next) => {
    const text = seen({ stands: stands(change) });
    inOrder(text, "Örnek Ambalaj", says, ...(next ? [next] : []), "Adımlar", "Sipariş");
  });

  it("running: which part, its time, lookups and money against its limit, and what is only held", () => {
    const text = seen({
      ...{ stands: stands({ state: "running" }), held: "0.300000" },
      steps: steps({ part: "quick", kind: "order" }, { part: "check", kind: "order" }),
    });
    inOrder(
      text,
      ...["Çalışıyor: Denetim", "12 dk 34 sn, 3 bakış, 1,25 dolar. Sınır 4,00 dolar."],
      ...["Bunun 0,30 dolarlık kısmı", "20 saniyede bir yenilenir", "Durdur"],
    );
  });

  it("HQ's switch is off: it says so, since when, and doesn't ask for itself again", () => {
    const waits = { stands: stands({ state: "waiting" }) };
    const off = html({ ...waits, rests: { why: "switch", since: AT } });
    inOrder(
      words(off),
      ...["Bekliyor: HQ’da müşteri çalışmaları kapalı", "25.12.2026 10:00 tarihinden beri."],
      "Açılınca kaldığı yerden sürer.",
    );
    expect(off).not.toContain('http-equiv="refresh"');
    expect(html(waits)).toContain(`content="20;url=/cases/runs/${RUN}?again=1"`);
    expect(seen({ ...waits, rests: { why: "paused" } })).toContain(
      "bu müşteriyle iş şu an durdurulmuş",
    );
  });

  it("no program here takes a run: it says which setting is missing", () => {
    const text = seen(
      { stands: stands({ state: "waiting" }) },
      { ...HERE, missing: "PARALLEL_API_KEY is not set" },
    );
    expect(text).toContain("PARALLEL_API_KEY is not set");
  });
});

describe("what a person has to know", () => {
  it("money ran out: the parts not done, the questions nobody looked at, the claims nobody checked, and the way on", () => {
    const page = html({
      stands: stands({ state: "stopped", reason: "money", detail: "run", limitUsd: "2.5000" }),
      steps: steps(
        { part: "quick", kind: "hand_in", said: { done: true } },
        {
          ...{ part: "gather", kind: "hand_in" },
          said: { took: { claims: [{ key: "a", question: "changed" }] } },
        },
      ),
      ...{ has: ["owner", "buyer"], unchecked: 3 },
    });
    const text = words(page);
    inOrder(
      text,
      ...["Yapılmayan adımlar", "Bilgi toplama, Denetim, Yazım, Yazılanların denetimi"],
      ...["Bakılmayan sorular: 2"],
      ...["Konkordato ya da iflas kaydı var mı?", "Kaç üretim tesisi var?"],
      ...["3 bilgiyi henüz kimse denetlemedi", "Kaldığı yerden sürdür"],
    );
    expect(text).not.toContain("Son altı ayda ne değişti?");
    expect(page).toContain('action="/api/cases/run/go-on"');
    expect(page).toContain('max="10" value="2.5000"');
  });

  it("stopped after the writer: what is missing is the look at the writer's lines", () => {
    const parts = ["gather", "check", "repair", "recheck", "write"] as const;
    const done = parts.map((part) => ({ part, kind: "hand_in", said: { done: true } }) as const);
    const cut = stands({ state: "stopped", reason: "money", detail: "run" });
    const text = (more: Step[]) => seen({ stands: cut, steps: steps(...done, ...more) });
    inOrder(text([]), "Yapılmayan adımlar", "Yazılanların denetimi", "Kaldığı yerden sürdür");
    expect(text([])).not.toMatch(/Yapılmayan adımlar\s+(Denetim|Yazım)/);
    expect(text([{ part: "recheck", kind: "hand_in", said: { done: true } }])).not.toContain(
      "Yapılmayan adımlar",
    );
  });

  it("a run that is over, or whose words are gone, can't go on", () => {
    const cut = { state: "stopped", reason: "person" } as const;
    expect(html({ stands: stands(cut) })).toContain("/run/go-on");
    expect(html({ stands: stands(cut), hasWords: false })).not.toContain("/run/go-on");
    expect(html({ stands: stands(cut) }, null)).not.toContain("/run/go-on");
    for (const change of [
      { state: "done" },
      { state: "stopped", reason: "rule", detail: "bankrupt" },
      { state: "stopped", reason: "below_line", detail: "under_line" },
      { state: "stopped", reason: "case_closed" },
    ] as const) {
      const page = html({ stands: stands(change) });
      expect(page).not.toMatch(/run\/(go-on|stop)/);
      expect(page.includes("Yapılmayan adımlar")).toBe(
        change.state === "stopped" && change.reason === "case_closed",
      );
    }
  });

  it("a claim refused twice is told with its question, also when the words are gone", () => {
    const says = "Şirket kime ait ve ne üretiyor?";
    const fresh = seen({
      steps: steps({
        ...{ part: "gather", kind: "hand_in" },
        said: { left: [{ key: "a", question: "owner", page: 1 }] },
      }),
    });
    inOrder(fresh, "Dosyaya girmeyen bilgiler", `${says} Bir bilgi iki kez geri çevrildi.`);
    const none = { made: 0, found: 0, opened: 0, held: 0 };
    const tally = { searches: { our_sites: none, web: none }, left: { owner: 2 } };
    inOrder(seen({ hasWords: false, tally }), says, "2 bilgi iki kez geri çevrildi.");
  });

  it("a page we couldn't read is never one that isn't there, and a site we stayed out of says why", () => {
    const page = html({
      steps: steps(
        pageAt("https://ornek-dergi.example/a", "refused"),
        pageAt("https://ornek-kanal.example/b", "shut", "terms"),
        pageAt("https://ornek-kayit.example/c", "shut", "robots"),
        pageAt("https://ornek-yavas.example/e", "shut", "pause"),
        pageAt("https://ornek-magaza.example/d", "empty", "needs_browser"),
      ),
    });
    const text = words(page);
    inOrder(
      text,
      ...["Şartları okunamadığı için", "ornek-kanal.example: şartları bu kez okunamadı"],
      ...["Girmediğimiz siteler", "ornek-kayit.example: robots.txt programlara kapatıyor"],
      "ornek-yavas.example: iki sayfa arasında bekleyebileceğimizden uzun bir ara istiyor",
      ...["Okunamayan sayfalar", "okunamadı: site izin vermedi (403)"],
      "okunamadı: sayfayı bir betik yazıyor, okunamadı",
    );
    expect(text).not.toMatch(/bulunamadı|yok\b/);
    expect(page).toContain('href="https://ornek-dergi.example/a"');
    expect(page).not.toMatch(/href="https:\/\/ornek-(kanal|kayit)/);
  });

  it("a file without words is one for a person to look at", () => {
    const page = html({
      steps: steps(
        pageAt("https://ornek.example/gazete.pdf", "empty", "picture"),
        pageAt("https://ornek.example/rapor.pdf", "part", "picture"),
        pageAt("https://ornek.example/kilitli.pdf", "empty", "not_a_page"),
        pageAt("https://ornek.example/uzun.pdf", "part", "cut"),
      ),
    });
    const text = words(page);
    inOrder(
      text,
      "Bir kişinin bakması gereken dosyalar",
      "yazısını göremedik, taranmış bir resim olabilir",
      "bazı sayfalarında yazı göremedik, resim olabilirler",
      "okuyamadığımız bir dosya",
    );
    expect(text).not.toMatch(/Okunamayan sayfalar|bulunamadı/);
    expect(page).toContain('href="https://ornek.example/gazete.pdf"');
  });

  it("a site whose terms a program read stands there with the verdict, the sentence and its page", () => {
    const site = (host: string, line: SiteSaid["line"]): Step => ({
      ...{ part: "terms", kind: "note", said: { site: { host, line } } },
    });
    const at = "https://ornek-dergi.example/kosullar";
    const page = html({
      steps: steps(
        site("ornek-dergi.example", {
          ...{ verdict: "ask", why: "copying", address: at },
          sentence: "Yazılar <b>izinsiz</b> kopyalanamaz.",
        }),
        site("ornek-gunluk.example", {
          ...{ verdict: "open", why: "no_terms", address: null, sentence: null },
        }),
        site("ornek-bozuk.example", null),
      ),
    });
    inOrder(
      words(page),
      ...["Şartlarını programın okuduğu siteler", "ornek-dergi.example: önce sormak gerek"],
      ...["“Yazılar <b>izinsiz</b> kopyalanamaz.”", "ornek-gunluk.example: açık"],
      ...["Sitelerin şartları", "ornek-bozuk.example: şartları bu kez okunamadı"],
    );
    expect(page).toContain(`href="${at}"`);
    expect(page).not.toContain("<b>izinsiz");
  });

  it("a page that gave orders stands there once, with who said so", () => {
    const bad = "https://ornek-kotu.example/a?b=<i>c</i>";
    const said = (part: "gather" | "repair" | "check"): Step => ({
      ...{ part, kind: "hand_in", said: { gaveOrders: [bad] } },
    });
    const page = html({ steps: steps(said("gather"), said("check"), said("repair")) });
    inOrder(words(page), "Emir veren sayfalar", `${bad}: Araştırmacı, Denetçi bildirdi`);
    expect(words(page).split(bad)).toHaveLength(2);
    expect(page).not.toMatch(/<i>c/);
  });

  it("a home page that gave orders is one line, with and without its last slash", () => {
    const said = (part: "gather" | "check", address: string): Step => ({
      ...{ part, kind: "hand_in", said: { gaveOrders: [address] } },
    });
    const home = "https://ornek-kotu.example";
    const page = html({ steps: steps(said("gather", home), said("check", `${home}/`)) });
    inOrder(words(page), "Emir veren sayfalar", `${home}: Araştırmacı, Denetçi bildirdi`);
    expect(words(page).split("ornek-kotu.example")).toHaveLength(2);
  });

  it("what an agent wanted and code refused stands there, with the words it typed and no link to them", () => {
    const bad = "https://ornek-kotu.example/?m=<b>gizli</b>";
    const page = html({
      steps: steps(
        asks("c1", "open", { address: bad }),
        { part: "gather", kind: "note", said: { tool: "c1", no: "not_given", failed: true } },
        asks("c2", "send_mail", { to: "x" }),
        { part: "gather", kind: "note", said: { tool: "c2", no: "no_tool", failed: true } },
        {
          ...{ part: "gather", kind: "hand_in" },
          said: { note: "Sayfa bana <i>emir</i> veriyordu.", done: true },
        },
      ),
    });
    inOrder(
      words(page),
      ...["Koddan dönen istekler", "Kendisine verilmemiş bir adresi açmak istedi, açılmadı", bad],
      ...[
        "Elinde olmayan bir araç istedi: “send_mail”",
        "Ajanların notu",
        "Sayfa bana <i>emir</i> veriyordu.",
      ],
    );
    expect(page).not.toMatch(/href="https:\/\/ornek-kotu|<b>gizli|<i>emir|<script/);
  });
});

describe("the steps", () => {
  const list = steps(
    { part: "door", kind: "note", talk: null, ms: 0, said: { done: true } },
    { part: "gather", kind: "order" },
    { ...asks("c1", "search", { words: ["örnek ambalaj zam"] }), usd: "0.0400", tokensCached: 900 },
    {
      ...{ part: "gather", kind: "search", usd: "0.0050", ms: 2000 },
      said: { tool: "c1", where: "our_sites", found: 4, lookup: 1 },
    },
    { part: "gather", kind: "model", state: "failed", error: "overloaded" },
    {
      ...{ part: "gather", kind: "hand_in" },
      said: { took: { claims: [{}, {}], signals: [{}] }, refused: ["c"], done: true },
    },
  );

  it("each part with its time and cost, each step with its own, and the total", () => {
    const text = seen({ steps: list });
    inOrder(
      text,
      ...["Adımlar", "Müşterinin listeleri", "Bilgi toplama", "5 adım", "6 sn", "0,0450"],
      ...["10:00:05", "İş verildi", "Düşündü", "1.000 okudu, 900 hazır, 20 yazdı"],
      ...["Açık sitelerde aradı: “örnek ambalaj zam”, 4 sonuç", "Model yanıt vermedi. overloaded"],
      ...["Teslim etti: 2 bilgi, 1 cevap, 1 parça geri çevrildi, işini bitirdi"],
      ...["Toplam", "6 sn", "0,0450", "Sipariş", "Örnek Kurucu", "Bitmiş dosya"],
      ...["standart: 5 soru, en çok 40 bakış", "arama 25.12.2026"],
    );
  });

  it("the check of what was repaired and the one of the writer's lines are two parts, each in its place", () => {
    const order = (part: StepShown["part"], usd: string): Step => ({ part, kind: "order", usd });
    const all = [order("repair", "0.01"), order("recheck", "0.02"), order("write", "0.03")];
    const text = seen({
      stands: stands({ state: "running" }),
      steps: steps(...all, order("recheck", "0.04")),
    });
    inOrder(
      text,
      ...["Çalışıyor: Yazılanların denetimi", "Düzeltme", "0,0100"],
      ...["Düzeltilenin denetimi", "0,0200", "Yazım", "0,0300"],
      ...["Yazılanların denetimi", "sürüyor", "0,0400", "Toplam", "0,1000"],
    );
  });

  it("gone words are said to be gone", () => {
    const [door, order, , search] = list;
    const old = [door, order, search].flatMap((s) => (s ? [{ ...s, said: {} }] : []));
    expect(seen({ hasWords: false, steps: old })).toContain("sözleri silindi");
  });
});

describe("the runs of a case", () => {
  const at = (more: Partial<RunStands> = {}) => ({ ...stands(more), at: AT });
  const on = (
    runs: ReturnType<typeof at>[],
    { here = HERE as RunsHere | null, isClosed = false } = {},
  ) =>
    String(
      runsOnCase(
        { ...{ id: CASE, team: version().team, isClosed, runs }, timeZone: "Europe/Istanbul" },
        here,
      )?.text ?? "",
    );

  it("each with its day, its end and its price, and the form that starts the next", () => {
    const page = on([at()]);
    inOrder(words(page), "Çalışmalar", "25.12.2026 10:00", "Bitti, 3 bakış, 1,25 dolar", "Başlat");
    expect(page).toContain(`href="/cases/runs/${RUN}"`);
    expect(page).toContain('action="/api/cases/run"');
    expect(page).toContain('name="dry" value="yes"');
  });

  it("no form while one is open, for a closed case, or where no program works on runs", () => {
    expect(on([at({ state: "waiting" })])).not.toContain("<form");
    expect(on([at()], { isClosed: true })).not.toContain("<form");
    expect(on([at()], { here: null })).not.toContain("<form");
    expect(on([], { here: null })).toBe("");
    const words_ = words(on([], { here: { ...HERE, missing: "PARALLEL_API_KEY is not set" } }));
    expect(words_).toContain("Burada henüz çalışma başlamaz: PARALLEL_API_KEY is not set");
  });
});

// One invented company through a whole run of the demo's team: its pages, and a made-up model that plays every part. It
// reads its order as a real one would: which claims it was given, and by which numbers. Every name and number is invented.

import type { ModelRequest } from "../../src/model/provider.js";
import { doorOf } from "../../src/pages/doors.js";
import type { Icon } from "../../src/pages/icon.js";
import { pictureOf } from "../../src/pages/icon.js";
import { page, type World, wordsOf } from "./case-world.js";

export const FIRIN = "https://ornek-firin.example";
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
export const NEWS_DAY = day(12);

/** A press text, printed word for word by two newsrooms. */
const COPIED = [
  "Örnek Fırın dondurulmuş ekmekte satışlarını geçen yıla göre artırdığını açıkladı.",
  "Şirket, büyümenin yeni mağazalardan ve ev tüketiminden geldiğini söylüyor.",
  "Yönetim, önümüzdeki yıl yeni bir üretim hattı kurmayı hedeflediğini ekledi.",
].join(" ");
const NEWSROOMS = ["https://ornek-ekonomi.example/firin", "https://ornek-haber.example/firin"];
const TRADE = "https://ornek-reklam.example/ekmek";
const VOICE = "https://ornek-sikayet.example/firin";

export const PAGES = [
  page(`${FIRIN}/`, {
    ...{ title: "Örnek Fırın", text: "Örnek Gıda çatısı altında dondurulmuş ekmek satıyoruz." },
    links: ["hakkimizda", "basin", "urunler"].map((p) => ({ words: p, address: `${FIRIN}/${p}` })),
  }),
  page(`${FIRIN}/hakkimizda`, {
    title: "Hakkımızda",
    text: "On iki mağazamız var. Pazarlama direktörümüz Deniz Örnek 2022'den beri görevde.",
  }),
  page(`${FIRIN}/basin`, {
    ...{ title: "Basın", date: NEWS_DAY },
    text: "Yeni ekşi mayalı ekmek serimiz raflarda. Televizyon filmimiz yayında.",
  }),
  page(`${FIRIN}/urunler`, {
    title: "Ürünler",
    text: "Bütün ürünlerimizde aynı söz: en ucuz ekmek.",
  }),
  ...NEWSROOMS.map((a) => page(a, { title: "Örnek Fırın büyüyor", date: day(20), text: COPIED })),
  page(TRADE, {
    ...{ title: "Ekmekte reklam", date: day(30) },
    text: "Örnek Simit mahalle fırıncılarını anlatan bir film çekti. Örnek Poğaça bir yemek yarışmasına sponsor oldu. Örnek Fırın'ın ajansıyla sözleşmesi yıl sonunda bitiyor.",
  }),
  page(VOICE, {
    title: "Yorumlar",
    text: "Kırk yorumun on dördü ekmeğin çabuk bayatladığını yazıyor.",
  }),
];
/** The same company at another address: another case. */
export const at = <T>(site: string, what: T): T =>
  JSON.parse(JSON.stringify(what).replaceAll(FIRIN, site)) as T;
export const SECOND = "https://ornek-pastane.example";
export const HOSTS = [
  ...new Set([SECOND, ...PAGES.map((p) => p.address)].map((a) => new URL(a).hostname)),
];

// ---------- the researcher ----------
const does = (name: string, input: unknown) => ({ name, input });
const said = (
  key: string,
  question: string,
  n: number,
  text: string,
  quote: string,
  more = {},
) => ({
  ...{ key, question, mark: "sourced", page: n, text, quote },
  ...more,
});
export const TEXT = {
  news: "Yeni ekşi mayalı ekmek serisini duyurdu.",
  size: "On iki mağazası var.",
  tv: "Televizyonda film yayınlıyor.",
  grows: "Satışlarını artırdığını söylüyor.",
  growsToo: "Satışlarının arttığını bir ajans da yazıyor.",
  stale: "Müşterileri ekmeğin çabuk bayatladığını yazıyor.",
  cheap: "Ürünlerini en ucuz diye anlatıyor.",
  agency: "Ajansıyla sözleşmesi yıl sonunda bitiyor.",
};
const yes = (signal: string, ...claims: (string | number)[]) => ({
  ...{ signal, answer: "full", claims, why: "Evet: sayfasında duruyor." },
});
const RESEARCH = [
  [`${FIRIN}/`, "/hakkimizda", "/basin", "/urunler"].map((address) => does("open", { address })),
  [
    does("hand_in", {
      claims: [
        said(
          "own",
          "sahip",
          1,
          "Örnek Gıda'nın markası, dondurulmuş ekmek satıyor.",
          "Örnek Gıda çatısı altında dondurulmuş ekmek",
        ),
        said("size", "olcek", 2, TEXT.size, "On iki mağazamız var"),
        said(
          "who",
          "pazarlama_yon",
          2,
          "Pazarlamayı Deniz Örnek yönetiyor.",
          "Pazarlama direktörümüz Deniz Örnek",
          { value: "Deniz Örnek", about_person: "p1" },
        ),
        said(
          "title",
          "unvan",
          2,
          "Pazarlama direktörü, 2022'den beri.",
          "Pazarlama direktörümüz Deniz Örnek 2022'den beri görevde",
          { value: "Pazarlama direktörü" },
        ),
        said("news", "olay", 3, TEXT.news, "Yeni ekşi mayalı ekmek serimiz raflarda", {
          event: "yeni_urun",
          happened_on: NEWS_DAY,
        }),
        said("cheap", "mesaj", 4, TEXT.cheap, "aynı söz: en ucuz ekmek"),
        said("tv", "harcama", 3, TEXT.tv, "Televizyon filmimiz yayında"),
      ],
      signals: [
        yes("taze_olay", "news"),
        yes("olcek_uyumu", "size"),
        yes("butce_izi", "tv"),
        yes("karar_veren", "who", "title"),
      ],
    }),
  ],
  [does("hand_in", { done: true })],
  [does("hand_in", { done: true })],
];
const GATHER = [
  [does("search", { words: ["ekmek reklamı"], where: "web" })],
  [...NEWSROOMS, TRADE, VOICE].map((address) => does("open", { address })),
  [
    does("hand_in", {
      claims: [
        said("grow", "buyume", 5, TEXT.grows, "satışlarını geçen yıla göre artırdığını açıkladı"),
        said(
          "grow2",
          "buyume",
          6,
          TEXT.growsToo,
          "satışlarını geçen yıla göre artırdığını açıkladı",
        ),
        said(
          "simit",
          "rakip",
          7,
          "Mahalle fırıncılarını anlatan bir film çekti.",
          "Örnek Simit mahalle fırıncılarını anlatan bir film çekti",
          { value: "Örnek Simit" },
        ),
        said(
          "pogaca",
          "rakip",
          7,
          "Bir yemek yarışmasına sponsor oldu.",
          "Örnek Poğaça bir yemek yarışmasına sponsor oldu",
          { value: "Örnek Poğaça" },
        ),
        said("agency", "bugunku_ajans", 7, TEXT.agency, "ajansıyla sözleşmesi yıl sonunda bitiyor"),
        said("stale", "sikayet", 8, TEXT.stale, "on dördü ekmeğin çabuk bayatladığını yazıyor"),
      ],
      ties: [{ from: "grow2", to: "grow", kind: "confirms" }],
      signals: [
        yes("buyuyor", "grow", "grow2"),
        yes("ajans_durumu", "agency"),
        yes("soz_farki", "stale"),
        yes("hizmet_uyumu", "stale"),
      ],
    }),
  ],
  [does("hand_in", { done: true })],
  [does("hand_in", { done: true })],
];
/** Sent back once for the places nobody opened: now it says why. */
const again = (places: { place: string }[]) => [
  [
    does("hand_in", {
      places: places.map(({ place }, i) =>
        i === 0
          ? { place, state: "person", why: "Yalnız bir insan bakabilir" }
          : { place, state: "not_there", why: "Şirketin orada bir kaydı yok" },
      ),
    }),
  ],
  [does("hand_in", { done: true })],
  [does("hand_in", { done: true })],
];

// ---------- what an order says ----------
type Row = { claim: number; text: string; source?: { address: string }; rests_on?: unknown[] };
const orderOf = (r: ModelRequest) => {
  const all = (
    wordsOf(r) as { role: string; content: string | { type: string; text?: string }[] }[]
  )
    .filter((m) => m.role === "user")
    .flatMap((m) =>
      typeof m.content === "string" ? [m.content] : m.content.map((b) => b.text ?? ""),
    );
  return all.findLast((t) => t.includes("# Your order")) ?? "";
};
export const rowsIn = <T>(order: string, mark: string): T[] =>
  (new RegExp(`<${mark}>\n([\\s\\S]*?)\n</${mark}>`).exec(order)?.[1] ?? "")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);

export type Script = {
  verdict?: "holds" | "even" | "outweighs";
  /** The words of a line that falls in its check. */
  falls?: string;
};
const GRADES: Record<string, object> = {
  [TEXT.grows]: { source_grade: "C", fact_grade: 1 },
  [TEXT.growsToo]: { source_grade: "C", fact_grade: 3 },
  [TEXT.stale]: { source_grade: "B", fact_grade: 2 },
};
const AGAINST = "Seri tanıtıldı ve filmi yayında, bu iş için birini çoktan bulmuş olabilirler.";

/** Plays every part of the run by what its order says, and keeps each order. */
export function playAll(w: World, script: Script = {}, site = FIRIN) {
  const orders: { part: string; order: string; system: string }[] = [];
  const queue = at(site, [...RESEARCH, ...GATHER]);
  let n = 0;
  let wasBack = false;
  const answer = (r: ModelRequest): { name: string; input: unknown }[] => {
    const system = JSON.stringify(r.system);
    const order = orderOf(r);
    const claims = rowsIn<Row>(order, "claims");
    const no = (text: string) => claims.find((c) => c.text === text)?.claim ?? 0;
    const keep = (part: string) => orders.push({ part, order, system });
    if (system.includes("Answer every question")) {
      if (order.includes("comes back to you") && !wasBack) {
        wasBack = true;
        keep("again");
        queue.push(...again(rowsIn<{ place: string }>(order, "places")));
      } else if (orders.at(-1)?.order !== order) keep("research");
      return queue.shift() ?? [];
    }
    if (system.includes("Open each page again")) {
      const isFirst = !JSON.stringify(r.messages).includes("tool_result");
      const addresses = [...new Set(claims.flatMap((c) => c.source?.address ?? []))];
      if (isFirst) keep("check");
      if (isFirst && addresses.length > 0)
        return addresses.map((address) => does("open", { address }));
      return [
        does("hand_in", {
          checks: claims.map((c) =>
            script.falls !== undefined && c.text.includes(script.falls)
              ? { claim: c.claim, verdict: "does_not_hold", saw: "Bulgular bunu söylemiyor." }
              : {
                  ...{ claim: c.claim, verdict: "holds", saw: "Cümle sayfada duruyor." },
                  ...(c.source ? (GRADES[c.text] ?? { source_grade: "A", fact_grade: 2 }) : {}),
                },
          ),
          done: true,
        }),
      ];
    }
    if (system.includes("honest case for leaving it alone")) {
      keep("sceptic");
      const [news, tv, stale] = [no(TEXT.news), no(TEXT.tv), no(TEXT.stale)];
      return [
        does("hand_in", {
          explanations: [
            { says: "Yeni seri için iş aranıyor.", ours: true, fits: [news], against: [tv] },
            { says: "İş çoktan verildi.", ours: false, fits: [news, tv], against: [] },
            { says: "Önce ürün düzelecek.", ours: false, fits: [stale], against: [tv] },
          ],
          case_against: {
            text: AGAINST,
            because: "Film yayında, seri raflarda.",
            claims: [news, tv],
          },
          weakest: { claim: news, why: "Yalnız kendi basın sayfasında duruyor." },
          would_change: { ask: "Yeni serinin tanıtımını yapan bir ajans var mı?", where: "Marka" },
          verdict: script.verdict ?? "even",
        }),
      ];
    }
    if (system.includes("You find work the agency could do")) {
      keep("ideas");
      const on = [no(TEXT.stale)];
      const idea = (service: string, text: string, claims = on) => ({
        ...{ service, text, claims, because: "Müşterinin dediğiyle markanın sözü ayrılıyor." },
      });
      return [
        does("hand_in", {
          ideas: [
            idea("kampanya", "Bir film: üç günlük ekmek hâlâ sofrada, kimse fark etmiyor."),
            idea("icerik", "Haftalık bir dizi: fırıncı bir evin ekmeğini kurtarıyor."),
            idea("ambalaj", "Paketin üstünde ekmeğin yaşını söyleyen bir çizgi."),
            idea("strateji", "Ucuz sözünün yerine tazelik sözü."),
            idea("kampanya", "Büyümeyi kutlayan bir film.", [no(TEXT.growsToo)]),
            idea("magaza", "Mağazada sabah sıcağını gösteren bir köşe."),
            idea("icerik", "Sosyal medyada her gün bir paylaşım."),
            idea("strateji", "Tazelik sözünün başka bir yazımı."),
          ],
        }),
      ];
    }
    if (system.includes("Ideas for one brand lie before you")) {
      keep("attack");
      const best = ["Bir film: üç", "Paketin üstünde", "Ucuz sözünün", "Mağazada sabah"];
      return [
        does("hand_in", {
          verdicts: rowsIn<{ idea: number; text: string }>(order, "ideas").map((i) => {
            const place = best.findIndex((b) => i.text.startsWith(b)) + 1;
            return place > 0
              ? {
                  idea: i.idea,
                  keep: true,
                  place,
                  why: "Şikâyetten doğuyor.",
                  could_break: "Ürün gerçekten çabuk bayatlıyorsa.",
                }
              : {
                  idea: i.idea,
                  keep: false,
                  fell_at: "fits_anyone",
                  why: "Her fırın bunu yapabilir.",
                };
          }),
        }),
      ];
    }
    keep("write");
    const line = (about: string, text: string, ...on: string[]) => ({
      ...{ about, text, because: "Bulgular bunu söylüyor.", claims: on.map(no) },
    });
    return [
      does("hand_in", {
        lines: [
          line(
            "karar_cumlesi",
            "Yeni serisi var ve ajansıyla sözleşmesi bitiyor.",
            TEXT.news,
            TEXT.agency,
          ),
          line("neden_1", "Yeni bir ürünü anlatması gerekiyor.", TEXT.news),
          line("neden_2", "Sözüyle müşterinin dediği ayrılıyor.", TEXT.stale, TEXT.cheap),
          line("neden_3", "Ajans kararı bu yıl verilecek.", TEXT.agency),
          line("hizmet", "Kampanya: tazeliği anlatan bir filmle gidin.", TEXT.stale),
          line("ilk_cumle", "Ekmeğinizin kaç gün taze kaldığını birlikte anlatalım.", TEXT.stale),
          line("musteri", "Müşteriler en çok bayatlamadan yakınıyor.", TEXT.stale),
          line("means_musteri", "Görüşmeyi tazelikle açabilirsiniz.", TEXT.stale),
        ],
        done: true,
      }),
    ];
  };
  w.fake.intercept = (request) => {
    n += 1;
    const content = answer(request).map((t, i) => ({
      type: "tool_use",
      id: `call-${n}-${i}`,
      ...t,
    }));
    if (content.length === 0)
      throw new Error("the researcher was asked once more than its script says");
    return {
      ...{ id: `msg-${n}`, type: "message", role: "assistant", model: request.model, content },
      ...{ stop_reason: "tool_use", stop_sequence: null, usage: w.fake.usage },
    } as never;
  };
  return orders;
}

/** A small picture that is a real PNG, and the reader that gives it where the site is open. */
const DOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGklEQVR42mNk+M9QzwAEjDAGNzYwigYDowYAAKgwAxGpWTAhAAAAAElFTkSuQmCC",
  "base64",
);
export function givesIcon(w: World): void {
  w.reader.icon = async (address, doors): Promise<Icon | null> => {
    if (doorOf(new URL(address).hostname, doors) !== "open") return null;
    const kept = pictureOf(DOT);
    return kept && { ...kept, from: `${new URL(address).origin}/favicon.png` };
  };
}

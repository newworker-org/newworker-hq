// The page of a case, made from the case as it was written out (docs/contracts/customer-files.md, "The page of a case").
// Pure: a written case and the customer's file go in, one HTML file comes out. No script, and nothing is asked of anyone:
// the fonts stand inside it.
//
// The answer comes first, then the score, then the file. Everything else opens on a click. Every word about the team's
// own things (its case, its parts, its states) comes from the team's file; the words here are the ones around them.
// What was read on a page or said by a person is data: it is escaped, and an address becomes a link only when it is http(s).

import { z } from "zod";
import type { Names } from "../data/customer/look.js";
import { sheetIn } from "../pages/sheets.js";
import { afterAnswer } from "./after-answer.js";
import { isPerson, lostGround, placesOf } from "./current.js";
import { flowOf } from "./flow.js";
import { type Signal, type StopRule, teamFile, type VersionFile } from "./forms.js";
import { Html, html, type Part, raw, write } from "./html.js";
import { eachOnce } from "./listed.js";
import { looksOf, sitesIn } from "./looks.js";
import { CSS, FORMS } from "./page-look.js";
import { withPhones } from "./phone.js";
import { isReading, READING, whyNot } from "./reading.js";
import { speakOfOneEvent } from "./same-event.js";
import { type HeldBack, onlyWarns, openQuestions } from "./score.js";
import type { ShutSite, ShutWhy } from "./shut-sites.js";
import { isHome } from "./site.js";

// ---------- the written case, as far as the page reads it ----------
const text = z.string();
const maybe = z.string().nullable();
const who = { who: text, at: text };
export const writtenCase = z.object({
  format: z.literal("case/1"),
  customer: text,
  versions: z
    .array(
      z.object({
        id: text,
        n: z.number(),
        at: text,
        folder: text,
        file: z.custom<VersionFile>(
          (f) => teamFile.safeParse((f as VersionFile | null)?.team).success,
          "no team's file of a form this page knows",
        ),
      }),
    )
    .min(1),
  case: z.object({
    ...who,
    id: text,
    no: z.number(),
    name: text,
    address: maybe,
    fields: z.record(text, text),
    mode: text,
  }),
  claims: z.array(
    z.object({
      ...who,
      id: text,
      question: text,
      mark: z.enum(["sourced", "guess", "unknown"]),
      text: maybe,
      value: maybe,
      absent: z.boolean(),
      event: maybe,
      happened_on: maybe,
      source_address: maybe,
      source_title: maybe,
      source_date: maybe,
      read_at: maybe,
      quote: maybe,
      basis: maybe,
      looked_at: z.array(z.object({ address: text, opened: text })).nullable(),
      searched: z.array(text).nullable().default(null),
      about_person: maybe.default(null),
      profile_lines: z.array(text).nullable().default(null),
      version_id: maybe.default(null),
      test: z.boolean(),
      erased_at: maybe.default(null),
    }),
  ),
  ties: z.array(z.object({ from_claim: text, to_claim: text, kind: text })),
  checks: z.array(z.object({ ...who, claim_id: text, verdict: text, saw: maybe })),
  scores: z.array(
    z.object({
      ...who,
      id: text,
      n: z.number(),
      version_id: text,
      stage: z.enum(["card", "file"]).default("file"),
      proven: z.number(),
      possible: z.number(),
      line: z.number(),
      outcome: z.enum(["passed", "one_answer", "under_line", "stopped"]),
      asks: maybe,
      test: z.boolean(),
    }),
  ),
  answers: z.array(
    z.object({
      score_id: text,
      kind: z.enum(["signal", "rule"]),
      key: text,
      part: maybe,
      said: text,
      answer: text,
      held_back: maybe,
      proven: z.number(),
      possible: z.number(),
      why: maybe,
    }),
  ),
  answer_claims: z.array(z.object({ score_id: text, kind: text, key: text, claim_id: text })),
  states: z
    .array(
      z.object({
        ...who,
        state: text,
        kind: text,
        next_step: maybe,
        next_on: maybe,
        owner: maybe,
        result: maybe,
        stop_rule: maybe,
        claim_id: maybe,
        reason: maybe,
        version_id: text,
        until: maybe,
      }),
    )
    .min(1),
  log: z
    .array(
      z.object({
        ...{ ...who, act: text, result: maybe, ms: z.number().nullable(), cost_usd: z.any() },
        ended_at: maybe.default(null),
      }),
    )
    .min(1),
});
export type WrittenCase = z.infer<typeof writtenCase>;
type Team = VersionFile["team"];
type Claim = WrittenCase["claims"][number];
type Answer = WrittenCase["answers"][number];

/** Why a program of ours stayed out of a site, in words that follow "Kendi sitesine girmedik". */
const STAYED_OUT: Record<ShutWhy, string> = {
  programs: "şartları programla okumayı yasaklıyor",
  copying: "şartları izinsiz alıntıyı yasaklıyor",
  private: "şartları yalnız kişisel kullanıma izin veriyor",
  ask: "şartları önce izin istiyor",
  closed: "programların girmesini istemiyor",
  robots: "programların girmesini istemiyor",
  house: "bu siteye hiçbir dosyada girmiyoruz",
  not_seen: "şartlarının tamamını göremedik",
  not_proven: "şartlarında bir engel var gibi görünüyor, emin olamadık",
  terms: "şartlarını okuyamadık",
  robots_unread: "programlara izin verip vermediğini okuyamadık",
  pause: "iki sayfa arasında çok uzun bekletiyor",
};

// ---------- pieces ----------
const hostOf = (address: string) => URL.parse(address)?.host.replace(/^www\./, "") ?? address;
/** An address as a link, or as plain words when it is no web address. One page of a file says which. */
export function link(address: string, title?: string | null): Html {
  const url = URL.parse(address);
  if (url === null || !/^https?:$/.test(url.protocol)) return html`${title ?? address}`;
  const words = title ?? hostOf(address) + url.pathname.replace(/\/$/, "");
  const sheet = sheetIn(address);
  return html`<a href="${url.href}" target="_blank" rel="noopener noreferrer">${words}</a>${sheet !== null && `, sayfa ${sheet}`}`;
}

/** A sentence that ends in links for a person to open, for one of them or for several. */
const toOpen = (these: readonly { address: string }[], one: string, several: string) =>
  these.length > 0 &&
  html`<p>${these.length === 1 ? one : several}: ${these.map((f, i) => [i > 0 && ", ", link(f.address)])}.</p>`;

const fold = (summary: Part, inside: Part, name = "") =>
  html`<details class="${name}"><summary><span>${summary}</span></summary><div class="in">${inside}</div></details>`;
/** A mark after a sentence. The brackets are for whoever hears or copies the page: there it would read like a typo. */
const tag = (words: string, name = "") =>
  html`<span class="tag ${name}"><span class="heard">(</span>${words}<span class="heard">)</span></span>`;

/** Marks behind a sentence. The first stays on the line of its last word, the others may go to the next. */
const marked = (...tags: (Html | false | "")[]): Part =>
  tags.filter((t) => t).map((t, i) => [i === 0 ? "\u00a0" : " ", t]);

// ---------- words ----------
const VERDICT = {
  passed: "Sınıra ulaştı",
  one_answer: "Tek cevap eksik",
  under_line: "Sınırın altında",
  too_little_known: "Karar verecek kadar bilmiyoruz",
  stopped: "Durduruldu",
};
const ANSWER: Record<string, string> = {
  full: "tam",
  half: "yarım",
  none: "yok",
  yes: "evet",
  no: "hayır",
  unknown: "bilinmiyor",
};
const HELD_BACK: Record<HeldBack, string> = {
  failed_check: "dayandığı bilgi denetimi geçmedi",
  no_claim: "onu kanıtlayan bir bilgi yok",
  guess: "yalnız tahmine dayanıyor",
  cannot_open: "denetçi sayfayı açamadı",
  too_old: "dayandığı bilgi artık eski",
  weak_grade: "dayanağı tek başına zayıf",
  replaced: "dayandığı bilginin yerini yenisi aldı",
  not_yet: "olayın günü henüz gelmedi",
  fell_with: "bağlı olduğu sorunun cevabı hayır",
};
/** What the checker writes to us and not to the reader: it stands first in its sentence (the checker's instructions). */
const FOR_US = /^(?:(?:Kişi etiketi eksik|Kişi hakkında fazla bilgi)\.\s*)+/;
const CHECKED: Record<string, string> = {
  holds: "Doğruladı",
  does_not_hold: "Doğrulayamadı",
  cannot_open: "Sayfayı açamadı",
};
const OPENED: Record<string, string> = {
  content: "okundu",
  part: "bir bölümü görüldü",
  refused: "açılmadı",
  empty: "yazısını göremedik",
};
/** How a claim stands to another: read from the one that names it, and from the one that is named. */
const TIE: Record<string, [from: string, to: string]> = {
  conflicts: ["Kaynaklar çelişiyor", "Kaynaklar çelişiyor"],
  confirms: ["İkinci kaynak", "İkinci kaynak"],
  corrects: ["Yerine geçtiği eski bilgi", "Yerine gelen yeni bilgi"],
  rests_on: ["Dayandığı bilgiler", "Bunu kullanan satır"],
};

/** What a number ends in when it is read aloud: "2027’ye kadar", "70’in altı". By its last digit, or by its tens. */
const ENDS: Record<number, [to: string, of: string]> = {
  ...{
    1: ["e", "i"],
    2: ["ye", "si"],
    3: ["e", "ü"],
    4: ["e", "ü"],
    5: ["e", "i"],
    6: ["ya", "sı"],
  },
  ...{
    7: ["ye", "si"],
    8: ["e", "i"],
    9: ["a", "u"],
    10: ["a", "u"],
    20: ["ye", "si"],
    30: ["a", "u"],
  },
  ...{
    40: ["a", "ı"],
    50: ["ye", "si"],
    60: ["a", "ı"],
    70: ["e", "i"],
    80: ["e", "i"],
    90: ["a", "ı"],
  },
};
const endsIn = (n: number) => (n === 0 ? ["a", "ı"] : (ENDS[n % 10 || n % 100] ?? ["e", "ü"]));
const until = (d: string) => `${day(d)}’${endsIn(Number(d.slice(0, 4)))[0]} kadar`;
/** "70’e", "62’ye". */
const toThe = (n: number) => `${n}’${endsIn(n)[0]}`;
/** "70’in", "62’nin": what "2’si" ends in, with an n where that has an s, and one after it. */
const ofThe = (n: number) => `${n}’${endsIn(n)[1]?.replace("s", "n")}n`;
const YEAR_MS = 365 * 86_400_000;
/** A count inside a sentence: "bir bilgi", "3 bilgi". */
const few = (n: number) => (n === 1 ? "bir" : String(n));
/** For a heading. A team that asks for more than ten answers gets the number. */
const inWords = (n: number) =>
  ["bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"][n - 1] ?? String(n);

export const day = (d: string) => d.split("-").toReversed().join(".");

const signalsOf = (t: Team) => t.score.flatMap((p) => p.signals);

// ---------- the page ----------
export type Look = {
  /** The --nw-* tokens of the HQ (apps/hq/src/index.css), as CSS. */
  tokens: string;
  fonts: string;
  /** Shown by HQ itself, at the case's own address. Left out: a file somebody keeps, which says so. */
  live?: boolean;
  /** The sites on our list. Left out: only those of the team's file are known. */
  sites?: readonly string[];
  /** The team's runs on this case, and the form that starts one. Before the first score they stand at the top. */
  runs?: (c: { id: string; team: Team; isClosed: boolean }) => Html | null;
};

export function casePage(w: WrittenCase, customer: Names, look: Look): string {
  const now = w.states.findLast((s) => s.until === null) ?? w.states.at(-1);
  const score = w.scores.at(-1);
  const versionOf = (id: string | undefined) => w.versions.find((v) => v.id === id);
  // The one loaded last. A version's number is only its place in the database it stands in.
  const newest = w.versions.reduce((a, b) => (Date.parse(b.at) >= Date.parse(a.at) ? b : a));
  const earlier = w.versions
    .filter((v) => v !== newest)
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  // The score speaks with the file it was made with. Everything else uses the newest.
  const scored = (versionOf(score?.version_id) ?? newest).file;
  const { team } = newest.file;
  /** From the newest version that has this key: what a later one dropped or renamed still stands in the case. */
  const inAny = <T extends { key: string }>(of: (t: Team) => readonly T[], key: string | null) =>
    [newest, ...earlier].flatMap((v) => of(v.file.team)).find((x) => x.key === key);
  /** Its name, or else plain words. A key is ours, and never stands on the page. */
  const nameIn = (
    of: (t: Team) => readonly { key: string; name: string }[],
    key: string | null,
    or: string,
  ) => inAny(of, key)?.name ?? or;

  // ---- time and people ----
  const clock = new Intl.DateTimeFormat("tr", {
    timeZone: customer.time_zone,
    ...{ day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" },
  });
  const time = (at: string) => clock.format(new Date(at));
  const dayOf = (at: string) => time(at).slice(0, 10);
  const person = (by: string) => {
    const [side, id = ""] = by.split(":", 2);
    if (side === "agent") return nameIn((t) => t.agents, id, "newworker");
    if (side === "rule") return "Sistem";
    const there = side === "ours" ? customer.ours : customer.people;
    return there.find((p) => p.id === id)?.name ?? (side === "ours" ? "newworker" : customer.name);
  };
  /** In the history an agent says that it is a program: "Denetçi" alone reads like somebody with that job. */
  const worker = (by: string) => `${person(by)}${by.startsWith("agent:") ? " (yazılım)" : ""}`;
  /** Somebody of ours stands with our name: the reader is the customer, and may never have met them. */
  const ownerOf = (by: string) =>
    [...new Set([person(by), ...(by.startsWith("ours:") ? ["newworker"] : [])])].join(", ");
  const isPersons = (c: { who: string }) => isPerson(c.who);
  /** An agent's guess about whom to call is advice. One about who somebody is stays a guess. */
  const isAdvice = (c: Claim) =>
    c.mark === "guess" &&
    team.front?.contact?.questions.includes(c.question) === true &&
    team.questions.find((q) => q.key === c.question)?.about !== "person";

  // ---- claims ----
  const claims = new Map(w.claims.map((c) => [c.id, c]));
  const checkOf = (c: Claim) => w.checks.findLast((k) => k.claim_id === c.id);
  const fell = (c: Claim) => checkOf(c)?.verdict === "does_not_hold";
  /** The claims it rests on. One that is gone from the case is null. */
  const under = (c: Claim) =>
    w.ties
      .filter((t) => t.from_claim === c.id && t.kind === "rests_on")
      .map((t) => claims.get(t.to_claim) ?? null);
  /** A guess was held against the claims under it: when anything below them goes, its "holds" is gone too. */
  const lostCheck = (c: Claim) =>
    c.mark === "guess" && checkOf(c)?.verdict === "holds" && lostSince.has(c.id);
  /** Somebody else should look at it, and nobody has. A person's word and what nobody found need no second look. */
  const unchecked = (c: Claim) =>
    c.mark !== "unknown" && !isPersons(c) && c.erased_at === null && (!checkOf(c) || lostCheck(c));
  const questions = new Map(team.questions.map((q) => [q.key, q]));
  const looked = w.claims.map((c) => ({
    ...{ ...c, verdict: checkOf(c)?.verdict ?? null, erased: c.erased_at !== null },
  }));
  const places = placesOf(
    looked,
    w.ties,
    w.log.filter((l) => l.act === "handed_in").map((l) => l.at),
  );
  /** The claims no later one took the place of, or may take it of. */
  const current = new Set(w.claims.filter((c) => places.get(c.id) === "stands").map((c) => c.id));
  const lost = lostGround(looked, w.ties, places);
  /** The same without what nobody has checked yet: that takes no check back, only what changed after it does. */
  const lostSince = lostGround(
    looked.map((c) => ({ ...c, verdict: c.verdict ?? "holds" })),
    w.ties,
    places,
  );

  /** A home page's code says when the site was set up. That is no day of the words on it. */
  const pageDay = (c: Claim) => (isHome(URL.parse(c.source_address ?? "")) ? null : c.source_date);
  /** Who sits where changes. What an old page says about it reads like today's, so its year stands beside it. */
  const oldYear = (c: Claim) => {
    const read = Date.parse(c.read_at ?? c.at);
    const from = pageDay(c);
    const isOld = from !== null && Date.parse(from) < read - YEAR_MS;
    return questions.get(c.question)?.about === "person" && isOld && from.slice(0, 4);
  };
  const marksOf = (c: Claim): Part =>
    marked(
      oldYear(c) && tag(`${oldYear(c)} tarihli sayfa`, "warn"),
      c.mark === "guess" &&
        tag(isReading(c.question) ? "yorumumuz" : isAdvice(c) ? "önerimiz" : "tahmin"),
      c.mark === "unknown" && tag("bilinmiyor"),
      unchecked(c) && tag("denetlenmedi", "warn"),
      fell(c) && tag("denetimi geçmedi", "warn"),
      checkOf(c)?.verdict === "cannot_open" && tag("denetçi açamadı", "warn"),
      c.test && tag("deneme cevabı", "warn"),
      w.ties.some((t) => t.kind === "conflicts" && [t.from_claim, t.to_claim].includes(c.id)) &&
        tag("kaynaklar çelişiyor", "warn"),
    );
  const row = (label: string, inside: Part) => html`<dt>${label}</dt><dd>${inside}</dd>`;
  const pages = (c: Claim) =>
    c.looked_at?.map((l) => html`<p>${link(l.address)}, ${OPENED[l.opened] ?? l.opened}</p>`);
  const numberOf = new Map(w.claims.map((c, i) => [c.id, i]));
  const gone = html`<p class="gone">Bu bilgi silindi.</p>`;
  const says = (c: Claim, words: Part = c.text): Part => [
    c.happened_on !== null && html`<time>${day(c.happened_on)}</time> `,
    words,
  ];
  // A claim is printed once, where it is named first. Everywhere after that, and under another claim, a link leads there,
  // and from there a link leads back. Which place comes first is only known when the page stands, so both are filled in at
  // the end (placed).
  const claim = (c: Claim): Html => raw(`<claim ${numberOf.get(c.id)}>`);
  const mention = (c: Claim): Html => raw(`<mention ${numberOf.get(c.id)}>`);
  const placed = (page: string): string => {
    const there = new Set<Claim>();
    const each = (tag: string, text: string, put: (c: Claim) => Html) =>
      text.replace(new RegExp(`<${tag} (\\d+)>`, "g"), (_, i) => {
        const c = w.claims[Number(i)];
        return c ? put(c).text : "";
      });
    // A second source stands inside the claim it confirms, so what was put in is looked through again.
    const print = (text: string): string =>
      each("claim", text, (c) => {
        if (there.has(c)) return mention(c);
        if (c.erased_at === null) there.add(c);
        return raw(print(card(c).text));
      });
    let links = 0;
    const from = new Map<Claim, number[]>();
    const linked = each("mention", print(page), (c) => {
      if (c.erased_at !== null) return gone;
      if (!there.has(c)) return html`<p class="see"><span>${says(c)}${marksOf(c)}</span></p>`;
      links += 1;
      from.set(c, [...(from.get(c) ?? []), links]);
      return html`<p class="see"><span><a id="m${links}" href="#b${numberOf.get(c.id)}-${links}">${says(c)}</a>${marksOf(c)}</span></p>`;
    });
    // One for each link that leads there. Only the one somebody came by is seen.
    return each(
      "backs",
      linked,
      (c) =>
        html`${(from.get(c) ?? []).map((n) => html`<a class="back" id="b${numberOf.get(c.id)}-${n}" href="#m${n}">Geldiğiniz satıra dönün</a>`)}`,
    );
  };
  /** What rests on this claim, or confirms it, and doesn't count any more is found in its own place, not here. */
  const counts = (c: Claim | undefined) => c !== undefined && current.has(c.id) && !fell(c);
  const goodTies = w.ties.flatMap((t) => {
    const [from, to] = [claims.get(t.from_claim), claims.get(t.to_claim)];
    const isGood = (c: Claim) => counts(c) && c.erased_at === null;
    return from && to && isGood(from) && isGood(to) ? { kind: t.kind, from, to } : [];
  });
  /** A second source says the same again. It stands under the claim it confirms, and in no list beside it. */
  const second = new Map<Claim, Claim>();
  const isUnderIt = (c: Claim, other: Claim | undefined): boolean =>
    other !== undefined && (other === c || isUnderIt(c, second.get(other)));
  for (const { kind, from, to } of goodTies)
    if (kind === "confirms" && !second.has(from) && !isUnderIt(from, to)) second.set(from, to);
  /** The claims that say something else than this one. */
  const against = (c: Claim) =>
    goodTies
      .filter((t) => t.kind === "conflicts" && (t.from === c || t.to === c))
      .map((t) => (t.from === c ? t.to : t.from));
  /** A claim on one click. */
  function card(c: Claim): Html {
    if (c.erased_at !== null) return gone;
    const check = checkOf(c);
    const tied = new Map<string, Html[]>();
    for (const t of w.ties) {
      const names = t.from_claim === c.id;
      if (!names && t.to_claim !== c.id) continue;
      const other = claims.get(names ? t.to_claim : t.from_claim);
      // What the writer makes of a claim stands on the page itself, not under the claim.
      if (!names && isReading(other?.question ?? "")) continue;
      if (!names && ["rests_on", "confirms"].includes(t.kind) && !counts(other)) continue;
      if (t.kind === "confirms" && names && other !== undefined && second.get(c) === other)
        continue;
      const word = TIE[t.kind]?.[names ? 0 : 1] ?? "";
      const isSecond = other !== undefined && t.kind === "confirms" && second.get(other) === c;
      const it = isSecond ? claim(other) : other ? mention(other) : gone;
      tied.set(word, [...(tied.get(word) ?? []), it]);
    }
    const { lines } = (versionOf(c.version_id ?? undefined) ?? newest).file.profile;
    const known = lines.filter((l) => c.profile_lines?.includes(l.key));
    // That a guess holds is why it stands here. Only one that doesn't needs a word about it.
    const isCarried = c.mark === "guess" && check?.verdict === "holds";
    const it = isReading(c.question) || isAdvice(c) ? "bu öneriyi" : "bu tahmini";
    return fold(
      [says(c, withPhones(c.text ?? "")), marksOf(c)],
      html`${raw(`<backs ${numberOf.get(c.id)}>`)}<dl id="b${numberOf.get(c.id)}">${[
        c.source_address !== null &&
          row("Kaynak", [
            link(c.source_address, c.source_title),
            html`<p>${pageDay(c) ? `Sayfanın tarihi ${day(pageDay(c) ?? "")}` : "Sayfada tarih yok"}${c.read_at && `, okunduğu gün ${dayOf(c.read_at)}`}</p>`,
          ]),
        c.quote !== null && row("Alıntı", html`<q>${c.quote}</q>`),
        c.happened_on !== null &&
          row("Olay", `${nameIn((t) => t.events, c.event, "Bir olay")}, ${day(c.happened_on)}`),
        c.basis !== null &&
          row(isReading(c.question) ? "Neden böyle düşünüyoruz" : "Neye dayanıyor", c.basis),
        c.searched !== null &&
          row(
            "Aranan sözler",
            c.searched.map((s) => html`<p>${s}</p>`),
          ),
        pages(c) !== undefined && row("Bakılan yerler", pages(c)),
        isPersons(c) && row("Kim söyledi", `${person(c.who)}, ${dayOf(c.at)}`),
        check &&
          !isCarried &&
          row(person(check.who), [
            c.mark === "guess" && check.verdict === "does_not_hold"
              ? `Altındaki bilgiler ${it} desteklemiyor. `
              : `${CHECKED[check.verdict]}. `,
            check.saw?.replace(FOR_US, ""),
          ]),
        unchecked(c) &&
          row(
            "Denetim",
            lostCheck(c)
              ? "Denetçi uygun bulmuştu, ama dayandığı bir bilgi bugün doğrulanmış değil. Yeniden denetlenmedi."
              : c.mark === "guess"
                ? "Bunu henüz kimse denetlemedi."
                : "Bu sayfayı henüz kimse ikinci kez açmadı.",
          ),
        [...tied].map(
          ([word, those]) => html`<dt>${word}</dt>${those.map((one) => html`<dd>${one}</dd>`)}`,
        ),
        known.map((l) => row("Sizin hakkınızda", [`${l.says} `, link(l.from)])),
      ]}</dl>`,
      "claim",
    );
  }

  // ---- what the writer says ----
  const saysOn = (about: string) => w.claims.filter((c) => c.question === READING + about);
  /** The newest line about this, while the checker says that it holds and every claim it rests on still stands. */
  const lineOn = (about: string) => {
    const newest = saysOn(about).at(-1);
    if (!newest || newest.erased_at !== null || checkOf(newest)?.verdict !== "holds") return null;
    const stands = under(newest).every((c) => {
      if (!c) return false;
      const verdict = checkOf(c)?.verdict ?? null;
      const on = { current: current.has(c.id), grounded: !lost.has(c.id) };
      return !whyNot({ ...c, ...on, verdict, erased: c.erased_at !== null });
    });
    return stands ? newest : null;
  };

  // ---- the score ----
  const closed = now?.kind === "closed";
  /** By a rule, whoever said it: then its points decided nothing, and nobody looked at the rest. */
  const isStopped = score?.outcome === "stopped" || (closed && now.stop_rule !== null);
  /** The case still goes somewhere: then the writer's opening and whom to call belong on its page. */
  const goesOn = !closed && !isStopped;
  /** Its answer is not to call, for now. What a call needs waits in one row then. */
  const isUnder = goesOn && score?.outcome === "under_line";
  /** The open points could still carry it over the line: that is no "no", we just know too little. */
  const isOpen = isUnder && score.possible >= score.line;
  /** A closed case, or one that is set aside, asks nobody anything. */
  const isAside = now?.kind === "resting";
  const mayAsk = !closed && !isAside;
  const askedNow = mayAsk && score?.outcome === "one_answer" ? score.asks : null;
  const answers = w.answers.filter((a) => a.score_id === score?.id);
  const behind = (a: Answer) =>
    w.answer_claims
      .filter((x) => x.score_id === a.score_id && x.kind === a.kind && x.key === a.key)
      .flatMap((x) => claims.get(x.claim_id) ?? []);
  const signals = signalsOf(scored.team);
  /** The other question whose no takes this answer along, as the team's file has it. */
  const tiedTo = (a: Answer) => {
    const own = a.kind === "signal" && signals.find((s) => s.key === a.key)?.falls_with;
    return own ? signals.find((s) => s.key === own) : undefined;
  };
  const heldWords = (a: Answer) => {
    if (a.held_back === null) return false;
    const other = a.held_back === "fell_with" && tiedTo(a);
    const why = other
      ? `“${other.ask}” sorusunun cevabı hayır`
      : HELD_BACK[a.held_back as HeldBack];
    return `Cevap “${ANSWER[a.said]}” idi ama sayılmadı: ${why}.`;
  };
  const heldBack = (a: Answer) => a.held_back !== null && html`<p class="warn">${heldWords(a)}</p>`;
  /** Why an answer is unknown. The reason of one that does not count speaks for a thing we don't know, so it waits inside. */
  const whyOpen = (a: Answer) => heldWords(a) || a.why || "";
  const unknown = html`<i>bilinmiyor</i>`;
  const eventsOf = (a: Answer) =>
    behind(a).map((c) => ({ id: c.id, event: c.event, on: c.happened_on }));
  const correctedBy = (id: string) =>
    w.ties.filter((t) => t.kind === "corrects" && t.from_claim === id).map((t) => t.to_claim);
  /** The question that can still take this answer's points along: nobody said the last word to it, and both speak of one event. */
  const hangsOn = (a: Answer) => {
    const other = tiedTo(a);
    const its = other && answers.find((x) => x.kind === "signal" && x.key === other.key);
    const isOpen = its !== undefined && its.possible > its.proven;
    return isOpen && speakOfOneEvent(eventsOf(a), eventsOf(its), correctedBy) ? other : undefined;
  };
  /** An agent's half where a person has the last word: these points can still go up, and still fall. */
  const isHalf = (a: Answer) => a.answer === "half" && a.possible > a.proven;
  const canFall = (a: Answer) => (isHalf(a) || hangsOn(a) ? a.proven : 0);
  const falls = answers.reduce((n, a) => n + canFall(a), 0);
  /** What the customer can still be asked, the question of today first. */
  const toAsk = mayAsk ? openQuestions(signals, answers, w.claims) : [];
  const asks = signals.find((s) => s.key === askedNow);
  /** What the answers to all of them could make of the points, at most. */
  const reach = (score?.proven ?? 0) + toAsk.reduce((n, q) => n + q.brings, 0);
  const mayPass = score && score.proven < score.line && reach >= score.line;
  /**
   * The questions about points that stand in the box at the top. Where a rule waits for an answer they stand beside it, if
   * they would be asked next: so somebody who is asked once can say it all.
   */
  const inBox = asks
    ? toAsk.toSorted((a, b) => Number(b.signal === asks) - Number(a.signal === asks))
    : askedNow !== null && mayPass
      ? toAsk
      : [];

  function signalOf(signal: Signal): Html {
    const a = answers.find((x) => x.kind === "signal" && x.key === signal.key);
    if (!a) return html``;
    const { full, half, none } = signal;
    const meant = { full, half, none }[a.answer]?.when;
    // The question, its points, and the answer in the words of whoever gave it. What the team's file calls full, half or
    // none waits inside.
    const answer = a.answer === "unknown" ? a.why : (a.why ?? meant);
    const theirs = toAsk.some((q) => q.signal === signal);
    const mayGo = `${a.possible} olur ya da 0’a düşer.`;
    // The box above has the question in the customer's words already.
    const isAbove = inBox.some((q) => q.signal === signal);
    const last = isAbove
      ? "Cevabınıza bağlı"
      : `Son söz sizde: “${signal.customer_question}” Cevabınıza göre`;
    const by = a.proven > 0 ? hangsOn(a) : undefined;
    const asked = toAsk.some((q) => q.signal === by);
    const hanging =
      by &&
      html`<p>${asked ? "Cevabınıza bağlı" : "Kesin değil"}: “${by.ask}” ${asked ? "sorusuna hayır derseniz" : "sorusunun cevabı hayırsa"} bu ${a.proven} puan da düşer.</p>`;
    const scale = [full, half, none].flatMap((m) => m ?? []);
    return html`<li><p class="ask"><span>${signal.ask}</span><b>${a.answer === "unknown" ? unknown : a.proven} / ${full.points}</b></p>
${heldBack(a)}${answer && html`<p class="said">${answer}</p>`}${isHalf(a) && html`<p>${theirs ? last : "Kesin değil"}${theirs && !isAbove ? "" : ":"} bu ${a.proven} puan ${mayGo}</p>`}${hanging}${behind(a).map((c) => claim(c))}${fold(
  "Puan nasıl verildi",
  scale.map((m) => html`<p>${m.points ?? 0} puan: ${m.when}</p>`),
  "rest",
)}</li>`;
  }
  /** The width of a bar, and in it what is proven, what can still fall and what is unknown. */
  const bar = (
    of: number,
    points: Record<"proven" | "possible" | "falls", number>,
    line?: Html,
  ) => {
    const size = (n: number) => `inline-size:${(n / of) * 100}%`;
    const { proven, possible, falls } = points;
    return html`<span class="bar">${possible > 0 && html`<span class="open" style="${size(possible)}"></span>`}${falls > 0 && html`<span class="half" style="${size(proven)}"></span>`}<span class="full" style="${size(proven - falls)}"></span>${line}</span>`;
  };
  const parts = scored.team.score.map((part) => {
    const mine = answers.filter((a) => a.kind === "signal" && a.part === part.key);
    const proven = mine.reduce((n, a) => n + a.proven, 0);
    const possible = mine.reduce((n, a) => n + a.possible, 0);
    const without = mine.filter((a) => a.answer === "unknown");
    const missing = without.length;
    const hangs = without.reduce((n, a) => n + a.possible, 0);
    // What a half answer could still bring, so the open points of all parts add up to those the answer speaks of.
    const halves = mine.filter((a) => a.answer === "half" && a.possible > a.proven);
    const more = halves.reduce((n, a) => n + a.possible - a.proven, 0);
    const byThem = halves.every((a) => toAsk.some((q) => q.signal.key === a.key));
    const falls = mine.reduce((n, a) => n + canFall(a), 0);
    return fold(
      html`<span><span class="name">${part.name}</span>${missing > 0 && missing < mine.length && [" ", tag(`${few(missing)} sorunun cevabı yok, ${hangs} puan`)]}${more > 0 && [" ", tag(byThem ? `cevabınızla ${more} puan daha` : `kesin olmayan ${more} puan daha`)]}</span>${bar(part.points, { proven, possible, falls })}<b>${missing === mine.length ? unknown : proven} / ${part.points}</b>`,
      html`<ul>${part.signals.map(signalOf)}</ul>`,
      "part",
    );
  });

  const rules = answers.filter((a) => a.kind === "rule");
  const ruleOf = (key: string | null) => scored.team.stop_rules.find((r) => r.key === key);
  /** What code saw on the customer's list, for a rule it answered itself. */
  const fromList = (key: string | null) =>
    ruleOf(key)?.list && rules.find((a) => a.key === key && behind(a).length === 0)?.why;
  /** What waits behind an unanswered rule: its words, and the agent's reason when its answer does not count. */
  const ruleInside = (a: Answer) => [
    html`<p>${ruleOf(a.key)?.stops_when}.</p>`,
    a.held_back !== null && a.why && html`<p>Gerekçesi: ${a.why}</p>`,
    behind(a).map((c) => claim(c)),
  ];
  const ruleLine = (a: Answer) =>
    html`<li><p class="ask"><span>${ruleOf(a.key)?.name}</span><b>${ANSWER[a.answer]}</b></p><p>${ruleOf(a.key)?.stops_when}.</p>${heldBack(a)}${a.why && html`<p>${a.why}</p>`}${behind(a).map((c) => claim(c))}</li>`;
  // One that only warns holds nobody back. What the checker saw of it stands above everything else, and what nobody has
  // checked yet is no fact there: it is said below, with its mark.
  const isWarning = (a: Answer) => onlyWarns(ruleOf(a.key), w.case.mode);
  const stands = (c: Claim) =>
    current.has(c.id) &&
    c.erased_at === null &&
    (isPersons(c) || (checkOf(c)?.verdict === "holds" && !lostCheck(c)));
  const warned = isStopped
    ? []
    : rules
        .filter((a) => isWarning(a) && a.answer === "yes")
        .map((a) => ({ rule: ruleOf(a.key), facts: behind(a).filter(stands), a }));
  const warnings = warned.filter((x) => x.facts.length > 0);
  const unseen = warned.filter((x) => x.facts.length === 0).map((x) => x.a);
  const isSaid = (a: Answer) => warned.some((x) => x.a === a);
  // The one the customer is asked about stands in the question itself, and those the team wants to see first above the rest.
  const first = goesOn
    ? (team.front?.rules?.rules ?? []).flatMap(
        (key) =>
          rules.find(
            (a) =>
              a.key === key &&
              key !== askedNow &&
              !isSaid(a) &&
              !(a.answer === "unknown" && ruleOf(key)?.look_up !== undefined),
          ) ?? [],
      )
    : [];
  const unknownRules = rules.filter((a) => a.answer === "unknown" && a.key !== askedNow);
  // What only a person may look up is unknown on every case. So it is a step with its address, and no warning.
  const lookUp = unknownRules.filter(
    (a) => (mayAsk || isUnder) && ruleOf(a.key)?.look_up !== undefined,
  );
  // Whether a warning is due, nobody can say for sure of nearly any case. Without an address to look at it stays quiet.
  const quiet = unknownRules.filter(
    (a) => isWarning(a) && !lookUp.includes(a) && !first.includes(a),
  );
  const open = [
    ...unknownRules.filter((a) => !first.includes(a) && !lookUp.includes(a) && !quiet.includes(a)),
    ...unseen,
  ];
  // Those nobody could answer stand above the score. The others wait here, with the ones that are switched off.
  const answered = [
    ...rules.filter((a) => a.answer !== "unknown" && !first.includes(a) && !isSaid(a)),
    ...quiet,
  ];
  const off = scored.team.stop_rules.filter((r) => !r.active);
  const holding = rules.filter(
    (a) => a.answer === "yes" && a.key !== askedNow && !isWarning(a),
  ).length;
  const isAskedNow = ruleOf(askedNow) !== undefined;
  const notLooked = (r: StopRule) =>
    r.needs === undefined
      ? `“${r.name}” kuralına bakmıyoruz.`
      : `“${r.name}” kuralı sizden bir sayı bekliyor. Söylerseniz ona da bakarız.`;
  const others = [
    // What the points say of a call is another question, so this speaks of the rules only.
    answered.length > 0 &&
      (holding > 0
        ? `${isAskedNow ? "Yukarıdaki soru dışında aramanıza" : "Aramanıza"} engel ${few(holding)} kural var.`
        : isAskedNow
          ? "Kurallarınızda yukarıdaki soru dışında bir engel yok."
          : "Kurallarınıza takılan bir şey yok."),
    quiet.length > 0 && `${quiet.length === 1 ? "Bir" : quiet.length} kuralın cevabını bulamadık.`,
    warnings.length > 0 &&
      `Aramadan önce yukarıdaki ${warnings.length === 1 ? "uyarıyı" : "uyarıları"} okuyun.`,
    off.length === 1 ? off.map(notLooked) : off.length > 0 && `${off.length} kurala bakmadık.`,
  ]
    .flat()
    .filter(Boolean);
  const otherRules =
    others.length > 0 &&
    fold(
      others.join(" "),
      html`<ul>${answered.map(ruleLine)}${off.map(
        (r) =>
          html`<li><p class="ask"><span>${r.name}</span><b>bakılmıyor</b></p><p>${r.stops_when}.</p>${off.length > 1 && html`<p>${notLooked(r)}</p>`}</li>`,
      )}</ul>`,
      "rest",
    );

  // ---- why now ----
  const events = signals.filter((s) => s.events !== undefined);
  const happened = answers
    .filter((a) => a.proven > 0 && events.some((s) => s.key === a.key))
    .flatMap(behind)
    .filter((c) => c.event !== null && !fell(c) && current.has(c.id));
  const unanswered = answers.filter(
    (a) => a.answer === "unknown" && events.some((s) => s.key === a.key),
  );
  const nothingNew =
    unanswered.length > 0
      ? [
          html`<p>Bilinmiyor.</p>`,
          unanswered.map((a) => html`<p>${whyOpen(a) || "Bu soruya henüz cevap verilmedi."}</p>`),
        ]
      : html`<p>Süresi içinde, günü belli bir olay bulunamadı.</p>`;

  // ---- the file ----
  // Each part is one line: what the writer says it means, or else its first fact. The rest opens together, and in it what
  // wasn't found, what fell in its check and what an earlier look said. Where a part stands under the verdict, what is said
  // there already is left out.
  const inPart = (key: string, there: readonly Claim[] | null = null) => {
    const mine = w.claims.filter((c) => questions.get(c.question)?.part === key && !isPersons(c));
    const fresh = mine.filter((c) => current.has(c.id) && !there?.includes(c));
    const known = fresh.filter((c) => c.mark !== "unknown" && !fell(c) && !second.has(c));
    const some = (title: string, these: Claim[]) =>
      these.length > 0 &&
      fold(
        title,
        these.map((c) => claim(c)),
        "rest",
      );
    const missing = fresh.filter((c) => c.mark === "unknown");
    const line = lineOn(key);
    const unread = saysOn(key)
      .slice(-1)
      .filter((c) => !checkOf(c));
    const older = saysOn(key).filter((c) => c !== line && !unread.includes(c));
    // A fact the answer above holds already would be a link here, and a guess is no first line while a fact is there.
    const sourced = known.filter((c) => c.mark === "sourced");
    // Two sources that say different things stand together, so neither of them leads alone.
    const calm = sourced.filter((c) => against(c).length === 0);
    const lead =
      line ??
      (there !== null
        ? undefined
        : (calm.find((c) => !inAnswer.has(c)) ?? calm[0] ?? sourced[0] ?? known[0] ?? missing[0]));
    const paired = new Set<Claim>();
    /** The claim, or it and those that say something else, as one line. */
    const withOthers = (c: Claim) => {
      const others = against(c).filter((o) => known.includes(o) && o !== line && !paired.has(o));
      if (others.length === 0) return claim(c);
      const all = [c, ...others];
      for (const o of all) paired.add(o);
      return fold(
        ["Kaynaklar çelişiyor: ", all.map((o, i) => [i > 0 && " ", says(o)])],
        all.map((o) => claim(o)),
        "rest",
      );
    };
    const first = lead && withOthers(lead);
    const facts = known.filter((c) => c !== lead && !paired.has(c));
    const apart = facts.map((c) => (paired.has(c) ? undefined : withOthers(c)));
    const notFound = missing.filter((c) => c !== lead);
    const failed = fresh.filter((c) => c.mark !== "unknown" && fell(c));
    const old = mine.filter((c) => !fresh.includes(c) && !there?.includes(c));
    const nothing = `ulamadığımız ${few(notFound.length)} şey`;
    const title = [
      facts.length > 0 &&
        `${facts.length === 1 ? "Bir" : facts.length} bilgi${line || there !== null ? "" : " daha"}`,
      notFound.length > 0 && (facts.length > 0 ? `${few(notFound.length)} eksik` : `B${nothing}`),
    ].filter(Boolean);
    const all = [
      apart,
      facts.length > 0 ? some(`B${nothing}`, notFound) : notFound.map((c) => claim(c)),
      some(`Denetimi geçemeyen ${few(failed.length)} bilgi`, failed),
      some(`Yerine yenisi gelen ${few(old.length)} eski bilgi`, old),
      some("Denetlenmemiş yorumumuz", unread),
      older.length > 0 &&
        fold(
          `Önceki ${older.length === 1 ? "" : `${older.length} `}yorumumuz`,
          older.map((c) => claim(c)),
          "rest",
        ),
    ];
    const rest = [facts, notFound, failed, old, older, unread].some((these) => these.length > 0);
    return {
      isEmpty: mine.length === 0,
      lead: first,
      rest:
        rest &&
        fold(title.join(", ") || (unread.length > 0 ? "Diğerleri" : "Eski bilgiler"), all, "rest"),
    };
  };
  const partOf = (key: string, name: string) => {
    const { isEmpty, lead, rest } = inPart(key);
    return html`<section><h3>${name}</h3>${isEmpty && html`<p class="gone">Henüz bakılmadı.</p>`}${lead}${rest}</section>`;
  };
  /** What people said, by who said it. A question's key says nothing about that: the next version may name it anew. */
  const saidBy = (side: "theirs" | "ours") => w.claims.filter((c) => c.who.startsWith(`${side}:`));
  const told = w.claims.filter(isPersons);
  const notAsked = w.claims.filter(
    (c) => !isPersons(c) && !isReading(c.question) && !questions.has(c.question),
  );
  const asked = (key: string) =>
    inAny((t) => signalsOf(t).filter((x) => x.customer_question), key)?.customer_question ??
    nameIn((t) => t.stop_rules, key, "Bu soru artık sorulmuyor");
  const sayings = (title: string, these: Claim[]) =>
    these.length > 0 &&
    html`<section><h3>${title}</h3>${these.map((c) => html`<p class="asked">${asked(c.question)}</p>${claim(c)}`)}</section>`;
  /** What a later look replaced needs no check any more. A line of the writer says it in its own place. */
  const waiting = w.claims.filter(
    (c) => unchecked(c) && current.has(c.id) && !isReading(c.question),
  ).length;

  // ---- the history ----
  // What agents and people did, when they did it. What the system does by itself stands behind the work it follows.
  const minutes = (ms: number | null) =>
    ms === null ? "" : `, ${Math.max(1, Math.round(ms / 60_000))} dakika`;
  const NEVER = "9";
  const worked = w.log.filter((l) => l.act === "handed_in");
  const works = worked.map((l, i) => {
    const next = worked[i + 1]?.at ?? NEVER;
    const within = (x: { at: string; who: string }) =>
      x.at >= l.at && x.at < next && x.who === l.who;
    const checked = w.checks.filter(within);
    const bad = checked.filter((k) => k.verdict !== "holds").length;
    const isOnLines =
      checked.length > 0 && checked.every((k) => isReading(claims.get(k.claim_id)?.question ?? ""));
    const wrote = w.claims.filter(within);
    const missed = wrote.filter((c) => c.mark === "unknown").length;
    const what = l.result?.startsWith("checks")
      ? `${checked.length} ${isOnLines ? "yorum" : "bilgi"} denetledi${bad > 0 ? `, ${bad} tanesini doğrulayamadı` : ""}`
      : `${wrote.length - missed} ${l.result?.startsWith("reading") ? "yorum" : "bilgi"} yazdı${missed > 0 ? `, ${few(missed)} şeyi bulamadı` : ""}`;
    return {
      ...{ at: l.at, done: l.ended_at, who: l.who, what: what + minutes(l.ms) },
      note: l.ended_at === null ? "İşin saati yazılı değil, bu saat buraya konduğu an" : "",
    };
  });
  const byHand = w.states.slice(1).filter(isPersons);
  /** What a score is, and against the one before it: which part moved, and the reason of the answer that moved it. */
  const pointsOf = (s: WrittenCase["scores"][number]): Part => {
    if (s.outcome === "stopped") return "Bir kural durdurdu";
    const before = w.scores[w.scores.indexOf(s) - 1];
    if (!before || before.outcome === "stopped") return `Puan ${s.proven} oldu`;
    if (before.proven === s.proven) return `Puan ${s.proven} kaldı`;
    const { score: parts } = (versionOf(s.version_id) ?? newest).file.team;
    const of = (id: string) => w.answers.filter((a) => a.score_id === id && a.kind === "signal");
    const was = new Map(of(before.id).map((a) => [a.key, a.proven]));
    const moved = of(s.id).filter((a) => a.proven !== (was.get(a.key) ?? 0));
    return [
      `Puan ${before.proven} idi, ${s.proven} oldu`,
      moved.map(
        (a) =>
          html`<p>${parts.find((p) => p.key === a.part)?.name}, ${was.get(a.key) ?? 0} yerine ${a.proven} puan: ${heldWords(a) || a.why || "Yeni bir cevap geldi."}</p>`,
      ),
    ];
  };
  const steps = [
    { at: w.case.at, who: w.case.who, what: "Dosyayı açtı" },
    ...works,
    ...told.map((c) => ({ at: c.at, who: c.who, what: `Cevap verdi: ${asked(c.question)}` })),
    ...byHand.map((s) => {
      const what =
        s.kind === "closed"
          ? `Dosyayı kapattı: ${nameIn((t) => t.results, s.result, "sonucu yazılmadı")}`
          : `Dosyayı “${nameIn((t) => t.states, s.state, "başka bir")}” durumuna aldı`;
      return { at: s.at, who: s.who, what: s.reason ? `${what}: ${s.reason}` : what };
    }),
  ].toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const history = steps
    .map((step, i) => {
      const { at, who, what, done, note } = { done: null, note: "", ...step };
      const next = steps[i + 1]?.at ?? NEVER;
      const made = w.scores.findLast((s) => s.at >= at && s.at < next);
      const shown = done ?? at;
      return {
        ...{ at: Date.parse(shown), shown, who, what: [what, note].filter(Boolean).join(". ") },
        points: made && pointsOf(made),
      };
    })
    .toSorted((a, b) => a.at - b.at)
    // The same step several times within one minute is one line.
    .filter((step, i, all) => {
      const same = (o: typeof step) =>
        o.who === step.who && o.what === step.what && time(o.shown) === time(step.shown);
      return step.points !== undefined || !all.slice(0, i).some(same);
    });
  /** The hour of this page. The clock behind a file may run a little ahead, and no step is later than the page. */
  const taken = new Date(
    Math.max(Date.parse(w.log.at(-1)?.at ?? w.case.at), ...history.map((h) => h.at)),
  ).toISOString();

  // ---- the answer ----
  const ending = (outcome: NonNullable<typeof score>["outcome"]) =>
    isOpen ? "too_little_known" : outcome;
  const verdict = !score
    ? "Henüz puanlanmadı"
    : isStopped && scored.team.words.verdict
      ? scored.team.words.verdict.stopped
      : closed && now.result !== null
        ? nameIn((t) => t.results, now.result, "Kapandı")
        : // The words for a passed score and for a missing answer ask for something. Set aside, it says that.
          isAside && ["passed", "one_answer"].includes(score.outcome)
          ? nameIn((t) => t.states, now.state, "Beklemede")
          : (scored.team.words.verdict?.[ending(score.outcome)] ?? VERDICT[ending(score.outcome)]);
  // A person may close by a rule that is newer than the last score.
  const stopKey =
    now?.stop_rule ?? (isStopped && rules.find((a) => a.answer === "yes" && !isWarning(a))?.key);
  const stoppedBy = stopKey ? (ruleOf(stopKey) ?? inAny((t) => t.stop_rules, stopKey)) : undefined;
  const fields = team.fields.flatMap((f) => w.case.fields[f.key] ?? []);

  /** Where a case goes when its points stay under the line, as the team's file has it. */
  const thenWhat = () => {
    const { under_line } = flowOf(team, w.case.mode, score?.stage ?? "file");
    const state = team.states.find((s) => s.key === under_line);
    const next = state?.next ?? "";
    return state?.kind === "resting" && state.days
      ? `Şimdi aranmaz, ${state.days} gün sonra ${next.slice(0, 1).toLocaleLowerCase("tr")}${next.slice(1)}.`
      : `Dosya “${state?.name}” durumuna geçer. ${next}.`;
  };
  /** So many of the other questions have to come out well. */
  const ofTheOthers = (needs: number, of: number) =>
    needs < of
      ? `öbür sorulardan en az ${few(needs)} tanesinin`
      : `öbür ${of === 1 ? "" : `${of} `}sorunun da`;
  /** Every answer a question has: what the points are with it at once, and what happens then. */
  const answersTo = ({ signal }: (typeof toAsk)[number], s: NonNullable<typeof score>): Html => {
    const mine = answers.find((a) => a.kind === "signal" && a.key === signal.key);
    const has = { has: mine?.proven ?? 0, could: mine?.possible ?? 0 };
    const others = toAsk.filter((q) => q.signal !== signal).map((q) => q.brings);
    const line = toThe(s.line);
    const half = signal.half?.agent_only ? undefined : signal.half;
    const each = [signal.full, half, signal.none].flatMap((m) => m ?? []);
    /** The answers whose points a no to this question takes along. */
    const falling = answers.filter((a) => a.proven > 0 && hangsOn(a) === signal);
    const along = falling.reduce((n, a) => n + a.proven, 0);
    const all = each.map((mark) => {
      const { when, points = 0 } = mark;
      const takes = mark === signal.none ? along : 0;
      const after = afterAnswer({ gives: points, takes, ...has }, others, s);
      const more = ofTheOthers(after.needs, others.length);
      const then = {
        passed: `${line} ulaşır.`,
        one_answer: `${line} ulaşmak için ${more} iyi çıkması gerekir.`,
        under_line: `${line} ${after.canReach ? "yetmez" : "ulaşamaz"}.`,
      }[after.outcome];
      const same = points === has.has && points > 0;
      const asks = falling.flatMap((a) => signals.find((x) => x.key === a.key)?.ask ?? []);
      const lost =
        takes > 0 && `${asks.map((q) => `“${q}”`).join(", ")} sorusunun ${takes} puanı da düşer. `;
      const said = `${same ? `Puan değişmez, bu ${points} puan sayıldı. ` : ""}${lost || ""}${then}`;
      return { when, said, ...after };
    });
    // What becomes of the brand is said once, by the last answer that ends there.
    const last = all.findLast((a) => a.outcome === "under_line");
    return html`<ul class="choices">${all.map((a) => html`<li><p class="ask"><span>“${a.when}”</span><b>${a.points} puan</b></p><p>${a.said}${a === last && ` ${thenWhat()}`}</p></li>`)}</ul>`;
  };
  /** An answer that is enough alone. */
  const isEnough = (q: (typeof toAsk)[number], s: NonNullable<typeof score>) =>
    s.proven + q.brings >= s.line;
  /** The customer's own clients that the reason or the claims of a rule name. */
  const clientsIn = (a: Answer) => {
    const words = [a.why, ...behind(a).map((c) => c.text)].join(" ").split(/[^\p{L}\p{N}]+/u);
    const read = ` ${words.join(" ")} `;
    return scored.profile.clients.filter((c) =>
      read.includes(` ${c.name.split(/[^\p{L}\p{N}]+/u).join(" ")} `),
    );
  };
  const label = (words: string, inside: Part) =>
    html`<div class="now"><p class="label">${words}</p>${inside}</div>`;
  /** Those a rule speaks of: what they sell, and where that stands. */
  const clientsOf = (a: Answer) => {
    const clients = ruleOf(a.key)?.list ? [] : clientsIn(a);
    return (
      clients.length > 0 &&
      label(
        clients.length === 1 ? "Müşteriniz" : "Müşterileriniz",
        clients.map(
          (c) =>
            html`<p>${[c.name, c.sells].filter(Boolean).join(": ")}${c.address && [", ", link(c.address)]}</p>`,
        ),
      )
    );
  };
  /** The rule's name, with the client it is about where the reason names one: "a client of yours" alone is a riddle. */
  const ruleNamed = (key: string) => {
    const line = rules.find((a) => a.key === key);
    const names = line && !ruleOf(key)?.list ? clientsIn(line).map((c) => c.name) : [];
    return `${ruleOf(key)?.name}${names.length > 0 ? `: ${names.join(", ")}` : ""}.`;
  };
  /** An agent's reason without its "yes": under a question to a person it would read like the answer to that. */
  const withoutYes = (why: string) => {
    const rest = why.replace(/^evet\s*[:,.]\s*/i, "");
    return rest.slice(0, 1).toLocaleUpperCase("tr") + rest.slice(1);
  };
  /**
   * A stop rule somebody proved, or a name close to one on a list: what was found, and then the question. It asks whether the
   * customer minds, and not whether the fact is true: to say yes to a fact and close the case with it surprises.
   */
  const ruleAsked = (key: string) => {
    const line = rules.find((a) => a.key === key);
    const unsure = told.findLast((c) => c.question === key && c.value === "unknown");
    return [
      html`<p class="found"><b>${ruleNamed(key)}</b> ${fromList(key) || withoutYes(line?.why ?? `${ruleOf(key)?.stops_when}.`)}</p>`,
      line && behind(line).map((c) => claim(c)),
      line && clientsOf(line),
      html`<p class="big">Bu, ${w.case.name} ile çalışmanıza engel mi?</p>`,
      html`<ul class="choices"><li><p class="ask"><span>“Evet, engel”</span><b>dosya kapanır</b></p></li><li><p class="ask"><span>“Hayır, değil”</span><b>dosya sürer</b></p></li></ul>`,
      unsure &&
        html`<p class="warn">${person(unsure.who)} bilmediğini söyledi (${dayOf(unsure.at)}). Bilen başka biri yanıtlayana kadar dosya burada bekler.</p>`,
    ];
  };
  /** The state waits for this very answer: then the box says by when and for whom, and no step says it again. */
  const isAwaited =
    askedNow !== null &&
    now !== undefined &&
    team.states.some((s) => s.key === now.state && s.asks === "answer" && s.next === now.next_step);
  const awaited = () => {
    const by = now?.next_on ? ` Son gün ${day(now.next_on)}.` : "";
    const owner = now?.owner ?? "";
    if (!owner) return by.trim();
    return `${owner.startsWith("theirs:") ? "Yanıtlayacak kişi" : "Cevabınızı bekleyen"}: ${ownerOf(owner)}.${by}`;
  };
  const alone = marked(tag("tek başına yeter"));
  /** Whom a question is about: the brand, and the names our claims found. The brand alone says nothing new. */
  const namesFor = (s: Signal) => {
    const found = w.claims.filter(
      (c) =>
        s.names_from?.includes(c.question) &&
        c.mark === "sourced" &&
        c.erased_at === null &&
        current.has(c.id) &&
        !fell(c),
    );
    const names = eachOnce([w.case.name, ...found.flatMap((c) => c.value ?? [])]);
    return names.length > 1 && html`<span class="whom">${names.join(", ")}</span>`;
  };
  /** Which event it is about: the ones its answer rests on. "This news" alone names nothing. */
  const eventsFor = (s: Signal) =>
    answers
      .filter((a) => a.kind === "signal" && a.key === s.key)
      .flatMap(behind)
      .filter((c) => c.event !== null && c.happened_on !== null && c.erased_at === null)
      .filter((c) => current.has(c.id) && !fell(c))
      .map((c) => html`<span class="whom">${says(c)}${marksOf(c)}</span>`);
  const aboutOf = (s: Signal): Part => [namesFor(s), eventsFor(s)];
  /** A rule comes before all points, so its answer is needed whatever the others say. */
  const ofRule = askedNow !== null && !asks ? 1 : 0;
  /** How many answers have to come out well, at least. One, when any of them is enough alone. */
  const needed = (s: NonNullable<typeof score>) => {
    const [first, ...others] = inBox;
    if (!first) return ofRule;
    if (inBox.some((q) => isEnough(q, s))) return ofRule + 1;
    const mine = answers.find((a) => a.kind === "signal" && a.key === first.signal.key);
    const gives = { gives: first.signal.full.points, has: mine?.proven ?? 0 };
    const brings = others.map((q) => q.brings);
    return ofRule + afterAnswer({ ...gives, could: mine?.possible ?? 0 }, brings, s).needs + 1;
  };
  /** The team's words ask for one answer. Where it takes more, the heading says how many. */
  const heading = () => {
    const takes = score ? needed(score) : 1;
    if (takes <= 1) return verdict;
    const isSome = takes < inBox.length + ofRule;
    return `Önce ${isSome ? "en az " : ""}${inWords(takes)} soruyu yanıtlayın`;
  };
  const box = (s: NonNullable<typeof score>, key: string) => {
    const all = inBox.length + ofRule;
    const takes = needed(s);
    /** One answer of several that is enough: beside a rule, once the rule is out of the way. */
    const marks = (q: (typeof toAsk)[number]) => all > 1 && isEnough(q, s) && alone;
    const line = (q: (typeof toAsk)[number]) =>
      fold([q.signal.customer_question, marks(q), aboutOf(q.signal)], answersTo(q, s), "rest");
    const label = html`<p class="label">Sizden ${few(all)} cevap bekliyoruz</p>`;
    if (ofRule) {
      const some = takes - 1;
      const each = inBox.length;
      return [
        ...[label, ruleAsked(key)],
        each > 0 && html`<p class="label">Engel değilse</p>`,
        some > 1 &&
          html`<p>${toThe(s.line)} ulaşmak için bu ${each} sorunun${some < each ? ` en az ${few(some)} tanesinin` : " da"} iyi çıkması gerekir.</p>`,
        inBox.map(line),
      ];
    }
    // The first question stands open. The others wait as one line each.
    const [first, ...others] = inBox;
    return [
      label,
      first
        ? [
            html`<p class="big">${first.signal.customer_question}${marks(first)}</p>`,
            aboutOf(first.signal),
            answersTo(first, s),
          ]
        : asks && [html`<p class="big">${asks.customer_question}</p>`, aboutOf(asks)],
      others.map(line),
      takes > 1 &&
        html`<p>Tek cevap yetmiyor: ${toThe(s.line)} ulaşmak için ${takes} sorunun${takes === all ? " da" : ""} iyi çıkması gerekir.</p>`,
    ];
  };
  const question =
    score &&
    askedNow !== null &&
    html`<div class="you">${box(score, askedNow)}${isAwaited && html`<p class="due">${awaited()}</p>`}</div>`;

  /** What the points say, in a sentence of their own: out of how many, from where on we would call, and how sure it is. */
  const pointsSay = (s: NonNullable<typeof score>) => {
    const word = team.words.case.toLocaleLowerCase("tr");
    const from =
      s.proven >= s.line
        ? ofRule
          ? `${s.line} ve üstünü aramanızı öneriyoruz, ama önce yukarıdaki soruyu yanıtlayın.`
          : `${s.line} ve üstünü aramanızı öneriyoruz.`
        : // What a call needs stands right below while the case may still get there, so this says not to call yet.
          goesOn && !isUnder
          ? `Şimdilik aramayın. ${toThe(s.line)} ulaşırsa arama için gerekenler aşağıda hazır.`
          : `${ofThe(s.line)} altındakini aramanızı önermiyoruz.`;
    const open = answers.filter((a) => a.kind === "signal" && a.possible > a.proven).length;
    const range =
      falls > 0
        ? `puan ${toThe(s.proven - falls)} inebilir, ${toThe(s.possible)} çıkabilir`
        : `puan en çok ${s.possible} olabilir`;
    return html`<p class="points">Bu ${word} 100 üzerinden ${s.proven} puan aldı. ${from}${open > 0 && ` ${open === 1 ? "Bir" : open} sorunun cevabı kesin değil: ${range}.`}</p>`;
  };

  const runs = look.runs?.({ id: w.case.id, team, isClosed: Boolean(closed) });
  /** A decision, so it stands with its name, its day and its reason. Opened again it is only on HQ's own page. */
  const closedBy =
    closed &&
    label("Kapatan", [
      html`<p>${person(now.who)}, ${dayOf(now.at)}</p>${(now.reason || !now.stop_rule) && html`<p>${now.reason ?? "Nedeni yazılmadı."}</p>`}`,
      look.live &&
        fold(
          "Yeniden aç",
          html`<form method="post" action="/api/cases/open-again" enctype="multipart/form-data"><input type="hidden" name="case" value="${w.case.id}"><label><span>Neden</span><input name="reason" required maxlength="500"></label><button>Aç</button></form>`,
        ),
    ]);
  const front = team.front;
  /**
   * The sentence the page opens with: the writer's, or else a tie between the brand and the customer, or else what happened
   * last. Under the line we advise against a call, so there only the tie stands: it is a fact, whatever the points say.
   */
  const ties = w.claims.filter(
    (c) =>
      front?.reason?.questions.includes(c.question) &&
      c.mark !== "unknown" &&
      !c.absent &&
      c.value !== "no" &&
      stands(c),
  );
  // A guess here is drawn from several facts, so it says what the tie means. One fact alone may not.
  const tie = ties.findLast((c) => c.mark === "guess") ?? ties.at(-1);
  const reasonLine = front?.reason && !isUnder ? lineOn(front.reason.line) : null;
  const reason =
    front?.reason && goesOn
      ? (reasonLine ?? tie ?? (isUnder ? undefined : happened[0]))
      : undefined;
  const lines = (front?.opening ?? []).filter((o) => isUnder || o.key !== front?.reason?.line);
  const opening = (goesOn ? lines : []).map((o) => {
    const line = lineOn(o.key);
    if (line) return label(o.name, html`<div class="says">${claim(line)}</div>`);
    const newest = saysOn(o.key).at(-1);
    if (!newest) return undefined;
    const why = !checkOf(newest)
      ? "Yazıldı, ama denetçi henüz bakmadı."
      : `Geri çekildi: ${fell(newest) ? "denetçi doğrulamadı" : "dayandığı bir bilgi bugün doğrulanmış değil"}.`;
    return label(o.name, html`<p class="gone">${why}</p>`);
  });
  const people = w.claims.filter(
    (c) =>
      front?.contact?.questions.includes(c.question) &&
      current.has(c.id) &&
      c.mark !== "unknown" &&
      c.erased_at === null &&
      !fell(c),
  );
  const searched = w.claims.some((c) => front?.contact?.questions.includes(c.question));
  // Three lines: our advice, the person, and the way the advice names. All else about them waits behind one click.
  const advice = people.findLast((c) => c.mark === "guess");
  const found = people.filter((c) => c.mark === "sourced");
  const isAPerson = (c: Claim) => c.about_person !== null;
  const underIt = advice ? found.filter((c) => under(advice).includes(c)) : [];
  const whom = underIt.find(isAPerson) ?? found.find(isAPerson);
  /** Without spaces and signs: a text writes a phone number in groups, a value often in one piece. */
  const bare = (words: string | null | undefined) => (words ?? "").replace(/[\s()+/-]/g, "");
  const at = (c: Claim) => bare(advice?.text).indexOf(bare(c.value));
  const ways = found.filter((c) => !isAPerson(c) && c.value !== null);
  const way = advice
    ? ways.filter((c) => at(c) >= 0).toSorted((a, b) => at(a) - at(b))[0]
    : ways[0];
  const shown = [advice, whom, way].filter((c) => c !== undefined);
  const more = people.filter((c) => !shown.includes(c) && !second.has(c));
  const inAnswer = new Set([...happened, ...(goesOn ? people : []), ...(reason ? [reason] : [])]);
  // A part of the file that answers "why now" or "whom to call" stands with that answer, and the file doesn't say it again.
  const nowPart = score && !isStopped && !isUnder && events.length > 0 ? front?.now : undefined;
  const callPart = goesOn && !isUnder ? front?.contact?.part : undefined;
  const callRest = callPart ? inPart(callPart, [...people, ...(reason ? [reason] : [])]) : null;
  const contact =
    goesOn &&
    front?.contact &&
    label(front.contact.name, [
      !whom && html`<p>${searched ? "Bir kişinin adı bulunamadı." : "Henüz bakılmadı."}</p>`,
      shown.map((c) => claim(c)),
      (more.length > 0 || callRest?.rest) &&
        fold(
          "Diğer yollar ve ayrıntılar",
          [callRest?.lead, more.map((c) => claim(c)), callRest?.rest],
          "rest",
        ),
    ]);

  const firstRules =
    first.length > 0 &&
    label(
      team.front?.rules?.name ?? "",
      first.map((a) => {
        const rule = ruleOf(a.key);
        const words =
          a.answer !== "unknown"
            ? (a.why ?? `${rule?.name}: ${ANSWER[a.answer]}`)
            : a.why && a.held_back === null
              ? [a.why, marked(tag("bilinmiyor"))]
              : `${rule?.name}: bilinmiyor. ${whyOpen(a)}`.trim();
        return fold(words, ruleInside(a), "claim");
      }),
    );

  /** Films nobody saw, by the page they belong to: three to click, the others counted. */
  const films = customer.films ?? [];
  const toWatch = [...new Set(films.map((f) => f.page))].map((page) => {
    const those = films.filter((f) => f.page === page);
    const more = those.length - 3;
    return html`<p>${link(page)} sayfasının kodunda ${few(those.length)} film duruyor, sayfada göremedik. Kimse izlemedi, siz izleyin: ${those.slice(0, 3).map((f, i) => [i > 0 && ", ", link(f.film, `film ${i + 1}`)])}${more > 0 && ` ve ${few(more)} film daha`}.</p>`;
  });

  /** Files whose words nobody read. What stands in them is unknown, and it may be what the case lacks. */
  const files = customer.files ?? [];
  const unreadFiles = [
    toOpen(
      files.filter((f) => f.why === "picture" && f.opened === "empty"),
      "Bu dosyada yazı göremedik, taranmış bir resim olabilir. Ne yazdığını bilmiyoruz, siz bakın",
      "Bu dosyalarda yazı göremedik, taranmış resim olabilirler. Ne yazdıklarını bilmiyoruz, siz bakın",
    ),
    toOpen(
      files.filter((f) => f.why === "picture" && f.opened === "part"),
      "Bu dosyanın bazı sayfalarında yazı göremedik, onlara siz bakın",
      "Bu dosyaların bazı sayfalarında yazı göremedik, onlara siz bakın",
    ),
    toOpen(
      files.filter((f) => f.why === "not_a_page"),
      "Bu dosyayı okuyamadık, siz bakın",
      "Bu dosyaları okuyamadık, siz bakın",
    ),
  ].filter((x) => x !== false);
  /** Under the line they may change the answer, so they don't wait with the steps of a call. */
  const isBeforeCall = goesOn && !isUnder;

  /** The sites a program of ours stayed out of. The brand's own is said before the file, the others wait behind a click. */
  const shut = customer.sites ?? [];
  const elsewhere = shut.filter((s) => !s.own);
  const terms = (s: ShutSite) => [
    s.sentence !== null && html` <q>${s.sentence}</q>`,
    s.address !== null && [
      " ",
      link(s.address, "Sitenin şartları"),
      s.day !== null && `, ${day(s.day)}`,
    ],
  ];
  const stayedOut =
    elsewhere.length > 0 &&
    html`<section><h3>Girmediğimiz siteler</h3>${fold(
      `${few(elsewhere.length)} site`,
      [
        html`<p>Orada yazanı okumadık. Kendiniz bakabilirsiniz.</p>`,
        elsewhere.map((s) => html`<p><b>${s.host}</b>: ${STAYED_OUT[s.why]}.${terms(s)}</p>`),
      ],
      "rest",
    )}</section>`;

  /** The file's own words for a step follow the day. What a person typed may begin with a name, so it stands as it is. */
  const step = (s: WrittenCase["states"][number]) => {
    const words = s.next_step ?? "";
    const own = team.states.find((x) => x.key === s.state)?.next === words;
    if (!s.next_on) return words;
    return own
      ? `${until(s.next_on)} ${words.slice(0, 1).toLocaleLowerCase("tr")}${words.slice(1)}`
      : `${words}, son gün ${day(s.next_on)}`;
  };

  // ---- what a rule warns of, and what stopped the case ----
  const alarm =
    warnings.length > 0 &&
    html`<div class="alarm"><p class="label">Aramadan önce okuyun</p>${warnings.map(
      ({ rule, facts }) => {
        const from = new Map(
          facts.flatMap((c) =>
            c.source_address ? [[hostOf(c.source_address), c.source_address]] : [],
          ),
        );
        return html`<p><b>${rule?.name}</b></p>${facts.map((c) => claim(c))}${from.size > 0 && html`<p>Kaynak: ${[...from].map(([host, page], i) => [i > 0 && ", ", link(page, host)])}</p>`}${rule?.look_up && html`<p>Kendiniz de bakın: ${link(rule.look_up)}</p>`}`;
      },
    )}</div>`;
  /** Which rule, which of the customer's clients it speaks of, and the fact about the brand. */
  const stoppedFor = () => {
    if (!stoppedBy) return false;
    const line = rules.find((a) => a.key === stoppedBy.key && a.answer === "yes");
    const facts = new Set([claims.get(now?.claim_id ?? ""), ...(line ? behind(line) : [])]);
    return html`<p><b>${stoppedBy.name}.</b> ${(line?.why && !line.held_back ? line.why : null) ?? `${stoppedBy.stops_when}.`}</p>${line && clientsOf(line)}${[...facts].map((c) => c && claim(c))}`;
  };

  // ---- under the line: what could change it, and what a call would need all the same ----
  /** Sites one of us wrote down, in the team's file or on the list. A page we read can put no name among them. */
  const ourSites = [
    ...(look.sites ?? []),
    ...team.closed_hosts,
    ...team.stop_rules.flatMap((r) => URL.parse(r.look_up ?? "")?.host ?? []),
  ];
  const looks = isOpen
    ? looksOf(
        signals,
        answers
          .filter((a) => a.kind === "signal")
          .map((a) => ({ ...a, claims: behind(a).map((c) => c.id) })),
        w.claims,
        { names: [w.case.name], home: w.case.address, sites: ourSites },
      ).slice(0, 3)
    : [];
  const most = (score?.proven ?? 0) + looks.reduce((n, l) => n + l.points, 0);
  const reaches = most >= (score?.line ?? 0);
  const aLook = ({ signals, claim: c, address, place, points }: (typeof looks)[number]) => {
    // Without a question for a person, what nobody could find says itself what to look at, and where.
    const says = c?.mark === "unknown" && signals.some((s) => !s.customer_question) && c.text;
    const asks = signals.flatMap((s) => s.customer_question ?? (says ? [] : s.ask));
    const [first, ...rest] = [...asks, ...(says ? [says] : [])];
    return html`<li><p class="ask"><span>${first}</span><b>${points} puan</b></p>${signals.map(aboutOf)}${rest.map((t) => html`<p>${t}</p>`)}${(address || place) && html`<p>Bakılacak yer: ${address ? link(address) : place}</p>`}${c && !says && fold("Neden bilmiyoruz", claim(c), "rest")}</li>`;
  };
  const couldChange =
    looks.length > 0 &&
    html`<div class="now looks"><p class="label">${reaches ? "Kararı değiştirebilecek" : "En çok puan getirecek"} ${few(looks.length)} bakış</p><ul>${looks.map(aLook)}</ul><p>${looks.length > 1 ? "Hepsi olumlu" : "Olumlu"} çıkarsa puan ${most} olur${reaches ? `, bu da ${toThe(score?.line ?? 0)} yeter.` : `. ${toThe(score?.line ?? 0)} ulaşmak için kalan sorular da açılmalı.`}</p></div>`;
  /**
   * The words of an answer nobody could give. The rule's own site is a link in them, any other stays plain. Where they name
   * none, the rule's address follows, but for one that is only the usual place to look.
   */
  const whereToLook = (why: string, own: string, isUsual: boolean): Part => {
    const named = sitesIn(why);
    const host = hostOf(own);
    const at = named.find((s) => hostOf(`https://${s}`) === host);
    if (at !== undefined) {
      const from = why.indexOf(at);
      return [why.slice(0, from), link(own, at), why.slice(from + at.length)];
    }
    return [why, named.length === 0 && !isUsual && html` Bakılacak yer: ${link(own)}`];
  };
  const forCall = [
    contact,
    opening,
    firstRules,
    goesOn &&
      lookUp.length + toWatch.length + (isBeforeCall ? unreadFiles.length : 0) > 0 &&
      label("Aramadan önce siz kontrol edin", [
        lookUp.map((a) => {
          const { name = "", look_up = "" } = ruleOf(a.key) ?? {};
          // Which list is the right one hangs on what the brand is, and whoever answered has written it down.
          if (a.why && a.held_back === null)
            return html`<p>${name}. ${whereToLook(a.why, look_up, isWarning(a))}</p>`;
          return html`<p>${name}: “${w.case.name}” adını ${link(look_up)} adresinde arayın, bizim programlarımız oraya giremiyor.</p>`;
        }),
        toWatch,
        isBeforeCall && unreadFiles,
      ]),
  ];
  const nextStep =
    now &&
    !closed &&
    !isAwaited &&
    label(
      "Sıradaki adım",
      html`<p>${step(now)}.${now.owner && ` Sorumlu: ${ownerOf(now.owner)}`}</p>`,
    );

  const nowIn = nowPart ? inPart(nowPart, [...happened, ...(reason ? [reason] : [])]) : null;
  const whyNow =
    score &&
    !isStopped &&
    events.length > 0 &&
    label(isUnder ? "Taze bir olay var mı" : "Neden şimdi", [
      nowIn?.lead,
      happened.length > 0 ? [...new Set(happened)].map((c) => claim(c)) : nothingNew,
      nowIn?.rest,
    ]);

  return placed(
    write(html`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src ${look.live ? "'self'" : "data:"}">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta name="case" content="${w.case.id}">
<title>${w.case.name}, ${team.words.case.toLocaleLowerCase("tr")} dosyası</title><style>${new Html(look.fonts + look.tokens + CSS + (look.live ? FORMS : ""))}</style></head><body>
<header><p>${team.words.team}, ${customer.name}</p><p>${look.live ? html`<a href="/cases">Bütün dosyalar</a>` : `${time(taken)} itibarıyla`}</p></header>
<main>
<h1>${w.case.name}</h1>
<p class="under">${[w.case.address && link(w.case.address), ...fields].filter(Boolean).map((x, i) => [i > 0 && ", ", x])}</p>
<section class="answer">
${reason && html`<div class="reason">${claim(reason)}</div>`}
<h2>${heading()}</h2>
${alarm}
${stoppedFor()}
${closedBy}
${question}
${score && !isStopped && pointsSay(score)}
${couldChange}
${whyNow}
${isUnder ? [nextStep, forCall.flat().some(Boolean) && fold("Yine de aramak isterseniz", forCall, "calling")] : [forCall, nextStep]}
</section>
${
  open.length > 0 &&
  !isStopped &&
  html`<section class="unknown"><p class="label">Karar verirken bilin</p>${open.map((a) =>
    fold(
      unseen.includes(a)
        ? [
            `“${ruleOf(a.key)?.name}”: ${a.why ?? ANSWER[a.answer]}`,
            marked(tag("denetlenmedi", "warn")),
          ]
        : `“${ruleOf(a.key)?.name}”: cevabını bulamadık. ${whyOpen(a)}`,
      ruleInside(a),
    ),
  )}</section>`
}
${
  score &&
  !isStopped &&
  html`<section class="score"><h2>Puan</h2>${score.test && html`<p class="warn">Bu puanda bir deneme cevabı var. Gerçek bir cevap değil.</p>`}
${parts}
<p class="total"><span class="name">Toplam</span>${bar(100, { ...score, falls }, html`<span class="line" style="inset-inline-start:${score.line}%"></span>`)}<b>${answers.every((a) => a.kind === "rule" || a.answer === "unknown") ? unknown : score.proven} / 100</b></p>
<p class="key"><span class="full"></span> kanıtlı ${falls > 0 && html`<span class="half"></span> cevabınıza bağlı `}<span class="open"></span> bilinmiyor <span class="line"></span> sınır, ${score.line}</p>
${otherRules}</section>`
}
${!score && runs}
<section class="file"><h2>Dosya</h2>${waiting > 0 && html`<p class="warn">${waiting} bilgiyi henüz kimse denetlemedi. Yanlarında yazıyor.</p>`}
${shut
  .filter((s) => s.own)
  .map(
    (s) =>
      html`<p class="warn">Kendi sitesine girmedik (${s.host}): ${STAYED_OUT[s.why]}.${terms(s)}</p><p>Bu dosya başka kaynaklara dayanıyor.</p>`,
  )}
${!isBeforeCall && unreadFiles}
${team.file_parts.filter((p) => p.key !== nowPart && p.key !== callPart).map((p) => partOf(p.key, p.name))}
${
  notAsked.length > 0 &&
  html`<section><h3>Artık sorulmayan sorulardan</h3>${fold(
    `${notAsked.length} kayıt`,
    notAsked.map((c) => claim(c)),
    "rest",
  )}</section>`
}
${sayings("Sizin söyledikleriniz", saidBy("theirs"))}
${sayings("newworker’ın ekledikleri", saidBy("ours"))}
${stayedOut}</section>
${score && runs}
<section class="history">${fold(
      "Bu dosyaya kim, ne zaman baktı",
      html`<ol>${history.map((h) => html`<li><time>${time(h.shown)}</time><span>${worker(h.who)}</span><span>${h.what}${h.points && [". ", h.points]}</span></li>`)}</ol>`,
      "rest",
    )}</section>
</main></body></html>
`),
  );
}

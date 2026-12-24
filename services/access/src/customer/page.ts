// The page of a case, made from the case as it was written out (docs/contracts/customer-files.md, "The page of a case").
// Pure: a written case and the customer's file go in, one HTML file comes out. No script, and nothing is asked of anyone:
// the fonts stand inside it.
//
// The answer comes first, then the score, then the file. Everything else opens on a click. Every word about the team's
// own things (its case, its parts, its states) comes from the team's file; the words here are the ones around them.
// What was read on a page or said by a person is data: it is escaped, and an address becomes a link only when it is http(s).

import { z } from "zod";
import type { Names } from "../data/customer/look.js";
import { isPerson, placesOf } from "./current.js";
import { type Signal, teamFile, type VersionFile } from "./forms.js";
import { Html, html, type Part, write } from "./html.js";
import { CSS, FORMS } from "./page-look.js";
import { isReading, READING, whyNot } from "./reading.js";
import { type HeldBack, openQuestions } from "./score.js";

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
type Claim = WrittenCase["claims"][number];
type Answer = WrittenCase["answers"][number];

// ---------- pieces ----------
/** An address as a link, or as plain words when it is no web address. */
function link(address: string, title?: string | null): Html {
  const url = URL.parse(address);
  if (url === null || !/^https?:$/.test(url.protocol)) return html`${title ?? address}`;
  const words = title ?? url.host.replace(/^www\./, "") + url.pathname.replace(/\/$/, "");
  return html`<a href="${url.href}" target="_blank" rel="noopener noreferrer">${words}</a>`;
}

const fold = (summary: Part, inside: Part, name = "") =>
  html`<details class="${name}"><summary><span>${summary}</span></summary><div class="in">${inside}</div></details>`;
/** A mark after a sentence. The brackets are for whoever hears or copies the page: there it would read like a typo. */
const tag = (words: string, name = "") =>
  html` <span class="tag ${name}"><span class="heard">(</span>${words}<span class="heard">)</span></span>`;

// ---------- words ----------
const VERDICT = {
  passed: "Sınırı geçti",
  one_answer: "Tek cevap eksik",
  under_line: "Sınırın altında",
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
  no_claim: "dayandığı bir bilgi yok",
  guess: "yalnız tahmine dayanıyor",
  cannot_open: "denetçi sayfayı açamadı",
  too_old: "dayandığı bilgi artık eski",
  replaced: "dayandığı bilginin yerini yenisi aldı",
  not_yet: "olayın günü henüz gelmedi",
};
/** Of a guess the checker says only whether it follows from what it rests on. It stays a guess. */
const FOLLOWS: Record<string, string> = {
  holds: "Dayandığı bilgilerden çıkıyor",
  does_not_hold: "Dayandığı bilgilerden çıkmıyor",
};
const CHECKED: Record<string, string> = {
  holds: "Doğruladı",
  does_not_hold: "Doğrulayamadı",
  cannot_open: "Sayfayı açamadı",
};
const OPENED: Record<string, string> = {
  content: "okundu",
  refused: "açılmadı",
  empty: "boş geldi",
};
/** How a claim stands to another: read from the one that names it, and from the one that is named. */
const TIE: Record<string, [from: string, to: string]> = {
  conflicts: ["Bununla çelişiyor", "Bununla çelişiyor"],
  confirms: ["Doğruladığı", "Doğrulayan"],
  corrects: ["Düzelttiği", "Düzelten"],
  rests_on: ["Dayanağı", "Bundan çıkardığımız"],
};

/** What a number ends in when it is read aloud: "2027’ye kadar", "2’si". By its last digit, or by its tens. */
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
const endsIn = (n: number) => ENDS[n % 10 || n % 100] ?? ["e", "ü"];
const until = (d: string) => `${day(d)}’${endsIn(Number(d.slice(0, 4)))[0]} kadar`;
const ofThem = (n: number, words: string) => `${n}’${endsIn(n)[1]} ${words}`;
/** A count inside a sentence: "bir bilgi", "3 bilgi". */
const few = (n: number) => (n === 1 ? "bir" : String(n));

const day = (d: string) => d.split("-").toReversed().join(".");

// ---------- the page ----------
export type Look = {
  /** The --nw-* tokens of the HQ (apps/hq/src/index.css), as CSS. */
  tokens: string;
  fonts: string;
  /** Shown by HQ itself, at the case's own address. Left out: a file somebody keeps, which says so. */
  live?: boolean;
};

export function casePage(w: WrittenCase, customer: Names, look: Look): string {
  const now = w.states.findLast((s) => s.until === null) ?? w.states.at(-1);
  const score = w.scores.at(-1);
  const versionOf = (id: string | undefined) => w.versions.find((v) => v.id === id);
  // The one loaded last. A version's number is only its place in the database it stands in.
  const newest = w.versions.reduce((a, b) => (Date.parse(b.at) >= Date.parse(a.at) ? b : a));
  // The score speaks with the file it was made with. Everything else uses the newest.
  const scored = (versionOf(score?.version_id) ?? newest).file;
  const { team } = newest.file;
  const nameIn = (l: readonly { key: string; name: string }[], key: string | null) =>
    l.find((x) => x.key === key)?.name ?? key ?? "";

  // ---- time and people ----
  const clock = new Intl.DateTimeFormat("tr", {
    timeZone: customer.time_zone,
    ...{ day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" },
  });
  const time = (at: string) => clock.format(new Date(at));
  const dayOf = (at: string) => time(at).slice(0, 10);
  const person = (by: string) => {
    const [side, id = ""] = by.split(":", 2);
    if (side === "agent") return nameIn(team.agents, id);
    if (side === "rule") return "Sistem";
    const there = side === "ours" ? customer.ours : customer.people;
    return there.find((p) => p.id === id)?.name ?? (side === "ours" ? "newworker" : customer.name);
  };
  const isPersons = (c: { who: string }) => isPerson(c.who);

  // ---- claims ----
  const claims = new Map(w.claims.map((c) => [c.id, c]));
  const checkOf = (c: Claim) => w.checks.findLast((k) => k.claim_id === c.id);
  const fell = (c: Claim) => checkOf(c)?.verdict === "does_not_hold";
  /** The claims it rests on. One that is gone from the case is null. */
  const under = (c: Claim) =>
    w.ties
      .filter((t) => t.from_claim === c.id && t.kind === "rests_on")
      .map((t) => claims.get(t.to_claim) ?? null);
  /** A guess was held against the claims under it: when one of them fell, was replaced or erased, its "holds" is gone too. */
  const lostCheck = (c: Claim) =>
    c.mark === "guess" &&
    checkOf(c)?.verdict === "holds" &&
    under(c).some((b) => !b || b.erased_at !== null || fell(b) || !current.has(b.id));
  /** Somebody else should look at it, and nobody has. A person's word and what nobody found need no second look. */
  const unchecked = (c: Claim) =>
    c.mark !== "unknown" && !isPersons(c) && c.erased_at === null && (!checkOf(c) || lostCheck(c));
  const questions = new Map(team.questions.map((q) => [q.key, q]));
  const places = placesOf(
    w.claims.map((c) => ({ ...c, verdict: checkOf(c)?.verdict ?? null })),
    w.ties,
    w.log.filter((l) => l.act === "handed_in").map((l) => l.at),
  );
  /** The claims no later one took the place of, or may take it of. */
  const current = new Set(w.claims.filter((c) => places.get(c.id) === "stands").map((c) => c.id));

  const marksOf = (c: Claim): Part[] => [
    c.mark === "guess" && tag(isReading(c.question) ? "yorumumuz" : "tahmin"),
    c.mark === "unknown" && tag("bilinmiyor"),
    unchecked(c) && tag("denetlenmedi", "warn"),
    fell(c) && tag("denetimi geçmedi", "bad"),
    checkOf(c)?.verdict === "cannot_open" && tag("denetçi açamadı", "warn"),
    c.test && tag("deneme cevabı", "warn"),
    w.ties.some((t) => t.kind === "conflicts" && [t.from_claim, t.to_claim].includes(c.id)) &&
      tag("çelişki", "warn"),
  ];
  const row = (label: string, inside: Part) => html`<dt>${label}</dt><dd>${inside}</dd>`;
  const pages = (c: Claim) =>
    c.looked_at?.map((l) => html`<p>${link(l.address)}, ${OPENED[l.opened] ?? l.opened}</p>`);
  /** A claim on one click. What it stands on opens inside it, one step deep. */
  function claim(c: Claim, deep = true): Html {
    if (c.erased_at !== null) return html`<p class="gone">Bu bilgi silindi.</p>`;
    const check = checkOf(c);
    // What the writer makes of a claim stands on the page itself, not under the claim.
    const ties = w.ties.filter(
      (t) =>
        deep &&
        (t.from_claim === c.id ||
          (t.to_claim === c.id && !isReading(claims.get(t.from_claim)?.question ?? ""))),
    );
    const tied = new Map<string, Html[]>();
    for (const t of ties) {
      const names = t.from_claim === c.id;
      const word = TIE[t.kind]?.[names ? 0 : 1] ?? "";
      const other = claims.get(names ? t.to_claim : t.from_claim);
      const one = other ? claim(other, false) : html`Bu bilgi silindi.`;
      tied.set(word, [...(tied.get(word) ?? []), one]);
    }
    const { lines } = (versionOf(c.version_id ?? undefined) ?? newest).file.profile;
    const known = lines.filter((l) => c.profile_lines?.includes(l.key));
    return fold(
      [c.happened_on !== null && html`<time>${day(c.happened_on)}</time> `, c.text, marksOf(c)],
      html`<dl>${[
        c.source_address !== null &&
          row("Kaynak", [
            link(c.source_address, c.source_title),
            html`<p>${c.source_date ? `Sayfanın tarihi ${day(c.source_date)}` : "Sayfada tarih yok"}${c.read_at && `, okunduğu gün ${dayOf(c.read_at)}`}</p>`,
          ]),
        c.quote !== null && row("Alıntı", html`<q>${c.quote}</q>`),
        c.happened_on !== null &&
          row("Olay", `${nameIn(team.events, c.event)}, ${day(c.happened_on)}`),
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
          !lostCheck(c) &&
          row(person(check.who), [
            `${(c.mark === "guess" ? FOLLOWS : CHECKED)[check.verdict]}. `,
            check.saw,
          ]),
        unchecked(c) &&
          row(
            "Denetim",
            lostCheck(c)
              ? "Denetçi uygun bulmuştu, ama dayandığı bir bilgi artık geçerli değil. Yeniden denetlenmedi."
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
  /** The newest line about this, while it and every claim it rests on still stand. */
  const lineOn = (about: string) => {
    const newest = saysOn(about).at(-1);
    if (!newest || newest.erased_at !== null || fell(newest)) return null;
    const stands = under(newest).every((c) => {
      if (!c) return false;
      const verdict = checkOf(c)?.verdict ?? null;
      return !whyNot({ ...c, verdict, erased: c.erased_at !== null, current: current.has(c.id) });
    });
    return stands ? newest : null;
  };

  // ---- the score ----
  const closed = now?.kind === "closed";
  /** The case still goes somewhere: then the writer's opening and whom to call belong on its page. */
  const goesOn = !closed && score?.outcome !== "stopped";
  const answers = w.answers.filter((a) => a.score_id === score?.id);
  const behind = (a: Answer) =>
    w.answer_claims
      .filter((x) => x.score_id === a.score_id && x.kind === a.kind && x.key === a.key)
      .flatMap((x) => claims.get(x.claim_id) ?? []);
  const heldWords = (a: Answer) =>
    a.held_back !== null &&
    `Cevap “${ANSWER[a.said]}” idi ama sayılmadı: ${HELD_BACK[a.held_back as HeldBack]}.`;
  const heldBack = (a: Answer) => a.held_back !== null && html`<p class="warn">${heldWords(a)}</p>`;
  /** Why an answer is unknown. The reason of one that does not count speaks for a thing we don't know, so it waits inside. */
  const whyOpen = (a: Answer) => heldWords(a) || a.why || "";
  const unknown = html`<i>bilinmiyor</i>`;
  const signals = scored.team.score.flatMap((p) => p.signals);
  /** What the customer can still be asked, the question of today first. */
  const toAsk = openQuestions(signals, answers, w.claims);

  function signalOf(signal: Signal): Html {
    const a = answers.find((x) => x.kind === "signal" && x.key === signal.key);
    if (!a) return html``;
    const meant = signal[a.answer as "full" | "half" | "none"]?.when;
    // The answer stands beside its points: a question that is answered with no would read against them.
    const [first, second] = a.answer === "unknown" ? [signal.ask] : [meant, signal.ask];
    const rest = a.answer === "half" ? a.possible - a.proven : 0;
    const theirs = toAsk.some((q) => q.signal === signal);
    return html`<li><p class="ask"><span>${first}</span><b>${a.answer === "unknown" ? unknown : a.proven} / ${signal.full.points}</b></p>
${second && html`<p>${second}</p>`}${rest > 0 && html`<p>Kalan ${rest} puan ${theirs ? `sizin cevabınıza bağlı: “${signal.customer_question}”` : "açık."}</p>`}${heldBack(a)}${a.why && html`<p>${a.why}</p>`}${behind(a).map((c) => claim(c))}</li>`;
  }
  const parts = scored.team.score.map((part) => {
    const mine = answers.filter((a) => a.kind === "signal" && a.part === part.key);
    const proven = mine.reduce((n, a) => n + a.proven, 0);
    const possible = mine.reduce((n, a) => n + a.possible, 0);
    const missing = mine.filter((a) => a.answer === "unknown").length;
    const size = (n: number) => `inline-size:${(n / part.points) * 100}%`;
    return fold(
      html`<span><span class="name">${part.name}</span>${missing > 0 && missing < mine.length && tag(ofThem(missing, "bilinmiyor"))}</span><span class="bar"><span class="open" style="${size(possible)}"></span><span class="full" style="${size(proven)}"></span></span><b>${missing === mine.length ? unknown : proven} / ${part.points}</b>`,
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
    html`<li><p class="ask"><span>${ruleOf(a.key)?.name ?? a.key}</span><b>${ANSWER[a.answer]}</b></p><p>${ruleOf(a.key)?.stops_when}.</p>${heldBack(a)}${a.why && html`<p>${a.why}</p>`}${behind(a).map((c) => claim(c))}</li>`;
  // The one the customer is asked about stands in the question itself, and those the team wants to see first above the rest.
  const first = goesOn
    ? (team.front?.rules?.rules ?? []).flatMap(
        (key) =>
          rules.find(
            (a) =>
              a.key === key &&
              key !== score?.asks &&
              !(a.answer === "unknown" && ruleOf(key)?.look_up !== undefined),
          ) ?? [],
      )
    : [];
  const unknownRules = rules.filter((a) => a.answer === "unknown" && a.key !== score?.asks);
  // What only a person may look up is unknown on every case. So it is a step with its address, and no warning.
  const lookUp = unknownRules.filter((a) => ruleOf(a.key)?.look_up !== undefined);
  const open = unknownRules.filter((a) => !first.includes(a) && !lookUp.includes(a));
  // Those nobody could answer stand above the score. The others wait here, with the ones that are switched off.
  const answered = rules.filter((a) => a.answer !== "unknown" && !first.includes(a));
  const off = scored.team.stop_rules.filter((r) => !r.active);
  const holding = answered.filter((a) => a.answer === "yes").length;
  const others = [
    holding > 0
      ? `Durduran ${few(holding)} kural var.`
      : answered.length > 0 &&
        `Durduran ${open.length + first.length > 0 ? "başka bir" : "bir"} kural yok.`,
    off.length > 0 && `${off.length === 1 ? "Bir" : off.length} kurala bakılmıyor.`,
  ].filter(Boolean);
  const otherRules =
    others.length > 0 &&
    fold(
      others.join(" "),
      html`<ul>${answered.map(ruleLine)}${off.map(
        (r) =>
          html`<li><p class="ask"><span>${r.name}</span><b>bakılmıyor</b></p><p>${r.stops_when}.${r.needs !== undefined && " Bunun için gereken sayıyı henüz söylemediniz."}</p></li>`,
      )}</ul>`,
      "rest",
    );

  // ---- why now ----
  const events = scored.team.score.flatMap((p) => p.signals).filter((s) => s.events !== undefined);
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
  // The current answer to each question is shown, the earlier ones wait behind a click. Where the writer said what a part
  // means, that line stands alone and the claims open together.
  const partOf = (key: string, name: string) => {
    const mine = w.claims.filter((c) => questions.get(c.question)?.part === key && !isPersons(c));
    const fresh = mine.filter((c) => current.has(c.id));
    const known = fresh.filter((c) => c.mark !== "unknown" && !fell(c));
    const some = (title: string, these: Claim[]) =>
      these.length > 0 &&
      fold(
        `${title} ${few(these.length)} bilgi`,
        these.map((c) => claim(c)),
        "rest",
      );
    const missing = fresh.filter((c) => c.mark === "unknown");
    const older = saysOn(key).filter((c) => c !== lineOn(key));
    const line = lineOn(key);
    const all: Part = [
      known.map((c) => claim(c)),
      some("Bulamadığımız", missing),
      some(
        "Denetimde düşen",
        fresh.filter((c) => c.mark !== "unknown" && fell(c)),
      ),
      some(
        "Önceki bakıştan",
        mine.filter((c) => !fresh.includes(c)),
      ),
      older.length > 0 &&
        fold(
          `Önceki ${older.length === 1 ? "" : `${older.length} `}yorumumuz`,
          older.map((c) => claim(c)),
          "rest",
        ),
    ];
    return html`<section><h3>${name}</h3>${mine.length === 0 && html`<p class="gone">Henüz bakılmadı.</p>`}${line ? [claim(line), fold(`${mine.length} kayıt${missing.length > 0 ? `, ${ofThem(missing.length, "bulunamadı")}` : ""}`, all, "rest")] : all}</section>`;
  };
  /** What people said, by who said it. A question's key says nothing about that: the next version may name it anew. */
  const saidBy = (side: "theirs" | "ours") => w.claims.filter((c) => c.who.startsWith(`${side}:`));
  const told = w.claims.filter(isPersons);
  const notAsked = w.claims.filter(
    (c) => !isPersons(c) && !isReading(c.question) && !questions.has(c.question),
  );
  const asked = (key: string) =>
    team.score.flatMap((p) => p.signals).find((s) => s.key === key)?.customer_question ??
    nameIn(team.stop_rules, key);
  const sayings = (title: string, these: Claim[]) =>
    these.length > 0 &&
    html`<section><h3>${title}</h3>${these.map((c) => html`<p class="asked">${asked(c.question)}</p>${claim(c)}`)}</section>`;
  /** What a later look replaced needs no check any more. */
  const waiting = w.claims.filter((c) => unchecked(c) && current.has(c.id)).length;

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
    const what = l.result?.startsWith("checks")
      ? `${checked.length} bilgi denetledi${bad > 0 ? `, ${bad} tanesini doğrulayamadı` : ""}`
      : `${w.claims.filter(within).length} ${l.result?.startsWith("reading") ? "yorum" : "bilgi"} yazdı`;
    return {
      ...{ at: l.at, done: l.ended_at, who: l.who, what: what + minutes(l.ms) },
      note: l.ended_at === null ? "İşin saati yazılı değil, bu saat buraya konduğu an" : "",
    };
  });
  const byHand = w.states.slice(1).filter(isPersons);
  const steps = [
    { at: w.case.at, who: w.case.who, what: "Dosyayı açtı" },
    ...works,
    ...told.map((c) => ({ at: c.at, who: c.who, what: `Cevap verdi: ${asked(c.question)}` })),
    ...byHand.map((s) => {
      const what =
        s.kind === "closed"
          ? `Dosyayı kapattı: ${nameIn(team.results, s.result)}`
          : `Dosyayı “${nameIn(team.states, s.state)}” durumuna aldı`;
      return { at: s.at, who: s.who, what: s.reason ? `${what}: ${s.reason}` : what };
    }),
  ].toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const history = steps
    .map((step, i) => {
      const { at, who, what, done, note } = { done: null, note: "", ...step };
      const next = steps[i + 1]?.at ?? NEVER;
      const made = w.scores.findLast((s) => s.at >= at && s.at < next);
      const words = [what, made && `Puan ${made.proven} oldu`, note].filter(Boolean).join(". ");
      return { at: Date.parse(done ?? at), shown: done ?? at, who, what: words };
    })
    .toSorted((a, b) => a.at - b.at);

  // ---- the answer ----
  const verdict = !score
    ? "Henüz puanlanmadı"
    : closed && now.result !== null
      ? nameIn(team.results, now.result)
      : (scored.team.words.verdict?.[score.outcome] ?? VERDICT[score.outcome]);
  const asks = signals.find((s) => s.key === score?.asks);
  const stopClaim = claims.get(now?.claim_id ?? "");
  const fields = team.fields.flatMap((f) => w.case.fields[f.key] ?? []);

  /** What the points become with a full answer to today's question, and which answers are needed after it. */
  const becomes = (proven: number, line: number): string => {
    const [now, ...later] = toAsk;
    let points = proven + (now?.brings ?? 0);
    const first = `puan ${points} olur`;
    if (points >= line) return `${first} ve sınırı geçer.`;
    const after: string[] = [];
    for (const q of later) {
      if (points >= line) break;
      points += q.brings;
      after.push(`“${q.signal.customer_question}”`);
    }
    return `${first}. Sınır ${line}, geçmesi için ${few(after.length)} cevap daha gerekir: ${after.join(" ")}`;
  };
  /** A stop rule somebody proved, or a name close to one on a list: what was found, and who was asked and didn't know. */
  const ruleAsked = (key: string | null) => {
    const line = rules.find((a) => a.key === key);
    const unsure = told.findLast((c) => c.question === key && c.value === "unknown");
    return [
      html`<p>${fromList(key) ?? line?.why ?? `${ruleOf(key)?.stops_when}.`}</p>`,
      line && behind(line).map((c) => claim(c)),
      html`<p>Evet derseniz durur, hayır derseniz sürer.</p>`,
      unsure &&
        html`<p class="warn">${person(unsure.who)} bilmediğini söyledi (${dayOf(unsure.at)}). Bilen başka biri evet ya da hayır diyene kadar dosya burada bekler.</p>`,
    ];
  };
  const question =
    score?.outcome === "one_answer" &&
    html`<div class="you"><p class="label">Sizden bir cevap bekliyoruz</p><p class="big">${asks ? asks.customer_question : `${ruleOf(score.asks)?.name}: bu doğru mu?`}</p>${
      asks
        ? html`<p>“${asks.full.when}” derseniz ${becomes(score.proven, score.line)}</p>`
        : ruleAsked(score.asks)
    }</div>`;

  const label = (words: string, inside: Part) =>
    html`<div class="now"><p class="label">${words}</p>${inside}</div>`;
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
  const opening = (goesOn ? (front?.opening ?? []) : []).map((o) => {
    const line = lineOn(o.key);
    if (line) return label(o.name, html`<div class="says">${claim(line)}</div>`);
    const newest = saysOn(o.key).at(-1);
    const why =
      newest && fell(newest) ? "denetçi doğrulamadı" : "dayandığı bir bilgi artık geçerli değil";
    return newest && label(o.name, html`<p class="gone">Geri çekildi: ${why}.</p>`);
  });
  const people = w.claims.filter(
    (c) =>
      front?.contact?.questions.includes(c.question) &&
      current.has(c.id) &&
      c.mark !== "unknown" &&
      c.erased_at === null &&
      !fell(c),
  );
  const looked = w.claims.some((c) => front?.contact?.questions.includes(c.question));
  const isNamed = people.some((c) => c.mark === "sourced" && c.about_person !== null);
  const contact =
    goesOn &&
    front?.contact &&
    label(front.contact.name, [
      !isNamed && html`<p>${looked ? "Bir kişinin adı bulunamadı." : "Henüz bakılmadı."}</p>`,
      people.map((c) => claim(c)),
    ]);

  const firstRules =
    first.length > 0 &&
    label(
      team.front?.rules?.name ?? "",
      first.map((a) => {
        const rule = ruleOf(a.key);
        const words =
          a.answer === "unknown"
            ? `${rule?.name}: bilinmiyor. ${whyOpen(a)}`.trim()
            : (a.why ?? `${rule?.name}: ${ANSWER[a.answer]}`);
        return fold(words, ruleInside(a), "claim");
      }),
    );

  /** The file's own words for a step follow the day. What a person typed may begin with a name, so it stands as it is. */
  const step = (s: WrittenCase["states"][number]) => {
    const words = s.next_step ?? "";
    const own = team.states.find((x) => x.key === s.state)?.next === words;
    if (!s.next_on) return words;
    return own
      ? `${until(s.next_on)} ${words.slice(0, 1).toLocaleLowerCase("tr")}${words.slice(1)}`
      : `${words}, son gün ${day(s.next_on)}`;
  };

  return write(html`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src ${look.live ? "'self'" : "data:"}">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta name="case" content="${w.case.id}">
<title>${w.case.name}, ${team.words.case.toLocaleLowerCase("tr")} dosyası</title><style>${new Html(look.fonts + look.tokens + CSS + (look.live ? FORMS : ""))}</style></head><body>
<header><p>${team.words.team}, ${customer.name}</p><p>${look.live ? html`<a href="/cases">Bütün dosyalar</a>` : `Bu sayfa ${time(w.log.at(-1)?.at ?? w.case.at)} tarihli bir kopya, kendini yenilemez.`}</p></header>
<main>
<h1>${w.case.name}</h1>
<p class="under">${[w.case.address && link(w.case.address), ...fields].filter(Boolean).map((x, i) => [i > 0 && ", ", x])}</p>
<section class="answer">
<h2>${verdict}</h2>
${score && html`<p class="big">Kanıtlayabildiğimiz puan ${score.proven}, sınır ${score.line}.${score.possible > score.proven && ` Açık kalan sorular en çok ${score.possible - score.proven} puan ekler.`}</p>`}
${now?.stop_rule && html`<p><b>${nameIn(scored.team.stop_rules, now.stop_rule)}.</b> ${fromList(now.stop_rule) ?? `${ruleOf(now.stop_rule)?.stops_when}.`}</p>${stopClaim && claim(stopClaim)}`}
${closedBy}
${question}
${opening}
${score && events.length > 0 && html`<div class="now"><p class="label">Neden şimdi</p>${happened.length > 0 ? [...new Set(happened)].map((c) => claim(c)) : nothingNew}</div>`}
${firstRules}
${contact}
${
  goesOn &&
  lookUp.length > 0 &&
  label(
    "İlk mesajdan önce siz bakın",
    lookUp.map(
      (a) =>
        html`<p>${ruleOf(a.key)?.name}: “${w.case.name}” adını ${link(ruleOf(a.key)?.look_up ?? "")} adresinde arayın, bir dakika sürer.</p>`,
    ),
  )
}
${now && !closed && label("Sıradaki adım", html`<p>${step(now)}.${now.owner && ` Sorumlu: ${person(now.owner)}`}</p>`)}
</section>
${
  open.length > 0 &&
  html`<section class="unknown"><p class="label">Karar verirken bilin</p>${open.map((a) =>
    fold(
      `“${ruleOf(a.key)?.name ?? a.key}”: bu durdurma kuralına cevap bulunamadı. ${whyOpen(a)}`,
      ruleInside(a),
    ),
  )}</section>`
}
${
  score &&
  html`<section class="score"><h2>Puan</h2>${score.test && html`<p class="warn">Bu puanda bir deneme cevabı var. Gerçek bir cevap değil.</p>`}
${parts}
<p class="total"><span class="name">Toplam</span><span class="bar"><span class="open" style="inline-size:${score.possible}%"></span><span class="full" style="inline-size:${score.proven}%"></span><span class="line" style="inset-inline-start:${score.line}%"></span></span><b>${answers.every((a) => a.kind === "rule" || a.answer === "unknown") ? unknown : score.proven} / 100</b></p>
<p class="key"><span class="full"></span> kanıtlı <span class="open"></span> bilinmiyor <span class="line"></span> sınır, ${score.line}</p>
${otherRules}</section>`
}
<section class="file"><h2>Dosya</h2>${waiting > 0 && html`<p class="warn">${waiting} bilgiyi henüz kimse denetlemedi. Yanlarında yazıyor.</p>`}
${team.file_parts.map((p) => partOf(p.key, p.name))}
${
  notAsked.length > 0 &&
  html`<section><h3>Artık sorulmayan sorulardan</h3>${fold(
    `${notAsked.length} kayıt`,
    notAsked.map((c) => claim(c)),
    "rest",
  )}</section>`
}
${sayings("Sizin söyledikleriniz", saidBy("theirs"))}
${sayings("newworker’ın ekledikleri", saidBy("ours"))}</section>
<section class="history">${fold(
    `Geçmiş: ${history.length} adım`,
    html`<ol>${history.map((h) => html`<li><time>${time(h.shown)}</time><span>${person(h.who)}</span><span>${h.what}</span></li>`)}</ol>`,
    "rest",
  )}</section>
</main></body></html>
`);
}

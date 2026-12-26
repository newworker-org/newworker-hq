// One company's page: the summary a decision is made from, and under it every finding, the score as a sum, every question
// and every place. All of it is made from the facts of the case (facts.ts) by the words of the team's file.

import { isPerson } from "../../customer/current.js";
import type { Signal } from "../../customer/forms.js";
import { groundOf } from "../../customer/grades.js";
import { stepOf } from "../../customer/reading.js";
import { againstRule, FELL } from "../../customer/views.js";
import type { PlaceState } from "../../customer/work/evidence.js";
import { hostOf } from "../../customer/work/host.js";
import { stageOf } from "../../customer/work/line.js";
import { levelsOf } from "../../customer/work/settings.js";
import { reasonAlone } from "../../customer/work/words.js";
import { waiting } from "./approvals.js";
import {
  type AnswerRow,
  type CaseRow,
  type ClaimRow,
  evidenceIn,
  type Facts,
  factsOf,
  holds,
  nosOf,
  type PageRow,
  pagesOf,
  placesSeen,
  writersOwn,
} from "./facts.js";
import { measured } from "./gates.js";
import { namesOf } from "./names.js";
import { answeredGates, runRow, runsBy } from "./runs.js";
import { refOf, type Team } from "./teams.js";
import type { WorkTx } from "./tx.js";

const HELD: Record<string, string> = {
  no_claim: "Dayanacağı bir bulgu gösterilmedi",
  guess: "Bir yoruma dayanıyor, kaynağı yok",
  failed_check: "Dayandığı bulgu denetimde doğrulanmadı",
  cannot_open: "Denetçi kaynağını açamadı",
  too_old: "Dayandığı bilgi eskidi",
  not_yet: "Dayandığı olay daha olmadı",
  replaced: "Dayandığı bulgunun yerini yenisi aldı",
  fell_with: "Aynı olaya dayanan başka bir yanıt düştü",
  weak_grade: "Dayanağı tek başına zayıf",
};
/** Why the points don't count, in words. Where the ground is weak, what makes it weak stands with it. */
function heldBackOf(f: Facts, a: AnswerRow): string | null {
  if (!a.held_back) return null;
  const words = HELD[a.held_back] ?? null;
  if (a.held_back !== "weak_grade") return words;
  const why = f.claims
    .filter((c) => a.claims.includes(c.id))
    .map((c) => groundOf(gradesOf(c), c.same_text_as?.length ?? 0))
    .find((w) => w !== null);
  return why ? `${words}: ${why}` : words;
}
const gradesOf = (c: ClaimRow) => ({ source: c.source_grade, fact: c.fact_grade });

/** The parts of the newest score with their sums. */
export function partsOf(f: Facts) {
  return f.team.file.team.score.map((p) => {
    const mine = f.answers.filter((a) => a.kind === "signal" && a.part === p.key);
    const add = (of: (a: AnswerRow) => number) => mine.reduce((n, a) => n + of(a), 0);
    return {
      ...{ key: p.key, name: p.name, of: p.points },
      ...{ points: add((a) => a.proven), possible: add((a) => a.possible) },
    };
  });
}

/** What the writer said about one thing, with the numbers of what it rests on. */
function written(f: Facts, key: string | undefined) {
  const c = key === undefined ? undefined : f.reading.get(key);
  return c ? { text: c.text, claims: restsOn(f, c) } : null;
}
const restsOn = (f: Facts, c: ClaimRow) =>
  nosOf(
    f,
    f.ties.filter((t) => t.kind === "rests_on" && t.from_claim === c.id).map((t) => t.to_claim),
  );

/** A reason shorter than this is an answer to a question the reader doesn't see. */
const MIN_WORDS = 4;
/** The three lines a decision needs beside the verdict. Where the writer left one out, the score says it. */
export function briefOf(f: Facts) {
  const { front, score } = f.team.file.team;
  const signals = new Map(score.flatMap((p) => p.signals).map((s) => [s.key, s]));
  const line = (a: AnswerRow) => {
    // "Yerinde duruyor" says nothing without its question: then the finding under it speaks, or the question itself.
    const why = reasonAlone(a.why ?? "");
    const under = f.claims.find((c) => a.claims.includes(c.id) && !fell(c));
    const says = why.split(/\s+/).length >= MIN_WORDS ? why : null;
    return {
      text: says ?? under?.text ?? (why || (signals.get(a.key)?.ask ?? a.key)),
      claims: nosOf(f, a.claims),
    };
  };
  const mine = f.answers.filter((a) => a.kind === "signal");
  const rule = f.answers.find((a) => a.kind === "rule" && a.answer === "yes");
  const own = (front?.brief?.reasons ?? []).flatMap((k) => written(f, k) ?? []);
  const best = mine
    .filter((a) => a.proven > 0)
    .toSorted((a, b) => b.proven - a.proven)
    .map(line);
  const worst = mine
    .filter((a) => a.answer === "none" && a.why)
    .toSorted(
      (a, b) => (signals.get(b.key)?.full.points ?? 0) - (signals.get(a.key)?.full.points ?? 0),
    )
    .map(line);
  const open = mine
    .filter((a) => a.possible > a.proven)
    .toSorted((a, b) => b.possible - b.proven - (a.possible - a.proven))[0];
  const openAsk = open && signals.get(open.key);
  // What the case against hangs on comes first while the case waits for exactly that. Points don't hang on it.
  const asked = againstRule(f.team.file);
  const theirs =
    asked && f.scores.at(-1)?.asks === asked.key
      ? f.answers.find((a) => a.kind === "rule" && a.key === asked.key)?.why
      : null;
  // What would settle the case against, when no signal is open any more.
  const settles = written(f, front?.brief?.unknown)?.text ?? null;
  return {
    verdict: written(f, front?.reason?.line)?.text ?? (rule ? line(rule).text : null),
    reasons: (own.length > 0 ? own : rule ? [line(rule)] : best).slice(0, 3),
    against: written(f, front?.brief?.against) ?? worst[0] ?? null,
    unknown: theirs
      ? { text: theirs, points: null }
      : open && openAsk
        ? {
            text: openAsk.customer_question ?? openAsk.ask,
            points: open.possible - open.proven,
          }
        : settles
          ? { text: settles, points: null }
          : null,
  };
}

/** Every one of these findings still stands: it held in its check, a person said it, or it is a guess whose ground holds. */
function stand(f: Facts, nos: readonly number[]): boolean {
  const live = new Map(f.claims.map((c) => [c.no, c]));
  return (
    nos.length > 0 &&
    nos.every((no) => {
      const c = live.get(no);
      return c !== undefined && (c.mark === "guess" ? c.grounded && !fell(c) : holds(c));
    })
  );
}
const fell = (c: ClaimRow) => c.verdict === "does_not_hold" || c.verdict === "cannot_open";

export function adviceOf(f: Facts) {
  const { front, services } = f.team.file.team;
  const brief = front?.brief;
  // Whom to talk to is said only when the finding held. An unchecked name is no contact.
  const [name, title] = (front?.contact?.questions ?? []).map((q) =>
    f.claims.findLast((c) => c.question === q && c.value && holds(c)),
  );
  const nameOf = (k: string | null) => services?.find((s) => s.key === k)?.name ?? null;
  const known = new Set(f.claims.map((c) => c.no));
  const on = (claims: readonly number[]) => claims.filter((n) => known.has(n));
  const face = (i: Facts["ideas"][number]) => ({
    ...{ text: i.text, service: nameOf(i.service), claims: on(i.claims) },
  });
  const kept = f.ideas.filter((i) => i.state === "kept");
  const ideas = kept
    .filter((i) => stand(f, i.claims))
    .map((i) => ({ ...face(i), because: i.because, couldBreak: i.could_break }));
  const lost = kept
    .filter((i) => !stand(f, i.claims))
    .map((i) => {
      const gone = i.claims.filter((n) => !stand(f, [n]));
      return { ...face(i), why: `Dayandığı bulgu düştü: ${gone.join(", ")}.` };
    });
  const refused = f.ideas
    .filter((i) => i.state === "refused")
    .map((i) => ({ ...face(i), why: i.fell_at ? `${FELL[i.fell_at]}: ${i.why}` : i.why }));
  /** A line of the writer that still has its ground. */
  const solid = (key: string | undefined) => {
    const line = written(f, key);
    return line && stand(f, line.claims) ? line : null;
  };
  const service = solid(brief?.service)?.text ?? ideas[0]?.service ?? null;
  const opening = solid(brief?.opening)?.text ?? null;
  const steps = (brief?.steps ?? []).flatMap((key) => {
    const line = solid(key);
    const by = stepOf(f.reading.get(key)?.basis ?? null);
    return line ? [{ what: line.text, who: by?.who ?? null, when: by?.when ?? null }] : [];
  });
  const [budget, today] = [solid(brief?.budget), solid(brief?.today)];
  if (!service && !opening && !name && f.ideas.length === 0 && steps.length === 0) return null;
  return {
    ...{ service, opening },
    contact: name
      ? {
          ...{ name: name.value ?? "", title: title?.value ?? "" },
          claims: [name.no, ...(title ? [title.no] : [])],
        }
      : null,
    ...(steps.length > 0 ? { steps } : {}),
    ...(brief?.budget ? { budget } : {}),
    ...(brief?.today ? { today } : {}),
    ...(f.ideas.length > 0 ? { ideas, refused: [...lost, ...refused] } : {}),
  };
}

const newest = (f: Facts) => f.scores.at(-1) ?? null;
export const scoreFace = (f: Facts) => {
  const z = newest(f);
  return z && { value: z.proven, possible: z.possible, line: z.line, parts: partsOf(f) };
};
/** A finished file has findings that were checked and the lines of the writer. */
export const hasReport = (f: Facts) =>
  writersOwn(f).length > 0 && f.scores.some((z) => z.stage === "file");

export async function wholeCase(tx: WorkTx, team: Team, row: CaseRow) {
  const f = await factsOf(tx, team, row);
  const names = await namesOf(tx);
  const runs = await runsBy(tx, { team, caseId: row.id }, { limit: 20, offset: 0 });
  const [last] = runs;
  const [waits] = await waiting(tx, { team, caseId: row.id });
  const { state } = row;
  const gates = measured(f, last ?? null, last ? await answeredGates(tx, last.id) : [], names);
  const brief = briefOf(f);
  return {
    ...{ ...row.face, team: refOf(team), address: row.address, otherNames: row.other_names },
    ...{ openedAt: row.at, openedBy: names(row.who).name },
    lookedAt: runs.map((r) => r.ended ?? r.started).find((at) => at !== null) ?? null,
    stage: stageOf(team.file.team, team.stages, {
      ...{ state: state.state, part: last?.part ?? null, atWork: last?.state === "running" },
    }),
    ...{ waits: waits ?? null, outcome: newest(f)?.outcome ?? null, ...brief },
    ...{ advice: adviceOf(f), score: scoreFace(f), gates: [...gates.values()] },
    evidence: evidenceIn(f),
    runs: runs.map((r) => runRow(team, r, names)),
    hasReport: hasReport(f),
  };
}

// ---------- the findings ----------
const isThere = (c: ClaimRow) => c.mark === "sourced" && !c.absent;

/**
 * How sure a finding is, 1 to 6, by what was done with it: 1 a second source confirms it, 2 the checker saw it on the page,
 * 3 nobody has checked it, 4 another finding says the opposite, 5 it fell in its check, 6 its page could not be opened.
 */
function certaintyOf(f: Facts, c: ClaimRow, against: readonly number[]): number | null {
  if (!isThere(c)) return null;
  // The checker's own grade counts, but for one the case speaks against by now.
  if (c.verdict === "holds" && c.fact_grade !== null)
    return against.length > 0 && c.fact_grade < 4 ? 4 : c.fact_grade;
  if (c.verdict === "does_not_hold") return 5;
  if (c.verdict === "cannot_open") return 6;
  if (against.length > 0) return 4;
  if (!holds(c)) return 3;
  const confirms = f.ties.some(
    (t) =>
      t.kind === "confirms" &&
      (t.from_claim === c.id || t.to_claim === c.id) &&
      f.claims.some(
        (o) => o.id === (t.from_claim === c.id ? t.to_claim : t.from_claim) && holds(o),
      ),
  );
  return confirms ? 1 : 2;
}

export function claimsShown(f: Facts) {
  const { team } = f.team.file;
  const questions = new Map(team.questions.map((q) => [q.key, q]));
  const signals = new Map(team.score.flatMap((p) => p.signals).map((s) => [s.key, s.ask]));
  const parts = new Map(team.file_parts.map((p) => [p.key, p.name]));
  const rules = new Map(team.stop_rules.map((r) => [r.key, r.name]));
  const families = placesSeen(f);
  const placeOfClaim = new Map(
    families.flatMap((x) => x.places.flatMap((p) => p.claims.map((c) => [c.id, p.place] as const))),
  );
  const carries = (id: string) =>
    f.answers
      .filter(
        (a) => a.claims.includes(id) && (a.kind === "rule" ? a.answer === "yes" : a.proven > 0),
      )
      .map((a) =>
        a.kind === "rule"
          ? (rules.get(a.key) ?? a.key)
          : `${team.score.find((p) => p.key === a.part)?.name ?? ""} · ${signals.get(a.key) ?? a.key}`,
      );
  return f.claims.map((c) => {
    const q = questions.get(c.question);
    const place = placeOfClaim.get(c.id);
    const against = nosOf(
      f,
      f.ties
        .filter((t) => t.kind === "conflicts" && (t.from_claim === c.id || t.to_claim === c.id))
        .map((t) => (t.from_claim === c.id ? t.to_claim : t.from_claim)),
    );
    const said = isPerson(c.who);
    const looked = c.looked_at?.length ?? 0;
    const part = q?.part ?? team.file_parts[0]?.key ?? "";
    return {
      ...{ no: c.no, text: c.text, mark: c.mark, quote: c.quote, against },
      part: { key: part, name: parts.get(part) ?? part },
      question: q
        ? { key: q.key, ask: q.ask }
        : signals.has(c.question)
          ? { key: c.question, ask: signals.get(c.question) ?? "" }
          : null,
      check: said ? ("holds" as const) : (c.verdict ?? "unchecked"),
      because: said
        ? "Bunu şirketinizden biri söyledi."
        : c.refuted_by
          ? `${c.refuted_by} bunun yanlış olduğunu bildirdi: ${c.saw ?? ""}`
          : c.mark === "sourced" && !c.absent
            ? [
                c.saw,
                groundOf(c.verdict === "holds" ? gradesOf(c) : null, c.same_text_as?.length ?? 0),
              ]
                .filter(Boolean)
                .join(" ") || null
            : (c.basis ??
              (looked > 0
                ? `${looked} sayfaya bakıldı, ${c.absent ? "yok" : "bulunamadı"}.`
                : c.saw)),
      source:
        c.source_address === null
          ? null
          : {
              ...{
                name: c.source_title ?? hostOf(c.source_address) ?? "",
                address: c.source_address,
              },
              kind: place?.name ?? "Web sayfası",
              ...{
                publishedOn: c.source_date,
                readOn: c.read_on,
                grade: c.source_grade ?? place?.grade ?? null,
              },
            },
      certainty: certaintyOf(f, c, against),
      event: c.event
        ? {
            name: team.events.find((e) => e.key === c.event)?.name ?? c.event,
            on: c.happened_on,
          }
        : null,
      carries: carries(c.id),
    };
  });
}

export function caseClaims(f: Facts) {
  const claims = claimsShown(f);
  const parts = f.team.file.team.file_parts
    .map((p) => ({
      key: p.key,
      name: p.name,
      n: claims.filter((c) => c.part.key === p.key).length,
    }))
    .filter((p) => p.n > 0);
  return { parts, claims };
}

// ---------- the score ----------
export function caseScore(f: Facts) {
  const { team } = f.team.file;
  const z = newest(f);
  const line = z?.line ?? team.limits.line;
  const answer = (kind: "signal" | "rule", key: string) =>
    f.answers.find((a) => a.kind === kind && a.key === key);
  const sums = new Map(partsOf(f).map((p) => [p.key, p]));
  return {
    ...{ line, value: z?.proven ?? 0, possible: z?.possible ?? 100 },
    parts: team.score.map((p) => ({
      ...{ key: p.key, name: p.name, of: p.points },
      ...{
        points: sums.get(p.key)?.points ?? 0,
        possible: z ? (sums.get(p.key)?.possible ?? 0) : p.points,
      },
      signals: p.signals.map((s) => {
        const a = answer("signal", s.key);
        return {
          ...{ key: s.key, ask: s.ask, of: s.full.points, levels: levelsOf(s) },
          ...{ points: a?.proven ?? 0, possible: a ? a.possible : s.full.points },
          answer: (a?.answer ?? "unknown") as "full" | "half" | "none" | "unknown",
          because: a?.why ?? null,
          heldBack: a ? heldBackOf(f, a) : null,
          claims: nosOf(f, a?.claims ?? []),
        };
      }),
    })),
    rules: team.stop_rules
      .filter((r) => r.active)
      .map((r) => {
        const a = answer("rule", r.key);
        return {
          ...{ key: r.key, name: r.name, when: r.stops_when },
          answer: (a?.answer ?? "unknown") as "yes" | "no" | "unknown",
          because: a?.why ?? null,
          effect: r.modes[f.row.mode] ?? null,
          claims: nosOf(f, a?.claims ?? []),
        };
      }),
    moves: z ? movesOf(f, z) : [],
  };
}

/** The single answers that would change the most: up while the case is under the line, down while it is over. */
function movesOf(f: Facts, z: { proven: number; line: number }) {
  const signals = f.team.file.team.score.flatMap((p) => p.signals);
  const over = z.proven >= z.line;
  const moves = signals.flatMap((s: Signal) => {
    const a = f.answers.find((x) => x.kind === "signal" && x.key === s.key);
    const has = a?.proven ?? 0;
    const name = s.ask.replace(/\?$/, "");
    if (over)
      return has > 0
        ? [
            {
              text: `“${name}” yanıtı yanlış çıkarsa`,
              points: -has,
              crosses: z.proven - has < z.line,
            },
          ]
        : [];
    const more = s.full.points - has;
    if (more <= 0) return [];
    const why =
      a?.answer === "half" ? "tam olursa" : a?.answer === "none" ? "değişirse" : "bilinirse";
    return [{ text: `“${name}” yanıtı ${why}`, points: more, crosses: z.proven + more >= z.line }];
  });
  // The smallest step that is enough comes first. Then the largest of those that are not.
  return moves
    .toSorted(
      (a, b) =>
        Number(b.crosses) - Number(a.crosses) ||
        (a.crosses
          ? Math.abs(a.points) - Math.abs(b.points)
          : Math.abs(b.points) - Math.abs(a.points)),
    )
    .slice(0, 5);
}

// ---------- the questions ----------
export function caseQuestions(f: Facts) {
  const { team } = f.team.file;
  const asked = new Set(f.every.map((c) => c.question));
  const parts = team.file_parts.map((p) => ({
    ...{ key: p.key, name: p.name },
    questions: team.questions
      .filter((q) => q.part === p.key && (q.on !== false || asked.has(q.key)))
      .map((q) => {
        const mine = f.claims.filter((c) => c.question === q.key);
        const good = mine.filter((c) => c.mark === "sourced" && holds(c));
        const some = mine.filter((c) => c.mark !== "unknown" && c.verdict !== "does_not_hold");
        const state = q.needs
          ? "company"
          : good.length > 0
            ? "answered"
            : some.length > 0
              ? "partly"
              : mine.length > 0
                ? "not_found"
                : "not_asked";
        const best = good.at(-1) ?? some.at(-1) ?? mine.at(-1);
        return {
          ...{ key: q.key, ask: q.ask, must: q.must, state: state as "answered" },
          answer: best?.text ?? null,
          claims: mine.map((c) => c.no),
          answeredOn: best ? (best.read_on ?? best.at.slice(0, 10)) : null,
          freshDays: q.fresh_days === "always" ? null : q.fresh_days,
        };
      }),
  }));
  // What only the customer can say of a signal stands with the part its questions feed, or with the first.
  for (const s of team.score.flatMap((p) => p.signals)) {
    if (!s.customer_question) continue;
    const home = team.questions.find((q) => q.feeds.includes(s.key))?.part ?? parts[0]?.key;
    const theirs = f.claims.filter((c) => c.question === s.key && isPerson(c.who));
    const last = theirs.at(-1);
    parts
      .find((p) => p.key === home)
      ?.questions.push({
        ...{ key: s.key, ask: s.customer_question, must: false, freshDays: null },
        state: (last && last.value !== "unknown" ? "answered" : "company") as "answered",
        ...{ answer: last?.text ?? null, claims: theirs.map((c) => c.no) },
        answeredOn: last?.at.slice(0, 10) ?? null,
      });
  }
  return { parts: parts.filter((p) => p.questions.length > 0) };
}

// ---------- the places ----------
const SHUT: Record<string, string> = {
  ...{
    terms: "Site, kullanım koşullarında programlara izin vermiyor",
    ask: "Site önce izin istiyor",
  },
  ...{ closed: "Bu siteyi programlara kapattık", robots: "Site programlara kapalı" },
  ...{ robots_unread: "Sitenin izin dosyası okunamadı", address: "Adres açılamaz" },
  ...{ network: "Site yanıt vermedi", time: "Site çok yavaştı", stopped: "Çalışma durdu" },
  ...{ needs_browser: "Sayfa yalnız tarayıcıda açılıyor", no_words: "Sayfada yazı yok" },
  ...{ not_a_page: "Bir sayfa değil", picture: "Yalnız resim var" },
};
/** Why a place wasn't read, where neither its pages nor an agent say it. */
const WHY: Record<PlaceState, string | null> = {
  read: null,
  not_there: "Sayfasına bakıldı, bu konuda bir şey yok",
  shut: "Site programlara izin vermiyor",
  did_not_open: "Sayfa açılmadı",
  person: "Buna yalnız bir insan bakabilir",
  not_needed: "Bu iş için gerekmiyor",
  not_reached: "Çalışma buraya gelmeden bitti",
};
const PAGE_STATE: Record<string, "read" | "part" | "shut" | "failed" | "empty"> = {
  ...{
    content: "read",
    part: "part",
    shut: "shut",
    refused: "shut",
    failed: "failed",
    empty: "empty",
  },
};

export function casePlaces(f: Facts) {
  const seen = placesSeen(f);
  const placeOfPage = new Map<PageRow, string>(
    seen.flatMap((x) => x.places.flatMap((p) => p.pages.map((g) => [g, p.place.name] as const))),
  );
  const claimsOf = (address: string) => f.claims.filter((c) => c.source_address === address).length;
  const pages = pagesOf(f).all;
  return {
    families: seen.map(({ family, places }) => ({
      ...{ key: family.key, name: family.name },
      places: places.map((p) => {
        const last = p.pages.at(-1);
        const told = f.told.get(p.place.key);
        const isShut = p.state === "shut" || p.state === "did_not_open";
        return {
          ...{ key: p.place.key, name: p.place.name, state: p.state },
          reason:
            // Where the team's file says why a place is closed to us, that is the better reason.
            (isShut && last?.why && p.place.access === "open" ? SHUT[last.why] : undefined) ??
            (p.state === "read"
              ? null
              : ((told && told.state === p.state ? told.reason : null) ??
                p.place.reason ??
                (p.place.on === false ? "Ayarlarınızda kapalı" : WHY[p.state]))),
          pages: new Set(
            p.pages.filter((g) => PAGE_STATE[g.opened] === "read").map((g) => g.address),
          ).size,
          ...{ claims: p.claims.length, on: last?.on ?? null },
        };
      }),
    })),
    pages: pages.map((p) => ({
      ...{ address: p.address, host: hostOf(p.address) ?? "", title: p.title, on: p.on },
      place: placeOfPage.get(p) ?? null,
      state: PAGE_STATE[p.opened] ?? "failed",
      claims: claimsOf(p.address),
    })),
  };
}

// Task C1.2: a customer's face of the service. For Sahip and Üye no answer carries USD, an H or F area (`us_only`),
// a phase, our reports on them or exam answers. "Onlar" is a true view as: one of us sends `x-hq-view: owner` or
// `member` and the service answers exactly as it would for that role.
//
// It is an allow list, so it fails closed. A customer reads only the paths in FACE, each answer passed through its
// scrub; every other path, and every write, answers 403 not_allowed. A new route is closed to them until it is
// listed here. The database still holds the wall (0052); this keeps our side's things out of their answers.
// Their own door's calls (sign-in, sign-out, the Sahip's invitation; C2.2) are listed in DOOR below, and only those.
//
// Who is a customer here:
//   - a person whose role is `customer` (their own door is C2; our door refuses them today). Their Brain and role
//     come from the members table, never from the address.
//   - one of us with the view header: the Brain is the one in the address.

import { MEMBER_ROLES, type MemberRole } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
import type { AskerView } from "../data/answer.js";
import { type Hidden as HiddenOfBrain, OUR_ORIGINS } from "../data/face.js";
import type { Data } from "../data/index.js";
import { seesMoney } from "./money-role.js";
import type { SignedIn } from "./sign-in.js";

/** The header the screen's "Onlar" switch sends with each read of the Brain it shows. */
export const VIEW_HEADER = "x-hq-view";

/** Who the service answers as: us, or a customer of one Brain in one role. */
export type Viewer =
  | { side: "us" }
  | {
      side: "customer";
      role: MemberRole;
      /** The Brain of a real customer's membership; null for "Onlar", where the address names it. */
      slug: string | null;
      /** The areas left out of their answers (H, F), and the sheets' view without them. Set once the Brain is known. */
      hide: string[];
      view: AskerView;
    };

const US: Viewer = { side: "us" };

/** A customer's view before their Brain is known: no area at all. */
const NOTHING: AskerView = { level: 0, sections: [] };

/** Money (C10) for this request: only our people, and never while they look as a customer. */
export function moneyOf(c: Context<SignedIn>): boolean {
  return c.get("viewer").side === "us" && seesMoney(c.get("person").role);
}

/** The areas a read leaves out for this request: none for us, H and F for a customer (data/face.ts). */
export function hideOf(c: Context<SignedIn>): string[] {
  const viewer = c.get("viewer");
  return viewer.side === "us" ? [] : viewer.hide;
}

/** The sheets' view for this request (data/sheets.ts): null for us (the whole Brain), every other area for a customer. */
export function viewOf(c: Context<SignedIn>): AskerView | null {
  const viewer = c.get("viewer");
  return viewer.side === "us" ? null : viewer.view;
}

/** What of one Brain only we see (data/face.ts). */
type Hidden = Pick<HiddenOfBrain, "codes" | "ids" | "people">;

/**
 * C2.3: the fields that name a person ({ id, name }). One of us (anyone who is not a member of their Brain) reads
 * "newworker", as `written_by` and Kurallar already do: our people's names never reach a customer.
 */
const WHO_KEYS = new Set([
  "by",
  "asked_by",
  "started_by",
  "ended_by",
  "created_by",
  "made_by",
  "person",
]);
/** No person: the id of "newworker" in a customer's reply. */
export const US_ID = "00000000-0000-0000-0000-000000000000";
const isWho = (v: Json): v is { id: string; name: string } =>
  isObj(v) && Object.keys(v).length === 2 && typeof v.id === "string" && typeof v.name === "string";
type Json = unknown;
type Obj = Record<string, Json>;
/** A scrubbed answer, or null for 404: the thing asked for is ours only. */
type Scrub = (body: Obj, hidden: Hidden) => Obj | null;

const isObj = (v: Json): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** The area of a question code: its letters ("H2" is in H). */
const areaOfQuestion = (code: string) => /^([A-Za-z]+)\d*$/.exec(code)?.[1] ?? code;

/** An object that is, or stands for, something only we see. */
function isHidden(v: Json, h: Hidden): boolean {
  if (!isObj(v)) return false;
  for (const key of ["id", "claim_id", "thing_id"]) {
    const id = v[key];
    if (typeof id === "string" && h.ids.has(id)) return true;
  }
  if (typeof v.section_code === "string" && h.codes.has(v.section_code)) return true;
  if (typeof v.question_code === "string" && h.codes.has(areaOfQuestion(v.question_code))) {
    return true;
  }
  return false;
}

/** An element of a list that is hidden, or that points straight at something hidden (a tie's other end). */
const dropsFromList = (v: Json, h: Hidden) =>
  (typeof v === "string" && h.ids.has(v)) ||
  isHidden(v, h) ||
  (isObj(v) && Object.values(v).some((x) => isHidden(x, h)));

/**
 * The general scrub: anywhere in the answer, a list loses what is hidden, and a field that holds a hidden thing or
 * a hidden id becomes null.
 */
function clean(v: Json, h: Hidden): Json {
  if (Array.isArray(v)) return v.filter((x) => !dropsFromList(x, h)).map((x) => clean(x, h));
  if (!isObj(v)) return v;
  const out: Obj = {};
  for (const [key, x] of Object.entries(v)) {
    if (WHO_KEYS.has(key) && isWho(x) && !h.people.has(x.id)) {
      out[key] = { id: US_ID, name: "newworker" };
      continue;
    }
    out[key] = isHidden(x, h) || (typeof x === "string" && h.ids.has(x)) ? null : clean(x, h);
  }
  return out;
}

const plain: Scrub = (body, h) => clean(body, h) as Obj;

/** GET /me: their person; never our own Brain. */
const me: Scrub = (body) => ({ ...body, own_brain: null });

/**
 * A Brain's card without a phase, the gate's next step, Bekleyen, our health word, our level-3 switch or who of us
 * asked for its erase.
 */
function card(brain: Json): Json {
  if (!isObj(brain)) return brain;
  const {
    next_step: _step,
    health: _health,
    waiting: _waiting,
    // Contract line F3.6: our clashes and our day.
    clashes: _clashes,
    today: _today,
    hold_level3: _hold,
    // Contract list 7, line 16: the founder of ours who asked for the erase.
    delete_asked: _asked,
    // Contract line F3.2: our prospect link and its opens are not theirs.
    share: _share,
    ...rest
  } = brain;
  return { ...rest, phase: null };
}

/** GET /brains/:slug: the card, and only the areas they see. */
const brainPage: Scrub = (body, h) => {
  const sections = Array.isArray(body.sections)
    ? body.sections.filter((s) => !(isObj(s) && typeof s.code === "string" && h.codes.has(s.code)))
    : body.sections;
  // The summary is our words about them.
  return { ...body, brain: card(body.brain), summary: null, sections };
};

/** GET /brains/:slug/map: as the screen's forView ("their") draws it, worked out here, with no phase. */
const map: Scrub = (body, h) => {
  const sections = (body.sections as Obj[]).filter((s) => !h.codes.has(s.code as string));
  const things = (body.things as Obj[]).filter((t) => !isHidden(t, h));
  const kept = new Set(things.map((t) => t.id as string));
  const ties = (body.ties as Obj[]).filter(
    (t) => kept.has(t.a as string) && kept.has(t.b as string),
  );
  const restTies = (body.rest_ties as Obj[] | undefined)?.filter(
    (t) =>
      !h.codes.has(t.section_code as string) &&
      ((t.a as string).startsWith("rest:")
        ? !h.codes.has((t.a as string).slice(5))
        : kept.has(t.a as string)),
  );
  const holes = (body.holes as Obj[]).filter((x) => !isHidden(x, h));
  const sum = (list: Obj[], key: string) => list.reduce((n, x) => n + (x[key] as number), 0);
  return {
    ...body,
    brain: { ...(body.brain as Obj), phase: null },
    sections,
    things,
    ties,
    ...(restTies ? { rest_ties: restTies } : {}),
    holes,
    total: {
      claims: sum(sections, "claims"),
      ties: sum(ties, "n") + sum(restTies ?? [], "n"),
      holes: sum(sections, "holes"),
    },
  };
};

/** GET things/:id: no report of ours on it, and only what they see. */
const thing: Scrub = (body, h) =>
  isHidden(body.thing, h) ? null : (clean({ ...body, report: null }, h) as Obj);

/** GET claims/:id: a fact in an area only we see is not there for them; "mine" is about the asker, not the role. */
const claim: Scrub = (body, h) => {
  if (!isObj(body.claim) || isHidden(body.claim, h)) return null;
  const { mine: _mine, ...rest } = body.claim;
  // A source that is not theirs takes its words with it: the passage and the quote were read from it.
  const fromHidden = isHidden(rest.source, h);
  const claim = fromHidden ? { ...rest, source: null, passage: null, quote: null } : rest;
  return clean({ ...body, claim }, h) as Obj;
};

/** A topic's facts on the Map: also without our Bekleyen and clash marks (as the card's `waiting`). */
const OURS_ONLY_FLAGS = new Set(["waiting", "clash"]);
const mapFacts: Scrub = (body, h) => {
  const out = clean(body, h) as Obj;
  const facts = Array.isArray(out.facts) ? out.facts : [];
  return {
    ...out,
    facts: facts.map((f) =>
      isObj(f) && Array.isArray(f.flags)
        ? {
            ...f,
            flags: f.flags.filter((x) => !OURS_ONLY_FLAGS.has(x as string)),
            // A source we made (data/face.ts, OUR_ORIGINS) is not named, not even by its kind.
            source:
              isObj(f.source) && OUR_ORIGINS.includes(f.source.origin as string) ? null : f.source,
          }
        : f,
    ),
  };
};

/**
 * A team's jobs: no link to a report of ours. Contract list 7, line 8: a job whose subject is a record of ours (a page
 * we fetched, a note we typed) keeps its line, without the subject. It goes first, so clean() never drops the job.
 */
const jobs: Scrub = (body, h) => {
  const list = Array.isArray(body.jobs) ? body.jobs : [];
  const bare = list.map((j) => (isObj(j) && isHidden(j.subject, h) ? { ...j, subject: null } : j));
  const out = clean({ ...body, jobs: bare }, h) as Obj;
  const kept = Array.isArray(out.jobs) ? out.jobs : [];
  return { ...out, jobs: kept.map((j) => (isObj(j) ? { ...j, result: null } : j)) };
};

/**
 * Raporlar (P.1): the route already leaves out "Bizim görüşümüz" and every report above their level; this holds it
 * again, and keeps only number, kind, date, title and PDF of each. The read of one scope's editions is ours: 404.
 */
const THEIR_KINDS = new Set(["guest", "first"]);
/** The words of a lead that rests on a fact only we see, as a customer gets it (api.md, "A customer's face"). */
export const HIDDEN_LEAD = "—";
const reportList: Scrub = (body) => {
  if (!Array.isArray(body.reports)) return null;
  return {
    made: body.made,
    reports: body.reports
      .filter((r) => isObj(r) && THEIR_KINDS.has(r.kind as string))
      .map((r) => {
        const { id, number, kind, written_at, title, frozen, pdf, printing, topic, headline } =
          r as Obj;
        // D-R2 (0090): topic and headline too; a headline resting on a fact only we see is empty already (the read).
        return { id, number, kind, written_at, title, frozen, pdf, printing, topic, headline };
      }),
  };
};

/**
 * One report: only a whole-Brain one that is not ours (an `our_view` id answers 404, as a hidden thing does). A line
 * that rests on a fact of an area only we see drops out, as on Geçmiş; such a lead keeps its place as HIDDEN_LEAD.
 */
export const reportOne: Scrub = (body, h) => {
  const report = body.report;
  if (!isObj(report) || report.scope !== "brain" || !THEIR_KINDS.has(report.kind as string)) {
    return null;
  }
  const rests = (line: Json) =>
    isObj(line) && Array.isArray(line.claims) && line.claims.some((x) => h.ids.has(x as string));
  const reportBody = isObj(report.body) ? report.body : {};
  const kept: Obj = {};
  for (const [key, lines] of Object.entries(reportBody)) {
    // The lead is one line and the contract needs words in it: when it rests on a fact only we see, its words become
    // HIDDEN_LEAD ("—") and its facts go. The screen draws nothing for it.
    kept[key] = Array.isArray(lines)
      ? lines.filter((l) => !rests(l))
      : rests(lines)
        ? { text: HIDDEN_LEAD, claims: [] }
        : lines;
  }
  // Who of us wrote it is ours: they read "newworker", as on Kurallar.
  return clean({ report: { ...report, written_by: "newworker", body: kept } }, h) as Obj;
};

/**
 * C2.4: Sor. The starters: at most three, each made from what they see (the route asks for their picks only); one whose
 * pick is ours drops out all the same.
 */
export const STARTERS_THEIRS = 3;
const starters: Scrub = (body, h) => {
  const out = clean(body, h) as Obj;
  const list = Array.isArray(out.starters) ? out.starters : [];
  return {
    ...out,
    starters: list
      .filter((x) => !(isObj(x) && isObj(x.ref) && h.ids.has(String(x.ref.id).toLowerCase())))
      .slice(0, STARTERS_THEIRS),
  };
};

/**
 * C2.4: one answer of their own (the route gives only the asker's). No money, no marks of ours (keep and flag are our
 * tools). A source that is ours drops out, and so does every sentence that rests only on such sources; the numbers of
 * the sources left are given again in order. A customer's question never reads our sources (work/run.ts): this holds
 * it again, and covers a turn asked before the fence.
 */
const answer: Scrub = (body, h) => {
  const a = body.answer;
  if (!isObj(a)) return null;
  const sources = Array.isArray(a.sources) ? a.sources.filter(isObj) : [];
  const ours = (src: Obj) =>
    (typeof src.record_id === "string" && h.ids.has(src.record_id)) ||
    (typeof src.passage_id === "string" && h.ids.has(src.passage_id));
  const kept = sources.filter((src) => !ours(src));
  const renumber = new Map<number, number>();
  for (const [i, src] of kept.entries()) renumber.set(Number(src.n), i + 1);
  const known = (Array.isArray(a.known) ? a.known.filter(isObj) : []).flatMap((k) => {
    const was = Array.isArray(k.sources) ? k.sources.map(Number) : [];
    const now = was.flatMap((n) => renumber.get(n) ?? []);
    // A sentence that rested on sources, all of them ours, goes with them.
    if (was.length > 0 && now.length === 0) return [];
    return [{ ...k, sources: now }];
  });
  const theirs = {
    ...a,
    known,
    sources: kept.map((src, i) => ({ ...src, n: i + 1 })),
    // Money is ours (C10); the contract has a number here, so it is 0.
    cost_usd: 0,
    kept: null,
    flags: [],
    // Our marks and our changes to facts are ours (C2.4 review): not "from a kept answer", not "a fact changed".
    from_kept: false,
    changed_at: null,
  };
  return clean({ answer: theirs }, h) as Obj;
};

/** C2.4: the lines of their own conversation, without our marks (kept, flagged) or our changes to its facts. */
const turns: Scrub = (body, h) => {
  const list = Array.isArray(body.turns) ? body.turns : [];
  return clean(
    {
      ...body,
      turns: list.map((x) =>
        isObj(x) ? { ...x, kept: false, flagged: false, changed: false } : x,
      ),
    },
    h,
  ) as Obj;
};

/** C2.4: the steps of their question's task, without money, model names or our error words. */
const steps: Scrub = (body, h) => {
  const list = Array.isArray(body.steps) ? body.steps : [];
  return clean(
    {
      ...body,
      steps: list.map((x) => (isObj(x) ? { ...x, model: null, cost_usd: null, error: null } : x)),
    },
    h,
  ) as Obj;
};

/** The package: its money is null already (moneyOf); our paper and our lifts are ours. */
const pack: Scrub = (body) => ({
  ...body,
  package: isObj(body.package) ? { ...body.package, paper: null } : body.package,
  lifts: [],
});

/** The paths a customer may read, each with its scrub. The first group is the Brain's slug, the second an id. */
const FACE: readonly { path: RegExp; scrub: Scrub; only?: MemberRole; file?: true }[] = [
  { path: /^\/me$/, scrub: me },
  { path: /^\/brains\/([^/]+)$/, scrub: brainPage },
  { path: /^\/brains\/([^/]+)\/map$/, scrub: map },
  { path: /^\/brains\/([^/]+)\/map\/things\/([^/]+)\/facts$/, scrub: mapFacts },
  { path: /^\/brains\/([^/]+)\/things\/([^/]+)$/, scrub: thing },
  { path: /^\/brains\/([^/]+)\/things\/([^/]+)\/claims$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/claims\/([^/]+)$/, scrub: claim },
  { path: /^\/brains\/([^/]+)\/records\/([^/]+)$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/records\/([^/]+)\/pages$/, scrub: plain },
  // Dosyalar D-F3: a file's view, on the files the line above opens. The route checks the file as it does there; the
  // view is the file's own words, so it passes as it is, like a printed report.
  { path: /^\/brains\/([^/]+)\/files\/([^/]+)\/view$/, scrub: plain, file: true },
  { path: /^\/brains\/([^/]+)\/teams$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/teams\/([^/]+)\/jobs$/, scrub: jobs },
  { path: /^\/brains\/([^/]+)\/package$/, scrub: pack },
  // K.1: Kurallar. The route itself gives a customer the customer's read (no Sınırlar, no money, no model name).
  // A line their Brain changed says "newworker" as who (K.1b), never our person's name. Changing a rule (PUT, DELETE)
  // is ours only: this door refuses every call but GET.
  { path: /^\/rules$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/rules$/, scrub: plain },
  // C1.3: our looks into their Brain, for their owner (Sahip) only.
  { path: /^\/brains\/([^/]+)\/looks$/, scrub: plain, only: "owner" },
  // C2.3: what of the package's storage is used: two sizes and a level word. No money, nothing of another Brain.
  { path: /^\/brains\/([^/]+)\/storage$/, scrub: plain },
  // Geçmiş (G.2): only the kinds a customer may see (routes/history.ts, CUSTOMER_KINDS), no CSV; a line about a
  // fact of an area only we see drops out (its detail names the fact).
  { path: /^\/brains\/([^/]+)\/history$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/history\/jobs\/([^/]+)$/, scrub: plain },
  // Raporlar (P.1): the guest edition and the first report, never "Bizim görüşümüz" nor a report above their level.
  // Asking for a report (POST) and the group pages stay ours.
  { path: /^\/brains\/([^/]+)\/reports$/, scrub: reportList },
  { path: /^\/brains\/([^/]+)\/reports\/([^/]+)$/, scrub: reportOne },
  // P.3: its PDF. A file, not JSON: the route itself gives only a report the line above lets through, and only the
  // file printed from what they read (work/print.ts). Nothing is read back here.
  { path: /^\/brains\/([^/]+)\/reports\/([^/]+)\/pdf$/, scrub: plain, file: true },
  // C2.4: Sor. Their own conversations only, their own answers only, the steps of their own question's task (data/ask.ts
  // reads only the starter's, for everyone since B-S4), and three starters made from what they see. Keep, flag and
  // search lists stay ours.
  { path: /^\/brains\/([^/]+)\/starters$/, scrub: starters },
  { path: /^\/brains\/([^/]+)\/conversations$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/conversations\/([^/]+)\/turns$/, scrub: turns },
  { path: /^\/brains\/([^/]+)\/answers\/([^/]+)$/, scrub: answer },
  { path: /^\/brains\/([^/]+)\/tasks\/([^/]+)\/steps$/, scrub: steps },
];

/**
 * C2.4: the one write of ours a customer may make: a question to their own Brain (POST ask). Only a real customer, in
 * the Brain of their membership; never "Onlar" (one of us looking as them asks as ours, from our side). The answer is
 * made only from what they see (data/ask.ts askerViewOf, work/run.ts), and the Brain's Ask reserve is its cap (the
 * route). Its reply is ids only and passes as it is.
 */
const WRITES: readonly { method: string; path: RegExp }[] = [
  { method: "POST", path: /^\/brains\/([^/]+)\/ask$/ },
];

/**
 * C2.2: the customer's own door (routes/customer.ts, under /api/c). Besides FACE's reads these are the only calls a
 * customer's browser reaches, and the only writes: a customer gets none of our write routes (the step above refuses
 * every call but GET). `who` is who may make the call: anyone (no sign-in yet: the link, the code, sign-in and
 * sign-out), signed_in (their session), owner (their Brain's Sahip; the database checks it again). routes/customer.ts
 * registers exactly these, each by its name here (test/door-unit.test.ts); a new door route is closed until it is
 * listed.
 */
export const DOOR = [
  { method: "GET", path: "/invitations/:token", who: "anyone" },
  { method: "POST", path: "/code", who: "anyone" },
  { method: "POST", path: "/sign-in", who: "anyone" },
  { method: "POST", path: "/sign-out", who: "anyone" },
  { method: "GET", path: "/session", who: "signed_in" },
  { method: "POST", path: "/invitations", who: "owner" },
  // C2.3: who is in their Brain or invited, and the seats, for its Sahip.
  { method: "GET", path: "/people", who: "owner" },
] as const;

export type DoorRoute = (typeof DOOR)[number];

/** The path of a door route, only when DOOR names it with this method; anything else fails when the app is built. */
export function doorPath<M extends DoorRoute["method"]>(
  method: M,
  path: Extract<DoorRoute, { method: M }>["path"],
): string {
  if (!DOOR.some((r) => r.method === method && r.path === path)) {
    throw new Error(`${method} ${path} is not a route of the customer's door (auth/face.ts DOOR)`);
  }
  return path;
}

const isMemberRole = (v: string): v is MemberRole =>
  (MEMBER_ROLES as readonly string[]).includes(v);

/**
 * The step right after sign-in: who the service answers as (c.get("viewer")), and for a customer the allow list and
 * the scrub. "data" is the request's own: a real customer's is built on their session (memberPool).
 */
export function face(data: Data): MiddlewareHandler<SignedIn> {
  return async (c, next) => {
    const person = c.get("person");
    const asked = c.req.header(VIEW_HEADER);
    let viewer: Viewer;
    if (person.role === "customer") {
      const place = await data.memberPlace(person.id);
      if (place === null) return c.json({ error: "not_allowed" }, 403);
      viewer = { side: "customer", role: place.role, slug: place.slug, hide: [], view: NOTHING };
    } else if (asked !== undefined) {
      if (!isMemberRole(asked)) return c.json({ error: "bad_request" }, 400);
      viewer = { side: "customer", role: asked, slug: null, hide: [], view: NOTHING };
    } else {
      c.set("viewer", US);
      return next();
    }
    c.set("viewer", viewer);

    const refuse = () => c.json({ error: "not_allowed" }, 403);
    const notFound = () => c.json({ error: "not_found" }, 404);
    // A customer's own door serves these routes under /api/c (routes/customer.ts); ours under /api.
    const path = c.req.path.replace(/^\/api(?:\/c)?(?=\/)/, "");
    if (c.req.method !== "GET") {
      const write = WRITES.find((w) => w.method === c.req.method && w.path.test(path));
      if (write === undefined || person.role !== "customer" || viewer.slug === null) {
        return refuse();
      }
      const [, slug] = write.path.exec(path) ?? [];
      if (slug !== viewer.slug) return notFound();
      return next();
    }
    const entry = FACE.find((e) => e.path.test(path));
    if (entry === undefined || (entry.only !== undefined && entry.only !== viewer.role)) {
      return refuse();
    }
    const [, slug, askedId] = entry.path.exec(path) ?? [];
    // An id may come in capitals (z.guid takes them); the database and the hidden list hold small letters.
    const id = askedId?.toLowerCase();

    let hidden: Hidden = { codes: new Set(), ids: new Set(), people: new Set() };
    if (slug !== undefined) {
      // A real customer's Brain is their membership's, never the address's.
      if (viewer.slug !== null && slug !== viewer.slug) return notFound();
      const found = await data.hiddenOf(slug);
      if (found === null) return notFound();
      hidden = found;
      if (id !== undefined && hidden.ids.has(id)) return notFound();
      c.set("viewer", { ...viewer, hide: [...found.codes], view: found.view });
    }

    await next();
    // Only a refusal passes unread: it carries a code, nothing of the Brain.
    if (c.res.status >= 400 || c.res.status === 204 || c.res.status === 304) return;
    if (entry.file) return;
    const body: Json = await c.res.json();
    const out = isObj(body) ? entry.scrub(body, hidden) : null;
    if (out === null) {
      c.res = undefined;
      c.res = notFound();
      return;
    }
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    c.res = undefined;
    c.res = new Response(JSON.stringify(out), { status: 200, headers });
  };
}

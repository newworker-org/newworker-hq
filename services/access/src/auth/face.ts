// Task C1.2: a customer's face of the service. For Sahip and Üye no answer carries USD, an H or F area (`us_only`),
// a phase, our reports on them or exam answers. "Onlar" is a true view as: one of us sends `x-hq-view: owner` or
// `member` and the service answers exactly as it would for that role.
//
// It is an allow list, so it fails closed. A customer reads only the paths in FACE, each answer passed through its
// scrub; every other path, and every write, answers 403 not_allowed. A new route is closed to them until it is
// listed here. The database still holds the wall (0052); this keeps our side's things out of their answers.
//
// Who is a customer here:
//   - a person whose role is `customer` (their own door is C2; our door refuses them today). Their Brain and role
//     come from the members table, never from the address.
//   - one of us with the view header: the Brain is the one in the address.

import { MEMBER_ROLES, type MemberRole } from "@hq/contracts";
import type { Context, MiddlewareHandler } from "hono";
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
    };

const US: Viewer = { side: "us" };

/** Money (C10) for this request: only our people, and never while they look as a customer. */
export function moneyOf(c: Context<SignedIn>): boolean {
  return c.get("viewer").side === "us" && seesMoney(c.get("person").role);
}

/** What of one Brain only we see (data/face.ts). */
type Hidden = { codes: ReadonlySet<string>; ids: ReadonlySet<string> };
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
    out[key] = isHidden(x, h) || (typeof x === "string" && h.ids.has(x)) ? null : clean(x, h);
  }
  return out;
}

const plain: Scrub = (body, h) => clean(body, h) as Obj;

/** GET /me: their person; never our own Brain. */
const me: Scrub = (body) => ({ ...body, own_brain: null });

/** A Brain's card without a phase, the gate's next step, Bekleyen, our health word or our level-3 switch. */
function card(brain: Json): Json {
  if (!isObj(brain)) return brain;
  const {
    next_step: _step,
    health: _health,
    waiting: _waiting,
    hold_level3: _hold,
    ...rest
  } = brain;
  return { ...rest, phase: null };
}

/** GET /brains/:slug: the card, and only the areas they see. */
const brainPage: Scrub = (body, h) => {
  const sections = Array.isArray(body.sections)
    ? body.sections.filter((s) => !(isObj(s) && typeof s.code === "string" && h.codes.has(s.code)))
    : body.sections;
  return { ...body, brain: card(body.brain), sections };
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
  return clean({ ...body, claim: rest }, h) as Obj;
};

/** The paths a customer may read, each with its scrub. The first group is the Brain's slug, the second an id. */
const FACE: readonly { path: RegExp; scrub: Scrub }[] = [
  { path: /^\/me$/, scrub: me },
  { path: /^\/brains\/([^/]+)$/, scrub: brainPage },
  { path: /^\/brains\/([^/]+)\/map$/, scrub: map },
  { path: /^\/brains\/([^/]+)\/map\/things\/([^/]+)\/facts$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/things\/([^/]+)$/, scrub: thing },
  { path: /^\/brains\/([^/]+)\/things\/([^/]+)\/claims$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/claims\/([^/]+)$/, scrub: claim },
  { path: /^\/brains\/([^/]+)\/records\/([^/]+)$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/records\/([^/]+)\/pages$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/counts$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/teams$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/teams\/([^/]+)\/jobs$/, scrub: plain },
  { path: /^\/brains\/([^/]+)\/package$/, scrub: plain },
];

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
      viewer = { side: "customer", role: place.role, slug: place.slug };
    } else if (asked !== undefined) {
      if (!isMemberRole(asked)) return c.json({ error: "bad_request" }, 400);
      viewer = { side: "customer", role: asked, slug: null };
    } else {
      c.set("viewer", US);
      return next();
    }
    c.set("viewer", viewer);

    const refuse = () => c.json({ error: "not_allowed" }, 403);
    const notFound = () => c.json({ error: "not_found" }, 404);
    if (c.req.method !== "GET") return refuse();
    const path = c.req.path.replace(/^\/api(?=\/)/, "");
    const entry = FACE.find((e) => e.path.test(path));
    if (entry === undefined) return refuse();
    const [, slug, id] = entry.path.exec(path) ?? [];

    let hidden: Hidden = { codes: new Set(), ids: new Set() };
    if (slug !== undefined) {
      // A real customer's Brain is their membership's, never the address's.
      if (viewer.slug !== null && slug !== viewer.slug) return notFound();
      const found = await data.hiddenOf(slug);
      if (found === null) return notFound();
      hidden = found;
      if (id !== undefined && hidden.ids.has(id)) return notFound();
    }

    await next();
    if (c.res.status !== 200) return;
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

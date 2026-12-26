// The files a person or an agent hands in, and what must hold inside them (docs/contracts/customer-files.md):
//   customer/1  the customer itself: people, who answers, products
//   sources/1   the sites whose terms somebody read, one list for all teams
//   team/1      a team's settings: questions, signals, points, stop rules, states, flow
//   profile/1   the customer's own values, saved in the same version as team/1
//   claims/1    what a researcher found
//   checks/1    what the checker saw
// Pure: no disk, no database. Every object is strict: a field nobody knows is a fault, never dropped in silence.

import {
  CASE_ASKS_FOR,
  CASE_CHECK_VERDICTS,
  CASE_CLAIM_MARKS,
  CASE_RESULT_KINDS,
  CASE_STATE_KINDS,
  CASE_TIE_KINDS,
  CASE_WAITS_FOR,
  CUSTOMER_STATES,
  DUTY_SIDES,
  DUTY_TOPICS,
  FILE_KEY,
  PAGE_OPENED,
  RESERVED_SHORT_NAMES,
  SCORE_STAGES,
  SHORT_NAME,
  SITE_HOST,
  SITE_VERDICTS,
  SOURCE_GRADES,
  WORK_ON_FAIL,
  WORK_ON_PASS,
  WORK_PRODUCTS,
  WORK_ROLES,
} from "@hq/contracts";
import { z } from "zod";
import { doorOf, SEARCH_SITES_MOST, type SiteLine } from "../pages/doors.js";
import { type Known, unlabelled } from "./labels.js";
import { READING } from "./reading.js";

const key = z.string().regex(FILE_KEY, "small letters, digits and _, starting with a letter");
const teamKey = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/, "small letters, digits and -");
const line = (max = 300) => z.string().trim().min(1).max(max);
const day = z.iso.date();
const moment = z.iso.datetime({ offset: true });
const id = z.guid();
const web = (max = 2000) =>
  z
    .string()
    .regex(/^https?:\/\//, "starts with http:// or https://")
    .max(max);
const count = z.number().int().min(0);

// ---------- customer/1 ----------
const site = z.string().regex(SITE_HOST, 'a site such as "ornek.example", without www.').max(253);
export const customerFile = z.strictObject({
  format: z.literal("customer/1"),
  id,
  name: line(200),
  short: z
    .string()
    .regex(SHORT_NAME, "small letters, digits and single hyphens")
    .min(2)
    .max(40)
    .refine((s) => !RESERVED_SHORT_NAMES.includes(s), "this word is kept for us"),
  state: z.enum(CUSTOMER_STATES),
  language: z.string().regex(/^[a-z]{2}$/),
  time_zone: z.string().refine(isTimeZone, "no such time zone"),
  first_day: day.nullable().default(null),
  /** Its own site: its team may read it for every case. */
  site: site.nullable().default(null),
  ours: z.array(z.strictObject({ id, name: line(200), email: z.email() })).min(1),
  people: z
    .array(
      z.strictObject({
        id,
        name: line(200),
        address_as: line(100).nullable().default(null),
        job_title: line(200).nullable().default(null),
        from: day,
        until: day.nullable().default(null),
      }),
    )
    .default([]),
  duties: z.array(
    z.strictObject({
      side: z.enum(DUTY_SIDES),
      topic: z.enum(DUTY_TOPICS),
      person: id,
      deputy: id.nullable().default(null),
      from: day,
    }),
  ),
  products: z
    .array(
      z.strictObject({
        id,
        product: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
        line: line(300).nullable().default(null),
        state: z.enum(CUSTOMER_STATES),
        since: day.nullable().default(null),
        until: day.nullable().default(null),
        /** What the agents may spend for it in a month, in dollars. Without it they spend nothing. */
        month_usd: z.number().positive().max(100_000).nullable().default(null),
      }),
    )
    .min(1),
});
export type CustomerFile = z.infer<typeof customerFile>;

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

// ---------- sources/1 ----------
/** The sites whose terms somebody read. One list for all teams. */
export const sourcesFile = z.strictObject({
  format: z.literal("sources/1"),
  what: line(500).optional(),
  verdicts: z.partialRecord(z.enum(SITE_VERDICTS), line(500)).optional(),
  sources: z
    .array(
      z.strictObject({
        host: site,
        verdict: z.enum(SITE_VERDICTS),
        read_on: day,
        /** The page of the terms. None: it has none, and "says" tells what stands instead. */
        terms: web().nullable(),
        says: line(1000),
        /** The sentence of the terms it rests on, letter by letter. The page of a case shows it. */
        quote: line(600).optional(),
      }),
    )
    .min(1),
});
export type SourcesFile = z.infer<typeof sourcesFile>;

/** `customers`: the sites of the customers themselves. Each stands in its customer's file, and a list names no customer. */
export function sourcesFaults(file: SourcesFile, customers: readonly string[]): string[] {
  const hosts = file.sources.map((s) => s.host);
  const open = file.sources.filter((s) => s.verdict === "open").length;
  const tooMany =
    open > SEARCH_SITES_MOST
      ? [`sources: ${open} sites are open, and one search can name ${SEARCH_SITES_MOST} of them`]
      : [];
  const each = hosts.flatMap((host, i) => [
    ...(hosts.indexOf(host) < i ? [`sources.${i}: this site stands twice`] : []),
    ...(file.sources[i]?.quote !== undefined && file.sources[i]?.terms === null
      ? [`sources.${i}.quote: a sentence needs the page it stands on (terms)`]
      : []),
    ...(customers.includes(host)
      ? [`sources.${i}: this is a customer's own site. It stands in their customer.yaml`]
      : []),
  ]);
  return [...tooMany, ...each];
}

// ---------- team/1 ----------
const mark = z.strictObject({
  points: count.optional(),
  when: line(),
  example: line().optional(),
});
const signal = z.strictObject({
  key,
  ask: line(),
  events: z.array(key).min(1).optional(),
  customer_question: line().optional(),
  /** Questions whose answers are names: they stand under the customer's question, so it is clear whom it means. */
  names_from: z.array(key).min(1).optional(),
  /**
   * The signal it falls with. Its points hold only while the other question isn't answered with "none": an event is worth a
   * call while no film for it is out. Both have to speak of the same event (same-event.ts).
   */
  falls_with: key.optional(),
  full: mark.extend({ points: z.number().int().min(1) }),
  half: mark
    .extend({
      points: z.number().int().min(1),
      /** What an agent says that got only so far. A person who looked can't say it, so nobody offers it to them. */
      agent_only: z.literal(true).optional(),
    })
    .optional(),
  none: mark,
});
const owner = z.union([
  z.strictObject({ agent: key }),
  z.strictObject({ theirs: z.enum(DUTY_TOPICS) }),
  z.strictObject({ ours: z.enum(DUTY_TOPICS) }),
]);
const state = z.strictObject({
  key,
  name: line(60),
  kind: z.enum(CASE_STATE_KINDS),
  waits_for: z.enum(CASE_WAITS_FOR).optional(),
  asks: z.enum(CASE_ASKS_FOR).optional(),
  next: line().optional(),
  days: count.optional(),
  owner: owner.optional(),
});
const after = z.strictObject({
  passed: key,
  one_answer: key,
  under_line: key,
  stopped: z.strictObject({ state: key, result: key }),
});

// What the workspace shows of a team and what a company may change of it (docs/contracts/customer-files.md, "What the
// workspace reads"). Every part may be left out: then customer/work/ works it out from the rest of the file.
/** Left out of a choice: it is on. */
const on = z.boolean().optional();
const service = z.strictObject({ key, name: line(60), says: line(), on });
/** Where a team looks. A page belongs to the place whose host or path fits it best. */
const place = z.strictObject({
  key,
  name: line(80),
  /** Which kind of source it is, as the questions name them. */
  source: key.optional(),
  hosts: z.array(site).default([]),
  /** Paths on the case's own site: "/" is the whole of it. */
  own: z
    .array(
      z
        .string()
        .regex(/^\/\S*$/)
        .max(200),
    )
    .default([]),
  /** How far the place itself can be trusted: "A" is first hand, "F" can't be judged. */
  grade: z.enum(["A", "B", "C", "D", "E", "F"]).optional(),
  /** It counts for how well a case is known. */
  required: z.boolean().default(false),
  /** Who gets in. "permission": the site has to say yes first. "person": only a person may look. "door": behind a sign-in. */
  access: z.enum(["open", "permission", "person", "door"]).default("open"),
  reason: line().optional(),
  on,
});
const gate = z.strictObject({
  key,
  name: line(60),
  /** The stage of the line it stands behind. */
  after: key,
  why: line(),
  checks: z
    .array(
      z.strictObject({
        key,
        text: line(200),
        min: z.number().optional(),
        low: z.number().optional(),
        high: z.number().optional(),
        unit: line(20).optional(),
      }),
    )
    .min(1),
  on_pass: z.enum(WORK_ON_PASS),
  on_fail: z.enum(WORK_ON_FAIL),
  approver: z.enum(WORK_ROLES).optional(),
  locked: z.boolean().default(false),
});
export type GateForm = z.infer<typeof gate>;
/** One stage of the team's line, with the states of a case that stand in it. */
const stage = z.strictObject({
  key,
  name: line(60),
  does: line(),
  states: z.array(key).default([]),
  gate: key.optional(),
});
/** What a person may do with a case that waits for a decision: a button, and the state it leads to. */
const decision = z.strictObject({
  key,
  label: line(60),
  kind: z.enum(["main", "quiet", "danger"]),
  leads: line(),
  needs_reason: z.boolean().default(false),
  to: key,
  result: key.optional(),
});

export const teamFile = z.strictObject({
  format: z.literal("team/1"),
  team: teamKey,
  language: z.string().regex(/^[a-z]{2}$/),
  /** What the team does, one sentence. */
  about: line().optional(),
  /** What the company sells, and so what a case may be good for. */
  services: z.array(service).optional(),
  places: z
    .array(z.strictObject({ key, name: line(60), places: z.array(place).min(1) }))
    .optional(),
  stages: z.array(stage).min(2).optional(),
  gates: z.array(gate).optional(),
  decisions: z.array(decision).min(1).max(6).optional(),
  outputs: z
    .array(
      z.strictObject({
        key,
        name: line(60),
        does: line(),
        on,
        /** The part of a run that makes it. While every output of a part is off, no run does that part. */
        made_by: z.enum(["write", "ideas"]).optional(),
      }),
    )
    .optional(),
  words: z.strictObject({
    team: line(100),
    case: line(60),
    cases: line(60),
    /** What each outcome of a score means to this team, as the page of a case says it. Left out: plain words. */
    verdict: z
      .strictObject({
        passed: line(60),
        one_answer: line(60),
        under_line: line(60),
        stopped: line(60),
        /** Under the line, when what nobody could answer would bring it over. Left out: as "under_line". */
        too_little_known: line(60).optional(),
      })
      .optional(),
  }),
  /** What makes two cases the same: the whole site, as for a brand, or one page of it, as for a place or a call. Left out:
   * the site. */
  same_case: z.enum(["site", "page"]).optional(),
  fields: z.array(z.strictObject({ key, name: line(60) })).default([]),
  agents: z
    .array(
      z.strictObject({
        key,
        name: line(60),
        /** A routing job in config/models.yaml. Never a model's name (CLAUDE.md, rule 4). */
        job: key,
        instructions: z.string().regex(/^[a-z][a-z0-9-]*\.md$/),
        does: line().optional(),
        /** The stage it works in, and what it may open or do, in words. */
        stage: key.optional(),
        tools: z.array(line(60)).optional(),
      }),
    )
    .min(1),
  modes: z
    .array(
      z.strictObject({
        key,
        name: line(60),
        does: line().optional(),
        /** How many cases a start of it takes. Left out: one. */
        takes: z.enum(["one", "many", "none"]).optional(),
      }),
    )
    .min(1),
  limits: z.strictObject({
    line: z.number().int().min(1).max(100),
    lookups: z.strictObject({ quick: count, standard: count, deep: count }),
    quiet_checkups: z.number().int().min(1),
    /** How deep a start goes when nobody says otherwise. */
    depth: z.enum(["quick", "standard", "deep"]).optional(),
    /** In dollars. The product's own month (customer_product.month_usd) stands above both. */
    run_usd: z.number().positive().max(1000).optional(),
    month_usd: z.number().positive().max(100_000).optional(),
    /** How many finished files the company bought for a month. */
    files_month: z.number().int().min(1).optional(),
    on_limit: z.enum(["ask", "stop"]).optional(),
  }),
  sources: z.array(z.strictObject({ key, name: line(60) })).min(1),
  closed_hosts: z.array(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)).default([]),
  /**
   * Pages that search one site. An agent opens only addresses it was given, and here it may put its own words into one.
   * Left out where a team has none, so the versions before keep their ids.
   */
  search_pages: z
    .array(
      z.strictObject({
        key,
        name: line(60),
        address: web(500).regex(
          /^https?:\/\/[^/?#{}]+\/[^{}]*\{words\}[^{}]*$/,
          "it has {words} once, after the site",
        ),
      }),
    )
    .min(1)
    .optional(),
  events: z
    .array(z.strictObject({ key, name: line(60), fresh_days: z.number().int().min(1) }))
    .default([]),
  file_parts: z.array(z.strictObject({ key, name: line(60) })).min(1),
  /** What stands under the verdict on the page of a case. */
  front: z
    .strictObject({
      /** Lines the writer writes, beside one for each part of the file: "reading/1". */
      opening: z.array(z.strictObject({ key, name: line(60), ask: line(500) })).default([]),
      /**
       * The one sentence the page opens with: why this brand. "line" is one of the opening lines, which then stands there and
       * not among the others. "questions" are those whose answer ties the brand to the customer: where the writer's line
       * doesn't stand, the newest of these does.
       */
      reason: z.strictObject({ line: key, questions: z.array(key).default([]) }).optional(),
      /** The part of the file that says why now. It stands under the verdict then, and not a second time in the file. */
      now: key.optional(),
      /** The claims that answer these say whom to talk to. "part" stands with them, and not a second time in the file. */
      contact: z
        .strictObject({ name: line(60), questions: z.array(key).min(1), part: key.optional() })
        .optional(),
      /** The stop rules whose answer a reader looks for first. A no is shown as well, with its reason. */
      rules: z.strictObject({ name: line(60), rules: z.array(key).min(1) }).optional(),
      /** Which opening lines the workspace shows where. "reason" above is the verdict. */
      brief: z
        .strictObject({
          reasons: z.array(key).max(3).default([]),
          against: key.optional(),
          unknown: key.optional(),
          service: key.optional(),
          opening: key.optional(),
          /** What to do now, in order. The "because" of such a line is who does it, a semicolon, and by when. */
          steps: z.array(key).max(4).optional(),
          /** What is known about the money behind it, and who does this work for them today. */
          budget: key.optional(),
          today: key.optional(),
        })
        .optional(),
    })
    .optional(),
  questions: z
    .array(
      z.strictObject({
        key,
        part: key,
        depth: z.enum(["quick", "standard", "deep"]),
        must: z.boolean(),
        /** Its answer names somebody. Then a claim that does carries a label, by which an erase finds it. */
        about: z.literal("person").optional(),
        ask: line(500),
        answer: z.enum(["yes_no", "number", "name", "date", "text"]),
        sources: z.array(key).min(1),
        fresh_days: z.union([z.number().int().min(1), z.literal("always")]),
        feeds: z.array(key),
        on,
        /** Written by the company beside the team's own. It feeds nothing. */
        own: z.literal(true).optional(),
        /**
         * Its claims speak of other companies, one each: "value" is that company's name, and the report sets them side by
         * side.
         */
        compares: z.literal(true).optional(),
        /** Only the company's own records hold the answer. The product that would open them. */
        needs: z.enum(WORK_PRODUCTS).optional(),
      }),
    )
    .min(1),
  score: z
    .array(
      z.strictObject({
        key,
        name: line(60),
        points: z.number().int().min(1).max(100),
        /** What the part asks, one sentence. */
        why: line().optional(),
        signals: z.array(signal).min(1),
      }),
    )
    .min(1),
  stop_rules: z.array(
    z.strictObject({
      key,
      name: line(60),
      active: z.boolean(),
      needs: key.optional(),
      /** Code answers it from this list of profile.yaml, and no agent is asked (listed.ts). */
      list: z.enum(["never_contact", "clients"]).optional(),
      /**
       * The agent that argues against answers it, and nobody else is asked: its yes says that its case weighs more than ours.
       * What a yes does stands in "modes", as for every rule.
       */
      view: z.literal("against").optional(),
      /** Questions whose answers are names to look for on the list too, such as the owner's. */
      names_from: z.array(key).min(1).optional(),
      /** Only a person may look it up, here: the site forbids programs, or only the official list can say no. */
      look_up: web().optional(),
      /** As a signal's: a yes needs one of these, on a day that still counts. */
      events: z.array(key).min(1).optional(),
      stops_when: line(),
      /** "warn" stops nothing and asks nobody: a person reads it before they do something. */
      modes: z.record(key, z.enum(["ask", "stop", "warn"])),
    }),
  ),
  states: z.array(state).min(2),
  moves: z.record(key, z.array(key)),
  results: z.array(z.strictObject({ key, name: line(60), kind: z.enum(CASE_RESULT_KINDS) })).min(1),
  flow: z.strictObject({
    start: key,
    card: after,
    file: after,
    modes: z
      .record(
        key,
        z.strictObject({ card: after.partial().optional(), file: after.partial().optional() }),
      )
      .default({}),
  }),
});
export type TeamFile = z.infer<typeof teamFile>;
export type Signal = TeamFile["score"][number]["signals"][number];
export type StopRule = TeamFile["stop_rules"][number];
export type TeamState = TeamFile["states"][number];

// ---------- profile/1 ----------
const profileKey = z.string().regex(/^[a-z][a-z0-9_-]{0,59}$/);
export const profileFile = z.strictObject({
  format: z.literal("profile/1"),
  customer: z.string().regex(SHORT_NAME),
  team: teamKey,
  lines: z.array(
    z.strictObject({
      key: profileKey,
      about: profileKey,
      says: line(1000),
      from: web(),
      read_on: day,
      status: z.enum(["guess", "confirmed"]),
      confirmed_by: line(200).optional(),
      confirmed_on: day.optional(),
    }),
  ),
  clients: z
    .array(
      z.strictObject({
        name: line(200),
        address: web().optional(),
        sector: line().optional(),
        sells: line().optional(),
      }),
    )
    .default([]),
  never_contact: z
    .array(z.strictObject({ name: line(200), address: web().optional(), why: line().optional() }))
    .default([]),
  values: z.record(key, z.union([z.number(), z.string(), z.null()])),
  only_customer_knows: z.array(line()).default([]),
});
export type ProfileFile = z.infer<typeof profileFile>;

/** What a version holds in the database (team_version.file). */
export type VersionFile = {
  team: TeamFile;
  profile: ProfileFile;
  instructions: Record<string, string>;
};

// ---------- claims/1 and checks/1 ----------
const agentWork = z.strictObject({
  started_at: moment,
  ended_at: moment,
  lookups: count,
  cost_usd: z.number().min(0).nullable().default(null),
});
const by = z.strictObject({ agent: key, model: line(100) });
/** Whose file it is: an address of the case's own site, or its name when it was opened without one. */
const ofCase = line(500);
const claimKey = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
/** A claim of this file, or the number of one that is in the case already. */
const claimRef = z.union([claimKey, z.number().int().min(1)]);
const looked = z.array(z.strictObject({ address: web(), opened: z.enum(PAGE_OPENED) })).min(1);

const handedClaim = z.strictObject({
  key: claimKey,
  question: key,
  mark: z.enum(CASE_CLAIM_MARKS),
  text: line(2000),
  value: line(200).nullable().optional(),
  absent: z.boolean().default(false),
  event: key.nullable().optional(),
  happened_on: day.nullable().optional(),
  source: z
    .strictObject({ address: web(), title: line(500), date: day.nullable().optional() })
    .nullable()
    .optional(),
  read_at: moment.nullable().optional(),
  quote: line(2000).nullable().optional(),
  basis: line(2000).nullable().optional(),
  looked_at: looked.nullable().optional(),
  /** What was typed into a search, word for word. */
  searched: z.array(line(200)).min(1).max(20).nullable().optional(),
  about_person: z
    .string()
    .regex(/^p[0-9]{1,3}$/)
    .nullable()
    .optional(),
  test: z.boolean().default(false),
});
export type HandedClaim = z.infer<typeof handedClaim>;

export const claimsFile = z.strictObject({
  format: z.literal("claims/1"),
  case: ofCase,
  by,
  work: agentWork,
  stage: z.enum(SCORE_STAGES),
  depth: z.enum(["quick", "standard", "deep"]),
  claims: z.array(handedClaim).min(1),
  ties: z
    .array(
      z.strictObject({
        from: claimKey,
        to: claimRef,
        kind: z.enum(CASE_TIE_KINDS),
      }),
    )
    .default([]),
  signals: z.array(
    z.strictObject({
      signal: key,
      answer: z.enum(["full", "half", "none", "unknown"]),
      claims: z.array(claimRef),
      why: line(1000),
    }),
  ),
  stops: z
    .array(
      z.strictObject({
        rule: key,
        answer: z.enum(["yes", "no", "unknown"]),
        claims: z.array(claimRef),
        why: line(1000),
      }),
    )
    .default([]),
  /** What the agent says of places it opened no page of. The rest is written from the pages (0116). */
  places: z
    .array(
      z.strictObject({
        place: key,
        state: z.enum(["not_there", "person", "not_needed", "not_reached"]),
        why: line(200),
      }),
    )
    .max(200)
    .optional(),
});
export type ClaimsFile = z.infer<typeof claimsFile>;

export const checksFile = z.strictObject({
  format: z.literal("checks/1"),
  case: ofCase,
  by,
  work: agentWork,
  checks: z
    .array(
      z.strictObject({
        /** The claim's number in the case, as the command printed it. */
        claim: z.number().int().min(1),
        verdict: z.enum(CASE_CHECK_VERDICTS),
        saw: line(2000),
        /** Of a claim that holds: how good its source is for this one thing, and how sure the thing itself is (0116). */
        source_grade: z
          .enum(SOURCE_GRADES)
          .optional()
          .describe(
            "of a claim with a page that holds, how far this source can be trusted for exactly this: A an official record or audited report, or the thing itself where it lives. B a newsroom or trade body that asked for itself. C the company about itself, wherever it is printed. D a site that copies others, or customers' words. E a source that was wrong before or sells its entries. F nobody can say who is behind it",
          ),
        fact_grade: z
          .number()
          .int()
          .min(1)
          .max(6)
          .optional()
          .describe(
            "of a claim that holds, how sure the thing itself is: 1 a second source that doesn't depend on the first says the same. 2 one source that must know, with a definite day, number or name, and nothing against it; what a company does by announcing it is a 2. 3 only the one who gains by it says so, as with growth or rank, or it may have changed since. 4 something you saw speaks against it. 5 a better source says the opposite. 6 nothing to judge it by. Between two take the weaker one",
          ),
        same_text_as: z
          .array(z.number().int().min(1))
          .min(1)
          .max(100)
          .optional()
          .describe(
            "the numbers of claims whose pages carry the same words, or quote only the same spokesperson: together they are one source",
          ),
        /** When it looked. The database writes its own time on the check, so this one is not kept. */
        at: moment.optional(),
      }),
    )
    .min(1),
});
export type ChecksFile = z.infer<typeof checksFile>;

// ---------- reading/1 ----------
export const readingFile = z.strictObject({
  format: z.literal("reading/1"),
  case: ofCase,
  by,
  work: agentWork,
  lines: z
    .array(
      z.strictObject({
        /** An opening line of the team's file (front.opening), or a part of the file. */
        about: key,
        /** What we make of it. A person reads it in one breath. */
        text: line(240),
        because: line(500),
        /** The numbers of the claims it rests on, as the command printed them. */
        claims: z.array(z.number().int().min(1)).min(1),
        /** The lines of profile.yaml it uses, by key. */
        profile: z.array(profileKey).default([]),
      }),
    )
    .min(1),
});
export type ReadingFile = z.infer<typeof readingFile>;

// ---------- reading a file ----------
export type Read<T> = { ok: true; value: T } | { ok: false; faults: string[] };

/** One file's content against its form. Every fault with its place, in the order of the file. */
export function readForm<S extends z.ZodType>(form: S, content: unknown): Read<z.output<S>> {
  const read = form.safeParse(content);
  if (read.success) return { ok: true, value: read.data };
  return {
    ok: false,
    faults: read.error.issues.map(
      (i) => `${i.path.map(String).join(".") || "the file"}: ${i.message}`,
    ),
  };
}

export const twice = <T>(keys: readonly T[]): T[] => [
  ...new Set(keys.filter((k, i) => keys.indexOf(k) !== i)),
];

/** What must hold between the parts of one customer file. */
export function customerFaults(file: CustomerFile): string[] {
  const faults: string[] = [];
  const ids = [file.id, ...file.ours, ...file.people, ...file.products].map((x) =>
    typeof x === "string" ? x : x.id,
  );
  for (const k of twice(ids)) faults.push(`the id ${k} is used twice`);
  for (const d of file.duties) {
    const side = d.side === "ours" ? file.ours : file.people;
    for (const who of [d.person, d.deputy]) {
      if (who !== null && !side.some((p) => p.id === who))
        faults.push(`duties: ${d.side} ${d.topic} names ${who}, who is not on that side`);
    }
  }
  for (const k of twice(file.duties.map((d) => `${d.side} ${d.topic}`)))
    faults.push(`duties: ${k} stands twice`);
  if (!file.duties.some((d) => d.side === "ours" && d.topic === "daily"))
    faults.push("duties: somebody of ours must answer for daily");
  return faults;
}

/** The questions of a team that are asked. One a company switched off stays in the file and is asked no more. */
export const askedOf = (team: Pick<TeamFile, "questions">) =>
  team.questions.filter((q) => q.on !== false);
export const DEPTHS = ["quick", "standard", "deep"] as const;
/** Whether a question of depth "asked" is part of work done to depth "done". */
export const isAsked = (asked: (typeof DEPTHS)[number], done: (typeof DEPTHS)[number]) =>
  DEPTHS.indexOf(asked) <= DEPTHS.indexOf(done);

/** What must hold between the parts of a team's file and its profile. An empty list: the version can be saved. */
export function versionFaults({ team, profile, instructions }: VersionFile): string[] {
  const faults: string[] = [];
  const say = (text: string) => faults.push(text);
  const keys = (list: readonly { key: string }[]) => new Set(list.map((x) => x.key));
  const signals = team.score.flatMap((p) => p.signals);
  const lists = {
    fields: team.fields,
    agents: team.agents,
    modes: team.modes,
    sources: team.sources,
    events: team.events,
    search_pages: team.search_pages ?? [],
    file_parts: team.file_parts,
    questions: team.questions,
    score: team.score,
    signals,
    stop_rules: team.stop_rules,
    states: team.states,
    results: team.results,
  };
  for (const [name, list] of Object.entries(lists))
    for (const k of twice(list.map((x) => x.key))) say(`${name}: "${k}" stands twice`);
  const feedable = keys([...signals, ...team.stop_rules]);
  if (feedable.size < signals.length + team.stop_rules.length)
    say("a signal and a stop rule have the same key");
  const known = (place: string, value: string, list: readonly { key: string }[], what: string) => {
    if (!keys(list).has(value)) say(`${place}: there is no ${what} "${value}"`);
  };

  // what the workspace shows
  const places = (team.places ?? []).flatMap((f) => f.places);
  const more = {
    services: team.services ?? [],
    families: team.places ?? [],
    places,
    stages: team.stages ?? [],
    gates: team.gates ?? [],
    decisions: team.decisions ?? [],
    outputs: team.outputs ?? [],
  };
  for (const [name, list] of Object.entries(more))
    for (const k of twice(list.map((x) => x.key))) say(`${name}: "${k}" stands twice`);
  for (const p of places)
    if (p.source !== undefined) known(`places.${p.key}`, p.source, team.sources, "source");
  for (const s of team.stages ?? []) {
    for (const k of s.states) known(`stages.${s.key}`, k, team.states, "state");
    if (s.gate !== undefined) known(`stages.${s.key}`, s.gate, team.gates ?? [], "gate");
  }
  if (team.stages)
    for (const g of team.gates ?? []) known(`gates.${g.key}`, g.after, team.stages, "stage");
  for (const d of team.decisions ?? []) {
    known(`decisions.${d.key}`, d.to, team.states, "state");
    if (d.result !== undefined) known(`decisions.${d.key}`, d.result, team.results, "result");
    if ((team.states.find((s) => s.key === d.to)?.kind === "closed") !== (d.result !== undefined))
      say(`decisions.${d.key}: a closed state, and only one, needs a result`);
  }
  for (const q of team.questions) {
    if (q.on === false && q.must) say(`questions.${q.key}: it must be asked, so it can't be off`);
    if (q.own && (q.feeds.length > 0 || q.must))
      say(`questions.${q.key}: a company's own question feeds nothing and is no must`);
  }
  const brief = team.front?.brief;
  for (const k of [
    ...(brief?.reasons ?? []),
    ...[brief?.against, brief?.unknown, brief?.service, brief?.opening],
    ...[...(brief?.steps ?? []), brief?.budget, brief?.today],
  ])
    if (k !== undefined) known("front.brief", k, team.front?.opening ?? [], "opening line");

  for (const p of team.search_pages ?? []) {
    const host = hostOf(p.address);
    if (isUnder(host, team.closed_hosts)) say(`search_pages.${p.key}: ${host} is closed`);
  }

  // points
  const total = team.score.reduce((n, p) => n + p.points, 0);
  if (total !== 100) say(`score: the parts add up to ${total}, not 100`);
  for (const p of team.score) {
    const sum = p.signals.reduce((n, s) => n + s.full.points, 0);
    if (sum !== p.points)
      say(`score.${p.key}: the signals add up to ${sum}, the part has ${p.points}`);
    for (const s of p.signals) {
      if (s.half && s.half.points >= s.full.points)
        say(`score.${p.key}.${s.key}: half has as many points as full`);
      if (s.none.points) say(`score.${p.key}.${s.key}: none is always 0`);
      for (const e of s.events ?? []) known(`score.${p.key}.${s.key}`, e, team.events, "event");
    }
  }

  // the front of the page
  const { opening = [], reason, now, contact, rules: first } = team.front ?? {};
  for (const k of twice(opening.map((o) => o.key))) say(`front.opening: "${k}" stands twice`);
  for (const o of opening)
    if (keys(team.file_parts).has(o.key))
      say(`front.opening: "${o.key}" is a part of the file already`);
  if (reason) known("front.reason", reason.line, opening, "opening line");
  for (const q of reason?.questions ?? []) known("front.reason", q, team.questions, "question");
  if (now) known("front.now", now, team.file_parts, "file part");
  for (const q of contact?.questions ?? []) known("front.contact", q, team.questions, "question");
  if (contact?.part) known("front.contact", contact.part, team.file_parts, "file part");
  if (contact?.part !== undefined && contact.part === now)
    say(`front.contact: "${now}" stands under why now already`);
  for (const r of first?.rules ?? []) {
    known("front.rules", r, team.stop_rules, "stop rule");
    if (team.stop_rules.some((x) => x.key === r && !x.active))
      say(`front.rules: "${r}" is switched off`);
  }

  // questions
  const fed = new Set(team.questions.flatMap((q) => q.feeds));
  for (const q of team.questions) {
    if (q.key.startsWith(READING))
      say(`questions.${q.key}: "${READING}" is kept for the writer's lines`);
    known(`questions.${q.key}`, q.part, team.file_parts, "file part");
    for (const s of q.sources) known(`questions.${q.key}`, s, team.sources, "source");
    for (const f of q.feeds)
      if (!feedable.has(f))
        say(`questions.${q.key}: it feeds "${f}", which is no signal or stop rule`);
  }
  for (const s of signals) {
    if (!fed.has(s.key) && !s.customer_question)
      say(`signal ${s.key}: no question feeds it and it has no customer_question`);
    if (s.names_from !== undefined && !s.customer_question)
      say(`signal ${s.key}: names_from belongs to a signal with a customer_question`);
    if (s.half?.agent_only && !s.customer_question)
      say(`signal ${s.key}: agent_only belongs to a signal with a customer_question`);
    for (const q of s.names_from ?? []) known(`signal ${s.key}`, q, team.questions, "question");
    if (s.falls_with === undefined) continue;
    const other = signals.find((x) => x.key === s.falls_with);
    if (s.falls_with === s.key) say(`signal ${s.key}: it can't fall with itself`);
    else if (!other) say(`signal ${s.key}: there is no signal "${s.falls_with}"`);
    else {
      if (other.falls_with) say(`signal ${s.key}: "${other.key}" falls with another itself`);
      if (!team.questions.some((q) => [s.key, other.key].every((k) => q.feeds.includes(k))))
        say(
          `signal ${s.key}: no question feeds it and "${other.key}", so they never name the same event`,
        );
    }
    if (!s.events) say(`signal ${s.key}: falls_with belongs to a signal with events`);
  }

  // stop rules
  for (const r of team.stop_rules) {
    for (const m of Object.keys(r.modes)) known(`stop_rules.${r.key}`, m, team.modes, "mode");
    const needed = r.needs === undefined ? undefined : profile.values[r.needs];
    if (r.needs !== undefined && needed === undefined)
      say(`stop_rules.${r.key}: profile.yaml has no value "${r.needs}"`);
    if (r.active && r.needs !== undefined && needed === null)
      say(`stop_rules.${r.key}: it is active, but nobody told us "${r.needs}" yet`);
    const byItself = r.list !== undefined || r.look_up !== undefined || r.view !== undefined;
    if (r.view !== undefined && (r.list !== undefined || fed.has(r.key)))
      say(`stop_rules.${r.key}: the agent that argues against answers it, so nothing else does`);
    if (r.view !== undefined && Object.values(r.modes).includes("stop"))
      say(`stop_rules.${r.key}: an argument stops no case by itself, it asks or warns`);
    if (r.active && r.needs === undefined && !byItself && !fed.has(r.key))
      say(`stop_rules.${r.key}: it is active, but no question feeds it`);
    if (r.list !== undefined && (fed.has(r.key) || r.needs !== undefined))
      say(`stop_rules.${r.key}: code answers it from the list, so nothing else feeds it`);
    if (r.list === undefined && r.names_from !== undefined)
      say(`stop_rules.${r.key}: names_from belongs to a rule with a list`);
    if (r.list !== undefined && Object.values(r.modes).includes("warn"))
      say(`stop_rules.${r.key}: a name on a list stops or asks, it can't only warn`);
    for (const e of r.events ?? []) known(`stop_rules.${r.key}`, e, team.events, "event");
    if (r.list !== undefined && r.look_up !== undefined)
      say(`stop_rules.${r.key}: code answers it from a list, so nobody looks it up`);
    for (const q of r.names_from ?? []) known(`stop_rules.${r.key}`, q, team.questions, "question");
  }

  // states, moves, flow
  for (const s of team.states) {
    const at = `states.${s.key}`;
    const open = s.kind !== "closed";
    if (open && (s.next === undefined || s.days === undefined || s.owner === undefined))
      say(`${at}: an open state needs next, days and owner`);
    if (!open && (s.next ?? s.days ?? s.owner) !== undefined)
      say(`${at}: a closed state has no next, days or owner`);
    if ((s.kind === "waiting") !== (s.waits_for !== undefined))
      say(`${at}: a waiting state, and only one, says whom it waits for`);
    if ((s.waits_for === "customer") !== (s.asks !== undefined))
      say(`${at}: a state that waits for the customer, and only one, says what it asks`);
    if (s.owner && "agent" in s.owner) known(at, s.owner.agent, team.agents, "agent");
  }
  for (const [from, to] of Object.entries(team.moves))
    for (const k of [from, ...to]) known(`moves.${from}`, k, team.states, "state");
  const kindOf = (k: string) => team.states.find((s) => s.key === k)?.kind;
  known("flow.start", team.flow.start, team.states, "state");
  if (kindOf(team.flow.start) !== "new") say("flow.start: it must be a state of the kind new");
  const flows: [string, Partial<TeamFile["flow"]["card"]>][] = [
    ["flow.card", team.flow.card],
    ["flow.file", team.flow.file],
  ];
  for (const [m, f] of Object.entries(team.flow.modes)) {
    known("flow.modes", m, team.modes, "mode");
    if (f.card) flows.push([`flow.modes.${m}.card`, f.card]);
    if (f.file) flows.push([`flow.modes.${m}.file`, f.file]);
  }
  for (const [at, f] of flows) {
    for (const k of [f.passed, f.one_answer, f.under_line])
      if (k !== undefined) {
        known(at, k, team.states, "state");
        if (kindOf(k) === "closed") say(`${at}: "${k}" is closed. Only stopped closes a case`);
        if (at.endsWith("card") && team.states.find((s) => s.key === k)?.asks === "decision")
          say(`${at}: "${k}" asks for a decision, and after the quick score no claim is checked`);
      }
    if (f.stopped) {
      known(`${at}.stopped`, f.stopped.state, team.states, "state");
      if (kindOf(f.stopped.state) !== "closed")
        say(`${at}.stopped: the state must be a closed one`);
      if (team.results.find((r) => r.key === f.stopped?.result)?.kind !== "stopped")
        say(`${at}.stopped: the result must be one of the kind stopped`);
    }
  }

  // the profile and the instructions
  if (profile.team !== team.team) say(`profile.yaml is for the team "${profile.team}"`);
  for (const k of twice(profile.lines.map((l) => l.key))) say(`profile.lines: "${k}" stands twice`);
  for (const l of profile.lines)
    if (l.status === "confirmed" && !(l.confirmed_by && l.confirmed_on))
      say(`profile.lines.${l.key}: confirmed needs confirmed_by and confirmed_on`);
  for (const a of team.agents)
    if (!instructions[a.instructions]?.trim())
      say(`agents.${a.key}: ${a.instructions} is missing or empty`);
  return faults;
}

const hostOf = (address: string) => {
  try {
    return new URL(address).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
};

const isUnder = (host: string, sites: readonly string[]) =>
  sites.some((s) => host === s || host.endsWith(`.${s}`));

/** What must hold inside the times of any agent's work. They are moments: two time zones can stand in one file. */
export const workFaults = ({ started_at, ended_at }: ClaimsFile["work"]): string[] =>
  Date.parse(ended_at) < Date.parse(started_at) ? ["work: it ended before it started"] : [];

/** Nothing read on a site that lets no program in is taken. That we stayed out of it may be said. */
export function siteFaults(file: ClaimsFile, sites: readonly SiteLine[]): string[] {
  const shut = (address: string | undefined) =>
    address === undefined ? null : doorOf(hostOf(address), { sites, closed: [], own: [] });
  return file.claims.flatMap((c) => {
    const read = (c.looked_at ?? []).filter((l) => l.opened !== "refused").map((l) => l.address);
    const why = new Set([c.source?.address, ...read].map(shut));
    return [
      ...(why.has("ask")
        ? [`claim ${c.key}: its page is on a site whose terms want to be asked first`]
        : []),
      ...(why.has("closed")
        ? [`claim ${c.key}: its page is on a site that is closed to programs`]
        : []),
    ];
  });
}

/** What an answer needs to know of a claim it names. */
export type Earlier = Pick<ClaimsFile["claims"][number], "question" | "mark" | "absent">;

/**
 * What must hold between a researcher's file and the team's version. "answered" holds the questions the case has a claim
 * for already, "before" each claim that is in it, by its number. "known" are the people it named so far.
 */
export function claimsFaults(
  file: ClaimsFile,
  { team }: VersionFile,
  answered: ReadonlySet<string>,
  before: ReadonlyMap<number, Earlier> = new Map(),
  known: Known = { people: [], company: [] },
): string[] {
  const faults = workFaults(file.work);
  const say = (text: string) => faults.push(text);
  const questions = new Map(team.questions.map((q) => [q.key, q]));
  const signals = new Map(team.score.flatMap((p) => p.signals).map((s) => [s.key, s]));
  const rules = new Map(team.stop_rules.map((r) => [r.key, r]));
  const claims = new Map(file.claims.map((c) => [c.key, c]));

  if (!team.agents.some((a) => a.key === file.by.agent))
    say(`by: the team has no agent "${file.by.agent}"`);
  for (const k of twice(file.claims.map((c) => c.key))) say(`claims: "${k}" stands twice`);
  for (const c of file.claims) {
    const at = `claim ${c.key}`;
    if (!questions.has(c.question)) say(`${at}: there is no question "${c.question}"`);
    if ((c.event ?? null) !== null && !team.events.some((e) => e.key === c.event))
      say(`${at}: there is no event "${c.event}"`);
    if (((c.event ?? null) === null) !== ((c.happened_on ?? null) === null))
      say(`${at}: an event needs its day, and a day its event`);
    // "Nobody was found" and "unknown" name nobody.
    const names = c.mark === "guess" || (c.mark === "sourced" && !c.absent);
    if (questions.get(c.question)?.about === "person" && names && !c.about_person)
      say(
        `${at}: this question is about people, so it needs about_person ("p1", the same for one person)`,
      );
    if (c.read_at && Date.parse(c.read_at) > Date.parse(file.work.ended_at))
      say(`${at}: read_at is later than the end of the work`);
    if (c.absent && c.mark !== "sourced") say(`${at}: only a sourced claim can be absent`);
    if (c.mark === "sourced" && c.absent) {
      if (!c.looked_at || !c.read_at) say(`${at}: absent needs looked_at and read_at`);
      else if (c.looked_at.some((l) => l.opened !== "content"))
        say(`${at}: a page did not open with content, so this is unknown, not absent`);
      if (c.quote || c.source) say(`${at}: absent has no words to quote and no source of its own`);
    } else if (c.mark === "sourced") {
      if (!c.source || !c.quote || !c.read_at)
        say(`${at}: sourced needs source, quote and read_at`);
    } else if (c.mark === "guess") {
      if (!c.basis) say(`${at}: a guess needs its basis`);
      if (c.quote || c.source) say(`${at}: a guess has no source of its own`);
    } else {
      if (!c.looked_at) say(`${at}: unknown needs looked_at`);
      if (c.value || c.quote || c.source) say(`${at}: unknown has no value, quote or source`);
    }
    for (const address of [c.source?.address, ...(c.looked_at ?? []).map((l) => l.address)]) {
      const host = address === undefined ? "" : hostOf(address);
      if (isUnder(host, team.closed_hosts)) say(`${at}: ${host} is closed to us`);
    }
  }
  const company = [file.case, ...known.company];
  for (const [key, label] of unlabelled(file.claims, team, { ...known, company }))
    say(
      `claim ${key}: a person's name stands in it, so it needs their label: about_person "${label}"`,
    );
  for (const t of file.ties) {
    for (const k of [t.from, t.to])
      if (typeof k === "string" && !claims.has(k)) say(`ties: there is no claim "${k}"`);
      else if (typeof k === "number" && !before.has(k))
        say(`ties: there is no claim ${k} in this case`);
    if (t.from === t.to) say(`ties: "${t.from}" is tied to itself`);
  }
  const claimOf = (k: string | number) => (typeof k === "string" ? claims.get(k) : before.get(k));
  /** An answer stands on claims that answer one of its own questions. The team's file says which those are. */
  const standsOn = (at: string, key: string, keys: readonly (string | number)[]) => {
    for (const k of keys) {
      const isNew = typeof k === "string";
      const about = claimOf(k)?.question;
      const name = isNew ? `"${k}"` : `${k}`;
      if (about === undefined)
        say(`${at}: there is no claim ${name}${isNew ? "" : " in this case"}`);
      else if (questions.get(about)?.feeds.includes(key) === false)
        say(`${at}: claim ${name} answers "${about}", which says nothing about it`);
    }
  };
  for (const k of twice(file.signals.map((s) => s.signal))) say(`signals: "${k}" stands twice`);
  for (const s of file.signals) {
    const known = signals.get(s.signal);
    if (!known) say(`signals: there is no signal "${s.signal}"`);
    else if (s.answer === "half" && !known.half) say(`signal ${s.signal}: it has no half`);
    if (known) standsOn(`signal ${s.signal}`, s.signal, s.claims);
  }
  for (const k of twice(file.stops.map((s) => s.rule))) say(`stops: "${k}" stands twice`);
  for (const s of file.stops) {
    const known = rules.get(s.rule);
    if (!known) say(`stops: there is no stop rule "${s.rule}"`);
    else if (known.view !== undefined)
      say(`stop ${s.rule}: the agent that argues against answers it, so leave it out`);
    else if (known.list !== undefined)
      say(`stop ${s.rule}: code answers it from the customer's list, so leave it out`);
    else {
      standsOn(`stop ${s.rule}`, s.rule, s.claims);
      // "It is a bank, and banks sell no goods" is proven by a page. "Its name is not on the list" is not.
      const isShown = s.claims.some((k) => {
        const c = claimOf(k);
        return c?.mark === "sourced" && !c.absent;
      });
      if (known.look_up !== undefined && s.answer === "no" && !isShown)
        say(
          `stop ${s.rule}: only a person may say no to it, after looking it up. A no of yours needs a claim with a page that says why the rule can't meet this brand. Otherwise it is unknown`,
        );
    }
  }
  const have = new Set([...answered, ...file.claims.map((c) => c.question)]);
  for (const q of askedOf(team))
    if (q.must && isAsked(q.depth, file.depth) && !have.has(q.key))
      say(`question ${q.key}: no claim. If nothing was found, hand in an unknown`);
  return faults;
}

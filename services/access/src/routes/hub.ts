// The customer's hub: everything under /api/c/hub (docs/contracts/api.md, "The customer's hub").
//
//   GET /api/c/hub/frame        whose hub it is, who is signed in, and which sides are open to them
//   GET /api/c/hub/home         the main page. Opening it is the visit from which the next news are counted
//   GET /api/c/hub/plan         every product with its stages, and the tasks of both sides
//   GET /api/c/hub/stages/:no   one stage whole
//   GET /api/c/hub/meetings     every meeting, the newest start first
//   GET /api/c/hub/meetings/search?q=   a word or a decision in the shared notes
//   GET /api/c/hub/meetings/:no one meeting whole
//   GET /api/c/hub/requests     every request, and how soon we answer one
//   GET /api/c/hub/requests/:no one request whole, with what was said under it
//   GET /api/c/hub/people       the people of both sides, and who opens which system
//   GET /api/c/hub/documents    the papers, the guides, and the files that belong to nothing else
//   GET /api/c/hub/results      the agreed measures with their values, and the hours they give back
//   GET /api/c/hub/files/:no    a file, always as a download
//   GET /api/c/hub/calendar     whether this person has a private calendar address (routes/calendar.ts answers it)
//   PUT /api/c/hub/files/:id    the bytes of a file that "add_file" announced
//   POST /api/c/hub/acts/:act   what a customer does: an answer to a day or an approval, a task done, a request, a line
//
// Mounted before the customer's other calls (app.ts), with the same sign-in and cookie. Every call here runs in the hub's
// own door (data/hub/tx.ts): the customer comes from the session, and no address, body or header names one. Every answer
// passes its shape of contracts/hub.ts before it leaves, which also takes away what the shape does not name.

import {
  HUB_ACTS,
  HUB_FILE_MAX_BYTES,
  HUB_SEARCH_LETTERS,
  type HubRefusal,
  hubCalendar,
  hubDocuments,
  hubFileSent,
  hubFrame,
  hubHome,
  hubMeeting,
  hubMeetingSearch,
  hubMeetings,
  hubPeople,
  hubPlan,
  hubRequest,
  hubRequests,
  hubResults,
  hubStage,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { customerOf, type Found } from "../auth/customer.js";
import { acts, HubRefused, isAct, refusalOf } from "../data/hub/acts.js";
import { calendar } from "../data/hub/calendar.js";
import { download, keep } from "../data/hub/files.js";
import { frame } from "../data/hub/frame.js";
import { home } from "../data/hub/home.js";
import { meeting, meetings, search } from "../data/hub/meetings.js";
import { documents } from "../data/hub/papers.js";
import { people } from "../data/hub/people.js";
import { plan, stage } from "../data/hub/plan.js";
import { request, requests } from "../data/hub/requests.js";
import { results } from "../data/hub/results.js";
import { type HubTx, hubWork, NotOpen } from "../data/hub/tx.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { numberIn, sendFile } from "./hub-parts.js";

type Theirs = { Variables: { who: Found } };

/** A thing of another customer, one that is not there and a call there is not: the same answer, word for word. */
const nothing = (c: Context) => refused(c, "not_found");

/** The longest text an act takes is 5,000 letters. */
const ACT_LIMIT_BYTES = 64 * 1024;

const STATUS: Record<HubRefusal, 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429> = {
  not_signed_in: 401,
  not_open: 403,
  not_found: 404,
  bad_request: 400,
  not_yours: 403,
  already_answered: 409,
  already_done: 409,
  meeting_over: 409,
  too_large: 413,
  type_not_taken: 415,
  too_many: 429,
};
const refused = (c: Context, word: HubRefusal) => c.json({ error: word }, STATUS[word]);

export function hubRoutes(platform: Platform, data: Data) {
  const api = new Hono<Theirs>();

  api.use("*", async (c, next) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    c.set("who", who);
    return next();
  });

  /** One piece of work in the hub, for the person of this request. */
  const inHub = <T>(c: Context<Theirs>, run: (tx: HubTx) => Promise<T>): Promise<T> => {
    if (!platform.hubDb) throw new Error("no hub pool");
    return hubWork(platform.hubDb, c.get("who").sessionId, run);
  };

  api.get("/frame", async (c) => {
    const found = await inHub(c, frame);
    const { person, sessionId } = c.get("who");
    const place = await data.customerPlace(sessionId, person.id);
    // Nothing in the panel waits for a customer today: what it asks of a person, it asks of us.
    const panel = place?.panel ? { waits: 0 } : null;
    const work = place?.work ? { waits: 0 } : null;
    return c.json(hubFrame.parse({ ...found, sides: { ...found.sides, work, panel } }));
  });

  api.get("/home", async (c) => c.json(hubHome.parse(await inHub(c, home))));
  api.get("/plan", async (c) => c.json(hubPlan.parse(await inHub(c, plan))));
  api.get("/people", async (c) => c.json(hubPeople.parse(await inHub(c, people))));
  api.get("/meetings", async (c) => c.json(hubMeetings.parse(await inHub(c, meetings))));
  api.get("/requests", async (c) => c.json(hubRequests.parse(await inHub(c, requests))));
  api.get("/documents", async (c) => c.json(hubDocuments.parse(await inHub(c, documents))));
  api.get("/results", async (c) => c.json(hubResults.parse(await inHub(c, results))));
  api.get("/calendar", async (c) => c.json(hubCalendar.parse(await inHub(c, calendar))));

  api.get("/stages/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    // The door is asked for a number that cannot be one too: who may not come in learns nothing of the address.
    const found = await inHub(c, async (tx) => (no === null ? null : stage(tx, no)));
    return found === null ? nothing(c) : c.json(hubStage.parse(found));
  });

  api.get("/meetings/search", async (c) => {
    const words = (c.req.query("q") ?? "").trim();
    const fits = words.length >= HUB_SEARCH_LETTERS.min && words.length <= HUB_SEARCH_LETTERS.max;
    // As with a number: who may not come in is told that first. A zero byte is in no text.
    const found = await inHub(c, async (tx) => {
      if (!fits || words.includes("\0")) throw new HubRefused("bad_request");
      return search(tx, words);
    });
    return c.json(hubMeetingSearch.parse(found));
  });

  api.get("/meetings/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    const found = await inHub(c, async (tx) => (no === null ? null : meeting(tx, no)));
    return found === null ? nothing(c) : c.json(hubMeeting.parse(found));
  });

  api.get("/requests/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    const found = await inHub(c, async (tx) => (no === null ? null : request(tx, no)));
    return found === null ? nothing(c) : c.json(hubRequest.parse(found));
  });

  api.post(
    "/acts/:act",
    bodyLimit({ maxSize: ACT_LIMIT_BYTES, onError: (c) => refused(c, "bad_request") }),
    async (c) => {
      const name = c.req.param("act");
      const sent: unknown = await c.req.json().catch(() => undefined);
      // As with a stage: who may not come in is told that first, whatever they sent.
      const done = await inHub(c, async (tx) => {
        if (!isAct(name)) throw new HubRefused("not_found");
        // The one number that has a word of its own when it is over its limit.
        const bytes = (sent as { bytes?: unknown } | null | undefined)?.bytes;
        if (name === "add_file" && typeof bytes === "number" && bytes > HUB_FILE_MAX_BYTES) {
          throw new HubRefused("too_large");
        }
        const body = HUB_ACTS[name].body.safeParse(sent);
        if (!body.success) throw new HubRefused("bad_request");
        // The name picks the shape and the act together. TypeScript cannot follow one name through two lists.
        const act = acts[name] as (
          tx: HubTx,
          b: unknown,
          s: Platform["crypto"],
        ) => Promise<unknown>;
        return HUB_ACTS[name].answer.parse(await act(tx, body.data, platform.crypto));
      });
      return c.json(done);
    },
  );

  api.get("/files/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    const found = await inHub(c, async (tx) => (no === null ? null : download(tx, no)));
    return (found && (await sendFile(platform, found, c.req.method === "HEAD"))) ?? nothing(c);
  });

  api.put("/files/:id", async (c) => {
    const no = await keep(platform, (run) => inHub(c, run), {
      id: c.req.param("id"),
      body: c.req.raw.body,
      length: c.req.header("content-length"),
    });
    return c.json(hubFileSent.parse({ ok: true, no }));
  });

  // Signed in, and no such call: the same words as for a thing that is not there.
  api.all("*", (c) => nothing(c));

  api.onError((cause, c) => {
    if (cause instanceof NotOpen) return refused(c, "not_open");
    const word = refusalOf(cause);
    if (word !== null) return refused(c, word);
    throw cause;
  });

  return api;
}

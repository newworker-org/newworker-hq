// A customer's work from a screen: the two ways in, and the pages to look at (docs/contracts/api.md, "A customer's cases").
//
//   POST /api/cases/files   one way in for files: a customer, a new version of a team, or what an agent wrote for a case
//   POST /api/cases/start   a new case, or an old one put back to work
//   POST /api/cases/open-again   a person opens a closed case again, and says why
//   POST /api/cases/run     orders a run of the team on a case, or says what it would start
//   POST /api/cases/run/stop, /api/cases/run/go-on
//   GET  /cases             every case, with both ways in as plain forms
//   GET  /cases/:id         the page of a case, with its runs and the form that starts one
//   GET  /cases/runs/:id    the page of a run: every step with its time and cost
//
// All of them say what the commands say (src/customer/take-in.ts, run-order.ts). The set-up robot of the test copy may hand
// in, start work, order and stop runs, and look, and nothing else here or anywhere (SETUP_WAYS in auth/sign-in.ts).
// Nothing here erases, decides for the customer, or lets anybody into HQ. What a run may cost stands in its order, and the
// money wrapper holds it to that, to the product's month and to the total.

import { caseWayRefusal, caseWayReply } from "@hq/contracts";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { hqStyle } from "../customer/hq-style.js";
import { casePage, writtenCase } from "../customer/page.js";
import type { Files } from "../customer/read.js";
import { inWords, limitOf, Mistyped, orderOf, planned } from "../customer/run-order.js";
import { isAlive, runPage, runsOnCase } from "../customer/run-page.js";
import { answerPage, shelfPage } from "../customer/shelf-page.js";
import { filesIn, standing } from "../customer/take-in.js";
import { type Customers, customers, Refused, type RunPlan } from "../data/customer/index.js";
import type { Platform } from "../platform/types.js";
import { GUEST_HEADERS } from "../share/headers.js";

/** A team's folder is about 100 KB, a deep case's claims about as much. */
const BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const ID = z.guid();

/** Its own style and HQ's fonts, forms back to HQ, and nothing else: no script, no frame, no other host. */
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function sendPage(c: Context, html: string, status: 200 | 404 | 422 = 200): Response {
  for (const [name, value] of Object.entries(GUEST_HEADERS)) c.header(name, value);
  c.header("content-security-policy", CSP);
  return c.html(html, status);
}

export function caseWays(platform: Platform) {
  const ways = new Hono<SignedIn>();
  const db = customers(platform.db, platform.clock);
  const limit = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });

  type Done = { lines: string[]; case?: string | null; run?: string; title?: string };
  /** One form, taken in and answered: a page for a browser's own form, else JSON. */
  const way =
    (run: (form: FormData, who: string) => Promise<Done>) => async (c: Context<SignedIn>) => {
      const person = c.get("person");
      if (!mayMake(person.role, "workOnCases")) return c.json({ error: "not_allowed" }, 403);
      let form: FormData;
      try {
        form = await c.req.formData();
      } catch {
        return c.json({ error: "bad_request" }, 400);
      }
      const isPage = c.req.header("accept")?.includes("text/html") ?? false;
      try {
        const done = await run(form, `ours:${person.id}`);
        const { lines, title = "Oldu" } = done;
        const to = { case: done.case ?? null, ...(done.run ? { run: done.run } : {}) };
        if (isPage)
          return sendPage(c, answerPage(title, lines, to, await hqStyle(platform.assets)));
        return c.json(caseWayReply.parse({ ok: true, lines, ...to }));
      } catch (cause) {
        if (!(cause instanceof Refused || cause instanceof Mistyped)) throw cause;
        const lines = cause instanceof Refused ? cause.lines : [cause.message];
        if (isPage) {
          const title = "Olmadı, hiçbir şey değişmedi";
          const page = answerPage(title, lines, { case: null }, await hqStyle(platform.assets));
          return sendPage(c, page, 422);
        }
        return c.json(caseWayRefusal.parse({ error: "refused", lines }), 422);
      }
    };

  ways.post(
    "/cases/files",
    limit,
    way(async (form, who) => {
      const files = await filesOf(form);
      const { to = null, folder = "" } = fieldsOf(form);
      return filesIn(db, files, { to, folder, who });
    }),
  );
  ways.post(
    "/cases/start",
    limit,
    way(async (form, who) => {
      const stands = await start(db, form, who);
      return { lines: standing(stands), case: stands.id };
    }),
  );
  ways.post(
    "/cases/open-again",
    limit,
    way(async (form, who) => {
      const { case: closed = "", reason } = fieldsOf(form);
      const stands = await db.openAgain(idIn(closed, "case"), who, reason);
      return { lines: standing(stands), case: stands.id };
    }),
  );

  /** What may be ordered here. Refused where nothing would work on it: a run would wait and nobody would know why. */
  const offer = () => {
    const here = platform.caseRuns;
    if (!here) throw new Refused(["No program works on runs in this HQ, so none can be ordered"]);
    if (here.missing) throw new Refused([`No run starts here yet. ${here.missing}`]);
    return here;
  };
  ways.post(
    "/cases/run",
    limit,
    way(async (form, who) => {
      const { case: caseId = "", dry, ...typed } = fieldsOf(form);
      const here = offer();
      const order = { ...orderOf(typed, here), caseId: idIn(caseId, "case"), who };
      const says = (plan: RunPlan) => planned(typed.setup ?? "", order, plan);
      if (dry === "yes") {
        const lines = says(await db.planRun(order));
        return { title: "Başlamadı. Bu başlardı", lines, case: caseId };
      }
      const run = await db.orderRun(order);
      return { lines: [`run ${run.id} is ordered`, ...says(run)], case: caseId, run: run.id };
    }),
  );
  /** Where it stands after what was done with it. */
  const stood = async (run: string): Promise<Done> => {
    const s = await db.runStands(run);
    return { lines: [`run ${run}: ${inWords(s)}`], case: s.caseId, run };
  };
  ways.post(
    "/cases/run/stop",
    limit,
    way(async (form, who) => {
      const run = idIn(fieldsOf(form).run ?? "", "run");
      if ((await db.stopRun(run, who)) === 0)
        throw new Refused([`This run is ${(await db.runStands(run)).state} already`]);
      return stood(run);
    }),
  );
  ways.post(
    "/cases/run/go-on",
    limit,
    way(async (form, who) => {
      const { run: id = "", limit: typed } = fieldsOf(form);
      const run = idIn(id, "run");
      const { limitUsdMost } = offer();
      await db.goOnRun(run, who, typed === undefined ? undefined : limitOf(typed, limitUsdMost));
      return stood(run);
    }),
  );
  return ways;
}

/** The form's words. A field that was left empty was not given. */
const fieldsOf = (form: FormData): Record<string, string | undefined> =>
  Object.fromEntries(
    [...form].flatMap(([name, v]) => (typeof v === "string" && v.trim() ? [[name, v.trim()]] : [])),
  );

async function filesOf(form: FormData): Promise<Files> {
  const files = new Map<string, string>();
  // A browser sends a file field that was left empty as a file without a name.
  for (const f of form.getAll("file"))
    if (f instanceof File && f.name !== "")
      files.set(f.name.split(/[\\/]/).at(-1) ?? f.name, await f.text());
  return files;
}

function start(db: Customers, form: FormData, who: string) {
  const { case: old, product, mode = "", name = "", address = null, ...more } = fieldsOf(form);
  if (old !== undefined) return db.backToWork(idIn(old, "case"), who);
  return db.openCase({
    productId: idIn(product ?? "", "product"),
    ...{ mode, name, address, who },
    otherNames: form.getAll("other_name").flatMap((n) => (typeof n === "string" && n.trim()) || []),
    fields: Object.fromEntries(
      Object.entries(more).flatMap(([k, v]) =>
        k.startsWith("field.") && v !== undefined ? [[k.slice("field.".length), v]] : [],
      ),
    ),
    sameName: more.same_name === "yes",
  });
}
function idIn(text: string, what: string): string {
  if (!ID.safeParse(text).success) throw new Refused([`Say which ${what}: its id is missing`]);
  return text;
}

/** The pages. "signedIn" is our own sign-in: they stand outside /api, where the API's own step does not reach. */
export function casePages(platform: Platform, signedIn: MiddlewareHandler<SignedIn>) {
  const pages = new Hono<SignedIn>();
  const db = customers(platform.db, platform.clock);
  pages.use("*", signedIn);
  pages.use("*", async (c, next) =>
    mayMake(c.get("person").role, "workOnCases") ? next() : c.json({ error: "not_allowed" }, 403),
  );
  pages.get("/", async (c) =>
    sendPage(c, shelfPage(await db.shelves(), await hqStyle(platform.assets))),
  );
  const here = platform.caseRuns ?? null;
  /** A page by its id. Nobody's, or no id: not found. */
  const byId =
    (show: (id: string, c: Context<SignedIn>) => Promise<string | Response>) =>
    async (c: Context<SignedIn>) => {
      const id = c.req.param("id") ?? "";
      if (!ID.safeParse(id).success) return c.text("Not found", 404);
      try {
        const page = await show(id, c);
        return typeof page === "string" ? sendPage(c, page) : page;
      } catch (cause) {
        if (cause instanceof Refused) return c.text("Not found", 404);
        throw cause;
      }
    };
  pages.get(
    "/runs/:id",
    byId(async (id, c) => {
      const run = await db.runToLookAt(id);
      // It asked for itself again, and that is over: back to its own address, which a person may open again.
      if (c.req.query("again") !== undefined && !isAlive(run))
        return c.redirect(`/cases/runs/${id}`);
      return runPage(run, here, await hqStyle(platform.assets));
    }),
  );
  pages.get(
    "/:id",
    byId(async (id) => {
      const { text, names, runs, sites } = await db.toLookAt(id);
      const tokens = await hqStyle(platform.assets);
      return casePage(writtenCase.parse(JSON.parse(text)), names, {
        ...{ tokens, fonts: "", live: true, sites },
        runs: (c) => runsOnCase({ ...c, runs, timeZone: names.time_zone }, here),
      });
    }),
  );
  return pages;
}

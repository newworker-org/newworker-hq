// A customer's work from a screen: the two ways in, and the pages to look at (docs/contracts/api.md, "A customer's cases").
//
//   POST /api/cases/files   one way in for files: a customer, a new version of a team, or what an agent wrote for a case
//   POST /api/cases/start   a new case, or an old one put back to work
//   POST /api/cases/open-again   a person opens a closed case again, and says why
//   GET  /cases             every case, with both ways in as plain forms
//   GET  /cases/:id         the page of a case
//
// Both ways in say what the commands say (src/customer/take-in.ts). The set-up robot of the test copy may use them and
// look, and nothing else here or anywhere (SETUP_WAYS in auth/sign-in.ts). Nothing here erases, decides for the customer,
// or lets anybody into HQ.

import { caseWayRefusal, caseWayReply } from "@hq/contracts";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { hqStyle } from "../customer/hq-style.js";
import { casePage, writtenCase } from "../customer/page.js";
import type { Files } from "../customer/read.js";
import { answerPage, shelfPage } from "../customer/shelf-page.js";
import { filesIn, standing } from "../customer/take-in.js";
import { type Customers, customers, Refused } from "../data/customer/index.js";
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

  type Done = { lines: string[]; case?: string | null };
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
        const caseId = done.case ?? null;
        if (isPage)
          return sendPage(c, answerPage(true, done.lines, caseId, await hqStyle(platform.assets)));
        return c.json(caseWayReply.parse({ ok: true, lines: done.lines, case: caseId }));
      } catch (cause) {
        if (!(cause instanceof Refused)) throw cause;
        if (isPage)
          return sendPage(
            c,
            answerPage(false, cause.lines, null, await hqStyle(platform.assets)),
            422,
          );
        return c.json(caseWayRefusal.parse({ error: "refused", lines: cause.lines }), 422);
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
  pages.get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID.safeParse(id).success) return c.text("Not found", 404);
    try {
      const { text, names } = await db.toLookAt(id);
      const w = writtenCase.parse(JSON.parse(text));
      const look = { tokens: await hqStyle(platform.assets), fonts: "", live: true };
      return sendPage(c, casePage(w, names, look));
    } catch (cause) {
      if (cause instanceof Refused) return c.text("Not found", 404);
      throw cause;
    }
  });
  return pages;
}

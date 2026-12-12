// The guest page at scale: 100,000 room facts in the 5 shown areas of a company Brain, 5,000 things and 20,000 facts
// that are not for the room. A wall-clock budget on heavy work, so it runs ALONE (vitest.config.ts): after every
// other file, in a database of its own. The rules of the guest door are in share.test.ts.

import { randomInt } from "node:crypto";
import type { MapReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGuestData, guestWork } from "../../src/data/guest.js";
import { nodeCrypto } from "../../src/platform/node.js";
import type { DbClient, DbPool } from "../../src/platform/types.js";
import { devSettings } from "../support/platform.js";
import { addPerson, approveBrain, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function madeBrain() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Misafir ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return (reply.json as { brain: { id: string; slug: string; name: string } }).brain;
}

/** A frozen room edition of the Brain that cites every fact marked for the room (0031: a link reads only those). */
async function edition(brainId: string) {
  const made = await asOwner<{ id: string }>(
    `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
     values ($1, 'brain', '', 1, true, '{"people":[]}', 1, 'reporter') returning id::text`,
    [brainId],
    true,
  );
  const id = made[0]?.id as string;
  await asOwner(
    `insert into report_claim (report_id, brain_id, claim_id, used)
     select $1, $2, c.id, true from claim c where c.brain_id = $2 and c.seen_by = 'room'`,
    [id, brainId],
    true,
  );
  await asOwner("update report set frozen = true where id = $1", [id], true);
  return id;
}

async function link(brainId: string, reportId: string | null = null) {
  const token = nodeCrypto.randomToken();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await approveBrain(brainId);
  await asOwner(
    `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers, expires_at,
                             report_id)
     values ($1, $2, $3, $4, false, false, now() + interval '5 days', $5)`,
    [
      brainId,
      await nodeCrypto.sha256Hex(token),
      await nodeCrypto.sha256Hex(code),
      ["I", "B", "D", "N", "P", "Y", "H", "F"],
      reportId,
    ],
    true,
  );
  return { token, code };
}

/** The pages share_unlock() reads (shared hit + read), from explain (analyze, buffers) of the very call the unlock
 * makes, in a transaction set up by guestWork as the unlock's own is, then rolled back: the try count is not kept. */
async function unlockBlocks(pool: DbPool, l: { token: string; code: string }) {
  const wrong = "000000".replace(/0/g, l.code === "000000" ? "1" : "0");
  const back = Symbol("roll back");
  let plan: unknown;
  try {
    await guestWork(
      pool,
      await nodeCrypto.sha256Hex(l.token),
      await nodeCrypto.sha256Hex(wrong),
      async (tx) => {
        plan = await tx.query(
          "explain (analyze, buffers, format json) select public.share_unlock()",
        );
        throw back;
      },
    );
  } catch (e) {
    if (e !== back) throw e;
  }
  const top = (plan as { "QUERY PLAN": { Plan: Record<string, number> }[] }[])[0]?.["QUERY PLAN"][0]
    ?.Plan;
  if (!top) throw new Error(`no plan: ${JSON.stringify(plan)}`);
  return (top["Shared Hit Blocks"] ?? 0) + (top["Shared Read Blocks"] ?? 0);
}

const unlock = (l: { token: string }, code: string) =>
  h.call(`/api/p/${l.token}/unlock`, { method: "POST", body: { code } });
const page = (l: { token: string }, code: string) =>
  h.call(`/api/p/${l.token}/page`, { headers: { "x-share-code": code } });

describe("at scale: 100,000 room facts in 5 shown areas, 5,000 things, 20,000 facts not for the room", () => {
  it("answers the page in under 1.5 s with at most 40 things an area, and an unlock that does not grow with the Brain", async () => {
    const brain = await madeBrain();
    const AREAS = ["I", "B", "D", "N", "Y"];
    await asOwner(
      `insert into thing (brain_id, name, section_code)
       select $1, 'Örnek Ölçek ' || lpad(i::text, 5, '0'), (array['I','B','D','N','Y'])[1 + i % 5]
         from generate_series(1, 5000) i`,
      [brain.id],
      true,
    );
    const ids = (
      await asOwner<{ id: string }>(
        "select id::text from thing where brain_id = $1 order by name",
        [brain.id],
        true,
      )
    ).map((r) => r.id);
    expect(ids).toHaveLength(5000);
    const insert = (seen: string) =>
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, seen_by, state, trust,
                          check_verdict, checked_by_worker, checked_at)
       select $1, 'fact', ($4::uuid[])[1 + (g % 5000)], (array['I','B','D','N','Y'])[1 + ((g % 5000) + 1) % 5],
              'Örnek kısa', 'Örnek cümle.', 'hand', '${seen}', 'live', 'checked', 'holds', 'checker', now()
         from generate_series($2::int, $3::int) g`;
    for (let from = 0; from < 100_000; from += 5000) {
      await asOwner(insert("room"), [brain.id, from, from + 4999, ids], true);
    }
    for (let from = 0; from < 20_000; from += 5000) {
      await asOwner(insert("us"), [brain.id, from, from + 4999, ids], true);
    }
    // Fresh numbers before the edition is made: its insert of 100,000 links to facts is planned from
    // them. With the numbers of an empty claim table the plan could take ten minutes (10 Dec).
    await asOwner("analyze thing", [], true);
    await asOwner("analyze claim", [], true);
    const l = await link(brain.id, await edition(brain.id));
    await asOwner("analyze report_claim", [], true);

    // the statements of the second piece of work
    const pieces: string[][] = [];
    const real = h.platform.guestDb as DbPool;
    const counting: DbPool = {
      connect: async () => {
        const client = await real.connect();
        const mine: string[] = [];
        pieces.push(mine);
        const query = client.query.bind(client);
        return {
          query: (sql: string, v?: unknown[]) => {
            mine.push(sql);
            return query(sql, v);
          },
          release: (d?: boolean) => client.release(d),
        } as DbClient;
      },
    };
    const data = createGuestData(counting, nodeCrypto);
    await data.page(l.token, l.code, 40); // warm up
    pieces.length = 0;

    const t0 = performance.now();
    const reply = await data.page(l.token, l.code, 40);
    const pageMs = performance.now() - t0;
    expect(reply.answer).toBe("ok");
    if (reply.answer !== "ok") return;
    const readStatements = (pieces[1] as string[]).length;
    expect(readStatements).toBeLessThanOrEqual(8);
    const map: MapReply = reply.page.map;
    for (const code of AREAS) {
      expect(map.things.filter((t) => t.section_code === code).length).toBeLessThanOrEqual(40);
    }
    expect(map.things.length).toBe(200);
    expect(map.sections.reduce((n, s) => n + (s.things ?? 0), 0)).toBe(5000);
    expect(map.total.claims).toBe(100_000); // only the room's facts: the 20,000 of ours are not counted
    // The unlock is one statement on the link, found by its token's hash: it does not grow with the Brain. That is
    // what is measured: the same unlock on a link of a new, empty Brain and on this one, taken in turn (so load on
    // the machine falls on both alike), best of seven each, and the statements each sends. The time of one unlock is
    // mostly the commit of its try count, which measures the disk and the processor, not the Brain (T9b; the old
    // absolute 20 ms went red at 21 to 27 ms under load). Seven wrong codes stay under the lock at ten.
    const small = await link((await madeBrain()).id);
    const unlockStatements: number[][] = [[], []];
    const timed = async (l: { token: string; code: string }, side: 0 | 1) => {
      const w = "000000".replace(/0/g, l.code === "000000" ? "1" : "0");
      pieces.length = 0;
      const u0 = performance.now();
      const answer = await data.unlock(l.token, w);
      const ms = performance.now() - u0;
      expect(answer).toBe("wrong");
      unlockStatements[side]?.push(pieces.flat().length);
      return ms;
    };
    let smallMs = Number.POSITIVE_INFINITY;
    let bigMs = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 7; i += 1) {
      smallMs = Math.min(smallMs, await timed(small, 0));
      bigMs = Math.min(bigMs, await timed(l, 1));
    }
    // The same fixed number of statements for both links, every time: begin, the role, the link's names, the
    // unlock, commit. One more statement in the unlock, on both links alike, fails here.
    const sent = new Set(unlockStatements.flat());
    expect([...sent], JSON.stringify(unlockStatements)).toEqual([5]);
    // The link is found through the index on its token's hash, not by a walk of the table.
    const plan = JSON.stringify(
      await asOwner(
        "explain (format json) select 1 from share_link where token_sha256 = $1",
        ["ornek"],
        true,
      ),
    );
    expect(plan).toMatch(/Index (Only )?Scan/);
    expect(plan).not.toMatch(/Seq Scan/);
    // MARGIN: the big Brain's best unlock against the empty one's, in the same run. Measured by T9b (Dec 2026, this
    // 4-core machine shared with other builders, 4 runs, not 20 under a heavy run): big 0.9 to 1.5 ms, small 1.0 to
    // 1.3 ms. The pages counted below are what catches a scan; this keeps a guard on time as well.
    expect(
      bigMs,
      `unlock: big ${bigMs.toFixed(1)} ms, small ${smallMs.toFixed(1)} ms`,
    ).toBeLessThan(smallMs * 1.5 + 2);
    const unlockMs = bigMs;
    // WORK, not time: the pages share_unlock() itself reads on each link.
    // The fewest of three each: the first call on a connection may also read the catalog into its cache, which is
    // the connection's warm-up, not the unlock's work.
    const fewest = async (x: { token: string; code: string }) =>
      Math.min(
        await unlockBlocks(real, x),
        await unlockBlocks(real, x),
        await unlockBlocks(real, x),
      );
    const blocks = { big: await fewest(l), small: await fewest(small) };
    console.log(`unlock pages read: big ${blocks.big}, small ${blocks.small}`);
    // LIMIT: the lookup of the link by its token's hash (an index scan), its Brain by key, and the try count's update
    // read 11 pages on each link (T9b, Dec 2026, this machine, quiet). With ten more Brains planted beside them, each
    // with its own link and 12,000 facts, they read 16 and 16 (17 and 15 after an analyze of the whole database): the
    // few more are dead versions of the link's row and catalog pages, not the Brains' facts. Pages are work, not time,
    // so load does not move them. A scratch "perform count(*) from public.claim" in share_unlock() read 3,765 and
    // 3,743: any scan beyond the link fails here, also one that costs the big and the small link alike. The limit
    // is about twice the worst seen.
    expect(blocks.big, JSON.stringify(blocks)).toBeLessThan(35);
    expect(blocks.small, JSON.stringify(blocks)).toBeLessThan(35);
    // The route answers a wrong code as before (untimed; an eighth try, still under the lock at ten).
    expect((await unlock(l, "000000".replace(/0/g, l.code === "000000" ? "1" : "0"))).status).toBe(
      403,
    );
    // the http route too
    const t1 = performance.now();
    const viaRoute = await page(l, l.code);
    const routeMs = performance.now() - t1;
    expect(viaRoute.status).toBe(200);
    console.log(
      `S4A scale: page ${pageMs.toFixed(0)} ms (data), ${routeMs.toFixed(0)} ms (route); unlock ${unlockMs.toFixed(1)} ms big, ${smallMs.toFixed(1)} ms small (best of 7 each), ${[...sent][0]} statements each; statements in the read piece: ${readStatements}`,
    );
    expect(pageMs).toBeLessThan(1500);
    expect(routeMs).toBeLessThan(1500);
  }, 600_000);
});

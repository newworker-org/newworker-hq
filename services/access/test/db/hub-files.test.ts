// A customer's file in the hub: announced, sent, and there only when its bytes came whole and are the announced ones.
// Then who may open it, and that it always comes back as a download. The store is the laptop's folder, a new one each run.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HUB_FILE_MAX_BYTES, HUB_FILES_AN_HOUR } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { folderStore, hubPool } from "../../src/platform/node.js";
import type { FileStore } from "../../src/platform/types.js";
import { hubHarness } from "./hub-support.js";
import { asOwner, cookieFrom } from "./support.js";

const ORIGIN = "http://hq.example";
type Body = Uint8Array | ReadableStream | null;

const folder = mkdtempSync(join(tmpdir(), "hq-hub-files-"));
const store = folderStore(folder);
/** The store with a word for each thing that may break on the way. */
let breaks: Partial<FileStore> = {};
const files: FileStore = {
  ...store,
  put: (...a) => (breaks.put ?? store.put)(...a),
  open: (key) => (breaks.open ?? store.open)?.(key) ?? Promise.resolve(null),
};

let h: Awaited<ReturnType<typeof hubHarness>>;
let pool: ReturnType<typeof hubPool>;
type Side = Awaited<ReturnType<typeof company>>;
let a: Side;
let b: Side;

async function company(name: string) {
  const c = await h.customer(name, 2);
  const [one, two] = (await Promise.all(c.people.map((p) => h.walkIn(c.short, p)))) as [
    string,
    string,
  ];
  const [stage, meeting, held] = [randomUUID(), randomUUID(), randomUUID()];
  await inCustomer(h.pool, c.id, `ours:${h.founder.id}`, async (tx) => {
    await tx.query(
      "insert into hub_stage (id, customer_id, product_id, ord, name, state) values ($1, $2, $3, 1, 'Örnek aşama', 'working')",
      [stage, c.id, c.productId],
    );
    await tx.query(
      "insert into hub_stage_date (customer_id, stage_id, day, state) values ($1, $2, current_date + 9, 'first')",
      [c.id, stage],
    );
    await tx.query(
      `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, state) values
         ($2, $1, 'Örnek toplantı', now() + interval '2 days', 45, 'meet', 'planned'),
         ($3, $1, 'Örnek eski toplantı', now() - interval '2 days', 45, 'meet', 'held')`,
      [c.id, meeting, held],
    );
  });
  return { ...c, one, two, stage, meeting, held };
}

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const act = async (cookie: string | undefined, name: string, body: unknown) => {
  const reply = await h.call(`/api/c/hub/acts/${name}`, {
    method: "POST",
    body,
    ...(cookie && { cookie }),
  });
  return { status: reply.status, json: reply.json as Record<string, unknown> };
};
const about = (bytes: Uint8Array, more: Record<string, unknown> = {}) => ({
  name: "Örnek liste (son).pdf",
  type: "application/pdf",
  bytes: bytes.byteLength,
  sha256: sha(bytes),
  ...more,
});
const announce = async (cookie: string, bytes: Uint8Array, more: Record<string, unknown> = {}) => {
  const reply = await act(cookie, "add_file", about(bytes, more));
  expect(reply, JSON.stringify(reply)).toMatchObject({ status: 200, json: { ok: true } });
  return reply.json.id as string;
};
const put = async (cookie: string | undefined, id: string, body: Body, headers = {}) => {
  const reply = await h.app.request(`${ORIGIN}/api/c/hub/files/${id}`, {
    method: "PUT",
    headers: { "sec-fetch-site": "same-origin", ...(cookie && { cookie }), ...headers },
    body,
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  } as RequestInit);
  return { status: reply.status, json: (await reply.json()) as Record<string, unknown> };
};
const open = (cookie: string | undefined, no: unknown, method = "GET") =>
  h.app.request(`${ORIGIN}/api/c/hub/files/${no}`, { method, headers: cookie ? { cookie } : {} });
const said = (status: number, error: string) => ({ status, json: { error } });
/** Everything that lies in the store: nothing may stay of a file that is none. */
const lies = () =>
  readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
const madeOf = (id: string) => asOwner("select no from hub_file where id = $1", [id], true);

beforeAll(async () => {
  pool = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: pool, files });
  a = await company("Örnek Yollayan");
  b = await company("Örnek Komşu");
}, 60_000);
afterAll(async () => {
  await h.end();
  await pool.end();
  rmSync(folder, { recursive: true, force: true });
});

describe("a file that comes whole", () => {
  it("has a number, opens for both people of the customer, and byte for byte", async () => {
    const bytes = randomBytes(300_000);
    const id = await announce(a.one, bytes);
    expect(await madeOf(id)).toEqual([]);
    const sent = await put(a.one, id, bytes);
    expect(sent).toEqual({ status: 200, json: { ok: true, no: expect.any(Number) } });
    for (const who of [a.one, a.two]) {
      const got = await open(who, sent.json.no);
      expect(got.status).toBe(200);
      expect(sha(new Uint8Array(await got.arrayBuffer()))).toBe(sha(bytes));
    }
    const [row] = await asOwner("select * from hub_file where id = $1", [id], true);
    expect(row).toMatchObject({
      customer_id: a.id,
      name: "Örnek liste (son).pdf",
      type: "application/pdf",
      bytes: 300_000,
      shown: true,
      who: `theirs:${a.first.id}`,
    });
    expect(row?.storage_key).toMatch(new RegExp(`^${a.id}/hub/${id}/[0-9a-f-]{36}$`));
  });

  it("is a download and never a page, whatever it says it is", async () => {
    const bytes = new TextEncoder().encode("<script>alert(1)</script>");
    const id = await announce(a.one, bytes, {
      name: "a'b\r\nx: y.html",
      type: "Text/HTML; charset=utf-8",
    });
    const { no } = (await put(a.one, id, bytes)).json;
    for (const method of ["GET", "HEAD"]) {
      const got = await open(a.one, no, method);
      expect(await got.text()).toBe(method === "GET" ? "<script>alert(1)</script>" : "");
      expect(Object.fromEntries(got.headers)).toMatchObject({
        "content-type": "text/html",
        "content-length": String(bytes.byteLength),
        "content-disposition": "attachment; filename*=UTF-8''a%27b%0D%0Ax%3A%20y.html",
        "content-security-policy": "sandbox; default-src 'none'",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      });
    }
  });

  it("lies where it was sent to: a stage, a meeting, or later under a request", async () => {
    const bytes = randomBytes(10);
    for (const [kind, id] of [
      ["stage", a.stage],
      ["meeting", a.meeting],
    ] as const) {
      const file = await announce(a.one, bytes, { to: { kind, id } });
      expect((await put(a.one, file, bytes)).status).toBe(200);
      const [row] = await asOwner(
        `select ${kind}_id as at from hub_file where id = $1`,
        [file],
        true,
      );
      expect(row).toEqual({ at: id });
    }
    const loose = await announce(a.one, bytes);
    const body = { kind: "ask", title: "Örnek dosyalı istek", files: [loose] };
    // The bytes have not come yet: there is no such file.
    expect(await act(a.one, "send_request", body)).toEqual(said(404, "not_found"));
    await put(a.one, loose, bytes);
    // Another person's file is not theirs to send along.
    expect(await act(a.two, "send_request", body)).toEqual(said(404, "not_found"));
    const first = await act(a.one, "send_request", body);
    expect(first.status).toBe(200);
    // Pressed twice, the file and the request are still one.
    expect(await act(a.one, "send_request", body)).toEqual(first);
    const [row] = await asOwner(
      "select r.no from hub_file f join hub_request r on r.id = f.request_id where f.id = $1",
      [loose],
      true,
    );
    expect(row).toEqual({ no: first.json.no });
    // It lies there now, and moves to no other request.
    expect(await act(a.one, "send_request", { ...body, title: "Örnek ikinci" })).toEqual(
      said(404, "not_found"),
    );
  });
});

describe("a file that does not", () => {
  it("other bytes, too few, too many or none leave no file and no bytes, and may be sent again", async () => {
    const bytes = randomBytes(50_000);
    const id = await announce(a.one, bytes);
    const before = lies();
    const other = Uint8Array.from(bytes);
    other[7] = (other[7] ?? 0) ^ 1;
    const pieces = (...parts: Uint8Array[]) => new Blob(parts).stream();
    for (const [what, body, headers] of [
      ["other bytes", other, {}],
      ["too few", pieces(bytes.subarray(0, 40_000)), {}],
      ["too many", pieces(bytes, bytes), {}],
      ["none", null, {}],
      ["a length that is not the announced one", bytes, { "content-length": "49999" }],
    ] as const) {
      expect([what, await put(a.one, id, body, headers)]).toEqual([what, said(400, "bad_request")]);
      expect([what, lies()]).toEqual([what, before]);
    }
    expect(await madeOf(id)).toEqual([]);
    expect((await put(a.one, id, bytes)).status).toBe(200);
  });

  it("a sending that breaks off in the middle leaves nothing", async () => {
    const bytes = randomBytes(50_000);
    const id = await announce(a.one, bytes);
    const before = lies();
    let n = 0;
    const broken = new ReadableStream({
      pull(controller) {
        if (n++ === 0) controller.enqueue(bytes.subarray(0, 20_000));
        else controller.error(new Error("the line went dead"));
      },
    });
    expect((await put(a.one, id, broken)).status).toBeGreaterThanOrEqual(400);
    expect([await madeOf(id), lies()]).toEqual([[], before]);
  });

  it("a store that breaks, or gives other bytes back, makes no file either", async () => {
    const bytes = randomBytes(1000);
    const id = await announce(a.one, bytes);
    const before = lies();
    try {
      breaks = { put: () => Promise.reject(new Error("the store is down")) };
      expect(await put(a.one, id, bytes)).toEqual(said(500, "server_error"));
      breaks = { open: () => Promise.reject(new Error("the store is down")) };
      expect(await put(a.one, id, bytes)).toEqual(said(500, "server_error"));
      breaks = { open: async () => null };
      expect(await put(a.one, id, bytes)).toEqual(said(400, "bad_request"));
    } finally {
      breaks = {};
    }
    expect([await madeOf(id), lies()]).toEqual([[], before]);
  });

  it("a file whose bytes are gone from the store is not there", async () => {
    const bytes = randomBytes(10);
    const { no } = (await put(a.one, await announce(a.one, bytes), bytes)).json;
    breaks = { open: async () => null };
    const got = await open(a.one, no);
    breaks = {};
    expect([got.status, await got.json()]).toEqual([404, { error: "not_found" }]);
  });
});

describe("an id", () => {
  it("works once, also when the bytes come twice at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      const bytes = randomBytes(5000);
      const id = await announce(a.one, bytes);
      const before = lies();
      const both = await Promise.all([put(a.one, id, bytes), put(a.one, id, bytes)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
      expect(await madeOf(id)).toHaveLength(1);
      // The one that came too late took its own bytes away, not the file's.
      expect(lies()).toBe(before + 1);
      const no = both.find((r) => r.status === 200)?.json.no;
      expect(sha(new Uint8Array(await (await open(a.one, no)).arrayBuffer()))).toBe(sha(bytes));
      expect(await put(a.one, id, bytes)).toEqual(said(404, "not_found"));
    }
  });

  it("is for the sign-in that announced it, for an hour, and for nobody else", async () => {
    const bytes = randomBytes(10);
    const id = await announce(a.one, bytes);
    const before = lies();
    for (const who of [a.two, b.one])
      expect(await put(who, id, bytes)).toEqual(said(404, "not_found"));
    for (const none of [randomUUID(), "1", "x"])
      expect(await put(a.one, none, bytes)).toEqual(said(404, "not_found"));
    await asOwner(
      `do $$ begin
         alter table hub_upload disable trigger user;
         update hub_upload set at = at - interval '61 minutes' where id = '${id}';
         alter table hub_upload enable trigger user;
       end $$`,
      [],
      true,
    );
    expect(await put(a.one, id, bytes)).toEqual(said(404, "not_found"));
    expect([await madeOf(id), lies()]).toEqual([[], before]);
  });
});

describe("what is not taken", () => {
  it("too large, a program, a type that is none, and a body that says too little", async () => {
    const bytes = randomBytes(10);
    for (const [more, status, word] of [
      [{ bytes: HUB_FILE_MAX_BYTES + 1 }, 413, "too_large"],
      [{ name: "kurulum.EXE" }, 415, "type_not_taken"],
      [{ name: "teklif.pdf.lnk " }, 415, "type_not_taken"],
      // Windows drops a dot and a space at the end. The others are letters nobody sees.
      [{ name: "fatura.exe." }, 415, "type_not_taken"],
      [{ name: "fatura.exe . ." }, 415, "type_not_taken"],
      [{ name: "fatura.exe\u200b" }, 415, "type_not_taken"],
      [{ name: "fatura.exe\u202e.\u00a0" }, 415, "type_not_taken"],
      [{ name: "yedek.iso" }, 415, "type_not_taken"],
      [{ name: "yedek.VHDX" }, 415, "type_not_taken"],
      [{ name: ". . ." }, 400, "bad_request"],
      [{ name: "\u200b" }, 400, "bad_request"],
      [{ type: "pdf" }, 415, "type_not_taken"],
      [{ bytes: 0 }, 400, "bad_request"],
      [{ sha256: "x" }, 400, "bad_request"],
      [{ storage_key: "x" }, 400, "bad_request"],
    ] as const) {
      expect([more, await act(a.one, "add_file", about(bytes, more))]).toEqual([
        more,
        said(status, word),
      ]);
    }
    expect((await act(a.one, "add_file", about(bytes, { bytes: HUB_FILE_MAX_BYTES }))).status).toBe(
      200,
    );
  });

  it("an Office file with macros is taken, and a name loses what nobody sees at its end", async () => {
    const bytes = randomBytes(10);
    await announce(a.one, bytes, { name: "Örnek tablo.xlsm" });
    const id = await announce(a.one, bytes, { name: "Örnek tablo.docm. \u200b" });
    const { json } = await put(a.one, id, bytes);
    const name = (await open(a.one, json.no)).headers.get("content-disposition");
    expect(decodeURIComponent(name ?? "")).toBe("attachment; filename*=UTF-8''Örnek tablo.docm");
  });

  it("more than sixty in an hour, sent or only announced, of one person", async () => {
    const c = await h.customer("Örnek Çok", 2);
    const [one, two] = (await Promise.all(c.people.map((p) => h.walkIn(c.short, p)))) as [
      string,
      string,
    ];
    const bytes = randomBytes(10);
    await put(one, await announce(one, bytes), bytes);
    // All at once: whoever comes sixty-first is told, whatever the order.
    const all = await Promise.all(
      Array.from({ length: HUB_FILES_AN_HOUR + 1 }, () => act(one, "add_file", about(bytes))),
    );
    expect(all.filter((r) => r.status === 200)).toHaveLength(HUB_FILES_AN_HOUR - 1);
    expect(all.filter((r) => r.status !== 200)).toEqual([
      said(429, "too_many"),
      said(429, "too_many"),
    ]);
    // Signing in once more doesn't help: what a person announced counts, whichever sign-in it was.
    await h.forgetCodes(c.first.email);
    const again = await h.signIn(c.first.email, await h.codeFor(c.first.email));
    expect(await act(cookieFrom(again.setCookie) as string, "add_file", about(bytes))).toEqual(
      said(429, "too_many"),
    );
    await announce(two, bytes);
    // Announced more than an hour ago: they count no more.
    await asOwner(
      `do $$ begin
         alter table hub_upload disable trigger user;
         update hub_upload set at = at - interval '61 minutes' where customer_id = '${c.id}';
         alter table hub_upload enable trigger user;
       end $$`,
      [],
      true,
    );
    await announce(one, bytes);
  });

  it("a place of another customer answers as one that is not there. A meeting that is over takes none", async () => {
    const bytes = randomBytes(10);
    for (const to of [
      { kind: "stage", id: b.stage },
      { kind: "stage", id: randomUUID() },
      { kind: "meeting", id: b.meeting },
      { kind: "meeting", id: a.stage },
      { kind: "request", id: randomUUID() },
    ]) {
      expect([to, await act(a.one, "add_file", about(bytes, { to }))]).toEqual([
        to,
        said(404, "not_found"),
      ]);
    }
    const late = await act(
      a.one,
      "add_file",
      about(bytes, { to: { kind: "meeting", id: a.held } }),
    );
    expect(late).toEqual(said(409, "meeting_over"));
  });
});

describe("who may open and send", () => {
  it("another customer's number, one that is not there, and a file that is not shown: the same answer", async () => {
    const bytes = randomBytes(10);
    const hidden = (await put(a.one, await announce(a.one, bytes), bytes)).json.no;
    await inCustomer(h.pool, a.id, `ours:${h.founder.id}`, (tx) =>
      tx.query("update hub_file set shown = false where no = $1", [hidden]),
    );
    // The neighbour's files, up to one with a number we do not have.
    let none = 0;
    while (none <= Number(hidden)) {
      none = Number((await put(b.one, await announce(b.one, bytes), bytes)).json.no);
    }
    for (const no of [hidden, none, 9999, 0, "x", "..%2Fx", randomUUID()]) {
      const got = await open(a.one, no);
      expect([no, got.status, await got.text()]).toEqual([no, 404, '{"error":"not_found"}']);
    }
    expect((await open(b.one, none)).status).toBe(200);
  });

  it("the same number of two customers opens each one's own file, twenty at once", async () => {
    const mine = randomBytes(2000);
    const theirs = randomBytes(2000);
    const [no] = await asOwner<{ no: number }>(
      "select max(no) + 100 as no from hub_file where customer_id in ($1, $2)",
      [a.id, b.id],
      true,
    );
    for (const [c, bytes] of [
      [a, mine],
      [b, theirs],
    ] as const) {
      const id = await announce(c.one, bytes);
      await put(c.one, id, bytes);
      await asOwner(
        `do $$ begin
           alter table hub_file disable trigger user;
           update hub_file set no = ${no?.no} where id = '${id}';
           alter table hub_file enable trigger user;
         end $$`,
        [],
        true,
      );
    }
    const got = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const reply = await open(i % 2 === 0 ? a.one : b.one, no?.no);
        return sha(new Uint8Array(await reply.arrayBuffer()));
      }),
    );
    expect(got).toEqual(got.map((_, i) => sha(i % 2 === 0 ? mine : theirs)));
  });

  it("without a sign-in, after signing out, switched off, after the end, and with the hub shut", async () => {
    const c = await h.customer("Örnek Kapanan", 4);
    const [out, off, ended, gone] = (await Promise.all(
      c.people.map((p) => h.walkIn(c.short, p)),
    )) as [string, string, string, string];
    const bytes = randomBytes(10);
    const ids = new Map<string, string>();
    for (const cookie of [out, off, ended, gone]) ids.set(cookie, await announce(cookie, bytes));
    const { no } = (await put(gone, await announce(gone, bytes), bytes)).json;
    const before = lies();
    await h.call("/api/c/sign-out", { method: "POST", cookie: out });
    await asOwner("update person set disabled_at = now() where email = $1", [c.people[1]?.email]);
    await h.press(c.short, "end-access", { person_id: c.people[2]?.id });
    await h.gone(c.id, c.people[3]?.id as string);
    for (const [cookie, status, word] of [
      [undefined, 401, "not_signed_in"],
      [out, 401, "not_signed_in"],
      [off, 401, "not_signed_in"],
      [ended, 401, "not_signed_in"],
      [gone, 403, "not_open"],
    ] as const) {
      const got = await open(cookie, no);
      expect([got.status, await got.json()]).toEqual([status, { error: word }]);
      const id = ids.get(cookie ?? out) as string;
      expect(await put(cookie, id, bytes)).toEqual(said(status, word));
      expect(await act(cookie, "add_file", about(bytes))).toEqual(said(status, word));
    }
    expect(lies()).toBe(before);
  });
});

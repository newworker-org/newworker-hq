// Contract line F5.3: each file's areas on GET files?batch=. Both statements of dropLines (the
// upload-joined drop and the drop made before F1). Made-up "Örnek" data only.

import { randomUUID } from "node:crypto";
import { filesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function plant(withUploads: boolean) {
  const slug = unique();
  const brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id",
      [slug, `Örnek ${slug}`],
    )
  )[0]?.id as string;
  const batch = randomUUID();
  await asOwner("insert into batch (id, brain_id) values ($1, $2)", [batch, brain], true);
  const rec = async (title: string, at: number) =>
    (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state, batch_id, fetched_at)
         values ($1, 'file', 'upload', $2, 3, 'read', $3, now() + make_interval(secs => $4)) returning id::text`,
        [brain, title, batch, at],
        true,
      )
    )[0]?.id as string;
  const one = await rec("Örnek bir.txt", 1);
  const none = await rec("Örnek iki.txt", 2);
  if (withUploads) {
    for (const [r, name, s] of [
      [one, "Örnek bir.txt", 1],
      [none, "Örnek iki.txt", 2],
    ] as const)
      await asOwner(
        `insert into upload (brain_id, batch_id, name, bytes, how, state, record_id, ended_at, made_at)
         values ($1, $2, $3, 10, 'one_call', 'kept', $4, now(), now() + make_interval(secs => $5))`,
        [brain, batch, name, r, s],
        true,
      );
  }
  const claim = (section: string, state: string, n: number) =>
    asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state)
       select $1, 'fact', $2, 'Örnek kısa', 'Örnek cümle.', 'hand', $3, $4 from generate_series(1, $5)`,
      [brain, section, one, state, n],
      true,
    );
  await claim("B", "live", 1);
  await claim("D", "live", 3); // most facts: first
  await claim("N", "proposed", 5); // not live: left out
  await claim("H", "live", 2); // hidden to a customer
  return { slug, brain, batch };
}

describe.each([true, false])("a drop with uploads: %s", (withUploads) => {
  it("lists each file's areas, most facts first, then code", async () => {
    const x = await plant(withUploads);
    const reply = filesReply.parse(
      (await h.call(`/api/brains/${x.slug}/files?batch=${x.batch}`)).json,
    );
    expect(reply.files.map((f) => f.name)).toEqual(["Örnek bir.txt", "Örnek iki.txt"]);
    expect(reply.files[0]?.sections).toEqual(["D", "H", "B"]);
    expect(reply.files[0]?.claims).toBe(6);
    expect(reply.files[1]?.sections).toEqual([]);
  });

  it("leaves out the areas a reader may not see", async () => {
    const x = await plant(withUploads);
    const page = await h.data.dropLines(x.brain, x.batch, "all", null, 50, ["H"]);
    expect(page.lines.map((l) => l.sections)).toEqual([["D", "B"], []]);
  });
});

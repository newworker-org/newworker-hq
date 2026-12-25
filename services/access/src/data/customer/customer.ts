// Putting in a customer and its team's versions. Loading the same file again changes nothing and writes no line.

import type { CustomerFile, VersionFile } from "../../customer/forms.js";
import { normalEmail } from "../../email.js";
import type { DbPool } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import { newestSites } from "./sites.js";
import { type CustomerTx, inCustomer, refuse } from "./tx.js";

/**
 * Our own people are HQ's people, one list for every customer. A file names them and lets nobody in: who is in that list
 * may sign in to HQ. Of one who is there it gives the name, never the role or the e-mail. How many names changed.
 */
async function ourPeople(tx: CustomerTx, ours: CustomerFile["ours"]): Promise<number> {
  let changed = 0;
  for (const p of ours) {
    const email = normalEmail(p.email) ?? refuse(`ours ${p.id}: the e-mail cannot be read`);
    const rows = await tx.query<{ id: string; role: string; name: string }>(
      "select id::text, role, name from person where id = $1 or email = $2",
      [p.id, email],
    );
    const other = rows.find((r) => r.id !== p.id);
    if (other)
      refuse(`ours ${p.id}: HQ has this e-mail under the id ${other.id}. Put that id in the file`);
    if (rows.length === 0)
      refuse(
        `ours ${p.id}: HQ does not know this person, and a file lets nobody in. Add them to HQ first (pnpm people:add)`,
      );
    if (rows[0]?.role === "customer")
      refuse(`ours ${p.id}: this is a customer's sign-in, not ours`);
    if (rows[0]?.name !== p.name) {
      await tx.query("update person set name = $2 where id = $1", [p.id, p.name]);
      changed += 1;
    }
  }
  return changed;
}

export function load(pool: DbPool, file: CustomerFile, who: string, today: string) {
  return inCustomer(pool, file.id, who, async (tx) => {
    // The list says it the other way round when it is loaded (sites.ts). A site stands in one place.
    const listed = (await newestSites(tx))?.file.sources ?? [];
    if (listed.some((s) => s.host === file.site))
      refuse(
        "site: this site stands in the list of sites. Take it out there first: pnpm sites:load",
      );
    let changed = await ourPeople(tx, file.ours);
    const write = async (sql: string, values: unknown[]) => {
      changed += (await tx.query(`${sql} returning 1`, values)).length;
    };
    await write(
      `insert into customer (id, name, state, language, time_zone, first_day, site) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do update set name = excluded.name, state = excluded.state, language = excluded.language,
              time_zone = excluded.time_zone, first_day = excluded.first_day, site = excluded.site
        where (customer.name, customer.state, customer.language, customer.time_zone, customer.first_day, customer.site)
              is distinct from (excluded.name, excluded.state, excluded.language, excluded.time_zone, excluded.first_day, excluded.site)`,
      [
        ...[file.id, file.name, file.state, file.language, file.time_zone],
        ...[file.first_day, file.site],
      ],
    );
    if (await shortName(tx, file.short)) changed += 1;
    for (const p of file.people) {
      const there = await tx.query<{ erased: boolean }>(
        "select erased_at is not null as erased from customer_person where id = $1",
        [p.id],
      );
      if (there[0]?.erased) refuse(`people ${p.id}: this person was erased. Take the line out`);
      await write(
        `insert into customer_person (id, customer_id, name, address_as, job_title, active_from, active_until)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (id) do update set name = excluded.name, address_as = excluded.address_as, job_title = excluded.job_title,
                active_from = excluded.active_from, active_until = excluded.active_until
          where (customer_person.name, customer_person.address_as, customer_person.job_title, customer_person.active_from, customer_person.active_until)
                is distinct from (excluded.name, excluded.address_as, excluded.job_title, excluded.active_from, excluded.active_until)`,
        [p.id, file.id, p.name, p.address_as, p.job_title, p.from, p.until],
      );
    }
    changed += await duties(tx, file.duties, today);
    for (const p of file.products)
      await write(
        `insert into customer_product (id, customer_id, product, line, state, since, until, month_usd) values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (id) do update set product = excluded.product, line = excluded.line, state = excluded.state,
                since = excluded.since, until = excluded.until, month_usd = excluded.month_usd
          where (customer_product.product, customer_product.line, customer_product.state, customer_product.since, customer_product.until, customer_product.month_usd)
                is distinct from (excluded.product, excluded.line, excluded.state, excluded.since, excluded.until, excluded.month_usd)`,
        [p.id, file.id, p.product, p.line, p.state, p.since, p.until, p.month_usd],
      );
    return { id: file.id, changed };
  });
}

/** The short name in use. An old one stays in the table, so nobody else gets it and it still leads here. */
async function shortName(tx: CustomerTx, short: string): Promise<boolean> {
  const mine = await tx.query<{ open: boolean }>(
    "select until is null as open from customer_short_name where short = $1",
    [short],
  );
  if (mine[0]?.open) return false;
  await tx.query(
    "update customer_short_name set until = now() where customer_id = $1 and until is null",
    [tx.customerId],
  );
  // One that comes back into use goes on as the row it was. Another customer's is not seen here, only that it is there.
  const now = await tx.query(
    mine.length > 0
      ? "update customer_short_name set until = null where customer_id = $2 and short = $1 returning short"
      : "insert into customer_short_name (short, customer_id) values ($1, $2) on conflict (short) do nothing returning short",
    [short, tx.customerId],
  );
  if (now.length === 0) refuse("short: the short name is taken");
  return true;
}

/** Who answers for what is as the file says: a change ends the open row, a topic left out ends too. */
async function duties(tx: CustomerTx, file: CustomerFile["duties"], today: string) {
  const open = await tx.query<Record<"id" | "side" | "topic" | "person" | "deputy", string | null>>(
    `select id::text, side, topic, coalesce(their_person, our_person)::text as person,
            coalesce(their_deputy, our_deputy)::text as deputy
       from customer_duty where until is null`,
  );
  const same = (o: (typeof open)[number], d: CustomerFile["duties"][number]) =>
    o.side === d.side && o.topic === d.topic && o.person === d.person && o.deputy === d.deputy;
  const ended = open.filter((o) => !file.some((d) => same(o, d)));
  for (const o of ended)
    await tx.query("update customer_duty set until = greatest(since, $2::date) where id = $1", [
      o.id,
      today,
    ]);
  const started = file.filter((d) => !open.some((o) => same(o, d)));
  for (const d of started) {
    const theirs = d.side === "theirs";
    await tx.query(
      `insert into customer_duty (customer_id, side, topic, their_person, their_deputy, our_person, our_deputy, since)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        tx.customerId,
        d.side,
        d.topic,
        theirs ? d.person : null,
        theirs ? d.deputy : null,
        theirs ? null : d.person,
        theirs ? null : d.deputy,
        d.from,
      ],
    );
  }
  return ended.length + started.length;
}

export type NewVersion = {
  productId: string;
  /** The folder's name, such as 2026-12-25-1. */
  folder: string;
  version: VersionFile;
  who: string;
};

/** A text of the version in which the order of keys does not matter, so the same content is one version everywhere. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return Object.fromEntries(
    entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, plain(v)]),
  );
}

/** The same content for the same product has the same id on every machine, so a written-out case finds its version. */
async function versionId(productId: string, sha: string): Promise<string> {
  const h = await sha256(`${productId}:${sha}`);
  const variant = ((Number.parseInt(h.slice(16, 17), 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function loadTeam(pool: DbPool, customerId: string, v: NewVersion) {
  return inCustomer(pool, customerId, v.who, async (tx) => {
    await tx.query("select 1 from customer_product where id = $1 for update", [v.productId]);
    const { profile, team } = v.version;
    const mine = await tx.query(
      "select 1 from customer_short_name where short = $1 and customer_id = $2",
      [profile.customer, customerId],
    );
    if (mine.length === 0)
      refuse("profile.yaml names another customer than the one of this product");
    const before = await tx.query<{ id: string; n: number; team: string; sha256: string }>(
      "select id::text, n, team, sha256 from team_version where product_id = $1 and not for_run order by n desc",
      [v.productId],
    );
    if (before[0] && before[0].team !== team.team)
      refuse("This product already runs another team. A second team is a second product row");
    const sha = await sha256(JSON.stringify(plain(v.version)));
    const known = before.find((b) => b.sha256 === sha);
    if (known) return { id: known.id, n: known.n, added: false };
    await fitsTheCases(tx, v);
    const id = await versionId(v.productId, sha);
    const n = (before[0]?.n ?? 0) + 1;
    await tx.query(
      `insert into team_version (id, customer_id, product_id, team, n, folder, sha256, file)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [id, customerId, v.productId, team.team, n, v.folder, sha, JSON.stringify(v.version)],
    );
    return { id, n, added: true };
  });
}

/** New work on every case uses the newest version, so it must know the state and the mode each one has. */
async function fitsTheCases(tx: CustomerTx, { productId, version: { team } }: NewVersion) {
  const used = await tx.query<{ state: string; mode: string }>(
    `select distinct s.state, c.mode from customer_case c join case_state s on s.case_id = c.id and s.until is null
      where c.product_id = $1`,
    [productId],
  );
  const gone = (what: "state" | "mode", known: { key: string }[]) =>
    [...new Set(used.map((u) => u[what]))]
      .filter((key) => !known.some((k) => k.key === key))
      .map((key) => `A case has the ${what} "${key}", which this version does not know`);
  const faults = [...gone("state", team.states), ...gone("mode", team.modes)];
  if (faults.length > 0) refuse(...faults);
}

/**
 * The newest version of a product's team: the one loaded last, here or where a case that was read back came from. Its
 * number is only its place in this database. New work always uses it. A version made for one run is never it.
 */
export async function newestVersion(tx: CustomerTx, productId: string) {
  const rows = await tx.query<{ id: string; n: number; folder: string; file: VersionFile }>(
    "select id::text, n, folder, file from team_version where product_id = $1 and not for_run order by at desc, n desc limit 1",
    [productId],
  );
  return rows[0] ?? refuse("This product has no team yet: load one with pnpm team:load");
}
type TeamVersion = Awaited<ReturnType<typeof newestVersion>>;
/** The version a run works with, from its order to its end. */
export async function versionOfRun(tx: CustomerTx, runId: string): Promise<TeamVersion> {
  const rows = await tx.query<TeamVersion>(
    "select v.id::text, v.n, v.folder, v.file from case_run r join team_version v on v.id = r.version_id where r.id = $1",
    [runId],
  );
  return rows[0] ?? refuse(`There is no such run: ${runId}`);
}

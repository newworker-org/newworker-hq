// Loads the files in config/ into the database, and makes the one own Brain.
// Safe to run again. Sections, questions and prices follow the files.
// Routes and budgets are only filled in when missing, because a person may have changed
// them on the Rules page. Pass overwrite to make them follow the files again.

import type pg from "pg";
import { CONFIG_DIR, type Config, loadConfig } from "./config.js";
import { withClient } from "./db.js";

export const OWN_BRAIN = { kind: "own", slug: "newworker", name: "newworker", state: "ours" };

export type SeedCounts = {
  section: number;
  question: number;
  model_route: number;
  model_price: number;
  thing_type: number;
  /** The shared link words (config/relations.yaml, 0055). */
  relation_kind: number;
  budget: number;
  own_brain: number;
  /** Our own Brain's open package: 1. */
  own_package: number;
};

export async function seed(
  url: string,
  options: { overwrite?: boolean; configDir?: string } = {},
): Promise<SeedCounts> {
  const config = loadConfig(options.configDir ?? CONFIG_DIR);
  const keepOrFollow = (target: string, set: string) =>
    options.overwrite ? `on conflict (${target}) do update set ${set}` : "on conflict do nothing";

  return withClient(url, async (client) => {
    await client.query("begin");
    try {
      for (const s of config.sections) {
        await client.query(
          `insert into section (brain_kind, code, name, color, us_only, pos, sensitivity_floor, tip, found_in, definition)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           on conflict (brain_kind, code) do update
             set name = excluded.name, color = excluded.color,
                 us_only = excluded.us_only, pos = excluded.pos,
                 sensitivity_floor = excluded.sensitivity_floor,
                 tip = excluded.tip, found_in = excluded.found_in, definition = excluded.definition`,
          [
            s.brain_kind,
            s.code,
            s.name,
            s.color,
            s.us_only,
            s.pos,
            s.sensitivity_floor,
            s.tip ?? null,
            s.found_in ?? null,
            s.definition ?? null,
          ],
        );
      }
      for (const q of config.questions) {
        await client.query(
          `insert into question (brain_kind, code, section_code, label, body, pos)
           values ($1, $2, $3, $4, $5, $6)
           on conflict (brain_kind, code) do update
             set section_code = excluded.section_code, label = excluded.label,
                 body = excluded.body, pos = excluded.pos`,
          [q.brain_kind, q.code, q.section_code, q.label, q.body, q.pos],
        );
      }
      // Types come after the sections: a type's area must be a section. A type already used by a thing may
      // not change its area or its kind: the database refuses it (migration 0016).
      for (const t of config.types) {
        await client.query(
          `insert into thing_type (pack, key, label, plural, area, base)
           values ($1, $2, $3, $4, $5, $6)
           on conflict (pack, key) do update
             set label = excluded.label, plural = excluded.plural,
                 area = excluded.area, base = excluded.base`,
          [t.pack, t.key, t.label, t.plural, t.area, t.base],
        );
      }
      for (const r of config.routes) {
        await client.query(
          `insert into model_route (job, model) values ($1, $2)
           ${keepOrFollow("job", "model = excluded.model")}`,
          [r.job, r.model],
        );
      }
      for (const b of config.budgets) {
        await client.query(
          `insert into budget (scope, usd) values ($1, $2)
           ${keepOrFollow("scope", "usd = excluded.usd")}`,
          [b.scope, b.usd],
        );
      }
      for (const p of config.prices) {
        await client.query(
          `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write,
                                    usd_cache_write_1h, long_from_tokens, usd_in_long, usd_out_long, source,
                                    usd_cache_read_long, usd_cache_write_long, usd_cache_write_1h_long,
                                    batch_percent)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           on conflict (model, valid_from) do update
             set usd_in = excluded.usd_in, usd_out = excluded.usd_out,
                 usd_cache_read = excluded.usd_cache_read,
                 usd_cache_write = excluded.usd_cache_write,
                 usd_cache_write_1h = excluded.usd_cache_write_1h,
                 long_from_tokens = excluded.long_from_tokens,
                 usd_in_long = excluded.usd_in_long, usd_out_long = excluded.usd_out_long,
                 source = excluded.source,
                 usd_cache_read_long = excluded.usd_cache_read_long,
                 usd_cache_write_long = excluded.usd_cache_write_long,
                 usd_cache_write_1h_long = excluded.usd_cache_write_1h_long,
                 batch_percent = excluded.batch_percent`,
          [
            p.model,
            p.valid_from,
            p.usd_in,
            p.usd_out,
            p.usd_cache_read ?? null,
            p.usd_cache_write ?? null,
            p.usd_cache_write_1h ?? null,
            p.long_from_tokens ?? null,
            p.usd_in_long ?? null,
            p.usd_out_long ?? null,
            p.source,
            p.usd_cache_read_long ?? null,
            p.usd_cache_write_long ?? null,
            p.usd_cache_write_1h_long ?? null,
            p.batch_percent ?? null,
          ],
        );
      }
      // Exactly one own Brain can exist: the database has a unique index for it.
      await client.query(
        `insert into brain (kind, slug, name, state) values ($1, $2, $3, $4)
         on conflict do nothing`,
        [OWN_BRAIN.kind, OWN_BRAIN.slug, OWN_BRAIN.name, OWN_BRAIN.state],
      );
      await refuseHalfDone(client, config);
      // Our own Brain gets the package config/packages.yaml names under "own", once: a package it has
      // (the file's or one a founder set) is never replaced. package is sealed (0038): the owner names all Brains.
      const own = config.packages.packages[config.packages.own];
      if (!own) throw new Error(`config/packages.yaml: own names no package`);
      await client.query("set local hq.all_brains = 'on'");
      await client.query(
        `insert into package (brain_id, month_usd, per_team_usd, ask_reserve_usd, storage_bytes, seats, teams, rounds,
                              starts_on, paper)
         select b.id, $1, $2, $3, $4, $5, $6, $7, (now() at time zone 'UTC')::date, $8
           from brain b
          where b.kind = 'own' and not exists (select from package p where p.brain_id = b.id and p.ends_on is null)`,
        [
          own.month_usd,
          own.per_team_usd,
          own.ask_reserve_usd,
          own.storage_bytes,
          own.seats,
          own.teams,
          own.rounds,
          `config/packages.yaml: ${config.packages.own}`,
        ],
      );
      // The link words every Brain starts with (0055). relation_kind is sealed, so this runs with hq.all_brains on
      // (said above). A shared word's key and use never change: the database refuses it, and the seed with it.
      // A shared word never takes a key a Brain already owns (a taught word): the seed stops and names them.
      const taken = await client.query<{ key: string; n: number }>(
        `select key, count(*)::int as n from relation_kind where brain_id is not null and key = any($1::text[])
          group by key order by key`,
        [config.relations.map((r) => r.key)],
      );
      if (taken.rows.length > 0) {
        throw new Error(
          `config/relations.yaml: ${taken.rows.map((r) => `"${r.key}" (owned by ${r.n} Brain(s))`).join(", ")} is a Brain's own word already. The seed was undone. Pick another key.`,
        );
      }
      for (const r of config.relations) {
        await client.query(
          `insert into relation_kind (pack, key, label, words, code_only) values ($1, $2, $3, $4, $5)
           on conflict (pack, key) where brain_id is null do update
             set label = excluded.label, words = excluded.words, code_only = excluded.code_only`,
          [r.pack, r.key, r.label, r.words, r.code_only],
        );
      }
      const counts = await client.query<SeedCounts>(`
        select (select count(*)::int from section)      as section,
               (select count(*)::int from question)     as question,
               (select count(*)::int from model_route)  as model_route,
               (select count(*)::int from model_price)  as model_price,
               (select count(*)::int from thing_type)   as thing_type,
               (select count(*)::int from relation_kind where brain_id is null) as relation_kind,
               (select count(*)::int from budget)       as budget,
               (select count(*)::int from brain where kind = 'own') as own_brain,
               (select count(*)::int from package p join brain b on b.id = p.brain_id
                 where b.kind = 'own' and p.ends_on is null) as own_package`);
      await client.query("commit");
      const row = counts.rows[0];
      if (!row) throw new Error("The seed could not count its rows.");
      return row;
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}

/**
 * Stops the seed, and so undoes it, when the database would not match the files after it:
 *   - no own Brain: the insert above did nothing because another Brain has its slug
 *   - a section or a question that the files no longer have. The seed deletes nothing,
 *     because claims may point at it, so a person has to decide.
 */
async function refuseHalfDone(client: pg.Client, config: Config): Promise<void> {
  const own = await client.query("select 1 from brain where kind = 'own'");
  if (own.rowCount === 0) {
    throw new Error(
      `The own Brain could not be made: another Brain already has the slug "${OWN_BRAIN.slug}". ` +
        "Give that Brain another slug, then run the seed again.",
    );
  }

  const key = (row: { brain_kind: string; code: string }) => `${row.brain_kind} ${row.code}`;
  const extra: string[] = [];
  for (const [table, rows] of [
    ["section", config.sections],
    ["question", config.questions],
  ] as const) {
    const inFiles = new Set(rows.map(key));
    const inDatabase = await client.query<{ brain_kind: string; code: string }>(
      `select brain_kind, code from ${table} order by brain_kind, code`,
    );
    for (const row of inDatabase.rows) {
      if (!inFiles.has(key(row))) extra.push(`${table} ${key(row)}`);
    }
  }
  // A company's own type may not take a key that core or its pack holds (the database holds it for a
  // new own type; this holds it for a key that the files add later). The seed reads every Brain's types.
  await client.query("set local hq.all_brains = 'on'");
  const clashes = await client.query<{ slug: string; key: string; pack: string }>(
    `select b.slug, o.key, t.pack
       from brain_type o join brain b on b.id = o.brain_id
       join thing_type t on t.key = o.key and (t.pack = 'core' or t.pack = b.pack)
      order by b.slug, o.key`,
  );
  if (clashes.rowCount) {
    throw new Error(
      `A company's own type has the key of a type in the files: ${clashes.rows
        .map((r) => `${r.slug} "${r.key}" (${r.pack})`)
        .join(
          ", ",
        )}. The seed was undone. Rename the key in config/types/: a retired type of the Brain holds its key too, so retiring it does not clear the clash.`,
    );
  }
  const typesInFiles = new Set(config.types.map((t) => `${t.pack}/${t.key}`));
  const typesInDatabase = await client.query<{ pack: string; key: string }>(
    "select pack, key from thing_type order by pack, key",
  );
  for (const row of typesInDatabase.rows) {
    if (!typesInFiles.has(`${row.pack}/${row.key}`))
      extra.push(`thing_type ${row.pack}/${row.key}`);
  }
  if (extra.length > 0) {
    throw new Error(
      `The database has what the files in config/ do not: ${extra.join(", ")}. ` +
        "The seed deletes nothing. Put it back in the file, or remove it with a migration.",
    );
  }
}

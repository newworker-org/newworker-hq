// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1; page 8 part 3). The subgroups of each section with their
// signs, the candidates under the line, and a person's acts on them. Existing tables and columns only:
//
//   the line      brain_rule (0058), key "things.subgroup_at": the Brain's own line where it differs from
//                 config/things.yaml. Worked out when read, never stored per thing: changing it moves no row.
//   rename        thing.name; the old name goes into thing.aliases, so the Matcher still finds it.
//   merge         "Aynı mı?" said yes by a person: a thing_match row in state merged (decideMatch, as a card's "Aynı"),
//                 merged_into on the newer thing. No claim is touched, so Geri al (undoMerge) is exact.
//   Alt grup yap  a thing made by the person (thing.made_by, 0055), with the candidate's name, merged into the
//                 candidate. The Map and the Matcher count a thing as made by a person when any thing merged into it
//                 is (the "tree" below), so the candidate is a subgroup at once; its own row and its facts stay.
//
// Each act writes its one Geçmiş line in the same piece of work (history_line, 0057). Every query names its Brain and
// runs inside inBrain. Parameters only.

import { legalForm } from "../work/match.js";
import { writeHistory } from "./history.js";
import { decideMatch, undoMerge } from "./match.js";
import { LINE_KEY, ownLine, resetOwnRule, setOwnRule } from "./rules.js";
import { inBrain, type Tx } from "./tx.js";

export { LINE_KEY, LINE_MAX, LINE_MIN, ownLine } from "./rules.js";
/** The most subgroups one section's read sends, and the most candidates. */
export const SUBGROUPS_MAX = 2000;
export const CANDIDATES_MAX = 100;

/**
 * Every live thing of the Brain with its signs, as the Map counts them (data/brains.ts, brainMap): a live fact about
 * it or a live link to it, with those of every thing merged into it counted on the thing it went into. Subgroup: $2
 * signs or more, a hard key on a live fact about it, or made by a person (it or a thing merged into it).
 * $3: one section's letter, or null for all.
 */
const SCORED = `with recursive tree (id, root, made_by) as (
      select t.id, t.id, t.made_by from thing t where t.brain_id = $1 and t.merged_into is null
      union all
      select t.id, tr.root, t.made_by from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
    ), facts as (
      select tr.root as id, c.id as cid, c.key_kind, c.kind = 'relation' as link
        from claim c join tree tr on tr.id = c.about_id
       where c.brain_id = $1 and c.state = 'live'
    ), signs as (
      -- A sign is a fact about it or a link from or to it, each claim once. "links": the signs that are links.
      select x.id, count(distinct x.cid)::int as n, (count(distinct x.cid) filter (where x.link))::int as links
        from (select id, cid, link from facts
              union all
              select tr.root, c.id, true from claim c join tree tr on tr.id = c.to_id
               where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation') x
       group by x.id
    ), scored as (
      select t.id, t.name, t.kind, t.section_code, t.created_at,
             coalesce(max(g.n), 0) as signs,
             coalesce(max(g.n) - max(g.links), 0) as facts,
             coalesce(max(g.links), 0) as links,
             exists (select 1 from tree m where m.root = t.id and m.made_by is not null) as by_hand,
             coalesce(bool_or(f.key_kind is not null), false) as keyed
        from thing t
        left join facts f on f.id = t.id
        left join signs g on g.id = t.id
       where t.brain_id = $1 and t.merged_into is null and ($3::text is null or t.section_code = $3::text)
       group by t.id
    ), ranked as (
      select *, (by_hand or keyed or signs >= $2) as subgroup from scored
    )`;

export type SectionCount = { code: string; subgroups: number; candidates: number };

/** How many subgroups and candidates each section holds at this line. Inside inBrain. */
export async function subgroupCounts(
  tx: Tx,
  brainId: string,
  line: number,
): Promise<SectionCount[]> {
  return tx.query<SectionCount>(
    `${SCORED}
     select section_code as code, (count(*) filter (where subgroup))::int as subgroups,
            (count(*) filter (where not subgroup))::int as candidates
       from ranked group by section_code order by section_code`,
    [brainId, line, null],
  );
}

export type SubgroupItem = {
  id: string;
  name: string;
  kind: string;
  signs: number;
  /** Its signs apart: facts about it, and links from or to it (signs = facts + links). */
  facts: number;
  links: number;
  /** Why it is a subgroup without its signs: made by a person, or a hard key. */
  by_hand: boolean;
  keyed: boolean;
  /** The legal form its name ends with (A.Ş., Ltd.), or null. */
  form: string | null;
  at: string;
};

export type SectionSubgroups = {
  code: string;
  line: number;
  subgroups: SubgroupItem[];
  candidates: { total: number; items: SubgroupItem[] };
};

/** One section: its subgroups (most signs first) and its candidates under the line. Inside inBrain. */
export async function sectionSubgroups(
  tx: Tx,
  brainId: string,
  code: string,
  line: number,
): Promise<SectionSubgroups> {
  type Row = Omit<SubgroupItem, "form" | "at"> & { at: Date; subgroup: boolean; total: number };
  const pick = (subgroup: boolean, limit: number) =>
    tx.query<Row>(
      `${SCORED}
       select id::text, name, kind, signs, facts, links, by_hand, keyed, created_at as at, subgroup,
              (count(*) over ())::int as total
         from ranked where subgroup = $4
        order by signs desc, name, id limit $5`,
      [brainId, line, code, subgroup, limit],
    );
  const item = (r: Row): SubgroupItem => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    signs: r.signs,
    facts: r.facts,
    links: r.links,
    by_hand: r.by_hand,
    keyed: r.keyed,
    form: legalForm(r.name),
    at: r.at.toISOString(),
  });
  const subgroups = await pick(true, SUBGROUPS_MAX);
  const candidates = await pick(false, CANDIDATES_MAX);
  return {
    code,
    line,
    subgroups: subgroups.map(item),
    candidates: { total: candidates[0]?.total ?? 0, items: candidates.map(item) },
  };
}

/** A thing of this Brain that is not merged, or null. Inside inBrain. */
async function liveThing(tx: Tx, brainId: string, id: string) {
  const rows = await tx.query<{
    id: string;
    name: string;
    aliases: string[];
    kind: string;
    section_code: string;
    type_key: string | null;
    sensitivity_stated: number | null;
  }>(
    `select id::text, name, aliases, kind, section_code, type_key, sensitivity_stated
       from thing where brain_id = $1 and id = $2 and merged_into is null for update`,
    [brainId, id],
  );
  return rows[0] ?? null;
}

export type ActRefused = {
  refused:
    | "not_found"
    | "no_change"
    | "refused_pair"
    | "not_undoable"
    | "other_section"
    | "other_kind"
    | "no_subgroup";
};

/** Which of these live things are subgroups at this line, in this section. Inside inBrain. */
async function subgroupsAmong(
  tx: Tx,
  brainId: string,
  code: string,
  line: number,
  ids: string[],
): Promise<Set<string>> {
  const rows = await tx.query<{ id: string }>(
    `${SCORED}
     select id::text from ranked where subgroup and id = any($4::uuid[])`,
    [brainId, line, code, ids],
  );
  return new Set(rows.map((r) => r.id));
}

/** Rename: the new name, the old one kept as an alias. One Geçmiş line. */
export async function renameSubgroup(
  tx: Tx,
  brainId: string,
  personId: string,
  id: string,
  name: string,
): Promise<{ ok: { id: string; name: string } } | ActRefused> {
  return inBrain(tx, brainId, async () => {
    const t = await liveThing(tx, brainId, id);
    if (!t) return { refused: "not_found" };
    if (t.name === name) return { refused: "no_change" };
    await tx.query(
      `update thing set name = $3,
              aliases = case when $4::text = any(aliases) then aliases else array_append(aliases, $4::text) end
        where brain_id = $1 and id = $2`,
      [brainId, id, name, t.name],
    );
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "subgroup_rename",
      personId,
      target: name,
      source: "brain_section",
      detail: { section_code: t.section_code, thing_id: id, from: t.name, to: name },
    });
    return { ok: { id, name } };
  });
}

/**
 * "Aynı mı?" answered yes by a person in Alanlar: the two become one subgroup. Only two things of one section and one
 * kind, and at least one of them a subgroup at the Brain's line (page 8 part 3: never two candidates). The pair's
 * match row is used, or made (by no worker: a person asked); a refused pair is never merged. decideMatch keeps the
 * older thing and merges the newer into it, as a card's "Aynı" does. A different legal form (A.Ş. and Ltd.) is merged
 * only here, by a person; the engine never merges it. One Geçmiş line.
 */
export async function mergeSubgroups(
  tx: Tx,
  brainId: string,
  personId: string,
  a: string,
  b: string,
  house: number,
): Promise<{ ok: { match_id: string; kept: string; merged: string } } | ActRefused> {
  if (a === b) return { refused: "no_change" };
  return inBrain(tx, brainId, async () => {
    // Locked in one order, so two people merging the same pair the other way round wait for each other.
    const [first, second] = a < b ? [a, b] : [b, a];
    const one = await liveThing(tx, brainId, first);
    const two = await liveThing(tx, brainId, second);
    if (!one || !two) return { refused: "not_found" };
    if (one.section_code !== two.section_code) return { refused: "other_section" };
    if (one.kind !== two.kind) return { refused: "other_kind" };
    const line = (await ownLine(tx, brainId)) ?? house;
    const subgroups = await subgroupsAmong(tx, brainId, one.section_code, line, [first, second]);
    if (subgroups.size === 0) return { refused: "no_subgroup" };
    const found = await tx.query<{ id: string; state: string }>(
      `select id::text, state from thing_match
        where brain_id = $1 and least(a_id, b_id) = $2::uuid and greatest(a_id, b_id) = $3::uuid
        for update`,
      [brainId, first, second],
    );
    let row = found[0];
    if (row?.state === "refused") return { refused: "refused_pair" };
    if (row?.state === "merged") return { refused: "not_found" };
    if (!row) {
      const made = await tx.query<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, state)
         values ($1, $2, $3, 'suggested', 'suggested') returning id::text`,
        [brainId, a, b],
      );
      row = { id: made[0]?.id ?? "", state: "suggested" };
    }
    if (!(await decideMatch(tx, brainId, row.id, personId, true))) return { refused: "not_found" };
    // A "Aynı mı?" card that waited for this pair is done. A card a person already closed stays as they left it.
    await tx.query(
      `update queue_item set state = 'done', decision = 'merged in Alanlar'
        where brain_id = $1 and kind = 'match' and state = 'open' and payload->>'match_id' = $2`,
      [brainId, row.id],
    );
    const pair = (
      await tx.query<{ a_id: string; b_id: string }>(
        "select a_id::text, b_id::text from thing_match where brain_id = $1 and id = $2",
        [brainId, row.id],
      )
    )[0];
    const kept = pair?.a_id ?? "";
    const merged = pair?.b_id ?? "";
    const keptName = kept === one.id ? one.name : two.name;
    const mergedName = merged === one.id ? one.name : two.name;
    const keptThing = kept === one.id ? one : two;
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "subgroup_merge",
      personId,
      target: `${mergedName} → ${keptName}`,
      source: "brain_section",
      // The match row: the line's Geri al in Geçmiş undoes it.
      sourceId: row.id,
      detail: {
        section_code: keptThing.section_code,
        match_id: row.id,
        kept,
        merged,
        kept_name: keptName,
        merged_name: mergedName,
        forms: [legalForm(one.name), legalForm(two.name)],
      },
    });
    return { ok: { match_id: row.id, kept, merged } };
  });
}

/**
 * Geri al on a merge: the thing that went in comes out as it was, and the pair is refused for good (undoMerge). Only
 * while the two are still merged as the row says. One Geçmiş line.
 */
export async function undoSubgroupMerge(
  tx: Tx,
  brainId: string,
  personId: string,
  matchId: string,
): Promise<{ ok: { match_id: string } } | ActRefused> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ a_name: string; b_name: string; code: string }>(
      `select a.name as a_name, b.name as b_name, a.section_code as code from thing_match m
         join thing a on a.brain_id = m.brain_id and a.id = m.a_id
         join thing b on b.brain_id = m.brain_id and b.id = m.b_id
        where m.brain_id = $1 and m.id = $2 and m.state = 'merged'
          and (a.merged_into = b.id or b.merged_into = a.id)
        for update of m`,
      [brainId, matchId],
    );
    const m = rows[0];
    if (!m) return { refused: "not_undoable" };
    if (!(await undoMerge(tx, brainId, matchId, personId))) return { refused: "not_undoable" };
    // Kind "setting", like the merge: a customer's Geçmiş shows neither (routes/history.ts, CUSTOMER_KINDS).
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "subgroup_unmerge",
      personId,
      target: `${m.b_name} → ${m.a_name}`,
      source: "brain_section",
      sourceId: matchId,
      detail: { section_code: m.code, match_id: matchId },
    });
    return { ok: { match_id: matchId } };
  });
}

/**
 * "Alt grup yap" on a candidate: a thing made by this person, with the candidate's name, kind, type and area, merged
 * into the candidate. The candidate keeps its row and its facts; the Map counts it as made by a person from now on,
 * so it is a subgroup at any line. One Geçmiş line.
 */
export async function makeSubgroup(
  tx: Tx,
  brainId: string,
  personId: string,
  id: string,
): Promise<{ ok: { id: string } } | ActRefused> {
  return inBrain(tx, brainId, async () => {
    const t = await liveThing(tx, brainId, id);
    if (!t) return { refused: "not_found" };
    const already = await tx.query(
      `with recursive tree (id, made_by) as (
         select id, made_by from thing where brain_id = $1 and id = $2
         union all
         select t.id, t.made_by from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
       ) select 1 from tree where made_by is not null limit 1`,
      [brainId, id],
    );
    if (already.length > 0) return { refused: "no_change" };
    await tx.query(
      `insert into thing (brain_id, kind, name, section_code, type_key, sensitivity_stated, made_by, merged_into)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [brainId, t.kind, t.name, t.section_code, t.type_key, t.sensitivity_stated, personId, id],
    );
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "subgroup_make",
      personId,
      target: t.name,
      source: "brain_section",
      detail: { section_code: t.section_code, thing_id: id },
    });
    return { ok: { id } };
  });
}

/** The line set for this Brain (or taken back when it is the house's). One Geçmiş line, written by data/rules.ts. */
export async function setLine(
  tx: Tx,
  brainId: string,
  personId: string,
  value: number,
  house: number,
): Promise<void> {
  const own = await ownLine(tx, brainId);
  // The line it has already: no change, no Geçmiş line.
  if ((own ?? house) === value) return;
  if (value === house) await resetOwnRule(tx, brainId, personId, LINE_KEY);
  else await setOwnRule(tx, brainId, personId, LINE_KEY, value);
}

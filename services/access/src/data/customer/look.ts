// What the pages for looking at a customer's work show (src/routes/cases.ts): the list of all cases, and the names that
// stand on the page of one.

import type { TeamFile } from "../../customer/forms.js";
import type { ShutSite } from "../../customer/shut-sites.js";
import { type CustomerTx, refuse } from "./tx.js";

type Named = { key: string; name: string }[];

/** One customer with its products and their cases, the newest case first. */
export type Shelf = {
  id: string;
  name: string;
  products: {
    id: string;
    product: string;
    /** The newest version of its team. Null until one is loaded. */
    team: {
      n: number;
      folder: string;
      words: TeamFile["words"];
      modes: Named;
      fields: Named;
      states: Named;
    } | null;
    cases: {
      id: string;
      name: string;
      state: string;
      next_on: string | null;
      proven: number | null;
      possible: number | null;
      line: number | null;
    }[];
  }[];
};

export async function shelf(tx: CustomerTx): Promise<Shelf> {
  const rows = await tx.query<Shelf>(
    `select c.id::text, c.name,
            (select coalesce(json_agg(p order by p.since, p.id), '[]') from (
               select p.id, p.product, p.since,
                      (select json_build_object('n', v.n, 'folder', v.folder, 'words', t.team -> 'words', 'modes', t.team -> 'modes',
                                                'fields', coalesce(t.team -> 'fields', '[]'), 'states', t.team -> 'states')
                         from team_version v, lateral (select v.file -> 'team' as team) t
                        where v.product_id = p.id and not v.for_run order by v.at desc, v.n desc limit 1) as team,
                      (select coalesce(json_agg(x order by x.no desc), '[]') from (
                         select k.id, k.no, k.name, s.state, s.next_on, z.proven, z.possible, z.line
                           from customer_case k
                           join case_state s on s.case_id = k.id and s.until is null
                           left join lateral (select proven, possible, line from case_score where case_id = k.id order by n desc limit 1) z on true
                          where k.product_id = p.id) x) as cases
                 from customer_product p) p) as products
       from customer c`,
  );
  return rows[0] ?? refuse("There is no such customer");
}

/** What the page of a case needs beside the case: names only, by the ids that stand in it, the films nobody saw, the files
 * nobody read, and the sites we stayed out of. */
export type Names = {
  name: string;
  time_zone: string;
  ours: { id: string; name: string }[];
  people: { id: string; name: string }[];
  /** Films whose address stands only in the code of a page, so the reader couldn't say whether a visitor sees them. */
  films?: { page: string; film: string }[];
  /** Files whose words nobody read: their pages may be pictures, all of them or some, or no program of ours can open them. */
  files?: { address: string; opened: string; why: string }[];
  /** The sites a program of ours was kept out of, and why. */
  sites?: ShutSite[];
};

export async function names(tx: CustomerTx, caseId: string): Promise<Names> {
  const rows = await tx.query<Names>(
    `select c.name, c.time_zone,
            (select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name)), '[]') from customer_person p where p.name is not null) as people,
            (select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name)), '[]') from person p
              where 'ours:' || p.id in (select l.who from customer_log l where l.case_id = $1
                                        union select s.owner from case_state s where s.case_id = $1)) as ours,
            (select coalesce(json_agg(json_build_object('page', f.address, 'film', f.film) order by f.at, f.i), '[]') from (
               select distinct on (x.film) p.address, x.film, p.at, x.i
                 from case_page p, jsonb_array_elements_text(p.beside -> 'unseen') with ordinality as x (film, i)
                where p.case_id = $1 order by x.film, p.at) f) as films,
            -- As each was opened last: one that could be read since then waits for nobody.
            (select coalesce(json_agg(json_build_object('address', f.address, 'opened', f.opened, 'why', f.why) order by f.at), '[]') from (
               select distinct on (coalesce(p.final_address, p.address)) coalesce(p.final_address, p.address) as address, p.opened, p.why, p.at
                 from case_page p where p.case_id = $1 order by coalesce(p.final_address, p.address), p.at desc, p.id) f
              where f.why in ('picture', 'not_a_page')) as files
       from customer c`,
    [caseId],
  );
  return rows[0] ?? refuse("There is no such customer");
}

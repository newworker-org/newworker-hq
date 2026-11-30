// The two text-search queries a question word makes (exact letters, and plain letters), for the word road of
// facts and of passages. With a cut (task S2's retest of cut words) the word is cut to its first letters, after the
// fold, and matched as the start of a stored word. The cut length is a statement parameter, never part of the text.

/** "w" and "plain": SQL for the folded word, and the same in plain letters. "cut": the parameter number of the cut, or null. */
export function wordQueries(w: string, plain: string, cut: number | null) {
  if (cut === null) {
    return {
      ex: `plainto_tsquery('turkish', ${w})`,
      pl: `plainto_tsquery('turkish', ${plain})`,
    };
  }
  const prefix = (x: string) =>
    `to_tsquery('simple', quote_literal(left(${x}, $${cut}::int)) || ':*')`;
  return { ex: prefix(w), pl: prefix(plain) };
}

/**
 * The nearest rows for several vectors in one pass over the rows ("rows" is a statement part that yields
 * "id" and "meaning" and is placed after "from"; $4 is the vectors as text, $5 the depth). One scan computes the
 * distance to every vector and ranks each vector's rows, so four vectors cost one read of the numbers, not four.
 * Answers, per vector, the ids nearest first. Used by facts and passages.
 */
export const nearestSql = (withParts: string, rows: string) => `${withParts}
  vs as materialized (select t.i, t.vec::vector as vec from unnest($4::text[]) with ordinality as t(vec, i)),
  d as (select vs.i, n.id, n.meaning <=> vs.vec as dist from ${rows} n cross join vs where n.meaning is not null)
  select x.i::int as i, x.id::text as id from (
    select d.i, d.id, row_number() over (partition by d.i order by d.dist, d.id) as rn from d) x
   where x.rn <= $5 order by x.i, x.rn`;

// Baskılar: the editions of the scope, the newest five, then all of them fifty at a time.

import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { trDay } from "../ui/dates.js";
import { EDITIONS_FIRST, EDITIONS_STEP, WORDS } from "./words.js";

export type Edition = { id: string; edition: number; room: boolean; written_at: string };

export function Editions({
  editions,
  newest,
  shown,
}: {
  editions: readonly Edition[];
  /** The id of the newest edition that is no room edition: its row opens the page without ?baski. */
  newest: string | null;
  shown: string | null;
}) {
  // 0: the first five; then a number of rows, fifty more a press.
  const [limit, setLimit] = useState(EDITIONS_FIRST);
  const rows = editions.slice(0, limit);
  return (
    <section aria-label={WORDS.editions} className="grid content-start gap-2">
      <h2 className="lbl text-grey-5">{WORDS.editions}</h2>
      <p className="num text-num text-grey-6">{WORDS.editionCount(editions.length)}</p>
      <ul>
        {rows.map((e) => (
          <li key={e.id} className="py-1 text-name">
            <Link
              to="."
              search={(old: Record<string, unknown>) => ({
                ...old,
                baski: e.id === newest ? undefined : e.id,
              })}
              className="hover:underline"
              aria-current={e.id === shown ? "true" : undefined}
            >
              {WORDS.row(e.edition, trDay(e.written_at))}
            </Link>
            {e.room && <span className="ml-2 text-num text-grey-5">{WORDS.room}</span>}
            {e.id === shown && <span className="ml-2 text-num text-paper">{WORDS.shown}</span>}
          </li>
        ))}
      </ul>
      {editions.length > limit && (
        <button
          type="button"
          onClick={() => setLimit(limit === EDITIONS_FIRST ? EDITIONS_STEP : limit + EDITIONS_STEP)}
          className="cursor-pointer justify-self-start text-num text-grey-6 underline hover:text-paper"
        >
          {limit === EDITIONS_FIRST
            ? `Tümü (${editions.length.toLocaleString("tr-TR")})`
            : WORDS.moreEditions}
        </button>
      )}
    </section>
  );
}

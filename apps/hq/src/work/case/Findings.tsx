// Bulgular: every finding of the company, one line each (screens.md, 6b). A press opens the words on the page, the
// address, what the checker said and what rests on it.

import type { WorkCase, WorkCaseClaims, WorkClaim } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../ui/parts/Button.js";
import { claimsQuery } from "../api.js";
import { useGo, useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { type FilterGroup, FilterMenus, Filters } from "../kit/Filters.js";
import { Fold } from "../kit/Fold.js";
import { Nothing } from "../kit/Panel.js";
import { count, date } from "../say.js";
import { W } from "../words.js";
import { CheckWord, Finding, SOURCE_GRADE } from "./Evidence.js";

const COLS =
  "grid grid-cols-[32px_minmax(0,1fr)_104px_96px_80px] items-baseline gap-x-3 max-rail:grid-cols-[28px_minmax(0,1fr)]";

/** The word a finding is filtered by: our reading, not found, or what the checker said. */
const kindOf = (claim: WorkClaim) => (claim.mark === "sourced" ? claim.check : claim.mark);
const KINDS = { ...W.check, guess: W.mark.guess, unknown: W.mark.unknown };

export function Findings({ data, team }: { data: WorkCase; team: string }) {
  const claims = useQuery(claimsQuery(team, data.no));
  return (
    <Ask of={claims} rows={10}>
      {(found) => <List found={found} />}
    </Ask>
  );
}

function List({ found }: { found: WorkCaseClaims }) {
  const { bolum, denetim, puan } = useSearch();
  const go = useGo();
  const { claims, parts } = found;
  const rows = claims.filter(
    (one) =>
      (!bolum || one.part.key === bolum) &&
      (!denetim || kindOf(one) === denetim) &&
      (!puan || one.carries.length > 0),
  );
  const groups: FilterGroup[] = [
    { ask: "bolum", name: "Konu", facet: parts, most: 20 },
    {
      ask: "denetim",
      name: "Denetim",
      facet: Object.entries(KINDS)
        .map(([key, name]) => ({ key, name, n: claims.filter((c) => kindOf(c) === key).length }))
        .filter((one) => one.n > 0),
    },
    {
      ask: "puan",
      name: "Puandaki yeri",
      facet: [
        {
          key: "evet",
          name: "Puanı taşıyanlar",
          n: claims.filter((c) => c.carries.length > 0).length,
        },
      ],
    },
  ];
  if (claims.length === 0)
    return (
      <div className="border border-grey-2 bg-grey-1">
        <Nothing line="Bu dosyada henüz bir bulgu yok." />
      </div>
    );
  return (
    <div className="flex items-start gap-8 max-bar:flex-col max-bar:gap-3">
      <Filters groups={groups} />
      <FilterMenus groups={groups} />
      <div className="grid w-full min-w-0 flex-1 gap-3">
        <p className="lbl-plain text-grey-5">
          {rows.length === claims.length
            ? `${count(claims.length)} bulgu`
            : `${count(claims.length)} bulgudan ${count(rows.length)} tanesi`}
        </p>
        <section aria-label="Bulgular" className="border border-grey-2 bg-grey-1">
          <div className={`lbl-plain border-b border-grey-2 py-2 pr-11 pl-4 text-grey-5 ${COLS}`}>
            <span>No</span>
            <span>Bulgu</span>
            <span className="max-rail:hidden">Denetim</span>
            <span className="max-rail:hidden">{W.source}</span>
            <span className="text-right max-rail:hidden">Yayın</span>
          </div>
          {rows.length === 0 ? (
            <Nothing line="Bu filtrelerle bir bulgu yok.">
              <Button
                label="Filtreleri kaldır"
                onPress={() => go.ask({ bolum: undefined, denetim: undefined, puan: undefined })}
              />
            </Nothing>
          ) : (
            rows.map((claim) => <Line key={claim.no} claim={claim} />)
          )}
        </section>
      </div>
    </div>
  );
}

function Line({ claim }: { claim: WorkClaim }) {
  const { source } = claim;
  const day = source?.publishedOn ?? source?.readOn;
  return (
    <Fold
      className={COLS}
      head={
        <>
          <span className="num text-grey-5">{claim.no}</span>
          <span className="truncate text-paper max-rail:whitespace-normal" title={claim.text}>
            {claim.text}
          </span>
          <span className="max-rail:col-start-2">
            <CheckWord claim={claim} />
          </span>
          <span
            className="truncate text-grey-6 max-rail:hidden"
            title={source?.grade ? `Kaynağın gücü: ${SOURCE_GRADE[source.grade]}` : undefined}
          >
            {source?.grade &&
              `${source.grade}, ${SOURCE_GRADE[source.grade].toLocaleLowerCase("tr")}`}
          </span>
          <span className="num text-right text-grey-5 max-rail:hidden">{day && date(day)}</span>
        </>
      }
    >
      {() => (
        <div className="grid gap-4">
          <p className="text-lead text-paper">{claim.text}</p>
          <Finding claim={claim} />
        </div>
      )}
    </Fold>
  );
}

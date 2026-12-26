// Kaynaklar: where the team looked, family by family, and every page it read (screens.md, 6e).

import type { WorkCase, WorkCasePlaces } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { look } from "../../ui/parts/state.js";
import { placesQuery } from "../api.js";
import { Ask } from "../kit/Ask.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { type Tone, Word } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { useFrame } from "../Shell.js";
import { count, date } from "../say.js";

type Place = WorkCasePlaces["families"][number]["places"][number];
type Page = WorkCasePlaces["pages"][number];

const STATE: Record<Place["state"], [string, Tone]> = {
  read: ["Okundu", "good"],
  not_there: ["Orada yok", "quiet"],
  shut: ["Site izin vermiyor", "plain"],
  did_not_open: ["Açılmadı", "bad"],
  person: ["Bir kişi bakmalı", "waits"],
  not_needed: ["Gerek olmadı", "quiet"],
  not_reached: ["Sıra gelmedi", "quiet"],
};
const PAGE_STATE: Record<Page["state"], [string, Tone]> = {
  read: ["Okundu", "good"],
  part: ["Bir kısmı okundu", "plain"],
  shut: ["Site izin vermiyor", "plain"],
  failed: ["Açılmadı", "bad"],
  empty: ["Boş", "quiet"],
};

export function Sources({ data, team }: { data: WorkCase; team: string }) {
  const places = useQuery(placesQuery(team, data.no));
  return (
    <Ask of={places} rows={10}>
      {(found) => <Looked found={found} evidence={data.evidence} />}
    </Ask>
  );
}

function Looked({ found, evidence }: { found: WorkCasePlaces; evidence: WorkCase["evidence"] }) {
  const places = found.families.flatMap((family) => family.places);
  if (places.length === 0 && found.pages.length === 0)
    return (
      <div className="border border-grey-2 bg-grey-1">
        <Nothing line="Bu dosya için henüz bir yere bakılmadı." />
      </div>
    );
  const sum = (Object.keys(STATE) as Place["state"][])
    .map((state) => ({ state, n: places.filter((one) => one.state === state).length }))
    .filter((one) => one.n > 0);
  return (
    <>
      <div className="grid gap-1">
        {evidence && (
          <p className="text-lead text-paper">
            Gerekli {evidence.required} yerden {evidence.read} tanesi okundu.
          </p>
        )}
        <p className="text-grey-5">
          {sum.map((one) => `${STATE[one.state][0]} ${one.n}`).join(" · ")}
        </p>
      </div>
      <div className="columns-2 gap-6 max-bar:columns-1">
        {found.families.map((family) => (
          <Panel key={family.key} title={family.name} className="mb-6 break-inside-avoid">
            <ul>
              {family.places.map((place) => (
                <Line key={place.key} place={place} />
              ))}
            </ul>
          </Panel>
        ))}
      </div>
      <Pages pages={found.pages} />
    </>
  );
}

/** A closed place says what the company could do about it. Both open the window of İş birliğimiz that does it. */
const ACTS = [
  ["Üyeliğimizi bağlayın", "/c/is-birligi?ac=talep-yeni"],
  ["Rapor yükleyin", "/c/is-birligi?ac=dosya-yeni"],
] as const;

function Line({ place }: { place: Place }) {
  const { sides } = useFrame();
  const [word, tone] = STATE[place.state];
  return (
    <li className="flex items-baseline justify-between gap-3 border-b border-grey-2 px-4 py-2 last:border-b-0">
      <span className="grid min-w-0">
        <span className="text-paper">{place.name}</span>
        {place.reason && (
          <span className="lbl-plain whitespace-normal text-grey-5">{place.reason}</span>
        )}
        {place.state === "shut" && sides.hub && (
          <span className="lbl-plain flex flex-wrap gap-x-4 pt-1">
            {ACTS.map(([label, href]) => (
              <a
                key={href}
                href={href}
                aria-label={`${place.name}: ${label}`}
                className={`text-grey-6 underline decoration-grey-4 underline-offset-3 hov:text-paper ${look.focus}`}
              >
                {label}
              </a>
            ))}
          </span>
        )}
      </span>
      <span className="flex flex-none items-baseline gap-3">
        {place.claims > 0 && (
          <span className="lbl-plain text-grey-5 tabular-nums">{place.claims} bulgu</span>
        )}
        <Word tone={tone}>{word}</Word>
      </span>
    </li>
  );
}

function Pages({ pages }: { pages: Page[] }) {
  const columns: Column<Page>[] = [
    {
      key: "page",
      head: "Sayfa",
      cell: (page) => (
        <a
          href={page.address}
          target="_blank"
          rel="noreferrer noopener"
          title={page.address}
          className={`block truncate text-paper underline decoration-grey-4 underline-offset-3 hov:decoration-paper ${look.focus} -outline-offset-2!`}
        >
          {page.title ?? page.host}
        </a>
      ),
      acts: true,
    },
    { key: "host", head: "Site", cell: (page) => page.host, wide: "w-56", extra: true },
    {
      key: "state",
      head: "Durum",
      cell: (page) => <Word tone={PAGE_STATE[page.state][1]}>{PAGE_STATE[page.state][0]}</Word>,
      wide: "w-40",
      phone: true,
    },
    { key: "on", head: "Gün", cell: (page) => date(page.on), wide: "w-28", extra: true },
    {
      key: "claims",
      head: "Bulgu",
      cell: (page) => count(page.claims),
      wide: "w-20",
      right: true,
    },
  ];
  return (
    <Panel title="Sayfalar" count={pages.length}>
      {pages.length === 0 ? (
        <Nothing line="Henüz bir sayfa okunmadı." />
      ) : (
        <Table label="Sayfalar" rows={pages} columns={columns} keyOf={(page) => page.address} />
      )}
    </Panel>
  );
}

// The filters of a list: at its left, as words with counts. What is chosen stands in the address, so a view can be sent.

import { L, usePath, useSearch } from "../go.js";

type Facet = { key: string; name: string; n: number }[];
/** `ask`: its word in the address. */
export type FilterGroup = { ask: string; name: string; facet: Facet; most?: number };

export function Filters({ groups }: { groups: FilterGroup[] }) {
  const path = usePath();
  const search = useSearch();
  return (
    <aside
      aria-label="Filtreler"
      className="grid w-48 flex-none content-start gap-6 max-bar:hidden"
    >
      {groups.map(({ ask, name, facet, most = 8 }) => (
        <div key={ask} className="grid">
          <h2 className="lbl-plain pb-1.5 font-normal text-grey-5">{name}</h2>
          {facet.slice(0, most).map((one) => {
            const on = search[ask] === one.key;
            return (
              <L
                key={one.key}
                to={path}
                search={{ ...search, sayfa: undefined, [ask]: on ? undefined : one.key }}
                here={on}
                className={`-ml-2 flex h-7.5 items-center justify-between gap-2 px-2 ${on ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2 hov:text-paper"}`}
              >
                <span className="truncate">{one.name}</span>
                <span className="num text-grey-5">{on ? "✕" : one.n}</span>
              </L>
            );
          })}
        </div>
      ))}
    </aside>
  );
}

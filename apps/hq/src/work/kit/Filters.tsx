// The filters of a list: at its left, as words with counts. What is chosen stands in the address, so a view can be sent.

import { Menu } from "../../ui/parts/Menu.js";
import { L, useGo, usePath, useSearch } from "../go.js";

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

/** The same filters where the column has no room: one menu a group, in a row over the list. */
export function FilterMenus({ groups }: { groups: FilterGroup[] }) {
  const search = useSearch();
  const go = useGo();
  return (
    <div className="hidden flex-wrap gap-2 max-bar:flex">
      {groups.map(({ ask, name, facet }) => {
        const on = facet.find((one) => one.key === search[ask]);
        return (
          <Menu
            key={ask}
            label={on ? `${name}: ${on.name}` : name}
            items={[
              { label: "Tümü", onPick: () => go.ask({ [ask]: undefined }) },
              ...facet.map((one) => ({
                label: `${one.name} (${one.n})`,
                onPick: () => go.ask({ [ask]: one.key }),
              })),
            ]}
          />
        );
      })}
    </div>
  );
}

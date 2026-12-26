// Bağlantılar: what is connected and what each is for.

import type { WorkConnections } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductName } from "../../hub/ProductName.js";
import { connectionsQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Page } from "../kit/Page.js";
import { Nothing } from "../kit/Panel.js";
import { type Tone, Word } from "../kit/Say.js";
import { W } from "../words.js";

type Row = WorkConnections["rows"][number];
const STATE: Record<Row["state"], [string, Tone]> = {
  on: ["Bağlı", "good"],
  off: ["Kapalı", "quiet"],
  needs_you: ["Sizi bekliyor", "waits"],
  available: ["Bağlanabilir", "quiet"],
};

export function Connections() {
  useWay([{ label: W.pages.connections }]);
  const connections = useQuery(connectionsQuery);
  return (
    <Page title={W.pages.connections} wide="read">
      <Ask of={connections} rows={6}>
        {({ rows }) =>
          rows.length === 0 ? (
            <div className="border border-grey-2 bg-grey-1">
              <Nothing line="Henüz bir bağlantı yok." />
            </div>
          ) : (
            <ul className="border border-grey-2 bg-grey-1">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className="grid grid-cols-[180px_minmax(0,1fr)_140px] gap-x-6 gap-y-1 border-b border-grey-2 px-4 py-3 last:border-b-0 max-rail:grid-cols-1"
                >
                  <h2 className="font-medium text-paper">{row.name}</h2>
                  <div className="min-w-0">
                    <p className="text-grey-7">{row.does}</p>
                    {row.line && <p className="lbl-plain text-grey-5">{row.line}</p>}
                    {row.product && (
                      <L
                        to={at.system(row.product)}
                        className="lbl-plain text-grey-5 hov:text-paper"
                      >
                        <ProductName product={row.product} /> ile gelir
                      </L>
                    )}
                  </div>
                  <span className="text-right max-rail:text-left">
                    <Word tone={STATE[row.state][1]}>{STATE[row.state][0]}</Word>
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Ask>
    </Page>
  );
}

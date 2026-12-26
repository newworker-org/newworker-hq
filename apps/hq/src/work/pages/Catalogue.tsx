// Ekip ekle: the teams that can be added, what each takes and gives (docs/workspace/screens.md, 11).

import { type WorkCatalogue, workCatalogue } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductName } from "../../hub/ProductName.js";
import { Button } from "../../ui/parts/Button.js";
import { catalogueQuery, refusalOf, useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Page } from "../kit/Page.js";
import { Nothing } from "../kit/Panel.js";
import { Word } from "../kit/Say.js";
import { useFrame } from "../Shell.js";
import { failure, W } from "../words.js";

type Team = WorkCatalogue["teams"][number];
const STATE = {
  installed: "Kurulu",
  available: "Eklenebilir",
  on_request: "İstek üzerine kurulur",
} as const;

export function Catalogue() {
  useWay([{ label: W.pages.catalogue }]);
  const catalogue = useQuery(catalogueQuery);
  return (
    <Page title={W.pages.catalogue} wide="read">
      <Ask of={catalogue} rows={6}>
        {({ teams }) =>
          teams.length === 0 ? (
            <div className="border border-grey-2 bg-grey-1">
              <Nothing line="Şimdilik eklenebilecek bir ekip yok." />
            </div>
          ) : (
            <ul className="border border-grey-2 bg-grey-1">
              {teams.map((team) => (
                <Row key={team.key} team={team} />
              ))}
            </ul>
          )
        }
      </Ask>
    </Page>
  );
}

/** Its own row and not a table: what a team takes and gives are lists, and must be read whole. */
function Row({ team }: { team: Team }) {
  const { can } = useFrame();
  const send = useSend<void, WorkCatalogue>(
    workCatalogue,
    () => `catalogue/${team.key}/ask`,
    "POST",
    () => ({}),
  );
  return (
    <li className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_150px] gap-x-6 gap-y-3 border-b border-grey-2 p-4 last:border-b-0 max-bar:grid-cols-2 max-rail:grid-cols-1">
      <div className="grid content-start gap-1">
        <h2 className="truncate text-lead font-medium text-paper" title={team.name}>
          {team.name}
        </h2>
        <ProductName product={team.product} />
        <p className="text-grey-6">{team.about}</p>
      </div>
      {(
        [
          ["Ne ister", team.takes],
          ["Ne verir", team.gives],
        ] as const
      ).map(([name, list]) => (
        <div key={name} className="content-start">
          <h3 className="lbl-plain pb-1 font-normal text-grey-5">{name}</h3>
          <ul className="text-grey-7">
            {list.map((one) => (
              <li key={one}>{one}</li>
            ))}
          </ul>
        </div>
      ))}
      <div className="grid content-start justify-items-end gap-2 max-rail:justify-items-start">
        <Word tone={team.state === "installed" ? "good" : "quiet"}>{STATE[team.state]}</Word>
        {team.state === "installed" ? (
          <L to={at.team(team.key)} className="text-paper underline underline-offset-4">
            Ekibe git
          </L>
        ) : team.asked ? (
          <span className="text-grey-6">Görüşme istendi</span>
        ) : (
          can.decide && (
            <Button label="Görüşme iste" loading={send.isPending} onPress={() => send.mutate()} />
          )
        )}
        {send.error && (
          <p role="alert" className="text-right text-(--nw-late-word)">
            {failure(refusalOf(send.error))}
          </p>
        )}
      </div>
    </li>
  );
}

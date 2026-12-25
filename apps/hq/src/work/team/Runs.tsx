// Çalışmalar: every run of the team, newest first, by state (screens.md, 5c).

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { runsQuery } from "../api.js";
import { useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Choices, Pager } from "../kit/Choices.js";
import { RunRows } from "../kit/Runs.js";
import { count } from "../say.js";
import { W } from "../words.js";
import { TeamFrame, useTeamKey } from "./TeamFrame.js";

const STATES = ["running", "asks", "waiting", "done", "stopped", "failed"] as const;
/** The service sends this many a page. */
const PAGE = 50;

export function Runs() {
  return <TeamFrame tab="runs">{() => <List />}</TeamFrame>;
}

function List() {
  const key = useTeamKey();
  const { durum, sayfa } = useSearch();
  const runs = useQuery({
    ...runsQuery(key, { state: durum, page: sayfa }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <Choices
        ask="durum"
        label="Duruma göre"
        choices={[
          { key: undefined, name: "Tümü" },
          ...STATES.map((state) => ({ key: state, name: W.run[state] })),
        ]}
      />
      <Ask of={runs} rows={10}>
        {({ rows, total }) => (
          <div className="grid gap-3">
            <p className="lbl-plain text-grey-5">{count(total)} çalışma</p>
            <div className="border border-grey-2 bg-grey-1">
              <RunRows
                runs={rows}
                empty={durum ? "Bu durumda bir çalışma yok." : "Bu ekip henüz bir çalışma yapmadı."}
              />
            </div>
            <Pager page={Number(sayfa ?? 1)} size={PAGE} total={total} />
          </div>
        )}
      </Ask>
    </>
  );
}

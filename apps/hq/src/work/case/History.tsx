// Geçmiş: what was done on this company, and its runs (screens.md, 6f).

import type { WorkCase } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { caseLogQuery } from "../api.js";
import { Ask } from "../kit/Ask.js";
import { Events } from "../kit/Events.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { RunRows } from "../kit/Runs.js";

export function History({ data, team }: { data: WorkCase; team: string }) {
  const log = useQuery(caseLogQuery(team, data.no));
  return (
    <>
      <Panel title="Çalışmalar">
        <RunRows runs={data.runs} empty="Bu dosyada henüz bir çalışma yok." short />
      </Panel>
      <Panel title="Kayıtlar">
        <Ask of={log} rows={4}>
          {({ rows }) =>
            rows.length === 0 ? <Nothing line="Henüz bir kayıt yok." /> : <Events events={rows} />
          }
        </Ask>
      </Panel>
    </>
  );
}

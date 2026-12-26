// Onaylar: the list of what waits at the left, the open one at the right with everything needed to decide
// (docs/workspace/screens.md, 2). J and K move, Enter opens the company. After an answer the next one opens.

import type { WorkApproval, WorkApprovals } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductMark } from "../../hub/ProductName.js";
import { Kbd } from "../../ui/bits.js";
import { Button } from "../../ui/parts/Button.js";
import { approvalsQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L, useGo, usePath } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Logo } from "../kit/Face.js";
import { Fold } from "../kit/Fold.js";
import { useKeys } from "../kit/keys.js";
import { Page } from "../kit/Page.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { past, since, when } from "../say.js";
import { W } from "../words.js";
import { Question } from "./Question.js";

/** By team, the oldest first: the order one works through them. */
const inOrder = (open: WorkApproval[]) => {
  const teams = [...new Set(open.map((one) => one.team.key))];
  return [...open].sort(
    (a, b) => teams.indexOf(a.team.key) - teams.indexOf(b.team.key) || (a.since < b.since ? -1 : 1),
  );
};

export function Approvals() {
  useWay([{ label: W.pages.approvals }]);
  const approvals = useQuery(approvalsQuery);
  return (
    <Page title={W.pages.approvals}>
      <Ask of={approvals} rows={8}>
        {(data) => <Desk {...data} />}
      </Ask>
    </Page>
  );
}

function Desk({ open, answered }: WorkApprovals) {
  const go = useGo();
  const id = decodeURIComponent(usePath().split("/")[2] ?? "");
  const list = inOrder(open);
  const found = list.findIndex((one) => one.id === id);
  // Without an address of its own the first one is open (not on a phone, where the list comes first).
  const i = found < 0 && !id ? 0 : found;
  const current = list[i];
  const move = (step: number) => {
    const next = list[Math.min(list.length - 1, Math.max(0, i + step))];
    if (next) go.to(at.approvals(next.id));
  };
  const opens = current && placeOf(current);
  useKeys({
    j: () => move(1),
    k: () => move(-1),
    enter: opens ? () => go.to(opens.to) : undefined,
  });
  /** The one below the answered one, else the one above, else the empty desk. */
  const after = () => go.to(at.approvals((list[i + 1] ?? list[i - 1])?.id));
  const teams = [...new Set(list.map((one) => one.team.key))];
  return (
    <div className="flex items-start gap-6">
      <div
        className={`grid w-95 flex-none gap-4 max-bar:w-72 max-rail:w-full ${id ? "max-rail:hidden" : ""}`}
      >
        <Panel
          title="Bekleyenler"
          count={list.length}
          side={
            list.length > 1 ? (
              <span className="lbl-plain flex items-center gap-1.5 text-grey-5 max-rail:hidden">
                <Kbd>J</Kbd>
                <Kbd>K</Kbd> ile gezin
              </span>
            ) : undefined
          }
        >
          {list.length === 0 ? (
            <Nothing line="Sizi bekleyen bir şey yok." />
          ) : (
            teams.map((team) => (
              <div key={team}>
                {teams.length > 1 && (
                  <h3 className="lbl-plain border-b border-grey-2 px-4 py-2 font-normal text-grey-5">
                    {list.find((one) => one.team.key === team)?.team.name}
                  </h3>
                )}
                <ul>
                  {list
                    .filter((one) => one.team.key === team)
                    .map((one) => (
                      <Row key={one.id} one={one} on={one.id === current?.id} />
                    ))}
                </ul>
              </div>
            ))
          )}
        </Panel>
        <Answered rows={answered} />
      </div>
      <div className={`min-w-0 flex-1 ${id ? "" : "max-rail:hidden"}`}>
        {id && (
          <div className="hidden pb-3 max-rail:block">
            <Button label="Listeye dön" onPress={() => go.to(at.approvals())} />
          </div>
        )}
        {current ? (
          <Question key={current.id} ask={current} onDone={after} />
        ) : (
          list.length > 0 && (
            <div className="border border-grey-2 bg-grey-1">
              <Nothing line="Bu soru artık beklemiyor. Listeden birini seçin." />
            </div>
          )
        )}
      </div>
    </div>
  );
}

/** Where Enter and "Dosyayı aç" lead. */
export function placeOf({ about, run, team }: WorkApproval) {
  if (about) return { to: at.case(team.key, about.no), label: "Dosyayı aç" };
  if (run) return { to: at.run(team.key, run.id), label: "Çalışmayı aç" };
  return null;
}

function Row({ one, on }: { one: WorkApproval; on: boolean }) {
  return (
    <li className="border-b border-grey-2 last:border-b-0">
      <L
        to={at.approvals(one.id)}
        here={on}
        className={`flex min-h-14 items-center gap-3 px-4 py-2 -outline-offset-2 ${on ? "bg-grey-3" : "hov:bg-grey-2"}`}
      >
        {one.about ? (
          <Logo face={one.about} />
        ) : (
          <span className="grid size-6 flex-none place-items-center">
            <ProductMark product={one.team.product} className="size-4" />
          </span>
        )}
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-medium text-paper">{one.about?.name ?? one.ask}</span>
          <span className="lbl-plain truncate text-grey-5">
            {W.ask[one.kind]}
            {one.about ? ` · ${one.ask}` : ""}
          </span>
        </span>
        <span
          className={`num flex-none ${one.due && past(one.due) ? "text-(--nw-late-word)" : "text-grey-5"}`}
        >
          {since(one.since)}
        </span>
      </L>
    </li>
  );
}

function Answered({ rows }: { rows: WorkApprovals["answered"] }) {
  if (rows.length === 0) return null;
  return (
    <div className="border border-grey-2 bg-grey-1">
      <Fold
        head={
          <span className="font-medium">
            Yanıtlananlar <span className="num text-grey-5">{rows.length}</span>
          </span>
        }
      >
        {() => (
          <ul>
            {rows.map((row) => (
              <li
                key={`${row.id}${row.at}`}
                className="grid gap-0.5 border-t border-grey-2 px-4 py-2"
              >
                <span className="truncate text-grey-6" title={row.ask}>
                  {row.about?.name ?? row.ask}
                </span>
                <span className="text-paper">{row.answer}</span>
                <span className="lbl-plain text-grey-5">
                  {row.by} · {when(row.at)}
                </span>
                {row.reason && <span className="text-grey-6">{row.reason}</span>}
              </li>
            ))}
          </ul>
        )}
      </Fold>
    </div>
  );
}

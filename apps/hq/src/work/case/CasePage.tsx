// A company's page: the head, its answers, and six parts, from the decision down to the last page that was read
// (screens.md, 6).

import type { WorkCase } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import { look } from "../../ui/parts/state.js";
import { caseQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, useGo } from "../go.js";
import { AnswerButtons } from "../kit/Answer.js";
import { Ask } from "../kit/Ask.js";
import { Logo } from "../kit/Face.js";
import { Page } from "../kit/Page.js";
import { Word } from "../kit/Say.js";
import { StartButton } from "../kit/Start.js";
import { useFrame } from "../Shell.js";
import { W } from "../words.js";
import { EvidenceRoom } from "./Evidence.js";
import { Findings } from "./Findings.js";
import { History } from "./History.js";
import { Questions } from "./Questions.js";
import { Score } from "./Score.js";
import { Sources } from "./Sources.js";
import { Summary } from "./Summary.js";

type Part = {
  tab: string | undefined;
  label: string;
  page: (one: { data: WorkCase; team: string }) => ReactNode;
};
const PARTS: Part[] = [
  { tab: undefined, label: "Karar özeti", page: Summary },
  { tab: "bulgular", label: "Bulgular", page: Findings },
  { tab: "puan", label: "Puan", page: Score },
  { tab: "sorular", label: "Sorular", page: Questions },
  { tab: "kaynaklar", label: W.sources, page: Sources },
  { tab: "gecmis", label: "Geçmiş", page: History },
];

export function CasePage() {
  const { team, no, tab } = useParams({ strict: false }) as {
    team: string;
    no: string;
    tab?: string;
  };
  const number = Number(no);
  const asked = useQuery(caseQuery(team, number));
  const go = useGo();
  const known = useFrame().teams.find((one) => one.key === team);
  const data = asked.data;
  const part = PARTS.find((one) => one.tab === tab) ?? (PARTS[0] as Part);
  useWay([
    { label: known?.name ?? "", to: at.team(team) },
    { label: data?.name ?? "", to: at.case(team, number) },
  ]);
  return (
    <div data-product={known?.product}>
      <Page
        title={data?.name ?? ""}
        mark={data && <Logo face={data} size="head" />}
        facts={data && <Facts data={data} />}
        acts={
          data && (
            <>
              {data.hasReport && (
                <Button label="Raporu aç" onPress={() => go.to(at.case(team, number, "rapor"))} />
              )}
              {data.waits ? (
                <AnswerButtons ask={data.waits} />
              ) : (
                <StartButton team={team} about={number} label="Yeniden araştır" />
              )}
            </>
          )
        }
        tabs={{
          label: data?.name ?? "",
          at: at.case(team, number, part.tab),
          items: PARTS.map((one) => ({ label: one.label, to: at.case(team, number, one.tab) })),
        }}
        wide="read"
      >
        <Ask of={asked} rows={8}>
          {(found) => (
            <EvidenceRoom team={team} no={number}>
              <part.page data={found} team={team} />
            </EvidenceRoom>
          )}
        </Ask>
      </Page>
    </div>
  );
}

function Facts({ data }: { data: WorkCase }) {
  const host = data.address?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return (
    <>
      <Word tone={data.waits ? "waits" : "plain"}>{data.stage.name}</Word>
      {data.sector && ` · ${data.sector}`}
      {host && data.address && (
        <>
          {" · "}
          <a
            href={data.address}
            target="_blank"
            rel="noreferrer noopener"
            // The line it stands in is cut at its edge: the focus line stays inside.
            className={`underline decoration-grey-4 underline-offset-3 hov:text-paper ${look.focus} -outline-offset-2!`}
          >
            {host}
          </a>
        </>
      )}
    </>
  );
}

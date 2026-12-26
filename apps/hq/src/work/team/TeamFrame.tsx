// A team is one container: its head and its tabs. Everything it is called comes from its own file, so this page is the
// page of every team. A page of a run, a start or a report stands without the tabs: it is one job of its own.

import type { WorkTeam } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ProductMark } from "../../hub/ProductName.js";
import { teamQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Page } from "../kit/Page.js";
import { StartButton } from "../kit/Start.js";
import { useFrame } from "../Shell.js";
import { date } from "../say.js";

export type TeamTab = "home" | "cases" | "runs" | "outputs" | "performance" | "config";

/** The team the address names. */
export const useTeamKey = () => (useParams({ strict: false }) as { team: string }).team;
/** Its name, known from the frame before its own page has come. */
export const useTeamName = (key: string) =>
  useFrame().teams.find((team) => team.key === key)?.name ?? "";

export function TeamFrame({
  tab,
  children,
  acts,
}: {
  tab: TeamTab;
  children: (team: WorkTeam) => ReactNode;
  /** In place of the start button. */
  acts?: ReactNode;
}) {
  const key = useTeamKey();
  const team = useQuery(teamQuery(key));
  const product = useFrame().teams.find((one) => one.key === key)?.product;
  const name = useTeamName(key);
  const words = team.data?.team.words;
  const items: { tab: TeamTab; label: string; to: string }[] = [
    { tab: "home", label: "Genel bakış", to: at.team(key) },
    { tab: "cases", label: words?.cases ?? "Dosyalar", to: at.cases(key) },
    { tab: "runs", label: "Çalışmalar", to: at.runs(key) },
    { tab: "outputs", label: "Çıktılar", to: at.outputs(key) },
    { tab: "performance", label: "Performans", to: at.performance(key) },
    { tab: "config", label: "Yapılandırma", to: at.config(key) },
  ];
  const here = items.find((item) => item.tab === tab);
  useWay([
    { label: name, to: at.team(key) },
    ...(tab === "home" || !here ? [] : [{ label: here.label, to: here.to }]),
  ]);
  const version = team.data?.team.version;
  return (
    <div data-product={product}>
      <Page
        title={name}
        mark={product && <ProductMark product={product} className="size-7" />}
        facts={version && `Sürüm ${version.n} · ${date(version.publishedAt)}, ${version.by}`}
        acts={acts ?? <StartButton team={key} />}
        tabs={{ items, at: here?.to ?? "", label: name }}
      >
        <Ask of={team} rows={8}>
          {children}
        </Ask>
      </Page>
    </div>
  );
}

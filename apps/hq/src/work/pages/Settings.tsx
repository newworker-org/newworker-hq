// Ayarlar: the company's name, logo, time zone and the look. Nothing here can be changed from this screen yet: the
// service has no call for it.

import { useQuery } from "@tanstack/react-query";
import { setupQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { Logo } from "../kit/Face.js";
import { Page } from "../kit/Page.js";
import { Panel } from "../kit/Panel.js";
import { useFrame } from "../Shell.js";
import { W } from "../words.js";

/** "Europe/Istanbul" is a machine's word: a person says the city. */
const zoneOf = (zone: string) =>
  zone === "Europe/Istanbul" ? "İstanbul" : (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");

export function Settings() {
  useWay([{ label: W.pages.settings }]);
  const { workspace, can } = useFrame();
  // The company's site stands in the set-up's answer, which only a manager may read.
  const setup = useQuery({ ...setupQuery, enabled: can.manage });
  const rows: [string, React.ReactNode][] = [
    ["Şirketin adı", workspace.name],
    ["Logo", <Logo key="logo" face={{ name: workspace.name, logo: workspace.logo }} size="head" />],
    ...(setup.data?.company.address
      ? ([["Sitesi", setup.data.company.address]] as [string, React.ReactNode][])
      : []),
    ["Saat dilimi", zoneOf(workspace.timeZone)],
    ["Görünüm", "Koyu"],
  ];
  return (
    <Page title={W.pages.settings} wide="read">
      <Panel title="Şirket">
        <dl className="max-w-160">
          {rows.map(([name, value]) => (
            <div
              key={name}
              className="flex min-h-12 items-center gap-6 border-b border-grey-2 px-4 py-2 last:border-b-0"
            >
              <dt className="w-36 flex-none text-grey-5">{name}</dt>
              <dd className="min-w-0 break-words text-paper">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </Page>
  );
}

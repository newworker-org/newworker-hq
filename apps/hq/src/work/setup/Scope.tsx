// On whom the team works this time: the way of working, then a name and its site, or a pasted list. What the company
// already knows about them comes back with the plan and stands under the field at once.

import type { WorkPlan, WorkSettings } from "@hq/contracts";
import { Choice } from "../../ui/parts/Choice.js";
import { Field } from "../../ui/parts/Field.js";
import { at, L } from "../go.js";
import { Named } from "../kit/Face.js";
import { type Tone, Word } from "../kit/Say.js";
import { LineItem, Lines } from "./Lists.js";
import { readList } from "./patch.js";

export type Aim = { mode: string; name: string; address: string; list: string };
export const aimed = (aim: Aim, takes: "one" | "many" | "none" | undefined) => {
  if (takes === "none") return [];
  if (takes === "many") return readList(aim.list).slice(0, 200);
  const name = aim.name.trim();
  return name ? [{ name, address: aim.address.trim() || null }] : [];
};

const STATE: Record<WorkPlan["cases"][number]["state"], { word: string; tone: Tone }> = {
  ready: { word: "Yeni", tone: "plain" },
  known: { word: "Başlanamaz", tone: "bad" },
  no_address: { word: "Sitesi eksik", tone: "bad" },
  never: { word: "Çalışmıyorsunuz", tone: "bad" },
  client: { word: "Müşteriniz", tone: "bad" },
};
/** It is left out of the run. */
export const isOut = (one: WorkPlan["cases"][number]) => one.state !== "ready";

export function Scope({
  settings,
  aim,
  onAim,
  found,
  words,
  team,
}: {
  settings: WorkSettings;
  aim: Aim;
  onAim: (aim: Aim) => void;
  found: WorkPlan["cases"];
  words: { case: string; cases: string };
  team: string;
}) {
  const mode = settings.modes.find((one) => one.key === aim.mode);
  const write = (key: keyof Aim) => (value: string) => onAim({ ...aim, [key]: value });
  return (
    <div className="grid grid-cols-1 gap-4">
      {settings.modes.length > 1 && (
        <Choice
          label="Çalışma biçimi"
          shape="strip"
          options={settings.modes.map(({ key, name }) => ({ key, name }))}
          value={aim.mode}
          onChange={write("mode")}
        />
      )}
      {mode && <p className="text-grey-5">{mode.does}</p>}
      {mode?.takes === "one" && (
        <div className="grid gap-4 rail:grid-cols-2">
          <Field label={`${words.case} adı`} value={aim.name} onChange={write("name")} max={200} />
          <Field
            label="Sitesi"
            example="ornek.com"
            value={aim.address}
            onChange={write("address")}
            max={500}
          />
        </div>
      )}
      {mode?.takes === "many" && (
        <Field
          kind="many"
          label="Her satıra bir ad ve sitesi"
          example={"Örnek Çikolata, ornek-cikolata.example\nÖrnek Gözlük, ornek-gozluk.example"}
          value={aim.list}
          onChange={write("list")}
        />
      )}
      {found.length > 0 && (
        <div role="status">
          <Lines>
            {found.map((one) => (
              <LineItem key={one.name}>
                <div className="grid gap-1 py-2.5">
                  <div className="flex items-center gap-4">
                    <span className="min-w-0 flex-1">
                      {one.about ? (
                        <L to={at.case(team, one.about.no)} className="block">
                          <Named face={one.about} />
                        </L>
                      ) : (
                        <Named face={{ no: 0, name: one.name, logo: null, sector: null }} />
                      )}
                    </span>
                    <Word tone={STATE[one.state].tone}>
                      {one.state === "ready" && one.about ? "Dosyası var" : STATE[one.state].word}
                    </Word>
                  </div>
                  {one.line && <p className="pl-9 text-grey-5">{one.line}</p>}
                </div>
              </LineItem>
            ))}
          </Lines>
        </div>
      )}
    </div>
  );
}

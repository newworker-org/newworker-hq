// Every version of the team: when, who, why, how many cases it made. A press shows what it changed and what has changed
// since; from there it can be brought back as a draft.

import type { WorkConfig } from "@hq/contracts";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Fold } from "../../ui/parts/Fold.js";
import { refusalOf } from "../api.js";
import { Box } from "../kit/Box.js";
import { Word } from "../kit/Say.js";
import { count, date } from "../say.js";
import { failure } from "../words.js";
import { useRestore } from "./calls.js";
import { Folds } from "./Lists.js";
import { useSetup } from "./Setup.js";

/** A longer reason is cut in its row, and stands whole behind it. */
const NOTE_FITS = 56;
type Version = WorkConfig["versions"][number];
/** What the versions after this one changed, up to the one in use. */
export const changedSince = (versions: Version[], n: number) => {
  const live = versions.find((one) => one.live)?.n ?? n;
  return versions
    .filter((one) => one.n > n && one.n <= live)
    .sort((a, b) => a.n - b.n)
    .flatMap((one) => one.changes);
};

export const Changes = ({ list, none }: { list: string[]; none: string }) =>
  list.length > 0 ? (
    <ul className="grid gap-1.5 text-grey-7">
      {list.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  ) : (
    <p className="text-grey-5">{none}</p>
  );

export function Versions({
  team,
  config,
  onRestored,
}: {
  team: string;
  config: WorkConfig;
  onRestored: (next: WorkConfig) => void;
}) {
  const { edit, words } = useSetup();
  const [open, setOpen] = useState<number | null>(null);
  const [asks, setAsks] = useState<number | null>(null);
  const restore = useRestore(team);
  const back = (n: number) =>
    restore.mutate(n, {
      onSuccess: (next) => {
        setAsks(null);
        onRestored(next);
      },
    });
  const first = Math.min(...config.versions.map((one) => one.n));
  const said = words.case.toLocaleLowerCase("tr");
  return (
    <Folds>
      {config.versions.map((version) => (
        <Fold
          key={version.n}
          name={
            <span className="flex min-w-0 items-baseline gap-4">
              <span className="w-20 flex-none text-paper">Sürüm {version.n}</span>
              <span className="truncate text-grey-5">{version.note ?? "Neden yazılmamış"}</span>
            </span>
          }
          line={
            <span className="flex items-baseline gap-4">
              {version.live && <Word tone="plain">Kullanılıyor</Word>}
              <span className="max-rail:hidden">
                {date(version.at)}, {version.by}
              </span>
            </span>
          }
          open={open === version.n}
          onOpen={(next) => setOpen(next ? version.n : null)}
        >
          <div className="grid gap-4">
            <p className="text-grey-5">
              <span className="rail:hidden">
                {date(version.at)}, {version.by}.{" "}
              </span>
              Bu sürümle {version.files > 0 ? `${count(version.files)} ${said}` : `henüz ${said}`}{" "}
              {version.files > 0 ? "araştırıldı." : "araştırılmadı."}
            </p>
            {version.note && version.note.length > NOTE_FITS && (
              <p className="text-paper">{version.note}</p>
            )}
            <div className="grid gap-1.5">
              <h3 className="font-medium">Bu sürümde değişenler</h3>
              <Changes
                list={version.changes}
                none={version.n === first ? "İlk sürüm." : "Yazılmamış."}
              />
            </div>
            {!version.live && (
              <div className="grid gap-1.5">
                <h3 className="font-medium">O günden bugüne değişenler</h3>
                <Changes
                  list={changedSince(config.versions, version.n)}
                  none="Kullanılan sürümle aynı."
                />
              </div>
            )}
            {!version.live && edit && (
              <div>
                <Button
                  label="Taslak olarak geri getir"
                  loading={restore.isPending && restore.variables === version.n}
                  error={restore.error ? failure(refusalOf(restore.error)) : undefined}
                  onPress={() => (config.draft ? setAsks(version.n) : back(version.n))}
                />
              </div>
            )}
          </div>
        </Fold>
      ))}
      <Box
        open={asks !== null}
        onClose={() => setAsks(null)}
        title={`Sürüm ${asks ?? ""} geri gelsin mi?`}
        foot={
          <>
            <Button label="Vazgeç" onPress={() => setAsks(null)} />
            <Button
              kind="main"
              label="Taslağın yerine getir"
              loading={restore.isPending}
              onPress={() => asks !== null && back(asks)}
            />
          </>
        }
      >
        <p className="text-grey-6">
          Yayımlanmamış bir taslak var. Bu sürüm onun yerine geçer, taslaktaki değişiklikler gider.
        </p>
      </Box>
    </Folds>
  );
}

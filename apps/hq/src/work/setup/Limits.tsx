// The money: what one run may cost, what happens when it gets there, and the month. One start changes only its own run.

import type { ReactNode } from "react";
import { Amount } from "../../ui/parts/Amount.js";
import { Check } from "../../ui/parts/Check.js";
import { Choice } from "../../ui/parts/Choice.js";
import { count, usd } from "../say.js";
import { useSetup } from "./Setup.js";

export const ON_LIMIT = [
  { key: "ask", name: "Bana sor" },
  { key: "stop", name: "Durdur" },
] as const;

function Line({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid min-h-11 items-center gap-x-4 gap-y-1.5 rail:grid-cols-[208px_1fr]">
      <span className="text-grey-6">{name}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-3">{children}</span>
    </div>
  );
}

/** What one run may cost. The most it may ever be stands beside it, so nobody learns it from a refusal. */
export function RunLimit() {
  const { base, now, set, edit } = useSetup();
  const { runUsd, monthUsd, mostUsd } = now.limits;
  const most = Math.min(mostUsd ?? 1000, monthUsd ?? 1000);
  return (
    <Line name="Bir çalışma en çok">
      <Amount
        label="Bir çalışma en çok"
        value={runUsd}
        was={base.limits.runUsd}
        low={0.5}
        high={most}
        places={2}
        unit="$"
        closed={!edit}
        onChange={(next) => set({ limits: { runUsd: next } })}
      />
      {edit && <span className="lbl-plain text-grey-5">En fazla {usd(most)} yazılabilir</span>}
    </Line>
  );
}

export function Limits() {
  const { base, now, set, edit, once, words } = useSetup();
  const { monthUsd, files, onLimit } = now.limits;
  return (
    <div className="grid grid-cols-1 gap-1 max-rail:gap-3">
      <RunLimit />
      <Line name="Sınıra gelince">
        <Choice
          label="Sınıra gelince"
          shape="strip"
          options={[...ON_LIMIT]}
          value={onLimit}
          closed={!edit}
          onChange={(next) => set({ limits: { onLimit: next } })}
        />
      </Line>
      <Line name="Bir ay en çok">
        {once || !edit ? (
          <span className="text-grey-6">{monthUsd === null ? "Sınır yok" : usd(monthUsd)}</span>
        ) : (
          <>
            {monthUsd !== null && (
              <Amount
                label="Bir ay en çok"
                value={monthUsd}
                was={base.limits.monthUsd ?? undefined}
                low={1}
                high={100000}
                places={2}
                unit="$"
                onChange={(next) => set({ limits: { monthUsd: next } })}
              />
            )}
            <Check
              label="Ay sınırı olmasın"
              on={monthUsd === null}
              onChange={(none) =>
                set({ limits: { monthUsd: none ? null : (base.limits.monthUsd ?? 100) } })
              }
            />
          </>
        )}
      </Line>
      {files !== null && (
        <Line name="Bir ayda en çok">
          <span className="text-grey-6">
            {count(files)} {words.case.toLocaleLowerCase("tr")}
          </span>
        </Line>
      )}
    </div>
  );
}

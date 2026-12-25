// The gates in the order a case meets them: what must hold, what happens when it does and when it does not, who answers.
// The words of the acts are in the row; the numbers and the reason come on a press, one gate at a time.

import { useState } from "react";
import { Amount } from "../../ui/parts/Amount.js";
import { BareButton } from "../../ui/parts/Bare.js";
import { Select } from "../../ui/parts/Select.js";
import { Glyph } from "../kit/Say.js";
import { type Gate, isLine } from "./patch.js";
import { useSetup } from "./Setup.js";

export const ON_PASS = [
  { key: "continue", name: "Devam et" },
  { key: "ask", name: "Bana sor" },
] as const;
export const ON_FAIL = [
  { key: "stop", name: "Durdur" },
  { key: "ask", name: "Bana sor" },
  { key: "rest", name: "Sonraya bırak" },
  { key: "repair", name: "Eksiği tamamla" },
] as const;
const APPROVER = [
  { key: "decider", name: "Karar veren" },
  { key: "manager", name: "Yönetici" },
] as const;

export const measured = (n: number, unit: string | null) =>
  unit === "%" ? `%${n}` : `${n}${unit ? ` ${unit}` : ""}`;
/** On a phone the table is lines of two cells: the acts of a gate stand in its opened part. */
const STACK = "max-rail:block";
const ROW = "max-rail:flex max-rail:items-center";
/** What a gate measures, in one breath: its numbers, or how many things must hold. */
export function measureOf(gate: Gate): string {
  const numbers = gate.checks.filter((check) => check.min !== null);
  return numbers.length > 0
    ? numbers.map((check) => measured(check.min as number, check.unit)).join(", ")
    : `${gate.checks.length} koşul`;
}
const HEAD = "lbl-plain h-8 px-2 font-normal text-grey-5";

export function Gates() {
  const { now } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div data-edge="" className="-mx-4 -mb-4">
      <table className={`w-full table-fixed border-collapse text-left ${STACK}`}>
        <caption className="sr-only">Kapılar</caption>
        <thead className={STACK}>
          <tr className={`border-b border-grey-2 ${ROW}`}>
            <th scope="col" className={`${HEAD} pl-4 max-rail:flex-1 max-rail:pt-2`}>
              Kapı
            </th>
            <th scope="col" className={`${HEAD} w-24 max-rail:pt-2`}>
              Eşik
            </th>
            <th scope="col" className={`${HEAD} w-32 max-rail:hidden`}>
              Geçerse
            </th>
            <th scope="col" className={`${HEAD} w-40 max-rail:hidden`}>
              Kalırsa
            </th>
            <th scope="col" className={`${HEAD} w-34 pr-4 max-rail:hidden`}>
              Yanıtlayan
            </th>
          </tr>
        </thead>
        {now.gates.map((gate) => (
          <GateRows
            key={gate.key}
            gate={gate}
            open={open === gate.key}
            onOpen={(next) => setOpen(next ? gate.key : null)}
          />
        ))}
      </table>
    </div>
  );
}

function GateRows({
  gate,
  open,
  onOpen,
}: {
  gate: Gate;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { set, edit, patch } = useSetup();
  const closed = gate.locked || !edit;
  const asks = gate.onPass === "ask" || gate.onFail === "ask";
  const put = (by: Partial<Pick<Gate, "onPass" | "onFail">>) => {
    const next = { ...gate, ...by };
    // A gate that asks has somebody who answers.
    const needs = (next.onPass === "ask" || next.onFail === "ask") && !gate.approver;
    set({ gates: { [gate.key]: { ...by, ...(needs ? { approver: "decider" as const } : {}) } } });
  };
  const pass = (wide?: boolean) => (
    <Select
      label={`${gate.name} geçerse`}
      showLabel={wide}
      wide={wide}
      options={[...ON_PASS]}
      value={gate.onPass}
      closed={closed}
      onChange={(onPass) => put({ onPass })}
    />
  );
  const fail = (wide?: boolean) => (
    <Select
      label={`${gate.name} kalırsa`}
      showLabel={wide}
      wide={wide}
      options={[...ON_FAIL]}
      value={gate.onFail}
      closed={closed}
      onChange={(onFail) => put({ onFail })}
    />
  );
  const who = (wide?: boolean) =>
    asks && gate.approver && gate.approver !== "viewer" ? (
      <Select
        label={`${gate.name} için yanıtlayan`}
        showLabel={wide}
        wide={wide}
        options={[...APPROVER]}
        value={gate.approver}
        closed={closed}
        onChange={(approver) => set({ gates: { [gate.key]: { approver } } })}
      />
    ) : (
      !wide && <span className="text-grey-5">–</span>
    );
  return (
    <tbody className={`border-b border-grey-2 last:border-b-0 ${STACK}`}>
      <tr className={`relative h-13 hov:bg-grey-2 ${ROW}`}>
        <td className="min-w-0 pr-2 pl-4 max-rail:flex-1">
          <BareButton
            onPress={() => onOpen(!open)}
            pressed={open}
            className="grid w-full text-left -outline-offset-2! after:absolute after:inset-0"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium text-paper">{gate.name}</span>
              {gate.locked && <Glyph name="lock" />}
              {patch.gates?.[gate.key] && (
                <span className="lbl-plain flex-none text-grey-6">Değiştirildi</span>
              )}
            </span>
            <span className="lbl-plain truncate text-grey-5">
              {gate.locked ? "Değiştirilemez" : `${gate.after} bitince`}
            </span>
          </BareButton>
        </td>
        <td className="w-24 px-2 text-grey-6 tabular-nums">{measureOf(gate)}</td>
        <td className="px-2 max-rail:hidden">
          <span className="relative">{pass()}</span>
        </td>
        <td className="px-2 max-rail:hidden">
          <span className="relative">{fail()}</span>
        </td>
        <td className="px-2 pr-4 max-rail:hidden">
          <span className="relative">{who()}</span>
        </td>
      </tr>
      {open && (
        <tr className={STACK}>
          <td colSpan={5} className={`px-4 pt-2 pb-5 ${STACK}`}>
            <Inside gate={gate} closed={closed} />
            <div className="grid gap-3 pt-4 rail:hidden">
              {pass(true)}
              {fail(true)}
              {who(true)}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}

function Inside({ gate, closed }: { gate: Gate; closed: boolean }) {
  const { base, now, set } = useSetup();
  const numbers = gate.checks.some((check) => check.min !== null);
  const was = base.gates.find((one) => one.key === gate.key);
  return (
    <div className="grid gap-3">
      <p className="text-grey-6">
        {gate.why}
        {gate.locked && " Şirketinizi koruduğu için değiştirilemez."}
      </p>
      <ul className="grid gap-2">
        {gate.checks.map((check) => (
          <li key={check.key} className="flex items-center gap-3">
            <span className={`flex flex-none ${numbers ? "w-24" : ""}`}>
              {check.min === null ? (
                <Glyph name="yes" />
              ) : (
                <Amount
                  label={check.text}
                  value={check.min}
                  low={check.low ?? 0}
                  high={check.high ?? undefined}
                  unit={check.unit ?? undefined}
                  closed={closed || isLine(check, now)}
                  onChange={(n) => set({ gates: { [gate.key]: { checks: { [check.key]: n } } } })}
                />
              )}
            </span>
            <span className="grid min-w-0 flex-1">
              <span className="text-grey-7">{check.text}</span>
              {check.min !== null && (
                <span className="lbl-plain whitespace-normal text-grey-5">
                  {isLine(check, now)
                    ? "Geçme sınırı Puanlama bölümünde değişir."
                    : [
                        was?.checks.find((one) => one.key === check.key)?.min !== check.min &&
                          `Varsayılan ${measured(was?.checks.find((one) => one.key === check.key)?.min ?? 0, check.unit)}`,
                        check.low !== null &&
                          check.high !== null &&
                          `${measured(check.low, check.unit)} ile ${measured(check.high, check.unit)} arası`,
                      ]
                        .filter(Boolean)
                        .join(". ")}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

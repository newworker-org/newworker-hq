// The gates in the order a case meets them: what must hold, what happens when it does and when it does not, who answers.
// The words of the acts are in the row; the numbers and the reason come on a press, one gate at a time.

import type { WorkSettings } from "@hq/contracts";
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
/**
 * What a gate asks for, whole. The sentence of the service holds the published numbers: once one of them is changed here,
 * the conditions are said with the new ones.
 */
export function saysOf(gate: Gate, base: WorkSettings): string {
  const was = base.gates.find((one) => one.key === gate.key);
  const moved = gate.checks.some(
    (check) => check.min !== was?.checks.find((one) => one.key === check.key)?.min,
  );
  if (gate.says && !moved) return gate.says;
  return gate.checks
    .map(({ text, min, unit }) => (min === null ? text : `${text}: en az ${measured(min, unit)}`))
    .join(". ")
    .concat(".");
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
            <th scope="col" className={`${HEAD} w-32 max-rail:hidden`}>
              Koşul tutarsa
            </th>
            <th scope="col" className={`${HEAD} w-40 max-rail:hidden`}>
              Tutmazsa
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

const nameIn = (list: readonly { key: string; name: string }[], key: string) =>
  list.find((one) => one.key === key)?.name ?? key;
/** What cannot be chosen here, as words. Under a gate on a phone with its own name before it. */
const Said = ({ wide, label, word }: { wide?: boolean; label: string; word: string }) => (
  <span className="text-grey-6">
    {wide && <span className="text-grey-5">{label}: </span>}
    {word}
  </span>
);

function GateRows({
  gate,
  open,
  onOpen,
}: {
  gate: Gate;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { base, set, edit, patch } = useSetup();
  const closed = gate.locked || !edit;
  const asks = gate.onPass === "ask" || gate.onFail === "ask";
  const put = (by: Partial<Pick<Gate, "onPass" | "onFail">>) => {
    const next = { ...gate, ...by };
    // A gate that asks has somebody who answers.
    const needs = (next.onPass === "ask" || next.onFail === "ask") && !gate.approver;
    set({ gates: { [gate.key]: { ...by, ...(needs ? { approver: "decider" as const } : {}) } } });
  };
  // Only what the gate allows is offered. One way is no choice: it is said.
  const passes = ON_PASS.filter((one) => gate.mayPass.includes(one.key));
  const fails = ON_FAIL.filter((one) => gate.mayFail.includes(one.key));
  const pass = (wide?: boolean) =>
    closed || passes.length < 2 ? (
      <Said wide={wide} label="Koşul tutarsa" word={nameIn(ON_PASS, gate.onPass)} />
    ) : (
      <Select
        label={wide ? "Koşul tutarsa" : `${gate.name}, koşul tutarsa`}
        showLabel={wide}
        wide={wide}
        options={passes}
        value={gate.onPass}
        onChange={(onPass) => put({ onPass })}
      />
    );
  const fail = (wide?: boolean) =>
    closed || fails.length < 2 ? (
      <Said wide={wide} label="Tutmazsa" word={nameIn(ON_FAIL, gate.onFail)} />
    ) : (
      <Select
        label={wide ? "Tutmazsa" : `${gate.name}, tutmazsa`}
        showLabel={wide}
        wide={wide}
        options={fails}
        value={gate.onFail}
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
      <tr className={`relative h-13 hov:bg-grey-2 max-rail:h-auto max-rail:min-h-13 ${ROW}`}>
        <td className="min-w-0 py-2 pr-2 pl-4 max-rail:flex-1">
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
            <span className="whitespace-normal text-grey-5">{saysOf(gate, base)}</span>
          </BareButton>
        </td>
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
          <td colSpan={4} className={`px-4 pt-2 pb-5 ${STACK}`}>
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
        {gate.after} bitince bakılır. {gate.why}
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
                          `${measured(check.low, check.unit)}–${measured(check.high, check.unit)} arası`,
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

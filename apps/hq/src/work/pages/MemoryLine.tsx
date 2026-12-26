// One line of the memory, whole, in the window: the words to mend, where they come from, and what happened to it. And
// the window that writes a new one.

import { type WorkMemory, type WorkMemoryIn, type WorkMemoryRow, workMemory } from "@hq/contracts";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Select } from "../../ui/parts/Select.js";
import { toasts } from "../../ui/parts/Toast.js";
import { refusalOf, useSend } from "../api.js";
import { useGo } from "../go.js";
import { Box } from "../kit/Box.js";
import { useFrame } from "../Shell.js";
import { count, date, when } from "../say.js";
import { failure } from "../words.js";
import { useChange } from "./Memory.js";

export const MEMORY = {
  kind: { rule: "Kural", assumption: "Varsayım", preference: "Tercih", learned: "Öğrenilen" },
  state: { proposed: "Önerildi", active: "Yürürlükte", retired: "Kaldırıldı" },
} as const;

export const whereOf = (row: WorkMemoryRow) => row.about?.name ?? row.team?.name ?? "Tüm ekipler";

const refused = (error: unknown) => failure(refusalOf(error));

export function Line({ row }: { row: WorkMemoryRow | null }) {
  const go = useGo();
  if (!row) return null;
  return <Open key={row.id} row={row} onClose={() => go.ask({ kayit: undefined })} />;
}

function Open({ row, onClose }: { row: WorkMemoryRow; onClose: () => void }) {
  const { can, person } = useFrame();
  const send = useChange();
  const [text, setText] = useState(row.text);
  // A proposed line may be mended by whoever proposed it.
  const may = can.manage || (row.state === "proposed" && row.by === person.name);
  const changed = text.trim() !== row.text && text.trim().length > 2;
  const change = (given: { text?: string; state?: "active" | "retired" }, said: string) =>
    send.mutate(
      { id: row.id, ...given },
      {
        onSuccess: () => {
          toasts.show({ line: said });
          onClose();
        },
      },
    );
  return (
    <Box
      open
      onClose={onClose}
      title={`${MEMORY.kind[row.kind]} · ${MEMORY.state[row.state]}`}
      foot={
        may && (
          <>
            {can.manage && row.state !== "retired" && (
              <Button
                label={row.state === "active" ? "Yürürlükten kaldır" : "Reddet"}
                onPress={() => change({ state: "retired" }, "Satır kaldırıldı.")}
              />
            )}
            {can.manage && row.state !== "active" && (
              <Button
                label={row.state === "proposed" ? "Kabul et" : "Yeniden yürürlüğe al"}
                onPress={() =>
                  change(
                    { state: "active", ...(changed ? { text: text.trim() } : {}) },
                    "Satır yürürlüğe girdi.",
                  )
                }
              />
            )}
            <Button
              kind="main"
              label="Kaydet"
              closed={!changed}
              loading={send.isPending}
              onPress={() => change({ text: text.trim() }, "Satır kaydedildi.")}
            />
          </>
        )
      }
    >
      <div className="grid gap-4">
        {may ? (
          <Field kind="many" label="Satır" value={text} onChange={setText} max={500} />
        ) : (
          <p className="break-words text-paper">{row.text}</p>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1">
          {[
            ["Nerede geçerli", whereOf(row)],
            ["Kimden", row.from],
            ...(row.why ? [["Neden", row.why]] : []),
            ["Verildiği çalışma sayısı", count(row.used)],
            ...(row.usedAt ? [["Son verildiği gün", date(row.usedAt)]] : []),
          ].map(([name, value]) => (
            <div key={name} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-grey-5">{name}</dt>
              <dd className="break-words text-paper">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-1.5 border-t border-grey-2 pt-3">
          <h3 className="lbl-plain font-normal text-grey-5">Geçmiş</h3>
          <ol className="grid gap-1.5">
            {row.history.map((step) => (
              <li key={`${step.at}${step.line}`} className="text-grey-6">
                <span className="num text-grey-5">{when(step.at)}</span> {step.by}: {step.line}
              </li>
            ))}
          </ol>
        </div>
        {send.error && (
          <p role="alert" className="text-(--nw-late-word)">
            {refused(send.error)}
          </p>
        )}
      </div>
    </Box>
  );
}

const EVERY = "*";

export function AddLine({ onClose }: { onClose: () => void }) {
  const { can, teams } = useFrame();
  const [kind, setKind] = useState<WorkMemoryIn["kind"]>("rule");
  const [team, setTeam] = useState<string>(EVERY);
  const [text, setText] = useState("");
  const [why, setWhy] = useState("");
  const send = useSend<WorkMemoryIn, WorkMemory>(workMemory, () => "memory");
  const ready = text.trim().length >= 3;
  const save = () =>
    ready &&
    send.mutate(
      {
        kind,
        text: text.trim(),
        team: team === EVERY ? null : team,
        ...(why.trim() ? { why: why.trim() } : {}),
      },
      {
        onSuccess: () => {
          toasts.show({
            line: can.manage
              ? "Satır yürürlüğe girdi."
              : "Satır önerildi, yönetici onayı bekliyor.",
          });
          onClose();
        },
      },
    );
  return (
    <Box
      open
      onClose={onClose}
      title="Satır ekle"
      foot={
        <>
          <Button label="Geri" onPress={onClose} />
          <Button
            kind="main"
            label={can.manage ? "Ekle" : "Öner"}
            closed={!ready}
            loading={send.isPending}
            onPress={save}
          />
        </>
      }
    >
      <div className="grid gap-4">
        <Field kind="many" label="Ekipler neyi bilsin?" value={text} onChange={setText} max={500} />
        <div className="grid grid-cols-2 gap-4 max-rail:grid-cols-1">
          <Select
            wide
            showLabel
            label="Tür"
            value={kind}
            onChange={setKind}
            options={Object.entries(MEMORY.kind).map(([key, name]) => ({
              key: key as WorkMemoryIn["kind"],
              name,
            }))}
          />
          <Select
            wide
            showLabel
            label="Nerede geçerli"
            value={team}
            onChange={setTeam}
            options={[
              { key: EVERY, name: "Tüm ekipler" },
              ...teams.map((one) => ({ key: one.key as string, name: one.name })),
            ]}
          />
        </div>
        <Field label="Neden (isteğe bağlı)" value={why} onChange={setWhy} onSend={save} max={300} />
        {!can.manage && (
          <p className="text-grey-5">Yazdığınız satır bir yönetici onaylayınca yürürlüğe girer.</p>
        )}
        {send.error && (
          <p role="alert" className="text-(--nw-late-word)">
            {refused(send.error)}
          </p>
        )}
      </div>
    </Box>
  );
}

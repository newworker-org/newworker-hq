// The line of a draft: what is changed and not in use yet, and the three things one can do with it: try it on finished
// cases, publish it with one sentence why, or let it go.

import type { WorkConfig, WorkPatch } from "@hq/contracts";
import { useState } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { toasts } from "../../ui/parts/Toast.js";
import { at, L } from "../go.js";
import { Failed, Waits } from "../kit/Ask.js";
import { Box } from "../kit/Box.js";
import { Named } from "../kit/Face.js";
import { Word } from "../kit/Say.js";
import { count, when } from "../say.js";
import { W } from "../words.js";
import { sentenceOf, type useDraft, usePublish, useTry } from "./calls.js";
import type { SectionKey } from "./patch.js";
import { Changes } from "./Versions.js";

type Draft = ReturnType<typeof useDraft>;

/** The line stays at the top of the page while one edits under it. */
export function DraftLine({
  team,
  config,
  draft,
  problem,
  words,
}: {
  team: string;
  config: WorkConfig;
  draft: Draft;
  problem: { section: SectionKey; line: string } | null;
  words: { case: string; cases: string };
}) {
  const [box, setBox] = useState<"changes" | "try" | "publish" | "drop" | null>(null);
  const saved = config.draft;
  const mine = Object.keys(draft.patch).length > 0;
  const trying = useTry(team);
  const close = () => setBox(null);
  const still = draft.state !== "saved" || problem !== null || !saved;
  if (!mine && draft.state === "saved")
    return draft.refused ? <Refused line={draft.refused} /> : null;
  return (
    <>
      {draft.refused && <Refused line={draft.refused} />}
      <div
        role="status"
        className="sticky top-0 z-20 flex min-h-13 flex-wrap items-center gap-x-4 gap-y-2 border border-grey-3 bg-grey-1 px-4 py-2"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 max-rail:basis-full">
          {saved && mine ? (
            <BareButton
              onPress={() => setBox("changes")}
              className="font-medium text-paper underline decoration-grey-4 underline-offset-4 hov:decoration-paper"
            >
              Taslak: {saved.changes.length} değişiklik
            </BareButton>
          ) : (
            <span className="font-medium text-paper">Taslak</span>
          )}
          <span className="lbl-plain whitespace-normal text-grey-5">
            <State draft={draft} config={config} problem={problem} />
          </span>
        </span>
        {draft.state === "failed" && <Button label={W.retry} onPress={draft.again} />}
        <Button label="Vazgeç" onPress={() => setBox("drop")} />
        <Button
          label="Dene"
          closed={still}
          onPress={() => {
            trying.mutate(null);
            setBox("try");
          }}
        />
        <Button kind="main" label="Yayımla" closed={still} onPress={() => setBox("publish")} />
      </div>
      {box === "changes" && saved && (
        <Box open onClose={close} title={`Taslak: ${saved.changes.length} değişiklik`}>
          <Changes list={saved.changes} none="Değişiklik yok." />
        </Box>
      )}
      {box === "try" && <Trying team={team} send={trying} words={words} onClose={close} />}
      {box === "publish" && saved && (
        <Publishing
          team={team}
          draft={saved}
          next={Math.max(...config.versions.map((one) => one.n), config.live.version) + 1}
          onClose={close}
          onDone={draft.take}
        />
      )}
      {box === "drop" && (
        <Box
          open
          onClose={close}
          title="Taslaktan vazgeçilsin mi?"
          foot={
            <>
              <Button label="Taslağı tut" onPress={close} />
              <Button
                kind="danger"
                label="Taslağı sil"
                onPress={() => {
                  close();
                  draft.change({} as WorkPatch);
                }}
              />
            </>
          }
        >
          <p className="pb-3 text-grey-6">
            Bu değişiklikler silinir. Kullanılan sürüm olduğu gibi kalır.
          </p>
          {saved && <Changes list={saved.changes} none="" />}
        </Box>
      )}
    </>
  );
}

const Refused = ({ line }: { line: string }) => (
  <p role="alert" className="border border-grey-3 bg-grey-1 px-4 py-3 text-grey-7">
    {line}
  </p>
);

function State({
  draft,
  config,
  problem,
}: {
  draft: Draft;
  config: WorkConfig;
  problem: { section: SectionKey; line: string } | null;
}) {
  if (problem) return <Word tone="bad">{problem.line} Düzelince kaydedilir.</Word>;
  if (draft.state === "failed") return "Kaydedilemedi.";
  if (draft.state !== "saved" || !config.draft) return "Kaydediliyor";
  return `${config.draft.by}, ${when(config.draft.at)}. Yayımlanana kadar hiçbir çalışmayı etkilemez.`;
}

/** The finished cases counted again with the draft: who moves over the line, who under it, what nobody can know yet. */
function Trying({
  team,
  send,
  words,
  onClose,
}: {
  team: string;
  send: ReturnType<typeof useTry>;
  words: { case: string; cases: string };
  onClose: () => void;
}) {
  const said = words.case.toLocaleLowerCase("tr");
  const tried = send.data;
  return (
    <Box
      open
      onClose={onClose}
      title="Taslağın denemesi"
      foot={<Button label="Kapat" onPress={onClose} />}
    >
      {send.error ? (
        <Failed error={send.error} again={() => send.mutate(null)} />
      ) : !tried ? (
        <Waits rows={4} />
      ) : (
        <div className="grid gap-5">
          <p className="text-paper">
            {tried.cases === 0
              ? `Bitmiş ${said} yok, bu yüzden taslak denenemiyor.`
              : `Bitmiş ${count(tried.cases)} ${said} bu taslakla yeniden sayıldı. ${
                  tried.moved.length > 0
                    ? `${count(tried.moved.length)} tanesinin sonucu değişiyor.`
                    : "Hiçbirinin sonucu değişmiyor."
                }`}
          </p>
          {tried.moved.length > 0 && (
            <ul className="border-t border-grey-2">
              {tried.moved.map(({ about, before, after }) => (
                <li
                  key={about.no}
                  className="flex min-h-12 items-center gap-4 border-b border-grey-2 py-2"
                >
                  <L to={at.case(team, about.no)} className="min-w-0 flex-1">
                    <Named face={about} />
                  </L>
                  <span className="flex-none text-right text-grey-6 tabular-nums">
                    {before.value === after.value
                      ? `${after.value} puan`
                      : `${before.value} yerine ${after.value} puan`}
                  </span>
                  <span className="grid w-60 flex-none grid-cols-[1fr_auto_1fr] items-center gap-2 max-rail:w-28 max-rail:grid-cols-1 max-rail:gap-0">
                    <span className="text-right text-grey-5">{W.outcome[before.outcome]}</span>
                    <span aria-hidden="true" className="text-grey-5 max-rail:hidden">
                      →
                    </span>
                    <span className="max-rail:text-right">
                      <Word tone={after.outcome === "passed" ? "good" : "plain"}>
                        {W.outcome[after.outcome]}
                      </Word>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {tried.moved.some((one) =>
            [one.before.outcome, one.after.outcome].includes("one_answer"),
          ) && (
            <p className="text-grey-5">
              “{W.outcome.one_answer}”: puan şimdi sınırın altında, ama eksik yanıt gelirse sınırı
              geçebilir. O yanıt gelene kadar dosya ne geçer ne elenir.
            </p>
          )}
          {tried.notCounted.length > 0 && (
            <div className="grid gap-1.5">
              <h3 className="font-medium">Yeni bir araştırma olmadan bilinemeyenler</h3>
              <Changes list={tried.notCounted} none="" />
            </div>
          )}
        </div>
      )}
    </Box>
  );
}

function Publishing({
  team,
  draft,
  next,
  onClose,
  onDone,
}: {
  team: string;
  draft: NonNullable<WorkConfig["draft"]>;
  /** The number the new version takes. */
  next: number;
  onClose: () => void;
  onDone: (config: WorkConfig) => void;
}) {
  const publish = usePublish(team);
  const [note, setNote] = useState("");
  const ready = note.trim().length > 2;
  const send = () =>
    ready &&
    publish.mutate(
      { note: note.trim(), rev: draft.rev },
      {
        onSuccess: (config) => {
          onDone(config);
          onClose();
          toasts.show({ line: `Sürüm ${config.live.version} yayımlandı.` });
        },
      },
    );
  return (
    <Box
      open
      onClose={onClose}
      title={`Sürüm ${next} yayımlanıyor`}
      foot={
        <>
          <Button label="Geri" onPress={onClose} />
          <Button
            kind="main"
            label="Yayımla"
            closed={!ready}
            loading={publish.isPending}
            error={publish.error ? sentenceOf(publish.error) : undefined}
            onPress={send}
          />
        </>
      }
    >
      <div className="grid gap-5">
        <Changes list={draft.changes} none="" />
        <Field
          label="Neden değiştiriyorsunuz? Sürümler listesinde görünür."
          value={note}
          onChange={setNote}
          onSend={send}
          max={300}
        />
        <p className="text-grey-5">
          Yeni çalışmalar bu ayarlarla başlar. Süren çalışmalar başladıkları ayarlarla biter.
        </p>
      </div>
    </Box>
  );
}

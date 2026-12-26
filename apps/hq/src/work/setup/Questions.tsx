// How deep the team works, and every question it asks: by part of the report, with how old an answer may be and what the
// answer is for. A question the decision rests on is always asked.

import { useState } from "react";
import { ProductName } from "../../hub/ProductName.js";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { Check } from "../../ui/parts/Check.js";
import { Choice } from "../../ui/parts/Choice.js";
import { Field } from "../../ui/parts/Field.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Glyph } from "../kit/Say.js";
import { count } from "../say.js";
import { Folds } from "./Lists.js";
import { askedAt, askedCount, type Question } from "./patch.js";
import { useSetup } from "./Setup.js";

export function Questions() {
  const { now, set, edit } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  const parts = new Map<string, { name: string; list: Question[] }>();
  for (const q of now.questions.filter((one) => !one.own)) {
    const part = parts.get(q.part.key) ?? { name: q.part.name, list: [] };
    part.list.push(q);
    parts.set(q.part.key, part);
  }
  const own = now.questions.filter((q) => q.own);
  const fold = (key: string) => ({
    open: open === key,
    onOpen: (next: boolean) => setOpen(next ? key : null),
  });
  return (
    <div className="grid grid-cols-1 gap-5">
      <Choice
        label="Derinlik"
        value={now.depth.now}
        closed={!edit}
        onChange={(depth) => set({ depth })}
        options={now.depth.choices.map((one) => ({
          ...{ key: one.key, name: one.name, does: one.does },
          side: (
            <span className="grid">
              <span>{askedCount(now, one.key)} soru</span>
              <span>en çok {count(one.lookups)} arama</span>
            </span>
          ),
        }))}
      />
      <div>
        <h3 className="pb-2 font-medium">Sorular</h3>
        <Folds>
          {[...parts].map(([key, { name, list }]) => (
            <Fold
              key={key}
              name={name}
              line={`${list.filter((q) => askedAt(q, now.depth.now)).length} / ${list.length} soru`}
              {...fold(key)}
            >
              <Table list={list} />
            </Fold>
          ))}
          <Fold
            name="Sizin sorularınız"
            line={own.length > 0 ? `${own.length} soru` : "Henüz yok"}
            {...fold("own")}
          >
            <Own list={own} />
          </Fold>
        </Folds>
      </div>
    </div>
  );
}

const DEPTH_ONLY = { quick: "", standard: "Ön bakışta sorulmaz", deep: "Yalnız derin araştırmada" };

function Table({ list }: { list: Question[] }) {
  const { now, base, set, edit } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  const depthName = (q: Question) =>
    q.depth === "deep" || now.depth.now === "quick" ? DEPTH_ONLY[q.depth] : "";
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <caption className="sr-only">Sorular</caption>
      <thead>
        <tr>
          <th scope="col" className="lbl-plain h-7 font-normal text-grey-5">
            Soru
          </th>
          <th
            scope="col"
            className="lbl-plain h-7 w-40 text-right font-normal text-grey-5 max-rail:hidden"
          >
            Yanıtın yaşı
          </th>
        </tr>
      </thead>
      <tbody>
        {list.map((q) => {
          const asked = askedAt(q, now.depth.now);
          const shown = open === q.key;
          return (
            <tr key={q.key} className="align-top">
              <td className="py-1.5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex-none">
                    {q.must ? (
                      <span title="Karar bu soruya dayanır, kapatılamaz">
                        <Glyph name="lock" />
                        <span className="sr-only">Kapatılamaz.</span>
                      </span>
                    ) : (
                      <Check
                        label={q.ask}
                        on={q.on}
                        onChange={edit ? (on) => set({ questions: { [q.key]: on } }) : undefined}
                        className="-ml-px"
                      >
                        {null}
                      </Check>
                    )}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <BareButton
                      onPress={() => setOpen(shown ? null : q.key)}
                      pressed={shown}
                      className={`text-left hov:text-paper ${asked ? "text-grey-7" : "text-grey-5"}`}
                    >
                      {q.ask}
                    </BareButton>
                    {!asked && q.on && depthName(q) && (
                      <span className="lbl-plain text-grey-5">{depthName(q)}</span>
                    )}
                    {shown && (
                      <span className="grid gap-0.5 pt-1.5 pb-2 text-grey-5">
                        <span>Arandığı yer: {q.sources.join(", ") || "belirtilmemiş"}</span>
                        <span>
                          Yanıtı okuyan: {q.feeds.join(", ") || "yalnız rapor, puanı değiştirmez"}
                        </span>
                        {q.must && <span>Karar bu soruya dayanır, kapatılamaz.</span>}
                        {q.needs && (
                          <span>
                            Yanıtı yalnız sizin kayıtlarınızda. Okumak için{" "}
                            <ProductName product={q.needs} /> gerekir.
                          </span>
                        )}
                      </span>
                    )}
                    {base.questions.find((one) => one.key === q.key)?.on !== q.on && (
                      <span className="lbl-plain text-grey-5">
                        Değiştirildi, varsayılan {q.on ? "kapalı" : "açık"}
                      </span>
                    )}
                  </span>
                </div>
              </td>
              <td className="py-1.5 text-right text-grey-5 tabular-nums max-rail:hidden">
                {q.freshDays === null ? "eskimez" : `en çok ${count(q.freshDays)} gün`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const MOST = 10;
/** The company's own questions. They are answered in the report and never move the score. */
function Own({ list }: { list: Question[] }) {
  const { patch, set, put, edit } = useSetup();
  const [typed, setTyped] = useState("");
  const added = patch.ownQuestions ?? [];
  const ready = typed.trim().length >= 8 && added.length < MOST;
  const add = () => {
    if (!ready) return;
    const taken = new Set(list.map((q) => q.key));
    let n = list.length + 1;
    while (taken.has(`own_${n}`)) n += 1;
    set({ ownQuestions: [...added, { key: `own_${n}`, ask: typed.trim() }] });
    setTyped("");
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <p className="text-grey-5">Yanıtları rapora girer, puanı değiştirmez.</p>
      <ul>
        {list.map((q) => {
          const fresh = added.some((one) => one.key === q.key);
          return (
            <li key={q.key} className="flex min-h-9 items-center gap-4">
              {fresh ? (
                <>
                  <span className="min-w-0 flex-1 text-paper">{q.ask}</span>
                  {edit && (
                    <Button
                      size="S"
                      label="Kaldır"
                      onPress={() => {
                        const { ownQuestions: _, ...rest } = patch;
                        const left = added.filter((one) => one.key !== q.key);
                        put(left.length > 0 ? { ...rest, ownQuestions: left } : rest);
                      }}
                    />
                  )}
                </>
              ) : (
                <Check
                  label={q.ask}
                  on={q.on}
                  onChange={edit ? (on) => set({ questions: { [q.key]: on } }) : undefined}
                />
              )}
            </li>
          );
        })}
      </ul>
      {edit && (
        <div className="flex items-end gap-3">
          <Field
            label="Yeni soru"
            example="Yurt dışında satış yapıyor mu?"
            value={typed}
            onChange={setTyped}
            onSend={add}
            max={300}
            className="flex-1"
          />
          <Button label="Soruyu ekle" closed={!ready} onPress={add} className="h-8" />
        </div>
      )}
    </div>
  );
}

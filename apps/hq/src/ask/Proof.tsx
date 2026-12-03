// What the panel shows for a mark or a chip (the proof) and for "Ayrıntılar" (the details).
// Both come from the answer the screen holds. The fact page itself is a later task.

import { Icon } from "../shell/icons.js";
import { stepCost } from "../ui/money.js";
import { KIND_WORDS, seconds, stepText } from "./format.js";
import { useAsk } from "./store.js";

export function ProofView({ answerId, n }: { answerId: string; n: number }) {
  const ask = useAsk();
  const answer = ask.answerOf(answerId);
  const source = answer?.sources.find((s) => s.n === n);
  if (answer === null || source === undefined) {
    return <p className="leading-normal text-grey-6">Bu kaynak bulunamadı.</p>;
  }
  const statement = answer.known.find((k) => k.sources.includes(n))?.sentence;
  return (
    <div className="flex flex-col gap-3.5">
      <p className="num flex items-center gap-2 text-grey-6">
        <Icon name="check" size={13} />
        Kaynak {n} · kontrol edildi
      </p>
      {statement !== undefined && (
        <p className="m-0 text-head leading-[1.4] font-medium">{statement}</p>
      )}
      <p className="num flex justify-between gap-2 border-t border-grey-2 pt-3 text-grey-6">
        <span>{source.title}</span>
        <span>{KIND_WORDS[source.kind]}</span>
      </p>
      {source.quote !== null && (
        <blockquote className="m-0 border-l-2 border-grey-2 pl-3 text-[14.5px] leading-[1.6] text-grey-6">
          <mark className="bg-yellow text-night">{source.quote}</mark>
        </blockquote>
      )}
    </div>
  );
}

const label = "num text-[10.5px] tracking-[0.09em] text-grey-5";

export function DetailsView({ about }: { about: string }) {
  const ask = useAsk();
  const turn = ask.turns.find((t) => t.answer.id === about);
  const answer = turn?.answer ?? ask.answerOf(about);
  if (answer === null) return <p className="leading-normal text-grey-6">Ayrıntı bulunamadı.</p>;
  const steps = turn?.steps ?? [];
  const model = steps.find((s) => s.model !== null)?.model ?? null;
  const row = (name: string, value: string) => (
    <div key={name} className="grid gap-1 border-t border-grey-2 pt-3">
      <dt className={label}>{name}</dt>
      <dd className="text-name">{value}</dd>
    </div>
  );
  return (
    <dl className="grid gap-3.5">
      {row("TOPLAM SÜRE", answer.ms_total === null ? "—" : `${seconds(answer.ms_total)} sn`)}
      <div className="grid gap-1 border-t border-grey-2 pt-3">
        <dt className={label}>ADIMLAR</dt>
        <dd className="num leading-[1.75] text-grey-6">
          {steps.map((step) => (
            <div key={step.n}>
              <span className="inline-block w-[52px] text-grey-5">
                {step.ms === null ? "" : `${seconds(step.ms)} sn`}
              </span>
              {stepText(step)}
            </div>
          ))}
        </dd>
      </div>
      {row("MALİYET", stepCost(answer.cost_usd) || "—")}
      {row("MODEL", model ?? "—")}
      {row(
        "BAKILAN BİLGİ",
        answer.searched === null
          ? `${answer.seen} görüldü · ${answer.used} kullanıldı`
          : `${answer.seen} / ${answer.searched} görüldü · ${answer.used} kullanıldı`,
      )}
      {row("EN ESKİ BİLGİ", answer.oldest_fact ?? "—")}
      {row("KAYDEDİLDİ", answer.kept === null ? "Hayır" : "Evet")}
      {answer.sources.length > 0 && (
        <div className="grid gap-1 border-t border-grey-2 pt-3">
          <dt className={label}>KAYNAKLAR · {answer.sources.length}</dt>
          <dd className="num grid gap-1 text-grey-6">
            {answer.sources.map((s) => (
              <span key={s.n}>
                [{s.n}] {s.title}
              </span>
            ))}
          </dd>
        </div>
      )}
    </dl>
  );
}

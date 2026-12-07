// What the panel shows for a mark or a chip (the proof) and for "Ayrıntılar" (the details).
// Both come from the answer the screen holds. The fact page itself is a later task.

import { stepCost } from "../ui/money.js";
import { readDates } from "../ui/read-dates.js";
import { Dot } from "./answer/Answer.js";
import { inkOf } from "./answer/colours.js";
import { KIND_WORDS, parts, seconds, stepText } from "./format.js";
import { useAsk } from "./store.js";

export function ProofView({ answerId, n }: { answerId: string; n: number }) {
  const ask = useAsk();
  const answer = ask.answerOf(answerId);
  const source = answer?.sources.find((s) => s.n === n);
  if (answer === null || source === undefined) {
    return <p className="leading-normal text-grey-6">Bu kaynak bulunamadı.</p>;
  }
  const ink = inkOf(answer, n);
  // One passage once: two sources of a record may quote the same words; the cited one stays.
  const passages: typeof answer.sources = [];
  for (const s of answer.sources) {
    if (s.record_id !== source.record_id || s.quote === null) continue;
    const twin = passages.findIndex((p) => p.quote === s.quote);
    if (twin === -1) passages.push(s);
    else if (s.n === n) passages[twin] = s;
  }
  // Only a claim with facts is "checked": a Yorum line that names the source is never shown here.
  const statement = parts(answer).bilinen.find((k) => k.sources.includes(n))?.sentence;
  // The paper (preview "Cevap", paper open): the document, its kind, the quote under a rule in the
  // document's colour, and the claim it holds up.
  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <Dot fill={ink.fill} className="size-2" />
        <b className="min-w-0 truncate text-[15px] font-medium">{source.title}</b>
        <span className="text-[13px] text-grey-5">{KIND_WORDS[source.kind]}</span>
      </header>
      {/* The document's passages the answer gives (GET answers/:id: its sources of this record),
          in order, the cited one ruled in the document's colour. The API has no call for a
          document's other passages, so only these are shown. */}
      <div data-passages="" className="grid gap-3.5">
        {passages.map((p) => {
          const cited = p.n === n;
          return (
            <p
              key={p.n}
              data-passage={p.n}
              data-cited={cited || undefined}
              className={`border-l-2 pl-3.5 text-[16px] leading-[1.65] ${cited ? `text-paper ${ink.border}` : "border-grey-2 text-grey-6"}`}
            >
              {p.quote}
            </p>
          );
        })}
      </div>
      {statement !== undefined && (
        <div className="grid gap-1 text-[14px] leading-[1.55] text-grey-6">
          <span className="text-[12px] text-grey-5">Kaynak {n} · kontrol edildi</span>
          <p>{readDates(statement)}</p>
        </div>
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

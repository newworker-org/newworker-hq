// Alan önizleme (designs/3-brain-settings.md, "Sections"; build plan 6, task S3.3). Opens from Alanlar when a section's
// definition is written as a draft: the price first, "Önizle" to read every live fact once with the new definitions,
// then the counts of each section before and after, ten examples out of and into each, and "Uygula". One line in
// Geçmiş, and "Geri al" puts every fact back. Nothing moves until Uygula.
//
// Ours only: founders. The price is in USD and is never drawn for a customer (the access service sends this to no
// one else). A move into an area only we see (H, F: `us_only`) or into one whose lowest level is 3 (P: `floor`) is
// said in plain words before Uygula.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { ApiFailure, api, type ResectionWide } from "../../api/client.js";
import { resectionQuery, sectionsQuery, useAsked } from "../../api/queries.js";
import { LoadLine } from "../../ui/parts/Busy.js";
import { Button } from "../../ui/parts/Button.js";
import { Check } from "../../ui/parts/Check.js";
import { Row, RowsLoading } from "../../ui/parts/Row.js";
import { Unready } from "../../ui/states.js";
import { dollars } from "./Package.js";

type Count = NonNullable<ResectionWide["counts"]>[number];
type Example = ResectionWide["examples"][number];

const SQUARE: Record<string, string> = {
  "data-1": "bg-data-1",
  "data-2": "bg-data-2",
  "data-3": "bg-data-3",
  "data-4": "bg-data-4",
  "data-5": "bg-data-5",
  "data-6": "bg-data-6",
  "grey-4": "bg-grey-4",
  "grey-5": "bg-grey-5",
};

const n = (x: number) => x.toLocaleString("tr-TR");

/** The word a refused call came back with: the contract's own, or the one the service wrote (over_cap, busy, ...). */
export function wordOf(error: unknown): string {
  if (!(error instanceof ApiFailure)) return "no_answer";
  return error.said?.error ?? error.code;
}

/** What a refusal says, in plain Turkish: what went wrong, what to do. `price` is the new price, when it is known. */
/** Dollars always with two places, as a cap is written: "2,00 $". */
export const dollars2 = (x: number) => `${x.toFixed(2).replace(".", ",")} $`;

export function refusalWords(word: string, price?: number, cap?: number): string {
  switch (word) {
    case "over_cap":
      return `Yeni fiyat${price === undefined ? "" : ` ${dollars(price)}`}${cap === undefined ? " bu iş için konan üst sınırı aşıyor" : `; bu iş için üst sınır ${dollars2(cap)}`}. Önizleme başlamadı, para harcanmadı. Bilgi sayısı artmış olabilir; kurucularla konuşun.`;
    case "busy":
      return "Bu Beyinde başka bir önizleme sürüyor. O bitince yeniden deneyin.";
    case "no_price":
    case "no_card":
      return "Bu iş için fiyat ya da ajan kartı tanımlı değil. Önizleme başlamadı, para harcanmadı.";
    case "stale":
      return "Alanlar bu taslaktan sonra değişti. Bu taslak uygulanamaz. Yeni bir taslak yapın.";
    case "not_draft":
      return "Bu taslak daha önce çalıştı. Yeni bir taslak yapın.";
    case "not_ready":
      return "Bu önizleme uygulanamaz: hazır değil ya da zaten uygulandı. Sayfayı yenileyin.";
    case "set_changed":
      return "Önizlemeden sonra bazı bilgiler değişti, taşınamıyor. Hiçbir şey taşınmadı. Yeni bir önizleme yapın.";
    case "copy_failed":
      return "Uygulamadan önce Beynin yedeği alınamadı. Hiçbir şey taşınmadı. Yeniden deneyin.";
    case "not_applied":
      return "Bu önizleme uygulanmamış ya da zaten geri alınmış.";
    case "undo_expired":
      return "Geri alma süresi (30 gün) bitti. Bu artık geri alınamaz.";
    case "undo_stale":
      return "Alanlar uygulamadan sonra yeniden değişti. Bu artık geri alınamaz.";
    case "brain_archived":
      return "Bu Beyin arşivde. Alanları değiştirmek için önce arşivden çıkarın.";
    case "not_allowed":
      return "Bunu yalnız kurucular yapabilir.";
    default:
      return "Olmadı. Yeniden deneyin.";
  }
}

/** What a move into this section does to the fact, in words. Empty when it does nothing special or nothing comes in. */
export function warnings(c: Count): string[] {
  if (c.in === 0) return [];
  const out: string[] = [];
  if (c.us_only)
    out.push(`${c.name}: ${n(c.in)} bilgi buraya gelir ve bizde kalır. Müşteri görmez.`);
  if (c.floor >= 3)
    out.push(`${c.name}: ${n(c.in)} bilgi buraya gelir; kişisel bilgi sayılır, misafir görmez.`);
  return out;
}

/** "214 bilgi buradan çıkar, 37 bilgi buraya gelir". */
export const moveWords = (c: Pick<Count, "out" | "in">) =>
  `${n(c.out)} bilgi buradan çıkar, ${n(c.in)} bilgi buraya gelir`;

function Square({ colour }: { colour: string }) {
  return <i aria-hidden="true" className={`block size-square flex-none ${SQUARE[colour] ?? ""}`} />;
}

/** "Kaynak: Örnek sözleşme 1.pdf · 2. sayfa"; the name alone with no page; "elle yazıldı" for a fact no file holds. */
export function sourceWords(source: Example["source"]): string {
  if (source === null) return "Kaynak: elle yazıldı";
  return `Kaynak: ${source.name}${source.page === null ? "" : ` · ${source.page}. sayfa`}`;
}

function Examples({
  title,
  list,
  total,
  nameOf,
  side,
}: {
  title: string;
  list: Example[];
  total: number;
  nameOf: (code: string) => string;
  /** Out: say where the fact goes. In: say where it comes from. */
  side: "to" | "from";
}) {
  return (
    <div className="grid content-start gap-2">
      <h4 className="text-name text-grey-5">
        {title}
        <span className="num"> · {n(total)}</span>
      </h4>
      {list.length === 0 ? (
        <p className="text-grey-5">Yok.</p>
      ) : (
        <ul className="grid gap-3">
          {list.map((e) => (
            <li key={e.claim_id} className="grid gap-0.5">
              <p className="text-paper">{e.short}</p>
              {e.body !== e.short && <p className="line-clamp-2 text-grey-5">{e.body}</p>}
              <p className="text-grey-5">{sourceWords(e.source)}</p>
              <p className="text-grey-5">
                {side === "to" ? `→ ${nameOf(e.to)}` : `← ${nameOf(e.from)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
      {total > list.length && (
        <p className="text-grey-5">{`İlk ${n(list.length)} örnek gösteriliyor.`}</p>
      )}
    </div>
  );
}

const COLUMNS = "grid-cols-[minmax(0,1fr)_72px_72px_96px_96px]";

/** The counts: a row a section, before and after, out and in; a row with moves opens to its examples. */
function Counts({ counts, changed }: { counts: Count[]; changed: string[] }) {
  const nameOf = (code: string) => counts.find((c) => c.code === code)?.name ?? code;
  return (
    <section aria-label="Alanların önce ve sonra sayıları" className="grid gap-0">
      <div className={`grid ${COLUMNS} gap-4 px-3 pb-1 text-name text-grey-5`}>
        <span>Alan</span>
        <span className="text-right">Önce</span>
        <span className="text-right">Sonra</span>
        <span className="text-right">Çıkar</span>
        <span className="text-right">Gelir</span>
      </div>
      <div className="border-t border-grey-2">
        {counts.map((c) => {
          const cells = [
            <span key="name" className="flex items-center gap-3">
              <Square colour={c.color} />
              <span className="w-4 flex-none text-grey-5">{c.code}</span>
              <span className="truncate">{c.name}</span>
              {changed.includes(c.code) && <span className="text-grey-5">taslak</span>}
            </span>,
            <span key="before" className="num block text-right">
              {n(c.before)}
            </span>,
            <span key="after" className="num block text-right text-paper">
              {n(c.after)}
            </span>,
            <span key="out" className="num block text-right">
              {c.out > 0 ? `−${n(c.out)}` : "0"}
            </span>,
            <span key="in" className="num block text-right">
              {c.in > 0 ? `+${n(c.in)}` : "0"}
            </span>,
          ];
          return (
            <Row
              key={c.code}
              columns={COLUMNS}
              cells={cells}
              detail={
                c.out + c.in === 0 ? undefined : (
                  <div className="grid gap-4">
                    <p className="text-grey-6">{moveWords(c)}.</p>
                    {warnings(c).map((w) => (
                      <p key={w} className="text-paper">
                        {w}
                      </p>
                    ))}
                    <div className="grid grid-cols-2 gap-6">
                      <Examples
                        title="Buradan çıkar"
                        list={c.examples_out}
                        total={c.out}
                        nameOf={nameOf}
                        side="to"
                      />
                      <Examples
                        title="Buraya gelir"
                        list={c.examples_in}
                        total={c.in}
                        nameOf={nameOf}
                        side="from"
                      />
                    </div>
                  </div>
                )
              }
            />
          );
        })}
      </div>
    </section>
  );
}

/**
 * ": Operasyon −9 +3, Pazar −2 +5, Ağ −1": what moved, one entry a section. The sections the draft changed come first.
 */
export function movedWords(counts: ResectionWide["counts"], first: string[] = []): string {
  const moved = (counts ?? []).filter((c) => c.out + c.in > 0);
  const ordered = [
    ...moved.filter((c) => first.includes(c.code)),
    ...moved.filter((c) => !first.includes(c.code)),
  ];
  const parts = ordered.map(
    (c) => `${c.name}${c.out > 0 ? ` −${n(c.out)}` : ""}${c.in > 0 ? ` +${n(c.in)}` : ""}`,
  );
  return parts.length === 0 ? "" : `: ${parts.join(", ")}`;
}

/**
 * The set as the table shows it. The server's `after` is with the group of moves out of H and F, `after_default`
 * without it. Ticked: as sent. Unticked: each section's "Sonra" is `after_default`, and its Çıkar or Gelir is cut by the
 * difference, so the row still adds up; the total loses the group.
 */
export function viewOf(r: ResectionWide, ticked: boolean): ResectionWide {
  if (!r.counts || ticked || !r.out_of_ours) return r;
  const counts = r.counts.map((c) => {
    const diff = c.after - c.after_default;
    return {
      ...c,
      after: c.after_default,
      in: diff > 0 ? c.in - diff : c.in,
      out: diff < 0 ? c.out + diff : c.out,
    };
  });
  return { ...r, counts, moves: (r.moves ?? 0) - r.out_of_ours.count };
}

/** The headline of a ready set: what moves in the sections the draft changed, and in all. */
function Headline({ r }: { r: ResectionWide }) {
  const counts = r.counts ?? [];
  const changed = counts.filter((c) => c.code in r.definitions);
  if ((r.moves ?? 0) === 0)
    return (
      <p className="text-paper">
        Hiçbir bilgi yer değiştirmez. Uygularsanız yeni tanım yalnız bundan sonra okunan bilgilere
        işler.
      </p>
    );
  return (
    <div className="grid gap-1">
      <p className="text-paper">{`${n(r.moves ?? 0)} bilgi yer değiştirir.`}</p>
      {changed.map((c) => (
        <p key={c.code} className="text-grey-6">
          {`${c.code} ${c.name}: ${moveWords(c)}.`}
        </p>
      ))}
    </div>
  );
}

/**
 * The screen. `id` is a draft made by POST resections. It asks for the draft and, while it runs, asks again every few
 * seconds. `onClose` leaves the screen (the draft stays a draft, or a ready set, until it is applied or let go).
 */
export function Resection({
  slug,
  id,
  onClose,
}: {
  slug: string;
  id: string;
  onClose: () => void;
}) {
  const queries = useQueryClient();
  const asked = useAsked(resectionQuery(slug, id));
  const names = useQuery(sectionsQuery(slug)).data?.sections;
  const [busy, setBusy] = useState<"preview" | "apply" | "undo" | null>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const [left, setLeft] = useState(0);
  const [ours, setOurs] = useState(false);
  const [cap, setCap] = useState<number | undefined>();
  const [acted, setActed] = useState<"applied" | "undone" | null>(null);
  const r = asked.data?.resection;
  if (r === undefined)
    return (
      <div className="grid gap-3">
        {asked.code === null ? <RowsLoading n={4} /> : <Unready asked={asked} />}
      </div>
    );

  const key = resectionQuery(slug, id).queryKey;
  const take = (next: ResectionWide) => queries.setQueryData(key, { resection: next });
  const state = acted ?? r.state;
  const letters = Object.keys(r.definitions).sort();
  const nameOf = (code: string) => names?.find((s) => s.code === code)?.name;

  const preview = async () => {
    if (busy) return;
    setBusy("preview");
    setProblem(undefined);
    try {
      take((await api.previewResection(slug, id)).resection);
    } catch (e) {
      const word = wordOf(e);
      setProblem(word);
      setCap(e instanceof ApiFailure ? e.said?.cap_usd : undefined);
      // The draft keeps the new price when it is over the cap: ask for it, so the words can say it.
      await queries.invalidateQueries({ queryKey: key });
    } finally {
      setBusy(null);
    }
  };
  const act = async (which: "apply" | "undo") => {
    if (busy) return;
    setBusy(which);
    setProblem(undefined);
    try {
      if (which === "apply") {
        await api.applyResection(
          slug,
          id,
          ours && r.out_of_ours ? { include_out_of_ours: true } : undefined,
        );
        setLeft(0);
      } else {
        setLeft((await api.undoResection(slug, id)).left);
      }
      setActed(which === "apply" ? "applied" : "undone");
      // The sections' definitions, the Brain's card, the Map and Geçmiş all read what moved.
      await queries.invalidateQueries({ queryKey: ["brains", slug] });
      await queries.invalidateQueries({ queryKey: ["history"] });
    } catch (e) {
      const word = wordOf(e);
      setProblem(which === "undo" && word === "stale" ? "undo_stale" : word);
    } finally {
      setBusy(null);
    }
  };

  const stale = r.stale && (state === "draft" || state === "ready" || state === "running");
  const nameIn = (code: string) => r.counts?.find((c) => c.code === code)?.name ?? code;
  // What the screen shows of a ready set: with the group ticked, its moves are in the table.
  const shown = viewOf(r, ours);
  const warns = (shown.counts ?? []).flatMap(warnings);

  return (
    <section
      aria-label="Alan önizleme"
      data-resection={state}
      className="rise-in grid gap-4 border border-grey-3 p-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-head font-medium">Alan önizleme</h3>
        <p className="text-name text-grey-5">
          {letters.map((l) => `${l}${nameOf(l) ? ` ${nameOf(l)}` : ""}`).join(", ")} · taslak
        </p>
      </div>

      {state === "draft" && (
        <p className="text-grey-6">
          {`Önizleme, Beyindeki ${n(r.facts)} canlı bilgiyi yeni tanımla bir kez okur. Tahmini fiyat `}
          <b className="num font-medium text-paper">{dollars(r.est_usd)}</b>
          {". Önizle'ye basana kadar hiçbir şey okunmaz, hiçbir bilgi yerinden oynamaz."}
        </p>
      )}

      {state === "running" && (
        <div role="status" className="relative grid gap-1 pb-2">
          <p className="font-medium">Bilgiler yeni tanımla okunuyor.</p>
          <p className="text-grey-6">
            {`${n(r.facts)} bilgi okunur. Tahmini fiyat ${dollars(r.est_usd)}. Bu birkaç dakika sürebilir; sayfayı kapatabilirsiniz, sonuç burada bekler.`}
          </p>
          <LoadLine />
        </div>
      )}

      {state === "ready" && r.counts && (
        <>
          <Headline r={shown} />
          <Counts counts={shown.counts ?? []} changed={letters} />
          <p className="num text-grey-5">
            {`${n(r.seen ?? 0)} bilgi okundu${(r.skipped ?? 0) > 0 ? `, ${n(r.skipped ?? 0)} bilgi okunamadı ve yerinde kaldı` : ""}. Fiyat ${r.cost_usd === null ? dollars(r.est_usd) : dollars(r.cost_usd)}.`}
          </p>
          {r.out_of_ours && r.out_of_ours.count > 0 && (
            <section
              aria-label="Bizde olan bilgiler"
              className="grid gap-2 border-l border-grey-4 pl-3"
            >
              <p className="font-medium">{`${n(r.out_of_ours.count)} bilgi bizde olan alanlardan müşterinin gördüğü alanlara gidiyor`}</p>
              <p className="text-grey-6">
                Bu bilgiler şimdi yalnız bizde. Taşınırsa müşteri görür. Kapalıyken bunlar olduğu
                yerde kalır, geri kalanı taşınır.
              </p>
              <Check
                label={`Bunları da taşı (${n(r.out_of_ours.count)} bilgi, müşteri görür)`}
                on={ours}
                onChange={setOurs}
              />
              {r.out_of_ours.examples.length > 0 && (
                <ul className="grid gap-2">
                  {r.out_of_ours.examples.map((e) => (
                    <li key={e.claim_id} className="grid gap-0.5">
                      <p className="text-paper">{e.short}</p>
                      <p className="text-grey-5">
                        {`${nameIn(e.from)} → ${nameIn(e.to)}`}
                        {` · ${sourceWords(e.source)}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {r.out_of_ours.count > r.out_of_ours.examples.length && (
                <p className="text-grey-5">{`ve ${n(r.out_of_ours.count - r.out_of_ours.examples.length)} bilgi daha`}</p>
              )}
            </section>
          )}
          {warns.length > 0 && (
            <div role="note" className="grid gap-1 border-l border-grey-4 pl-3">
              <p className="font-medium">Dikkat</p>
              {warns.map((w) => (
                <p key={w} className="text-grey-6">
                  {w}
                </p>
              ))}
            </div>
          )}
          {!stale && (
            <p className="text-grey-5">
              Uygula Geçmiş'e tek satır yazar. Oradaki Geri al her bilgiyi yerine koyar.
            </p>
          )}
        </>
      )}

      {state === "failed" && (
        <p role="alert" className="text-grey-6">
          Önizleme sonuç vermedi. Hiçbir bilgi yerinden oynamadı.
          {r.cost_usd !== null && r.cost_usd > 0 ? ` Harcanan ${dollars(r.cost_usd)}.` : ""} Yeni
          bir taslak yapıp yeniden deneyin.
        </p>
      )}

      {state === "applied" && (
        <p role="status" className="text-paper">
          {`${n(shown.moves ?? 0)} bilgi yer değiştirdi${movedWords(shown.counts, letters)}. Geçmiş'te tek satır var; Geri al her bilgiyi yerine koyar. `}
          <Link to="/brains/$slug/live" params={{ slug }} className="underline">
            Geçmiş'te aç
          </Link>
        </p>
      )}
      {state === "undone" && (
        <p role="status" className="text-paper">
          {left > 0
            ? `Geri alındı. ${n(left)} bilgi yerine dönmedi, sonradan değişmişti.`
            : "Geri alındı. Her bilgi eski yerinde."}
        </p>
      )}
      {state === "dropped" && <p className="text-grey-6">Bu taslak bırakıldı.</p>}

      {stale && (
        <p role="alert" className="text-grey-6">
          {refusalWords("stale")}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-grey-6">
          {refusalWords(problem, r.est_usd, cap)}
        </p>
      )}

      <div className="flex gap-3">
        {state === "draft" && !stale && problem !== "over_cap" && (
          <Button
            kind="main"
            label="Önizle"
            loading={busy === "preview"}
            onPress={() => void preview()}
          />
        )}
        {state === "ready" && !stale && (
          <Button
            kind="main"
            label="Uygula"
            loading={busy === "apply"}
            onPress={() => void act("apply")}
          />
        )}
        {state === "applied" && (
          <Button label="Geri al" loading={busy === "undo"} onPress={() => void act("undo")} />
        )}
        <Button
          label={state === "draft" || state === "ready" ? "Vazgeç" : "Kapat"}
          onPress={onClose}
        />
      </div>
    </section>
  );
}

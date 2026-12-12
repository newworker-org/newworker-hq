// Alt gruplar, inside Alanlar (build plan 6, task S6.1; page 8 part 3). Each section unfolded shows its subgroups,
// each with how many facts and links it has (its signs, any place), and the candidates under the line. A founder or
// an engineer renames one, says "Aynı mı?" to merge two (the older one's name stays; Geri al takes it apart again,
// exactly), and presses "Alt grup yap" on a candidate. The line (2 by default) is the Brain's own setting, with one
// click back to the house's. Each act is one Geçmiş line (the access service writes it).
//
// Not drawn: removing a subgroup (its facts back to the area's general pile). No table can keep that yet; see
// services/access/src/routes/subgroups.ts.

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { type FailureCode, failureCode } from "../../api/client.js";
import { useAsked } from "../../api/queries.js";
import {
  type SectionSubgroups,
  type SubgroupCounts,
  type SubgroupItem,
  sectionSubgroupsQuery,
  subgroupCountsQuery,
  subgroupsApi,
} from "../../api/subgroups.js";
import { foldName } from "../../ui/fold.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Menu } from "../../ui/parts/Menu.js";
import { Row, RowsLoading } from "../../ui/parts/Row.js";
import { Unready } from "../../ui/states.js";

/** Rows on one page of a long list (design/README.md 7: 50 a page). */
export const PAGE = 50;
/** Past this many, the list gets its search and its pages. */
export const SEARCH_FROM = 12;

const n = (v: number) => v.toLocaleString("tr-TR");

/**
 * "38 bilgi · 2 bağ · elle": its facts and its links apart, a count of 0 left out ("1 bilgi", "1 bağ"; nothing at all:
 * "0 bilgi"), and why it is a subgroup without them.
 */
export function signWords(item: SubgroupItem): string {
  const parts = [
    ...(item.facts > 0 ? [`${n(item.facts)} bilgi`] : []),
    ...(item.links > 0 ? [`${n(item.links)} bağ`] : []),
  ];
  if (parts.length === 0) parts.push("0 bilgi");
  if (item.by_hand) parts.push("elle");
  else if (item.keyed) parts.push("kimlik no");
  return parts.join(" · ");
}

/** The line in words: "2 bilgi ya da bağ". */
export const lineWords = (value: number) => `${n(value)} bilgi ya da bağ`;

/** A section row's count: "12 alt grup", or nothing before the read. */
export function countWords(counts: SubgroupCounts | undefined, code: string): string {
  const c = counts?.sections.find((s) => s.code === code);
  return c ? `${n(c.subgroups)} alt grup` : "";
}

/** The legal forms of two names when both have one and they differ ("A.Ş." and "Ltd."), else null. */
export function formClash(a: SubgroupItem, b: SubgroupItem): [string, string] | null {
  return a.form !== null && b.form !== null && a.form !== b.form ? [a.form, b.form] : null;
}

/** Which of two stays in a merge: the older one, as a card's "Aynı" does (the service decides; this says it first). */
export function keeps(a: SubgroupItem, b: SubgroupItem): SubgroupItem {
  return a.at < b.at || (a.at === b.at && a.id < b.id) ? a : b;
}

/** The page of the list a search and a page number leave. */
export function pageOf(items: readonly SubgroupItem[], query: string, page: number) {
  const q = foldName(query);
  const found = q === "" ? items : items.filter((i) => foldName(i.name).includes(q));
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const at = Math.min(Math.max(1, page), pages);
  return {
    rows: found.slice((at - 1) * PAGE, at * PAGE),
    from: found.length === 0 ? 0 : (at - 1) * PAGE + 1,
    to: Math.min(at * PAGE, found.length),
    total: found.length,
    page: at,
    pages,
  };
}

/** What a refused act says: what went wrong and what to do. */
export function actRefusal(code: FailureCode, said?: string): string {
  if (code === "brain_archived") return "Bu Beyin arşivde. Değiştirmek için önce arşivden çıkarın.";
  if (code === "not_allowed") return "Alt grupları yalnız kurucular ve mühendisler değiştirebilir.";
  if (code === "no_change" || said === "no_change") return "Bu zaten böyle; değişecek bir şey yok.";
  if (code === "refused_pair" || said === "refused_pair")
    return "Bu ikisi daha önce farklı sayıldı. Birleştirilmez.";
  if (code === "other_section") return "İkisi ayrı alanlarda. Yalnız aynı alandakiler birleşir.";
  if (code === "other_kind") return "İkisi ayrı türden. Yalnız aynı türden olanlar birleşir.";
  if (code === "no_subgroup") return "İkisi de çizginin altında. En az biri alt grup olmalı.";
  if (code === "not_undoable" || said === "not_undoable")
    return "Bu birleştirme artık geri alınamaz: biri sonra başka bir şeyle birleşti.";
  if (code === "not_found" || said === "not_found")
    return "Bu alt grup artık yok. Sayfayı yenileyin.";
  if (code === "bad_request") return "Bu ad kaydedilemez. 200 harfte tutun.";
  return "Kaydedilemedi. Yeniden deneyin.";
}
const said = (e: unknown) =>
  e && typeof e === "object" && "said" in e
    ? (e as { said?: { error: string } }).said?.error
    : undefined;

/** After an act: the counts, every section's list and the Map read again. */
function useRefresh(slug: string) {
  const queries = useQueryClient();
  return () =>
    queries.invalidateQueries({
      queryKey: ["brains", slug],
      predicate: (q) => q.queryKey[2] === "subgroups" || q.queryKey[2] === "map",
    });
}

/** The line, at the head of Alanlar: a menu for an editor, and "Geri al" to the house's when the Brain has its own. */
export function SubgroupLine({ slug, mayEdit }: { slug: string; mayEdit: boolean }) {
  const asked = useAsked(subgroupCountsQuery(slug));
  const queries = useQueryClient();
  const refresh = useRefresh(slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const counts = asked.data;
  if (!counts) return null;
  const { value, house, own } = counts.line;
  const run = async (call: () => Promise<SubgroupCounts>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      queries.setQueryData(subgroupCountsQuery(slug).queryKey, await call());
      await refresh();
    } catch (e) {
      setError(actRefusal(failureCode(e), said(e)));
    } finally {
      setBusy(false);
    }
  };
  const choices = [...new Set([...Array.from({ length: 10 }, (_, i) => i + 1), value])].sort(
    (a, b) => a - b,
  );
  return (
    <div data-subgroup-line="" className="grid gap-1">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-grey-5">Alt grup olmak için en az</span>
        {mayEdit ? (
          <Menu
            label={lineWords(value)}
            items={choices.map((c) => ({
              label: c === house ? `${lineWords(c)} · olağan` : lineWords(c),
              current: c === value,
              onPick: () => c !== value && void run(() => subgroupsApi.setLine(slug, c)),
            }))}
          />
        ) : (
          <span className="text-paper">{lineWords(value)}</span>
        )}
        {own && <span className="text-grey-5">Değişti</span>}
        {own && mayEdit && (
          <Button
            size="S"
            label={`Geri al: ${n(house)}`}
            loading={busy}
            onPress={() => void run(() => subgroupsApi.resetLine(slug))}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
    </div>
  );
}

/** One subgroup unfolded: its name to change, and "Aynı mı?" with the others of its section. */
function SubgroupActs({
  slug,
  item,
  others,
  onMerged,
}: {
  slug: string;
  item: SubgroupItem;
  others: readonly SubgroupItem[];
  onMerged: (done: { matchId: string; words: string }) => void;
}) {
  const refresh = useRefresh(slug);
  const [name, setName] = useState(item.name);
  const [pair, setPair] = useState<SubgroupItem | null>(null);
  const [busy, setBusy] = useState<"name" | "merge" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  const dirty = name.trim() !== "" && name.trim() !== item.name;

  const rename = async () => {
    if (busy || !dirty) return;
    setBusy("name");
    setError(undefined);
    try {
      await subgroupsApi.rename(slug, item.id, name.trim());
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      await refresh();
    } catch (e) {
      setError(actRefusal(failureCode(e), said(e)));
    } finally {
      setBusy(null);
    }
  };
  const merge = async (other: SubgroupItem) => {
    if (busy) return;
    setBusy("merge");
    setError(undefined);
    try {
      const done = await subgroupsApi.merge(slug, item.id, other.id);
      const kept = done.kept === item.id ? item : other;
      const went = kept === item ? other : item;
      onMerged({ matchId: done.match_id, words: `${went.name}, ${kept.name} içine girdi.` });
      setPair(null);
      await refresh();
    } catch (e) {
      setError(actRefusal(failureCode(e), said(e)));
    } finally {
      setBusy(null);
    }
  };

  const clash = pair ? formClash(item, pair) : null;
  return (
    <div className="grid gap-3 pt-1">
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-3">
        <Field
          label="Ad"
          value={name}
          onChange={setName}
          onSend={() => void rename()}
          saved={saved && !dirty}
        />
        <Button
          kind={dirty ? "main" : "quiet"}
          label="Kaydet"
          loading={busy === "name"}
          onPress={() => void rename()}
        />
        {others.length > 0 && (
          <Menu
            label="Aynı mı?"
            items={others.map((o) => ({
              label: `${o.name} · ${signWords(o)}`,
              current: pair?.id === o.id,
              onPick: () => setPair(o),
            }))}
          />
        )}
      </div>
      {pair && (
        <div data-same="" className="grid gap-2 border border-grey-2 p-3">
          <p className="text-paper">
            {item.name} ile {pair.name} aynı mı?
          </p>
          <p className="max-w-[62ch] text-grey-6">
            Aynı derseniz tek alt grup olur ve “{keeps(item, pair).name}” adı kalır. Bilgiler
            yerinde durur; Geri al ikisini yine ayırır.
          </p>
          {clash && (
            <p className="max-w-[62ch] text-grey-6">
              Biri {clash[0]}, öteki {clash[1]}: iki ayrı şirket olabilir. Bunu sistem hiç
              birleştirmez; yalnız siz karar verebilirsiniz.
            </p>
          )}
          <div className="flex gap-3">
            <Button
              kind="main"
              label="Aynı"
              loading={busy === "merge"}
              onPress={() => void merge(pair)}
            />
            <Button label="Vazgeç" onPress={() => setPair(null)} />
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
    </div>
  );
}

/** The candidates under the line, each with "Alt grup yap" for an editor. */
function Candidates({
  slug,
  read,
  mayEdit,
  onMade,
}: {
  slug: string;
  read: SectionSubgroups;
  mayEdit: boolean;
  onMade: (name: string) => void;
}) {
  const refresh = useRefresh(slug);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const make = async (id: string, name: string) => {
    if (busy) return;
    setBusy(id);
    setError(undefined);
    try {
      await subgroupsApi.make(slug, id);
      onMade(name);
      await refresh();
    } catch (e) {
      setError(actRefusal(failureCode(e), said(e)));
    } finally {
      setBusy(null);
    }
  };
  const { total, items } = read.candidates;
  return (
    <div className="grid gap-2">
      {total > items.length && (
        <p className="text-grey-5">En çok bilgisi olan {n(items.length)} aday gösteriliyor.</p>
      )}
      <ul className="border-t border-grey-2">
        {items.map((c) => (
          <li
            key={c.id}
            data-candidate=""
            className="flex h-8 items-center gap-4 border-b border-grey-2 px-3"
          >
            <span className="min-w-0 flex-1 truncate text-grey-6">{c.name}</span>
            <span className="num text-grey-5">{signWords(c)}</span>
            {mayEdit && (
              <Button
                size="S"
                label="Alt grup yap"
                loading={busy === c.id}
                onPress={() => void make(c.id, c.name)}
              />
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
    </div>
  );
}

/** The subgroups of one section, and its candidates under the line. */
export function Subgroups({
  slug,
  code,
  mayEdit,
}: {
  slug: string;
  code: string;
  mayEdit: boolean;
}) {
  const asked = useAsked(sectionSubgroupsQuery(slug, code));
  const refresh = useRefresh(slug);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [merged, setMerged] = useState<{ matchId: string; words: string } | null>(null);
  // "Alt grup yap" has no Geri al: its mark is a thing made by a person, and a thing is never deleted.
  const [made, setMade] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ busy: boolean; done: boolean; error?: string }>({
    busy: false,
    done: false,
  });
  const read = asked.data;

  const takeBack = async () => {
    if (!merged || undo.busy) return;
    setUndo({ busy: true, done: false });
    try {
      await subgroupsApi.undoMerge(slug, merged.matchId);
      setUndo({ busy: false, done: true });
      setMerged(null);
      await refresh();
    } catch (e) {
      setUndo({ busy: false, done: false, error: actRefusal(failureCode(e), said(e)) });
    }
  };

  const head = read
    ? `${n(read.subgroups.length)} alt grup · ${n(read.candidates.total)} aday`
    : undefined;
  const shown = read ? pageOf(read.subgroups, query, page) : null;
  return (
    <section aria-label="Alt gruplar" data-subgroups={code} className="grid gap-3 pt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">Alt gruplar</h3>
        {head && <p className="text-name text-grey-5">{head}</p>}
      </div>
      {!read || !shown ? (
        asked.code === null ? (
          <RowsLoading n={3} />
        ) : (
          <Unready asked={asked} />
        )
      ) : (
        <>
          {merged && (
            <div role="status" className="flex flex-wrap items-center gap-3">
              <span className="text-grey-6">Birleştirildi: {merged.words}</span>
              <Button
                size="S"
                label="Geri al"
                loading={undo.busy}
                onPress={() => void takeBack()}
              />
            </div>
          )}
          {made && !merged && (
            <p role="status" className="text-grey-6">
              Alt grup yapıldı: {made}. Bu geri alınamaz; gerekirse başka bir alt grupla
              birleştirin.
            </p>
          )}
          {undo.done && !merged && (
            <p role="status" className="text-grey-5">
              Geri alındı. İkisi yine ayrı.
            </p>
          )}
          {undo.error && (
            <p role="alert" className="text-grey-6">
              {undo.error}
            </p>
          )}
          {read.subgroups.length === 0 ? (
            <p className="text-grey-5">
              Bu alanda henüz alt grup yok. Bir konu en az {lineWords(read.line)} ile alt grup olur.
            </p>
          ) : (
            <>
              {read.subgroups.length > SEARCH_FROM && (
                <div data-part="listhead" className="flex h-12 items-center gap-3">
                  <Field
                    label="Alt gruplarda ara"
                    hideLabel
                    icon="search"
                    example="Ara"
                    value={query}
                    onChange={(v) => {
                      setQuery(v);
                      setPage(1);
                    }}
                    className="w-[240px]"
                  />
                  <span className="num ml-auto text-grey-5">
                    {n(shown.from)} - {n(shown.to)} / {n(shown.total)}
                  </span>
                  <Button
                    kind="icon"
                    size="S"
                    icon="back"
                    label="Önceki sayfa"
                    onPress={() => setPage(shown.page - 1)}
                  />
                  <Button
                    kind="icon"
                    size="S"
                    icon="go"
                    label="Sonraki sayfa"
                    onPress={() => setPage(shown.page + 1)}
                  />
                </div>
              )}
              <div className="border-t border-grey-2">
                {shown.rows.length === 0 && (
                  <p className="flex h-8 items-center px-3 text-grey-5">Bulunamadı</p>
                )}
                {shown.rows.map((s) => (
                  <Row
                    key={s.id}
                    cells={[
                      <span key="name" className="flex items-center gap-3">
                        <span className="truncate">{s.name}</span>
                      </span>,
                      <span key="signs" className="whitespace-nowrap">
                        {signWords(s)}
                      </span>,
                    ]}
                    detail={
                      mayEdit ? (
                        <SubgroupActs
                          slug={slug}
                          item={s}
                          others={read.subgroups.filter((o) => o.id !== s.id)}
                          onMerged={(done) => {
                            setUndo({ busy: false, done: false });
                            setMade(null);
                            setMerged(done);
                          }}
                        />
                      ) : (
                        <p className="text-grey-5">
                          Alt grupları kurucular ve mühendisler değiştirir.
                        </p>
                      )
                    }
                  />
                ))}
              </div>
            </>
          )}
          {read.candidates.total > 0 && (
            <div className="border-t border-grey-2">
              <Row
                cells={[
                  <span key="what">{n(read.candidates.total)} aday</span>,
                  <span key="why" className="text-grey-5">
                    çizginin altında
                  </span>,
                ]}
                detail={
                  <Candidates
                    slug={slug}
                    read={read}
                    mayEdit={mayEdit}
                    onMade={(name) => {
                      setMerged(null);
                      setUndo({ busy: false, done: false });
                      setMade(name);
                    }}
                  />
                }
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

// The preflight: what a pick holds, before anything is sent. One sentence with the counts, the top folders
// each with "Çıkar", the files behind "Tümü (N)" 50 a page, one optional field, and the one main action.
// Nothing is sent and no drop is made until the person presses "Yüklemeyi başlat".

import { useState } from "react";
import { meQuery, monthQuery, useAsked } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { estimate, folders, heldBack, num, type PlanFile, sentence, tally } from "./preflight.js";
import type { PlanState } from "./queue.js";
import { RATES, type Rates } from "./rates.js";

const PAGE = 50;
const ALL_SEEN = "Bu dosyaların hepsi zaten Beyinde. Gönderilecek bir şey yok.";
/** The next step after "already there" (G0, 12 Dec): the file as the Brain holds it. */
const ONE_SEEN =
  "Bu dosya zaten Beyinde. Gönderilecek bir şey yok; Beyindeki halini açabilirsiniz.";
const MANY_SEEN =
  "Bu dosyaların hepsi zaten Beyinde. Gönderilecek bir şey yok; her birini aşağıdan açabilirsiniz.";
const reasonWord: Record<PlanFile["verdict"], string> = {
  read: "okunacak",
  seen: "zaten Beyinde",
  unsupported: "desteklenmeyen olabilir",
  never: "yasak klasörde, gönderilmez",
  too_large: "çok büyük, gönderilmez",
  not_opened: "açılamayan, gönderilmez",
};

function Estimates({ pages, rates }: { pages: number; rates: Rates }) {
  const needs = rates.usd_per_page.value !== null;
  const me = useAsked({ ...meQuery, enabled: needs });
  const month = useAsked({ ...monthQuery, enabled: needs });
  const money = me.data?.person.role === "founder" || me.data?.person.role === "engineer";
  const lines = estimate(pages, rates, month.data?.cap_usd ?? null, money);
  const shown = [lines.time, lines.share, lines.money].filter((x): x is string => x !== null);
  if (shown.length === 0) return null;
  return (
    <div className="grid gap-0.5 leading-normal text-grey-6">
      {shown.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function FileList({
  files,
  onTakeOut,
  onOpen,
}: {
  files: readonly PlanFile[];
  onTakeOut: (keys: string[], out: boolean) => void;
  onOpen?: (record: string) => void;
}) {
  // 50 lines at a time: a list on screen never draws more than 50, however many files the pick holds.
  const [from, setFrom] = useState(0);
  const start = Math.min(from, Math.max(0, Math.floor((files.length - 1) / PAGE) * PAGE));
  const end = Math.min(files.length, start + PAGE);
  return (
    <div className="min-w-0">
      <ul aria-label="Dosya listesi" className="min-w-0 border-t border-grey-2">
        {files.slice(start, end).map((f) => (
          <li
            key={f.key}
            className="flex min-w-0 items-baseline gap-2 border-b border-grey-2 py-1.5 first:border-t-0"
          >
            <span
              className={`min-w-0 flex-1 truncate ${f.out ? "text-grey-5 line-through" : ""}`}
              title={f.path ? `${f.path}/${f.name}` : f.name}
            >
              {f.name}
            </span>
            <span className="num flex-none text-grey-5">
              {f.out ? "çıkarıldı" : reasonWord[f.verdict]}
            </span>
            {f.verdict === "seen" && f.record !== undefined && onOpen ? (
              <button
                type="button"
                className="flex-none cursor-pointer text-paper hover:text-grey-6"
                aria-label={`Beyinde aç: ${f.name}`}
                onClick={() => onOpen(f.record as string)}
              >
                Beyinde aç
              </button>
            ) : (
              <button
                type="button"
                className="flex-none cursor-pointer text-paper hover:text-grey-6"
                aria-label={`${f.out ? "Geri koy" : "Çıkar"}: ${f.name}`}
                onClick={() => onTakeOut([f.key], !f.out)}
              >
                {f.out ? "Geri koy" : "Çıkar"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {files.length > PAGE && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${button()} disabled:cursor-default disabled:text-grey-5`}
            disabled={start === 0}
            onClick={() => setFrom(Math.max(0, start - PAGE))}
          >
            Önceki {PAGE}
          </button>
          <span className="num text-grey-5">
            {num(start + 1)}–{num(end)} / {num(files.length)}
          </span>
          <button
            type="button"
            className={`${button()} disabled:cursor-default disabled:text-grey-5`}
            disabled={end >= files.length}
            onClick={() => setFrom(start + PAGE)}
          >
            Sonraki {PAGE}
          </button>
        </div>
      )}
    </div>
  );
}

export function Preflight({
  plan,
  onStart,
  onCancel,
  onTakeOut,
  onTakeOutFolder,
  rates = RATES,
  bare = false,
  hint: given,
  onHint,
  onOpen,
}: {
  plan: PlanState;
  onStart: (hint: string) => void;
  onCancel: () => void;
  onTakeOut: (keys: string[], out: boolean) => void;
  onTakeOutFolder: (folder: string, out: boolean) => void;
  rates?: Rates;
  /** In the flow window: its foot holds Geri and Başlat, so only the field is drawn here. */
  bare?: boolean;
  /** The field's text, when the caller keeps it (the flow window starts with it). */
  hint?: string;
  onHint?: (hint: string) => void;
  /** Opens a file the Brain already has, as the Brain holds it. */
  onOpen?: (record: string) => void;
}) {
  const [own, setOwn] = useState("");
  const hint = given ?? own;
  const setHint = onHint ?? setOwn;
  const [all, setAll] = useState(false);
  // `rev` says the shared list changed: the counts are worked out again when it does.
  const t = tally(plan.files, rates);
  const top = folders(plan.files);
  const ready = plan.step === "ready";
  // Every file the Brain has already: nothing to send, so the only thing to press is Kapat.
  const nothingNew = ready && t.total > 0 && t.seen === t.total;
  const openable = onOpen !== undefined && plan.files.some((f) => f.verdict === "seen" && f.record);
  const allSeen = !openable ? ALL_SEEN : t.seen === 1 ? ONE_SEEN : MANY_SEEN;
  // Every file is already there: the list opens by itself, so each one's "Beyinde aç" is in view.
  const listed = all || (nothingNew && openable);
  const pad = bare ? "" : "px-3";
  return (
    <div
      data-preflight=""
      className={`flex min-h-0 min-w-0 flex-1 flex-col text-name ${bare ? "w-full" : "border-t border-grey-2"}`}
    >
      <div data-part="head" className={`grid min-w-0 flex-none gap-3 pt-3 ${pad}`}>
        {ready ? (
          <p role="status" className="leading-normal">
            {nothingNew ? allSeen : sentence(t)}
          </p>
        ) : (
          <p role="status" className="leading-normal text-grey-6">
            Hazırlanıyor: {num(plan.done)} / {num(plan.of)} dosya
          </p>
        )}
      </div>
      <div
        data-part="list"
        className={`grid min-h-0 min-w-0 flex-1 content-start gap-3 overflow-y-auto py-3 ${pad}`}
      >
        {ready && heldBack(t) !== null && <p className="leading-normal">{heldBack(t)}</p>}
        {ready && <Estimates pages={t.pages} rates={rates} />}
        {t.out > 0 && <p className="text-grey-5">{num(t.out)} dosya çıkarıldı.</p>}
        {plan.hidden > 0 && <p className="text-grey-5">{num(plan.hidden)} gizli dosya atlandı.</p>}
        {top.length > 0 && (
          <ul aria-label="Klasörler" className="min-w-0 border-t border-grey-2">
            {top.slice(0, 5).map((f) => (
              <li
                key={f.name}
                className="flex min-w-0 items-baseline gap-2 border-b border-grey-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate" title={f.name}>
                  {f.name === "" ? "Klasörsüz dosyalar" : f.name}
                </span>
                <span className="num flex-none text-grey-5">{num(f.count)}</span>
                <button
                  type="button"
                  className="flex-none cursor-pointer text-paper hover:text-grey-6"
                  aria-label={`${f.out === f.count ? "Geri koy" : "Çıkar"}: ${f.name === "" ? "Klasörsüz dosyalar" : f.name}`}
                  onClick={() => onTakeOutFolder(f.name, f.out !== f.count)}
                >
                  {f.out === f.count ? "Geri koy" : "Çıkar"}
                </button>
              </li>
            ))}
            {top.length > 5 && (
              <li className="py-1.5 text-grey-5">…ve {num(top.length - 5)} klasör daha</li>
            )}
          </ul>
        )}
        <div className="min-w-0">
          <button
            type="button"
            aria-expanded={listed}
            className="cursor-pointer text-paper hover:text-grey-6"
            onClick={() => setAll(!listed)}
          >
            Tümü ({num(plan.files.length)})
          </button>
        </div>
        {listed && <FileList files={plan.files} onTakeOut={onTakeOut} onOpen={onOpen} />}
      </div>
      {!(bare && nothingNew) && (
        <div
          data-part="foot"
          className={`grid min-w-0 flex-none gap-3 border-t border-grey-2 py-3 ${pad}`}
        >
          {!nothingNew && (
            <label className="grid gap-1">
              <span className="text-grey-6">Bu yükleme ne?</span>
              <input
                type="text"
                placeholder="İsteğe bağlı, ör. 2025 sözleşmeleri"
                value={hint}
                maxLength={200}
                onChange={(e) => setHint(e.target.value)}
                className="h-7 border border-grey-3 bg-night px-2 text-paper"
              />
            </label>
          )}
          {!bare && (
            <div className="flex gap-2">
              {nothingNew ? (
                <button type="button" className={button(true)} onClick={onCancel}>
                  Kapat
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={`${button(true)} disabled:cursor-default disabled:border-grey-3 disabled:bg-grey-2 disabled:text-grey-5`}
                    disabled={!ready || t.total === 0}
                    onClick={() => onStart(hint)}
                  >
                    Yüklemeyi başlat
                  </button>
                  <button type="button" className={button()} onClick={onCancel}>
                    Vazgeç
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

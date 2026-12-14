// Tehlike bölgesi, the last block of Ayarlar (designs/3-brain-settings.md, "The danger zone"; build plan 6, task
// S1.3), first level only: Duraklat and Arşivle on the Brain's life (api.md, "Archive a Brain (C12)"; 0037).
// Closed until opened, far from the daily blocks. Founders and engineers may pause and resume; only a founder
// archives and takes a Brain out of the archive. Our own Brain is never archived. A guest sees no zone.
//
// The moves the database allows: active and paused both ways, active or paused to archived, archived to active.
// A Brain to be deleted shows its state and no move.
//
// Kopyala (plan 3, task U2.1): founders only. The Brain's copies still kept (when, why, size, who) and "Şimdi yedek
// al". A copy that fails says so in one line and keeps nothing.
//
// Yok et (plan 6, task S4.1): founders only, closed until opened. Each act that is built shows what it would remove,
// in numbers, and its button. The button opens a window that says plainly what will go, what stays and what runs
// after, and a box for the Brain's name: the act runs once the name is typed (esad, 14 Dec 2026: no second founder,
// on every Brain, our own included; Kalıcı sil is never offered on our own Brain). A copy is made before anything
// runs. A request that waited for a second founder before that day keeps its card: another founder may still
// confirm it, and anyone may cancel it. An act the server does not list is not drawn.

import type {
  BrainCard,
  BrainLife,
  CopyLine,
  CopyWhy,
  DangerAction,
  DangerNumbers,
  DangerRequestView,
  PersonRole,
} from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { api, failureCode } from "../../api/client.js";
import { brainQuery, brainsQuery, copiesQuery, dangerQuery, meQuery } from "../../api/queries.js";
import { Button } from "../../ui/parts/Button.js";
import { Dialog } from "../../ui/parts/Dialog.js";
import { Field } from "../../ui/parts/Field.js";
import { day } from "../Job.js";
import { dayText, sizeWords } from "./Package.js";

export type Move = "pause" | "resume" | "archive" | "unarchive";

export const LIFE_WORD: Record<BrainLife, string> = {
  active: "Beyin çalışıyor.",
  paused:
    "Beyin duraklatıldı. Okunur ve sorulur; ekipler, araştırma ve yeni dosyaların okunması bekler.",
  archived: "Beyin arşivde. Yalnız okunur; bağlantılar kapalı, iş durdu.",
  to_be_deleted: "Beyin silinmeyi bekliyor.",
};

const MOVE_WORD: Record<Move, string> = {
  pause: "Duraklat",
  resume: "Sürdür",
  archive: "Arşivle",
  unarchive: "Arşivden çıkar",
};

/** The moves a person in this role may make on this Brain now, in screen order. */
export function movesFor(
  brain: Pick<BrainCard, "kind" | "life">,
  role: PersonRole | undefined,
): Move[] {
  const founder = role === "founder";
  if (!founder && role !== "engineer") return [];
  const own = brain.kind === "own";
  switch (brain.life) {
    case "active":
      return ["pause", ...(founder && !own ? (["archive"] as const) : [])];
    case "paused":
      return ["resume", ...(founder && !own ? (["archive"] as const) : [])];
    case "archived":
      return founder ? ["unarchive"] : [];
    default:
      return [];
  }
}

/**
 * "Silinecek: 25.12.2026 · isteyen Örnek Kurucu" (contract list 7, line 16), for a Brain marked for deletion, when the
 * read gives it. Nothing otherwise: no date is guessed.
 */
export function deleteLine(
  brain: Pick<BrainCard, "life" | "delete_after" | "delete_asked">,
  now: Date = new Date(),
): string | null {
  if (brain.life !== "to_be_deleted" || !brain.delete_after) return null;
  const parts = [`Silinecek: ${dayText(brain.delete_after)}`, leftText(brain.delete_after, now)];
  if (brain.delete_asked) parts.push(`isteyen ${brain.delete_asked.by.name}`);
  return parts.join(" · ");
}

/** "14 gün kaldı" until the delete day, counted in whole local days; "bekleme bitti" on and after it. */
export function leftText(deleteAfter: string, now: Date): string {
  const end = Date.parse(`${deleteAfter.slice(0, 10)}T00:00:00Z`);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const left = Math.round((end - today) / 86_400_000);
  return left > 0 ? `${left} gün kaldı` : "bekleme bitti";
}

/** Why a copy was made, in the screen's words. */
export const WHY_WORD: Record<CopyWhy, string> = {
  hand: "Elle",
  flush: "Boşalt öncesi",
  rebuild: "Yeniden kur öncesi",
  restore: "Geri yükle öncesi",
  erase: "Kalıcı sil öncesi",
  sunday: "Pazar yedeği",
  resort: "Yeniden sıralama öncesi",
  batch: "Toplu iş öncesi",
};

/** One copy on one line, always with its day: "11.12.2026 14:05 · Elle · 3,2 MB". */
export const copyText = (c: Pick<CopyLine, "made_at" | "why" | "bytes">) => {
  const at = new Date(c.made_at);
  const hm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  return `${day(c.made_at)} ${hm} · ${WHY_WORD[c.why]} · ${sizeWords(c.bytes)}`;
};

/** The line a copy that failed leaves on the screen, with a way on. A danger act whose copy fails says more (S4.1). */
export const COPY_FAILED = "Yedek alınamadı. Birazdan yeniden deneyin.";

/** How long a new copy's row shows the done mark (design/README.md: "Kaydedildi", grey-5, 2 s, in place). */
const DONE_MS = 2000;

/** Kopyala: the copies still kept, and "Şimdi yedek al". Founders only. */
export function CopyLevel({ slug }: { slug: string }) {
  const queries = useQueryClient();
  const copies = useQuery(copiesQuery(slug));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), DONE_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  const make = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const { copy } = await api.makeCopy(slug);
      setFresh(copy.id);
      queries.setQueryData(copiesQuery(slug).queryKey, (now) =>
        now ? { ...now, copies: [copy, ...now.copies.filter((c) => c.id !== copy.id)] } : now,
      );
      void queries.invalidateQueries({ queryKey: ["brains", slug, "history"] });
    } catch {
      setError(COPY_FAILED);
    } finally {
      setBusy(false);
    }
  };
  const list = copies.data?.copies ?? [];
  return (
    <section aria-label="Kopyala" className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="text-grey-7">Kopyala</h3>
          <p className="text-grey-5">Her yedek 35 gün saklanır ve bu sürede silinemez.</p>
        </div>
        <Button
          label={busy ? "Yedek alınıyor…" : "Şimdi yedek al"}
          loading={busy}
          onPress={() => void make()}
        />
      </div>
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
      {copies.isPending ? (
        <p className="text-grey-5">Yedekler okunuyor.</p>
      ) : copies.isError ? (
        <p className="text-grey-5">Yedekler okunamadı.</p>
      ) : list.length === 0 ? (
        <p className="text-grey-5">Henüz yedek yok.</p>
      ) : (
        <ul aria-label="Yedekler" className="grid">
          {list.map((c) => (
            <li
              key={c.id}
              data-copy=""
              className="rise-in flex items-baseline justify-between gap-3 border-b border-grey-2 py-2"
            >
              <span className="num text-grey-7">{copyText(c)}</span>
              <span className="text-grey-5">
                {fresh === c.id ? "Kaydedildi" : (c.made_by?.name ?? "Gece işi")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The mark a danger card on Bugün opens Ayarlar with: the danger block, its Yok et level open. */
export const DANGER_HASH = "tehlike";
/** How long the danger block is kept in view while the page above it is still being read. */
const SETTLE_MS = 2000;

/** The acts, in the screen's words. */
export const ACT_WORD: Record<DangerAction, string> = {
  flush: "Boşalt",
  rebuild: "Yeniden kur",
  restore: "Geri yükle",
  erase: "Kalıcı sil",
};

/** What each act does, in one line. */
export const ACT_LINE: Record<DangerAction, string> = {
  flush:
    "Dosyaları ve bilgileri siler. Ad, bölümler, şirket kartı, ayarlar, paket ve kişiler kalır. Yedek, dosyaların kendisini saklamaz.",
  rebuild: "Dosyalar kalır. Bilgiler silinir ve her dosya yeniden okunur.",
  restore: "Beyni bir yedekten geri yükler.",
  erase: "Beyni ve içindeki her şeyi kalıcı olarak siler.",
};

/** The window's lines: what will happen, in plain words, at most three. */
export function actLines(act: {
  action: DangerAction;
  numbers: DangerNumbers;
  price_usd: number | null;
  wait_days: number | null;
}): string[] {
  const n = act.numbers;
  switch (act.action) {
    case "flush":
      return [
        `Silinecek: ${numbersText(n)}.`,
        "Kalacak: ad, bölümler, şirket kartı, ayarlar, paket ve kişiler.",
        "Önce yedek alınır ve 35 gün saklanır; yedek dosyaların kendisini saklamaz. Sonra hemen çalışır.",
      ];
    case "rebuild":
      return [
        `Silinecek: ${count(n.facts)} bilgi ve ${count(n.links)} bağ. Dosyalar ve konular kalır.`,
        act.price_usd === null
          ? "Sonra okunmuş her kaynak yeniden okunur."
          : `Sonra okunmuş her kaynak yeniden okunur; en çok ${money(act.price_usd)} $ tutar ve ayın para sınırından düşer.`,
        "Önce yedek alınır ve 35 gün saklanır. Sonra hemen çalışır.",
      ];
    case "erase":
      return [
        act.wait_days === null
          ? "Beyin silinmeyi bekler, sonra içindeki her şeyle kalıcı olarak silinir."
          : `Beyin ${act.wait_days} gün bekler, sonra içindeki her şeyle kalıcı olarak silinir: ${numbersText(n)}.`,
        "Bekleme bitene kadar her kurucu durdurabilir.",
        "Önce yedek alınır.",
      ];
    default:
      return [ACT_LINE[act.action]];
  }
}

const money = (usd: number) =>
  usd.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What an act would touch, in numbers only: "12 kaynak · 9 dosya · 340 bilgi · 41 konu · 18 bağ · 3,2 MB". */
const count = (n: number) => n.toLocaleString("tr-TR");
export const numbersText = (n: DangerNumbers) =>
  `${count(n.records)} kaynak · ${count(n.kept_files)} dosya · ${count(n.facts)} bilgi · ${count(n.things)} konu · ${count(n.links)} bağ · ${sizeWords(n.bytes)}`;

/** The Brain's name as it was typed is its name: the same letters in Turkish case rules, spaces at the ends aside. */
export function sameName(typed: string, name: string): boolean {
  const fold = (s: string) => s.normalize("NFC").trim().toLocaleLowerCase("tr-TR");
  return fold(typed) !== "" && fold(typed) === fold(name);
}

/** The line a refused ask or decision leaves, by the server's code. */
export function dangerRefusal(code: string | undefined): string {
  switch (code) {
    case "copy_failed":
      return "Yedek alınamadı; işlem başlamadı.";
    case "wrong_name":
      return "Yazılan ad Beynin adı değil.";
    case "in_queue":
      return "Bu Beyin için onay bekleyen bir istek var.";
    case "own_request":
      return "Kendi isteğinizi onaylayamazsınız; başka bir kurucu onaylar.";
    case "already_decided":
      return "Bu istek zaten sonuçlandı.";
    case "not_allowed":
      return "Bu Beyinde bu işlem şu an yapılamaz.";
    default:
      return "Yapılamadı. Yeniden deneyin.";
  }
}

/** One act: what it does, its numbers and its button, which opens the window with the name box. */
function ActBlock({
  slug,
  name,
  act,
  onDone,
}: {
  slug: string;
  name: string;
  act: {
    action: DangerAction;
    numbers: DangerNumbers;
    price_usd: number | null;
    wait_days: number | null;
    closed: "own" | "life" | null;
  };
  onDone: (request: DangerRequestView, brain: BrainCard) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const word = ACT_WORD[act.action];
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const reply = await api.askDanger(slug, act.action, name);
      setAsking(false);
      onDone(reply.request, reply.brain);
    } catch (e) {
      setError(dangerRefusal(failureCode(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-act={act.action} className="grid gap-2 border-t border-grey-2 pt-3">
      <h4 className="text-grey-7">{word}</h4>
      <p className="text-grey-6">{ACT_LINE[act.action]}</p>
      <p data-numbers="" className="num text-grey-5">
        {numbersText(act.numbers)}
      </p>
      {act.price_usd !== null && (
        <p data-price="" className="num text-grey-6">
          Okunmuş kaynakları yeniden okumak en çok {money(act.price_usd)} $ tutar. Bu tutar ayın
          para sınırından düşer.
        </p>
      )}
      {act.wait_days !== null && (
        <p data-wait="" className="text-grey-6">
          Beyin silinmeden önce {act.wait_days} gün bekler. Bu sürede her kurucu durdurabilir.
        </p>
      )}
      {act.closed === "own" ? (
        <p className="text-grey-5">Kendi Beynimiz kalıcı olarak silinmez.</p>
      ) : act.closed === "life" ? (
        <p className="text-grey-5">
          {act.action === "erase"
            ? "Kalıcı sil yalnız arşivdeki bir Beyinde açılır. Önce Beyni arşivleyin."
            : act.action === "flush" || act.action === "rebuild"
              ? `${word} yalnız çalışan veya duraklatılmış bir Beyinde açılır. Önce arşivden çıkarın.`
              : "Beyin şu an bu işleme uygun değil."}
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <Button
            kind="danger"
            label={`${word}…`}
            onPress={() => {
              setError(undefined);
              setAsking(true);
            }}
          />
          <span className="text-grey-5">
            {act.action === "erase"
              ? "Ne olacağı açılan pencerede yazar. Önce yedek alınır, sonra bekleme başlar."
              : "Ne olacağı açılan pencerede yazar. Önce yedek alınır, sonra hemen çalışır."}
          </span>
        </div>
      )}
      <Dialog
        open={asking}
        onOpenChange={(next) => {
          setAsking(next);
          if (!next) setError(undefined);
        }}
        title={`${name}: ${word}`}
        lines={actLines(act)}
        typeName={name}
        act={word}
        danger
        loading={busy}
        error={asking ? error : undefined}
        onAct={() => void go()}
      />
    </div>
  );
}

/**
 * A request that waited for a second founder before 14 Dec 2026. The asker sees Vazgeç (asked again, the act now runs
 * at once); another founder sees Onayla and Reddet.
 */
function WaitingCard({
  slug,
  name,
  request,
  mine,
  onDone,
}: {
  slug: string;
  /** The Brain's name: the second founder types it before Onayla opens, as the asker did. */
  name: string;
  request: DangerRequestView;
  mine: boolean;
  onDone: (request: DangerRequestView, brain: BrainCard) => void;
}) {
  const [busy, setBusy] = useState<"confirm" | "cancel" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [typed, setTyped] = useState("");
  const matches = sameName(typed, name);
  const decide = async (step: "confirm" | "cancel") => {
    if (busy || (step === "confirm" && !matches)) return;
    setBusy(step);
    setError(undefined);
    try {
      const reply = await api.decideDanger(slug, request.id, step);
      onDone(reply.request, reply.brain);
    } catch (e) {
      setError(dangerRefusal(failureCode(e)));
    } finally {
      setBusy(null);
    }
  };
  const word = ACT_WORD[request.action];
  return (
    <div data-waiting={request.id} className="rise-in grid gap-2 border border-grey-3 p-3">
      <p className="text-grey-7">
        {mine
          ? `${word} isteğiniz eski kurala göre bekliyor. Vazgeçip yeniden isteyin: artık onay beklemeden çalışır.`
          : `${request.asked_by.name}, ${word} istedi. Onayınızı bekliyor.`}
      </p>
      <p className="num text-grey-5">
        {day(request.asked_at)} · {numbersText(request.numbers)}
      </p>
      <p className="text-grey-5">Onaylanınca önce yedek alınır, sonra çalışır.</p>
      <div className="flex flex-wrap gap-3">
        {mine ? (
          <Button
            label="Vazgeç"
            loading={busy === "cancel"}
            onPress={() => void decide("cancel")}
          />
        ) : (
          <>
            <div className="basis-full">
              <Field
                label={`Onaylamak için Beynin adını yazın: ${name}`}
                value={typed}
                onChange={(next) => {
                  setTyped(next);
                  setError(undefined);
                }}
              />
            </div>
            <Button
              kind="main"
              closed={!matches}
              label="Onayla"
              loading={busy === "confirm"}
              onPress={() => void decide("confirm")}
            />
            <Button
              label="Reddet"
              loading={busy === "cancel"}
              onPress={() => void decide("cancel")}
            />
          </>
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

/** The news of Kalıcı sil. It stays only while the Brain waits: once the wait is stopped it is no longer true. */
const WAIT_NEWS = "Beyin silinmeyi bekliyor. Bekleme bitene kadar her kurucu durdurabilir.";

/** Yok et: the acts that are built, and the requests waiting. Founders only. */
export function DestroyLevel({ brain }: { brain: BrainCard }) {
  const queries = useQueryClient();
  const danger = useQuery(dangerQuery(brain.slug));
  const me = useQuery(meQuery);
  const [open, setOpen] = useState(false);
  const [news, setNews] = useState<string | undefined>();
  const done = (request: DangerRequestView, next: BrainCard) => {
    // The act ran or waits: the form closes, and every read of the Brain (its copies, its numbers) is asked again.
    if (request.state !== "cancelled") setOpen(false);
    const word = ACT_WORD[request.action];
    setNews(
      request.state === "done" && request.action === "erase"
        ? WAIT_NEWS
        : request.state === "done" && request.action === "rebuild"
          ? "Bilgiler silindi; dosyalar yeniden okunuyor. Yedeği Kopyala'da."
          : request.state === "done"
            ? `${word} yapıldı. Yedeği Kopyala'da.`
            : `${word} isteği kapandı; hiçbir şey değişmedi.`,
    );
    queries.setQueryData(brainQuery(brain.slug).queryKey, (now) =>
      now ? { ...now, brain: { ...now.brain, ...next } } : now,
    );
    void queries.invalidateQueries({ queryKey: brainsQuery.queryKey, exact: true });
    void queries.invalidateQueries({
      queryKey: ["brains", brain.slug],
      predicate: (q) => q.queryKey.length > 2,
    });
  };
  const reply = danger.data;
  const acts = reply?.acts ?? [];
  const myId = me.data?.person.id;
  return (
    <section aria-label="Yok et" className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="text-grey-7">Yok et</h3>
          <p className="text-grey-5">
            Geri alınamaz. Her işlemden önce yedek alınır ve 35 gün saklanır.
          </p>
        </div>
        <Button label={open ? "Kapat" : "Aç"} expanded={open} onPress={() => setOpen(!open)} />
      </div>
      {/* Who asked decides which buttons a card has: no card before the signed-in person is known. */}
      {myId !== undefined &&
        reply?.waiting.map((r) => (
          <WaitingCard
            key={r.id}
            slug={brain.slug}
            name={brain.name}
            request={r}
            mine={r.asked_by.id === myId}
            onDone={done}
          />
        ))}
      {news && !(news === WAIT_NEWS && brain.life !== "to_be_deleted") && (
        <p aria-live="polite" className="text-grey-6">
          {news}
        </p>
      )}
      {open &&
        (danger.isPending ? (
          <p className="text-grey-5">Okunuyor.</p>
        ) : danger.isError ? (
          <p className="text-grey-5">Okunamadı.</p>
        ) : acts.length === 0 ? (
          <p className="text-grey-5">Bu adımlar henüz hazır değil.</p>
        ) : (
          <div className="rise-in grid gap-4">
            {acts.map((act) => (
              <ActBlock
                key={act.action}
                slug={brain.slug}
                name={brain.name}
                act={act}
                onDone={done}
              />
            ))}
          </div>
        ))}
    </section>
  );
}

/** "Silmeyi durdur": any founder stops the wait before the erase; the Brain goes back to archived, as it was. */
function StopWait({ slug }: { slug: string }) {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const stop = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const reply = await api.stopDeleteWait(slug);
      queries.setQueryData(brainQuery(slug).queryKey, (now) =>
        now ? { ...now, brain: { ...now.brain, ...reply.brain } } : now,
      );
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey, exact: true });
      void queries.invalidateQueries({
        queryKey: ["brains", slug],
        predicate: (q) => q.queryKey.length > 2,
      });
    } catch (e) {
      setError(dangerRefusal(failureCode(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-1 justify-items-start">
      <Button label="Silmeyi durdur" loading={busy} onPress={() => void stop()} />
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
    </div>
  );
}

/** Who may see the zone at all: our own people. */
export const seesZone = (role: PersonRole | undefined) => role === "founder" || role === "engineer";

export function DangerBlock({ brain, role }: { brain: BrainCard; role: PersonRole | undefined }) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Move | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const deleteText = deleteLine(brain);
  const moves = movesFor(brain, role);
  // After a move its button is gone (Duraklat turns into Sürdür): the focus goes to the first move of the new state.
  const movesBox = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const life = brain.life;
  // A danger card on Bugün comes here with #tehlike: the Yok et level opens and the block comes into view.
  const self = useRef<HTMLDivElement>(null);
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (hash !== DANGER_HASH) return;
    setOpen(true);
    // The blocks above are read on their own and grow as they come: the block is kept in view while the page
    // settles (at most SETTLE_MS), and left alone once the person moves the page themselves.
    // The block's own section (its heading with it), and the column of blocks it sits in, which is what grows.
    const block = self.current?.closest("section") ?? self.current;
    const bring = () => block?.scrollIntoView?.({ block: "start" });
    bring();
    const grows = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(bring);
    if (block?.parentElement) grows?.observe(block.parentElement);
    const stop = () => {
      grows?.disconnect();
      for (const kind of ["wheel", "touchstart", "keydown"]) window.removeEventListener(kind, stop);
    };
    for (const kind of ["wheel", "touchstart", "keydown"])
      window.addEventListener(kind, stop, { passive: true });
    const done = setTimeout(stop, SETTLE_MS);
    return () => {
      clearTimeout(done);
      stop();
    };
  }, [hash]);
  useEffect(() => {
    // Runs when the life changes; `life` is read so the effect follows it.
    if (!refocus.current || !life) return;
    refocus.current = false;
    setTimeout(() => movesBox.current?.querySelector<HTMLElement>("button")?.focus(), 0);
  }, [life]);

  const run = async (move: Move) => {
    if (busy) return;
    setBusy(move);
    setError(undefined);
    try {
      const reply = await api.life(brain.slug, move);
      queries.setQueryData(brainQuery(brain.slug).queryKey, (now) =>
        now ? { ...now, brain: { ...now.brain, ...reply.brain } } : now,
      );
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey, exact: true });
      // Archiving stops the Brain's queued and waiting work: every read of it, the jobs and the queues are asked again.
      void queries.invalidateQueries({
        queryKey: ["brains", brain.slug],
        predicate: (q) => q.queryKey.length > 2,
      });
      for (const key of ["jobs", "queues", "queue"])
        void queries.invalidateQueries({ queryKey: [key] });
      setAsking(false);
      refocus.current = true;
    } catch (e) {
      const code = failureCode(e);
      setError(
        code === "not_allowed"
          ? "Beyin şu an bu adıma geçemez. Sayfayı yenileyip durumuna bakın."
          : "Yapılamadı. Yeniden deneyin.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={self} id={DANGER_HASH} className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <p aria-live="polite" className="text-grey-6">
            {LIFE_WORD[brain.life]}
          </p>
          {deleteText && (
            <p data-delete-line="" className="num text-grey-5">
              {deleteText}
            </p>
          )}
          {brain.life === "to_be_deleted" && role === "founder" && <StopWait slug={brain.slug} />}
        </div>
        <Button label={open ? "Kapat" : "Aç"} expanded={open} onPress={() => setOpen(!open)} />
      </div>
      {open && (
        <div className="rise-in grid gap-6 border border-grey-3 p-4">
          <section aria-label="Durdur" className="grid gap-3">
            <h3 className="text-grey-7">Durdur</h3>
            {moves.length === 0 ? (
              <p className="text-grey-5">Bu Beyinde sizin yapabileceğiniz bir adım yok.</p>
            ) : (
              <div ref={movesBox} className="flex flex-wrap gap-3">
                {moves.map((move) => (
                  <Button
                    key={move}
                    kind={move === "archive" ? "danger" : "quiet"}
                    label={MOVE_WORD[move]}
                    loading={busy === move}
                    onPress={() => {
                      if (move !== "archive") return void run(move);
                      setError(undefined);
                      setAsking(true);
                    }}
                  />
                ))}
              </div>
            )}
            {error && !asking && (
              <p role="alert" className="text-grey-6">
                {error}
              </p>
            )}
          </section>
          {role === "founder" && <CopyLevel slug={brain.slug} />}
          {role === "founder" && <DestroyLevel brain={brain} />}
        </div>
      )}
      <Dialog
        open={asking}
        onOpenChange={(next) => {
          setAsking(next);
          if (!next) setError(undefined);
        }}
        title={`${brain.name} arşivlensin mi?`}
        lines={[
          "Bekleyen ve sıradaki işler durur. Paylaşılan bağlantılar hemen kapanır.",
          "Beyin yalnız okunur. Bir kurucu arşivden geri çıkarabilir.",
        ]}
        act="Arşivle"
        danger
        loading={busy === "archive"}
        error={asking ? error : undefined}
        onAct={() => void run("archive")}
      />
    </div>
  );
}

// Paket ve para, a block of Ayarlar (designs/3-brain-settings.md, "The package"; build plan 6, task S1.2). The
// package's limits from GET package, the storage used from GET storage, and this month's lifts with their
// reasons. A founder lifts the work allowance for this month with one line of reason (POST package/lifts).
// Money (C10): a role that does not see money gets null in every dollar field, so the dollar lines are left out
// and only shares are shown.
//
// The month's bar (contract list 7, line 13): what the Brain spent this month against its allowance (the package plus
// this month's lifts), and the share used. The 80% and 100% notices come as Bekleyen items (line 14) and stand on Bugün.

import type { packageReply } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../../api/client.js";
import { packageQuery, storageQuery, useAsked } from "../../api/queries.js";
import { dayOf } from "../../ask/format.js";
import { fixed } from "../../ui/money.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { RowsLoading } from "../../ui/parts/Row.js";
import { Unready } from "../../ui/states.js";

type PackageReply = z.infer<typeof packageReply>;

/** "2026-12-01" as gün.ay.yıl: "01.12.2026". */
export const dayText = (day: string) => {
  const [y, m, d] = day.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
};

/**
 * A size in the units a contract writes, by thousands as `STORAGE_ALLOWANCE_BYTES` is (50 GB is 50,000,000,000
 * bytes): "50 GB", "3,2 GB", "840 MB".
 */
export function sizeWords(bytes: number): string {
  for (const [unit, size] of [
    ["TB", 1e12],
    ["GB", 1e9],
    ["MB", 1e6],
    ["KB", 1e3],
  ] as const) {
    if (bytes >= size) {
      const v = bytes / size;
      return `${(v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString("tr-TR")} ${unit}`;
    }
  }
  return `${bytes} B`;
}

/** Dollars in the Turkish form: "400 $", "12,50 $". */
export function dollars(n: number): string {
  const cents = fixed(n, 2);
  const [whole = "0", tail = "00"] = cents.split(".");
  const w = Number(whole).toLocaleString("tr-TR");
  return tail === "00" ? `${w} $` : `${w},${tail} $`;
}

/** A share of a limit, in whole percent, rounded down so 99.6% is never "%100". */
export const share = (used: number, of: number) =>
  of > 0 ? Math.min(999, Math.floor((used / of) * 100)) : 0;

/** The block's lines, label then value, from the reply and the storage used. What is not set is left out. */
export function packageLines(
  reply: PackageReply,
  usedBytes: number | undefined,
): [string, string][] {
  const p = reply.package;
  const lifted = reply.lifts.reduce((sum, l) => sum + (l.amount_usd ?? 0), 0);
  const storage =
    usedBytes === undefined
      ? sizeWords(reply.storage_bytes)
      : `${sizeWords(usedBytes)} / ${sizeWords(reply.storage_bytes)} · %${share(usedBytes, reply.storage_bytes)} dolu`;
  const lines: [string, string][] = [];
  if (p?.month_usd != null)
    lines.push([
      "Aylık iş hakkı",
      `${dollars(p.month_usd)}${lifted > 0 ? ` · bu ay +${dollars(lifted)}` : ""}`,
    ]);
  if (p?.per_team_usd != null) lines.push(["Ekip başına, ayda", dollars(p.per_team_usd)]);
  if (p?.ask_reserve_usd != null && p.ask_reserve_usd > 0)
    lines.push(["Soru payı", dollars(p.ask_reserve_usd)]);
  lines.push(["Depolama", storage]);
  if (p?.seats != null) lines.push(["Koltuk", p.seats.toLocaleString("tr-TR")]);
  if (p?.teams != null) lines.push(["Ekip", p.teams.toLocaleString("tr-TR")]);
  if (p?.rounds != null) lines.push(["Araştırma turu, ayda", p.rounds.toLocaleString("tr-TR")]);
  if (p)
    lines.push(["Süre", `${dayText(p.starts_on)} - ${p.ends_on ? dayText(p.ends_on) : "açık"}`]);
  if (p?.paper) lines.push(["Belge", p.paper]);
  return lines;
}

/** The month's allowance: the package's month plus this month's lifts; null with no package or no month figure. */
export function allowanceOf(reply: PackageReply): number | null {
  const month = reply.package?.month_usd;
  if (month == null) return null;
  return month + reply.lifts.reduce((sum, l) => sum + (l.amount_usd ?? 0), 0);
}

/**
 * A share the server sends as a fraction (four decimals), in whole percent, rounded down. Rounded to the server's
 * four places first, so 0.29 is "%29" and not the float's "%28".
 */
export const percentOf = (fraction: number) => Math.floor(Math.round(fraction * 10_000) / 100);

/** "9,40 $ / 400 $ · %82": the spend, the allowance and the share, each as far as the read gives it. */
export function monthWords(reply: PackageReply): string | null {
  if (reply.spent_usd == null) return null;
  const of = allowanceOf(reply);
  const spent = dollars(reply.spent_usd);
  if (of === null || reply.share == null) return spent;
  return `${spent} / ${dollars(of)} · %${percentOf(reply.share).toLocaleString("tr-TR")}`;
}

/**
 * The month's bar: filled to the share used, in the risk colour once the allowance is reached. Drawn only for a
 * role that sees money (the read sends null to the others).
 */
function MonthBar({ reply }: { reply: PackageReply }) {
  // "Paket ve para'yı aç" on a full month comes here with #bu-ay. The router looks for the mark before the
  // package is read, so the bar brings itself into view once it is drawn.
  const self = useRef<HTMLElement>(null);
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (hash === "bu-ay") self.current?.scrollIntoView({ block: "center" });
  }, [hash]);
  const words = monthWords(reply);
  if (words === null) return null;
  const share = reply.share ?? null;
  const full = share !== null && share >= 1;
  return (
    <section ref={self} id="bu-ay" aria-label="Bu ay" data-month-bar="" className="grid gap-2">
      <p className="flex justify-between gap-4">
        <span className="text-grey-5">Bu ay</span>
        <span className={`num ${full ? "text-risk" : "text-paper"}`}>{words}</span>
      </p>
      {share !== null && (
        // The words above say the share; the bar is its picture.
        <progress
          aria-hidden="true"
          data-share={Math.min(100, percentOf(share))}
          value={Math.min(100, percentOf(share))}
          max={100}
          className={`block h-1 w-full appearance-none bg-grey-2 [&::-webkit-progress-bar]:bg-grey-2 ${
            full
              ? "[&::-moz-progress-bar]:bg-risk [&::-webkit-progress-value]:bg-risk"
              : "[&::-moz-progress-bar]:bg-paper [&::-webkit-progress-value]:bg-paper"
          }`}
        />
      )}
    </section>
  );
}

/** A dollar amount typed by a person: "50", "12,5" or "12.50". Null when it is not one above zero. */
export function amountOf(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

/** "Bu ay için yükselt": an amount and one line of reason, then one POST. */
function Lift({ slug, month, onDone }: { slug: string; month: number | null; onDone: () => void }) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (!open) return <Button label="Bu ay için yükselt" onPress={() => setOpen(true)} />;
  const usd = amountOf(amount);
  const ready = usd !== null && reason.trim() !== "";
  const send = async () => {
    if (busy) return;
    if (usd === null) return setError("Tutarı dolar olarak yazın, örneğin 50.");
    if (reason.trim() === "") return setError("Neden yükselttiğinizi bir satırda yazın.");
    setBusy(true);
    setError(undefined);
    try {
      await api.lift(slug, { amount_usd: usd, reason: reason.trim() });
      await queries.invalidateQueries({ queryKey: packageQuery(slug).queryKey });
      setOpen(false);
      setAmount("");
      setReason("");
      onDone();
    } catch (e) {
      const code = failureCode(e);
      setError(
        code === "not_allowed"
          ? "Yükseltmeyi yalnız kurucular yapabilir."
          : code === "bad_request"
            ? "Tutar sıfırdan büyük, neden 500 harften kısa olmalı."
            : "Yükseltilemedi. Yeniden deneyin.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 border-t border-grey-2 pt-3">
      <div className="grid grid-cols-[160px_1fr] gap-3">
        <Field label="Tutar ($)" example="50" value={amount} onChange={setAmount} />
        <Field
          label="Neden"
          example="Örnek Lojistik ek araştırma istedi"
          value={reason}
          onChange={setReason}
          onSend={() => void send()}
        />
      </div>
      {month !== null && usd !== null && (
        <p className="text-grey-6">{`Bu ayın hakkı ${dollars(month)} → ${dollars(month + usd)} olur.`}</p>
      )}
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button
          kind={ready ? "main" : "quiet"}
          label="Yükselt"
          loading={busy}
          onPress={() => void send()}
        />
        <Button label="Vazgeç" onPress={() => setOpen(false)} />
      </div>
    </div>
  );
}

/** Paket ve para. `founder`: a founder on a Brain that is not closed; the lift shows only with a package. */
export function PackageBlock({ slug, founder }: { slug: string; founder: boolean }) {
  const asked = useAsked(packageQuery(slug));
  const storage = useQuery(storageQuery(slug));
  const [lifted, setLifted] = useState(false);
  const shown = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reply = asked.data;
  if (reply === undefined)
    return asked.code === null ? <RowsLoading n={4} /> : <Unready asked={asked} />;
  const lines = packageLines(reply, storage.data?.used_bytes);
  return (
    <div className="grid gap-4">
      <MonthBar reply={reply} />
      {reply.package === null && (
        <p className="text-grey-5">
          Bu Beynin paketi yok. newworker'ın ortak sınırlarıyla çalışır.
        </p>
      )}
      <dl className="grid grid-cols-[160px_1fr] gap-x-6 gap-y-2">
        {lines.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-grey-5">{label}</dt>
            <dd className="truncate text-paper">{value}</dd>
          </div>
        ))}
      </dl>
      {reply.lifts.length > 0 && (
        <section aria-label="Bu ayın yükseltmeleri" className="grid gap-2">
          <h3 className="text-name text-grey-5">Bu ayın yükseltmeleri</h3>
          <ul className="grid gap-1">
            {reply.lifts.map((l) => (
              <li key={l.id} className="flex gap-4">
                {l.amount_usd !== null && (
                  <span className="w-[72px] flex-none text-paper">+{dollars(l.amount_usd)}</span>
                )}
                <span className="truncate text-grey-6">{l.reason}</span>
                <span className="ml-auto flex-none text-grey-5">
                  {dayText(dayOf(l.created_at))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {lifted && (
        <p aria-live="polite" className="text-grey-5">
          Kaydedildi
        </p>
      )}
      {founder && reply.package !== null && (
        <div>
          <Lift
            slug={slug}
            month={
              reply.package.month_usd === null
                ? null
                : reply.package.month_usd +
                  reply.lifts.reduce((sum, l) => sum + (l.amount_usd ?? 0), 0)
            }
            onDone={() => {
              setLifted(true);
              clearTimeout(shown.current);
              shown.current = setTimeout(() => setLifted(false), 2000);
            }}
          />
        </div>
      )}
    </div>
  );
}

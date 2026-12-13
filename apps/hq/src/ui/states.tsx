// The nine other states every page can be in (product/specs/frame.md section 5), one small shared
// part each. A page adds only its own words. A message says what happened, what it means and what
// to do, in plain Turkish, with no codes.
//
// Model down, Budget reached and No access need error codes the access service does not send yet
// (C2 adds them). Until then they are drawn from props, by whoever knows the state.

import { type ReactNode, useEffect, useState } from "react";
import type { Asked } from "../api/queries.js";
import { button, Note, Tip } from "./bits.js";

const box = "grid max-w-[560px] justify-items-start gap-3";
const title = "font-medium";
const line = "leading-normal text-grey-6";

/** 1. Empty: says what would fill it, offers the one action, never blank. */
export function Empty({ what, action }: { what: string; action?: ReactNode }) {
  return (
    <div className={box}>
      <p className={line}>{what}</p>
      {action}
    </div>
  );
}

/** 2. Loading: says "Yükleniyor." once the wait is long enough to notice. Before that, nothing. */
export function Loading() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return <Note live>{long && "Yükleniyor."}</Note>;
}

/** 3. Working: a live line. What runs, the cost so far, and "Durdur" when it can be stopped. */
export function Working({
  what,
  cost,
  onStop,
}: {
  what: string;
  cost: string;
  onStop?: () => void;
}) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className={title}>{what}</p>
      <p className="num text-grey-6">Şu ana kadar {cost}</p>
      {onStop && (
        <button type="button" className={`${button()} group relative`} onClick={onStop}>
          Durdur
          <Tip name="Durdur" />
        </button>
      )}
    </div>
  );
}

/** 4. Partly done: what is ready, what is not, and why. */
export function PartlyDone({
  ready,
  notReady,
  why,
}: {
  ready: string;
  notReady: string;
  why: string;
}) {
  return (
    <div role="status" className={box}>
      <p className={title}>Bir kısmı hazır.</p>
      <p className={line}>Hazır: {ready}</p>
      <p className={line}>Hazır değil: {notReady}</p>
      <p className={line}>Neden: {why}</p>
    </div>
  );
}

/** 5. Failed: what failed, what was kept, one button. A failure never loses what someone typed. */
export function Failed({
  what,
  kept,
  onRetry,
  retrying = false,
}: {
  what: string;
  kept?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div className={box}>
      <p role="alert" className={title}>
        {what}
      </p>
      {kept && <p className={line}>{kept}</p>}
      {onRetry && (
        // Not "disabled": the focus stays here while it asks again.
        <button
          type="button"
          className={button()}
          aria-disabled={retrying}
          onClick={() => retrying || onRetry()}
        >
          Yeniden dene
        </button>
      )}
    </div>
  );
}

/** 6. Model down: reading and looking work, asking and agents wait. Typed text stays. */
export function ModelDown() {
  return (
    <div role="status" className={box}>
      <p className={title}>Model şu an çalışmıyor.</p>
      <p className={line}>
        Okuma ve bakma sürüyor. Sorular ve ajanlar bekliyor. Yazdığınız duruyor; model gelince
        yeniden deneyin.
      </p>
    </div>
  );
}

/** 7. Budget reached: paid work pauses, free work goes on. A "Yönetici" (Owner) can lift it. */
export function BudgetReached() {
  return (
    <div role="status" className={box}>
      <p className={title}>Bütçe doldu.</p>
      <p className={line}>
        Ücretli işler durdu, ücretsiz işler sürüyor. Bir Yönetici sınırı kaldırabilir.
      </p>
    </div>
  );
}

/**
 * 8. No access: a locked outline and "Erişim isteyin". Sign-in lost is its own case: "Giriş yapın".
 * An action (a sign-out button, say) goes below the words.
 */
export function NoAccess({
  signedOut = false,
  action,
}: {
  signedOut?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={box}>
      <svg viewBox="0 0 22 22" aria-hidden="true" className="size-[22px] text-grey-5">
        <rect x="3.5" y="10.5" width="15" height="9" fill="none" stroke="currentColor" />
        <path d="M7 10.5V7a4 4 0 0 1 8 0v3.5" fill="none" stroke="currentColor" />
      </svg>
      {signedOut ? (
        <>
          <p className={title}>Giriş yapın.</p>
          <p className={line}>Oturumunuz kapandı. E-postanıza gelen kodla yeniden girin.</p>
        </>
      ) : (
        <>
          <p className={title}>Erişim isteyin.</p>
          <p className={line}>Bunu görme izniniz yok. Erişim için bir Yönetici'ye yazın.</p>
        </>
      )}
      {action}
    </div>
  );
}

/** 9. Not saved: stays in sight until it is saved. */
export function NotSaved({ onRetry }: { onRetry?: () => void }) {
  return (
    <p role="status" className="flex items-center gap-3">
      <span className="lbl-plain border border-grey-5 px-1.5 pt-1 pb-[3px] text-paper">
        Kaydedilmedi
      </span>
      {onRetry && (
        <button type="button" className={button()} onClick={onRetry}>
          Yeniden dene
        </button>
      )}
    </p>
  );
}

// ---------- what a failed ask says, for the pages of today ----------

/** What a failed ask says, in the same words everywhere. */
export function failureLine(asked: Pick<Asked<unknown>, "code" | "asking">): string {
  if (asked.asking) return "Yeniden soruluyor.";
  return asked.code === "offline" ? "Çevrimdışısınız." : "HQ yanıt vermedi.";
}

/** "Yeniden dene" stays where it is, with the focus, while the page asks again. */
export function TryAgain({ asked }: { asked: Pick<Asked<unknown>, "asking" | "again"> }) {
  return (
    <button
      type="button"
      className={button()}
      aria-disabled={asked.asking}
      onClick={() => asked.asking || asked.again()}
    >
      Yeniden dene
    </button>
  );
}

/**
 * What a page shows while it has no answer: a wait, or the failure with "Yeniden dene".
 * "Not signed in" shows nothing: the gate is switching to the sign-in screen.
 */
export function Unready({ asked }: { asked: Asked<unknown> }) {
  if (asked.code === "not_signed_in") return null;
  if (asked.code === null) return <Loading />;
  return <Failed what={failureLine(asked)} onRetry={asked.again} retrying={asked.asking} />;
}

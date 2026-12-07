// The switch that holds level 3 text back from models, at the foot of the company window (Biz only).
// The server's value is the one shown; a press posts and the brain query is read again.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";

const OFF_LINE =
  "Kapalı: kişisel veriler (kimlik, IBAN, telefon, e-posta, plaka, kart) maskelenerek gönderilir.";
/** Two short lines, so neither runs past three lines on a phone (design 1). */
const ON_LINES = [
  "Açık: bu Beyinden modele 3. düzey ve üstü metin gitmez.",
  "Şimdilik bu Beynin model işleri, kapatılana dek bekler; dosyalar saklanır ve aramada bulunur.",
] as const;

const MESSAGE: Record<string, string> = {
  not_allowed: "Bu ayarı yalnızca 4. düzey kişiler değiştirebilir.",
  brain_archived: "Arşivdeki bir Beyinde değiştirilemez.",
};

const button =
  "h-8 cursor-pointer border border-grey-3 px-3 text-paper -outline-offset-2 hover:bg-grey-2 disabled:cursor-default disabled:text-grey-5 disabled:hover:bg-transparent";
const main =
  "h-8 cursor-pointer bg-paper px-3 font-medium text-night -outline-offset-2 hover:bg-grey-7 disabled:cursor-default disabled:bg-grey-3 disabled:text-grey-5 disabled:hover:bg-grey-3";

export function HoldSwitch({ slug }: { slug: string }) {
  const queries = useQueryClient();
  const brain = useQuery(brainQuery(slug)).data?.brain;
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  // The focus goes into the question when it opens (and so it is scrolled into view), and back to the switch when
  // it closes, so it never falls to the page behind the window.
  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (wasAsking.current) box.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  // The field is optional in the contract: a service that does not send it says nothing, so the switch is not drawn.
  if (!brain || brain.hold_level3 === undefined) return null;
  const on = brain.hold_level3;

  async function set(next: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      const reply = await api.setHoldLevel3(slug, next);
      // The server's answer goes into the brain query at once, so a refresh that fails cannot leave the old value
      // on screen; then the brain is read again.
      const key = brainQuery(slug).queryKey;
      queries.setQueryData(key, (old) =>
        old ? { ...old, brain: { ...old.brain, hold_level3: reply.hold_level3 } } : old,
      );
      await queries.invalidateQueries({ queryKey: key });
    } catch (error) {
      setProblem(MESSAGE[failureCode(error)] ?? "Kaydedilemedi. Yeniden deneyin.");
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    // On a desk the section stays at the foot of the window while the card scrolls, so the switch is in sight.
    <section
      aria-label="Kişisel veri ve model"
      className="border-b border-grey-2 bg-grey-1 px-6 py-4 desk:sticky desk:bottom-0 desk:-mt-px desk:border-t"
    >
      <h3 className="mb-2 text-[11px] font-medium tracking-[0.09em] text-grey-5">
        KİŞİSEL VERİ VE MODEL
      </h3>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5">
          {/* A square box of our own look over the native checkbox, which keeps its role, keys and label. */}
          <span className="grid size-4 flex-none place-items-center">
            <input
              ref={box}
              id={id}
              type="checkbox"
              checked={on}
              disabled={busy}
              onChange={() => {
                setProblem(null);
                if (on) setAsking(true);
                else void set(true);
              }}
              className="peer col-start-1 row-start-1 size-4 cursor-pointer appearance-none border border-grey-5 bg-night checked:border-paper checked:bg-paper disabled:cursor-default disabled:border-grey-4 disabled:checked:bg-grey-5"
            />
            <Icon
              name="check"
              size={12}
              className="pointer-events-none col-start-1 row-start-1 hidden text-night peer-checked:block"
            />
          </span>
          3. düzey metni modele gönderme
        </label>
        {/* While the post runs the switch is disabled; this says so in words, not by a dimmer look alone. */}
        {busy && (
          <span role="status" className="text-grey-5">
            Kaydediliyor
          </span>
        )}
      </div>
      {(on ? ON_LINES : [OFF_LINE]).map((line) => (
        <p key={line} className="mt-2 text-[13px] text-pretty text-grey-7">
          {line}
        </p>
      ))}
      {asking && (
        <fieldset aria-label="Onay" className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-pretty">
            Kapatınca 3. düzey metin yeniden modele gidebilir.
          </p>
          <button type="button" className={main} disabled={busy} onClick={() => void set(false)}>
            Kapat
          </button>
          <button
            ref={cancel}
            type="button"
            className={button}
            disabled={busy}
            onClick={() => setAsking(false)}
          >
            Vazgeç
          </button>
        </fieldset>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-[13px] text-risk">
          {problem}
        </p>
      )}
    </section>
  );
}

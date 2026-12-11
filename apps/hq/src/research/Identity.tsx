// "Bu mu?" (task R3.1, plan 1 P1-1): the first step of the door to a new company Brain. A name and a site give
// the site's title, address, sector and a letter mark; a name alone gives up to three to pick from, or
// "Bulunamadı". The person confirms one, and the site becomes the Brain's identity. Nothing here calls a
// model: the service reads the site and makes at most one web search (api.md, POST /api/identity).

import type { BrainIdentity, BrainUnit, IdentityCandidate, IdentityReply } from "@hq/contracts";
import { type ReactNode, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { fixed } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { Flow } from "../ui/parts/Flow.js";
import { webAddress } from "./address.js";

/** What the person confirmed: the Brain's name and its identity. */
export type Confirmed = { name: string; identity: BrainIdentity };

const UNITS: readonly { unit: BrainUnit; word: string }[] = [
  { unit: "company", word: "Şirket" },
  { unit: "network", word: "Ağ" },
  { unit: "group", word: "Grup" },
];

export const who = {
  step: "Bu mu?",
  question: "Bu mu?",
  pick: "Hangisi?",
  name: "Şirketin adı",
  nameHint: "Örnek Yapı",
  site: "Sitesi",
  siteHint: "ornekyapi.com.tr",
  find: "Bul",
  finding: "Okunuyor",
  confirm: "Onayla",
  this: "Bu",
  back: "Geri",
  open: "Beyni aç",
  none: "Bulunamadı.",
  noneSite: "Sitesini yazın.",
  needOne: "Bir ad ya da site yazın.",
  badSite: "Bu bir site adresi değil.",
  down: "Siteler şu an okunamıyor.",
  other: "HQ yanıt vermedi.",
  unit: "Hangi birim?",
  since: "Bu şirket şu tarihten beri",
  sinceHint: "gün.ay.yıl",
  badDay: "gün.ay.yıl olarak yazın.",
  legal: "Ticari ad",
  readAt: "okunduğu yer",
  outside: (host: string) => `${host} de yazıyor`,
  notOutside: "dışarıda doğrulanmadı",
  noLegal: "Ticari ad sitede yok.",
  fresh: (day: string, how: "date" | "year") =>
    how === "year" ? `Site en son ${day.slice(0, 4)} yılı` : `Site en son ${dayText(day)}`,
  taken: (brain: string) => `Bu site zaten ${brain} Beyninde.`,
  search: (usd: number | null) =>
    usd === null ? "1 arama" : `1 arama · ${fixed(usd, 3).replace(".", ",")} $`,
  chose: (domain: string, unit: BrainUnit) =>
    unit === "company" ? domain : `${domain} · ${UNITS.find((u) => u.unit === unit)?.word ?? ""}`,
} as const;

/** "2013-04-01" as gün.ay.yıl: "01.04.2013". */
export function dayText(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}

/** gün.ay.yıl back to a day, or null when it is not a real day. Empty is "", no date. */
export function dayOfText(text: string): string | null | "" {
  const t = text.trim();
  if (!t) return "";
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d)
    return null;
  if (y < 1800 || at.getTime() > Date.now()) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The address as the service takes it: the host only, a full address, or nothing. */
function siteOf(typed: string): string | null | "" {
  const t = typed.trim();
  if (!t) return "";
  return webAddress(t);
}

/** One candidate: the letter mark, its title, address, sector, legal name, and how fresh the site is. */
function Candidate({ c, children }: { c: IdentityCandidate; children?: ReactNode }) {
  return (
    <li
      data-candidate={c.domain}
      className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border border-grey-3 p-4"
    >
      <span
        aria-hidden="true"
        className="row-span-3 grid size-10 place-items-center border border-grey-3 text-head font-medium"
      >
        {c.letter}
      </span>
      <p className="font-medium">{c.name ?? c.title ?? c.domain}</p>
      <p className="num text-grey-6">
        {c.domain}
        {c.sector ? ` · ${c.sector}` : ""}
      </p>
      <p className="text-grey-6">
        {c.legal ? (
          <>
            {who.legal}: <span className="text-paper">{c.legal.name}</span> · {who.readAt}{" "}
            {new URL(c.legal.read_at).pathname} ·{" "}
            {c.legal.outside ? who.outside(c.legal.outside) : who.notOutside}
          </>
        ) : (
          who.noLegal
        )}
      </p>
      {c.fresh && (
        <p className="col-start-2 num text-grey-5">{who.fresh(c.fresh.date, c.fresh.how)}</p>
      )}
      {children && <div className="col-start-2 mt-2 grid gap-3">{children}</div>}
    </li>
  );
}

/**
 * The "Bu mu?" step, drawn in the flow window. `common` is the window's head, steps and plan. It ends in
 * `onConfirm` with what the person confirmed, or `onOpen` when a Brain already has the site.
 */
export function Identity({
  common,
  at,
  onConfirm,
  onOpen,
  onBack,
  children,
}: {
  common: Omit<Parameters<typeof Flow>[0], "at" | "state" | "question" | "sum" | "actions">;
  at: number;
  onConfirm: (done: Confirmed) => void;
  onOpen: (slug: string) => void;
  /** Geri before anything was found: the step before (the kind, R3.3). */
  onBack?: () => void;
  children: ReactNode;
}) {
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<IdentityReply | null>(null);
  const [asked, setAsked] = useState("");
  const [picked, setPicked] = useState<IdentityCandidate | null>(null);
  const [unit, setUnit] = useState<BrainUnit>("company");
  const [since, setSince] = useState("");
  const [line, setLine] = useState<string | null>(null);

  const chosen = picked ?? (reply?.found === "one" ? (reply.candidates[0] ?? null) : null);

  async function find() {
    if (busy) return;
    const typed = name.trim();
    const where = siteOf(site);
    if (where === null) return setLine(who.badSite);
    if (!typed && !where) return setLine(who.needOne);
    setLine(null);
    setBusy(true);
    try {
      const read = await api.identity({
        ...(typed ? { name: typed } : {}),
        ...(where ? { site: where } : {}),
      });
      setReply(read);
      setAsked(typed);
      setPicked(null);
      const first = read.found === "one" ? read.candidates[0] : undefined;
      setUnit("company");
      setSince(first?.since ? dayText(first.since) : "");
    } catch (error) {
      const code = failureCode(error);
      setLine(code === "identity_down" ? who.down : code === "offline" ? who.down : who.other);
    } finally {
      setBusy(false);
    }
  }

  function pick(c: IdentityCandidate) {
    setPicked(c);
    setUnit("company");
    setSince(c.since ? dayText(c.since) : "");
  }

  function confirm() {
    if (!chosen) return;
    const day = dayOfText(since);
    if (day === null) return setLine(who.badDay);
    setLine(null);
    onConfirm({
      name: asked || chosen.name || chosen.title || chosen.domain,
      identity: {
        domain: chosen.domain,
        legal_name: chosen.legal?.name ?? null,
        legal_read_at: chosen.legal?.read_at ?? null,
        legal_outside: chosen.legal?.outside ?? null,
        unit,
        since: day || null,
      },
    });
  }

  const back = () => {
    setLine(null);
    if (picked && reply?.found === "some") setPicked(null);
    else setReply(null);
  };

  const sum = reply?.searched ? [who.search(reply.search_usd)] : [];
  const question = reply?.found === "some" && !chosen ? who.pick : who.question;

  const actions = !reply ? (
    <>
      {onBack && <Button label={who.back} icon="back" onPress={onBack} />}
      <Button
        kind="main"
        label={busy ? who.finding : who.find}
        loading={busy}
        onPress={() => void find()}
      />
    </>
  ) : chosen?.brain ? (
    <>
      <Button label={who.back} icon="back" onPress={back} />
      <Button kind="main" label={who.open} onPress={() => onOpen(chosen.brain?.slug ?? "")} />
    </>
  ) : chosen ? (
    <>
      <Button label={who.back} icon="back" onPress={back} />
      <Button kind="main" label={who.confirm} onPress={confirm} />
    </>
  ) : (
    <Button label={who.back} icon="back" onPress={back} />
  );

  return (
    <Flow {...common} at={at} state="step" question={question} sum={sum} actions={actions}>
      {children}
      {!reply ? (
        <div className="grid w-full gap-4">
          <Field
            label={who.name}
            example={who.nameHint}
            value={name}
            onChange={(v) => {
              setName(v);
              setLine(null);
            }}
            onSend={() => void find()}
            loading={busy}
          />
          <Field
            label={who.site}
            example={who.siteHint}
            value={site}
            onChange={(v) => {
              setSite(v);
              setLine(null);
            }}
            onSend={() => void find()}
            loading={busy}
          />
          {line && <p role="alert">{line}</p>}
        </div>
      ) : reply.found === "none" ? (
        <div className="grid w-full gap-2">
          <p className="font-medium">{who.none}</p>
          <p className="text-grey-6">{who.noneSite}</p>
        </div>
      ) : chosen ? (
        <div className="grid w-full gap-3">
          <ul className="grid gap-3">
            <Candidate c={chosen}>
              {chosen.brain ? (
                <p role="status">{who.taken(chosen.brain.name)}</p>
              ) : (
                <>
                  {chosen.units && (
                    <fieldset className="grid gap-1.5">
                      <legend className="mb-1.5 text-name text-grey-5">{who.unit}</legend>
                      <span className="flex gap-2">
                        {UNITS.map((u) => (
                          <Button
                            key={u.unit}
                            label={u.word}
                            pressed={unit === u.unit}
                            onPress={() => setUnit(u.unit)}
                          />
                        ))}
                      </span>
                    </fieldset>
                  )}
                  <Field
                    label={who.since}
                    example={who.sinceHint}
                    value={since}
                    onChange={(v) => {
                      setSince(v);
                      setLine(null);
                    }}
                    check={(v) => (dayOfText(v) === null ? who.badDay : null)}
                    onSend={confirm}
                  />
                </>
              )}
            </Candidate>
          </ul>
          {line && <p role="alert">{line}</p>}
        </div>
      ) : (
        <ul aria-label={who.pick} className="grid w-full gap-3">
          {reply.candidates.map((c) => (
            <Candidate key={c.domain} c={c}>
              <span className="grid justify-start">
                <Button label={who.this} icon="go" onPress={() => pick(c)} />
              </span>
            </Candidate>
          ))}
        </ul>
      )}
    </Flow>
  );
}

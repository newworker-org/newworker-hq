// The prospect's page: the code, then one page to read. It holds the code in memory only, and uses it once more
// for each part that stood in view (seen.ts, contract line F5.6).

import { type FormEvent, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Lockup } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { page as getPage, type ProspectPage, ShareError, unlock } from "./api.js";
import { Beyne } from "./Beyne.js";
import { Questions } from "./Questions.js";
import { sendSeen, type Tell, type ToldPart, watchParts } from "./seen.js";
import { all, edition, W } from "./words.js";

const ShareMap = lazy(() => import("./ShareMap.js").then((m) => ({ default: m.ShareMap })));

const SAY: Record<string, string> = {
  wrong_code: W.wrong,
  locked: W.locked,
  closed: W.closed,
  too_many: W.tooMany,
  offline: W.offline,
  failed: W.failed,
};

export function SharePage({ token }: { token: string }) {
  const [open, setOpen] = useState<{ data: ProspectPage; code: string } | null>(null);
  const code = open?.code;
  const tell = useCallback<Tell>(
    (part, seconds, leaving) => {
      if (code) sendSeen(token, code, part, seconds, leaving);
    },
    [token, code],
  );
  if (open) return <Read data={open.data} onSeen={tell} ask={{ token, code: open.code }} />;
  return <CodeStep token={token} onOpen={(data, typed) => setOpen({ data, code: typed })} />;
}

function CodeStep({
  token,
  onOpen,
}: {
  token: string;
  onOpen: (d: ProspectPage, code: string) => void;
}) {
  const [code, setCode] = useState("");
  const [said, setSaid] = useState("");
  const busy = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const typed = code.trim();
    if (busy.current || typed === "") return;
    // A code is six digits. Anything else is wrong, and no call is sent for it.
    if (!/^\d{6}$/.test(typed)) {
      setSaid(W.wrong);
      return;
    }
    busy.current = true;
    setSaid("");
    try {
      await unlock(token, typed);
      onOpen(await getPage(token, typed), typed);
    } catch (err) {
      setSaid(SAY[err instanceof ShareError ? err.refusal : "failed"] ?? W.failed);
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <header className="px-gutter py-6">
        <Lockup />
      </header>
      <main className="mx-auto max-w-[440px] px-gutter pt-[10vh]">
        <h1 className="text-title font-medium">{W.title}</h1>
        <p className="mt-3 text-name text-grey-6">{W.codeHelp}</p>
        <form onSubmit={submit} className="mt-8 flex flex-col gap-2">
          <label htmlFor="share-code" className="lbl text-grey-5">
            {W.codeLabel}
          </label>
          <input
            id="share-code"
            ref={field}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={12}
            spellCheck={false}
            className="num h-9 border border-grey-3 bg-night px-3 text-head tracking-[.2em] text-paper"
          />
          <p role="alert" className="min-h-5 text-name text-grey-6">
            {said}
          </p>
          <button
            type="submit"
            className="lbl-plain inline-flex h-8 w-fit cursor-pointer items-center border border-paper bg-paper px-4 text-night"
          >
            {W.open}
          </button>
        </form>
      </main>
    </div>
  );
}

function Section({
  title,
  part,
  children,
}: {
  title: string;
  /** The part this section is, for "Kim ne gördü". */
  part?: ToldPart;
  children: React.ReactNode;
}) {
  return (
    <section
      data-share-part={part}
      className="grid grid-cols-[200px_1fr] gap-x-10 border-t border-grey-2 py-10 max-[900px]:grid-cols-1 max-[900px]:gap-y-4"
    >
      <h2 className="lbl text-grey-5">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Lines({ title, lines }: { title: string; lines: { text: string }[] }) {
  const [every, setEvery] = useState(false);
  if (lines.length === 0) return null;
  const shown = every ? lines : lines.slice(0, 7);
  return (
    <div className="mt-8 first:mt-0">
      <h3 className="lbl mb-2 text-grey-5">{title}</h3>
      <ul>
        {shown.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id of their own
          <li key={i} className="max-w-[62ch] border-b border-grey-2 py-2.5 text-name text-paper">
            {l.text}
          </li>
        ))}
      </ul>
      {!every && lines.length > shown.length && (
        <button
          type="button"
          onClick={() => setEvery(true)}
          className="lbl-plain mt-3 h-7 cursor-pointer border border-grey-2 px-2.5 text-paper hover:bg-grey-2"
        >
          {all(lines.length)}
        </button>
      )}
    </div>
  );
}

export function Read({
  data,
  onSeen,
  ask,
}: {
  data: ProspectPage;
  onSeen?: Tell;
  /** The link and its code, held in memory: with them the page has its Beyne sor button. */
  ask?: { token: string; code: string };
}) {
  const { report, card, map } = data;
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!onSeen || !main.current) return;
    return watchParts(main.current, onSeen);
  }, [onSeen]);
  const groups = (card?.groups ?? []).filter((g) => g.fields.length > 0);
  const areas = map.sections.filter((s) => !s.us_only);
  const order = new Map(areas.map((s, i) => [s.code, i] as const));
  const names = new Map(areas.map((s) => [s.code, s.name] as const));
  const holes = map.holes
    .flatMap((h, at) => (names.has(h.section_code) ? [{ h, at }] : []))
    .sort((a, b) => {
      const x = order.get(a.h.section_code) ?? 0;
      const y = order.get(b.h.section_code) ?? 0;
      return x - y || a.at - b.at;
    })
    .map(({ h }) => ({ area: names.get(h.section_code) ?? "", label: h.label }));

  useEffect(() => {
    document.title = `${map.brain.name} · ${W.title}`;
  }, [map.brain.name]);

  return (
    <div className="h-full overflow-y-auto">
      <header className="px-gutter py-6">
        <Lockup />
      </header>
      <main
        ref={main}
        className={`mx-auto max-w-[1100px] px-gutter ${ask && data.ask?.on !== false ? "pb-[calc(var(--spacing-gutter)+3rem)]" : "pb-16"}`}
      >
        <div className="pb-12">
          <h1 className="text-title font-medium">{map.brain.name}</h1>
          <p className="mt-2 text-name text-grey-6">{W.sub}</p>
          {report && (
            <p className="num mt-1 text-grey-5">
              {edition(report.edition, trDay(report.written_at))}
            </p>
          )}
        </div>

        {card && (
          <Section title={W.company} part="card">
            {card.title && <p className="text-head font-medium">{card.title}</p>}
            {card.tags.length > 0 && (
              <p className="mt-1 text-name text-grey-6">{card.tags.join(" · ")}</p>
            )}
            {groups.map((g) => (
              <div key={g.key} className="mt-8">
                <h3 className="lbl mb-2 text-grey-5">{W.groups[g.key]}</h3>
                <dl>
                  {g.fields
                    .map((f, i) => ({ ...f, k: `${i}-${f.label}` }))
                    .map((f) => (
                      <div
                        key={f.k}
                        className="grid grid-cols-[200px_1fr] gap-x-6 border-b border-grey-2 py-2.5 max-[900px]:grid-cols-1"
                      >
                        <dt className="text-name text-grey-6">{f.label}</dt>
                        <dd className="text-name text-paper">{f.value ?? W.unknown}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            ))}
          </Section>
        )}

        <Section title={W.report.lead} part={report ? "report" : undefined}>
          {report ? (
            <>
              <p className="max-w-[62ch] text-[18px] leading-[1.62] text-paper">
                {report.body.lead.text}
              </p>
              <div className="mt-10">
                <Lines title={W.report.notable} lines={report.body.notable} />
                <Lines title={W.report.changed} lines={report.body.changed} />
                <Lines title={W.report.next} lines={report.body.next} />
              </div>
            </>
          ) : (
            <p className="text-name text-grey-6">{W.report.none}</p>
          )}
        </Section>

        <Section title={W.map} part="map">
          <Suspense fallback={null}>
            <ShareMap map={map} />
          </Suspense>
          <p className="mt-3 text-name text-grey-6">{W.mapNote}</p>
        </Section>

        <Section title={W.questions}>
          <Questions gaps={(report?.body.gaps ?? []).map((l) => l.text)} holes={holes} />
        </Section>

        <p className="border-t border-grey-2 pt-6 text-name text-grey-5">{W.foot}</p>
      </main>
      {ask && data.ask?.on !== false && (
        <Beyne token={ask.token} code={ask.code} name={map.brain.name} state={data.ask} />
      )}
    </div>
  );
}

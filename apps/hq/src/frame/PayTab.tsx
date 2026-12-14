// Paylaşım, the Brain window's third tab (sitting 1, A3), for a public Brain (its `share` is not null).
//
// The Brain's share links as rows (how often each was opened and when last, its days left as five squares
// and the time, Uzat and Kapat), "Yeni bağlantı" with its form (how many days), and the new link shown
// once: the address and the code, each with Kopyala. The code lives only in this component's state: Tamam,
// a change of tab or closing the window forgets it for good. A draft Brain shows the one block: no link
// is given before it is approved.
//
// "Kimin için" (F5.5): the form asks who the link is for, and a row that has it leads with it.
// "Kim ne gördü" (F5.6): the right column, the last five openings across the links, newest first.
// A link's questions (F5.7): "1 soru" on its row after the openings, and "Sordu: “…”" lines in Kim ne gördü.
// `PayTab` has the reads and writes, `PayView` is the drawing (the bench draws it from samples).

import {
  type BrainCard,
  type linkView,
  SHARE_LINK_MADE_FOR_MAX,
  type shareSeenLine,
} from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../api/client.js";
import {
  brainQuery,
  brainsQuery,
  linksQuery,
  linksSeenQuery,
  reportsQuery,
} from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { windows } from "../ui/parts/Window.js";
import {
  chipTime,
  daysLeft,
  endsAt,
  grouped,
  lastOpened,
  PAY,
  PAY_FOCUS_EVENT,
  shareable,
  takePayFocus,
} from "./payWords.js";

export type PayLink = z.infer<typeof linkView>;
export type PaySeen = z.infer<typeof shareSeenLine>;
/** A link just made: the code is in memory here and nowhere else. */
export type Fresh = { id: string; path: string; code: string };

const DAY = 86_400_000;
const label = "lbl text-grey-5";
const COPIED_MS = 2000;
const FLASH_MS = 600;

function Squares({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="inline-flex flex-none gap-[3px]">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={`block size-2 ${i < n ? "bg-paper" : "bg-grey-3"}`} />
      ))}
    </span>
  );
}

/** Moves the focus to the button with these words inside `scope`, once the draw has happened. */
function focusButton(scope: Element | null, words: string) {
  const found = [...(scope?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent?.trim() === words,
  );
  found?.focus({ preventScroll: true });
}

/** Kim ne gördü: when, who the link was for, and what they opened ("Haritayı açtı · 6 dk"). */
function Seen({ seen, now }: { seen: PaySeen[] | null | "failed"; now: number }) {
  return (
    <aside aria-label={PAY.seenLabel} className="border-l border-grey-2 px-6 pt-6 pb-8">
      <h3 className={`${label} flex h-8 items-center border-b border-grey-2`}>{PAY.seenLabel}</h3>
      {seen === "failed" ? (
        <p className="py-3 text-grey-5">{PAY.noAnswer}</p>
      ) : seen === null ? null : seen.length === 0 ? (
        <p className="py-3 text-grey-5">{PAY.seenNone}</p>
      ) : (
        <ul>
          {seen.map((s) => (
            <li
              key={`${s.at}-${s.link_id}-${s.kind}-${s.part ?? ""}`}
              data-seen=""
              className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 border-b border-grey-2 py-3"
            >
              <span className="text-lbl whitespace-nowrap text-grey-5">
                {lastOpened(s.at, now)}
              </span>
              <span className="min-w-0">
                <span className="block text-paper">{s.made_for ?? PAY.noName}</span>
                <span className="block break-words text-grey-6">
                  {s.kind === "question"
                    ? PAY.asked(s.question ?? "")
                    : s.kind === "open" || s.part === null
                      ? PAY.seenOpen
                      : `${PAY.seenPart[s.part] ?? PAY.seenOpen}${s.seconds !== null && s.seconds > 0 ? ` · ${PAY.stood(s.seconds)}` : ""}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function DraftBlock({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex h-full min-h-72 flex-col items-center justify-center gap-4 px-8 text-center">
      <span className="inline-flex h-6 items-center gap-2 border border-grey-3 px-2 text-num whitespace-nowrap text-grey-5">
        <Icon name="link" size={12} />
        {PAY.draftChip}
      </span>
      <p className="max-w-[40ch] text-lead text-grey-6">{PAY.draft}</p>
      <Button kind="main" label={PAY.openDraft} icon="go" onPress={onOpen} />
    </div>
  );
}

export function PayView({
  name,
  share,
  links,
  seen,
  canMake,
  now,
  onMake,
  onExtend,
  onRevoke,
  onOpenDraft,
  initial,
}: {
  /** The bench: where the tab starts (the form open, a link just made, a row asking to close). */
  initial?: { days?: number; who?: string; fresh?: Fresh; ask?: string; copied?: string };
  name: string;
  share: NonNullable<BrainCard["share"]>;
  /** null while the read is pending, "failed" when it did not answer. */
  links: PayLink[] | null | "failed";
  /** Kim ne gördü: null while the read is pending, "failed" when it did not answer. */
  seen: PaySeen[] | null | "failed";
  /** A room edition to share exists. */
  canMake: boolean | null;
  now: number;
  /** `madeFor` is who the link is for, trimmed; "" leaves it out. */
  onMake: (days: number, madeFor: string) => Promise<Fresh>;
  onExtend: (id: string) => Promise<void>;
  onRevoke: (id: string) => Promise<void>;
  onOpenDraft: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<{ days: number; who: string } | null>(
    initial?.days ? { days: initial.days, who: initial.who ?? "" } : null,
  );
  const [fresh, setFresh] = useState<Fresh | null>(initial?.fresh ?? null);
  const [copied, setCopied] = useState<string | null>(initial?.copied ?? null);
  const [ask, setAsk] = useState<string | null>(initial?.ask ?? null);
  const [flash, setFlash] = useState<string | null>(null);
  // The line of what failed: under the form ("make") or under a row (its id).
  const [fail, setFail] = useState<{ at: string; line: string } | null>(null);
  const [focus, setFocus] = useState<{ scope: string; words: string } | null>(null);
  // Yeni bağlantı puts the focus in "Kimin için", once the form is drawn.
  const [wantWho, setWantWho] = useState(false);
  useEffect(() => {
    if (!wantWho) return;
    root.current?.querySelector<HTMLInputElement>("[data-form] input")?.focus();
    setWantWho(false);
  }, [wantWho]);
  // True from a press until the answer: two presses can land before a draw.
  const busy = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
    };
  }, []);
  // Paylaş: the focus on the copy of a fresh link, else on Yeni bağlantı once that button is drawn.
  const [wantFocus, setWantFocus] = useState(false);
  useEffect(() => {
    const go = () => takePayFocus() && setWantFocus(true);
    go();
    window.addEventListener(PAY_FOCUS_EVENT, go);
    return () => window.removeEventListener(PAY_FOCUS_EVENT, go);
  }, []);
  useEffect(() => {
    if (!focus) return;
    const scope = focus.scope === "" ? root.current : root.current?.querySelector(focus.scope);
    focusButton(scope ?? null, focus.words);
    setFocus(null);
  }, [focus]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when the tab's buttons change
  useEffect(() => {
    if (!wantFocus) return;
    const fresh = root.current?.querySelector("[data-fresh]");
    const words = fresh ? PAY.copy : PAY.newLink;
    const found = [...((fresh ?? root.current)?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent?.trim() === words,
    );
    if (found) {
      found.focus({ preventScroll: true });
      setWantFocus(false);
    }
  }, [wantFocus, links, canMake, form, fresh]);

  const after = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  };

  if (share.state === "draft" && canMake === false) return <DraftBlock onOpen={onOpenDraft} />;
  const alive = links === null || links === "failed" ? [] : links.filter((l) => !l.revoked_at);
  // A draft Brain waits for its editions too: nothing is drawn but the label until it knows.
  const settled =
    links !== null && links !== "failed" && !(share.state === "draft" && canMake === null);

  async function make() {
    if (!form || busy.current.has("make")) return;
    busy.current.add("make");
    setFail(null);
    try {
      const made = await onMake(form.days, form.who.trim());
      setForm(null);
      setFresh(made);
      setCopied(null);
      setFocus({ scope: "[data-fresh]", words: PAY.copy });
    } catch (error) {
      setFail({ at: "make", line: PAY.made[failureCode(error)] ?? PAY.noAnswer });
    } finally {
      busy.current.delete("make");
    }
  }
  async function extend(id: string) {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    setFail(null);
    try {
      await onExtend(id);
      setFlash(id);
      after(FLASH_MS, () => setFlash(null));
    } catch (error) {
      setFail({ at: id, line: PAY.extendFailed[failureCode(error)] ?? PAY.noAnswer });
    } finally {
      busy.current.delete(id);
    }
  }
  async function revoke(id: string) {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    setFail(null);
    try {
      await onRevoke(id);
      setAsk(null);
      if (fresh?.id === id) setFresh(null);
      setFocus({ scope: "", words: PAY.newLink });
    } catch (error) {
      setAsk(null);
      setFail({ at: id, line: PAY.revokeFailed[failureCode(error)] ?? PAY.noAnswer });
    } finally {
      busy.current.delete(id);
    }
  }
  function copy(key: string, text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    after(COPIED_MS, () => setCopied((now) => (now === key ? null : now)));
  }

  const address = fresh ? `${location.origin}${fresh.path}` : "";
  const copyButton = (key: string, text: string) => (
    <Button
      label={copied === key ? PAY.copied : PAY.copy}
      icon={copied === key ? "check" : undefined}
      className={copied === key ? "text-paper!" : ""}
      onPress={() => copy(key, text)}
    />
  );

  return (
    <div className="grid min-h-full grid-cols-[minmax(0,1fr)_320px]">
      <div ref={root} data-pay="" className="min-w-0 px-8 pt-6 pb-8">
        <div className="mb-4 flex h-8 items-center gap-3">
          <h3 className={label}>
            {PAY.label}
            {settled ? ` · ${alive.length}` : ""}
          </h3>
          <span className="flex-1" />
          {settled && canMake && !form && (
            <Button
              kind="main"
              label={PAY.newLink}
              icon="plus"
              onPress={() => {
                setForm({ days: 5, who: "" });
                setFresh(null);
                setFail(null);
                setWantWho(true);
              }}
            />
          )}
        </div>

        {links === "failed" && <p role="alert">{PAY.noAnswer}</p>}

        {form && (
          // biome-ignore lint/a11y/noStaticElementInteractions: the keys of its controls bubble here: Enter makes the link, Esc cancels it
          <div
            data-form=""
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setForm(null);
                setFail(null);
                setFocus({ scope: "", words: PAY.newLink });
              } else if (
                event.key === "Enter" &&
                !(event.target as HTMLElement).textContent?.match(/^(Vazgeç|Oluştur)$/)
              ) {
                event.preventDefault();
                void make();
              }
            }}
            className="mb-4 grid gap-3 border border-grey-3 bg-night p-4"
          >
            <div className="flex items-end justify-between gap-4">
              <Field
                label={PAY.forWho}
                example={PAY.forWhoHint}
                value={form.who}
                onChange={(who) => setForm({ ...form, who: who.slice(0, SHARE_LINK_MADE_FOR_MAX) })}
                className="min-w-0 flex-1"
              />
              <div>
                <span className={`${label} mb-2 block`}>{PAY.howMany}</span>
                <fieldset aria-label={PAY.howMany} className="m-0 flex border-0 p-0">
                  {[1, 2, 3, 4, 5].map((d) => (
                    <Button
                      key={d}
                      label={String(d)}
                      pressed={form.days === d}
                      className={`w-8 px-0! ${d > 1 ? "-ml-px" : ""}`}
                      onPress={() => setForm({ ...form, days: d })}
                    />
                  ))}
                </fieldset>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                label={PAY.cancel}
                onPress={() => {
                  setForm(null);
                  setFail(null);
                  setFocus({ scope: "", words: PAY.newLink });
                }}
              />
              <Button kind="main" label={PAY.make} onPress={() => void make()} />
            </div>
            {fail?.at === "make" && <p role="alert">{fail.line}</p>}
          </div>
        )}

        {fresh && !form && (
          <div data-fresh="" className="mb-4 border border-grey-3 bg-night">
            <div className="border-b border-grey-2 px-4 py-3">
              <h4 className={label}>{PAY.newLink}</h4>
            </div>
            <div className="grid min-h-14 grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-4 border-b border-grey-2 px-4 py-2">
              <span className={label}>{PAY.address}</span>
              <span data-url="" className="truncate text-lead text-paper">
                {address}
              </span>
              {copyButton("url", address)}
            </div>
            <div className="grid min-h-14 grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-4 border-b border-grey-2 px-4 py-2">
              <span className={label}>{PAY.code}</span>
              <span data-code="" className="text-title leading-none font-medium tracking-[0.08em]">
                {grouped(fresh.code)}
              </span>
              {copyButton("code", fresh.code)}
            </div>
            <div className="flex items-center gap-2 px-4 py-3">
              <Button
                label={copied === "both" ? PAY.copied : PAY.invite}
                icon={copied === "both" ? "check" : undefined}
                className={copied === "both" ? "text-paper!" : ""}
                onPress={() => copy("both", PAY.invitation(name, address, grouped(fresh.code)))}
              />
              <span className="flex-1" />
              <Button
                label={PAY.done}
                onPress={() => {
                  setFresh(null);
                  setCopied(null);
                  setFocus({ scope: "", words: PAY.newLink });
                }}
              />
            </div>
          </div>
        )}

        {settled && (
          <ul aria-label={PAY.label} className="border-t border-grey-2">
            {alive.map((l) => {
              const ms = new Date(l.expires_at).getTime() - now;
              const over = l.locked || !(ms > 0);
              const last = !over && ms < DAY;
              const asking = ask === l.id;
              const opens = l.opens ?? 0;
              const asked = l.questions ?? 0;
              const seen = `${
                opens > 0
                  ? `${PAY.opened(opens)}${l.last_opened_at ? ` · ${PAY.and(lastOpened(l.last_opened_at, now))}` : ""}`
                  : l.made_for
                    ? PAY.opened(0)
                    : PAY.never
              }${asked > 0 ? ` · ${PAY.questions(asked)}` : ""}`;
              const word = l.locked ? PAY.locked : PAY.over;
              const tone = over ? "text-grey-5" : last ? "font-medium text-yellow" : "font-medium";
              const rowFail = fail?.at === l.id ? fail.line : null;
              return (
                <li
                  key={l.id}
                  data-link={l.id}
                  data-fresh-row={fresh?.id === l.id ? "" : undefined}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && asking) {
                      event.preventDefault();
                      event.stopPropagation();
                      setAsk(null);
                      setFocus({ scope: `[data-link="${l.id}"]`, words: PAY.close });
                    }
                  }}
                  className={`border-b border-grey-2 transition-colors ${fresh?.id === l.id ? "-mx-3 bg-grey-2 px-3" : ""}`}
                >
                  <div className="flex min-h-18 items-center gap-6 py-3">
                    <div className="min-w-0 flex-1">
                      {l.made_for ? (
                        <>
                          <div data-for="" className="truncate text-lead font-medium">
                            {l.made_for}
                          </div>
                          <div className="mt-1 truncate text-grey-6">{seen}</div>
                        </>
                      ) : (
                        <>
                          <div className="truncate text-lead font-medium">{seen}</div>
                          <div className="mt-1 text-grey-5">{PAY.ends(endsAt(l.expires_at))}</div>
                        </>
                      )}
                    </div>
                    <div className="flex w-34 flex-none items-center gap-2">
                      <Squares n={over ? 0 : daysLeft(ms)} />
                      <span
                        data-time=""
                        className={`whitespace-nowrap ${tone} ${flash === l.id ? "time-flash" : ""}`}
                      >
                        {over ? word : chipTime(ms)}
                      </span>
                    </div>
                    <div className="flex flex-none items-center gap-2">
                      {asking ? (
                        <>
                          <span className="mr-1 text-paper">{PAY.ask}</span>
                          <Button label={PAY.close} onPress={() => void revoke(l.id)} />
                          <Button
                            label={PAY.cancel}
                            onPress={() => {
                              setAsk(null);
                              setFocus({ scope: `[data-link="${l.id}"]`, words: PAY.close });
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <Button label={PAY.extend} onPress={() => void extend(l.id)} />
                          <Button
                            label={PAY.close}
                            className="ml-4"
                            onPress={() => {
                              setAsk(l.id);
                              setFail(null);
                              setFocus({ scope: `[data-link="${l.id}"]`, words: PAY.cancel });
                            }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                  {rowFail && (
                    <p role="alert" className="pb-3">
                      {rowFail}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <Seen seen={seen} now={now} />
    </div>
  );
}

/** The tab with its reads and writes. */
export function PayTab({ brain }: { brain: BrainCard }) {
  const slug = brain.slug;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const links = useQuery(linksQuery(slug));
  const seen = useQuery(linksSeenQuery(slug));
  const editions = useQuery(reportsQuery(slug, "brain", ""));
  const edition = editions.data ? shareable(editions.data.editions) : null;
  const share = brain.share;
  if (!share) return null;

  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: linksQuery(slug).queryKey }),
      queries.invalidateQueries({ queryKey: brainQuery(slug).queryKey, exact: true }),
      queries.invalidateQueries({ queryKey: brainsQuery.queryKey, exact: true }),
    ]);

  return (
    <PayView
      name={brain.name}
      share={share}
      links={
        links.isError || (share.state === "draft" && editions.isError)
          ? "failed"
          : (links.data?.links ?? null)
      }
      seen={seen.isError ? "failed" : (seen.data?.seen ?? null)}
      canMake={editions.isPending || editions.isError ? null : edition !== null}
      now={Date.now()}
      onMake={async (days, madeFor) => {
        if (!edition) throw new Error("no edition");
        const reply = await api.makeLink(slug, {
          report_id: edition.id,
          days,
          ...(madeFor !== "" ? { made_for: madeFor } : {}),
        });
        // Not awaited: the code is shown first, whatever the refresh does.
        void refresh();
        return { id: reply.link.id, path: reply.path, code: reply.code };
      }}
      onExtend={async (id) => {
        await api.extendLink(id);
        await refresh();
      }}
      onRevoke={async (id) => {
        await api.revokeLink(id);
        await refresh();
      }}
      onOpenDraft={() => {
        windows.close(`brain:${slug}`);
        void navigate({ to: "/brains/$slug", params: { slug } });
      }}
    />
  );
}

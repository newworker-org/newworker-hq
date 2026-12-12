// Ayarlar inside a Brain (designs/3-brain-settings.md part 4; build plan 6, task S1.1): one reading column of
// blocks. Kimlik shows what the Brain is. Alanlar shows the Brain's sections (GET /api/brains/:slug/sections):
// each with its letter, colour, name and definition; the ones this Brain changed come first, with "Değişti",
// and "Geri al" takes one back to its kind's. Founders and engineers change them; anyone else reads.
//
// Paket ve para, Tehlike bölgesi and each section's subgroups (task S6.1) are their own files (settings/). Not drawn
// yet: Ekipler and Erişim (they wait for reads from plans 2 and 5). Kişiler (C2.3): a founder's invitation, nothing listed. A Brain with nothing changed is a short page.

import type { BrainCard, BrainSectionLine, DataColor, SectionColor } from "@hq/contracts";
import { DATA_COLORS, isClosedLife } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { brainQuery, meQuery, resectionsQuery, sectionsQuery, useAsked } from "../api/queries.js";
import { subgroupCountsQuery } from "../api/subgroups.js";
import { dayOf } from "../ask/format.js";
import { frameKind, PHASE_WORD } from "../frame/kind.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { Menu } from "../ui/parts/Menu.js";
import { Row, RowsLoading } from "../ui/parts/Row.js";
import { Unready } from "../ui/states.js";
import { NotFound } from "./Brain.js";
import { DangerBlock, seesZone } from "./settings/Danger.js";
import { dayText, PackageBlock } from "./settings/Package.js";
import { PeopleBlock } from "./settings/People.js";
import { Resection } from "./settings/Resection.js";
import { refusalWords, wordOf } from "./settings/resectionWords.js";
import { countWords, SubgroupLine, Subgroups } from "./settings/Subgroups.js";

/** The colour words on screen, one per data colour. */
export const COLOUR_WORD: Record<DataColor, string> = {
  "data-1": "Mavi",
  "data-2": "Turuncu",
  "data-3": "Mor",
  "data-4": "Beyaz",
  "data-5": "Yeşil",
  "data-6": "Pembe",
};

/** A section's colour square. Written out whole so Tailwind sees the classes. */
const SQUARE: Record<SectionColor, string> = {
  "data-1": "bg-data-1",
  "data-2": "bg-data-2",
  "data-3": "bg-data-3",
  "data-4": "bg-data-4",
  "data-5": "bg-data-5",
  "data-6": "bg-data-6",
  "grey-4": "bg-grey-4",
  "grey-5": "bg-grey-5",
};

const KIND_WORD: Record<BrainCard["state"], string> = {
  ours: "Kendi şirketimiz",
  customer: "Müşteri",
  prospect: "Aday",
  target: "Hedef",
  sector: "Sektör",
};

/** True when the Brain changed any of the section's three. */
export const changed = (s: BrainSectionLine) => s.own.name || s.own.color || s.own.definition;

/** A colour in the picker, with the sections that already have it: "Mavi · Teslim kullanıyor". */
export function colourChoice(colour: DataColor, others: readonly BrainSectionLine[]): string {
  const taken = others.filter((s) => s.color === colour).map((s) => s.name);
  return taken.length === 0
    ? COLOUR_WORD[colour]
    : `${COLOUR_WORD[colour]} · ${taken.join(", ")} kullanıyor`;
}

/** The changed sections first, each set in screen order. */
export function inOrder(sections: readonly BrainSectionLine[]): BrainSectionLine[] {
  const byPos = [...sections].sort((a, b) => a.pos - b.pos);
  return [...byPos.filter(changed), ...byPos.filter((s) => !changed(s))];
}

/** What a refused change says: what went wrong and what to do. */
export function refusal(code: FailureCode): string {
  if (code === "brain_archived") return "Bu Beyin arşivde. Değiştirmek için önce arşivden çıkarın.";
  if (code === "not_allowed") return "Alanları yalnız kurucular ve mühendisler değiştirebilir.";
  if (code === "bad_request") return "Bu değer kaydedilemez. Adı 60, tanımı 2.000 harfte tutun.";
  return "Kaydedilemedi. Yeniden deneyin.";
}

/**
 * "Değişti · 11.12.2026 · Örnek Kurucu" (contract list 7, line 15): when and by whom, as the read says. A section
 * changed before Geçmiş began has no date: "Değişti" alone. Unchanged, or put back to its default: nothing.
 */
export function changedWord(s: BrainSectionLine): string {
  const own = s.own.name || s.own.color || s.own.definition;
  if (!own) return "";
  if (!s.changed) return "Değişti";
  const day = dayText(dayOf(s.changed.at));
  return s.changed.by ? `Değişti · ${day} · ${s.changed.by.name}` : `Değişti · ${day}`;
}

function Square({ colour }: { colour: SectionColor }) {
  return <i aria-hidden="true" className={`block size-square flex-none ${SQUARE[colour]}`} />;
}

function Block({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid grid-cols-1 gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-head font-medium">{title}</h2>
        {aside && <p className="text-name text-grey-5">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

/** Kimlik: what the Brain is, from its card. Read only here. */
function Identity({ brain }: { brain: BrainCard }) {
  const lines: [string, string][] = [
    // Our own Brain is "newworker" everywhere on screen, as in the bar.
    ["Ad", brain.kind === "own" ? "newworker" : brain.name],
    ["Tür", KIND_WORD[brain.state]],
    ...(brain.sector ? [["Sektör", brain.sector] as [string, string]] : []),
    ...(brain.phase ? [["Aşama", PHASE_WORD[brain.phase]] as [string, string]] : []),
  ];
  return (
    <Block title="Kimlik">
      <dl className="grid grid-cols-[160px_1fr] gap-x-6 gap-y-2">
        {lines.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-grey-5">{label}</dt>
            <dd className="text-paper">{value}</dd>
          </div>
        ))}
      </dl>
    </Block>
  );
}

/** One section unfolded: its definition, and for an editor the three fields, Kaydet and Geri al. */
function SectionDetail({
  slug,
  section,
  others,
  mayEdit,
  founder,
  onDraft,
}: {
  slug: string;
  section: BrainSectionLine;
  /** The Brain's other sections: a colour one of them has is marked in the picker. */
  others: readonly BrainSectionLine[];
  mayEdit: boolean;
  /** Only a founder writes a definition: it becomes a draft (S3.3); name and colour save at once. */
  founder: boolean;
  /** S3.3: a draft of this section's new definition was made; the Alanlar block opens its preview. */
  onDraft: (id: string, code: string) => void;
}) {
  const queries = useQueryClient();
  const [name, setName] = useState(section.name);
  const [colour, setColour] = useState(section.color);
  const [definition, setDefinition] = useState(section.definition ?? "");
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  // The text a draft was made from: Kaydet makes no second draft from the same words.
  const [drafted, setDrafted] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  if (!mayEdit)
    return (
      <p className="line-clamp-3 max-w-[62ch] text-grey-6">
        {section.definition ?? "Bu alanın tanımı henüz yazılmadı."}
      </p>
    );

  const body: { name?: string; color?: DataColor; definition?: string | null } = {};
  if (name.trim() !== section.name) body.name = name.trim();
  if (colour !== section.color) body.color = colour as DataColor;
  // The ruled walk: a changed definition is a draft, and nothing moves until Uygula. It is never saved directly here.
  const definitionNew =
    founder &&
    definition.trim() !== (section.definition ?? "") &&
    definition.trim() !== "" &&
    definition.trim() !== drafted;
  const dirty = Object.keys(body).length > 0 || definitionNew;
  // Geri al for a definition is a draft with the kind's words. A kind with no definition has none to draft, and the
  // section route no longer clears a definition: Geri al then covers name and colour only, and says why.
  const backable = section.own.definition && section.default.definition !== null;
  const stuck = founder && section.own.definition && section.default.definition === null;

  const take = (reply: { sections_version: number; section: BrainSectionLine }) => {
    queries.setQueryData(sectionsQuery(slug).queryKey, (now) =>
      now
        ? {
            sections_version: reply.sections_version,
            sections: now.sections.map((s) => (s.code === reply.section.code ? reply.section : s)),
          }
        : now,
    );
    // The Brain's read and its Map carry the section names and colours too.
    void queries.invalidateQueries({
      queryKey: ["brains", slug],
      predicate: (q) => q.queryKey[2] !== "sections",
    });
    setName(reply.section.name);
    setColour(reply.section.color);
  };
  const run = async (which: "save" | "reset") => {
    if (busy) return;
    if (which === "save" && name.trim() === "") {
      setError("Ad boş kalamaz. Bir ad yazın.");
      return;
    }
    setBusy(which);
    setError(undefined);
    setSaved(false);
    try {
      if (which === "save") {
        if (Object.keys(body).length > 0) take(await api.setSection(slug, section.code, body));
        if (definitionNew) {
          const made = await api.makeResection(slug, {
            definitions: { [section.code]: definition.trim() },
          });
          setDrafted(definition.trim());
          onDraft(made.resection.id, section.code);
        }
      } else {
        // Name and colour go back at once. A founder's definition goes back as a draft with the kind's words (then
        // Önizle); with none to draft, or for an engineer, it is left as it is.
        const back: { name?: null; color?: null } = {};
        if (section.own.name) back.name = null;
        if (section.own.color) back.color = null;
        const toDraft = founder && backable;
        if (Object.keys(back).length > 0) {
          const reply = await api.setSection(slug, section.code, back);
          take(reply);
        }
        if (toDraft) {
          const made = await api.makeResection(slug, {
            definitions: { [section.code]: section.default.definition as string },
          });
          setDefinition(section.default.definition as string);
          setDrafted(section.default.definition as string);
          onDraft(made.resection.id, section.code);
        }
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      // Geri al leaves with the change it took back: the row's own button keeps the focus.
      if (which === "reset")
        box.current
          ?.closest("[data-part='row']")
          ?.querySelector<HTMLElement>("[data-row]")
          ?.focus();
    } catch (e) {
      const word = wordOf(e);
      setError(
        word === "no_change"
          ? "Bu tanım zaten kullanılıyor. Önce tanımı değiştirin."
          : word === "no_price" || word === "no_card" || word === "busy"
            ? refusalWords(word)
            : refusal(failureCode(e)),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={box} className="grid gap-4 pt-2">
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <Field
          label="Ad"
          value={name}
          onChange={setName}
          onSend={() => dirty && void run("save")}
          saved={saved && !dirty}
        />
        {section.us_only ? (
          <p className="flex h-8 items-center gap-2 text-grey-5">
            <Square colour={section.color} />
            Yalnız bizde, gri kalır
          </p>
        ) : (
          <div className="grid gap-1.5">
            <span className="text-name text-grey-5">Renk</span>
            <div className="flex items-center gap-2">
              <Square colour={colour} />
              <Menu
                label={COLOUR_WORD[colour as DataColor] ?? "Renk"}
                items={DATA_COLORS.map((c) => ({
                  label: colourChoice(c, others),
                  current: c === colour,
                  onPick: () => setColour(c),
                }))}
              />
            </div>
          </div>
        )}
      </div>
      {founder ? (
        <Field
          kind="many"
          label="Tanım"
          example={section.default.definition ?? "Bu alana ne girer? İki satırda yazın."}
          value={definition}
          onChange={setDefinition}
        />
      ) : (
        <p className="line-clamp-3 max-w-[62ch] text-grey-6">
          {section.definition ?? "Bu alanın tanımı henüz yazılmadı."}
        </p>
      )}
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button
          kind={dirty ? "main" : "quiet"}
          label="Kaydet"
          loading={busy === "save"}
          onPress={() => dirty && void run("save")}
        />
        {stuck && (
          <p className="text-grey-5">
            Bu alanın türünde tanım yok, tanım geri alınamaz. Değiştirmek için yeni bir tanım yazın.
          </p>
        )}
        {(section.own.name || section.own.color || (founder && backable)) && (
          <Button
            label={`Geri al: ${section.default.name}`}
            loading={busy === "reset"}
            onPress={() => void run("reset")}
          />
        )}
      </div>
    </div>
  );
}

/** Alanlar: the Brain's sections, the changed ones first. */
function Areas({
  slug,
  mayEdit,
  founder,
  closed,
}: {
  slug: string;
  mayEdit: boolean;
  founder: boolean;
  closed: boolean;
}) {
  const asked = useAsked(sectionsQuery(slug));
  const sections = asked.data?.sections;
  // S6.1: each section's subgroup count, at the line in force. A read that fails leaves the counts out.
  const counts = useQuery(subgroupCountsQuery(slug)).data;
  const n = sections?.filter(changed).length ?? 0;
  // S3.3: the draft being previewed, and the letters it changes (their rows say "taslak").
  const [draft, setDraft] = useState<{ id: string; codes: string[] } | null>(null);
  // Leaving and coming back: the newest draft still running or ready is opened again, once; "Vazgeç" is not undone.
  const waiting = useQuery({ ...resectionsQuery(slug), enabled: founder }).data?.resections;
  const dismissed = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (draft !== null || waiting === undefined) return;
    const kept = waiting.find(
      (d) => (d.state === "running" || d.state === "ready") && !dismissed.current.has(d.id),
    );
    if (kept) setDraft({ id: kept.id, codes: kept.codes });
  }, [waiting, draft]);
  // The order is set once a visit, when the sections first come: a save or a Geri al never moves an open row.
  const order = useRef<string[] | null>(null);
  if (sections && order.current === null) order.current = inOrder(sections).map((s) => s.code);
  const rank = (code: string) => {
    const at = order.current?.indexOf(code) ?? -1;
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  return (
    <Block title="Alanlar" aside={n > 0 ? `${n} alan değişti` : undefined}>
      {sections === undefined ? (
        asked.code === null ? (
          <RowsLoading n={8} />
        ) : (
          <Unready asked={asked} />
        )
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {closed && (
            <p className="text-grey-5">
              Bu Beyin kapalı. Alanları değiştirmek için önce arşivden çıkarın.
            </p>
          )}
          <SubgroupLine slug={slug} mayEdit={mayEdit} />
          <div className="border-t border-grey-2">
            {[...sections]
              .sort((a, b) => rank(a.code) - rank(b.code))
              .map((s) => (
                <Row
                  key={s.code}
                  cells={[
                    <span key="name" className="flex w-[200px] items-center gap-3">
                      <Square colour={s.color} />
                      <span className="w-4 flex-none text-grey-5">{s.code}</span>
                      <span className="truncate">{s.name}</span>
                    </span>,
                    <span key="definition" className="text-grey-5">
                      {s.definition ?? "Tanım yok"}
                    </span>,
                    <span key="subgroups" className="whitespace-nowrap text-grey-5">
                      {countWords(counts, s.code)}
                    </span>,
                    <span key="changed" className="whitespace-nowrap">
                      {[draft?.codes.includes(s.code) ? "taslak" : "", changedWord(s)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>,
                  ]}
                  detail={
                    <>
                      <SectionDetail
                        slug={slug}
                        section={s}
                        others={sections.filter((o) => o.code !== s.code)}
                        mayEdit={mayEdit}
                        founder={founder}
                        onDraft={(id, code) => setDraft({ id, codes: [code] })}
                      />
                      <Subgroups slug={slug} code={s.code} mayEdit={mayEdit} />
                    </>
                  }
                />
              ))}
          </div>
          {draft && founder && (
            <Resection
              key={draft.id}
              slug={slug}
              id={draft.id}
              onClose={() => {
                dismissed.current.add(draft.id);
                setDraft(null);
              }}
            />
          )}
        </div>
      )}
    </Block>
  );
}

function SettingsOf({ brain }: { brain: BrainCard }) {
  useTitle(`Ayarlar · ${frameKind(brain) === "own" ? "newworker" : brain.name}`);
  const role = useQuery(meQuery).data?.person.role;
  const editor = role === "founder" || role === "engineer";
  const closed = isClosedLife(brain.life);
  const mayEdit = editor && !closed;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[720px] grid-cols-1 content-start gap-10 px-gutter py-6">
        <H1 className="sr-only">Ayarlar</H1>
        <Identity brain={brain} />
        <Areas
          slug={brain.slug}
          mayEdit={mayEdit}
          founder={mayEdit && role === "founder"}
          closed={editor && closed}
        />
        <Block title="Paket ve para">
          <PackageBlock slug={brain.slug} founder={role === "founder" && !closed} />
        </Block>
        {/* C2.3: a founder's invitation, in a company Brain that is open (settings/People.tsx). */}
        {role === "founder" && brain.kind === "company" && !closed && (
          <Block title="Kişiler">
            <PeopleBlock slug={brain.slug} />
          </Block>
        )}
        {seesZone(role) && (
          <Block title="Tehlike bölgesi">
            <DangerBlock brain={brain} role={role} />
          </Block>
        )}
      </div>
    </div>
  );
}

/** /brains/<slug>/settings */
export function Settings({ slug }: { slug: string }) {
  const asked = useAsked(brainQuery(slug));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return (
      <div className="p-gutter">
        <Unready asked={asked} />
      </div>
    );
  }
  return <SettingsOf key={slug} brain={asked.data.brain} />;
}

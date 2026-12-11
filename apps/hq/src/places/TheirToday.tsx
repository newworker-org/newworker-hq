// Task C2.3: Bugün in a customer's own frame (design page 5, section 4; section 6: "The first screen is the next step,
// never an empty page. No open text bars."). One job: the next step, with one main action. Under it what the Brain
// holds now (each block opens its place), the package as what is used of it (never money), and the newest lines of
// their Geçmiş. Every read is one the service already gives them (auth/face.ts FACE).
//
// The next step, in order:
//   no facts yet, Sahip   invite the team (places/Invite.tsx): the files are read meanwhile
//   no facts yet, Üye     the Brain is being made; the rules can be read meanwhile
//   facts, never asked    "İlk sorunuzu sorun" (C2.4, design page 5 item 8): three questions made from their own files
//                         (GET starters, scrubbed to their areas and their files); a press asks it and opens Sor
//   facts                 open the Brain (the Map): every fact goes to its source

import type { HistoryEntry } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api } from "../api/client.js";
import { brainTeamsQuery, packageQuery, storageQuery, useBrainMap } from "../api/queries.js";
import { useAskIfAny } from "../ask/store.js";
import { Icon } from "../shell/icons.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { Tile } from "../ui/parts/Tile.js";
import { Unready } from "../ui/states.js";
import { dayWord, historySentence } from "./historyWords.js";
import { peopleQuery } from "./Invite.js";
import { seatsLeft } from "./PeopleList.js";
import { share, sizeWords } from "./settings/Package.js";

/** Days to the proof (design page 5, section 6: set per Brain, default 10). No Brain sets it yet. */
export const FIRST_DAYS = 10;

/** The newest Geçmiş lines Bugün shows; the rest are one press away. */
const NEWEST = 5;

export const TODAY = {
  title: "Bugün",
  day: (n: number) => (n <= FIRST_DAYS ? `Gün ${n} / ${FIRST_DAYS}` : `Gün ${n}`),
  dayLabel: "İlk on gün: dosyalarınızdan ilk cevaplara.",
  next: "Sıradaki adım",
  inviteHead: "Ekibinizi davet edin",
  inviteLine: (left: number | null) =>
    `${left === null ? "İş arkadaşlarınızı" : `${left} iş arkadaşınızı daha`} e-postayla çağırabilirsiniz. Dosyalarınız okunurken Beyin burada dolmaya başlar.`,
  inviteGo: "Davet et",
  waitHead: "Beyniniz hazırlanıyor",
  waitLine:
    "İlk dosyalarınız okununca bilgiler burada görünür. O zamana kadar Beyinde neyin nasıl tutulduğunu okuyabilirsiniz.",
  waitGo: "Kuralları açın",
  openHead: (n: number) => `Beyninizde ${n.toLocaleString("tr-TR")} bilgi var`,
  openLine:
    "Haritada açın: her konu bir nokta, her bilgi kendi kaynağına, dosyanızın sayfasına gider.",
  openGo: "Beyni açın",
  askHead: "İlk sorunuzu sorun",
  // The answer names the file it rests on; the page is not in the answer yet, so it is not promised.
  askLine: "Beyniniz dosyalarınızdan cevap verir. Her cevap hangi dosyanızdan geldiğini gösterir.",
  askGo: "Kendi sorunuzu yazın",
  holds: "Beyinde şimdi",
  facts: "Bilgi",
  topics: "Konu",
  holes: "Henüz bilinmeyen",
  teams: "Ekip",
  openMap: "Haritada",
  openTeams: "Ekipler",
  pack: "Paketiniz",
  // The same words and units as our Ayarlar (settings/Package.tsx): one number on both sides.
  storage: (used: string, all: string, share: number) =>
    `Depolama: ${used} / ${all} · %${share} dolu`,
  seats: (n: number) => `${n} kişilik`,
  people: (n: number, seats: number) => `Kişiler: ${n} / ${seats}`,
  since: "Son olanlar",
  none: "Henüz bir şey olmadı. İlk dosyalarınız gelince burada görünür.",
  allHistory: "Geçmiş",
} as const;

/** The day of the package, counted from its first day as day 1 (in the viewer's clock). */
export function dayOfPackage(startsOn: string, now: Date): number {
  const [y, m, d] = startsOn.split("-").map(Number);
  const start = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(1, Math.round((today.getTime() - start.getTime()) / 86_400_000) + 1);
}

export function TheirToday({
  slug,
  role,
  now = new Date(),
}: {
  slug: string;
  role: "owner" | "member";
  now?: Date;
}) {
  useTitle(TODAY.title);
  const navigate = useNavigate();
  const go = (tab: "today" | "teams" | "live" | "rules" | "davet") =>
    void navigate({ to: "/brains/$slug/$tab", params: { slug, tab } });
  const openMap = () => void navigate({ to: "/brains/$slug", params: { slug } });
  // Their frame holds one conversation (door/Frame.tsx); a test may draw Bugün without it.
  const ask = useAskIfAny();
  const openAsk = (question?: string) => {
    if (question !== undefined) ask?.send(question);
    void navigate({ to: "/brains/$slug/$tab", params: { slug, tab: "sor" } });
  };
  const map = useBrainMap(slug);
  const pack = useQuery(packageQuery(slug)).data;
  const storage = useQuery(storageQuery(slug)).data;
  const teams = useQuery(brainTeamsQuery(slug)).data?.teams;
  // Only the Sahip reads who is in (GET /api/c/people); an Üye sees the package's number.
  const crew = useQuery({ ...peopleQuery, enabled: role === "owner" }).data;
  const history = useQuery({
    queryKey: ["history", slug, "newest"],
    queryFn: () => api.history(slug, {}),
  }).data;

  if (map.data === undefined) {
    return (
      <div className="p-gutter">
        {map.code === null ? (
          <PageLoading blocks={["h-8 w-[240px]", "h-[160px] w-[720px]", "h-[72px] w-[720px]"]} />
        ) : (
          <Unready asked={map} />
        )}
      </div>
    );
  }
  const facts = map.data.total.claims;
  const topics =
    map.data.sections.reduce((n, s) => n + (s.things ?? 0), 0) || map.data.things.length;
  // The three questions show until their first conversation (design page 5 item 8).
  const firstQuestions =
    facts > 0 && ask !== null && ask.conversations.length === 0 && ask.turns.length === 0
      ? ask.starters.slice(0, 3)
      : [];
  const step =
    firstQuestions.length > 0
      ? { head: TODAY.askHead, line: TODAY.askLine, go: TODAY.askGo, press: () => openAsk() }
      : facts > 0
        ? { head: TODAY.openHead(facts), line: TODAY.openLine, go: TODAY.openGo, press: openMap }
        : role === "owner"
          ? {
              head: TODAY.inviteHead,
              line: TODAY.inviteLine(crew ? seatsLeft(crew) : null),
              go: TODAY.inviteGo,
              press: () => go("davet"),
            }
          : {
              head: TODAY.waitHead,
              line: TODAY.waitLine,
              go: TODAY.waitGo,
              press: () => go("rules"),
            };
  const day = pack?.package ? dayOfPackage(pack.package.starts_on, now) : null;
  const lines: HistoryEntry[] = history?.entries.slice(0, NEWEST) ?? [];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[1040px] grid-cols-1 content-start gap-8 px-gutter py-6">
        <div className="grid gap-1">
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{TODAY.title}</H1>
          {day !== null && (
            <p className="text-grey-6">
              <span data-day="" className="font-medium text-paper">
                {TODAY.day(day)}
              </span>{" "}
              · {TODAY.dayLabel}
            </p>
          )}
        </div>

        <section
          aria-label={TODAY.next}
          className="grid max-w-[720px] gap-3 border border-grey-2 bg-grey-1 p-6"
        >
          <h2 className="lbl text-grey-5">{TODAY.next}</h2>
          <p className="text-head font-medium">{step.head}</p>
          <p className="leading-normal text-grey-6">{step.line}</p>
          {firstQuestions.length > 0 && (
            <ul data-first-questions="" className="grid border-b border-grey-2">
              {firstQuestions.map((starter) => (
                <li key={starter.text}>
                  <button
                    type="button"
                    onClick={() => openAsk(starter.text)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-3 border-t border-grey-2 px-0.5 py-2.5 text-left text-name text-grey-6 hover:text-paper focus-visible:text-paper"
                  >
                    <span>{starter.text}</span>
                    <Icon name="go" className="group-hover:text-paper" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="pt-2">
            {/* The question rows ask; the button only opens Sor, so it is the plain kind there (C2.4 pictures). */}
            <Button
              kind={firstQuestions.length > 0 ? undefined : "main"}
              label={step.go}
              onPress={step.press}
            />
          </div>
        </section>

        <section aria-label={TODAY.holds} className="grid gap-3">
          <h2 className="lbl text-grey-5">{TODAY.holds}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            <Tile word={TODAY.facts} count={facts} note={TODAY.openMap} onPress={openMap} />
            <Tile word={TODAY.topics} count={topics} note={TODAY.openMap} onPress={openMap} />
            <Tile
              word={TODAY.holes}
              count={map.data.total.holes}
              note={TODAY.openMap}
              onPress={openMap}
            />
            <Tile
              word={TODAY.teams}
              count={teams?.length ?? 0}
              note={TODAY.openTeams}
              onPress={() => go("teams")}
            />
          </div>
        </section>

        <div className="grid grid-cols-1 gap-8 desk:grid-cols-2">
          <section aria-label={TODAY.since} className="grid content-start gap-3">
            <h2 className="lbl text-grey-5">{TODAY.since}</h2>
            {history === undefined ? null : lines.length === 0 ? (
              <p className="text-grey-5">{TODAY.none}</p>
            ) : (
              <ul className="border-t border-grey-2">
                {lines.map((e) => (
                  <li
                    key={e.id}
                    className="grid grid-cols-[96px_1fr] gap-3 border-b border-grey-2 py-2 text-name"
                  >
                    <span className="text-grey-5">{dayWord(e.at)}</span>
                    <span className="truncate text-grey-6">{historySentence(e)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <Button size="S" label={TODAY.allHistory} onPress={() => go("live")} />
            </div>
          </section>

          <section aria-label={TODAY.pack} className="grid content-start gap-3">
            <h2 className="lbl text-grey-5">{TODAY.pack}</h2>
            <ul className="grid gap-2 border-t border-grey-2 pt-3 text-grey-6">
              {storage && (
                <li data-share="">
                  {TODAY.storage(
                    sizeWords(storage.used_bytes),
                    sizeWords(storage.allowance_bytes),
                    share(storage.used_bytes, storage.allowance_bytes),
                  )}
                </li>
              )}
              {crew && crew.seats !== null ? (
                <li>{TODAY.people(crew.people.length, crew.seats)}</li>
              ) : (
                pack?.package?.seats != null && <li>{TODAY.seats(pack.package.seats)}</li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

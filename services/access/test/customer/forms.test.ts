// What the files of a customer must hold (src/customer/forms.ts). Pure. Each line changes one thing in a good file and
// names the fault it must give.

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checksFile,
  claimsFaults,
  claimsFile,
  customerFaults,
  customerFile,
  type Earlier,
  profileFile,
  readForm,
  type SourcesFile,
  sourcesFaults,
  teamFile,
  type VersionFile,
  versionFaults,
} from "../../src/customer/forms.js";
import { FIXTURES, json, version, yaml } from "./sample.js";

// biome-ignore lint/suspicious/noExplicitAny: a test breaks the files on purpose, in ways their types forbid.
type Loose = any;
const changed = (value: unknown, change: (v: Loose) => void): Loose => {
  const copy = structuredClone(value);
  change(copy);
  return copy;
};
const faultsOf = (read: { ok: true } | { ok: false; faults: string[] }) =>
  read.ok ? [] : read.faults;

describe("the list of sites", () => {
  const list = json("sources.json") as SourcesFile;
  const withOpen = (n: number): SourcesFile => ({
    ...list,
    sources: [
      ...list.sources.filter((s) => s.verdict !== "open"),
      ...Array.from({ length: n }, (_, i) => ({
        ...{ host: `ornek-${i}.example`, verdict: "open" as const, read_on: "2026-12-20" },
        ...{ terms: null, says: "Örnek." },
      })),
    ],
  });
  it("may have no more open sites than one search can name, so a run never meets such a list", () => {
    expect(sourcesFaults(withOpen(200), [])).toEqual([]);
    expect(sourcesFaults(withOpen(201), [])).toEqual([
      "sources: 201 sites are open, and one search can name 200 of them",
    ]);
  });
});

describe("a customer's file", () => {
  const good = yaml(join(FIXTURES, "customer.yaml"));
  const check = (file: unknown) => {
    const read = readForm(customerFile, file);
    return read.ok ? customerFaults(read.value) : read.faults;
  };

  it("the example is right", () => expect(check(good)).toEqual([]));

  it.each<[string, (v: Loose) => void, RegExp]>([
    ["a word nobody knows", (v) => (v.logo = "x"), /logo/],
    ["a short name with a capital", (v) => (v.short = "Ornek"), /^short: small letters/],
    ["a short name we keep", (v) => (v.short = "admin"), /^short: this word is kept/],
    ["a time zone that is none", (v) => (v.time_zone = "Örnek/Yer"), /no such time zone/],
    ["the same id twice", (v) => (v.people[0].id = v.id), /used twice/],
    [
      "a duty of a person on the other side",
      (v) => (v.duties[1].person = v.ours[0].id),
      /not on that side/,
    ],
    ["a deputy nobody knows", (v) => (v.duties[0].deputy = v.id), /not on that side/],
    ["a topic twice on one side", (v) => v.duties.push(v.duties[0]), /stands twice/],
    ["nobody of ours for daily", (v) => (v.duties = [v.duties[1]]), /answer for daily/],
    ["no product", (v) => (v.products = []), /^products/],
  ])("%s", (_, change, fault) => {
    expect(check(changed(good, change)).join("\n")).toMatch(fault);
  });
});

describe("a team's file and its profile", () => {
  const searchPage = {
    ...{ key: "news", name: "Örnek Haber", address: "https://haber.example/ara?q={words}" },
  };
  const check = (v: VersionFile) => {
    const team = readForm(teamFile, v.team);
    const profile = readForm(profileFile, v.profile);
    if (!team.ok || !profile.ok) return [...faultsOf(team), ...faultsOf(profile)];
    return versionFaults({
      team: team.value,
      profile: profile.value,
      instructions: v.instructions,
    });
  };

  it("the example is right", () => expect(check(version())).toEqual([]));
  it("may name the search pages an agent can open with words of its own", () =>
    expect(check(changed(version(), (v) => (v.team.search_pages = [searchPage])))).toEqual([]));

  it.each<[string, (v: Loose) => void, RegExp]>([
    ["a word nobody knows", (v) => (v.team.colour = "blue"), /colour/],
    ["parts that are not 100", (v) => (v.team.score[1].points = 39), /add up to 99, not 100/],
    [
      "signals that are not their part",
      (v) => (v.team.score[0].signals[0].full.points = 41),
      /add up to 61/,
    ],
    [
      "half as good as full",
      (v) => (v.team.score[0].signals[0].half.points = 40),
      /half has as many/,
    ],
    [
      "an answer only an agent can give, where nobody else is asked",
      (v) => (v.team.score[0].signals[0].half.agent_only = true),
      /signal steady: agent_only belongs to a signal with a customer_question/,
    ],
    [
      "no answer left that says yes",
      (v) => (v.team.score[1].signals[1].full.agent_only = true),
      /agent_only/,
    ],
    ["points for none", (v) => (v.team.score[0].signals[0].none.points = 5), /none is always 0/],
    ["a key twice", (v) => v.team.questions.push(v.team.questions[0]), /"owner" stands twice/],
    [
      "a question for a part that is none",
      (v) => (v.team.questions[0].part = "x"),
      /no file part "x"/,
    ],
    [
      "a question with a source that is none",
      (v) => (v.team.questions[0].sources = ["x"]),
      /no source "x"/,
    ],
    ["a question that feeds nothing real", (v) => (v.team.questions[0].feeds = ["x"]), /feeds "x"/],
    [
      "a signal nobody can answer",
      (v) => (v.team.questions[4].feeds = []),
      /signal backup_plant: no question/,
    ],
    [
      "a signal that falls with one that is none",
      (v) => (v.team.score[1].signals[0].falls_with = "x"),
      /signal recent_change: there is no signal "x"/,
    ],
    [
      "a signal that falls with itself",
      (v) => (v.team.score[1].signals[0].falls_with = "recent_change"),
      /signal recent_change: it can't fall with itself/,
    ],
    [
      "a signal that falls and has no event",
      (v) => (v.team.score[0].signals[0].falls_with = "recent_change"),
      /signal steady: falls_with belongs to a signal with events/,
    ],
    [
      "a signal that falls with one that falls itself",
      (v) => {
        v.team.score[1].signals[0].falls_with = "steady";
        v.team.score[0].signals[0].events = ["price_rise"];
        v.team.score[0].signals[0].falls_with = "backup_plant";
      },
      /signal recent_change: "steady" falls with another itself/,
    ],
    [
      "two that fall together and never speak of the same event",
      (v) => (v.team.score[1].signals[0].falls_with = "our_share"),
      /signal recent_change: no question feeds it and "our_share", so they never name the same event/,
    ],
    [
      "a signal that takes names from a question that is none",
      (v) => (v.team.score[1].signals[1].names_from = ["x"]),
      /signal our_share: there is no question "x"/,
    ],
    [
      "names under a question nobody is asked",
      (v) => (v.team.score[1].signals[0].names_from = ["owner"]),
      /signal recent_change: names_from belongs to a signal with a customer_question/,
    ],
    [
      "a signal with an event that is none",
      (v) => (v.team.score[1].signals[0].events = ["x"]),
      /no event "x"/,
    ],
    [
      "a question about something else than people",
      (v) => (v.team.questions[0].about = "money"),
      /about/,
    ],
    [
      "an active rule without its number",
      (v) => (v.team.stop_rules[1].active = true),
      /nobody told us "smallest_order"/,
    ],
    [
      "a rule whose number has no line",
      (v) => delete v.profile.values.smallest_order,
      /has no value "smallest_order"/,
    ],
    [
      "an active rule nobody answers",
      (v) => (v.team.questions[3].feeds = ["steady"]),
      /bankrupt: it is active, but no question/,
    ],
    [
      "a rule for a mode that is none",
      (v) => (v.team.stop_rules[0].modes.x = "stop"),
      /no mode "x"/,
    ],
    [
      "a rule with an event that is none",
      (v) => (v.team.stop_rules[0].events = ["x"]),
      /stop_rules.bankrupt: there is no event "x"/,
    ],
    [
      "a rule answered from a list that only warns",
      (v) => (v.team.stop_rules[2].modes.one = "warn"),
      /never_contact: a name on a list stops or asks, it can't only warn/,
    ],
    [
      "an open state without a next step",
      (v) => delete v.team.states[1].next,
      /reading: an open state needs/,
    ],
    [
      "a closed state with one",
      (v) => (v.team.states[6].days = 1),
      /closed: a closed state has no/,
    ],
    [
      "a waiting state that waits for nobody",
      (v) => delete v.team.states[4].waits_for,
      /says whom it waits for/,
    ],
    [
      "one for the customer that asks nothing",
      (v) => delete v.team.states[2].asks,
      /says what it asks/,
    ],
    ["an owner who is no agent", (v) => (v.team.states[0].owner = { agent: "x" }), /no agent "x"/],
    ["a move to nowhere", (v) => v.team.moves.new.push("x"), /moves.new: there is no state "x"/],
    [
      "a start that is not new",
      (v) => (v.team.flow.start = "reading"),
      /must be a state of the kind new/,
    ],
    [
      "a score that closes a case",
      (v) => (v.team.flow.card.under_line = "closed"),
      /Only stopped closes/,
    ],
    [
      "a stop that does not close",
      (v) => (v.team.flow.file.stopped.state = "later"),
      /must be a closed one/,
    ],
    [
      "a stop with another result",
      (v) => (v.team.flow.file.stopped.result = "kept"),
      /of the kind stopped/,
    ],
    [
      "a decision straight after the quick score",
      (v) => (v.team.flow.card.passed = "to_decide"),
      /asks for a decision/,
    ],
    [
      "a mode's way to nowhere",
      (v) => (v.team.flow.modes.one.file.under_line = "x"),
      /flow.modes.one.file: there is no state/,
    ],
    [
      "a profile of another team",
      (v) => (v.profile.team = "ornek-baska"),
      /is for the team "ornek-baska"/,
    ],
    ["confirmed by nobody", (v) => (v.profile.lines[0].status = "confirmed"), /needs confirmed_by/],
    [
      "an agent without instructions",
      (v) => (v.instructions["checker.md"] = " "),
      /checker.md is missing or empty/,
    ],
    [
      "an opening line with the key of a part",
      (v) => (v.team.front.opening[0].key = "who"),
      /front.opening: "who" is a part of the file already/,
    ],
    [
      "an opening line twice",
      (v) => (v.team.front.opening[1].key = "idea"),
      /front.opening: "idea" stands twice/,
    ],
    [
      "a contact from a question that is none",
      (v) => (v.team.front.contact.questions = ["x"]),
      /front.contact: there is no question "x"/,
    ],
    [
      "a first sentence from a line the writer isn't asked for",
      (v) => (v.team.front.reason = { line: "x", questions: ["owner"] }),
      /front.reason: there is no opening line "x"/,
    ],
    [
      "a first sentence from a question that is none",
      (v) => (v.team.front.reason = { line: "idea", questions: ["x"] }),
      /front.reason: there is no question "x"/,
    ],
    [
      "a why now that is no part of the file",
      (v) => (v.team.front.now = "x"),
      /front.now: there is no file part "x"/,
    ],
    [
      "whom to call with a part that is none",
      (v) => (v.team.front.contact.part = "x"),
      /front.contact: there is no file part "x"/,
    ],
    [
      "one part of the file under two headings",
      (v) => {
        v.team.front.now = "now";
        v.team.front.contact.part = "now";
      },
      /front.contact: "now" stands under why now already/,
    ],
    [
      "a front rule that is no stop rule",
      (v) => (v.team.front.rules.rules = ["x"]),
      /front.rules: there is no stop rule "x"/,
    ],
    [
      "a front rule that is switched off",
      (v) => (v.team.front.rules.rules = ["too_small"]),
      /front.rules: "too_small" is switched off/,
    ],
    [
      "a question with the name of a reading",
      (v) => (v.team.questions[0].key = "reading_who"),
      /questions.reading_who: "reading_" is kept for the writer/,
    ],
    [
      "a search page twice",
      (v) => (v.team.search_pages = [searchPage, searchPage]),
      /search_pages: "news" stands twice/,
    ],
    [
      "a search page on a site the team never opens",
      (v) =>
        (v.team.search_pages = [{ ...searchPage, address: "https://www.linkedin.com/?s={words}" }]),
      /search_pages.news: www.linkedin.com is closed/,
    ],
    [
      "a search page with no place for the words",
      (v) => (v.team.search_pages = [{ ...searchPage, address: "https://haber.example/ara" }]),
      /search_pages.0.address: .*\{words\} once, after the site/,
    ],
    [
      "a search page whose site is made of the words",
      (v) => (v.team.search_pages = [{ ...searchPage, address: "https://{words}.example/" }]),
      /search_pages.0.address: .*\{words\} once, after the site/,
    ],
  ])("%s", (_, change, fault) => {
    expect(check(changed(version(), change)).join("\n")).toMatch(fault);
  });
});

describe("a researcher's file", () => {
  const good = json("claims.json");
  const check = (file: unknown, v = version(), answered: string[] = []) => {
    const read = readForm(claimsFile, file);
    return read.ok ? claimsFaults(read.value, v, new Set(answered)) : read.faults;
  };

  it("the example is right", () => expect(check(good)).toEqual([]));

  it.each<[string, string, string]>([
    ["two hours apart on the clock, twelve minutes in truth", "2026-12-25T07:12:00Z", ""],
    ["later on the clock, before the start in truth", "2026-12-25T10:30:00+04:00", "ended before"],
  ])("times are moments: %s", (_, ended, fault) => {
    const file = changed(good, (v) => {
      v.work.ended_at = ended;
      for (const c of v.claims) c.read_at = "2026-12-25T10:00:00+03:00";
      if (fault) for (const c of v.claims) c.read_at = "2026-12-25T09:00:00+03:00";
    });
    expect(check(file).join("\n")).toMatch(fault ? /^work: it ended before it started$/ : /^$/);
  });

  it("an answer may rest on a claim that is in the case already, by its number", () => {
    const [signal] = good.signals as Loose[];
    const question = good.claims.find((x: Loose) => x.key === signal.claims[0]).question;
    const other = version().team.questions.find((q) => !q.feeds.includes(signal.signal))?.key;
    const file = changed(good, (v) => (v.signals[0].claims = [12]));
    const faults = (had: [number, string][]) => {
      const before = had.map(
        ([no, question]) => [no, { question, mark: "sourced", absent: false }] as const,
      );
      const read = readForm(claimsFile, file);
      return read.ok
        ? claimsFaults(read.value, version(), new Set(), new Map(before))
        : read.faults;
    };
    expect(faults([[12, question]])).toEqual([]);
    expect(faults([])).toEqual([`signal ${signal.signal}: there is no claim 12 in this case`]);
    expect(faults([[12, other ?? ""]])[0]).toMatch(/claim 12 answers ".*", which says nothing/);
  });

  it("only a claim that names somebody needs the label", () => {
    const nobody = changed(good, (v) => {
      v.claims[4] = { ...v.claims[3], key: "e", question: "buyer" };
      v.ties = [];
    });
    expect(check(nobody)).toEqual([]);
  });

  it("any claim may say what was searched for", () => {
    const words = changed(good, (v) => {
      for (const c of v.claims) c.searched = ["Örnek Ambalaj zam", "cam kavanoz fiyat"];
    });
    expect(check(words)).toEqual([]);
  });

  // claims: 0 sourced, 1 sourced with an event, 2 absent, 3 unknown, 4 guess
  it.each<[string, (v: Loose) => void, RegExp]>([
    ["an agent the team has not", (v) => (v.by.agent = "painter"), /no agent "painter"/],
    [
      "work that ended before it began",
      (v) => (v.work.ended_at = "2026-12-25T09:00:00+03:00"),
      /ended before/,
    ],
    [
      "a question that is none",
      (v) => (v.claims[0].question = "x"),
      /claim a: there is no question/,
    ],
    [
      "a sourced claim without its words",
      (v) => delete v.claims[0].quote,
      /claim a: sourced needs/,
    ],
    [
      "an event without its day",
      (v) => delete v.claims[1].happened_on,
      /claim b: an event needs its day/,
    ],
    ["an event that is none", (v) => (v.claims[1].event = "x"), /no event "x"/],
    [
      "not there, but a page refused",
      (v) => (v.claims[2].looked_at[0].opened = "refused"),
      /unknown, not absent/,
    ],
    [
      "not there, but nowhere looked",
      (v) => delete v.claims[2].looked_at,
      /absent needs looked_at/,
    ],
    [
      "a guess marked as not there",
      (v) => (v.claims[4].absent = true),
      /only a sourced claim can be absent/,
    ],
    ["a guess that rests on nothing", (v) => delete v.claims[4].basis, /a guess needs its basis/],
    ["unknown, but nowhere looked", (v) => delete v.claims[3].looked_at, /unknown needs looked_at/],
    ["unknown with a value", (v) => (v.claims[3].value = "2"), /unknown has no value/],
    [
      "a closed host",
      (v) => (v.claims[0].source.address = "https://www.instagram.com/ornek"),
      /closed to us/,
    ],
    [
      "a closed host among the pages",
      (v) => (v.claims[3].looked_at[0].address = "https://linkedin.com/x"),
      /closed to us/,
    ],
    [
      "an address that is none",
      (v) => (v.claims[0].source.address = "ornek.example"),
      /source.address/,
    ],
    ["a search for nothing", (v) => (v.claims[3].searched = []), /claims.3.searched/],
    ["a search without words", (v) => (v.claims[3].searched = [" "]), /claims.3.searched.0/],
    [
      "more than twenty searches",
      (v) => (v.claims[3].searched = Array(21).fill("Örnek")),
      /claims.3.searched/,
    ],
    ["a tie to nothing", (v) => (v.ties[0].to = "x"), /ties: there is no claim "x"/],
    ["a claim tied to itself", (v) => (v.ties[0].to = "e"), /tied to itself/],
    ["a signal that is none", (v) => (v.signals[0].signal = "x"), /no signal "x"/],
    [
      "half where there is none",
      (v) => (v.signals[1].answer = "half"),
      /backup_plant: it has no half/,
    ],
    ["a signal answered twice", (v) => v.signals.push(v.signals[0]), /"steady" stands twice/],
    ["a rule that is none", (v) => (v.stops[0].rule = "x"), /no stop rule "x"/],
    [
      "points on a claim that answers another question",
      (v) => (v.signals[0].claims = ["a"]),
      /signal steady: claim "a" answers "owner", which says nothing about it/,
    ],
    [
      "one claim of two that answers another question",
      (v) => (v.signals[0].claims = ["c", "b"]),
      /signal steady: claim "b" answers "changed"/,
    ],
    [
      "a stop rule on a claim that answers another question",
      (v) => (v.stops[0].claims = ["a"]),
      /stop bankrupt: claim "a" answers "owner"/,
    ],
    [
      "a page read after the work ended",
      (v) => (v.claims[0].read_at = "2026-12-25T10:12:01+03:00"),
      /claim a: read_at is later than the end of the work/,
    ],
    ["points given by the agent", (v) => (v.signals[0].points = 40), /points/],
    [
      "a claim about a person without a label",
      (v) => delete v.claims[4].about_person,
      /claim e: this question is about people/,
    ],
    [
      "a must question left out",
      (v) => (v.claims = v.claims.filter((c: Loose) => c.question !== "changed")),
      /question changed: no claim/,
    ],
  ])("%s", (_, change, fault) => {
    expect(check(changed(good, change)).join("\n")).toMatch(fault);
  });

  describe("a person's name without their label", () => {
    const NAME = "Örnek Kişioğlu";
    /** The buyer is found, with the label p1, and claim a says something else. */
    const found = (change: (a: Loose) => void, name = NAME) =>
      changed(good, (v) => {
        const [a, , , , e] = v.claims;
        Object.assign(e, {
          mark: "sourced",
          value: name,
          basis: null,
          text: `Satışı ${name} yürütüyor.`,
        });
        Object.assign(e, { quote: `Satış müdürü ${name}`, source: { ...a.source } });
        change(a);
      });
    const fault =
      'claim a: a person\'s name stands in it, so it needs their label: about_person "p1"';

    it.each<[string, (a: Loose) => void]>([
      ["in its text", (a) => (a.text = `Örnek Holding'in başkanı ${NAME}'nun ağabeyi.`)],
      ["in its value", (a) => (a.value = NAME)],
      ["in its quote", (a) => (a.quote = "ÖRNEK KİŞİOĞLU: Holding çatısı altındayız.")],
      ["in the title of its page", (a) => (a.source.title = `${NAME} ile söyleşi`)],
      [
        "in the address of its page",
        (a) => (a.source.address = "https://ornek-dergi.example/ornek-kisioglu-ile-soylesi"),
      ],
    ])("is refused %s", (_, change) => {
      expect(check(found(change))).toEqual([fault]);
      const labelled = found((a) => {
        change(a);
        a.about_person = "p1";
      });
      expect(check(labelled)).toEqual([]);
    });

    it("is refused in a guess's basis too", () => {
      const file = found((a) => {
        Object.assign(a, { mark: "guess", quote: null, source: null, basis: `${NAME} öyle dedi.` });
      });
      expect(check(file)).toEqual([fault]);
    });

    it("counts only whole, not where the agent looked, and not when it is the brand's own name", () => {
      // Many a surname is a brand too.
      expect(check(found((a) => (a.text = "Kişioğlu Holding'e ait.")))).toEqual([]);
      const looked = [{ address: "https://ornek-dergi.example/ornek-kisioglu", opened: "content" }];
      expect(check(found((a) => (a.looked_at = looked)))).toEqual([]);
      const brand = (address: string) =>
        changed(
          found((a) => (a.text = `${NAME} cam kavanoz üretiyor.`)),
          (v) => (v.case = address),
        );
      expect(check(brand("https://ornekkisioglu.example"))).toEqual([]);
      expect(check(brand("Örnek Kişioğlu Tasarım"))).toEqual([]);
    });

    it("counts from an answer to a question about people first: what else has their label may be an agency", () => {
      const file = found((a) => {
        Object.assign(a, { about_person: "p1", value: "Örnek Ajans" });
      });
      const more = changed(file, (v) => (v.claims[1].text = "Örnek Ajans kampanyayı yaptı."));
      expect(check(more)).toEqual([]);
      // Also when the person was named earlier in the case.
      const later = changed(good, (v) => {
        Object.assign(v.claims[0], { about_person: "p2", value: "Örnek Ajans" });
        v.claims[1].text = "Örnek Ajans kampanyayı yaptı.";
      });
      const known = { people: [{ label: "p2", name: NAME }], company: [] };
      const file2 = claimsFile.parse(later);
      expect(claimsFaults(file2, version(), new Set(), new Map(), known)).toEqual([]);
    });

    it("counts from any other answer when it is the one name their label has: the face of a rival's film", () => {
      const face = (...values: string[]) =>
        changed(good, (v) => {
          const more = values.map((value, i) => ({
            ...v.claims[0],
            ...{ key: `x${i}`, about_person: "p7", value, text: "Rakibin filmini anlatıyor." },
          }));
          v.claims[1].text = `Örnek Rakip filmini ${NAME} ile çekti.`;
          v.claims.push(...more);
        });
      const said = fault.replace("claim a", "claim b").replace("p1", "p7");
      expect(check(face("Örnek", NAME))).toEqual([said]);
      expect(check(face(`${NAME}, oyuncu`, NAME))).toEqual([said]);
      // Two names under one label: code can't tell which one is the person's.
      expect(check(face("Örnek Rakip", NAME))).toEqual([]);
    });

    it("is known from the claims the case has already", () => {
      const file = claimsFile.parse(
        changed(good, (v) => (v.claims[0].text = `Örnek Holding'in başkanı ${NAME}.`)),
      );
      const known = (company: string[]) =>
        claimsFaults(file, version(), new Set(), new Map(), {
          ...{ people: [{ label: "p2", name: NAME }], company },
        });
      expect(known([])).toEqual([fault.replace("p1", "p2")]);
      expect(known(["Örnek Kişioğlu"])).toEqual([]);
    });
  });

  it("a must question answered earlier need not be handed in again", () => {
    const less = changed(good, (v) => {
      v.claims = v.claims.filter((c: Loose) => c.question !== "changed");
      v.signals = v.signals.filter((s: Loose) => s.signal !== "recent_change");
    });
    expect(check(less, version(), ["changed"])).toEqual([]);
  });

  it("a question of a deeper look is not asked in a quick one", () => {
    const v = version();
    for (const q of v.team.questions) if (q.key === "second_plant") q.must = true;
    const less = changed(good, (f) => {
      f.claims = f.claims.filter((c: Loose) => c.question !== "second_plant");
      f.signals = f.signals.filter((s: Loose) => s.signal !== "backup_plant");
    });
    expect(check(less, v)).toEqual([]);
    expect(check({ ...less, depth: "standard" }, v).join()).toMatch(
      /question second_plant: no claim/,
    );
  });
});

describe("a stop rule only a person may look up", () => {
  const { team, ...rest } = version();
  const looked = structuredClone(team);
  for (const r of looked.stop_rules)
    if (r.key === "bankrupt") r.look_up = "https://ornek-ilan.example";
  const NOT_PROVEN =
    "stop bankrupt: only a person may say no to it, after looking it up. A no of yours needs a claim with a page that says why the rule can't meet this brand. Otherwise it is unknown";
  /** The rule answered on the claim about trouble, and on one the case has already. */
  const faults = (
    answer: "yes" | "no" | "unknown",
    claim: Partial<Earlier> = {},
    earlier?: Partial<Earlier>,
  ) => {
    const file = claimsFile.parse(json("claims.json"));
    const stop = file.stops.find((s) => s.rule === "bankrupt");
    if (stop) Object.assign(stop, { answer, claims: earlier ? [7] : stop.claims });
    for (const c of file.claims) if (stop?.claims.includes(c.key)) Object.assign(c, claim);
    const it = { question: "trouble", mark: "sourced", absent: false, ...earlier } as const;
    return claimsFaults(file, { ...rest, team: looked }, new Set(), new Map([[7, it]])).filter(
      (f) => f.startsWith("stop "),
    );
  };

  it("takes an agent's yes and unknown, and a no only with a page that says something", () => {
    expect(faults("yes")).toEqual([]);
    expect(faults("unknown")).toEqual([]);
    expect(faults("no", { absent: false })).toEqual([]);
    // "We saw nothing there" is what only the official list can say.
    expect(faults("no", { absent: true })).toEqual([NOT_PROVEN]);
    expect(faults("no", { mark: "guess", absent: false })).toEqual([NOT_PROVEN]);
    expect(faults("no", { mark: "unknown", absent: false })).toEqual([NOT_PROVEN]);
  });

  it("takes that no also on a claim the case has already", () => {
    expect(faults("no", {}, {})).toEqual([]);
    expect(faults("no", {}, { absent: true })).toEqual([NOT_PROVEN]);
    expect(faults("no", {}, { mark: "guess" })).toEqual([NOT_PROVEN]);
  });

  it("needs no question that feeds it, because nobody of ours can find out", () => {
    const alone = structuredClone(looked);
    for (const q of alone.questions) q.feeds = q.feeds.filter((f) => f !== "bankrupt");
    expect(versionFaults({ ...rest, team: alone })).toEqual([]);
  });

  it("is never one that code answers from a list", () => {
    const both = structuredClone(looked);
    for (const r of both.stop_rules) if (r.list) r.look_up = "https://ornek-ilan.example";
    expect(versionFaults({ ...rest, team: both }).join()).toMatch(
      /stop_rules.never_contact: code answers it from a list, so nobody looks it up/,
    );
  });
});

describe("a stop rule that only warns", () => {
  it("is one more word for a mode, and may take the events a signal takes", () => {
    const v = version();
    const file = structuredClone(v.team);
    Object.assign(file.stop_rules[0] ?? {}, { events: ["new_owner"], modes: { one: "warn" } });
    const read = teamFile.parse(file);
    expect(versionFaults({ ...v, team: read })).toEqual([]);
    expect(read.stop_rules[0]).toMatchObject({ events: ["new_owner"], modes: { one: "warn" } });
  });

  it("leaves a version that doesn't use it as it was, so its id stays", () => {
    const read = teamFile.parse(version().team);
    expect(read.stop_rules.some((r) => "events" in r)).toBe(false);
    expect(read.words).not.toHaveProperty("verdict.too_little_known");
  });

  it("a team may name the second ending under the line", () => {
    const { team } = version();
    const verdict = { passed: "a", one_answer: "b", under_line: "c", stopped: "d" };
    const said = { ...verdict, too_little_known: "e" };
    for (const words of [verdict, said])
      expect(
        teamFile.parse({ ...team, words: { ...team.words, verdict: words } }).words.verdict,
      ).toEqual(words);
  });
});

describe("a checker's file", () => {
  const good = json("checks.json");
  it("the example is right", () => expect(faultsOf(readForm(checksFile, good))).toEqual([]));
  it.each<[string, (v: Loose) => void, RegExp]>([
    ["a verdict that is none", (v) => (v.checks[0].verdict = "maybe"), /verdict/],
    ["a claim mended on the way", (v) => (v.checks[0].text = "Örnek"), /text/],
    ["nothing seen", (v) => (v.checks[0].saw = " "), /saw/],
  ])("%s", (_, change, fault) => {
    expect(faultsOf(readForm(checksFile, changed(good, change))).join("\n")).toMatch(fault);
  });
});

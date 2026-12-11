// The pace (design 1, parts 10.5 and 10.10) against a recorded round replayed at its real times. The round is made
// up here: "Örnek Lojistik" on invented hosts, with a quiet start, a steady middle and one burst of 90 facts.

import { describe, expect, it } from "vitest";
import {
  BIRTH_GAP_MS,
  flightMs,
  GROUP_MOST,
  GROUP_OVER,
  glideMs,
  lineMs,
  MOST_IN_FLIGHT,
  Pace,
  type PaceEvent,
} from "./pace.js";

type Ev = PaceEvent & { at: number };

const HOSTS = [
  "orneklojistik.com.tr",
  "ornek-haber.com.tr",
  "ornek-ekonomi.com",
  "ornek-sicil.gov.tr",
];

/** A recorded round: 2 topics a minute, a fact every 1.5 s, a link now and then, verdicts, and a burst at 3 min. */
export function recordedRound(): Ev[] {
  const out: Ev[] = [];
  let seq = 0;
  const add = (e: Omit<Ev, "seq">) => out.push({ ...e, seq: String(++seq) });
  const topics: string[] = [];
  for (let t = 0; t < 300_000; t += 1_500) {
    if (t % 30_000 === 0) {
      const id = `topic-${topics.length + 1}`;
      topics.push(id);
      add({ at: t, kind: "topic", host: null, topic_id: id });
    }
    const topic = topics[(t / 1_500) % topics.length] as string;
    add({
      at: t,
      kind: "fact",
      host: HOSTS[(t / 1_500) % HOSTS.length] as string,
      topic_id: topic,
    });
    if (t % 12_000 === 0 && topics.length > 1)
      add({ at: t, kind: "link", host: null, topic_id: topics[0] as string });
    if (t % 9_000 === 0)
      add({
        at: t + 400,
        kind: t % 27_000 === 0 ? "thrown" : "passed",
        host: null,
        topic_id: topic,
      });
  }
  // The burst: 90 facts in one answer, two sites and two topics.
  for (let i = 0; i < 90; i++)
    add({
      at: 180_000,
      kind: "fact",
      host: HOSTS[i < 50 ? 0 : 1] as string,
      topic_id: topics[i < 70 ? 0 : 1] as string,
    });
  return out.sort((a, b) => a.at - b.at || Number(a.seq) - Number(b.seq));
}

/** Replays the round through the pace, frame by frame, as the layer would: births fly and land. */
function replay(round: Ev[], frameMs = 16) {
  const pace = new Pace<Ev>();
  const births: number[] = [];
  const landing: { id: string; at: number; facts: number }[] = [];
  let landedFacts = 0;
  let mostInFlight = 0;
  const released: Ev[] = [];
  let next = 0;
  const end = (round[round.length - 1]?.at ?? 0) + 120_000;
  for (let now = 0; now <= end; now += frameMs) {
    const due: Ev[] = [];
    // The feed is asked every 2 s: what was written since comes in one answer.
    if (now % 2_000 < frameMs)
      while (next < round.length && (round[next] as Ev).at <= now) due.push(round[next++] as Ev);
    if (due.length) pace.push(due);
    for (const l of landing.filter((x) => x.at <= now)) {
      pace.land(l.id);
      landedFacts += l.facts;
    }
    landing.splice(0, landing.length, ...landing.filter((x) => x.at > now));
    for (const b of pace.births(now)) {
      births.push(now);
      landing.push({ id: b.id, at: now + flightMs(300), facts: b.facts.length });
    }
    mostInFlight = Math.max(mostInFlight, pace.inFlight);
    released.push(...pace.release());
  }
  return { births, landedFacts, mostInFlight, released, pace };
}

describe("the pace of the pops", () => {
  it("starts no more than four births in any second, and keeps at most six in the air", () => {
    const { births, mostInFlight } = replay(recordedRound());
    for (let i = 4; i < births.length; i++)
      expect((births[i] as number) - (births[i - 4] as number)).toBeGreaterThanOrEqual(1_000);
    for (let i = 1; i < births.length; i++)
      expect((births[i] as number) - (births[i - 1] as number)).toBeGreaterThanOrEqual(
        BIRTH_GAP_MS,
      );
    expect(mostInFlight).toBeLessThanOrEqual(MOST_IN_FLIGHT);
  });

  it("lands as many facts as the feed wrote, and lets out every link and verdict once", () => {
    const round = recordedRound();
    const { landedFacts, released, pace } = replay(round);
    expect(landedFacts).toBe(round.filter((e) => e.kind === "fact").length);
    expect(released.filter((e) => e.kind === "link")).toHaveLength(
      round.filter((e) => e.kind === "link").length,
    );
    expect(released.map((e) => e.seq)).toEqual(
      round.filter((e) => e.kind !== "fact").map((e) => e.seq),
    );
    expect(pace.waiting).toBe(0);
  });

  it("folds a burst past 40 into groups of one site and topic, up to 10, and skips nothing", () => {
    const pace = new Pace<Ev>();
    const burst = recordedRound().filter((e) => e.at === 180_000 && e.kind === "fact");
    pace.push(burst);
    expect(pace.waiting).toBe(burst.length);
    const groups: number[] = [];
    for (let now = 0; pace.waiting > 0; now += BIRTH_GAP_MS) {
      for (const b of pace.births(now)) {
        groups.push(b.facts.length);
        expect(new Set(b.facts.map((f) => `${f.host} ${f.topic_id}`)).size).toBe(1);
        pace.land(b.id);
      }
    }
    expect(groups.slice(0, GROUP_OVER).every((n) => n === 1)).toBe(true);
    expect(groups.slice(GROUP_OVER).every((n) => n <= GROUP_MOST)).toBe(true);
    expect(groups.slice(GROUP_OVER).some((n) => n > 1)).toBe(true);
    expect(groups.reduce((a, b) => a + b, 0)).toBe(burst.length);
  });

  it("holds a link until the facts written before it have landed", () => {
    const pace = new Pace<Ev>();
    pace.push([
      { seq: "1", at: 0, kind: "fact", host: "a", topic_id: "t1" },
      { seq: "2", at: 0, kind: "fact", host: "a", topic_id: "t2" },
      { seq: "3", at: 0, kind: "link", host: null, topic_id: "t1" },
    ]);
    const first = pace.births(0)[0];
    expect(pace.release()).toEqual([]);
    pace.land(first?.id ?? "");
    const second = pace.births(BIRTH_GAP_MS)[0];
    expect(pace.release()).toEqual([]);
    pace.land(second?.id ?? "");
    expect(pace.release().map((e) => e.seq)).toEqual(["3"]);
  });

  it("times the glide and the line as 10.4 says", () => {
    expect(glideMs(0)).toBe(500);
    expect(glideMs(400)).toBe(620);
    expect(glideMs(2_000)).toBe(900);
    expect(lineMs(0)).toBe(350);
    expect(lineMs(500)).toBe(500);
    expect(lineMs(5_000)).toBe(700);
  });
});

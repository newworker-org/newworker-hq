// The sample answers of the customer's hub are what the shapes say, and hold together: the windows job draws from them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  HUB_ACTS,
  hubAnswerApprovalBody,
  hubAnswerDateBody,
  hubDocuments,
  hubFile,
  hubFrame,
  hubHome,
  hubMeeting,
  hubMeetings,
  hubPeople,
  hubPlan,
  hubRequest,
  hubRequests,
  hubResults,
  hubStage,
} from "../src/index.js";

const byNo = <T extends z.ZodType>(one: T) => z.record(z.string().regex(/^[1-9][0-9]*$/), one);
const screens = z.strictObject({
  frame: hubFrame,
  home: hubHome,
  plan: hubPlan,
  stage: byNo(hubStage),
  meetings: hubMeetings,
  meeting: byNo(hubMeeting),
  requests: hubRequests,
  request: byNo(hubRequest),
  documents: hubDocuments,
  people: hubPeople,
  results: hubResults,
});
const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../samples/hub/screens/${name}.json`, import.meta.url), "utf8"));

describe.each(["ornek-ajans", "ornek-uretim"])("the sample answers of %s", (name) => {
  const s = screens.parse(read(name));

  it("say nothing the shapes do not know", () => {
    // zod leaves unknown fields out, so what was parsed is the whole file again.
    expect(s).toEqual(read(name));
  });

  it("have every window that a list, a wait or a line of news opens", () => {
    const stages = s.home.products.flatMap((p) => p.stages);
    expect(Object.keys(s.stage).map(Number)).toEqual(stages.map((x) => x.no));
    expect(Object.keys(s.meeting).length).toBe(s.meetings.meetings.length);
    expect(Object.keys(s.request).length).toBe(s.requests.requests.length);
    const known = {
      stage: Object.keys(s.stage),
      meeting: Object.keys(s.meeting),
      request: Object.keys(s.request),
      document: s.documents.documents.map((d) => String(d.no)),
      task: s.plan.tasks.map((t) => String(t.no)),
      file: s.documents.files.map((f) => String(f.no)),
    };
    for (const { on } of [...s.home.waits, ...s.home.news.lines])
      expect(known[on.kind], `${on.kind} ${on.no}`).toContain(String(on.no));
  });

  it("agree on every date: the agreed day is the newest of the first and the accepted ones", () => {
    for (const x of Object.values(s.stage)) {
      const agreed = x.dates.filter((d) => d.state === "first" || d.state === "accepted");
      expect(x.date).toBe(agreed.at(-1)?.date);
      expect(x.first_date).toBe(x.dates[0]?.date);
      expect(x.asked_date).toBe(x.dates.find((d) => d.state === "asked")?.date ?? null);
    }
    for (const p of s.plan.products) expect(p.end).toBe(p.stages.at(-1)?.date);
  });

  it("say the same of a stage in the plan, on the main page and in its window", () => {
    for (const [i, p] of s.plan.products.entries()) {
      for (const x of p.stages)
        expect(x.deliveries).toEqual(
          s.stage[String(x.no)]?.deliveries.map(({ name, state }) => ({ name, state })),
        );
      const short = p.stages.map(({ deliveries: _, ...rest }) => rest);
      expect({ ...p, stages: short }).toEqual(s.home.products[i]);
    }
  });

  it("show no word of a meeting before its notes are shared", () => {
    for (const m of Object.values(s.meeting)) {
      if (m.notes.state !== "shared")
        expect([m.about, m.notes.items, m.decisions, m.tasks]).toEqual([null, [], [], []]);
      const open = m.last_time;
      for (const from of [...(open?.points ?? []), ...(open?.tasks ?? [])])
        expect(s.meeting[String(from.meeting)]?.notes.state).toBe("shared");
      if (open) expect(open.notes).toBe(s.meeting[String(open.no)]?.notes.state);
    }
  });
});

describe("a file", () => {
  it("may have no sender: a rule or an agent of ours made it", () => {
    const file = {
      id: "00000000-0000-4000-8000-000000000001",
      no: 1,
      name: "Örnek rapor.pdf",
      type: "application/pdf",
      bytes: 12,
      at: "2026-12-25T09:00:00+03:00",
    };
    expect(hubFile.safeParse({ ...file, by: null }).success).toBe(true);
    expect(hubFile.safeParse(file).success).toBe(false);
  });
});

describe("what a customer can do", () => {
  it("a stage goes back only with what to correct", () => {
    const approval_id = "00000000-0000-4000-8000-000000000001";
    expect(hubAnswerApprovalBody.safeParse({ approval_id, answer: "approved" }).success).toBe(true);
    expect(hubAnswerApprovalBody.safeParse({ approval_id, answer: "sent_back" }).success).toBe(
      false,
    );
  });
  it("a new day is refused only with why", () => {
    const date_id = "00000000-0000-4000-8000-000000000001";
    expect(hubAnswerDateBody.safeParse({ date_id, answer: "accepted" }).success).toBe(true);
    expect(hubAnswerDateBody.safeParse({ date_id, answer: "declined" }).success).toBe(false);
    expect(
      hubAnswerDateBody.safeParse({ date_id, answer: "declined", note: "Örnek" }).success,
    ).toBe(true);
  });
  it("what becomes a request says its number, and a file says where its bytes go", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    for (const act of ["send_request", "ask_meeting"] as const) {
      expect(HUB_ACTS[act].answer.safeParse({ ok: true, no: 6 }).success).toBe(true);
      expect(HUB_ACTS[act].answer.safeParse({ ok: true }).success).toBe(false);
    }
    expect(HUB_ACTS.add_file.answer.safeParse({ ok: true, id }).success).toBe(true);
    expect(HUB_ACTS.add_file.answer.safeParse({ ok: true }).success).toBe(false);
  });
  it("no body says who does it or for which customer: both come from the sign-in", () => {
    for (const { body } of Object.values(HUB_ACTS)) {
      const fields = Object.keys(body.shape);
      for (const no of ["customer_id", "who", "by", "person_id"]) expect(fields).not.toContain(no);
    }
  });
});

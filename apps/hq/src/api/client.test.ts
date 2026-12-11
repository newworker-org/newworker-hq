import { brainReply, brainsReply, meReply, newBrainReply } from "@hq/contracts";
import { expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { answerWith, hang, redirect } from "../test/open.js";
import { ApiFailure, api, setViewAs, TIME_LIMIT_MS, VIEW_HEADER, viewedAs } from "./client.js";

const failure = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (error: unknown) => error,
  );

it("the invented answers fit the contract", () => {
  expect(meReply.safeParse(sample.me).success).toBe(true);
  expect(brainsReply.safeParse({ brains: sample.brains }).success).toBe(true);
  expect(brainReply.safeParse(sample.brain).success).toBe(true);
  expect(newBrainReply.safeParse({ brain: sample.created }).success).toBe(true);
});

it("sends the session cookie to the same address only, follows no redirect, returns the parsed answer", async () => {
  const { fetch } = answerWith({ "GET /api/me": [200, sample.me] });
  expect(await api.me()).toEqual(sample.me);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    credentials: "same-origin",
    redirect: "manual",
  });
});

it("turns every refusal into one error that carries the contract's code", async () => {
  answerWith({
    "GET /api/me": [403, { error: "not_on_the_list", message: "ask a founder" }],
    "GET /api/brains/ornek-yok": [404, { error: "not_found" }],
    "POST /api/brains": [409, { error: "slug_taken" }],
  });
  for (const [call, code, status] of [
    [api.me(), "not_on_the_list", 403],
    [api.brain("ornek-yok"), "not_found", 404],
    [api.newBrain({ name: "Örnek Yapı", kind: "company" }), "slug_taken", 409],
  ] as const) {
    const error = await failure(call);
    expect(error).toBeInstanceOf(ApiFailure);
    expect(error).toMatchObject({ code, status });
  }
});

it("reads a 401 with any body, and a redirect, as not signed in", async () => {
  answerWith({
    "GET /api/me": [401, { error: "not_signed_in" }],
    "GET /api/brains": [401, "<html>Sign in</html>"],
    "POST /api/brains": [401],
    "POST /api/sign-out": redirect,
  });
  for (const call of [
    api.me(),
    api.brains(),
    api.newBrain({ name: "Örnek Yapı", kind: "company" }),
    api.signOut(),
  ]) {
    expect(await failure(call)).toMatchObject({ code: "not_signed_in" });
  }
});

it("treats a refusal it does not know, and a dead network, as no answer", async () => {
  answerWith({ "GET /api/me": [502, "<html>Bad gateway</html>"] });
  expect(await failure(api.me())).toMatchObject({ code: "no_answer", status: 502 });
  expect(await failure(api.brains())).toMatchObject({ code: "no_answer", status: null });
});

it("says offline when the browser has no network", async () => {
  answerWith({});
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  expect(await failure(api.brains())).toMatchObject({ code: "offline", status: null });
});

it("gives up after the time limit, as no answer", async () => {
  vi.useFakeTimers();
  answerWith({ "GET /api/me": hang });
  const error = failure(api.me());
  await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS - 1);
  expect(await Promise.race([error, "still waiting"])).toBe("still waiting");
  await vi.advanceTimersByTimeAsync(1);
  expect(await error).toMatchObject({ code: "no_answer", status: null });
});

it("treats a success that does not fit the contract as a failure", async () => {
  const { claims: _, ...noClaims } = sample.own;
  answerWith({
    "GET /api/brains": [200, { brains: [noClaims] }],
    "GET /api/me": [200, "not JSON"],
    // A slug has a fixed shape. One that could climb out of an address is a bad reply.
    "POST /api/brains": [201, { brain: { ...sample.created, slug: ".." } }],
  });
  for (const call of [
    api.brains(),
    api.me(),
    api.newBrain({ name: "Örnek Sigorta", kind: "company" }),
  ]) {
    const error = await failure(call);
    expect(error).toBeInstanceOf(ApiFailure);
    expect(error).toMatchObject({ code: "bad_reply" });
  }
});

it("never puts a slug without the contract's shape into an address", async () => {
  const { calls } = answerWith({ "GET /api/brains/ornek-yapi": [200, sample.brain] });
  for (const slug of ["..", "a/b", "../me", "a?b", "a#b", "ö ş", "", "Ornek"]) {
    expect(await failure(api.brain(slug))).toMatchObject({ code: "not_found", status: null });
  }
  expect(calls).toEqual([]);
  await api.brain("ornek-yapi");
  expect(calls.map((c) => c.call)).toEqual(["GET /api/brains/ornek-yapi"]);
});

it("signs out with a POST and reads where to go next", async () => {
  const { calls, replies } = answerWith({ "POST /api/sign-out": [200, { next: null }] });
  expect(await api.signOut()).toEqual({ next: null });
  expect(calls).toEqual([{ call: "POST /api/sign-out", body: undefined }]);
  replies["POST /api/sign-out"] = [200, { next: "/cdn-cgi/access/logout" }];
  expect(await api.signOut()).toEqual({ next: "/cdn-cgi/access/logout" });
  // Never another site.
  replies["POST /api/sign-out"] = [200, { next: "https://example.com/" }];
  expect(await failure(api.signOut())).toMatchObject({ code: "bad_reply" });
});

it("reads the company card from GET /api/brains/:slug/card and refuses a reply of the wrong shape", async () => {
  const { sampleCard } = await import("../frame/sampleCard.js");
  const reply = { phase: "P3", card: sampleCard("Örnek Tekstil") };
  answerWith({
    "GET /api/brains/ornek-tekstil/card": [200, reply],
    "GET /api/brains/ornek-bos/card": [200, { phase: null, card: null }],
    "GET /api/brains/ornek-bozuk/card": [200, { phase: "P9", card: { tags: "x" } }],
  });
  expect(await api.card("ornek-tekstil")).toEqual(reply);
  expect(await api.card("ornek-bos")).toEqual({ phase: null, card: null });
  const error = await failure(api.card("ornek-bozuk"));
  expect(error).toBeInstanceOf(ApiFailure);
  expect((error as ApiFailure).code).toBe("bad_reply");
});

it("the sheet calls refuse a bad slug or id without calling fetch", async () => {
  const { calls } = answerWith({});
  const id = "6a9539ee-c602-4a53-99dc-9cf526dd1514";
  const body = { body: "Örnek cümle." };
  for (const call of [
    () => api.thing("..", id),
    () => api.thing("ornek-yapi", "../me"),
    () => api.claim("a/b", id),
    () => api.claim("ornek-yapi", "not-an-id"),
    () => api.record("Ornek", id),
    () => api.record("ornek-yapi", id.slice(1)),
    () => api.replaceClaim("a?b", id, body),
    () => api.replaceClaim("ornek-yapi", "1/2", body),
  ]) {
    expect(await failure(call())).toMatchObject({ code: "not_found", status: null });
  }
  expect(calls).toEqual([]);
});

it("Onlar (C1.2): the calls of the page inside the Brain shown as its customer's carry the view header; the frame's do not", async () => {
  setViewAs("ornek-yapi");
  try {
    expect(viewedAs("/brains/ornek-yapi", "/brains/ornek-yapi/map")).toBe(true);
    expect(viewedAs("/brains/ornek-yapi/teams", "/jobs/x")).toBe(true);
    expect(viewedAs("/brains/ornek-yapi-2", "/brains/ornek-yapi-2")).toBe(false);
    expect(viewedAs("/today", "/brains/ornek-yapi")).toBe(false);
    // The frame's own lists stay ours.
    for (const frame of [
      "/me",
      "/brains",
      "/live",
      "/teams",
      "/queues?brain=ornek-yapi",
      "/jobs",
    ]) {
      expect(viewedAs("/brains/ornek-yapi", frame), frame).toBe(false);
    }
    window.history.pushState({}, "", "/brains/ornek-yapi");
    const { fetch } = answerWith({ "GET /api/brains/ornek-yapi": [200, sample.brain] });
    await api.brain("ornek-yapi");
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers[VIEW_HEADER]).toBe("member");
  } finally {
    setViewAs(null);
    window.history.pushState({}, "", "/");
  }
  expect(viewedAs("/brains/ornek-yapi", "/brains/ornek-yapi")).toBe(false);
});

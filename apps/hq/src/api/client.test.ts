import { brainReply, brainsReply, meReply, newBrainReply } from "@hq/contracts";
import { expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { answerWith } from "../test/open.js";
import { ApiFailure, api } from "./client.js";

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

it("sends the session cookie to the same address only, and returns the parsed answer", async () => {
  const { fetch } = answerWith({ "GET /api/me": [200, sample.me] });
  expect(await api.me()).toEqual(sample.me);
  expect(fetch.mock.calls[0]?.[1]?.credentials).toBe("same-origin");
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

it("treats a refusal it does not know, and a dead network, as no answer", async () => {
  answerWith({ "GET /api/me": [502, "<html>Bad gateway</html>"] });
  expect(await failure(api.me())).toMatchObject({ code: "no_answer", status: 502 });
  expect(await failure(api.brains())).toMatchObject({ code: "no_answer", status: null });
});

it("treats a success that does not fit the contract as a failure", async () => {
  const { claims: _, ...noClaims } = sample.own;
  answerWith({ "GET /api/brains": [200, { brains: [noClaims] }] });
  const error = await failure(api.brains());
  expect(error).toBeInstanceOf(ApiFailure);
  expect(error).toMatchObject({ code: "bad_reply", status: 200 });
});

it("signs out with a POST and expects no body", async () => {
  const { calls } = answerWith({ "POST /api/sign-out": [204] });
  await expect(api.signOut()).resolves.toBeUndefined();
  expect(calls).toEqual([{ call: "POST /api/sign-out", body: undefined }]);
});

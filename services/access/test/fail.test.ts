// Task R2: the table of what a provider's error means (src/work/fail.ts), one row each, from the provider's own
// documented shapes: the SDK's error classes (core/error.ts, resources/shared.ts) and the API's errors page.

import { describe, expect, it } from "vitest";
import {
  anthropicProvider,
  OwnFetchError,
  ownFetch,
  ProviderError,
  providerErrorCode,
  underOf,
} from "../src/model/anthropic.js";
import { faultOf } from "../src/model/index.js";
import {
  FAILURE_TABLE,
  failureOfFault,
  modelWaitSeconds,
  UNKNOWN_TRIES,
} from "../src/work/fail.js";

/** An error as src/model/anthropic.ts hands it to the wrapper. */
const provider = (
  name: string,
  status: number | null,
  type: string | null,
  message: string,
  code: string | null = null,
  under: string | null = null,
) => faultOf(new ProviderError(name, message, status, type, code, under));

type Row = [string, ReturnType<typeof faultOf>, { passing: boolean; code: string; tries?: number }];

const WAIT = (code = "model_down") => ({ passing: true, code });
const FOR_GOOD = (code = "provider_refused") => ({ passing: false, code });
const NOT_KNOWN = { passing: true, code: "other", tries: UNKNOWN_TRIES };

const ROWS: Row[] = [
  // The account, the key, the provider: nothing about the file.
  [
    "400 credit balance too low",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
    ),
    WAIT(),
  ],
  [
    "400 the organisation's own spend limit",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 You have reached your specified workspace API usage limits.",
    ),
    WAIT(),
  ],
  [
    "400 billing_error type",
    provider("BadRequestError", 400, "billing_error", "400 billing"),
    WAIT(),
  ],
  [
    "400 organization_on_hold code",
    provider(
      "OrganizationOnHoldError",
      400,
      "invalid_request_error",
      "400 This organization has been disabled.",
      "organization_on_hold",
    ),
    WAIT(),
  ],
  [
    "400 cmek_key_disabled code",
    provider("CMEKKeyDisabledError", 400, "invalid_request_error", "400 key", "cmek_key_disabled"),
    WAIT(),
  ],
  [
    "400 linked_organization_spend_limit_reached code",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 limit",
      "linked_organization_spend_limit_reached",
    ),
    WAIT(),
  ],
  [
    "400 cmek_key_unreachable code",
    provider("BadRequestError", 400, "invalid_request_error", "400 key", "cmek_key_unreachable"),
    WAIT(),
  ],
  [
    "409 contract_spend_limit_reached code, a status not listed",
    provider(
      "ConflictError",
      409,
      "invalid_request_error",
      "409 limit",
      "contract_spend_limit_reached",
    ),
    WAIT(),
  ],
  [
    "400 request_body_too_large_after_decoding code: the request itself",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 body",
      "request_body_too_large_after_decoding",
    ),
    FOR_GOOD(),
  ],
  [
    "401 key",
    provider("AuthenticationError", 401, "authentication_error", "401 invalid x-api-key"),
    WAIT(),
  ],
  ["402 billing", provider("PaymentRequiredError", 402, "billing_error", "402 billing"), WAIT()],
  [
    "403 permission",
    provider("PermissionDeniedError", 403, "permission_error", "403 not allowed"),
    WAIT(),
  ],
  [
    "404 a model name",
    provider("NotFoundError", 404, "not_found_error", "404 model: ornek-model"),
    WAIT(),
  ],
  [
    "408 timeout",
    provider("RequestTimeoutError", 408, "timeout_error", "408 timeout"),
    WAIT("timeout"),
  ],
  [
    "429 rate limit",
    provider(
      "RateLimitError",
      429,
      "rate_limit_error",
      "429 Number of request tokens has exceeded",
    ),
    WAIT(),
  ],
  [
    "429 enforced spend limit",
    provider(
      "EnforcedSpendLimitReachedError",
      429,
      "rate_limit_error",
      "429 You have reached your API usage limits",
      "enforced_spend_limit_reached",
    ),
    WAIT(),
  ],
  ["500 api_error", provider("InternalServerError", 500, "api_error", "500 Internal"), WAIT()],
  [
    "500 timeout_error",
    provider("InternalServerError", 500, "timeout_error", "500 timed out"),
    WAIT("timeout"),
  ],
  [
    "503 overloaded_error",
    provider("ServiceUnavailableError", 503, "overloaded_error", "503 Overloaded"),
    WAIT(),
  ],
  [
    "504 gateway timeout",
    provider("GatewayTimeoutError", 504, "timeout_error", "504 timeout"),
    WAIT("timeout"),
  ],
  [
    "529 overloaded",
    provider("OverloadedError", 529, "overloaded_error", "529 Overloaded"),
    WAIT(),
  ],
  [
    "502 a gateway's page, no body of the provider's",
    provider("InternalServerError", 502, null, "502 Bad Gateway"),
    WAIT(),
  ],
  [
    "499 client closed",
    provider("ClientClosedRequestError", 499, null, "499 closed"),
    WAIT("timeout"),
  ],
  // No status: the connection, a timeout.
  [
    "client timeout",
    provider("APIConnectionTimeoutError", null, null, "Request timed out."),
    WAIT("timeout"),
  ],
  [
    "connection reset",
    provider(
      "APIConnectionError",
      null,
      null,
      "Connection error.",
      null,
      "TypeError: fetch failed < Error: read ECONNRESET (ECONNRESET)",
    ),
    WAIT(),
  ],
  [
    "connection error with nothing under it",
    provider("APIConnectionError", null, null, "Connection error."),
    WAIT(),
  ],
  ["fetch failed, bare", faultOf(new TypeError("fetch failed")), WAIT()],
  // Second review R2, 2: the SDK raises APIConnectionError only when fetch itself failed; on a Cloudflare Worker
  // what lies under it does not read like Node's.
  [
    "connection lost on a Cloudflare Worker",
    provider(
      "APIConnectionError",
      null,
      null,
      "Connection error.",
      null,
      "Error: Network connection lost.",
    ),
    WAIT(),
  ],
  [
    "a Worker's internal error under a connection error",
    provider("APIConnectionError", null, null, "Connection error.", null, "Error: internal error"),
    WAIT(),
  ],
  [
    "a connection error over an error that does not read as a network one",
    provider(
      "APIConnectionError",
      null,
      null,
      "Connection error.",
      null,
      "TypeError: Cannot read properties of undefined (reading 'get')",
    ),
    WAIT(),
  ],
  // Third review R2, 3: a fault while our own fetch wrapper builds the request is ours, not the network's.
  [
    "a connection error over a fault in our own fetch wrapper",
    provider(
      "APIConnectionError",
      null,
      null,
      "Connection error.",
      null,
      "OwnFetchError: TypeError: Cannot read properties of undefined (reading 'get') < TypeError: Cannot read properties of undefined (reading 'get')",
    ),
    NOT_KNOWN,
  ],
  // Second review R2, 3: a slow line, not the file.
  [
    "400 request_body_timeout code",
    provider(
      "BetaRequestBodyTimeoutError",
      400,
      "invalid_request_error",
      "400 request body was not received in time",
      "request_body_timeout",
    ),
    WAIT("timeout"),
  ],
  // Second review R2, 4: a setting of ours in config/, like the 404 for a model name.
  [
    "400 max_tokens over the model's limit",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 max_tokens: 128000 > 64000, which is the maximum allowed number of output tokens for ornek-model",
    ),
    WAIT(),
  ],
  [
    "400 a parameter the routed model does not take",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 `temperature` may only be set to 1 when thinking is enabled",
    ),
    WAIT(),
  ],
  [
    "400 an unknown parameter",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 output_config.effort: Extra inputs are not permitted",
    ),
    WAIT(),
  ],
  // Third review R2, 5: the SDK's message as it really is: the status, then the provider's body as JSON.
  [
    "400 max_tokens over the model's limit, in the provider's JSON body",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      `400 ${JSON.stringify({
        type: "error",
        error: {
          type: "invalid_request_error",
          message:
            "max_tokens: 128000 > 64000, which is the maximum allowed number of output tokens for ornek-model",
        },
      })}`,
    ),
    WAIT(),
  ],
  [
    "abort",
    faultOf(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })),
    WAIT("timeout"),
  ],
  // The request's own content: for good.
  [
    "400 invalid content",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 messages.0.content: text content blocks must be non-empty",
    ),
    FOR_GOOD(),
  ],
  // Third review R2, 5: a content 400 that mentions the model or thinking is still about the request.
  [
    "400 content that mentions the model",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 this model cannot process the given text",
    ),
    FOR_GOOD(),
  ],
  [
    "400 content that mentions thinking, in the provider's JSON body",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      `400 ${JSON.stringify({
        type: "error",
        error: {
          type: "invalid_request_error",
          message:
            "messages.1.content.0.type: Expected `thinking` or `redacted_thinking`, but found `text`.",
        },
      })}`,
    ),
    FOR_GOOD(),
  ],
  [
    "400 prompt too long",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 prompt is too long: 250000 tokens > 200000 maximum",
    ),
    FOR_GOOD(),
  ],
  [
    "400 input and max_tokens over the context: the input's length",
    provider(
      "BadRequestError",
      400,
      "invalid_request_error",
      "400 input length and `max_tokens` exceed context limit: 190000 + 64000 > 200000, decrease input length or `max_tokens` and try again",
    ),
    FOR_GOOD(),
  ],
  [
    "413 too large",
    provider(
      "ContentTooLargeError",
      413,
      "request_too_large",
      "413 Request exceeds the maximum size",
    ),
    FOR_GOOD(),
  ],
  [
    "422 unprocessable",
    provider("UnprocessableEntityError", 422, "invalid_request_error", "422 unprocessable"),
    FOR_GOOD(),
  ],
  // Not known: tried a few times, then failed with "other".
  [
    "a fault in our own code",
    faultOf(new TypeError("Cannot read properties of undefined")),
    NOT_KNOWN,
  ],

  ["409 conflict", provider("ConflictError", 409, "conflict_error", "409 conflict"), NOT_KNOWN],
  [
    "501 not implemented: never passes",
    provider("InternalServerError", 501, null, "501"),
    NOT_KNOWN,
  ],
  [
    "431 headers too large",
    provider("RequestHeaderFieldsTooLargeError", 431, null, "431"),
    NOT_KNOWN,
  ],
];

describe("what a provider's error means (R2)", () => {
  it.each(ROWS)("%s", (_name, fault, want) => {
    const got = failureOfFault(fault);
    expect({
      passing: got.passing,
      code: got.code,
      ...(got.tries ? { tries: got.tries } : {}),
    }).toEqual(want);
    expect(got.words).not.toBe("");
  });

  it("an error that is not known names its class", () => {
    const got = failureOfFault(faultOf(new RangeError("bad")));
    expect(got.name).toBe("RangeError");
    expect(got.words).toContain("RangeError");
  });

  it("every row of the table is reached by a case above", () => {
    const reached = new Set<number>();
    for (const [, fault] of ROWS) {
      reached.add(FAILURE_TABLE.findIndex((row) => row.applies(fault)));
    }
    expect([...reached].sort((a, b) => a - b)).toEqual(FAILURE_TABLE.map((_, i) => i));
  });

  it("the client keeps the provider's error code and what lay under a lost connection", () => {
    const sdk = {
      error: {
        type: "error",
        error: {
          type: "rate_limit_error",
          details: { error_code: "enforced_spend_limit_reached" },
        },
      },
    };
    expect(providerErrorCode(sdk)).toBe("enforced_spend_limit_reached");
    expect(providerErrorCode({ errorCode: "organization_on_hold" })).toBe("organization_on_hold");
    const lost = Object.assign(new Error("Connection error."), {
      cause: Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
      }),
    });
    expect(underOf(lost)).toBe("TypeError: fetch failed < Error: read ECONNRESET (ECONNRESET)");
    expect(underOf(new Error("none"))).toBeNull();
  });

  it("third review R2, 3: a fault in our own fetch wrapper is not known, not a lost connection", async () => {
    const sent: Request[] = [];
    const send: typeof fetch = async (input) => {
      sent.push(input as Request);
      return new Response("{}");
    };
    const wrapped = ownFetch(send, "ornek-key", []);
    const failed = await Promise.resolve(wrapped("not a url")).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(OwnFetchError);
    expect(sent).toHaveLength(0);
    // Through the SDK: a beta list that throws while our headers are built.
    const broken = {
      length: 1,
      join: () => "ornek-beta",
      filter: () => {
        throw new TypeError("Cannot read properties of undefined (reading 'get')");
      },
    } as unknown as string[];
    const client = anthropicProvider({ apiKey: "ornek-key", fetch: send, betas: broken });
    const error = await client
      .create({
        model: "ornek-model",
        max_tokens: 10,
        messages: [{ role: "user", content: "Örnek" }],
      } as never)
      .catch((e: unknown) => e);
    const fault = faultOf(error);
    expect(fault).toMatchObject({ name: "APIConnectionError", status: null });
    expect(fault.under).toMatch(/^OwnFetchError: TypeError: Cannot read/);
    expect(failureOfFault(fault)).toMatchObject(NOT_KNOWN);
    expect(sent).toHaveLength(0);
  });
});

describe("the wait for the model (R2)", () => {
  it("doubles from a minute, with a spread of plus or minus 20 percent", () => {
    expect(modelWaitSeconds(0, () => 0)).toBe(48);
    expect(modelWaitSeconds(0, () => 0.5)).toBe(60);
    expect(modelWaitSeconds(0, () => 0.999_999)).toBeCloseTo(72, 2);
    expect(modelWaitSeconds(1, () => 0.5)).toBe(120);
    expect(modelWaitSeconds(3, () => 0.5)).toBe(480);
  });

  it("once grown, never more often than once an hour and never past 90 minutes", () => {
    for (const n of [7, 8, 30, 1000]) {
      for (const r of [0, 0.25, 0.5, 0.999_999]) {
        const s = modelWaitSeconds(n, () => r);
        expect(s).toBeGreaterThanOrEqual(3600);
        expect(s).toBeLessThanOrEqual(5400);
      }
    }
  });

  it("5,000 tasks that failed in one moment do not wake in one moment", () => {
    // A seeded source (mulberry32), so the test never depends on chance (second review R2, finding 6).
    let seed = 0x5eed;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    for (const n of [0, 3, 10]) {
      const bySecond = new Map<number, number>();
      for (let i = 0; i < 5000; i += 1) {
        const at = Math.floor(modelWaitSeconds(n, random));
        bySecond.set(at, (bySecond.get(at) ?? 0) + 1);
      }
      // A minute's wait spreads over 24 seconds: about 210 a second, never all 5,000.
      expect(Math.max(...bySecond.values())).toBeLessThan(400);
      expect(bySecond.size).toBeGreaterThanOrEqual(20);
    }
  });
});

// The search of a customer's run (src/case-run/parallel.ts). A made-up server, no network.

import { describe, expect, it } from "vitest";
import { readCaseRunConfig } from "../../src/case-run/config.js";
import { ParallelError, parallelSearch } from "../../src/case-run/parallel.js";
import { refusedByProvider } from "../../src/model/index.js";

const KEY = "ornek-anahtar-1234";
const { search: config } = readCaseRunConfig();

function answering(status: number, body: unknown) {
  const sent: { url: string; init: RequestInit }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  const search = (queries = ["örnek saat reklam filmi"], sites?: string[]) =>
    parallelSearch({ config, key: KEY, queries, ...(sites ? { sites } : {}), fetch: send });
  return { sent, search };
}
const fault = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (cause: ParallelError) => cause,
  );

describe("a search", () => {
  it("sends the words, how much we want back and the country, and the key only in its header", async () => {
    const { sent, search } = answering(200, { results: [] });
    await search(["örnek saat reklam filmi", "örnek saat kampanya"]);
    const [one] = sent;
    expect(sent).toHaveLength(1);
    expect(one?.url).toBe(config.url);
    expect(JSON.parse(String(one?.init.body))).toEqual({
      search_queries: ["örnek saat reklam filmi", "örnek saat kampanya"],
      mode: config.mode,
      max_chars_total: config.chars,
      advanced_settings: { location: "tr", max_results: config.results },
    });
    expect(new Headers(one?.init.headers).get("x-api-key")).toBe(KEY);
    expect(String(one?.init.body)).not.toContain(KEY);
  });
  it("looks only on the sites it is given, and never sends half of them", async () => {
    const { sent, search } = answering(200, { results: [] });
    await search(["örnek"], ["haber.example", "dergi.example"]);
    expect(JSON.parse(String(sent[0]?.init.body)).advanced_settings.source_policy).toEqual({
      include_domains: ["haber.example", "dergi.example"],
    });
    const many = Array.from({ length: 201 }, (_, i) => `site${i}.example`);
    await expect(search(["örnek"], many)).rejects.toThrow(/201 sites, and one search takes 200/);
    await expect(search(["örnek"], [])).rejects.toThrow(/no site/);
    expect(sent).toHaveLength(1);
  });
  it("gives the addresses with their title, day and words, and leaves out what is no web address", async () => {
    const { search } = answering(200, {
      search_id: "s1",
      results: [
        {
          url: "https://haber.example/a",
          title: "Örnek Saat Türkiye'de",
          publish_date: "2026-12-02",
          excerpts: ["Örnek Saat, 1 Aralık itibarıyla", "satışa sunuldu."],
        },
        { url: "https://haber.example/b", title: null, publish_date: null, excerpts: [] },
        { url: "javascript:alert(1)", title: "Kötü", excerpts: ["x"] },
        { title: "Adressiz" },
      ],
      warnings: null,
    });
    expect(await search()).toEqual([
      {
        address: "https://haber.example/a",
        title: "Örnek Saat Türkiye'de",
        day: "2026-12-02",
        words: ["Örnek Saat, 1 Aralık itibarıyla", "satışa sunuldu."],
      },
      { address: "https://haber.example/b", title: null, day: null, words: [] },
    ]);
  });
  it("says that the service refused, so nothing is billed, for its own error and for no money left", async () => {
    const own = await fault(
      answering(422, {
        type: "error",
        error: { ref_id: "r", message: `bad words for ${KEY}` },
      }).search(),
    );
    expect(own?.message).toBe("the search service answered 422: bad words for [key]");
    const key = await fault(answering(401, { code: 16, message: "Invalid API key" }).search());
    const money = await fault(answering(402, "no money").search());
    const often = await fault(answering(429, "").search());
    for (const e of [own, key, money, often]) {
      expect(e).toBeInstanceOf(ParallelError);
      expect(refusedByProvider(e)).toBe(true);
    }
  });
  it("counts everything else as billed: a broken line, a gateway's page, an answer that is no JSON", async () => {
    const line = (async () => {
      throw new TypeError(`fetch failed for ${KEY}`);
    }) as unknown as typeof fetch;
    const lost = await fault(parallelSearch({ config, key: KEY, queries: ["örnek"], fetch: line }));
    expect(lost?.message).toBe("the request to the search service failed (TypeError)");
    const gateway = await fault(answering(502, "<html>").search());
    const words = await fault(answering(200, "<html>").search());
    for (const e of [lost, gateway, words]) {
      expect(e).toBeInstanceOf(ParallelError);
      expect(refusedByProvider(e)).toBe(false);
    }
  });
});

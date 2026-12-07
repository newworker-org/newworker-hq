// The mask of the money wrapper (src/model/mask.ts), the pure parts. Örnek data only: every
// value is from the reserved space of eval/pii/samples.ornek.json.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PII_PLACEHOLDER_MAX } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { compactOf, findIdentifiers } from "../src/model/finders.js";
import { MaskFull, maskRequest, unmaskReply } from "../src/model/mask.js";
import type { ModelReply, ModelRequest } from "../src/model/provider.js";
import { readLoopCard } from "../src/work/card.js";
import {
  type Citation,
  citedQuote,
  searchResultBlock,
  sendPassages,
  sourceOf,
} from "../src/work/passages.js";
import { reply } from "./support/model.js";

const IBAN = "TR140000000123456789012345";
const TC = "10000000146";
const EMAIL = "ali.veli@ornek.example";
const CARD = "4111111111111111";
const PHONE = "0528 123 45 67";
const EMAIL_2 = "efe@ornek.example";

const base = (more: Partial<ModelRequest>): ModelRequest => ({
  model: "ornek-model",
  max_tokens: 10,
  messages: [{ role: "user", content: "Örnek." }],
  ...more,
});

describe("maskRequest: every place a provider reads as text", () => {
  it("masks a system string, a system block list and a message string", () => {
    const a = maskRequest(
      base({ system: `Sistem ${EMAIL}`, messages: [{ role: "user", content: `Kart ${CARD}` }] }),
    );
    expect(a.request.system).toBe("Sistem [[email-1]]");
    expect(a.request.messages[0]?.content).toBe("Kart [[card-1]]");
    const b = maskRequest(
      base({
        system: [{ type: "text", text: `T.C. ${TC}`, cache_control: { type: "ephemeral" } }],
      }),
    );
    expect(b.request.system).toEqual([
      { type: "text", text: "T.C. [[tc_kimlik-1]]", cache_control: { type: "ephemeral" } },
    ]);
  });

  it("masks text blocks, tool_result strings and blocks, text documents and tool_use input", () => {
    const request = base({
      messages: [
        { role: "user", content: [{ type: "text", text: `Ara ${PHONE}` }] },
        {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "t1",
              name: "oku",
              input: { q: EMAIL, deep: { list: [IBAN, 3] } },
            },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "t1", content: `Sonuç ${CARD}` },
            {
              type: "tool_result",
              tool_use_id: "t2",
              content: [{ type: "text", text: `Blok ${TC}` }],
            },
            {
              type: "document",
              source: { type: "text", media_type: "text/plain", data: `Belge ${EMAIL_2}` },
            },
            {
              type: "document",
              source: { type: "url", url: "https://ornek.example/a.pdf" },
            },
          ],
        },
      ],
      tools: [{ name: "oku", description: `Araç ${EMAIL}`, input_schema: { type: "object" } }],
    });
    const { request: out, back } = maskRequest(request);
    const json = JSON.stringify(out.messages);
    for (const value of [PHONE, EMAIL, IBAN, CARD, TC, EMAIL_2]) expect(json).not.toContain(value);
    expect(json).toContain("[[phone-1]]");
    expect(json).toContain("[[iban-1]]");
    expect(json).toContain('"deep":{"list":["[[iban-1]]",3]}');
    expect(json).toContain("https://ornek.example/a.pdf");
    // Our own tool definitions, the model and the numbers are left alone.
    expect(out.tools).toEqual(request.tools);
    expect(out.model).toBe("ornek-model");
    expect(out.max_tokens).toBe(10);
    expect(back.get("[[email-1]]")).toBe(EMAIL);
    expect(back.get("[[email-2]]")).toBe(EMAIL_2);
  });

  it("gives one value one placeholder, and numbers each kind on its own", () => {
    const { request, back } = maskRequest(
      base({
        messages: [
          { role: "user", content: `${EMAIL} ve ${EMAIL_2} ve ${EMAIL} ile ${CARD}` },
          { role: "user", content: [{ type: "text", text: `${EMAIL_2} ${TC}` }] },
        ],
      }),
    );
    expect(request.messages[0]?.content).toBe(
      "[[email-1]] ve [[email-2]] ve [[email-1]] ile [[card-1]]",
    );
    expect(JSON.stringify(request.messages[1]?.content)).toContain("[[email-2]] [[tc_kimlik-1]]");
    expect([...back.keys()].sort()).toEqual([
      "[[card-1]]",
      "[[email-1]]",
      "[[email-2]]",
      "[[tc_kimlik-1]]",
    ]);
  });

  it("gives one value seen whole and wrapped one placeholder, keeping the first text met", () => {
    const WRAPPED = "TR14 0000 0001 2345\n6789 0123 45";
    const { request, back } = maskRequest(
      base({
        messages: [
          { role: "user", content: `Hesap ${IBAN}.` },
          {
            role: "user",
            content: [
              { type: "text", text: "Hesap TR14 0000 0001 2345" },
              { type: "text", text: "6789 0123 45 Örnek Ali." },
              { type: "text", text: `Yine ${WRAPPED} ve ${PHONE} ile 05281234567.` },
            ],
          },
        ],
      }),
    );
    expect(request.messages[0]?.content).toBe("Hesap [[iban-1]].");
    expect(request.messages[1]?.content).toEqual([
      { type: "text", text: "Hesap [[iban-1]]" },
      { type: "text", text: " Örnek Ali." },
      { type: "text", text: "Yine [[iban-1]] ve [[phone-1]] ile [[phone-1]]." },
    ]);
    expect([...back.keys()].sort()).toEqual(["[[iban-1]]", "[[phone-1]]"]);
    expect(back.get("[[iban-1]]")).toBe(IBAN);
    expect(back.get("[[phone-1]]")).toBe(PHONE);
  });

  it("skips a number a literal placeholder already holds, and never puts that literal back", () => {
    const { request, back } = maskRequest(
      base({ messages: [{ role: "user", content: `Yazı [[email-1]] ve ${EMAIL}` }] }),
    );
    expect(request.messages[0]?.content).toBe("Yazı [[email-1]] ve [[email-2]]");
    expect(back.has("[[email-1]]")).toBe(false);
    expect(back.get("[[email-2]]")).toBe(EMAIL);
    const put = unmaskReply(reply("m", {}, "[[email-1]] [[email-2]]"), back);
    expect(put.content[0]).toMatchObject({ text: `[[email-1]] ${EMAIL}` });
  });

  it("sends a thinking block back as it came and does not read it for literals", () => {
    const thinking = {
      type: "thinking",
      thinking: "Not: [[email-1]] yazılacak.",
      signature: "imza",
    };
    const { request, back } = maskRequest(
      base({
        messages: [
          { role: "user", content: `Mail ${EMAIL}` },
          { role: "assistant", content: [thinking as never] },
          { role: "user", content: "Devam." },
        ],
      }),
    );
    expect(request.messages[0]?.content).toBe("Mail [[email-1]]");
    expect(request.messages[1]?.content).toEqual([thinking]);
    expect([...back.keys()]).toEqual(["[[email-1]]"]);
  });

  it("does not change its input", () => {
    const request = base({
      system: `S ${EMAIL}`,
      messages: [
        { role: "user", content: [{ type: "text", text: CARD }] },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "t", name: "x", input: { a: IBAN } }],
        },
      ],
    });
    const copy = structuredClone(request);
    maskRequest(request);
    expect(request).toEqual(copy);
  });

  it("throws MaskFull past 9999 values of one kind, and not at 9999", () => {
    const emails = (n: number) =>
      Array.from({ length: n }, (_, i) => `a${i}@ornek.example`).join(" ");
    const ok = maskRequest(
      base({ messages: [{ role: "user", content: emails(PII_PLACEHOLDER_MAX) }] }),
    );
    expect(ok.back.size).toBe(PII_PLACEHOLDER_MAX);
    expect(() =>
      maskRequest(base({ messages: [{ role: "user", content: emails(PII_PLACEHOLDER_MAX + 1) }] })),
    ).toThrow(MaskFull);
  });
});

describe("maskRequest: a value split across two neighbouring blocks", () => {
  // A wrapped value, as a PDF gives it: the record service finds each whole (a line break is
  // allowed between an IBAN's groups and a phone's), and the answerer cuts the body at every line.
  const WRAPPED_IBAN = "TR14 0000 0001 2345\n6789 0123 45";
  const WRAPPED_PHONE = "0528 123\n45 67";
  const body =
    `Örnek Ali hesabına ödeme bu hafta yapıldı. Ödeme yapılan banka hesabı ${WRAPPED_IBAN} Örnek Ali ` +
    `adına açılmış vadesiz hesaptır. Örnek Can ile bu sabah görüşüldü, numarası ${WRAPPED_PHONE} ` +
    "olarak yazıldı ve dönüşü bekleniyor.";
  const sent = () =>
    sendPassages([
      {
        id: "pid-wrap",
        recordId: "rec",
        recordTitle: "Örnek belge.pdf",
        recordDate: "2026-05-04",
        body,
        anchors: ["a"],
        score: 1,
      },
    ]);

  it("masks the whole value, keeps every block in its place, and puts the value back whole", () => {
    const p = sent()[0];
    if (!p) throw new Error("no passage");
    // The answerer's own split cuts both values in two: neither half is a value on its own.
    expect(p.blocks.some((b) => b.includes(WRAPPED_IBAN))).toBe(false);
    expect(p.blocks.some((b) => b.includes(WRAPPED_PHONE))).toBe(false);
    for (const b of p.blocks) expect(findIdentifiers(b)).toEqual([]);

    const block = searchResultBlock(p);
    const { request, back } = maskRequest(
      base({ messages: [{ role: "user", content: [block, { type: "text", text: "Soru?" }] }] }),
    );
    const masked = JSON.stringify(request);
    for (const group of ["0001", "2345", "6789", "0123", "0528", "45 67"]) {
      expect(masked).not.toContain(group);
    }
    const out = ((request.messages[0]?.content ?? []) as unknown as (typeof block)[])[0];
    expect(out?.content.length).toBe(block.content.length);
    expect(out?.citations).toEqual({ enabled: true });
    expect(out?.source).toBe(block.source);
    expect(back.get("[[iban-1]]")).toBe(WRAPPED_IBAN);
    expect(back.get("[[phone-1]]")).toBe(WRAPPED_PHONE);
    // The placeholder stands in the block where the value starts; the next block lost the rest.
    const texts = out?.content.map((t) => t.text) ?? [];
    const at = texts.findIndex((t) => t.includes("[[iban-1]]"));
    expect(texts[at]).toMatch(/hesabı \[\[iban-1\]\]$/);
    expect(texts[at + 1]).toMatch(/^ Örnek Ali adına açılmış vadesiz hesaptır\./);
  });
});

describe("maskRequest: no block goes out empty", () => {
  const T = (text: string) => ({ type: "text" as const, text });
  const run = (...texts: string[]) => {
    const { request, back } = maskRequest(
      base({ messages: [{ role: "user", content: texts.map(T) }] }),
    );
    const out = ((request.messages[0]?.content ?? []) as { text?: string }[]).map(
      (b) => b.text ?? "",
    );
    for (const text of out) expect(text.trim()).not.toBe("");
    const json = JSON.stringify(request);
    for (const group of ["0001", "2345", "6789", "0123"]) expect(json).not.toContain(group);
    return { out, back };
  };
  // A reply that cites blocks `from` to `to` of what went out, joined as a provider may join them.
  const cite = (out: string[], back: Map<string, string>, from: number, to: number, joint = "") => {
    const answer = reply("m", {}, "Örnek.");
    (answer.content[0] as unknown as { citations: Citation[] }).citations = [
      { type: "search_result_location", cited_text: out.slice(from, to).join(joint) },
    ];
    const put = unmaskReply(answer, back);
    return (put.content[0] as unknown as { citations: Citation[] }).citations[0]?.cited_text;
  };
  const fold = (t: string | undefined) => (t ?? "").replace(/\s+/gu, "");

  it("three blocks, the middle one wholly inside the value", () => {
    const texts = ["Hesap TR14 0000", "0001 2345", "6789 0123 45 son."];
    const { out, back } = run(...texts);
    expect(out).toEqual(["Hesap [[iban-1]]", "[[iban-1+1]]", " son."]);
    expect(back.get("[[iban-1]]")).toBe("TR14 0000\n0001 2345\n6789 0123 45");
    expect(back.get("[[iban-1+1]]")).toBe("0001 2345");
    // A citation of all three comes back as the three were; of the middle alone, as it was.
    for (const joint of ["", " ", "\n"]) {
      expect(fold(cite(out, back, 0, 3, joint))).toBe(fold(texts.join("")));
    }
    expect(cite(out, back, 1, 2)).toBe("0001 2345");
  });

  it("two blocks, the second only the value's tail", () => {
    const texts = ["Hesap TR14 0000 0001 2345", "6789 0123 45"];
    const { out, back } = run(...texts);
    expect(out).toEqual(["Hesap [[iban-1]]", "[[iban-1+1]]"]);
    expect(back.get("[[iban-1+1]]")).toBe("6789 0123 45");
    expect(fold(cite(out, back, 0, 2, "\n"))).toBe(fold(texts.join("")));
    expect(cite(out, back, 1, 2)).toBe("6789 0123 45");
  });

  it("four blocks, two wholly inside and a tail, each its own piece", () => {
    const texts = ["Hesap TR14", "0000 0001", "2345 6789", "0123 45"];
    const { out, back } = run(...texts);
    expect(out).toEqual(["Hesap [[iban-1]]", "[[iban-1+1]]", "[[iban-1+2]]", "[[iban-1+3]]"]);
    expect(fold(cite(out, back, 0, 4, " "))).toBe(fold(texts.join("")));
    expect(fold(cite(out, back, 2, 4, " "))).toBe(fold("2345 6789 0123 45"));
  });

  it("a tail with white space after it keeps the white space", () => {
    const { out, back } = run("Hesap TR14 0000 0001 2345", "6789 0123 45 \t");
    expect(out).toEqual(["Hesap [[iban-1]]", "[[iban-1+1]] \t"]);
    expect(back.get("[[iban-1+1]]")).toBe("6789 0123 45");
  });

  it("leaves the layouts that had text left as they were", () => {
    // Two blocks with text after the tail; at a block edge; a value whole in the second block.
    expect(run("Hesap TR14 0000 0001 2345", "6789 0123 45 Örnek Ali.").out).toEqual([
      "Hesap [[iban-1]]",
      " Örnek Ali.",
    ]);
    expect(run("Hesap TR14 0000 0001 2345 6789 0123 45", "Örnek Ali.").out).toEqual([
      "Hesap [[iban-1]]",
      "Örnek Ali.",
    ]);
    expect(run("Hesap:", "TR14 0000 0001 2345 6789 0123 45").out).toEqual(["Hesap:", "[[iban-1]]"]);
  });

  it("a block between two others that is not text is not joined", () => {
    const { request } = maskRequest(
      base({
        messages: [
          {
            role: "user",
            content: [
              T("Hesap TR14 0000 0001 2345"),
              { type: "image", source: { type: "url", url: "https://ornek.example/a.png" } },
              T("6789 0123 45"),
            ],
          },
        ],
      }),
    );
    const out = request.messages[0]?.content as { text?: string }[];
    expect(out[0]?.text).toBe("Hesap TR14 0000 0001 2345");
    expect(out[2]?.text).toBe("6789 0123 45");
  });

  it("skips a stand-in number the request already holds, and never puts that literal back", () => {
    const { out, back } = run("Hesap TR14 0000 0001 2345", "6789 0123 45", "Not [[iban-1+1]].");
    expect(out).toEqual(["Hesap [[iban-1]]", "[[iban-1+2]]", "Not [[iban-1+1]]."]);
    expect(back.has("[[iban-1+1]]")).toBe(false);
    const answer = reply("m", {}, "[[iban-1+1]] ve [[iban-1+2]]");
    expect(unmaskReply(answer, back).content[0]).toMatchObject({
      text: "[[iban-1+1]] ve 6789 0123 45",
    });
  });
});

describe("maskRequest: values that touch", () => {
  const MAIL = "ornek@example.com";
  const SPACED_IBAN = "TR14 0000 0001 2345 6789 0123 45";
  const one = (text: string) => {
    const { request, back } = maskRequest(base({ messages: [{ role: "user", content: text }] }));
    return { out: request.messages[0]?.content as string, back };
  };
  const putBack = (text: string, back: Map<string, string>) =>
    (unmaskReply(reply("m", {}, text), back).content[0] as { text: string }).text;

  it("masks both of a phone and an e-mail, an IBAN and an e-mail, an e-mail and a phone", () => {
    for (const [text, want] of [
      [`Örnek Ali ${PHONE}${MAIL}`, "Örnek Ali [[phone-1]][[email-1]]"],
      [`${SPACED_IBAN}${MAIL}`, "[[iban-1]][[email-1]]"],
      [`${MAIL}${PHONE}`, "[[email-1]][[phone-1]]"],
    ] as const) {
      const { out, back } = one(text);
      expect(out).toBe(want);
      expect(putBack(out, back)).toBe(text);
    }
  });

  it("gives one value one mark, glued or not, and three in a row three marks", () => {
    const text = `Örnek: ${TC}${PHONE}${CARD} son, yine ${PHONE} ve ${MAIL}${IBAN}.`;
    const { out, back } = one(text);
    expect(out).toBe(
      "Örnek: [[tc_kimlik-1]][[phone-1]][[card-1]] son, yine [[phone-1]] ve [[email-1]][[iban-1]].",
    );
    expect(putBack(out, back)).toBe(text);
  });

  it("every value of the samples glued to every other: nothing is left, and it comes back", () => {
    type Sample = { text: string; spans: { kind: string; start: number; end: number }[] };
    const samples = JSON.parse(
      readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), "../../../eval/pii/samples.ornek.json"),
        "utf8",
      ),
    ) as Sample[];
    const values = samples
      .filter((s) => s.spans.length === 1)
      .map((s) => {
        const p = s.spans[0] as Sample["spans"][number];
        return Array.from(s.text).slice(p.start, p.end).join("");
      });
    const misses: string[] = [];
    for (const x of values) {
      for (const y of values) {
        const text = `Örnek: ${x}${y} son.`;
        const { out, back } = one(text);
        if (!/^Örnek: \[\[[a-z_]+-1\]\](\[\[[a-z_]+-[12]\]\])? son\.$/.test(out)) {
          misses.push(`${JSON.stringify(text)} -> ${JSON.stringify(out)}`);
        }
        if (findIdentifiers(out).length > 0) misses.push(`${JSON.stringify(text)}: left`);
        // One value written two ways has one mark, put back as the first way met.
        if (compactOf(putBack(out, back)) !== compactOf(text)) {
          misses.push(`${JSON.stringify(text)}: not put back`);
        }
      }
    }
    expect(values.length).toBeGreaterThan(40);
    expect(misses).toEqual([]);
  });

  it("a value that touches another across two blocks: each block keeps its place", () => {
    const { request, back } = maskRequest(
      base({
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Hesap TR14 0000 0001 2345" },
              { type: "text", text: `6789 0123 45${MAIL} son.` },
            ],
          },
        ],
      }),
    );
    const out = ((request.messages[0]?.content ?? []) as { text: string }[]).map((b) => b.text);
    expect(out).toEqual(["Hesap [[iban-1]]", "[[email-1]] son."]);
    expect(back.get("[[iban-1]]")).toBe("TR14 0000 0001 2345\n6789 0123 45");
    expect(back.get("[[email-1]]")).toBe(MAIL);
  });

  it("a value glued to a word or a number goes out as a mark and comes back in its place", () => {
    const IBAN_C = "TR140000000123456789012345";
    const text = `Tel05281234567dahili123, IBAN${IBAN_C}1250 TL, TC10000000146ara, efe@ornek.example-`;
    const { out, back } = one(text);
    expect(out).toBe(
      "Tel[[phone-1]]dahili123, IBAN[[iban-1]]1250 TL, TC[[tc_kimlik-1]]ara, [[email-1]]-",
    );
    expect(putBack(out, back)).toBe(text);
  });

  it("a glued value cut by a block's edge: each block keeps its place", () => {
    const { request, back } = maskRequest(
      base({
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "IBANTR14 0000 0001 2345" },
              { type: "text", text: "6789 0123 451250 TL" },
            ],
          },
        ],
      }),
    );
    const out = ((request.messages[0]?.content ?? []) as { text: string }[]).map((b) => b.text);
    expect(out).toEqual(["IBAN[[iban-1]]", "1250 TL"]);
    expect(back.get("[[iban-1]]")).toBe("TR14 0000 0001 2345\n6789 0123 45");
  });

  it("120 phones glued in a row go out as 120 marks of the one value, and come back whole", () => {
    const text = `Örnek ${PHONE.replaceAll(" ", "").repeat(120)}`;
    const { out, back } = one(text);
    expect(out).toBe(`Örnek ${"[[phone-1]]".repeat(120)}`);
    expect(putBack(out, back)).toBe(text);
  });
});

describe("unmaskReply", () => {
  const answer = (): ModelReply => {
    const made = reply("m", {}, "Mail [[email-1]], kart [[card-1]], bilinmeyen [[phone-7]].");
    made.content.push({
      type: "tool_use",
      id: "u1",
      name: "yaz",
      input: { to: "[[email-1]]", more: ["[[card-1]]", { x: "[[email-9]]" }] },
      caller: { type: "direct" },
    } as never);
    return made;
  };

  it("puts text and tool input back, leaves an unknown placeholder, and keeps the reply as it was", () => {
    const back = new Map([
      ["[[email-1]]", EMAIL],
      ["[[card-1]]", CARD],
    ]);
    const input = answer();
    const copy = structuredClone(input);
    const out = unmaskReply(input, back);
    expect(out.content[0]).toMatchObject({
      text: `Mail ${EMAIL}, kart ${CARD}, bilinmeyen [[phone-7]].`,
    });
    expect(out.content[1]).toMatchObject({
      input: { to: EMAIL, more: [CARD, { x: "[[email-9]]" }] },
    });
    expect(input).toEqual(copy);
  });
});

describe("unmaskReply: citations of a sentence that held a value", () => {
  const passages = () =>
    sendPassages([
      {
        id: "pid-cite",
        recordId: "rec",
        recordTitle: "Örnek belge.pdf",
        recordDate: "2026-05-04",
        body:
          `Örnek Ali ödemeyi ${IBAN} numaralı hesaba bu hafta yaptı. ` +
          "Örnek Can ödemenin alındığını ayrıca yazılı olarak bildirdi.",
        anchors: ["a"],
        score: 1,
      },
    ]);

  // The answerer's real round: the passage goes out masked, the provider cites the masked
  // sentence, the reply comes back through unmaskReply and the citation is checked.
  it("puts the value back in cited_text, so the citation check finds the sentence", () => {
    const sent = passages();
    const p = sent[0];
    if (!p) throw new Error("no passage");
    const { request, back } = maskRequest(
      base({ messages: [{ role: "user", content: [searchResultBlock(p)] }] }),
    );
    const outBlock = (
      (request.messages[0]?.content ?? []) as unknown as {
        content: { text: string }[];
      }[]
    )[0];
    const seen = outBlock?.content[0]?.text ?? "";
    expect(seen).toContain("[[iban-1]]");
    const citation: Citation = {
      type: "search_result_location",
      search_result_index: p.index,
      source: sourceOf(p),
      start_block_index: 0,
      end_block_index: 1,
      cited_text: seen,
    };
    const answer = reply("m", {}, "Örnek Ali ödemeyi [[iban-1]] hesabına yaptı.");
    (answer.content[0] as unknown as { citations: Citation[] }).citations = [citation];

    // As it came, the citation is refused: the provider's copy holds the placeholder.
    expect(citedQuote(sent, citation)).toMatchObject({ ok: false });

    const out = unmaskReply(answer, back);
    const [put] = (out.content[0] as unknown as { citations: Citation[] }).citations;
    expect(put?.cited_text).toBe(p.blocks[0]);
    const checked = citedQuote(sent, put as Citation);
    expect(checked).toMatchObject({ ok: true });
    expect(checked.ok && checked.text).toContain(IBAN);
    // The reply as it came is unchanged.
    expect((answer.content[0] as unknown as { citations: Citation[] }).citations[0]).toBe(citation);
  });
});

describe("maskRequest: an assistant turn with citations sent back", () => {
  it("masks every string of its citations, so no value leaves", () => {
    const { request, back } = maskRequest(
      base({
        messages: [
          { role: "user", content: [{ type: "text", text: `Hesap ${IBAN} kimin?` }] },
          {
            role: "assistant",
            content: [
              {
                type: "text",
                text: "Hesap Örnek Ali adına.",
                citations: [
                  {
                    type: "search_result_location",
                    source: "passage:pid-1",
                    title: `Ödeme ${EMAIL}`,
                    cited_text: `Ödeme yapılan banka hesabı TR14 0000 0001 2345\n6789 0123 45 Örnek Ali adına.`,
                    search_result_index: 0,
                    start_block_index: 0,
                    end_block_index: 1,
                  },
                  {
                    type: "char_location",
                    document_title: `Belge ${TC}`,
                    cited_text: `Kart ${CARD}, telefon ${PHONE}.`,
                    document_index: 0,
                    start_char_index: 0,
                    end_char_index: 30,
                  },
                ],
              },
            ],
          },
          { role: "user", content: "Peki ya kart?" },
        ],
      }),
    );
    const json = JSON.stringify(request);
    for (const value of [IBAN, EMAIL, TC, CARD, PHONE, "0001", "2345", "6789", "0123"]) {
      expect(json).not.toContain(value);
    }
    const [c1, c2] =
      (
        (request.messages[1]?.content ?? []) as unknown as {
          citations: Record<string, unknown>[];
        }[]
      )[0]?.citations ?? [];
    expect(c1).toMatchObject({
      source: "passage:pid-1",
      title: "Ödeme [[email-1]]",
      cited_text: "Ödeme yapılan banka hesabı [[iban-1]] Örnek Ali adına.",
      search_result_index: 0,
    });
    expect(c2).toMatchObject({
      document_title: "Belge [[tc_kimlik-1]]",
      cited_text: "Kart [[card-1]], telefon [[phone-1]].",
      end_char_index: 30,
    });
    expect(back.get("[[iban-1]]")).toBe(IBAN);
  });
});

describe("unmaskReply: one value written two ways, cited", () => {
  const cited = (out: string[], back: Map<string, string>, k: number, source: string) => {
    const answer = reply("m", {}, "Örnek.");
    (answer.content[0] as unknown as { citations: Citation[] }).citations = [
      {
        type: "search_result_location",
        search_result_index: 0,
        source,
        start_block_index: k,
        end_block_index: k + 1,
        cited_text: out[k] as string,
      },
    ];
    return (unmaskReply(answer, back).content[0] as unknown as { citations: Citation[] })
      .citations[0] as Citation;
  };

  it("gets each cited block back as it was, though the placeholder is shared", () => {
    const body =
      "Ödeme yapılan banka hesabının numarası TR14 0000 0001 2345\n6789 0123 45 olarak yazıldı. " +
      "Örnek Can bu sabah aradı ve numarası 05281234567 olarak not edildi bugün.";
    const sent = sendPassages([
      {
        id: "pid-two",
        recordId: "rec",
        recordTitle: "Örnek belge.pdf",
        recordDate: "2026-05-04",
        body,
        anchors: ["a"],
        score: 1,
      },
    ]);
    const p = sent[0];
    if (!p) throw new Error("no passage");
    const { request, back } = maskRequest(
      base({
        system: `Hesap ${IBAN}, telefon ${PHONE}.`,
        messages: [{ role: "user", content: [searchResultBlock(p)] }],
      }),
    );
    expect(request.system).toBe("Hesap [[iban-1]], telefon [[phone-1]].");
    const out = (
      (request.messages[0]?.content ?? []) as unknown as { content: { text: string }[] }[]
    )[0]?.content.map((b) => b.text) as string[];
    expect(out.join(" ")).toContain("[[iban-1]]");
    expect(out.join(" ")).toContain("[[phone-1]]");
    expect([...back.keys()].sort()).toEqual(["[[iban-1]]", "[[phone-1]]"]);
    let checked = 0;
    out.forEach((text, k) => {
      if (!/\[\[/.test(text)) return;
      const q = citedQuote(sent, cited(out, back, k, sourceOf(p)));
      expect(q, text).toMatchObject({ ok: true });
      checked++;
    });
    expect(checked).toBe(2);
  });

  it("every block of the sample passage that held a value is found in its citation", () => {
    const folder = resolve(dirname(fileURLToPath(import.meta.url)), "../../../eval/pii");
    const samples = (
      JSON.parse(readFileSync(join(folder, "samples.ornek.json"), "utf8")) as {
        note: string;
        text: string;
        spans: unknown[];
      }[]
    ).filter((x) => x.note.startsWith("Örnek") && x.spans.length > 0);
    const sent = sendPassages([
      {
        id: "pid-all",
        recordId: "rec",
        recordTitle: "Örnek belge.pdf",
        recordDate: "2026-05-04",
        body: samples.map((x) => x.text).join("\n"),
        anchors: ["a"],
        score: 1,
      },
    ]);
    const p = sent[0];
    if (!p) throw new Error("no passage");
    const { request, back } = maskRequest(
      base({ messages: [{ role: "user", content: [searchResultBlock(p)] }] }),
    );
    const out = (
      (request.messages[0]?.content ?? []) as unknown as { content: { text: string }[] }[]
    )[0]?.content.map((b) => b.text) as string[];
    let checked = 0;
    out.forEach((text, k) => {
      if (!/\[\[/.test(text)) return;
      expect(citedQuote(sent, cited(out, back, k, sourceOf(p))), text).toMatchObject({ ok: true });
      checked++;
    });
    expect(checked).toBeGreaterThan(20);
  });
});

describe("the cards' own instructions", () => {
  it("hold no identifier, so they need no masking", () => {
    const folder = resolve(dirname(fileURLToPath(import.meta.url)), "../../../workers");
    const files = readdirSync(folder).filter((f) => f.endsWith(".yaml"));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const worker = file.replace(/\.yaml$/, "");
      const parsed = load(readFileSync(join(folder, file), "utf8"), { schema: CORE_SCHEMA });
      const { instructions } = readLoopCard(worker, parsed);
      expect(instructions.length, worker).toBeGreaterThan(0);
      expect(findIdentifiers(instructions), worker).toEqual([]);
    }
  });
});

# Second review of H1b (PR 177, branch `t/H1b-mask-identifiers`): the fixes

Read: the first review, the brief, and the fix commits (0a99a6a, 698cd89, 87c040c, fe3af17, c549606, 880b1e5, c0f74dc): `finders.ts`, `mask.ts`, `eval/pii/parity.py`, the new samples, `test_pii_parity.py`, `test/finders.test.ts`, `test/model-mask.test.ts`; around them `work/passages.ts` (`sentenceBlocks`, `searchResultBlock`, `citedQuote`) and the answerer's request. I ran `mask.ts` and `finders.ts` from the branch under Node 22 in /tmp, with a stub of the contract's placeholder, over eleven block layouts (below). No test suite or build was run. `loop.ts` now equals main.

## The three must-fix findings

**1. White space parity: closed.** `WS_CHARS` is exactly Python's `str.isspace` set (`\t\n\x0b\x0c\r`, `\x1c`-`\x20`, `\x85`, `\xa0`, ` `, ` `-` `, ` `, ` `, ` `, ` `, `　`), so U+FEFF is out and NEL and U+001C-U+001F are in. `WS_LINE` drops the first `\n` and `\r` of that string, which are the right ones. No `\s` is left in a pattern, in `isSpace`, in the compacting or in the phone's `+` check (it was `trimStart`, which counts U+FEFF). The parity file is Python's own answer over every sample with each space swapped for each of 32 separators, plus seven wrapped values over ten line breaks; the TypeScript test fails on any difference, and the record test fails when the file is stale. That holds the next drift too.

**2. A value split across blocks: closed for passages.** A run of neighbouring text blocks is read joined by `\n`, and each value is put back in the block where it starts, the rest cut from the blocks it runs into. What I checked:
- Two blocks (`...2345` | `6789 0123 45 Örnek Ali.`): one `[[iban-1]]` in the first, ` Örnek Ali.` left in the second.
- Three blocks: whole value in the first block's placeholder, the middle block emptied (see new finding 1).
- A non-text block in between: not joined, nothing found. Right: a passage's content is text blocks only, and two search results are two passages.
- At a block edge (value ends a block, or starts the next): masked whole, neighbour untouched. The lookarounds see `\n` at a joint as they saw the string's edge, so joining changes no match inside one block.
- Offsets: `owner()` gives a joint to the block after it; `findIdentifiers` returns spans sorted by start and never overlapping, so the copy-forward in `mask` keeps order. Correct.
- The joint against Python: `sentenceBlocks` cuts only at `\n+` and at a sentence end followed by white space, and trims. Python's IBAN and phone take one white space between groups, so the only cut Python matches across is a single `\n`, which is the joint. Any other cut gives the TypeScript side more than Python (masking too much, never too little). T.C., plate and card take no line break in either copy.
- Cache markers: every block keeps its own fields, `cache_control` and `citations` included.
- The joint is never sent: it lives only in `joined` and in the value kept in `back`.

**3. Values put back in cited text: closed.** `unmaskReply` now puts values back in `citations[].cited_text` of every text block; the test runs `citedQuote` on the round and it passes. A cited text that starts or ends inside a placeholder cannot happen here: the only citations we turn on are `search_result` ones, which cite whole blocks, and a placeholder never crosses a block. No `document` block with citations is sent today.

## New findings

1. **should-fix**: `services/access/src/model/mask.ts`, `mask` (lines with `cutFrom`/`cutTo`). A block that lies wholly inside a value, or that holds only the tail of one, comes out as `""`. Run: `[T("Hesap TR14 0000"), T("0001 2345"), T("6789 0123 45 son.")]` gives `["Hesap [[iban-1]]", "", " son."]`; `[T("Hesap TR14 0000 0001 2345"), T("6789 0123 45")]` gives `["Hesap [[iban-1]]", ""]`. The provider refuses an empty (or white-space only) text block with a 400, so the call fails. No leak. It cannot happen with a passage (`sentenceBlocks` joins a piece under 40 characters to the next one, so a block never holds only part of a value), but the door masks every run of text blocks: tool results, a document's content, the answerer's notes. Smallest fix: when a cut leaves a block with no non-space text, keep the joint's line break or a single neutral character there (and say why in a comment), plus a unit test with three blocks and a value-only tail.

2. **should-fix**: `services/access/src/model/mask.ts`, `mapContent` / `mapBlock`. Since fix 3 the reply's `cited_text` holds the real value. A text block sent back in a later request (an assistant turn with its `citations`) is masked in `text` only; its `citations[].cited_text` goes out in clear. Run: a request text block with `citations: [{ cited_text: "IBAN TR14 0000 0001 2345 6789 0123 45" }]` is sent unchanged. No code sends an assistant turn back today (every caller sends one user turn), so this is a latent leak, opened by the fix. Smallest fix: in `mapContent`, mask each citation's `cited_text` as a single text (and `document_title` while there), with one test.

3. **should-fix** (small): `mask.ts`, `placeholderFor`. The key is the kind and the exact text, and a value read across a joint holds the `\n`. So one IBAN sent whole in one place and wrapped in another gets two placeholders (`[[iban-1]]` and `[[iban-2]]` in my run): the model reads two accounts where there is one. No leak, a small loss of meaning. Fix: key on the kind and the value with white space removed, keep the first text met for `back`.

Not a finding: joining unrelated neighbouring blocks can mask digits that only look like a value across the joint (`Toplam adet 0532` | `123 45 67 kalem` became `[[phone-1]]`). That masks more than Python, never less, and the reply gets it back.

merge after fixes (should-fix 1 and 2 are small; none of the three original must-fix findings is open)

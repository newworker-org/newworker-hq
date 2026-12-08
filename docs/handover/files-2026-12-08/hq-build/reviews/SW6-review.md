# SW6 review: answer and fact quality (PR 203, branch t/SW6-answer-quality)

Reviewed 7 Dec 2026 against origin/main, diff only plus surrounding code. Nothing was run but a small node check of the new regex.

What holds up: the follow-up subject cannot cross Brains or people. `earlierTurnOf` (services/access/src/data/answer.ts:472) runs inside `inBrain`, filters `brain_id = $1` and joins on the same `conversation_id`, and only the conversation's starter can add a turn (data/ask.ts:610). It makes no model call. An exam answer has no conversation, so it gets null. When the earlier answer rested on nothing, the earlier question is used, which is harmless. The cache mark goes through the money wrapper: model/index.ts reads `cache_control` and model/price.ts prices cache reads and writes, and config/models.yaml carries cache prices for claude-haiku-5-5. The date helper only changes what is drawn: FixForm.tsx:33 still edits the raw `claim.body`. The four test-price changes (checker, sorter, named-run, hold-level3) are honest: they add the cache prices that the wrapper now needs, and they assert nothing less. The checker test now asserts the marked block, which is stricter than before.

1. **must-fix**: services/access/src/work/checker.ts:91-96 (`SOURCE_WORD`, `NOT_STATED`) and :309. The code check marks real facts "broken", with no model call and nothing a person sees first. The verb list holds verbs of absence as well as verbs of not stating: `bulunmamaktadır`, `bulunmuyor`, `verilmemiştir`, `verilmiyor`, `bilgi yok`. `SOURCE_WORD` also matches any "belge", "dosya", "metin" or "kaynak" anywhere in the sentence. I checked these with node:
   - "Belgede firmanın vergi borcu bulunmamaktadır." returns true. This is the real content of a tax clearance letter, so a true fact is dropped.
   - "Dosyada imzalı sözleşme bulunmamaktadır." returns true.
   - "Kaynak firma ile yapılan sözleşmede cezai şart yer almamaktadır." returns true ("kaynak" here means welding, not source).
   - "Metin olarak gönderilen teklifte KDV belirtilmemiştir." returns true.

   Your example "Sözleşmede ceza maddesi yoktur." is kept only because "sözleşme" is not in the list. "Belgede ceza maddesi yer almamaktadır." would be dropped, and for a contract that is a real fact.

   **What should happen:** code drops only a sentence whose subject is the source itself and whose verb is a verb of stating.

   **Smallest fix:**
   - Anchor the source word at the start of the sentence (`^\s*(kaynak|alıntı|kaynak metin)(ta|da|…)\b`). Drop "belge", "dosya" and "metin" on their own, because they are often the document a fact is about.
   - Keep only verbs of stating (yazmamaktadır, belirtilmemiştir/-mektedir, yer almamaktadır, geçmemektedir, "bilgi … yer almamaktadır").
   - Remove `bulunmamaktadır`, `bulunmuyor`, `verilmemiştir`, `verilmemektedir`, `verilmiyor` and the bare `bilgi yok`.
   - Add the three true sentences above to the "is kept" table in test/checker-view.test.ts.
   - Better still, also add the rule to the Checker's instructions in workers/checker.yaml, so that the model, not a regex, judges the doubtful cases. See 3: this also lengthens the cached prefix.

2. **must-fix**: services/access/src/work/reader.ts:566 and :750 (`isFileName`). Every thing whose name equals the file's title, without its extension, is refused. Files are very often named after the company or person they are about: "Örnek Bursa Ambalaj A.Ş..pdf" for a supplier's papers, "Örnek Kişi.pdf" for a personnel file. Every fact about that company or person from its own file is then refused as `thing_is_file_name`, a silent loss of the most central facts. The finding was narrower: a label such as "Fatura 1", made from the file name, with no real name in the text.

   **What should happen:** refuse only when the name equals the title AND the name is not in the passage body or its heading. Then it came only from the title, which `nameIsInText` lets through today.

   **Smallest fix:** in `readerRun`, refuse when `isFileName(name, rec.title) && !nameIsInText(name, checked.passage, "")`. Add a test in which the company is named in both the file name and the text, and is kept.

3. **must-fix**: services/access/src/work/checker.ts:341 and work/sorter.ts:137, against brief item 4 ("fix it … so the shared instructions are cached"). The mark is now on the system block, but the block is still too short to be cached. The Checker's instructions are 338 English words (1,987 characters) and the Sorter's 361 words (2,014 characters), about 430 to 480 tokens each. That is under the 512-token minimum the PR itself cites for Haiku 5.5. The provider skips caching under the minimum without any error, so both workers will most likely still read 0 cached tokens. The PR says so too ("a read may still show 0"), and leaves it for the next live run.

   **What should happen:** the cached prefix is over the minimum.

   **Smallest fix (either one):**
   - (a) Lengthen the instructions with real rules that are owed anyway. For the Checker, the "only says what the source does not state" rule from 1 and the S12 cases. Then show a token count from the fake or a count, not a guess.
   - (b) For the Checker, put the record's shared view in its own user content block with a second mark, so every chunk of one record shares instructions plus record. That prefix is always far over 512.

   Add a test that the marked prefix is at least 512 tokens, estimated by characters and set safely high.

4. **should-fix**: services/access/src/work/answerer.ts:159-167 (`withSubject`). The earlier subject is always added unless the follow-up already contains it word for word. If the follow-up changes subject ("Peki Örnek Bursa Lojistik Ltd. Şti. için?"), the query becomes "… için? (Örnek Bursa Ambalaj A.Ş.)", and the search and the sort carry both companies. The answer can then rest on the wrong one. QReCC-style rewriting resolves references; it does not stack subjects.

   **What should happen:** carry the subject only when the follow-up names no thing of its own.

   **Smallest fix:** skip the carry when the asked question contains a name of a thing in the Brain. Cheaper: skip it when the sort of the asked question returns `names.length > 0`. Add a test in which turn 2 names the second company and the sort and rewrites do not carry the first.

5. **should-fix**: services/access/src/data/answer.ts:487-493. The earlier turn's things are read with no view: no level or section of the current asker, and no check that the fact is still live. If the asker's level or sections were lowered between turns, or the fact was since rejected or put under a higher level, the name of a thing they can no longer see still steers their search. The rewrite text is sent to the model, so the name reaches the model under the new, lower view. It is the same person and only a thing name, so this is low, but rule 3's spirit is "every knowledge read takes the view".

   **Smallest fix:** join `c.state = 'live'` and the asker's current view (the same `READABLE` and level and section filter that `listsOf` uses) in the things query.

6. **should-fix**: apps/hq/src/review/Understood.tsx:27 and apps/hq/src/waiting/ClashGroup.tsx:58 still draw `claim.short || claim.body…` raw. A fact's ISO dates still show there, in Bekleyen's clash group title and in Review. Brief item 3 says the one place fact text is drawn, used by sheets, Bekleyen and Ask.

   **Smallest fix:** wrap both in `readDates(...)`, one line each.

7. **should-fix**: apps/hq/src/ui/read-dates.ts:9. The look-ahead `(?![\d-])` lets a time follow: "2022-07-15T10:00" becomes "15 Tem 2022T10:00".

   **Smallest fix:** add `T` to the negative look-ahead (`(?![\d\-T:])`), and add one test row.

8. **should-fix**: brief item 2(d). Düzeltici requests are taken out of `batchFiles`, `dropLines` and Ask's starter only. I did not find the same `not exists (… change_set.instruction_record_id …)` in the other record readers that list a Brain's sources (data/knowledge.ts, data/search.ts, data/file-actions.ts were not changed). Either show that none of them lists records on screen, or add the same filter there. One test that lists a Brain's files with a fix request present and asserts that it is absent would settle it.

merge after fixes

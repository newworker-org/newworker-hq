# Review of PR 174, N0 (branch t/N0-no-real-names)

No must-fix. One should-fix.

1. should-fix: services/record/tests/test_reader_pdf.py (lines 531, 538, 619-621, 630-638, 650-654). The brief names only "Muse" in clean.test.tsx and the prototype; this PR also swaps "MUSE" for "DERE" in the PDF reader tests. That is right, because the old word was the same company, and the grep on origin/main would have found it. Meaning is kept. Each test still has the same letter count, the same split point (2+2, 3+1), the same expected result and the same Turkish letters beside it (İ, Ç, Ş). The test that pins "no made-up space between letters at a touching step" still does. But the first two tests build real PDFs with a font, and the reader's space heuristic reads glyph widths (`first.advance`, `first.blank`, `pdf.py` ~l.366). D, E and R are narrower than M and U, so a width-based fault could change the result. I did not run the suite (the rule says nothing heavy). The author should say in the PR that `pytest services/record/tests/test_reader_pdf.py` passed. If it fails, use a word with wide letters (for example "MERE").

Checks asked for:
- Grep `muse|idema|adastec|akhan` on origin/t/N0-no-real-names: the only hits are substrings inside code names (`decideMatch`, `outsideMap`, `outside_map`, in services/access/src and its tests). None names a company. No hit in design/prototype, workers, apps or docs.
- clean.test.tsx: "Örnek Ajans ile kurulum süresi **12 hafta**." gives "Örnek Ajans ile kurulum süresi 12 hafta." The test still checks that markdown is stripped. Honest.
- hq-preview-v5.html: only the comment in line 5 held the name; it is the only prototype change. The look is untouched.
- research-plan.yaml: ("Örnek Global", not "Örnek") still teaches the same thing: a short name is ambiguous without its second word. The lesson reads right. No test or hash pins this card's text (`scripts/lib/config.test.ts` only lists the card's name; I found no card hash in scripts or workers). Nothing else needed updating.
- No contracts, migrations or packages/contracts touched. No new file.

merge after fixes

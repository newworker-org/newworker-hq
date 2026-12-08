# SW3. Flows that break: Düzeltici from a fact, duplicates, reload during upload, Git search

Written 7 Dec 2026 by the v1 controller, against origin/main f220669. Size M to L. Branch `t/SW3-flows`, worktree `/home/user/wt/SW3`.

Read the findings **S1, S4, S5, S6, S8, M2, M3** in `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md` and look at the shots it names in `/mnt/project-files/hq-build/shots/walk-dec07/` (36 to 38, 61, 62, 66, 66b, 68, 69, 76, 51). Those findings are the brief. Do them in this order; S1 matters most.

## You own
`apps/hq/src/changes/`, `apps/hq/src/sheets/`, `apps/hq/src/upload/`, `apps/hq/src/review/` (but not the personal-data sentence in `review/words.ts`), `apps/hq/src/shell/GitList.tsx`, `services/access/src/work/duzeltici*.ts`, `services/access/src/data/changes.ts`, `routes/changes.ts`, `data/review.ts`, `data/uploads.ts`, `data/search.ts` and their tests. Touch nothing else, except to import. Other builders work now on `apps/hq/src/waiting/`, Geçmiş, the strip, the counts (`places/`, `shell/Strip.tsx`, `frame/`, `data/live.ts`, `data/brains.ts`, `data/queue.ts`) and the mask (`services/access/src/model/`, the record service).

## What done looks like
1. **S1.** A request made from a fact's sheet carries that fact's id and the Düzeltici starts from it: the set always holds that fact (old line against new line), also when the fact is `proposed` or waiting in Bekleyen (say on the card that it is still waiting, do not fail with no_match). Use the contract's `POST changes` body as it is; if it has no field for a target fact, put the target in the form the contract allows today (read `docs/contracts/api.md` on changes) and list the exact contract wording you need in your report. A failed set says why in plain Turkish. The page stops calling a route that answers 404 (`tasks/<id>/steps`). Tests: from a live fact, from a proposed fact, a fact of another Brain is never reached.
2. **S4, S5.** A seen file counts under Tekrar with the state word "Zaten vardı", never under Okunamayan. A drop where no file is new shows "Bu dosyaların hepsi zaten Beyinde. Gönderilecek bir şey yok." and only Kapat.
3. **S6.** After a reload the running drop reopens with its steps; each past drop shows its time and first file name ("7 Ara 11:21 · Fatura 1.pdf ve 43 dosya").
4. **S8.** Git finds thing names and record titles (the Brain in scope, keyed, limit 8) before it offers to ask.
5. **M2, M3.** "Elle düzelt" and "Düzeltici'ye anlat". A change card is titled with the request's first words and its date; opened from a file, the list shows that file's changes.
6. Layout: clean and calm, few words, one main action a panel.

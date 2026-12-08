# Review: A4 Part A, the words (branch `t/A4-turkish-true`, PR 157)

Reviewed 6 Dec 2026 against `/mnt/project-files/hq-build/briefs/A4.md`, Part A. One commit, d773a8f, 35 files.

The words match the brief's table, file by file. Nothing outside Part A's lines was touched (`Brain.tsx` only `NotFound`, `Item.tsx` only the trust map and its import, `Picker.tsx` only the group head). No contract files. Nothing in `config/` that code matches on was translated: question `code`s, section `code`s, `color`, `us_only`, `sensitivity_floor` and the order are unchanged. `rounds.ts` selects `body` by `code` and hands it to the model as text, so the model now gets Turkish questions (the PR says so). No service, eval or test pins an old English label or body (searched `services/`, `eval/`, `packages/`; only `design/prototype` and comments still hold them).

## Findings

1. **must-fix**, `apps/hq/src/turkish.test.tsx:41-50` (`texts()`). The test reads `document.body.textContent`, which joins the text of neighbouring elements with no space between them. A table head row becomes `TIMEBRAINWORKERSTEPCOST`, and the Unicode word-edge regex finds none of those words, because each one touches letters from the next cell. I checked: with main's Live and Beyinler head rows, `Time`, `Brain`, `Worker`, `Step`, `Cost`, `Sector`, `Claims` and `Gaps` are all missed. That is why the run on main found only 6 misses, mostly from `document.title` and the config: the test would also pass with every column head, button and label still in English, as long as `document.title` was Turkish. The brief says "the body's textContent", so the builder followed the brief, but the test does not do what it is for. Smallest fix: check every text node on its own (`document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)`, and push each `node.data`), plus the attributes and the title as now. Then paste the failing output on main again: it should list the Live and Beyinler heads, `NEW BRAIN`, `NAME`, `Create` and so on.

2. **should-fix**, `apps/hq/src/turkish.test.tsx:105-109` (`/today`). It opens `/today` with `signedIn` only, which has no `GET /api/queue?...` reply, so the screen checked is the failure state ("Liste okunamadı"), not a list. Item words (the trust word, the kinds, dates) are never checked. Fix: add `"GET /api/queue?state=open&limit=50"` with a few items from `waiting/bekleyen.test.tsx`'s fixtures, and wait for a line before `noEnglish`.

3. **should-fix**, `apps/hq/src/turkish.test.tsx:111-122` (phase panel). It renders `PhaseBits` alone, so the bar of a public Brain (the picker's group heads, "Dış Beyin", the counts) is not checked. Fix: also open `/brains/ornek-kimya` (the public Brain of `frame/frame.test.tsx`'s replies) and run `noEnglish` on the whole page with the panel open.

4. **should-fix**, missing tests for A4 (P2) and A3. Nothing tests the new behaviour of the back button (`← Geri` when the two titles are the same; `aria-label="Geri: …"`), the marks line being left out at `marks: 0`, or `Denetçi: tutmuyor` and `emin değil` still showing. The thousands dot on Beyinler is not tested either (the fixtures' numbers are all under 1,000). Fix: one test in `shell/panel.test.tsx` that opens two entries with the same title; in `sheets/sheets.test.tsx`, one claim with `marks: 0` and verdict `broken`; one Brain card with `claims: 23000` in `brains.test.tsx` that expects `23.000 bilgi`.

5. **should-fix**, `apps/hq/src/frame/phases.ts:58` and `frame/Picker.tsx:45` (the words, not the code). Without "P3" in front of it, the phase word `Yükleniyor` now stands alone as a picker group head and in the bar. It reads like the app's own loading line ("Yükleniyor.", `sheets/words.ts`, `ui/states`): a person sees a group head that says the list is loading. In the same way, at P0 the bar shows the phase `Bulundu` next to the count `Bulundu 3`, with two meanings. `PHASE_WORD` lives in `frame/kind.ts`, which is not Part A's file, so this is for the lead: for example `Veri yükleniyor` / `Yüklemede` for P3, and `Aday` or `Keşfedildi` for P0.

6. **should-fix**, `apps/hq/src/frame/PhasePanel.tsx:202`, `Eksikler Beynin açık işleri olarak kalır.` The app writes Beyin as a name with an apostrophe (`Beyin'e sor`, the field of the Ask panel), so the possessive is `Beyin'in`, not `Beynin`. Better: `Eksikler, Beyin'in açık işleri olarak kalır.` The brief gave `Beynin`, so this is a brief wording to correct, not a builder fault.

7. **should-fix**, Turkish wording in `config/questions.yaml`. These bodies are shown on screen and handed to the model, so a vague question gives a vague research round. Each one below reads badly to a native speaker; all were given by the brief.
   - D2 `Bu kayıtlar ne kadar?` reads as "how much do these records cost". Better: `Ne kadar kayıt var?`
   - N2 `Önemli şeyleri onlara kim sağlıyor?` is stiff and vague. Better: `Önemli tedarikçileri kimler?`
   - P2 `Bu sıkıntıyı her gün kim yaşıyor?`: "bu sıkıntı" points back to nothing, and the model gets the sentence alone. Better: `Bu işin sıkıntısını her gün kim yaşıyor?` or `Her gün en çok kim zorlanıyor?`
   - P3 `Bilgi işlemlerini kim yönetiyor?`: "bilgi işlemleri" means "information operations", not the IT department. Also the label `Bilgi işlem` sits beside the column `BİLGİ`, where bilgi means a claim. Better: label `BT`, body `BT tarafını (bilgi işlemi) kim yönetiyor?`
   - F2 `İlk hangi iki ajan?` and F3 `Hangi fiyat aralığı?` are fragments. Better: `İlk hangi iki ajanla başlamalı?` and `Hangi fiyat aralığı uygun?`
   - own R1 `Her şirket nerede duruyor?` is a calque that reads as "where is each company physically". Better: `Her şirketle hangi aşamadayız?`
   - own R2 `Sıradaki temas ne?` is a calque. Better: `Her şirketle sıradaki adım ne?`
   - own Y2 `Ne açıkta kaldı?`: "açıkta kalmak" means "left out in the cold" or "left exposed". Better: `Neler hâlâ açık?`
   - Smaller ones: I1 `Resmi olarak bu hangi şirket?` (word order); N1 `Ana ortakları kimler?`; Y1 `Cirosu ne kadar, nasıl değişti?`; B1 label `Ne satıyorlar`, to agree with its body.

8. **should-fix**, `apps/hq/src/places/NewBrain.tsx:81` and `:86`. One dialog says both `cevabı` ("HQ'nun cevabı okunamadı") and `yanıt` ("HQ yanıt vermedi"). Use one word: `Beyin oluşturuldu, ama HQ'nun yanıtı okunamadı.` The suffix `HQ'nun` is right (said "ha-kü").

9. **should-fix**, `apps/hq/src/ui/words.ts:13,25` (Live's AJAN column). A worker the map does not know falls back to `Çalışan`, which in Turkish means a human employee, and stands under the head `AJAN`. The Live test now expects `Çalışan` for `analyst`. Two words for one thing, and the second suggests a person. The fallback is the strip's existing word; changing it to `Ajan` is one line and one expected value in `strip.test.tsx` and `live.test.tsx`. Also `sorter: "Sıralayıcı"`, while the record state for sorted is `Ayrıldı`: consider `Ayırıcı`, for one word for one step.

## The three existing tests the builder changed

- `look.test.ts`, `waiting/Item.tsx:19` changed to `:20`: honest. The new import moved the `bg-yellow` line of `NeedsMark` down one line. Line 20 is that line, and the check is unchanged.
- `sheets/sheets.test.tsx`, "Denetçi: tutuyor": honest. The brief asks that the line be left out when the trust word is `Denetlendi`. The test now asserts that it is absent and that `Denetlendi` is present, which checks more, not less. The `tutmuyor` and `emin değil` side has no test (finding 4).
- `places/brains.test.tsx`, the empty-state test: honest. The behaviour changed by the brief (our own Brain is now a row), so the old case "only our own Brain shows the empty text" became two tests: own-only shows one row linking to `/map` with no empty text, and `brains: []` shows the empty text. The first test still checks that archived Brains are left out.

The other test changes (ask, clean, frame, phase, phase-service, dates, live, panel, strip, shell, zones) change expected words only. One exception: `/geri/` became `/Geri/` in name queries. That follows the new `aria-label`, and it is not looser.

merge after fixes

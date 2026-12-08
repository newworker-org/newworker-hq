# Review of B4B (the sheets in the side panel, Aç, Düzelt)

Reviewer: a fresh reviewer, 6 Dec 2026. Branch `t/B4B-sheet-panel`, one commit `df44431` on top of the B4A merge (`2c859cc`). Worktree `/home/user/wt/B4B`, diff `/tmp/B4B.diff`.

Count: **1 must fix, 6 should fix, 9 notes.**

## Must fix before merge

### 1. A too-long body is sent unchecked, and the refusal tells the person to reload (the edit is lost)
`apps/hq/src/sheets/FixForm.tsx:51-56` (and the textarea at `:92`).
The form checks the short (48) and the dates, but never the body against `replaceBody` (`packages/contracts/src/api.ts:613`: `body` is `trim().min(1).max(4000)`). `api.replaceClaim` does not parse it either (`api/client.ts:257`). The textarea has no `maxLength`.
Case: a person pastes a 4,500-character paragraph and presses Kaydet. The route answers `400 bad_request` (`services/access/src/routes/sheets.ts`, `replaceBody.safeParse` fails). The form maps every `bad_request` to "Bu bilgi artık güncel değil; sayfayı yenileyin." That is false (the fact is still live), and following it (a reload) throws away what they typed. The brief's order puts "sends an unvalidated body" and "loses the person's edit" first.
Smallest fix: run `replaceBody.safeParse(sent)` before `save.mutate()`; when it fails, show one line of its own (for example "Bilgi en çok 4.000 karakter olabilir.") and keep Kaydet `aria-disabled`; add `maxLength={4000}` and a count beside "Bilgi" as the short field has. One test: 4,001 characters, no POST is made, the line shows.

## Should fix

### 2. A date-only fix (or a body fix) silently replaces the short the form shows
`FixForm.tsx:38` and `:54`. The short is sent only when it changed. The service then writes "body cut to 48 characters at the last space" (brief, step 2). The form showed the old short in its field as the value to be saved, so what is saved is not what the person saw.
Case: a fact with short "Sözleşme yenilenecek"; the person changes only Bitiş günü. The new claim's short becomes "Örnek Kimya, mevcut sözleşmesini 31 Mart 2027'de" (the cut of the body). Every list that shows shorts (thing sheet, source sheet, Bekleyen) now shows that.
Smallest fix: always send the short field's value (it is never empty, it starts as the old short); or, if the lead keeps "only changed fields", empty the short field when the body changes and say "boş bırakırsanız bilgiden kısaltılır". The brief's test "sends exactly the changed fields" pins today's behaviour, so the lead should rule; I lean to always sending it.

### 3. The cut of a long text is a character guess: a "Tümünü oku" that does nothing, and blocks over three lines
`apps/hq/src/sheets/parts.tsx:35`. `long` is `text.length > 140 || lines > 3`; `line-clamp-3` is applied only then.
Case A (a control that does nothing, design 3): the report lead in shot `2-thing-sheet-1536x730.png` is about 170 characters at 13 px in the 430 px panel and fits in three lines; "Tümünü oku" is drawn under it and pressing it changes nothing on screen.
Case B (a block over three lines): on a phone the panel is about 360 px wide; a 130-character body at 16 px is four lines and is not clamped.
Smallest fix: always apply `line-clamp-3`, and decide whether to draw the button by measuring (`scrollHeight > clientHeight` in a `useLayoutEffect` plus a `ResizeObserver`), not by counting characters. The test "cuts a body of more than three lines" only checks `data-cut` for a 12-sentence text; it would still pass.

### 4. The source sheet guesses "the text was cut" from 97% of 200,000, and is wrong both ways
`apps/hq/src/sheets/SourceSheet.tsx:21`.
Case A: a whole file of 195,000 characters says "Metnin başı gösteriliyor; kayıt daha uzun." (false).
Case B: a 400,000-character file whose next whole passage was 60,000 characters stops at about 150,000; no line is shown (the service stops before the next passage would pass the bound, `data/sheets.ts`). Case C: passages above the asker's level are left out, so the count is lower still.
The brief says to show the line "when the record's text stopped at the bound", but the contract gives no flag (contract request 3). A guess that is wrong both ways is worse than no line.
Smallest fix: until request 3 lands, drop the guess and show nothing, or show a neutral line whenever pages are present and the last page shown is not the record's last (the screen cannot know that either), so: drop it and list it under "not done". Also stop duplicating the service constant (`RECORD_TEXT_BOUND`).

### 5. The thing sheet ignores the Onlar view: ties lead into areas only we see
`apps/hq/src/sheets/ThingSheet.tsx:99-117`. The Map in the Onlar view hides `us_only` areas with their things and ties (`map/place.ts` `forView`), and the frame does the same for counts. The thing sheet lists every tie the service sends, and a press opens that thing's sheet with all its bilgi.
Case: in the Onlar view, shown to the customer, a person opens "Örnek Kimya"; "Bağlı olduğu" lists "Örnek Gelir" in an `us_only` area ("Bizim için"), and one press shows its facts on the customer's screen.
Smallest fix: read the current view (as `Brain.tsx` passes it to `BrainMapView`) and, in the Onlar view, drop ties whose other end is not among the Map's visible things (`forView(map, "their").things`), and do not offer Aç for a thing in a hidden area. The contract's `claimRef` has no `section_code`, so the bilgi rows themselves cannot be filtered on the screen; say so to the lead.

### 6. Focus is lost after Vazgeç, Esc and Kaydet
`FixForm.tsx:80-86` and the `onCancel`/`onDone` paths in `FactSheet.tsx`. Esc and Vazgeç unmount the form while the focus is in it, so the focus falls to `body`; the next Esc then closes the whole panel (keyboard.tsx sends focus to Sor when it is on `body`). After Kaydet the panel shows a new entry (`Body key={current.id}`) and the focus also falls to `body`.
Smallest fix: keep a ref to the Düzelt button and focus it after cancel; after a save, focus the new sheet's first heading or the "Elle düzeltildi" line (give the fact sheet an `h3`, see note 13, with `tabIndex={-1}`). Add one keyboard test: Esc in the form, then `document.activeElement` is Düzelt.

### 7. After a 400 (the fact is no longer live) the sheet stays stale
`FixForm.tsx:57-62`. Only success invalidates. A `400` (someone else fixed it first) or a `404` leaves the claim query as it was: the sheet still says live and keeps Düzelt, and the line tells the person to reload the page, which loses both the typed text and the panel (the panel is not in the address).
Smallest fix: `onError`: when the code is `bad_request` or `not_found`, `invalidateQueries({ queryKey: ["brains", slug, "claim", claim.id] })` so the sheet shows "Eskidi" with the typed text still in the form; change the 400 line to not ask for a reload ("Bu bilgi artık güncel değil; yazdığınız duruyor.") once finding 1 has its own line. (The brief fixes the 400 wording; the lead should rule.)

Also: the screenshots are not as the brief asks. They are at 1536x730 and 1440x900, in `shots/B4B/`; the brief asks for 1536x730, **1280x600 and 390x844**, in `shots/B4/`. There is no phone shot, so the sheet as a phone sheet, the fix form on a phone and finding 3 case B were never seen. I count this under should fix 6 only in spirit; list it for the builder.

## Notes

8. **"Elle düzeltildi" is lost after a reload** (builder's weak spot). As the brief allows: the mark comes only from the panel entry (`replaces`), and contract request 1 is the fix. Sound within the brief. The mark is kept when the person walks back and forward through the back line, and not when the new fact is opened from anywhere else; say this in the PR.
9. **A date cannot be cleared** (builder's weak spot). True and unfixable on the screen: `replaceBody` has `day.optional()`, no `null`. The comment at `FixForm.tsx:34` says so. Add it to contract request 1 or a new one ("`true_to: null` ends an open period... or opens a closed one").
10. **The back line reads "← Bilgi  Bilgi"** after a fix (shot 6) and after a fact opened from a fact. Harmless but reads as a stutter. Smallest fix: give the fact entry an optional `short` in its payload (as `thing` has `name`) and let `titleOf` use it.
11. **The panel keeps a sheet of another Brain.** The payload carries its own slug, so the sheet always asks the right Brain and the service checks it; but the panel does not close or relabel when the person moves to another Brain, so Brain A's fact (with Düzelt) can stand beside Brain B's Map. No leak above the person's own rights; in a meeting with customer B it shows A's words. Consider closing the panel, or naming the Brain on the sheet, when the scope's slug differs from the entry's. This is shared panel behaviour, so it is the lead's call.
12. **Kaydet waits for the whole refetch.** `onSuccess` awaits `invalidateQueries` on `["brains", slug]`, which includes the Map (heavy) before the new fact shows. If the person presses Vazgeç or closes the panel meanwhile, `onDone` still runs and `panel.open` reopens a closed panel (the panel "never opens by itself"). Smallest fix: call `onDone` first and invalidate without awaiting.
13. **The fact sheet has no heading** (the thing and source sheets have an `h3`). A screen reader user lands on the trust word. Give the body (or the short) an `h3`.
14. **Düzelt flashes in an archived Brain** while the brain query is loading (`FactSheet.tsx:25`: `undefined` reads as not archived). Usually the brain is cached from the page. Smallest fix: `canFix` also needs the brain's data to be present.
15. **Tests that assert nothing:** `sheets.test.tsx:245-253` defines `openFact` and then `void openFact`; `:363` `void brains`. Remove them. Missing tests the brief's list implies: the source sheet's states (404, the cut line), a 403 `cross_site` line, a fact whose `quote` and `passage` are null, a short over 48 blocking Kaydet, bad dates blocking Kaydet.
16. **Files outside the brief's B4B list:** `apps/hq/src/shell/panel.tsx` (B4A's seam; adds the optional `fact.replaces`). Additive and needed for the mark; B8B only calls `panel.open("fact", { slug, id })`, which still types. Name it in the PR.

## What I checked and found sound

- `pnpm --filter @hq/app test`: 35 files, 504 tests passed (includes `look.test.ts`). `pnpm typecheck` clean. `pnpm lint`: no finding in the touched files.
- Every read goes through `thingQuery`/`claimQuery`/`recordQuery` with the entry's slug; nothing is shown that the service did not send, and the service seals by Brain and level (B4A). No sheet builds a fact from the Map or from cache of another key. Keys sit under `["brains", slug]`, so the 201's invalidation reaches the Map, the brain, the thing, the old claim and the record; inactive ones refetch on mount (staleTime 30 s). The test counts the old claim asked twice.
- The POST body: `body` always (trimmed), `short`/`true_from`/`true_to` only when changed; the dates check matches the contract's refine. Double submit is guarded (`isPending`). A refusal keeps the typed text (tested for 400 and 409).
- Refusal lines: 400, 409 `brain_archived`, 404, 403 `cross_site`, offline, other; plain Turkish.
- Esc in the form: React's handler calls `preventDefault`, and the frame's listener (`shell/keyboard.tsx:69`) skips a prevented event, so the panel stays (tested).
- Aç: only on a thing's card, not on a hole or the Brain's own dot; the old comment is gone. Ties open the other thing; rows open the fact; the source button opens the source; Geri walks back (tested).
- 10,000 on the Map, 200 sent: "10.000 bilgi · ilk 200 gösteriliyor", 7 rows a kind until "Tümü (N)" (tested). Kind groups are typed `Record<ClaimKind, string>`, so a new kind breaks the build rather than vanishing.
- Design: only token classes (`text-risk`, `bg-night`, `grey-*`, `data-*`), no radius, shadow or gradient; trust marks never yellow; screen words Turkish and plain; every sample "Örnek". Area colour index matches the Map's (`(i % 6) + 1` over sections by `pos`).
- I looked at shots 2, 3, 5 and 6 at 1536x730. They match the list.

## What I could not check

- The phone sheet (390x844) and 1280x600: no shots, and I did not run Playwright.
- Screen reader output beyond reading the roles and names in code.
- The service side (B4A, already merged) beyond reading the replace route to confirm finding 1.

# A2 review: clash decisions you can see and undo (PR 160, `t/A2-clash-compare`)

Reviewed 6 Dec 2026 against `/mnt/project-files/hq-build/briefs/A2.md`, diff `origin/main...origin/t/A2-clash-compare` (5 commits, `apps/hq/` only). The branch is on today's `origin/main` (merge base 80fa287). Step 6 was rightly skipped: on `origin/main`, `other_claim_ids` is in `sortItemPayload` (api.ts:864) and not in `queueLine`. No contract, migration, probe or service file is touched.

Changed existing tests:
- `bekleyen.test.tsx`: `HOLD.ms = 0` in `beforeEach`, as the brief asks. Honest.
- `bekleyen.test.tsx`, "a line pointed at shows its fact's short line…": moved from 3 lines to 5, and expects 3 claim reads at once instead of 0. Honest: the brief now has the group read its first three examples straight away. The test still pins that a line taken out reads nothing until asked (lines 4 and 5).
- `sheets.test.tsx`, the Düzelt test: `short` is no longer expected in the body. This is the change the brief asks for.
- `look.test.ts`: the yellow pin moved from `Item.tsx:19` to `:23`. The same `NeedsMark`, honest.

## Findings

1. **must-fix**: `apps/hq/src/waiting/ClashGroup.tsx:65` (GroupLine, "Gruba geri koy" has only `disabled={locked}`).
   **What happens:** the person takes line X out of a group and presses Onayla or Yenisi geçsin on X, so `item:X` is held. During the hold, "Gruba geri koy" on X still works. After the press, `isApart` is false, `ItemBody` unmounts, and X's HoldStrip with its Geri al goes with it. The hold keeps running in `hold.ts` and sends X's own decision 10 s later. No strip is shown and nothing can undo it. If the person then decides the group, `except` no longer holds X. X has been decided on its own against the person's last choice, and the group call then meets an item that is already closed. This is a decision the person cannot see or undo, and two decisions aimed at one item.
   **What should happen:** a line whose own decision is held or sending cannot be put back.
   **Smallest fix:** in GroupLine, `const own = useDecisionOutcome(...)` (already called: keep its return) and `disabled={locked || (own !== null && own.phase !== "failed")}` on both buttons. Or call `cancelHold(\`item:${line.id}\`)` in `putBack`. Add a test: take out, Onayla, Gruba geri koy is off.

2. **must-fix**: `apps/hq/src/waiting/Item.tsx:269` and `ClashGroup.tsx:316`.
   **What happens:** a held line still shows `<NeedsMark />`, the yellow square. The brief says: "No yellow on a held line (it is decided, design 2)."
   **Smallest fix:** `{holding ? <i aria-hidden="true" className="block size-square flex-none" /> : <NeedsMark />}` in both rows, so the column keeps its width. Add a test assertion. Leave the `look.test.ts` pin on `NeedsMark` as it is.

3. **should-fix**: `apps/hq/src/waiting/ClashGroup.tsx:242`.
   **What happens:** the held group's strip says `· ${openCount} iş`. With lines taken out, the decision applies to `rest = openCount - apart.length`. So with 1 of 3 taken out the strip says "3 iş", while the panel said "2 işe uygulanır". The strip overstates what will be written.
   **Smallest fix:** `W.onlyN(rest)`, which needs `rest` computed before `decideNow`.

4. **should-fix**: `apps/hq/src/waiting/hold.ts:140` with `:92`, a reload or close during a hold.
   **What happens:** `pagehide` sends with keepalive, but the success branch (`clearDraft`) never runs in a page that is going away. The draft keeps `unsent: true`, and `?is=` is still in the address. After a reload, if the new `GET /queue` reaches the service before the keepalive POST lands (two connections, no order), the line is still listed and says "Bu karar kaydedilmedi…" about a decision that was in fact saved. The person presses again and gets the already-decided sentence. There is no double write, but the screen states something untrue. The same draft is the only signal when a keepalive call fails silently (a 401 on the way to Cloudflare's sign-in, a 64 KB keepalive quota), so it must stay.
   **Smallest fix:** on `pagehide`, rewrite each sent hold's draft with `left: true` in place of `unsent`. When a draft with `left` is restored, read that line's queue item again before showing it. If the line is gone, clear the draft. If it is still open, show it as unsent. Also listen to `freeze` (Page Lifecycle) alongside `pagehide`: a mobile tab that goes to the background and is discarded never fires `pagehide`, and its 10 s timer is frozen. The draft brings the line back, but only if the person returns to the same address.

5. **should-fix**: `apps/hq/src/waiting/HoldStrip.tsx:27,36`, screen-reader state.
   **What happens:** each `role="status"` paragraph is mounted already holding its text, and the "held" and "sending" branches are different elements. Most screen readers do not announce a live region that is inserted already full. So when the focus jumps to the strip, a screen-reader user hears only "Geri al, düğme" and not what will be saved. "Kaydediliyor." is likely silent too. Hiding the held panel with the `hidden` class is otherwise sound: `display:none` takes the panel out of the tab order and the accessibility tree, `aria-expanded` and `aria-controls` drop during the hold, and Geri al restores focus to the pressed button (tested).
   **Smallest fix:** give the Geri al button `aria-describedby` pointing at the held sentence. Keep one `role="status"` element mounted for the strip's whole life and change only its text.

6. **should-fix**: `apps/hq/src/waiting/ClashGroup.tsx` (the panel is hidden while the group is held), with `Item.tsx` `ItemBody inGroup`.
   **What happens:** a line taken out with its own hold running has its HoldStrip inside the group panel. When the group's own decision is then held, the whole panel gets `hidden`, and the line's Geri al disappears for the rest of its 10 s. Its decision is still correct (X is in `except`). But the person loses the undo they were just shown, and nothing says it is still pending.
   **Smallest fix:** keep the group buttons off while any line taken out has a hold that is held or sending (as in 1). Or render the inner strips outside the hidden part.

7. **should-fix**: `apps/hq/src/waiting/hold.ts:74`, a 401 after the person has left Bugün.
   **What happens:** the hold keeps running on another route (as the brief wants). When the send then gets a 401, the sign-in reloads `/rules` (or wherever the person is). Neither `?is=` nor anything else leads back to the item. The unsent draft shows only if the person happens to open that line again. The brief's "the person lands on the same item" holds only while they stay on Bugün.
   **Smallest fix:** on `not_signed_in` in `run`, if `location.pathname` is not the hold's page, `history.replaceState` to `/today?is=<id>` before the door closes. Keep the path on the entry at `startHold`.

8. **should-fix**: `apps/hq/src/sheets/FactSheet.tsx` (`trustWord`).
   **What happens:** "Elle düzeltildi" now shows only when `replaces` is set and `trust === "draft"`. The diff removed the separate `<b>{WORDS.edited}</b>` that used to show for every fix. So a fix whose new bilgi comes back as anything other than `draft` no longer says it was written by hand anywhere.
   **Smallest fix:** `replaces !== undefined ? WORDS.edited : TRUST_WORD[claim.trust]`.

Checked and sound:
- A double press: one hold per key (tested).
- Two tabs: the second call gets `already_decided`, which is handled for lines and groups.
- Back inside the app: the module store keeps the hold and sends it (tested).
- Keepalive: `fetch` starts in the same tick as `pagehide`, with no `await` before it in `ask`.
- The draft is in `sessionStorage` only and is dropped after 24 h.
- `?is=` is accepted only as a uuid.
- The fix form sends one call per save, through the `useRef` guard.
- No bare `filter`/`blur`/`shadow` and no English on screen.

merge after fixes

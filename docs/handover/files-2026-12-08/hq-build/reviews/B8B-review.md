# Review of B8B: Bekleyen on Bugün (branch `t/B8B-bekleyen-page`)

Reviewer: a fresh reviewer, working from `briefs/B8.md` Part B, `/tmp/B8B.diff`, the worktree `/home/user/wt/B8B`, the contract (`packages/contracts/src/api.ts`, `values.ts`), `services/access/src/routes/queue.ts` and `data/queue.ts`, `design/README.md`, and the shots in `shots/B8B/`. No file in the worktree was changed.

Run in the worktree: `pnpm --filter @hq/app test`: 35 files, 519 tests passed. `pnpm typecheck`: clean. `pnpm lint`: no finding in the touched files (27 warnings and 19 infos elsewhere, already on main).

Count: 3 must fix, 8 should fix, 12 notes.

## Must fix before merge

**1. A clash group that someone else decided unfolds into hundreds of lines that are already closed.** `apps/hq/src/waiting/Bekleyen.tsx:156`.
`asLines = released.has(gid) || data?.group.state === "decided"`. The list is never refetched (finding 4), but the group reads are: `refreshAfterDecision` invalidates `["queue","group"]` after every decision. Case: person A has Bugün open with a group of 300, and 50 of its lines are loaded. Person B decides the group. A then approves any other line. The group's read comes back `decided`, and A's single group line turns into 50 separate "Yeni bilgi eskisiyle çelişiyor" lines. All of them are closed, and each gives "Bu iş zaten karara bağlandı." when pressed. The same happens when the 30 s stale time runs out and the page mounts again.
Smallest fix: unfold only for `released.has(gid)`. When a group read says `decided` and this visit did not decide it, refetch the list (`invalidateQueries({ queryKey: ["queue","list"] })`, which refetches by default) and keep the loaded lines of that group out until the refetch comes back.

**2. A decision can be sent twice: the form comes back on after success, for the 180 ms the line takes to leave.** `apps/hq/src/waiting/Item.tsx:130-160` and `DecideForm.tsx:311,362`.
`busy` is `decide.isPending` only. When the reply arrives, `isPending` turns false and `onGone` starts the 180 ms leave. During that time the line is still pinned, and its Onayla or Gönder button is enabled again. Two cases send a second POST:
- a second click within the leave;
- Enter held on the focused button (key repeat is about every 33 ms, and a local reply is quicker than that).
The second POST gets `409 already_decided`. Its `onGone` then replaces the notice with "Bu iş zaten karara bağlandı.", right after the person's own decision went through. The same applies to the taken-out lines inside a group (`ClashGroup.tsx:207`).
Smallest fix: `busy={decide.isPending || decide.isSuccess}`, or have ItemBody ignore `onSend` once a decision succeeded.

**3. After a decision, the whole list stays dimmed, pointing opens nothing, and focus is lost.** `Bekleyen.tsx:87,181,261` and `Item.tsx:207`.
Clicking a button inside the panel focuses it, and the `<li onFocus>` handler then pins the line. When the line leaves, `pinned` still holds the id of the line that is gone. So `opened` is that id, every remaining row gets `dim` (the button's `text-grey-5` greys every title), and `opened = pinned ?? hot` blocks any opening by pointing. This lasts until the person presses Esc. Focus was on a button that has now been removed, so it falls to `<body>`. Esc with focus inside an open panel does the same (the panel is removed, and focus goes to body).
Smallest fix: in `leave()`, clear `pinned` and `hot` when they are among the leaving ids. Move focus to the next row's button, or the previous one if there is no next, or the heading if the list is empty. On Esc, move focus back to the line's own button.

## Should fix

**4. The list is only marked old, so lines that other decisions closed stay on screen.** `apps/hq/src/waiting/refresh.ts:243`, with `refetchOnWindowFocus: false` and `staleTime: 30_000` in `api/queries.ts`.
The brief asks for the queue to be refetched. The service closes more than the item that was decided:
- `decideItem` closes, as `superseded`, every other open item on a fact that left live;
- `decideGroup` does the same for every fact it rejects or supersedes.
Case: Yenisi geçsin on a group supersedes the older facts. An open `score` item or `approve` item on one of those facts stays on the list and gives 409 when pressed.
The builder's reason (lines should not move under the hand) is fair, but it does not cover lines that are now closed.
Smallest fix: after a decision, refetch the list in the background and drop from view only the lines that the fresh pages no longer hold. The keyset cursor makes this safe to page.

**5. A 409 on a group decision hides lines that are still open.** `ClashGroup.tsx:83-87`.
`onGroupDecided(groupId, [], …)` marks every loaded line of the group `gone`. If another person decided the group with `except`, those lines are still open on the service, but they disappear from this screen until a reload. The lines this person had taken out disappear too, along with their half-filled forms.
Smallest fix: on 409, do not mark the lines gone. Refetch the group and the list, and let the lines that are still open show as their own (together with the fix for finding 1).

**6. A group decision hides the lines the service left open because the person wrote the fact.** `Bekleyen.tsx:281-290` and `ClashGroup.tsx:75-81`.
On `take_new` and `both_true`, `decideGroup` skips the items whose fact the person wrote (`data/queue.ts`, "Never confirm a fact the person wrote"). The screen marks every loaded line that was not taken out as `gone`, and says nothing. The reply carries `group.open` and `closed`, and neither is read.
Case: 300 lines and 3 of them are the person's own facts. The screen shows the group as fully decided, but 3 items stay open and come back on the next visit.
Smallest fix: when `reply.group.open > apart.length`, refetch the list and keep the rest of the group's lines in view. Say in one line: "N işi siz yazdınız; başka biri onaylamalı."

**7. The heading's count contradicts the group line.** `Bekleyen.tsx:179`, `words.ts:76`.
`shown` counts the group lines that are loaded, not the group's open count. Shot `1-bugun-karisik`: the heading says "56 iş sizi bekliyor." and the line beneath it says "300 iş". Also, once every loaded line has been decided and `next` is set, the heading reads "0+ iş sizi bekliyor." over an empty list with only "Daha fazla" below it. "Diğer" can give the same after 8 reads that found nothing.
Smallest fix: count a folded group as `max(loaded, group.open)` when its read is in, and keep the "+". When the loaded lines run out but `next` is set, read on automatically, or show a short line above "Daha fazla".

**8. A group of hundreds eats the pages: "Daha fazla" shows nothing new up to 6 times.** `Bekleyen.tsx:26-51` and `rows`.
The list is 50 a page, newest first, and a group's 300 items usually share a batch. Pages 1 to 6 can be almost all one group. Each press of "Daha fazla" adds 50 lines to the same folded line, and nothing visible changes. This fails the 10 / 1,000 / 100,000 test of design 7.
Smallest fix: in `readPage` (all kinds and "Çelişki"), read on, within a bound as "Diğer" already does, while a page's lines all belong to groups that are already shown. A count of the items outside groups would serve better, but that is a contract request.

**9. The reads grow with the list: one group read per distinct group, and one fact read per taken-out line.** `Bekleyen.tsx:123-128` and `ClashGroup.tsx:207` (ItemBody → Fact → `claimQuery` and `clashGroupQuery`).
With 1,000 loaded lines in, say, 200 groups, the page opens 200 parallel `GET clash-groups/:id` reads, each with its first 10 items, plus a refetch of all of them after every decision. Taking out 100 lines mounts 100 `Fact` reads at once.
Smallest fix: read a group only while its line is in view or open, and fall back to the loaded count until then. For a taken-out line, show its form at once and read its fact only when the person opens it.

**10. A line taken out while the group decision is in flight is shown as left open, but the service closed it.** `ClashGroup.tsx:72,80,93-104`.
The body is built from `apart` when `mutate` runs, but `onSuccess` hands the current `apart` to `onGroupDecided`. "Ayrı karar ver" and "Gruba geri koy" stay enabled while the call is pending. Case: press Yenisi geçsin, then Ayrı karar ver on line 7 before the reply comes. The service closes line 7, but the screen keeps it as its own open line, and pressing it gives 409.
Smallest fix: pass `except` as the mutation's variables and use them in `onSuccess`, and disable the take-out and put-back buttons while `decide.isPending`.

**11. The lines inside a group cannot be told apart, so "Ayrı karar ver" is chosen blind.** `ClashGroup.tsx:193`, and shot `4-celiski-grubu-300`.
Every line shows the same fixed title, "Yeni bilgi eskisiyle çelişiyor". The person cannot see which line they are taking out until it is already taken out and its fact has been read.
Smallest fix: show the age on each line, and read the fact's first line when a line is pointed at or focused, cut to one line. If that read is too costly, take it to the lead as part of contract request 1.

## Notes

- **N1. The `named` helper** (`Item.tsx:36`) exists only to get past TypeScript's excess-property check. `PanelPayloads.fact` and `.source` have no `name`, and `SidePanel.tsx:26` reads `name` only for `thing`. So the value is dead weight, and the helper hides a type error. Remove the helper and `name`, or ask B4 to add `name?` to those two payloads.
- **N2. The yellow line added to `look.test.ts`** (`waiting/Item.tsx:19`) is allowed: design 2 gives yellow to "something needs you", and one 11 px square on a 36 px row is well under 5%. Two catches. The rule pins a line number, so any edit above line 19 breaks it. And a decided line keeps its yellow square for the 180 ms it takes to leave, while the brief says nothing yellow after a decision. Hide `NeedsMark` when `leaving` is set.
- **N3. Change-set lines show the B10 sentence and no buttons.** This matches the brief ("no buttons"). The service's own 400 for a change set carries an English message ("change sets come with B10"), so not showing that message is right.
- **N4. Every refused decide shows a general line.** A `400` shows "Bu karar kabul edilmedi." The service's 400 messages are English and technical, so a fixed Turkish line is correct. 409 already_decided, 403 not_allowed and 409 brain_archived match the brief word for word. 403 `not_allowed` comes only from the own-fact rule (`data/queue.ts:243`), so its sentence is accurate.
- **N5. The group decision has no note field.** The brief's ClashGroup row asks for none. Contract request 3 says B8 "keeps it on groups", which is ambiguous. With the three-actions rule, leaving it out is defensible. The lead decides.
- **N6. More than three actions are in sight** (design 5). An open fact shows Bilgiyi aç, Kaynağı aç (and Eski dosyayı aç on a clash), plus 2 or 3 decisions. Inside a group, every taken-out line adds 3 to 4 more (shot 4). The brief asks for those buttons, so the conflict is the brief's. Consider putting the "open" buttons under one "…".
- **N7. The bar's "N bekliyor" now links to a page that counts something else.** It is the sum of the teams' `waiting_for_person`, while Bugün counts queue items. Shot 1 shows "5 bekliyor", and the link opens "56 iş sizi bekliyor." Take this to the lead (contract request 2).
- **N8. The Onlar Bugün tab shows every item of the Brain**, including items about areas that only we see (`us_only`), while the bar beside it uses `forView`. `QueueLine` has no section, so the screen cannot filter. It also says "sizi" and repeats the Brain's name on every line (shot 9). Take this to the lead. No line from another Brain can appear: the list asks with `brain=<slug>`, and each fact and group is read with the line's own `brain.slug`.
- **N9.** The Esc listener is on `window` (`Bekleyen.tsx:183`), so an Esc meant for B4's side panel also closes the pinned line.
- **N10.** "Eski dosyayı aç" (`Item.tsx:57`) picks the group record that is not the fact's source. When `claim.source` is null, it picks `records[0]`, which may be the new file.
- **N11.** An unknown `?beyin=` slug gets a 400 from the service, and the screen says "Liste okunamadı." The Brain chip reads as one button, "Beyin: X · Tüm Beyinler", and is styled as chosen. A plainer label would be "X ×" or "Tüm Beyinler".
- **N12. Tests and shots.**
  - Tests: `bekleyen.test.tsx:157-169` builds a variable `call` and never uses it. The "shown once" test checks a client-side dedupe for duplicates the service never sends with `before_id`, so it would hide a real paging fault rather than catch it. There are no tests for a double send, a 409 on a group decision, a group decided elsewhere, or focus after a line leaves. `frame.test.tsx` asserts the same heading twice in a row.
  - Shots: they are in `shots/B8B/`, not `shots/B8/`. They were taken at 1536x730 and 1440x900, not the 1280x600 and 390x844 the brief asks for (LIST.txt says the lead asked for that). The brief's shot 6 is renumbered 9.

## Checked and sound

- **The form.** Each kind shows exactly `DECISIONS_OF[kind]` with the brief's words. The rule for when a reason is needed matches `decideBodyFor` exactly (`score`/`wrong`, a waiting fact's `dismiss`, a fact being `approve` with a claim and not a change set, as in `data/queue.ts:362`). Every body is checked with `decideBodyFor` before it is sent, and Gönder stays off until it passes. Onayla carries no `reason` or `fix`. `fix.short` is at most 48 characters and is sent only with a body. No note is sent on an item.
- **Group decision.** The group body is `{ decision, except? }`. The 101st take-out is refused on screen (`CLASH_EXCEPT_MAX`). The group decision is one call. Items are decided for their own id and the group for its own id and slug, so I found no case of a decision going to the wrong item or group.
- **Paging.**
  - `before` and `before_id` always go together (the service refuses `before_id` alone).
  - "Diğer" carries the cursor of its last read, never skips a line of the kinds it shows, and stops after 8 reads.
  - The group's "Tümünü göster" pages with `after` from its first page and does not repeat lines.
- **Address and access.** The filters live in the address and are checked in `validateSearch`. The Onlar tab asks with `brain=<slug>` and is keyed by slug.
- **States and look.** Loading, empty, empty for one kind, and list error with Yeniden dene are all present. Only `--nw-*` tokens appear (through Tailwind names). There is no radius, shadow or gradient. The leave move uses the 180 ms default transition (`--nw-fast`, `index.css:90`), and the whole UI honours less motion. The screen words are fixed Turkish, and the test data starts with "Örnek".
- **Scope.** The diff touches only the files of the job, plus two existing tests that had to follow (`frame.test.tsx`, `look.test.ts`).

## Not checked

- Whether `GET brains/:slug/claims/:id` (B4A) holds back a fact or source above the person's level. The screen shows only what that read returns.
- Behaviour in a real browser: I read the code and the shots and ran nothing live. Findings 2 and 3 come from reading the code, not from a run.
- The 390x844 layout, because no shot was taken.

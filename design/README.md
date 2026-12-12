# The look

The tokens live in `apps/hq/src/index.css` (the `:root` list and the `@theme` that names them for Tailwind). The fonts are files in the build, from `apps/hq/src/fonts.css`.
`prototype/hq-preview-v5.html` is an old reference only. It is not the look. These rules are.

## Tokens

From `brand/tokens.css`, edition 1.0 (27 Nov 2026), with the rich data colours of 3 Dec. A test checks that this list and the CSS are the same.

- Ground and signal: night `#131312`, paper `#F2F2EE`, yellow `#FFD400`.
- Grey ladder, dark to light: grey-1 `#1B1B19`, grey-2 `#2A2A27`, grey-3 `#4A4A46`, grey-4 `#73736E`, grey-5 `#9C9C96`, grey-6 `#C4C4BD`, grey-7 `#DEDED8`.
- Status: risk `#E5482D`.
- Data: data-1 `#5BA4F5`, data-2 `#F2A54A`, data-3 `#B98CF2`, data-4 `#FFFFFF`, data-5 `#4CC38A`, data-6 `#F07178`. Rich and easy to tell apart, as in the approved Map. (his word, 3 Dec 10:12 PM; the old muted data set lives on as the document colours below)
- Document colours: doc-1 `#CDB98A`, doc-2 `#8FA8CC`, doc-3 `#9DB58C`, doc-4 `#7DB3B3`. One per document in an answer. They keep the first data set, so the approved Ask look stays as it is. (call, page 5a review)
- Names for a job, each one colour above (his word, 3 Dec 7:53 PM: preview 2 approved):
  - The three grounds: `--nw-ground` = `--nw-night` (the reading ground), `--nw-ground-raised` = `--nw-grey-1` (rail, field, question, paper), `--nw-ground-hover` = `--nw-grey-2` (hover, selected, menus).
- Sizes: bar 48 px, row 32 px, gutter 24 px, panel padding 12 px, mark square 11 px, all on `--nw-unit` (8 px). The app still draws bar 44 and row 30 until task 4.3 moves them. (his word, 10 Dec 1:37 PM: the frame spec and its calls)
- Where no token is named for a use (hover, press, band, scrim, focus ring, selected), the app uses the grey ladder, night and paper, as section 11 sets them. (his word, 10 Dec 1:37 PM)

## Logo

The Frame mark of brand book 1.0: an open frame with the yellow square in its top-right corner. The yellow is `--nw-yellow`. The yellow square is always there; there is no mark without it. (his word, 3 Dec 3:48 PM)

```html
<svg viewBox="0 0 24 24"><path d="M14 1.25H1.25V22.75H22.75V10" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="16" y="0" width="8" height="8" fill="var(--nw-yellow)"/></svg>
```

A mark drawn alone under 20 px (the favicon, small marks in lists) uses the small mark: `M12 1.75H1.75V22.25H22.25V12`, stroke 3.5, the square 10 by 10 at x 14. The favicon is the small mark on night.

- The logo block in the frame's bar is the lockup: the mark and the word "newworker", 19 px tall, as in the approved preview; the lockup is drawn from the brand file as it is, not from the small mark. (his word, 3 Dec 7:53 PM)
- The logo is never a loading sign, and never sits inside an answer. (his word, 3 Dec 7:53 PM)
- In code: `Mark` and `Lockup` in `apps/hq/src/ui/bits.tsx`.

Tags: "(his word, date)" is his. "(call)" is mine. Sources: brand tokens, his rulings of 26-28 Nov 2026 and 3 Dec 2026 (the approved Ask preview 2, version 4), decisions.md, product-as-decided.md.

## 1. Words
- All screen text is plain, easy Turkish, on our side and theirs. (his word, 28 Nov 3:00 PM)
- Fixed words: Beyin, Ajan, Ajan ekibi, HQ. Almanac, Meridian, Array, Observatory are gone. (his word, 28 Nov 3:56 PM)
- No invented word for an obvious thing. No planning words (plate, desk, station, shelf, lens, floor) on screen. (his word, 28 Nov 3:56 PM)
- Other fixed words (phases, Ekip, Çalışan, İş, Görev) wait for his pick. Until then use the word list in decisions.md and do not make up new ones. (call)
- No text block over three lines. More text opens by click. (his word, asked; the number 3 is a call)
- A number always has a label. (his word, 26 Nov)

## 2. Colour and type
- Only `--nw-*` tokens: night, paper, grey-1 to 7, yellow, risk, data-1 to 6, doc-1 to 4. No other hex value. (his word, 27 Nov)
- Yellow `--nw-yellow` has one job: something is alive now, or something needs you. Never on a finished thing; the logo's corner is the one exception. It covers under 5% of a surface. (his word, 3 Dec 7:53 PM; earlier 28 Nov; limit from the brand book)
- Red `--nw-risk` means risk, inside the product only. (his word, brand book 27 Nov)
- Data colours are for data. Documents have their own colours: in an answer each document has one colour (`--nw-doc-1` to 4), for its dots, its margin note, its line and its paper's rule. (his word, 3 Dec 7:53 PM; was "data only, when asked", 26 Nov)
- Type: `--nw-sans` (Archivo 400, 500). Space in multiples of `--nw-unit` (8px). Lines are `--nw-line` (1px). (his word, brand book)
- The mono face is not the screen's voice. Words on screen are Archivo. (his word, 3 Dec 7:53 PM)
- The answer: Archivo 400 and 500, 18 px, line height 1.62, at most 62 characters a line. (his word, 3 Dec 7:57 PM: "archivo is better")
- The grey floor: no text below grey-5, on any ground. Dim by colour, never by opacity. (his word, 3 Dec 7:53 PM)
- Grounds: night to read on; grey-1 for rail, field, question and paper; grey-2 for hover, selected and menus. No Paper ground for a screen: paper is for text and the main button. (his word, 3 Dec 7:53 PM)

## 3. Form
- `--nw-radius` is 0. No shadows. No gradients. No glow. (his word, 26-27 Nov)
- No generic dashboard look. Today is blocks with real values, not rows like a spreadsheet. (his word, 27 Nov)
- No single page template. One frame, a different middle for each job. (his word, 27 Nov)
- Every dot or mark opens something, or it is not drawn. (his word, 26 Nov)

## 4. Depth
- Glance (at rest): name, one number, state. (his word, 28 Nov)
- Point (cursor rests a moment): the block grows on top of its neighbours. They dim and do not move. (his word, 28 Nov)
- Open (click): pins it. Esc lets go. Tab and tap do the same. (his word, 28 Nov)
- Hover opens, click pins. (his word, 28 Nov)

## 5. Attention
- One job and one main action per page. (his word, 28 Nov 1:57 PM)
- At most three actions in sight. The rest sit in "more" and the command bar. (his word, 28 Nov)
- Actions appear on what is selected. No permanent toolbars. (his word, 28 Nov)
- About twelve verbs. Same name, place and key everywhere. (his word, 28 Nov)
- Rare and dangerous actions live far from daily ones. (his word, 28 Nov)
- Keys live in the key map behind `?`. A button may name its key in its tip. No key hints printed under a field. (his word, 3 Dec 7:54 PM; was "every button shows its key", 27 Nov)
- Under an answer: three actions (Kopyala, Düzelt, Daha derin), the rest under "…". (his word, 3 Dec 7:53 PM)

## 6. Motion
- Motion is welcome. Every touch is answered and felt. (his word, 27 Nov 11:07 PM)
- Each motion answers a touch or news from the system. Nothing repeats only to catch the eye. (call)
- Small changes 180ms (`--nw-fast`). Panels 320ms (`--nw-panel`). The yellow square slides in once, 420ms (`--nw-sign`). Easing `--nw-ease`. (his word, brand book)
- Live state blinks hard. The Map turns slowly, never fast, and stops on touch. (his word, 27 Nov and 1 Dec 3:48 PM: v5's dots turned too fast; 'stops on touch' is a call) New data pops into place. (his word, 27 Nov)
- Never moves: text being read, neighbours of a pinned block, anything that loops with no cause. (call)
- The working sign: seven small points (records), across the four real steps Ara, Oku, Yaz, Denetle. In Ara a yellow point sweeps over them; in Oku it rests on some and they turn white (kept); in Yaz it draws links between the kept ones; in Denetle it walks the links and each turns firm. The step names and one live sentence stay beside it. It moves only while the Brain works. It replaces "the loop" and every logo loader. (his word, 3 Dec 7:53 PM)

## 7. Nothing grows forever
- Count first: a number and the top 5 to 7. "All 388" opens the list. (his word, 28 Nov 2:32 PM)
- Full lists are paged, 50 a page: "1 to 50 of 1,284". (same)
- Past 30 items, group by kind, area or date, each with a count. (same)
- Roll up time: today in lines, older days one line a day, older months one line a month. (same)
- A page fits one screen at rest. Only the list in the middle moves. (same)
- Long text is cut at a few lines. "Read all" opens its page. (same)
- Every full list has filter and search. The view is kept in the address. (same)
- Test in every spec: with 10, 1,000 and 100,000 items. (same)

## 8. Hand edits
- Any text and any number can be edited by hand. A person's edit wins and sticks. (his word, 28 Nov)
- An edited item carries a mark. A worker may only raise a card against it. (his word, 28 Nov 1:57 PM)

## 9. Sources: the link
- The only line on the screen is the link: from a claim to its source. (his word, 3 Dec 7:53 PM)
- Sources are dots after the claim, in the document's colour. A claim or a dot opens its paper beside the answer (phone: a sheet). (his word, 3 Dec 7:53 PM)
- Every fact opens its exact source lines. (his word, 27 Nov)
- No lighting up: no tint behind a claim. A 1 px underline while it is pointed at stays, as the line of the link; his call if he reads it as lighting up. (his word, 27 Nov; the underline is a call)

## 9a. How deep to look
- A depth picker inside the field ("Normal ⌄"), and "Daha derin" under each answer, which asks the same question one level deeper. (his word, 3 Dec 7:53 PM)
- Not built until the API lets a question carry a depth. A control that does nothing is never drawn. (call)

## 10. How a screen is checked (yes or no)
1. All words plain Turkish, fixed words only?
2. Only `--nw-*` tokens?
3. Yellow only on "alive" or "needs you", never on a finished thing, under 5%? No text below grey-5?
4. Radius, shadow, gradient: none?
5. One job, one main action, three actions or fewer?
6. Hover opens, click pins, Esc lets go?
7. Does every touch get an answer in 180 or 320ms?
8. Passes the 10, 1,000, 100,000 test?
9. Can every text be edited, and does the edit show?
10. Can every fact show its source, and no block over three lines?

## 11. Parts and the frame

Approved by him on 10 Dec 2026, 1:37 PM ("sounds good, do your best continue"). The full page, with the reasons and the sources: `plan-thursday/designs/frame-spec.md` in the project's files. This section is what a builder follows. Every part below is drawn on the bench (`/bench`) before a screen uses it, and a screen uses only bench parts. (his word, 8 Dec: frame line 7)

### 11.1 The frame
- **Top bar, 48 px, full width, three zones, the same at 1,536 and 2,570 wide.** (his word, 8 Dec: F1)
  - Left, fixed: the mark (opens the house), a slash, the Brain's colour square and name with ⌄ (the Brain picker), then one chip with phase and health ("P3 · İyi"; our Brain: "İyi") that opens the Brain's Bakım. While "hold personal data" is on, a lock mark after the name opens Ayarlar, Erişim. The company card opens from the picker's first line.
  - Middle: the tabs of the place. Centred on the screen when they fit; else centred between the zones; else the last ones go into "Daha ⌄". Inside a Brain: Bugün, Harita, Raporlar, Ekipler, Geçmiş, Kurallar, a gap, Bakım, Ayarlar. In the house: Bugün, Beyinler, Geçmiş, and Ölçüm for our seats. A tab not built is not drawn.
  - Right, in this order: the count ("3 bekliyor", opens Bugün), search (the command bar), Biz and Onlar (a customer's Brain, our seats only), Ekle, Sor, the account. Ekle and Sor are quiet buttons with a word.
  - A customer's person: their Brain's name, no picker, no house. A guest: the company name only.
- **Brain line:** 2 px, full width, in the Brain's colour (one of data-1 to 6), under the bar, inside every Brain that is not ours. The same colour square stands beside the name in the left zone, the picker, the Ekle panel, the drop layer and every window's head. Until a Brain has a stored colour, a fixed rule on its id picks it. (his word, 8 Dec: A1; 10 Dec)
- **Bottom strip:** 32 px, full width, on the house, our Brain, public Brains, and P4 and P5 customers' Brains (none on P2, P3 or the guest page). Left: what runs now (yellow square, "Araştırma · Oku · tur 2/3 · 9/14 soru · 4,10 / 12 $", money for our seats only; "Yükleme · 12/40 dosya"); a press opens that job's page. Middle: team names by department; working = yellow square, waiting = yellow number, paused = dimmed; overflow "+N ekip". Right: "Son iş 14:32". Point grows it upward over the page with the last 13 jobs; a press pins it; Esc lets go. No Durdur: stopping lives in a team's Duraklat and in "İşi bitir" on a job's page. (his word, 10 Dec: P30)
- **The page box:** screen height minus bar, Brain line and strip. Every page ends above the strip and scrolls only inside its box. (his word, 8 Dec: F2)
- **Layers, bottom to top:** page, floating panels and sheets, windows, the grown strip, menus and pickers, the drop layer, dialog, toasts. They are named once in `apps/hq/src/ui/`; no other z-index.

### 11.2 Width
- Reading page (a report, an answer, a form, Ayarlar, a step of Yeni Beyin): one column of 720 px, centred; extra width is margin. A source paper of 400 px opens beside it and the pair stays centred.
- Working page (Beyinler, Bugün, Raporlar, Ekipler): more columns of the same card, never wider cards. Margin 24, gutter 24. Brain cards: 4 a row at 1,536, 7 at 2,570.
- List page: full width, fixed columns, the sentence column takes the rest, at most 90 characters.
- The Map: all of the page box.
- Checked at 1,536 × 864 and 2,570 × 1,300. No phone sizes. (his word, 7 Dec: W11)

### 11.3 States (every part)
| State | Look | Speed |
|---|---|---|
| Rest | as drawn | |
| Hover | one step up the grey ladder; words grey-6 to paper; nothing grows or moves | 180 in and out |
| Pressed | one more step (grey-3; the main button paper to grey-6), on pointer-down, in the same frame | 0 in, 180 out |
| Focus | keyboard only: 2 px paper outline, 2 px outside; never yellow | 0 |
| Loading | same size; words grey-5; a 1 px paper line drawn once along the bottom edge, staying until the answer; after 10 s one line says what it waits for | 320, once |
| Empty | one plain sentence in grey-5, at most one action | |
| Error | 1 px risk edge; one grey-6 sentence: what went wrong, what to do; the typed value stays | 180 |
| Done, selected | selected: grey-2 ground and a 2 px paper mark (row: left edge; tab: under the word). Done: the result or "Kaydedildi" in grey-5 for 2 s, in place. Never yellow | 180 |

- **The feel rule:** the pressed look in the same frame; within 100 ms the result or the loading state; saves show at once and roll back with an error line if refused; nothing moves the layout (a part grows over its neighbours); closing is 180, opening a panel, sheet, window or dialog is 320. (his word, 8 Dec: A2)
- **Heights:** S 24 (in bars, rows, chips), M 32 (everywhere else), the Sor field 48.

### 11.4 The parts, and the product each one copies
Only behaviour is copied. The look stays ours.

| Part | Sizes and behaviour | Copies |
|---|---|---|
| Button: main, quiet, icon, dangerous | S or M, 12 px sides, icon 16; width never changes between states; one main per page; icon buttons show name and key after 500 ms; a dangerous act opens a dialog | Linear (pressed on pointer-down, label holds while loading, a second press does nothing); GitHub's danger zone |
| Field: one line, many lines, with picker | M 32; many lines grow from 3 to 10 lines, then scroll; label above, no hint under; checked on leaving, never while typing; Enter sends one line, Ctrl+Enter many; Esc clears, Esc again leaves; Alt+↓ opens the picker | Stripe's forms; GitHub's comment box |
| Menu and picker | rows S 24, 240 to 400 wide, 12 rows then search; opens on press; Brain picker: search, "Bütün beyinler", last five, all by kind with colour, name, phase; ↑ ↓ Enter Esc, typing filters | Vercel's team and project switcher; Linear's menus |
| Command bar (/ or Ctrl+K) | 640 wide at 20% from the top; Brains, things, pages and verbs, grouped, top 5 each, keys shown, recent first; replaces "Git" | Raycast; Linear's command menu |
| Tabs | words S 24, 16 apart, count in grey-5; a tab is an address; the selected line slides in 180; overflow into "Daha ⌄", never sideways | GitHub's repository tabs |
| Card: Brain 320 × 240, report 320 × 160, waiting 320 wide | the whole card is one link, actions on hover top right, the rest in "…"; point grows a Brain card over dimmed, still neighbours; a decided waiting card folds to "Onaylandı · Geri al" for 5 s, then the row closes up in 320 | Vercel's project cards; Linear's Inbox |
| Row and list head | row M 32; head: filter chips, search, "1 - 50 / 1.284", view in the address; a press unfolds the row in place, a job folds its steps; J K, Enter, Esc, / | GitHub Actions' and Vercel's logs; Linear's filters |
| Sheet (thing, fact, source) | 400 wide on the right, between bar and strip; slides in 320; the Map does not move; the next thing replaces it; Alt+← goes back | Google Maps' place sheet |
| Floating panel (groups) | 280 wide, 12 from the edges; closed it is one 32 square in its corner; the Map never moves; open or closed kept per person | Figma's floating panels |
| Window: chat, job, report | chat and job 400 × 560 at the bottom right, above the strip; report 720 wide, page-high, centred; min 360 × 320; resize by edges, move by head; head 32 with colour, name, title, Küçült, Sabitle, Tam sayfa, Kapat; the page behind is not dimmed and stays usable; at most three, a fourth closes the oldest unpinned with "… kapandı · Geri aç"; pinned ones follow every page, unpinned ones close on leaving the page; Esc closes, F6 moves focus | Gmail's compose windows; macOS Quick Look for the report |
| Dialog | 480, centred; the only part that dims the page (scrim of night); only for a danger act, a spend over its cap, leaving unsaved work; a typed name for what cannot be undone | GitHub's delete-repository dialog |
| Step flow (Yeni Beyin) | a full reading page; steps named at the top; Geri keeps what was typed; nothing is spent before the last press; Esc asks first if anything was typed | Vercel's new-project flow |
| Chip and count | S 24; a number always with its label; yellow only when alive or needs you; filter chips go with × or Backspace | GitHub's counters; Linear's chips |
| Process line | one row of named steps: waiting grey-5, running yellow square with one live sentence, done with its count, failed with its reason, waiting long says for what | GitHub Actions' run view |
| Toast and saved | toast bottom left above the strip, 360, one line, one action, 5 s, stays while pointed at, one at a time; a save says "Kaydedildi" in place, never a toast | Linear's toasts; Google Docs' "Saved" |
| Whole page: loading, empty, error | loading draws grey-2 blocks at their final sizes; empty: one sentence and one action; error: what and what to do, "Tekrar dene"; bar and strip stay alive | Vercel's skeletons; GitHub's empty states |
| Switch | 32 × 16, label on the left; on paper, off grey-3; a switch that stops or holds work asks one line of reason; every switch is a Geçmiş line | GitHub's settings switches |
| Check | 16 × 16 square, label on the right; off an empty square with a grey-4 edge, on a paper square with a night tick; for a yes to one act (Alan önizleme: "Bunları da taşı"), not a setting that stays on; no radius, no shadow | GitHub's checkboxes |
| Ekle and the drop layer | dragging files over the window covers the page box in the same frame: 2 px paper edge inset 12 and "Bırakın · ■ Örnek Lojistik Beynine eklenir" (house: "Beyni sonra seçeceksiniz"); then the Ekle window: Brain picker first in the house, the count before sending, "Başlat"; the upload goes on in the strip | Google Drive's web upload; Slack's "share to which channel" |
| Top bar, Brain line, strip | 11.1 | Vercel's top bar; Stripe's test-mode band; VS Code's status bar |

### 11.5 Keys (the key map behind `?`)
/ or Ctrl+K command bar · , Sor · E Ekle · G then the tab's first letter · Esc closes the top-most thing (menu, dialog, focused window, sheet, pinned strip) · F6 page and windows · J K rows · ? the key map.

### 11.6 The bench
- `/bench`, title "Parçalar", our seats only, never linked from a customer's or guest's screen, sample text with "Örnek" names, no real data, no writes.
- The parts list is a floating panel; the middle shows one row per kind and one column per state, each cell named (`button.main.pressed`).
- Four switches: state (Hepsi or one state forced), speed (Normal, Yavaş at five times slower), data (10, 1.000, 100.000), seat (ours, a customer's person, a guest).
- It draws every part of 11.4 in every state of 11.3, and the frame in every row of 11.1: the bar per seat and place at both widths, the Brain line in six colours, the strip quiet, running, waiting, paused, grown, pinned, overflowing, the drop layer, the Ekle window.
- After each deploy the robot photographs it at both widths. A browser test fails when a press shows no pressed look in the next frame or no answer within 100 ms. A code test fails when a screen draws its own button, field, card, menu, tab or dialog outside `apps/hq/src/ui/parts/`.

## Open questions
1. Yellow for "happening now"? Ruled: yes, yellow is for alive or needs you. (his word, 3 Dec 7:53 PM)
2. Dark or paper ground by default? Ruled: night. No Paper ground for screens. A light place waits in the account menu, not built. (his word, 3 Dec 7:53 PM)
3. Turkish word list approval? Pick: approve it in one pass before wave 2. (call)

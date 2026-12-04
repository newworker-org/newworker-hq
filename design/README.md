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
- Sizes now in the app: bar 44 px, row 30 px, gutter 24 px, panel padding 12 px, mark square 11 px. To check against `--nw-unit` (8 px). (call)
- Where no token is named for a use (hover, press, band, scrim, focus ring, selected), the app uses the grey ladder, night and paper. Each choice is a call. (call)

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

## Open questions
1. Yellow for "happening now"? Ruled: yes, yellow is for alive or needs you. (his word, 3 Dec 7:53 PM)
2. Dark or paper ground by default? Ruled: night. No Paper ground for screens. A light place waits in the account menu, not built. (his word, 3 Dec 7:53 PM)
3. Turkish word list approval? Pick: approve it in one pass before wave 2. (call)

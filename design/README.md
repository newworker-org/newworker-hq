# The look

The tokens live in `apps/hq/src/index.css` (the `:root` list and the `@theme` that names them for Tailwind). The fonts are files in the build, from `apps/hq/src/fonts.css`.
`prototype/hq-preview-v5.html` is an old reference only. It is not the look. These rules are.

## Tokens

Same as `brand/tokens.css`, edition 1.0 (27 Nov 2026). A test checks that this list and the CSS are the same.

- Ground and signal: night `#131312`, paper `#F2F2EE`, yellow `#FFD400`.
- Grey ladder, dark to light: grey-1 `#1B1B19`, grey-2 `#2A2A27`, grey-3 `#4A4A46`, grey-4 `#73736E`, grey-5 `#9C9C96`, grey-6 `#C4C4BD`, grey-7 `#DEDED8`.
- Status: risk `#E5482D`.
- Data: data-1 `#CDB98A`, data-2 `#8FA8CC`, data-3 `#9DB58C`, data-4 `#7DB3B3`, data-5 `#B79BC4`, data-6 `#CC917C`.
- Sizes now in the app: bar 44 px, row 30 px, gutter 24 px, panel padding 12 px, mark square 11 px. To check against `--nw-unit` (8 px). (call)
- Where no token is named for a use (hover, press, band, scrim, focus ring, selected), the app uses the grey ladder, night and paper. Each choice is a call. (call)

## Logo

The square mark with a yellow square in its top-right corner. The yellow is `--nw-yellow`.

```html
<svg viewBox="0 0 15 15"><path d="M0 0H9V6H15V15H0Z" fill="currentColor"/><rect x="10" width="5" height="5" fill="var(--nw-yellow)"/></svg>
```

Tags: "(his word, date)" is his. "(call)" is mine. Sources: brand tokens, his rulings of 26-28 Nov 2026, decisions.md, product-as-decided.md.

## 1. Words
- All screen text is plain, easy Turkish, on our side and theirs. (his word, 28 Nov 3:00 PM)
- Fixed words: Beyin, Ajan, Ajan ekibi, HQ. Almanac, Meridian, Array, Observatory are gone. (his word, 28 Nov 3:56 PM)
- No invented word for an obvious thing. No planning words (plate, desk, station, shelf, lens, floor) on screen. (his word, 28 Nov 3:56 PM)
- Other fixed words (phases, Ekip, Çalışan, İş, Görev) wait for his pick. Until then use the word list in decisions.md and do not make up new ones. (call)
- No text block over three lines. More text opens by click. (his word, asked; the number 3 is a call)
- A number always has a label. (his word, 26 Nov)

## 2. Colour and type
- Only `--nw-*` tokens from `brand/tokens.css`: night, paper, grey-1 to 7, yellow, risk, data-1 to 6. No other hex value. (his word, 27 Nov)
- Yellow `--nw-yellow` means "needs you". It covers under 5% of a surface. (his word, 28 Nov; limit from the brand book)
- Red `--nw-risk` means risk, inside the product only. (his word, brand book 27 Nov)
- Data colours only inside data, only when asked. (his word, 26 Nov)
- Type: `--nw-sans` (Archivo 400, 500), `--nw-mono` for labels and numbers. Space in multiples of `--nw-unit` (8px). Lines are `--nw-line` (1px). (his word, brand book)
- Words a person must read use grey-5 or lighter on night. (call)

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
- Every button shows its key. `?` opens the key map. (his word, 27 Nov)

## 6. Motion
- Motion is welcome. Every touch is answered and felt. (his word, 27 Nov 11:07 PM)
- Each motion answers a touch or news from the system. Nothing repeats only to catch the eye. (call)
- Small changes 180ms (`--nw-fast`). Panels 320ms (`--nw-panel`). The yellow square slides in once, 420ms (`--nw-sign`). Easing `--nw-ease`. (his word, brand book)
- Live state blinks hard. The Map turns slowly, never fast, and stops on touch. (his word, 27 Nov and 1 Dec 3:48 PM: v5's dots turned too fast; 'stops on touch' is a call) New data pops into place. (his word, 27 Nov)
- Never moves: text being read, neighbours of a pinned block, anything that loops with no cause. (call)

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

## 9. Sources
- Sources sit under the answer, or in a small box at its top right. No lighting up. (his word, 27 Nov)
- Every fact opens its exact source lines. (his word, 27 Nov)

## 10. How a screen is checked (yes or no)
1. All words plain Turkish, fixed words only?
2. Only `--nw-*` tokens?
3. Yellow only on "needs you", under 5%?
4. Radius, shadow, gradient: none?
5. One job, one main action, three actions or fewer?
6. Hover opens, click pins, Esc lets go?
7. Does every touch get an answer in 180 or 320ms?
8. Passes the 10, 1,000, 100,000 test?
9. Can every text be edited, and does the edit show?
10. Can every fact show its source, and no block over three lines?

## Open questions
1. Yellow for "happening now"? Pick: no, use a hard blink in grey. (call)
2. Dark or paper ground by default? Pick: night. (call)
3. Turkish word list approval? Pick: approve it in one pass before wave 2. (call)

# The look of the customer's hub

The customer's pages (`apps/hq/src/hub/`) are light. The HQ stays dark, and `design/README.md` stays true for it. Every part of `ui/parts/` is used as it is: the same `--nw-*` names take other values under one attribute, `data-look`, in `hub/hub.css`. Nothing is drawn twice.

- `data-look="light"` on `<html>`: the hub. `data-look="dark"`: the Panel, with the HQ's own colours.
- The bar over both is one part (`hub/Bar.tsx`) with one colour on both sides, so it does not change when a person switches. The colour is one setting, `BAR_LOOK` in `hub/look.ts`: dark for now.
- Our side (`hub/ours/`, at `/musteriler` in HQ) is the same pages in the same look. One mark in the bar says whose side it is, and what only we see stands on it: a private note has a dashed frame.
- A test checks that the colours below and `hub.css` are the same, that none of them reaches the HQ's own CSS, and that words keep a contrast of 4.5 to 1.

## Light values

- Ground and signal: night `#F5F4F0`, paper `#171611`, yellow `#FBD509`. "Night" is the ground of the page, "paper" the ink on it.
- Greys, from a window's ground to the darkest: grey-1 `#FEFEFC`, grey-2 `#E9E8E3`, grey-3 `#BFBEB8`, grey-4 `#918F88`, grey-5 `#65635C`, grey-6 `#44423C`, grey-7 `#2D2B26`. Words are never lighter than grey-5; grey-4 is for lines and for a day that cannot be chosen.
- Risk `#CC2827`. Data: data-1 `#0961BB`, data-2 `#A05000`, data-3 `#7743B2`, data-4 `#171611`, data-5 `#187C49`, data-6 `#AF2843`. Documents: doc-1 `#77601B`, doc-2 `#395F8F`, doc-3 `#476933`, doc-4 `#216A6A`.

## What a colour says

A soft ground and the word on it, light and dark. The words beside it always say the same.

| | Light | Dark |
| --- | --- | --- |
| It waits for an answer, or it is chosen | `#FBF1C0` `#5B4404` | `#2E2605` `#F8DE73` |
| Agreed, done | `#D6F6E0` `#095C34` | `#12301E` `#83E7A8` |
| Late, refused | `#FFE7E4` `#A81D1D` | `#451915` `#FF9C90` |
| A meeting, a person of the customer | `#DEEDFF` `#0A529D` | `#132946` `#97C1F7` |

Yellow is the one main button of a view, the number of what waits, and the square of a person of ours. The five products keep their own colours, only in their mark and their name (mark, word, soft ground):

- newmill: `#EC7C0E` `#A05000` `#FCEDDD`
- newengine: `#269E5F` `#187C49` `#E6F4ED`
- newshift: `#9462D3` `#7743B2` `#F0E9F9`
- newfleet: `#2A80E2` `#0961BB` `#E1EDFB`
- newkeep: `#0097AB` `#007083` `#DBF0F3`

On the dark look:

- newmill: `#F08A24` `#F5A04D` `#2E1D0B`
- newengine: `#2FB170` `#4CC38A` `#12301E`
- newshift: `#A77BE0` `#B98CF2` `#261B38`
- newfleet: `#3B8EEF` `#5BA4F5` `#132946`
- newkeep: `#12AABF` `#3CC3D6` `#0B2B31`

## The marks of a plan

One line of time, one lane a product, one numbered square a stage. Done is filled in the product's colour and has a tick, one in work has a thick edge in that colour, a planned one a thin grey edge. Late is red and stands on its corner, what waits for an answer is yellow, one that was dropped is struck through. Shape and colour both say it. A new day that was asked for stands beside the agreed one with a broken edge. Every mark is a link to its stage, and the stage's name, day and state are said in words beside the line.

## Type and size

TASA Orbiter, the face of the public site, in one variable file (400 to 800). The sizes are a step larger than the HQ's, because a customer reads this once a week: words 15, lead 17, small 13. Buttons are 36 px high and fields 40; on a phone buttons are 42 and what one types is 16.

The person's mark at the end of the bar opens a small menu on both sides: the name, the title, and the way out. It is as light or dark as the page under the bar.

## Windows

- One window at a time, never a side bar. Three sizes: small 480 for a question, medium 680 for a form, large 1120 (1240 from 2200) for a thing to read. As tall as what is in it. On a phone it fills the screen.
- The next step replaces the inside, with an arrow back. The window is in the address (`?ac=...`, `hub/address.ts`): a link opens it, the browser's back button takes a step back and then closes it, a reload keeps it.
- What was typed stays when the window closes, and goes when it is sent.
- A window that sends something ends with when we answer: the day as a leaf, and the hour beside it.
- Esc, the cross and a press beside it close it, and the focus returns to where it was. A press counts only once the window has stood for half a second, so the second press of a double press closes and answers nothing.

No radius, no shadow, no gradient, and motion only as an answer to a touch, as in the HQ.

# The look of the customer's hub

The hub (`apps/hq/src/hub/`) and the workspace are one house: [workspace.md](workspace.md) is the standard for both. The same bar, the same menu at the left, the same page, panels, tables, type steps and main button (`work/kit/`, `work/work.css`). Every part of `ui/parts/` is used as it is: the `--nw-*` names take their values under one attribute, `data-look`, in `hub/hub.css`. Nothing is drawn twice.

- **Dark for now.** One setting says it, `LOOK` in `hub/look.ts`, for the workspace, the hub, the bar and the sign-in. The light values below stay in the code, for the switch that comes later.
- `data-desk` on `<html>` gives the workspace's sizes. The Panel has the look and not the sizes.
- A state is a word in its colour, never a coloured ground. Yellow is only what waits for the person, and the square of a person of ours. A person of the customer has a grey square.
- Our side (`hub/ours/`, at `/musteriler` in HQ) is the same pages in the same look. One mark in the bar says whose side it is, and what only we see stands on it: a private note has a dashed frame.
- A test checks that the colours below and `hub.css` are the same, that none of them reaches the HQ's own CSS, and that words keep a contrast of 4.5 to 1.

## Light values

- Ground and signal: night `#F5F4F0`, paper `#171611`, yellow `#FBD509`. "Night" is the ground of the page, "paper" the ink on it.
- Greys, from a window's ground to the darkest: grey-1 `#FEFEFC`, grey-2 `#E9E8E3`, grey-3 `#BFBEB8`, grey-4 `#918F88`, grey-5 `#65635C`, grey-6 `#44423C`, grey-7 `#2D2B26`. Words are never lighter than grey-5; grey-4 is for lines and for a day that cannot be chosen.
- Risk `#CC2827`. Data: data-1 `#0961BB`, data-2 `#A05000`, data-3 `#7743B2`, data-4 `#171611`, data-5 `#187C49`, data-6 `#AF2843`. Documents: doc-1 `#77601B`, doc-2 `#395F8F`, doc-3 `#476933`, doc-4 `#216A6A`.

## What a colour says

The word's colour, light and dark. The soft grounds are kept for the marks of the plan and the Panel; pages do not use them. The words always say the same.

| | Light | Dark |
| --- | --- | --- |
| It waits for an answer, or it is chosen | `#FBF1C0` `#5B4404` | `#2E2605` `#F8DE73` |
| Agreed, done | `#D6F6E0` `#095C34` | `#12301E` `#83E7A8` |
| Late, refused | `#FFE7E4` `#A81D1D` | `#451915` `#FF9C90` |
| A meeting, a person of the customer | `#DEEDFF` `#0A529D` | `#132946` `#97C1F7` |

The one main button of a page is paper. The five products keep their own colours, only in their mark and their name (mark, word, soft ground):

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

TASA Orbiter, the face of the public site, in one variable file (400 to 800). The sizes are the workspace's: title 28, head 20, lead 16, words 14, labels 13. On a phone buttons are 42 px high and what one types is 16.

The person's mark at the end of the bar opens a small menu on both sides: the name, the title, and the way out. It is as light or dark as the page under the bar.

## Windows

- One window at a time, never a side bar. Three sizes: small 480 for a question, medium 680 for a form, large 1120 (1240 from 2200) for a thing to read. As tall as what is in it. On a phone it fills the screen.
- The next step replaces the inside, with an arrow back. The window is in the address (`?ac=...`, `hub/address.ts`): a link opens it, the browser's back button takes a step back and then closes it, a reload keeps it.
- What was typed stays when the window closes, and goes when it is sent.
- A window that sends something ends with when we answer: the day as a leaf, and the hour beside it.
- Esc, the cross and a press beside it close it, and the focus returns to where it was. A press counts only once the window has stood for half a second, so the second press of a double press closes and answers nothing.

No radius, no shadow, no gradient, and motion only as an answer to a touch, as in the HQ.

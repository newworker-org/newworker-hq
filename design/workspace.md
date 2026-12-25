# The look of the workspace

The workspace (`apps/hq/src/work/`) and the hub (`apps/hq/src/hub/`) are one house. Everything is dark for now; the light look comes as a switch later, so no page names a value, only a token. Reasons: [docs/workspace/standard.md](../docs/workspace/standard.md).

**The feel:** a control room of a serious firm. Quiet ground, sharp type, straight lines, a lot of order. It is calm because it holds back, and it is technical because every line opens.

## Ground and line
- The page is night. A **panel** is grey-1 with a 1 px line of grey-2 and a head of its own. One level only: no box stands in a box, and a sentence never gets a box.
- Things are parted by space first (24 px between panels, 16 inside), then by a hairline. Never by colour.
- Square everywhere. No shadow, no gradient, no glow.

## Colour says one thing
| Colour | Means | Where |
|---|---|---|
| paper | the one main button, the words that matter | one main button a page |
| yellow | it waits for you | the count in the menu, the word "Sizi bekliyor", the edge of an approval |
| the product's colour | whose container this is, and what runs now | the mark, the line under the open tab, "Çalışıyor", the filled part of a bar |
| data-5, green | it holds, it passed | the word or the tick, never a ground |
| risk, red | it stopped, it is broken, it does not hold | the word, never a ground |
| grey-5 | all that explains | labels, times, units |

No other colour. A state is a word. It may carry a tick, a cross or a dash before it. No dot and no square beside a name.

## Type
TASA Orbiter. 28 the page's title or a verdict's figure, 20 a verdict, 16 the head of a panel, 14 everything one reads, 13 labels, table heads, times. Nothing smaller. Weight 400 and 640. Numbers stand right in a column and carry their unit once, in the head. Times are Istanbul's, dates as 21.12.2026.

## A company has a face
Its logo stands wherever its name does: 24 px in a row, 40 px in the head of its page, 48 on its report. The logo keeps its own colours on a white square of its own (a logo made for paper dies on black). No logo known: the first letter on grey-2. We never draw one.

## The parts
- **Page head:** the way back (breadcrumb) in the bar, then title, one line of facts, at the right at most two buttons and "…". Tabs under it.
- **Panel:** head 44 px (name, count, at most one link), then rows, a form or a figure.
- **Table:** 13 px heads in grey-5, rows 44 px with a face and 36 without, hairlines, the whole row opens. The first column is the thing, the last the action or the time. At most seven columns. Filters stand left as a list with counts. 50 a page.
- **Bar of a figure:** 4 px, grey-3 for the whole, the product's colour for the part, a 1 px paper mark for the line it has to reach. The number stands beside it always.
- **Fold:** a row with a one-line summary at its right that opens in place. Used for settings: what it says closed is what one needs to know.
- **Window:** for one short task (answer an approval, look at a source). In the middle, never from the side.
- **A source** is a number after a sentence. It opens the finding: its words, the page, the day, the grade.

## Motion
180 ms on a touch. A row that is new slides in once. A running stage has a line that fills. Nothing loops.

## Sizes
1536 x 730 is the first size to be right. Then 1280 x 600, 2200 wide (tables grow to 1600, forms and reading stay at 760), and 390 x 844: the menu becomes a button, a table becomes a list of two-line rows.

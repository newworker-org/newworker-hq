# Screen book, sitting 1: the frozen pictures

`index.html` is the screen book of sitting 1 as esad ruled it: one clickable page that shows the
HQ's frame and its windows on sample data, in 128 states. It is the page of the sitting's
`out/index.html` (the same bytes as its `ruled-2026-12-13.html`), copied here unchanged.
sha256 `8153ba07e7110aba2f6ff44a4e7dd5360751d8ab0fac2a0860b7707756209394`.

The ruling: esad, 13 Dec 2026, 11:54 AM, "not redrawn". The build notes that came with the ruling
(the Map turns slower, and the rest) are for the builders of the app. They do not change this page.
Never edit `index.html`: a new ruling is a new sitting in a new folder.

## The pictures

`pictures/1536/` and `pictures/2570/` hold one picture for each state of the book (named by its
id, for example `a3-editing.webp`), the first screen (`00-first`) and the book's own pages
(`zz-01-index` to `zz-12-try-dis-last`): 141 at 1536 × 900 and 140 at 2570 × 1336 (the app at 864 and 1300 under the book's 36 px bar), 281 in all.
They are lossless WebP: the same pixels as the PNG the browser made, at about a third of its
size (16.5 MB in all, against 45.5 MB of PNG).

They are the reference for the builders and for the picture judge: the app must look like this.

The walk is `scripts/screen-book.ts`, the sitting's `tools/steps-book.js` made repeatable: the
page's clock stands still and the walk moves it on by hand, every finite animation is finished
before a picture, `Math.random` is seeded, and Archivo comes from `@fontsource/archivo` on the
disk. The page asks nothing of the network.

## Where they are made

Fonts and drawing differ from one machine to another, so baselines are made only in the image
`mcr.microsoft.com/playwright:v1.63.0-noble` (it matches `playwright-core` 1.63.0), by the job
`pictures` of `.github/workflows/ci.yml`. Pictures made on a laptop are for looking, never for
committing.

The first baselines, and any new ones:

1. Actions, workflow "ci", Run workflow, on the branch, with "freeze" ticked.
2. Download the artifact `screen-book-baselines` from that run.
3. Put its two folders `1536/` and `2570/` in `pictures/` here, and commit them in a pull request
   of their own, saying which run made them.

Until `pictures/` holds a baseline, the job says "SKIPPED" and passes.

## The check

On every push to main, and on a pull request that changes this folder, the walk or a root file
(`scripts/lib/ci-parts.ts`), the job walks the book at both widths and compares each picture
with its baseline. A pixel counts as changed when one of its channels moved by more than 2 (of
255); a picture fails when more than one pixel in ten thousand changed, or its size changed, or
it is missing on either side. The log names only the picture and its count of changed pixels.
On a failure the artifact `screen-book-diff` holds, for each picture that failed, the difference
(changed pixels in red over the new picture, greyed) and the new picture (`.now.png`).

## Commands

```
pnpm pictures make <dir>              # every picture, as PNG, into <dir>/1536 and <dir>/2570
pnpm pictures make <dir> --only a3-   # only the states whose id matches (no zz pictures)
pnpm pictures compare <dir> --diff <diff-dir>   # compare <dir>'s PNGs with the baselines
pnpm pictures check                   # make, then compare (what CI runs)
pnpm pictures keep <dir>              # <dir>'s PNGs become the baselines (CI's freeze run only)
```

A walk takes about 4 minutes on one machine for both widths. Chromium: playwright-core's own,
or `$HQ_E2E_CHROMIUM`.

# SW5b lane 1 review: PR 213, t/SW5b-counts-map

Reviewed against origin/main 4dfeb56. Brief: /mnt/project-files/hq-build/briefs/SW5b.md, lane 1.

The counts are right. The Map's size bar, the bar's Counts line and the Gruplar rows all read the reply's kept sums now (`total.claims`, `total.holes`, `sections[].claims`). Under Onlar, `forView` sums the shown areas' holes instead of taking the array's length. A thing's bilgi is one number, `things[].claims`, on the dot card, in the Gruplar list and on the thing sheet. The dot card no longer shows the dealt-out boşluk. Ne kattı was already on `facts` and `facts:live`, and a new test pins that. One gap is left, and it is not this lane's: Beyinler and the picker read the card's `facts:live`, while the Map reads the sum of `area:<code>`. These two differ only if a live claim has no area. It is the gap already noted in `brains.ts`.

Changed existing tests (all honest):
- `phase.test.tsx`: the `nextLine` test was deleted with the function it tested. The panel never used it. The other pins now name the button by the phase, and three of them add "no Sıradaki in the banner". None asserts less than before.
- `phase-service.test.tsx` :134: was "no Sıradaki button". Now it is "no button named Aday, and no `aria-haspopup` anywhere". That is stronger.
- `view.test.tsx`: the dot card's "N boşluk" check is replaced by "no boşluk". The brief asks for exactly this.
- `turkish.test.tsx` (outside the file list, said in the PR): it now opens the panel by "Aday". It still runs `noEnglish` on the panel.

1. should-fix: `map/BrainMap.ts` ~607-621 (drawLabels).
   - What happens: every lit dot is now an obstacle for area labels too, and at rest every dot is lit. An area label has only three places to try (`labels.ts` area branch: dy 0, -STEP, +STEP). It is anchored at the rim of its own cluster, which is where the bilgi dots stand. In a dense Brain the area labels can drop out. At rest they are the only labels left (M6).
   - What should happen: every area named in Gruplar keeps its label at rest.
   - Smallest fix: test area labels against the balls and the lit hubs only (the brief: "area labels test against the balls too"), or give them more candidate places. Then check on the Örnek Map at 1536x730 that all area labels stand.
2. should-fix: `sheets/ThingSheet.tsx:132-142`.
   - What happens: when the held Map is older than the sheet (a drop just landed), `known` can be smaller than the rows loaded. The sheet then says "3 bilgi" above 5 rows.
   - What should happen: the figure never contradicts the list under it.
   - Smallest fix: when `shownRows.length > known`, show the loaded count as the no-Map branch does, or invalidate the Map query when the sheet's rows outgrow it.
3. should-fix: PR body, Checks.
   - What happens: only `hq-check fast` (affected tests) is pasted.
   - What should happen: the brief asks for `pnpm --filter @hq/app typecheck`, the full `pnpm --filter @hq/app test`, and `pnpm check`.
   - Smallest fix: run the three and paste what they print.
4. should-fix: `frame/BrainBar.tsx:29` (lane 2's file).
   - What happens: the comment still says "only Sıradaki reads as a button beside it".
   - What should happen: the comment matches the bar.
   - Smallest fix: lane 2 rewords it when it rebases on this lane. Do not touch it here.

Not found: no contract file touched, no `text-[Npx]` left in the lane's files, no yellow or opacity pin moved, no English on screen. The two contract gaps are worded in the PR for the coordinator: no kept sum per thing, and no boşluk key for a drop.

merge after fixes

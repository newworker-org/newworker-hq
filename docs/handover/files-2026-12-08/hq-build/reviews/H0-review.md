# H0 review: t/H0-phase-words (PR 170)

1. No must-fix and no should-fix. `PHASE_WORD` changes only P0 to "Aday" and P3 to "Veri yükleniyor". `STATE_WORD`, `ui/states.tsx` and the loading lines are untouched.
2. Changed tests, each honest: `frame.test.tsx` (bar and picker words, and the Onlar banner regex now looks for the new words; with the old words gone from the map, it asserts the same thing), `phase.test.tsx` (panel heading, bar, phase buttons and the move dialog), `phase-service.test.tsx` (a reformat of the same `waitFor` only). The card counter's "Bulundu \d+" in `phase.test.tsx` is the card field state and is rightly left.
3. The new test covers both phases: P3 shows "Veri yükleniyor" and no lone "Yükleniyor" in the bar, and P0 shows "Aday". The contract pages still name the old words (the brief's contract need), so they must follow in the next contract task.

merge after fixes

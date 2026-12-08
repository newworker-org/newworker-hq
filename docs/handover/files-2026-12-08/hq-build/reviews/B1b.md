# B1b review findings (fresh Opus, 6 Dec 2026) and lead rulings

Fix all items marked FIX. Items marked REPORT go in your report, not in code.

1. LEAD ruling, no code change: "never on a public Brain" in the brief meant the outsiders' share page. A public (P0/P1) Brain in our own Biz view shows its phases: P0 and P1 are our research and first-meeting phases. Keep `phase.test.tsx:243` as it is; add a test that the share-link page never shows phases if one does not exist.
2. FIX (must). `shell/SidePanel.tsx:82-91, 147-155`, tucked side open on hover: Sabitle makes it vanish; Kapat does nothing; with nothing selected it shows "Sor" with no field. On Sabitle during hover: `setMode("pin"); setPeek(false); current === null ? openPanel("conversation", { text: "" }) : reopen()`. Kapat also `setPeek(false)`. Show the conversation in the hover-open state. Tests for each.
3. FIX (must). Controls that do nothing (design/README §9a) in `frame/PhasePanel.tsx` and `frame/phases.ts`: with no phase source, draw the squares, the phase name and at most the list as plain text: no checkboxes, no "Eksikle geç", no "Faz seç", no "Sıradaki"/"hazır" line, no "otomatik · sistem henüz görmedi". The full panel shows only when the source has `tick` and `move`. REPORT the missing calls (read ticks, tick, move) as a contract change.
4. FIX. `shell/Strip.tsx:68` with keyboard.tsx: register Esc only for the hover-grown deck, never for a saved Sabit deck.
5. FIX. `shell/Deck.tsx:58-63, 107`: Şimdi lists one row per task with a step within RUNNING_MS; drop the Sorunlar count (or say it covers only the latest lines); a failed step later retried by the same task is not a problem.
6. FIX. Strip and deck in a customer's Onlar view filter to that Brain only (`brain_slug === scope slug`).
7. FIX. `SidePanel.tsx:113` the 12 px fixed handle covers main's scrollbar and the pinned deck: make it a 4 px column in the flex row, or end it above the pinned deck.
8. FIX. Switching Sabit and Gizli while open jumps the middle 360 px or 241 px in one frame (`SidePanel.tsx:91`, `Strip.tsx:89-93`): a spacer whose size moves from 0 to the panel's size in about 320 ms.
9. FIX. Handle name "Yan paneli aç"; on touch a tap only opens (does not save Sabit); arrow keys move between deck tabs.
10. FIX. Sırada has no source: omit the tab until it has one. REPORT that the grey "onları bekliyor" count in Biz has no source (the teams read gives only `waiting_for_person`).

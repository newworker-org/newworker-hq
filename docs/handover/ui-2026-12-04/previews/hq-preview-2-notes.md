# HQ preview 2 (4 Dec 2026)

Link: https://claude.ai/artifact/3scqi1KAophAfiQMwYFEd6 (same link as preview 1, version "preview 2").
Built from his 3:06 PM review and the 3:10 PM text answer he approved with "do it".

## Files
- frame-base.html: approved frame round 3. teams.css, teams-data.js, teams.js: the teams (from preview 1, patched by patch_teams.py, already run).
- house.js, house.css: the two levels, strip, Bugün, Beyinler, Yeni Beyin, per-Brain Geçmiş and Kurallar.
- build.py -> src.html; index.html = src.html with doctype head. shot.js -> shots/ (23 screens), errors.txt ("none").
- Links that open a state: #place=brains, #brain=gida&btab=Ekipler, #team=ar&tab=r.

## What changed from preview 1
- Top bar: Bugün and Beyinler only. Inside a Brain: Harita, Ekipler, Kaynaklar, Geçmiş, Kurallar (plus Rapor, Paylaş, Sözleşmeler by kind).
- Ekipler shows only that Brain's teams. On a public Brain it shows our teams working there ("visit").
- Bugün: no Brain pictures. Sizi bekleyen (every waiting task across Brains, approve in place), Önerilen, Yaklaşan, Siz yokken, money line.
- Beyinler: newworker on top, six phase columns, drafts dashed, "Yeni Beyin" button.
- Yeni Beyin: name or link, "Bu mu?" pick, depth (Hafif, Standart, Derin with price and time), Gelişmiş şirket kartı, "Sunum belgesi de hazırla" box, total.
- Team cards: no task count, no blinking squares. Karne dropped; per-agent table in the team's Sonuç tab.
- Chat opens as a modal; its pin moves it to the side (works on every page).
- Strip: 26px, names only, yellow number when a task waits.

## Calls he has not ruled on
1. Kaynaklar, Rapor, Paylaş, Sözleşmeler tabs are still "sonraki sette".
2. Bugün has no Brain pictures but keeps the money line at the top.
3. A pinned chat stays when you move between Brains.
4. Real app: no Örnek; the only Brain at the start is newworker.

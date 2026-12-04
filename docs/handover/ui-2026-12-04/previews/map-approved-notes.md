# HQ Map alone 1
Built 4 Dec 2026, 11:20 AM Istanbul, on Muhammed's "ok do your best go" (10:51 AM) to the path of 3 Dec 11:51 PM: the Map alone first.
Preview only, sample data, nothing in the repository. `src.html` is the one-file page (three.js r128). `shot.js` takes the screenshots (run beside a copy named `hq-map.html`).

## What it is
- The model is a dense 3D dot cloud, as on muse.newworker.site. It opens in 3D and turns slowly.
- The shape of an area follows the kind of knowledge in it: Şirketler and Görüşmeler are hubs with clouds of bilgi, Projeler are strands of steps flowing out, Ürün is a spray, Para is a thin wire net, İnsanlar sit in the middle.
- 2D lays the same dots flat. Each area keeps its own slice around the centre.
- A standalone groups panel on the left: parents with dropdowns for subgroups. The bar under the Map is only the size chart.
- Three densities to pick from: about 3,200, 7,500 and 15,000 bilgi.

## Claude's calls, not ruled
- A different shape per area.
- Far dots are drawn a little smaller and up to 30% quieter, as a depth cue only. Colour never shows sureness.
- Hubs carry a pale centre and a dark ring.
- The canvas is not opaque and overlays carry `opacity:.999`, to avoid a hole seen in the headless test.

## Version 2 (4 Dec 2026, 11:55 AM), on his 11:26 and 11:29 AM words
2D and the density switch are gone (his ruling). Every dot is placed by a rule, written at the top of the generator in `src.html`:
1. A thing is a hub; its bilgi are packed around it at one fixed spacing, so ball volume = count. The newest bilgi sit on the outside.
2. Distance from the centre = how tied a thing is (ties to other things, plus its area's tie weight). That is why people and projects sit near the middle and money and some companies sit at the rim.
3. Each area owns a slice of the sphere with a gap; slice size follows its count.
4. Tied things pull together; balls never overlap.
5. Empty places a thing should have are outlines (boşluk).
Lines: centre to every thing (faint, the Muse sheaf), ties between things, thing to its bilgi faint at rest and clear when selected. Names: areas always, the biggest things as you come closer. One count: 3,400 bilgi, as on Bugün.
Claude's calls, not ruled: the tie weight per area; hub dot size follows its count (the 27 Nov rule "size is how much is known"); far dots a little quieter.

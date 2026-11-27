# The look

The reference is `prototype/hq-preview-v5.html`. Muhammed approved it on 2026-11-27, so the design is locked. `prototype/hq-preview-v3.html` stays as history. Open it in a browser. It is a mock on invented data and is the design, not the code to ship.

## Tokens

- Ground `#080510`, panel `rgba(8,5,16,.86)`, line `rgba(244,241,251,.16)`, text `#F4F1FB`, quiet `rgba(244,241,251,.62)`, label `rgba(244,241,251,.5)`, faint `rgba(244,241,251,.34)`.
- Label is the lowest step that may carry words: places that are not current, column heads, group names, placeholders. It reads at 4.9 to 1 on the ground. Faint reads at 2.8 to 1, so it is for marks and for controls that are switched off, never for words a person must read.
- Surfaces that react: hover `rgba(244,241,251,.07)`, press `rgba(244,241,251,.12)`, band `rgba(244,241,251,.03)` for group rows, scrim `rgba(8,5,16,.6)` behind a dialog.
- Focus from the keyboard: a 2 px violet line around the thing.
- Accent violet `#8E78E6`: selected, where you are. Live yellow `#FFD400`: needs you, or happening now. Nothing else.
- Section colours: `#E8A562 #C097E6 #58C795 #6BA6F2 #FFFFFF #E57C84 #46DCFA`, used on dots and section marks only. The seventh is for Lessons in our own Brain, which has seven sections. It is not the accent violet, because violet only ever means selected.
- Type: Chivo for names and text, Chivo Mono in small capitals for labels and numbers.
- Sizes: bar 44 px, row 30 px, gutter 24 px, panel padding 12 px, worker square 11 px.

## Rules

- Flat. One-pixel hairlines. No radius, no glow, no shadow, no gradients.
- Few words. One or two word labels and numbers on the surface. Sentences live in cards, popups and tooltips.
- No label on the cloud unless asked. Every dot opens something or is not drawn.
- A line is a real relation and opens its proof. No centre dot.
- Selected: everything else goes grey.
- Motion only when something happened: 150 to 250 ms, no loops.
- Hover previews, click opens the card on the right, actions sit at the top of the card.
- The logo is the square mark with a yellow square in its top-right corner:
  `<svg viewBox="0 0 15 15"><path d="M0 0H9V6H15V15H0Z" fill="currentColor"/><rect x="10" width="5" height="5" fill="#ffd400"/></svg>`

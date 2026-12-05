// The look of the deck: one style sheet. Page size, colours, the frame (logo, section, page
// number) and the few shared parts. Archivo 400 and 500, Chivo Mono 400. Square corners, flat
// colour, no shadows, no gradients. Yellow is an AI agent and nothing else (the logo's corner is
// the one exception). Every page is 1280 x 720 CSS pixels, which is 960 x 540 pt, as approved.

export const PAGE_W = 1280;
export const PAGE_H = 720;

export const DECK_CSS = `
@page{size:${PAGE_W}px ${PAGE_H}px;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#555;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Archivo,sans-serif;font-weight:400;font-feature-settings:"kern","liga";-webkit-font-smoothing:antialiased}
.page{position:relative;width:${PAGE_W}px;height:${PAGE_H}px;overflow:hidden;break-after:page;page-break-after:always;margin:0}
.page:last-child{break-after:auto;page-break-after:auto}
.night{background:#131312;color:#F2F2EE;--fg:#F2F2EE;--bg:#131312;--mut:#C4C4BD;--dim:#9C9C96;--rule:#3A3A36;--soft:#4A4A46}
.paper{background:#F2F2EE;color:#131312;--fg:#131312;--bg:#F2F2EE;--mut:#4A4A46;--dim:#73736E;--rule:#C4C4BD;--soft:#C4C4BD}
.t{position:absolute;color:var(--fg);font-family:Archivo,sans-serif}
.t.mono{font-family:"Chivo Mono",monospace;font-weight:400;text-transform:uppercase;white-space:nowrap;color:var(--dim)}
.t.fg{color:var(--fg)}.t.mut{color:var(--mut)}.t.dim{color:var(--dim)}.t.y{color:#FFD400}
.t.nw{white-space:nowrap}
.t.r{text-align:right}.t.c{text-align:center}
.a{position:absolute}
.rl{position:absolute;height:1px;background:var(--fg)}
.rs{position:absolute;height:1px;background:var(--rule)}
.yl{background:#FFD400}
svg.a{overflow:visible}
.cloudwin{position:absolute;overflow:hidden;background:#131312}
.cloudwin svg{display:block}
.chip{display:inline-block;width:16px;height:14px;background:#F2F2EE;color:#131312;font:400 9.5px/14px "Chivo Mono",monospace;text-align:center;margin-left:2px;vertical-align:1px}
.chipw{display:inline-block;width:24px;height:14px;background:#F2F2EE;color:#131312;font:400 9.5px/14px "Chivo Mono",monospace;text-align:center}
.ag{position:absolute;width:20px;height:20px;background:#FFD400}
.pq{position:absolute;border:2px solid var(--fg)}
.dotc{position:absolute;width:8px;height:8px;border-radius:50%}
`;

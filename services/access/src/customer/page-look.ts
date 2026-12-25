// How the page of a case looks: HQ's own tokens (design/README.md), no design work. Group 3 gives it one.
// The tokens themselves come from apps/hq/src/index.css, so no colour is written here.

export const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--nw-ground);color:var(--nw-paper);font:400 16px/1.55 var(--nw-sans);-webkit-text-size-adjust:100%}
body{max-inline-size:760px;margin-inline:auto;padding:16px 24px 96px;overflow-wrap:anywhere}
a{color:inherit;text-underline-offset:3px}
b,h1,h2,h3{font-weight:500}
ul,ol{list-style:none}
header{display:flex;flex-wrap:wrap;gap:0 24px;justify-content:space-between;color:var(--nw-grey-5);font-size:14px;padding-block-end:8px;border-block-end:var(--nw-line) solid var(--nw-grey-3)}
h1{font-size:40px;line-height:1.1;margin-block-start:24px}
.under{color:var(--nw-grey-6);margin-block-start:4px}
.answer{margin-block-start:24px}
.reason{margin-block-end:16px}
.reason>.claim>summary{font-size:20px;line-height:1.4}
.answer h2{font-size:32px;line-height:1.2}
.big{font-size:18px;margin-block-start:4px}
.found~.big{margin-block-start:16px}
.label{color:var(--nw-grey-5);font-size:14px}
.now{margin-block-start:16px}
.says>.claim>summary{font-size:18px}
summary time{color:var(--nw-grey-5);font-variant-numeric:tabular-nums}
.you{margin-block-start:16px;padding:12px 16px;border:var(--nw-line) solid var(--nw-yellow)}
.whom{display:block;margin-block-start:4px;font-size:14px}
.choices{margin-block:8px}
.choices li{padding-block:6px;border-block-start:var(--nw-line) solid var(--nw-grey-2)}
.due{margin-block-start:8px;font-size:14px}
.points{margin-block-start:12px}
.alarm{margin-block-start:16px;padding:12px 16px;border:var(--nw-line) solid var(--nw-risk)}
.alarm>.label{color:var(--nw-risk)}
.looks li{padding-block:8px}
.looks li+li{border-block-start:var(--nw-line) solid var(--nw-grey-2)}
.looks li>p+p,.looks li>.rest>summary{font-size:14px}
.calling{margin-block-start:16px;border-block:var(--nw-line) solid var(--nw-grey-3);padding-block:4px}
.unknown{margin-block-start:32px;padding-block:12px;border-block:var(--nw-line) solid var(--nw-grey-3)}
.score,.file{margin-block-start:56px}
.score>h2,.file>h2{font-size:24px;margin-block-end:12px}
h3{font-size:18px;margin-block:32px 4px}
.warn{color:var(--nw-data-2)}
.gone{color:var(--nw-grey-5)}
summary{cursor:pointer;list-style:none;display:grid;grid-template-columns:16px 1fr;align-items:baseline;padding-block:4px}
summary::-webkit-details-marker{display:none}
summary::before{content:"+";color:var(--nw-grey-5)}
details[open]>summary::before{content:"\\2212"}
summary:hover{background:var(--nw-ground-hover)}
summary:focus-visible,a:focus-visible{outline:2px solid var(--nw-paper);outline-offset:2px}
.in{padding:4px 0 16px 16px}
.tag{font-size:13px;color:var(--nw-grey-5);white-space:nowrap}
.tag{margin-inline-start:4px}
.heard{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
.tag.warn{color:var(--nw-data-2)}
.see{display:grid;grid-template-columns:16px 1fr;align-items:baseline;padding-block:4px}
.see::before{content:"\\2192";color:var(--nw-grey-5);font-size:12px}
.see a{text-decoration-color:var(--nw-grey-3)}
dd>.see{padding-block:0}
.back{display:none;font-size:14px;margin-block-end:4px;scroll-margin-block-start:96px}
.back:target{display:block}
.back:target~dl,.see a:target{outline:2px solid var(--nw-paper);outline-offset:2px}
.see a:target{scroll-margin-block-start:96px}
dl{display:grid;grid-template-columns:144px 1fr;gap:8px 16px;font-size:14px;padding:12px;background:var(--nw-ground-raised)}
dt{color:var(--nw-grey-5)}
dd{grid-column:-2/-1}
dd p{color:var(--nw-grey-6)}
q{quotes:"“" "”"}
.part>summary>span,.total{display:grid;grid-template-columns:232px 1fr 116px;gap:16px;align-items:center}
.part{border-block-start:var(--nw-line) solid var(--nw-grey-2)}
.part b,.total b,.ask b{font-variant-numeric:tabular-nums;text-align:end;white-space:nowrap}
.total{border-block-start:var(--nw-line) solid var(--nw-grey-4);padding-block:10px;padding-inline-start:16px;font-weight:500}
.bar{position:relative;block-size:8px;background:var(--nw-grey-2)}
.bar span{position:absolute;inset-block:0;inset-inline-start:0}
.open{border:var(--nw-line) solid var(--nw-data-1)}
.full{background:var(--nw-data-1)}
.half{background:var(--nw-data-1);opacity:.5}
.bar .line{inset-block:-4px;inline-size:2px;background:var(--nw-paper)}
.key{color:var(--nw-grey-5);font-size:14px;padding-inline-start:16px}
.key span{display:inline-block;inline-size:12px;block-size:8px;margin-inline-start:12px}
.key span:first-child{margin-inline-start:0}
.key .line{inline-size:2px;block-size:12px;background:var(--nw-paper);vertical-align:-2px}
.in>ul>li{padding-block:8px 12px}
.in>ul>li+li{border-block-start:var(--nw-line) solid var(--nw-grey-2)}
.ask{display:grid;grid-template-columns:1fr auto;gap:16px}
.ask b{font-weight:500}
.part i,.total i,.ask i{font-style:normal;color:var(--nw-grey-5);font-weight:400}
.ask~p{color:var(--nw-grey-6);font-size:14px}
.ask~p.said{color:inherit;font-size:inherit}
.ask~p.warn{color:var(--nw-data-2)}
.rest>summary{color:var(--nw-grey-6)}
.asked{color:var(--nw-grey-5);font-size:14px;margin-block-start:8px}
.history{margin-block-start:56px;border-block-start:var(--nw-line) solid var(--nw-grey-3);padding-block-start:8px}
.history li{display:grid;grid-template-columns:144px 128px 1fr;gap:16px;padding-block:4px;font-size:14px}
.history time{color:var(--nw-grey-5);font-variant-numeric:tabular-nums}
@media (max-width:640px){
body{padding-inline:16px}
h1{font-size:36px}
.part>summary>span,.total{grid-template-columns:1fr auto;gap:4px 16px}
.part .bar,.total .bar{grid-row:2;grid-column:1/-1}
dl{grid-template-columns:1fr;gap:0}
dd{margin-block-end:10px}
.history li{grid-template-columns:1fr;gap:0;padding-block:8px}
}
@media print{html{background:none;color:var(--nw-night)}}
`;

/** The tokens out of HQ's style, as they go into a file. What we noted beside them is ours, and the file goes to a customer. */
export function tokensOf(css: string): string {
  const bare = css.replace(/[ \t]*\/\*[\s\S]*?\*\/(?:[ \t]*\n)?/g, "");
  const tokens = /:root \{[^}]*\}/.exec(bare)?.[0];
  if (!tokens) throw new Error("The style has no :root with the tokens");
  return tokens;
}

/** The plain forms of the pages HQ itself shows. A copy has none. */
export const FORMS = `
form{display:grid;grid-template-columns:144px 1fr;gap:8px 16px;align-items:center;max-inline-size:560px;padding:12px;background:var(--nw-ground-raised);font-size:14px}
label{display:contents}
input,select,button{font:inherit;color:inherit;background:var(--nw-ground);border:var(--nw-line) solid var(--nw-grey-3);padding:6px 8px;min-inline-size:0;inline-size:100%}
button{grid-column:2;inline-size:auto;justify-self:start;padding-inline:16px;cursor:pointer}
button:hover{background:var(--nw-ground-hover)}
:is(input,select,button):focus-visible{outline:2px solid var(--nw-paper);outline-offset:2px}
@media (max-width:640px){form{grid-template-columns:1fr;gap:4px}button{grid-column:1;margin-block-start:8px}}
`;

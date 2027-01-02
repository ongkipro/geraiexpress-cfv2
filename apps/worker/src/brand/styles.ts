// Brand marketing design system CSS (`docs/visual/09`, DEC-247 "Borderless White-Gallery").
// One white canvas top to bottom, one porcelain surface (#F4F6FA, zero border) for tiles, pedestals, the pricing panel,
// the comparison wash and the footer; white floating artifacts carry the float shadow; hairlines only for open rows,
// FAQ dividers and the footer top. 90% neutral ink + one brand signal (#0B4FE3) for CTAs, active and winning states.
// The first screen (the gerai from morning to night) has its own CSS in `street.ts` (DEC-328).

// Hover and the current page never look alike (owner 2026-12-31): hover is a grey row, the current page blue text and the square of the phone menu.
export const BRAND_CSS = `:root{color-scheme:light;--hdr-h:calc(64px + env(safe-area-inset-top,0px));--navy:#012676;--ink:#0F172A;--body:#475569;--slate:#5B6A80;--muted:#94A3B8;--action:#0B4FE3;--action-h:#083CB3;--tint:#EFF6FF;--canvas:#FFFFFF;--tile:#F4F6FA;--field:#eff2fb;--field-side:#d3daeb;--field-edge:#7c86a8;--field-hover:#e8edfa;--field-side-hover:#8291d6;--field-off:#e9ecf4;--field-invalid:#fff5f5;--danger:#c92a2a;--hairline:1px solid rgba(15,23,42,.07);--shadow-float:0 20px 50px -12px rgba(15,23,42,.08),0 2px 6px -1px rgba(15,23,42,.04);--ease:cubic-bezier(.22,1,.36,1);--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@property --f-fill{syntax:"<color>";inherits:false;initial-value:#eff2fb}
@property --f-side{syntax:"<color>";inherits:false;initial-value:#d3daeb}
@property --f-edge{syntax:"<color>";inherits:false;initial-value:#7c86a8}
@media(min-width:768px){:root{--hdr-h:calc(68px + env(safe-area-inset-top,0px))}}
*{box-sizing:border-box}html{font-size:16px;-webkit-text-size-adjust:100%;scroll-behavior:smooth}
a,button,summary,label{-webkit-tap-highlight-color:transparent}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{transition:none!important;animation:none!important}}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);background:var(--canvas);line-height:1.62;font-size:1.0625rem;overflow-x:clip}
body:not([data-home]){padding-top:var(--hdr-h)}
.hidden{display:none!important}
a{color:var(--action);text-underline-offset:3px;transition:color .15s}a:hover{color:var(--action-h)}a:active{color:#062F8F}
code{font-family:var(--mono);font-size:.92em;overflow-wrap:break-word}
.wrap{--gut:16px;max-width:1160px;margin:0 auto;padding-left:max(var(--gut),env(safe-area-inset-left,0px));padding-right:max(var(--gut),env(safe-area-inset-right,0px))}@media(min-width:768px){.wrap{--gut:32px}}
.skip{position:absolute;left:-9999px;top:8px;z-index:70;background:var(--ink);color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600}.skip:focus{left:16px}
input:focus-visible,select:focus-visible,a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #60A5FA;outline-offset:2px}
.hdr{position:fixed;top:0;left:0;right:0;z-index:50;pointer-events:none}.hdr .top{pointer-events:auto}
.top::before{content:"";position:absolute;z-index:-1;inset:calc(2px + env(safe-area-inset-top,0px)) max(8px,env(safe-area-inset-right,0px)) 2px max(8px,env(safe-area-inset-left,0px));border-radius:20px;background:rgba(255,255,255,.88);backdrop-filter:blur(18px) saturate(180%);-webkit-backdrop-filter:blur(18px) saturate(180%);box-shadow:0 14px 36px -14px rgba(1,38,118,.28),0 2px 8px -3px rgba(1,38,118,.1);transition:opacity .28s var(--ease),transform .42s var(--ease)}
.js .hdr:not([data-float],[data-menu-open]) .top{transform:none}.js .hdr:not([data-float],[data-menu-open]) .top::before{opacity:0;transform:translateY(-10px) scale(1.035,.9)}
@media(max-width:767px){.hdr .brand{transform:translateX(4px)}.js .hdr:not([data-float],[data-menu-open]) .brand{transform:none}}
/* The logo has its own size at the top of a page and 80 % of it in the floating card (TASK-899, TASK-908); transforms only, so nothing beside it moves. */
.hdr .brand .wm{transform-origin:0 50%;transition:transform .42s var(--ease)}.hdr .brand-by{transition:color .28s var(--ease),opacity .28s var(--ease),transform .42s var(--ease)}
.hdr:is([data-float],[data-menu-open]) .wm{transform:translateY(7px) scale(.8)}.hdr:is([data-float],[data-menu-open]) .brand-by{opacity:0;transform:translateY(-6px)}
.hdr :is(.brand,.dnav>a,.dmore>summary,.login-lk,.hround){transition:color .28s var(--ease),background-color .28s var(--ease),transform .42s var(--ease)}.hdr[data-menu-open] .top::before{background:#fff}
.js .hdr[data-top]:not([data-menu-open]) .brand-by{color:#26375c}.js .hdr[data-top]:not([data-menu-open]) .hround{background:rgba(255,255,255,.62);border-color:transparent}
.js .hdr[data-top]:not([data-menu-open]) :is(.dnav>a,.dmore>summary,.login-lk):hover{color:var(--navy)}
.js .hdr[data-top][data-sky=malam]:not([data-menu-open]) .brand{--wm-a:#fff;--wm-b:#fff}
.js .hdr[data-top][data-sky=malam]:not([data-menu-open]) :is(.brand-by,.dnav>a,.dmore>summary,.login-lk,.hround){color:#fff}
.js .hdr[data-top][data-sky=malam]:not([data-menu-open]) :is(.dnav>a,.login-lk)::after,.js .hdr[data-top][data-sky=malam]:not([data-menu-open]) .dmore summary::before{background:#fff}.js .hdr[data-top][data-sky=malam]:not([data-menu-open]) .hround{background:rgba(255,255,255,.16)}.hdr[data-menu-open] .hact :is(.cta,.login-lk){visibility:hidden}
.top{position:relative;isolation:isolate;display:flex;align-items:center;gap:8px;height:var(--hdr-h);padding-top:env(safe-area-inset-top,0px);transform:translateY(6px);transition:transform .42s var(--ease)}
.brand{--wm-a:#012676;--wm-b:#0B4FE3;display:inline-grid;gap:1px;align-content:center;text-decoration:none;min-height:44px;flex-shrink:0;margin-right:auto}
.brand .wm{display:block;height:22px;width:auto}@media(min-width:768px){.brand .wm{height:26px}}
.brand-by{font-size:.75rem;font-weight:600;color:var(--slate);line-height:1.1}
.dnav{display:none}
.dnav a{position:relative;color:var(--ink);text-decoration:none;font-size:.9375rem;font-weight:550;min-height:44px;padding:0 10px;display:inline-flex;align-items:center;white-space:nowrap;transition:color .18s}
:is(.dnav>a,.login-lk)::after,.dmore summary::before{content:"";position:absolute;left:10px;right:10px;bottom:7px;height:2px;border-radius:999px;background:var(--action);transform:scaleX(0);transform-origin:100% 50%;transition:transform .32s var(--ease)}
:is(.dnav>a,.login-lk):hover::after,.dnav>a[aria-current=page]::after,.dmore:is(:hover,[open],:has([aria-current=page])) summary::before{transform:none;transform-origin:0 50%}
.dnav a:active{color:var(--action-h)}.dnav a[aria-current=page]{color:var(--action)}
.hact{display:flex;align-items:center;gap:8px;flex-shrink:0}
.login-lk{position:relative;display:none;color:var(--ink);text-decoration:none;font-size:.9375rem;font-weight:600;min-height:44px;padding:0 10px;align-items:center;transition:color .15s}
.login-lk:active{color:var(--action-h)}
.hact .cta{gap:0;padding:0 16px}.hact .cta span{display:none}@media(min-width:600px){.login-lk{display:inline-flex;margin-right:4px}}
.hround{width:44px;height:44px;flex-shrink:0;padding:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:var(--tile);border:0;color:var(--ink);cursor:pointer;transition:color .2s var(--ease),background-color .2s var(--ease)}
.hround:hover{color:var(--action);background:var(--tint)}
.hround:active{color:var(--action-h);background:#DBEAFE}
.hround svg{width:20px;height:20px;overflow:visible}
.burger .bar{transform-box:view-box;transform-origin:10px 10px;transition:transform .2s var(--ease)}
.burger[aria-expanded=true]{color:var(--action);background:var(--tint)}
.burger[aria-expanded=true] .bar-t{transform:translateY(3px) rotate(45deg)}
.burger[aria-expanded=true] .bar-b{transform:translateY(-3px) rotate(-45deg)}
.nojs-menu{display:none}
html:not(.js) .burger{display:none}html:not(.js) .nojs-menu{display:inline-flex}
.mnav-dim{position:fixed;inset:0;z-index:48;background:rgba(15,23,42,.5);opacity:0;pointer-events:none;transition:opacity .2s ease-out}
.mnav-dim.open{opacity:1;pointer-events:auto}
.mnav{position:fixed;z-index:49;top:calc(var(--hdr-h) + 12px);left:8px;right:8px;max-width:440px;margin:0 auto;max-height:calc(100dvh - var(--hdr-h) - 20px);overflow-y:auto;overscroll-behavior:contain;padding:.75rem .625rem .625rem;border-radius:20px;background:rgba(255,255,255,.94);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%);box-shadow:0 24px 56px -12px rgba(15,23,42,.18),0 2px 8px -2px rgba(15,23,42,.06);opacity:0;visibility:hidden;transform:translateY(-8px) scale(.985);transform-origin:top center;transition:opacity .2s var(--ease),transform .2s var(--ease),visibility 0s linear .2s}
@media(min-width:520px){.mnav{left:auto;width:440px;transform-origin:top right}}
.mnav.open{opacity:1;visibility:visible;transform:none;transition:opacity .2s var(--ease),transform .2s var(--ease),visibility 0s}
.mnav ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.mnav li a{display:flex;align-items:center;gap:12px;min-height:52px;padding:6px 8px;border-radius:14px;color:var(--ink);font-weight:650;font-size:1rem;text-decoration:none;transition:background-color .15s,color .15s}
.r-i{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--tint);color:var(--action)}.r-i svg{width:20px;height:20px}
.mnav li a:hover,.mnav li a:focus-visible{background:var(--tile)}.mnav li a:active{background:#EBEEF4}
.mnav li a[aria-current=page]{background:var(--tint);color:var(--action)}.mnav li a[aria-current=page] .r-i{background:#fff}
.mnav-foot{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;padding:8px 4px 4px}
.mnav-foot .cta{display:inline-flex;width:100%;border-radius:999px}
.mnav-sec{display:flex;align-items:center;justify-content:center;gap:4px;min-height:46px;padding:0 1rem;border-radius:999px;background:var(--tint);color:var(--action);font-weight:600;font-size:.9375rem;text-decoration:none;text-align:center;transition:background-color .15s,color .15s}
.mnav-sec svg{width:18px;height:18px}.mnav-sec:is(:hover,:active){color:var(--action-h);background:#DBEAFE}
.mnav-more{display:grid;grid-template-columns:1fr 1fr;gap:2px;margin-top:8px}
.mnav-more a{display:flex;align-items:center;min-height:46px;padding:0 12px;border-radius:12px;color:var(--ink);font-weight:600;font-size:.9375rem;text-decoration:none}
.mnav-more a:hover{background:var(--tile)}.mnav-more a:active{background:#EBEEF4}.mnav-more a[aria-current=page]{background:var(--tile);color:var(--action)}
.dmore{position:relative}
.dmore summary{position:relative;list-style:none;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 10px;font-size:.9375rem;font-weight:550;cursor:pointer;transition:color .18s}.dmore summary::-webkit-details-marker{display:none}
.dmore summary::after{content:"";width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.75px 1.75px 0;transform:rotate(45deg);transition:transform .2s,margin .2s}
.dmore[open] summary::after{transform:rotate(-135deg);margin-top:4px}.dmore summary:hover,.dmore[open] summary{color:var(--action)}.dmore summary:active{color:var(--action-h)}
.dmore>div{--dm-w:444px;position:absolute;top:calc(100% + 24px);left:calc(50% - var(--dm-w)/2);width:var(--dm-w);display:grid;grid-template-columns:1fr 1fr;align-items:start;gap:8px;padding:10px;border-radius:24px;background:#fff;box-shadow:none;filter:drop-shadow(0 18px 36px rgba(15,23,42,.15)) drop-shadow(0 2px 6px rgba(15,23,42,.06));opacity:0;transform:scale(.96);transform-origin:50% -9px;transition:opacity .16s var(--ease),transform .16s var(--ease)}
.dmore>div::before{content:"";position:absolute;left:0;right:0;top:-26px;height:28px}
.dm-tip{position:absolute;top:-9px;left:50%;margin-left:-16px;display:block;pointer-events:none}
.dmore[open]>div{opacity:1;transform:none}
@starting-style{.dmore[open]>div{opacity:0;transform:scale(.96)}}
.dm-g{display:grid;gap:4px;padding:4px;align-content:start;--ib:#E8F0FF;--ic:var(--action)}
.dm-g:last-child{--ib:#FEF3DB;--ic:#B45309;align-self:stretch;border-radius:16px;background:#FAF8F4}
.dm-r{position:relative;display:flex;align-items:center}
.dmore .r-i{position:absolute;left:8px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:1;width:36px;height:36px;border-radius:999px;background:var(--ib);color:var(--ic);transition:background-color .16s var(--ease),color .16s var(--ease),transform .16s var(--ease),box-shadow .16s var(--ease)}.dmore .r-i svg{width:18px;height:18px}
.dnav .dmore>div a{width:100%;min-height:48px;justify-content:space-between;gap:10px;padding:6px 12px 6px 54px;border-radius:14px;font-size:.9375rem;transition:background-color .15s,color .15s}
.dnav .dmore>div a:hover{background:#EAEEF5;color:var(--ink)}.dm-r:has(a:hover) .r-i{background:var(--ic);color:#fff;transform:translateY(-50%) scale(1.05)}
.dnav .dmore>div a:focus-visible{background:var(--tint);color:var(--navy);outline:2px solid var(--action);outline-offset:-2px}.dm-r:has(a:focus-visible) .r-i{box-shadow:0 0 0 2px var(--ic)}
.dnav .dmore>div a[aria-current=page]{background:transparent;color:var(--action);font-weight:650}.dm-r:has(a[aria-current=page]) .r-i{box-shadow:inset 0 0 0 1.5px var(--ic)}
.dnav .dmore>div a[aria-current=page]::after{content:"";position:static;width:7px;height:7px;border-radius:2px;background:var(--action);transform:none;flex:none}
@media(min-width:1100px){
.top{display:grid;grid-template-columns:1fr auto 1fr;gap:12px}
.dnav{display:flex;justify-content:center}
.hact{justify-self:end}
.login-lk{display:inline-flex}.hact .cta{padding:0 18px}.hact .cta span{display:inline;white-space:pre}
.hround,.mnav,.mnav-dim{display:none!important}
}
.crumbs{padding-top:20px;font-size:.875rem;color:var(--slate)}@media(max-width:760px){.crumbs{padding-top:14px;font-size:.8125rem}}
.crumbs ol{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.crumbs a{color:var(--slate);text-decoration:none}.crumbs a:hover{color:var(--action);text-decoration:underline}.crumbs a:active{color:var(--action-h)}@media(max-width:767px){.crumbs a{display:inline-flex;align-items:center;min-height:44px;margin:-10px 0}}
.cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 24px;border-radius:999px;background:var(--action);color:#fff;text-decoration:none;font-weight:650;border:0;font-size:1rem;cursor:pointer;white-space:nowrap;box-shadow:0 8px 20px -10px rgba(11,79,227,.55);transition:background-color .15s,color .15s,box-shadow .15s}
.cta:hover{background:var(--action-h);color:#fff}.cta:active{background:#062F8F;color:#fff}
.cta.sm{min-height:44px;padding:0 18px;font-size:.9375rem}
.cta.ghost{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgba(15,23,42,.05),inset 0 0 0 1px rgba(15,23,42,.08)}.cta.ghost:hover{background:var(--tile);color:var(--ink);box-shadow:0 1px 2px rgba(15,23,42,.06),inset 0 0 0 1px rgba(15,23,42,.12)}.cta.ghost:active{background:#E8ECF3;color:var(--ink)}
.sim-stage .qw .cta.ghost{box-shadow:0 1px 2px rgba(15,23,42,.06)}.sim-stage .qw .cta.ghost:hover{background:#fff;color:var(--action);box-shadow:0 2px 6px rgba(15,23,42,.08)}
.cta.soft{background:var(--tile);color:var(--ink);box-shadow:none}.cta.soft:hover{background:#EBEEF4;color:var(--ink)}.cta.soft:active{background:#E2E7F0;color:var(--ink)}
.row{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
section.sec{padding:72px 0;scroll-margin-top:var(--hdr-h)}@media(min-width:900px){section.sec{padding:96px 0}}
section.sec.tight{padding-top:24px}
section.sec+section.sec{padding-top:0}
.shead{margin-bottom:40px}@media(min-width:900px){.shead{margin-bottom:48px}}
h2{font-size:clamp(1.6rem,1.2rem + 1.5vw,2.25rem);color:var(--ink);font-weight:750;line-height:1.12;letter-spacing:-.028em;margin:0 0 14px;max-width:24ch;text-wrap:balance}
h3{font-size:1.125rem;color:var(--ink);font-weight:700;line-height:1.3;letter-spacing:-.01em;margin:0 0 6px}
.sub{color:var(--body);margin:0;font-size:1.0625rem;max-width:54ch}
.phead{position:relative;overflow:hidden;padding:28px 0 40px}@media(min-width:900px){.phead{padding:44px 0 64px}}
.phead .head{position:relative;display:grid;gap:16px;justify-items:center;text-align:center}
.phead .lead{max-width:58ch}
.crumbs ol{justify-content:center}
.phead h1{color:var(--navy);font-weight:780;letter-spacing:-.028em;margin:0 0 14px;text-wrap:balance;line-height:1.12}
.phead h1{font-size:clamp(1.9rem,1.3rem + 2.2vw,2.75rem);max-width:22ch;margin:0}
.lead{font-size:1.125rem;color:var(--body);margin:0;max-width:58ch;line-height:1.62}
.note{color:var(--body);font-size:1rem;margin:12px 0 0}
.num{font-variant-numeric:tabular-nums;font-weight:650;color:var(--ink);white-space:nowrap;flex-shrink:0}
.chip{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;background:#F1F5F9;color:var(--body);font-size:.75rem;font-weight:650;white-space:nowrap;line-height:1.5}
.chip.on{background:var(--tint);color:var(--action)}
.card{background:var(--tile);border-radius:24px;padding:2rem;min-width:0;display:flex;flex-direction:column;gap:12px}
.card h2{font-size:clamp(1.3rem,1.1rem + .8vw,1.6rem);letter-spacing:-.02em;margin:0}
.card p{margin:0;color:var(--body);font-size:1rem;line-height:1.6}
@media(max-width:640px){.card{padding:1.4rem;border-radius:20px}}
.float{background:#fff;border-radius:16px;box-shadow:var(--shadow-float);padding:1.1rem 1.2rem;font-size:.875rem;color:var(--body);min-width:0}
.idx{font:600 .78rem/1 var(--mono);letter-spacing:.08em;color:var(--slate)}
.open-cols{display:grid;gap:28px}@media(min-width:860px){.open-cols{grid-template-columns:repeat(3,minmax(0,1fr));gap:40px}}
.open-cols>div{padding-top:20px;border-top:var(--hairline)}
@media(min-width:860px){.open-cols.two{grid-template-columns:repeat(2,minmax(0,1fr))}}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.open-cols p{margin:0;color:var(--body);font-size:1rem}
.stage{background:var(--tile);border-radius:24px;padding:2rem;min-width:0}@media(max-width:640px){.stage{padding:1rem;border-radius:20px}}
.stage>.float{padding:1.25rem}
.fld-lbl{display:block;font-weight:600;font-size:.875rem;color:var(--ink);margin:4px 0 6px}
.sel{position:relative}
.sel-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 12px 7px 14px;text-align:left;cursor:pointer}
.sel-btn[aria-expanded=true] .sel-chev{transform:rotate(180deg)}
.sel-chev{color:var(--slate);flex-shrink:0;transition:transform .15s}
.sel-val,.opt-text{display:flex;flex-direction:column;min-width:0;line-height:1.25}
.opt-main{font-size:.9375rem;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.opt-sub{font-size:.8125rem;color:var(--body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sel-list{position:absolute;z-index:30;left:0;right:0;top:calc(100% + 6px);margin:0;padding:4px;list-style:none;background:#fff;border-radius:14px;box-shadow:0 16px 40px -12px rgba(15,23,42,.22),0 2px 6px rgba(15,23,42,.06);max-height:288px;overflow-y:auto;outline:none;animation:selIn .12s ease-out}
.sel-list[hidden]{display:none}
@keyframes selIn{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
.sel-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;padding:6px 10px;border-radius:9px;cursor:pointer}
.sel-opt.hl{background:var(--tile)}
.sel-opt .opt-check{color:var(--action);visibility:hidden;flex-shrink:0}
.sel-opt[aria-selected=true] .opt-check{visibility:visible}
.sel-opt[aria-selected=true] .opt-main{color:var(--action)}
.sel-list:focus-visible{box-shadow:0 0 0 3px rgba(96,165,250,.5),0 16px 40px -12px rgba(15,23,42,.22)}
.seg{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:12px 0 14px;padding:4px;border-radius:999px;background:var(--tile)}
.seg button{min-height:44px;border:0;border-radius:999px;background:transparent;color:var(--body);font-weight:650;font-size:.9rem;cursor:pointer;transition:background-color .15s,color .15s,box-shadow .15s}
.seg button:hover,.seg button:active{color:var(--ink)}
.seg button[aria-pressed=true]{background:#fff;color:var(--action);box-shadow:0 1px 2px rgba(15,23,42,.06),0 4px 10px -4px rgba(15,23,42,.12)}
ul.rates{list-style:none;margin:0;padding:0;display:grid}
ul.rates li{display:grid;grid-template-columns:76px minmax(0,1fr) auto;align-items:center;gap:12px;padding:10px 0;border-bottom:var(--hairline);font-size:.95rem}
ul.rates li:last-child{border-bottom:0}
.clogo,.tlogo{display:flex;align-items:center;justify-content:center;width:76px;height:38px;padding:6px;border-radius:10px;background:var(--tile);flex-shrink:0}
.clogo img,.tlogo img{display:block;width:auto;height:auto;max-width:64px;max-height:24px}
.rate-main{display:flex;flex-direction:column;min-width:0;gap:3px}
.rate-name{font-size:.9375rem;font-weight:650;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rate-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:.8125rem;color:var(--body)}
@media(max-width:420px){ul.rates li{grid-template-columns:60px minmax(0,1fr) auto;gap:10px}.clogo{width:60px;height:34px;padding:5px}.clogo img{max-width:50px;max-height:20px}.rate-name{white-space:normal;line-height:1.3}}
.pband{padding:6px 0}
.mq-list{list-style:none;margin:0 auto;padding:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;--logo-h:15px;gap:14px 12px;max-width:380px}
.pbadge{display:flex;align-items:center;justify-content:center;flex:0 0 auto;padding:0;height:auto;background:none;border:0;border-radius:0}
.pbadge img{display:block;height:var(--logo-h);width:auto;max-width:100%;max-height:none}
@media(min-width:360px){.mq-list{--logo-h:17px;gap:16px 14px}}
@media(min-width:390px){.mq-list{--logo-h:18px;gap:16px 16px}}
@media(min-width:640px){.mq-list{--logo-h:25px;gap:18px 26px;max-width:580px}}
@media(min-width:1024px){.mq-list{--logo-h:22px;gap:16px 22px;max-width:none;flex-wrap:nowrap}}
@media(min-width:1200px){.mq-list{--logo-h:26px;gap:16px 26px}}
@media(min-width:900px){[data-home] main section.sec{padding-bottom:48px}[data-home] main .shead{margin-bottom:28px}[data-home] main .shead .sub{max-width:76ch}[data-home] main .shead h2{max-width:none}}
[data-home] main .closing{padding-bottom:52px}
@media(min-width:900px){[data-home] main .closing .callout{padding:40px}}[data-home] main .more{margin-top:12px}
@media(min-width:900px){[data-home] main h2{font-size:clamp(1.6rem,1.2rem + 1.2vw,2rem)}}
[data-home] main .faq summary{min-height:48px;padding:12px 0}
[data-home] main .partners .shead{text-align:center;margin-left:auto;margin-right:auto}[data-home] main .partners .shead h2,[data-home] main .partners .shead .sub{margin-left:auto;margin-right:auto}
.lock{display:inline-flex;align-items:center;gap:5px;color:var(--slate);font-weight:600}
.lock svg{flex-shrink:0}
.contact{margin-top:8px;font-size:.975rem}.contact>div{flex-wrap:wrap}.contact dt{color:var(--body)}.contact dd{text-align:left;overflow-wrap:anywhere}
.shot{margin:0}
.shot figcaption{margin-top:14px;text-align:center;font-size:.8125rem;color:var(--slate)}
.pricing{display:grid;gap:24px 40px;align-items:stretch}@media(min-width:900px){.pricing{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}}
.panel{display:grid;gap:24px;align-content:start;padding:2.25rem;border-radius:24px;background:var(--tile);min-width:0}
@media(max-width:640px){.panel{padding:1.5rem;border-radius:20px}}
.incl{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:10px;border-top:0;width:100%}
.incl li{position:relative;padding-left:28px;font-size:.975rem;color:var(--ink);line-height:1.5}
.incl li::before{content:"";position:absolute;left:0;top:3px;width:18px;height:18px;border-radius:6px;background:#fff}
.incl li::after{content:"";position:absolute;left:6.5px;top:6px;width:4px;height:9px;border:solid var(--action);border-width:0 2px 2px 0;transform:rotate(45deg)}
.cmp{width:100%;border-collapse:collapse;font-size:.9375rem;line-height:1.5;text-align:left}
.cmp th,.cmp td{padding:16px 18px;border-bottom:var(--hairline);vertical-align:top}
.cmp thead th{padding-top:20px;padding-bottom:14px;font-size:.78rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--slate)}
.cmp tbody tr:last-child>*{border-bottom:0}
.cmp th[scope=row]{padding-left:0;font-weight:700;color:var(--ink)}
.cmp thead th:first-child{padding-left:0}
.cmp td{color:var(--body)}
.cmp .ours{background:var(--tile);color:var(--ink);font-weight:650}
.cmp thead .ours{border-radius:16px 16px 0 0;color:var(--ink);font-size:.95rem;letter-spacing:-.01em;text-transform:none}
.cmp tbody tr:last-child .ours{border-radius:0 0 16px 16px}
.sq{display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:2px;background:var(--action);vertical-align:middle}
@media(max-width:860px){
.cmp thead{display:none}
.cmp,.cmp tbody,.cmp tr,.cmp th,.cmp td{display:block}
.cmp tr{padding:18px 0;border-bottom:var(--hairline)}
.cmp tbody tr:last-child{border-bottom:0}
.cmp th,.cmp td{padding:0;border:0}
.cmp th[scope=row]{font-size:1rem;margin-bottom:6px}
.cmp td{display:grid;grid-template-columns:132px minmax(0,1fr);gap:8px;padding:4px 0}
.cmp td::before{content:attr(data-col);font-size:.8125rem;font-weight:700;color:var(--slate)}
.cmp td.ours,.cmp tbody tr:last-child td.ours{margin-top:6px;padding:10px 12px;border-radius:12px}
.cmp td.ours::before{color:var(--action)}
}
.tbl-wrap{overflow-x:auto}
table.tbl{width:100%;border-collapse:collapse;font-size:.9375rem;text-align:left}
.tbl th{color:var(--slate);font-size:.78rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:14px 16px 12px;white-space:nowrap;border-bottom:var(--hairline)}
.tbl td{padding:16px;vertical-align:top;color:var(--body);border-bottom:var(--hairline)}
.tbl th:first-child,.tbl td:first-child{padding-left:0}
.tbl tbody tr:last-child td{border-bottom:0}
.tbl td strong{color:var(--ink)}
.tcour{display:flex;align-items:center;gap:12px;white-space:nowrap}
@media(max-width:760px){.tbl.stack thead{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}.tbl.stack,.tbl.stack tbody{display:block}
.tbl.stack tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;padding:18px 0;border-bottom:var(--hairline)}
.tbl.stack tbody tr:last-child{border-bottom:0}.tbl.stack tr:first-child{padding-top:4px}
.tbl.stack td{display:block;padding:0;border:0;min-width:0;font-size:.9375rem}.tbl.stack td:first-child,.tbl.stack td.wide{grid-column:1/-1}
.tbl.stack td[data-col]::before{content:attr(data-col);display:block;margin-bottom:3px;color:var(--slate);font-size:.72rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase}}
.spec{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 40px;padding:2.5rem;border-radius:24px;background:var(--tile)}
.spec div{display:grid;gap:6px;align-content:start;min-width:0}
.spec dt{font-weight:800;font-size:clamp(1.6rem,1.2rem + 1.4vw,2.3rem);letter-spacing:-.02em;color:var(--ink);font-variant-numeric:tabular-nums;line-height:1.1}
.spec dd{margin:0;color:var(--body);font-size:1rem}
@media(max-width:640px){.spec{padding:1.5rem;gap:22px;border-radius:20px}}
.caps{margin:0;display:grid;gap:20px 36px}@media(min-width:600px){.caps{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(min-width:900px){.caps{grid-template-columns:repeat(3,minmax(0,1fr))}}
.caps div{display:grid;gap:5px;align-content:start;padding:0;border-top:0}
.caps dt{font-weight:700;color:var(--ink)}.caps dd{margin:0;color:var(--body)}
.who{margin:6px 0 0;padding-top:16px;border-top:var(--hairline);display:grid;gap:12px}
.who div{display:grid;gap:2px}@media(min-width:520px){.who div{grid-template-columns:9.5rem minmax(0,1fr);gap:14px}}
.who dt{font-weight:700;color:var(--ink);font-size:.9375rem}.who dd{margin:0;color:var(--body)}
.stop{position:relative;display:grid;gap:14px;justify-items:center;text-align:center;min-width:0}
.node{position:relative;z-index:1;width:44px;height:44px;display:grid;place-items:center;border-radius:12px;background:var(--action);color:#fff;font:800 1rem/1 var(--mono);box-shadow:var(--shadow-float)}
@media(max-width:760px){
.stop{grid-template-columns:44px minmax(0,1fr);justify-items:start;text-align:left;align-items:start;gap:16px}}
.faq{max-width:80ch;border-top:var(--hairline)}
.faq details{border-bottom:var(--hairline)}
.faq summary{min-height:56px;display:flex;align-items:center;justify-content:space-between;gap:16px;cursor:pointer;font-weight:650;color:var(--ink);font-size:1.0625rem;list-style:none;padding:16px 0;transition:color .15s}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";flex-shrink:0;width:28px;height:28px;display:inline-grid;place-items:center;font-size:1.4rem;font-weight:400;line-height:1;color:var(--slate);transition:transform .2s var(--ease),color .2s var(--ease)}
.faq details[open] summary::after{transform:rotate(45deg);color:var(--action)}
.faq summary:hover{color:var(--action)}.faq summary:active{color:var(--action-h)}
.faq .ans{padding:0 0 20px;color:var(--body);font-size:1rem;margin:0;max-width:72ch}
.faq-index{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:8px;margin-bottom:16px}@media(min-width:760px){.faq-index{grid-template-columns:repeat(4,minmax(0,1fr))}}
.faq-index a{display:flex;align-items:center;gap:12px;min-height:72px;padding:12px 16px;border-radius:16px;background:var(--tint);color:var(--ink);text-decoration:none;line-height:1.3;transition:background-color .15s}.faq-index .ic{width:26px;height:26px;color:var(--action)}.faq-index b{display:block;font-size:1rem;font-weight:700}.faq-index small{display:block;margin-top:2px;font-size:.875rem;color:var(--body)}@media(max-width:999px){.faq-index a{flex-direction:column;align-items:flex-start;gap:8px}}
.faq-index a:hover{background:#DBEAFE}.faq-index a:hover b{color:var(--action)}.faq-index a:active{background:#CFE0FD}
.fgroups{display:grid;gap:56px}@media(min-width:900px){.fgroups{gap:72px}}
.fgroup{display:grid;gap:16px;align-items:start;scroll-margin-top:calc(var(--hdr-h) + 24px)}
.fgroup h2{font-size:clamp(1.3rem,1.1rem + .8vw,1.6rem);margin:0;max-width:22ch}
@media(min-width:900px){.fgroup{grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:40px}.fgroup h2{position:sticky;top:calc(var(--hdr-h) + 24px)}}
.reach{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:4px}
.reach a{display:flex;align-items:center;gap:14px;min-height:60px;padding:8px 12px;margin:0 -12px;border-radius:14px;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.reach a:hover{background:#eaf1ff}.reach svg{flex:none;color:#0b4fe3}.reach b{display:block;font-size:.875rem;color:var(--slate)}
.channels{margin:0;display:grid}
.channels div{display:grid;gap:2px;padding:12px 0;border-bottom:var(--hairline)}.channels div:last-child{border-bottom:0}
.channels dt{font-size:.8125rem;font-weight:700;color:var(--slate)}.channels dd{margin:0;color:var(--ink);overflow-wrap:anywhere}
.cp-note{font-size:1rem;margin-top:12px}
label{display:block;font-weight:600;font-size:.92rem;color:var(--ink);margin:12px 0 6px}
label:first-child{margin-top:0}
:where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),select,textarea,.sel-btn){--f-fill:var(--field);--f-side:var(--field-side);--f-edge:var(--field-edge);width:100%;min-height:54px;font:inherit;font-size:1rem;padding:8px 14px;border:1px solid transparent;border-radius:12px;color:var(--ink);background:linear-gradient(var(--f-fill),var(--f-fill)) padding-box,linear-gradient(to bottom,var(--f-side) calc(100% - 6px),var(--f-edge) calc(100% - 1px)) border-box;transition:--f-fill .15s var(--ease),--f-side .15s var(--ease),--f-edge .15s var(--ease),box-shadow .15s var(--ease)}
:where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),textarea)::placeholder{color:var(--slate);opacity:1}
@media(hover:hover){:where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),select,textarea,.sel-btn):hover{--f-fill:var(--field-hover);--f-side:var(--field-side-hover);--f-edge:var(--action)}}
:is(input,select,textarea,.sel-btn):where(:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden])):focus-visible,.sel-btn[aria-expanded=true]{--f-fill:#fff;--f-side:var(--action);--f-edge:var(--action);outline:0;box-shadow:0 0 0 3px rgba(11,79,227,.22)}
:where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),select,textarea,.sel-btn)[aria-invalid=true]{--f-fill:var(--field-invalid);--f-side:var(--danger);--f-edge:var(--danger)}
:where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),select,textarea,.sel-btn):is(:disabled,[readonly]){--f-fill:var(--field-off);--f-side:var(--field-off);--f-edge:var(--field-off);color:var(--slate)}
.sim{display:grid;gap:24px;align-items:start}@media(min-width:920px){.sim{grid-template-columns:1fr 1.05fr}.sim-sticky{position:sticky;top:88px}}
.sim h2{font-size:1.25rem;margin:0;letter-spacing:-.015em}
.sim-stage{background:var(--tile);border-radius:24px;padding:2rem;display:grid;gap:16px;align-content:start;min-width:0}
@media(max-width:640px){.sim-stage{padding:1.25rem;border-radius:20px}}
.sim-fields{display:grid;gap:16px}
.fld{display:grid;gap:6px;min-width:0}.fld label,.fld .fld-lbl{margin:0}
.fld-2{display:grid;gap:16px}@media(min-width:560px){.fld-2{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fld .qw{margin-top:4px}
.sim-h{margin-top:8px!important}.sim-p{margin:0;color:var(--body)}
.sim-rates{padding:4px 14px}
@media(max-width:640px){.sim .opt-main{font-size:1rem}}
#rates li{grid-template-columns:76px minmax(0,1fr) auto}
ul.rates button{min-height:44px;padding:0 14px;border:0;border-radius:999px;background:var(--tint);color:var(--action);font-size:.9375rem;font-weight:700;cursor:pointer;font-variant-numeric:tabular-nums;white-space:nowrap;transition:background-color .15s,color .15s}
ul.rates button:hover{background:var(--action);color:#fff}ul.rates button:active{background:var(--action-h);color:#fff}
@media(max-width:420px){#rates li{grid-template-columns:60px minmax(0,1fr) auto}}
.sim-seg{margin:0;background:#e6ebf3}.paper{display:block;width:100%;height:auto;max-width:460px;margin:0 auto;background:#fff;border-radius:6px;box-shadow:var(--shadow-float)}.paper[hidden]{display:none}
.roll{max-width:320px;padding:16px 0;color:#000;font-family:var(--mono);font-size:clamp(.75rem,3.6vw,.875rem);line-height:1.4}.roll>*{display:block;width:32ch;margin-inline:auto;white-space:pre}.r-b{font-weight:700}.r-inv{background:#000;color:#fff}.roll .r-bar{height:48px;margin-block:6px}.roll .r-qr{width:104px;height:104px;margin-block:8px}
.sim-rates button[aria-pressed=true]{background:var(--action);color:#fff}
.sim-sticky{scroll-margin-top:80px}.sim-note{margin:0;font-size:.875rem;color:var(--body)}
.qw{display:flex;flex-wrap:wrap;gap:6px}
.prose{max-width:70ch}.prose h2{font-size:1.35rem;margin-top:32px;max-width:none}.prose p,.prose li{color:var(--ink)}
.closing{padding:24px 0 96px}
.closing .callout{background:var(--tile);border-radius:28px;padding:56px 24px;text-align:center;display:grid;justify-items:center;gap:6px}
@media(min-width:900px){.closing .callout{padding:72px 48px}}
.closing h2{margin:0 auto 8px}
.closing p{margin:0 auto;color:var(--body);max-width:54ch}
.closing .row{justify-content:center;margin-top:24px}
.more{margin:22px 0 0}.more a{color:var(--action);font-weight:650;text-decoration:none;display:inline-flex;align-items:center;min-height:44px}.more a:hover{color:var(--action-h);text-decoration:underline}.more a:active{color:#062F8F}
.st{display:inline-flex;padding:2px 9px;border-radius:999px;font-size:.75rem;font-weight:650;background:#F1F5F9;color:var(--body);white-space:nowrap}.st.ok{background:var(--tint);color:var(--action)}
footer.ftr{background:#0a1a52;color:#c9d4f5;font-size:.9375rem;padding-bottom:28px}
.awn{display:block;margin-bottom:44px}
.fgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 24px}.fbrand{grid-column:1/-1}.fbrand-p{margin:14px 0 0;max-width:36ch;font-size:1rem;line-height:1.5}
@media(min-width:820px){.fgrid{grid-template-columns:1.9fr 1fr 1fr 1fr}.fbrand{grid-column:auto}}
.ftr .brand{--wm-a:#fff;--wm-b:#fff}.ftr .brand .wm{height:38px}.ftr .brand-by{color:#c9d4f5;font-size:.875rem;margin-top:3px}
.fcontact{list-style:none;margin:12px 0 0;padding:0;display:grid;justify-items:start}.fcontact a{display:flex;align-items:center;gap:10px;min-height:44px;color:#fff;text-decoration:none;overflow-wrap:anywhere}.fcontact a:hover span{text-decoration:underline}.fcontact svg{flex:none}
.fsoc{list-style:none;margin:8px 0 0 -11px;padding:0;display:flex;gap:4px}.fsoc a{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:#fff;transition:background-color .15s}.fsoc a:hover{background:rgba(255,255,255,.14)}.fsoc a:active{background:rgba(255,255,255,.22)}@media(max-width:359px){.fsoc a:focus-visible{outline-offset:-3px}}
.mitra-l{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:12px}.mitra-l li{position:relative;padding:16px 20px 16px 84px;min-height:80px;border-radius:16px;background:var(--tile)}.mitra-l img{position:absolute;left:20px;top:16px;width:48px;height:48px;border-radius:14px;object-fit:contain;background:#fff}.mitra-l h3{margin:0;font-size:1.0625rem;line-height:1.4}.mitra-l a{color:var(--action);text-decoration:none;overflow-wrap:anywhere}.mitra-l a::after{content:"";position:absolute;inset:0;border-radius:16px}.mitra-l li:hover{background:#EBEEF4}.mitra-l li:hover a{text-decoration:underline}.mitra-l a:focus-visible{outline:0}.mitra-l a:focus-visible::after{outline:3px solid var(--action);outline-offset:2px}.mitra-l p{margin:4px 0 0;color:var(--ink);font-size:1rem;font-weight:500}.mitra-l address{margin:2px 0 0;color:var(--body);font-style:normal;font-size:.9375rem;line-height:1.5;overflow-wrap:anywhere}
.mitra.band .mitra-l li{background:#fff}.mitra.band .mitra-l li:hover{background:#F4F8FF}.mitra-k{columns:300px;column-gap:20px;margin-bottom:-16px}.mitra-k section{break-inside:avoid;padding-bottom:32px}.mitra-k .lebar{break-inside:auto}.mitra-k h2{break-after:avoid}.mitra-k h2 span{font-size:.9375rem;font-weight:500;letter-spacing:0;color:var(--body)}.mitra-k .mitra-l{display:block}.mitra-k li{break-inside:avoid}.mitra-k li+li{margin-top:12px}.mitra section h2{margin:0 0 12px;font-size:1.375rem}
.fcol h2{font-size:1rem;font-weight:700;letter-spacing:0;color:#fff;margin:0 0 6px}
.fcol ul{list-style:none;margin:0;padding:0;display:grid;align-content:start}@media(max-width:819px){.fcol-w{grid-column:1/-1}.fcol-w ul{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:24px}}
.ftr nav a{color:#c9d4f5;text-decoration:none;display:inline-flex;align-items:center;min-height:44px;line-height:1.4}.ftr nav a:hover{color:#fff;text-decoration:underline}.ftr nav a:active{color:#9fd8ff}
@media(min-width:820px){.ftr .fcol a{min-height:36px}}@media(min-width:820px){.fcontact a{min-height:36px}}
.flegal{margin-top:36px;padding-top:12px;border-top:1px solid rgba(255,255,255,.16);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 24px;font-size:.875rem}
.flegal p{margin:0}.flegal nav{display:flex;flex-wrap:wrap;gap:0 22px}.fco{flex-basis:100%;font-size:.75rem;color:#a9b8e6;line-height:1.5}
@media(max-width:640px){.flegal nav{order:-1}}
.facts dt{font-size:.875rem!important;font-weight:600!important;letter-spacing:0!important;color:var(--slate)!important}.facts dd{font-size:1.0625rem;color:var(--ink);overflow-wrap:anywhere}
.gidx-wrap{padding-top:16px}
.gidx-shell{display:grid;gap:36px;max-width:1080px}
.gidx-shell h2{margin:0;font-size:1.375rem;font-weight:750;color:var(--navy)}
.gart{display:grid;place-items:center;flex-shrink:0}.gart .bd{display:block;transition:transform .25s var(--ease)}
.glist{list-style:none;margin:0;padding:8px;display:grid;gap:2px}
@media(min-width:760px){.glist{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;padding:12px}}
.gitem{position:relative;display:flex;align-items:center;gap:14px;min-height:76px;height:100%;padding:10px 12px;border-radius:16px;color:var(--ink);text-decoration:none;transition:background-color .15s,box-shadow .2s var(--ease)}
.gitem .bd{width:52px;height:52px}
.gitem-body{display:grid;gap:6px;min-width:0;flex:1}
.gitem-q{font-size:1.0625rem;font-weight:650;line-height:1.3}
.gitem-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
.gpill{display:inline-flex;align-items:center;gap:5px;padding:3px 10px 3px 8px;border-radius:999px;font-size:.8125rem;font-weight:700;line-height:1.4}
.gitem-n{font-size:.875rem;color:var(--body);font-variant-numeric:tabular-nums}
.gitem-go{color:var(--action);opacity:.45;line-height:0;transition:transform .2s var(--ease),opacity .2s}
@media(hover:hover){.gitem:hover .bd{transform:scale(1.08) rotate(-3deg)}.gitem:hover{background:#fff;box-shadow:0 10px 24px -18px rgba(1,38,118,.5)}.gitem:hover .gitem-go{transform:translateX(4px);opacity:1}}
.gok{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:999px;background:#15803d;flex-shrink:0}
.gok::before{content:"";width:6px;height:11px;margin-top:-3px;border:solid #fff;border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}
.is-done .gitem-go{display:none}
html:not(.js) .gtools{display:none!important}
.gtools{display:grid;gap:14px}
.gsearch{position:relative}.gsearch .ic{position:absolute;left:18px;top:50%;transform:translateY(-50%);color:var(--action);pointer-events:none;z-index:1}
.gsearch input{min-height:60px;padding-left:52px;font-size:1.0625rem;border-radius:18px}
.groles{display:flex;flex-wrap:wrap;gap:8px}@media(max-width:479px){.groles{gap:6px}.groles[role] button{padding:0 13px}.groles .ic{display:none}}
.groles button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:var(--tile);color:var(--body);font-family:inherit;font-weight:650;font-size:.9375rem;line-height:1;cursor:pointer;transition:background-color .15s,color .15s}
.groles button:hover{color:var(--ink);background:#e9edf5}.groles button:active{background:#E2E8F0;color:var(--ink)}
.groles button[aria-pressed=true]{background:var(--action);color:#fff;box-shadow:0 8px 18px -10px rgba(11,79,227,.55)}
.groles button[aria-pressed=true]:hover{background:var(--action-h);color:#fff}
.gcount{margin:0;font-size:1rem;color:var(--body)}.gcount:empty{margin-top:-14px}
.gempty{display:grid;gap:12px;justify-items:start;padding:24px;border-radius:20px;background:var(--tile)}
.gempty p{margin:0;color:var(--ink);font-weight:600}
.mk,.ep-win b,.price h2 strong{position:relative;isolation:isolate;display:inline-block;width:fit-content;white-space:nowrap}.mk{color:var(--navy);font-weight:650}.mk,.price h2 strong{margin-left:.2em}
.mk::before,.ep-win b::before,.price h2 strong::before{content:"";position:absolute;z-index:-1;inset:10% -.28em 0 -.24em;background:#FFE66B;clip-path:polygon(1.5% 20%,9% 11%,27% 13%,46% 6%,68% 9%,87% 2%,98.5% 7%,97.4% 21%,100% 33%,98% 47%,99.4% 61%,97% 76%,98.6% 90%,82% 94%,61% 91%,39% 98%,18% 94%,2.5% 99%,.6% 84%,2.2% 69%,0 55%,1.7% 38%)}
@media(prefers-reduced-motion:no-preference){.mk::before{transform-origin:0 50%;animation:mk .5s cubic-bezier(.22,1,.36,1) .25s backwards}}@keyframes mk{from{transform:scaleX(0)}}
.gsee-w{padding-bottom:56px}.gsee-w .gsee{max-width:none}
.gsee{max-width:760px;border-radius:20px;background:var(--tile)}.gsee h2{margin:0;padding:16px 20px 0;font-size:1.0625rem;font-weight:700;line-height:1.3;letter-spacing:-.01em;max-width:none;color:var(--ink)}
[data-home] main .panel{padding:1.75rem}
@media(max-width:760px){section.sec{padding:48px 0}section.sec.tight{padding-top:24px;padding-bottom:32px}[data-home] main .shead{margin-bottom:24px}}
.h-wt{display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 8px}
.h-wt button{min-height:44px;padding:0 12px;border:0;border-radius:999px;background:#fff;color:var(--body);font-family:inherit;font-weight:650;font-size:.8125rem;line-height:1;cursor:pointer;font-variant-numeric:tabular-nums;transition:background-color .15s,box-shadow .15s,color .15s}
.h-wt button:hover{background:#fff;color:var(--action);box-shadow:0 1px 3px rgba(15,23,42,.08)}.h-wt button[aria-pressed=true]{background:var(--action);color:#fff;box-shadow:none}
@media(min-width:960px){.h-wt button{min-height:36px}}
.e-meta{margin:0 0 6px;font-size:.8125rem;font-weight:600;color:var(--slate);font-variant-numeric:tabular-nums}
#h-list li{display:block;padding:2px 0;border-bottom:var(--hairline)}#h-list li:last-child{border-bottom:0}
#h-list .h-rate{width:100%;display:grid;grid-template-columns:64px minmax(0,1fr) auto;align-items:center;gap:8px;min-height:58px;padding:8px 6px;border:0;border-radius:10px;background:transparent;color:var(--ink);font:inherit;text-align:left;cursor:pointer;white-space:normal;transition:background-color .15s,box-shadow .15s}
#h-list .clogo{width:64px;height:34px;padding:4px}#h-list .clogo img{max-width:54px;max-height:22px}
#h-list .rate-meta{gap:3px 6px}
#h-list .h-rate.h-rate-s{cursor:default}
#h-list button.h-rate:hover{background:var(--tile);color:var(--ink)}
#h-list button.h-rate:active{background:#e2e8f0;color:var(--ink)}
#h-list button.h-rate[aria-pressed=true],#h-list button.h-rate[aria-pressed=true]:hover{background:#fff;color:var(--ink);box-shadow:0 2px 8px -4px rgba(15,23,42,.12)}
#h-list button.h-rate[aria-pressed=true] .chip.on{background:var(--tint);box-shadow:none}
#h-list .h-rate .num{color:var(--ink);font-size:.9375rem}
.h-pick-tag{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;background:var(--action);color:#fff;font-size:.75rem;font-weight:700;line-height:1.4;white-space:nowrap}
.e-pick{margin-top:10px;padding:12px;border-radius:12px;background:var(--tile);display:grid;gap:6px}
.rates-pop{animation:e-pop .2s var(--ease)}@keyframes e-pop{from{opacity:.55;transform:translateY(3px)}to{opacity:1;transform:none}}
html:not(.js) .h-wt{display:none}
@media(max-width:420px){#h-list .h-rate{grid-template-columns:56px minmax(0,1fr) auto;gap:8px;padding:8px 4px}#h-list .clogo{width:56px;height:32px;padding:4px}#h-list .clogo img{max-width:48px;max-height:20px}#h-list .rate-name{white-space:normal;line-height:1.25}}
@media(prefers-reduced-motion:reduce){.rates-pop{animation:none!important}}
`

/** Rules of one page only, sent with that page: the home has a size limit (DEC-342). */
const ONGKIR_CSS = `.ck{display:grid;gap:32px;align-items:start}.ck>*{min-width:0}.ck form{gap:20px}.ck h2{margin:0;font-size:1.375rem;letter-spacing:-.015em}
.ck form .cta{min-height:54px;border-radius:14px}.ck form .cta:disabled{opacity:.72;cursor:wait}.ck .opt-main{font-size:1rem}.ck-say{padding:12px 14px;font-size:1rem;color:var(--body)}
.ck .qw button{min-height:44px;padding:0 14px;border:0;border-radius:999px;background:#fff;color:var(--body);font:inherit;font-size:.9375rem;font-weight:600;cursor:pointer;transition:background-color .15s,color .15s}.ck .qw button:hover{color:var(--action)}.ck .qw button[aria-pressed=true]{background:var(--action);color:#fff}.ck .qw:not([hidden]){display:grid;grid-template-columns:repeat(5,auto)}.ck .qw[hidden]{display:none}@media(max-width:480px){.ck .qw button{padding:0 4px}}@media(min-width:481px){.ck .qw:not([hidden]){justify-content:start}}
.ck-seg{margin:0;padding:0;border:0;min-width:0}.ck-seg legend{padding:0;margin-bottom:6px;font-weight:600;font-size:.92rem;color:var(--ink)}.ck-seg div{display:grid;grid-template-columns:1fr 1.4fr;gap:4px;padding:4px;border-radius:14px;background:#fff}
.ck-seg label{position:relative;margin:0}.ck-seg input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.ck-seg span{display:grid;place-items:center;min-height:46px;padding:0 10px;border-radius:10px;text-align:center;font-size:.9375rem;font-weight:650;color:var(--body);transition:background-color .15s,color .15s}
.ck-seg input:checked+span{background:var(--action);color:#fff}.ck-seg input:focus-visible+span{outline:3px solid rgba(11,79,227,.4);outline-offset:2px}
.ck-err{margin:2px 0 0;color:var(--danger);font-size:1rem;font-weight:600;line-height:1.45}.ck-pick{list-style:none;margin:4px 0 0;padding:0;display:grid;gap:6px}.ck-pick a{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:10px 14px;border-radius:12px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.06);color:var(--action);font-size:1rem;font-weight:600;text-decoration:none;transition:background-color .15s}.ck-pick a::after{content:"›";font-size:1.25rem;line-height:1;color:var(--slate)}.ck-pick a:hover{background:var(--tint)}
.ck-out{scroll-margin-top:calc(var(--hdr-h) + 24px)}.ck-sub{margin:4px 0 12px;color:var(--body);font-variant-numeric:tabular-nums}.ck-out .rates li{padding:12px 0;border:0}.ck-out .rate-name{font-size:1rem;white-space:normal}.ck-out .rate-meta{font-size:.875rem}.ck-out .num{font-size:1.0625rem}
.ck-load,.ck-stale{display:flex;align-items:center;gap:10px;margin:0 0 16px;padding:12px 16px;border-radius:14px;font-size:1rem;font-weight:600}.ck-load{background:var(--tint);color:var(--action)}.ck-stale{background:#FFF4E0;color:#8A4B00}.ck-spin{width:16px;height:16px;flex:none;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;animation:ckspin .7s linear infinite}@keyframes ckspin{to{transform:rotate(360deg)}}.ck-out[aria-busy="true"]>:not(.ck-load),.ck-out[data-stale="1"] .rates{opacity:.45;pointer-events:none;transition:opacity .15s}
.ck-note{margin:16px 0 20px;font-size:1rem;color:var(--body);line-height:1.55}.ck-msg{margin:16px 0;padding:14px 18px;border-radius:16px;background:var(--tile);color:var(--ink);font-size:1rem;font-weight:600;line-height:1.5}.ck-msg[role="alert"]{background:var(--field-invalid);color:var(--danger)}
.ck-logos{list-style:none;margin:24px 0 0;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.ck-logos li{display:grid;place-items:center;min-height:72px;padding:8px;border-radius:16px;background:var(--tile)}.ck-logos img{max-width:80%}
@media(min-width:920px){.ck{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:56px}.ck-out{padding-top:12px}section.sec.tight:has(.ck){padding-bottom:64px}}`
const STATUS_CSS = `.svc,.upd,.upd ul{list-style:none;margin:0;padding:0;display:grid;gap:12px}.upd{gap:16px}
.svc li,.upd article{padding:16px;border-radius:16px;background:#fff}.svc .bad{background:#fff1f1}.svc li,.upd article{box-shadow:0 10px 28px -20px rgba(1,38,118,.35),0 1px 3px rgba(1,38,118,.07)}
.svc li{display:flex;align-items:center;gap:12px;color:var(--ink);line-height:1.35}.svc li>:nth-child(2){flex:1;font-weight:650}
.svc b,.upd h3{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font-size:.8125rem;line-height:1.4;font-weight:700;white-space:nowrap}
.svc-normal,.k-fix{background:#DCFCE7;color:#166534}.svc-terganggu{background:#FEE2E2;color:#991B1B}.svc-tidak_terbaca{background:#E2E8F0;color:#334155}.k-baru{background:#DBEAFE;color:#083CB3}.k-baik{background:#FEF3C7;color:#854D0E}
.upd article{scroll-margin-top:calc(var(--hdr-h) + 24px)}.upd h2,.upd-d,.upd h3{margin:0}.upd h2{font-size:1.25rem;font-variant-numeric:tabular-nums}.upd-d{color:var(--body)}
.upd-g{display:grid;gap:16px 32px;margin-top:16px}.upd h3{justify-self:start}.upd section{display:grid;gap:4px;align-content:start}
.upd ul{list-style:disc;padding-left:20px;gap:0}.upd li{padding:10px 0;color:var(--ink);line-height:1.5}.upd li::marker{color:var(--action)}.upd li a{padding:10px 0;color:var(--action);text-decoration:none}.upd li a:hover{text-decoration:underline}
@media(min-width:720px){.svc{grid-template-columns:1fr 1fr}.upd article{padding:24px}}
@media(min-width:960px){.upd{grid-template-columns:1fr 1fr}.upd article:first-child{grid-column:1/-1}.upd article:first-child .upd-g{grid-template-columns:1fr 1fr}}`
const PANDUAN_CSS = `.gt-mulai{--gt:#fff1c2;--gi:#8a5300}.gt-paket{--gt:#dceaff;--gi:#0b4fe3}.gt-masalah{--gt:#ffe6d1;--gi:#b23c0a}.gt-kas{--gt:#d9f5e3;--gi:#15703a}.gt-atur{--gt:#e6e4ff;--gi:#4338ca}
.gtab .bd,.ggrp summary .bd,.gscore .bd,.gdone .bd{display:block;transition:transform .25s var(--ease)}
.gpop,.gall{display:grid;gap:16px}
.gpop-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(min-width:760px){.gpop-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1000px){.gpop-grid{grid-template-columns:repeat(6,minmax(0,1fr))}}
.gpop-lk{position:relative;display:grid;justify-items:start;align-content:start;gap:4px;height:100%;padding:16px;border-radius:20px;background:var(--gt);color:var(--ink);text-decoration:none;transition:transform .2s var(--ease),box-shadow .2s var(--ease)}
.gpop-lk .bd{width:72px;height:72px;margin-bottom:6px}
.gpop-q{font-size:1.0625rem;font-weight:700;line-height:1.3}
.gpop-m{font-size:.875rem;color:var(--body)}
.gtabs{display:none}
.gtab{position:relative;display:grid;justify-items:center;align-content:start;gap:4px;padding:14px 10px 16px;border:0;border-radius:20px;background:var(--tile);color:var(--ink);font:inherit;text-align:center;cursor:pointer;transition:background-color .2s var(--ease),box-shadow .2s var(--ease)}
.gtab .bd{width:76px;height:76px}
.gtab-t{font-size:1rem;font-weight:700;line-height:1.3}
.gtab-n{font-size:.875rem;color:var(--body)}
.gtab[aria-pressed=true]{background:var(--gt);box-shadow:inset 0 -4px 0 var(--gi)}
.gtab[aria-pressed=true] .bd{transform:scale(1.08)}
.ggrps{display:grid;gap:12px}
.ggrp{border-radius:20px;background:var(--tile);overflow:hidden}
.ggrp.off{display:none}
.ggrp summary{display:flex;align-items:center;gap:12px;min-height:72px;padding:8px 16px 8px 12px;cursor:pointer;list-style:none;font-size:1.0625rem;font-weight:700;color:var(--ink);background:var(--gt)}
.ggrp summary::-webkit-details-marker{display:none}
.ggrp summary .bd{width:56px;height:56px}
.ggrp summary::after,.gsnav-g summary::after{content:"";width:9px;height:9px;margin:-4px 4px 0;border:solid currentColor;border-width:0 2.5px 2.5px 0;transform:rotate(45deg);flex-shrink:0;transition:transform .2s var(--ease)}
.ggrp[open] summary::after,.gsnav-g[open] summary::after{transform:translateY(5px) rotate(225deg)}
.ggrp-t{min-width:0}
.ggrp-c{margin-left:auto;min-width:30px;height:28px;padding:0 8px;border-radius:999px;background:#fff;color:var(--ink);font-size:.875rem;font-weight:700;line-height:28px;text-align:center;font-variant-numeric:tabular-nums}
@media(min-width:760px){.js .gtabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}.js .ggrps:not(.found) .ggrp summary{display:none}}
@media(hover:hover){.gpop-lk:hover{transform:translateY(-3px);box-shadow:0 14px 28px -18px rgba(1,38,118,.45)}.gpop-lk:hover .bd,.gtab:hover .bd,.gnext:hover .bd{transform:scale(1.08) rotate(-3deg)}.gtab[aria-pressed=false]:hover{background:#e9edf5}}
.gpop-lk .gok{position:absolute;top:14px;right:14px}
.gscore{display:flex;align-items:center;gap:14px;padding:12px 18px 12px 12px;border-radius:20px;background:#d9f5e3}.gscore[hidden]{display:none}
.gscore .bd{width:56px;height:56px}.gscore p{margin:0;flex:1;display:grid;gap:8px;color:var(--ink)}.gscore .gprog-track{background:#fff}.gscore .gprog-track i{background:#15803d;width:0}
.gwho-owner{background:#fef3c7;color:#92400e}
.gwho-cashier{background:#dbeafe;color:#1e40af}
.gwho-both{background:#e0e7ff;color:#3730a3}
.gwho-customer{background:#dcfce7;color:#166534}
.glayout{display:grid;gap:28px;align-items:start}
@media(min-width:1000px){.glayout{grid-template-columns:288px minmax(0,1fr);gap:48px}}
.gside{display:none}
@media(min-width:1000px){.gside{display:block;position:sticky;top:calc(var(--hdr-h) + 16px);max-height:calc(100dvh - var(--hdr-h) - 32px);overflow-y:auto;padding:12px;border-radius:20px;background:var(--tile)}}
.gsnav{display:grid;gap:4px}
.gsnav-all,.gsnav-g summary{display:flex;align-items:center;gap:12px;min-height:48px;padding:5px 10px;border-radius:14px;color:var(--ink);font-size:1rem;font-weight:700;line-height:1.3;text-decoration:none;cursor:pointer;list-style:none;transition:background-color .15s}
.gsnav-all{color:var(--action);padding-left:18px;gap:20px}
.gsnav-g summary::-webkit-details-marker{display:none}
.gsnav-g summary::after{margin-left:auto;color:var(--slate)}
.gsnav-g[open]{padding-bottom:8px}
.gsnav-ic{display:grid;place-items:center;width:36px;height:36px;border-radius:12px;background:var(--gt);color:var(--gi);flex-shrink:0}
.gsnav ul{list-style:none;margin:4px 0 0;padding:0 0 0 48px;display:grid;gap:2px}
.gsnav li a{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:40px;padding:6px 12px;border-radius:12px;color:var(--ink);font-size:1rem;line-height:1.3;text-decoration:none;transition:background-color .15s,color .15s}
.gsnav-all:hover,.gsnav-g summary:hover,.gsnav li a:hover{background:#fff}
.gsnav li a[aria-current="page"]{background:var(--action);color:#fff;font-weight:700}
.gsnav .gok{width:20px;height:20px}.gsnav .gok::before{width:5px;height:9px}
.gpage{padding-top:12px}
.gtop-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px}
.gback{display:inline-flex;align-items:center;min-height:44px;padding:0 4px;color:var(--action);font-size:.9375rem;font-weight:650;text-decoration:none}
.gback:hover{text-decoration:underline}@media(min-width:1000px){.gback{display:none}.gtop-bar{justify-content:flex-end;margin-bottom:-22px}}
.gprint-btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:var(--tile);color:var(--ink);font-family:inherit;font-weight:650;font-size:.875rem;line-height:1;cursor:pointer;transition:background-color .15s,color .15s}
.gprint-btn:hover{background:var(--tint);color:var(--action)}
.gmeta{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 0;padding:0}
.gmeta li{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:6px 14px 6px 10px;border-radius:12px;background:var(--tile);color:var(--ink);font-size:.9375rem;font-weight:600;line-height:1.35}.gmeta .ic{flex-shrink:0}
.gmeta li.gwho-owner{background:#fef3c7;color:#7c3a08}.gmeta li.gwho-cashier{background:#dbeafe;color:#1e40af}.gmeta li.gwho-both{background:#e0e7ff;color:#3730a3}.gmeta li.gwho-customer{background:#dcfce7;color:#166534}
.gprog{position:sticky;top:calc(var(--hdr-h) + 12px);z-index:20;display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:6px 8px;padding:6px 8px 10px 16px;border-radius:16px;background:rgba(255,255,255,.96);backdrop-filter:blur(6px);box-shadow:0 8px 24px -12px rgba(15,23,42,.3);max-width:760px}
.gprog[hidden],.gdone[hidden]{visibility:hidden}html:not(.js) .gdone,.gprog button[hidden]{display:none}
.gprog p{margin:0;min-height:44px;display:grid;align-content:center;font-size:1rem;line-height:1.3;color:var(--ink);font-variant-numeric:tabular-nums}
.gprog p span{font-size:.875rem;color:var(--body);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gprog p span:empty{display:none}
.gprog button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:999px;background:var(--action);color:#fff;cursor:pointer;transition:background-color .15s,color .15s}
.gprog button .ic{transform:rotate(90deg)}#gprog-prev .ic{transform:rotate(-90deg)}
.gprog button:hover{background:var(--action-h)}.gprog button:disabled{background:var(--tile);color:#94a3b8;cursor:default}
.gprog-track{display:block;height:6px;border-radius:999px;background:#e2e8f0;overflow:hidden}.gprog>.gprog-track{grid-column:1/-1;margin-right:8px}
.gprog-track i{display:block;height:100%;width:20%;border-radius:999px;background:#C2410C;transition:width .3s var(--ease)}
.gparts{display:grid;gap:44px}
.gnote-mini{margin:0;font-size:1rem;color:var(--body);max-width:760px}
html:not(.js) .glight,html:not(.js) .gprint-btn,html:not(.js) .gprog{display:none!important}
.gdot-ex{display:inline-grid;place-items:center;vertical-align:text-bottom;width:22px;height:22px;border-radius:999px;background:#C2410C;color:#fff;font-size:.8125rem;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;margin-inline:2px}
.guide{display:grid;gap:22px;min-width:0;max-width:820px}
.ghead{display:flex;align-items:center;justify-content:space-between;gap:28px;max-width:760px}
.ghead-t{display:grid;gap:12px;justify-items:start;min-width:0}
.ghead-art{display:grid;place-items:center;width:152px;height:152px;border-radius:32px;background:var(--gt);flex-shrink:0}.ghead-art .bd{width:116px;height:116px}
@media(max-width:759px){.ghead{align-items:flex-start;gap:12px}.ghead-art{display:none}}
.guide h1{margin:0;max-width:26ch;text-wrap:balance;font-size:clamp(1.5rem,1.2rem + 1.3vw,2.15rem);line-height:1.2}
.gupd{margin:0;font-size:.875rem;color:var(--body)}
.gintro{margin:0;color:var(--body);font-size:1.0625rem;max-width:66ch;line-height:1.55}
.gneed{margin:0;padding:14px 18px 10px;border:0;border-radius:20px;background:var(--tile);max-width:760px;min-width:0;display:grid;gap:0}
.gneed legend{float:left;width:100%;padding:0;margin-bottom:4px;font-weight:700;font-size:1.0625rem;color:var(--ink)}
.gneed label{margin:0;font-weight:500;display:flex;align-items:center;gap:12px;min-height:44px;color:var(--ink);cursor:pointer}.gneed input{width:22px;height:22px;margin:0;accent-color:#15803d;flex-shrink:0}
.gneed input:checked+span{color:var(--slate);text-decoration:line-through}
.gneed-ok{display:none;align-items:center;gap:8px;margin:4px 0 6px;color:#15703a;font-weight:700}.gneed:not(:has(input:not(:checked))) .gneed-ok{display:flex}
.gtips ul{margin:0;padding-left:1.2em;display:grid;gap:6px;color:var(--body)}
.gpart h2,.gtips h2{font-weight:700;line-height:1.3;letter-spacing:-.01em;max-width:none}
.gpart{display:grid;gap:16px;scroll-margin-top:calc(var(--hdr-h) + 100px)}
.gpart h2{margin:0;font-size:1.3125rem;color:var(--navy)}
.gpair{display:grid;gap:18px;align-items:start}
@media(min-width:760px){.gpair.side{grid-template-columns:minmax(280px,1fr) minmax(0,auto);gap:28px}}
.gsteps{max-width:66ch;list-style:none;margin:0;padding:0;display:grid;gap:4px}
.gsteps li{counter-increment:gstep;display:grid;grid-template-columns:36px minmax(0,1fr);gap:14px;align-items:start;font-size:1.0625rem;color:var(--ink);line-height:1.55;scroll-margin-top:calc(var(--hdr-h) + 80px)}
.gsteps li::before{content:counter(gstep);width:36px;height:36px;border-radius:999px;background:#C2410C;color:#fff;font-weight:700;font-size:1.0625rem;line-height:36px;text-align:center;font-variant-numeric:tabular-nums}
.gsteps strong{font-weight:700;padding:0 .12em;margin:0 -.12em;background:linear-gradient(transparent 56%,#FFE98A 56%,#FFE98A 94%,transparent 94%);-webkit-box-decoration-break:clone;box-decoration-break:clone}
.gsteps li{padding:8px 12px 8px 8px;margin-left:-8px;border-radius:18px;transition:background-color .25s var(--ease)}.gsteps li>span{padding-top:4px}.gsteps li::before{transition:transform .25s var(--ease)}
.gsteps li.on{background:#FFF4EA}.gsteps li.on::before{transform:scale(1.1)}
.gshot{margin:0;display:grid;gap:8px;justify-items:start}
.gshot a{position:relative;display:block;border-radius:12px;line-height:0;max-width:100%}
.gshot picture{display:block}
.gshot a:focus-visible{outline:3px solid var(--action);outline-offset:3px}
.gshot img{display:block;box-sizing:border-box;max-width:100%;height:auto;border:1px solid rgba(15,23,42,.07);border-radius:12px}
.gshot.narrow img{max-width:min(100%,360px)}
.gzoom{position:absolute;right:18px;bottom:18px;padding:6px 12px;border-radius:999px;background:rgba(15,23,42,.82);color:#fff;font-family:inherit;font-weight:650;font-size:.8125rem;line-height:1.2;opacity:0;pointer-events:none;transition:opacity .15s}
.gshot a:hover .gzoom,.gshot a:focus-visible .gzoom{opacity:1}
@media(max-width:700px){.gshot{justify-items:stretch}.gshot img,.gshot.narrow img{width:100%;max-width:100%;max-height:none}.gzoom{right:12px;bottom:12px}}
.gshot figcaption{font-size:.875rem;color:var(--body);max-width:60ch;line-height:1.45}
.gtips{padding:16px 20px;border-radius:16px;background:#FFF7ED;max-width:760px;width:100%}
.gtips h2{margin:0 0 8px;font-size:1.0625rem;color:var(--ink)}
.gsrc{margin:0;font-size:1rem;color:var(--body);max-width:760px}.gsrc a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.gdone{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px 18px;padding:18px 20px;border-radius:24px;background:var(--tint);max-width:760px;transition:background-color .3s var(--ease)}
.gdone .bd{width:72px;height:72px}.gdone p{margin:0;color:var(--body)}.gdone strong{display:block;font-size:1.1875rem;color:var(--ink)}.gdone .cta{grid-column:1/-1}
@media(min-width:640px){.gdone{grid-template-columns:auto minmax(0,1fr) auto}.gdone .cta{grid-column:auto}}
.gdone.yes{background:#d9f5e3}.gdone.yes .cta{background:#fff;color:var(--ink);box-shadow:none}
@media(prefers-reduced-motion:no-preference){.gdone.yes .bd{animation:gpopin .6s var(--ease)}.js .glist li{animation:gin .3s var(--ease) backwards}.js .glist li:nth-child(n+3){animation-delay:.05s}.js .glist li:nth-child(n+5){animation-delay:.1s}}
@keyframes gpopin{0%{transform:scale(.7) rotate(-12deg)}55%{transform:scale(1.18) rotate(6deg)}}@keyframes gin{from{opacity:0;transform:translateY(8px)}}
.gfoot{display:grid;gap:14px;max-width:760px}
.gnext{display:flex;align-items:center;gap:16px;padding:12px 22px 12px 14px;border-radius:24px;background:var(--gt);color:var(--ink);text-decoration:none}.gnext .bd{width:64px;height:64px}.gnext>span:nth-child(2){flex:1;min-width:0}.gnext small{display:block;font-size:.9375rem;color:var(--body)}.gnext strong{font-size:1.1875rem}.gnext>.ic{color:var(--gi);transition:transform .2s var(--ease)}
.gnext:hover>.ic{transform:translateX(5px)}
.gnav-lk{display:inline-flex;align-items:center;min-height:44px;color:var(--action);font-size:1rem;font-weight:650;text-decoration:none}
.gnav-lk:hover{text-decoration:underline}
.gfoot-act{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.gfoot-act .cta{min-height:44px;padding:0 16px;margin-left:auto}
.gwa{background:#15803d;color:#fff}
.gwa:hover{background:#166534;color:#fff}
@media print{
  body{background:#fff!important;color:#000!important}
  .hdr,.crumbs,.closing,footer.ftr,.mnav,.mnav-dim,.gside,.gtop-bar,.gprog,.gfoot,.gdone,.gsee,.ghead-art,.gzoom,.gnote-mini,.glight,.skip{display:none!important}
  .gpage,.wrap,.glayout,.guide{display:block!important;padding:0!important;margin:0!important;max-width:100%!important}
  .gpart,.gshot,.gsteps li,.gtips,.gneed{break-inside:avoid;page-break-inside:avoid}
  .gshot img{max-height:82vh!important;width:auto!important;max-width:100%!important;border:1px solid #cbd5e1!important}
  .gsteps li.on{background:none}.gneed-ok{display:none!important}
  .gmeta li,.gneed,.gtips{background:#fff!important;color:#000!important;box-shadow:none!important;border:1px solid #cbd5e1!important}
}
.glight{padding:0;border:0;border-radius:20px;background:#fff;color:var(--ink);width:min(96vw,1080px);max-height:92dvh;box-shadow:0 28px 64px -16px rgba(15,23,42,.38);overflow:hidden}
.glight::backdrop{background:rgba(15,23,42,.72);backdrop-filter:blur(3px)}
.glight[open]{display:grid;grid-template-rows:auto minmax(0,1fr)}
.glight-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 16px;background:var(--tile);border-bottom:var(--hairline)}
.glight-cap{margin:0;font-size:.9375rem;font-weight:600;color:var(--ink);flex:1;min-width:180px}
.glight-act{display:flex;align-items:center;gap:8px;flex-shrink:0}
.glight-stage{overflow:auto;padding:16px;display:grid;place-items:start center;background:#fff}
.glight-stage img{display:block;max-width:100%;height:auto;border-radius:10px}
@media(max-width:640px){.glight{width:calc(100vw - 16px);max-height:92dvh;border-radius:16px}.glight-bar{padding:10px 12px}.glight-stage{padding:10px}}`
const FITUR_CSS = `#layar-title{text-align:center;margin-inline:auto}
.fsim{display:grid;gap:20px;max-width:860px;margin:0 auto}
.fsim fieldset{display:flex;flex-wrap:wrap;justify-content:center;gap:4px;width:fit-content;max-width:100%;margin:0 auto;padding:4px;border:0;border-radius:26px;background:var(--tint)}
.fsim label{position:relative;display:flex;align-items:center;justify-content:center;min-height:44px;margin:0;padding:0 clamp(10px,2.8vw,20px);border-radius:999px;color:var(--body);font-size:clamp(.8125rem,2.8vw,.9375rem);font-weight:650;white-space:nowrap;cursor:pointer;transition:background-color .18s var(--ease),color .18s var(--ease)}
.fsim label:hover{color:var(--ink)}
.fsim input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}
.fsim label:has(:checked){background:var(--action);color:#fff}
.fsim label:has(:focus-visible){outline:3px solid var(--action);outline-offset:2px}
.fsim-stage{display:grid;border-radius:24px;background:var(--tile);padding:20px 14px;overflow:hidden}
.fsim-pane{grid-area:1/1;display:grid;gap:16px;align-items:center;visibility:hidden;opacity:0;transform:translateY(4px);pointer-events:none}
.fsim:has([value=ongkir]:checked) [data-tahap=ongkir],.fsim:has([value=bayar]:checked) [data-tahap=bayar],.fsim:has([value=resi]:checked) [data-tahap=resi],.fsim:has([value=kas]:checked) [data-tahap=kas]{visibility:visible;opacity:1;transform:none;pointer-events:auto;transition:opacity .18s var(--ease),transform .18s var(--ease)}
.fsim-copy{display:grid;gap:6px;min-width:0}
.fsim-copy h3{margin:0;font-size:clamp(1.25rem,1.05rem + .8vw,1.625rem);font-weight:750;line-height:1.18;letter-spacing:-.02em;color:var(--navy)}
.fsim-copy p{margin:0;color:var(--body);font-size:1rem;line-height:1.5;max-width:30ch}
.fsim-dots{display:flex;gap:6px;margin-bottom:4px}
.fsim-dots i{display:block;width:8px;height:8px;border-radius:999px;background:#cbd5e1}
.fsim-dots i.on{width:22px;background:var(--action)}
.fsim-pic{display:grid;place-items:center;width:100%;max-width:440px;margin:0 auto;aspect-ratio:340/264;border-radius:16px;background:#fff;box-shadow:var(--shadow-float)}
.fsim-pic-lbl{background:none;box-shadow:none}
.fsim-svg{display:block;width:100%;height:auto;font-family:inherit;font-variant-numeric:tabular-nums}
.fsim-lbl{display:block;width:77.65%;height:auto;aspect-ratio:1/1;border-radius:8px;background:#fff;box-shadow:var(--shadow-float);font-family:Helvetica,Arial,sans-serif}
.fsim-go{margin:0;text-align:center}
@media(min-width:768px){.fsim-stage{padding:32px 36px}.fsim-pane{grid-template-columns:minmax(0,1fr) minmax(0,380px);gap:32px}.fsim-pic{margin:0 0 0 auto}.fsim-copy p{font-size:1.0625rem}}
@media(min-width:960px){.fsim-stage{padding:36px 44px}.fsim-pane{grid-template-columns:minmax(0,1fr) minmax(0,440px);gap:44px}}
@media(prefers-reduced-motion:reduce){.fsim label,.fsim-pane{transition:none!important;transform:none!important}}`
export const PAGE_CSS: Record<string, string> = { "/fitur": FITUR_CSS, "/cek-ongkir": ONGKIR_CSS, "/status": STATUS_CSS, "/pembaruan": STATUS_CSS }
export const pageCss = (path: string) => PAGE_CSS[path] ?? (path === "/panduan" || path.startsWith("/panduan/") ? PANDUAN_CSS : "")

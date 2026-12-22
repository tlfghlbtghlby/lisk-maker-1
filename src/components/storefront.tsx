import React, { useState, useEffect, useRef } from 'react';
import { Search, Phone, Home, ShoppingBag, Camera, Copy, MapPin, Navigation, MessageCircle, Sparkles, Store, Globe, Facebook, Instagram, Send, Youtube, ArrowUpRight, Check, Building2, X } from 'lucide-react';
import { SfConfig, parseBranches, parseSocial, waLink, phoneDigits } from '../utils/storefrontTheme';

/** أنماط موقع الزبائن (المتجر): كل الألوان والخط والحواف من إعدادات صاحب المحل */
export function sfCss(cfg: SfConfig, bgA: number) {
  const { c } = cfg;
  const rgba = (h: string, a: number) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  return `
.sf{--bg:${c.bg};--bar:${c.bar};--card:${rgba(c.card, bgA)};--t:${c.text};--p:${c.price};--btn:${c.btn};--bt:${c.btnText};--ac:${c.accent};--h1:${c.hero1};--h2:${c.hero2};--r:${cfg.radius}px;--f:${cfg.font};
--mut:color-mix(in srgb,var(--t) 58%,transparent);--bd:color-mix(in srgb,var(--t) 12%,transparent);--soft:color-mix(in srgb,var(--t) 6%,${c.card});
background:var(--bg);color:var(--t);font-family:var(--f);min-height:100vh}
.sf *,.sf input,.sf button,.sf select,.sf textarea{font-family:inherit}
.sf [class*="bg-[#0b1424]"],.sf [class*="bg-[#070d18]"],.sf [class*="bg-[#06241b]"]{background-color:var(--card)!important}
.sf [class*="bg-[#060b13]"]{background-color:var(--soft)!important}
.sf [class*="border-slate"],.sf [class*="border-emerald"],.sf [class*="border-indigo"]{border-color:var(--bd)!important}
.sf [class*="text-white"],.sf [class*="text-slate-100"],.sf [class*="text-slate-200"],.sf [class*="text-slate-300"],.sf [class*="text-indigo-"]{color:var(--t)!important}
.sf [class*="text-slate-400"],.sf [class*="text-slate-500"],.sf [class*="text-slate-600"]{color:var(--mut)!important}
.sf [class*="text-emerald-"],.sf [class*="text-amber-"]{color:var(--p)!important}
.sf [class*="text-fuchsia"]{color:#a21caf!important}.sf [class*="text-rose-300"],.sf [class*="text-rose-400"]{color:#e11d48!important}
.sf [class*="bg-slate-800"],.sf [class*="bg-slate-700"],.sf [class*="bg-slate-900"],.sf [class*="bg-indigo-950"]{background-color:var(--soft)!important}
.sf [class*="bg-emerald-"],.sf [class*="bg-indigo-6"]{background-color:var(--btn)!important;color:var(--bt)!important}
.sf [class*="bg-emerald-"] *{color:inherit!important}
.sf input::placeholder,.sf textarea::placeholder{color:var(--mut)!important}
.sf input,.sf textarea,.sf select{outline:none}
.sf input:focus,.sf textarea:focus{border-color:var(--btn)!important}
@keyframes sfUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes sfFade{from{opacity:0}to{opacity:1}}
@keyframes sfSheet{from{transform:translateY(100%)}to{transform:none}}
@keyframes sfShim{0%{background-position:200% 0}100%{background-position:-200% 0}}
@keyframes sfPop{0%{transform:scale(.4)}70%{transform:scale(1.25)}100%{transform:scale(1)}}
.sf-page{animation:sfUp .45s cubic-bezier(.2,.8,.2,1) both}
.sf-in{animation:sfUp .5s cubic-bezier(.2,.8,.2,1) both}
.sf-bar{position:sticky;top:0;z-index:30;background:color-mix(in srgb,var(--bar) 92%,transparent);backdrop-filter:blur(14px);border-bottom:1px solid var(--bd)}
.sf-bar>div{max-width:1100px;margin:0 auto;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px}
.sf-brand{display:flex;align-items:center;gap:10px;min-width:0}
.sf-logo{width:40px;height:40px;border-radius:14px;background:linear-gradient(135deg,var(--h1),var(--h2));display:flex;align-items:center;justify-content:center;color:#fff;overflow:hidden;flex:none;box-shadow:0 6px 16px -6px var(--h1)}
.sf-logo img{width:100%;height:100%;object-fit:cover}
.sf-bn{font-weight:800;font-size:15px;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-bt{font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-acts{display:flex;align-items:center;gap:6px;flex:none}
.sf-ib{position:relative;width:40px;height:40px;border-radius:999px;border:1px solid var(--bd);background:var(--card);color:var(--p);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .18s,box-shadow .18s,background .18s}
.sf-ib:hover{box-shadow:0 6px 16px -8px var(--p)}.sf-ib:active{transform:scale(.9)}
.sf-ib.pr{background:var(--btn);color:var(--bt);border-color:transparent;box-shadow:0 8px 18px -8px var(--btn)}
.sf-ib.on{background:#e11d48;color:#fff;border-color:transparent}
.sf-ib b{position:absolute;top:-4px;left:-4px;min-width:19px;height:19px;border-radius:99px;background:var(--ac);color:#111;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px;animation:sfPop .35s}
.sf-pill{display:flex;padding:3px;border-radius:999px;border:1px solid var(--bd);background:var(--soft);gap:2px}
.sf-pill button{width:34px;height:34px;border-radius:999px;display:flex;align-items:center;justify-content:center;color:var(--mut);transition:all .22s;cursor:pointer}
.sf-pill button.a{background:var(--card);color:var(--p);box-shadow:0 2px 8px rgba(0,0,0,.12)}
.sf-wrap{max-width:1100px;margin:0 auto;padding:14px}
.sf-hero{position:relative;overflow:hidden;border-radius:calc(var(--r)*1.5);padding:30px 18px 22px;text-align:center;color:#fff;background:linear-gradient(145deg,var(--h1),var(--h2));box-shadow:0 22px 40px -22px var(--h1)}
.sf-hero:before{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.18) 1.2px,transparent 1.4px);background-size:26px 26px;opacity:.55;pointer-events:none}
.sf-hero>*{position:relative}
.sf-hb{display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border-radius:99px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);font-size:13px;margin-bottom:16px}
.sf-hb svg{color:var(--ac)}
.sf-hero h1{font-size:clamp(28px,8vw,46px);font-weight:800;line-height:1.35;color:#fff!important;margin:0}
.sf-hero h1 em{display:block;font-style:normal;color:var(--ac)}
.sf-hero p{margin:14px auto 0;max-width:560px;color:rgba(255,255,255,.88)!important;font-size:15px;line-height:1.9}
.sf-search{display:flex;align-items:center;gap:8px;background:#fff;border-radius:99px;padding:6px 6px 6px 18px;margin:20px auto 0;max-width:620px;box-shadow:0 14px 28px -16px rgba(0,0,0,.5);flex-direction:row-reverse}
.sf-search input{flex:1;min-width:0;border:0!important;background:transparent!important;color:#0f172a!important;font-size:14px;padding:10px 6px;text-align:right}
.sf-search input::placeholder{color:#94a3b8!important}
.sf-search.alt{background:var(--card);border:1px solid var(--bd);padding:4px 14px;margin:0 auto 6px;box-shadow:none}.sf-search.alt>div{flex:1}.sf-search.alt input{background:transparent!important;color:var(--t)!important;border:0!important}
.sf-search svg{color:#94a3b8;flex:none}
.sf-search button{background:var(--btn);color:var(--bt);border-radius:99px;padding:11px 22px;font-weight:700;font-size:14px;flex:none;cursor:pointer;transition:transform .15s}
.sf-search button:active{transform:scale(.93)}
.sf-pop{display:flex;flex-wrap:nowrap;gap:8px;justify-content:flex-start;align-items:center;margin-top:14px;font-size:13px;color:rgba(255,255,255,.8);overflow-x:auto;scrollbar-width:none;padding-bottom:2px}.sf-pop::-webkit-scrollbar{display:none}.sf-pop>*{flex:none;white-space:nowrap}.sf-pop button.a{background:#fff;color:var(--h1);border-color:#fff}
.sf-pop button{padding:7px 16px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:background .2s,transform .15s}
.sf-pop button:hover{background:rgba(255,255,255,.22)}.sf-pop button:active{transform:scale(.94)}
.sf-stats{display:grid;gap:10px;margin-top:22px;grid-template-columns:repeat(var(--n,3),1fr)}
.sf-stats div{border-radius:calc(var(--r)*.9);background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:4px}
.sf-stats b{font-size:26px;font-weight:800;line-height:1}.sf-stats span{font-size:12px;color:rgba(255,255,255,.8)}
.sf-sh{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:26px 0 12px}
.sf-sh>div{display:flex;align-items:center;gap:12px}
.sf-sq{width:48px;height:48px;border-radius:16px;background:linear-gradient(135deg,var(--h1),var(--h2));color:#fff;display:flex;align-items:center;justify-content:center;flex:none;box-shadow:0 10px 20px -10px var(--h1)}
.sf-sh h2{font-size:22px;font-weight:800;margin:0;line-height:1.2;color:var(--t)!important}.sf-sh small{color:var(--mut);font-size:13px}
.sf-sh button{color:var(--p);font-weight:700;font-size:14px;cursor:pointer;display:flex;gap:6px;align-items:center}
.sf-car{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 2px 14px;margin:0 -2px;scrollbar-width:none}
.sf-car::-webkit-scrollbar{display:none}.sf-car>*{flex:0 0 min(250px,68%);scroll-snap-align:start}
.sf-chips{display:flex;gap:10px;overflow-x:auto;padding:6px 2px 10px;scrollbar-width:none;position:sticky;top:67px;z-index:20;background:linear-gradient(var(--bg) 80%,transparent)}
.sf-chips::-webkit-scrollbar{display:none}
.sf-chip{flex:none;display:flex;align-items:center;gap:8px;padding:10px 18px;border-radius:99px;border:1px solid var(--bd);background:var(--card);color:var(--t);font-weight:700;font-size:15px;cursor:pointer;transition:all .2s}
.sf-chip i{font-style:normal;min-width:30px;height:30px;border-radius:99px;background:var(--soft);display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--mut);padding:0 6px}
.sf-chip.a{background:var(--btn);color:var(--bt);border-color:transparent;box-shadow:0 10px 20px -10px var(--btn)}
.sf-chip.a i{background:rgba(255,255,255,.2);color:inherit}.sf-chip:active{transform:scale(.95)}
.sf-sort{display:flex;align-items:center;gap:6px;border:1px solid var(--bd);background:var(--card);border-radius:99px;padding:4px 14px}
.sf-sort select{background:transparent;border:0;color:var(--t);font-size:14px;padding:8px 2px;cursor:pointer}
.sf-grid{display:grid;gap:14px}
.sf-card{background:var(--card);border:1px solid var(--bd);border-radius:calc(var(--r)*1.2);padding:10px;display:flex;flex-direction:column;box-shadow:0 10px 24px -18px rgba(15,23,42,.45);transition:transform .22s,box-shadow .22s;animation:sfUp .5s cubic-bezier(.2,.8,.2,1) both}
.sf-card:hover{transform:translateY(-3px);box-shadow:0 18px 30px -18px rgba(15,23,42,.55)}
.sf-img{position:relative;aspect-ratio:1/.95;border-radius:var(--r);background:var(--soft);overflow:hidden;display:flex;align-items:center;justify-content:center;cursor:pointer}
.sf-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#fff;transition:transform .35s}.sf-card:hover .sf-img img{transform:scale(1.05)}
.sf-dl{position:absolute;bottom:8px;left:8px;width:36px;height:36px;border-radius:99px;background:rgba(255,255,255,.95);color:var(--p);border:1px solid var(--bd);display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 10px rgba(0,0,0,.15);transition:transform .15s}.sf-dl:active{transform:scale(.88)}
.sf-av{position:absolute;bottom:8px;right:8px;display:flex;align-items:center;gap:8px;padding:5px 12px;border-radius:99px;background:rgba(255,255,255,.94);color:#14532d;font-weight:700;font-size:13px;box-shadow:0 4px 10px rgba(0,0,0,.12)}
.sf-av i{width:10px;height:10px;border-radius:99px;display:block}
.sf-bd{padding:12px 6px 4px;text-align:right;flex:1;display:flex;flex-direction:column;gap:6px;cursor:pointer}
.sf-cat{font-size:13px;font-weight:700;color:var(--p)}
.sf-nm{font-size:16px;font-weight:800;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.9em;color:var(--t)}
.sf-pb{margin-top:auto;border:1px solid var(--bd);border-radius:var(--r);padding:8px 10px;text-align:center;background:var(--soft)}
.sf-pb small{display:block;font-size:12px;color:var(--mut)}.sf-pb b{font-size:20px;font-weight:800;color:var(--p)}
.sf-add{margin:10px 0 0;width:100%;display:flex;align-items:center;justify-content:center;gap:8px;padding:13px;border-radius:calc(var(--r)*.85);background:var(--btn);color:var(--bt);font-weight:800;font-size:15px;cursor:pointer;box-shadow:0 12px 22px -12px var(--btn);transition:transform .15s,filter .2s}
.sf-add:hover{filter:brightness(1.08)}.sf-add:active{transform:scale(.95)}
.sf-sk{border-radius:calc(var(--r)*1.2);border:1px solid var(--bd);background:var(--card);padding:10px;display:flex;flex-direction:column;gap:10px}
.sf-sk i{display:block;border-radius:12px;background:linear-gradient(90deg,var(--soft) 25%,color-mix(in srgb,var(--t) 12%,var(--card)) 50%,var(--soft) 75%);background-size:300% 100%;animation:sfShim 1.4s linear infinite}
.sf-more{display:block;width:100%;margin-top:14px;padding:13px;border-radius:99px;background:var(--card);border:1px solid var(--bd);font-weight:700;color:var(--p);cursor:pointer}
.sf-bk{position:fixed;inset:0;z-index:50;background:rgba(15,23,42,.45);backdrop-filter:blur(6px);display:flex;align-items:flex-end;justify-content:center;animation:sfFade .25s both}
.sf-sheet{background:var(--bg);width:100%;max-width:520px;max-height:92vh;display:flex;flex-direction:column;border-radius:28px 28px 0 0;animation:sfSheet .38s cubic-bezier(.2,.9,.2,1) both;box-shadow:0 -20px 50px -20px rgba(0,0,0,.4)}
@media(min-width:640px){.sf-bk{align-items:center}.sf-sheet{border-radius:28px}}
.sf-sheet .sf-hd{display:flex;align-items:center;justify-content:space-between;padding:6px 20px 14px;border-bottom:1px solid var(--bd);position:relative}
.sf-sheet .sf-hd:before{content:"";position:absolute;top:-2px;left:50%;width:54px;height:5px;margin-left:-27px;border-radius:9px;background:var(--bd)}
.sf-sheet .sf-hd{padding-top:22px}.sf-sheet .sf-hd h3{font-size:24px;font-weight:800;margin:0;color:var(--t)!important}
.sf-empty{display:flex;flex-direction:column;align-items:center;text-align:center;padding:48px 24px 40px;gap:8px}
.sf-empty .ic{width:150px;height:150px;border-radius:99px;background:color-mix(in srgb,var(--btn) 8%,transparent);display:flex;align-items:center;justify-content:center;margin-bottom:14px}
.sf-empty .ic div{width:100px;height:100px;border-radius:99px;background:color-mix(in srgb,var(--btn) 12%,transparent);display:flex;align-items:center;justify-content:center}
.sf-empty .ic div div{width:76px;height:76px;border-radius:24px;background:var(--card);color:var(--p);box-shadow:0 10px 24px -10px var(--btn)}
.sf-empty h4{font-size:24px;font-weight:800;margin:0;color:var(--t)!important}.sf-empty p{color:var(--mut);margin:0 0 12px;font-size:16px}
.sf-empty button{background:var(--btn);color:var(--bt);padding:15px 38px;border-radius:99px;font-weight:800;font-size:17px;box-shadow:0 14px 26px -12px var(--btn);cursor:pointer;transition:transform .15s}.sf-empty button:active{transform:scale(.94)}
.sf-sec{margin-top:26px}.sf-sec h3{font-size:26px;font-weight:800;margin:0 0 4px;color:var(--t)!important}.sf-sec>p{color:var(--mut);margin:0 0 14px;font-size:15px}
.sf-box{background:var(--card);border:1px solid var(--bd);border-radius:calc(var(--r)*1.2);padding:16px;margin-bottom:12px;box-shadow:0 10px 24px -20px rgba(15,23,42,.5)}
.sf-box h4{margin:0;font-size:20px;font-weight:800;color:var(--t)!important}.sf-box .ad{color:var(--mut);font-size:14px;margin-top:2px}
.sf-box .tx{white-space:pre-line;line-height:1.9;color:var(--t);font-size:15px}
.sf-bh{display:flex;align-items:center;gap:12px;padding-bottom:14px;margin-bottom:12px;border-bottom:1px dashed var(--bd)}
.sf-tag{font-size:12px;font-weight:700;padding:3px 12px;border-radius:99px;background:color-mix(in srgb,var(--ac) 25%,transparent);color:#7a4a00;margin-right:8px}
.sf-ph{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid var(--bd);border-radius:calc(var(--r)*.9);padding:8px 12px;background:var(--soft);margin-bottom:8px}
.sf-ph>span{font-weight:800;letter-spacing:.04em;font-size:16px;direction:ltr;min-width:0;display:flex;align-items:center;gap:8px;color:var(--t)}
.sf-ph>div{display:flex;gap:6px;flex:none}
.sf-cb{width:38px;height:38px;flex:none;border-radius:99px;display:flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--bd);color:var(--p);cursor:pointer;transition:transform .15s}.sf-cb:active{transform:scale(.88)}
.sf-cb.w{background:#25d366;color:#fff;border-color:transparent}.sf-cb.c{background:var(--btn);color:var(--bt);border-color:transparent}
.sf-ln{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:13px;border-radius:99px;border:1px solid var(--bd);font-weight:700;color:var(--t);background:var(--card);cursor:pointer}
.sf-so{display:flex;align-items:center;gap:14px;margin-bottom:10px;text-decoration:none;color:var(--t)}
.sf-so .si{width:54px;height:54px;border-radius:99px;display:flex;align-items:center;justify-content:center;color:#fff;flex:none}
.sf-so b{display:block;font-size:19px}.sf-so small{color:var(--mut)}.sf-so .ar{margin-right:auto;width:40px;height:40px;border-radius:99px;background:var(--soft);display:flex;align-items:center;justify-content:center;color:var(--mut)}
.sf-cbtn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:16px;border-radius:99px;font-weight:800;font-size:17px;text-decoration:none;margin-top:12px;cursor:pointer;transition:transform .15s}.sf-cbtn:active{transform:scale(.96)}
.sf-cbtn.l{background:#fff;color:var(--h1)}.sf-cbtn.g{background:#25d366;color:#fff}
.sf-foot{margin-top:34px;padding:22px 14px 30px;text-align:center;color:var(--mut);font-size:13px;border-top:1px solid var(--bd)}
.sf-note{text-align:center;color:var(--mut);padding:30px 10px;font-size:14px}
.sf:not(.sf-anim) *,.sf:not(.sf-anim) *:before{animation:none!important;transition:none!important}
@media(prefers-reduced-motion:reduce){.sf *{animation:none!important;transition:none!important}}
`;
}

export const SfSkeleton: React.FC<{ n?: number; cols: number }> = ({ n = 6, cols }) => (
  <div className="sf-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
    {Array.from({ length: n }).map((_, i) => (
      <div key={i} className="sf-sk"><i style={{ aspectRatio: '1/.95' }} /><i style={{ height: 14, width: '40%' }} /><i style={{ height: 18 }} /><i style={{ height: 54 }} /><i style={{ height: 46 }} /></div>
    ))}
  </div>
);

export const SfBar: React.FC<{
  cfg: SfConfig; storeName: string; cartCount: number; camActive: boolean; view: 'home' | 'contact'; pageMode: boolean;
  onCart: () => void; onCam: () => void; onSearch: () => void; onView: (v: 'home' | 'contact') => void; onBack: () => void;
}> = ({ cfg, storeName, cartCount, camActive, view, pageMode, onCart, onCam, onSearch, onView, onBack }) => {
  const { on } = cfg;
  const cartBtn = on('showCartBtn') && (
    <button type="button" aria-label="السلة" className="sf-ib pr" onClick={onCart}><ShoppingBag size={21} />{cartCount > 0 && <b key={cartCount}>{cartCount}</b>}</button>
  );
  return (
    <div className="sf-bar" data-testid="site-bar">
      <div>
        <div className="sf-brand">
          {on('showLogo') && <div className="sf-logo">{cfg.logo ? <img src={cfg.logo} alt="" /> : <Store size={22} />}</div>}
          <div style={{ minWidth: 0 }}><div className="sf-bn">{storeName}</div>{cfg.t.tagline && <div className="sf-bt">{cfg.t.tagline}</div>}</div>
        </div>
        <div className="sf-acts">
          {pageMode ? (<>
            <button type="button" data-testid="product-back" className="sf-ib" style={{ width: 'auto', padding: '0 18px', fontWeight: 800 }} onClick={onBack}>→ رجوع</button>{cartBtn}
          </>) : (<>
            {on('showCam') && <button type="button" aria-label="الكاميرا" data-testid="site-cam-btn" className={`sf-ib ${camActive ? 'on' : ''}`} onClick={onCam}><Camera size={20} /></button>}
            {cartBtn}
            {on('showSearchBtn') && <button type="button" aria-label="بحث" className="sf-ib" onClick={onSearch}><Search size={20} /></button>}
            {on('showSwitch') && (
              <div className="sf-pill">
                <button type="button" aria-label="الرئيسية" className={view === 'home' ? 'a' : ''} onClick={() => onView('home')}><Home size={19} /></button>
                <button type="button" aria-label="تواصل معنا" className={view === 'contact' ? 'a' : ''} onClick={() => onView('contact')}><Phone size={19} /></button>
              </div>)}
          </>)}
        </div>
      </div>
    </div>
  );
};

export const SfHero: React.FC<{
  cfg: SfConfig; storeName: string; term: string; onTerm: (v: string) => void; onGo: () => void;
  popular: { c: string; n: number }[]; activeCat: string; onPick: (c: string) => void; stats: { v: number; l: string }[]; inputRef: React.RefObject<HTMLInputElement | null>;
}> = ({ cfg, storeName, term, onTerm, onGo, popular, activeCat, onPick, stats, inputRef }) => {
  const { t, on } = cfg;
  return (
    <section className="sf-hero sf-in" data-testid="sf-hero">
      {t.heroBadge && <div className="sf-hb"><Sparkles size={15} />{t.heroBadge}</div>}
      <h1>{t.heroTitle || storeName}{t.heroTitle2 && <em>{t.heroTitle2}</em>}</h1>
      {t.heroSub && <p>{t.heroSub}</p>}
      {on('showSearch') && (
        <form className="sf-search" onSubmit={(e) => { e.preventDefault(); onGo(); }}>
          <Search size={19} />
          <input ref={inputRef} type="text" value={term} onChange={(e) => onTerm(e.target.value)} placeholder={t.searchPh} />
          <button type="submit">{t.searchBtn}</button>
        </form>)}
      {on('showPopular') && popular.length > 0 && <div className="sf-pop"><span>{t.popularLbl}</span><button type="button" className={!activeCat ? 'a' : ''} onClick={() => onPick('')}>{t.allLbl}</button>{popular.map(p => <button key={p.c} type="button" className={activeCat === p.c ? 'a' : ''} onClick={() => onPick(activeCat === p.c ? '' : p.c)}>{p.c}</button>)}</div>}
      {on('showStats') && stats.length > 0 && <div className="sf-stats" style={{ ['--n' as any]: stats.length }}>{stats.map(s => <div key={s.l}><b>{s.v.toLocaleString('en-US')}</b><span>{s.l}</span></div>)}</div>}
    </section>
  );
};

const CopyBtn: React.FC<{ text: string }> = ({ text }) => {
  const [ok, setOk] = useState(false);
  return <button type="button" aria-label="نسخ" className="sf-cb" onClick={() => { try { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1300); } catch {} }}>{ok ? <Check size={18} /> : <Copy size={18} />}</button>;
};

const SOCIAL: Record<string, { icon: React.ReactNode; bg: string; name: string }> = {
  facebook: { icon: <Facebook size={24} />, bg: '#1877f2', name: 'فيسبوك' },
  instagram: { icon: <Instagram size={24} />, bg: 'linear-gradient(45deg,#f9a825,#e1306c,#833ab4)', name: 'إنستقرام' },
  telegram: { icon: <Send size={22} />, bg: '#229ed9', name: 'تيليجرام' },
  youtube: { icon: <Youtube size={24} />, bg: '#e11d48', name: 'يوتيوب' },
  whatsapp: { icon: <MessageCircle size={24} />, bg: '#25d366', name: 'واتساب' },
  tiktok: { icon: <Globe size={22} />, bg: '#111827', name: 'تيك توك' },
  website: { icon: <Globe size={22} />, bg: '#475569', name: 'الموقع' },
};

export const SfContact: React.FC<{
  cfg: SfConfig; storeName: string; about: string; services: string; location: string; contactHref: string;
}> = ({ cfg, storeName, about, services, location, contactHref }) => {
  const { t } = cfg;
  const branches = parseBranches(cfg.branches);
  const socials = parseSocial(cfg.social);
  const firstPhone = branches.flatMap(b => b.phones)[0] || '';
  const callHref = firstPhone ? `tel:${phoneDigits(firstPhone)}` : contactHref;
  const wa = firstPhone ? waLink(firstPhone) : '';
  const locUrl = /^https?:\/\/[^\s"'<>]+$/i.test(location.trim()) ? location.trim() : '';
  return (
    <div className="sf-page" data-testid="sf-contact">
      <section className="sf-hero">
        <h1>{t.contactTitle}</h1>
        {t.contactSub && <p>{t.contactSub}</p>}
        {callHref && <a className="sf-cbtn l" href={callHref} target={callHref.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{t.callLbl} <Phone size={20} /></a>}
        {wa && <a className="sf-cbtn g" href={wa} target="_blank" rel="noopener noreferrer">{t.waLbl} <MessageCircle size={20} /></a>}
      </section>
      {about.trim() && <section className="sf-sec"><h3>{t.aboutTitle}</h3><div className="sf-box"><div className="tx">{about}</div></div></section>}
      {services.trim() && <section className="sf-sec"><h3>{t.servicesTitle}</h3><div className="sf-box"><div className="tx">{services}</div></div></section>}
      {branches.length > 0 && (
        <section className="sf-sec"><h3>{t.branchesTitle}</h3><p>{t.branchesSub}</p>
          {branches.map((b, i) => (
            <div className="sf-box" key={i}>
              <div className="sf-bh"><div className="sf-sq"><Building2 size={24} /></div><div><h4>{b.name}{b.main && <span className="sf-tag">المقر الرئيسي</span>}</h4>{b.address && <div className="ad">{b.address}</div>}</div></div>
              {b.phones.map(p => (
                <div className="sf-ph" key={p}><span><Phone size={16} style={{ color: 'var(--mut)' }} />{p}</span>
                  <div><CopyBtn text={p} />{waLink(p) && <a className="sf-cb w" href={waLink(p)} target="_blank" rel="noopener noreferrer" aria-label="واتساب"><MessageCircle size={18} /></a>}<a className="sf-cb c" href={`tel:${phoneDigits(p)}`} aria-label="اتصال"><Phone size={18} /></a></div></div>
              ))}
              {b.map && <a className="sf-ln" href={b.map} target="_blank" rel="noopener noreferrer"><Navigation size={17} /> الاتجاهات على الخريطة</a>}
            </div>))}
        </section>)}
      {(location.trim() || locUrl) && (
        <section className="sf-sec"><h3>{t.locationTitle}</h3>
          <div className="sf-box">{!locUrl && <div className="tx">{location}</div>}{locUrl && <a className="sf-ln" href={locUrl} target="_blank" rel="noopener noreferrer"><MapPin size={17} /> فتح الموقع على الخريطة</a>}</div>
        </section>)}
      {socials.length > 0 && (
        <section className="sf-sec"><h3>{t.followTitle}</h3>
          {socials.map((s, i) => { const k = SOCIAL[s.kind] || SOCIAL.website; return (
            <a key={i} className="sf-box sf-so" href={s.url} target="_blank" rel="noopener noreferrer"><div className="si" style={{ background: k.bg }}>{k.icon}</div><div><b>{k.name}</b><small>{s.label}</small></div><div className="ar"><ArrowUpRight size={18} /></div></a>); })}
        </section>)}
    </div>
  );
};

export const SfFoot: React.FC<{ cfg: SfConfig; storeName: string }> = ({ cfg, storeName }) => (
  <footer className="sf-foot">{cfg.t.footerText || `© ${new Date().getFullYear()} ${storeName}. جميع الحقوق محفوظة.`}</footer>
);

export const SfEmptyCart: React.FC<{ cfg: SfConfig; onBrowse: () => void }> = ({ cfg, onBrowse }) => (
  <div className="sf-empty">
    <div className="ic"><div><div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 24 }}><ShoppingBag size={34} /></div></div></div>
    <h4>{cfg.t.cartEmpty}</h4><p>{cfg.t.cartEmptySub}</p>
    <button type="button" onClick={onBrowse}>{cfg.t.browseLbl}</button>
  </div>
);

export const SfClose: React.FC<{ onClick: () => void }> = ({ onClick }) => <button type="button" aria-label="إغلاق" onClick={onClick} style={{ color: 'var(--mut)', cursor: 'pointer' }}><X size={24} /></button>;

/** تحميل المزيد: تلقائياً قرب نهاية القائمة، وبزر ظاهر دائماً؛ وعند الانتهاء تظهر رسالة «تم عرض كل المواد» */
export const SfMore: React.FC<{ remaining: number; total: number; onMore: () => void }> = ({ remaining, total, onMore }) => {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el || remaining <= 0 || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) onMore(); }, { rootMargin: '500px 0px' });
    io.observe(el); return () => io.disconnect();
  }, [remaining, total]);
  if (total === 0) return null;
  if (remaining <= 0) return <div className="sf-note">تم عرض كل المواد ({total.toLocaleString('en-US')})</div>;
  return <button ref={ref} type="button" className="sf-more" onClick={onMore}>عرض المزيد ({remaining})</button>;
};

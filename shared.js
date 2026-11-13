/* FU Shooting Log 共通部品(選手アプリ・監督ダッシュボードで共用) */
(() => {
"use strict";

/* ===== 設定:Apps Script の /exec URL をここに貼ると全員に適用 ===== */
const DEFAULT_ENDPOINT = "https://script.google.com/macros/s/AKfycbyx75rhzEkXaRwcd9kYmAN3j9s-Kj4ldhxRZ_DM1GjYkZTtu-v_y_RoSttxKHLSWGaw/exec";

/* ===== スポット定義(FIBA寸法 0.1m単位、リング中心 = (75, 15.75)) =====
   zone の内部IDは旧版との互換のため "MID" のまま。画面表示は "2P"。 */
const SPOTS = [
  {id:"C3L", name:"左コーナー3",     zone:"3P",  x:3,   y:12},
  {id:"W3L", name:"左ウイング3",     zone:"3P",  x:20,  y:71},
  {id:"T3",  name:"トップ3",         zone:"3P",  x:75,  y:96},
  {id:"W3R", name:"右ウイング3",     zone:"3P",  x:130, y:71},
  {id:"C3R", name:"右コーナー3",     zone:"3P",  x:147, y:12},
  {id:"BML", name:"左ベースライン",   zone:"MID", x:32,  y:21},
  {id:"WML", name:"左ウイングミドル", zone:"MID", x:42,  y:52},
  {id:"TM",  name:"トップミドル",     zone:"MID", x:75,  y:70},
  {id:"WMR", name:"右ウイングミドル", zone:"MID", x:108, y:52},
  {id:"BMR", name:"右ベースライン",   zone:"MID", x:118, y:21},
  {id:"FT",  name:"フリースロー",     zone:"FT",  x:75,  y:44, spotOnly:true},
];
// hot: この%以上=好調 / cold: この%以下(coldIncl=false なら未満)=要改善
const ZONES = {
  "3P": {label:"3P", name:"3P",          hot:60, cold:35, coldIncl:true},
  "MID":{label:"2P", name:"2P(ミドル)",  hot:70, cold:50, coldIncl:true},
  "FT": {label:"FT", name:"フリースロー", hot:80, cold:70, coldIncl:false},
};
const MODES = ["Spot","Moving"];
const SESS = ["練習","自主練"];
const RULE_TEXT = {
  hot:  "好調 3P 60%以上 ・ 2P 70%以上 ・ FT 80%以上",
  cold: "要改善 3P 35%以下 ・ 2P 50%以下 ・ FT 70%未満",
};

/* ===== 小物 ===== */
const pad = n => String(n).padStart(2,"0");
const fmt = d => d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const todayStr = () => fmt(new Date());
function addDays(s,n){ const [y,m,d]=s.split("-").map(Number); const t=new Date(y,m-1,d); t.setDate(t.getDate()+n); return fmt(t); }
const WD = ["日","月","火","水","木","金","土"];
function jpDate(s){ const [y,m,d]=s.split("-").map(Number); return `${m}/${d}(${WD[new Date(y,m-1,d).getDay()]})`; }
function shortDate(s){ const [,m,d]=s.split("-").map(Number); return `${m}/${d}`; }
const pct = (m,a) => a ? m/a*100 : null;
const pctStr = (m,a) => a ? (m/a*100).toFixed(1)+"%" : "—";
function state(zone, m, a){
  if(!a) return "none";
  const z = ZONES[zone]; if(!z) return "warm";
  const p = m*100;
  if(p >= z.hot*a) return "hot";
  if(z.coldIncl ? p <= z.cold*a : p < z.cold*a) return "cold";
  return "warm";
}
const esc = s => String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const normName = s => String(s||"").replace(/[\s　]+/g,"");
const spotsFor = mode => SPOTS.filter(s => mode !== "Moving" || !s.spotOnly);
const emptyPer = () => { const p={}; SPOTS.forEach(s=>p[s.id]=[0,0]); return p; };
function total(per, filter){ let m=0,a=0; SPOTS.forEach(s=>{ if(!filter||filter(s)){ m+=per[s.id][0]; a+=per[s.id][1]; } }); return [m,a]; }

/* ===== 通信 ===== */
async function fetchT(url, opt, ms){
  const c = new AbortController(); const t = setTimeout(()=>c.abort(), ms||20000);
  try { return await fetch(url, Object.assign({redirect:"follow", signal:c.signal}, opt||{})); }
  finally { clearTimeout(t); }
}
async function readJson(r){
  const txt = await r.text();
  try { return JSON.parse(txt); }
  catch(e){ throw new Error(/<html|<!DOCTYPE/i.test(txt) ? "送信先の公開設定を確認してください(アクセス:全員)" : "応答を読み取れませんでした"); }
}
async function apiGet(endpoint, params){
  if(!endpoint) throw new Error("送信先URLが未設定です");
  const url = endpoint + (endpoint.includes("?")?"&":"?") + new URLSearchParams(params).toString();
  const r = await fetchT(url, {method:"GET"});
  const j = await readJson(r);
  if(!j.ok) throw new Error(j.error || "エラー");
  return j;
}
async function apiPost(endpoint, body){
  if(!endpoint) throw new Error("送信先URLが未設定です");
  const r = await fetchT(endpoint, {method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"}, body:JSON.stringify(body)});
  const j = await readJson(r);
  if(!j.ok) throw new Error(j.error || "エラー");
  return j;
}
function friendlyError(e){
  if(e && e.name === "AbortError") return "通信がタイムアウトしました。電波の良い場所で再送信してください。";
  if(!navigator.onLine) return "オフラインです。電波の良い場所で再送信してください。";
  if(e instanceof TypeError) return "送信先に接続できませんでした。少し時間をおいて再送信してください。";
  return (e && e.message) || "送信できませんでした";
}

/* ===== UI 小物 ===== */
let tt;
function toast(msg){
  let t = document.querySelector(".toast");
  if(!t){ t=document.createElement("div"); t.className="toast"; t.setAttribute("role","status"); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(()=>t.hidden=true, 2400);
}
async function copy(text, el){
  try { await navigator.clipboard.writeText(text); return true; }
  catch(e){ try{ const r=document.createRange(); r.selectNodeContents(el); const s=getSelection(); s.removeAllRanges(); s.addRange(r); }catch(_){} return false; }
}

/* ===== コート ===== */
function courtLines(){
  return `
  <rect x="0" y="0" width="150" height="112" fill="var(--court)"/>
  <rect x="50.5" y="0" width="49" height="58" fill="var(--court-paint)"/>
  <g fill="none" stroke="var(--court-line)" stroke-width=".6">
    <rect x="0" y="0" width="150" height="112"/>
    <rect x="50.5" y="0" width="49" height="58"/>
    <path d="M57 58 A18 18 0 0 0 93 58"/>
    <path d="M57 58 A18 18 0 0 1 93 58" stroke-dasharray="2 2"/>
    <path d="M9 0 L9 29.9 A67.5 67.5 0 0 0 141 29.9 L141 0"/>
    <path d="M62.5 12 L62.5 15.75 A12.5 12.5 0 0 0 87.5 15.75 L87.5 12"/>
    <line x1="66" y1="12" x2="84" y2="12" stroke-width="1"/>
    <circle cx="75" cy="15.75" r="2.25" stroke="var(--accent)" stroke-width=".8"/>
  </g>`;
}
function chip(s, v, interactive){
  const [m,a] = v || [0,0];
  const st = state(s.zone, m, a);
  const l1 = a ? `${m}/${a}` : "—";
  const l2 = a ? pctStr(m,a) : (interactive ? "タップ" : "");
  const long = l1.length > 6, w = long ? 31 : 28, h = 17;
  const attrs = interactive ? `tabindex="0" role="button" aria-label="${s.name} ${a?`${m}/${a}`:"未入力"}" data-id="${s.id}"` : "";
  return `<g class="chip s-${st}${interactive?"":" ro"}" ${attrs} transform="translate(${s.x} ${s.y})">
    <rect x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="3"/>
    <text class="l1${long?" l1s":""}" y="-0.6">${l1}</text>
    <text class="l2" y="5.6">${l2}</text></g>`;
}
function drawCourt(svg, valuesById, mode, interactive){
  svg.innerHTML = courtLines() + spotsFor(mode).map(s => chip(s, valuesById[s.id], interactive)).join("");
}
function legendHTML(){
  return `<span><i style="background:var(--hot)"></i>好調</span><span><i style="background:var(--warm)"></i>標準</span><span><i style="background:var(--cold)"></i>要改善</span><span class="rule">${RULE_TEXT.hot}</span><span class="rule">${RULE_TEXT.cold}</span>`;
}

/* ===== グラフ ===== */
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs, parent){ const e=document.createElementNS(NS,tag); for(const k in attrs) e.setAttribute(k,attrs[k]); if(parent) parent.appendChild(e); return e; }
function xTicks(n, max){ if(n<=max) return [...Array(n).keys()]; const step=Math.ceil((n-1)/(max-1)); const t=[]; for(let i=0;i<n;i+=step) t.push(i); if(t[t.length-1]!==n-1){ if(n-1-t[t.length-1]<step/2) t.pop(); t.push(n-1);} return t; }
function placeTip(tip, svg, W, xPos){
  const rc = svg.getBoundingClientRect(); const px = xPos*rc.width/W, tw = tip.offsetWidth;
  tip.style.left = Math.max(0, Math.min(rc.width-tw, px + (px > rc.width/2 ? -tw-10 : 10))) + "px";
}
/* 折れ線:dates[], ser=[{key,color,dash,vals:[[m,a],...]}] */
function trendChart(el, dates, ser, opt){
  opt = opt || {};
  el.innerHTML = "";
  if(!dates.length){ el.innerHTML = `<div class="empty">${opt.empty||"記録を入力すると推移が表示されます"}</div>`; return; }
  const W = Math.max(280, el.clientWidth || 340), H = opt.h || 210, L=34, R=86, T=12, B=26;
  const pts = ser.flatMap(s=>s.vals.filter(v=>v[1]).map(v=>v[0]/v[1]*100));
  if(!pts.length){ el.innerHTML = `<div class="empty">記録なし</div>`; return; }
  let lo = Math.max(0, Math.floor((Math.min(...pts)-4)/10)*10), hi = Math.min(100, Math.ceil((Math.max(...pts)+4)/10)*10);
  if(hi-lo<20){ hi=Math.min(100,lo+20); lo=Math.max(0,hi-20); }
  const stepY = hi-lo>60 ? 20 : 10;
  const n = dates.length, iw = W-L-R, ih = H-T-B;
  const x = i => L + (n===1 ? iw/2 : i*iw/(n-1));
  const y = v => T + ih - (v-lo)/(hi-lo)*ih;
  const svg = svgEl("svg",{viewBox:`0 0 ${W} ${H}`, height:H, role:"img", "aria-label":"成功率の推移"}, el);
  for(let v=lo; v<=hi; v+=stepY){ svgEl("line",{x1:L,x2:W-R+6,y1:y(v),y2:y(v),stroke:"var(--grid)","stroke-width":1},svg); svgEl("text",{x:L-6,y:y(v)+4,"text-anchor":"end"},svg).textContent=v+"%"; }
  xTicks(n, Math.max(2, Math.floor(iw/52))).forEach(i=>{ svgEl("text",{x:x(i),y:H-6,"text-anchor":n===1?"middle":i===0?"start":i===n-1?"end":"middle"},svg).textContent=shortDate(dates[i]); });
  const labels=[];
  ser.forEach(s=>{
    let d=""; let pen=false;
    s.vals.forEach((v,i)=>{ if(!v[1]){ pen=false; return; } d += (pen?"L":"M")+x(i).toFixed(1)+" "+y(v[0]/v[1]*100).toFixed(1)+" "; pen=true; });
    if(d) svgEl("path",{d, fill:"none", stroke:s.color, "stroke-width":2, "stroke-dasharray":s.dash||"", "stroke-linejoin":"round","stroke-linecap":"round"},svg);
    if(n<=20 && !s.dash) s.vals.forEach((v,i)=>{ if(v[1]) svgEl("circle",{cx:x(i),cy:y(v[0]/v[1]*100),r:3.5,fill:s.color,stroke:"var(--surface)","stroke-width":2},svg); });
    for(let i=n-1;i>=0;i--){ const v=s.vals[i]; if(v[1]){ labels.push({yy:y(v[0]/v[1]*100), txt:`${s.key} ${(v[0]/v[1]*100).toFixed(1)}%`, color:s.color}); break; } }
  });
  labels.sort((a,b)=>a.yy-b.yy); for(let k=1;k<labels.length;k++) if(labels[k].yy-labels[k-1].yy<14) labels[k].yy=labels[k-1].yy+14;
  labels.forEach(l=>{ svgEl("text",{x:W-R+10,y:l.yy+4,class:"dl"},svg).textContent=l.txt; });
  const cross = svgEl("line",{y1:T,y2:T+ih,stroke:"var(--muted)","stroke-width":1,visibility:"hidden"},svg);
  const tip = document.createElement("div"); tip.className="tip"; tip.hidden=true; el.appendChild(tip);
  const hit = svgEl("rect",{x:L-10,y:0,width:iw+20,height:H,fill:"transparent"},svg);
  const show = ev => {
    const r = svg.getBoundingClientRect(); const px = (ev.clientX-r.left)*W/r.width;
    const i = n===1?0:Math.max(0,Math.min(n-1,Math.round((px-L)/iw*(n-1))));
    cross.setAttribute("x1",x(i)); cross.setAttribute("x2",x(i)); cross.setAttribute("visibility","visible");
    tip.innerHTML = `<div>${jpDate(dates[i])}</div>` + ser.map(s=>{ const v=s.vals[i]; return `<div><span class="sw" style="background:${s.color}"></span>${s.key} <b>${v[1]?pctStr(v[0],v[1]):"—"}</b>${v[1]?` <span style="opacity:.7">${v[0]}/${v[1]}</span>`:""}</div>`; }).join("");
    tip.hidden=false; placeTip(tip, svg, W, x(i));
  };
  hit.addEventListener("pointermove", show); hit.addEventListener("pointerdown", show);
  hit.addEventListener("pointerleave", ()=>{ tip.hidden=true; cross.setAttribute("visibility","hidden"); });
}
/* 積み上げ棒(本数):a1s[], a2s[] */
function volChart(el, dates, a1s, a2s, names){
  el.innerHTML = "";
  if(!dates.length){ el.innerHTML = `<div class="empty">記録なし</div>`; return; }
  names = names || ["Spot","Moving"];
  const W = Math.max(280, el.clientWidth || 340), H = 150, L=34, R=8, T=10, B=24;
  const n=dates.length, iw=W-L-R, ih=H-T-B;
  const tot = dates.map((d,i)=>a1s[i]+a2s[i]);
  const mx = Math.max(1, ...tot); const step = [10,20,25,50,100,200,250,500,1000,2000,5000].find(s=>mx/s<=4) || 5000; const hi = Math.ceil(mx/step)*step;
  const y = v => T+ih - v/hi*ih;
  const bw = Math.max(3, Math.min(28, iw/n - 4)); const cx = i => L + (i+0.5)*iw/n;
  const svg = svgEl("svg",{viewBox:`0 0 ${W} ${H}`, height:H, role:"img","aria-label":"本数"}, el);
  for(let v=0; v<=hi; v+=step){ svgEl("line",{x1:L,x2:W-R,y1:y(v),y2:y(v),stroke:"var(--grid)"},svg); svgEl("text",{x:L-6,y:y(v)+4,"text-anchor":"end"},svg).textContent=v; }
  xTicks(n, Math.max(2,Math.floor(iw/52))).forEach(i=>{ svgEl("text",{x:cx(i),y:H-6,"text-anchor":"middle"},svg).textContent=shortDate(dates[i]); });
  const tip = document.createElement("div"); tip.className="tip"; tip.hidden=true; el.appendChild(tip);
  dates.forEach((d,i)=>{
    const a1 = a1s[i], a2 = a2s[i], x0 = cx(i)-bw/2;
    const g = svgEl("g",{},svg);
    if(a1) svgEl("rect",{x:x0,y:y(a1),width:bw,height:Math.max(0,y(0)-y(a1)),fill:"var(--s-spot)"},g);
    if(a2){ const top=y(a1+a2), bot=y(a1)-(a1?2:0); const h=Math.max(0,bot-top); const rr=Math.min(4,h,bw/2);
      svgEl("path",{d:`M${x0} ${bot} V${top+rr} Q${x0} ${top} ${x0+rr} ${top} H${x0+bw-rr} Q${x0+bw} ${top} ${x0+bw} ${top+rr} V${bot} Z`,fill:"var(--s-move)"},g); }
    const hit = svgEl("rect",{x:cx(i)-iw/n/2,y:T,width:iw/n,height:ih,fill:"transparent"},g);
    const show = ()=>{ tip.innerHTML=`<div>${jpDate(d)}</div><div><span class="sw" style="background:var(--s-spot)"></span>${names[0]} <b>${a1}</b>本</div><div><span class="sw" style="background:var(--s-move)"></span>${names[1]} <b>${a2}</b>本</div><div>計 <b>${a1+a2}</b>本</div>`; tip.hidden=false; placeTip(tip, svg, W, cx(i)); };
    hit.addEventListener("pointerenter",show); hit.addEventListener("pointerdown",show); hit.addEventListener("pointerleave",()=>tip.hidden=true);
  });
}
/* スポット別バー */
function spotBars(el, per, mode, zoneOk){
  const color = mode==="Spot"?"var(--s-spot)":mode==="Moving"?"var(--s-move)":"var(--muted)";
  let h="";
  Object.keys(ZONES).forEach(z=>{
    const list = SPOTS.filter(s=>s.zone===z && (!zoneOk||zoneOk(s)) && !(mode==="Moving" && s.spotOnly));
    if(!list.length) return;
    h += `<div class="zh">${ZONES[z].name}</div>`;
    list.forEach(s=>{ const [m,a]=per[s.id]; const p=a?m/a*100:0;
      h += `<div class="r" title="${s.name} ${a?`${m}/${a} ${pctStr(m,a)}`:"記録なし"}"><span class="nm">${s.name}</span><span class="tr"><span class="f" style="width:${p}%;background:${color}"></span><span class="th" style="left:${ZONES[z].hot}%"></span></span><span class="v">${a?pctStr(m,a):"—"}<small>${a?`${m}/${a}`:""}</small></span></div>`; });
  });
  el.innerHTML = h;
}

window.FU = { DEFAULT_ENDPOINT, SPOTS, ZONES, MODES, SESS, RULE_TEXT,
  pad, fmt, todayStr, addDays, jpDate, shortDate, pct, pctStr, state, esc, normName, spotsFor, emptyPer, total,
  fetchT, apiGet, apiPost, friendlyError, toast, copy,
  drawCourt, legendHTML, trendChart, volChart, spotBars };
})();

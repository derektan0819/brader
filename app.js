/* Brader 财务目标 · app.js（第 23 轮从 index.html 拆出来；跟以前一样是普通 script，放在 <body> 最后） */
(function(){
"use strict";
/* ================= 买车、买房估算月供用的假设，想改就改这里 ================= */
// 车贷：Brader 的买车法则，按年收入（每月净收入 × 12）选首期和最多供几年；年利 3%（单利）。
// 车价超过一年收入的，不可以靠拉长年期让月供变便宜，最多照 5 年算。
const CAR_TIERS=[{max:60000,dp:.10,yrs:9,lb:"B40"},{max:120000,dp:.15,yrs:7,lb:"M40"},{max:200000,dp:.20,yrs:5,lb:"T20"},{max:Infinity,dp:.30,yrs:5,lb:"高收入"}];
const CAR_LOAN_RATE=0.03;
const carTier=I=>CAR_TIERS.find(t=>I*12<t.max);
const HOUSE_LOAN_PCT=0.9, HOUSE_PMT_PER_100K=475;                // 房贷：贷房价 90%，四厘三十年每 RM100,000 月供约 RM475（Brader 的例子：贷 200k、4%、三十年，每月 950 块）
/* ================= helpers ================= */
const $=s=>document.querySelector(s);
const PHQ=window.matchMedia?matchMedia("(max-width:760px)"):{matches:false}, isPh=()=>PHQ.matches;
let PZSEG="active", PZPREV=null, PZT={id:null,tab:"now"}, PZFX=null, PZMORPH=false, PZSEEN=false, PZLIST=null;
const applyPh=()=>document.documentElement.classList.toggle("phone",isPh()); applyPh();
// 手机版整页固定，只有 #layout 里面的内容会滑
const pzSC=()=>document.documentElement.classList.contains("phone")?document.getElementById("layout"):null, pageY=()=>{ const c=pzSC(); return c?c.scrollTop:window.scrollY; }, pageTo=y=>{ const c=pzSC(); if(c) c.scrollTop=y; else window.scrollTo(0,y); };
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
// 遮住金额（只存在这台机器）：所有金额显示成 RM ****
const HIDEKEY="brader-hide";
let HIDE=(()=>{ try{ return localStorage.getItem(HIDEKEY)==="on"; }catch(e){ return false; } })();
// ===== 阶段 4：全站金额只用 fmtMoney 排版（Intl.NumberFormat 开网页时建好一次，重复用） =====
// CUR = 货币代码；CUR_SYM = 画面上的货币符号（MYR 固定写 "RM"，跟以前一样；换别的代码才问 Intl 拿符号）
const CUR="MYR", CUR_LOC="en-MY";
const CUR_SYM=({MYR:"RM"})[CUR]||(()=>{ try{ const p=new Intl.NumberFormat(CUR_LOC,{style:"currency",currency:CUR,currencyDisplay:"narrowSymbol"}).formatToParts(0).find(x=>x.type==="currency"); return p?p.value:CUR; }catch(e){ return CUR; } })();
const NF0=new Intl.NumberFormat(CUR_LOC), NF2=new Intl.NumberFormat(CUR_LOC,{minimumFractionDigits:2,maximumFractionDigits:2});
const MASK=CUR_SYM+" ****";
/* fmtMoney(v)    → "RM1,235"：四舍五入到整数、千分位，负数前面「−」，空的 / 不是数字当 0；遮住金额时 "RM ****"
   o.cents        → 有零头（≥ 0.005）才写到分："RM12.35"（存钱按钮、通知）
   o.k            → 10 万以上写成「千」："RM123k"（图表坐标）
   o.exact        → 不取整，照原数写（本来就算好小数的，例如时薪 RM62.5）
   o.sym=false    → 只要数字，不要 RM、不要负号（大字里 RM 另外包起来）；遮住时 " ****"
   o.raw          → 不管遮住金额，照样写数字 */
const NOOPT={};
function fmtMoney(v,o=NOOPT){ const bare=o.sym===false;
  if(HIDE&&!o.raw) return bare?" ****":MASK;
  if(o.k&&Math.abs(v)>=100000) return (bare?"":CUR_SYM)+NF0.format(Math.round(v/1000))+"k";
  const n=o.exact?NF0.format(Math.abs(v)):o.cents&&Math.abs(v-Math.round(v))>=.005?NF2.format(Math.abs(v)):NF0.format(Math.round(Math.abs(v||0)));
  return bare?n:(v<0?"−":"")+CUR_SYM+n; }
const rmRaw=v=>fmtMoney(v,{raw:1});
const rm=v=>fmtMoney(v);
// 第 15 轮：清单、表格里右边对齐的金额，RM 小一号（只用在 HTML；讯息、复制的文字照旧用 rm）
const rmH=v=>rm(v).replace(CUR_SYM,()=>'<span class="rmh">'+CUR_SYM+'</span>');
// 第 13 轮：金额取到分（先去掉 ×100 的小数误差：12.345 → 12.35）；有角有分的金额显示到分（存钱按钮、通知）
const cent=v=>Math.round(+(v*100).toFixed(6))/100;
const rmAmt=v=>fmtMoney(v,{cents:1});
// rmk：只给图表坐标用（太窄），其他地方一律 rm() 完整写法
const rmk=v=>fmtMoney(v,{k:1});
const INFL=0.04;
const pad=n=>String(n).padStart(2,"0");
const today=()=>{const d=new Date();return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());};
const mrate=a=>Math.pow(1+a,1/12)-1;
function fv(pv,pmt,r,n){ if(n<=0) return pv; if(r===0) return pv+pmt*n; const g=Math.pow(1+r,n); return pv*g+pmt*(g-1)/r; }
function pmtFor(t,pv,r,n){ if(n<=0) return Math.max(0,t-pv); if(r===0) return Math.max(0,(t-pv)/n); const g=Math.pow(1+r,n); return Math.max(0,(t-pv*g)*r/(g-1)); }
// 照计划每个月要存多少（left = 还剩几个月）。最后一个月：差多少就存多少（那个月的利息还没进账，先不算），照着存才真的到 100%
const needN=(t,pv,r,left)=>left<1?Math.max(0,t-pv):pmtFor(t,pv,r,left);
// 拆成几样以后，已经买好、付出去的钱不会再生利息：算每月金额和几时存够，目标和已存都先扣掉它（没有拆的目标扣 0，跟以前一样）
const needG=(g,pv,r,left)=>{ const P=paidSum(g); return needN(g.target-P,pv-P,r,left); };
const reachG=(g,t,pv,pmt,r)=>{ const P=paidSum(g); return monthsToReach(t-P,pv-P,pmt,r); };
function monthsToReach(t,pv,pmt,r){ if(pv>=t) return 0; for(let n=1;n<=900;n++) if(fv(pv,pmt,r,n)>=t) return n; return Infinity; }
function monthsBetween(a,b){ const A=new Date(a),B=new Date(b); return (B.getFullYear()-A.getFullYear())*12+(B.getMonth()-A.getMonth())+(B.getDate()-A.getDate())/30.4; }
function deadlineDate(ym){ const [y,m]=ym.split("-").map(Number); return new Date(y,m-1,28); }
function ymLabel(ym){ const [y,m]=ym.split("-"); return y+"年"+Number(m)+"月"; }
const ymdLabel=d=>{ const [y,m,dd]=String(d).split("-"); return y+"年"+Number(m)+"月"+Number(dd)+"日"; };
// 画面上的完整日期一律「2026年10月1日」（资料和备份里照旧存 2026-10-01）；不是日期的照原样
const dLabel=d=>{ const m=/^\d{4}-\d{2}-\d{2}/.exec(String(d||"")); return m?ymdLabel(m[0]):String(d||""); };
// the real date n (can be fractional) months after a date: "today" lands on this month, not a rounded one
function ymAt(from,n){ const d=new Date(from); d.setDate(d.getDate()+Math.round(n*30.4)); return d.getFullYear()+"-"+pad(d.getMonth()+1); }
function addMonthsYM(n,from){ const d=from?new Date(from):new Date(); d.setDate(1); d.setMonth(d.getMonth()+Math.round(n)); return d.getFullYear()+"-"+pad(d.getMonth()+1); }
// 第 n 笔存完是哪个月（这个月存的是第 1 笔；0 = 已经够了，就是这个月）。预计完成、里程碑、会晚几个月都用它
const finYM=n=>addMonthsYM(Math.max(0,Math.ceil(n-1e-9)-1));
// 两个月份差几个月（b 比 a 晚几个月；「2029-12」到「2031-03」= 15）
const ymDiff=(a,b)=>{ const [y1,m1]=String(a).split("-").map(Number),[y2,m2]=String(b).split("-").map(Number); return (y2-y1)*12+m2-m1; };
// 从这个月到 ym 还有多久：大卡「预计完成时间」跟下面写的月份对得上（2026年12月 → 2031年3月 = 4 年 3 个月）
const etaDur=ym=>durTxt(Math.max(0,ymDiff(today().slice(0,7),ym)));
function durTxt(n){ if(!isFinite(n)) return "很久"; n=Math.max(0,Math.round(n)); const y=Math.floor(n/12),m=n%12; return [y?y+" 年":"",m?m+" 个月":""].filter(Boolean).join(" ")||"不到 1 个月"; }
// opt.action + opt.fn: a button inside the toast (used for 撤销); opt.ms: how long it stays
let TOAST_ID=0;
function toast(t,kind="ok",opt={}){ const root=document.getElementById("toastRoot"); if(!root) return 0;
  if(kind!=="err"&&!opt.force&&ERR_HOLD>Date.now()) return 0; // 「存不进去」的警告还在：不要被「✓ 已存入」盖掉
  root.querySelectorAll(".toast").forEach(x=>x.remove());
  UNDO=null; // a new message replaces the 撤销 button
  const id=++TOAST_ID, ms=opt.ms||2400;
  const el=document.createElement("div"); el.className="toast "+kind+(opt.action?" act":""); el.setAttribute("role",kind==="err"?"alert":"status");
  el.innerHTML=`<i aria-hidden="true">${kind==="err"?"!":kind==="info"?"i":"✓"}</i><span></span>${opt.action?`<button class="tact" type="button"></button>${opt.next?'<button class="tact tnext" type="button"></button>':""}<span class="tbar" aria-hidden="true" style="--tms:${ms}ms"></span>`:""}`;
  el.querySelector("span").textContent=t;
  if(opt.action){ const b=el.querySelector(".tact"); b.textContent=opt.action; b.onclick=()=>{ el.remove(); opt.fn(); }; }
  if(opt.action&&opt.next){ const b=el.querySelector(".tnext"); b.textContent=opt.next.l; b.setAttribute("aria-label",opt.next.t); b.onclick=()=>{ el.remove(); opt.next.fn(); }; }
  root.appendChild(el);
  setTimeout(()=>{ if(UNDO&&UNDO.tid===id) UNDO=null; if(!el.isConnected) return; el.classList.add("out"); setTimeout(()=>el.remove(),180); },ms);
  return id; }
/* 撤销: the last 存入 / 取出 / 更新总额 / 删除记录 can be taken back for 5 seconds (or ⌘Z) */
let UNDO=null, SAVEV=0, UNDO_N=0;
const snapState=()=>JSON.stringify({S,goals:GOALS});
// next（可选）：存好一个，接着问下一个
// 撤销用的快照：之后存的时候如果跟另一个分页合并过（MGS），撤销要连另一个分页改的一起留着，只拿掉自己这一步
let MGS=[];
const undoSnap=()=>{ MGS=[]; return snapState(); };
const undoMix=snap=>{ MGS.forEach(x=>{ try{ const T=loadData(x.cur).d; if(T) snap=JSON.stringify(merge3(x.b,JSON.parse(snap),T)); }catch(e){} }); MGS=[]; return snap; };
function offerUndo(msg,snap,view,next){ snap=undoMix(snap); const tid=toast(msg+(next?"。"+next.t:""),"ok",{action:"撤销",fn:doUndo,ms:next?7000:5000,next}); if(tid) UNDO={snap,view,ver:SAVEV,tid}; }
function dropUndo(){ if(!UNDO) return; UNDO=null; document.querySelectorAll("#toastRoot .tact,#toastRoot .tbar").forEach(b=>b.remove()); }
function doUndo(){
  if(!UNDO) return false; const u=UNDO; UNDO=null; UNDO_N++;
  const st=$("#pzStage"); if(st) st.remove(); document.querySelectorAll(".flyamt").forEach(e=>e.remove()); // 存钱动画还在播：一起收掉
  const d=JSON.parse(u.snap);
  if($("#shade")) closeSheet();
  S=Object.assign({income:0,expense:0,debt:0,age:30,job:"auto"},d.S||{}); GOALS=(d.goals||[]).map(norm);
  save(); VIEW=u.view; render(); toast("已撤销","info"); return true; }
/* sounds (Web Audio, made on the spot, no files): 存入「叮」, 里程碑, 完成目标 — only in 酷炫 */
let AC=null;
// 声音开关（预设开着）：手机在「我的」页面，电脑在侧边栏；不再跟着「特效」
const SNDKEY="brader-sound";
let SOUND=(()=>{ try{ return localStorage.getItem(SNDKEY)!=="off"; }catch(e){ return true; } })();
const sndOn=()=>SOUND;
// 点一下就存（只存在这台机器，跟声音、特效同一类设定；不进目标资料、不进备份）：手机上存钱、更新不用按住，按一下就好
const TAPKEY="brader-tap"; let TAP=(()=>{ try{ return localStorage.getItem(TAPKEY)==="on"; }catch(e){ return false; } })();
function setTap(on){ TAP=on; try{ localStorage.setItem(TAPKEY,on?"on":"off"); }catch(e){} render(); toast(on?"点一下就存：开":"存钱要按住（点一下就存：关）","info"); }
function setSound(on){ SOUND=on; try{ localStorage.setItem(SNDKEY,on?"on":"off"); }catch(e){} render(); if(on){ sfx("coin"); buzz("save")||iosTick(); } toast(on?"声音和震动：开":"声音和震动：关","info"); }
// 震动（跟声音同一个开关「声音和震动」；系统「减少动画」时不震）
const BUZZ={down:8,save:18,ms:[18,60,24],full:[24,70,24,70,40]};
const buzzOn=()=>SOUND&&!REDUCE.matches;
function buzz(k){ if(!buzzOn()||!BUZZ[k]) return false; try{ if(typeof navigator.vibrate==="function"){ navigator.vibrate(BUZZ[k]); return true; } }catch(e){} return false; }
// iPhone（Safari 18 以后）：没有 vibrate，按一下藏起来的「开关」输入框，系统会轻轻震一下。只在手指按下 / 放手那一下有用；不支援的什么都不会发生
const iosCan=()=>buzzOn()&&IOS&&typeof navigator.vibrate!=="function";
function iosTick(){ if(!iosCan()) return false;
  try{ const l=document.createElement("label"), i=document.createElement("input"); i.type="checkbox"; i.setAttribute("switch",""); i.tabIndex=-1; l.setAttribute("aria-hidden","true"); l.style.display="none"; l.appendChild(i);
    ["click","input","change"].forEach(t=>l.addEventListener(t,e=>e.stopPropagation())); document.body.appendChild(l); l.click(); l.remove(); return true; }catch(e){ return false; } }
// 圈满（存好）的时候手指还按着：等放手那一下再震
function iosTickUp(){ if(!iosCan()) return; let t=0; const f=()=>{ clearTimeout(t); removeEventListener("pointerup",f,true); iosTick(); }; addEventListener("pointerup",f,true); t=setTimeout(()=>removeEventListener("pointerup",f,true),4000); }
function acGet(){ const C=window.AudioContext||window.webkitAudioContext; if(!C) return null; AC=AC||new C(); if(AC.state!=="running"&&AC.resume){ const p=AC.resume(); if(p&&p.catch) p.catch(()=>{}); } return AC; }
// 按住充能的声音：音调一路往上，放手就停
function chargeTone(ms){ if(!sndOn()) return ()=>{};
  try{ const a=acGet(); if(!a) return ()=>{}; const t=a.currentTime+.01, end=t+ms/1000, o=a.createOscillator(), g=a.createGain();
    o.type="triangle"; o.frequency.setValueAtTime(240,t); o.frequency.exponentialRampToValueAtTime(1180,end);
    g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(.075,t+.06); o.connect(g); g.connect(a.destination); o.start(t); o.stop(end+.25);
    let off=false; return ()=>{ if(off) return; off=true; try{ const n=a.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(Math.max(.0001,g.gain.value),n); g.gain.exponentialRampToValueAtTime(.0001,n+.07); o.stop(n+.1); }catch(e){} };
  }catch(e){ return ()=>{}; } }
function sfx(kind){
  if(!sndOn()) return;
  try{ if(!acGet()) return;
    const t=AC.currentTime+.02;
    const tone=(f,at,dur,type,vol)=>{ const o=AC.createOscillator(), g=AC.createGain(); o.type=type; o.frequency.setValueAtTime(f,t+at);
      g.gain.setValueAtTime(.0001,t+at); g.gain.exponentialRampToValueAtTime(vol,t+at+.012); g.gain.exponentialRampToValueAtTime(.0001,t+at+dur);
      o.connect(g); g.connect(AC.destination); o.start(t+at); o.stop(t+at+dur+.05); };
    if(kind==="coin"){ tone(987.77,0,.09,"square",.03); tone(1318.51,.075,.42,"square",.03); tone(2637.02,.075,.28,"sine",.02); }
    else if(kind==="milestone"){ [1046.5,1318.51,1567.98,2093].forEach((f,i)=>tone(f,i*.09,i===3?.65:.24,"triangle",.09)); }
    else if(kind==="complete"){ [783.99,1046.5,1318.51,1567.98].forEach((f,i)=>tone(f,i*.11,.3,"triangle",.08)); [1046.5,1318.51,1567.98,2093].forEach(f=>tone(f,.5,1.2,"triangle",.045)); }
  }catch(e){} }
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const daysAgo=d=>Math.floor((new Date(today())-new Date(d))/864e5);
function daysSinceUpdate(g){ const last=(g.log||[]).reduce((a,l)=>l.d>a?l.d:a,""); return daysAgo(last||g.start); }
/* "feels easy" helpers: break a monthly amount down to a daily one, and compare it with everyday spending */
const perDay=m=>Math.max(0,m)*12/365;
const dayRM=m=>{ const d=perDay(m); return HIDE?MASK:d>0&&d<1?"不到 "+rmRaw(1):rm(d); };
// 第 20 轮：大卡「每天约 / 每周约」可以换（拿周薪、做 Grab 的人用周来算）；只存在这台设备
const PERKEY="brader-per";
let PER=(()=>{ try{ return localStorage.getItem(PERKEY)==="w"?"w":"d"; }catch(e){ return "d"; } })();
const wkRM=m=>{ const w=Math.max(0,m)*12/52; return HIDE?MASK:w>0&&w<1?"不到 "+rmRaw(1):rm(w); };
const perTxt=m=>PER==="w"?`每周约 ${wkRM(m)}`:`每天约 ${dayRM(m)}`;
const perSw=()=>`<span class="per" role="group" aria-label="换算成每天还是每周">${[["d","天"],["w","周"]].map(([k,t])=>`<button type="button" data-per="${k}" aria-pressed="${PER===k}" aria-label="每${t}">${t}</button>`).join("")}</span>`;
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("[data-per]"); if(!b) return; const k=b.dataset.per==="w"?"w":"d"; if(k===PER) return; PER=k; try{ localStorage.setItem(PERKEY,k); }catch(e2){} render(); const nb=document.querySelector(`[data-per="${k}"]`); if(nb) nb.focus(); });
// 第 20 轮：进度条、圆环上的里程碑小点（最后一站 = 100% 不画；存完的目标不画）。过了的点是白色
const wpMarks=g=>{ if(!g||g.status==="done") return []; const p=g.saved/Math.max(1,g.target); return wpsOf(g).filter(w=>w.f>.01&&w.f<.995).map(w=>({f:w.f,on:p>=w.f-1e-9})); };
const barTicks=g=>wpMarks(g).map(m=>`<s class="wpk${m.on?" on":""}" style="left:${(m.f*100).toFixed(1)}%"></s>`).join("");
const ringTicks=g=>wpMarks(g).map(m=>{ const a=m.f*2*Math.PI-Math.PI/2; return `<circle class="gtk${m.on?" on":""}" cx="${(50+45*Math.cos(a)).toFixed(2)}" cy="${(50+45*Math.sin(a)).toFixed(2)}" r="3.4"/>`; }).join("");
function treat(m){ const d=perDay(m); if(d<=0) return ""; if(d<=4) return "≈ 一杯 kopi-O 的钱"; if(d<=12) return "≈ 一杯奶茶的钱"; if(d<=20) return "≈ 一顿午餐的钱"; if(d<=40) return "≈ 一顿好一点的晚餐"; return ""; }
const WP=[.25,.5,.75,1];
// the next milestone (see wpsOf): f = share of the target, s = its name, amt = amount at it, gap = still to save
function nextWp(g){ const p=g.saved/Math.max(1,g.target); const w=wpsOf(g).find(x=>p<x.f-1e-9); return w?Object.assign({},w,{amt:g.target*w.f,gap:Math.max(0,g.target*w.f-g.saved)}):null; }
const wpName=w=>w.real?"「"+w.s+"」":w.s;
const TYPE_ICON={travel:"✈️",gadget:"💻",car:"🚗",house:"🏠",wedding:"💍",retire:"🌴",education:"🎓",renovation:"🛠️",emergency:"🛡️",other:"⭐"};
// 图标：传目标进来的话，「买东西」「目标」两类再看名字挑更准的（iPhone 用手机，不用电脑）
const ICON_BY_NAME=[[/耳机|airpods|headphone|earbud/i,"🎧"],[/手机|iphone|galaxy|pixel|oppo|vivo|小米|xiaomi|华为|huawei|三星|samsung|honor|realme|\bphone\b/i,"📱"],[/相机|camera|单反|微单|gopro|富士|fujifilm/i,"📷"],[/手表|apple ?watch|garmin|\bwatch\b/i,"⌚"],[/switch|ps5|ps4|playstation|xbox|游戏机|steam ?deck/i,"🎮"],[/电视|\btv\b/i,"📺"]];
const iconE=t=>{ if(t&&typeof t==="object"){ if(t.type==="gadget"||t.type==="other"){ const n=String(t.name||""), m=ICON_BY_NAME.find(x=>x[0].test(n)); if(m) return m[1]; } t=t.type; } return TYPE_ICON[t]||"⭐"; }; // emoji（存进资料、纯文字用）
/* 第 14 轮：统一线条图标（24×24、线 1.8、圆头圆角，跟 IC 同一套规格）。形状参考 Lucide（ISC 授权）的画法，自己重画简化。
   存着的资料照旧是 emoji（旧资料、旧备份都能用），只在画的时候照 EMO 换成 <svg>；对不到的（用户自己打的）照旧显示那个字，不会变空白。
   icon(目标) / icon("travel") = 目标的图标；icon("🏨","travel") = 拆项、里程碑的 emoji，用这个目标的颜色。图标都是 aria-hidden，旁边一定有名字。 */
const GI={plane:"<path d=\"M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z\"/>",laptop:"<rect x=\"4\" y=\"5\" width=\"16\" height=\"11\" rx=\"2\"/><path d=\"M2 20h20\"/>",car:"<path d=\"M5 17H3.5a1 1 0 0 1-1-1v-3.2c0-.5.1-1 .4-1.4L5 8.2A2 2 0 0 1 6.7 7h8.1c.6 0 1.1.3 1.5.7L19 11l1.8.5c.7.2 1.2.8 1.2 1.6V16a1 1 0 0 1-1 1h-2\"/><circle cx=\"7\" cy=\"17\" r=\"2\"/><circle cx=\"17\" cy=\"17\" r=\"2\"/><path d=\"M9 17h6M3 11h16\"/>",house:"<path d=\"M3 10.5 12 3l9 7.5\"/><path d=\"M5 9v11h14V9\"/><path d=\"M10 20v-6h4v6\"/>",rings:"<circle cx=\"12\" cy=\"15\" r=\"6\"/><path d=\"M9 3h6l2 3-5 4-5-4z\"/>",sunset:"<path d=\"M7 17a5 5 0 0 1 10 0\"/><path d=\"M2 17h20M6 21h12M12 4v3M4.9 9.9l1.4 1.4M19.1 9.9l-1.4 1.4\"/>",cap:"<path d=\"M22 10 12 5 2 10l10 5 10-5z\"/><path d=\"M6 12v5c3 2 9 2 12 0v-5M22 10v6\"/>",roller:"<rect x=\"3\" y=\"3\" width=\"15\" height=\"6\" rx=\"2\"/><path d=\"M18 6h2a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-8v3\"/><rect x=\"10\" y=\"14\" width=\"4\" height=\"7\" rx=\"1\"/>",shield:"<path d=\"M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3z\"/><path d=\"M12 9v6M9 12h6\"/>",star:"<path d=\"M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z\"/>",headph:"<path d=\"M4 15v-3a8 8 0 0 1 16 0v3\"/><rect x=\"3\" y=\"14\" width=\"4\" height=\"6\" rx=\"1.5\"/><rect x=\"17\" y=\"14\" width=\"4\" height=\"6\" rx=\"1.5\"/>",phone:"<rect x=\"7\" y=\"2.5\" width=\"10\" height=\"19\" rx=\"2.5\"/><path d=\"M11 18h2\"/>",camera:"<path d=\"M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/>",watch:"<rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"3\"/><path d=\"M9 6l1-3.5h4L15 6M9 18l1 3.5h4l1-3.5M12 9.5V12l1.5 1.5\"/>",pad:"<path d=\"M6.5 8h11a4.5 4.5 0 0 1 4.3 5.8l-.4 1.3a3 3 0 0 1-5 1.2L14.6 14H9.4l-1.8 2.3a3 3 0 0 1-5-1.2l-.4-1.3A4.5 4.5 0 0 1 6.5 8z\"/><path d=\"M7.5 10v3M6 11.5h3M15.5 11h.01M17.5 12.5h.01\"/>",tv:"<rect x=\"3\" y=\"6\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M8 2.5 12 6l4-3.5\"/>",bed:"<path d=\"M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6\"/><circle cx=\"7\" cy=\"11.5\" r=\"1.8\"/>",bowl:"<path d=\"M3 12h18a9 8 0 0 1-18 0z\"/><path d=\"M8 21h8M13 3l-3 7M18 4l-5 6\"/>",bag:"<rect x=\"4\" y=\"7\" width=\"16\" height=\"13\" rx=\"2\"/><path d=\"M9 7V4.5h6V7M9 11v5M15 11v5\"/>",ticket:"<path d=\"M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z\"/><path d=\"M14 7v2M14 11v2M14 15v2\"/>",shop:"<path d=\"M5 8h14l-1 13H6z\"/><path d=\"M9 8V6a3 3 0 0 1 6 0v2\"/>",doc:"<path d=\"M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z\"/><path d=\"M14 3v5h5M9 13h6M9 17h4\"/>",wifi:"<path d=\"M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0\"/><path d=\"M12 19.5h.01\"/>",glass:"<path d=\"M7 3h10v4a5 5 0 0 1-10 0z\"/><path d=\"M12 12v8M8 21h8\"/>",hanger:"<path d=\"M10 5a2 2 0 1 1 2 2v1.5L3.5 15A1 1 0 0 0 4 17h16a1 1 0 0 0 .5-2L12 8.5\"/>",flower:"<path d=\"M7 4l2.5 2L12 3l2.5 3L17 4v5a5 5 0 0 1-10 0z\"/><path d=\"M12 14v7M12 18c-1.5-1.5-3.5-2-5-2M12 18c1.5-1.5 3.5-2 5-2\"/>",angpow:"<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"M5 8c2 2 4.5 3 7 3s5-1 7-3\"/><circle cx=\"12\" cy=\"11\" r=\"1.6\"/>",gift:"<rect x=\"3\" y=\"8\" width=\"18\" height=\"4\" rx=\"1\"/><path d=\"M5 12v9h14v-9M12 8v13M12 8C10 4 6 4 6 6.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z\"/>",cabinet:"<rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"1.5\"/><path d=\"M12 3v18M10 11v2M14 11v2\"/>",brick:"<rect x=\"3\" y=\"6\" width=\"18\" height=\"12\" rx=\"1\"/><path d=\"M3 12h18M9 6v6M15 12v6\"/>",bulb:"<path d=\"M9 18h6M10 21h4\"/><path d=\"M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.4 1 2.5h6c0-1.1.4-1.9 1-2.5A6 6 0 0 0 12 3z\"/>",palette:"<path d=\"M12 3a9 9 0 0 0 0 18c1.1 0 1.5-.8 1.5-1.6 0-1.3-1-1.4-1-2.4 0-.9.7-1.5 1.6-1.5H16a5 5 0 0 0 5-5c0-4.1-4-7.5-9-7.5z\"/><path d=\"M7.5 11h.01M9.5 7h.01M14.5 7h.01M17 10.5h.01\"/>",pan:"<circle cx=\"9.5\" cy=\"14\" r=\"6.5\"/><path d=\"M14.2 9.5 21 3.2\"/><path d=\"M6.8 13.2a3 3 0 0 1 2.9-2.4\"/>",snow:"<path d=\"M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 3.5l3 2 3-2M9 20.5l3-2 3 2\"/>",box:"<path d=\"M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z\"/><path d=\"M3 7.5 12 12l9-4.5M12 12v9\"/>",receipt:"<path d=\"M6 3h12v18l-3-2-3 2-3-2-3 2V3z\"/><path d=\"M9 8h6M9 12h6M9 16h3\"/>",wrench:"<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z\"/>",sofa:"<path d=\"M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3\"/><path d=\"M2 13a2 2 0 0 1 4 0v1h12v-1a2 2 0 0 1 4 0v5H2zM5 18v2M19 18v2\"/>",key:"<circle cx=\"8\" cy=\"15\" r=\"4.5\"/><path d=\"M11.2 11.8 20 3M17 6l2.5 2.5M14.5 8.5l2 2\"/>",bank:"<path d=\"M3 9.5 12 4l9 5.5M4 20h16M6 10v7M10 10v7M14 10v7M18 10v7\"/>",bottle:"<path d=\"M9 8h6v11a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z\"/><path d=\"M10 8V6h4v2M11 6l.5-3h1l.5 3M9 13h3M9 16h3\"/>",health:"<path d=\"M20.8 9.6c0 5-8.8 10.4-8.8 10.4S3.2 14.6 3.2 9.6A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.8 2.6z\"/><path d=\"M7 12h2.5l1.5-2 2 4 1.5-2H17\"/>",pot:"<path d=\"M4 10h16v4a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z\"/><path d=\"M2 10h20M9 6.5c0-1 1-1 1-2.5M14 6.5c0-1 1-1 1-2.5\"/>",mount:"<path d=\"M2.5 20 9.5 7.5l4 7 2.5-4 5.5 9.5z\"/><path d=\"M7.6 11 9.5 12.5 11.4 11\"/>",video:"<rect x=\"3\" y=\"7\" width=\"13\" height=\"10\" rx=\"2\"/><path d=\"M16 11l5-3v8l-5-3\"/>",toolbox:"<rect x=\"3\" y=\"8\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M9 8V5h6v3M3 13h18M10 13v2M14 13v2\"/>",card:"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2.5\"/><path d=\"M3 10h18M7 15h3\"/>",sprout:"<path d=\"M12 21v-8M12 13C12 9 9 7 5 7c0 4 3 6 7 6zM12 11c0-3 2.5-5 6-5 0 3.5-2.5 5-6 5z\"/>",spark:"<path d=\"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z\"/><path d=\"M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z\"/>"};
const EMO={"✈":"plane","💻":"laptop","🚗":"car","🏠":"house","💍":"rings","🌴":"sunset","🎓":"cap","🛠":"wrench","🛡":"shield","⭐":"star","🎧":"headph","📱":"phone","📷":"camera","⌚":"watch","🎮":"pad","📺":"tv","🏨":"bed","🍜":"bowl","🧳":"bag","🎟":"ticket","🛍":"shop","📄":"doc","📶":"wifi","🥂":"glass","📸":"camera","👗":"hanger","💐":"flower","🧧":"angpow","🎁":"gift","🪵":"cabinet","🧱":"brick","💡":"bulb","🎨":"palette","🍳":"pan","❄":"snow","📦":"box","🧾":"receipt","🛋":"sofa","🔑":"key","🏦":"bank","🍼":"bottle","🏥":"health","🍲":"pot","⛰":"mount","🎥":"video","🧰":"toolbox","💳":"card","🌱":"sprout","🎉":"spark"};
const TYPE_GI={travel:"plane",gadget:"laptop",car:"car",house:"house",wedding:"rings",retire:"sunset",education:"cap",renovation:"roller",emergency:"shield",other:"star"};
const giOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o,k), emoK=e=>String(e==null?"":e).replace(/\uFE0F/g,"").trim();
const giSvg=(n,t)=>`<svg class="gi" data-gi="${n}"${t?` data-t="${t}"`:""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${GI[n]}</svg>`;
const icon=(t,ty)=>{ if(t&&typeof t==="object"){ const y=giOwn(TYPE_GI,t.type)?t.type:"other", e=emoK(iconE(t)); return giSvg(e!==emoK(TYPE_ICON[y])&&giOwn(EMO,e)?EMO[e]:TYPE_GI[y],y); }
  if(typeof t==="string"&&giOwn(TYPE_GI,t)) return giSvg(TYPE_GI[t],t);
  const k=emoK(t), c=typeof ty==="string"&&/^[a-z]+$/.test(ty)?ty:""; return giOwn(EMO,k)?giSvg(EMO[k],c):`<span class="gie">${esc(String(t==null?"":t))}</span>`; };
const REDUCE=window.matchMedia?matchMedia("(prefers-reduced-motion: reduce)"):{matches:false};

/* ================= Brader knowledge ================= */
// Investment options. min = shortest horizon (months) this option suits; r = assumed yearly return (scenario, not guaranteed)
// Horizons: 一年内保本（MMF / FD）；一到三年守钱（债券）；三到五年 50/50；五年以上股票 ETF 为主。
const OPTS={
  fd:{name:"定期存款 FD",r:.03,range:"约 3%",min:0,risk:"不会亏",liq:"3个月到期才拿",
    what:"银行定期存款，3个月、6个月、一年。",
    why:"保本，但回报大约 3%，通胀 4%，钱每年还在贬值 1%。比如说三十年后要一百万，放 FD 每个月要存 RM3,200，投资（通胀调整后 7%）只要 RM800。",
    how:["选一间银行开 3 个月 FD","每次到期自动 renew","只放一年内要用的钱"],
    tip:"保本的话，不叫做投资，而是储蓄。储蓄的回报一般都少过 4%，连通货膨胀都跑不赢。"},
  mmf:{name:"货币市场基金 MMF",brief:"MMF 像定存，但 1-2 天就拿得到",r:.035,range:"3-4%",min:0,risk:"基本保本",liq:"1-2天拿得到",
    what:"跟 FD 很相似，基本上都是保本的，回报一年 3% 到 4%。但 MMF 的利息是每天计算，不会绑你三个月、六个月或一年。",
    why:"好的紧急存款户口要符合三点：波动非常低、一两天拿得到、利息至少 3%–4%，MMF 全部符合。钱放在投资平台，不能转账、不能刷卡，要等一两天才回到银行，冲动消费的念头也会过去。",
    how:["在主要的投资账户里开 MMF（投资平台都有）","每个月发薪水那天自动转进去","不要全部放 savings account：银行钱越多，就会不知不觉花更多"],
    tip:"紧急存款和一年内要用的钱，都放这里。它是储蓄，不是投资。"},
  cons:{name:"保守型投资组合",r:.045,range:"4-6%",min:12,risk:"低波动",liq:"几天到一星期",
    what:"以政府债券（MGS）和大企业债券为主，稳稳收 coupon，到期还本金。",
    why:"一到三年内要用的钱，不能放股票，也不要放 FD。短期要用的钱放股票，跌了又没时间等反弹，被逼在亏损的情况下卖掉，那个才是真正的损失。企业债券给到 10% 的，一般是现金流出了问题，4%–6% 才合理。",
    how:["在投资平台买政府债券或大企业债券，分散买几种，不要只买一只","确认到期日不超过你的目标日期","目标前 6 个月，把钱转去 MMF 等着用"],
    tip:"债券不是用来发财的，是用来守钱的。"},
  bal:{name:"稳健型投资组合",r:.07,range:"6-8%",min:36,risk:"中等波动",liq:"几天到一星期",
    what:"一半股票 ETF（例如 S&P 500）、一半债券的 50/50 组合，有成长也有缓冲。",
    why:"三到五年的目标，有一点时间等市场回来，可以承受一点波动，换取比存款高一倍的回报。股票和债券常常负相关：不是买多就是安全，是买对才安全。",
    how:["一半买 S&P 500 或全球大盘 ETF，一半买政府债券或大企业债券","每个月固定投入（DCA），不要看市场决定","目标前 1 年，慢慢转去保守型或 MMF","每年 rebalance 一次，调回 50/50：涨多了卖一点，跌了就补回去"],
    tip:"Rebalancing 就是帮你自动做到一件很多人做不到的事情：低买高卖。"},
  grow:{name:"成长型投资组合",r:.10,range:"8-12%",min:60,risk:"波动大",liq:"短期内不应该动",
    what:"以股票 ETF 为主：S&P 500、全球大盘，buy and hold。普通人不要去炒股票，买 ETF 大盘就好。",
    why:"五年以上才用的钱，任务是成长。股票市场过去一百年平均约 8%–12%，代价是每年 15%–25% 的波动；至少放五年、最好十年，风险是可以被时间冲淡的。",
    how:["开一个投资账户，买 S&P 500 或全球大盘 ETF","每个月自动投资，市场跌的时候不要停","目标前 2-3 年，开始转去稳健型、再转保守型"],
    tip:"投资的关键不是我要在什么时候进场，而是我全程都在市场。"},
};
const OPT_ORDER=["fd","mmf","cons","bal","grow"];
function recommend(months,type){
  if(type==="emergency") return "mmf";
  if(months<=12) return "mmf";
  if(months<36) return "cons";
  if(months<60) return "bal";
  return "grow";
}
function suit(key,months,type){
  const o=OPTS[key];
  if(type==="emergency") return key==="mmf"?"rec":key==="fd"?"ok":"no";
  if(months<o.min) return "no";
  if(key===recommend(months,type)) return "rec";
  if((key==="fd"||key==="mmf")&&months>36) return "low";
  return "ok";
}
function efMonths(S){ return S.job==="biz"||S.job==="pre"?12:(S.income&&S.income<5000?3:6); }
const QUOTES=["一拿到薪水，马上先把至少 20% 存起来，是给未来的自己的。","投资这件事一定要越早开始越轻松，越迟开始越痛苦。","真正决定你财富高度的，不是回报率，而是储蓄率。","Cut 消费是有极限的，但是提高收入却没有极限。","保本的话，不叫做投资，而是储蓄。","债券不是用来发财的，是用来守钱的。","借得到和买得起，是两件不一样的事情。","投资的关键不是我要在什么时候进场，而是我全程都在市场。","理财最难的不是没有知识，而是执行。","当你还在想今天要不要理财，系统已经帮你完成了。","一天十块钱，一个月三百，放在 10% 回报的地方，坚持下去就能成为百万富翁。","Promotion 不是省钱：一千的东西卖六百，你不是省了四百，而是多花了六百。","每一个 step 都有它的位置和顺序，不能乱跳。","投资其实就是一种习惯，和你的能力没有关系。"];

/* ================= sentence parser ================= */
const CN={零:0,〇:0,一:1,二:2,两:2,俩:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
function cnToNum(s){ if(/^[\d.]+$/.test(s)) return parseFloat(s); if(s==="半") return .5; let n=0,c=0;
  for(const ch of s){ if(ch==="十"){n+=(c||1)*10;c=0;} else if(ch==="百"){n+=(c||1)*100;c=0;} else if(ch in CN) c=CN[ch]; else return NaN; } return n+c; }
const NUM="([\\d.]+|[零〇一二两俩三四五六七八九十百]+)";
const DEST=[ // d、n = 没写几天的时候，默认几天几夜（没有就 5天4夜）；land = 不用搭飞机
  {re:/首尔|首爾|韩国|韓國|seoul|korea/i,name:"首尔",flight:1500,hotel:380,daily:250},
  {re:/釜山|busan/i,name:"釜山",flight:1400,hotel:300,daily:220},
  {re:/济州岛?|jeju/i,name:"济州",flight:1500,hotel:320,daily:230},
  {re:/东京|東京|tokyo/i,name:"东京",flight:2000,hotel:480,daily:300},
  {re:/大阪|osaka/i,name:"大阪",flight:1900,hotel:420,daily:280},{re:/京都|kyoto/i,name:"京都",flight:1900,hotel:420,daily:280},
  {re:/北海道|札幌|hokkaido/i,name:"北海道",flight:2300,hotel:450,daily:300},
  {re:/冲绳|沖繩|okinawa/i,name:"冲绳",flight:1800,hotel:400,daily:270},
  {re:/福冈|九州|fukuoka/i,name:"福冈",flight:1800,hotel:400,daily:270},
  {re:/日本|名古屋|富士山|japan/i,name:"日本",flight:2000,hotel:450,daily:300},
  {re:/台湾|台灣|台北|台中|高雄|taiwan|taipei/i,name:"台湾",flight:1300,hotel:280,daily:200},
  {re:/香港(?!脚)|hong ?kong/i,name:"香港",flight:1100,hotel:450,daily:250},
  {re:/澳门|macau|macao/i,name:"澳门",flight:1000,hotel:450,daily:250},
  {re:/曼谷|泰国|清迈|普吉|芭提雅|芭堤雅|华欣|苏梅|甲米|合艾|bangkok|thailand|phuket|chiang ?mai|krabi|hat ?yai/i,name:"泰国",flight:600,hotel:200,daily:150},
  {re:/越南|胡志明|河内|岘港|芽庄|富国岛|大叻|vietnam|hanoi|da ?nang/i,name:"越南",flight:700,hotel:180,daily:120},
  {re:/柬埔寨|吴哥窟?|金边|暹粒|cambodia|angkor|siem ?reap/i,name:"柬埔寨",flight:700,hotel:160,daily:140},
  {re:/老挝|寮国|laos/i,name:"老挝",flight:800,hotel:150,daily:130},
  {re:/菲律宾|长滩岛?|宿务|巴拉望|马尼拉|boracay|cebu|palawan|philippines|manila/i,name:"菲律宾",flight:1200,hotel:280,daily:200},
  {re:/巴厘岛?|峇里岛?|bali|印尼|印度尼西亚|雅加达|日惹|万隆|indonesia|jakarta|bandung/i,name:"巴厘岛",flight:900,hotel:250,daily:150},
  {re:/新加坡|singapore/i,name:"新加坡",flight:300,hotel:450,daily:250},
  {re:/中国|上海|北京|成都|广州|深圳|重庆|张家界|新疆|西藏|云南|丽江|大理(?!石|想|由|念|论|解)|昆明|哈尔滨|厦门|海南(?!鸡)|三亚|桂林|青岛|杭州|苏州|西安(?!全|装|排|心|静|抚)|长沙|南京|九寨沟|china/i,name:"中国",flight:1500,hotel:280,daily:200},
  {re:/马尔代夫|maldives/i,name:"马尔代夫",flight:1800,hotel:1000,daily:400},
  {re:/斯里兰卡|sri ?lanka/i,name:"斯里兰卡",flight:1500,hotel:200,daily:180,d:7,n:6},
  {re:/尼泊尔|nepal/i,name:"尼泊尔",flight:1800,hotel:150,daily:160,d:8,n:7},
  {re:/印度|\bindia\b/i,name:"印度",flight:1500,hotel:200,daily:160,d:7,n:6},
  {re:/蒙古|mongolia/i,name:"蒙古",flight:3000,hotel:250,daily:250,d:7,n:6},
  {re:/迪拜|杜拜|阿布扎比|dubai/i,name:"迪拜",flight:2500,hotel:450,daily:350},
  {re:/土耳其|伊斯坦布尔|turkey|t[uü]rkiye/i,name:"土耳其",flight:3500,hotel:350,daily:280,d:9,n:7},
  {re:/埃及|egypt/i,name:"埃及",flight:3800,hotel:300,daily:280,d:9,n:7},
  {re:/摩洛哥|morocco/i,name:"摩洛哥",flight:4500,hotel:300,daily:280,d:10,n:8},
  {re:/澳洲|澳大利亚|悉尼|墨尔本|珀斯|黄金海岸|布里斯班|塔斯马尼亚|australia|sydney|melbourne|perth|brisbane|gold ?coast|tasmania/i,name:"澳洲",flight:2800,hotel:550,daily:350,d:7,n:6},
  {re:/纽西兰|新西兰|new ?zealand/i,name:"纽西兰",flight:3500,hotel:500,daily:350,d:9,n:8},
  {re:/冰岛|iceland/i,name:"冰岛",flight:4800,hotel:800,daily:500,d:8,n:7},
  {re:/欧洲|英国|伦敦|法国|巴黎(?!世家|欧莱雅)|瑞士|意大利|罗马|德国|西班牙|巴塞罗那|希腊|葡萄牙|荷兰|捷克|奥地利|北欧|挪威|芬兰|苏格兰|europe|london|paris|italy|spain|greece|switzerland/i,name:"欧洲",flight:4500,hotel:600,daily:400,d:10,n:8},
  {re:/美国|纽约|洛杉矶|旧金山|拉斯维加斯|夏威夷|\busa\b|america|hawaii|new ?york/i,name:"美国",flight:5000,hotel:650,daily:400,d:10,n:8},
  {re:/加拿大|温哥华|多伦多|canada|vancouver|toronto/i,name:"加拿大",flight:5500,hotel:600,daily:400,d:10,n:8},
  {re:/南非|south ?africa/i,name:"南非",flight:5500,hotel:350,daily:300,d:10,n:8},
  {re:/邮轮|游轮|cruise/i,name:"邮轮",flight:200,hotel:700,daily:100,land:1,d:4,n:3},
  {re:/滑雪|\bski\b|snowboard/i,name:"滑雪",flight:2300,hotel:450,daily:450,d:6,n:5},
  {re:/云顶|genting/i,name:"云顶",flight:50,hotel:300,daily:180,land:1,d:2,n:1},
  {re:/沙巴|亚庇|仙本那|诗巴丹|sipadan|sabah|semporna|kota ?kinabalu/i,name:"沙巴",flight:400,hotel:250,daily:170},
  {re:/兰卡威|浮罗交怡|langkawi/i,name:"兰卡威",flight:300,hotel:280,daily:170,d:4,n:3},
  {re:/砂拉越|砂劳越|古晋|美里(?!程|面)|sarawak|kuching/i,name:"砂拉越",flight:300,hotel:220,daily:150,d:4,n:3},
  {re:/热浪岛|停泊岛|刁曼岛?|邦咯岛?|浪中岛|跳岛|redang|perhentian|tioman|pangkor/i,name:"海岛",flight:250,hotel:350,daily:180,land:1,d:3,n:2},
  {re:/槟城|马六甲|金马[伦仑崙]|怡保|波德申|新山|关丹|登嘉楼|瓜登|吉兰丹|太平(?!洋)|迪沙鲁|东海岸|penang|melaka|malacca|cameron|ipoh|kuantan|desaru|port ?dickson|legoland|乐高乐园|(?<=去)乐高/i,name:"国内",flight:300,hotel:250,daily:150,land:1,d:3,n:2},
  {re:/环球影城|universal studio/i,name:"环球影城",flight:300,hotel:450,daily:380,d:3,n:2},
  {re:/迪士尼|迪斯尼|disney/i,name:"迪士尼",flight:1800,hotel:450,daily:350},
];
// 去看演唱会：默认 3天2夜，加一张门票
const SHOW=/演唱会|concert|音乐节|音乐会|见面会|fan ?meet|周杰伦|五月天|林俊杰|陈奕迅|张学友|刘德华|邓紫棋|蔡依林|孙燕姿|梁静茹|薛之谦|blackpink|\btwice\b|\bbts\b|\bseventeen\b|taylor ?swift|coldplay|bruno ?mars|看.{0,6}(?:演出|话剧|音乐剧|球赛)/i, TRIP_ANY={name:"旅行",flight:1500,hotel:350,daily:250};
const placeName=(t,D)=>{ const m=D.re?t.match(D.re):null; return m&&/[一-鿿]/.test(m[0])?m[0]:D.name; };
const tripDest=t=>{ const D=DEST.find(x=>x.re.test(t))||TRIP_ANY; return SHOW.test(t)?Object.assign({},D,{tk:800,d:3,n:2}):D; };
const GADGET=[
  {re:/macbook\s*pro/i,name:"MacBook Pro",price:8000},{re:/macbook\s*air/i,name:"MacBook Air",price:5000},
  {re:/macbook/i,name:"MacBook",price:6500},{re:/iphone.*(pro|max)/i,name:"iPhone Pro",price:6000},
  {re:/iphone/i,name:"iPhone",price:4500},{re:/ipad/i,name:"iPad",price:3000},
  {re:/apple\s*watch/i,name:"Apple Watch",price:2000},{re:/airpods/i,name:"AirPods",price:1000},
  {re:/耳机|headphone|earbud/i,name:"耳机",price:1000},
  {re:/ps5|playstation/i,name:"PS5",price:2500},{re:/switch\s*2/i,name:"Switch 2",price:2500},{re:/switch/i,name:"Switch",price:1600},
  {re:/xbox/i,name:"Xbox",price:2500},{re:/steam ?deck/i,name:"Steam Deck",price:3000},
  {re:/无人机|drone|\bdji\b|大疆/i,name:"无人机",price:3500},{re:/gopro|运动相机/i,name:"运动相机",price:2000},
  {re:/显卡|\bgpu\b|\brtx/i,name:"显卡",price:4000},{re:/智能手表|运动手表|smart ?watch|garmin/i,name:"智能手表",price:1500},
  {re:/\bvr\b|quest ?[23]|智能眼镜/i,name:"VR 眼镜",price:2500},
  {re:/kindle|电子书/i,name:"Kindle",price:800},{re:/平板|tablet/i,name:"平板电脑",price:2000},
  {re:/电子琴|数码钢琴|digital piano/i,name:"电子琴",price:3000},{re:/钢琴|piano/i,name:"钢琴",price:12000},{re:/吉他|guitar/i,name:"吉他",price:1000},
  {re:/镜头/,name:"镜头",price:3500},{re:/显示器|\bmonitor\b|(?:电脑|电竞|游戏)屏幕?/i,name:"显示器",price:1000},
  {re:/相机|camera|sony|fujifilm|富士/i,name:"相机",price:6000},{re:/电脑|手提(?!包|袋)|laptop|notebook/i,name:"手提电脑",price:5000},
  {re:/手机|phone|三星|samsung/i,name:"手机",price:4000},
];
const CARS=[
  {re:/tesla|特斯拉/i,name:"Tesla",price:181000},{re:/myvi|axia|bezza|perodua/i,name:"Perodua",price:55000},
  {re:/saga|persona|x50|x70|proton/i,name:"Proton",price:80000},{re:/vios|city|yaris/i,name:"Vios / City",price:95000},
  {re:/civic|corolla/i,name:"Civic / Corolla",price:140000},{re:/byd|比亚迪/i,name:"BYD",price:130000},
  {re:/bmw|benz|奔驰|宝马|mercedes|audi|porsche|保时捷|lexus|volvo|mini ?cooper/i,name:"进口车",price:300000},
  {re:/toyota|honda|nissan|mazda|hyundai|\bkia\b|mitsubishi|subaru|chery|jaecoo|omoda|haval|peugeot|volkswagen|hilux|ford ?ranger/i,name:"这一级的车",price:130000},
];
/* 常见目标大概要多少（马来西亚，2026 年查的，只是起点，用户可以改）。
   re 认的字；no 有这些字就不算；n 名字；p 多少钱（0 = 认得名字，金额要自己填）；w 怎么来的（{数字} 会变成 RM）；m 默认几个月。
   PRE 最先认（不然会被认成买车、买房、结婚、旅行）；MID 在旅行、买房、结婚之后认；LAST 最后才认。 */
const BUYCAR=/买(?:一|新|二|手|辆|台|架|部)*车(?!位|牌|险|胎|载|贴|保)|换新?车(?!胎|轮|电|镜|灯|险|牌|匙)|新车(?!险|位)|二手车|买.{0,8}(?:车子|汽车)|车.{0,2}首期/;
const BUYHOUSE=/买(?:一|间|新|二|手)*(?:房(?!间)|屋)|买.{0,15}的房(?!间)|买.{0,8}(?:房子|屋子|condo|公寓|洋房|排屋|豪宅|house|apartment)|房.{0,4}(?:首期|头期|down ?payment)|(?:房|屋)价/i;
const WEDALL=/婚礼|婚宴|摆酒|wedding/i;
const lawFee=p=>{ const f=x=>x<=5e5?Math.max(500,x*.0125):6250+(x-5e5)*.01; return Math.round((f(p)+f(p*.9))*1.08/100)*100; }, stampFee=p=>Math.round((Math.min(p,1e5)*.01+Math.max(0,Math.min(p,5e5)-1e5)*.02+Math.max(0,Math.min(p,1e6)-5e5)*.03+Math.max(0,p-1e6)*.04+p*.9*.005)/100)*100;
const CNYS=["2027-01","2027-12","2029-01","2030-01","2030-12","2032-01","2032-12","2034-01","2035-01","2035-12"]; // 农历新年的前一个月（过年前要存好）
const cnyIn=()=>{ const d=new Date(); for(const y of CNYS){ const n=(+y.slice(0,4)-d.getFullYear())*12+(+y.slice(5)-d.getMonth()-1); if(n>=1) return n; } return 12; };
const cntOf=(t,u)=>{ const m=t.match(new RegExp("(?<![第每\\d.]\\s?)([\\d]+|[一二两三四五六七八九十]+)\\s*(?:"+u+")")), n=m?cnToNum(m[1]):1; return n>0&&n<=20?n:1; };
// 出国读书：一年学费加生活费大概多少、读几年
const abroadOf=t=>/英国|伦敦|澳洲|澳大利亚|纽西兰|新西兰|\buk\b|australia/i.test(t)?{per:180000,yrs:3}:/美国|加拿大|\busa?\b|america|canada/i.test(t)?{per:190000,yrs:4}:/新加坡|香港|singapore/i.test(t)?{per:100000,yrs:4}:/日本|韩国|japan|korea/i.test(t)?{per:70000,yrs:4}:/德国|germany/i.test(t)?{per:60000,yrs:3}:/欧洲|法国|荷兰|瑞士|爱尔兰|europe/i.test(t)?{per:100000,yrs:3}:/台湾|中国|taiwan|china/i.test(t)?{per:35000,yrs:4}:{per:150000,yrs:3};
const tvIn=t=>{ const m=t.match(/(?<!\d)(\d{2,3})\s*(?:寸|吋|inch)/i), n=m?+m[1]:55; return n<48?[43,1300]:n<53?[50,2000]:n<60?[55,2500]:n<70?[65,3500]:n<80?[75,5000]:n<92?[85,8000]:[98,12000]; };
const goldG=t=>{ const m=t.match(/([\d.]+)\s*(公斤|千克|kg\b|安士|盎司|oz\b|克|公克|grams?\b|g\b)/i), n=m?+m[1]*(/公斤|千克|kg/i.test(m[2])?1000:/安士|盎司|oz/i.test(m[2])?31.1:1):10; return n>0&&n<=5000?Math.round(n*10)/10:10; };
// 钻戒照几卡估（0.3 / 0.5 / 0.7 / 1 / 1.5 / 2 卡）
const ringOf=t=>{ const m=t.match(/(\d(?:\.\d+)?|[一二两]|半)\s*(?:卡(?!地亚)|克拉|carats?\b|ct\b)/i), c=m?cnToNum(m[1]):.5; return c<=.35?[.3,4500]:c<=.6?[.5,8000]:c<=.8?[.7,14000]:c<=1.2?[1,25000]:c<=1.7?[1.5,45000]:[2,80000]; };
const ringP=t=>ringOf(t)[1], ringW=t=>`${ringOf(t)[0]} 卡左右`, AC_U="台|架|个(?!月|星期|礼拜|半|年|人|钟|小时)|粒|间房?|房(?!子)";
const PRE=[
  {re:/打工度假|打工渡假|working ?holiday|(?:去|到)(?:澳洲|澳大利亚|纽西兰|新西兰|日本|英国|加拿大|爱尔兰).{0,4}打工/i,n:"打工度假",p:20000,m:18,w:"签证 {2400}、机票 {1800}、户口要有的 AUD 5,000 约 {14000}、头几天 {1800}"},
  {re:/留学|(?:出国|国外|海外|英国|伦敦|澳洲|澳大利亚|纽西兰|新西兰|美国|加拿大|欧洲|法国|德国|荷兰|爱尔兰|瑞士|日本|韩国|台湾|中国|香港|新加坡)[一-鿿]{0,2}(?:读(?:书|大学|硕士|博士|研|mba)|念书|念大学|升学|深造|进修|硕士|博士)/i,no:/孩子|儿子|女儿|小孩|宝宝|教育/,n:"留学基金",p:t=>abroadOf(t).per,w:"一年的学费和生活费",m:36},
  {re:/环游世界|周游世界|环游全球/,n:"环游世界",p:80000,m:60,w:"走一年"},
  {re:/(?:电单车|摩托).{0,3}(?:驾照|牌照|licen)|(?:驾照|licen[cs]e).{0,4}b2|\bb2\b/i,n:"考电单车驾照",p:900,w:"上课、学车、考试、P 牌"},
  {re:/驾照|驾驶执照|考车(?!位)|(?<!大|开|上|放|留|同|入)学车(?!位|费)|学驾|考.{0,2}p ?牌|driving/i,no:BUYCAR,n:"考驾照",p:2200,w:"上课、学车、考试、P 牌"},
  {re:/车险|车子?保险|汽车保险|路税|road ?tax/i,no:BUYCAR,n:"车险和路税",p:1800,w:"一辆普通车，一年"},
  {re:/滑板车|e-?scooter/i,n:"电动滑板车",p:2000},
  {re:/电动(?:脚踏|自行|单)车|e-?bike/i,n:"电动脚踏车",p:3500},
  {re:/公路车|road ?bike/i,n:"公路车",p:4000},
  {re:/脚踏车|脚车|自行车|(?<!电)单车|山地车|折叠车|bicycle|basikal/i,n:"脚踏车",p:1500},
  {re:/婴儿车|娃娃车|婴儿推车|stroller/i,n:"婴儿车",p:1200},
  {re:/安全座椅|car ?seat/i,n:"安全座椅",p:800},
  {re:/车位/,no:BUYHOUSE,n:"车位",p:30000,w:"condo 一个车位"},
  {re:/车牌/,no:BUYCAR,n:"车牌",p:0},
  {re:/轮胎|车胎|\btyres?\b|\btires?\b/i,no:BUYCAR,n:"换轮胎",p:1200,w:"四个，连平衡和校正"},
  {re:/修车|车子?保养|保养.{0,2}车|车.{0,4}service|换车.{0,2}电池|车.{0,3}battery/i,no:BUYCAR,n:"修车和保养",p:2000,w:"一年"},
  {re:/行车记录|dash ?cam/i,no:BUYCAR,n:"行车记录仪",p:500},
  {re:/隔热膜|隔热纸|\btint/i,no:BUYCAR,n:"隔热膜",p:1500},
  {re:/镀膜|coating/i,no:BUYCAR,n:"车子镀膜",p:1500},
  {re:/vespa/i,n:"电单车基金",p:18000,w:"Vespa，连注册和保险"},
  {re:/\by ?1[56]|rs-?x\b|rs ?150|lc ?135/i,n:"电单车基金",p:9500,w:"Y15ZR 这一级，连注册和保险"},
  {re:/电单车|摩托(?!罗拉)|\bmotor(?!ola|home|way)/i,no:/gate|电动门|马达门|水泵|pump/i,n:"电单车基金",p:6500,w:"小型电单车，连注册和保险"},
  {re:/(?:律师|legal).*(?:印花|stamp)|(?:印花|stamp).*(?:律师|legal)/i,n:"买房律师费和印花税",p:lawFee(5e5)+stampFee(5e5),w:"{500000} 的房，贷 90%",a:v=>v>=1e5?{p:lawFee(v)+stampFee(v),w:`{${v}} 的房，贷 90%`}:null},
  {re:/律师费|legal fee/i,no:/离婚|官司|诉讼|刑事|遗产|遗嘱|抚养|车祸|赔偿/,n:"买房律师费",p:lawFee(5e5),w:"{500000} 的房，买卖和贷款两份合约，贷 90%",a:v=>v>=1e5?{p:lawFee(v),w:`{${v}} 的房，买卖和贷款两份合约，贷 90%`}:null},
  {re:/印花税|stamp duty/i,n:"买房印花税",p:stampFee(5e5),w:"{500000} 的房，贷 90%；第一间房可能有减免",a:v=>v>=1e5?{p:stampFee(v),w:`{${v}} 的房，贷 90%；第一间房可能有减免`}:null},
  {re:/幼儿园|幼稚园|kindergarten|tadika/i,no:/大学|教育/,n:"幼儿园学费",p:9600,w:"每月 {800} × 12 个月"},
  {re:/托儿|安亲|taska|nursery|保姆|babysit/i,n:"托儿费",p:10200,w:"每月 {850} × 12 个月"},
  {re:/独中|独立中学/,no:/大学/,n:"独中学费",p:9000,w:"一年的学费和杂费"},
  {re:/国际学校|international school|私立(?:小学|中学|学校)/i,no:/大学/,n:"国际学校学费",p:35000,m:12,w:"一年的学费和杂费"},
  {re:/补习|tuition/i,no:/大学|university|college|degree|学院/i,n:"补习费",p:3600,w:"每月 {300} × 12 个月"},
  {re:/兴趣班|才艺班|学(?:钢琴|小提琴|大提琴|吉他|芭蕾|跳舞|舞蹈|画画|游泳|跆拳道|音乐|乐器)|(?:钢琴|音乐|舞蹈|游泳|画画)班/,n:"兴趣班",p:2400,w:"每月 {200} × 12 个月"},
  {re:/开学/,n:"开学费用",p:1500,w:"校服、书包、课本和杂费"},
  {re:/(?:(?<![女男])朋友|同事|兄弟|姐妹|姐姐|哥哥|弟弟|妹妹|亲戚|同学).{0,4}结婚|结婚(?:红包|礼物|人情)|伴郎|伴娘/,n:"结婚红包",p:800,w:"红包和礼物"},
  {re:/求婚.{0,6}(?:钻戒|戒指)|(?:钻戒|戒指).{0,6}求婚/,no:WEDALL,n:"求婚钻戒",p:ringP,w:ringW},
  {re:/钻戒|婚戒|戒指|engagement ring/i,no:WEDALL,n:"钻戒",p:ringP,w:ringW},
  {re:/求婚|proposal/i,no:WEDALL,n:"求婚",p:10000,w:"钻戒 {8000}、布置和晚餐 {2000}"},
  {re:/婚纱|婚照|pre-?wedding/i,no:WEDALL,n:"婚纱照",p:5000,w:"影楼配套"},
  {re:/四点金|金饰/,no:WEDALL,n:"四点金",p:12000,w:"大约 22 克 916 金，金价每天变"},
  {re:/聘金/,no:WEDALL,n:"聘金",p:10000,w:"看两家怎么谈"},
];
const MID=[
  {re:/试管|\bivf\b/i,n:"试管婴儿",p:25000,m:18,w:"一个疗程连药费"},
  {re:/奶粉|尿片|尿布|diaper/i,n:"奶粉和尿片",p:4800,w:"每月 {400} × 12 个月"},
  {re:/(?:宝宝|婴儿|\bbb|\bbaby)\s*(?:床|cot\b|crib)/i,n:"婴儿床",p:800},
  {re:/(?:宝宝|婴儿|bb).{0,2}用品/i,n:"宝宝用品",p:4000,w:"床、推车、奶瓶和衣服"},
  {re:/生孩子|生小孩|生宝宝|生二胎|生三胎|怀孕|待产|生\s*baby|\b(?:have|having|had|new) (?:a )?baby\b|\bbaby (?:fund|delivery|birth)\b|newborn|^\s*baby\s*$/i,n:"生孩子基金",p:25000,m:12,w:"产检和私人医院生产 {13000}、坐月子 {8000}、宝宝用品 {4000}"},
  {re:/月嫂|陪月/,n:"坐月子",p:8000,w:"请月嫂 28 天"},
  {re:/月子|confinement/i,n:"坐月子",p:14000,w:"月子中心 28 天"},
  {re:/搬出|自己住|独立生活/,n:"搬出去住",p:10000,w:"租房押金 {4200}、基本家具家电 {5000}、搬家和杂费"},
  {re:/租房|租屋|租.{0,3}(?:condo|公寓|房间|房子|屋子)|押金|rental/i,n:"租房押金",p:4200,w:"月租 {1200}：2 个月押金、半个月水电押金、先付 1 个月",a:(v,t)=>/月租|租金|一个月|每月/.test(t)?{p:v*3.5,w:`月租 {${v}}：2 个月押金、半个月水电押金、先付 1 个月`}:null},
  {re:/搬家|搬屋|搬新家/,n:"搬家",p:1500,w:"罗厘、工人和杂费"},
  {re:/油漆|刷墙|粉刷/,n:"刷油漆",p:5000,w:"一间排屋"},
  {re:/屋顶|漏水|\broof/i,n:"修屋顶",p:5000,w:"补漏和做防水"},
  {re:/太阳能|\bsolar/i,n:"太阳能板",p:22000,m:24,w:"大约 10 片"},
  {re:/(?:家具|家私).*(?:家电|电器)|(?:家电|电器).*(?:家具|家私)/,n:"家具和家电",p:16000},
  {re:/家具|家私/,n:"家具",p:10000,w:"沙发、床、餐桌、衣柜"},
  {re:/家电|电器/,n:"家电",p:6000,w:"冰箱、洗衣机、电视"},
  {re:/洗衣机.*冰箱|冰箱.*洗衣机/,n:"洗衣机和冰箱",p:3500},
  {re:/洗衣机|washing machine/i,n:"洗衣机",p:1500},
  {re:/冰箱|冰橱|fridge/i,n:"冰箱",p:2000},
  {re:/吹风机|风筒|hair ?dryer|airwrap/i,n:"吹风机",p:t=>/dyson|戴森|airwrap/i.test(t)?1900:200},
  {re:/烘干机|\bdryer/i,n:"烘干机",p:2500},
  {re:/洗碗机|dishwasher/i,n:"洗碗机",p:2500},
  {re:/(?:洗|修|清洗|保养).{0,4}(?:冷气|空调|air ?con)|(?:冷气|空调|air ?con\w*).{0,3}(?:service|清洗|保养|维修)/i,n:"洗冷气",p:t=>150*cntOf(t,AC_U),w:"一台 {150}"},
  {re:/冷气|空调|air ?con|aircond/i,n:"冷气",p:t=>1800*cntOf(t,AC_U),w:t=>(cntOf(t,AC_U)>1?cntOf(t,AC_U)+" 台，":"")+"一台 {1800}，1 匹变频，连安装"},
  {re:/cctv|闭路电视|监控|摄像头/i,n:"CCTV",p:1500,w:"4 个镜头，连安装"},
  {re:/电视|\btv\b/i,n:"电视",p:t=>tvIn(t)[1],w:t=>tvIn(t)[0]+" 寸"},
  {re:/橱柜|厨柜|厨房.{0,2}柜|kitchen cabinet/i,n:"橱柜",p:12000,w:"一个小厨房"},
  {re:/电动门|auto ?gate/i,n:"电动门",p:2500,w:"马达和安装，不连大门"},
  {re:/热水器|water heater/i,n:"热水器",p:800,w:"一个，连安装"},
  {re:/空气净化|空气清新|air purifier/i,n:"空气净化器",p:1500},
  {re:/风扇|吊扇|ceiling fan/i,n:"风扇",p:500},
  {re:/微波炉|microwave/i,n:"微波炉",p:400},
  {re:/烤箱|烤炉|\boven\b/i,n:"烤箱",p:800},
  {re:/窗帘|curtain/i,n:"窗帘",p:3000,w:"一间排屋"},
  {re:/沙发|\bsofa/i,n:"沙发",p:3000},
  {re:/床褥|床垫|mattress/i,n:"床褥",p:2500,w:"Queen size"},
  {re:/餐桌/,n:"餐桌",p:2000},
  {re:/衣柜|衣橱|wardrobe/i,n:"衣柜",p:4000},
  {re:/人体工学椅|电脑椅|电竞椅|办公椅/,n:"椅子",p:1500},
  {re:/电脑桌|书桌|升降桌/,n:"书桌",p:1200},
  {re:/扫地机|robot vacuum/i,n:"扫地机器人",p:2000},
  {re:/吸尘|vacuum|dyson/i,n:"吸尘机",p:2000},
  {re:/咖啡机|espresso/i,n:"咖啡机",p:3000},
  {re:/净水|滤水|water filter|coway/i,n:"净水器",p:3000},
  {re:/按摩椅/,n:"按摩椅",p:8000},
  {re:/气炸锅|空气炸锅|air ?fryer/i,n:"气炸锅",p:400},
  {re:/女佣|佣人|\bmaid\b/i,n:"请女佣",p:16000,m:12,w:"中介配套和手续"},
  {re:/\bacca\b/i,n:"考 ACCA",p:30000,m:36,w:"学费和全部考试费"},
  {re:/\bcfa\b/i,n:"考 CFA",p:20000,m:36,w:"三级的报名和考试费"},
  {re:/雅思|ielts|托福|toefl/i,n:"语言考试",p:1000,w:"报名费"},
  {re:/(?:学|上|读)(?:日|韩|法|德|泰|英|西班牙|意大利|俄|葡萄牙|阿拉伯|印尼|广东)(?:文|语|话)|日语|韩语|法语|德语|语言班/,n:"语言班",p:2000,w:"大约两级课程"},
  {re:/潜水|\bpadi\b|freediv/i,n:"学潜水",p:2000,w:"Open Water 课程，连吃住"},
  {re:/博士|\bphd\b/i,n:"进修基金",p:40000,m:36,w:"私立大学的博士学费"},
  {re:/\bmba\b|硕士|\bmasters?\b/i,n:"进修基金",p:30000,m:24,w:"私立大学的硕士学费"},
  {re:/进修|在职|考证/,n:"进修基金",p:0},
  {re:/双眼皮/,n:"割双眼皮",p:5000,w:"手术费，连麻醉和药"},
  {re:/近视|lasik|激光矫视/i,n:"近视激光",p:10000,w:"两只眼睛"},
  {re:/植牙|种牙/,n:"植牙",p:t=>7000*cntOf(t,"颗|粒|只"),w:t=>cntOf(t,"颗|粒|只")>1?`${cntOf(t,"颗|粒|只")} 颗，一颗 {7000}`:"一颗"},
  {re:/假牙/,n:"假牙",p:2500},
  {re:/隐形牙套|隐适美|invisalign/i,n:"整牙基金",p:13000,w:"隐形牙套"},
  {re:/整牙|牙套|矫正|箍牙|braces/i,n:"整牙基金",p:6500,w:"金属牙套"},
  {re:/洗牙/,n:"洗牙",p:150},
  {re:/补牙|看牙|牙医/,n:"看牙",p:800},
  {re:/(?<!智能|vr|vr )眼镜(?!蛇|店)/i,n:"眼镜",p:600},
  {re:/助听器/,n:"助听器",p:5000},
  {re:/隆鼻/,n:"隆鼻",p:15000},
  {re:/植发/,n:"植发",p:15000},
  {re:/医美|整容|整形|水光针|肉毒|botox|玻尿酸|filler/i,n:"医美",p:5000},
  {re:/纹眉|雾眉/,n:"纹眉",p:800},
  {re:/体检|身体检查|health screening|medical check/i,n:"身体检查",p:1000},
  {re:/私人教练|personal trainer/i,n:"私人教练",p:3600,w:"每月 {300} × 12 个月"},
  {re:/跑步机|treadmill/i,n:"跑步机",p:2500},
  {re:/健身|\bgym\b/i,n:"健身房会员",p:1800,w:"每月 {150} × 12 个月"},
  {re:/瑜伽|瑜珈|普拉提|pilates|yoga/i,n:"瑜伽课",p:2400,w:"每月 {200} × 12 个月"},
  {re:/rolex|劳力士/i,n:"Rolex 手表",p:40000,m:36,w:"Datejust 大约这个价"},
  {re:/omega|欧米茄/i,n:"Omega 手表",p:28000,m:36},
  {re:/tudor|帝舵/i,n:"Tudor 手表",p:18000,m:24},
  {re:/cartier|卡地亚/i,n:"Cartier 手表",p:25000,m:36},
  {re:/longines|浪琴/i,n:"Longines 手表",p:9000},
  {re:/seiko|精工|citizen(?=.{0,3}表)/i,n:"手表",p:1500},
  {re:/casio|卡西欧|g-?shock/i,n:"手表",p:500},
  {re:/(?<!智能|运动)手表|名表|瑞士表/,n:"手表",p:3000},
  {re:/chanel|香奈儿/i,n:"Chanel 包",p:45000,m:36},
  {re:/\blv\b|louis ?vuitton|gucci|prada|\bdior\b|celine|\bysl\b|巴黎世家|balenciaga|\bfendi\b|loewe|名牌包/i,n:"名牌包",p:10000},
  {re:/\bcoach\b|kate spade|michael kors/i,n:"包包",p:2500},
  {re:/包包|手袋|手提包|handbag/i,n:"包包",p:2000},
  {re:/项链|手链|耳环|首饰|珠宝/,n:"首饰",p:3000},
  {re:/黄金(?!海岸|周)|金条|金币/,n:"黄金",p:t=>540*goldG(t),w:t=>goldG(t)+" 克，金价每天变",flat:1},
  {re:/香水|perfume/i,n:"香水",p:500},
  {re:/乐高(?!乐园)|\blego\b/i,no:/去乐高/,n:"乐高",p:800},
  {re:/labubu|泡泡玛特|盲盒|手办/i,n:"公仔",p:300},
  {re:/看.{0,6}(?:球赛|比赛|足球|世界杯|\bf1\b)/i,n:"看球赛",p:500,w:"门票、交通和吃"},
  {re:/看.{0,6}(?:话剧|音乐剧|舞台剧|表演|演出)/,n:"看表演",p:500,w:"门票、交通和吃"},
  {re:SHOW,n:"演唱会",p:t=>1000*cntOf(t,"张"),w:t=>(cntOf(t,"张")>1?`${cntOf(t,"张")} 张，一张 {1000}，`:"")+"门票、交通和吃"},
  {re:/神山|京那巴鲁|kinabalu/i,n:"爬神山",p:2800,w:"登山配套 {1700}、机票 {400}、前后两晚住和吃 {700}"},
  {re:/露营|camping/i,n:"露营",p:1500,w:"帐篷和基本装备"},
  {re:/兽医|宠物医院|\bvet\b/i,n:"宠物看医生",p:800},
  {re:/绝育|(?:猫|狗|宠物).{0,4}结扎/,n:"宠物结扎",p:400},
  {re:/养狗|狗狗|小狗|斗牛犬|法斗|牧羊犬|贵宾犬|柯基|柴犬|哈士奇|金毛|拉布拉多/,n:"宠物基金",p:6000,w:"养狗第一年：打针、结扎、狗粮和用品"},
  {re:/宠物|养猫|猫咪|小猫|短毛猫|布偶猫|蓝猫|波斯猫|缅因猫/,n:"宠物基金",p:5000,w:"养猫第一年：打针、结扎、猫粮和用品"},
  {re:/(?:(?<!离|公|打|分|展|召|避|拉|推|张|放|揭|解)开(?!车|心|始|学|会|放|工|户|销|支|发|通|生|派)|经营|创立|创办|顶下?|盘下?|投资|合伙|加盟|自己的|拥有)[^去到住订吃]{0,8}(?:咖啡(?:店|馆|厅)|\bcafe\b|餐厅|餐馆|奶茶店)|(?:咖啡(?:店|馆|厅)|\bcafe\b|餐厅|餐馆|奶茶店).{0,4}(?:本钱|创业|生意|启动|开业|加盟|开张)|^\s*(?:一间|小)?(?:咖啡(?:店|馆|厅)|cafe|餐厅|餐馆|奶茶店)(?:基金)?\s*$|(?:open|start|run|own)\w* (?:a |my )?(?:small )?(?:cafe|restaurant)/i,n:"开店基金",p:100000,m:36,w:"小店：装修、设备、头几个月的开销"},
  {re:/餐车|food ?truck/i,n:"餐车",p:60000,m:36},
  {re:/摆摊|摊位|(?:摆|做|开|卖).{0,4}夜市|夜市.{0,3}(?:摆|档|生意|卖)|开档/,n:"摆摊本钱",p:8000,w:"档口、器材、头几批货"},
  {re:/网店|网上开店|电商|代购|tiktok ?shop/i,n:"网店本钱",p:5000,w:"头几批货和广告"},
  {re:/小生意|小本生意|小买卖/,n:"小生意本钱",p:10000,w:"头几批货、器材和宣传"},
  {re:/(?<!离|公|打|分|展|召|避|拉|推|张|放|揭|解)开(?!车|学|刀|始|心|会|放|工|户|销|支|发|通|生)[^去到住订吃逛]{1,8}(?:店|铺)(?!长|员)/,n:"开店基金",p:80000,m:36,w:"小店：装修、设备、押金和头几个月的开销"},
];
const LAST=[
  {re:/第一桶金/,n:"第一桶金",p:100000,m:60,w:"第一个十万",flat:1},
  {re:/创业|开店|做生意|开公司/,n:"创业基金",p:0},
  {re:/过年|新年|农历年|(?<!(?:爸|妈|父母|长辈|公|婆).{0,2})红包(?!车)|\bcny\b/i,no:/满月|弥月|生日|寿/,n:"过年基金",p:2000,w:"红包、新衣和年货，过年前存好",m:cnyIn},
  {re:/保险|医药卡|medical card|insurance/i,n:"保险金",p:3600,w:"每月 {300} × 12 个月"},
  {re:/手术|开刀/,n:"手术费",p:0},
  {re:/住院|医药费|医疗费|看病|看医生/,n:"医药费",p:0},
  {re:/gap ?year|辞职|裸辞|休息(?:一|半)年/i,n:"休息基金",p:t=>(S.expense>0?S.expense:2500)*(/半年/.test(t)?6:12),w:t=>`每月 {${S.expense>0?S.expense:2500}} × ${/半年/.test(t)?6:12} 个月`,m:12},
  {re:/生日|庆生|birthday/i,n:"生日",p:1000,w:"礼物和吃饭"},
  {re:/满月|周岁|百日宴|抓周/,n:"满月酒",p:5000,w:"大约 3 桌"},
  {re:/礼物|情人节|纪念日|\bgift/i,n:"礼物",p:800},
  {re:/孝敬|给家里|(?:给|养|奉养|照顾)(?:爸|妈|父|母)|(?:爸妈|父母).{0,4}(?:养老|家用|零用|的钱)/,n:"给父母的钱",p:6000,w:"每月 {500} × 12 个月"},
];
const cmIn=(L,t)=>L.find(x=>x.re.test(t)&&!(x.no&&x.no.test(t)))||null;
const commonOf=t=>cmIn(PRE,t)||cmIn(MID,t)||cmIn(LAST,t);
// 装修：写了哪一间，就照那几间估
const ROOMS=[[/厨房|kitchen/i,"厨房",25000],[/厕所|浴室|冲凉房|bathroom|toilet/i,"厕所",12000],[/客厅|living/i,"客厅",15000],[/睡房|卧室|(?<!厨)房间|bedroom/i,"房间",10000]];
const roomsOf=t=>ROOMS.filter(x=>x[0].test(t));
// 型号里的数字不是钱：RTX 4090、RS150、Vespa 150、Peugeot 3008、4K 电视
const MODEL=/\b(?:rtx|gtx|rx)\s*-?\s*\d{3,4}|\b(?:y|rs-?x?|lc|ex|cbr|mt|nmax|xmax|nvx|ninja|duke|vespa(?:\s+[a-z]+)?)\s*-?\s*\d{2,3}(?![\d,.]|\s*(?:k\b|千|万|块|令吉))|\b(?:peugeot|bmw|benz|mercedes|audi|porsche)\s*[a-z]{0,3}\s*\d{2,4}(?![\d,]|\s*(?:k\b|千|万|块|令吉|mil))[a-z]{0,2}|\b[248]k(?=\s*(?:电视|tv|smart|oled|qled|led|显示|屏|monitor|uhd|高清|摄|相机|camera|投影))|(?<=(?:电视|\btv|屏幕|显示器|monitor|投影机?)\s*)[248]k(?![a-z\d])/ig;
function parseAmount(t){ t=t.replace(MODEL," ").replace(/myr\s*(?=\d)/ig,"RM");
  const mult=u=>!u?1:/百万|mil|^m$/i.test(u)?1e6:/万/.test(u)?10000:/k|千/i.test(u)?1000:/百/.test(u)?100:1;
  const tail=(m,i)=>{ const u=mult(m[i]), s=t.slice(m.index+m[0].length), a=u===10000?s.match(/^\s*(\d(?:\.\d+)?)\s*千/):null; if(a) return +a[1]*1000; // 1万2千
    const b=(u===1e4||u===1000)&&!/k/i.test(m[i])?s.match(/^\s*([1-9])(?![\d.,])(?!\s*(?:年|个|月|天|日|夜|晚|人|位|岁|号|折|成|%|间|套|台|架|张|桌|围|席|次|样|克|点|周|寸|星期|礼拜))/):null; return b?+b[1]*u/10:0; }; // 2万5
  let m=t.match(/rm\s*([\d,]+(?:\.\d+)?)\s*(k(?![a-z])|千|百万|百(?![日货分岁年天合])|万(?!圣)|mil(?:lion)?(?![a-z])|m(?![a-z]))?/i); if(m) return parseFloat(m[1].replace(/,/g,""))*mult(m[2])+(m[2]?tail(m,2):0);
  m=t.match(/([\d,]+(?:\.\d+)?)\s*(k|千|百万|百(?![日货分岁年天合])|万(?!圣)|mil(?:lion)?)(?![a-z])/i); if(m) return parseFloat(m[1].replace(/,/g,""))*mult(m[2])+tail(m,2);
  m=t.match(/(?<![A-Za-z\d,.]|[A-Za-z]-)([\d,]{3,}(?:\.\d+)?)(?![\d,.])(?!(?!ringgit|rm\b|myr|per\b|each\b)[a-z])(?!\s*(?:年(?![底尾初中货终薪费])|个|月(?![底子饼嫂薪费租])|天(?!津)|岁|人(?![体民生寿工参])|位|口(?!红)|夜(?!市|店)|晚(?![餐宴会饭])|桌|围|席(?!梦)|寸|台(?![湾北中南东])|克(?!罗)|尺|周(?!年|末)|星期|礼拜|步|公里|次|题|平(?![板安时])|张(?!家)|粒|颗|匹|瓦|gb|tb|cc|km|kg|hp|hz|fps|mah|ml|sq ?ft|mm|cm|pax|g\b|w\b|[dn]\b|months?\b|mths?\b|years?\b|yrs?\b|days?\b))\s*(块|令吉|ringgit|元)?/i); if(m&&!/^20\d\d$/.test(m[1])) return parseFloat(m[1].replace(/,/g,"")); // 「100年后」的 100 不是金额
  m=t.match(/(?<![A-Za-z\d,.])(\d{1,2}(?:\.\d+)?)\s*(?:块|令吉|ringgit|元)/i); if(m&&+m[1]>=1&&!/每天|每日|天天|每周/.test(t.slice(0,m.index))) return +m[1]; // 「礼物 80 块」
  // 中文数字：两万五、一万二千、三千五、两百五十块（「两万五年后」的五是五年，不是两万五）
  for(const c of t.matchAll(/(?:[一二两三四五六七八九十]|百(?=万))[零〇一二两三四五六七八九十百千万]*/g)){ let s=c[0]; const rest=t.slice(c.index+s.length).trim(), cnt=/^(?:年(?![底尾初中货])|月(?![底尾初中])|周(?!末)|[个天日夜晚人位岁号折成间套台架张桌围席次样克点步])/.test(rest);
    if(cnt&&/[一二两三四五六七八九]$/.test(s)&&/[千万]/.test(s)) s=s.slice(0,-1); else if(cnt) continue;
    if(/[千万]/.test(s)||(/[百十]/.test(s)&&(/^(?:块|令吉|元)/.test(rest)||(/百/.test(s)&&/(?:存|要|rm)\s*$/i.test(t.slice(0,c.index)))))){ const n=cnNum(s); if(n>0) return n; } }
  return null;
}
// 期限最长 40 年（480 个月，跟截止日期的选项一样）；写了已经过去的年份，PARSE_NOTE 记下来，估算那里会提醒
const MAXM=480; let PARSE_NOTE="";
function parseMonths(t){ PARSE_NOTE=""; const n=parseMonths0(t); if(n!=null&&n>MAXM){ PARSE_NOTE="far"; return MAXM; } return n; }
function parseMonths0(t){
  const d=new Date(), Y=d.getFullYear(), M=d.getMonth()+1; let m;
  const ym=(y,mo)=>{ const n=(y-Y)*12+mo-M; if(n<1){ PARSE_NOTE="past"; return null; } return n; };
  m=t.match(/(?<!\d)(?<!rm\s?)(20[2-9]\d)\s*[-\/]\s*(1[0-2]|0?[1-9])(?!\d)/i); if(m) return ym(+m[1],+m[2]);       // 2027-06、2027/6
  m=t.match(/(?<!\d)(1[0-2]|0?[1-9])\s*[-\/]\s*(20[2-9]\d)(?!\d)/); if(m) return ym(+m[2],+m[1]);       // 6/2027
  m=t.match(/(20\d\d)\s*年\s*(?:(\d{1,2})\s*月|(年?[底尾]|年?中|年?初))?/); if(m){ const mo=m[2]?+m[2]:m[3]?(/[底尾]/.test(m[3])?12:/中/.test(m[3])?6:1):+m[1]===Y?12:M, n=(+m[1]-Y)*12+mo-M; if(n<1){ if(+m[1]===Y&&mo===M) return 1; PARSE_NOTE="past"; return null; } return n; }
  if(/下个?月/.test(t)) return 1;
  m=t.match(new RegExp(NUM+"\\s*个半月")); if(m){const n=cnToNum(m[1]); if(!isNaN(n)) return Math.max(1,Math.round(n+.5));}
  if(/半个月/.test(t)) return 1;
  m=t.match(/(?<![\d.])(\d{1,2})\s*(?:years?|yrs?)\s*(?:and\s*)?(\d{1,2})\s*(?:months?|mths?)\b/i); if(m&&+m[2]<12) return Math.max(1,+m[1]*12+(+m[2])); // 1 year 3 months
  m=t.match(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*(months?|mths?|years?|yrs?)\b/i); if(m) return Math.max(1,Math.round(+m[1]*(/^m/i.test(m[2])?1:12)));
  m=t.match(new RegExp("(?<![每\\d.]\\s?)"+NUM+"\\s*年\\s*(?:零|又)?\\s*"+NUM+"\\s*个月")); if(m&&!/^20\d\d$/.test(m[1])){const a=cnToNum(m[1]), b=cnToNum(m[2]); if(!isNaN(a)&&!isNaN(b)&&b<12) return Math.max(1,Math.round(a*12+b));} // 「1年3个月」「两年零六个月」
  m=t.match(new RegExp("(?<![每\\d.]\\s?)"+NUM+"\\s*个月")); if(m){const n=cnToNum(m[1]); if(!isNaN(n)) return Math.max(1,Math.round(n));}
  m=t.match(new RegExp("(?<![每\\d.]\\s?)"+NUM+"\\s*个?(?:星期|礼拜|周)(?![末年岁])")); if(m){const n=cnToNum(m[1]); if(!isNaN(n)) return Math.max(1,Math.round(n/4.345));}
  m=t.match(new RegExp(NUM+"\\s*年(?![底尾初中级货轻])(半)?")); if(m&&!/^20\d\d$/.test(m[1])){const n=cnToNum(m[1]); if(!isNaN(n)) return Math.max(1,Math.round((n+(m[2]?.5:0))*12));}
  if(/半年/.test(t)) return 6;
  m=t.match(/(今年|明年|后年)?\s*的?\s*(?<![每个这上下第十\d.])(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])\s*月(?!子|薪|租|费|供|付|入|票|卡|嫂|经|饼|光|亮|考|刊|老|天)\s*(底|尾)?/); // 「六月去日本」「明年 6 月前」
  if(m){ const n=({明年:12,后年:24}[m[1]]||0)+cnToNum(m[2])-M; return n>0?n:m[1]==="今年"||(n===0&&m[3])?1:m[1]?Math.max(1,n):n+12; }
  m=t.match(/(明|后)年\s*(年?[底尾]|年?中|年?初)/); if(m) return (m[1]==="明"?0:12)+(12-M)+(/[底尾]/.test(m[2])?12:/中/.test(m[2])?6:1);
  if(/明年/.test(t)) return 12;
  if(/后年/.test(t)) return 24;
  if(/过年|农历年|农历新年|华人新年|\bcny\b/i.test(t)) return cnyIn();
  if(/圣诞|christmas|xmas/i.test(t)) return 12-M||12;
  m=t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?,?\s*(20\d\d)?/i); // Dec 2027
  if(m){ const mo=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(m[1].slice(0,3).toLowerCase())+1; if(m[2]) return ym(+m[2],mo); const n=mo-M; return n>0?n:n+12; }
  if(/next year/i.test(t)) return 12;
  if(/end of (?:the |this )?year|year[ -]?end/i.test(t)) return Math.max(1,12-M);
  if(/今年(?!\s*(?:\d+|[一二三四五六七八九十]+)\s*岁)|年底|年尾/.test(t)) return Math.max(1,12-M);
  return null;
}
// 「每个月存 RM300」「每周 50 块」「每天存十块」：数字是每个月（每周、每天）的，不是总共要的。回传 {u 单位, a 写的数字, v 一个月多少, save 有没有写「存」, rest 拿掉这一段以后的句子}
function rateOf(t){
  const m=t.match(/(每个?月|一个月(?!后|内|之|以|里|前|左右|多|半)|每个?(?:星期|礼拜)|每周|每天|每日|天天)\s*(?:都|要|想|可以|能|会|固定|大概|大约|最多|至少|只|先|就|来|付|交|缴|补习费?|保险费?|保费|会员费|月费|托儿费|奶粉钱?|尿片钱?|费用|给(?:爸妈|父母|家里|妈妈|爸爸|爸|妈))*\s*(存|放|储蓄|攒|省)?(?:下|够|到|入|进|起来)*\s*(rm\s*)?([\d,]+(?:\.\d+)?\s*(?:k(?![a-z])|千|万|百)?(?:(?<=[千万])\s*[1-9](?![\d.,])(?!\s*(?:年|个|月|天|周|次|人|岁)))?|[一二两三四五六七八九十][零〇一二两三四五六七八九十百千万]*)(?:\s*[-~–到至]\s*(?:rm\s*)?[\d,]{2,}(?!\s*岁|\d))?\s*(块钱?|令吉|元|ringgit)?\s*(?:来)?(存|储蓄|攒)?/i);
  if(!m||/(?:开销|花费|支出|生活费|花|收入|薪水|工资|人工|薪)(?:大概|大约|是)?\s*$/.test(t.slice(0,m.index))) return null; const a=/\d/.test(m[4])?parseAmount("RM"+m[4].replace(/\s+/g,"")):cnNum(m[4]), u=/月/.test(m[1])?"月":/天|日/.test(m[1])?"天":"周", tail=t.slice(m.index+m[0].length).trim();
  if(!(a>=1)||(!m[5]&&/^(?:年|个|天|次|人|号|日|%|步|堂|节|杯|餐|公里|km|kg|克|本|页|小时|分钟|点|月)/i.test(tail))) return null;
  if(!(m[2]||m[3]||m[5]||m[6])&&a<(u==="月"?50:u==="周"?10:1e9)) return null;
  return {u,a,v:u==="月"?a:a*(u==="天"?365:52)/12,save:!!(m[2]||m[6]),rest:t.slice(0,m.index)+" "+t.slice(m.index+m[0].length)};
}
const rateTxt=(R,n)=>R.u==="月"?`每月 ${rm(R.a)} × ${n} 个月`:`每${R.u} ${rm(R.a)}，存 ${n} 个月`;
const dpAmt=t=>{ const m=t.match(/(?:首期|头期|down ?payment)\s*(?:大概|大约|要|是|付|够|存)?\s*((?:rm\s*)?[\d,]+(?:\.\d+)?\s*(?:k(?![a-z])|千|百|万)?(?:(?<=[千万])\s*[1-9](?![\d.,]))?|[一二两三四五六七八九十][零〇一二两三四五六七八九十百千万]*[百千万][一二三四五六七八九]?)(?!\s*(?:%|成|\d|,|年|个|月))/i); if(!m) return 0; const v=/\d/.test(m[1])?parseAmount(/rm/i.test(m[1])?m[1]:"RM"+m[1]):cnNum(m[1]); return v>=100?v:0; };
const DP_TXT=/首期|头期|down ?payment/i, PRICE_TXT=/房价|车价|屋价|售价|价钱|(?:\d|[万千百k])\s*(?:块|令吉)?\s*的(?!首期|头期).{0,6}(?:房|屋|公寓|排屋|condo|车|myvi|axia|bezza|saga|persona|x50|x70|vios|city|civic)/i;
// 「存 3 万买车」：3 万是要存的钱，不是车价
const saveAmt=(t,a)=>{ const m=t.match(/(?:存|攒|储蓄|凑|准备)(?:够|到|下|满)?\s*((?:rm\s*)?[\d,]+(?:\.\d+)?\s*(?:k(?![a-z])|千|百万|百|万|mil(?:lion)?)?(?:(?<=[千万])\s*[1-9](?![\d.,]))?|[一二两三四五六七八九十][零〇一二两三四五六七八九十百千万]*)/i); if(!m||!(a>0)) return false; const v=/\d/.test(m[1])?parseAmount(/rm/i.test(m[1])?m[1]:"RM"+m[1]):cnNum(m[1]); return Math.abs(v-a)<1; };
// 「每人 3000」「一桌 1800」
const eachOf=(t,u)=>{ const m=t.match(new RegExp("(?:每一?|一)(?:个)?(?:"+u+")[^\\d一二两三四五六七八九十年月天]{0,4}(?:rm\\s*)?([\\d,]+(?:\\.\\d+)?\\s*(?:k(?![a-z])|千|万)?|[一二两三四五六七八九十][零〇一二两三四五六七八九十百千万]*[百千万][一二三四五六七八九]?)(?!\\s*(?:个|位|人|天|夜|晚))","i")); if(!m) return null; const v=/\d/.test(m[1])?parseAmount("RM"+m[1].replace(/\s+/g,"")):cnNum(m[1]); return v>=100?{v,rest:t.replace(m[0]," ")}:null; };
function parsePeople(t,old){
  let m=t.match(new RegExp("一家"+NUM+"口")); if(m) return cnToNum(m[1]);
  m=t.match(new RegExp(NUM+"\\s*(个人|人|位)")); if(m){const n=cnToNum(m[1]); if(n>0&&n<30) return n;}
  if(old) return /女朋友|男朋友|女友|男友|老婆|老公|太太|先生|另一半|伴侣|情侣|夫妻|两个人|蜜月|honeymoon/i.test(t)?2:/全家|家人|一家|爸妈|父母/.test(t)?4:1;
  if(/全家|家人|一家/.test(t)) return 4;
  if(/(?:送|请|让).{0,3}(?:爸妈|父母).{0,3}(?:去|旅)/.test(t)) return 2; // 爸妈自己去
  let n=/女朋友|男朋友|女友|男友|老婆|老公|太太|先生|另一半|伴侣|情侣|夫妻|两个人|蜜月|honeymoon/i.test(t)?2:1;
  if(/爸妈|父母/.test(t)) n+=2; else if(/(?:带|陪|跟|和).{0,4}(?:妈|爸|婆婆|外婆|奶奶|爷爷|外公|公公)/.test(t)) n+=1;
  if(/(?:带|陪|跟|和).{0,6}(?:孩子|小孩|儿子|女儿|宝宝)/.test(t)){ const k=t.match(/(\d{1,2}|[一两二三四五六])\s*个?(?:孩子|小孩|儿子|女儿|宝宝)/), c=k?cnToNum(k[1]):1; n+=c>=1&&c<=9?c:1; }
  return n;
}
function parseDays(t,D){
  let m=t.match(new RegExp(NUM+"\\s*天\\s*"+NUM+"\\s*[夜晚]")); if(m) return {days:cnToNum(m[1]),nights:cnToNum(m[2])};
  m=t.match(/(\d+)\s*[dD]\s*(\d+)\s*[nN]/); if(m) return {days:+m[1],nights:+m[2]};
  m=t.match(new RegExp(NUM+"\\s*天")); if(m){const d=cnToNum(m[1]); return {days:d,nights:Math.max(1,d-1)};}
  m=t.match(new RegExp(NUM+"\\s*[夜晚]")); if(m){const n=cnToNum(m[1]); return {days:n+1,nights:n};}
  return D&&D.d?{days:D.d,nights:D.n}:{days:5,nights:4};
}
// 「去欧洲两个星期」「去日本半个月」是玩多久，不是几个星期后（写「后、内、前」才是）
function tripLen(t){ const m=t.match(/(?:去|玩|旅行|旅游|游|trip|travel)[^，,。;；]{0,12}?(?:([\d.]+|[一二两三四五六七八九十]+)\s*(个?(?:星期|礼拜)|周(?![末年岁边])|个月)|(半个月))(?!\s*(?:后|内|之|以|里|前|半))/i); if(!m) return null;
  const d=m[3]?15:Math.round(cnToNum(m[1])*(/月/.test(m[2])?30:7)); return d>=2&&d<=90?{days:d,nights:d-1,rest:t.replace(m[3]||m[0].slice(m[0].indexOf(m[1])),"  ")}:null; }
const ADULT_STUDY=/mba|硕士|博士|进修|在职|考证/i;
const EF_N=/([\d.]+|[一二两三四五六七八九十]+)\s*个月的?(?:开销|生活费|花费|开支|支出|薪水|工资|救命|紧急|应急|预备|备用)|(半年|一年)的?(?:开销|生活费|花费|开支|支出|救命|紧急|应急|预备|备用)/, EF_N2=/(?:救命钱|救命的钱|预备金|备用金|应急金)\s*([\d.]+|[一二两三四五六七八九十]+)\s*个月(?!\s*(?:内|后|之|以|里|存|要|达|搞|就))/;
function detectType(t){
  if(cmIn(PRE,t)) return "other";
  if(ADULT_STUDY.test(t)) return "other";
  if(/退休|retire|财务自由|财富自由/i.test(t)) return "retire";
  if(/教育|学费|大学|读书|医科|留学/.test(t)) return "education";
  if(/蜜月|旅行|旅游|度假|自由行|自驾|去.{0,8}玩|trip|travel|holiday|vacation/i.test(t)||(DEST.some(d=>d.re.test(t))&&/[天夜晚]|去/.test(t))) return "travel";
  if(/结婚|婚礼|婚宴|摆酒|wedding/i.test(t)) return "wedding";
  if(BUYHOUSE.test(t)) return "house";
  if(/装修|翻新|renovat/i.test(t)) return "renovation";
  if(cmIn(MID,t)) return "other";
  if(/房子|房产|condo|豪宅|洋房|排屋|公寓|house|apartment|bungalow|terrace/i.test(t)) return "house";
  if(/买车|换车|新车|车子|(?<!火|电|单|脚踏)车|car\b/i.test(t)||CARS.some(c=>c.re.test(t))) return "car";
  if(GADGET.some(g=>g.re.test(t))) return "gadget";
  if(/救命钱|救命的钱|紧急|应急|预备金|备用金|emergency/i.test(t)||EF_N.test(t)) return "emergency";
  if(!cmIn(LAST,t)&&placeTrip(t)) return "travel"; // 「冰岛看极光」「京都赏枫」
  return "other";
}
// 只写了地方（没有「去」、没有几天）：看起来像去玩才算旅行；「瑞士表」「日本料理」「加拿大 PR」不算
const PLACE_NO=/股|基金|投资|etf|学|读|工作|移民|货|代购|签证|买|料理|烤肉|火锅|拉面|奶茶|咖啡|餐|菜|酒(?!店)|表(?!演)|文(?!化|物|艺)|语|课|班|舞|\bpr\b|永居|绿卡|护照|国籍|户口|公民|养老|定居|长住|房|屋|化妆|护肤|香水|药|包|鞋|衣|外套|刀|锅|猫|狗|犬|牛|鸡|鸭|电影|电视|剧|币|日元|韩元|银行|公司|生意|开店|考|证/i;
const PLACE_YES=/\bgo(?:ing)? to\b|\bvisit|\btour\b|\bweekend\b|看|赏|玩|游|逛|走走|行|旅|趟|温泉|滑雪|潜水|跳岛|浮潜|冲浪|沙滩|海边|海岛|露营|自驾|徒步|登山|爬山|蜜月|跨年|圣诞|放松|探亲|环岛|美食|购物|shopping|拍照|极光|樱花|枫|雪|乐园|迪士尼|影城|住宿|机票|酒店|民宿|全家|家人|一家|爸妈|父母|女朋友|男朋友|女友|男友|老婆|老公|朋友|孩子|(?:\d|[两二三四五六七八九十])\s*(?:人|个人|位|天|夜|晚)|\dd\s*\dn/i;
function placeTrip(t){ const D=DEST.find(d=>d.re.test(t)); if(!D||PLACE_NO.test(t)) return false;
  if(PLACE_YES.test(t)) return true;
  const s=t.replace(D.re,"").replace(/(?:rm|myr)?\s*[\d,.]+\s*(?:k\b|千|万|百|块|令吉)?/ig,"").replace(/[一二两三四五六七八九十百千万半]+(?:块|年|个月|月|周|天)?|明年|后年|今年|年底|年尾|年初|年中|下个?月|每个?月|每周|每天|之前|以前|以后|之后|weekend|周末|[后前内里底初]|存钱|[存攒]|钱|想要?|要|我们?|打算|计划|准备|预算|大概|大约|左右|[年月日号，。,.!！?？\s\-\/]/ig,"");
  return s.length<=1; }
const DEBT_TXT=/卡债|信用卡|credit card|还债|欠债|欠钱|欠银行|还清|贷款|车贷|房贷|学贷|(?<!提)供(?:车|房|屋|楼)|ptptn|personal loan|私人贷款|bnpl|spaylater|atome|分期付款/i, ASK_TXT=/不知道.{0,6}(放|投资)|放哪里|怎么投资|要不要投资/;
const debtKindOf=t=>/ptptn|学贷/i.test(t)?"ptptn":/personal loan|私人贷款/i.test(t)?"pl":/bnpl|spaylater|atome|分期付款/i.test(t)?"bnpl":/车贷|供车/.test(t)?"car":/房贷|供(?:房|屋|楼)/.test(t)?"house":/卡债|信用卡|credit card/i.test(t)?"card":"other";
const TYPE_LABEL={travel:"旅行",gadget:"买东西",car:"买车",house:"买房",wedding:"结婚",retire:"退休",education:"孩子教育",renovation:"装修",emergency:"救命的钱",other:"目标"};
function guess(text){
  const t=text.trim(), type=detectType(t), al0=type==="other"?commonOf(t):null, R0=rateOf(t), mth=!!al0&&/每月/.test(typeof al0.w==="string"?al0.w:"");
  // 这个数字是「每个月存多少」才算；「退休后每月 4000」「补习每月 300」「租房每月 1200」照原来的意思
  const R=R0&&(type==="retire"?R0.save:type==="other"?!(al0&&al0.a)&&(!al0||R0.save||mth):true)?R0:null;
  let amt=parseAmount(R?R.rest:t), months=parseMonths(R?R.rest:t); const um=months; let name,base,how,extra={},rough=false,trip=null,what="";
  const inf=m=>Math.pow(1+INFL,Math.max(0,m)/12);
  switch(type){
    case "travel":{ const TL=/[天夜晚]|\d\s*d\s*\d\s*n/i.test(t)?null:tripLen(t), D=tripDest(t), {days,nights}=TL||parseDays(t,D), pax=parsePeople(t), rooms=Math.ceil(pax/2), hm=/蜜月|honeymoon/i.test(t)?"蜜月":""; trip={d:days,n:nights,p:pax}; if(TL) months=parseMonths(R?tripLen(R.rest)?tripLen(R.rest).rest:R.rest:TL.rest);
      months=months||12; base=(D.flight*pax+D.hotel*nights*rooms+D.daily*days*pax+(D.tk||0)*pax)*1.1;
      const any=D.name===TRIP_ANY.name, pn=any?"":placeName(t,D); name=(any?hm:pn)+"旅行金"; how=`${any?hm||"旅行":pn} ${pax}人 ${days}天${nights}夜：${D.land?"交通":"机票"} ${rm(D.flight)}/人、住宿 ${rm(D.hotel)}/晚、每人每天 ${rm(D.daily)}${D.tk?`、门票 ${rm(D.tk)}/人`:""}，加 10% 预备`;
      const ea=!R&&eachOf(t,"人|位");
      if(ea){ base=ea.v*pax; how=`每人 ${rm(ea.v)} × ${pax} 人`; } else if(amt){ base=amt; how="用你写的预算"; } if(months>=12){ base*=inf(months); how+="，再算通胀 4%"; } break; }
    case "gadget":{ const it=GADGET.find(x=>x.re.test(t)); name=it.name+"基金"; base=amt||it.price; how=amt?"用你写的价钱":`${it.name} 大约 ${rm(it.price)}`; months=months||12; break; }
    case "car":{ const c=CARS.find(x=>x.re.test(t)), used=/二手|used car/i.test(t); const price=amt||(c?Math.round(c.price*(used?.6:1)/1000)*1000:used?45000:100000), T=S.income>0?carTier(S.income):null, dp=T?T.dp:.1; name="买车首期"; base=price*dp; months=months||24;
      const dv=dpAmt(t); if(dv){ base=dv; how="用你写的首期"; break; }
      if(amt&&!PRICE_TXT.test(t)&&((DP_TXT.test(t)&&amt<=60000)||saveAmt(t,amt))){ base=amt; how=DP_TXT.test(t)?"用你写的首期":"用你写的金额"; break; }
      how=`${used&&!amt?"二手":""}车价 ${rm(price)} 的 ${Math.round(dp*100)}% 首期`+(T?`（买车法则：年收入 ${rm(S.income*12)} 属于 ${T.lb}，首期 ${Math.round(dp*100)}%）`:""); extra={carPrice:price}; if(months>=12){ base*=inf(months); how+="，再算通胀 4%"; } break; }
    case "house":{ const price=amt||500000, dv=dpAmt(t); name="买房首期"; base=price*.1; if(dv){ base=dv; how="用你写的首期"; months=months||60; break; } if(amt&&!PRICE_TXT.test(t)&&((DP_TXT.test(t)&&amt<=250000)||saveAmt(t,amt))){ base=amt; how=DP_TXT.test(t)?"用你写的首期":"用你写的金额"; months=months||60; break; } how=`房价 ${rm(price)} 的 10% 首期（律师费、印花税和房价 20% 的预备另外存）`; extra={housePrice:price}; months=months||60; if(months>=12){ base*=inf(months); how+="，再算通胀 4%"; } break; }
    case "wedding":{ name="结婚基金"; months=months||24; const ea=!R&&eachOf(t,"桌|围|席"), t2=ea?ea.rest:t, tm=t2.match(/(\d{1,3}|[一二两三四五六七八九十百]+)\s*(?:桌|围|席)/), tg=tm?null:t2.match(/(?<!\d)(\d{2,4})\s*(?:个)?(?:人|位|pax|宾客|客人)/i), tb=tm?cnToNum(tm[1]):tg&&+tg[1]>=30?Math.ceil(+tg[1]/10):0, byT=tb>0&&tb<=300, tp=ea?ea.v:2000; if(ea) amt=parseAmount(t2);
      base=(amt||(byT?tb*tp+30000:80000))*(months>=12?inf(months):1); how=(amt?"用你写的预算":byT?`摆酒 ${tb} 桌 × ${rm(tp)}，加戒指、婚纱照、布置大约 ${rm(30000)}`:"结婚预算大约 "+rm(80000))+(months>=12?"，再算通胀 4%":""); break; }
    case "retire":{ const m=t.match(new RegExp(NUM+"\\s*岁(?:前|之前|以前|就|时|的时候)?(?:要|想|可以|能)?(?:退休|财务自由|财富自由)"))||t.match(new RegExp(NUM+"\\s*岁")), ra0=m?cnToNum(m[1]):60; const ra=ra0>=20&&ra0<=100?ra0:60, age=S.age||30, spend=amt||4000, yrs=Math.max(1,ra-age), last=Math.max(1,80-ra);
      // Brader 的 Magic Number：退休金放 6% 回报、通胀 4%，每年提款跟着通胀加，刚好花到 80 岁（撑 33 年 ≈ 4% 法则，撑 20 年 ≈ 6%）
      const q=(1+INFL)/1.06, mul=(1-Math.pow(q,last))/(1-q);
      months=yrs*12; base=spend*inf(months)*12*mul; name="退休金";
      how=`${age}岁到${ra}岁，退休后每月花今天的 ${rm(spend)}（通胀 4%），花到 80 岁要撑 ${last} 年：年开销 ÷ ${+(100/mul).toFixed(1)}%（Brader 的 Magic Number，6% 回报、4% 通胀）。再减掉 EPF 到时会有的钱，差额才是要自己投资补上的`; break; }
    case "education":{ const med=/医科|医生|medic/i.test(t), ab=/留学|出国|国外|海外|英国|美国|澳洲|澳大利亚|纽西兰|新西兰|加拿大|欧洲|法国|新加坡|香港|日本|韩国|德国|荷兰|瑞士|爱尔兰|台湾|中国(?!话)/.test(t)?abroadOf(t):null, per=med?90000:ab?ab.per:50000, yrs=med?5:ab?ab.yrs:4, ka=t.match(/(?:孩子|儿子|女儿|小孩|宝宝|大宝|小宝)[^\d]{0,4}(\d{1,2})\s*岁/)||t.match(/(\d{1,2})\s*岁的?(?:孩子|儿子|女儿|小孩|宝宝)/), kid=ka&&+ka[1]<=16?+ka[1]:5, wait=19-kid; let tot=0; for(let i=0;i<yrs;i++) tot+=per*Math.pow(1+INFL,wait+i);
      base=amt||tot; months=months||wait*12; name="孩子教育金"; how=amt?"用你写的金额":`孩子 ${kid} 岁、19 岁入学，一年 ${rm(per)} × ${yrs} 年，通胀 4%`; break; }
    case "renovation":{ const R=roomsOf(t); name=R.length===1?R[0][1]+"装修":"装修基金"; months=months||12; base=(amt||(R.length?R.reduce((a,x)=>a+x[2],0):50000))*(months>=12?inf(months):1);
      how=(amt?"用你写的预算":R.length?R.map(x=>`${x[1]}大约 ${rm(x[2])}`).join("、"):"装修预算大约 "+rm(50000))+(months>=12?"，再算通胀 4%":""); break; }
    case "emergency":{ name="救命的钱"; const em=t.match(EF_N)||t.match(EF_N2), ask=em?(em[2]?(em[2]==="半年"?6:12):Math.min(60,Math.round(cnToNum(em[1])||0))):0, mo=ask||efMonths(S), tx=R?R.rest:t;
      const ex=tx.match(/(?:每个?月|一个月)的?(?:开销|花费|支出|生活费|花)[^\d年个月]{0,4}(?:rm\s*)?([\d,]{3,})(?![\d.,]*\s*[k千万])/i)||tx.match(/(?:开销|花费|支出|生活费)(?:大概|大约|是)?\s*(?:每个?月|一个月)\s*(?:rm\s*)?([\d,]{3,})(?![\d.,]*\s*[k千万])/i), exv=ex?parseFloat(ex[1].replace(/,/g,"")):0; if(exv>0) amt=null; // 「每月开销 3000，存 6 个月救命钱」
      base=exv>0?exv*mo:amt||(S.expense?S.expense*mo:ask?2500*ask:20000);
      if(em) months=parseMonths(tx.replace(em[0],"")); // 「3 个月开销」的 3 个月不是期限
      // 期限照每月盈余算（金额 ÷ 盈余），不满 12 个月就用 12 个月；还不知道盈余就先用 12 个月
      const sur=S.income>0?S.income-S.expense:0; months=months||(sur>0?Math.min(MAXM,Math.max(12,Math.ceil(base/sur))):12);
      if(!amt&&!exv&&!S.expense) extra={efEst:1}; // 网站估的，填了收入和开销以后会提议改
      how=exv>0?`每月开销 ${rm(exv)} × ${mo} 个月`:amt?"用你写的金额":S.expense?`每月开销 ${rm(S.expense)} × ${mo} 个月`:(ask?`先估每月 ${rm(2500)} × ${ask} 个月`:"先估 "+rm(20000))+"。在「我的资料」填开销会算得准一点"; break; }
    default:{ const al=al0, age=t.match(/(\d{2})\s*岁(?:前|之前|以前)/)||t.match(/(?:到|至)\s*(\d{2})\s*岁/), A=S.age||30;
      name=al?al.n:t.replace(/^(我)?(想|要|打算|计划)?(在)?/,"").slice(0,16)||"新目标";
      if(age&&+age[1]>A) months=months||(+age[1]-A)*12;
      // 没说存来做什么，或者本来就是每个月要付的（补习、给爸妈）：每个月多少 × 几个月。「每个月存 300 换沙发」在下面照沙发的价钱算要存多久
      if(R&&!amt&&(!al||mth||/孝敬|给家里|爸|妈|父母/.test(t)||months)){ months=months||12; base=Math.round(R.v*months); how=rateTxt(R,months); if(!al) name=`每${R.u}存 ${rmRaw(R.a)}`; break; }
      // 常见目标：没写金额就照大概的价钱估（两年以上再算通胀）
      const ca=al&&amt&&al.a?al.a(amt,t):null, cp=ca?ca.p:al&&!amt?(typeof al.p==="function"?al.p(t):al.p):0;
      if(cp>0){ base=cp; months=months||(typeof al.m==="function"?al.m():al.m)||(base>=50000?60:base>=20000?36:12); const w=ca?ca.w:typeof al.w==="function"?al.w(t):al.w;
        const lb=al.n.replace(/基金$|的钱$/,""); what=lb; how=`${lb}${/[A-Za-z\d]$/.test(lb)?" ":""}大约 ${rm(base)}${w?`（${w.replace(/\{([\d.]+)\}/g,(_,v)=>rm(+v))}）`:""}`; if(months>=24&&!al.flat){ base*=inf(months); how+="，再算通胀 4%"; } break; }
      months=months||(amt>=50000?60:amt>=20000?36:12); base=amt||10000; how=amt?"用你写的金额":"还不知道金额，请填你的预算"; rough=!amt; }
  }
  // 「每个月存 300 去日本」：照估出来的金额算要存几个月（退休、孩子教育的日子是定的，不改）
  const mAt=mo=>{ const due=addMonthsYM(mo); return needN(base,0,mrate(OPTS[recFor(type,due)].r),monthsBetween(today(),deadlineDate(due))); };
  const need=()=>{ let n=1; while(n<=MAXM&&mAt(n)>R.v+.5) n++; if(n>MAXM) how+=`。每${R.u}存 ${rm(R.a)} 要超过 40 年，先照一般的期限算`; else { months=n; how+=`。每${R.u}存 ${rm(R.a)}，大约要 ${n} 个月`; } };
  if(R&&type!=="retire"&&type!=="other"){ if(um!=null&&type!=="emergency"){ months=um; base=R.v*um; how=rateTxt(R,um); extra={}; } else if(type!=="education") need(); }
  else if(R&&type==="other"&&um==null&&!rough&&(what||amt>0)) need();
  const note=PARSE_NOTE==="past"?"你写的年份已经过了，先照一般的期限算，请在下面改截止日期":PARSE_NOTE==="far"?"期限最远算到 40 年后":"";
  if(note) how=how+"。"+note;
  return {type,name,target:amt>=1&&Math.abs(base-amt)<.005?r2(amt):Math.max(10,Math.round(base/10)*10),months,how,extra,rough,note,trip,what};
}

/* ================= 拆成几样、对余额、转钱：共用的小算法（全部是可选的栏位，旧资料没有就当没有） =================
   g.parts = [{id, n 名字, i 小图, a 预算, k 类别, off 先不要, paid 真的付了多少, d 哪天买的}]：一个目标拆成几样。
   目标金额 = 每一样加起来（买好了的，照真的付的钱）。「已存」照旧包括已经付出去的钱；户口里应该还有 = 已存 − 已经付的。
   g.trip = {d 几天, n 几晚, p 几个人}（旅行拆的时候用）。g.balAt = 上次对余额的日子。S.balOff = 这个月先不对余额。
   记录 l：mv = 转钱的配对编号（不算这个月存的）；e = 对余额时，钱帮你赚了多少；pt = 买哪一样时补的；dl = 删了哪个目标转来的。 */
const r2=v=>Math.round(v*100)/100, PART_MAX=12;
const hasParts=g=>Array.isArray(g.parts)&&g.parts.length>0;
const partAmt=p=>p.paid!=null?p.paid:p.a;
const partsOn=g=>hasParts(g)?g.parts.filter(p=>!p.off||p.paid!=null):[];
const partsSum=g=>r2(partsOn(g).reduce((a,p)=>a+partAmt(p),0));
const paidSum=g=>r2(partsOn(g).reduce((a,p)=>a+(p.paid!=null?p.paid:0),0));
const inAcct=g=>Math.max(0,r2(g.saved-paidSum(g)));
const earned=g=>r2((g.log||[]).reduce((a,l)=>a+(+l.e||0),0));
// 目标金额改了（编辑、便宜一点）：还没买的照比例调，合计 = 目标金额。做不到（目标比已经付出去的还少）就回传 false
function partsFit(g,T){ if(!hasParts(g)) return true; const P=paidSum(g), open=partsOn(g).filter(p=>p.paid==null), U=r2(open.reduce((a,p)=>a+p.a,0)), rest=r2(T-P);
  if(Math.abs(r2(P+U)-T)<.005) return true;
  if(rest<-.004) return false;
  if(rest<.005){ open.forEach(p=>{ p.off=1; }); return true; }
  if(!open.length){ if(g.parts.length>=PART_MAX) return false; g.parts.push({id:uid(),n:"其他",i:"⭐",a:rest}); return true; }
  let left=rest; open.forEach((p,i)=>{ const v=i===open.length-1?left:Math.min(left,Math.max(0,Math.round(U>0?p.a*rest/U:rest/open.length))); p.a=r2(v); left=r2(left-v); });
  return true; }
function cleanParts(v){ if(!Array.isArray(v)) return null; const out=[], seen=new Set();
  v.slice(0,PART_MAX).forEach(p=>{ if(!plainObj(p)) return; const a=numIn(p.a); if(!isFinite(a)||a<0||a>DATA_MAX) return;
    const o={id:typeof p.id==="string"&&IDRE.test(p.id)&&!seen.has(p.id)?p.id:uid(),n:String(p.n==null?"":p.n).trim().slice(0,20)||"其他",i:String(p.i==null?"":p.i).slice(0,8),a:r2(a)}; seen.add(o.id);
    if(typeof p.k==="string"&&/^[a-z]{1,6}$/.test(p.k)) o.k=p.k;
    const pd=p.paid==null?NaN:numIn(p.paid); if(isFinite(pd)&&pd>=0&&pd<=DATA_MAX){ o.paid=r2(pd); if(YMDRE.test(p.d)) o.d=p.d; } else if(p.off) o.off=1;
    if(p.x) o.x=1; out.push(o); });
  return out.length?out:null; }

/* ================= storage ================= */
const KEY="brader-goals-v2";
/* 存档版本号（阶段 3）：存进去的是 {schemaVersion,S,goals}。没有 schemaVersion 的旧资料 = 第 1 版。
   资料格式以后要改：SCHEMA 加 1，在 MIGRATE 加一步升级（在 load() 上面）。
   旧版网页读到有版本号的资料也没事：cleanData 只拿 S 和 goals，多出来的栏位不管。 */
const SCHEMA=1;
const saveObj=()=>({schemaVersion:SCHEMA,S,goals:GOALS});
let S={income:0,expense:0,debt:0,age:30,job:"auto"}, GOALS=[];
const SDEF=()=>({income:0,expense:0,debt:0,age:30,job:"auto"});
/* 资料检查：打开、还原备份、贴上资料、别的分页改了资料，都先过这一关。
   坏的整份不收（why = 原因，白话）；可以补的就补（字串数字转成数字、怪的 id 换新的、不认识的类型当「其他」）。 */
const IDRE=/^[\w-]{1,40}$/, YMRE=/^\d{4}-(0[1-9]|1[0-2])$/, YMDRE=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, DATA_MAX=1e12;
const numIn=v=>typeof v==="number"?v:typeof v==="string"&&v.trim()!==""&&!/[^\d.eE+-]/.test(v.trim())?Number(v):NaN;
const plainObj=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
function cleanData(d){
  if(!plainObj(d)) return {why:"这不是规划器的资料"};
  if(!Array.isArray(d.goals)) return {why:"里面没有目标清单"};
  const S0=plainObj(d.S)?JSON.parse(JSON.stringify(d.S)):{}, ren={}, seen=new Set();
  const newId=(old,pre)=>{ let id=typeof old==="string"&&IDRE.test(old)&&!seen.has(old)?old:pre+uid(); seen.add(id); if(old!==id&&typeof old==="string") ren[old]=id; return id; };
  const money=(v,what,opt)=>{ if(v==null||v==="") return opt?{v:opt.def}:{why:what+"是空的"}; const n=numIn(v); if(!isFinite(n)) return {why:what+"不是数字"}; if(n<0) return {why:what+"是负数"}; if(n>DATA_MAX) return {why:what+"大得不合理"}; return {v:n}; };
  for(const [k,l] of [["income","每月净收入"],["expense","每月开销"],["debt","贷款月供"],["age","年龄"],["debtX","多还债的金额"]]){
    if(!(k in S0)) continue; if(S0[k]==null&&k==="debtX"){ delete S0[k]; continue; }
    const r=money(S0[k],"「我的资料」的"+l,{def:k==="age"?30:0}); if(r.why) return r; S0[k]=r.v; }
  if(!["auto","biz","pre"].includes(S0.job)) S0.job="auto";
  ["lastBackup","debtUpd"].forEach(k=>{ if(k in S0&&!(S0[k]==null||YMDRE.test(S0[k]))) S0[k]=null; });
  if("debtBase" in S0&&!(S0.debtBase==null||YMRE.test(S0.debtBase))) S0.debtBase=null;
  if("spend" in S0){ if(!plainObj(S0.spend)) delete S0.spend; else Object.keys(S0.spend).forEach(k=>{ if(k==="subs"){ const a=Array.isArray(S0.spend.subs)?S0.spend.subs.filter(plainObj).map(s=>({n:String(s.n==null?"":s.n).slice(0,30),a:Math.max(0,numIn(s.a)||0),no:!!s.no})).filter(s=>isFinite(s.a)&&s.a<=1e7).slice(0,30):[]; if(a.length) S0.spend.subs=a; else delete S0.spend.subs; return; } if(k==="d"){ if(!YMDRE.test(S0.spend.d)) delete S0.spend.d; return; } const n=numIn(S0.spend[k]); if(isFinite(n)&&n>=0) S0.spend[k]=n; else delete S0.spend[k]; }); }
  if("debtWins" in S0) S0.debtWins=(Array.isArray(S0.debtWins)?S0.debtWins:[]).filter(w=>plainObj(w)&&YMDRE.test(w.d)).map(w=>Object.assign(w,{n:Math.max(0,numIn(w.n)||0),amt:Math.max(0,numIn(w.amt)||0),m:Math.max(0,numIn(w.m)||0),ds:Array.isArray(w.ds)?w.ds:[]}));
  if("debts" in S0){
    if(S0.debts==null) delete S0.debts;
    else { if(!Array.isArray(S0.debts)) return {why:"还债资料坏了"};
      for(let i=0;i<S0.debts.length;i++){ const x=S0.debts[i], at=`第 ${i+1} 笔债`; if(!plainObj(x)) return {why:at+"是空的"};
        x.id=newId(x.id,"d"); if(!["card","pl","bnpl","car","house","ptptn","other"].includes(x.kind)) x.kind="other";
        x.name=String(x.name==null?"":x.name).slice(0,60)||"贷款";
        for(const [k,l] of [["bal","还欠的金额"],["rate","利率"],["min","每月还款"]]){ const r=money(x[k],at+"的"+l); if(r.why) return r; x[k]=r.v; }
        const sb=money(x.startBal,at+"的起始金额",{def:x.bal}); if(sb.why) return sb; x.startBal=sb.v;
        if(!YMDRE.test(x.start)) x.start=S0.debtUpd&&YMDRE.test(S0.debtUpd)?S0.debtUpd:today();
        x.log=(Array.isArray(x.log)?x.log:[]).filter(l=>plainObj(l)&&YMDRE.test(l.d)&&isFinite(numIn(l.b))).map(l=>Object.assign(l,{b:Math.max(0,numIn(l.b))}));
        if(!(x.paidAt==null||YMDRE.test(x.paidAt))) x.paidAt=null; if(x.rt!=null&&typeof x.rt!=="string") delete x.rt; } } 
    if(Array.isArray(S0.debts)&&S0.debts.length) S0.debt=Math.round(S0.debts.filter(x=>!x.paidAt).reduce((a,x)=>a+x.min,0)); } // 有填还债计划：「贷款月供」照还债计划算（健康检查、问 Brader 才不会说 0）
  const goals=[];
  for(let i=0;i<d.goals.length;i++){ const g0=d.goals[i], at=`第 ${i+1} 个目标`;
    if(!plainObj(g0)) return {why:at+"是空的"};
    const g=JSON.parse(JSON.stringify(g0)); g.id=newId(g.id,"g");
    if(!(g.type in TYPE_ICON)) g.type="other";
    g.name=String(g.name==null?"":g.name).trim().slice(0,60)||TYPE_LABEL[g.type]||"目标"; g.text=typeof g.text==="string"?g.text.slice(0,200):"";
    const t=money(g.target,at+"的目标金额"); if(t.why) return t; if(!(t.v>0)) return {why:at+"的目标金额是 0"}; g.target=t.v;
    const sv=money(g.saved,at+"的已存金额",{def:0}); if(sv.why) return sv; g.saved=sv.v;
    const sa=money(g.startAmt,at+"的起点金额",{def:0}); if(sa.why) return sa; g.startAmt=sa.v;
    if(!YMRE.test(g.deadline)) return {why:at+"没有正确的期限（年-月）"};
    if(!YMDRE.test(g.start)) return {why:at+"没有正确的开始日期"};
    if(g.log!=null&&!Array.isArray(g.log)) return {why:at+"的存款记录坏了"};
    const L=g.log||[]; for(let j=0;j<L.length;j++){ const l=L[j]; if(!plainObj(l)||!YMDRE.test(l.d)) return {why:at+"有一笔存款记录的日期不对"};
      const a=numIn(l.a); if(!isFinite(a)||Math.abs(a)>DATA_MAX) return {why:at+"有一笔存款记录的金额不对"}; l.a=a;
      if(l.k!=="set") l.k="add"; if(l.k==="set"&&a<0) return {why:at+"有一笔「更新总额」是负数"};
      l.id=typeof l.id==="string"&&IDRE.test(l.id)?l.id:uid(); l.n=String(l.n==null?"":l.n).slice(0,60); if(l.base!==undefined) l.base=!!l.base;
      ["mv","pt","dl"].forEach(k=>{ if(l[k]!=null&&!(typeof l[k]==="string"&&IDRE.test(l[k]))) delete l[k]; }); if(l.e!=null){ const e=numIn(l.e); if(isFinite(e)&&Math.abs(e)<=DATA_MAX&&l.k==="set") l.e=e; else delete l.e; } }
    g.log=L;
    if(g0.startAmt==null){ const nb=L.filter(l=>!l.base); if(!nb.some(l=>l.k==="set")) g.startAmt=Math.max(0,Math.round((g.saved-nb.reduce((a,l)=>a+l.a,0))*100)/100); } // 很旧的资料没有起点金额：照已存金额倒推，存钱时已存才不会被算掉
    if(!["active","done","paused"].includes(g.status)) g.status="active";
    if(g.budget!=null){ const n=numIn(g.budget); g.budget=isFinite(n)&&n>0&&n<=DATA_MAX?n:0; }
    if(g.option!=null&&!(g.option in OPTS)) delete g.option;
    ["doneAt","pausedAt"].forEach(k=>{ if(k in g&&!(g[k]==null||YMDRE.test(g[k]))) g[k]=null; });
    if(!plainObj(g.steps)) g.steps={}; if(!plainObj(g.extra)) g.extra={}; g.notes=typeof g.notes==="string"?g.notes:"";
    if(g.roll!=null&&!(plainObj(g.roll)&&isFinite(numIn(g.roll.rest)))) delete g.roll;
    if(g.carry!=null){ const c=g.carry, a=numIn(c&&c.a), b=numIn(c&&c.b); if(plainObj(c)&&YMRE.test(c.ym)&&isFinite(a)&&a>=0&&a<=DATA_MAX) g.carry={ym:c.ym,a,b:isFinite(b)&&b>=0&&b<=DATA_MAX?b:0}; else delete g.carry; } // 对账「补回来」
    if(g.balAt!=null&&!YMDRE.test(g.balAt)) delete g.balAt;
    if(g.acct!=null){ const a=typeof g.acct==="string"?g.acct.replace(/\s+/g," ").trim().slice(0,30):""; if(a) g.acct=a; else delete g.acct; } // 第 25 轮：钱放在哪里
    if(g.parts!=null){ const ps=cleanParts(g.parts); if(ps) g.parts=ps; else delete g.parts; } // 拆成几样：坏的拿掉；合计跟目标金额要一样
    if(hasParts(g)&&(!partsOn(g).length||!partsFit(g,g.target))){ if(partsOn(g).length&&paidSum(g)>0){ g.target=paidSum(g); partsFit(g,g.target); } else delete g.parts; }
    if(g.trip!=null){ const t=g.trip, n=plainObj(t)?["d","n","p"].map(k=>Math.round(numIn(t[k]))):[]; if(n.length&&n.every(v=>isFinite(v)&&v>=0&&v<=365)) g.trip={d:n[0],n:n[1],p:n[2]}; else delete g.trip; }
    goals.push(g); }
  // 换了新 id 的：先后顺序和「完成后钱转去哪里」跟着改
  if("order" in S0) S0.order=Array.isArray(S0.order)?S0.order.filter(x=>typeof x==="string").map(x=>ren[x]||x).filter(x=>x==="debt"||IDRE.test(x)):[];
  goals.forEach(g=>{ if(g.roll&&g.roll.to&&ren[g.roll.to.id]) g.roll.to.id=ren[g.roll.to.id]; });
  // 新的可选栏位（发薪日、每月计划、对账纪录）：认得就留，坏的拿掉，不会让整份资料打不开
  incClean(S0); // 收入不固定（第 25 轮 A）
  if("balOff" in S0&&!YMRE.test(S0.balOff)) delete S0.balOff;
  if("payday" in S0){ if(/^([1-9]|1\d|2[0-8]|L)$/.test(String(S0.payday))) S0.payday=String(S0.payday); else delete S0.payday; }
  const planBy=b=>{ if(!plainObj(b)) return null; const o={}; Object.keys(b).forEach(k=>{ const n=numIn(b[k]); if(isFinite(n)&&n>=0&&n<=DATA_MAX) o[ren[k]||k]=n; }); return o; };
  if("mplan" in S0){ const P=S0.mplan, by=plainObj(P)&&YMRE.test(P.ym)?planBy(P.by):null;
    if(!by) delete S0.mplan; else { const pv=plainObj(P.prev)&&YMRE.test(P.prev.ym)?planBy(P.prev.by):null; S0.mplan=pv?{ym:P.ym,by,prev:{ym:P.prev.ym,by:pv}}:{ym:P.ym,by}; const nd=ndClean(P.nd,ren); if(nd) S0.mplan.nd=nd; } } // nd：第 25 轮，这个月每个目标要多少
  if("checks" in S0){ if(!plainObj(S0.checks)) delete S0.checks;
    else { const o={}; Object.keys(S0.checks).forEach(k=>{ const c=S0.checks[k]; if(!YMRE.test(k)||!plainObj(c)) return; const r={};
        if(plainObj(c.r)) Object.keys(c.r).forEach(id=>{ if(["ok","short","carry","later","skip"].includes(c.r[id])) r[ren[id]||id]=c.r[id]; });
        o[k]={d:YMDRE.test(c.d)?c.d:null,r}; if(c.done) o[k].done=1; if(c.off) o[k].off=1; }); S0.checks=o; } }
  return {d:{S:S0,goals}}; }
/* 一级一级升级：MIGRATE[n] 把第 n-1 版的资料改成第 n 版，例如以后：
     MIGRATE[2]=d=>{ d.goals.forEach(g=>{ ...旧栏位换成新栏位... }); return d; };
   每一步只管升一级，不要跳级；不认得的栏位照样留着。现在只有第 1 版，所以是空的。 */
const MIGRATE={};
function migrate(d){ if(!plainObj(d)) return d; d=Object.assign({},d);
  let v=Number.isInteger(d.schemaVersion)&&d.schemaVersion>0?d.schemaVersion:1; // 没有版本号（或乱掉）= 第 1 版
  if(v>SCHEMA) return d; // 比这个网页还新的资料：不降级，cleanData 认得的栏位照用
  while(v<SCHEMA){ v++; if(typeof MIGRATE[v]==="function") d=MIGRATE[v](d)||d; }
  d.schemaVersion=v; return d; }
/* 读存档、读备份资料都走这里（打开网页、别的分页、云端、还原备份文件、备份码、上一份）：
   原文 → 解析 → migrate 升到最新版 → cleanData 检查。回传 {d}（可以用）或 {why}（原因，白话）。
   bad = 原文根本读不懂；raw = 原文，交给 keepBroken 另外存、给用户下载，不会拿空白的资料盖掉；v = 解析出来的原样；m = 升级后的 */
function loadData(src){ let v=src;
  if(typeof src==="string"){ try{ v=JSON.parse(src); }catch(e){ return {why:"资料读不懂（可能存到一半坏掉了）",bad:1,raw:src}; } }
  if(v==null) return {why:"这不是规划器的资料",raw:src,v:null};
  const m=migrate(v), c=cleanData(m); c.v=v; c.m=m; if(c.why) c.raw=src; return c; }
function load(){
  let raw=null; try{ raw=localStorage.getItem(KEY); }catch(e){}
  let d=null, c=raw!=null?loadData(raw):null;
  if(c&&c.bad){ keepBroken(raw,c.why); return; }
  if(c&&c.v!=null) d=c.v; else c=null;
  if(d==null){ try{ const old=JSON.parse(localStorage.getItem("brader-goals-v1")||"null"); if(old&&Array.isArray(old.goals)) d={S:old.S,goals:old.goals.map(g=>plainObj(g)?Object.assign({status:g.saved>=g.target?"done":"active"},g):g)}; }catch(e){} }
  if(d!=null){ if(!c) c=loadData(d); if(c.why){ keepBroken(raw!=null?raw:JSON.stringify(d),c.why); return; }
    S=Object.assign(S,c.d.S); GOALS=c.d.goals.map(norm); }
  LS_LAST=raw; LS_BASE=raw!=null?stateCopy():null;
}
/* 坏掉的资料：原文另外存一份（brader-goals-v2-broken），不会被新资料安静盖掉；打开时提示下载 */
const BROKEN_KEY=KEY+"-broken"; let BROKEN=null;
/* 上一份存档（brader-goals-v2-backup_prev）：每次存之前，原本那份（读得懂的）先搬过去；「备份与恢复」可以换回上一份。
   只差「上次备份日期」「本月计划」的不算新的一份（按「下载备份」不会把真正的上一份挤掉）。
   上一份存不进去（空间满了）不会让正常存档失败：拿掉上一份、腾出空间再存。 */
const PREV_KEY=KEY+"-backup_prev";
const quietSig=d=>CJ({S:Object.assign({},d.S,{lastBackup:0,mplan:0}),goals:d.goals});
function lsPut(body,old){
  if(old!=null&&old!==body){ try{ localStorage.setItem(PREV_KEY,old); }catch(e){ try{ localStorage.removeItem(PREV_KEY); }catch(x){} } }
  try{ localStorage.setItem(KEY,body); }catch(e){ try{ localStorage.removeItem(PREV_KEY); }catch(x){} localStorage.setItem(KEY,body); } }
// 读上一份：读得懂、跟现在不一样才回传
function prevData(){ let raw=null; try{ raw=localStorage.getItem(PREV_KEY); }catch(e){} if(raw==null) return null;
  const c=loadData(raw); if(!c.d) return null; if(quietSig({S:c.d.S,goals:c.d.goals.map(norm)})===quietSig({S,goals:GOALS})) return null;
  return {d:c.d,v:c.m}; }
function keepBroken(raw,why){ let kept=false; try{ localStorage.setItem(BROKEN_KEY,raw); kept=true; }catch(e){} BROKEN={raw,why,kept}; LS_LAST=raw; LS_BASE=null; }
function norm(g){
  g.log=(g.log||[]).map(l=>Object.assign({id:l.id||uid(),n:l.n||""},l));
  g.status=g.status||"active"; g.steps=g.steps||{}; g.notes=g.notes||""; g.extra=g.extra||{};
  return g;
}
/* 两个分页：LS_LAST = 这个分页上一次读到或写进去的原文，LS_BASE = 那时候的资料。
   存之前发现被别的分页改过，就三方合并（两边的改动都留着），不会整份盖掉。 */
let LS_LAST=null, LS_BASE=null, LS_WAIT=false;
const stateCopy=()=>JSON.parse(JSON.stringify({S,goals:GOALS}));
// 两边都改了同一个目标：一栏一栏比，两边的改动都留着（撞在一起的照这个分页）；记录、拆的几样一条一条比
const CJ=x=>JSON.stringify(x===undefined?null:x,(k,v)=>plainObj(v)?Object.keys(v).sort().reduce((o,q)=>{ o[q]=v[q]; return o; },{}):v); // 栏位先后不一样也算一样
function mergeGoal(b,m,t){ const J=CJ, by=a=>new Map((a||[]).map(x=>[x.id,x])), calc=g=>{ const x={startAmt:g.startAmt,start:g.start,log:g.log,saved:0}; recomputeSaved(x); return x.saved; };
  const re=g=>J(g.startAmt)!==J(b.startAmt)||g.start!==b.start, rem=re(m), ret=re(t), delta=(rem&&ret)||[b,m,t].some(g=>Math.abs(calc(g)-g.saved)>=.005), saved=Math.max(0,r2(m.saved+t.saved-b.saved));
  const bl=by(b.log), ml=by(m.log), tl=by(t.log), nm=m.log.filter(l=>!bl.has(l.id)), nt=t.log.filter(l=>!bl.has(l.id)&&!ml.has(l.id)), isSet=l=>l.k==="set"&&!l.base;
  const mix=(x,l,z)=>{ const o=Object.assign({},l); new Set([...Object.keys(x),...Object.keys(l),...Object.keys(z)]).forEach(k=>{ if(J(l[k])===J(x[k])&&J(z[k])!==J(x[k])){ if(z[k]===undefined) delete o[k]; else o[k]=z[k]; } }); return o; };
  const old=m.log.filter(l=>bl.has(l.id)&&tl.has(l.id)).map(l=>mix(bl.get(l.id),l,tl.get(l.id)));
  // 只有一边重新开始算：另一边改过、删过的旧记录，起点跟着改
  const other=!delta&&rem!==ret?(rem?t:m):null, fix=other?r2(calc({startAmt:b.startAmt,start:b.start,log:other.log.filter(l=>bl.has(l.id))})-calc(b)):0;
  m.log=old.concat(nt.some(isSet)?nt.concat(nm):nm.concat(nt));
  const P=[b,m,t].every(g=>Array.isArray(g.parts)), done=["log","saved","parts","balAt"].concat(P?["target"]:[]);
  if(!P&&J(m.parts)===J(b.parts)&&J(t.parts)!==J(b.parts)){ if(t.parts) m.parts=t.parts; else delete m.parts; m.target=t.target; done.push("target"); }
  else if(!P&&J(m.parts)!==J(b.parts)) done.push("target");
  new Set([...Object.keys(b),...Object.keys(m),...Object.keys(t)]).forEach(k=>{ if(done.includes(k)||J(m[k])!==J(b[k])||J(t[k])===J(b[k])) return; if(t[k]===undefined) delete m[k]; else m[k]=t[k]; });
  if(P){ const bp=by(b.parts), mp=by(m.parts), tp=by(t.parts), out=[];
    [...mp.keys(),...[...tp.keys()].filter(id=>!mp.has(id))].forEach(id=>{ const x=bp.get(id), y=mp.get(id), z=tp.get(id);
      if(y&&z) out.push(x&&J(y)===J(x)||(y.paid==null&&z.paid!=null)?z:y); else if(!(x&&J(y||z)===J(x))) out.push(y||z); });
    if(out.length&&out.length<=PART_MAX){ m.parts=out; if(partsOn(m).length&&partsSum(m)>=1) m.target=partsSum(m); } }
  if(t.balAt&&(!m.balAt||t.balAt>m.balAt)) m.balAt=t.balAt;
  if(fix) m.startAmt=Math.max(0,r2(m.startAmt+fix));
  if(!delta){ m.saved=calc(m); try{ fixEarn(m); }catch(e){} }
  else { m.saved=saved; const L=m.log.filter(l=>!l.base); if(!L.some(isSet)) m.startAmt=Math.max(0,r2(saved-L.reduce((a,l)=>a+l.a,0))); }
  return m; }
function merge3(B,M,T){ const J=CJ;
  B=B||{S:SDEF(),goals:[]}; const BS=B.S||{}, MS=M.S||{}, TS=T.S||{}, S1={};
  new Set([...Object.keys(BS),...Object.keys(MS),...Object.keys(TS)]).forEach(k=>{ const v=J(MS[k])===J(BS[k])?TS[k]:MS[k]; if(v!==undefined) S1[k]=v; });
  if(Array.isArray(MS.order)&&Array.isArray(TS.order)&&J(MS.order)!==J(BS.order)&&J(TS.order)!==J(BS.order)) S1.order=MS.order.concat(TS.order.filter(x=>!MS.order.includes(x)));
  const bm=new Map((B.goals||[]).map(g=>[g.id,g])), mm=new Map(M.goals.map(g=>[g.id,g])), tm=new Map(T.goals.map(g=>[g.id,g])), out=[];
  [...M.goals.map(g=>g.id),...T.goals.map(g=>g.id).filter(id=>!mm.has(id))].forEach(id=>{ const b=bm.get(id), m=mm.get(id), t=tm.get(id);
    if(m&&t) out.push(!b||J(t)===J(b)?m:J(m)===J(b)?t:mergeGoal(b,m,t));
    else if(m){ if(!(b&&J(m)===J(b))) out.push(m); }        // 别的分页删掉了：我这边没改就跟着删
    else if(t){ if(!(b&&J(t)===J(b))) out.push(t); } });     // 我删掉的跟着删；别的分页新加的留着
  // 删目标时把钱转去别的目标，可是那个目标被另一个分页改过又回来了：转的那一笔拿掉，钱才不会变两份
  const ids=new Set(out.map(g=>g.id));
  out.forEach(g=>{ const bad=(g.log||[]).filter(l=>l.dl&&ids.has(l.dl)); if(!bad.length) return; const x={startAmt:g.startAmt,start:g.start,log:g.log,saved:0}; recomputeSaved(x); const even=Math.abs(x.saved-g.saved)<.005;
    g.log=g.log.filter(l=>!bad.includes(l)); bad.forEach(l=>{ if(l.base) g.startAmt=Math.max(0,r2(g.startAmt-l.a)); }); if(even){ recomputeSaved(g); try{ fixEarn(g); }catch(e){} } else g.saved=Math.max(0,r2(g.saved-bad.reduce((a,l)=>a+l.a,0))); });
  return {S:S1,goals:out}; }
// 存不进去（空间满了、浏览器不让存）：错误讯息留久一点，接下来的「✓ 已存入」不会把它盖掉
let ERR_HOLD=0;
function save(){ SAVEV++; if(UNDO&&UNDO.ver!==SAVEV) dropUndo(); // something else changed after the action: 撤销 would wipe it, so it goes away
  let ok=true;
  try{ let cur=null; try{ cur=localStorage.getItem(KEY); }catch(e){}
    let old=cur!=null&&!(BROKEN&&cur===BROKEN.raw)?cur:null; // 读得懂的旧存档才当「上一份」
    if(!CLOUD&&cur!=null&&cur!==LS_LAST){ const T=loadData(cur).d||null; if(!T){ old=null; try{ localStorage.setItem(BROKEN_KEY,cur); }catch(e){} } // 别的地方写进来读不懂的：原文另外存好再盖
      if(T){ const m=merge3(LS_BASE,{S,goals:GOALS},T); MGS=MGS.concat([{b:LS_BASE,cur}]).slice(-6); Object.keys(S).forEach(k=>{ delete S[k]; }); Object.assign(S,SDEF(),m.S); GOALS=m.goals.map(norm); } } // 同一个物件改，手上拿着目标的程式不会改到旧的
    if(old!=null&&cur===LS_LAST&&LS_BASE&&quietSig(LS_BASE)===quietSig({S,goals:GOALS})) old=null; // 只差备份日期、本月计划：上一份留着原本的
    if(BROKEN&&!BROKEN.kept&&!BROKEN.dl&&cur!=null&&cur===BROKEN.raw){ localStorage.setItem(BROKEN_KEY,cur); BROKEN.kept=true; } // 读不出来的原文还没另外存好（也没下载）：存好之前不盖掉它，存不进去就当作这次没存成
    try{ notePlan(); }catch(e){} // 这个月的「本月计划」顺手记下来（对账卡用）
    const body=JSON.stringify(saveObj()); lsPut(body,old); LS_LAST=body; LS_BASE=JSON.parse(body); }
  catch(e){ ok=false; if(!CLOUD&&ERR_HOLD<Date.now()){ toast("存不进这个浏览器（空间满了或被设定挡住）。刚才的改动关掉网页就会不见，请先下载备份。","err",{ms:9000,action:"下载备份",fn:()=>downloadBackup()}); ERR_HOLD=Date.now()+9000; } }
  PENDING=null; cloudPush(); return ok; }
// 别的分页改了资料：马上换成最新的（正在填表格就等关掉再换；真的存的时候也会合并）
function lsApply(raw){ let c=null; if(raw!=null){ c=loadData(raw); if(c.why) return; }
  dropUndo(); S=Object.assign(SDEF(),c?c.d.S:{}); GOALS=c?c.d.goals.map(norm):[]; LS_LAST=raw; LS_BASE=raw!=null?stateCopy():null; LS_WAIT=false;
  render(); toast("另一个分页改了资料，已更新","info"); }
addEventListener("storage",e=>{ if(CLOUD||(e.key!==KEY&&e.key!==null)) return; let raw=null; try{ raw=localStorage.getItem(KEY); }catch(x){ return; }
  if(raw===LS_LAST) return; if(busy()){ LS_WAIT=true; return; } lsApply(raw); });
load();
let VIEW={page:"overview",id:null};

/* ================= goal maths ================= */
function horizon(g){ return Math.max(1,monthsBetween(g.start,deadlineDate(g.deadline))); }
// whole months from the start month to the deadline month, ignoring the day: 「明年」= 12 个月 → 一年内 → MMF
function calMonths(start,ym){ const [y,m]=ym.split("-").map(Number), [sy,sm]=String(start).split("-").map(Number); return Math.max(1,(y-sy)*12+(m-sm)); }
// 第 13 轮：钱放哪里只有一个算法 = 离期限还有几个月（新目标、目标页、编辑、句子估算都用这个）
const termOf=g=>calMonths(today(),g.deadline);
const recFor=(type,due)=>recommend(calMonths(today(),due),type);
function optOf(g){ return g.option||recFor(g.type,g.deadline); }
function stat(g){
  const now=new Date(), dl=deadlineDate(g.deadline), total=horizon(g);
  const left=Math.max(0,monthsBetween(now,dl)), elapsed=Math.min(total,Math.max(0,monthsBetween(g.start,now)));
  const key=optOf(g), O=OPTS[key], r=mrate(O.r);
  const plan=pmtFor(g.target,g.startAmt,r,total);
  const expected=Math.min(g.target,fv(g.startAmt,plan,r,elapsed));
  const monthly=g.saved>=g.target?0:needG(g,g.saved,r,left);
  const pct=Math.min(1,g.saved/Math.max(1,g.target)), expPct=Math.min(1,expected/Math.max(1,g.target));
  const tol=Math.max(50,g.target*.01);
  let st;
  if(g.status==="done") st={c:"done",t:"已完成"};
  else if(g.status==="paused") st={c:"paused",t:"暂停中"};
  else if(g.saved>=g.target) st={c:"good",t:"金额够了"};
  else if(left<=0) st={c:"bad",t:"已经到期"};
  else if(g.saved>=expected-tol) st={c:"good",t:g.saved>expected+tol?"超前 "+rm(g.saved-expected):"航线正常"};
  else if(expected-g.saved<=plan*1.5) st={c:"warn",t:"差一点 · 补 "+rm(expected-g.saved)};
  else st={c:"bad",t:"需校准 · 差 "+rm(expected-g.saved)};
  const budget=g.budget||0;
  const finishN=budget>0?reachG(g,g.target,g.saved,budget,r):null;
  // the part of the target that investment returns cover, so it does not come out of your pocket
  const earn=g.saved>=g.target?0:Math.max(0,g.target-g.saved-monthly*Math.max(1,Math.round(left)));
  // reminder only: does not touch st.c or the "需要注意" count
  const ds=daysSinceUpdate(g), stale=g.status==="active"&&g.saved<g.target&&ds>35?ds:0; // 存够了的不用再叫他记一笔
  return {total,left,elapsed,key,O,r,plan,expected,monthly,pct,expPct,st,budget,finishN,earn,stale};
}
// 过期但还没存够的目标：要先设新日期，所以不算进每月要存的钱
const isExp=(g,s)=>g.status==="active"&&g.saved<g.target&&s.left<=0;
// 百分比同一个算法：无条件舍去（不会说多），存够了才是 100%（存钱窗口、通知、列表、目标页都一样）
const pctS=s=>s.pct>=1?100:Math.max(0,Math.min(99,Math.floor(s.pct*100+1e-9)));
const planM=(g,s)=>isExp(g,s)?0:(s.budget||s.monthly);
function actualSeries(g){
  const pts=[{t:0,v:g.startAmt}]; let v=g.startAmt;
  const logs=g.log.filter(l=>!l.base).sort((a,b)=>a.d.localeCompare(b.d));
  logs.forEach(l=>{ if(l.k==="set"&&l.d===g.start&&pts.length===1&&l.a===g.startAmt) return; v=l.k==="set"?l.a:v+l.a; v=Math.max(0,v); pts.push({t:Math.max(0,monthsBetween(g.start,l.d)),v}); });
  return pts;
}
function recomputeSaved(g){
  let v=g.startAmt; g.log.filter(l=>!l.base).sort((a,b)=>a.d.localeCompare(b.d)).forEach(l=>{ if(l.k==="set"&&l.d===g.start&&l.a===g.startAmt&&v===g.startAmt) return; v=l.k==="set"?l.a:Math.max(0,v+l.a); });
  g.saved=Math.max(0,v);
}
/* 里程碑用真东西：旅行 = 机票 → 住宿 → 吃喝玩 → 预备金；救命的钱 = 够撑几个月；孩子教育金 = 一年一年的学费。
   其他目标照 25% / 50% / 75% / 100%。
   f = 占目标几成（最后一个是 1）；s = 名字；hit = 到了的时候说的话；to = 「再存 RM…，___」 */
const pctWps=()=>WP.map(f=>({f,s:f*100+"%",hit:`到达 ${f*100}% 里程碑`,to:`就到 ${f*100}%`}));
// 第 21 轮：每种目标的线条插图（地面 y=72）。f(…) = 有淡淡底色的形状（上了颜色那段才看得到底色）
const SCF=d=>`<path d="${d}" style="fill:var(--sf,none)"/>`, SCP=d=>`<path d="${d}"/>`, SCC=(x,y,r,f)=>`<circle cx="${x}" cy="${y}" r="${r}"${f?' style="fill:var(--sf,none)"':""}/>`;
const SCLOUD=(x,y)=>SCF(`M${x} ${y}h30a8 8 0 0 0-5-14a10 10 0 0 0-19 1a7 7 0 0 0-6 13z`), SSUN=(x,y)=>SCC(x,y,11,1)+SCP(`M${x} ${y-18}v-4M${x} ${y+18}v4M${x-18} ${y}h-4M${x+18} ${y}h4M${x-13} ${y-13}l-3-3M${x+13} ${y-13}l3-3`);
const SCENE={
  travel:SCP("M26 72V46h16v26M22 46h24M30 40h8")+SCP("M64 64Q200 -4 392 34")+SCLOUD(110,34)+SCLOUD(296,16)+SCF("M206 34l40-12l8-9l5 1l-4 9l13-4q6-1 5 3l-46 17l-14 1z")+SCP("M224 30l-10-12h-6l6 15")
    +SCF("M392 72V40h18v32zM410 72V26h16v46zM426 72V48h18v24zM444 72V34h16v38z")+SCP("M398 48h6M398 58h6M416 34h6M416 46h6M416 58h6M450 42h4M450 54h4M432 56h6")+SCP("M468 72V20M464 30h8M466 20l2-8l2 8"),
  car:SCP("M20 78h24M80 78h24M140 78h24M200 78h24M260 78h24M320 78h24M380 78h24M440 78h24")+SCP("M78 72V56")+SCC(78,44,13,1)+SCF("M150 64V54q0-4 4-4h14l14-14h46l16 14h12q6 0 6 6v8z")+SCP("M186 48l8-8h14v8zM214 48v-8h12l8 8z")
    +SCC(174,66,7,1)+SCC(236,66,7,1)+SSUN(332,24)+SCP("M432 72V22")+SCF("M432 22h24l-6 8l6 8h-24z"),
  house:SCP("M30 72V58M48 72V58M66 72V58M84 72V58M102 72V58M24 63h84")+SCF("M200 72V44h80v28z")+SCP("M190 47L240 12L290 47")+SCP("M262 28V18h9v17")+SCF("M232 72V55h16v17z")+SCF("M208 52h15v11h-15zM257 52h15v11h-15z")
    +SCP("M342 72V56")+SCC(342,44,14,1)+SSUN(426,22),
  emergency:SCP("M40 8l-4 10M64 22l-4 10M92 6l-4 10M118 24l-4 10M146 10l-4 10M334 8l-4 10M360 24l-4 10M388 8l-4 10M414 22l-4 10M442 8l-4 10")
    +SCF("M180 42Q240 -6 300 42Q285 33 270 42Q255 33 240 42Q225 33 210 42Q195 33 180 42z")+SCP("M240 6V0M240 42V64q0 7-7 7q-7 0-7-6")+SCF("M214 72V60l12-9l12 9v12z")+SCF("M252 72V62a6 6 0 0 1 12 0v10z")+SCC(258,52,5,1),
  education:SCF("M86 72V62h74v10zM94 62V52h60v10zM88 52V42h64v10z")+SCP("M100 67h20M106 57h20M98 47h20")+SCF("M200 34L240 18L280 34L240 50z")+SCP("M216 40v14q24 10 48 0V40M280 34v16")+SCC(280,52,2.5,1)
    +SCF("M346 72V42h76v30z")+SCP("M338 44L384 20L430 44M376 72V56h16v16M384 20V6h13l-4 4l4 4h-13M356 52h10M402 52h10"),
  gadget:SCF("M92 72V52h24v20z")+SCP("M116 56q10 0 10 7t-10 7M98 46q-3-5 0-9t0-9M108 46q-3-5 0-9t0-9")+SCF("M172 62V24q0-4 4-4h92q4 0 4 4v38z")+SCP("M156 62h132l-7 9H163z")+SCP("M214 34h16M206 42h32")
    +SCF("M318 70V34q0-4 4-4h22q4 0 4 4v36q0 2-2 2h-26q-2 0-2-2z")+SCP("M328 66h10")+SCP("M412 72V60h20v12zM422 60q-12-8-14-24q10 6 14 24q2-18 14-26q0 16-14 26")
  ,wedding:SCP("M150 72V42Q240 -14 330 42v30")+SCC(226,52,14)+SCC(254,52,14)+SCF("M220 34l6-7l6 7l-6 6z")
    +SCF("M86 42c-10-8-14-14-8-20c4-4 8-2 8 2c0-4 4-6 8-2c6 6 2 12-8 20z")+SCF("M398 34c-8-6-11-11-6-16c3-3 6-2 6 2c0-4 3-5 6-2c5 5 2 10-6 16z")+SCF("M430 58c-6-5-9-9-5-13c2-2 5-1 5 1c0-2 3-3 5-1c4 4 1 8-5 13z"),
  retire:SCP("M120 72Q112 46 126 22")+SCP("M126 22q-20-6-36 6M126 22q18-8 34 4M126 22q-10-14-28-14M126 22q10-14 28-12")+SCC(122,28,3,1)+SCC(131,27,3,1)
    +SCP("M182 72l16-24h12M192 58h30l6 14M198 48l20-8")+SCF("M338 56a24 24 0 0 1 48 0z")+SCP("M262 64q10-6 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0")+SCP("M300 22l8 4l8-4M410 16l7 4l7-4"),
  renovation:SCF("M56 72V30h146v42z")+SCP("M56 44h146M56 58h146M92 30v14M150 30v14M120 44v14M176 44v14M84 58v14M140 58v14M190 58v14")
    +SCP("M250 72L272 18M284 72L306 18M256 60h33M261 48h33M266 36h33M270 26h32")+SCF("M340 24h56v16h-56z")+SCP("M396 32h9v18h-38v8M367 58v14"),
  other:SCF("M96 72v-7h44v7zM98 65v-7h44v7zM94 58v-7h44v7z")+SCC(116,40,7,1)+SCF("M200 52a38 22 0 1 0 76 0a38 22 0 1 0-76 0z")+SCP("M214 70v4M262 70v4M246 32l6-9l5 11M276 46h8v10h-8M228 32h16M196 50q-10-2-8-10")+SCC(264,44,1.5,1)
    +SCF("M384 14l6 13l14 2l-10 10l2 14l-12-7l-12 7l2-14l-10-10l14-2z")};
let SCN=0;
function sceneHTML(g,cls){ const t=SCENE[g.type]?g.type:"other", p=g.status==="done"?1:Math.max(0,Math.min(1,g.saved/Math.max(1,g.target))), id="sc"+(++SCN);
  return `<svg class="scene${cls?" "+cls:""}" data-t="${t}" data-p="${Math.round(p*1000)/10}" viewBox="0 0 480 80" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false"><defs><g id="${id}a">${SCENE[t]}<path d="M0 72H480"/></g><clipPath id="${id}k"><rect x="-10" y="-20" width="${(10+480*p).toFixed(1)}" height="120"/></clipPath></defs><use href="#${id}a" class="sc-b"/><use href="#${id}a" class="sc-c" clip-path="url(#${id}k)"/></svg>`; }
function wpInfo(g){
  const T=Math.max(1,g.target), txt=g.text||g.name||"";
  let L=null, sub="";
  if(hasParts(g)&&partsOn(g).length>1){ const on=partsOn(g), pd=on.filter(p=>p.paid!=null), op=on.filter(p=>p.paid==null), all=[...pd,...op].filter(p=>partAmt(p)>=.5); let c=0;
    if(all.length>1) return {list:all.map((p,i)=>{ c=r2(c+partAmt(p)); return {f:i===all.length-1?1:Math.min(1,c/T),i:p.i||"",s:p.n,hit:p.n+"的钱有了",to:p.n+"的钱就有了",real:true,pid:p.id}; }),parts:true,sub:`拆成 ${all.length} 样${pd.length?` · 买好了 ${pd.length} 样`:"，照这个顺序存"}`}; }
  if(hasParts(g)) return {list:pctWps(),sub:"把大目标拆成四小段"};
  if(g.type==="travel"){
    // same split as the 一句话估算: tickets, rooms, daily spending, then the 10% buffer
    const D=tripDest(txt), tr=g.trip||tripOf(txt), rooms=Math.ceil(tr.p/2);
    const a=D.flight*tr.p, b=D.hotel*tr.n*rooms, c=(D.daily*tr.d+(D.tk||0))*tr.p, all=(a+b+c)*1.1, land=!!D.land;
    L=[{f:a/all,i:land?"🚗":"✈️",s:land?"交通":"机票",hit:land?"交通费有了":"机票钱有了",to:land?"交通费就有了":"机票钱就有了"},
       {f:(a+b)/all,i:"🏨",s:"住宿",hit:"住宿也有了",to:"住宿就有了"},
       {f:(a+b+c)/all,i:"🍜",s:"吃喝玩",hit:"吃喝玩的钱也够了",to:"吃喝玩的钱就够了"},
       {f:1,i:"🧳",s:"出发",hit:"连预备金都有了，可以出发",to:"预备金就有了，可以出发"}];
    sub=`照估算拆开：先存${land?"交通":"机票"}，再存住宿、吃喝玩，最后是 10% 预备金`;
  }
  else if(g.type==="emergency"&&S.expense>0&&T/S.expense>=1.5){
    // how many months of today's spending it covers
    const E=S.expense, M=T/E, mt=String(Math.floor(M*10)/10);
    L=[1,3,6,2,9,12,18,24].filter(m=>m*E<=T*.9).slice(0,3).sort((a,b)=>a-b).map(m=>({f:m*E/T,s:`撑 ${m} 个月`,hit:`救命的钱够撑 ${m} 个月了`,to:`就够撑 ${m} 个月`}));
    L.push({f:1,s:`撑 ${mt} 个月`,hit:`救命的钱存满了，够撑 ${mt} 个月`,to:`就存满了，够撑 ${mt} 个月`});
    sub=`每一站 = 你现在的开销（每月 ${rm(E)}）能撑几个月`;
  }
  else if(g.type==="education"){
    // year by year; each year costs 4% more than the one before
    const yrs=/医科|医生|medic/i.test(txt)?5:4, w=[]; let c=0; for(let i=0;i<yrs;i++){ c+=Math.pow(1+INFL,i); w.push(c); }
    L=(yrs===5?[1,2,3,5]:[1,2,3,4]).map(k=>({f:w[k-1]/c,s:k===1?"第 1 年学费":k===yrs?`${yrs} 年学费`:`前 ${k} 年学费`,
      hit:k===1?"第 1 年的学费有了":k===yrs?`${yrs} 年的学费全部有了`:`前 ${k} 年的学费有了`,to:k===1?"第 1 年的学费就有了":k===yrs?`${yrs} 年的学费就全部有了`:`前 ${k} 年的学费就有了`}));
    L[L.length-1].f=1;
    sub=`一年一年的学费（${yrs} 年，每年贵 4%）`;
  }
  // anything odd (a share that is too small or out of order) falls back to the four quarters
  const okL=L&&L.length>=2&&L[L.length-1].f===1&&L.every((x,i)=>isFinite(x.f)&&x.f>=.02&&(i===0||x.f-L[i-1].f>=.03));
  if(!okL) return {list:pctWps(),sub:"把大目标拆成四小段"};
  L.forEach(x=>x.real=true);
  return {list:L,sub};
}
const wpsOf=g=>wpInfo(g).list;
// milestone labels: each column is as wide as its stretch of the track, so a label (right-aligned) sits under its dot;
// a short stretch still gets room for its label
// 第 14 轮：里程碑站点放图标（32px 圈 + 16px 图标）。超过 6 站 → 24px 圈；站跟站有点近 → 手机上 24px 圈；更近 → 照旧小圆点
const msiCls=L=>{ if(!L.length||!L.every(x=>x.i)) return ""; let d=1; L.forEach((x,i)=>{ if(i) d=Math.min(d,x.f-L[i-1].f); }); return d<.075?"":L.length>6?" msi sm xs":d<.11?" msi sm":" msi"; };
const msCols=L=>L.map((x,i)=>`minmax(min(72px,22%),${Math.round((x.f-(i?L[i-1].f:0))*1000)}fr)`).join(" ");
// 救命的钱满不满看金额：标记完成之后用掉了，或者存到一半就标记完成，都不算满
const efFull=()=>GOALS.some(g=>g.type==="emergency"&&g.status!=="paused"&&g.saved>=g.target);
const efHas=()=>GOALS.some(g=>g.type==="emergency"&&g.status!=="paused");
// 步骤做好了没有：「先留好救命的钱」救命的钱满了就自动打勾；没有建这个目标的，可以按「我已经有了」
const stepDone=(g,x)=>x.k==="ef"?(efFull()||(!efHas()&&!!g.steps.ef)):!!g.steps[x.k];
/* ================= 先后顺序（目标互相影响） =================
   S.order = 目标 id 和 "debt"（多还高利息债）排的先后，用户在「我的目标」拖。没排过就照 Brader 的顺序：
   救命的钱 → 多还高利息债 → 其他目标（期限近的先）。新目标放最后。
   每个月的盈余照这个顺序分，见下面的 flowSim()。 */
const DROW="debt";
const byDl=(a,b)=>a.deadline.localeCompare(b.deadline);
function braderOrder(){ const ef=GOALS.filter(g=>g.type==="emergency").sort(byDl), rest=GOALS.filter(g=>g.type!=="emergency").sort(byDl); return [...ef.map(g=>g.id),DROW,...rest.map(g=>g.id)]; }
function orderAll(){ const has=new Set(GOALS.map(g=>g.id));
  if(!Array.isArray(S.order)||!S.order.length) return braderOrder();
  const o=S.order.filter((x,i,a)=>a.indexOf(x)===i&&(x===DROW||has.has(x)));
  if(!o.includes(DROW)){ let i=0; while(i<o.length&&(GOALS.find(g=>g.id===o[i])||{}).type==="emergency") i++; o.splice(i,0,DROW); }
  GOALS.forEach(g=>{ if(!o.includes(g.id)) o.push(g.id); }); // 不在顺序里的（例如旧备份）放最后
  return o; }
const debtRowOn=()=>S.income>0&&hiDebts().length>0;
const activeSorted=()=>{ const R=new Map(orderAll().map((id,i)=>[id,i])); return GOALS.filter(g=>g.status==="active").sort((a,b)=>R.get(a.id)-R.get(b.id)); };
// 「我的目标」看得到的先后：进行中的目标 + 多还高利息债（有高利息债、填了收入才有）
function visOrder(){ const on=debtRowOn(); return orderAll().filter(id=>id===DROW?on:(GOALS.find(g=>g.id===id)||{}).status==="active"); }
// 看得到的换成新的先后；暂停、完成的目标留在原来的位置，恢复时回到原位
function mergeVis(ids){ const all=orderAll(), vs=new Set(visOrder()); let k=0; return all.map(id=>vs.has(id)?ids[k++]:id); }
function setVisOrder(ids){ S.order=mergeVis(ids); }
// 放在看得到的第 pos 个（从 0 算）；不填 = 最后
function insertAt(id,pos){ const all=orderAll().filter(x=>x!==id), vis=visOrder().filter(x=>x!==id);
  if(pos==null||pos>=vis.length) all.push(id); else all.splice(all.indexOf(vis[pos]),0,id); S.order=all; }

/* ================= steps (Brader method) ================= */
function stepsFor(g,s){
  const L=[], O=s.O;
  if(g.type!=="emergency") L.push({k:"ef",h:"先留好救命的钱",d:`${efMonths(S)} 个月的开销：一个月放 savings account，其余放 MMF（像定存，但 1-2 天就拿得到）。这是理财九大阶梯的第一步，还没存够之前，投资、买房买车都先放一边，不然一生病、车坏，就要在亏损的时候被逼卖掉投资。`});
  L.push({k:"acct",h:`另外开一个户口，叫「${g.name}」`,d:"Brader 的做法：有三个目标，就把储蓄分三份，各自买不同的产品。分开放，这笔钱就只做这一件事。"});
  const mi=g.status==="active"&&g.saved<g.target&&!isExp(g,s)?mInfo(g):null, au=isExp(g,s)?null:mi&&mi.hasI?mi.share:Math.round(planM(g,s));
  L.push({k:"auto",h:au>0?"每个月发薪水那天，自动转本月计划的金额":"每个月发薪水那天，自动转一笔钱",d:(au===0&&mi&&mi.under?"这个月照先后顺序还分不到钱，等分到了再设。":"")+"先付钱给未来的自己：一拿到薪水马上先存，剩下的钱才去分配固定开销和娱乐。投资最难的不是选对哪一支 ETF，而是坚持，手动做两三个月就会停，所以要 set 成自动。"});
  O.how.forEach((h,i)=>L.push({k:"o_"+s.key+"_"+i,h,d:i===0?O.what:""}));
  const t=g.type, e=g.extra||{};
  const I=S.income||0, D=S.debt||0, yn=ok=>ok?"符合":"超过";
  if(t==="car"){ let d1="Brader 的 1/15/35：车价不超过一年收入；车贷月供不超过净收入 15%；所有贷款月供加起来不超过净收入 35%。在「我的资料」填收入，就会帮你算。";
    if(I>0&&e.carPrice>0){ const p=e.carPrice, yr=I*12, T=carTier(I), yrs=p<=yr?T.yrs:Math.min(T.yrs,5), ln=p*(1-T.dp), m=(ln+ln*CAR_LOAN_RATE*yrs)/(yrs*12);
      const ok1=p<=yr, ok2=m<=I*.15, ok3=m+D<=I*.35;
      d1=`以今天的车价 ${rm(p)}、今天的净收入 ${rm(I)} 算：① 车价不超过一年收入 ${rm(yr)}，${yn(ok1)}；② 照买车法则你属于 ${T.lb}，首期 ${Math.round(T.dp*100)}%、${p>yr&&T.yrs>5?"车价超过一年收入，就不应该拉长年期，照 5 年算":"最多供 "+yrs+" 年"}，车贷月供约 ${rm(m)}（年利 ${+(CAR_LOAN_RATE*100).toFixed(2)}%），不超过净收入 15%（${rm(I*.15)}），${yn(ok2)}；③ 加上现有月供 ${rm(D)} 共 ${rm(m+D)}，不超过净收入 35%（${rm(I*.35)}），${yn(ok3)}。${ok1&&ok2&&!ok3?"前两关过了、第三关不过，这时候你应该做的是延迟你的消费欲望。":""}`; }
    L.push({k:"c1",h:"用 1/15/35 检查买不买得起",d:d1});
    L.push({k:"c2",h:"首期要放多一点",d:"车贬值很快：新车一落地马上掉 20%，第五年只剩一半。首期放太少，早卖可能还要倒贴银行。把贷款期限拉长、让月供看起来比较便宜，是车行常用的手段，理想是供五年。"});
    L.push({k:"c3",h:"打算驾七到十年才换",d:"每三到五年就换一辆新车，其实是拥有汽车最昂贵的方式。第六、七、八年之后，每年只贬值三到五千块，车驾越久越划算。"}); }
  if(t==="house"){ let d1="Brader 的 5/30/35：房价不超过年收入五倍；房贷不超过净收入 30%；所有贷款月供加起来不超过净收入 35%。以四厘、三十年算，每 RM100,000 房贷月供约 RM475。";
    if(I>0&&e.housePrice>0){ const p=e.housePrice, yr=I*12, ln=p*HOUSE_LOAN_PCT, m=ln*HOUSE_PMT_PER_100K/100000;
      d1=`以今天的房价 ${rm(p)}、今天的净收入 ${rm(I)} 算：① 房价不超过年收入五倍（${rm(yr*5)}），${yn(p<=yr*5)}；② 贷 ${Math.round(HOUSE_LOAN_PCT*100)}% 是 ${rm(ln)}，以四厘、三十年算月供约 ${rm(m)}，不超过净收入 30%（${rm(I*.3)}），${yn(m<=I*.3)}；③ 加上现有月供 ${rm(D)} 共 ${rm(m+D)}，不超过净收入 35%（${rm(I*.35)}），${yn(m+D<=I*.35)}。银行只会算你供不供得起，不会理你还了房贷过后，到底还有没有钱存下来过好日子。`; }
    const hp=e.housePrice>0?e.housePrice:0;
    L.push({k:"h1",h:"用 5/30/35 检查买不买得起",d:d1});
    L.push({k:"h2",h:"律师费、印花税之外，另外准备房价 20%",d:`${hp?`房价 ${rm(hp)} 的 20% 是 ${rm(hp*.2)}，`:""}用来应付装修（10%–15%）和突发开销，二手房再多 5% 做维修。不要用救命的钱付。`});
    L.push({k:"h3",h:"用 7% 法则比一比租房",d:`房价 × 7% = 一年的拥有成本（维修、管理费和 property tax、首期和利息的资金成本）。${hp?`${rm(hp)} × 7% = 每年 ${rm(hp*.07)}，大约每个月 ${rm(hp*.07/12)}；同区租金低过这个，租比较划算。`:""}不用怕有钱买不到房，40 岁都不迟。`}); }
  if(t==="education"){ L.push({k:"e1",h:"上 studymalaysia.com 查清楚学费",d:"不用猜，查到实际数字再改目标金额。Brader 的参考（2024）：本地大学读 business，一年约 RM45,000。"});
    L.push({k:"e2",h:"先顾好自己的退休，再存教育金",d:"理财九大阶梯里，每月投资 10% 做退休是第 5 步，孩子教育金是第 6 步。父母都想把最好的留给孩子，但你要先学会爱自己，不能牺牲掉自己的投资和储蓄。"});
    L.push({k:"e3",h:"开 SSPN，一年存满 RM8,000",d:"SSPN 一年可以扣税八千块。Tax relief 是包赚的回报：tax bracket 25% 的话，八千块放 SSPN 就扣税两千块。"}); }
  if(t==="wedding"){ L.push({k:"w1",h:"跟另一半做一份共同预算",d:"列出两个人的收入、重要开销（包括一年一次的大开销）、每个月想存多少来完成你们的目标。合理的家庭开销可以用 EPF 的 Belanjawanku app 参考，华人一般可以再加 30%。"});
    L.push({k:"w2",h:"先讲自己的计划，不归咎对方",d:"手指指自己，不要指外面，你指外面就是吵架了。可以这样开场：「我想把你放进我的理财计划里面，因为你是我人生最重要的一项规划。」再一起讨论怎样提高收入。"});
    L.push({k:"w3",h:"开一个 joint account，各自留固定零用钱",d:"账单、投资、储蓄从 joint account 自动转；各自一张 debit card，每个月固定一笔自由花费，不需要交代。Brader 很鼓励老公老婆都要有自己的私房钱。"}); }
  if(t==="retire"){ [
      ["用 Magic Number 算需要多少","年开销 ÷ Magic Number = 退休需要的钱（6% 回报、4% 通胀）。比如说每月花 RM5,000，一年 RM60,000 ÷ 4% = RM1.5 million，大约撑三十三年；只要撑二十年用 6%，要撑四十年用 3.5%。"],
      ["查 EPF 到时会有多少","登入 KWSP i-Akaun 看余额，再估退休时会有多少。比如说三十五岁、EPF 有 RM100k、薪水 RM5,000（11% + 12%、5.5%），二十年后大约 RM802k。"],
      ["算还差多少，把目标改成这个差额","需要的钱 − EPF 会有的钱 = retirement shortfall，这才是要自己投资补上的。你是很难靠存钱的方式去累积到这笔钱的，你一定要靠投资。"],
      ["先用满扣税额：PRS 一年 RM3,000","理财九大阶梯第 4 步：投资前先 max out tax relief（PRS、EPF 自愿供款）。Tax bracket 25% 的话，三千块放 PRS 扣税 750 块，等于马上 25% 回报。"],
      ["每月抽薪水 10% 做退休投资，从 ETF 开始","EPF 是退休的基础，但光靠 EPF 是不够的。Brader 的例子：每月额外投薪水 10%、10% 回报，六十岁的时候比只靠 EPF 多出大约两百万。"],
      ["每次加薪，一半拿去投资","50% 法则：加薪五百块，两百五十提高生活、两百五十投资。投资比例慢慢从 10% 提高到 25%。"],
      ["退休前把房贷以外的债务都还清","这是理财九大阶梯的第 8 步。"]
    ].forEach(([h,d],i)=>L.push({k:"rp"+i,h,d})); }
  if(t==="emergency"){ L.push({k:"m1",h:"一个月开销放 savings account",d:"车坏了、生病了，马上提得到。银行户口最多放一个月的开销，放太多会不小心花掉。"});
    L.push({k:"m2",h:"其余放 MMF，千万不要放 EPF、储蓄保险或股票",d:"这些没有流动性，或者要用的时候可能刚好在亏损。MMF 要等一两天才拿到，刚好挡住冲动消费。"});
    L.push({k:"m3",h:"存够了就停，多出来的拿去投资",d:"EF 不是讲越多越好。存够了还一直放，就会迟迟都不能投资，错过复利。"});
    L.push({k:"m4",h:"下一步：还清超过 8% 利息的债",d:"Brader 的顺序：先存满紧急存款，再还卡债、personal loan 这些超过 8% 利息的债。不然一有紧急状况又要刷卡应急，回到原点。房贷、车贷 3%–6% 不用急着还。"}); }
  if(t==="gadget"){ L.push({k:"g1",h:"如果用分期，分期也算进 35%",d:`所有贷款月供加起来不能超过净收入的 35%${S.income?`（你的上限是 ${rm(S.income*.35)}）`:""}。${I>0?`以今天的收入算，现有月供 ${rm(D)}，还能再背 ${rm(Math.max(0,I*.35-D))}。`:""}只用 0% 分期（installment），而且要过得了买三次测试；只看每个月供两百块就觉得负担得起，那个不是理财，是冲动消费。`});
    L.push({k:"g2",h:"先做「买三次测试」",d:`这个东西你有能力买三次吗？${g.target>0?`${rm(g.target)} 买三次是 ${rm(g.target*3)}，`:""}会有压力就先存钱，或者降级消费。`}); }
  if(["travel","gadget","renovation","other"].includes(t)) L.push({k:"x1",h:"这笔钱来自每月盈余，不动救命的钱",d:"救命的钱只给失业、生病、车坏这些突发状况。不是 100% 需要的，延迟三天再问自己一次；Promotion 不是省钱，一千块的东西卖六百，你不是省了四百，而是多花了六百。"});
  L.push({k:"rev",h:"每个月更新一次进度",d:"存了钱就按「存钱」记下来，会不会晚，马上看得到。"});
  return L;
}

/* ================= icons ================= */
const IC={cog:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',

  home:'<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 6h3v1.5A3.5 3.5 0 0 1 16.6 11M7 6H4v1.5A3.5 3.5 0 0 0 7.4 11"/>',
  pause:'<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  save:'<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 21h16"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  more:'<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
  back:'<path d="M15 18l-6-6 6-6"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3z"/>',
  alert:'<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17.5v.01"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16 10"/>',
  spark:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z"/>',
  chat:'<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff:'<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7c1.9 0 3.5-.6 4.9-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  key:'<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9"/>',
  sound:'<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  mute:'<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  play:'<path d="M8 5.5v13l10-6.5-10-6.5z"/>',
  stop:'<path d="M9 6v12M15 6v12"/>',
  tick:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  flow:'<path d="M4 8h15M15 4l4 4-4 4"/><path d="M20 16H5M9 12l-4 4 4 4"/>',
  trend:'<path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/><path d="M15 6h5v5"/>',
  receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
};
Object.assign(IC,{pen:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',piggy:'<path d="M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-3a3.16 3.16 0 0 0 2-2h1a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-1a5 5 0 0 0-2-4V3a4 4 0 0 0-3.2 1.6l-.3.4H11a6 6 0 0 0-6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1z"/><path d="M16 10h.01"/><path d="M2 8v1a2 2 0 0 0 2 2h1"/>'});
const svgI=n=>`<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${IC[n]}</svg>`;

/* ================= 特效开关：酷炫 / 简洁（只存在这台机器）
   自己选过就照自己选的。没选过就自动判断：默认酷炫，设备太弱或跑起来太卡就换成简洁。 ================= */
const FXKEY="brader-fx", FXAUTOKEY="brader-fx-auto";
// 安静（2026-11-20）：平常的画面不放一直在动的装饰（背景粒子、光线、Brader 的话轮播）。改成 true 就会回来
const AMBIENT=false;
const FXPREF=(()=>{ try{ return localStorage.getItem(FXKEY); }catch(e){ return null; } })();
const weakDevice=()=>{ const n=navigator, c=n.connection; return !!((c&&c.saveData)||(n.deviceMemory&&n.deviceMemory<=2)||(n.hardwareConcurrency&&n.hardwareConcurrency<=2)); };
let FXAUTO=FXPREF==null;
let FX=(()=>{ if(FXPREF!=null) return FXPREF!=="off"; try{ if(localStorage.getItem(FXAUTOKEY)==="off") return false; }catch(e){} return !weakDevice(); })();
const fxOn=()=>FX&&!REDUCE.matches;
// 连续两段（每段 2.5 秒）都低于 24 帧才换，偶尔卡一下不算
function watchFX(){
  if(!FXAUTO||!fxOn()) return;
  const SPAN=2500, MIN_FPS=24, TIMES=2; let t0=0, n=0, slow=0, last=0;
  const tick=now=>{ if(!FXAUTO||!fxOn()) return;
    if(document.hidden||(last&&now-last>3000)){ t0=0; n=0; slow=0; } // 切去别的 App 回来，这段不算
    else if(!t0){ t0=now; n=0; }
    else{ n++; if(now-t0>=SPAN){ slow=n*1000/(now-t0)<MIN_FPS?slow+1:0; t0=now; n=0; if(slow>=TIMES){ autoSimple(); return; } } }
    last=now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function autoSimple(){ FXAUTO=false; FX=false; try{ localStorage.setItem(FXAUTOKEY,"off"); }catch(e){} applyFX(); particles(); softRender(); toast("这台设备跑特效有点吃力，已换成简洁。想改回来，到菜单按「特效」","info"); }
function applyFX(){ document.documentElement.classList.toggle("fx",fxOn()); }
// Animated Theme Toggler: the new look spreads out in a circle from the switch
function circleSwap(run,origin){
  const r=origin&&origin.getBoundingClientRect?origin.getBoundingClientRect():null;
  if(r&&r.width&&r.right>0&&r.left<innerWidth&&document.startViewTransition&&!REDUCE.matches){
    const x=r.left+r.width/2, y=r.top+r.height/2, R=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
    try{ const t=document.startViewTransition(run); t.ready.then(()=>document.documentElement.animate({clipPath:[`circle(0px at ${x}px ${y}px)`,`circle(${R}px at ${x}px ${y}px)`]},{duration:650,easing:"ease-in-out",pseudoElement:"::view-transition-new(root)"})).catch(()=>{}); }
    catch(e){ run(); }
  } else run(); }
function setFX(on,origin){
  FXAUTO=false;
  circleSwap(()=>{ FX=on; try{ localStorage.setItem(FXKEY,on?"on":"off"); localStorage.removeItem(FXAUTOKEY); }catch(e){} applyFX(); particles(); ENTER=true; MEM.clear(); render(); },origin);
  toast(on?"特效：酷炫":"特效：简洁","info"); }
/* 主题（只存在这台机器）：默认浅色，开关是「深色主题」 */
const THKEY="brader-theme";
let LIGHT=(()=>{ try{ return localStorage.getItem(THKEY)!=="dark"; }catch(e){ return true; } })(); // 默认浅色
function applyTheme(){ document.documentElement.classList.toggle("light",LIGHT); const m=document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content",LIGHT?"#F6F2EA":"#0E1626"); }
function setTheme(on,origin){
  circleSwap(()=>{ LIGHT=on; try{ localStorage.setItem(THKEY,on?"light":"dark"); }catch(e){} applyTheme(); particles(); render(); },origin);
  toast(on?"浅色主题":"深色主题","info"); }
/* 遮住金额: formatters print RM ****, and anything else that looks like an amount (e.g. inside a goal name) is masked as it appears */
const MONEY_RE=/RM\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|M|mil|million|万))?/g, MONEY_T=/RM\s?\d/;
const noMask=n=>{ const p=n.nodeType===3?n.parentElement:n; return !p||!!p.closest("[data-nomask],textarea,script,style"); };
function maskText(n){ if(MONEY_T.test(n.nodeValue)&&!noMask(n)) n.nodeValue=n.nodeValue.replace(MONEY_RE,MASK); }
function maskAttrs(el){ if(noMask(el)) return; ["title","aria-label","placeholder"].forEach(a=>{ const v=el.getAttribute&&el.getAttribute(a); if(v&&MONEY_T.test(v)) el.setAttribute(a,v.replace(MONEY_RE,MASK)); }); }
function maskAll(root){
  if(root.nodeType===3){ maskText(root); return; } if(root.nodeType!==1) return;
  maskAttrs(root); root.querySelectorAll("[title],[aria-label],[placeholder]").forEach(maskAttrs);
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT); let n; while((n=w.nextNode())) maskText(n); }
const MO=typeof MutationObserver!=="undefined"?new MutationObserver(recs=>{ recs.forEach(r=>{
  if(r.type==="childList") r.addedNodes.forEach(maskAll); else if(r.type==="characterData") maskText(r.target); else if(r.type==="attributes") maskAttrs(r.target); }); }):null;
function applyHide(){ document.documentElement.classList.toggle("hide",HIDE); if(!MO) return;
  if(HIDE){ maskAll(document.body); MO.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["title","aria-label","placeholder"]}); } else MO.disconnect(); }
function setHide(on){ HIDE=on; try{ localStorage.setItem(HIDEKEY,on?"on":"off"); }catch(e){} applyHide(); render(); toast(on?"金额已遮住，再按一次就显示":"金额已显示","info"); }
const rnd=(a,b)=>a+Math.random()*(b-a);
// 流星、涟漪、跑动边框、闪光、反光这些平常一直在动的装饰已经拿掉（2026-11-20），留着空的函数，旧的呼叫不用改
const meteorsHTML=n=>""; 
const rippleHTML="";
const beamHTML=()=>"";
const glareHTML="";
const sparklesHTML=()=>"";

/* ================= motion: Number Ticker + Animated Circular Progress Bar (Magic UI, plain JS) ================= */
const MEM=new Map();
function tween(from,to,dur,step,ease){
  if(REDUCE.matches||from===to||!isFinite(from)||!isFinite(to)){ step(to); return; }
  const t0=performance.now(); step(from);
  const f=now=>{ const k=Math.min(1,(now-t0)/dur), e=ease?ease(k):1-Math.pow(1-k,3); step(from+(to-from)*e); if(k<1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
const FMT={rm:v=>rm(v),pct:v=>Math.round(v)+"%",int:v=>String(Math.round(v)),num:v=>fmtMoney(v,{sym:false})};
// cubic-bezier 曲线（给 tween 用）：EASE_X = cubic-bezier(.16,1,.3,1)，先快后慢
function bez(x1,y1,x2,y2){ const A=(a,b)=>1-3*b+3*a, B=(a,b)=>3*b-6*a, C=a=>3*a, f=(t,a,b)=>((A(a,b)*t+B(a,b))*t+C(a))*t, d=(t,a,b)=>(3*A(a,b)*t+2*B(a,b))*t+C(a);
  return x=>{ if(x<=0) return 0; if(x>=1) return 1; let t=x; for(let i=0;i<10;i++){ const e=f(t,x1,x2)-x, s=d(t,x1,x2); if(Math.abs(e)<1e-6||Math.abs(s)<1e-6) break; t=Math.min(1,Math.max(0,t-e/s)); } return f(t,y1,y2); }; }
const EASE_X=bez(.16,1,.3,1);
/* 大数字里的「RM」缩小 0.5 倍、淡一点（共用）。用法：
   rmBig(1800) → 不会动的大数字；rmBig(1800,"pz-n") → 数字会滚动（data-tk，跟 tk() 一样，RM 不跟着滚）。
   放在大字的元素里面就好（例如 <b class="pz-big">${rmBig(v,"key")}</b>），CSS 是 .rmc。
   遮住金额（H）时一样是「RM ****」，textContent 跟 rm(v) 完全一样（测试、读屏都不变）。 */
const rmBig=(v,key)=>`${v<0?"−":""}<span class="rmc">${CUR_SYM}</span>${key?tk(key,Math.abs(v),"num"):`<span>${FMT.num(Math.abs(v))}</span>`}`;
// gauge: primary arc = progress, secondary arc = what is left, with a small gap between them (like Magic UI's gauge)
const RC=2*Math.PI*45, GAP=5;
function setGauge(el,v){
  const pc=Math.max(0,Math.min(100,v*100)), gap=pc>0.5&&pc<99.5?GAP:0, rest=Math.max(0,100-pc-2*gap);
  const c1=el.querySelector(".g1"), c2=el.querySelector(".g2");
  c1.setAttribute("stroke-dasharray",(pc*RC/100).toFixed(2)+" "+RC.toFixed(2)); c1.style.opacity=pc>0.2?1:0;
  c2.setAttribute("stroke-dasharray",(rest*RC/100).toFixed(2)+" "+RC.toFixed(2)); c2.style.opacity=rest>0.2?1:0;
  c2.setAttribute("transform",`rotate(${(-90+(pc+gap)*3.6).toFixed(2)} 50 50)`);
}
const gauge=(p,key,tk)=>`<svg viewBox="0 0 100 100" data-gauge="${key}" data-to="${p}" aria-hidden="true" focusable="false"><circle class="g2" cx="50" cy="50" r="45"/><circle class="g1" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"/>${tk||""}</svg>`;
// numbers only roll when they change (after an update); on a fresh page they show straight away
// 手机：只有打开网站时和数字真的变了才播，来回换页直接显示
function runAnims(root){
  const still=isPh()&&PZSEEN, from0=(k,to)=>MEM.has(k)?MEM.get(k):still?to:0;
  root.querySelectorAll("[data-tk]").forEach(el=>{ const k=el.dataset.tk, to=+el.dataset.to, f=FMT[el.dataset.f||"rm"], up=!MEM.has(k)&&fxOn()&&!still, from=MEM.has(k)?MEM.get(k):up?0:to; MEM.set(k,to); tween(from,to,up?1000:600,v=>{ el.textContent=f(v); }); });
  root.querySelectorAll("[data-left]").forEach(el=>{ const k=el.dataset.left, to=+el.dataset.to, from=from0(k,to); MEM.set(k,to); tween(from,to,800,v=>{ el.style.left=v+"%"; }); });
  root.querySelectorAll("[data-bar]").forEach(el=>{ const k=el.dataset.bar, to=+el.dataset.to, from=from0(k,to); MEM.set(k,to); tween(from,to,650,v=>{ el.style.width=v+"%"; }); });
  root.querySelectorAll("[data-gauge]").forEach(el=>{ const k=el.dataset.gauge, to=+el.dataset.to, from=from0(k,to); MEM.set(k,to); tween(from,to,+el.dataset.dur||800,v=>setGauge(el,v),el.dataset.ease==="x"?EASE_X:null); });
  if(root===document&&root.querySelector("#main [data-tk],#main [data-gauge],#main [data-bar]")) PZSEEN=true;
}
const tk=(key,v,f="rm")=>`<span data-tk="${key}" data-to="${v}" data-f="${f}">${FMT[f](v)}</span>`;

/* ================= chart ================= */
// 第 10 轮：大卡的预计月份（renderGoal 记下来；图上预计线的终点用同一个，两边不会说不一样）
let GETA={id:null,ym:null};
function chartGeo(g,s){
  const PH=isPh(), W=PH?(innerWidth<360?330:400):640, H=PH?(innerWidth<360?260:290):260, R=PH?12:16, T=PH?30:28, B=PH?44:34;
  const yl=v=>HIDE?"":fmtMoney(v,{sym:false,k:1,raw:1});
  const Lp=HIDE?12:Math.max(PH?34:38,Math.ceil(yl(g.target/2).length*(PH?9.6:8.4))+14);
  const act=actualSeries(g), total=s.total, nowT=s.elapsed, live=g.status==="active"&&g.saved<g.target&&s.left>0;
  const tOf=ym=>Math.max(0,monthsBetween(g.start,deadlineDate(ym)));
  // 预计线：今天的余额 → 每个月照先后顺序分到的钱（flowView 的 ser，第 k 笔 = finYM(k) 那个月）→ 大卡的预计月份存够
  let proj=null; const FX=live?flowOf(g.id):null;
  if(FX&&FX.ser&&FX.ser.length>1){ const ey=GETA.id===g.id?GETA.ym:isFinite(FX.fin)?finYM(FX.fin):null, capT=ey?tOf(ey):total+Math.max(12,total*.5), pts=[{t:nowT,v:g.saved}];
    for(let k=1;k<FX.ser.length;k++){ const ym=finYM(k), t=Math.max(nowT+.05,tOf(ym)); if((ey&&ym>=ey)||t>capT) break; pts.push({t,v:Math.min(g.target,FX.ser[k])}); }
    if(ey) pts.push({t:Math.max(nowT+.05,tOf(ey)),v:g.target});
    if(pts.length>1) proj={pts,ey,late:!ey||ey>g.deadline,endT:pts[pts.length-1].t}; }
  const projAt=t=>{ if(!proj) return null; const P=proj.pts; if(t<P[0].t-1e-6||t>P[P.length-1].t+1e-6) return null; for(let i=1;i<P.length;i++) if(t<=P[i].t+1e-9){ const a=P[i-1],b=P[i],f=b.t-a.t<1e-9?1:(t-a.t)/(b.t-a.t); return a.v+(b.v-a.v)*f; } return P[P.length-1].v; };
  const endT=Math.max(total,act.length?act[act.length-1].t:0,proj?proj.endT:0,1);
  const planAt=t=>Math.min(g.target*1.2,fv(g.startAmt,s.plan,s.r,t));
  const max=Math.max(g.target,...act.map(p=>p.v))*1.1||1;
  const x=t=>Lp+(W-Lp-R)*t/Math.max(1,endT), y=v=>T+(H-T-B)*(1-v/max);
  return {W,H,Lp,R,T,B,act,endT,planAt,max,x,y,nowT,total,proj,projAt,yl,live,tOf};
}
// 字大约多宽（中文 1 个字 = 1em，数字和英文约 0.6em）
const chW=(t,fs)=>[...String(t)].reduce((a,c)=>a+(c.charCodeAt(0)<128?.6:1),0)*fs;
// 新目标、一笔都还没存：空白提示 + 存钱（保留目标虚线、今天、期限）
function chartEmpty(g,s){ const PH=isPh(), W=PH?(innerWidth<360?330:400):640, H=PH?230:210, Lp=12, R=PH?12:16, T=40, B=36, fs=PH?16:14, total=Math.max(1,s.total), nowT=Math.min(total,s.elapsed);
  const x=t=>Lp+(W-Lp-R)*t/total, yT=T+8, y0=H-B, dl=`期限 ${ymLabel(g.deadline)}`, nx=x(nowT), dx=x(total);
  return `<div class="ch-empty"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">
    <line class="ch-grid" x1="${Lp}" x2="${W-R}" y1="${y0}" y2="${y0}"/>
    <line class="ch-goal" x1="${Lp}" x2="${W-R}" y1="${yT}" y2="${yT}"/><text class="ch-goalt" x="${Lp+4}" y="${yT-9}">目标 ${rm(g.target)}</text>
    <line class="ch-now" x1="${nx}" x2="${nx}" y1="${yT}" y2="${y0}"/><text class="ch-nowt" x="${nx}" y="${H-12}" text-anchor="${nx-chW("今天",fs)/2<Lp?"start":"middle"}">今天</text>
    <line class="ch-dl" x1="${dx}" x2="${dx}" y1="${yT-14}" y2="${y0}"/>${nx+chW("今天",fs)+12<dx-chW(dl,fs)?`<text class="ch-dlt" x="${dx}" y="${H-12}" text-anchor="end">${dl}</text>`:""}
  </svg><div class="ch-emc"><p>第一笔存进来，这里会长出一条青绿的线。</p><button class="btn pri" type="button" id="chDep">${svgI("piggy")}存钱</button></div></div>`; }
function progressChart(g,s,FH){
  if(g.status==="active"&&!g.log.length&&g.saved<g.target) return chartEmpty(g,s);
  const G=chartGeo(g,s), {W,H,Lp,R,T,B,act,endT,x,y,nowT,total,proj,live}=G, PH=isPh(), fs=PH?16:14;
  const path=a=>a.map((p,i)=>(i?"L":"M")+x(p.t).toFixed(1)+" "+y(p.v).toFixed(1)).join(" ");
  const actStep=[]; act.forEach((p,i)=>{ if(i) actStep.push({t:p.t,v:act[i-1].v}); actStep.push(p); }); actStep.push({t:nowT,v:act[act.length-1].v});
  const late=!!proj&&proj.late, dlX=x(total), y0=y(0), yT=y(g.target), nX=x(nowT), nY=y(g.saved);
  // 照计划：填了收入 = 今天 → 期限存够；没填收入 = 原本的计划（从开始那天）。跟预计线差不到 8 就不画（叠在一起）
  let plan=null;
  if(live&&total>nowT+.5){ const pa=FH?(t=>g.saved+(g.target-g.saved)*Math.max(0,t-nowT)/(total-nowT)):(t=>Math.min(g.target,fv(g.startAmt,s.plan,s.r,t)));
    const P=[]; if(FH) P.push({t:nowT,v:g.saved},{t:total,v:g.target}); else for(let i=0;i<=Math.ceil(total);i++){ const t=Math.min(total,i); P.push({t,v:pa(t)}); }
    const near=!!proj&&!proj.late&&proj.pts.filter(p=>p.t<=total+1e-6).every(p=>Math.abs(y(pa(p.t))-y(p.v))<8);
    if(!near) plan=P; }
  // 横轴下面：期限 > 今天 > 开始（太挤就少写一个）
  const XL=[], box=[], putX=(t,txt,cls,start)=>{ const w=chW(txt,fs), cx=x(t); let x0=start?cx:cx-w/2; x0=Math.max(2,Math.min(W-2-w,x0)); if(box.some(b=>x0<b[1]+10&&x0+w>b[0]-10)) return; box.push([x0,x0+w]); XL.push(`<text class="${cls}" x="${x0.toFixed(1)}" y="${H-10}">${txt}</text>`); };
  putX(total,`期限 ${ymLabel(g.deadline)}`,"ch-dlt"); if(live) putX(nowT,"今天","ch-nowt"); putX(0,ymLabel(String(g.start).slice(0,7)),"ch-ax",true);
  const yt=[0,.5].map(f=>g.target*f);
  // 会晚的那一段：期限 → 预计（存不够就到最右边）
  const bx1=late?(proj.ey?x(proj.endT):W-R):0, bw=Math.max(0,bx1-dlX), bT=proj&&!proj.ey?"照现在存不够":"晚了这一段";
  const bTx=bw>=chW(bT,fs)+8?bT:bw>=chW("晚了",fs)+6?"晚了":""; // 窄的手机写短一点，琥珀一定配字
  const atDl=late?G.projAt(total):null, atL0=atDl!=null&&atDl<g.target-.5?"到期限时约 "+rm(atDl):"", atL=!atL0?"":(dlX-8-chW(atL0,fs)*1.08>=x(nowT)+24?atL0:dlX-8-chW("约 "+rm(atDl),fs)*1.08>=x(nowT)+24?"约 "+rm(atDl):""); // 窄的时候写短一点，放不下就不写（点还在）
  const eT=proj&&proj.ey?`预计 ${ymLabel(proj.ey)}`:"", eX=proj&&proj.ey?x(proj.endT):0, eA=eX+chW(eT,fs)/2>W-2?"end":eX-chW(eT,fs)/2<Lp?"start":"middle";
  const dotLbl=rm(g.saved), dlw=chW(dotLbl,fs), dotBelow=nY-14<yT+fs+4, dL=nX-8-dlw>=Lp-4, dA=dL?"end":"start", dX=dL?nX-8:nX+8;
  // 今天那一点的金额会碰到「到期限时约」就不写（大卡上面已经有）
  const dY=dotBelow?nY+fs+8:nY-10, dx0=dL?dX-dlw:dX, ax1=dlX-8, ax0=ax1-chW(atL,fs), dotHit=!!atL&&dx0<ax1+4&&dx0+dlw>ax0-4&&Math.abs(dY-(y0-10))<fs+4;
  const aria=`进度图：现在 ${rm(g.saved)}，目标 ${rm(g.target)}${proj?proj.ey?`，照你排的先后，预计 ${ymLabel(proj.ey)} 存够`:"，照现在存不够":""}，期限 ${ymLabel(g.deadline)}。指着图，或按左右键，看每个月`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="${aria}">
    <defs><linearGradient id="chArea" gradientUnits="userSpaceOnUse" x1="0" y1="${T}" x2="0" y2="${H-B}"><stop offset="0" style="stop-color:var(--teal);stop-opacity:.22"/><stop offset="1" style="stop-color:var(--teal);stop-opacity:0"/></linearGradient></defs>
    ${late&&bw>1?`<rect class="ch-late" x="${dlX.toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${(y0-T).toFixed(1)}"/>${bTx?`<text class="ch-latet" x="${(dlX+bw/2).toFixed(1)}" y="${(y0-10).toFixed(1)}" text-anchor="middle">${bTx}</text>`:""}`:""}
    ${yt.map(v=>`<line class="ch-grid" x1="${Lp}" x2="${W-R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>${HIDE?"":`<text class="ch-ax" x="${Lp-6}" y="${(y(v)+5).toFixed(1)}" text-anchor="end">${G.yl(v)}</text>`}`).join("")}
    <line class="ch-dl" x1="${dlX.toFixed(1)}" x2="${dlX.toFixed(1)}" y1="${T-8}" y2="${y0.toFixed(1)}"/>
    ${live?`<line class="ch-now" x1="${nX.toFixed(1)}" x2="${nX.toFixed(1)}" y1="${T}" y2="${y0.toFixed(1)}"/>`:""}
    ${XL.join("")}
    <line class="ch-goal" x1="${Lp}" x2="${W-R}" y1="${yT.toFixed(1)}" y2="${yT.toFixed(1)}"/>
    <text class="ch-goalt" x="${Lp+4}" y="${(yT-8).toFixed(1)}">目标 ${rm(g.target)}</text>
    ${plan?`<path class="ch-plan" d="${path(plan)}"/>${(()=>{ const m=plan[Math.floor(plan.length*.4)]||plan[plan.length-1], a=FH?{t:nowT+(total-nowT)*.32}:m, v=FH?g.saved+(g.target-g.saved)*.32:m.v; return `<text class="ch-plant" x="${(x(a.t)-8).toFixed(1)}" y="${(y(v)-8).toFixed(1)}" text-anchor="end">照计划</text>`; })()}`:""}
    <path d="${path(actStep)} L${nX.toFixed(1)} ${y0.toFixed(1)} L${x(0).toFixed(1)} ${y0.toFixed(1)} Z" fill="url(#chArea)"/>
    <path class="ch-act" d="${path(actStep)}"/>
    ${proj?`<path class="ch-proj${late?" late":""}" d="${path(proj.pts)}"/>`:""}
    ${atDl!=null&&atDl<g.target-.5?`<circle class="ch-end late" cx="${dlX.toFixed(1)}" cy="${y(atDl).toFixed(1)}" r="4"/><text class="ch-endt late" x="${(dlX-8).toFixed(1)}" y="${(y0-10).toFixed(1)}" text-anchor="end">${atL}</text>`:""}
    ${eT?`<circle class="ch-end${late?" late":""}" cx="${eX.toFixed(1)}" cy="${yT.toFixed(1)}" r="5"/><text class="ch-endt${late?" late":""}" x="${eX.toFixed(1)}" y="${(yT-9).toFixed(1)}" text-anchor="${eA}">${eT}</text>`:""}
    <circle class="ch-dot" cx="${nX.toFixed(1)}" cy="${nY.toFixed(1)}" r="5"/>
    ${live&&!dotHit?`<text class="ch-dott" x="${dX.toFixed(1)}" y="${(dotBelow?nY+fs+8:nY-10).toFixed(1)}" text-anchor="${dA}">${dotLbl}</text>`:""}
    <g class="ch-hov" visibility="hidden"><line class="ch-x" y1="${T}" y2="${H-B}"/><circle class="ch-hp" r="4.5"/><circle class="ch-ha" r="5.5"/></g>
    <rect class="ch-hit" x="${Lp}" y="${T}" width="${W-Lp-R}" height="${H-T-B}"/>
  </svg><div class="ch-tip" hidden aria-live="polite"></div>`;
}
// point at the chart (or use ← →) to read one month: actual vs plan；今天以后：预计（照你排的先后）
function bindChart(g,s){
  const box=$("#main .chart"), svg=box&&box.querySelector("svg"), tip=box&&box.querySelector(".ch-tip"), hov=svg&&svg.querySelector(".ch-hov"); if(!hov||!tip) return;
  const G=chartGeo(g,s), act=G.act, maxT=Math.max(1,G.endT), FH=g.status==="active"&&flowNow().hasI; // 填了收入：状态照先后顺序算，计划线只是参考
  const actualAt=t=>{ let v=act[0].v; for(const p of act){ if(p.t<=t+1e-6) v=p.v; else break; } return v; };
  let cur=null;
  const show=(t,snap)=>{
    t=Math.max(0,Math.min(maxT,t));
    if(snap) t=Math.abs(t-G.nowT)<.5?G.nowT:Math.max(0,Math.min(maxT,Math.round(t)));
    cur=t;
    const isNow=Math.abs(t-G.nowT)<1e-6, plan=Math.min(g.target,fv(g.startAmt,s.plan,s.r,t)), a=t<=G.nowT+1e-6?(isNow?g.saved:actualAt(t)):null, X=G.x(t).toFixed(1), pv=!isNow&&t>G.nowT?G.projAt(t):null, inPlan=t<=G.total+1e-6;
    hov.setAttribute("visibility","visible");
    const ln=hov.querySelector(".ch-x"); ln.setAttribute("x1",X); ln.setAttribute("x2",X);
    const hp=hov.querySelector(".ch-hp"), hpv=pv!=null?pv:!FH&&inPlan?G.planAt(t):null; hp.setAttribute("visibility",hpv==null?"hidden":"visible"); if(hpv!=null){ hp.setAttribute("cx",X); hp.setAttribute("cy",G.y(hpv).toFixed(1)); }
    const ha=hov.querySelector(".ch-ha"); ha.setAttribute("visibility",a==null?"hidden":"visible"); if(a!=null){ ha.setAttribute("cx",X); ha.setAttribute("cy",G.y(a).toFixed(1)); }
    const d=a==null?null:a-plan, tol=Math.max(50,g.target*.01);
    tip.innerHTML=`<b>${isNow?"今天 · ":""}${ymLabel(isNow?ymAt(new Date(),0):ymAt(g.start,t))}</b>
      ${a!=null?`<div><i style="background:var(--teal)"></i>实际 <span class="num">${rm(a)}</span></div>`:pv!=null?`<div><i style="background:${G.proj.late?"var(--warn)":"var(--teal)"}"></i>预计 <span class="num">${rm(pv)}</span></div><div class="dim">照你排的先后顺序算</div>`:`<div class="dim"><i style="background:var(--line2)"></i>实际：还没到这个月</div>`}
      ${FH?(a==null?"":`<div class="dim">离目标还差 ${rm(Math.max(0,g.target-a))}</div>`):!inPlan?"":`<div><i style="background:var(--faint)"></i>照计划 <span class="num">${rm(plan)}</span></div>`}
      ${FH||!inPlan?"":d==null?`<div class="dim">照计划，离目标还差 ${rm(Math.max(0,g.target-plan))}</div>`:Math.abs(d)<tol?`<div class="gd">跟计划差不多</div>`:d>0?`<div class="gd">比计划多 ${rm(d)}</div>`:`<div class="wn">比计划少 ${rm(-d)}</div>`}`;
    tip.hidden=false;
    const bw=svg.getBoundingClientRect().width, px=X*bw/G.W, tw=tip.offsetWidth;
    tip.style.left=Math.round(px+14+tw>bw?Math.max(0,px-14-tw):px+14)+"px";
  };
  const hide=()=>{ hov.setAttribute("visibility","hidden"); tip.hidden=true; cur=null; };
  const at=e=>{ const r=svg.getBoundingClientRect(); return ((e.clientX-r.left)*G.W/r.width-G.Lp)/(G.W-G.Lp-G.R)*maxT; };
  svg.addEventListener("pointermove",e=>show(at(e),true));
  svg.addEventListener("pointerdown",e=>show(at(e),true));
  svg.addEventListener("pointerleave",e=>{ if(e.pointerType==="mouse") hide(); });
  svg.addEventListener("focus",()=>show(G.nowT));
  svg.addEventListener("blur",hide);
  svg.addEventListener("keydown",e=>{ const k=e.key; if(!["ArrowLeft","ArrowRight","Home","End","Escape"].includes(k)) return; e.preventDefault();
    if(k==="Escape"){ hide(); return; } const c=cur==null?G.nowT:cur, st=e.shiftKey?12:1, whole=Math.abs(c-Math.round(c))<1e-6;
    show(k==="Home"?0:k==="End"?maxT:k==="ArrowRight"?(whole?Math.round(c)+st:Math.ceil(c)+st-1):(whole?Math.round(c)-st:Math.floor(c)-st+1)); });
}

let SIDESET=false; // 侧边栏「设置」打开了没有（重画侧边栏时保持）
/* ================= sidebar, drawer, navigation ================= */
const PAGE_NAME={overview:"首页",goals:"目标",debt:"还债",tools:"工具",me:"工具",ask:"问 Brader",done:"成就墙",paused:"暂停中的目标"};
let DRAWER=false;
// 第一层：总览、我的目标、还债计划；其他（问 Brader、成就墙、暂停中的目标……）都在「工具」里面
function navActive(){ const p=VIEW.page; if(p==="goal") return "goals"; return ["ask","done","paused","me"].includes(p)?"tools":p; }
function renderSide(){
  const n=st=>GOALS.filter(g=>g.status===st).length, cur=navActive();
  const item=(p,ic,label,c,dot)=>`<button type="button" data-page="${p}"${cur===p?' aria-current="page"':""}>${svgI(ic)}<span>${label}</span>${c?`<span class="cnt">${c}</span>`:""}${dot?'<i class="sdot" aria-label="有新资料还没备份"></i>':""}</button>`;
  $("#side").innerHTML=`
    <div class="brand"><div class="mark" aria-hidden="true">B</div><div><b>Brader</b><small>财务目标规划</small></div><button class="btn ghost icon side-eye" type="button" id="sideEye" aria-label="遮住金额" aria-pressed="${HIDE}" title="遮住金额（H）">${svgI(HIDE?"eyeoff":"eye")}</button></div>
    <nav class="nav" aria-label="页面">${item("overview","home",PAGE_NAME.overview,0)}${item("goals","target",PAGE_NAME.goals,n("active"))}${item("debt","debt",PAGE_NAME.debt,liveDebts().length)}${item("tools","tool","工具",0,needBackup())}</nav>
    <div class="side-foot">
      <button class="btn pri" type="button" id="addBtn">${svgI("plus")}新目标</button>
      <details class="side-set"${SIDESET?" open":""}><summary class="side-link">${svgI("cog")}<span>设置</span><span class="chev" aria-hidden="true">›</span></summary>
      <button class="side-link fxsw" type="button" id="fxBtn" role="switch" aria-checked="${FX}">${svgI("spark")}<span>特效 <span class="st">${FX?"酷炫":"简洁"}</span></span><span class="sw" aria-hidden="true"></span></button>
      <button class="side-link fxsw" type="button" id="hideBtn" role="switch" aria-checked="${HIDE}">${svgI(HIDE?"eyeoff":"eye")}<span>遮住金额</span><span class="sw" aria-hidden="true"></span></button>
      <button class="side-link fxsw" type="button" id="sndBtn" role="switch" aria-checked="${SOUND}">${svgI(SOUND?"sound":"mute")}<span>声音和震动</span><span class="sw" aria-hidden="true"></span></button>
      <button class="side-link fxsw" type="button" id="themeBtn" role="switch" aria-checked="${!LIGHT}">${svgI("moon")}<span>深色主题</span><span class="sw" aria-hidden="true"></span></button>
      <button class="side-link keyhint" type="button" id="keysBtn">${svgI("key")}<span>快捷键</span><kbd aria-hidden="true">?</kbd></button>
      </details>
    </div>`;
  { const ds=$("#side .side-set"); if(ds) ds.addEventListener("toggle",()=>{ SIDESET=ds.open; }); }
  $("#side").querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>go(b.dataset.page));
  $("#addBtn").onclick=()=>{ setDrawer(false); openAdd(""); };
  $("#fxBtn").onclick=()=>setFX(!FX,$("#fxBtn"));
  $("#hideBtn").onclick=()=>setHide(!HIDE); $("#sideEye").onclick=()=>setHide(!HIDE);
  $("#themeBtn").onclick=()=>setTheme(!LIGHT,$("#themeBtn"));
  $("#sndBtn").onclick=()=>setSound(!SOUND);
  $("#keysBtn").onclick=()=>{ setDrawer(false); openKeys(); };
  renderTabs();
  if(isPh()){ pzTop(); return; }
  const g=VIEW.page==="goal"?GOALS.find(x=>x.id===VIEW.id):null;
  $("#topbar").innerHTML=`<button class="btn ghost icon" type="button" id="menuBtn" aria-label="打开菜单" aria-controls="side" aria-expanded="${DRAWER}">${svgI("menu")}</button>
    <div class="mark" aria-hidden="true">B</div><div class="t">${g?esc(g.name):PAGE_NAME[VIEW.page]||"Brader"}</div>
    <button class="btn ghost icon" type="button" id="topEye" aria-label="遮住金额" aria-pressed="${HIDE}">${svgI(HIDE?"eyeoff":"eye")}</button>
    <button class="btn pri icon" type="button" id="topAdd" aria-label="新目标">${svgI("plus")}</button>`;
  $("#menuBtn").onclick=()=>setDrawer(!DRAWER);
  $("#topEye").onclick=()=>setHide(!HIDE);
  $("#topAdd").onclick=()=>openAdd("");
}
function setDrawer(open){
  if(open&&!DRAWER) ovPush(); else if(!open&&DRAWER) ovPop();
  DRAWER=open; $("#side").classList.toggle("open",open); $("#scrim").hidden=!open;
  const mb=$("#menuBtn"); if(mb) mb.setAttribute("aria-expanded",String(open));
  if(open){ const f=$("#side [aria-current]")||$("#side button"); if(f) setTimeout(()=>f.focus(),30); }
}
/* 返回键：每换一页写一条浏览记录（网址 #goals、#goal/b），手机返回键、iPhone 右滑都回上一页。
   打开窗口（弹窗、底部窗口、侧边菜单）也写一条，返回先关窗口。只改网址后面 # 的部分，?t=1、?g= 不动 */
const NAV_PAGES=["overview","goals","goal","debt","tools","ask","done","paused"];
const navHash=(p,id)=>p==="overview"?"":"#"+p+(p==="goal"&&id?"/"+encodeURIComponent(id):"");
const navURL=(p,id)=>location.pathname+location.search+navHash(p,id);
function navRead(){ let h=""; try{ h=decodeURIComponent(String(location.hash||"").replace(/^#/,"")); }catch(e){ return null; } const k=h.indexOf("/"), p=k<0?h:h.slice(0,k), id=k<0?"":h.slice(k+1);
  if(!NAV_PAGES.includes(p)) return null; if(p==="goal") return GOALS.some(g=>g.id===id)?{page:"goal",id}:null; return {page:p,id:null}; }
const navIdx=()=>{ const s=history.state; return s&&+s.i>0?+s.i:0; };
let NAVSKIP=false, NAVPOP=false;
function navPush(p,id){ try{ const st=history.state||{}; if(!st.ov&&st.page===p&&(st.id||null)===(id||null)) return; const s={page:p,id:id||null,i:navIdx()+(st.ov?0:1)};
  if(st.ov) history.replaceState(s,"",navURL(p,id)); else history.pushState(s,"",navURL(p,id)); }catch(e){} } // 窗口开着换页：那一条换成新的页，返回不会停在关掉的窗口
function navSync(){ try{ const st=history.state||{}; if(st.ov) return; if(st.page===VIEW.page&&(st.id||null)===(VIEW.id||null)&&location.hash===navHash(VIEW.page,VIEW.id)) return;
  history.replaceState({page:VIEW.page,id:VIEW.id||null,i:navIdx()},"",navURL(VIEW.page,VIEW.id)); }catch(e){} }
function ovPush(){ try{ const st=history.state||{}; if(st.ov||NAVSKIP) return; history.pushState({page:VIEW.page,id:VIEW.id||null,i:navIdx()+1,ov:1},"",location.href); }catch(e){} }
// 用按钮关掉窗口：把那一条记录退掉（等一下再看，马上换成另一个窗口的话就不退）
function ovPop(){ if(NAVPOP) return; setTimeout(()=>{ if(NAVSKIP||DRAWER||document.querySelector("#shade:not(.closing)")) return; const st=history.state; if(st&&st.ov){ NAVSKIP=true; history.back(); } },0); }
function navShow(st){ let w=st&&st.page?{page:st.page,id:st.id||null}:navRead()||{page:"overview",id:null}; if(!NAV_PAGES.includes(w.page)||(w.page==="goal"&&!GOALS.some(g=>g.id===w.id))) w={page:"overview",id:null};
  if(w.page!==VIEW.page||(w.id||null)!==(VIEW.id||null)) go(w.page,w.id,{pop:1}); }
addEventListener("popstate",e=>{ if(NAVSKIP){ NAVSKIP=false; navShow(e.state); if(DRAWER||document.querySelector("#shade:not(.closing)")) ovPush(); return; }
  NAVPOP=true; try{ if(MENU) closeMenu(); if($("#shade")) closeSheet(); if(DRAWER) setDrawer(false); } finally{ NAVPOP=false; }
  navShow(e.state); });
let ENTER=true, ENTER_T=0;
function go(page,id,o){ SHEET_AT=performance.now(); /* 第 25 轮：换页后 400ms 内同一个位置的第二下不算（双击不会按到新页面的东西） */ if(page==="goals"&&!(o&&o.pop)&&VIEW.page!=="goal"&&VIEW.page!=="goals") PZSEG="active"; if(!(o&&o.pop)) navPush(page,id); const tr=pzLeave(page,id,o); if(VIEW.page!==page) PZPREV=VIEW.page; VIEW={page,id:id||null}; ENTER=!tr; if(!isPh()) MEM.clear(); const wasOpen=DRAWER; setDrawer(false); render(); pageTo(0); if(wasOpen) $("#main").focus({preventScroll:true}); if(tr) tr(); }
// 画面出错（资料有问题）不会白屏：显示「资料有问题」，可以还原备份或下载现在的资料
function render(){ try{ renderPage(); }catch(e){ try{ console.warn("render",e); }catch(x){} renderBad(e); } }
function dlText(text,fn){ try{ const blob=new Blob([text],{type:"application/json"}), a=document.createElement("a"), url=URL.createObjectURL(blob); a.href=url; a.download=fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); return true; }catch(e){ return false; } }
function renderBad(e){ const m=document.getElementById("main"); if(!m) return; RENDER_BAD=true;
  m.innerHTML=`<section class="card welcome"><h1>资料有问题</h1><p class="lead">这个网页读到的资料有地方不对，画不出来。你的资料没有被删掉。</p>
    <p class="sub">可以先把现在的资料下载下来留着，再还原之前下载的备份。</p>
    <p style="margin:16px 0 0;display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><button class="btn pri" type="button" id="badRestore">还原备份</button><button class="btn ghost" type="button" id="badDl">下载现在的资料</button></p>
    <input id="badFile" type="file" accept="application/json,.json" hidden></section>`;
  const f=document.getElementById("badFile");
  document.getElementById("badRestore").onclick=()=>f.click();
  f.onchange=ev=>restoreFile(ev.target.files[0],ev.target);
  document.getElementById("badDl").onclick=()=>{ let t=""; try{ t=JSON.stringify(saveObj(),null,1); }catch(x){ try{ t=localStorage.getItem(KEY)||""; }catch(y){} } dlText(t,"财务目标资料-"+today()+".json"); }; }
let RENDER_BAD=false;
function renderPage(){ RENDER_BAD=false;
  if(VIEW.page==="goal"&&!GOALS.find(g=>g.id===VIEW.id)) VIEW={page:"overview",id:null};
  if(VIEW.page==="me") VIEW={page:"tools",id:null}; // 以前的「我的」（手机）现在是「工具」
  if(VIEW.page==="paused"){ PZSEG="paused"; VIEW={page:"goals",id:null}; } // 电脑、手机一样：在「目标」的「暂停」分页
  navSync();
  closeMenu(); clearInterval(QT);
  renderSide();
  const m=$("#main"); m.classList.remove("enter","pz-goal");
  ({overview:renderOverview,goals:renderGoals,goal:renderGoal,debt:renderDebt,tools:renderTools,ask:renderAsk,done:renderDone,paused:renderPaused})[VIEW.page]();
  if(ENTER){ void m.offsetWidth; m.classList.add("enter"); clearTimeout(ENTER_T); ENTER_T=setTimeout(()=>m.classList.remove("enter"),fxOn()?2000:450); if(fxOn()) hyperText(m); }
  ENTER=false;
  runAnims(document);
  drawBeams();
  if(VIEW.page==="overview") startQuotes();
}

/* ================= more-actions menu ================= */
let MENU=null;
function openMenu(btn,items){
  closeMenu();
  const m=document.createElement("div"); m.className="menu"; m.setAttribute("role","menu");
  m.innerHTML=items.map((it,i)=>it==="-"?"<hr>":`<button type="button" role="menuitem" data-i="${i}"${it.danger?' class="danger"':""}>${it.label}</button>`).join("");
  btn.parentElement.appendChild(m); btn.setAttribute("aria-expanded","true"); MENU={m,btn};
  m.querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>{ const it=items[+b.dataset.i]; closeMenu(true); it.act(); });
  m.addEventListener("keydown",e=>{ const bs=[...m.querySelectorAll("button")], i=bs.indexOf(document.activeElement);
    if(e.key==="ArrowDown"){ e.preventDefault(); bs[(i+1)%bs.length].focus(); } else if(e.key==="ArrowUp"){ e.preventDefault(); bs[(i-1+bs.length)%bs.length].focus(); } });
  const f=m.querySelector("button"); if(f) f.focus();
}
function closeMenu(focusBack){ if(!MENU) return; MENU.m.remove(); MENU.btn.setAttribute("aria-expanded","false"); if(focusBack&&MENU.btn.isConnected) MENU.btn.focus(); MENU=null; }
document.addEventListener("mousedown",e=>{ if(MENU&&!MENU.m.contains(e.target)&&!MENU.btn.contains(e.target)) closeMenu(); });

/* ================= overview ================= */
const PALETTE=["#FF6B5B","#2EC4A6","#FFB547","#5B7CFA","#FF8FB1","#8E7CFF","#7FE3CF","#F2A07B"]; // C 风：珊瑚红、青绿、橙黄、蓝……
const dayQuote=()=>QUOTES[Math.floor(Date.now()/864e5)%QUOTES.length];
const canQuick=g=>g.status==="active"&&g.saved<g.target;
const qaddBtn=(g,card)=>canQuick(g)?`<button class="qadd${card?" oncard":""}" type="button" data-qadd="${esc(g.id)}" aria-label="存入「${esc(g.name)}」" title="存入">${svgI("piggy")}${card?"存钱":`<span class="qlbl" aria-hidden="true">存入</span>`}</button>`:card?"":`<span class="qadd ph" aria-hidden="true"></span>`;
// 填了收入：状态照「每个月的钱怎么分」来说，就不画「照原本计划现在应该到这里」的细线，免得两个说法打架
const F_HASI=()=>flowView().hasI;
const totHTML=c=>c&&c.target>0?`<p class="sub htot">全部合起来 ${Math.floor(c.pctAll*100+1e-9)}% · 已存 ${rm(c.saved)} / ${rm(c.target)}</p>`:"";
function goalRow(g,s){ return `<div class="growwrap" data-id="${esc(g.id)}">${goalRowBtn(g,s)}${qaddBtn(g)}</div>`; }
function goalRowBtn(g,s){ const p=+(s.pct*100).toFixed(1), w=nextWp(g), left=Math.max(0,g.target-g.saved), lt=isLateV(stv(g,s))?" late":"";
  return `<button class="grow" type="button" data-id="${esc(g.id)}">
    <span class="gic" data-t="${esc(g.type)}" aria-hidden="true">${icon(g)}</span>
    <span class="gmain"><span class="gtop"><span class="gname">${esc(g.name)}</span>${stTag(Object.assign({},stv(g,s),{rem:0}))}</span>
      <span class="brow"><span class="bar${lt}"><i data-bar="ov-${esc(g.id)}" data-to="${p}" style="width:${p}%"></i>${barTicks(g)}${F_HASI()?"":`<u style="left:${(s.expPct*100).toFixed(1)}%"></u>`}</span><b class="bpct">${pctS(s)}%</b></span>
      <span class="gsub">截止 ${ymLabel(g.deadline)} · ${w?`下一站：${esc(w.s)} · 再存 <b>${rm(w.gap)}</b>`:"金额够了"}</span></span>
    <span class="gnum g1"><span>${left>0?"还差 "+rm(left):"金额够了"}</span></span></button>`; }
// 首页要用的资料（手机、电脑、工具页共用）：目标、下一步、现金流、健康检查、时光机
function ovData(){
  const act=activeSorted();
  const stats=act.map(g=>({g,s:stat(g)}));
  const saved=act.reduce((a,g)=>a+Math.min(g.saved,g.target),0), target=act.reduce((a,g)=>a+g.target,0);
  // 每个目标「这个月要多少」用月初的余额算（monthNeed），存了钱也不会跳；跟「这个月要做的事」同一个数字
  const monthly=stats.reduce((a,x)=>a+(isExp(x.g,x.s)?0:monthNeed(x.g,x.s).need),0);
  const surplus=S.income?S.income-S.expense:null;
  const planS=stats.filter(x=>!isExp(x.g,x.s));
  const hasEF=GOALS.some(g=>g.type==="emergency"&&g.status!=="paused");
  const efOpen=hasEF&&!efFull()?GOALS.find(g=>g.type==="emergency"&&g.status==="active")||null:null;
  const efLow=hasEF&&!efFull()&&!efOpen?GOALS.find(g=>g.type==="emergency"&&g.status==="done"&&g.saved<g.target)||null:null; // 在成就墙里，但已经不满
  const nonEF=act.filter(g=>g.type!=="emergency"&&!isExp(g,stat(g)));
  const F=flowView(), lateX=F.items.find(x=>lateOf(x)>=1&&(F.hasI||ownLow(x)))||null;
  // 要全部同时做，每月一共要多少：所有目标 + 多还高利息债
  const dNeed=F.DI?Math.round(F.DI.need):0, allNeed=monthly+dNeed, overBy=surplus!=null&&allNeed>surplus?allNeed-surplus:0;
  const bkDays=S.lastBackup?daysAgo(S.lastBackup):null, bkWarn=needBackup();
  const bkTxt=bkDays==null?"还没备份过。":bkDays<=0?"今天备份过。":`上次备份 ${bkDays} 天前。`;
  const expiredGoals=stats.filter(x=>x.s.left<=0&&x.g.saved<x.g.target);
  const pctAll=target?Math.min(1,saved/target):0;
  let near=null; stats.forEach(x=>{ const w=nextWp(x.g); if(w&&(!near||w.gap<near.w.gap)) near={g:x.g,w}; });
  // 下一步：one clear action, most important first
  const worst=F.hasI?null:stats.filter(x=>x.s.left>0&&(x.s.st.c==="bad"||x.s.st.c==="warn")&&isLateV(stv(x.g,x.s,F))).sort((a,b)=>(b.s.expected-b.g.saved)-(a.s.expected-a.g.saved))[0];
  const stale=stats.filter(x=>x.s.stale).sort((a,b)=>b.s.stale-a.s.stale)[0], fullG=stats.find(x=>x.g.saved>=x.g.target)||null;
  // 首页大卡永远讲用户自己的目标（这个月合计）；「下一步」讲另一件事：救命的钱、补回来、还债、会晚……
  const H=hiDebts();
  const HLATE=(()=>{ try{ return !!heroFocus({act,stats}).late; }catch(e){ return false; } })();
  const pickNs=SK=>{ let ns;
  if(!hasEF) ns={tone:"warn",ic:"shield",t:"加上救命的钱（排第一）",d:"Brader 的顺序：理财九大阶梯第一步，先存够几个月的开销。不然一生病、车坏，就要动到其他目标的钱。",b:"加上救命的钱",f:()=>openAdd("存够救命的钱")};
  else if(efLow) ns={tone:"warn",ic:"shield",t:"把救命的钱补回来",d:`救命的钱用掉了一些：现在 ${rm(efLow.saved)} / ${rm(efLow.target)}，排好怎么慢慢补。`,b:"补回来",f:()=>openEFUsed(efLow)};
  else if(debtStuck()&&act.length) ns={tone:"warn",ic:"alert",t:"还款追不上利息",d:"高利息债每月还的钱连利息都不够，债会越滚越大。去还债页看看怎么办。",b:"看还债计划",f:()=>go("debt")};
  else if(expiredGoals.length){ const x=expiredGoals[0]; ns={tone:"warn",ic:"clock",t:`「${esc(x.g.name)}」已经到期`,d:`还差 ${rm(x.g.target-x.g.saved)}。设一个新日期，每月要存的钱会重新算。${expiredGoals.length>1?`另外还有 ${expiredGoals.length-1} 个目标到期。`:""}`,b:"设新日期",f:()=>openEdit(x.g)}; }
  else if(fullG) ns={tone:"ok",ic:"check",t:`「${esc(fullG.g.name)}」金额够了`,d:"按「标记完成」收下奖杯，它每月的钱会转给别的目标。",b:"标记完成",f:()=>completeGoal(fullG.g)};
  else if(H.length&&act.length&&!efOpen){ const p=planDebt(), pay=p.each.reduce((a,x)=>a+(x.first||0),0);
    ns={tone:"info",ic:"debt",t:`这个月要还 ${rm(pay)}`,d:`先还「${esc(nmS(H[0].name))}」${p.done?`，预计 ${ymLabel(finYM(p.months))} 还清`:""}。照银行单更新还欠多少，计划才会准。`,b:"更新账单",f:openDebtUpdate}; }
  else if(!S.income) ns={tone:"info",ic:"user",t:"填收入和开销",d:"就能看到每个月够不够存，也能做财务健康检查。",b:"我的资料",f:openProfile};
  else if(bkWarn) ns={tone:"info",ic:"save",t:"该备份了",d:bkTxt+"换电脑、清浏览器之前，先下载备份。",b:"去备份",f:openBackup};
  else if(near&&!SK&&!lateList().length) ns={tone:"ok",ic:"check",t:"全部准时",d:`下一个里程碑：「${esc(near.g.name)}」再存 ${rm(near.w.gap)}${near.w.real?"，":" "}${esc(near.w.to)}。`,b:"查看",f:()=>go("goal",near.g.id)};
  else if(act.length&&!SK&&!near) ns={tone:"ok",ic:"check",t:"所有目标金额都够了",d:"按「标记完成」，收下奖杯。",b:"看目标",f:()=>go("goals")};
  return ns||null; };
  let ns=pickNs(false); if(HLATE&&ns&&ns.f===openTune) ns=pickNs(true);
  // 钱不够分的时候，说出真正会发生什么：哪个目标会晚、可以怎么做
  const lateHTML=()=>{ const L=F.hasI?F.items.filter(x=>lateOf(x)>=1):[]; if(!L.length) return "照你排的先后，排后面的这个月分得比较少；前面的存完以后，钱会转过去，现在看还是准时。";
    const x=L[0], d=lateOf(x);
    if(ownLow(x)) return `「${esc(x.g.name)}」自己定的每月 ${rm(x.s.budget)} 太少，${d===Infinity?"会存不够":`会晚 ${durTxt(d)}`}。${lateDo(x,F)}${L.length>1?`一共 ${L.length} 个目标会晚。`:""}`;
    return `照你排的先后，「${esc(x.g.name)}」${L.length>1?`等 ${L.length} 个目标会晚，它`:""}${d===Infinity?"会存不够":`会晚 ${durTxt(d)}`}。${lateDo(x,F)} <button class="linkbtn" type="button" id="ovOrd">去排先后</button>`; };
  // cash flow
  const LATE=F.hasI?F.items.filter(x=>lateOf(x)>=1):[];
  let flow;
  if(surplus==null) flow=`<p class="sub">在「我的资料」填收入和开销，就能看到每个月够不够存，也能做财务健康检查。</p><p style="margin:14px 0 0"><button class="btn ghost" type="button" id="ovSet">填收入和开销</button> <button class="btn ghost" type="button" id="ovSpend">帮我算开销</button></p>`;
  else{
    const base=Math.max(surplus,allNeed,1), use=surplus>0?Math.round(allNeed/surplus*100):null;
    const allTxt=dNeed>=1?`要全部同时存，加上多还高利息债 ${rm(dNeed)}，每月要 ${rm(allNeed)}`:`要全部同时存，每月要 ${rm(monthly)}`, dSlow=F.DI&&F.DI.want0-F.DI.a0>=.5?"只是还债分到的钱比较少，会慢一点还清。":"";
    flow=`<div class="flowhead"><div><span class="l">每月盈余</span><b>${tk("ov-sur",surplus)}</b></div>${use!=null&&use>100&&!LATE.length?`<div class="r"><span class="l">照先后顺序</span><b class="gd">全部准时</b></div>`:`<div class="r"><span class="l">${dNeed>=1?"目标和还债用掉":"目标用掉"}</span><b class="${use!=null&&use<=100?"gd":"wn"}">${use==null?"—":tk("ov-use",use,"pct")}</b></div>`}</div>
      <p class="sub">${incLbl()} ${rm(S.income)} − 开销 ${rm(S.expense)} · <button class="linkbtn" type="button" id="ovSpend">帮我算开销</button></p>
      ${flowBeamHTML(F)}
      <div class="alloc">${flowParts(F).map(p=>`<span title="${esc(p.n)}" style="width:${(p.a/base*100).toFixed(2)}%;background:${p.c}"></span>`).join("")}</div>
      ${forderHTML(F)}
      <p class="say">${surplus<=0?"每个月花的比赚的多，现金流是 negative。要省，先 cut 最大的开销（房子、车每月的分期 installment），大开销都 cut 完还不够，才 cut 咖啡。":allNeed<=surplus?(F.DI?`所有目标每月 ${rm(monthly)}，多还高利息债每月 ${rm(F.DI.need)}。${F.left0>=1?`还剩 ${rm(F.left0)}，也${F.DI.wait0?"先放进救命的钱，存满后拿去多还债":"拿去多还高利息债"}。`:""}`:`所有目标每月 ${rm(monthly)}，还剩 ${rm(surplus-monthly)} 可以放进长期投资。`)+(LATE.length?" "+lateHTML():""):LATE.length?`钱不够分：${allTxt}，你每月剩 ${rm(surplus)}（差 ${rm(allNeed-surplus)}）。${lateHTML()} 目标太多，有些可以延迟甚至取消；或者想办法提高收入：Cut 消费是有极限的，但是提高收入却没有极限。`
        :`${allTxt}，比你每月剩的 ${rm(surplus)} 多 ${rm(allNeed-surplus)}。不用担心：照你排的先后，排前面的先存，存完钱会转给后面的，<b class="gd">现在看${dNeed>=1?"目标":""}全部还是准时</b>。${dSlow}`}</p>
      ${LATE.length?`<p style="margin:12px 0 0"><button class="btn pri sm" type="button" id="ovTune">一次调到全部准时</button></p>`:""}
      ${expiredGoals.length?`<p class="say">${expiredGoals.length===1?`「${esc(expiredGoals[0].g.name)}」`:`${expiredGoals.length} 个目标`}已经到期，没有算在上面。设新日期后，才会重新算每月要存多少。 <button class="linkbtn" type="button" id="ovExp">设新日期</button></p>`:""}`;
  }
  // 财务健康检查（Brader）：开销 ≤ 85%、DSR ≤ 35%、救命的钱够几个月、储蓄率 ≥ 20%
  let health="";
  if(S.income>0){
    const I=S.income, needM=efMonths(S), efGoals=GOALS.filter(g=>g.type==="emergency"), efSaved=efGoals.reduce((a,g)=>a+g.saved,0);
    const ex=Math.round(S.expense/I*100), dsr=Math.round((S.debt||0)/I*100), sr=Math.round(Math.min(monthly,Math.max(0,I-S.expense))/I*100); // judged on the shown (rounded) number; // 储蓄率只算真的存得到的：最多到每月盈余
    const run=S.expense>0?efSaved/S.expense:null, runTxt=run==null?"—":(run>=10?Math.round(run):Math.floor(run*10)/10)+" 个月";
    const tiles=[
      {l:"开销",v:tk("hc-ex",ex,"pct"),c:ex<=85?"good":ex<=100?"warn":"bad",
        s:ex<=85?"Brader 的标准：不超过净收入 85%":ex<=100?"超过 85% 就有问题：先 cut 最大的开销（房子、车每月的分期 installment）":"花得比赚得多，现金流是 negative"},
      {l:"每月还贷占收入",v:tk("hc-dsr",dsr,"pct"),c:dsr<=35?"good":dsr<=60?"warn":"bad",
        s:dsr<=35?"少过 35% 是健康":dsr<=60?"超过 35%：先不要再借，买车买房延后":"超过 60%，基本上很难做规划了"},
      {l:"救命的钱能撑",v:runTxt,c:run==null?"":run>=needM?"good":run>=1?"warn":"bad",
        s:run==null?"填每月开销才算得到":run>=needM?`够了：你需要 ${needM} 个月`:!efGoals.length?`还没开始存，这是理财九大阶梯第一步（要 ${needM} 个月）`:`还要存到 ${needM} 个月的开销`},
      {l:"储蓄率",v:tk("hc-sr",sr,"pct"),c:sr>=20?"good":sr>=10?"warn":"bad",
        s:sr>=20?"达到 Brader 建议的至少 20%":sr>=10?"Brader 建议至少存 20%（10% 退休、10% 短期目标）":"少过 10%，先做现金流规划，把储蓄率拉上来"}];
    health=`<section class="card hc"><div class="chead"><div><h2>财务健康检查</h2><p class="sub">像做身体检查一样，千万不要等到出了事才来处理。储蓄率最多算到你的每月盈余。</p></div></div>
      <div class="tiles">${tiles.map(x=>`<div class="tile"><div class="l">${x.c?`<span class="dot ${x.c}"></span>`:""}${x.l}</div><div class="v" style="color:${x.c?`var(--${x.c})`:"var(--muted)"}">${x.v}</div><div class="s">${x.s}</div></div>`).join("")}</div></section>`;
  }
  const flowCard=`<section class="card"><div class="chead"><div><h2>每月现金流分配</h2></div></div>${flow}</section>`;
  return {act,stats,ns,hasEF,efOpen,efLow,pctAll,flowCard,health,surplus,overBy,saved,target,bkWarn,bkTxt,tm:act.length?tmHTML(stats):""};
}
function renderOverview(){
  // 新用户（电脑、手机一样）：一打开就是一句话输入框。只有债的人不是新用户
  if(!GOALS.length&&!liveDebts().length){ renderWelcomePh(); return; }
  const C=ovData(), {act,stats,ns,pctAll,saved,target,bkWarn,bkTxt}=C;
  if(isPh()){ renderHomePh(C); return; }
  // 电脑版跟手机首页同一个想法：（新月份）对账卡 → 大卡讲「这个月要存多少」→ 下一步 → 目标列表 → 现金流
  const HF=heroFocus(C);
  $("#main").innerHTML=`
    <div class="phead"><div><h1>首页</h1><div class="meta"><span>${new Date().getFullYear()}年${new Date().getMonth()+1}月${new Date().getDate()}日</span><span>${act.length} 个目标进行中</span></div></div></div>
    ${GOALS.length||liveDebts().length?`<section class="card hero dhero${HF.ring||HF.alldone?" mhero":""}" id="pzHero">
      ${heroRing(HF,C,0)}
      <div class="dh-main">${heroBadge(HF)}<span class="pz-l">${HF.l}</span><b class="pz-big${HF.txt?" tx":""}" id="pzBig">${heroBig(HF)}</b>${HF.s?`<span class="pz-s">${HF.s}</span>`:""}${heroGap(HF,C)}${heroRows(HF)}${heroSteps(HF)}${heroFoot(HF,C)}</div>
      ${heroCta(HF,0)}</section>`:""}
    ${homeTodoHTML(ns,0)}
    ${act.length?`<section class="card"><div class="chead"><div><h2>进行中的目标</h2>${totHTML(C)}${F_HASI()?"":`<p class="sub">${LIGHT?"深色":"白色"}细线是「照计划现在应该到这里」</p>`}</div><button class="linkbtn" type="button" id="ovAll">全部目标 ›</button></div>
      <div class="glist">${stats.slice(0,5).map(({g,s})=>goalRow(g,s)).join("")}</div>${stats.length>5?`<p class="gmore"><button class="linkbtn" type="button" id="ovAll2">全部 ${stats.length} 个 ›</button></p>`:""}</section>`
    :""}
    ${freeHTML(0)}${yrCardHTML()}<p class="note">回报率是假设情景，用来做规划，不是保证。${storageNote()}${bkWarn&&!(ns&&ns.b==="去备份")?` <span class="wn">${bkTxt}</span> <button class="linkbtn" type="button" id="ovBak">去备份</button>`:bkTxt}</p>`;
  if(ns&&$("#nsBtn")) $("#nsBtn").onclick=ns.f; bindHTodo(); if($("#pzCta")){ $("#pzCta").onclick=HF.f; bindHero(HF); }
  $("#main").querySelectorAll(".grow").forEach(b=>b.onclick=()=>go("goal",b.dataset.id));
  $("#main").querySelectorAll("[data-pz]").forEach(b=>b.onclick=()=>openOvPanel(b.dataset.pz,C));
  bindQuick(); bindCheck(); bindFree();
  const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#ovAll",()=>go("goals")); on("#ovAll2",()=>go("goals")); on("#ovBak",openBackup);
}

/* ================= 我的目标 ================= */
function renderGoals(){
  if(isPh()){ renderGoalsPh(); return; }
  if(PZSEG==="paused"||PZSEG==="done"){ renderGoalsPc(PZSEG); return; }
  const act=activeSorted(), vis=visOrder(), F=flowView();
  $("#main").innerHTML=`
    <div class="phead"><div><h1>目标</h1><div class="meta"><span>${act.length} 个进行中</span><span>${vis.length>1?"拖动卡片排先后：每个月的钱，排前面的先拿够":"点一个目标看详细计划"}</span></div></div>
      <div class="acts"><button class="btn ghost" type="button" id="gAdd">${svgI("plus")}新目标</button></div></div>${gSegHTML("active")}
    ${act.length?`${orderNoteHTML(F)}<div class="gcards" id="gOrder" aria-describedby="rkHelp">${vis.map((id,i)=>{ if(id===DROW) return debtCardHTML(F,i);
      const g=GOALS.find(x=>x.id===id), s=stat(g), left=Math.max(0,g.target-g.saved), mi=mInfo(g);
      return `<div class="gcwrap" data-id="${esc(g.id)}"><button class="card gcard tilt" type="button" data-id="${esc(g.id)}">${glareHTML}
        <span class="top"><span class="rk" data-rk aria-hidden="true">${i+1}</span><span class="gic" aria-hidden="true">${icon(g)}</span><span style="min-width:0;flex:1"><span class="gname">${esc(g.name)}</span><small>${TYPE_LABEL[g.type]} · 截止 ${ymLabel(g.deadline)}</small></span></span>
        <span class="mid"><span class="ring sm${isLateV(stv(g,s,F))?" late":""}">${gauge(s.pct,"gc-"+g.id,ringTicks(g))}<span class="ring-c"><b>${pctS(s)}%</b></span></span>
          <span class="kv"><span class="k">已存</span><span class="v">${rm(g.saved)}</span><span class="k">还差</span><span class="v">${left>0?rm(left):"金额够了"}</span><span class="k">这个月还要存</span><span class="v">${isExp(g,s)?'<span class="wn">已到期</span>':left<=0?"—":mi.rest>0?rm(mi.rest):mi.share>0?"存好了":isLateV(stv(g,s,F))?'<span class="wn">轮不到</span>':"轮不到"}</span>${!isExp(g,s)&&left>0&&mi.under&&mi.share>=1?`<span class="kvn${isLateV(stv(g,s,F))?" wn":""}">${isLateV(stv(g,s,F))?"只":"先"}分到 ${rm(mi.share)}${isLateV(stv(g,s,F))?"，所以会晚":"，后面会补上"}</span>`:""}</span></span>
        <span class="gcfoot"><span data-lt="full">${stvPill(g,s,F)}</span>${s.stale?` <span class="warnline stl">上次记一笔：<span class="nw">${dLabel(lastRecD(g))}</span></span>`:""}</span></button>${qaddBtn(g,true)}</div>`; }).join("")}
      <button class="card gcard add" type="button" id="gAdd2">${svgI("plus")}新目标</button></div><p class="vh" id="rkHelp">按住卡片拖动排先后；用键盘的话，按 Alt 加上下键。</p>${vis.length>1?askHint("order"):""}`
    :`<section class="card empty"><div class="big">${svgI("target")}</div><h2>还没有进行中的目标</h2><p>写一句你想完成的事，系统会帮你算每个月要存多少。</p><p><button class="btn pri" type="button" id="gAdd3">${svgI("plus")}新目标</button></p></section>`}`;
  $("#main").querySelectorAll(".gcard[data-id]").forEach(b=>b.onclick=()=>go(b.dataset.id===DROW?"debt":"goal",b.dataset.id===DROW?null:b.dataset.id));
  ["#gAdd","#gAdd2","#gAdd3"].forEach(id=>{ const el=$(id); if(el) el.onclick=()=>openAdd(""); });
  $("#main").querySelectorAll("[data-debtx]").forEach(b=>b.onclick=e=>{ e.stopPropagation(); openDebtX(); });
  const os=$("#ordSet"); if(os) os.onclick=openProfile; const ot=$("#ordTune"); if(ot) ot.onclick=openTune;
  bindQuick(); bindAskHint(); const box=$("#gOrder"); if(box) bindReorder(box,".gcwrap[data-id]");
  $("#main").querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go)); bindGSeg();
}
// 「目标」的三个分页（电脑、手机一样）：进行中 / 暂停 / 完成
const gLists=()=>({active:activeSorted(),paused:GOALS.filter(g=>g.status==="paused"),done:GOALS.filter(g=>g.status==="done")});
function gSegHTML(cur){ const L=gLists(); return `<div class="pz-seg gseg" role="tablist" aria-label="目标状态">${[["active","进行中"],["paused","暂停"],["done","完成"]].map(([k,t])=>`<button type="button" role="tab" data-seg="${k}" aria-selected="${cur===k}">${t}${L[k].length?` ${L[k].length}`:""}</button>`).join("")}</div>`; }
function bindGSeg(){ $("#main").querySelectorAll("[data-seg]").forEach(b=>b.onclick=()=>{ PZSEG=b.dataset.seg; render(); const f=$(`#main [data-seg="${PZSEG}"]`); if(f) f.focus({preventScroll:true}); }); }
// 电脑「目标」的「暂停」「完成」分页
function renderGoalsPc(cur){ const L=gLists()[cur], wins=Array.isArray(S.debtWins)?S.debtWins.length:0;
  const card=g=>{ const sub=cur==="paused"?`${rm(g.saved)} / ${rm(g.target)} · ${g.pausedAt?dLabel(g.pausedAt)+" 暂停":"暂停中"}`:`${rm(Math.max(g.saved,g.target))} · ${g.doneAt?dLabel(g.doneAt)+" ":""}完成`;
    return `<div class="card pcard"><div class="who"><span class="gic" aria-hidden="true">${icon(g)}</span><div style="min-width:0"><b>${esc(g.name)}</b><div class="sub" style="margin:2px 0 0">${sub}</div></div></div>
      <div class="acts"><button class="btn ghost sm" type="button" data-view="${esc(g.id)}">查看</button>${cur==="paused"?`<button class="btn pri sm" type="button" data-resume="${esc(g.id)}">恢复</button>`:""}</div></div>`; };
  $("#main").innerHTML=`<div class="phead"><div><h1>目标</h1><div class="meta"><span>${cur==="paused"?"暂停的目标不算进每月要存的钱，也不会显示会晚。存了的钱还在。":"存够了、按了「标记完成」的目标"}</span></div></div>
      <div class="acts"><button class="btn ghost" type="button" id="gAdd">${svgI("plus")}新目标</button></div></div>${gSegHTML(cur)}
    ${L.length?`<div class="list">${L.map(card).join("")}</div>`:emptyHTML(cur,cur==="done"?"目标存够了，在目标页面的「更多操作」按「标记完成」，它就会出现在这里。":"有些目标暂时不想存，可以在目标页面的「更多操作」按「暂停目标」，以后再拿出来。")}
    ${cur==="done"&&(L.length||wins)?`<p class="note morelinks"><button class="linkbtn" type="button" data-go="done">看成就墙 ›</button></p>`:""}`;
  $("#gAdd").onclick=()=>openAdd("");
  $("#main").querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>go("goal",b.dataset.view));
  $("#main").querySelectorAll("[data-resume]").forEach(b=>b.onclick=()=>resumeGoal(GOALS.find(x=>x.id===b.dataset.resume)));
  $("#main").querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));
  bindGSeg(); }
// 有目标分不够的时候，列表上面说一句（没填收入就请他填）
function orderNoteHTML(F){ if(visOrder().length<2) return "";
  const why=t=>`<details class="why ordwhy"><summary>为什么？</summary><span class="d">${t}</span></details>`, drag=isPh()?"长按目标再拖":"拖动卡片";
  if(!F.hasI) return `<div class="ordline" id="ordTip"><button class="ordgo" type="button" id="ordSet">填收入和开销，看会不会变晚 ›</button>${why(`每个月的钱照这个先后分。填了收入和开销，就能看到哪个目标会因为钱不够变晚。${drag}，可以排先后。`)}</div>`;
  const L=F.items.filter(x=>lateOf(x)>=1&&!ownLow(x)); if(!L.length) return "";
  return `<div class="ordline" id="ordTip"><button class="ordgo" type="button" id="ordTune"><span class="odot" aria-hidden="true"></span><span><b class="wn">${L.length} 个目标会晚</b> · 调到全部准时 ›</span></button>${why(`每个月的盈余照这个先后分，排后面的分不够，就会变晚。${drag}，把重要的排到前面（也可以在目标里按 ⋯ 往前排）；或者按「调到全部准时」，一次调好。`)}</div>`; }
function debtCardHTML(F,i){ const x=F.DI, H=hiDebts(); if(!x) return "";
  const short=x.want0-x.a0>=.5, when=isFinite(x.fin)?ymLabel(finYM(x.fin)):"还不清";
  return `<div class="gcwrap" data-id="${DROW}"><button class="card gcard gdebt tilt" type="button" data-id="${DROW}">${glareHTML}
    <span class="top"><span class="rk" data-rk aria-hidden="true">${i+1}</span><span class="gic" aria-hidden="true">${icon("💳","debt")}</span><span style="min-width:0;flex:1"><span class="gname">多还高利息债</span><small>${H.length} 笔超过 ${DEBT_HI}% 利息 · 还欠 ${rm(H.reduce((a,d)=>a+d.bal,0))}</small></span></span>
    <span class="mid"><span class="kv"><span class="k">每月多还</span><span class="v">${rm(x.need)}</span><span class="k">这个月分到</span><span class="v${x.wait0?" wt":short?" wn":""}" data-da>${x.wait0?"救命的钱存满后开始":rm(x.p0)}</span><span class="k">预计还清</span><span class="v">${when}</span></span></span>
    <span class="gcfoot" data-lt="dcard">${x.wait0?"":short?'<span class="pill warn">分不够</span>':""}</span></button>
    <button class="qadd oncard" type="button" data-debtx>改每月多还</button></div>`; }

/* ================= 拖动排先后 =================
   电脑：按住卡片拖（移动超过 6px 才算拖，不然就是点开）。手机：长按 0.42 秒再拖；在那之前手指动了，就当作滑页面或左滑暂停。
   键盘：Alt + 上下键。拖的时候排名和「晚 N 个月」即时更新，放开才保存，可以撤销。 */
let REORD=false;
function ltFor(id,F,full){ if(id!==DROW){ if(full==="pill"){ const g=GOALS.find(x=>x.id===id), v=g?stv(g,stat(g),F):null; return v?`<span class="pill ${pillC(v)}">${v.t}</span>${v.rem?" "+remTag(v):""}`:""; } if(full){ const g=GOALS.find(x=>x.id===id); return g?stvPill(g,stat(g),F):""; } return lateTag(F.items.find(y=>y.id===id)); }
  const x=F.DI; if(full==="dph") return !x?"":x.wait0?"救命的钱存满后才开始":`每月多还 ${rm(x.need)}${x.want0-x.a0>=.5?' · <span class="wn">分不够</span>':""}`;
  return !x?"":x.wait0?(full==="dcard"?"":'<span class="ltxt">救命的钱存满后才开始多还</span>'):x.want0-x.a0>=.5?'<span class="pill warn">分不够</span>':""; }
function bindReorder(box,sel){
  const els=()=>[...box.querySelectorAll(sel)], ids=()=>els().map(e=>e.dataset.id), start=ids();
  let D=null, noClick=0, raf=0;
  const put=(el,i,id,F)=>{ const rk=el.querySelector("[data-rk]"); if(rk) rk.textContent=i+1; const lt=el.querySelector("[data-lt]"); if(lt) lt.innerHTML=ltFor(id,F,lt.dataset.lt); };
  const paint=()=>{ const F=flowSim({vis:ids()}), L=els(); L.forEach((el,i)=>put(el,i,el.dataset.id,F)); if(D) put(D.gh,L.indexOf(D.el),D.el.dataset.id,F); }; // 拖着的那张也跟着变
  const hit=()=>{ const L=els(); for(const o of L){ if(o===D.el) continue; const r=o.getBoundingClientRect();
      if(D.x>=r.left&&D.x<=r.right&&D.y>=r.top&&D.y<=r.bottom){ if(L.indexOf(o)>L.indexOf(D.el)) o.after(D.el); else o.before(D.el); paint(); return; } } };
  const move=(x,y)=>{ D.x=x; D.y=y; D.gh.style.transform=`translate3d(${(x-D.x0).toFixed(1)}px,${(y-D.y0).toFixed(1)}px,0)`; hit(); };
  const scroll=()=>{ if(!D) return; const sc=pzSC(), top=isPh()?96:64, bot=innerHeight-(isPh()?150:64); let v=0;
    if(D.y<top) v=-Math.min(14,(top-D.y)/4+2); else if(D.y>bot) v=Math.min(14,(D.y-bot)/4+2);
    if(v){ if(sc) sc.scrollTop+=v; else scrollBy(0,v); hit(); } raf=requestAnimationFrame(scroll); };
  const begin=(el,x,y)=>{ REORD=true; const r=el.getBoundingClientRect(), gh=el.cloneNode(true);
    gh.className+=" rghost"; gh.removeAttribute("data-id"); gh.setAttribute("aria-hidden","true"); gh.querySelectorAll("[id]").forEach(n=>n.removeAttribute("id"));
    [gh,el].forEach(r=>r.querySelectorAll(".pz-pressed").forEach(n=>n.classList.remove("pz-pressed"))); // 长按时的按压效果不要带进去
    Object.assign(gh.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"}); document.body.appendChild(gh);
    el.classList.add("rph"); document.documentElement.classList.add("reord"); D={el,gh,x0:x,y0:y,x,y}; raf=requestAnimationFrame(scroll); };
  const end=ok=>{ if(!D) return; cancelAnimationFrame(raf); const {el,gh}=D; D=null; REORD=false; noClick=Date.now();
    document.documentElement.classList.remove("reord"); gh.remove(); el.classList.remove("rph");
    const now=ids(); if(now.join()===start.join()) return; if(ok) commitOrder(now,start); else render(); };
  box.addEventListener("click",e=>{ if(Date.now()-noClick<450){ e.preventDefault(); e.stopPropagation(); } },true);
  box.addEventListener("contextmenu",e=>{ if(REORD||e.target.closest(sel)&&isPh()) e.preventDefault(); });
  const skip=t=>t.closest(".qadd,[data-debtx],.pz-act,input,select,textarea");
  // 电脑：鼠标、触控笔
  box.addEventListener("pointerdown",e=>{ if(e.pointerType==="touch"||e.button!==0) return; const el=e.target.closest(sel); if(!el||skip(e.target)) return; const x0=e.clientX, y0=e.clientY;
    const mv=ev=>{ if(!D){ if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<6) return; begin(el,x0,y0); } ev.preventDefault(); move(ev.clientX,ev.clientY); };
    const off=ok=>{ removeEventListener("pointermove",mv); removeEventListener("pointerup",up); removeEventListener("pointercancel",no); end(ok); }, up=()=>off(true), no=()=>off(false);
    addEventListener("pointermove",mv); addEventListener("pointerup",up); addEventListener("pointercancel",no); });
  // 手机：长按再拖
  box.addEventListener("touchstart",e=>{ if(e.touches.length!==1||D) return; const el=e.target.closest(sel); if(!el||skip(e.target)||el.classList.contains("open")) return;
    const t=e.touches[0], x0=t.clientX, y0=t.clientY; let lx=x0, ly=y0;
    const tm=setTimeout(()=>{ begin(el,lx,ly); el.classList.add("rlift"); setTimeout(()=>el.classList.remove("rlift"),300); },420);
    const mv=ev=>{ const p=ev.touches[0]; lx=p.clientX; ly=p.clientY; if(!D){ if(Math.hypot(lx-x0,ly-y0)>8) off(null); return; } if(ev.cancelable) ev.preventDefault(); move(lx,ly); };
    const off=ok=>{ clearTimeout(tm); document.removeEventListener("touchmove",mv,{capture:true}); document.removeEventListener("touchend",up,true); document.removeEventListener("touchcancel",no,true); if(ok!=null) end(ok); }, up=()=>off(true), no=()=>off(false);
    document.addEventListener("touchmove",mv,{passive:false,capture:true}); document.addEventListener("touchend",up,true); document.addEventListener("touchcancel",no,true); },{passive:true});
  // 键盘：Alt + 上下（左右）键
  box.addEventListener("keydown",e=>{ if(!e.altKey||!/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return; const el=e.target.closest(sel); if(!el) return; e.preventDefault();
    const L=els(), i=L.indexOf(el), j=i+(/Up|Left/.test(e.key)?-1:1); if(j<0||j>=L.length) return; if(j>i) L[j].after(el); else L[j].before(el);
    const id=el.dataset.id, bid=box.id; commitOrder(ids(),start); const nb=document.getElementById(bid), f=nb&&nb.querySelector(`[data-id="${id}"] button`); if(f) f.focus(); });
}
// 不用拖也能排先后（手机长按拖不方便、键盘、读屏）：目标页 ⋯ 菜单里的「往前排 / 往后排」
function moveGoal(id,dir){ const vis=visOrder(), i=vis.indexOf(id), j=i+dir; if(i<0||j<0||j>=vis.length) return; const now=vis.slice(); now.splice(i,1); now.splice(j,0,id); commitOrder(now,vis); }
function moveItems(g){ if(g.status!=="active") return []; const vis=visOrder(), i=vis.indexOf(g.id); if(i<0||vis.length<2) return [];
  return [...(i>0?[{label:`往前排（现在第 ${i+1}，排前面的先存）`,act:()=>moveGoal(g.id,-1)}]:[]),...(i<vis.length-1?[{label:`往后排（现在第 ${i+1}）`,act:()=>moveGoal(g.id,1)}]:[])]; }
function commitOrder(now,before){ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id};
  const efI=L=>L.findIndex(id=>{ const g=GOALS.find(x=>x.id===id); return !!g&&g.type==="emergency"&&g.saved<g.target; });
  const goalAbove=(L,i)=>L.slice(0,i).some(id=>{ const g=GOALS.find(x=>x.id===id); return !!g&&g.type!=="emergency"; });
  const e0=efI(before), e1=efI(now), d0=before.indexOf(DROW), d1=now.indexOf(DROW);
  setVisOrder(now); if(hiDebts().length) rebaseDebt(); save(); render();
  offerUndo(e1>0&&e1>e0?"救命的钱排到后面了。Brader 的顺序：救命的钱排第一，每个月先分给它"
    :d1>d0&&goalAbove(now,d1)?`多还高利息债排到后面了。Brader 的顺序：先还清超过 ${DEBT_HI}% 利息的债，再存其他目标`:"先后顺序已更新",snap,view); }
function openDebtX(){ const auto=debtAuto(), auto12=debtAuto12(), cur=debtXOf(), set=typeof S.debtX==="number";
  modal({title:"每月多还多少？",sub:"高利息债除了最低还款，每个月再多还这么多。排在它后面的目标，拿剩下的钱。",form:"dxForm",
    body:`<div class="field" id="fDX"><label for="dxAmt">每月多还</label><div class="inp"><span>RM</span><input id="dxAmt" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(cur)}"></div><div class="ferr"></div></div>
      <p class="sub" id="dxOut" aria-live="polite" style="margin:0 0 10px"></p><p class="sub" style="margin:0">${auto12>auto?`12 个月还清要每月多还 ${rm(auto12)}，比你每月盈余多，所以默认先用全部盈余：<b>${rm(auto)}</b>。`:`默认是 12 个月还清要多还的钱：<b>${rm(auto)}</b>。`}${set?` <button class="linkbtn" type="button" id="dxAuto">用默认</button>`:""}</p>`,
    foot:`<button class="btn ghost" type="button" id="dxNo">取消</button><button class="btn pri" type="submit" id="dxOk">保存</button>`,focus:"#dxAmt",
    onMount:()=>{ $("#dxNo").onclick=closeSheet;
      const out=()=>{ const v=parseFloat($("#dxAmt").value); if(!(v>=0)){ $("#dxOut").textContent=""; return; } const F=flowSim({debtX:v}), D=F.DI, L=F.items.filter(x=>lateOf(x)>=1);
        $("#dxOut").innerHTML=D?`${isFinite(D.fin)?`照这个金额，预计 <b>${ymLabel(finYM(D.fin))}</b> 还清`:'<span class="wn">照这个金额还不清</span>'}${L.length?`；${L.slice(0,3).map(x=>itemName(x.id)).join("、")}${L.length>3?" 等":""}会变晚`:""}。`:""; };
      $("#dxAmt").addEventListener("input",()=>{ fieldErr("#fDX",""); out(); }); out();
      const done=(msg,snap,view)=>{ rebaseDebt(); save(); closeSheet(); render(); offerUndo(msg,snap,view); };
      const ab=$("#dxAuto"); if(ab) ab.onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; delete S.debtX; done(auto12>auto?"每月多还改回默认：全部盈余":"每月多还改回默认：12 个月还清",snap,view); };
      $("#dxForm").onsubmit=e=>{ e.preventDefault(); const r=readNum("#dxAmt",{required:true,min:0,label:"金额"}); if(r.err){ fieldErr("#fDX",r.err); $("#dxAmt").focus(); return; }
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; S.debtX=Math.round(r.v); done(`每月多还改成 ${rm(S.debtX)}`,snap,view); };
    }}); }

/* ================= 快速存入：一按就存，「+RM100」飞进圆环 ================= */
const pctOf=(g,v)=>v>=g.target?100:Math.max(0,Math.min(99,Math.floor(v/Math.max(1,g.target)*100)));
// 存钱弹窗的百分比跟全站一样：整数、无条件舍去；不到 1% 才写一位小数（0.5%）
const pctStep=(g,v)=>{ if(v>=g.target) return "100"; const p=Math.max(0,v/Math.max(1,g.target)*100); if(p>=1) return String(Math.min(99,Math.floor(p+1e-9))); const q=Math.floor(p*10+1e-9)/10; return q>=.1?q.toFixed(1):p>0?"<0.1":"0"; };
function bindQuick(){ $("#main").querySelectorAll("[data-qadd]").forEach(b=>b.onclick=e=>{ e.stopPropagation(); const g=GOALS.find(x=>x.id===b.dataset.qadd); if(g) openQuick(g); }); }
// 打错大金额（多打了几个 0）：超过还差的 3 倍又多过 RM1,000，或者 RM100 万以上，先问一次；同一个金额再按一次才存
function bigAmt(g,v,mode){ if(!(v>0)) return false; if(v>=1e6) return true;
  if(mode==="set") return v>Math.max(g.target,g.saved)*3&&v-Math.max(g.target,g.saved)>=1000;
  const left=Math.max(0,g.target-g.saved); return v>left*3&&v-left>=1000; }
const bigMsg=(g,v,mode,again)=>mode==="set"?`${rm(v)} 比目标 ${rm(g.target)} 多很多，确定没打错？没错的话${again}。`:`${rm(v)} 比还差的 ${rm(Math.max(0,g.target-g.saved))} 多很多，确定没打错？没错的话${again}。`;
/* 存钱 / 取出之前先看到「存了会到哪里」（存钱弹窗、记一笔共用）。ns = 记了这笔以后的总额（null = 还没选金额，只显示现在）。
   上面「RMa → RMb」「x% → y%」；12px 条子：已存实心青绿、这次的淡青绿（往回退：淡琥珀），前面空 2px；下一站画一条直线。
   下面一句：存满了 ✓ / 这个月要存的存够了 ✓ / 离下一站 … 还差 RMz。只改宽度和位置：选金额、打字时滑过去（减少动画就直接跳） */
function qPrev(el,g,ns,o={}){ if(!el) return; const T=Math.max(1,g.target), s0=g.saved, on=ns!=null&&isFinite(ns)&&Math.abs(ns-s0)>=.005, n=on?Math.max(0,ns):s0, up=n>=s0;
  const P=v=>Math.min(100,Math.max(0,v/T*100)), p0=P(s0), p1=P(n), lo=Math.min(p0,p1), d=Math.max(p0,p1)-lo, pc=v=>pctStep(g,v)+"%";
  const w=n<T-1e-9?wpsOf(g).find(x=>n/T<x.f-1e-9):null;
  if(!el.querySelector(".qp-bar")) el.innerHTML=`<p class="qp-t"><span class="qp-a"></span><span class="qp-p"></span></p><span class="qp-bar" aria-hidden="true"><i></i><s></s><u></u></span><p class="qp-s"><span class="qp-n"></span><span class="qp-g"></span></p>`;
  el.classList.toggle("dn",on&&!up);
  el.querySelector(".qp-a").innerHTML=on?`${rm(s0)} → <b>${rm(n)}</b>`:`已存 <b>${rm(s0)}</b>`;
  el.querySelector(".qp-p").innerHTML=on?`${pc(s0)} → <b class="${up?"gd":"wn"}">${pc(n)}</b>`:`<b>${pc(s0)}</b>`;
  const i=el.querySelector(".qp-bar>i"), s=el.querySelector(".qp-bar>s"), u=el.querySelector(".qp-bar>u");
  i.style.width=lo+"%"; s.className=up?"up":"dn"; s.style.left=lo>0?`calc(${lo}% + 2px)`:"0%"; s.style.width=on&&d>0?`max(0px,calc(${d}% - ${lo>0?2:0}px))`:"0px";
  if(w&&w.f<1){ u.hidden=false; u.style.left=(w.f*100)+"%"; } else u.hidden=true;
  el.querySelector(".qp-n").innerHTML=n>=T-1e-9?`<span class="gd">${on?"存了这笔，目标就存够了 ✓":"目标已经存够了 ✓"}</span>`
    :on&&up&&o.rest>0&&n-s0>=o.rest-.5?'<span class="gd">这个月要存的存够了 ✓</span>'
    :!on&&o.done?'<span class="gd">这个月要存的存够了 ✓</span>'
    :w?`下一站：${esc(w.s)} · 还差 <b>${rm(Math.max(0,T*w.f-n))}</b>`:"";
  el.querySelector(".qp-g").textContent="目标 "+rm(g.target); }
function openQuick(g,opt){ const ph=isPh(), pick=!!(opt&&opt.pick)&&activeSorted().filter(x=>x.saved<x.target).length>1;
  const s=stat(g), mi=g.status==="active"&&!isExp(g,s)?mInfo(g):null, base=mi?mi.rest:0, mDone=!!mi&&mi.share>0&&mi.rest<=0, left=Math.ceil(Math.max(0,g.target-g.saved)); // 本月建议 = 这个月还要存多少（和首页、列表同一个数字）
  const A=[50,100,500].map(v=>({v,top:v===base?"本月建议":"",l:rmRaw(v),raw:1}));
  if(base>0&&![50,100,500].includes(base)) A.push({v:base,top:"本月建议",l:rm(base)});
  if(left>0&&(left<=1000||(ph&&left<base))&&!A.some(a=>a.v===left)) A.push({v:left,top:"存满它",l:rm(left)});
  A.sort((a,b)=>a.v-b.v);
  let busy=false, sel=base>0?Math.min(base,left||base):null; // 先选金额（预选本月建议）：手机再按住存入，电脑再按「存入 RMx」，不会一点就存
  let bigOk=0; const big=v=>{ if(!bigAmt(g,v)||bigOk===v) return false; bigOk=v; fieldErr("#fQ",bigMsg(g,v,"add",ph&&!TAP?"再按住一次":"再按一次「存」")); return true; };
  const go1=(v,from)=>{ if(busy) return; busy=true; quickDeposit(g,v,from); };
  modal({title:"存钱",sub:pick?"":esc(g.name),form:"qForm",
    body:`${pick?`<button class="pz-switch" type="button" id="qSwitch"><span>存进：<b>${esc(g.name)}</b></span><span class="c">换 ›</span></button>`:""}<div class="qprev" id="qPrev"></div>
      ${(()=>{ const W=A.find(a=>a.top==="本月建议"), R=A.filter(a=>a!==W), qb=(a,wide)=>{ const full=g.saved+a.v>=g.target-1e-9, pc=full?'<span class="gd">→ 100% ✓ 存够</span>':`→ ${pctStep(g,g.saved+a.v)}%`;
          return wide?`<button type="button" class="qamt wide${full?" full":""}" data-qa="${a.v}" aria-pressed="${a.v===sel}"><span class="qa-l"><span>${a.top}</span><b${a.raw?" data-nomask":""}>${a.l}</b></span><span class="qa-r">${pc}</span></button>`
            :`<button type="button" class="qamt${full?" full":""}" data-qa="${a.v}" aria-pressed="${a.v===sel}">${a.top?`<span>${a.top}</span>`:""}<b${a.raw?" data-nomask":""}>${a.l}</b><span>${pc}</span></button>`; };
        return `<div class="qamts${R.length===3?" c3":""}" role="group" aria-label="选一个金额">${W?qb(W,1):""}${R.map(a=>qb(a)).join("")}</div>`; })()}
      <div class="field" id="fQ" style="margin-bottom:6px"><label for="qAmt">其他金额</label><div class="qother"><div class="inp"><span>RM</span><input id="qAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="例如 300" autocomplete="off"${ph?' enterkeyhint="done"':""}></div></div><div class="ferr"></div></div>
      <p class="sub" style="margin:2px 0 12px">日期记今天。<button class="linkbtn" type="button" id="qMore">取出、改总额、换日期 ›</button></p><p class="sub bnq"><button class="linkbtn" type="button" id="qBonus">这是花红或额外的钱？帮我分 ›</button></p>`,
    foot:ph?`<div class="pz-hb"><p class="pz-sel" id="qSel" aria-live="polite"></p>${holdHTML("qHold","按住","存钱")}<p class="pz-tip" id="qTip" aria-live="polite"></p></div>`:`<button class="btn ghost" type="button" id="qNo">取消</button><button class="btn pri" type="submit" id="qOk">存钱</button>`,
    focus:isPh()||!A.some(a=>a.v===sel)?"#sheetRoot .qamt":`#sheetRoot .qamt[data-qa="${sel}"]`, // 电脑也从金额开始（跟画面的顺序一样）；输入框照旧在下面，空的时候按 Enter 不会存
    onMount:()=>{
      $("#qMore").onclick=()=>openUpdate(g); $("#qBonus").onclick=()=>{ const v=parseFloat($("#qAmt").value); openBonus({amt:v>0?v:null}); }; if($("#qSwitch")) $("#qSwitch").onclick=()=>openGoalPick(g.id);
      const pv=v=>qPrev($("#qPrev"),g,v>0?savedAfter(g,{id:"__p",d:today(),a:v,k:"add"}):null,{rest:base,done:mDone});
      if(ph){
        const paint=()=>{ const typed=!!$("#qAmt").value.trim(), full=sel>0&&g.saved+sel>=g.target-1e-9; pv(sel);
          $("#sheetRoot").querySelectorAll("[data-qa]").forEach(b=>b.setAttribute("aria-pressed",String(!typed&&+b.dataset.qa===sel)));
          $("#qSel").innerHTML=sel>0?`<b>${rmAmt(sel)}</b><span>${full?'<span class="gd">→ 100% ✓ 存够</span>':`→ ${pctStep(g,g.saved+sel)}%`}</span>`:"<span>选一个金额 ↑</span>";
          const hb=$("#qHold"), no=!(sel>0); hb.classList.toggle("pz-nosel",no); hb.setAttribute("aria-disabled",String(no)); { const hc=hb.querySelector(".pz-hc"); if(hc) hc.innerHTML=no?"<b>先选</b><b>金额</b>":"<b>按住</b><b>存钱</b>"; }
          if(TAP) $("#qHold").textContent=sel>0?`存 ${rmAmt(sel)}`:"先选金额"; else $("#qHold").setAttribute("aria-label",sel>0?`按住不放，把 ${rmAmt(sel)} 存进「${g.name}」`:"先选一个金额"); };
        $("#sheetRoot").querySelectorAll("[data-qa]").forEach(b=>b.onclick=()=>{ sel=+b.dataset.qa; $("#qAmt").value=""; fieldErr("#fQ",""); $("#qTip").textContent=""; paint(); });
        $("#qAmt").addEventListener("input",()=>{ fieldErr("#fQ",""); $("#qTip").textContent=""; const v=cent(parseFloat($("#qAmt").value)); sel=v>0?v:null; paint(); });
        $("#qForm").onsubmit=e=>{ e.preventDefault(); $("#qAmt").blur(); };
        bindHold($("#qHold"),{tip:"#qTip",verb:"存钱",
          ready:()=>{ if($("#qAmt").value.trim()){ const r=readNum("#qAmt",{required:true,gt:0}); if(r.err){ fieldErr("#fQ",r.err); return false; } sel=r.v; } if(sel>0&&big(sel)) return "金额很大，再看一次"; return sel>0?true:"先选一个金额"; },
          done:b=>go1(sel,b.getBoundingClientRect())});
        paint(); return; }
      // 电脑：点金额只是选中，按「存入 RMx」才存（多一步看清楚金额）
      const paintD=()=>{ const raw=$("#qAmt").value.trim(), typed=cent(parseFloat(raw)), v=raw?(typed>0?typed:null):sel; pv(v);
        $("#sheetRoot").querySelectorAll("[data-qa]").forEach(b=>b.setAttribute("aria-pressed",String(!raw&&+b.dataset.qa===sel)));
        $("#qOk").textContent=v>0?`存 ${rmAmt(v)}`:"存钱"; $("#qOk").disabled=!(v>0||$("#qAmt").value.trim()); };
      $("#qNo").onclick=closeSheet;
      $("#sheetRoot").querySelectorAll("[data-qa]").forEach(b=>b.onclick=()=>{ sel=+b.dataset.qa; $("#qAmt").value=""; fieldErr("#fQ",""); paintD(); });
      $("#qAmt").addEventListener("input",()=>{ fieldErr("#fQ",""); paintD(); });
      $("#qAmt").addEventListener("keydown",e=>{ if(e.key==="Enter"&&!$("#qAmt").value.trim()){ e.preventDefault(); $("#qOk").focus(); } }); // 空的时候按 Enter：只是跳到「存」按钮，不会存
      $("#qForm").onsubmit=e=>{ e.preventDefault();
        if($("#qAmt").value.trim()){ const r=readNum("#qAmt",{required:true,gt:0}); if(r.err){ fieldErr("#fQ",r.err); $("#qAmt").focus(); return; } if(big(r.v)){ $("#qAmt").focus(); return; } go1(r.v,$("#qOk").getBoundingClientRect()); return; }
        if(e.submitter!==$("#qOk")) return; // 在空的输入框按 Enter：不会把选中的金额存进去
        if(sel>0) go1(sel,$("#qOk").getBoundingClientRect()); };
      paintD();
    }});
}
const quickTarget=id=>$(`#main [data-fly="${id}"]`)||$("#main .pz-fly")||$(`#main .growwrap[data-id="${id}"] .gnum b`)||$(`#main .gcard[data-id="${id}"] .ring`)||$("#main .hero .ring");
function bump(el){ if(!el) return; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); setTimeout(()=>el.classList.remove("bump"),600); }
// 存钱以前记下首页大卡的数字；存好画回首页时，大卡不在画面里就卷过去，数字从旧的数到新的（约 400ms），数完闪一下青绿
function heroSnap(){ const b=VIEW.page==="overview"?$("#pzBig [data-tk]"):null; return b?{v:+b.dataset.to,l:(($("#pzHero .pz-l")||{}).textContent||"")}:null; }
function heroRender(H){ if(H) MEM.set("pz-n",NaN); render(); if(!H||VIEW.page!=="overview") return; // 大卡的数字由这里来数（不跟平常换页的动画一起跑）
  const h=$("#pzHero"), big=$("#pzBig"), b=big&&big.querySelector("[data-tk]"); if(!h||!b) return;
  const tb=$("#topbar"), tab=$("#tabbar"), top=isPh()&&tb?tb.getBoundingClientRect().bottom:0, bot=isPh()&&tab&&tab.offsetHeight?tab.getBoundingClientRect().top:innerHeight, r=big.getBoundingClientRect();
  if(r.top<top||r.bottom>bot){ let n=0; const sc=()=>{ if($("#shade")&&++n<20){ setTimeout(sc,50); return; } const e=$("#pzHero"); if(e&&VIEW.page==="overview") e.scrollIntoView({block:"start",behavior:REDUCE.matches?"auto":"smooth"}); }; sc(); } // 小窗口还在关，等它关好再卷，不然平滑卷会被打断
  const v1=+b.dataset.to, l1=(($("#pzHero .pz-l")||{}).textContent||""), f=FMT[b.dataset.f||"rm"]; if(l1!==H.l||!isFinite(v1)||Math.abs(v1-H.v)<.5){ b.textContent=f(v1); return; }
  tween(H.v,v1,400,v=>{ b.textContent=f(v); });
  setTimeout(()=>{ if(!big.isConnected) return; big.classList.add("pz-flash"); setTimeout(()=>big.classList.remove("pz-flash"),320); },REDUCE.matches?0:400); }
function quickDeposit(g,v,from){
  if(!(v>0)) return; const H0=heroSnap();
  const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, wps=wpsOf(g), wpN=x=>wps.filter(w=>x>=g.target*w.f-.5).length, wb=wpN(g.saved), s0=g.saved;
  g.log.push({id:uid(),d:today(),a:v,k:"add",n:""}); recomputeSaved(g); save(); askSafe();
  closeSheet();
  const id=g.id, done=g.saved>=g.target&&g.status==="active", hit=!done&&wpN(g.saved)>wb?wps[wpN(g.saved)-1]:null;
  // 有动画的时候，撤销在钱存进去的那一刻就给，飞的数字 / 存钱画面照样播；播完之前按了撤销，就不再画回去（以前要等动画播完：电脑 0.86 秒、手机 1.7 秒）
  const n0=UNDO_N, nx0=done?null:nextUp(g), nx=nx0&&Object.assign({},nx0,{fn:()=>{ const st=$("#pzStage"); if(st) st.dispatchEvent(new Event("pointerdown")); nx0.fn(); }});
  const msg=`存好了 ${rmAmt(v)}，「${g.name}」`+(done?"存满了":`现在 ${pctOf(g,g.saved)}%`+(hit?`，${hit.hit}`:"")+freeGain(v));
  let sn=snap, offered=false;
  const early=()=>{ offered=true; offerUndo(msg,snap,view,nx); if(UNDO&&UNDO.snap) sn=UNDO.snap; };
  const land=quiet=>{ if(UNDO_N!==n0) return;
    if(done){ if(!quiet) buzz("full"); completeGoal(g,sn,view,quiet); return; }
    heroRender(H0);
    const t=quickTarget(id), hr=$("#main .hero .ring"); if(!quiet){ bump(t); if(hr!==t) bump(hr); sfx(hit?"milestone":"coin"); if(hit) buzz("ms"); }
    if(!offered) offerUndo(msg,snap,view,nx);
    if(hit&&t&&!quiet){ const b=t.getBoundingClientRect(); milestoneBurst(b.left+b.width/2,b.top+b.height/2); }
  };
  if(pzMotion()&&from){ early(); pzDepositStage(g,v,s0,done,hit,from,()=>land(true)); return; }
  const tgt=fxOn()&&from?quickTarget(id):null;
  if(tgt){ early(); flyAmount("+"+rm(v),from,tgt,()=>land()); } else land();
}
// the amount flies in an arc from where you tapped into the goal's number, then the numbers roll up
function flyAmount(text,from,toEl,cb){
  const r=toEl.getBoundingClientRect();
  if(!r.width||r.bottom<0||r.top>innerHeight){ cb(); return; }
  const el=document.createElement("div"); el.className="flyamt"; el.setAttribute("aria-hidden","true"); el.textContent=text; document.body.appendChild(el);
  const w=el.offsetWidth, h=el.offsetHeight, x0=from.left+from.width/2-w/2, y0=from.top+from.height/2-h/2, x1=r.left+r.width/2-w/2, y1=r.top+r.height/2-h/2, mx=(x0+x1)/2, my=Math.min(y0,y1)-80;
  let fired=false; const fin=()=>{ if(fired) return; fired=true; el.remove(); cb(); };
  try{ const a=el.animate([{transform:`translate(${x0}px,${y0}px) scale(.9)`,opacity:0},{transform:`translate(${x0}px,${y0-16}px) scale(1.15)`,opacity:1,offset:.18},
      {transform:`translate(${mx}px,${my}px) scale(1)`,opacity:1,offset:.55},{transform:`translate(${x1}px,${y1}px) scale(.5)`,opacity:.25}],{duration:820,easing:"cubic-bezier(.45,0,.3,1)"});
    a.onfinish=fin; }catch(e){ fin(); return; }
  setTimeout(fin,1200);
}

/* ================= 自由天数：存下的钱，万一没有收入也能生活几天 =================
   存下的钱 = 进行中和暂停的目标户口里的钱（inAcct：拆成几样、已经付出去的不算）；完成的目标当作钱已经用掉，不算。
   第 25 轮：完成了的「救命的钱」例外，钱还在户口里，照算。
   每天开销 = 每月总开销 × 12 ÷ 365（总开销已经包括每月还债）。没填开销就请他填。不存任何新资料。 */
const FREE_MS=[[7,"1 个星期"],[365/12,"1 个月"],[365/4,"3 个月"],[365/2,"半年"],[365,"1 年"],[730,"2 年"],[1095,"3 年"],[1825,"5 年"],[3650,"10 年"]];
function freeInfo(){ const tot=r2(GOALS.filter(g=>g.status!=="done"||g.type==="emergency").reduce((a,g)=>a+inAcct(g),0)), E=S.expense>0?S.expense:0;
  if(!E) return {E:0,tot,d:0};
  const day=E*12/365, at=m=>m[0]*day, d=Math.floor(tot/day+1e-6), nx=FREE_MS.find(m=>tot<at(m)-.005)||null, pv=[...FREE_MS].reverse().find(m=>tot>=at(m)-.005)||null;
  const lo=pv?at(pv):0, p=nx?Math.max(0,Math.min(100,(tot-lo)/(at(nx)-lo)*100)):100;
  return {E,tot,day,d,nx,pv,need:nx?Math.max(1,Math.ceil(at(nx)-tot)):0,p:+p.toFixed(1)}; }
// 天数换成好懂的说法：28 天以下不用；一年以内讲到半个月；一年以上讲几年几个月
function freeHum(d){ if(!(d>=28)) return "";
  if(d<365){ const h=Math.min(12,Math.round(d/(365/12)*2)/2), n=Math.floor(h); return h>=12?"大约 1 年":"大约 "+n+" 个"+(h>n?"半":"")+"月"; }
  let y=Math.floor(d/365), m=Math.round((d-y*365)/(365/12)); if(m>=12){ y++; m=0; } return `大约 ${y} 年${m?` ${m} 个月`:""}`; }
const freeNum=d=>fmtMoney(d,{sym:false});
// 第 25 轮 R：工具「看我的钱」里的自由天数（首页 0 天不放，这里一直找得到）
const freeToolLi=li=>{ if(!GOALS.length) return ""; const F=freeInfo(); return li("tFree","sun","自由天数",F.E?"万一没有收入，存下的钱能撑多久":"填开销才算得到",F.E?freeNum(F.d)+" 天":""); };
document.addEventListener("click",e=>{ const b=e.target&&e.target.closest&&e.target.closest("#tFree"); if(b) openFree(); });
// 首页的卡（电脑、手机一样，在「下一步」下面、目标列表上面）
function freeHTML(PH){ const F=freeInfo(), cls=`card freec${PH?" mt":""}`; if(!(F.d>=1)||!activeSorted().length) return ""; // 第 25 轮 R
  if(!F.E) return `<section class="${cls}" id="freeC" aria-labelledby="frL"><div class="fr-hit fr-no"><span class="fr-l" id="frL">自由天数</span><span class="fr-s">填每个月的开销，就知道存下的钱，万一没有收入能让你生活多少天。</span></div><button class="btn ghost sm" type="button" id="frSet">填开销</button></section>`;
  const hum=HIDE?"":freeHum(F.d), s=F.d<1?"存下的钱还不够生活一天。每存一笔，这个数字就会往上跳。":`万一没有收入，存下的钱也能让你生活这么久${hum?` · ${hum}`:""}`;
  return `<section class="${cls}" id="freeC" aria-labelledby="frL"><button class="fr-hit" type="button" id="frOpen" aria-describedby="frS"><span class="fr-l" id="frL">你的自由天数</span><b class="fr-big">${tk("free",F.d,"num")}<span class="fr-u">天</span></b><span class="fr-s" id="frS">${s}</span></button>
    <div class="fr-nx">${F.nx?`<span>下一站 <b>${F.nx[1]}</b> · 再存 ${rm(F.need)}</span><span class="bar" aria-hidden="true"><i data-bar="fr-nx" data-to="${F.p}" style="width:${F.p}%"></i></span>`:`<span><b>超过 10 年了</b> · 很稳</span>`}</div></section>`; }
function bindFree(){ const o=$("#frOpen"); if(o) o.onclick=openFree; const s=$("#frSet"); if(s) s.onclick=openProfile; }
// 点开：怎么算、一站一站、怎样让它变多
function openFree(){ const F=freeInfo(); if(!F.E){ openProfile(); return; }
  const at=m=>m[0]*F.day, j=F.nx?FREE_MS.indexOf(F.nx):FREE_MS.length, hum=HIDE?"":freeHum(F.d);
  const rows=FREE_MS.filter((m,i)=>i<=j+2).map(m=>{ const ok=F.tot>=at(m)-.005, nx=m===F.nx;
    return `<li class="${ok?"on":nx?"nx":""}"><span class="frk" aria-hidden="true">${ok?svgI("check"):""}</span><b>${m[1]}</b><span class="frv">${ok?"做到了":`${nx?"下一站 · ":""}还差 ${rm(Math.ceil(at(m)-F.tot))}`}</span></li>`; }).join("");
  const unit=F.day<100?100:F.day<1000?1000:10000, per=Math.round(unit/F.day*10)/10;
  const cut=F.E>=600?200:F.E>=200?Math.round(F.E/40)*10:0, dCut=cut?Math.floor(F.tot/((F.E-cut)*12/365)+1e-6):0;
  modal({title:"自由天数",sub:"万一明天没有收入，存下的钱能让你生活多少天",cls:"frmodal",
    body:`<div class="frm"><b class="fr-big">${freeNum(F.d)}<span class="fr-u">天</span></b>${hum?`<span class="fr-s">${hum}</span>`:""}</div>
      <p class="sub frhow">存下的钱 <b>${rm(F.tot)}</b> ÷ 每天开销 <b>${rm(F.day)}</b>（每月 ${rm(F.E)} × 12 ÷ 365）</p>
      <h3 class="frh">一站一站</h3><ol class="frl">${rows}</ol>
      <h3 class="frh">让它变多</h3>
      <ul class="frw"><li><b>多存一点</b>：每存 ${rm(unit)}，多 ${per} 天。</li>${cut&&dCut>F.d?`<li><b>少花一点</b>：每月开销少 ${rm(cut)}，同样的钱就能撑 ${freeNum(dCut)} 天。 <button class="linkbtn" type="button" id="frSpend">帮我算开销</button></li>`:""}</ul>
      <p class="note frnote">算进去的：进行中和暂停的目标户口里的钱，包括救命的钱和退休的钱。救命的钱存满、标记完成了也照算，钱还在户口里。其他完成了的目标当作钱已经用掉，不算。<br>这不是财务自由：财务自由是被动收入够付每个月的开销。自由天数是万一明天没有收入，你还能撑多久。</p>`,
    foot:`<button class="btn ghost" type="button" id="frEdit">改每月开销</button><button class="btn pri" type="button" id="frOk">知道了</button>`,
    focus:"#frOk",
    onMount:()=>{ $("#frOk").onclick=closeSheet; $("#frEdit").onclick=openProfile; const sp=$("#frSpend"); if(sp) sp.onclick=()=>openSpend(); }}); }
// 存钱成功的提示多一句：多了几天（不到一天讲几小时）自由。没填开销、遮住金额时不讲
function freeGain(v){ if(HIDE||!(S.expense>0)||!(v>0)) return ""; const x=v/(S.expense*12/365);
  if(x>=1) return `，多了 ${Math.floor(x)} 天自由`; const h=Math.round(x*24); return h>=1?`，多了 ${h} 小时自由`:""; }
// 测试用（网址有 ?t=1 才有）；不动共用的 __B
if(/[?&]t=1(&|$)/.test(location.search)) window.__FREE={freeInfo,freeGain,freeHum,quickDeposit,closeSheet};

/* ================= 时光机：拖到未来，看每个目标那时存到哪里 ================= */
let TMN=null, TMRAF=0;
// fin = months from now until the goal is fully saved. Following the plan (no own monthly amount) it lands on the deadline;
// with an own amount, or when interest alone gets there, count the months like the goal page does.
// 照先后顺序会晚或会早的目标，用每月真正分到的钱（flowSim 的逐月余额）
function tmPlans(stats){ const F=flowNow(); return stats.map(({g,s})=>{ const base=planM(g,s), x=F.items.find(y=>y.id===g.id), dd=lateOf(x); let fin, lbl, ser=null;
  if(g.saved>=g.target) fin=0;
  else if(x&&(dd>=1||dd<=-1||s.budget)){ ser=x.ser; fin=!isFinite(x.fin)?Infinity:!s.budget&&s.left>0?s.left+dd:x.fin; lbl=isFinite(fin)?ymLabel(flowWhen(x)):""; }
  else if(!s.budget&&s.monthly>0&&s.left>0){ fin=s.left; lbl=ymLabel(g.deadline); }
  else fin=reachG(g,g.target,g.saved,base,s.r);
  return {g,base,r:s.r,fin,ser,lbl:lbl||(isFinite(fin)?ymLabel(finYM(fin)):"")}; }); }
const tmVal=(p,n)=>p.fin<=n?p.g.target:p.ser?Math.min(p.g.target,p.ser[Math.min(Math.round(n),p.ser.length-1)]):Math.min(p.g.target,paidSum(p.g)+fv(p.g.saved-paidSum(p.g),p.base,p.r,n));
function tmHTML(stats){
  const P=tmPlans(stats); if(!P.length||P.every(p=>p.fin===0)) return "";
  let M=12; stats.forEach(({s})=>{ M=Math.max(M,Math.ceil(s.left)); }); P.forEach(p=>{ if(isFinite(p.fin)) M=Math.max(M,Math.ceil(p.fin)); }); M=Math.min(600,M);
  const n=Math.min(M,TMN==null?12:TMN);
  return `<section class="card mt tmach" id="tmCard"><div class="chead"><div><h2>时光机</h2><p class="sub">拖到未来看看：照每个目标现在的每月金额，那时会存到哪里</p></div>
      <button class="btn ghost sm tm-play" type="button" id="tmPlay" aria-pressed="false">${svgI("play")}<span>快进</span></button></div>
    <div class="tm-top"><div class="ring sm"><svg class="tmg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="g2" cx="50" cy="50" r="45"/><circle class="g1" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"/></svg><div class="ring-c"><b id="tmPct">0%</b></div></div>
      <div class="tm-when"><b id="tmDate"></b><span id="tmAgo"></span><span id="tmSum"></span></div></div>
    <input class="range" type="range" id="tmRange" min="0" max="${M}" step="1" value="${n}" aria-label="拖到哪个月">
    <div class="rscale" aria-hidden="true"><span>今天</span><span>${ymLabel(addMonthsYM(M))}</span></div>
    <div class="tm-list" id="tmList">${P.map(p=>`<div class="tm-row" data-tm="${p.g.id}"><span class="gic" aria-hidden="true">${icon(p.g)}</span><span style="min-width:0"><span class="tm-nm">${esc(p.g.name)}</span><span class="bar"><i class="fut"></i><i class="now" style="width:${(Math.min(1,p.g.saved/Math.max(1,p.g.target))*100).toFixed(1)}%"></i></span></span><span class="tm-v"><b></b><small></small></span></div>`).join("")}</div>
    <p class="tm-note">照每个月都存、回报照方案的假设情景，不是保证。存够了就不再加。</p></section>`;
}
function bindTM(stats){
  cancelAnimationFrame(TMRAF); TMRAF=0;
  const rg=$("#tmRange"); if(!rg) return;
  const P=tmPlans(stats), M=+rg.max, T=P.reduce((a,p)=>a+p.g.target,0), svg=$("#tmCard .tmg"), rows=[...$("#tmList").children], btn=$("#tmPlay");
  let lastWon=null;
  const set=(n,sound)=>{
    TMN=n; rg.value=n; rg.style.setProperty("--fill",(n/Math.max(1,M)*100).toFixed(2)+"%");
    let sum=0, won=0;
    P.forEach((p,i)=>{ const v=tmVal(p,n), done=p.fin<=n, row=rows[i]; sum+=v; if(done) won++;
      row.classList.toggle("won",done);
      row.querySelector(".fut").style.width=(v/Math.max(1,p.g.target)*100).toFixed(1)+"%";
      row.querySelector(".tm-v b").textContent=done?"100%":pctOf(p.g,v)+"%";
      row.querySelector(".tm-v small").textContent=done?(p.fin===0?"已经存够":"✓ "+p.lbl+" 存够"):rm(v); });
    const pc=T?sum/T:0, pt=won===P.length?100:Math.min(99,Math.floor(pc*100)), when=n===0?"今天":ymLabel(addMonthsYM(n));
    setGauge(svg,pc); $("#tmPct").textContent=pt+"%";
    $("#tmDate").textContent=when; $("#tmAgo").textContent=n===0?"现在的样子":durTxt(n)+"后";
    $("#tmSum").textContent=`一共 ${rm(sum)} / ${rm(T)} · ${won?won+" 个目标存够了":"还没有目标存够"}`;
    rg.setAttribute("aria-valuetext",`${when}，总进度 ${pt}%，${won} 个目标存够`);
    if(sound&&!isPh()&&lastWon!=null&&won>lastWon) sfx("coin"); lastWon=won;
  };
  const stop=()=>{ if(TMRAF){ cancelAnimationFrame(TMRAF); TMRAF=0; } btn.setAttribute("aria-pressed","false"); btn.innerHTML=svgI("play")+"<span>快进</span>"; };
  set(+rg.value,false);
  rg.addEventListener("input",()=>{ if(TMRAF) stop(); set(+rg.value,true); });
  btn.onclick=()=>{
    if(TMRAF){ stop(); return; }
    const from=+rg.value>=M?0:+rg.value;
    if(REDUCE.matches){ set(M,true); return; }
    const t0=performance.now(), dur=Math.min(5000,Math.max(2200,(M-from)*30));
    btn.setAttribute("aria-pressed","true"); btn.innerHTML=svgI("stop")+"<span>停</span>";
    const step=now=>{ if(!rg.isConnected){ TMRAF=0; return; } const k=Math.min(1,(now-t0)/dur), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
      set(Math.round(from+(M-from)*e),true); if(k<1) TMRAF=requestAnimationFrame(step); else stop(); };
    TMRAF=requestAnimationFrame(step); };
}

/* ================= goal page ================= */
const SEC={plan:false,steps:true,chart:false,log:false}; // 方案默认收起：每次来看进度、存钱，用不到它 // which sections are open, kept while you move around
// 手机先看重点：存法和步骤先收起来（「这个月要做的事」已经有下一步）
try{ if(window.matchMedia&&matchMedia("(max-width:680px)").matches){ SEC.plan=false; SEC.steps=false; } }catch(e){}
/* ---- 这个月要做的事：这个月要存的钱 + 下一个还没做的步骤（步骤一次只看一个） ---- */
// money put in (minus taken out) this calendar month; 「更新总额」 is not a deposit, so it is left out
function monthIn(g){ const mk=today().slice(0,7); return g.log.filter(l=>l.k!=="set"&&!l.mv&&String(l.d).slice(0,7)===mk).reduce((a,l)=>a+l.a,0); }
function todoHTML(g,s,steps){
  const PH=isPh(), NF=nearFull(g,s);
  if(g.status==="done"||(g.status==="active"&&g.saved>=g.target)){ const a=PH&&NF?af3HTML(g,true):""; return a?`<section class="card mt todo" id="todo"><div class="chead"><h2>存满了，接下来</h2></div>${a}</section>`:""; } // 第 22 轮
  if(g.status!=="active"||g.saved>=g.target||s.left<=0) return ""; // 金额够了 / 期限到了：大卡已经讲了，按钮也在大卡 // 第 17 轮：存钱、存好了、轮不到、没有钱可以存，大卡都讲了；这里只留大卡没讲的事（电脑、手机一样）
  const row=(cls,ic,t,d,btn)=>`<div class="td-row${cls?" "+cls:""}"><span class="td-ck" aria-hidden="true">${/td-ok/.test(cls)?svgI("tick"):""}</span><div class="td-main"><b>${t}</b>${d}</div>${btn||""}</div>`;
  let rows="";
  {
    // 这个月分到多少（月初定好，照先后顺序分），存钱只会让「还差」变少，不会把分法重排；取出的钱不算进这个月要补的
    const mi=mInfo(g), need=mi.share; // 金额在上面的大卡（电脑、手机都有），这里不再写一次
    // 设好的自动转账金额，跟这个月分到的差 RM50 以上就提醒去银行改
    if(g.steps.auto&&typeof g.autoAmt==="number"&&Math.abs(need-g.autoAmt)>=50) rows+=row("td-warn td-x","alert",`自动转账要改了：${rm(g.autoAmt)} → ${rm(need)}`,`<span class="d">${need>0?`你设的自动转账是 ${rm(g.autoAmt)}，现在每月分到 ${rm(need)}。到银行 app 改好，再按「改好了」。`:`这个月照先后顺序分不到钱，可以先停掉自动转账。`}</span>`,`<button class="btn ghost sm" type="button" id="tdAuto">改好了</button>`);
    // 会晚：「想准时？」+ 改期限 / 排前面（会晚多久写在状态牌，为什么写在大卡的「为什么是这个数？」）
    const LF=lateFixOf(g,s); if(LF) rows+=row("td-warn td-x","clock","想准时？",`<div class="fbtns">${LF.b}</div>`);
    // 开始前 3 件事：建目标的时候一次做好，做完（或按「先不用」）就收起来
    if(PH) rows+=NF?af3HTML(g,true):s3HTML(g,s,true); // 第 22 轮：90% 起换成「存满以后 3 件事」
  }
  if(!rows) return ""; // 没有大卡以外的事：不另外开一张卡
  return `<section class="card mt todo" id="todo"><div class="chead"><h2>这个月要做的事</h2><p class="sub">${new Date().getFullYear()}年${new Date().getMonth()+1}月</p></div>${rows}</section>`;
}
// 第 17 轮：会晚的目标「想准时？」可以按什么：改期限（fixDueC，跟方案同一个月份）/ 排前面 / 自己定金额的改每月金额。不会晚、没有钱可以分就 null
function lateFixOf(g,s){ s=s||stat(g); if(g.status!=="active"||g.saved>=g.target||isExp(g,s)) return null; const V=stv(g,s); if(!isLateV(V)) return null;
  const F=flowView(); if(!V.own&&(!F.hasI||mAlloc().sur<1)) return null;
  const x=F.items.find(y=>y.id===g.id), fix=V.d===Infinity||!x?null:fixDueC(g,flowWhen(x)), rk=visOrder().indexOf(g.id)+1;
  const b=(fix?`<button class="btn pri sm" type="button" id="tdDue" data-ym="${fix}">改期限到 ${ymLabel(fix)}</button>`:"")+(V.own?`<button class="btn ghost sm" type="button" id="tdEdit">改每月金额</button>`:rk>1?`<button class="btn ghost sm" type="button" id="tdOrd">排前面</button>`:"");
  return {b:b||`<button class="btn ghost sm" type="button" id="tdTune">一次调到全部准时</button>`}; }
// 第 25 轮 S：「怎么修」→ 「这个月要做的事」那一行（手机先换到「这个月」分页），焦点放在主按钮
function gotoFix(){ const f=()=>{ const t=$("#todo"), b=$("#tdDue")||$("#tdOrd")||$("#tdEdit")||$("#tdTune"); if(!t) return; t.scrollIntoView({block:"center",behavior:REDUCE.matches?"auto":"smooth"}); if(b) b.focus({preventScroll:true}); };
  const tab=$('[data-pzg="now"]'); if(isPh()&&tab&&tab.getAttribute("aria-selected")!=="true"){ tab.click(); setTimeout(f,80); } else f(); }
// 现在每月应该自动转多少：这个月分到的（没填收入就是每月要存的）
const autoNow=g=>{ const s=stat(g); if(g.status!=="active"||g.saved>=g.target||isExp(g,s)) return 0; const mi=mInfo(g); return mi.hasI?mi.share:Math.round(planM(g,s)); };
function bindTodo(g,s){
  const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#tdDep",()=>openQuick(g));
  on("#tdOrd",()=>go("goals")); on("#tdTune",openTune);
  on("#tdDue",()=>{ const ym=$("#tdDue").dataset.ym, snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.deadline=ym; if(behindS(stat(g))) restartG(g); save(); render(); offerUndo(`期限改到 ${ymLabel(ym)}`,snap,view); });
  on("#tdDone",()=>completeGoal(g));
  on("#tdEdit",()=>openEdit(g));
  $("#main").querySelectorAll("[data-s3]").forEach(b=>b.onclick=()=>{ const L=start3(g,s), k=b.dataset.s3, st=L.find(x=>x.k===k); if(!st) return;
    const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.steps[k]=true; if(k==="auto") g.autoAmt=autoNow(g); const all=L.every(x=>g.steps[x.k]); if(all) g.steps.s3=true;
    save(); render(); offerUndo(all?"开始前 3 件事都做好了":`做好了：${st.h}`,snap,view); });
  { const d=$("#s3"); if(d) d.addEventListener("toggle",()=>{ SEC.s3=d.open; }); }
  $("#main").querySelectorAll("[data-af]").forEach(b=>b.onclick=()=>{ const L=after3(g), k=b.dataset.af, st=L.find(x=>x.k===k); if(!st) return;
    const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.steps[k]=true; const all=L.every(x=>g.steps[x.k]); if(all) g.steps.af3=true;
    save(); render(); offerUndo(all?"存满以后 3 件事都做好了":`做好了：${st.h}`,snap,view); });
  { const d=$("#af3"); if(d) d.addEventListener("toggle",()=>{ SEC.af3=d.open; }); }
  on("#afOff",()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.steps.af3=true; save(); render(); offerUndo("「存满以后 3 件事」收起来了",snap,view); });
  on("#s3Off",()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.steps.s3=true; save(); render(); offerUndo("「开始前 3 件事」收起来了",snap,view); });
  on("#tdAuto",()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, v=autoNow(g); g.autoAmt=v; save(); render(); offerUndo(`自动转账记成 ${rm(v)}`,snap,view); });
}
// 第 22 轮：存满以后 3 件事。存到 90% 就出现（期限过了还没存够的不算），存够了、完成了也看得到
const AF_CC={h:"用信用卡付，账单来了一次还清",s:"不要分期，也不要只还 minimum。",d:"Brader：信用卡一定要还清 statement balance。你做不到 full payment，就不应该用信用卡。"};
const AF_MMF=f=>({h:f?"首期提早从 MMF 拿出来":"要付钱前 2 天，把钱从 MMF 拿出来",s:"MMF 要等 1–2 天才到户口，不要等到付钱那天才拿。",d:"Brader：一年内要用的钱以保本为主，放 FD、money market fund。钱放在投资平台，提款要等一两天，刚好挡住冲动消费。"});
const AF_3X={h:"再做一次买三次测试",s:"买得起三次才买；有压力就先放回去。",d:"Brader 的冲动消费 SOP：五千块的手机，买三次是 15k，会有压力就放回去，先存钱。"};
const AF_TOT={h:"看总价，不看每月供多少",s:"0% 分期可以用，但要先过得了买三次测试。",d:"Brader：用 0% installment 做有规划的消费，剩下的钱可以继续放着赚利息；手上没有钱、看到每月只供两百就刷，是冲动消费。"};
const AFTER={
  travel:[{h:"先订机票和住宿",s:"这两样通常越迟越贵，钱够了就先订。",mine:1},AF_CC,AF_MMF()],
  gadget:[AF_3X,AF_TOT,AF_MMF()],
  other:[AF_3X,AF_TOT,AF_MMF()],
  car:[{h:"去车行看总价，不看月供",s:"理想是供五年；把年期拉长让月供变便宜，是车行常用的手段。",d:"Brader 的买车法则：车价不超过一年收入，车贷月供不超过净收入 15%。收入低、车价也低过年薪的，最多九年可以接受；车价超出法则的，拉长年期就是错。"},
    {h:"问清楚实际年利率（EIR）",s:"旧车贷的 flat rate 乘 1.8 左右，才是真正的利息。",d:"2026 年 6 月起新车贷改用余额递减法，要标出实际年利率（过渡期到 2027 年 3 月）。还在用 flat rate 的，3% 大约等于 5.5% 实际利率。"},AF_MMF(1)],
  house:[{h:"签约前再用 5/30/35 检查一次",s:"银行批多少，不等于你买得起。",d:"Brader：房价不超过年收入五倍；房贷不超过净收入 30%；所有贷款月供不超过 35%。银行只会算你供不供得起，不会理你还了房贷过后还有没有钱过好日子。"},
    {h:"首期、律师费以外，另外留房价 20%",s:"装修、维修、突发开销用，不要动救命的钱。",d:"Brader 的 5-30-35-20：除了首期和律师费，还要额外准备房价 20%（装修 10%–15%，二手房再加 5% 维修）。"},AF_MMF(1)],
  wedding:[{h:"两个人一起对一次总预算",s:"酒席、婚纱照、蜜月各多少，先说好上限。",mine:1},Object.assign({},AF_CC,{h:"订金用信用卡付，账单来了一次还清"}),AF_MMF()],
  education:[{h:"跟学校确认第一年要付多少、几时付",s:"学费、注册费、住宿分开问清楚。",mine:1},{h:"开学后也继续存 SSPN",s:"一年存满 RM8,000 可以扣税。",d:"Brader：SSPN 一年可以扣税八千块。Tax bracket 25% 的话，八千块放 SSPN 就扣税两千块。"},AF_MMF()],
  renovation:[{h:"找两三家拿报价再决定",s:"同样的工程，价钱可以差很多。",mine:1},{h:"另外留一成，应付超支",s:"装修常常超出预算，不要动救命的钱。",mine:1},AF_MMF()],
  emergency:[{h:"存够了就停，每月这笔钱转去下一个目标",s:"救命的钱不是越多越好，多出来的拿去投资。",d:"Brader：EF 不是讲越多越好。存够了还一直放，就会迟迟都不能投资，错过复利。"},
    {h:"用掉了就补回来",s:"用掉以后，在这个目标按「救命的钱用掉了」，Brader 会帮你排好怎么慢慢补。"},
    {h:"工作或开销变了，重算要几个月",s:"打工 3 个月、薪水高 6 个月、做生意 1 年。",d:"Brader：按开销算，不是按薪水算。三十多岁责任变多，建议从三个月拉高到六到十二个月。"}],
  retire:[{h:"用 4% 法则算每年可以拿多少",s:"退休金 × 4% = 第一年可以花的钱。",d:"Brader：每月花 5 千退休，要准备约 1.5 million（6% 回报、4% 通胀，撑三十三年）。"},
    {h:"退休金放稳定、低波动的地方",s:"约 6% 的稳定收息，不要放风险太高的。",d:"Brader：一般不会把退休金放在风险过高的地方，而是稳定收息、低波动、注重保本，约 6%。"},
    {h:"只花利息也会花完，记得算通胀",s:"每年要花的钱会跟着物价涨。",d:"Brader：一百万放 6%、每年花 60k 利息，没算通胀的话，不到二十年就花光。"}]};
const after3=g=>(AFTER[g.type]||AFTER.other).map((x,i)=>Object.assign({k:"af"+i},x));
// 快存满：90%（期限过了还没存够的不算）；存够了、完成了也算。暂停的不算
const nearFull=(g,s)=>{ if(g.status==="done") return true; if(g.status!=="active"||!(g.target>0)) return false; if(g.saved>=g.target) return true; return g.saved>=g.target*.9-1e-9&&!isExp(g,s||stat(g)); };
const af3Open=g=>!g.steps.af3&&after3(g).some(x=>!g.steps[x.k]);
function af3HTML(g,PH){ if(!af3Open(g)) return ""; const L=after3(g), n=L.filter(x=>g.steps[x.k]).length, op=SEC.af3!==false;
  const body=L.map((x,i)=>{ const ok=!!g.steps[x.k]; return `<div class="s3row${ok?" ok":""}"><span class="s3c" aria-hidden="true">${ok?svgI("tick"):i+1}</span><div class="td-main"><b>${esc(x.h)}</b>${ok?`<span class="d">做好了</span>`:`<span class="d">${esc(x.s)}</span>${x.d?`<details class="why"><summary>为什么？</summary><span class="d">${esc(x.d)}</span></details>`:""}`}</div>${ok?"":`<button class="btn ghost sm" type="button" data-af="${x.k}">做好了</button>`}</div>`; }).join("")
    +`<p class="s3off"><button class="linkbtn" type="button" id="afOff">先不用，收起来</button></p>`;
  return PH?`<details class="s3box" id="af3"${op?" open":""}><summary><span class="td-ck" aria-hidden="true"></span>存满以后 3 件事<span class="s3n"> · ${n}/${L.length}</span><span class="s3chev" aria-hidden="true">${svgI("next")}</span></summary><div class="s3body">${body}</div></details>`
    :`<details class="sec s3box" id="af3" data-sec="af3"${op?" open":""}><summary>存满以后 3 件事<span class="hint">· ${n}/${L.length} 做好了</span></summary><div class="body">${body}</div></details>`; }
// 开始前 3 件事：开户口、发薪日自动转账、这一类目标最要紧的一件（救命的钱：一个月放户口、其余放 MMF、自动转账）。
// 用以前步骤的 key（g.steps），旧资料打过勾的照样算做好；全部做好或按「先不用」，g.steps.s3 = true
function start3(g,s){ const all=stepsFor(g,s), by=k=>all.find(x=>x.k===k);
  const T={car:"c1",house:"h1",education:"e1",wedding:"w1",retire:"rp0",gadget:"g2"}[g.type]||"x1";
  return (g.type==="emergency"?[by("m1"),by("m2"),by("auto")]:[by("acct"),by("auto"),by(T)]).filter(Boolean); }
const s3Open=(g,L)=>g.status==="active"&&!g.steps.s3&&L.some(x=>!g.steps[x.k]);
// 收成一行「开始前 3 件事 · 0/3 ›」，点开才看；每件只有标题 + 一行说明，长的说明放「为什么？」（手机不会被切掉）
const S3SH={acct:"这笔钱只做这一件事，不跟别的钱混在一起。",auto:"发薪水那天先存，剩下的才拿去花。",m1:"车坏了、生病了，马上提得到。",m2:"MMF 像定存，1-2 天拿得到，不会乱花。",c1:"车价、车贷月供，跟你的收入比一比。",h1:"房价、房贷月供，跟你的收入比一比。",e1:"查到实际的数字，再改目标金额。",w1:"两个人的收入、开销、想存多少，列在一起。",rp0:"一年开销 ÷ 4%，大约就是退休要的钱。",g2:"买得起三次，才不会有压力。",x1:"用每个月剩下的钱，不动救命的钱。"};
function s3HTML(g,s,PH){ const L=start3(g,s); if(!s3Open(g,L)||g.saved>=g.target||s.left<=0) return "";
  const n=L.filter(x=>g.steps[x.k]).length, sh=x=>S3SH[x.k]||String(x.d||"").split(/[。；]/)[0]+"。";
  const body=L.map((x,i)=>{ const ok=!!g.steps[x.k], d=sh(x); return `<div class="s3row${ok?" ok":""}"><span class="s3c" aria-hidden="true">${ok?svgI("tick"):i+1}</span><div class="td-main"><b>${esc(x.h)}</b>${ok?`<span class="d">做好了</span>`:`<span class="d">${esc(d)}</span>${x.d&&x.d!==d?`<details class="why"><summary>为什么？</summary><span class="d">${esc(x.d)}</span></details>`:""}`}</div>${ok?"":`<button class="btn ghost sm" type="button" data-s3="${esc(x.k)}">做好了</button>`}</div>`; }).join("")
    +`<p class="s3off"><button class="linkbtn" type="button" id="s3Off">先不用，收起来</button></p>`;
  return PH?`<details class="s3box" id="s3"${SEC.s3?" open":""}><summary><span class="td-ck" aria-hidden="true"></span>开始前 3 件事<span class="s3n"> · ${n}/${L.length}</span><span class="s3chev" aria-hidden="true">${svgI("next")}</span></summary><div class="s3body">${body}</div></details>`
    :`<details class="sec s3box" id="s3" data-sec="s3"${SEC.s3?" open":""}><summary>开始前 3 件事<span class="hint">· ${n}/${L.length} 做好了</span></summary><div class="body">${body}</div></details>`; }
// 里程碑：已到的点里面有白色 ✓
const MSCK='<svg class="ms-ck" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
// 第 20 轮：记录可以只看「存钱 / 取出 / 改总额」，上面一行合计（只算记录，不算一开始已经有的钱）
const LOGF={id:null,k:"all"};
function logFHTML(g){ const n={in:0,out:0,set:0}; let ins=0, outs=0; g.log.forEach(l=>{ n[l.k==="set"?"set":l.a>=0?"in":"out"]++; if(!l.base&&l.k!=="set"){ if(l.a>=0) ins+=l.a; else outs-=l.a; } });
  if(LOGF.id!==g.id){ LOGF.id=g.id; LOGF.k="all"; }
  const kinds=["in","out","set"].filter(k=>n[k]>0); if(!kinds.includes(LOGF.k)) LOGF.k="all";
  const sum=g.log.length>=2&&n.in+n.out>0?`<p class="logsum">记录里一共存进 <b>${rm(ins)}</b>${outs>0?` · 取出 <b>${rm(outs)}</b>`:""}</p>`:"";
  if(kinds.length<2){ LOGF.k="all"; return sum; }
  const T={all:"全部",in:"存钱",out:"取出",set:"改总额"};
  return sum+`<div class="logf" role="group" aria-label="只看哪一种记录">${["all",...kinds].map(k=>`<button type="button" data-lf="${k}" aria-pressed="${LOGF.k===k}">${T[k]} ${k==="all"?g.log.length:n[k]}</button>`).join("")}</div>`; }
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("[data-lf]"); if(!b) return; LOGF.k=b.dataset.lf; const u=$("#logUl"); if(u) u.dataset.f=LOGF.k; document.querySelectorAll("[data-lf]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.lf===LOGF.k))); });
// 第 25 轮：钱放哪里。跟下面「Brader 方案」同一个答案（optOf：自己选的，没选就照离期限几个月推荐），
// 说法照 OPTS、问 Brader 的 ef / fear / fdsafe：一年内保本（MMF、FD）；一到三年债券；三到五年一半一半；五年以上 ETF；救命的钱一个月放储蓄户口、其余 MMF
// g.acct = 用户自己写的「我放在哪里」（可有可无，最多 30 字）；首页转账清单写「→ g.acct」，没写就写建议的种类（k）
const WHERE={
  ef:{k:"MMF",h:"一个月的开销放储蓄户口，其余放 MMF",y:"车坏了、生病了要马上拿得到，不能有波动。千万不要放 EPF、储蓄保险或股票。"},
  mmf:{k:"MMF",h:"放 MMF 或 FD，保本",y:"一年内要用的钱，保本最要紧。MMF 一两天就拿得到，不会绑你几个月；放股票的话，跌了没时间等它回来。"},
  fd:{k:"FD",h:"放 FD，保本",y:"FD 不会亏，大约 3%，但要等到期才拿得到。只适合一年内要用的钱。"},
  cons:{k:"债券",h:"放政府债券或大企业债券，最后 6 个月转去 MMF",y:"一到三年内要用，不能放股票：跌了又没时间等反弹，被逼在亏损的时候卖掉。债券是用来守钱的。"},
  bal:{k:"ETF + 债券",h:"一半股票 ETF、一半债券，最后一年慢慢转去 MMF",y:"三到五年才用，有一点时间等市场回来，可以承受一点波动。回报会上下，不是保证。"},
  grow:{k:"ETF",h:"股票 ETF 大盘为主，离期限两三年开始慢慢转去债券、MMF",y:"五年以上才用，风险可以被时间冲淡；放 FD 跑不赢 4% 通胀。回报会上下，不是保证。"},
  retire:{k:"ETF",h:"EPF 照常供，另外存的放股票 ETF 大盘",y:"EPF 是退休的基础，但光靠 EPF 不够。离退休还远，风险可以被时间冲淡。回报会上下，不是保证。"},
  exp:{k:"MMF",h:"钱要随时拿得到：放 MMF 或储蓄户口",y:"期限已经过了，随时可能要用，不要放会上下的投资。设了新日期，这里会照新的期限再建议。"}};
const acctOf=g=>typeof g.acct==="string"?g.acct.replace(/\s+/g," ").trim().slice(0,30):"";
const bandOf=k=>({mmf:"一年内要用",cons:"一到三年要用",bal:"三到五年要用",grow:"五年以上才用"})[k]||""; // 跟 recommend() 同一个分法
function whereOf(g){ const s=stat(g), term=termOf(g), rec=recommend(term,g.type), key=s.key, exp=isExp(g,s), su=suit(key,term,g.type), acct=acctOf(g);
  const wk=k=>g.type==="emergency"&&k==="mmf"?"ef":g.type==="retire"&&k==="grow"?"retire":k, w=exp?WHERE.exp:WHERE[wk(key)];
  return {key,rec,term,exp,su,w,alt:!exp&&key!==rec?WHERE[wk(rec)]:null,band:exp?"期限已经过了":g.type==="emergency"?"随时要用":bandOf(rec),acct,to:acct||w.k}; }
function whereHTML(g){ if(g.status==="done") return ""; const W=whereOf(g);
  return `<section class="card mt gwhere" id="gWhere" aria-labelledby="gwH"><div class="chead"><div><h2 id="gwH">钱放哪里</h2><p class="sub">${W.band}${W.exp||g.type==="emergency"?"":` · 离期限还有 ${durTxt(W.term)}`}</p></div><button class="btn ghost sm" type="button" id="gwEdit">${W.acct?"改":"写下来"}</button></div>
    <p class="gw-h"><b>${esc(W.w.h)}</b></p><p class="gw-y">${esc(W.w.y)}</p>
    ${W.alt?`<p class="gw-alt${W.su==="no"?" wn":""}">你在「Brader 方案」选了${esc(OPTS[W.key].name)}。照期限，Brader 建议：${esc(W.alt.h)}。</p>`:""}
    <p class="gw-me" id="gwMe">${W.acct?`我放在：<b>${esc(W.acct)}</b>`:"还没写你放在哪里。写下来，首页的转账清单会提醒你转去哪里。"}</p></section>`; }
function openAcct(g){ const old=acctOf(g);
  modal({title:"这笔钱放在哪里？",sub:esc(g.name),form:"acForm",
    body:`<div class="field" id="fAc"><label for="acIn">户口或地方的名字</label><div class="inp"><input id="acIn" type="text" maxlength="30" enterkeyhint="done" autocomplete="off" placeholder="例如：另一个储蓄户口、MMF" value="${esc(old)}"></div><div class="ferr"></div></div>
      <p class="sub" style="margin:0">只是帮你记住，不会连去银行。首页的转账清单会写「→ 这个名字」。${old?` <button class="linkbtn" type="button" id="acClr">清掉</button>`:""}</p>`,
    foot:`<button class="btn ghost" type="button" id="acNo">取消</button><button class="btn pri" type="submit" id="acOk">保存</button>`,focus:"#acIn",
    onMount:()=>{ $("#acNo").onclick=closeSheet;
      const put=v=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; if(v) g.acct=v; else delete g.acct; save(); closeSheet(); render(); offerUndo(v?`记下了：「${g.name}」放在 ${v}`:`清掉了「${g.name}」放在哪里`,snap,view); };
      const c=$("#acClr"); if(c) c.onclick=()=>put("");
      $("#acForm").onsubmit=e=>{ e.preventDefault(); const v=$("#acIn").value.replace(/\s+/g," ").trim().slice(0,30); if(v===old){ closeSheet(); return; } put(v); }; }}); }
function renderGoal(){
  const g=GOALS.find(x=>x.id===VIEW.id), s=stat(g), total=s.total;
  const V=stv(g,s), FH=flowNow().hasI, MI=g.status==="active"&&g.saved<g.target&&!isExp(g,s)?mInfo(g):null, MU=!!MI&&MI.hasI&&(MI.under||MI.park>0); // MU：这个月分到的跟「要准时」不一样
  const term=termOf(g), rec=recommend(term,g.type);
  // 步骤：「开始前 3 件事」在「这个月要做的事」里；跟这个目标有关的其他提醒放在「方案」里（不再是一张长清单）
  const steps=stepsFor(g,s), S3=start3(g,s), S3K=new Set(s3Open(g,S3)?S3.map(x=>x.k):[]);
  const tips=steps.filter(x=>!["ef","acct","auto","rev","m1","m2"].includes(x.k)&&!x.k.startsWith("o_")&&!S3K.has(x.k));
  const lastLog=g.log.length?g.log.slice().sort((a,b)=>b.d.localeCompare(a.d))[0]:null;
  // option table
  const sav0=Math.max(0,g.saved-Math.max(0,monthIn(g))); // 这个月存钱之前的余额：每月金额照它算，存了钱也不会跳
  const rows=OPT_ORDER.map(k=>{ const O=OPTS[k], r=mrate(O.r), m=Math.round(needG(g,sav0,r,s.left)), fin=s.budget?reachG(g,g.target,g.saved,s.budget,r):null, earn=Math.max(0,g.target-sav0-m*Math.max(1,Math.round(s.left)));
    return {k,O,m,fin,earn,su:suit(k,term,g.type)}; });
  const recRow=rows.find(r=>r.k===rec), curRow=rows.find(r=>r.k===s.key);
  // 每月金额：自己定的，或者「这个月要多少」（用月初的余额算，存了钱也不会跳），跟「这个月要做的事」同一个数字
  const base=isExp(g,s)?0:(s.budget||monthNeed(g,s).need);
  // 计划分页的主数字 = 本月计划（跟大卡「这个月还要存」、首页同一个数）；base 还是「要准时每月多少」，只在「为什么是这个数？」和竖线用
  const pv0=!s.budget&&MI&&MI.hasI&&MI.share>=1?MI.share:base, pvDiff=Math.abs(pv0-base)>=1;
  const isDone=g.status==="done", isPaused=g.status==="paused", reached=g.saved>=g.target;
  const p100=+(s.pct*100).toFixed(1), w=nextWp(g), timePct=Math.min(1,s.elapsed/Math.max(1,total)), left=Math.max(0,g.target-g.saved);
  // ETA
  let eta, etaSub, finish, finishSub, etaYM=null;
  // 照先后顺序：会晚或会早几个月（只显示）；FU = 这个月分到的比它要的少
  const FX=g.status==="active"&&!reached&&s.left>0?flowView().items.find(y=>y.id===g.id)||null:null, FD=lateOf(FX), FU=!!FX&&FX.want0-FX.a0>=1;
  if(isDone){ eta="任务完成"; etaSub=g.doneAt?`${dLabel(g.doneAt)} 抵达终点`:"已经抵达终点"; finish=g.doneAt?ymLabel(g.doneAt.slice(0,7)):"已完成"; finishSub="已经完成"; }
  else if(isPaused){ eta="暂停中"; etaSub="按「恢复」继续，存了的钱还在"; finish="暂停中"; finishSub=`期限 ${ymLabel(g.deadline)}`; }
  else if(reached){ eta="金额够了"; etaSub="按「标记完成」，收下这个奖杯"; finish="已达成"; finishSub="可以标记完成了"; }
  else if(s.left<=0){ eta="已经到期"; etaSub="按「编辑」设一个新日期，每月金额会重新算"; finish="已到期"; finishSub=`期限 ${ymLabel(g.deadline)}`; }
  else if(s.budget){ const fn=FX&&isFinite(FX.fin)?FX.fin:s.finishN; if(isFinite(fn)){ const fy=finYM(fn), gp=ymDiff(g.deadline,fy), diff=FU&&gp<0?0:-gp; etaYM=fy; eta=etaDur(fy); etaSub=`预计 ${ymLabel(fy)}`+(diff>=1?` · <span class="gd">比期限早 ${durTxt(diff)}</span>`:diff<=-1?` · <span class="wn">比期限晚 ${durTxt(-diff)}</span>`:"");
      finish=ymLabel(fy); finishSub=diff>=1?`<span class="gd">比期限早 ${durTxt(diff)}</span>`:diff<=-1?`<span class="wn">比期限晚 ${durTxt(-diff)}</span>`:`期限 ${ymLabel(g.deadline)}`; }
    else { eta="存不够"; etaSub=`每月 ${rm(s.budget)} 追不上，改成 ${rm(s.monthly)} 就能准时`; finish="存不够"; finishSub=`改成每月 ${rm(s.monthly)} 就能准时`; } }
  else { etaYM=g.deadline; eta=etaDur(g.deadline); etaSub=`${ymLabel(g.deadline)} 准时`; finish=ymLabel(g.deadline); finishSub="照计划准时完成"; }
  // 大卡只写一行：预计哪个月、比期限早或晚多少（为什么早晚，在「方案」里面说）
  // 这个月分得少（排队中）的目标不说「早」：免得「早几个月」跟「这个月轮不到」打架
  if(FX&&(FD>=1||(FD<=-1&&!FU))){ const w=flowWhen(FX);
    if(FD===Infinity||!w){ etaYM=null; if(s.budget){ eta="存不够"; finish="存不够"; } etaSub=V.own?`<span class="wn">每月 ${rm(s.budget)} 追不上</span>`:'<span class="wn">照先后顺序存不够</span>'; }
    else { etaYM=w; eta=etaDur(w); etaSub=`预计 ${ymLabel(w)} · `+(FD>=1?`<span class="wn">比期限晚 ${durTxt(FD)}</span>`:`<span class="gd">比期限早 ${durTxt(-FD)}</span>`); finish=ymLabel(w); }
    finishSub=etaSub; }
  // 一个多月没记一笔（该记一笔了）：预计完成写清楚要每月多少才准时，跟状态说同一件事
  if(V.behind&&!isDone&&!isPaused&&!reached&&s.left>0&&!(FD>=1)){ etaSub=`${ymLabel(g.deadline)} · <span class="wn">要每月 ${rm(base)} 才准时</span>`; finishSub=etaSub; }
  GETA={id:g.id,ym:etaYM};
  const LFX=!isDone&&!isPaused&&!reached&&s.left>0&&!!lateFixOf(g,s); // 有「想准时？」那一行：会晚多久在状态牌、为什么在「为什么是这个数？」，下面那句不再说一次
  let line;
  if(isDone) line="任务完成。这一个，是你自己存出来的。";
  else if(isPaused) line="暂停不是放弃。准备好了再按「恢复」，从这里继续。";
  else if(reached) line="金额已经够了！目标达成。";
  else if(s.left<=0) line="期限到了但还没存够。延后几个月，每月要存的钱就会少很多。";
  else if(V.c==="queue") line="这个月轮不到它：先存排前面的目标，它们存完，钱会转过来，这个也会准时完成。";
  else if(LFX) line="";
  else if(V.own) line=`照你自己定的每月 ${rm(s.budget)}，赶不上 ${ymLabel(g.deadline)}。每月 <b class="hlt">${rm(Math.ceil(s.monthly))}</b> 才会准时，不然就改期限。`;
  else if(V.behind&&!(s.st.c!=="good"&&!FH)) line=`该记一笔了：上次记一笔是 ${dLabel(lastRecD(g))}。存了钱就记一笔；从现在起每月存 <b class="hlt">${rm(base)}</b>，就能准时。`;
  else if(FH&&V.c!=="good") line=V.c==="bad"?`照你排的先后，这个目标存不够。往下看「方案」，可以延后期限${(flowView().items[0]||{}).id===g.id?"，或者每月多留一点钱给它":"，或者把它拖到前面"}。`
    :`照你排的先后，${MI&&MI.under?MI.share<1?"这个月轮不到它，":`它这个月只分到 <b class="hlt">${rm(MI.share)}</b>，要准时每月要 ${rm(MI.want)}，`:""}所以${V.d>=1?`会晚 ${durTxt(V.d)}`:"会晚一点"}。往下看「方案」，可以改期限或排先后。`;
  else if(g.saved<=0) line=`第一步最难。存进第一笔，任务就启动了：每天 <b class="hlt">${dayRM(base)}</b>${treat(base)?`，${treat(base)}`:""}。`;
  else if(V.c==="good") line=!FH&&s.st.t.startsWith("超前")?"你跑在计划前面。照这个速度，会提早抵达。":""; // 准时：上面「预计完成时间」已经写了，不再加口号
  else if(V.c==="warn") line=`只差一点。补 <b class="hlt">${rm(s.expected-g.saved)}</b>，就回到计划。`;
  else line=`偏离了一点，但还有 ${durTxt(s.left)} 可以修正：从现在起每月 <b class="hlt">${rm(base)}</b>，就能准时抵达。`;
  // following the plan, the monthly amount is worked out to land on the deadline (part-months included), while counting whole
  // deposits from today goes one month past it — so, like 预计完成日期, the last stop is the deadline and no stop is later than it
  const onPlan=!s.budget&&s.left>0, SER=FX&&FX.ser&&FX.ser.length>1?FX.ser:null;
  // 里程碑、拆成几样的「预计」跟大卡同一套（照先后顺序，这个月轮不到也算进去）；最后一站就是大卡的预计月份
  const wpYM=amt=>{ if(SER){ if(amt>=g.target-.5) return etaYM; const t=SER.findIndex(v=>v>=amt-.5); if(t<0) return null; const v=finYM(Math.max(1,t)); return etaYM&&v>etaYM?etaYM:v; }
    const n=reachG(g,amt,g.saved,base,s.r); if(!(isFinite(n)&&base>0)) return null; let v=finYM(n); if(onPlan&&(amt>=g.target-.5||v>g.deadline)) v=g.deadline; return v; };
  // 「如果每月放 v」：自己定金额的，照先后顺序重新算一次（跟大卡同一套）；照计划的，从这个月起每月 v
  const whenAt=v=>{ if(s.budget&&FX){ const y=withGoal(g,{budget:v},()=>flowSim().items.find(z=>z.id===g.id)); return {ym:y&&isFinite(y.fin)?finYM(y.fin):null,ser:y?y.ser:null}; }
    const n=reachG(g,g.target,g.saved,v,s.r); return {ym:isFinite(n)?finYM(n):null,ser:null}; };
  // 方案的每一种放法（自己定金额的）：现在这个 = 大卡；其他的也照先后顺序算
  if(s.budget&&!isExp(g,s)) rows.forEach(x=>{ x.ym=!FX?(isFinite(x.fin)?finYM(x.fin):null):x.k===s.key?etaYM:withGoal(g,{option:x.k},()=>{ const y=flowSim().items.find(z=>z.id===g.id); return y&&isFinite(y.fin)?finYM(y.fin):null; }); });
  const WPI=wpInfo(g), wps=WPI.list.map(x=>{ const amt=g.target*x.f, done=isDone||g.saved>=amt-.5; let when;
    if(done) when="已到达"; else if(isPaused) when="暂停中"; else { const v=wpYM(amt); when=v?ymLabel(v):"—"; }
    return Object.assign({},x,{amt,done,when,next:!isDone&&w&&w.f===x.f}); });
  const tipCls=i=>"t"+(i===0?0:i===wps.length-1?3:i);
  const showEasy=!isDone&&!reached&&s.left>0;
  // 「如果…会怎样」 slider: drag the monthly amount, the finish date / ring / milestones preview straight away
  let WI=null;
  if(showEasy&&!isPaused&&base>0){ const raw=Math.max(base*2,s.monthly*2,base+500,300), step=raw<=1000?10:raw<=5000?50:raw<=20000?100:500, max=Math.ceil(raw/step)*step, min=step;
    const onTime=s.budget?s.monthly:base; // 竖线 = 要准时每月要多少
    WI={min,max,step,v0:Math.min(max,Math.max(min,Math.round(pv0/step)*step)),p:Math.min(1,Math.max(0,(onTime-min)/(max-min))),onTime};
    // 「怎样更快完成」合进来：每月多放 RM200 / RM500 是滑杆上的两个快捷位置（用滑杆真的停得到的金额算）
    // 「早几个月」跟拖滑杆时说的同一个算法（从现在的完成日期比）
    WI.at=whenAt; WI.ref=etaYM;
    WI.lev=[200,500].map(add=>{ const v=Math.min(max,Math.ceil((pv0+add-min)/step)*step+min), a1=whenAt(v), dm=etaYM&&a1.ym?ymDiff(a1.ym,etaYM):0; return v>pv0&&v>base&&dm>=1?{v,t:`每月 ${rm(v)} · 早 ${durTxt(dm)}`}:null; }).filter((x,i,a)=>x&&(!i||!a[0]||a[0].v!==x.v)); }
  // same wording rule as the 预计完成时间 card above: following the plan lands on the deadline; your own amount counts whole months
  const wiNow=()=>`${s.budget?`现在每月 <b>${rm(base)}</b>，${etaYM?`${FH?"照先后顺序，":""}预计 <b>${ymLabel(etaYM)}</b> 存够`:"照这个金额存不够"}`:pvDiff?`本月计划 <b>${rm(pv0)}</b>，${!etaYM?"照先后顺序存不够":FD>=1?`照先后顺序会晚 ${durTxt(FD)}：预计 <b>${ymLabel(etaYM)}</b> 存够`:`照先后顺序会在 <b>${ymLabel(etaYM)}</b> ${etaYM<g.deadline?"提早":"准时"}存够`}`:`要在 <b>${ymLabel(g.deadline)}</b> 准时存够，每月要 <b>${rm(base)}</b>`}。左右拖，看看多放或少放一点会怎样。${s.budget?` <button class="linkbtn" type="button" id="wiPlan">回到要准时的金额（每月 ${rm(s.monthly)}）</button>`:""}`;
  // 第 10 轮：大卡的主角 = 这个月要存多少 + 珊瑚按钮；还差 / 预计完成（带状态牌）/ 还要多久 降成一排小数字（数字全部用上面现成的 MI、V、etaYM）
  const ACT=!isDone&&!isPaused&&!reached&&s.left>0&&!!MI, HQ=ACT&&MI.hasI&&MI.share<1&&MI.under; // HQ：这个月一点都分不到（轮不到 / 没有钱可以存）
  let WH=""; // 手机「计划」分页：什么时候完成（大卡下面那排数字搬过来）
  const GH=(()=>{ const PH=isPh(), pig=svgI("piggy"), rk=visOrder().indexOf(g.id)+1;
    const num=v=>`<span class="gh-n" id="gmV">${rmBig(v,"gm-"+g.id)}</span>`, tx=(t,c)=>`<span class="gh-tx${c?" "+c:""}" id="gmV">${t}</span>`;
    const dep=(t,pri)=>PH?"":`<button class="btn ${pri?"pri":"ghost"} lg gh-btn" type="button" id="ghDep" data-qadd="${esc(g.id)}">${pig}${t}</button>`;
    const fact=(l,v,sub,cls,vid,sid)=>`<div class="fact${cls?" "+cls:""}"><div class="l">${l}</div><div class="v"${vid?` id="${vid}"`:""}>${v}</div>${sub!=null?`<div class="s${sid==="etaS"?" vh":""}"${sid?` id="${sid}"`:""}>${sub}</div>`:""}</div>`;
    const leftF=fact("还差",tk("gl-"+g.id,left),PH?`已存 ${rm(g.saved)} / ${rm(g.target)}`:null), dlF=fact("截止",ymLabel(g.deadline),null);
    // 为什么是这个数？（跟「这个月要做的事」以前的说法一样）
    const why=!ACT||(!HQ&&MI.share<1)?"":HQ?(mAlloc().sur<1?`${MI.want>0?`这个目标要准时，每月要 ${rm(MI.want)}。`:""}先看看哪里可以省一点。`:`照你排的先后，这个月的钱先给排前面的目标${MI.want>0?`；这个目标要准时，每月要 ${rm(MI.want)}`:""}。`):MI.under||MI.park>0?`照你排的先后，这个月分给它 ${rm(MI.share)}。${MI.park>0?`其中 ${rm(MI.park)} 本来是多还卡债的钱，Brader 说先放进救命的钱，存满了再拿去还债。`:""}${MI.under?`要准时，每月要 ${rm(MI.want)}；排前面的存完，钱会转过来补上。`:""}`
      :s.budget?`这是你自己定的每月金额。${V.own?`要在 ${ymLabel(g.deadline)} 准时，每月要 ${rm(Math.ceil(s.monthly))}。`:""}`
      :`要在 ${ymLabel(g.deadline)} 准时存够，照「${s.O.name}」的回报算，平均每月要 ${rm(MI.want)}。`;
    let L, N, SB, BTN="", F, PSW=false;
    if(isDone){ const end=g.doneAt||today(), used=Math.max(0,monthsBetween(g.start,end)), early=monthsBetween(end,deadlineDate(g.deadline));
      const vsDl=early>=1?`<span class="gd">比期限早 ${durTxt(early)}</span>`:early<=-1?`比期限晚 ${durTxt(-early)}`:"准时完成";
      L="一共存了"; N=`<span class="gh-n" id="gmV">${rmBig(g.saved)}</span>`; SB=`用了 ${used>=1?durTxt(used):"不到一个月"}`+(PH?` · ${vsDl}`:""); // 手机：完成于几月写在上面那行
      F=PH?"":fact("完成于",ymLabel(end.slice(0,7)),early>=1?`<span class="gd">比期限早 ${durTxt(early)}</span>`:early<=-1?`比期限晚 ${durTxt(-early)}`:"准时完成")+fact("期限",ymLabel(g.deadline),null); }
    else if(isPaused){ L="这个目标"; N=tx("暂停中"); SB="不会算进每月要存的钱，也不会显示会晚。存了的钱和记录都还在。"; BTN=`<button class="btn pri lg gh-btn" type="button" id="aResume2">恢复目标</button>`; F=PH?"":leftF; }
    else if(reached){ L="这个目标"; N=tx("金额够了","gd"); SB="按「标记完成」，收进成就墙。"; BTN=`<button class="btn pri lg gh-btn" type="button" id="ghDone">标记完成</button>`; F=PH?"":fact("一共存了",rm(g.saved),null)+dlF; }
    else if(s.left<=0){ L="这个目标"; N=tx("期限到了","wn"); SB="设一个新日期，每月要存的钱会重新算。"; BTN=`<button class="btn pri lg gh-btn" type="button" id="ghEdit">设新日期</button>`; F=PH?"":leftF+fact("截止",ymLabel(g.deadline),"已经过了"); }
    else { // 进行中：主角是这个月
      if(HQ){ const none=mAlloc().sur<1; L="这个月"; N=tx(none?"没有钱可以存":"轮不到它",none||isLateV(V)?"wn":"");
        SB=none?"每月的开销比收入多（或刚好花完），没有剩钱分给目标。":`${rk>1?`排在第 ${rk}，`:""}${isLateV(V)?"前面的存完才分到钱。":"前面的存完，钱就会转过来。"}`; // 会晚多久：状态牌
        BTN=dep("还是存一点"); }
      else if(MI.share<1){ L="这个月要存"; N=num(0); SB="这个月不用再存，照计划会准时。"; BTN=dep("再存一笔"); }
      else if(MI.rest<=0){ L="这个月要存"; N=`${num(MI.share)}<span class="pill good gh-ok">存好了 ✓</span>`; SB=MI.got-MI.share>=1?`这个月一共存了 ${rm(MI.got)}，下个月发薪水再存。`:"下个月发薪水再存。"; BTN=dep("再存一笔"); }
      else { L=MI.got>0?"这个月还要存":"这个月要存"; N=num(MI.rest); SB=MI.got>0?`<span class="nw">本月计划 ${rm(MI.share)}</span> · <span class="nw">已存 ${rm(MI.got)}</span>`:`<span class="nw">${perTxt(MI.share)}</span>`; PSW=!(MI.got>0); BTN=dep(HIDE?"存钱":`存 ${rm(MI.rest)}`,1); }
      // 预计完成 = 大卡原本的预计月份（etaYM，跟状态牌、里程碑同一个答案）；拉杆预览时 finV / finS / etaV 会跟着变，状态牌先藏起来
      F=PH?"":leftF+fact("预计完成",`<span id="finV">${etaYM?ymLabel(etaYM):"存不够"}</span><span class="gh-st" id="ghSt">${stTag(V)}</span>`,"","gh-eta",null,"finS")+fact("还要",etaYM?eta:"—",etaSub,"gh-dur","etaV","etaS");
      // 手机：这排数字搬到「计划」分页（还差、状态牌在上面那行，这里不再写）
      if(PH) WH=`<section class="card mt gwhen" id="gWhen"><div class="chead"><div><h2>什么时候完成</h2></div></div><div class="facts gh-facts">${fact("预计完成",`<span id="finV">${etaYM?ymLabel(etaYM):"存不够"}</span>`,"","gh-eta",null,"finS")+fact("还要",etaYM?eta:"—",etaSub,"gh-dur","etaV","etaS")+fact("已存",tk("gs-"+g.id,g.saved),`目标 ${rm(g.target)}`)}</div>${line&&!HQ?`<p class="motto">${line}</p>`:""}</section>`; }
    const nf=(F.match(/class="fact/g)||[]).length;
    return `<div class="gh-body"><div class="gh-top"><div class="gh-lead"><div class="gh-l">${L}</div><div class="gh-num">${N}</div><div class="gh-s"><span id="gmS">${SB}</span>${PSW?perSw():""}${why?`<details class="why gh-why"><summary>${HQ?"为什么？":"为什么是这个数？"}</summary><span class="d">${why}</span></details>`:""}</div></div>${BTN?`<div class="gh-cta">${BTN}</div>`:""}</div>
      ${F?`<div class="facts gh-facts${nf===2?" f2":nf===1?" f1":""}">${F}</div>`:""}${line&&!PH&&!HQ&&!reached&&!isPaused&&!(s.left<=0&&!isDone)?`<p class="motto">${line}</p>`:""}</div>`; })();
  const back=isDone?"done":isPaused?"paused":"goals";
  $("#main").innerHTML=`
    <button class="back" type="button" id="backBtn">${svgI("back")}${PAGE_NAME[back]}</button>
    <div class="phead"><div>
        <h1><span class="h1ic" aria-hidden="true">${icon(g)}</span>${esc(g.name)}</h1>
        <div class="meta">${!TYPE_LABEL[g.type]||g.name.includes(TYPE_LABEL[g.type])?"":`<span>${TYPE_LABEL[g.type]}</span>`}<span>目标 <b class="num">${rm(g.target)}</b></span><span>截止 <b>${ymLabel(g.deadline)}</b></span>${ACT||isPaused||(!isDone&&(reached||s.left<=0))?"":stTag(V)}${lastLog?`<span>上次记一笔：${dLabel(lastLog.d)}</span>`:""}</div>
        ${g.text?`<div class="said">你写的：${esc(g.text)}</div>`:""}</div>
      <div class="acts goalacts">
        ${isDone?(g.type==="emergency"?`<button class="btn pri" type="button" id="aEFUsed">${g.saved<g.target?"把救命的钱补回来":"救命的钱用掉了"}</button>`:""):isPaused?`<button class="btn ghost" type="button" id="aUpd">取出 / 改总额</button>`:""}
        <button class="btn ghost" type="button" id="aEdit">编辑</button>
        <div class="more"><button class="btn ghost icon" type="button" id="aMore" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作">${svgI("more")}</button></div>
      </div></div>
    <section class="card hero ghero">${beamHTML()}${meteorsHTML(6)}
      <div class="ring${isLateV(V)?" late":""}">${rippleHTML}${isDone?sparklesHTML(5):""}${gauge(s.pct,"g-"+g.id)}<div class="ring-c"><b>${tk("gp-"+g.id,pctS(s),"pct")}</b><span>${rm(g.saved)} / ${rm(g.target)}</span></div></div>
      ${GH}
    </section>
    ${isDone?(()=>{ const nx=activeSorted().find(x=>x.saved<x.target); return `<div class="donecta"><button class="btn pri" type="button" id="dNext">${nx?`下一个：「${esc(nx.name)}」`:"建立下一个目标"}</button><button class="btn ghost" type="button" id="dWall">去成就墙看奖杯</button></div>`; })():""}
    ${todoHTML(g,s)}${WH}
    ${isPh()&&!isDone&&!isPaused&&!reached&&s.left>0?(()=>{ const i=wps.findIndex(x=>x.next); if(i<0) return ""; const x=wps[i], a0=i?wps[i-1].amt:0, f=Math.max(0,Math.min(1,(g.saved-a0)/Math.max(1,x.amt-a0)));
      return `<section class="card mt gnext" id="gNext" aria-labelledby="gnT">${sceneHTML(g,"sc-gn")}<span class="gic" data-t="${esc(g.type)}" aria-hidden="true">${x.i?icon(x.i,g.type):icon(g)}</span><div class="gn-m"><small>下一站 · 第 ${i+1} 站，共 ${wps.length} 站</small><b class="gn-t" id="gnT">${esc(x.s)}</b><span class="bar" aria-hidden="true"><i style="width:${(f*100).toFixed(1)}%"></i></span><span class="gn-s"><span class="nw">再存 <b>${rm(Math.max(0,x.amt-g.saved))}</b></span>${x.when&&x.when!=="—"?` · <span class="nw">预计 ${x.when}</span>`:""}</span></div><button class="linkbtn" type="button" id="gnAll">全部站 ›</button></section>`; })():""}
    <section class="card mt" id="msCard"><div class="chead"><div><h2>里程碑</h2><p class="sub">${esc(WPI.sub)}${WPI.parts?"":"，指着节点看详细"}</p></div>${!isDone&&canParts(g)?`<button class="btn ghost sm" type="button" id="ptGo">${hasParts(g)?"改每一样":"拆成几样"}</button>`:""}</div>
      ${sceneHTML(g,"sc-ms")}<div class="ms${WPI.parts?" msp":""}${msiCls(wps)}${wps.some(x=>x.next)?" lb":""}"><div class="ms-track"><i data-bar="wt-${esc(g.id)}" data-to="${p100}" style="width:${p100}%"></i><span class="comet" aria-hidden="true" data-left="ck-${esc(g.id)}" data-to="${p100}" style="left:${p100}%"></span>
        ${wps.map((x,i)=>`<button type="button" class="ms-node${x.done?" on":x.next?" nx":""}" style="left:${(x.f*100).toFixed(2)}%" aria-label="${esc(x.s)}：${rm(x.amt)}，${x.done?"已到达":x.when==="—"?"还没有预计日期":"预计 "+x.when}">${x.done?MSCK:x.i&&msiCls(wps)?icon(x.i,g.type):""}${x.next?`<span class="ms-lbl${x.f<.3?" t0":x.f>.7?" t3":""}" aria-hidden="true">${x.i?icon(x.i,g.type)+" ":""}下一站：${esc(x.s)}${x.when&&x.when!=="—"?` · <span data-wpw="${i}">${x.when}</span>`:""}</span>`:""}<span class="ms-tip ${tipCls(i)}"${x.done?"":` data-wpt="${i}"`}><b>${esc(x.s)} · ${rm(x.amt)}</b><br>${x.done?"已到达 ✓":`${x.when==="—"||x.when==="暂停中"?x.when:"预计 "+x.when} · 还差 ${rm(x.amt-g.saved)}`}</span></button>`).join("")}</div>
        ${WPI.parts?partsList(g,wps,isDone):`<div class="ms-list"${wps[0].real?` style="grid-template-columns:${msCols(wps)}"`:""}>${wps.map((x,i)=>`<div class="ms-item${x.done?" done":""}${x.done&&!(wps[i+1]&&wps[i+1].done)?" lastdone":""}${x.next?" atnext":""}"><b>${x.i?icon(x.i,g.type)+" ":""}${esc(x.s)}${x.done?" ✓":""}</b><span class="num">${rm(x.amt)}</span>${x.next?`<em class="c">再存 ${rm(x.amt-g.saved)}</em><em data-wpw="${i}">${x.when}</em>`:`<em${x.done?"":` data-wpw="${i}"`}>${x.when}</em>`}</div>`).join("")}</div>${hasParts(g)?partsList(g,[],isDone):""}`}</div>
    </section>

    ${isPh()?(nearFull(g,s)&&s3HTML(g,s,true)?`<section class="card mt s3plan">${s3HTML(g,s,true)}</section>`:""):(nearFull(g,s)?af3HTML(g,false):"")+s3HTML(g,s,false)}
    ${whereHTML(g)}${isDone?"":`<details class="sec" data-sec="plan"${SEC.plan?" open":""}><summary>Brader 方案：放法和每月金额<span class="hint">${s.O.name} · ${s.O.range}</span></summary><div class="body">
      ${flowTipHTML(g,s)}
      <p class="sub" style="margin:0 0 14px">离期限还有 ${durTxt(term)}，照这个推荐。选一个，上面的每月金额、里程碑和下面的步骤会跟着变。</p>
      <div class="budget"><label for="budget">我每个月可以放</label><div class="inp" style="width:170px"><span>RM</span><input id="budget" type="number" inputmode="decimal" min="0" step="any" placeholder="${HIDE?"****":isExp(g,s)?"":Math.round(pv0)}" value="${g.budget||""}"></div><span class="dim" style="font-size:var(--fs-sm)">不填就照本月计划算</span></div>
      ${WI?`<div class="whatif" id="whatif">
        <div class="wi-hd"><label for="wiRange">如果每个月放这么多……</label><b id="wiVal">${rm(pv0)}</b></div>
        <div class="wi-track"><input class="range" type="range" id="wiRange" min="${WI.min}" max="${WI.max}" step="${WI.step}" value="${WI.v0}" style="--fill:${((WI.v0-WI.min)/(WI.max-WI.min)*100).toFixed(2)}%" aria-describedby="wiOut"><span class="wi-mark" style="--p:${WI.p.toFixed(4)}" title="要准时每月 ${rm(WI.onTime)}"></span></div>
        <div class="rscale" aria-hidden="true"><span>${rm(WI.min)}</span><span>竖线 = 要准时</span><span>${rm(WI.max)}</span></div>
        <p class="wi-out" id="wiOut" aria-live="polite">${wiNow()}</p>
        ${pvDiff?`<details class="why" id="wiWhy"><summary>为什么是这个数？</summary><span class="d">要在 ${ymLabel(g.deadline)} 准时，平均每月要 ${rm(base)}。照你排的先后，这个月先分到 ${rm(pv0)}，排前面的存完，钱会转过来补上。</span></details>`:""}
        <div class="wi-acts" id="wiActs" hidden><button class="btn pri sm" type="button" id="wiApply">用这个金额</button><button class="btn ghost sm" type="button" id="wiReset">还原</button><span class="dim" style="font-size:var(--fs-cap)">按「用这个金额」才会保存</span></div>
        ${WI.lev.length?`<div class="wi-lev" id="wiLev"><span class="dim">怎样更快完成：</span>${WI.lev.map(x=>`<button class="chip" type="button" data-wlev="${x.v}">${x.t}</button>`).join("")}</div>`:""}
        <p class="wi-more">Cut 消费是有极限的，提高收入却没有上限：每次加薪或拿 bonus，至少一半拿去存。${activeSorted().length?` <button class="linkbtn" type="button" id="wiTm">用时光机看全部目标 ›</button>`:""}</p>
      </div>`:""}
      ${!FH&&!s.budget&&g.saved<g.target&&s.left>0&&base-s.plan>=Math.max(50,s.plan*.05)?`<p class="wn" style="margin:0 0 12px;font-size:var(--fs-sm)">比原本计划每月多 ${rm(base-s.plan)}，因为前面少存了一些。</p>`:""}
      <div class="opts" id="optList">${rows.map(x=>`<button class="opt${x.su==="no"?" dimmed":""}" type="button" data-opt="${x.k}" aria-pressed="${x.k===s.key}"${x.k!==rec&&x.k!==s.key&&!SEC.allOpts?" hidden":""}>
          <span class="radio" aria-hidden="true"></span>
          <span style="min-width:0"><span class="nm">${x.O.name}</span>${x.su==="rec"?'<span class="badge rec">Brader 推荐</span>':x.su==="no"?`<span class="badge no">${g.type==="emergency"?"不适合":"期限太短"}</span>`:x.su==="low"?'<span class="badge low">跑不赢通胀</span>':""}
            <span class="ds">回报 ${x.O.range} · ${x.O.risk} · ${x.O.liq}</span></span>
          <span class="rt">${isExp(g,s)?"每月<b>—</b>":`${s.budget?(x.ym?ymLabel(x.ym):"存不够"):x.k===s.key&&pvDiff?"本月计划":"要准时每月"}<b>${s.budget?(x.ym?etaDur(x.ym):"—"):rm(x.k===s.key&&pvDiff?pv0:x.m)}</b>`}</span></button>`).join("")}</div>
      ${(()=>{ const n=rows.filter(x=>x.k!==rec&&x.k!==s.key).length; return n&&!SEC.allOpts?`<p style="margin:10px 0 0"><button class="linkbtn" type="button" id="optMore">看其他 ${n} 种放法 ›</button></p>`:""; })()}
      <div class="explain"><h2 class="exh">为什么选 ${s.O.name}</h2>${s.O.brief?`<p class="obrief">${s.O.brief}。</p>`:""}<p>${s.O.why}</p>
        ${suit(s.key,term,g.type)==="no"?`<p class="bd">${g.type==="emergency"?"救命的钱要随时拿得到、不能有波动，千万不要放在没有流动性或高波动的地方，Brader 不建议。":`离期限只有 ${durTxt(term)}，这类投资短期会波动。短期要用的钱放进去，跌了又没时间等反弹，被逼在亏损的情况下卖掉，那个才是真正的损失。Brader 不建议。`}</p>`:""}
        ${suit(s.key,term,g.type)==="low"?`<p class="wn">还有 ${durTxt(term)} 才用的钱放这里，回报跑不赢 4% 通胀，每月要多存不少钱。</p>`:""}
        <dl><dt>预计回报</dt><dd>${s.O.range}（假设情景，不是保证）</dd><dt>风险</dt><dd>${s.O.risk}</dd><dt>多快拿得到</dt><dd>${s.O.liq}</dd>
        <dt>投资赚的</dt><dd>${g.saved<g.target?(curRow.earn<10?"时间短，回报很少，差不多全部要靠你自己存":`照这个方案，${rm(g.target)} 里面大约 <b>${rm(curRow.earn)}</b> 是回报，不用你自己存`):"—"}</dd></dl>
        <p class="q">${s.O.tip}</p>
        ${s.O.how&&s.O.how.length?`<h2 class="h3">怎么开始</h2><ol class="howl">${s.O.how.map((h,i)=>`<li>${esc(h)}${i===0&&s.O.what?`<span class="d">${esc(s.O.what)}</span>`:""}</li>`).join("")}</ol>`:""}</div>
      ${tips.length?`<h2 class="h3">Brader 还提醒</h2><ul class="tipl" id="tipList">${tips.map(x=>`<li><b>${esc(x.h)}</b>${x.d?`<span class="d">${esc(x.d)}</span>`:""}</li>`).join("")}</ul>`:""}
    </div></details>`}

    <details class="sec" data-sec="log"${SEC.log?" open":""}><summary>记录<span class="hint">进度图 · ${g.log.length} 笔记录${g.notes?" · 有备注":""}</span></summary><div class="body">
      <div class="anal">
      <div><div class="chart">${progressChart(g,s,FH)}</div></div>
      <div>${FH?"":`<div class="vs">
          <div class="vsr"><span>时间已过</span><span class="bar time"><i data-bar="tv-${esc(g.id)}" data-to="${(timePct*100).toFixed(1)}" style="width:${(timePct*100).toFixed(1)}%"></i></span><b>${Math.round(timePct*100)}%</b></div>
          <div class="vsr"><span>存款完成</span><span class="bar${isLateV(V)?" late":""}"><i data-bar="pv-${esc(g.id)}" data-to="${p100}" style="width:${p100}%"></i></span><b>${pctS(s)}%</b></div></div>`}
        ${!isDone&&!isPaused?`<p class="verdict">${isExp(g,s)?`<span class="wn">期限已经过了</span>，设新日期后会重新算每月金额。`:FH?(V.c==="good"?`<span class="gd">✓ 会准时完成</span>，照你排的先后顺序算。${V.rem?' <span class="dim">该记一笔了：存了钱就记一笔，数字才准。</span>':""}`:V.c==="queue"?`<span class="gd">✓ 会准时完成</span>。这个月轮不到它：排前面的先存，存完钱会转过来。`:`<span class="wn">${esc(V.t)}</span>，照你排的先后顺序算。${LFX?"上面「这个月要做的事」可以改期限或排前面。":"往上看「方案」，可以改期限或排先后。"}`):isExp(g,s)?`<span class="wn">期限已经过了</span>，设新日期后会重新算每月金额。`:s.pct>=timePct+.005?`<span class="gd">✓ 存款跑在时间前面</span>，继续保持。`:s.st.c==="good"||s.pct>=timePct-.005?`<span class="gd">✓ 存款跟上了时间</span>，后段复利会帮你加速。`:`<span class="wn">时间跑快了一点</span>，照上面的每月金额存，就能追上。`}</p>`:""}
        <div class="flist"><div>开始：<b>${dLabel(g.start)}</b></div><div>期限：<b>${durTxt(total)}</b></div><div>已过：<b>${durTxt(s.elapsed)}</b>（${Math.round(s.elapsed/Math.max(1,total)*100)}%）</div>${FH?"":`<div>照计划现在应该有：<b>${rm(s.expected)}</b></div>`}</div></div>
    </div>
      ${(()=>{ const n=g.log.filter(l=>l.e).length, e=earned(g); return isDone||!(inAcct(g)>0)&&!n?"":`<div class="balbar" id="balBar"><span>${n?`${e>=0?`你的钱帮你赚了 <b class="gd">${rm(e)}</b> ${icon("🌱","good")}`:`户口比存进去的少 <b>${rm(-e)}</b>`} <span class="dim">（对过 ${n} 次余额）</span>`:"对一下余额（看看银行里的钱跟记录一样不一样），就知道你的钱帮你赚了多少。"}</span><button class="btn ghost sm" type="button" id="balGo">对余额</button></div>`; })()}
      <h2 class="h3 logh">存款记录与备注</h2>
      <div class="field"><label for="notes">备注 <span class="opt-t">（例如要注意什么、跟谁说好了）</span></label><textarea id="notes" placeholder="写点什么…">${esc(g.notes)}</textarea></div>
      ${g.log.length?`${logFHTML(g)}<ul class="log" id="logUl" data-f="${LOGF.k}">${g.log.slice().sort((a,b)=>b.d.localeCompare(a.d)).map(l=>`<li data-lk="${l.k==="set"?"set":l.a>=0?"in":"out"}"${l.base?' style="opacity:.55" title="改目标之前的记录，已经算进起点"':""}><button class="lrow" type="button" data-ledit="${esc(l.id)}" title="改这笔"><span class="d">${dLabel(l.d)}</span><span class="n">${esc(noteW(l.n))||(l.k==="set"?"改总额":l.a>=0?"存钱":"取出")}${l.e>=.5?` <span class="gd">赚了 ${rm(l.e)}</span>`:""}</span><b class="${l.k==="set"?"":l.a>=0?"in":"out"}">${l.k==="set"?"= "+rm(l.a):(l.a>=0?"+":"")+rm(l.a)}</b></button><button class="del" type="button" data-log="${esc(l.id)}" aria-label="删除这笔记录" title="删除这笔">×</button></li>`).join("")}</ul>`:`<p class="sub" style="margin:0">还没有记录。按「存钱」记第一笔。</p>`}
    </div></details>
    <p class="note">回报率是假设情景，不是保证，实际会上下波动。这是根据你填的数字算出来的规划工具，不构成个人投资建议。</p>`;

  const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#backBtn",()=>go(back));
  on("#aUpd",()=>isPaused?openUpdate(g):openQuick(g)); on("#dWall",()=>go("done"));
  on("#ghDep",()=>openQuick(g)); on("#ghDone",()=>completeGoal(g)); on("#ghEdit",()=>openEdit(g));
  on("#dNext",()=>{ const nx=activeSorted().find(x=>x.saved<x.target); if(nx) go("goal",nx.id); else openAdd(""); }); on("#aEdit",()=>openEdit(g)); on("#aResume2",()=>resumeGoal(g)); on("#aEFUsed",()=>openEFUsed(g));
  on("#aMore",()=>{ if(MENU){ closeMenu(); return; }
    const mvItem=inAcct(g)>=1&&moveTargets(g).length?[{label:"转钱去别的目标",act:()=>openMove(g)}]:[];
    const items=isDone?[{label:g.type==="emergency"?"救命的钱用掉了":"移回进行中",act:()=>unDone(g)},...mvItem]
      :isPaused?[{label:"恢复目标",act:()=>resumeGoal(g)},...mvItem]
      :[{label:"取出 / 改总额",act:()=>openUpdate(g)},...mvItem,...(g.saved>0?[{label:"标记完成",act:()=>completeGoal(g)}]:[]),...moveItems(g),{label:"暂停目标",act:()=>confirmPause(g)}];
    openMenu($("#aMore"),[...items,"-",{label:"删除目标",danger:true,act:()=>confirmDelete(g)}]); });
  $("#main").querySelectorAll("details.sec").forEach(d=>d.addEventListener("toggle",()=>{ SEC[d.dataset.sec]=d.open; }));
  const showAll=(list,btn,key)=>{ SEC[key]=true; $("#main").querySelectorAll(list+">[hidden]").forEach(el=>el.hidden=false); const b=$(btn); if(b) b.closest("p").remove(); };
  on("#gwEdit",()=>openAcct(g));
  on("#optMore",()=>showAll("#optList","#optMore","allOpts")); on("#wiTm",()=>openOvPanel("tm",ovData()));
  $("#main").querySelectorAll("[data-opt]").forEach(b=>b.onclick=()=>{ g.option=b.dataset.opt; save(); toast("已换成 "+OPTS[g.option].name); render(); });
  if($("#budget")) $("#budget").addEventListener("change",e=>{ const v=parseFloat(e.target.value);
    if(e.target.value!==""&&!(v>=0)){ toast("每月金额要是 0 或以上的数字","err"); e.target.value=g.budget||""; return; }
    g.budget=v>0?v:0; save(); render(); });
  $("#notes").addEventListener("input",e=>{ g.notes=e.target.value; save(); });
  $("#main").querySelectorAll("[data-log]").forEach(b=>b.onclick=()=>{ const l=g.log.find(x=>x.id===b.dataset.log); if(l) delLog(g,l); });
  $("#main").querySelectorAll("[data-ledit]").forEach(b=>b.onclick=()=>{ const l=g.log.find(x=>x.id===b.dataset.ledit); if(l) openLog(g,l); });
  on("#balGo",()=>openBal(g)); on("#ptGo",()=>openParts(g)); on("#ptMove",()=>openMove(g)); on("#ptDone",()=>completeGoal(g));
  $("#main").querySelectorAll("[data-ptb]").forEach(b=>b.onclick=()=>{ const p=(g.parts||[]).find(x=>x.id===b.dataset.ptb); if(p) openBuy(g,p); });
  on("#ftOrd",()=>go("goals")); on("#ftSet",openProfile); on("#ftTune",openTune); on("#ftFix",gotoFix); // 第 25 轮 S：方案框的「怎么修」连到「这个月要做的事」
  on("#ftDue",()=>{ const ym=$("#ftDue").dataset.ym, snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.deadline=ym; if(behindS(stat(g))) restartG(g); save(); render(); offerUndo(`期限改到 ${ymLabel(ym)}`,snap,view); });
  on("#ftEdit",()=>openEdit(g));
  bindChart(g,s); on("#chDep",()=>openQuick(g));
  bindTodo(g,s); bindKeep();
  if(WI) bindWhatIf(g,s,base,WI,wiNow,pv0);
  if(isPh()) pzGoal(g,s,left);
}
/* ---- 记录：点一下就能改金额、日期、备注，也可以删除 ---- */
// 转钱的另一边（另一个目标里配对的那一笔）
function pairLog(l){ if(!l.mv) return null; for(const g of GOALS){ const x=g.log.find(y=>y.mv===l.mv&&y!==l); if(x) return {g,l:x}; } return null; }
// 照日期排好、真的会算到的记录（起点那笔重复的不算）
function logRun(g){ let v=g.startAmt; const out=[]; g.log.filter(l=>!l.base).sort((a,b)=>a.d.localeCompare(b.d)).forEach(l=>{ if(l.k==="set"&&l.d===g.start&&l.a===g.startAmt&&v===g.startAmt) return; const b=v; v=l.k==="set"?l.a:v+l.a; out.push({l,before:Math.max(0,b),v}); if(v<0) v=0; }); return out; }
// 前面的记录改了，对余额时「赚了多少」跟着重算
function fixEarn(g){ logRun(g).forEach(x=>{ if(x.l.e!=null&&x.l.k==="set") x.l.e=r2(x.l.a-x.before); }); }
const logNeg=g=>logRun(g).some(x=>x.v<-.005);
// 改目标以前的存入，后面又「更新总额」过：起点是照总额来的，改它、删它都不影响已存
const covered=(o,x)=>o.log.some(y=>y!==x&&y.base&&y.k==="set"&&(y.d>x.d||(y.d===x.d&&o.log.indexOf(y)>o.log.indexOf(x))));
function delLog(g,l,after){ const pr=pairLog(l), lt=l.mv?(l.a>=0?"转进来 +":"转出去 "):l.a>=0?"存钱 +":"取出 ";
  // 改目标以前的记录（base）已经算进起点：删存入/取出时起点跟着减/加，已存金额才会变；「更新总额」删了只拿掉记录
  const sub=(!l.base?"删除后，已存金额会重新计算。":l.k==="set"?"这笔是改目标以前记的，已经算进起点。删了只是拿掉这笔记录，已存金额不会变。要改金额，请用「记一笔 → 改总额」。":`这笔是改目标以前记的，已经算进起点。${covered(g,l)?"后面改过总额，删了已存金额不会变。":`删了以后，已存金额会${l.a>=0?"少":"多"} ${rm(Math.abs(l.a))}。`}`)+(pr?`「${esc(pr.g.name)}」那边的那一笔也会一起删。`:"")+(paidSum(g)>0&&l.k!=="set"&&l.a>0&&g.saved-l.a<paidSum(g)-.005?`已经付出去 ${rm(paidSum(g))}，删了以后已存会比这个少。`:"");
  confirmBox({title:"删除这笔记录？",text:`${dLabel(l.d)}　${l.k==="set"?"改总额 = "+rm(l.a):lt+rm(l.a)}`,sub,ok:"删除记录",danger:true,
    onOk:()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, s0=g.saved;
      const cut=(o,x)=>{ if(x.base&&x.k!=="set"&&!covered(o,x)) o.startAmt=Math.max(0,r2(o.startAmt-x.a)); o.log=o.log.filter(y=>y!==x); recomputeSaved(o); fixEarn(o); };
      cut(g,l); if(pr) cut(pr.g,pr.l);
      save(); render(); offerUndo("记录已删除"+(Math.abs(g.saved-s0)>=.005?`，已存现在 ${rm(g.saved)}`:""),snap,view); }}); }
function openLog(g,l){ const set=l.k==="set", pr=pairLog(l), P=paidSum(g), lockAmt=set&&!!l.base;
  modal({title:"改这笔记录",sub:esc(g.name),form:"lForm",
    body:`${set?`<p class="cur">${l.e!=null?"对余额":"改总额"}：那天一共有多少${P>0?"（包括已经付出去的钱）":""}</p>`:l.mv?`<p class="cur">${l.a<0?"转出去的钱":"转进来的钱"}${pr?`。「${esc(pr.g.name)}」那边会一起改`:""}</p>`
        :`<div class="seg" role="group" aria-label="存钱还是取出"><button type="button" data-lm="1" aria-pressed="${l.a>=0}">存钱</button><button type="button" data-lm="-1" aria-pressed="${l.a<0}">取出</button></div>`}
      <div class="field" id="fLA"><label for="lAmt">金额</label><div class="inp"><span>RM</span><input id="lAmt" type="number" inputmode="decimal" min="0" step="any" value="${Math.abs(l.a)}"${lockAmt?" disabled":""}></div><div class="ferr"></div></div>
      <div class="two"><div class="field" id="fLD"><label for="lDate">日期</label><div class="inp"><input id="lDate" type="date" value="${esc(l.d)}" max="${today()}"></div><div class="ferr"></div></div>
        <div class="field"><label for="lNote">备注 <span class="opt-t">（可选）</span></label><div class="inp"><input id="lNote" type="text" maxlength="60" value="${esc(l.n)}"></div></div></div>
      ${l.base?`<p class="sub" style="margin:0 0 10px">${set?"这笔是改目标以前的总额，已经算进起点，改不了金额。要改现在的总额，请用「改总额」。":covered(g,l)?"这笔是改目标以前记的，后面改过总额，改了金额，已存不会变。":"这笔是改目标以前记的，已经算进起点。改了金额，已存会跟着变。"}</p>`:""}
      <div class="uprev" id="lPrev" aria-live="polite"></div>`,
    foot:`<button class="btn ghost ldel" type="button" id="lDel">删除</button><button class="btn ghost" type="button" id="lNo">取消</button><button class="btn pri" type="submit" id="lOk">保存</button>`,focus:"#lAmt",
    onMount:()=>{ let sg=l.a<0?-1:1; $("#lNo").onclick=closeSheet; $("#lDel").onclick=()=>{ delLog(g,l); };
      // 试改：o = 哪个目标，x = 哪一笔，a/d = 新的金额和日期；回传改了以后的样子
      const tryOn=(o,x,a,d)=>{ const t={startAmt:o.startAmt,start:o.start,saved:o.saved,log:o.log.map(y=>y===x?Object.assign({},y,{a,d}):y)}; if(x.base&&x.k!=="set"&&!covered(o,x)) t.startAmt=r2(o.startAmt-x.a+a); t.bad=t.startAmt<-.005||logNeg(t); recomputeSaved(t); return t; };
      const prev=()=>{ const v=parseFloat($("#lAmt").value), box=$("#lPrev"); if(!(v>=0)){ box.innerHTML=`现在一共 <b>${rm(g.saved)}</b>`; return; } const t=tryOn(g,l,set?v:sg*v,$("#lDate").value||l.d), df=r2(t.saved-g.saved);
        box.innerHTML=Math.abs(df)<.005?`现在一共 <b>${rm(g.saved)}</b>`:`一共 <b>${rm(g.saved)}</b> → <b class="${df>0?"gd":"wn"}">${rm(t.saved)}</b>${pr?`，「${esc(pr.g.name)}」${rm(pr.g.saved)} → <b>${rm(tryOn(pr.g,pr.l,-sg*v,$("#lDate").value||l.d).saved)}</b>`:""}`; };
      $("#sheetRoot").querySelectorAll("[data-lm]").forEach(b=>b.onclick=()=>{ sg=+b.dataset.lm; $("#sheetRoot").querySelectorAll("[data-lm]").forEach(x=>x.setAttribute("aria-pressed",String(x===b))); fieldErr("#fLA",""); prev(); });
      $("#lAmt").addEventListener("input",()=>{ fieldErr("#fLA",""); prev(); }); $("#lDate").addEventListener("input",()=>{ fieldErr("#fLD",""); prev(); }); prev();
      $("#lForm").onsubmit=e=>{ e.preventDefault(); const r=lockAmt?{v:l.a}:readNum("#lAmt",set?{required:true,min:0}:{required:true,gt:0}), d=$("#lDate").value; let err=r.err||"", dErr=!d||!YMDRE.test(d)?"请选择日期":d>today()?"日期不能在未来":"";
        if(!dErr&&d!==l.d&&!l.base) dErr=dateRule(Object.assign({},g,{log:g.log.filter(x=>x!==l)}),set?"set":l.a<0?"out":"add",d)||(pr&&!pr.l.base?dateRule(Object.assign({},pr.g,{log:pr.g.log.filter(x=>x!==pr.l)}),"add",d):"");
        const na=set?r.v:sg*r.v;
        if(!err&&!dErr){ const t=tryOn(g,l,na,d), u=pr?tryOn(pr.g,pr.l,-na,d):null;
          if(t.bad) err="这样改，那天户口里的钱会不够"; else if(t.saved<P-.005) err=`已经付出去 ${rm(P)}，已存不能比这个少`;
          else if(u&&(u.bad||u.saved<paidSum(pr.g)-.005)) err=`这样改，「${pr.g.name}」的钱会不够`; }
        fieldErr("#fLA",err); fieldErr("#fLD",dErr); if(err){ $("#lAmt").focus(); return; } if(dErr){ $("#lDate").focus(); return; }
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, s0=g.saved, put=(o,x,a)=>{ if(x.base&&x.k!=="set"&&!covered(o,x)) o.startAmt=r2(o.startAmt-x.a+a); x.a=a; x.d=d; recomputeSaved(o); fixEarn(o); };
        put(g,l,na); l.n=$("#lNote").value.trim().slice(0,60); if(pr) put(pr.g,pr.l,-na);
        save(); closeSheet(); render(); offerUndo("记录改好了"+(Math.abs(g.saved-s0)>=.005?`，已存现在 ${rm(g.saved)}`:""),snap,view); };
    }}); }
/* ---- 目标之间转钱（转的钱不算「这个月存的」，两边各记一笔，配成一对） ---- */
const moveTargets=from=>activeSorted().filter(g=>g.id!==from.id&&g.saved<g.target-.005);
function doMove(from,to,v){ const mv="m"+uid(), d=today(), nm=t=>t.length>40?t.slice(0,39)+"…":t;
  if(from) from.log.push({id:uid(),d,a:-v,k:"add",n:`转去「${nm(to.name)}」`,mv}); to.log.push({id:uid(),d,a:v,k:"add",n:`从「${nm(from?from.name:"别的目标")}」转来`,mv});
  if(from) recomputeSaved(from); recomputeSaved(to); }
// 转了以后会怎样（只算，不改资料）
function moveTry(from,to,v){ const a=from.saved, b=to.saved; try{ from.saved=r2(a-v); to.saved=r2(b+v); const F=flowSim(), one=g=>g.status!=="active"?"":g.saved>=g.target?`<span class="gd">存满了 ${icon("🎉")}</span>`:`<span class="${stCls(stv(g,stat(g),F))}">${stv(g,stat(g),F).t}</span>`; return {from:one(from),to:one(to)}; } finally{ from.saved=a; to.saved=b; } }
function openMove(from){ const L=moveTargets(from), A=inAcct(from); if(!L.length){ toast("没有别的目标可以转","info"); return; }
  let to=L[0].id; const efM=from.type==="emergency"&&S.expense>0;
  modal({title:"转钱去别的目标",sub:`从「${esc(from.name)}」· 户口里 ${rm(A)}`,form:"mvForm",
    body:`<div class="field"><span class="flabel">转去哪里？</span><div class="opts" id="mvOpts"></div></div>
      <div class="field" id="fMV"><label for="mvAmt">转多少？</label><div class="inp"><span>RM</span><input id="mvAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="例如 200" autocomplete="off"></div><div class="ferr"></div></div>
      <div class="chips" id="mvChips" style="margin:-4px 0 12px"></div>
      <div class="uprev" id="mvOut" aria-live="polite"></div>
      <p class="sub" style="margin:0">两个户口之间真的把钱转过去，再按「转好了」。转的钱不算这个月存的。</p>`,
    foot:`<button class="btn ghost" type="button" id="mvNo">取消</button><button class="btn pri" type="submit" id="mvOk">转好了</button>`,focus:"#mvAmt",
    onMount:()=>{ $("#mvNo").onclick=closeSheet; const T=()=>GOALS.find(g=>g.id===to), room=()=>r2(T().target-T().saved);
      const opts=()=>{ $("#mvOpts").innerHTML=L.map(g=>`<button class="opt" type="button" data-mvt="${esc(g.id)}" aria-pressed="${g.id===to}"><span class="radio" aria-hidden="true"></span><span style="min-width:0"><span class="nm">${icon(g)} ${esc(g.name)}</span></span><span class="rt">还差<b>${rm(g.target-g.saved)}</b></span></button>`).join("");
        $("#mvOpts").querySelectorAll("[data-mvt]").forEach(b=>b.onclick=()=>{ to=b.dataset.mvt; fieldErr("#fMV",""); opts(); paint(); const x=$("#mvOpts [aria-pressed=true]"); if(x) x.focus(); });
        const M=Math.min(A,room()), c=[[M,M<A?"存满它":"全部"],[r2(Math.floor(A/2)),"一半"]].filter(x=>x[0]>=1&&x[0]<=M); $("#mvChips").innerHTML=c.map(([v,t])=>`<button class="chip" type="button" data-mva="${v}">${t} ${rm(v)}</button>`).join("");
        $("#mvChips").querySelectorAll("[data-mva]").forEach(b=>b.onclick=()=>{ $("#mvAmt").value=b.dataset.mva; fieldErr("#fMV",""); paint(); }); };
      const paint=()=>{ const v=parseFloat($("#mvAmt").value), g=T(), ok=v>0&&v<=A+.005&&v<=room()+.005; if(!ok){ $("#mvOut").innerHTML=`「${esc(from.name)}」<b>${rm(from.saved)}</b> · 「${esc(g.name)}」<b>${rm(g.saved)}</b>`; return; }
        const R=moveTry(from,g,v); $("#mvOut").innerHTML=`「${esc(from.name)}」${rm(from.saved)} → <b>${rm(from.saved-v)}</b> ${R.from}<br>「${esc(g.name)}」${rm(g.saved)} → <b>${rm(g.saved+v)}</b> ${R.to}${efM?`<br><span class="wn">救命的钱会变少：只够撑 ${Math.max(0,Math.floor((from.saved-v)/S.expense*10)/10)} 个月</span>`:""}`; };
      $("#mvAmt").addEventListener("input",()=>{ fieldErr("#fMV",""); paint(); }); opts(); paint();
      $("#mvForm").onsubmit=e=>{ e.preventDefault(); const r=readNum("#mvAmt",{required:true,gt:0}), g=T(); const err=r.err||(r.v>A+.005?`户口里只有 ${rm(A)}`:r.v>room()+.005?`「${g.name}」只差 ${rm(room())}`:""); fieldErr("#fMV",err); if(err){ $("#mvAmt").focus(); return; }
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, v=Math.min(r.v,A); doMove(from,g,v); save(); closeSheet();
        if(g.saved>=g.target-.005&&g.status==="active"){ completeGoal(g,snap,view); return; }
        render(); offerUndo(`转了 ${rm(v)} 去「${g.name}」`,snap,view); };
    }}); }
/* ---- 拆成几样：每样可拉多拉少，「每月多少、会晚几个月」马上跟着变；买好一样就记下真的付了多少，省下的留给下一样 ---- */
const canParts=g=>!["emergency","retire"].includes(g.type);
const restartPlan=g=>{ g.log.forEach(l=>{ l.base=true; }); g.start=today(); g.startAmt=g.saved; }; // 金额改了，从今天重新算（跟「编辑」一样）
const tripOf=t=>{ const {days,nights}=parseDays(t), p=parsePeople(t,true), c=(v,a,b)=>Math.min(b,Math.max(a,Math.round(v)||a)); return {d:c(days,1,90),n:c(nights,0,90),p:c(p,1,20)}; };
const destOf=g=>{ const a=tripDest(g.text||""); return a.name===TRIP_ANY.name?tripDest(g.name||""):a; };
// 一趟旅行照估算拆开（跟一句话估价同一个算法：两个人一间房，最后 10% 预备金）
const tripCost=(D,t)=>{ const fl=D.flight*t.p, ho=D.hotel*t.n*Math.ceil(t.p/2), da=D.daily*t.d*t.p, tk=(D.tk||0)*t.p, C={fl,ho,da,bu:(fl+ho+da+tk)*.1}; if(tk) C.tk=tk; return C; };
const tripAll=C=>Object.keys(C).reduce((a,k)=>a+C[k],0);
// 每一种目标先拆成什么（一共 = 现在的目标金额）；X = 可以再加的，[名字, 小图, 大约多少]
function partTpl(g){ const T=g.target, mk=(n,i,f,k)=>({id:uid(),n:n.slice(0,20),i,a:T*f,...(k?{k}:{})}), r50=v=>Math.max(50,Math.round(v/50)*50), full=n=>[mk(n,iconE(g),1)]; let L, X=[], trip=null;
  const own=(g.name.replace(/(旅行金|基金|首期)$/,"")||g.name);
  if(g.type==="travel"){ const D=destOf(g), land=!!D.land; trip=g.trip||tripOf((g.text||"")+" "+g.name); const C=tripCost(D,trip), all=tripAll(C);
    L=[mk(land?"交通":"机票",land?"🚗":"✈️",C.fl/all,"fl"),...(C.tk?[mk("门票","🎟️",C.tk/all,"tk")]:[]),mk("住宿","🏨",C.ho/all,"ho"),mk("吃喝玩","🍜",C.da/all,"da"),mk("预备金","🧳",C.bu/all,"bu")].filter(p=>p.a>=1);
    X=[["手信和购物","🛍️",r50(T*.1)],["门票和活动","🎟️",200*trip.p],["旅游保险","📄",80*trip.p],["上网卡","📶",50*trip.p]]; }
  else if(g.type==="wedding"){ L=[mk("摆酒","🥂",.5),mk("戒指和金饰","💍",.15),mk("婚纱照","📸",.1),mk("礼服和化妆","👗",.08),mk("布置和司仪","💐",.1),mk("预备金","🧧",.07)]; X=[["蜜月","✈️",r50(T*.15)],["过大礼","🎁",r50(T*.06)]]; }
  else if(g.type==="renovation"&&roomsOf((g.text||"")+g.name).length){ const R=roomsOf((g.text||"")+g.name), sum=R.reduce((a,x)=>a+x[2],0); L=R.length===1&&R[0][1]==="厨房"?[mk("橱柜","🪵",.5),mk("台面","🧱",.15),mk("水电","💡",.12),mk("瓷砖和油漆","🎨",.13),mk("煮炉和抽油烟机","🍳",.1)]:R.map(x=>mk(x[1],"🛠️",x[2]/sum)); X=[["冷气","❄️",1800],["预备金","🧳",r50(T*.1)]]; }
  else if(g.type==="renovation"){ L=[mk("木工和柜子","🪵",.35),mk("厨房","🍳",.2),mk("水电和灯","💡",.15),mk("地板和油漆","🎨",.12),mk("家私和电器","🛋️",.18)]; X=[["冷气","❄️",r50(T*.08)],["搬家","📦",1500]]; }
  else if(g.type==="education"){ const n=/医科|医生|medic/i.test((g.text||"")+g.name)?5:4, w=[]; for(let i=0;i<n;i++) w.push(Math.pow(1+INFL,i)); const s=w.reduce((a,b)=>a+b,0); L=w.map((v,i)=>mk(`第 ${i+1} 年`,"🎓",v/s)); X=[["住宿和生活费","🏠",r50(T*.2)],["电脑和书","💻",r50(T*.04)]]; }
  else if(g.type==="car"){ const pr=g.extra&&g.extra.carPrice>0?g.extra.carPrice:T*10; L=full("首期"); X=[["保险和路税","📄",r50(pr*.03)],["过户和注册","🧾",500],["隔热膜和记录仪","🎥",1500]]; }
  else if(g.type==="house"){ const pr=g.extra&&g.extra.housePrice>0?g.extra.housePrice:T*10; L=full("首期"); X=[["律师费和印花税","📄",r50(pr*.04)],["装修和家私","🛋️",r50(pr*.06)],["搬家","📦",1500]]; }
  else if(g.type==="gadget"){ L=full(own); X=[["配件","🎧",r50(T*.05)],["延长保修","🧰",r50(T*.08)]]; }
  else if(/生孩子|生小孩|坐月|怀孕|宝宝/.test(g.name+(g.text||""))){ L=[mk("产检和生产","🏥",.52),mk("坐月子","🍲",.32),mk("宝宝用品","🍼",.16)]; }
  else if(/打工度假|打工渡假/.test(g.name+(g.text||""))){ L=[mk("签证","📄",.12),mk("机票","✈️",.09),mk("户口要有的钱","🏦",.7),mk("头几天用的","🧳",.09)]; }
  else if(/搬出去住/.test(g.name)){ L=[mk("租房押金","🔑",.42),mk("家具和家电","🛋️",.5),mk("搬家和杂费","📦",.08)]; }
  else if(/爬神山/.test(g.name)){ L=[mk("登山配套","⛰️",.6),mk("机票","✈️",.15),mk("住和吃","🍜",.25)]; }
  else if(/创业|开店|做生意|开公司/.test(g.name+(g.text||""))){ L=[mk("设备和装修","🛠️",.4),mk("第一批货","📦",.3),mk("头 3 个月的开销","🧾",.3)]; }
  else { L=full(own); X=[["预备金","🧳",r50(T*.1)]]; }
  const st=T>=1000?10:1; let left=T; L.forEach((p,i)=>{ p.a=i===L.length-1?r2(Math.max(0,left)):Math.min(left,Math.round(p.a/st)*st); left=r2(left-p.a); });
  return {parts:L,X,trip}; }
// 暂时换成拆好的样子（或别的金额）算一次，算完马上还原
function withGoal(g,o,f){ const keep={}; Object.keys(o).forEach(k=>{ keep[k]=Object.prototype.hasOwnProperty.call(g,k)?{v:g[k]}:null; }); try{ Object.assign(g,o); return f(); } finally{ Object.keys(keep).forEach(k=>{ if(keep[k]) g[k]=keep[k].v; else delete g[k]; }); } }
// 每个月要多少、每个目标准不准时（跟目标页、首页同一个算法）
function planSnap(g){ const s=stat(g), exp=isExp(g,s), x=flowOf(g.id), w=flowNow().hasI?flowWhen(x):s.budget&&isFinite(s.finishN)?finYM(s.finishN):null;
  return {m:exp||g.saved>=g.target?0:Math.round(s.budget||mInfo(g).share),own:!!s.budget,exp,full:g.saved>=g.target,w,st:new Map(activeSorted().map(y=>[y.id,y.saved>=y.target?{c:"good",t:"存够了"}:stv(y)]))}; }
// 前后比一比：这个目标的每月金额和状态，还有跟着变的别的目标
function planDiff(g,A,B){ const one=(a,b)=>a.t===b.t?`<span class="${stCls(b)}">${b.t}</span>`:`${a.t} → <b class="${stCls(b)}">${b.t}</b>`, L=[];
  const a=A.st.get(g.id), b=B.st.get(g.id), me=a&&b?one(a,b):"";
  if(B.full) L.push(`<span class="gd">已经存够了</span>`); else if(B.exp) L.push("期限已经过了，设新日期后会重新算");
  else if(B.own) L.push(`每月 ${rm(B.m)}（你定的）${B.w?` · 预计 ${A.w&&A.w!==B.w?ymLabel(A.w)+" → ":""}<b>${ymLabel(B.w)}</b>`:""}${me?" · "+me:""}`);
  else L.push(`本月计划 ${A.m!==B.m&&!A.exp?`${rm(A.m)} → `:""}<b>${rm(B.m)}</b>${me?" · "+me:""}`);
  const o=activeSorted().filter(x=>x.id!==g.id&&A.st.get(x.id)&&B.st.get(x.id)&&A.st.get(x.id).t!==B.st.get(x.id).t); o.slice(0,2).forEach(x=>L.push(`「${esc(x.name)}」${one(A.st.get(x.id),B.st.get(x.id))}`)); if(o.length>2) L.push(`还有 ${o.length-2} 个目标也跟着变`);
  return L; }
function partsList(g,wps,isDone){ const on=partsOn(g), off=(g.parts||[]).filter(p=>p.off&&p.paid==null), op=on.filter(p=>p.paid==null), P=paidSum(g), A=inAcct(g); let rest=A;
  const row=(p,i)=>{ const paid=p.paid!=null, amt=partAmt(p), wi=wps.findIndex(x=>x.pid===p.id), w=wps[wi], have=paid?amt:Math.min(rest,amt); if(!paid) rest=Math.max(0,r2(rest-amt)); const ok=paid||have>=amt-.5, sv=r2(p.a-amt);
    return `<li class="td-row ptr${paid?" td-ok":""}" data-ptrow="${esc(p.id)}"><span class="td-ic" aria-hidden="true">${paid?svgI("check"):icon(p.i||"⭐",g.type)}</span><div class="td-main"><b><span>${esc(p.n)}</span><span class="num">${rm(amt)}</span></b>
      ${paid?"":`<span class="bar"><i data-bar="pt-${esc(p.id)}" data-to="${(amt>0?have/amt*100:100).toFixed(1)}" style="width:${(amt>0?have/amt*100:100).toFixed(1)}%"></i></span>`}
      <span class="d">${paid?`买好了${p.d?" · "+dLabel(p.d):""}${sv>=.5?` · <span class="gd">省了 ${rm(sv)}</span>`:sv<=-.5?` · 比预算多 ${rm(-sv)}`:""}`:isDone?"没有记":ok?'<span class="gd">钱够了，可以买</span>':`还差 ${rm(amt-have)}${w&&w.when&&w.when!=="—"?` · <span${wi>=0?` data-wpw="${wi}"`:""}>${w.when}</span>`:""}`}</span></div>${isDone?"":`<span class="dbtns"><button class="btn ${!paid&&ok?"pri":"ghost"} sm" type="button" data-ptb="${esc(p.id)}" aria-label="${esc(p.n)}${paid?"，改真的付了多少":"，买好了"}">${paid?"改":"买好了"}</button></span>`}</li>`; };
  const all=[...on.filter(p=>p.paid!=null),...op], mv=!isDone&&!op.length&&A>=1&&moveTargets(g).length>0;
  return `<ul class="pt-list">${all.map(row).join("")}</ul>${off.length?`<p class="sub pt-off">先不要：${off.map(p=>(p.i?icon(p.i,g.type)+" ":"")+esc(p.n)).join("、")}</p>`:""}${P>0?`<div class="pt-foot"><span>${!op.length?`<b class="gd">全部买好了 ✓</b> `:""}已经付了 <b>${rm(P)}</b>，户口里应该${!op.length?"还剩":"还有"} <b>${rm(A)}</b></span>${!isDone&&!op.length?`<span class="dbtns">${mv?`<button class="btn ghost sm" type="button" id="ptMove">剩下的转去别的目标</button>`:""}${g.status==="active"?`<button class="btn pri sm" type="button" id="ptDone">标记完成</button>`:""}</span>`:""}</div>`:""}`; }
const ptStep=m=>m<=600?10:m<=3000?20:m<=8000?50:m<=30000?100:m<=100000?500:m<=500000?1000:5000;
function openParts(g){ const had=hasParts(g), T0=g.target, tp=partTpl(g), D=destOf(g);
  const R=(had?g.parts:tp.parts).map(p=>Object.assign({},p)), A0=planSnap(g); let trip=g.type==="travel"?Object.assign({},g.trip||tp.trip):null;
  const scale0=trip?(()=>{ const all=tripAll(tripCost(D,trip)); return all>0?T0/all:1; })():1;
  const prep=p=>{ if(p.raw==null) p.raw=p.a; const m=Math.max(p.a*2.2,100), st=ptStep(m); p.st=st; p.mx=Math.ceil(m/st)*st; return p; }; R.forEach(prep);
  let sel=null, raf=0, lastOk=true;
  modal({title:had?"改每一样":"拆成几样",sub:`${esc(g.name)}：拉多拉少，马上看每月变多少。`,cls:"ptm",
    body:`${trip?`<div class="pt-trip"><div class="stp"><span class="flabel">几天</span><button type="button" data-st="d" data-v="-1" aria-label="少一天">−</button><b id="ptD"></b><button type="button" data-st="d" data-v="1" aria-label="多一天">＋</button></div><div class="stp"><span class="flabel">几个人</span><button type="button" data-st="p" data-v="-1" aria-label="少一个人">−</button><b id="ptP"></b><button type="button" data-st="p" data-v="1" aria-label="多一个人">＋</button></div></div>`:""}
      <div id="ptRows"></div>
      <div class="pt-add"><span class="flabel">加一样</span><div class="chips" id="ptX"></div></div>
      <div class="pt-out" id="ptOut" aria-live="polite"></div>`,
    foot:`${had&&!paidSum(g)?`<button class="btn ghost ptun" type="button" id="ptUn">不拆了</button>`:""}<button class="btn ghost" type="button" id="ptNo">取消</button><button class="btn pri" type="button" id="ptOk">用这个</button>`,focus:"#ptOk",
    onMount:()=>{
      const draft=()=>{ const parts=R.map(p=>{ const o={id:p.id,n:String(p.n||"").trim().slice(0,20)||"其他",i:p.i,a:r2(Math.max(0,p.a||0))}; if(p.k) o.k=p.k; if(p.x) o.x=1; if(p.paid!=null){ o.paid=p.paid; if(p.d) o.d=p.d; } else if(p.off) o.off=1; return o; }); return {parts,target:partsSum({parts})}; };
      const paint=()=>{ raf=0; const box=$("#ptOut"); if(!box) return; const d=draft(), T=d.target, on=partsOn(d), bad=!on.length||T<1?"至少要有一样":T>MAXRM?`金额太大了，最多 ${rmRaw(MAXRM)}`:""; lastOk=!bad; $("#ptOk").disabled=!!bad; if(bad){ box.innerHTML=`<span class="wn">${bad}</span>`; return; }
        const B=withGoal(g,Object.assign({parts:d.parts,target:T},Math.abs(T-T0)>=.005?{log:g.log.map(l=>Object.assign({},l,{base:true})),start:today(),startAmt:g.saved}:{}),()=>planSnap(g)), df=r2(T-T0);
        box.innerHTML=`<p class="pt-sum">一共 <b>${rm(T)}</b>${Math.abs(df)>=.5?` <span class="${df<0?"gd":"wn"}">比原本${df<0?"少":"多"} ${rm(Math.abs(df))}</span>`:""}</p>${planDiff(g,A0,B).map(x=>`<p>${x}</p>`).join("")}`; };
      const live=()=>{ if(!raf) raf=requestAnimationFrame(paint); };
      const fillOf=p=>p.mx>0?Math.min(100,p.a/p.mx*100).toFixed(1):0;
      const rowHTML=p=>{ const id=esc(p.id), nm=esc(p.n); if(p.paid!=null) return `<div class="ptx paid" data-pt="${id}"><div class="ptx-hd"><span class="ptx-ck on" aria-hidden="true">✓</span><span class="ptx-n">${p.i?icon(p.i,g.type)+" ":""}${nm}</span><span class="ptx-pd">买好了 <b>${rm(p.paid)}</b></span></div></div>`;
        return `<div class="ptx${p.off?" off":""}" data-pt="${id}"><div class="ptx-hd"><button class="ptx-ck${p.off?"":" on"}" type="button" data-ptc="1" aria-pressed="${!p.off}" aria-label="要${nm}">${p.off?"":"✓"}</button><span class="ptx-i" aria-hidden="true">${icon(p.i||"⭐",g.type)}</span><input class="ptx-nm" type="text" maxlength="20" value="${nm}" data-ptn="1" aria-label="名字">${p.off?`<span class="ptx-pd">先不要</span>`:`<div class="inp ptx-a"><span>RM</span><input type="number" inputmode="decimal" min="0" step="any" value="${p.a}" data-pta="1" aria-label="${nm} 预算"></div>`}${p.x&&p.off?`<button class="ptx-x" type="button" data-ptd="1" aria-label="拿掉${nm}">×</button>`:""}</div>${p.off?"":`<input class="range" type="range" min="${p.st}" max="${p.mx}" step="${p.st}" value="${Math.min(p.mx,Math.max(p.st,p.a))}" style="--fill:${fillOf(p)}%" data-ptr="1" aria-label="${nm} 拉多拉少">`}</div>`; };
      const bindRow=el=>{ const p=R.find(x=>x.id===el.dataset.pt); if(!p||p.paid!=null) return; const q=s=>el.querySelector(s), rg=q("[data-ptr]"), am=q("[data-pta]");
        q("[data-ptc]").onclick=()=>{ p.off=p.off?0:1; const o=document.createElement("div"); o.innerHTML=rowHTML(p); const n=o.firstElementChild; el.replaceWith(n); bindRow(n); n.querySelector("[data-ptc]").focus(); live(); };
        q("[data-ptn]").addEventListener("input",e=>{ p.n=e.target.value; });
        if(q("[data-ptd]")) q("[data-ptd]").onclick=()=>{ const i=R.indexOf(p); R.splice(i,1); el.remove(); chips(); live(); };
        if(rg) rg.addEventListener("input",()=>{ p.a=p.raw=+rg.value; am.value=p.a; rg.style.setProperty("--fill",fillOf(p)+"%"); live(); });
        if(am){ am.addEventListener("input",()=>{ const v=parseFloat(am.value); p.a=p.raw=v>=0&&v<=MAXRM?r2(v):v>MAXRM?MAXRM+1:0; if(rg){ rg.value=Math.min(p.mx,Math.max(p.st,p.a)); rg.style.setProperty("--fill",fillOf(p)+"%"); } live(); });
          am.addEventListener("keydown",e=>{ if(e.key==="Enter"&&!e.isComposing){ e.preventDefault(); am.blur(); } }); } };
      const rows=()=>{ $("#ptRows").innerHTML=R.map(rowHTML).join(""); $("#ptRows").querySelectorAll("[data-pt]").forEach(bindRow); if(trip){ $("#ptD").textContent=`${trip.d}天${trip.n}夜`; $("#ptP").textContent=trip.p+" 人"; $("#sheetRoot").querySelectorAll("[data-st]").forEach(b=>{ const k=b.dataset.st, v=+b.dataset.v; b.disabled=k==="d"?(v<0?trip.d<=1:trip.d>=90):(v<0?trip.p<=1:trip.p>=20); }); } };
      const put=(n,i,a)=>{ if(R.length>=PART_MAX){ toast(`最多拆 ${PART_MAX} 样`,"info"); return; } const p=prep({id:uid(),n,i,a,x:1}); R.push(p); const o=document.createElement("div"); o.innerHTML=rowHTML(p); const el=o.firstElementChild; $("#ptRows").appendChild(el); bindRow(el); chips(); live(); const f=n==="新的一样"?el.querySelector("[data-ptn]"):null; if(f){ f.focus(); f.select(); } else el.scrollIntoView({block:"nearest"}); };
      const chips=()=>{ const X=tp.X.filter(x=>!R.some(p=>p.n===x[0])); $("#ptX").innerHTML=X.map((x,i)=>`<button class="chip" type="button" data-ptx="${i}">${icon(x[1],g.type)} ${esc(x[0])} ${rm(x[2])}</button>`).join("")+`<button class="chip" type="button" data-ptx="own">＋ 自己写</button>`;
        $("#ptX").querySelectorAll("[data-ptx]").forEach(b=>b.onclick=()=>{ const x=b.dataset.ptx==="own"?["新的一样","⭐",100]:X[+b.dataset.ptx]; put(...x); }); };
      // 天数、人数变了：照比例调还没买的（机票看人数、住宿看几晚几间房、吃喝玩看天数和人数）
      $("#sheetRoot").querySelectorAll("[data-st]").forEach(b=>b.onclick=()=>{ const k=b.dataset.st, v=+b.dataset.v, C0=tripCost(D,trip), gap=trip.d-trip.n; if(k==="d"){ trip.d=Math.min(90,Math.max(1,trip.d+v)); trip.n=Math.min(90,Math.max(0,trip.d-gap)); } else trip.p=Math.min(20,Math.max(1,trip.p+v));
        const C1=tripCost(D,trip); R.forEach(p=>{ if(p.paid!=null||!(p.k in C0)) return; p.raw=C0[p.k]>0?p.raw*C1[p.k]/C0[p.k]:C1[p.k]*scale0; p.a=p.raw>=100?Math.round(p.raw/10)*10:Math.round(p.raw); prep(p); }); rows(); live(); const nb=$(`[data-st="${k}"][data-v="${v}"]`); if(nb&&!nb.disabled) nb.focus(); });
      rows(); chips(); paint();
      $("#ptNo").onclick=closeSheet;
      if($("#ptUn")) $("#ptUn").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; delete g.parts; delete g.trip; save(); closeSheet(); render(); offerUndo("不拆了，目标金额不变",snap,view); };
      $("#ptOk").onclick=()=>{ paint(); if(!lastOk) return; const d=draft(), snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; if(Math.abs(d.target-g.target)>=.005) restartPlan(g);
        g.parts=d.parts; g.target=d.target; if(trip) g.trip={d:trip.d,n:trip.n,p:trip.p}; save(); closeSheet(); render(); const B=planSnap(g);
        offerUndo(Math.abs(d.target-T0)<.5?partsOn(g).length>1?`拆成 ${partsOn(g).length} 样了`:"已保存":`一共 ${rm(d.target)}${B.full?"，已经存够了":B.own||B.exp||A0.m===B.m?"":`，本月计划 ${rm(A0.m)} → ${rm(B.m)}`}`,snap,view); };
    }}); }
// 买好了一样：记下真的付了多少；户口不够的差额当作今天存的（记录的 pt = 哪一样）。
// 之后改少了、改回还没买：先拿掉当时补的那一笔，不会凭空多出钱。v = 真的付了多少，null = 改回还没买；预览和存都用这一份
function buyDraft(g,p,v){ const was=p.paid!=null, A=r2(inAcct(g)+(was?p.paid:0)), mine=l=>l.pt===p.id&&l.k==="add"&&l.a>0; let startAmt=g.startAmt, log=g.log, add=0;
  if(v!=null&&v-A>.004){ add=r2(v-A); const old=log.find(l=>mine(l)&&l.d===today()&&!l.base);
    log=old?log.map(l=>l===old?Object.assign({},l,{a:r2(l.a+add)}):l):log.concat([{id:uid(),d:today(),a:add,k:"add",n:`买「${p.n}」时补的`,pt:p.id}]); }
  else if(was&&(v==null||v<p.paid)){ let cut=v==null?Infinity:r2(p.paid-v); const drop=new Map();
    log.filter(mine).reverse().forEach(l=>{ if(!(cut>.004)) return; const x=Math.min(cut,l.a); cut-=x; add=r2(add-x); drop.set(l,r2(l.a-x)); if(l.base&&!covered(g,l)) startAmt=Math.max(0,r2(startAmt-x)); });
    if(drop.size) log=log.map(l=>drop.has(l)?Object.assign({},l,{a:drop.get(l)}):l).filter(l=>!(l.pt===p.id&&l.k==="add"&&Math.abs(l.a)<.005)); }
  const parts=g.parts.map(x=>{ if(x!==p) return x; const o=Object.assign({},x); if(v==null){ delete o.paid; delete o.d; } else { o.paid=v; if(!was||!o.d) o.d=today(); delete o.off; } return o; });
  const t={startAmt,start:g.start,log,saved:0}; recomputeSaved(t); return {parts,target:partsSum({parts}),log,startAmt,saved:t.saved,add}; }
function openBuy(g,p){ const was=p.paid!=null, ph=isPh()&&!was, A=r2(inAcct(g)+(was?p.paid:0)), A0=planSnap(g), next=partsOn(g).find(x=>x!==p&&x.paid==null);
  modal({title:was?`${esc(p.n)}：真的付了多少`:`${esc(p.n)}买好了？`,sub:esc(g.name),form:"byForm",
    body:`<p class="cur">预算 <b>${rm(p.a)}</b> · 户口里 <b>${rm(A)}</b></p>
      <div class="field" id="fBY"><label for="byAmt">真的付了多少？</label><div class="inp"><span>RM</span><input id="byAmt" type="number" inputmode="decimal" min="0" step="any" value="${was?p.paid:p.a}" autocomplete="off"${ph?' enterkeyhint="done"':""}></div><div class="ferr"></div></div>
      <div class="uprev" id="byOut" aria-live="polite"></div>`,
    foot:ph?`<div class="pz-hb">${holdHTML("byHold","按住","买好了")}<p class="pz-tip" id="byTip" aria-live="polite"></p></div>`:`${was?`<button class="btn ghost ptun" type="button" id="byUn">还没买</button>`:""}<button class="btn ghost" type="button" id="byNo">取消</button><button class="btn pri" type="submit" id="byOk">${was?"保存":"买好了"}</button>`,focus:ph?"#byHold":"#byAmt",
    onMount:()=>{
      const read=()=>{ const r=readNum("#byAmt",{required:true,min:0}); fieldErr("#fBY",r.err||""); return r.err?null:r2(r.v); };
      const after=v=>({parts:g.parts.map(x=>x===p?Object.assign({},x,{paid:v,off:0}):x)});
      const paint=()=>{ const v=parseFloat($("#byAmt").value), box=$("#byOut"); if(!(v>=0)||v>MAXRM){ box.innerHTML=""; return; } const df=r2(v-p.a), short=r2(v-A), o=buyDraft(g,p,r2(v)), T=o.target; if(T<1){ box.innerHTML=`<span class="wn">目标金额会变成 0</span>`; return; }
        const B=withGoal(g,{parts:o.parts,target:T,log:o.log,startAmt:o.startAmt,saved:o.saved},()=>planSnap(g)), L=[];
        L.push(df<=-.5?`<span class="gd">比预算省 ${rm(-df)}</span>${next?`，留给「${esc(next.n)}」`:""}`:df>=.5?`比预算多 <b>${rm(df)}</b>，目标变 ${rm(T)}`:"刚好照预算");
        if(short>=.5) L.push(`<span class="wn">户口里不够，差的 ${rm(short)} 会记成你今天存的</span>`);
        else if(o.add<=-.5) L.push(`当时补的 ${rm(-o.add)} 也会拿掉`);
        const up=!B.own&&!B.full&&!B.exp&&B.m>A0.m&&df<.5; // 没有买贵，每月却多一点：付出去的钱不会再生利息
        box.innerHTML=L.concat(planDiff(g,A0,B)).map(x=>`<p>${x}</p>`).join("")+(up?`<p class="dim">每月多一点，是因为付出去的钱不会再生利息。</p>`:""); };
      const use=o=>{ Object.assign(p,o.parts[g.parts.indexOf(p)]); if(o.parts[g.parts.indexOf(p)].paid==null){ delete p.paid; delete p.d; } else delete p.off; g.log=o.log; g.startAmt=o.startAmt; g.target=o.target; recomputeSaved(g); fixEarn(g); };
      const commit=v=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, df=r2(v-p.a), id=p.id;
        use(buyDraft(g,p,v)); save(); closeSheet(); render();
        const left=partsOn(g).filter(x=>x.paid==null).length, el=$(`[data-ptrow="${id}"] .td-ic`);
        if(!was){ sfx(left?"milestone":"complete"); if(el&&el.offsetParent){ const b=el.getBoundingClientRect(); if(b.top>0&&b.bottom<innerHeight) milestoneBurst(b.left+b.width/2,b.top+b.height/2); } }
        offerUndo((was?`「${p.n}」改成 ${rm(v)}`:left?`「${p.n}」买好了`:"全部买好了")+(!was&&df<=-.5?`，省了 ${rm(-df)}${next?`，留给「${next.n}」`:""}`:!was&&df>=.5?`，比预算多 ${rm(df)}`:""),snap,view); };
      $("#byAmt").addEventListener("input",()=>{ fieldErr("#fBY",""); if($("#byTip")) $("#byTip").textContent=""; paint(); }); paint();
      const go1=()=>{ const v=read(); if(v==null){ $("#byAmt").focus(); return; } if(partsSum(after(v))<1){ fieldErr("#fBY","目标金额会变成 0"); return; } commit(v); };
      if(ph){ $("#byForm").onsubmit=e=>{ e.preventDefault(); $("#byAmt").blur(); }; bindHold($("#byHold"),{tip:"#byTip",verb:"记下",ready:()=>{ const v=read(); return v==null?"先填真的付了多少":partsSum(after(v))<1?"目标金额会变成 0":true; },done:()=>commit(read())}); }
      else { $("#byNo").onclick=closeSheet; $("#byForm").onsubmit=e=>{ e.preventDefault(); go1(); };
        if($("#byUn")) $("#byUn").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, o=buyDraft(g,p,null); if(o.target<1){ fieldErr("#fBY","目标金额会变成 0"); return; } use(o); save(); closeSheet(); render(); offerUndo(`「${p.n}」改回还没买`+(o.add<=-.5?`，当时补的 ${rm(-o.add)} 也拿掉了`:""),snap,view); }; }
    }}); }
// 目标页「方案」最上面：照先后顺序分到多少，会晚的话给一个按了才改的按钮
function flowTipHTML(g,s){ if(g.status!=="active"||g.saved>=g.target||isExp(g,s)) return "";
  const F=flowView(), x=F.items.find(y=>y.id===g.id), vis=visOrder(), rank=vis.indexOf(g.id)+1, many=vis.length>1; if(!x) return "";
  const where=many?`排第 ${rank} 个（共 ${vis.length} 个）`:"", LF=!!lateFixOf(g,s), fixL=()=>`<p class="fbtns ftfix"><button class="linkbtn" type="button" id="ftFix">${isPh()?"怎么修：看「这个月」那一页 ›":"怎么修：看上面「这个月要做的事」 ↑"}</button></p>`, low=ownLow(x), fixB=()=>{ const fix=lateOf(x)===Infinity?null:fixDueC(g,flowWhen(x)); return fix?`<button class="btn pri sm" type="button" id="ftDue" data-ym="${fix}">改期限到 ${ymLabel(fix)}</button>`:""; };
  if(low) return `<div class="flowtip warn" id="flowTip"><b>照你自己定的每月 ${rm(s.budget)}</b>，${lateOf(x)===Infinity?"存不够。":`会晚 ${durTxt(lateOf(x))}：预计 ${ymLabel(flowWhen(x))} 才存够。`}每月 ${rm(Math.ceil(s.monthly))} 才赶得上 ${ymLabel(g.deadline)}。${LF?fixL():`<div class="fbtns">${fixB()}<button class="btn ghost sm" type="button" id="ftEdit">改每月金额</button></div>`}</div>`;
  if(!F.hasI) return many?`<div class="flowtip" id="flowTip">${where}。填了收入和开销，就能看到照先后顺序会不会变晚。 <button class="linkbtn" type="button" id="ftSet">填收入和开销</button></div>`:"";
  const d=lateOf(x), w=flowWhen(x), short=x.want0-x.a0>=.5, gift=x.p0-x.a0>=.5;
  if(d>=1){ const btn=fixB();
    return `<div class="flowtip warn" id="flowTip"><b>照先后顺序${many?`，它${where}`:""}，${short?`现在每月只分到 ${rm(x.a0)}，要 ${rm(x.want0)}`:"后面几个月会分不够钱"}</b>，${d===Infinity?"照现在存不够。":`会晚 ${durTxt(d)}：预计 ${ymLabel(w)} 才存够。`}${LF?fixL():`<div class="fbtns">${btn}<button class="btn ghost sm" type="button" id="ftTune">一次调到全部准时</button><button class="btn ghost sm" type="button" id="ftOrd">去排先后</button></div>`}</div>`; }
  if(d<=-1){ const e=F.ev.find(v=>v.to===g.id||v.fill.some(f=>f.id===g.id)), why=gift?`多还高利息债的 ${rm(x.p0-x.a0)} 每月先放进这里（先存满救命的钱），`:e?`${e.id===DROW?"高利息债还清":itemName(e.id)+"存完"}后，它每月的钱会转过来，`:"";
    return where||why?`<div class="flowtip good" id="flowTip">${where?where+"。":""}${why}<b class="gd">会准时</b>。</div>`:""; }
  return many?`<div class="flowtip" id="flowTip">${where}，${short?"这个月先少分一点，后面会补上":`每月 ${rm(x.want0)} 分得到`}，照计划准时。 <button class="linkbtn" type="button" id="ftOrd">去排先后</button></div>`:"";
}
// 会晚的目标可以怎么做（首页、现金流、目标页说的是同一个数字）：期限改到哪个月才真的够；自己定的金额太少的，也说每月要多少
let FDC={k:null,m:new Map()};
function fixDueC(g,w){ const k=snapState()+"|"+today(); if(FDC.k!==k) FDC={k,m:new Map()}; if(!FDC.m.has(g.id)) FDC.m.set(g.id,fixDue(g,w)); return FDC.m.get(g.id); }
function lateFix(x){ if(lateOf(x)===Infinity) return ""; const ym=fixDueC(x.g,flowWhen(x)); return ym?`把期限改到 ${ymLabel(ym)}`:""; }
const lateDo=(x,F)=>{ const a=lateFix(x); if(ownLow(x)) return `每月 ${rm(Math.ceil(x.s.monthly))} 才赶得上 ${ymLabel(x.g.deadline)}${a?`，也可以${a}`:""}。`; const b=F.items[0]&&F.items[0].id===x.id?"每月多留一点钱给它":"把它拖到前面"; return a?`可以${a}，或者${b}。`:`可以${b}${F.items[0]&&F.items[0].id===x.id?"":"，或者每月多留一点钱"}。`; };
/* ---- 一次调到全部准时：三条拉杆（每月省一点、期限延一点、目标便宜一点），边拉边看每个目标准不准时，满意才套用 ----
   期限和便宜只动会晚的目标；救命的钱不会变便宜。状态跟首页、目标页同一个算法（暂时换上去算一次，算完马上还原）。 */
const isLateSt=st=>(st.c==="warn"||st.c==="bad")&&!st.behind; // 「该记一笔了」的不算：钱是够的，存了就会准时
const tuneLate=()=>S.income>0?activeSorted().filter(g=>g.saved<g.target&&!isExp(g,stat(g))&&isLateSt(stv(g))):[];
function openTune(){ const L=tuneLate().map(g=>({g,due:g.deadline,T:g.target,parts:hasParts(g)?JSON.parse(JSON.stringify(g.parts)):null,ref:g.parts,cheap:g.type!=="emergency",dl:true,log:g.log,start:g.start,sa:g.startAmt})), E0=S.expense; if(!L.length){ toast(activeSorted().some(g=>g.saved<g.target&&stv(g).rem)?"钱够分，没有会晚的。标着「该记一笔了」的，存了钱记一笔就好":"现在全部准时","info"); return; }
  const mxX=E0>0?Math.max(50,Math.min(5000,Math.floor(E0*.4/50)*50)):0, stX=mxX>2000?50:10, mxN=36, mxP=50, V={x:0,n:0,p:0}, canP=L.some(y=>y.cheap), canN=L.some(y=>y.dl);
  const newT=(y,p)=>p&&y.cheap?Math.min(y.T,Math.max(1,Math.ceil(y.g.saved),Math.ceil(paidSum(y.g)),Math.round(y.T*(1-p/100)/(y.T<200?1:10))*(y.T<200?1:10))):y.T;
  const put=v=>{ S.expense=E0-v.x; L.forEach(y=>{ y.g.deadline=v.n&&y.dl?ymPlus(y.due,v.n):y.due; const T=newT(y,v.p); y.g.target=T; if(y.parts&&T!==y.T){ y.g.parts=JSON.parse(JSON.stringify(y.parts)); if(!partsFit(y.g,T)) y.g.target=y.T; }
    if(Math.abs(y.g.target-y.T)>=.005||(y.g.deadline!==y.due&&behindS(stat(y.g)))){ y.g.log=y.log.map(l=>Object.assign({},l,{base:true})); y.g.start=today(); y.g.startAmt=y.g.saved; } }); };
  const back=()=>{ S.expense=E0; L.forEach(y=>{ y.g.deadline=y.due; y.g.target=y.T; if(y.ref!==undefined) y.g.parts=y.ref; y.g.log=y.log; y.g.start=y.start; y.g.startAmt=y.sa; }); };
  const test=v=>{ try{ put(v); const F=flowView(); return activeSorted().map(g=>{ const s=stat(g); return {g,st:g.saved>=g.target?{c:"good",t:"存够了"}:stv(g,s,F),exp:isExp(g,s),T:g.target,due:g.deadline}; }); } finally{ back(); } };
  const allOk=v=>test(v).every(r=>r.exp||!isLateSt(r.st));
  const now=test(V), st0=new Map(now.map(r=>[r.g.id,r.st]));
  const vTxt=v=>[v.x?`每月少花 ${rm(v.x)}`:"",v.n?`期限延 ${v.n} 个月`:"",v.p?`目标金额少 ${v.p}%`:""].filter(Boolean).join("、");
  modal({title:"一次调到全部准时",sub:"拉一拉，马上看每个目标准不准时。满意才按「套用」。",cls:"ptm",
    body:`<div class="chips" id="tuP"><span class="dim tu-wait">正在算几个做法…</span></div>
      ${mxX?`<div class="tu-l"><div class="wi-hd"><label for="tuX">每月省一点</label><b id="tuXv"></b></div><input class="range" type="range" id="tuX" min="0" max="${mxX}" step="${stX}" value="0" style="--fill:0%"><p class="tu-d" id="tuXd"></p></div>`:""}
      ${canN?`<div class="tu-l"><div class="wi-hd"><label for="tuN">期限延一点</label><b id="tuNv"></b></div><input class="range" type="range" id="tuN" min="0" max="${mxN}" step="1" value="0" style="--fill:0%"></div>`:""}
      ${canP?`<div class="tu-l"><div class="wi-hd"><label for="tuC">目标金额少一点</label><b id="tuCv"></b></div><input class="range" type="range" id="tuC" min="0" max="${mxP}" step="1" value="0" style="--fill:0%"></div>`:""}
      <ul class="tu-list" id="tuList"></ul>
      <div class="pt-out" id="tuOut" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="tuNo">取消</button><button class="btn pri" type="button" id="tuOk" disabled>套用</button>`,focus:"#tuNo",
    onMount:()=>{ let raf=0, dead=false; const boxP=$("#tuP"), K=[["x","#tuX",mxX],["n","#tuN",mxN],["p","#tuC",mxP]];
      const paint=()=>{ raf=0; if(!$("#tuList")) return; const R=test(V), late=R.filter(r=>!r.exp&&isLateSt(r.st)), any=V.x||V.n||V.p;
        if($("#tuX")){ $("#tuXv").textContent=V.x?rm(V.x):"不省"; $("#tuXd").textContent=V.x?`每月开销 ${rm(E0)} → ${rm(E0-V.x)}`:`现在每月开销 ${rm(E0)}`; } if($("#tuN")) $("#tuNv").textContent=V.n?V.n+" 个月":"不延"; if($("#tuC")) $("#tuCv").textContent=V.p?V.p+"%":"不减";
        $("#tuList").innerHTML=R.map(r=>{ const y=L.find(z=>z.g===r.g), a=st0.get(r.g.id), ch=y?[r.due!==y.due?`期限 ${ymLabel(y.due)} → <b>${ymLabel(r.due)}</b>`:"",Math.abs(r.T-y.T)>=.5?`目标金额 ${rm(y.T)} → <b>${rm(r.T)}</b>`:""].filter(Boolean).join(" · "):"";
          return `<li><span class="tu-i" aria-hidden="true">${icon(r.g)}</span><span class="tu-n"><b>${esc(r.g.name)}</b>${ch?`<small>${ch}</small>`:""}</span>${r.exp?'<span class="pill bad">已经到期</span>':stTag(r.st)}</li>`; }).join("");
                $("#tuOut").innerHTML=late.length?`<p class="pt-sum"><b>${R.filter(r=>!r.exp).length-late.length}</b> 个准时，<b class="wn">${late.length}</b> 个会晚</p>`:`<p class="pt-sum"><b class="gd">全部准时 ✓</b></p>`;
        $("#tuOut").classList.toggle("allok",!late.length);
        if(any) $("#tuOut").innerHTML+=`<p>${vTxt(V)}</p>`; $("#tuOk").disabled=!any; };
      const sync=()=>{ K.forEach(([k,id,mx])=>{ const e=$(id); if(e){ e.value=V[k]; e.style.setProperty("--fill",(mx?V[k]/mx*100:0).toFixed(1)+"%"); } }); paint(); $("#tuP").querySelectorAll("[data-tu]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tu===JSON.stringify(V)))); };
      K.forEach(([k,id,mx])=>{ const e=$(id); if(e) e.addEventListener("input",()=>{ V[k]=+e.value; e.style.setProperty("--fill",(V[k]/mx*100).toFixed(1)+"%"); $("#tuP").querySelectorAll("[data-tu]").forEach(b=>b.setAttribute("aria-pressed","false")); if(!raf) raf=requestAnimationFrame(paint); }); });
      sync();
      $("#tuNo").onclick=closeSheet;
      $("#tuOk").onclick=()=>{ if(!(V.x||V.n||V.p)) return; dead=true; const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, ok=allOk(V); put(V); save(); closeSheet(); render(); offerUndo(`${ok?"全部准时了：":"套用了："}${vTxt(V)}`,snap,view); };
      // 几个现成的做法：只省钱、只延期、只便宜、各一点（最少要多少才全部准时）。一小步一小步算，拉杆不会卡
      const solve=function*(mk,hi){ if(!(hi>=1)) return null; yield; if(!allOk(mk(hi))) return null; let lo=0, h=hi; while(h-lo>1){ const m=(lo+h)>>1; yield; if(allOk(mk(m))) h=m; else lo=m; } return mk(h); };
      const jobs=(function*(){ const A={};
        A.x=mxX?yield* solve(i=>({x:i*stX,n:0,p:0}),Math.floor(mxX/stX)):null;
        A.n=canN?yield* solve(i=>({x:0,n:i,p:0}),mxN):null;
        A.p=canP?yield* solve(i=>({x:0,n:0,p:i}),mxP):null;
        const X=A.x?A.x.x:mxX, N=A.n?A.n.n:canN?mxN:0, C=A.p?A.p.p:canP?mxP:0, mk=t=>({x:Math.ceil(X*t/stX)*stX,n:Math.ceil(N*t),p:Math.ceil(C*t)}); let v=null;
        for(let t=.1;t<=1.001&&!v;t+=.1){ yield; const m=mk(t); if(allOk(m)) v=m; }
        if(v) for(let i=0;i<12;i++){ let cutOne=false; for(const [k,s] of [["p",1],["n",1],["x",stX]]){ const m=Object.assign({},v,{[k]:Math.max(0,v[k]-s)}); if(m[k]!==v[k]&&[m.x,m.n,m.p].filter(Boolean).length>1){ yield; if(allOk(m)){ v=m; cutOne=true; } } } if(!cutOne) break; }
        // 「各一点」要真的比较轻松才列出来（每一样都比单独做少很多）；单独怎么做都不行的时候，它就是唯一的做法
        const light=(a,solo,mx)=>!a||(solo?a<=solo*.75:a<=mx*.5), any=A.x||A.n||A.p;
        A.m=v&&[v.x,v.n,v.p].filter(Boolean).length>1&&(!any||(light(v.x,A.x&&A.x.x,mxX)&&light(v.n,A.n&&A.n.n,mxN)&&light(v.p,A.p&&A.p.p,mxP)))?v:null;
        return A; })();
      const step=()=>{ if(dead||$("#tuP")!==boxP||boxP.closest(".closing")) return; const t0=performance.now(); let r; try{ do r=jobs.next(); while(!r.done&&performance.now()-t0<10); }catch(e){ r={done:true,value:{}}; } if(!r.done){ setTimeout(step,8); return; }
        const A=r.value||{}, C=[A.m&&["m",A.m],A.x&&["x",A.x],A.n&&["n",A.n],A.p&&["p",A.p]].filter(Boolean),
          TL={m:()=>`各让一点<span class="tq-v"> → 全部准时</span>`,x:v=>`只省开销：<span class="tq-v">每月少花 ${rm(v.x)}</span>`,n:v=>`只延期限：<span class="tq-v">会晚的延 ${v.n} 个月</span>`,p:v=>`只减目标金额：<span class="tq-v">少 ${v.p}%</span>`};
        $("#tuP").innerHTML=C.length?C.map(([t,v])=>`<button class="chip" type="button" data-tu='${JSON.stringify(v)}' aria-pressed="${JSON.stringify(v)===JSON.stringify(V)}">${TL[t](v)}</button>`).join(""):`<span class="dim tu-wait">只靠这几样还不够，试试先暂停一个目标，或想办法提高收入。</span>`;
        $("#tuP").querySelectorAll("[data-tu]").forEach(b=>b.onclick=()=>{ Object.assign(V,JSON.parse(b.dataset.tu)); sync(); }); };
      setTimeout(step,REDUCE.matches?30:260);
    }}); }
// 期限要延到哪个月，照先后顺序才分得够（照计划的目标：期限越后，每月要存的越少）
function fixDue(g,w){ const keep=g.deadline; let ym=w&&w>keep?w:ymPlus(keep,1);
  try{ for(let i=0;i<120;i++){ g.deadline=ym; const x=flowView().items.find(y=>y.id===g.id); if(x&&!(lateOf(x)>=1)) return ym; ym=ymPlus(ym,1); } } finally{ g.deadline=keep; }
  return null; }
// snap/view (optional): the state before the 存入 that finished the goal, so 撤销 takes back both
function completeGoal(g,snap,view,quiet){ if(!snap){ snap=undoSnap(); view={page:VIEW.page,id:VIEW.id}; }
  const F0=flowNow(), R=rollPlan(g); // 它每月的钱：先补给分不够的，剩下的转去排第一、还在存的
  g.status="done"; g.doneAt=today(); const back=applyRoll(R); if(back) g.roll=back; else delete g.roll; save(); if(!quiet){ celebrate(); sfx("complete"); } go("done"); offerUndo("恭喜！「"+g.name+"」完成了"+(R?"。"+rollTxt(R,F0,flowNow()):""),snap,view); }
function bindWhatIf(g,s,base,WI,wiNow,pv0=base){ // pv0 = 拉杆一开始的位置（本月计划）；base = 要准时每月多少（自己定金额的就是那个金额）
  const rg=$("#wiRange"); if(!rg) return;
  const WPS=wpsOf(g);
  // ref = when it finishes now (deadline when following the plan); diff to the deadline uses the same ±1 month rule as the page
  // 预览的月份：WI.at（跟大卡同一套）；早几个月跟大卡的月份（WI.ref）比，比期限早晚跟期限的月份比
  const IDS=["etaV","etaS","gmV","gmS","g3V","finV","finS"], orig={}; IDS.forEach(k=>{ const el=$("#"+k); if(el) orig[k]=el.innerHTML; });
  const ws=[...$("#main").querySelectorAll("[data-wpw]")].map(el=>({el,i:+el.dataset.wpw,h:el.innerHTML})), ts=[...$("#main").querySelectorAll("[data-wpt]")].map(el=>({el,i:+el.dataset.wpt,h:el.innerHTML}));
  const svg=$("#main .hero .ring svg"); let g3=null;
  if(svg){ g3=document.createElementNS("http://www.w3.org/2000/svg","circle"); ["cx","cy"].forEach(a=>g3.setAttribute(a,"50")); g3.setAttribute("r","45"); g3.setAttribute("class","g3"); svg.insertBefore(g3,svg.querySelector(".g1")); }
  let pv=null;
  const put=(k,h)=>{ const el=$("#"+k); if(el){ el.innerHTML=h; el.classList.add("wiprev"); } };
  const restore=()=>{ IDS.forEach(k=>{ const el=$("#"+k); if(el&&k in orig){ el.innerHTML=orig[k]; el.classList.remove("wiprev"); } });
    ws.forEach(w=>{ w.el.innerHTML=w.h; w.el.classList.remove("wiprev"); }); ts.forEach(t=>{ t.el.innerHTML=t.h; }); if(g3) g3.classList.remove("on");
    $("#wiActs").hidden=true; $("#wiVal").textContent=rm(pv0); $("#wiOut").innerHTML=wiNow(); bindPlan(); pv=null; };
  const fill=()=>rg.style.setProperty("--fill",((+rg.value-WI.min)/Math.max(1,WI.max-WI.min)*100).toFixed(2)+"%");
  const preview=v=>{
    if(Math.abs(v-pv0)<=WI.step/2){ restore(); return; }
    pv=v; const A=WI.at(v), fin=!!A.ym, d=v-base, dm=fin&&WI.ref?ymDiff(A.ym,WI.ref):null, df=fin?-ymDiff(g.deadline,A.ym):0, nDl=ymDiff(today().slice(0,7),g.deadline)+1;
    const PD=paidSum(g), atDl=Math.min(1,(A.ser&&nDl>=1?A.ser[Math.min(nDl,A.ser.length-1)]:PD+fv(g.saved-PD,v,s.r,Math.max(0,s.left)))/Math.max(1,g.target)), dl=ymLabel(g.deadline), when=fin?ymLabel(A.ym):"";
    const vsDl=df>=1?`<span class="gd">比期限早 ${durTxt(df)}</span>`:df<=-1?`<span class="wn">比期限晚 ${durTxt(-df)}</span>`:"";
    $("#wiVal").textContent=rm(v);
    $("#wiOut").innerHTML=`${Math.abs(d)<=WI.step/2?(s.budget?"跟现在一样":"正好是要准时的金额"):`${s.budget?"比现在":"比要准时的"}每月${d>0?"多":"少"} <b>${rm(Math.abs(d))}</b>`} → ${!fin?'<span class="wn">存不够</span>':dm==null?"能存够了":dm>=1?`<span class="gd">早 ${durTxt(dm)}</span> 完成`:dm<=-1?`<span class="wn">晚 ${durTxt(-dm)}</span> 完成`:"差不多同一个时间完成"}<br>`+
      (fin?`预计 <b>${when}</b> 存够（${etaDur(A.ym)}后）${vsDl?"，"+vsDl:`，期限 ${dl}`}${df<=-1?`；到期限只存到 <b>${pctOf(g,g.target*atDl)}%</b>`:""}`
        :`照这个金额要存很久很久；到期限（${dl}）只存到 <b>${pctOf(g,g.target*atDl)}%</b>`)+
      `<br><span class="dim">${perTxt(v)}${PER==="d"&&treat(v)?" · "+treat(v):""}</span>`;
    put("etaV",fin?etaDur(A.ym):"存不够"); put("etaS",fin?`照每月 ${rm(v)}，预计 ${when} 抵达${vsDl?" · "+vsDl:""}`:`每月 ${rm(v)} 追不上`);
    // 「这个月还要存」不跟着滑杆变：滑杆讲的是以后每个月放多少
    put("finV",fin?when:"存不够"); put("finS",fin?(vsDl||`期限 ${dl}`):"这个金额存不够");
    const wpWhen=i=>{ const amt=g.target*WPS[i].f; if(A.ser){ if(amt>=g.target-.5) return fin?when:"—"; const t=A.ser.findIndex(x=>x>=amt-.5); return t<0?"—":ymLabel(finYM(Math.max(1,t))); } const m=reachG(g,amt,g.saved,v,s.r); return isFinite(m)?ymLabel(finYM(m)):"—"; };
    ws.forEach(w=>{ w.el.textContent=wpWhen(w.i); w.el.classList.add("wiprev"); });
    ts.forEach(t=>{ const w=wpWhen(t.i), x=WPS[t.i]; t.el.innerHTML=`<b>${esc(x.s)} · ${rm(g.target*x.f)}</b><br>${w==="—"?w:"预计 "+w} · 还差 ${rm(g.target*x.f-g.saved)}`; });
    if(g3){ const pc=Math.min(100,g.saved/Math.max(1,g.target)*100), pr=atDl*100;
      if(pr>pc+.5){ g3.setAttribute("stroke-dasharray",((pr-pc)*RC/100).toFixed(2)+" "+RC.toFixed(2)); g3.setAttribute("transform",`rotate(${(-90+pc*3.6).toFixed(2)} 50 50)`); g3.style.stroke=pr>=99.5?"var(--good)":"var(--warn)"; g3.classList.add("on"); } else g3.classList.remove("on"); }
    $("#wiActs").hidden=false;
  };
  const bindPlan=()=>{ const b=$("#wiPlan"); if(b) b.onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.budget=0; save(); render(); offerUndo(`回到照计划：每月 ${rm(s.monthly)}`,snap,view); }; };
  bindPlan();
  rg.addEventListener("input",()=>{ fill(); preview(+rg.value); });
  $("#wiReset").onclick=()=>{ rg.value=WI.v0; fill(); restore(); rg.focus(); };
  $("#main").querySelectorAll("[data-wlev]").forEach(b=>b.onclick=()=>{ rg.value=b.dataset.wlev; fill(); preview(+rg.value); });
  $("#wiApply").onclick=()=>{ if(pv==null) return; const v=pv, snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.budget=v; save(); render(); offerUndo(`每月金额改成 ${rm(v)}`,snap,view); };
}
/* 救命的钱用掉了（或者存到一半就标记完成）：记一笔取出，搬回进行中，选几个月慢慢补回来，问要不要排回第一 */
function openEFUsed(g){ const low=g.saved<g.target, s0=stat(g), all=orderAll(), vis=visOrder(), first=vis[0]===g.id||!vis.length;
  const at0=vis.filter(id=>all.indexOf(id)<all.indexOf(g.id)).length; // 不排回第一的话，回到原来的位置
  modal({title:low?"把救命的钱补回来":"救命的钱用掉了",sub:"用得对，这就是它存在的原因。慢慢补回来就好。",form:"euForm",
    body:`<p class="cur">现在 <b>${rm(g.saved)}</b> / ${rm(g.target)}</p>
      <div class="field" id="fEU"><label for="euAmt">${low?"这次又用了多少？（没有就留空）":"用了多少？"}</label><div class="inp"><span>RM</span><input id="euAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="例如 5000"></div><div class="ferr"></div></div>
      <div class="field"><span class="flabel">几个月补回来？</span><div class="opts" id="euOpts"></div></div>
      ${first?"":`<label class="euchk"><input type="checkbox" id="euFirst" checked> 把它排回第一（Brader 建议：救命的钱排第一）</label>`}
      <div class="rkout" id="euOut" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="euNo">取消</button><button class="btn pri" type="submit" id="euOk">好，开始补回来</button>`,focus:"#euAmt",
    onMount:()=>{ let M=6; $("#euNo").onclick=closeSheet;
      const used=()=>{ const v=parseFloat($("#euAmt").value); return v>0?Math.min(v,g.saved):0; };
      // 每月要补多少：用存好之后的样子来算（和目标页面同一个算法），选项和下面的影响才会是同一个数字
      const tmpFor=(n,after)=>norm({id:"__ef",type:"emergency",name:g.name,target:g.target,saved:after,startAmt:after,start:today(),deadline:addMonthsYM(n),log:[],status:"active"});
      const paint=()=>{ const after=g.saved-used(), gap=g.target-after;
        $("#euOpts").innerHTML=[3,6,12].map(n=>{ const t=tmpFor(n,after); return `<button class="opt" type="button" data-eum="${n}" aria-pressed="${n===M}"><span class="radio" aria-hidden="true"></span><span style="min-width:0"><span class="nm">${n} 个月补满</span><span class="ds">${ymLabel(addMonthsYM(n))}</span></span><span class="rt">每月<b>${gap>0?rm(planM(t,stat(t))):"—"}</b></span></button>`; }).join("");
        $("#euOpts").querySelectorAll("[data-eum]").forEach(b=>b.onclick=()=>{ M=+b.dataset.eum; paint(); });
        if(gap<=0){ $("#euOut").innerHTML='<span class="dim">填用了多少，就能算每月要补多少。</span>'; return; }
        const tmp=tmpFor(M,after), fb=$("#euFirst");
        $("#euOut").innerHTML=rankImpact(tmp,first||(fb&&fb.checked)?0:at0); };
      $("#euAmt").addEventListener("input",()=>{ fieldErr("#fEU",""); paint(); }); if($("#euFirst")) $("#euFirst").onchange=paint; paint();
      $("#euForm").onsubmit=e=>{ e.preventDefault(); const r=readNum("#euAmt",{min:0}); let err=r.err||(r.v>g.saved+1e-9?`不能超过现在的 ${rm(g.saved)}`:"");
        if(!err&&!(r.v>0)&&!low) err="请输入用了多少"; fieldErr("#fEU",err); if(err){ $("#euAmt").focus(); return; }
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, v=r.v||0, toFirst=!!($("#euFirst")&&$("#euFirst").checked);
        if(v>0){ g.log.push({id:uid(),d:today(),a:-v,k:"add",n:"用掉了救命的钱"}); recomputeSaved(g); }
        // 从今天重新开始算：之前的记录当作起点，新的期限 = 选的月数
        if(g.status==="done") unRoll(g);
        g.status="active"; g.doneAt=null; g.budget=0; g.deadline=addMonthsYM(M); g.log.forEach(l=>{ l.base=true; }); g.start=today(); g.startAmt=g.saved;
        if(toFirst) insertAt(g.id,0);
        save(); closeSheet(); go("goal",g.id); offerUndo(`救命的钱回到进行中，${M} 个月补回来`,snap,view); };
    }});
}
// 已完成的目标移回进行中：期限过了就马上请他设新日期，不然会被当作过期，分不到钱
function unDone(g){ if(g.type==="emergency"){ openEFUsed(g); return; } const R=g.roll, who=unRoll(g); g.status="active"; g.doneAt=null; save();
  const back=who&&R?`，之前转给${who}的每月 ${rm(R.rest)} 收回来了`:"";
  if(deadlineDate(g.deadline)<new Date()){ toast("期限已过，请设一个新日期"+back,"info"); render(); openEdit(g); } else { toast("已移回进行中"+back); render(); } }
function resumeGoal(g){ g.status="active"; save(); if(deadlineDate(g.deadline)<new Date()){ toast("期限已过，请设一个新日期","info"); if(VIEW.page!=="goal"||VIEW.id!==g.id) go("goal",g.id); else render(); openEdit(g); } else { toast("已恢复，目标回到「进行中」"); if(VIEW.page==="goal") render(); else go("goal",g.id); } }
function confirmPause(g){ if(!g) return; confirmBox({title:"暂停这个目标？",text:`「${esc(g.name)}」`,sub:"暂停后不会算进每月要存的钱，也不会显示会晚。存了的钱和所有记录都会保留，随时可以恢复。",ok:"暂停目标",
  onOk:()=>{ g.status="paused"; g.pausedAt=today(); save(); toast("已暂停，在「目标」的「暂停」找得到"); render(); }}); }
// 删目标：里面还有钱，先问钱去哪里
function delGoal(g,to){ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, back=g.status==="done"?"done":g.status==="paused"?"paused":"goals"; let mv=0;
  if(to){ mv=Math.min(inAcct(g),r2(to.target-to.saved)); to.log.push({id:uid(),d:today(),a:mv,k:"add",n:`从「${g.name.length>40?g.name.slice(0,39)+"…":g.name}」转来`,mv:"m"+uid(),dl:g.id}); recomputeSaved(to); }
  const F0=flowNow(), R=rollPlan(g);
  GOALS=GOALS.filter(x=>x.id!==g.id); if(Array.isArray(S.order)) S.order=S.order.filter(x=>x!==g.id); applyRoll(R); save(); go(back);
  offerUndo("已删除「"+g.name+"」"+(mv>0?`，${rm(mv)} 转去「${to.name}」`:"")+(R?"。"+rollTxt(R,F0,flowNow()):""),snap,view); }
function confirmDelete(g){ const A=inAcct(g), L=g.status!=="done"&&A>=1?moveTargets(g):[]; if(!L.length) return confirmDel0(g);
  let to=L[0].id;
  modal({title:"删除目标",sub:esc(g.name),
    body:`<p class="ctext">里面的 <b>${rm(A)}</b> 去哪里？</p><div class="opts" id="dmOpts"></div><p class="sub" id="dmOut" style="margin:12px 0 0" aria-live="polite"></p><p class="sub" style="margin:8px 0 0">目标和它的 ${g.log.length} 笔存款记录都会一起删除。删除后 5 秒内可以撤销。</p>`,
    foot:`<button class="btn ghost" type="button" id="dmNo">取消</button><button class="btn danger" type="button" id="dmYes">删除</button>`,focus:"#dmNo",
    onMount:()=>{ $("#dmNo").onclick=closeSheet;
      const paint=()=>{ $("#dmOpts").innerHTML=L.map(x=>`<button class="opt" type="button" data-dm="${esc(x.id)}" aria-pressed="${x.id===to}"><span class="radio" aria-hidden="true"></span><span style="min-width:0"><span class="nm">转去 ${icon(x)} ${esc(x.name)}</span></span><span class="rt">还差<b>${rm(x.target-x.saved)}</b></span></button>`).join("")+`<button class="opt" type="button" data-dm="" aria-pressed="${!to}"><span class="radio" aria-hidden="true"></span><span style="min-width:0"><span class="nm">拿回自己用，或者已经花掉了</span></span><span class="rt"></span></button>`;
        $("#dmOpts").querySelectorAll("[data-dm]").forEach(b=>b.onclick=()=>{ to=b.dataset.dm; paint(); const x=$("#dmOpts [aria-pressed=true]"); if(x) x.focus(); });
        const x=GOALS.find(y=>y.id===to), room=x?r2(x.target-x.saved):0; $("#dmOut").textContent=x?A>room+.005?`转 ${rm(room)} 就存满「${x.name}」了，剩下的 ${rm(A-room)} 拿回自己用。`:`「${x.name}」${rm(x.saved)} → ${rm(x.saved+A)}`:""; };
      paint(); $("#dmYes").onclick=()=>{ const x=GOALS.find(y=>y.id===to)||null; closeSheet(); delGoal(g,x); }; }}); }
function confirmDel0(g){ confirmBox({title:"删除目标",text:"确定要删除这个目标吗？",sub:`「${esc(g.name)}」和它的 ${g.log.length} 笔存款记录都会一起删除。删除后 5 秒内可以撤销。`,ok:"删除",danger:true,
  onOk:()=>delGoal(g,null)}); }

/* ================= 问 Brader：「理财随便问」的回答方法 =================
   只搬回答的部分：没有开场白、念问题、学习大会 CTA、片尾、小红书标题和封面。
   每题同一个套路（照「理财随便问 · 风格补充」）：接住问题 → 一个工具（公式 / 对照表 / 两个选择比一比）
   → 用你的数字现场算一遍 → 看你的情况（最多一个分叉）→ 把想法翻过来 → 「所以……」一句照做的结论。
   回报假设：股票长期 10%、通胀调整后 7%、FD 3%、EPF 5.5%、通胀 4%（都是假设情景，不是保证）。 */
const nice=v=>{ const a=Math.abs(v), s=a>=1e5?1000:a>=1e4?100:a>=1000?10:1; return Math.round(v/s)*s; };
const B=(v,a)=>`<b class="n">${rm(a?nice(v):v)}</b>`;          // a: 投资、通胀推算出来的数字，取个整数（前面写「大约」）
const KB=(v,a)=>`<b class="n kn">${rm(a?nice(v):v)}</b>`;      // 这一题最要记住的数字
const pc=v=>Math.round(v*100)+"%";
const PB=v=>`<b class="n">${pc(v)}</b>`;
// 第 15 轮：三栏以上的表格，另外画一份「一行一张卡」（窄画面才显示，CSS 切换）。o.bar = 哪一栏加横条（那一栏都是 RMx 才画），o.tag = 亮起那张的小牌
const tCards=(head,rows,hl,o)=>{ o=o||{}; const num=x=>{ const t=String(x).replace(/<[^>]+>/g,"").trim(), d=t.startsWith(CUR_SYM)?t.slice(CUR_SYM.length):""; return /^[\d,.]+$/.test(d)?parseFloat(d.replace(/,/g,"")):null; };
  const bc=o.bar!=null&&rows.every(r=>num(r[o.bar])!=null)?o.bar:null, mx=bc!=null?Math.max(...rows.map(r=>num(r[bc]))):0;
  return `<div class="tcards" role="list">${rows.map((r,i)=>{ const m=String(r[0]).match(/^(.+?)（([^（）]+)）$/), t=m?m[1]:r[0];
    return `<div class="tcard${i===hl?" hl":""}" role="listitem"><div class="tch"><b>${t}</b>${i===hl&&o.tag?`<span class="ttag">${o.tag}</span>`:""}</div>${m?`<small>${m[2]}</small>`:""}<dl>${r.slice(1).map((x,j)=>{ const c=j+1, bar=c===bc&&mx>0;
      return `<div${bar?' class="tbr"':""}><dt>${head[c]}</dt><dd>${bar?`<span class="tcbar" aria-hidden="true"><i style="width:${(num(x)/mx*100).toFixed(1)}%"></i></span>`:""}<b>${bar?(String(x).startsWith(CUR_SYM)?'<span class="rmh">'+CUR_SYM+'</span>'+String(x).slice(CUR_SYM.length):x):x}</b></dd></div>`; }).join("")}</dl></div>`; }).join("")}</div>`; };
const tTable=(head,rows,hl,o)=>`<div class="tscroll${head.length>=3?" tcw":""}"><table class="ttab"><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r,i)=>`<tr${i===hl?' class="hl"':""}>${r.map(x=>`<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`+(head.length>=3?tCards(head,rows,hl,o):"");
const tSteps=(a,hl)=>`<ol class="tsteps">${a.map((x,i)=>`<li${i===hl?' class="hl"':""}>${x}</li>`).join("")}</ol>`;
const tFml=s=>`<div class="fml">${s}</div>`;
const tNote=s=>`<p class="tnote">${s}</p>`;
const magicMul=last=>{ const q=(1+INFL)/1.06; return (1-Math.pow(q,last))/(1-q); };   // 跟「退休」目标同一个 Magic Number：6% 回报、4% 通胀
const payoffN=(b,mi,pay)=>pay<=b*mi?Infinity:mi===0?Math.ceil(b/pay):Math.ceil(-Math.log(1-mi*b/pay)/Math.log(1+mi));
const askCardBal=()=>Math.round(liveDebts().filter(d=>d.kind==="card").reduce((a,d)=>a+(d.bal||0),0));   // 还债计划里的信用卡欠款
const lpmt=(L,r,n)=>n<=0?L:r===0?L/n:L*r/(1-Math.pow(1+r,-n));   // 贷款每个月要还多少（按剩下的本金算）
function askCtx(id){   // id：这一题有没有用你问题里的数字（ASKX）换掉收入、开销、月供、年龄
  const ox=(id&&ASKX[id])||{}, hasI=S.income>0||ox.I>0, hasE=S.expense>0||ox.E>0, I=ox.I>0?ox.I:S.income>0?S.income:5000, E=ox.E>0?ox.E:S.expense>0?S.expense:Math.round(I*.7/100)*100, D=ox.D!=null?ox.D:(S.debt||0), A=ox.A||S.age||30;
  // 每月还债叫什么：看还债计划里债的种类（问题里自己打的数字照旧叫贷款月供）
  const LD=ox.D!=null?[]:liveDebts(), nC=LD.filter(d=>d.kind==="card").length, DL=!LD.length||!nC?"贷款月供":nC===LD.length?"信用卡最低还款":"每月还债", DS=DL==="贷款月供"?"月供":DL;
  const efGoals=GOALS.filter(g=>g.type==="emergency"&&g.status!=="paused"), efSaved=efGoals.reduce((a,g)=>a+g.saved,0), efM=efMonths(Object.assign({},S,{income:I}));
  return {hasI,hasE,I,E,D,DL,DS,A,sur:I-E,efGoals,efSaved,efM,efNeed:E*efM};
}
let ASKMORE=false, ASKUSE=false; // ASKUSE：手机「用到的资料」打开了没有 // 类别小按钮：平常只放前 5 个，按「更多类别」才全部出来
const ASK_CATS=[["all","全部"],["save","存钱"],["flow","现金流"],["debt","负债"],["inv","投资"],["spend","花钱"],["carhouse","买车买房"],["retire","退休"],["family","家庭"],["prot","保险税务"],["plan","财务目标"],["legacy","传承"]];
const ASK_CAT_NAME=Object.fromEntries(ASK_CATS);
// needs: I = 要用净收入、E = 要用开销；没填就先用例子算，答案最上面会老实讲
const ASK=[
{id:"ef",cat:"save",needs:"IE",q:"我的救命的钱要存多少？要放在哪里？",kw:"紧急存款 紧急 备用金 救命钱 emergency fund EF 存多少 放哪里 MMF",rel:["layoff","card","start"],
 ans:c=>{ const hl=S.job==="biz"||S.job==="pre"?2:c.I<5000?0:1, who=["打工、净收入 RM5,000 以下","打工、净收入 RM5,000 以上","自己做生意或准备创业"][hl], gap=Math.max(0,c.efNeed-c.efSaved);
  const fill=n=>c.sur>0?`把每月盈余 ${B(c.sur)} 先放这里，大约 ${durTxt(Math.ceil(n/c.sur))}就存够。`:"你现在每个月没有盈余，要先处理现金流。";
  return {open:"先不要看薪水，看你每个月花多少。救命的钱是按开销算的，不是按薪水算的。",
   tool:{t:"对照表：要存几个月的开销",h:tTable(["你的情况","存几个月"],[["打工、净收入 RM5,000 以下","3 个月"],["打工、净收入 RM5,000 以上","6 个月"],["自己做生意或准备创业","12 个月"]],hl)},
   calc:[`你每个月开销 ${B(c.E)}，属于「${who}」，所以要 ${rm(c.E)} × ${c.efM} = ${KB(c.efNeed)}。一个月的开销放 savings account，车坏了、生病了马上提得到；其余的放 MMF，一两天就拿得到，利息大约 3% 到 4%。`],
   fork:c.efGoals.length?(gap<=0?`你已经存了 ${B(c.efSaved)}，够了。存够了就停，多出来的拿去投资。`:`你已经存了 ${B(c.efSaved)}，还差 ${B(gap)}。${fill(gap)}`)
     :`如果你户口里已经有一些存款，先把它算进去，只存差的那部分。如果一块钱都还没有：${fill(c.efNeed)}`,
   re:"很多人以为这笔钱越多越安全。其实 EF 不是讲越多越好，存够了还一直放，就会迟迟都不能投资，错过复利。",
   so:`所以，先存够 ${rm(c.efNeed)}：一个月放银行，其余放 MMF，千万不要放 EPF、储蓄保险或股票。`,
   acts:c.efGoals.length?[{l:"查看我的救命的钱",f:()=>go("goal",c.efGoals[0].id)}]:[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd("存够救命的钱")}]}; }},
{id:"split",cat:"flow",needs:"IE",q:"我的薪水应该怎么分配？",kw:"分配 薪水 预算 比例 50/20/30 储蓄率 存多少 budget 先付钱给自己",rel:["nosave","raise","order"],
 ans:c=>{ const sv=c.I-c.E, sr=Math.max(0,sv)/c.I;
  return {open:"其实分配没有一个标准答案，每个家庭都不一样。不过我会先抓一个比例做参考。",
   tool:{t:"参考比例：50 / 20 / 30",h:tTable(["用在哪里","比例","以你的净收入 "+rm(c.I)],[["固定开销（房、车、账单）","50%",rm(c.I*.5)],["储蓄 + 投资（10% 退休、10% 短期目标）","至少 20%",rm(c.I*.2)],["不固定开销（吃喝玩乐）","30%",rm(c.I*.3)]],1)},
   calc:[`你现在每个月开销 ${B(c.E)}，剩下 ${B(Math.max(0,sv))}，储蓄率是 ${PB(sr)}。`],
   fork:sv<=0?"你现在花的比赚的多，现金流是 negative。先不要谈比例，先 cut 最大的开销（房子、车每月的分期 installment）。"
     :sr<.2?`还差 ${B(c.I*.2-sv)} 才到 20%。要省，先从最大的开销开始，不是先 cut 咖啡。`:"已经超过 20% 了，做得很好。接下来的重点不是存多少，而是 set 成自动。",
   re:"很多人是花完了、看到户口有剩才存，这就是没有强制性的储蓄方案。要倒过来：一拿到薪水，先付钱给未来的自己，剩下的钱才去分配开销。",
   so:`所以，发薪水那天，先把 ${rm(sr>=.2?sv:c.I*.2)} 自动转去储蓄和投资，剩下的才拿来花。`,
   acts:[{l:"看我的现金流分配",f:()=>go("overview")}]}; }},
{id:"nosave",cat:"flow",needs:"IE",q:"我每个月都存不到钱，问题出在哪里？",kw:"存不到钱 月光 没钱 省钱 开销 cut 花太多 大开销 starbucks 咖啡",rel:["split","dsr","card"],
 ans:c=>{ const ex=c.E/c.I, dr=c.D/c.I;
  return {open:"先分清楚，是收入真的不够，还是钱花在了大开销上。",
   tool:{t:"两个选择比一比：省小钱 vs 省大钱",h:tTable(["做法","每个月省"],[["一天少喝一杯 Starbucks","大约 RM300"],["RM2,500 的房 + RM1,800 的车，换成 RM1,500 的 condo + RM1,000 的车","RM1,800"]],1)},
   calc:[`你的开销是净收入的 ${PB(ex)}。Brader 的标准是不超过 85%，${ex>.85?"你已经超过了":"你还在范围里面"}。`],
   fork:c.D>0?`你的${c.DL} ${B(c.D)}，就占了净收入 ${PB(dr)}。最大的开销通常就是贷款：没收入的时候，吃的可以便宜一点，玩少一点，但是 loan 是不能 cut 的。${dr>.35?"超过 35% 了，先不要再借，可以考虑转分期（installment）或做债务规划。":""}`
     :`你没有填贷款月供，那就看开销里最大的两项，一般是住和交通。大开销就是超过月薪 10% 的东西，以你的收入是 ${B(c.I*.1)} 以上的项目。`,
   re:"一天一杯 Starbucks，放 10% 二十五年大约 400k。但是我的爸爸妈妈也没有喝 Starbucks，为什么他们没有跑车？因为钱花在其他地方了。",
   so:"所以，先把超过月薪 10% 的大开销找出来 cut；大的 cut 完还不够，才 cut 咖啡。",
   acts:[{l:"更新我的开销",f:openProfile}]}; }},
{id:"100k",cat:"save",needs:"IE",q:"我要多久才能存到第一个 RM100,000？",kw:"第一个 100k 十万 100,000 多久 存钱 雪球",rel:["million","start","split"],
 params:[{k:"pv",l:"现在已经存了",u:"RM",d:()=>0},{k:"m",l:"每个月可以存",u:"RM",d:c=>Math.max(10,Math.round((c.sur>0?c.sur:c.I*.2)/10)*10)}],
 ans:(c,P)=>{ const pv=P.pv, m=P.m, nI=m>0?monthsToReach(1e5,pv,m,mrate(.07)):Infinity, nF=m>0?monthsToReach(1e5,pv,m,mrate(.03)):Infinity, can=pv<1e5&&isFinite(nI);
  return {open:"第一个 100k 是最难的，就好像滚一个小雪球，一开始推的那一段路是最辛苦的。但一旦突破，后面的钱会越来越容易赚。",
   tool:{t:"对照表：每年存 RM10,000、通胀调整后 7%",h:tTable(["里程碑","要多久"],[["第一个 100k","7.84 年"],["第二个 100k","5.1 年"],["第三个 100k","3.78 年"],["900k 到一百万","1.35 年"]],0)},
   calc:pv>=1e5?[`你已经有 ${B(pv)}，第一个 100k 已经过了，最难的一段走完了，后面会越来越快。`]:m<=0?["每个月要先存得到钱，才算得出要多久。先看「我每个月都存不到钱」那一题。"]
     :[`你现在有 ${B(pv)}，每个月存 ${B(m)}。拿去投资（通胀调整后 7%），大约 <b class="n kn">${durTxt(nI)}</b>就到 100k；只放 FD（3%），要 ${durTxt(nF)}。`],
   re:"当你存到 100k，你其实已经走完了四分之一的百万富翁之路。",
   so:"所以，第一个 100k 还没存到之前，忍一忍，不要花在奢侈品，钱也不要只放银行。",
   acts:can?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd("存第一个 RM100k",{name:"第一个 RM100k",target:1e5,months:nI,saved:pv,how:"问 Brader 算的：照你每个月存的钱，通胀调整后 7%"})}]:[]}; }},
{id:"flexi",cat:"inv",needs:"",q:"我有闲钱，应该多还房贷，还是拿去投资？",kw:"房贷 flexi 多还 提早还 闲钱 投资 mortgage 利息 早还",rel:["start","fear","million"],
 params:[{k:"m",l:"每个月多出来的钱",u:"RM",d:()=>500,min:1},{k:"r",l:"房贷利率",u:"%",d:()=>3.8,max:15,step:.05}],
 ans:(c,P)=>{ const m=P.m, r=P.r/100, n=120, save=fv(0,m,mrate(r),n)-m*n, inv=fv(0,m,mrate(.10),n)-m*n, hi=r>=.06;
  return {open:"多还房贷，其实也是一种投资。",
   tool:{t:`两个选择比一比：每月多 ${rm(m)}，放十年`,h:tTable(["放哪里","等于拿到的回报","十年多出来"],[["多还房贷（flexi 户口）",`${P.r}%，包赚`,rm(nice(save))],["投资 S&P 500","长期大约 10%，不是包赚",rm(nice(inv))]],hi?0:1)},
   calc:[`你把钱放进 flexi 房贷户口，就等于抵消了 ${P.r}% 的利息。每月 ${B(m)} 放十年，大约省 ${B(save,1)} 的利息；拿去投资，假设长期回报 10%，大约赚 ${B(inv,1)}${save>0?`，差不多是 ${(inv/save).toFixed(1)} 倍`:""}。`],
   fork:hi?`你的房贷利率有 ${P.r}%，6% 以上就难决定了。丢房贷等于拿一个没风险、流动性高的回报，也 OK。`
     :`你可能会反驳说：「投资不是包赚的，放房贷肯定百分百省钱。」是的，的确是这样。所以救命的钱，或者一两年内要用的钱，放 flexi 很合理${efFull()?"":"，你的救命的钱还没存满，这部分先放 flexi 也可以"}；长期的钱就不一样了。`,
   re:"安全感不是来自没有债务，有流动性才是真正的安全感。别把还清房贷当成一个成就。",
   so:hi?"所以，房贷利率 6% 以上，多还房贷也是好选择；低过 6% 的话，继续供最低数额，多余的钱拿去投资。":"所以，房贷利率低过 6%，继续供最低数额就好：短期要用的钱放 flexi，长期的钱拿去投资。",
   acts:[]}; }},
{id:"card",cat:"debt",needs:"IE",q:"我有卡债，应该先还债，还是先存钱？",kw:"卡债 信用卡 credit card 还债 personal loan BNPL 利息 18% AKPK 先还",rel:["ef","dsr","nosave"],
 params:[{k:"b",l:"卡债还欠",u:"RM",d:()=>5000,min:1},{k:"r",l:"卡债利率（一年）",u:"%",d:()=>18,max:40,step:.5}],
 ans:(c,P)=>{ const b=P.b, r=P.r/100, need=c.E*Math.min(c.efM,6), gap=Math.max(0,need-c.efSaved), pay=c.sur, n=payoffN(b,r/12,pay), ok=isFinite(n);
  return {open:"这一题我的答案很清楚：顺序不能乱。",
   tool:{t:"Brader 的顺序（理财九大阶梯第 1、2 步）",h:tSteps(["先存满 3 到 6 个月开销的救命钱","还清超过 8% 利息的债：信用卡、personal loan、BNPL","才开始投资"],gap>0?0:1)},
   calc:[`卡债 ${B(b)}、利息 ${P.r}%，一年光利息就要 ${B(b*r)}。投资长期只赚 8% 到 10%，根本抵消不了。`],
   fork:!ok?"你现在每个月的盈余，连利息都还不够。还不起的话，先探索分期：转 installment 或 balance transfer；真的逼不得已，才找 AKPK。"
     :gap>0?`你的救命的钱还差 ${B(gap)}，先存满它，再用每月盈余 ${B(pay)} 还卡债，大约 ${durTxt(n)}就还清。不然一有紧急状况又要刷卡应急，回到原点，卡债永远都还不完。`
     :`你的救命的钱已经够了，现在每月盈余 ${B(pay)} 全部拿去还，大约 ${durTxt(n)}就还清。`,
   re:"任何超过 8% 利息的债务，都是你的头号敌人。房贷、车贷 3% 到 6% 不用急着还，卡债才是要先处理的。",
   so:"所以，先存满救命的钱，再用全部盈余清掉卡债；还清之前，其他的投资计划先暂停。",
   acts:c.efGoals.length?[]:[{l:"先建立救命的钱",pri:1,f:()=>openAdd("存够救命的钱")}]}; }},
{id:"dsr",cat:"debt",needs:"I",q:"我的贷款月供会不会太多？",kw:"DSR 贷款 月供 installment 借太多 债务 比率 银行 批",rel:["car","house","nosave"],
 ans:c=>{ const dr=c.D/c.I, cap=c.I*.35, room=cap-c.D;
  return {open:"月供多不多，不是看银行批不批，是看一个比率：DSR。",
   tool:{t:"公式：DSR = 每月所有贷款月供 ÷ 净收入",h:tTable(["DSR","Brader 的看法"],[["35% 以下","健康"],["35% 到 60%","先不要再借，买车买房延后"],["60% 以上","基本上很难做规划了"]],dr<=.35?0:dr<=.6?1:2)},
   calc:[c.D>0?`你的${c.DL} ${B(c.D)} ÷ 净收入 ${B(c.I)} = ${PB(dr)}。`:"你在「我的资料」填的贷款月供是 0，DSR 就是 0%。如果你其实有车贷、房贷、PTPTN，先填进去再看。"],
   fork:c.D<=0?"":room>=0?`你离 35% 的上限 ${B(cap)}，还有 ${B(room)} 的空间。这不是叫你借满，是让你知道最多到哪里。`:`你超过 35% 的上限 ${B(cap)} 有 ${B(-room)}。这时候不要再借，先把钱用来减少债务，或者想办法提高收入，让 DSR 慢慢降下来。`,
   re:"银行可以接受到 60%，甚至 80%。但是银行只会算你供不供得起，不会理你还了贷款过后，到底还有没有钱存下来过好日子。我们能不能供得起，这个责任不能交给银行。",
   so:`所以，自住的房、自己驾的车，所有月供加起来不要超过净收入 35%，也就是 ${rm(cap)}。`,
   acts:c.D>0?[]:[{l:"填贷款月供",f:openProfile}]}; }},
{id:"car",cat:"carhouse",needs:"I",q:"以我的收入，可以买多少钱的车？",kw:"买车 车 car 车价 车贷 首期 1/15/35 换车 myvi proton",rel:["carhouse","dsr","house"],
 ans:c=>{ const yr=c.I*12, T=carTier(c.I), ti=CAR_TIERS.indexOf(T), capM=Math.min(c.I*.15,c.I*.35-c.D);
  const byLoan=capM>0?capM*T.yrs*12/(1+CAR_LOAN_RATE*T.yrs)/(1-T.dp):0, max=Math.floor(Math.max(0,Math.min(yr,byLoan))/1000)*1000;
  const mon=max*(1-T.dp)*(1+CAR_LOAN_RATE*T.yrs)/(T.yrs*12), blocked=c.I*.35-c.D<c.I*.15;
  return {open:"买车不要先问「每个月供得起多少」，要先问「车价应该多少」。",
   tool:{t:"Brader 的 1/15/35，再按年收入选首期和年期",h:tSteps(["车价不超过一年收入","车贷月供不超过净收入 15%","所有贷款月供加起来不超过净收入 35%"])+tTable(["年收入","首期","最多供"],[["RM60,000 以下（B40）","10%","9 年"],["RM60,000 到 RM120,000（M40）","15%","7 年"],["RM120,000 到 RM200,000（T20）","20%","5 年"],["RM200,000 以上","30%","5 年"]],ti)},
   calc:max>0?[`你一年收入 ${B(yr)}，属于 ${T.lb}：首期 ${pc(T.dp)}、最多供 ${T.yrs} 年。三关都过的话，车价最多 ${KB(max)}，首期 ${B(max*T.dp)}，月供大约 ${B(mon,1)}（年利 3%）。`]
     :[`你现有的${c.DS} ${B(c.D)}，已经用掉净收入 ${PB(c.D/c.I)}，再加车贷就超过 35%。`],
   fork:max<=0?"这时候你应该做的是延迟你的消费欲望，先把现有的贷款减下来。":blocked?`你现有的${c.DS} ${B(c.D)} 让第三关先卡住，所以车价要比一年收入低。这时候你应该做的是延迟你的消费欲望。`:T.yrs===9?"理想是供五年。收入低、车价也低过年薪的，最多九年可以接受；车价超出法则的，拉长年期就是错。":T.yrs>5?`理想是供五年，你这个收入最多不要超过 ${T.yrs} 年。车价超出法则的，拉长年期就是错。`:"",
   re:"车行常用的一个手段，就是把贷款期限拉长，让月供看起来比较便宜，让你过度消费。而且新车一落地马上掉 20%，第五年只剩一半。",
   so:max>0?`所以，以你现在的收入，车价不要超过 ${rm(max)}，首期放 ${pc(T.dp)}，打算驾七到十年才换。`:"所以，现在先不要买车，等所有月供降到净收入 35% 以下再说。",
   acts:max>0?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd(`两年后换 RM${Math.round(max/1000)}k 的车`)}]:[]}; }},
{id:"house",cat:"carhouse",needs:"I",q:"以我的收入，买得起多少钱的房子？",kw:"买房 房子 房价 房贷 首期 5/30/35 condo 买得起 银行批",rel:["rent","carhouse","dsr"],
 ans:c=>{ const yr=c.I*12, p5=yr*5, capM=Math.min(c.I*.3,c.I*.35-c.D), toP=m=>m>0?m/HOUSE_PMT_PER_100K*100000/HOUSE_LOAN_PCT:0;
  const byLoan=toP(capM), max=Math.floor(Math.max(0,Math.min(p5,byLoan))/10000)*10000, bank=Math.floor(toP(c.I*.6-c.D)/10000)*10000;
  return {open:"先讲清楚：借得到和买得起，是两件不一样的事情。",
   tool:{t:"Brader 的 5/30/35/20",h:tSteps(["房价不超过年收入五倍","房贷不超过净收入 30%","所有贷款月供加起来不超过净收入 35%","首期和律师费之外，另外准备房价 20%（装修、突发开销）"])+tNote("以四厘、三十年、贷房价 90% 算，每 RM100,000 房贷月供大约 RM475。")},
   calc:max>0?[`你一年收入 ${B(yr)}，先卡住你的是${p5<=byLoan?"第一关（年收入五倍）":"月供那两关"}，房价上限大约是 ${KB(max)}。首期 10% 是 ${B(max*.1)}，另外再准备 20%，也就是 ${B(max*.2)}。`]
     :[`你现有的${c.DS} ${B(c.D)}，已经用掉净收入 ${PB(c.D/c.I)}，再加房贷就超过 35%。`],
   fork:bank>max?`如果你去问银行，银行用 60% 算 DSR，可能批你到 ${B(bank)}。`:"",
   re:"银行批的数额，是银行愿意承担的最高风险。银行只会算你供不供得起，不会理你还了房贷过后，到底还有没有钱存下来过好日子。",
   so:max>0?`所以，房价不要超过 ${rm(max)}；不够买喜欢的房也不必急，不用怕有钱买不到房，40 岁都不迟。`:"所以，现在先不要买房，先把现有的贷款减下来。",
   acts:max>0?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd(`五年后买 RM${Math.round(max/1000)}k 的房`)}]:[]}; }},
{id:"rent",cat:"carhouse",needs:"",q:"租房还是买房，哪一个比较划算？",kw:"租房 买房 租金 7% 法则 划算 rent 帮别人供房",rel:["house","carhouse","flexi"],
 params:[{k:"p",l:"房价",u:"RM",d:()=>500000,min:1},{k:"rent",l:"同区同类型的月租",u:"RM",d:()=>1800}],
 ans:(c,P)=>{ const yrc=P.p*.07, mo=yrc/12, buy=P.rent>=mo;
  return {open:"老一辈说：「租房只是帮别人供房。」真的是这样吗？用一个很简单的算式就知道。",
   tool:{t:"7% 法则：房价 × 7% = 一年的拥有成本",h:tTable(["拥有成本包括","大约"],[["维修","1.5%"],["管理费和 property tax","1%"],["资金成本（首期失去的投资机会 + 银行利息）","4.5%"]],-1)},
   calc:[`${rm(P.p)} × 7% = 每年 ${B(yrc)}，大约每个月 ${KB(mo,1)}。同区的租金是 ${B(P.rent)}，${buy?"比这个高，买比较划算":"低过这个，租比较划算"}。`],
   fork:"还有一个问题要先问自己：你打算住多久？少过十年，买房的进场成本很难赚回来。",
   re:"这些钱付出去就永远拿不回来。千万别把自己要住的房子当作是资产，它是债务；屋子是目标，不是人生资格证。",
   so:buy?`所以，租金比 ${rm(nice(mo))} 高，买比较划算，但还是要先过 5/30/35 这一关。`:`所以，租金低过 ${rm(nice(mo))}，租比较划算；不用怕有钱买不到房，40 岁都不迟。`,
   acts:buy?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd(`五年后买 RM${Math.round(P.p/1000)}k 的房`)}]:[]}; }},
{id:"carhouse",cat:"carhouse",needs:"I",q:"我应该先买车，还是先买房？",kw:"先买车 先买房 车 房 同时 顺序 车贷 房贷",rel:["car","house","dsr"],
 ans:c=>{ const car=c.I*.15, house=c.I*.3, both=(car+house+c.D)/c.I;
  return {open:"从专业理财规划的角度来说，先买车，但前提是你不能买太贵的车。",
   tool:{t:"两个选择比一比",h:tTable(["做法","结果"],[["同时供车贷和房贷","DSR 很容易超过 35%"],["先买车、供五年，供完才买房","不用同时背两个贷款"]],1)},
   calc:[`以你的净收入 ${B(c.I)}：车贷照 15% 是 ${B(car)}，房贷照 30% 是 ${B(house)}${c.D>0?`，加上现有的${c.DS} ${B(c.D)}`:""}。同时供的话，DSR 就到 ${PB(both)}，超过 35%。`],
   fork:`很多年轻人用「能负担多少分期月供（installment）」来选车，结果买了太贵的车。最好的规划：先买一辆低过年薪（${rm(c.I*12)}）的车，供五年。`,
   re:"不需要把「三十岁之前一定要有车有房」当成财务目标。这一步棋走错，代价可能是做十多二十年的房奴、车奴。",
   so:"所以，先买一辆不贵的车，供完了才买房，这样就不需要同时供车贷和房贷。",
   acts:[]}; }},
{id:"retire",cat:"retire",needs:"",q:"我想早一点退休，要存多少钱才够？",kw:"退休 retire 退休金 magic number 4% 法则 财务自由 几岁退休 提早退休",rel:["epf","million","start"],
 params:[{k:"ra",l:"想几岁退休",u:"岁",d:()=>60,min:20,max:79,step:1},{k:"sp",l:"退休后每月花（今天的钱）",u:"RM",d:c=>c.hasE?Math.round(c.E/100)*100:4000,min:1}],
 ans:(c,P)=>{ const ra=P.ra, yrs=ra-c.A, last=80-ra, mul=magicMul(last), fut=P.sp*Math.pow(1+INFL,Math.max(0,yrs)), need=fut*12*mul, mon=yrs>0?pmtFor(need,0,mrate(.10),yrs*12):0;
  return {open:"退休要多少钱，不是看别人，是看你自己退休后每个月要花多少。",
   tool:{t:"公式：年开销 ÷ Magic Number = 退休需要的钱",h:tFml("年开销 ÷ Magic Number = 退休需要的钱")+tNote("Magic Number 看你要撑多少年：撑三十三年用 4%（6% 回报、4% 通胀），只要撑二十年用 6%。比如说每月花 RM5,000，一年 RM60,000 ÷ 4% = RM1.5 million。")},
   calc:yrs<=0?[`你今年 ${c.A} 岁，已经到了这个年龄。把上面的退休年龄改大一点再算。`]
     :[`你今年 ${c.A} 岁，想 ${ra} 岁退休、花到 80 岁，要撑 ${last} 年。今天每月 ${rm(P.sp)}，加了通胀，到时是每月 ${B(fut,1)}。一年 ${rm(nice(fut*12))} ÷ ${+(100/mul).toFixed(1)}% = 大约 ${KB(need,1)}。`,`从今天开始，每个月投资 ${B(mon,1)}（假设回报 10%），${yrs} 年后就到这个数字。`],
   fork:"这还没有减掉 EPF。EPF 到时会有的钱，可以抵掉一部分，看「光靠 EPF 够我退休吗」那一题。",
   re:"你是很难靠存钱的方式去累积到这笔钱的，你一定要靠投资。",
   so:"所以，先算出你自己的数字，减掉 EPF 到时会有的钱，差额每个月自动投资。",
   acts:yrs>0?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd(`${ra}岁退休 每月花 RM${P.sp}`)}]:[]}; }},
{id:"epf",cat:"retire",needs:"I",q:"光靠 EPF，够我退休吗？",kw:"EPF KWSP 公积金 够不够 退休 缺口 shortfall i-akaun",rel:["retire","start","million"],
 params:[{k:"bal",l:"EPF 现在有",u:"RM",d:()=>0},{k:"gross",l:"月薪（扣 EPF 之前）",u:"RM",d:c=>Math.round(c.I/.8/100)*100,min:1,hint:"先用净收入粗估，可以改"},{k:"sp",l:"退休后每月花（今天的钱）",u:"RM",d:c=>c.hasE?Math.round(c.E/100)*100:4000,min:1}],
 ans:(c,P)=>{ const yrs=60-c.A, n=Math.max(0,yrs)*12, epf=fv(P.bal,P.gross*.23,mrate(.055),n), need=P.sp*Math.pow(1+INFL,Math.max(0,yrs))*12*magicMul(20), gap=Math.max(0,need-epf), mon=n>0?pmtFor(gap,0,mrate(.10),n):0, ten=c.I*.1;
  return {open:"EPF 是我们退休的基础，但是光靠 EPF 是不够的。我们分三步来算。",
   tool:{t:"公式：需要多少 − EPF 会有多少 = 还差多少",h:tFml("退休需要的钱 − EPF 到时会有的钱 = 退休缺口")},
   calc:yrs<=0?[`你今年 ${c.A} 岁，已经过了 60 岁。这一题是给还在工作、还在供 EPF 的人算的。`]
     :[`60 岁退休、花到 80 岁，每月花今天的 ${rm(P.sp)}，大约要 ${B(need,1)}。`,`EPF 现在 ${rm(P.bal)}，月薪 ${rm(P.gross)}，每月供 23%（11% + 12%），5.5% 回报，用薪水不加的保守算法，${yrs} 年后大约有 ${B(epf,1)}。`,
       gap>0?`还差 ${KB(gap,1)}，每个月要另外投资 ${B(mon,1)}（假设回报 10%）。`:"EPF 就够了。"],
   fork:"而且这还是最理想的情况：从来没丢工作、老板每个月都有供、中途没有提出来。",
   re:"很多人以为有 EPF 就够了。EPF 是 balanced portfolio，只能稳稳赚 5% 到 6%，因为它服务几百万人，不能大起大落；你离退休还有很多年，应该把长期回报拉高。",
   so:gap>0?`所以，每个月额外抽薪水 10%（${rm(ten)}）做退休投资，从 ETF 开始${mon>ten?`；你要的是 ${rm(nice(mon))}，比 10% 多，每次加薪就把一半加进去`:""}。`:"所以，继续让 EPF 帮你存，多出来的钱再去投资，退休会过得更舒服。",
   acts:yrs>0&&gap>0?[{l:"把缺口变成目标",pri:1,goal:1,f:()=>openAdd(`60岁退休 每月花 RM${P.sp}`,{name:"退休缺口",target:gap,how:"问 Brader 算的：退休需要的钱，减掉 EPF 到时大约会有的钱"})}]:[]}; }},
{id:"edu",cat:"family",needs:"",q:"孩子的大学教育金，我要存多少？",kw:"孩子 教育金 大学 学费 读书 SSPN 留学 小孩",rel:["retire","tax","couple"],
 params:[{k:"age",l:"孩子现在几岁",u:"岁",d:()=>5,max:18,step:1},{k:"per",l:"一年学费和生活费（今天的钱）",u:"RM",d:()=>50000,min:1},{k:"yrs",l:"读几年",u:"年",d:()=>4,min:1,max:8,step:1}],
 ans:(c,P)=>{ const wait=Math.max(1,19-P.age); let tot=0; for(let i=0;i<P.yrs;i++) tot+=P.per*Math.pow(1+INFL,wait+i);
  const n=wait*12, now=pmtFor(tot,0,mrate(.10),n), late=wait>5?pmtFor(tot,0,mrate(.10),n-60):0;
  return {open:"孩子教育金，越早开始越轻松，越迟开始越痛苦。",
   tool:{t:"公式：一年的费用 × 读几年，再算通胀 4%",h:tFml("一年学费和生活费 × 读几年（每年加通胀 4%）")+tNote("先上 studymalaysia.com 查清楚学费。参考（2024）：本地大学读 business，一年大约 RM45,000。")},
   calc:[`孩子 ${P.age} 岁，19 岁入学，还有 ${wait} 年。一年 ${rm(P.per)}、读 ${P.yrs} 年，加了通胀，一共大约 ${KB(tot,1)}。现在开始，每个月投资 ${B(now,1)}（假设回报 10%）就够。`],
   fork:late?`如果延迟五年才开始，每个月要 ${B(late,1)}，多了 ${Math.round((late/now-1)*100)}%。`:"",
   re:"父母都想把最好的留给孩子，但你要先学会爱自己，不能牺牲掉自己的退休和储蓄。理财九大阶梯里，退休投资是第 5 步，孩子教育金是第 6 步。",
   so:`所以，先顾好自己的退休，再开一个教育金户口，每个月自动投资 ${rm(nice(now))}；SSPN 一年存满 RM8,000 还可以扣税。`,
   acts:[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd("孩子以后读大学",{name:"孩子教育金",target:tot,months:n,how:`问 Brader 算的：孩子 ${P.age} 岁、19 岁入学，一年 ${rm(P.per)} × ${P.yrs} 年，通胀 4%`})}]}; }},
{id:"order",cat:"plan",needs:"IE",q:"我有好几个目标，应该先存哪一个？",kw:"先后 顺序 几个目标 先存哪个 九大阶梯 优先 太多目标",rel:["ef","card","split"],
 ans:c=>{ const act=activeSorted(), st=act.map(g=>stat(g)), monthly=act.reduce((a,g,i)=>a+planM(g,st[i]),0), hasEF=c.efGoals.length>0, efOk=efFull();
  const ef=c.efGoals.find(g=>g.status==="active"), over=c.hasI&&c.hasE&&monthly>c.sur&&act.length>=2;
  const FL=flowView(), LT=FL.hasI?FL.items.filter(x=>lateOf(x)>=1):[], lt=LT[0], ltd=lt?lateOf(lt):0, ltTxt=lt?`「${esc(lt.g.name)}」${LT.length>1?`等 ${LT.length} 个目标`:""}${ltd===Infinity?"会存不够":`会晚 ${durTxt(ltd)}`}`:"";
  return {open:"每一个 step 都有它的位置和顺序，不能乱跳，跳了后面就会出现问题。",
   tool:{t:"Brader 的理财九大阶梯",h:tSteps(["存三到六个月的救命钱，放 MMF","还清超过 8% 利息的债","买保险：medical card；有家庭再加人寿和意外","投资前先用满扣税额（PRS、SSPN、EPF 自愿供款）","抽薪水 10% 做退休投资，从 ETF 开始","孩子教育金","投资比例从 10% 慢慢提高到 25%","退休前还清房贷以外的债","做好传承：遗嘱、信托"],efOk?-1:0)},
   calc:[act.length?`你现在有 ${act.length} 个目标进行中，每个月一共要存 ${B(monthly)}${c.hasI&&c.hasE?`，你的每月盈余是 ${B(c.sur)}`:""}。`:"你现在还没有进行中的目标。"],
   fork:!hasEF?"你还没有「救命的钱」这个目标。它是第一步，还没存够之前，投资、买房买车都先放一边。"
     :!efOk&&ef?`你的救命的钱还没存满（${rm(ef.saved)} / ${rm(ef.target)}）。它排第一：每个月先分给它，剩下的才分给其他目标。`
     :over?`所有目标每个月要 ${rm(monthly)}，超出盈余 ${B(monthly-c.sur)}。${lt?`照你排的先后，${ltTxt}。可以把它的期限延后，或者在「目标」页把它拖到前面。`:"照你排的先后，排后面的这个月分得比较少，前面的存完以后钱会转过去。"}`
     :"救命的钱已经存满，其他目标照你在「目标」页排的先后：排前面的先拿够每个月的钱。",
   re:"很多人一开始就急着投资、买车，结果一生病、车坏，就要在亏损的时候被逼卖掉投资。",
   so:!hasEF?"所以，第一件事是建立救命的钱。":!efOk?"所以，救命的钱排第一，每个月先分给它；存满以后，它的钱会转给其他目标。":over?(lt?`所以，${ltTxt}，先决定要延后它，还是把更重要的拖到前面。`:"所以，目标太多就要取舍：不急的可以延后，或者想办法提高收入。"):"所以，照九大阶梯的顺序走，每个月更新一次进度。",
   acts:!hasEF?[{l:"建立救命的钱",pri:1,f:()=>openAdd("存够救命的钱")}]:!efOk&&ef?[{l:"查看我的救命的钱",f:()=>go("goal",ef.id)}]:over&&lt?[{l:"查看「"+(lt.g.name.length>10?lt.g.name.slice(0,10)+"…":lt.g.name)+"」",f:()=>go("goal",lt.id)},{l:"去排先后",f:()=>go("goals")}]:[{l:"看我的目标",f:()=>go("goals")}]}; }},
{id:"worth",cat:"plan",needs:"I",q:"以我的年龄和收入，应该要有多少钱才算财务健康？",kw:"财务健康 达标 几倍 年收入 年龄 净资产 落后 多少钱 应该有",rel:["start","retire","split"],
 params:[{k:"have",l:"你现在的投资型资产",u:"RM",d:()=>null,opt:true,hint:"现金、FD、股票、债券、EPF，不算车和房"}],
 ans:(c,P)=>{ const yr=c.I*12, M=[[30,1,"30 岁"],[40,3,"40 岁"],[50,7,"50 岁"],[60,15,"退休"]], past=M.filter(x=>c.A>=x[0]).pop(), next=M.find(x=>c.A<x[0]), chk=past||next, tgt=yr*chk[1];
  return {open:"其实我并不知道你的开销、住什么房、开什么车，也没办法准确告诉你应该有多少钱。不过我准备了一个 table，供你参考。",
   tool:{t:"对照表：投资型资产至少要有年收入的几倍",h:tTable(["年龄","倍数","以你的年收入 "+rm(yr)],M.map(x=>[x[2],"× "+x[1],rm(yr*x[1])]),M.indexOf(chk))+tNote("投资型资产包括现金、股票、债券、FD 和 EPF，不包括车和房子。")},
   calc:[`你今年 ${c.A} 岁，一年收入 ${B(yr)}。${past?`${past[0]===60?"到了退休年龄":"过了 "+past[2]}，以 × ${past[1]} 来计算，至少要有 ${KB(tgt)}`:`到 30 岁，以 × 1 来计算，要有 ${KB(tgt)}`}${past&&next?`；${next[0]===60?"到退休的时候":"到 "+next[2]}，要 × ${next[1]}，也就是 ${B(yr*next[1])}`:""}。`],
   fork:P.have==null?"在上面填你现在的投资型资产，我帮你对一对。":P.have>=tgt?`你现在有 ${B(P.have)}，已经达标了。`:`你现在有 ${B(P.have)}，还差 ${B(tgt-P.have)}。如果没有达到，通常是因为没有进 EPF，或者没有养成储蓄的习惯。`,
   re:"收入高不代表你真的越来越有钱。很多人到 40 岁，财务上还是落后的：除了没有存钱，还有一个致命的问题，就是不会投资。只靠 EPF 帮你存钱是不够的。",
   so:"所以，每年 check 一次，看你的投资型资产有没有追上这个倍数；还没学投资的，赶紧学。",
   acts:[]}; }},
{id:"ins",cat:"prot",needs:"I",q:"我的保险要买多少才够？",kw:"保险 人寿 医药卡 medical card 保额 保费 意外 严重疾病 term life",rel:["tax","ef","couple"],
 ans:c=>{ const yr=c.I*12, cover=yr*10, bud=c.I*.1;
  return {open:"保险买多少，不是看 agent 推多少，是看两个数字：保额和保费。",
   tool:{t:"Brader 的标准",h:tTable(["保险","标准"],[["医药卡 medical card","最基本，一定要有"],["人寿（去世、永久残废）","保额 = 年薪 × 10，保到退休"],["严重疾病、意外","有家庭再加；意外也是年收入十倍"],["全家的保费","最多净收入 10%"]],-1)},
   calc:[`你一年收入 ${B(yr)}，人寿保额大约 ${KB(cover)}；全家的保费，每个月不要超过 ${B(bud)}。一个 million 的定期人寿（term life），每个月大约一百块，看年龄。`],
   fork:"人寿主要是留一笔钱给家人做以后的生活费。如果你单身、没有人靠你的收入生活，先把 medical card 买好；有家庭了，再加人寿和意外。",
   re:"千万不要一张 medical card，就买到贵贵的那种，要供四五百块的。保险预算要包括人寿、医药卡、严重疾病，全面保障。",
   so:`所以，先有 medical card；有家庭再买年薪十倍（${rm(cover)}）的定期人寿，保到退休；全家保费不超过 ${rm(bud)}。`,
   acts:[]}; }},
{id:"tax",cat:"prot",needs:"",q:"我怎样合法少交一点税？",kw:"税 扣税 tax relief 报税 PRS SSPN 退税 tax refund 所得税",rel:["ins","edu","retire"],
 params:[{k:"br",l:"你的所得税税率（tax bracket）",u:"%",d:()=>25,max:40,step:1,hint:"例子用 25%"}],
 ans:(c,P)=>{ const t=P.br/100;
  return {open:"很多人一直在寻找高回报率的投资，却忘了其实有一种回报比投资更直接，而且是包赚的，它就是 tax relief。",
   tool:{t:"常见的扣税项目",h:tTable(["项目","一年最多"],[["PRS","RM3,000"],["SSPN（孩子教育储蓄）","RM8,000"],["EPF（含自愿供款）和人寿保险","大约 RM4,000 和 RM3,000"],["Lifestyle","大约 RM2,500"]],-1)},
   calc:[`以 ${P.br}% 的税率算：PRS 放 RM3,000，扣税 ${B(3000*t)}；SSPN 放 RM8,000，扣税 ${KB(8000*t)}。等于马上拿到 ${P.br}% 的回报，还没算产品本身的回报。`],
   fork:"不知道自己的税率？看去年的报税单（e-Filing），或者上 moneybrader.com 的 tax 页面自己算。",
   re:"大家都在找高回报，其实扣税就是包赚的回报。所以在理财顺序里，投资前先把扣税额用满。",
   so:"所以，年尾第一件事，是把 tax relief 用满；拿到 tax refund，先补救命的钱，再拿去投资。",
   acts:[]}; }},
{id:"raise",cat:"flow",needs:"",q:"我加薪了，多出来的钱应该怎么用？",kw:"加薪 bonus 花红 多出来 lifestyle inflation 50% 法则 涨薪",rel:["split","million","start"],
 params:[{k:"r",l:"每个月加了多少",u:"RM",d:()=>500,min:1}],
 ans:(c,P)=>{ const half=P.r/2, yrs=Math.max(5,60-c.A), f=fv(0,half,mrate(.07),yrs*12);
  return {open:"恭喜你！不过加薪的时候，也是最容易掉进陷阱的时候。",
   tool:{t:"50% 加薪法则",h:tFml("加的薪水 = 50% 提高生活 + 50% 拿去投资")},
   calc:[`你加了 ${rm(P.r)}：${B(half)} 拿去提高生活，${B(half)} 拿去投资。每个月多投 ${rm(half)}，7% 回报，${yrs} 年后大约是 ${KB(f,1)}。`],
   fork:"拿到 bonus 也一样：最多一半用来提高生活，另外一半拿去投资或储蓄。",
   re:"很多人薪水从 5,000 涨到 10,000，但是贷款、消费也一直增加，其实财富根本没有增加。这就是 lifestyle inflation。",
   so:"所以，加薪那个月，马上把一半 set 成 auto debit 去投资，看不到就不会花。",
   acts:[]}; }},
{id:"start",cat:"inv",needs:"",q:"我还年轻，钱也不多，可以迟一点才开始投资吗？",kw:"开始投资 什么时候 迟一点 年轻 钱不多 越早越好 复利 小花 巴菲特",rel:["million","fear","ef"],
 params:[{k:"m",l:"每个月可以投资",u:"RM",d:()=>300,min:1}],
 ans:(c,P)=>{ const yrs=Math.max(1,60-c.A), now=fv(0,P.m,mrate(.08),yrs*12), late=yrs>10?fv(0,P.m,mrate(.08),(yrs-10)*12):0;
  return {open:"你我和巴菲特最大的区别：巴菲特十一岁就开始投资了。投资最重要的变量，是时间。",
   tool:{t:"两个人比一比（假设回报 8%）",h:tTable(["","什么时候开始","本金","65 岁有"],[["小花","25 岁，每年 RM5,000，只投十年","RM50,000","RM787,000"],["小明","35 岁，每年 RM5,000，投三十年","RM150,000","RM611,000"]],0)},
   calc:[`你今年 ${c.A} 岁，每个月投 ${rm(P.m)}，8% 回报，到 60 岁大约有 ${KB(now,1)}。${late?`迟十年才开始，只有 ${B(late,1)}，少了 ${B(now-late,1)}。`:""}`],
   fork:efFull()?"你的救命的钱已经存好了，今天就可以开始。":"前提是救命的钱先存好；存够了，就不要再等。",
   re:"「钱才一千块，赚 10% 也才一百块，等有钱再投资。」如果你连一千块的投资习惯都还没养成，凭什么你觉得有 100k 的时候你就会去投资？",
   so:"所以，存好救命的钱之后，今天就开始，哪怕一天十块。投资其实就是一种习惯，和你的能力没有关系。",
   acts:efFull()?[]:[{l:c.efGoals.length?"查看我的救命的钱":"先建立救命的钱",pri:!c.efGoals.length,f:()=>c.efGoals.length?go("goal",c.efGoals[0].id):openAdd("存够救命的钱")}]}; }},
{id:"fear",cat:"inv",needs:"",q:"我很怕投资会亏钱，怎么办？",kw:"怕亏 亏钱 风险 股票 波动 赌博 ETF S&P 500 安全",rel:["start","flexi","million"],
 ans:c=>{ const act=activeSorted().slice(0,4);
  return {open:"怕亏钱是正常的。不过先分清楚，你怕的是短期的上上下下，还是长期真的会亏。",
   tool:{t:"对照表：投资 S&P 500，亏钱的概率",h:tTable(["投资多久","亏钱的概率"],[["一天","46%，跟赌大小没什么分别"],["坚持十年","大约 6%"]],1)+tNote("Bloomberg 从 1929 年起的数据。这是 ETF 大盘，不是个股：炒股票，很可能是太阳下山后，永远都看不到日出。")},
   calc:act.length?[`所以要看这笔钱什么时候要用。你现在的目标是这样放的：`+tTable(["目标","截止","放哪里"],act.map(g=>[esc(g.name),ymLabel(g.deadline),OPTS[optOf(g)].name]),-1)]
     :["所以要看这笔钱什么时候要用：一年内要用的放 MMF；一到三年放债券；三到五年股票、债券一半一半；五年以上才放股票 ETF。"],
   fork:"",
   re:"风险是可以被时间冲淡的。真正的损失，是短期要用的钱放股票，跌了又没时间等反弹，被逼在亏损的时候卖掉。",
   so:"所以，五年以上才用的钱放 ETF 大盘，短期要用的钱放 MMF 或债券；不要去炒个股。",
   acts:act.length?[{l:"看我的目标",f:()=>go("goals")}]:[]}; }},
{id:"couple",cat:"family",needs:"I",q:"结婚后，夫妻的钱应该分开还是一起管？",kw:"夫妻 结婚 老公 老婆 另一半 joint account 私房钱 吵架 谈钱 情侣",rel:["split","edu","ins"],
 params:[{k:"p",l:"另一半的每月净收入",u:"RM",d:()=>0},{k:"own",l:"各自每月零用钱",u:"RM",d:()=>1000,hint:"例子是各两千，照你们的情况定"}],
 ans:(c,P)=>{ const T=c.I+P.p, joint=T-2*P.own;
  return {open:"很多夫妻一谈钱就吵架，不是因为钱不够，是因为没有方法、没有 plan 去谈。",
   tool:{t:"Brader 的做法",h:tSteps(["一起做一份消费预算：两个人的收入、重要开销（包括一年一次的大开销）、想存多少","共同开销、储蓄、投资放 joint account，自动转","各自一张 debit card，每月固定一笔零用钱，不需要交代"])},
   calc:P.p>0?[`两个人一共 ${B(T)}。各自留 ${rm(P.own)} 零用钱，其余 ${B(Math.max(0,joint))} 进 joint account；里面至少 ${KB(T*.2)}（20%）自动转去储蓄和投资。`]
     :[`先在上面填另一半的收入，我帮你们一起算。以你自己的 ${rm(c.I)} 来说，至少 ${KB(c.I*.2)}（20%）要自动转去储蓄和投资。`],
   fork:"开场可以这样讲：「我想把你放进我的理财计划里面，因为你是我人生最重要的一项规划。」",
   re:"手指指自己，不要指外面，你指外面就是吵架了。而且我很鼓励老公老婆都要有自己的私房钱。",
   so:"所以，一起做预算，共同的钱从 joint account 自动转，各自留一笔不用交代的私房钱。",
   acts:[]}; }},
{id:"layoff",cat:"save",needs:"E",q:"如果我明天被裁员，我的钱撑得了多久？",kw:"裁员 失业 没工作 撑多久 跑道 runway 被炒 retrench",rel:["ef","dsr","ins"],
 params:[{k:"cash",l:"现金、存款、EPF、股票加起来",u:"RM",d:()=>Math.round(GOALS.filter(g=>g.status!=="done").reduce((a,g)=>a+g.saved,0)),hint:"先用你所有目标存了的钱，可以改"}],
 ans:(c,P)=>{ const run=P.cash/c.E, runTxt=(run>=10?Math.round(run):Math.floor(run*10)/10)+" 个月", short=c.efM*c.E-P.cash;
  return {open:"这个问题，最好在还没被裁员之前就算好。",
   tool:{t:"公式：总存款 ÷ 每月支出 = 还能撑几个月",h:tFml("总存款 ÷ 每月支出 = 还能撑几个月")+tNote("Brader 的 3 天法则：72 小时内把现金、存款、EPF、股票加起来，再列每月固定支出（一年一次的保险、孩子开学费用也摊进去）。")},
   calc:[`${rm(P.cash)} ÷ 每月支出 ${B(c.E)} = 大约 <b class="n kn">${runTxt}</b>。`],
   fork:(run>=c.efM?`够你需要的 ${c.efM} 个月，可以慢慢找合适的工作。`:`你需要 ${c.efM} 个月，还差 ${B(short)}。`)+(c.D>0?` 另外，你的${c.DL} ${B(c.D)} 是不能 cut 的，没收入的时候它最重。`:""),
   re:"就好像你的船沉了，把你带到一个荒岛，你只有一个月的粮食，你要如何把这一个月的粮食，分配到六个月？不知道这个数字，你会很拖，或者很焦虑。",
   so:`所以，现在就把这个数字算出来${run<c.efM?`，不够 ${c.efM} 个月就先把救命的钱存满`:""}；真的被裁员，也不要先砍 medical card，因为你已经没有公司的 group insurance 了。`,
   acts:c.efGoals.length?[]:[{l:"建立救命的钱",pri:1,f:()=>openAdd("存够救命的钱")}]}; }},
{id:"million",cat:"inv",needs:"",q:"我每个月要投资多少，才能变成百万富翁？",kw:"百万富翁 一百万 1 million 每个月投资 多少 复利 一天十块",rel:["start","raise","retire"],
 params:[{k:"y",l:"几年后",u:"年",d:c=>Math.max(5,60-c.A),min:1,max:60,step:1}],
 ans:(c,P)=>{ const n=P.y*12, inv=pmtFor(1e6,0,mrate(.10),n), fd=pmtFor(1e6,0,mrate(.03),n);
  return {open:"成为百万富翁，没有你想象中那么难，关键是时间和复利。",
   tool:{t:"一天存十块钱",h:tFml("一天 RM10 → 一个月 RM300 → 10% 回报、35 年 ≈ 一百万")+tNote("本金只有 RM126,000，其余都是复利。")},
   calc:[`你要 ${P.y} 年后有一百万：拿去投资（假设回报 10%），每个月 ${KB(inv,1)}；只放 FD（3%），每个月要 ${B(fd,1)}，差了 ${(fd/inv).toFixed(1)} 倍。`],
   fork:c.hasI&&c.hasE?(inv>c.sur?`这比你现在的每月盈余 ${B(Math.max(0,c.sur))} 多。可以先从做得到的数目开始，每次加薪，把一半加进去。`:`你现在的每月盈余 ${B(c.sur)} 做得到。`):"",
   re:"投资其实就是一种习惯，和你的能力没有关系。反正十块钱又不是很多，应该不会有什么投资压力吧。",
   so:`所以，每个月自动投资 ${rm(nice(inv))} 到 ETF 大盘，市场跌的时候也不要停。`,
   acts:[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd(`${P.y}年后存到一百万`,{name:"第一个一百万",target:1e6,months:n,how:"问 Brader 算的：一百万，五年以上放成长型投资组合"})}]}; }},
/* ---- 第五批（2026-11-20）：从 Kelvin 第二大脑的观点卡加的题。src 是出处（只给自己核对，不显示）；数字都照卡上 Kelvin 自己的例子重算过 ---- */
{id:"minpay",cat:"debt",needs:"I",cx:"I",q:"信用卡只还最低还款（minimum payment），可以吗？",src:"观点卡《Minimum payment 陷阱》《还清 statement balance》《卡债转 installment 或 balance transfer》",
 kw:"minimum payment 最低还款 只还最低 只还 5% statement balance outstanding 利息 18% installment balance transfer 还一部分",rel:["cardhelp","card","ccuse"],
 params:[{k:"b",l:"卡债还欠",u:"RM",d:()=>askCardBal()||10000,min:1,main:1,cue:"卡债 欠 信用卡 还欠",hint:"有填还债计划的，先用你的信用卡欠款"},{k:"r",l:"卡债利率（一年）",u:"%",d:()=>18,max:40,step:.5,cue:"利息 利率"}],
 ans:(c,P)=>{ const b=P.b, r=P.r/100, min0=cardMin(b), it0=b*r/12; let bal=b, n=0, int=0; while(bal>.005&&n<900){ const it=bal*r/12; int+=it; bal+=it; bal-=Math.min(bal,cardMin(bal-it)); n++; }
  const inst=b*1.1/24, bt=b*1.15/36;
  return {open:"银行就是要靠你们一直还 minimum payment 来赚钱的。",
   tool:{t:`三种还法比一比：卡债 ${rm(b)}`,h:tTable(["做法","每个月还","多付的利息"],[["只还 minimum payment（欠款 5%，最少 RM50）",rm(min0)+" 起，越还越少",rm(int)],["打去银行转 24 个月分期 installment（一年大约 5%）",rm(inst),rm(b*.1)],["每个月还清 statement balance","刷多少还多少","RM0"]],1,{bar:2,tag:"Brader 建议"})},
   calc:[`你欠 ${B(b)}，第一个月的 minimum 是 ${B(min0)}，其中 ${B(it0)} 是利息，欠款只减了 ${rm(min0-it0)}。一直只还 minimum，要 ${durTxt(n)}才还完，多付 ${KB(int)} 利息。`],
   fork:c.sur>=inst?`你每月盈余 ${B(c.sur)}，够付 24 个月 installment 的 ${B(inst)}。打去 customer service 问，银行通常不会主动讲出来。`
     :`你每月盈余${c.sur>0?" "+B(c.sur):"不够"}，付不起 24 个月的 ${rm(inst)}。可以问 36 个月的 balance transfer（一年大约 5%），每月大约 ${B(bt)}；还是付不起，看「卡债太多，已经还不起了」那一题。`,
   re:"很多人以为 minimum 就是 5%，其实不是：你还 99% 也是 minimum payment。只要 statement balance 没还清，欠一块钱，银行也会对整个月的消费计算利息。",
   so:"所以，能还清 statement balance 就还清；还不清的，打去银行转 installment，不要只还 minimum。",
   acts:[{l:liveDebts().length?"看我的还债计划":"把卡债加进还债计划",f:()=>go("debt")}]}; }},
{id:"cardhelp",cat:"debt",needs:"IE",cx:"IE",q:"卡债太多，已经还不起了，怎么办？",src:"观点卡《卡债的四种解法》《AKPK》；Kelvin 立场确认表第 17 题（先探索分期，逼不得已才进 AKPK）、第 28 题（1% 到 1.5% 是月供）",
 kw:"还不起 还不完 卡债 太多 akpk dmp 债务重组 personal loan installment balance transfer 破产 bankrupt 盖掉 debt consolidation 止痛药",rel:["minpay","card","nosave"],
 params:[{k:"b",l:"卡债一共欠",u:"RM",d:()=>askCardBal()||30000,min:1,main:1,cue:"卡债 欠 一共",hint:"有填还债计划的，先用你的信用卡欠款"}],
 ans:(c,P)=>{ const b=P.b, s=c.sur, hl=s>=b*.03?0:s>=b*.02?1:s>=b*.01?2:-1;
  return {open:"有效的方式其实就是四种而已，不需要去 social media 找奇奇怪怪的方式。",
   tool:{t:"卡债的四种解法（照这个顺序试）",h:tTable(["解法","年期","每月大约还"],[["转分期（installment）或 balance transfer","3 到 5 年","欠款的 3%"],["拿 personal loan 盖掉卡债","5 到 7 年","欠款的 2%"],["加入 AKPK 的债务管理计划（DMP）","8 到 10 年","欠款的 1% 到 1.5%"],["Refinance 房子，cash out 还卡债","最多 10 年","看房贷"]],hl)},
   calc:[`你欠 ${B(b)}：转 installment，每月大约 ${B(b*.03)}；personal loan 大约 ${B(b*.02)}；AKPK 大约 ${B(b*.01)} 到 ${rm(b*.015)}。`],
   fork:hl===0?`你每月盈余 ${B(s)}，付得起第一种。先打去银行问 installment 或 balance transfer。`
     :hl>0?`你每月盈余 ${B(s)}，付不起 3%。先问 personal loan；真的逼不得已，才找 AKPK。AKPK 不是 blacklist，也不是破产，只是还清之前很难再申请贷款，卡也会被 cancel。`
     :`你现在每月盈余${s>0?"只有 "+B(s):"是负的"}，连欠款的 1%（${rm(b*.01)}）都付不起。先把最大的开销 cut 下来，再去问 AKPK；拖下去只会越欠越多。`,
   re:"转 installment、借贷款盖掉卡债，只是一个止痛药。真正要治的是病根：为什么每个月都没钱？不然卡还清了，又会刷回来。",
   so:"所以，先问 installment，再考虑 personal loan，真的逼不得已才找 AKPK；同时把信用卡锁起来，改用 debit card。",
   acts:[{l:"做我的还债计划",pri:1,f:()=>go("debt")},{l:"帮我算开销",f:()=>openSpend()}]}; }},
{id:"flat",cat:"debt",needs:"",cx:"",q:"Personal loan 说利率只有 4%，真的便宜吗？",src:"观点卡《Flat Rate 与 Effective Rate》（flat × 1.8 到 1.9 ≈ effective；4% 约 7.2%）",
 kw:"平息 flat rate effective rate 实际利率 eir personal loan 私人贷款 利率 便宜 车贷利息 广告 利息怎么算",rel:["dsr","cardhelp","car"],
 params:[{k:"f",l:"广告上的利率（平息）",u:"%",d:()=>4,min:.1,max:30,step:.1,cue:"利率 利息 平息"},{k:"y",l:"借几年",u:"年",d:()=>5,min:1,max:10,step:1,cue:"借 供 年"},{k:"p",l:"借多少",u:"RM",d:()=>30000,min:1,main:1,cue:"借 贷款"}],
 ans:(c,P)=>{ const f=P.f, y=P.y, p=P.p, pay=p*(1+f/100*y)/(y*12), int=p*f/100*y, e=flatEIR(f,y);
  return {open:"贷款的利率有两种算法，广告上写的，通常是看起来比较便宜的那一种。",
   tool:{t:"Flat rate（平息）和 effective rate（实际利率）",h:tTable(["算法","利息怎么算","常用在"],[["Flat rate 平息","一开始借多少，就一直按多少算，不会随本金减少","personal loan、旧的车贷"],["Effective rate 实际利率","按剩下的本金算，还得越多，利息越少","房贷"]],0)+tNote("快速换算：flat rate × 大约 1.8 到 1.9 ≈ effective rate。比如说 4% 的平息，大约是 7.2% 的实际利率。")},
   calc:[`借 ${B(p)}、${y} 年、平息 ${f}%：每月还 ${B(pay)}，一共付 ${B(int)} 利息。换成实际利率，大约是 <b class="n kn">${e}%</b>。`],
   fork:e>DEBT_HI?`实际利率超过 8%，跟信用卡一样算高利息的债：有闲钱先清它，不要拿这笔钱去投资。`:"实际利率低过 8%，不算高利息的债，照时间还就好。",
   re:"很多人以为「车贷利息比房贷便宜，买车省下的钱拿去还房贷」，这是大错特错。4% 的个人贷款，其实比 5% 的房贷还贵。",
   so:"所以，看贷款不要只看广告上的数字：平息先乘 1.8 到 1.9，才是你真正付的利息。",
   acts:[{l:"把这笔贷款加进还债计划",f:()=>go("debt")}]}; }},
{id:"ccuse",cat:"debt",needs:"I",cx:"I",q:"信用卡应该怎么用，才不会越用越穷？",src:"观点卡《信用卡的正确用法》《信用卡使用率》《用一张 debit card 控制开销》",
 kw:"信用卡 怎么用 正确用法 使用率 utilization 额度 limit cashback point 免息期 50天 debit card 刷卡 annual fee",rel:["minpay","ctos","budget"],
 params:[{k:"lim",l:"信用卡总额度",u:"RM",d:c=>Math.max(1000,Math.round(c.I*3/1000)*1000),min:1,main:1,cue:"额度 limit"}],
 ans:(c,P)=>{ const L=P.lim, hasCard=liveDebts().some(d=>d.kind==="card");
  return {open:"用对了，它是帮助你理财的好工具；用错了，它是让你越来越穷的债务陷阱。",
   tool:{t:"信用卡的正确用法",h:tTable(["做法","标准"],[["每个月还清 statement balance","少还一毛钱都不行"],["不固定的开销用 debit card","信用卡只刷打油、电费这些固定开销"],["使用率（欠款 ÷ 额度）","平时 30% 以下，申请贷款前降到 20%"],["额度","月薪 3 到 6 倍，当最后的救命稻草"]],0)},
   calc:[`你的总额度 ${B(L)}：平时欠款不要超过 ${B(L*.3)}；要申请房贷、车贷之前，降到 ${B(L*.2)} 以下。没还清的话，利息一年 18%，等于一天大约 0.05%。`],
   fork:hasCard?"你现在有卡债。先把信用卡锁在抽屉，不要带出街、不要绑 e-wallet，用 debit card 就好，等还清了再说。"
     :"测试一下自己：你有没有被信用卡的账单吓到过？计划花 RM3,000，账单来了 RM8,000，每两三个月就有一次 surprise，你就不适合用信用卡。",
   re:"你做不到 full payment，就代表你不会理财；不会理财，就不应该再用 credit card。50 天免息期也不是什么秘密，总有一天你欠一块钱，之前的利息银行就赚回来了。",
   so:"所以，每个月还清 statement balance，不固定的开销用 debit card；做不到，就先不要用信用卡。",
   acts:[]}; }},
{id:"ctos",cat:"debt",needs:"",cx:"",q:"我的 CTOS、CCRIS 不好，会怎样？要怎么修？",src:"观点卡《CTOS 与 CCRIS》（RM500,000、35 年：3.6% vs 4.5% 多付约 110K）",
 kw:"ctos ccris 信用 评分 credit score 记录 迟还 late payment 白底 黑名单 blacklist 修复 被拒 reject 借不到 批不到",rel:["ccuse","house","refi"],
 params:[{k:"L",l:"房贷要借多少",u:"RM",d:()=>500000,min:1,main:1,cue:"借 房贷 贷款"},{k:"y",l:"借几年",u:"年",d:()=>35,min:5,max:35,step:1,cue:"年"}],
 ans:(c,P)=>{ const L=P.L, n=P.y*12, p1=lpmt(L,.036/12,n), p2=lpmt(L,.045/12,n), diff=(p2-p1)*n;
  return {open:"银行审批贷款，最常看的就是这两份报告。信用好坏，短期差不多，长期差很多。",
   tool:{t:"银行最常看的两份报告",h:tTable(["报告","是什么"],[["CCRIS","Bank Negara 的资料，记录你过去 12 个月有没有准时还"],["CTOS","私人公司的报告，300 到 850 分：700 以上算很美，低过 600 就很难借"]],-1)+tNote("修复：迟还的马上还清，再等 12 个月让记录 refresh；信用卡欠款降到额度 20% 以下；12 个月内不要申请超过 4 个贷款；想 cut 卡，留下用最久的那一张。借大钱之前，先 print 自己的 CTOS 看一次。")},
   calc:[`同样借 ${B(L)}、${P.y} 年：信用好拿到 3.6%，每月 ${B(p1)}；信用差只拿到 4.5%，每月 ${B(p2)}，一共多付 ${KB(diff,1)}。`],
   fork:"什么记录都没有的「白底」，银行一样不借。刚出来做工的，可以在出粮的银行申请一张没有年费的信用卡，limit 不要太高，用了每个月还清。",
   re:"很多人以为迟还一两次没什么。其实迟还一期大约掉一百分，三个月就掉到四五百分；房贷迟还一两个月，以后都很难再借。",
   so:"所以，每一笔都准时还，信用卡欠款压在额度 30% 以下；要借大钱之前，先自己 print 一次 CTOS。",
   acts:[]}; }},
{id:"refi",cat:"carhouse",needs:"",cx:"",q:"什么时候应该 refinance 房贷？",src:"观点卡《什么时候 refinance》（三种情况、利息至少差 0.5%）",
 kw:"refinance refi 再融资 转贷 房贷 利息 降息 cash out moving cost 律师费 月供 reset",rel:["flexi","ctos","house"],
 params:[{k:"bal",l:"房贷还欠",u:"RM",d:()=>400000,min:1,main:1,cue:"还欠 房贷 欠"},{k:"r0",l:"现在的利率",u:"%",d:()=>4.5,max:15,step:.05,cue:"现在 原本"},{k:"r1",l:"新的利率",u:"%",d:()=>4,max:15,step:.05,cue:"新 换 转"},{k:"y",l:"还剩几年",u:"年",d:()=>30,min:1,max:35,step:1,cue:"剩 还有"}],
 ans:(c,P)=>{ const n=P.y*12, p0=lpmt(P.bal,P.r0/1200,n), p1=lpmt(P.bal,P.r1/1200,n), dr=Math.round((P.r0-P.r1)*100)/100, tot=(p0-p1)*n;
  return {open:"如果不是以下三种情况，最好不要 refinance。",
   tool:{t:"只有三种情况，才值得 refinance",h:tSteps(["要 cash out 去还高利息的卡债（拿去消费就不要）","想省利息：利息至少差 0.5%（比如 4.5% 换 4%）","现金流出问题，想降低月供缓一缓气"],dr>=.5?1:-1)},
   calc:dr>0?[`还欠 ${B(P.bal)}、剩 ${P.y} 年：${P.r0}% 每月 ${B(p0)}，${P.r1}% 每月 ${B(p1)}，每个月少 ${B(p0-p1)}，${P.y} 年一共大约少付 ${KB(tot,1)}。`]
     :[`新的利率 ${P.r1}% 没有比现在的 ${P.r0}% 低。为了省利息去 refinance，只会多付 moving cost。`],
   fork:dr>=.5?`利息差 ${dr}%，${dr>.5?"超过":"刚好到"} 0.5%，可以去问。记得问清楚：贷款期限会不会被 reset，律师费、估价这些 moving cost 要多少。`
     :dr>0?`利息只差 ${dr}%，还不到 0.5%。加上 moving cost，贷款期限又被 reset，很可能不划算。`:"",
   re:"很多人以为 zero moving cost 就是免费，其实只是羊毛出在羊身上：那些费用被加进你的贷款里面了。",
   so:"所以，不是这三种情况，就不要 refinance；想省利息，至少要差 0.5%。",
   acts:[]}; }},
{id:"carkeep",cat:"spend",needs:"",cx:"",q:"车要驾几年才换，比较划算？",src:"观点卡《车驾越久越划算》（Honda City RM90,000：驾五年每年约 RM8,967、十年约 RM6,200；维修费不超过车价 5%）",
 kw:"换车 驾几年 几年换 新车 旧车 二手车 贬值 折旧 depreciation 维修 卖车 upgrade 换 tesla",rel:["car","carhouse","impulse"],
 params:[{k:"p",l:"车价",u:"RM",d:()=>90000,min:1,main:1,cue:"车价 车 买"}],
 ans:(c,P)=>{ const p=P.p, y5=p*8967/90000, y10=p*6200/90000;
  return {open:"「每三到五年就应该换一辆新车」，其实是拥有汽车最昂贵的方式。",
   tool:{t:"Honda City RM90,000：驾越久，每年的成本越低",h:tTable(["驾几年才换","每年大约花"],[["驾 3 年就换","一万多"],["驾 5 年","大约 RM8,967"],["驾 10 年","大约 RM6,200"]],2)+tNote("新车一落地马上掉 20%，接下来每年掉 10% 到 15%，第五年只剩一半；第六、七、八年之后，每年只贬值三到五千。")},
   calc:[`你的车 ${B(p)}，照这个例子按比例算：驾五年，每年大约 ${B(y5,1)}；驾十年，每年大约 ${B(y10,1)}，一年少花 ${KB(y5-y10,1)}。`],
   fork:`车驾久了也会有维修。每年的维修费不超过车价 5%（${B(p*.05)}），就继续驾。`,
   re:"很多人驾了四年，怕以后卖不值钱就想换。其实车开越久越划算，Brader 自己的车驾了九到十年都没换。",
   so:"所以，买车就打算驾七到十年（至少八年）才换；维修费没超过车价 5%，就不要急着换。",
   acts:[]}; }},
{id:"savins",cat:"prot",needs:"",cx:"I",q:"储蓄保险、投资型保单，值得买吗？",src:"观点卡《储蓄保险不值得买》《Buy term, invest the rest》（每年 RM1,800、10%、二十五年约 RM177,000）；Kelvin 立场确认表第 25 题",
 kw:"储蓄保险 投资型保险 investment linked ilp savings plan 保单 cash value 退休保险 教育保险 buy term invest the rest 定期人寿 保险 投资 值得",rel:["ins","medcard","utfee"],
 params:[{k:"d",l:"投资型保单每年多付的保费",u:"RM",d:()=>1800,min:1,main:1,cue:"保费 多付 每年"},{k:"yrs",l:"供几年",u:"年",d:()=>25,min:1,max:50,step:1,cue:"供 年"}],
 ans:(c,P)=>{ const f10=fv(0,P.d,.10,P.yrs), f3=fv(0,P.d,.03,P.yrs);
  return {open:"我认为没有人应该买储蓄保险。要保险就买保障，要投资就去投资，千万不要把两个结合在一起。",
   tool:{t:"两个选择比一比：同样一百万的保障",h:tTable(["做法","每年保费","多出来的"],[["买投资型保险（保险和投资混在一起）","大约 RM3,600","只多一点 cash value"],["只买定期人寿（term life），另外 RM1,800 自己投资","RM1,800","放 10%、二十五年，大约 RM177,000"]],1)+tNote("例子：三十岁女性，一百万、二十五年的 level term，每月大约一百五十。")},
   calc:[`你每年多付的 ${B(P.d)}，拿去自己投资（假设回报 10%），${P.yrs} 年后大约 ${KB(f10,1)}，本金只有 ${B(P.d*P.yrs)}；放在投资型保单里大约 3%，只有 ${B(f3,1)}。`],
   fork:c.hasI?`另外，全家的保费每个月不要超过净收入 10%，以你的收入是 ${B(c.I*.1)}。储蓄保险用 IRR 算，回报大约 2%，比 FD 还低，而且一锁就是五年、十年。`:"储蓄保险用 IRR 算，回报大约 2%，比 FD 还低；而且一锁就是五年、十年，agent 佣金 10% 到 25%，每年还有管理费。",
   re:"保险的功能是风险转移，投资是累积财富。把两者混在一起，只会让你付出更多的成本，却看不到效果。",
   so:"所以，要保险就买保障，要投资就去投资：买定期人寿，省下来的钱自己投资。",
   acts:[]}; }},
{id:"medcard",cat:"prot",needs:"I",cx:"I",q:"医药卡（medical card）要怎么选？",src:"观点卡《医药卡》（room and board RM200 以上、lifetime limit 最好 unlimited）；Kelvin 立场确认表第 24 题（全家保费最多净收入 10%）",
 kw:"医药卡 medical card 医疗保险 住院 room and board annual limit lifetime limit 保费 医药费 hospital",rel:["ins","savins","layoff"],
 ans:c=>{ const bud=c.I*.1;
  return {open:"最基本的 medical card 一定要有：住院费、手术费要有保险来 cover，不要动用到自己的储蓄。",
   tool:{t:"选医药卡，看这三个 limit",h:tTable(["看什么","Brader 的标准"],[["Room and board（每天的房间费）","RM200 以上"],["Annual limit（一年最多赔多少）","越高越好，应付一直涨的医药费"],["Lifetime limit（一生最多赔多少）","最好 unlimited"]],-1)},
   calc:[`全家的保费，每个月最多净收入 10%：以你的 ${B(c.I)}，就是 ${KB(bud)}。这笔钱要包括人寿、医药卡和严重疾病，不是一张医药卡就用完。`],
   fork:bud<450?"一张医药卡就要四五百块的话，已经差不多吃掉你全部的保险预算了。先选保费合理的，再留位置给人寿。":"千万不要一张医药卡，就买到贵贵的那种，要供四五百块的；剩下的预算，留给人寿和严重疾病。",
   re:"很多人被裁员以后，第一个反应是砍保险省钱，这是最危险的：失业的时候你更需要医药卡，因为你已经没有公司的 group insurance 了。",
   so:"所以，医药卡一定要有：room and board RM200 以上、lifetime limit 最好 unlimited；全家保费加起来不超过净收入 10%。",
   acts:[]}; }},
{id:"will",cat:"legacy",needs:"E",cx:"E",q:"我需要写遗嘱、做信托吗？",src:"观点卡《传承：信托、遗嘱与 nominee》（遗产被冻结、家人等三到五年；遗产先还债）",
 kw:"遗嘱 写遗嘱 信托 trust 传承 遗产 nominee 受益人 死后 过世 家人 冻结 授权书 wasiat",rel:["ins","couple","edu"],
 ans:c=>{ const debt=liveDebts().reduce((a,d)=>a+(d.bal||0),0);
  return {open:"如果你真的是爱你家人的话，那么这些你都要提前安排好，让他们少一点麻烦。",
   tool:{t:"传承的工具，趁清醒的时候做",h:tTable(["工具","用来做什么"],[["遗嘱","讲清楚财产给谁，家人不用等、不用吵"],["信托","孩子不会理财、还欠债，就每个月发生活费，不要一次过给"],["投资户口设 nominee","发生意外，孩子可以直接领"]],-1)},
   calc:[`没有安排好，遗产被冻结，家人可能要等三到五年。以你家每月开销 ${B(c.E)} 算，光是等三年，家人就要自己拿出 ${KB(c.E*36)}。`],
   fork:debt>0?`你现在还欠 ${B(debt)}。遗产要先还完贷款、卡债、income tax，才轮到家人；所以有债，就要买 debt cancellation 的人寿。`
     :"孩子不会理财、大手大脚的，不要一次过把钱交到他手上，用信托每个月发生活费，等他成熟了再放多一点。",
   re:"很多人以为传承是有钱人的事，快走的时候才做。我见过太多例子：遗产被冻结、家人等三到五年，甚至闹出家庭纠纷。",
   so:"所以，趁清醒的时候写好遗嘱；投资户口设好 nominee；孩子还不会理财的，用信托每个月发钱。",
   acts:[]}; }},
{id:"fdsafe",cat:"save",needs:"",cx:"",q:"钱放 FD、放银行最安全，为什么还要投资？",src:"观点卡《钱放银行越放越穷》（银行 0.2%：一万块十年两百块；10%：十年赚 16k）；Kelvin 立场确认表第 30 题（通胀统一 4%）",
 kw:"fd 定期存款 放银行 银行利息 保本 安全 储蓄户口 savings account 通胀 贬值 购买力 不想投资 储蓄 子弹",rel:["ef","fear","start"],
 params:[{k:"a",l:"放在银行的钱",u:"RM",d:()=>10000,min:1,main:1,cue:"放 存 有"},{k:"y",l:"放几年",u:"年",d:()=>10,min:1,max:50,step:1,cue:"放 年"}],
 ans:(c,P)=>{ const a=P.a, y=P.y, s=a*(Math.pow(1.002,y)-1), pp=a/Math.pow(1+INFL,y), g=a*(Math.pow(1.1,y)-1);
  return {open:"存太多钱在银行，不是理财，而是财务陷阱。不过先分清楚：这笔钱是什么时候要用的？",
   tool:{t:"储蓄和投资，分开来用",h:tTable(["钱什么时候要用","放哪里","为什么"],[["一两年内（旅行、首期、救命的钱）","FD、MMF","要保本，放 3% 就好"],["三年、十年以后（孩子读大学、退休）","投资","要跑赢通胀"]],-1)+tNote("银行的储蓄户口最多给你 0.2%，FD 大约 3%，通胀 4%：放 FD，每年还是贬值大约 1%。")},
   calc:[`${B(a)} 放储蓄户口 ${y} 年，只多 ${B(s)} 利息；通胀 4%，${y} 年后只剩今天 ${B(pp)} 的购买力。拿去投资（假设回报 10%），大约赚 ${KB(g,1)}。`],
   fork:efFull()?"你的救命的钱已经存好了。多出来、几年都不会用到的钱，一直放银行，就是在慢慢变穷。":"你的救命的钱还没存满。这一部分放 FD、MMF 是对的；存满以后，多出来的钱才拿去投资。",
   re:"保本的，不叫做投资，而是储蓄。觉得投资不是包赚、继续把钱放在银行，这个才是百分之百包亏的。储蓄是子弹，投资是枪。",
   so:"所以，一两年内要用的钱放 FD、MMF；三年以后才用的钱拿去投资，不要一直放在银行。",
   acts:[]}; }},
{id:"utfee",cat:"inv",needs:"",cx:"",q:"Unit trust 收 5% 手续费，值得买吗？",src:"观点卡《基金费用与 benchmark》（100k、二十年：S&P 500 变 672k，基金扣 3% + 1.8% 剩 469.8k）；Kelvin 立场确认表第 25 题",
 kw:"unit trust 基金 ut sales charge 手续费 管理费 management fee 佣金 benchmark fund manager etf 大盘 s&p 500 新手买什么 投资什么 跑不赢 agent",rel:["fear","timing","start"],
 params:[{k:"pv",l:"投资多少",u:"RM",d:()=>100000,min:1,main:1,cue:"投资 放 买"},{k:"y",l:"放几年",u:"年",d:()=>20,min:1,max:50,step:1,cue:"放 年"},{k:"sc",l:"Sales charge",u:"%",d:()=>3,max:10,step:.5,cue:"sales charge 手续费 佣金"},{k:"mf",l:"每年管理费",u:"%",d:()=>1.8,max:5,step:.1,cue:"管理费 management"}],
 ans:(c,P)=>{ const e=P.pv*Math.pow(1.1,P.y), f=P.pv*(1-P.sc/100)*Math.pow(1.1-P.mf/100,P.y), loss=Math.max(0,e-f);
  return {open:"你付钱请人来帮你投资，结果表现比直接买 ETF 还要差，你就亏咯。",
   tool:{t:"Unit trust 的两种收费",h:tTable(["收费","多少"],[["Sales charge（agent 佣金）","3% 到 5%；网上平台买大约 1.5%"],["Annual management fee","每年 1.5% 到 1.8%，亏钱也要付"]],-1)+tNote("90% 的基金经理，长期都跑不赢大盘。")},
   calc:[`${B(P.pv)} 放 ${P.y} 年：自己买 S&P 500（假设回报 10%），大约变 ${B(e,1)}；基金扣了 ${P.sc}% sales charge 和每年 ${P.mf}% 管理费，只剩 ${B(f,1)}，少了 ${KB(loss,1)}（${pc(e>0?loss/e:0)}）。`],
   fork:"已经买了的，Google 你那只基金的 fund fact sheet，看它有没有跑赢 benchmark。连续三年都输，就卖掉，直接买 ETF。",
   re:"千万不能因为觉得 1% 到 2% 的数字很小，就不去理会它。复利是爆发式的，费用也是反方向的复利。",
   so:"所以，普通人买 ETF 大盘就好；手上的基金跑不赢 benchmark，就换掉。",
   acts:[]}; }},
{id:"timing",cat:"inv",needs:"",cx:"",q:"股市现在很高，要等跌了才进场吗？",src:"观点卡《投资时机不重要》《DCA 定期定额》（Charles Schwab：每年 2,000、二十年，186k / 170k / 165k / 151k / 47k）",
 kw:"进场 时机 timing 等跌 股灾 崩盘 高点 新高 time the market dca 定期定额 定投 一次过 什么时候买 现在买 抄底 捡便宜",rel:["fear","utfee","start"],
 params:[{k:"m",l:"每个月投资",u:"RM",d:()=>500,min:1,main:1,cue:"每个月 每月 投"}],
 ans:(c,P)=>{ const s=P.m*12/2000;
  return {open:"投资的关键不是我要在什么时候进场，而是我全程都在市场。",
   tool:{t:"Charles Schwab 研究：五个人每年投 2,000 在 S&P 500，连续二十年",h:tTable(["他怎么投","二十年后"],[["每年都完美抓到最低点","186,000"],["每年一月一号一次过投","170,000"],["每个月定投","165,000"],["每次都买在最高点","151,000"],["一直不敢进场，放 FD","大约 47,000"]],3)},
   calc:[`照这个研究按比例算：你每个月投 ${B(P.m)}，二十年后，就算运气最差、每次买在最高点，也大约有 ${B(151000*s,1)}；一直等、不敢进场的，只有 ${B(47000*s,1)}，差了 ${KB(104000*s,1)}。`],
   fork:efFull()?"你的救命的钱已经存好了，不用等，每个月固定一天自动投。":"前提是救命的钱先存好。股价崩了拿救命的钱去捡便宜，这就是 time the market，和赌博没有差别。",
   re:"运气最差的人，也比很怕死的人多赚三倍。错过最好的十天，二十年的回报直接砍半；而且最好的日子，通常就在最慌乱的时候。",
   so:"所以，不要等跌了才买：每个月固定一天、固定数额，自动投进 ETF 大盘，坚持下去。",
   acts:[]}; }},
{id:"scam",cat:"inv",needs:"",cx:"",q:"有人说每个月保证赚 5%，可以投吗？",src:"观点卡《合理的投资回报率》《怎样查证执照》（高过 8% 到 12% 一般是骗局；巴菲特三十年平均 9.85%；查 FIMM、SC registry）",
 kw:"保证 回报 骗局 scam money game 传销 ponzi 骗子 稳赚 包赚 一个月赚 每个月赚 高回报 crypto 执照 sc fimm 投资计划 被骗",rel:["fear","utfee","timing"],
 params:[{k:"pm",l:"对方说每个月赚",u:"%",d:()=>5,max:50,step:.1,cue:"每个月 每月 一个月 赚 回报"},{k:"a",l:"你打算放",u:"RM",d:()=>50000,min:1,main:1,cue:"放 投 拿"}],
 ans:(c,P)=>{ const yr=Math.pow(1+P.pm/100,12)-1, ok=yr<=.12;
  return {open:"先看一个数字：合理的投资回报，一年大约是多少。",
   tool:{t:"合理的投资回报，一年大约多少",h:tTable(["放哪里","一年大约"],[["FD、MMF（包赚，但不是投资）","2% 到 4%"],["债券","4% 到 8%"],["股票长期（每年会上下 15% 到 25%）","8% 到 12%"],["巴菲特过去三十年平均","9.85%"]],-1)+tNote("看到投资计划告诉你高过 8% 到 12% 的，一般上都是骗局。")},
   calc:[ok?`每个月 ${P.pm}%，一年复利下来大约是 ${PB(yr)}，还在合理的范围里面。但「保证」这两个字就有问题：任何超过 4% 的，都不是包赚。`
     :`每个月 ${P.pm}%，一年复利下来就是 ${PB(yr)}，是巴菲特的 ${(yr/.0985).toFixed(1)} 倍。放 ${B(P.a)}，他说每个月给你 ${KB(P.a*P.pm/100)}。`],
   fork:"最简单的方式，就是看他有没有执照：基金 consultant 去 FIMM 网站查，理财规划、股票经纪去 SC 的 registry 查。SC 查不到，就不要去投。",
   re:"有人说每年稳定帮你赚超过 12%？那他一定比巴菲特更有钱。真的那么好赚，他自己早就上 Forbes 了。",
   so:"所以，「保证」加上高过 8% 到 12% 的回报，一般都是骗局；先查执照，查不到就不要碰。",
   acts:[]}; }},
{id:"passive",cat:"inv",needs:"",cx:"A",q:"要投资多少钱，才有每个月 RM5,000 被动收入？",src:"观点卡《被动收入要投资多少》《4%法则》《高股息 vs 成长股》（每月 5k：4% 法则 1.5 million、6% 股息约一百万）；Kelvin 立场确认表第 5、20 题",
 kw:"被动收入 passive income 股息 dividend 收息 每个月 不用工作 财务自由 4% 法则 maybank 高股息 成长股 靠股息 躺平",rel:["retire","million","start"],
 params:[{k:"pm",l:"每个月想要的被动收入",u:"RM",d:()=>5000,min:1,main:1,cue:"被动收入 每个月 每月 收入 股息"}],
 ans:(c,P)=>{ const yr=P.pm*12;
  return {open:"被动收入要多少本钱，看你用哪一种方式拿。",
   tool:{t:"公式：一年要的钱 ÷ 回报率 = 要准备多少",h:tTable(["做法","要准备"],[["4% 法则（6% 回报、4% 通胀，撑三十三年左右）","一年要的钱 ÷ 4%"],["靠 6% 的高股息股票（比如 Maybank）","一年要的钱 ÷ 6%"]],-1)+tNote("例子：每月 RM5,000，一年 RM60,000 ÷ 4% = RM1,500,000。")},
   calc:[`你要每月 ${B(P.pm)}，一年是 ${B(yr)}。照 4% 法则，要准备大约 ${KB(yr/.04)}；就算靠 6% 的股息，也要大约 ${B(yr/.06)}。`],
   fork:c.A<50?"你还没退休，被动收入其实一点都不重要：拿到股息也只是再投资。每月 RM500、三十年，成长型大约 RM1,100,000，高股息只有大约 RM502,000。"
     :"快退休了，稳定的股息就有用：股价跌 10%，扣掉 6% 的股息，实际只亏 4%。",
   re:"股息并不是免费的钱：一家公司给越高的股息，反而是因为没有太多地方可以再投资。要有一笔不小的资金，才有资格谈被动收入；少过一百万，先往副业去想。",
   so:"所以，还在累积财富的时候，不要追股息，买成长的 ETF 大盘；快退休了，才慢慢转去稳定收息。",
   acts:[]}; }},
{id:"biz",cat:"plan",needs:"E",cx:"E",q:"我想辞职创业，要先存多少钱？",src:"观点卡《创业前先存一年紧急存款》（每月开销五千 → 60k；生活费不是创业基金）；Kelvin 立场确认表第 8 题（还没定，用他视频里的「至少一年」）",
 kw:"创业 辞职 裸辞 做生意 开公司 开店 business 副业 生活费 一年 创业基金 business loan 自己做老板 franchise",rel:["ef","layoff","selfemp"],
 ans:c=>{ const need=c.E*12, gap=Math.max(0,need-c.efSaved);
  return {open:"如果今天你是认真打算创业，有一样东西你一定要准备好：至少一年的 emergency fund。",
   tool:{t:"创业前要准备好的",h:tSteps(["至少一年的生活费：这是生活费，不是创业基金，创业基金另外算","尽量不要借 business loan 来创业","先从副业开始：副业收入接近主业，又有一年的生活费，才辞职"],0)},
   calc:[`你每个月开销 ${B(c.E)}，一年就是 ${KB(need)}。${c.efSaved>0?`你的救命的钱现在有 ${B(c.efSaved)}，${gap>0?`还差 ${B(gap)}`:"已经够一年了"}。`:""}${gap>0&&c.sur>0?`每月存 ${rm(c.sur)}，大约 ${durTxt(Math.ceil(gap/c.sur))}就够。`:""}`],
   fork:"千万不要随随便便裸辞：没有储备，生意还没赚钱，你只会一直想马上看到钱，被逼去做赚快钱、没有未来的东西。一年后还是失败？回去打工，再存一年，再出来。",
   re:"创业不是每一次都要成功。你试两次、三次、四次、五次，成功一次就够了；前提是每一次失败，你都还站得起来。",
   so:`所以，先存好一年的生活费 ${rm(need)}，从副业开始；副业收入接近主业了，才辞职。`,
   acts:gap>0?[{l:"把这个变成目标",pri:1,goal:1,f:()=>openAdd("创业前存够一年生活费",{name:"创业前的一年生活费",target:gap,how:`问 Brader 算的：每月开销 ${rm(c.E)} × 12${c.efSaved>0?"，减掉救命的钱已经存的":""}`})}]:[]}; }},
{id:"networth",cat:"plan",needs:"",cx:"A",q:"我的净资产要怎么算？算多还是算少？",src:"已播出参考稿 03《如果净资产不达标，能如何改善？》（730k − 458k = 272k；35 岁：合格 100k、良好 200k、优秀 400k）；观点卡《净资产》",
 kw:"净资产 net worth 身家 总资产 总负债 资产 负债 达标 不达标 合格 理财成绩单 有多少钱 算多还是少",rel:["worth","nosave","card"],
 params:[{k:"as",l:"总资产",u:"RM",d:()=>730000,min:0,hint:"房子、车、存款、投资、EPF 加起来；先用 Brader 的例子",cue:"资产 有"},{k:"db",l:"总负债",u:"RM",d:()=>458000,min:0,hint:"房贷、车贷、卡债、PTPTN 加起来",cue:"负债 欠 债"}],
 ans:(c,P)=>{ const nw=P.as-P.db, hl=nw>=4e5?2:nw>=2e5?1:nw>=1e5?0:-1;
  return {open:"如果你才刚开始要理财，第一件事，我会建议你先算清楚自己的净资产。",
   tool:{t:"公式：总资产 − 总负债 = 净资产",h:tFml("总资产 − 总负债 = 净资产")+tNote("例子：房子 RM500,000 + 存款 RM100,000 + 投资 RM50,000 + EPF RM80,000 = RM730,000；减掉房贷 RM400,000、车贷 RM50,000、信用卡 RM8,000，净资产就是 RM272,000。")+tTable(["35 岁（家庭收入大约 RM7,000）","净资产"],[["合格","RM100,000"],["良好","RM200,000"],["优秀","RM400,000"]],hl)},
   calc:[nw>=0?`${B(P.as)} − ${B(P.db)} = ${KB(nw)}。`:`${B(P.as)} − ${B(P.db)} = ${KB(nw)}，是负的。`],
   fork:nw<0?"净资产是负的，代表你欠的比你有的多。先处理高利息的债，不要再借。"
     :c.A<35?`你今年 ${c.A} 岁，还没到 35 岁，这张表可以当成接下来几年的目标。`
     :c.A>40?"这张表是给 35 岁左右的人参考的。过了 40 岁，可以看「应该要有多少钱才算财务健康」那一题的倍数。"
     :hl>=0?`以 35 岁来看，你是「${["合格","良好","优秀"][hl]}」。`:"以 35 岁来看，还没到合格的 RM100,000。先看你的钱是不是都花在了大开销上。",
   re:"收入高，不代表你真的越来越有钱。月薪从 RM5,000 涨到 RM10,000，但是贷款、消费也一直增加，其实你的财富根本没有增加。",
   so:"所以，净资产就是你的理财成绩单：刚开始理财，每个月 check 一次；理财了一段时间，一年 check 一次就够了。",
   acts:[]}; }},
{id:"selfemp",cat:"retire",needs:"I",cx:"IA",q:"我是老板、自雇，没有 EPF，退休怎么办？",src:"观点卡《老板要有保底机制》《储蓄率比回报率重要》《PRS》（薪水 20% 进 EPF 或 PRS；没有 EPF 储蓄率至少 30%）",
 kw:"老板 自雇 self employed freelance freelancer 自由职业 commission 佣金 没有 epf 没有公积金 做生意 退休 prs 自愿供款 grab 保底",rel:["epf","retire","biz"],
 params:[{k:"p",l:"每个月放进退休户口",u:"RM",d:c=>Math.max(10,Math.round(c.I*.2/10)*10),min:1,main:1,hint:"Brader 建议：薪水的 20%",cue:"每个月 每月 放 存"}],
 ans:(c,P)=>{ const yrs=Math.max(0,60-c.A), f=fv(0,P.p,mrate(.055),yrs*12);
  return {open:"打工的人再怎么乱花，EPF 还是会帮他存 23%；老板、拿 commission 的人没有。Brader 看到很多不够钱退休的，都是没有 EPF 的人。",
   tool:{t:"老板要给自己一个保底机制",h:tSteps(["从薪水拿 20% 放进 EPF（自愿供款）或 PRS，当 backup plan","给自己一个固定的薪水，公司的利润等年尾真的出来再拿","没有 EPF 的人，储蓄率至少 30%"],0)},
   calc:[`以你的净收入 ${B(c.I)}，20% 是 ${B(c.I*.2)}，储蓄率 30% 是 ${B(c.I*.3)}。`,yrs>0?`每个月放 ${B(P.p)} 进 EPF（假设 5.5%），${yrs} 年后大约有 ${KB(f,1)}。`:`你今年 ${c.A} 岁，已经到了退休的年龄，这一部分是给还在工作的人算的。`],
   fork:"In case 生意失败了，你至少还有 EPF、PRS、股票的钱，不会到头来什么都没有。",
   re:"做老板，千万不要只想着生意会一直好下去。十年后生意还在不在都是问号；传统投资，是唯一一个你能预计回报的。",
   so:"所以，每个月固定拿薪水 20% 放进 EPF 或 PRS，生意再好也不要停。",
   acts:[]}; }},
{id:"epf3",cat:"retire",needs:"",cx:"A",q:"EPF 第三户口（Akaun Fleksibel）的钱，要不要拿出来？",src:"观点卡《EPF Account 3》（提五千提前消费，三十年后损失约 25k）",
 kw:"epf 第三户口 account 3 akaun fleksibel 户口3 提款 拿出来 提出来 kwsp 灵活户口 akaun 3",rel:["epf","card","ef"],
 params:[{k:"a",l:"想拿出来多少",u:"RM",d:()=>5000,min:1,main:1,cue:"拿 提 拿出来"}],
 ans:(c,P)=>{ const yrs=Math.max(0,60-c.A), lost=P.a*Math.pow(1.055,yrs), hasCard=liveDebts().some(d=>d.kind==="card");
  return {open:"第三户口的钱是拿来应急的，不是拿来提前消费的。",
   tool:{t:"EPF 的三个户口（2024 年起，每月供款这样分）",h:tTable(["户口","比例","什么时候可以拿"],[["Akaun Persaraan（第一户口）","75%","55 岁"],["Akaun Sejahtera（第二户口）","15%","买房、学费，或 50 岁"],["Akaun Fleksibel（第三户口）","10%","随时"]],2)},
   calc:yrs>0?[`你今年 ${c.A} 岁。现在拿 ${B(P.a)} 出来花掉；如果留在 EPF（假设 5.5%），到 60 岁大约是 ${KB(lost,1)}。你损失的不是 ${rm(P.a)}，是这个数字。`]
     :[`你今年 ${c.A} 岁，这一题是给还在供 EPF 的人算的。`],
   fork:hasCard?"你有卡债。这是 Brader 最鼓励的用法：拿来还卡债，马上摆脱 18% 的利息，信用评分也会提高；前提是还完不要再刷回去。"
     :"如果有卡债，拿来还卡债是最好的用法。没有卡债、已经有救命的钱的人，就不要拿出来，也不需要拿出来投资，不然等一下不小心用掉就更加不好。",
   re:"很多人觉得第三户口随时可以拿，不拿白不拿。其实提五千出来享受，损失的从来不是五千。",
   so:"所以，没有急用就留在 EPF；真的要拿，最好是拿去还 18% 的卡债。",
   acts:[]}; }},
{id:"invprop",cat:"carhouse",needs:"",cx:"",q:"买第二间房子来投资，划算吗？",src:"观点卡《投资房地产要算清楚》（RM560,000 的房：以为赚 221k，实际只赚约 29k；同样 100k 放 S&P 500 五年赚 61k）",
 kw:"投资房地产 第二间房 第二间屋 投资房 收租 租金 产业投资 property investment 房地产 升值 炒房 reit 出租",rel:["rent","house","utfee"],
 params:[{k:"p",l:"房价",u:"RM",d:()=>560000,min:1,main:1,cue:"房价 房子 屋"},{k:"rent",l:"每月租金",u:"RM",d:()=>2000,min:0,cue:"租金 月租 租"}],
 ans:(c,P)=>{ const pay=lpmt(P.p*.9,.05/12,360), yr=(pay-P.rent)*12+P.p*.02;
  return {open:"「爷爷 1970 年 RM100,000 买的房子，现在涨到一百万。」你们有没有算过，五十年花了多少维修、付了多少利息？",
   tool:{t:"Brader 算给你看：RM560,000 的房，五年后",h:tTable(["项目","大约"],[["五年后升值到","RM680,000"],["还欠银行","RM459,000"],["以为赚了","RM221,000"],["扣掉首期和装修 RM100,000、五年贴的 RM92,000","实际只赚 RM29,000"],["同样 RM100,000 放 S&P 500（10%）五年","赚 RM61,000"]],3)},
   calc:[`房价 ${B(P.p)}：贷 90%、5%、三十年，月供大约 ${B(pay)}；租金 ${B(P.rent)}。再加维修、管理费、cukai tanah，大约房价 2%，${yr>0?`第一年要自己拿出大约 ${KB(yr,1)}`:`第一年还多出大约 ${KB(-yr,1)}`}。`],
   fork:yr>0?"什么情况才有利润？买到比市场低很多的（以前 RM600,000、现在拍卖 RM350,000），租金又收得高。":"租金够付月供和维修，这种才有机会赚。不过还是要算清楚首期、装修和 agent commission 这些隐藏费用。",
   re:"房地产是高风险、高杠杆的投资。不要只看表面、乱听别人讲，就去贷款买 property 来投资。",
   so:"所以，先把每年要贴的钱算清楚再买；想投资房地产又怕买错，可以考虑 REIT。",
   acts:[]}; }},
{id:"lend",cat:"family",needs:"E",cx:"E",q:"朋友、亲戚跟我借钱，要借吗？",src:"观点卡《朋友借钱不还》（借钱要打最坏的打算；RM5,000 以下可以走 Small Claims）",
 kw:"借钱 朋友 亲戚 兄弟姐妹 家人 借我 借给 不还 欠钱不还 讨债 small claims 收不回来 担保",rel:["ef","couple","layoff"],
 params:[{k:"a",l:"他要借多少",u:"RM",d:()=>3000,min:1,main:1,cue:"借 要借 借我"}],
 ans:(c,P)=>{ const m=P.a/c.E, mt=(m>=10?Math.round(m):Math.floor(m*10)/10)+" 个月";
  return {open:"如果你要借人钱，我觉得你就要打最坏的打算：这笔钱，你是收不回来的。",
   tool:{t:"借之前，先问自己三件事",h:tSteps(["这笔钱收不回来，我 OK 吗？","不 OK，就讲「对不起，我的原则是不借钱」，以免伤感情","真的借了，留好转账单和借钱的 message"])+tNote("收不回来：RM5,000 以下可以自己走 Small Claims，去 Magistrate Court 填 Form 198，不用请律师，对方也不能请；只能追讨六年内的钱。")},
   calc:[`${B(P.a)} 等于你 <b class="n kn">${mt}</b>的开销（每月 ${B(c.E)}）。${c.efSaved>0?`也是你救命的钱的 ${PB(Math.min(9.99,P.a/c.efSaved))}。`:""}`],
   fork:P.a>5000?"超过 RM5,000，就不能走 Small Claims 自己追了。借之前想清楚。":"就算真的收不回来，RM5,000 以下还可以自己走 Small Claims 追讨。不过最好的情况，是一开始就只借你送得起的数目。",
   re:"很多人借钱是因为不好意思拒绝，结果钱没了，感情也没了。「对不起，我的原则是不借钱」，可以当作你的原则。",
   so:"所以，只借你送得起的数目；送不起，就讲「我的原则是不借钱」。",
   acts:[]}; }},
{id:"impulse",cat:"spend",needs:"I",cx:"I",q:"很想买一样东西，怎么知道该不该买？",src:"观点卡《冲动消费 SOP》《把钱换成工作小时》（月薪一万：时薪 62.5，RM5,000 包 = 80 小时；买三次测试）",
 kw:"冲动消费 想买 该不该买 买不买 手机 iphone 名牌包 包包 购物 shopee lazada 网购 promotion 打折 买三次 工作小时 时薪 bnpl 分期 installment 负担得起",rel:["nosave","budget","carkeep"],
 params:[{k:"p",l:"东西的价钱",u:"RM",d:()=>5000,min:1,main:1,cue:"买 价钱 价格 卖"}],
 ans:(c,P)=>{ const hr=c.I/160, h=hr>0?P.p/hr:0, d=h/8, n3=c.sur>0?P.p*3/c.sur:0;
  return {open:"以后当你要乱消费时，先问自己：你买的这样东西，值得你用多少小时的生命去换？",
   tool:{t:"两个测试",h:tTable(["测试","怎么做"],[["买三次测试","这个东西你有能力买三次吗？会有压力，就放回去"],["换成工作小时","时薪 = 月薪 ÷ 20 天 ÷ 8 小时；价钱 ÷ 时薪 = 要做几个小时"]],-1)+tNote("例子：月薪 RM10,000，时薪 RM62.5；RM5,000 的名牌包，等于做 80 个小时。")},
   calc:[`你的时薪大约 <b class="n">${fmtMoney(Math.round(hr*10)/10,{exact:1})}</b>。${rm(P.p)} 等于你要做 <b class="n kn">${Math.round(h)} 个小时</b>，差不多 ${Math.max(1,Math.round(d))} 天。买三次是 ${B(P.p*3)}${n3>0?`，要用掉你 ${n3>=10?Math.round(n3):Math.round(n3*10)/10} 个月的盈余`:""}。`],
   fork:"看到「每个月只供 RM200」才觉得负担得起，那你就不要买。不要只看每月分期（installment），要看总数；过得了买三次测试，才用 0% installment 做有计划的消费。",
   re:"Promotion 不是省钱：一千块的东西卖六百，你不是省了四百，而是多花了六百。很多时候我们只是当下喜欢，走出店面、等到第二天，欲望就消失了。",
   so:"所以，先过买三次测试；不是百分之百需要，就延迟三天，再问自己一次。",
   acts:[]}; }},
{id:"budget",cat:"flow",needs:"I",cx:"IE",q:"记账一直坚持不了，要怎么控制开销？",src:"观点卡《记账不 work》《用一张 debit card 控制开销》《零基预算》",
 kw:"记账 记帐 坚持不了 控制开销 控制消费 管钱 乱花 花太多 预算 budget debit card top up 零基预算 一张卡 月底没钱 钱不知道去哪",rel:["nosave","split","impulse"],
 params:[{k:"dc",l:"每月放进 debit card 的钱",u:"RM",d:c=>Math.max(100,Math.round(c.I*.3/100)*100),min:0,main:1,hint:"吃喝玩乐这些不固定的开销",cue:"放 debit 零用 每月"}],
 ans:(c,P)=>{ const ex=c.hasE?c.E/c.I:0;
  return {open:"记账只能让你知道自己花了多少钱，并不能控制你的消费。你不能靠意志力理财，而是要有工具。",
   tool:{t:"不靠意志力，靠一张空的 debit card",h:tSteps(["拿 12 个月的 bank statement 和信用卡账单，总额除以 12，就是你真实的开销","开一张空的 debit card，每个月固定放一笔钱进去","网购、Touch 'n Go、ShopeePay、GrabPay，不固定的开销全部只用这张卡","花完就没有了；不够就 top up RM200，拿多了你自己会不好意思"])},
   calc:[`你每个月放 ${B(P.dc)} 进去，平均一天大约 ${B(P.dc/30)}。到了 20 号只剩 RM500，接下来每天最多花 RM50，自然不会冲动去吃一百块的火锅。`],
   fork:!c.hasE?"先在「我的资料」填好开销，我帮你看开销占收入多少。":ex>.85?`你的开销是净收入的 ${PB(ex)}，超过 85% 了。先用这张卡，把不固定的开销压下来。`:`你的开销是净收入的 ${PB(ex)}，还在 85% 以内。用这张卡，是为了让你知道钱到底花去了哪里。`,
   re:"这样做不是为了限制你，而是让你意识到自己一直都有过度开销。99% 的人一开始理财，都会花超出预算。",
   so:"所以，不要再逼自己记账：一拿到薪水先转去储蓄，再把一笔固定的钱放进 debit card，花完就停。",
   acts:[{l:"帮我算开销",f:()=>openSpend()}]}; }},
];
/* 每题再加：ask = 口语问法（整句对得上加分）、kw 补充、cx = 句子里的数字可以换掉哪些资料（I 收入、E 开销、D 月供、A 年龄）、
   cue = 参数旁边会出现的字（用来把句子里的数字放对位置）、main = 句子里只有一个金额时放进哪一个参数。答案本身没有改。 */
const ASK_PLUS={
 ef:{cx:"IE",ask:["紧急备用金要存几个月","emergency fund 放哪里好","救命钱要存多少才够","我应该存多少备用金","ef 放 mmf 还是 fd"],kw:"几个月 mmf money market fund 应急 放哪里好 存够了没 没有存款"},
 split:{cx:"IE",ask:["薪水怎么分配比较好","每个月存多少才对","50 20 30 是什么","我月入 3k 怎么分配","收入要怎么分"],kw:"分配 储蓄率 每月存多少 理财比例 532 622"},
 nosave:{cx:"IED",ask:["为什么我存不到钱","每个月都月光怎么办","钱都不知道花去哪里","月底就没钱了","薪水都不够用"],kw:"月光族 月底没钱 存不了 储蓄不到 没有储蓄 钱不够用 不够用 不够花"},
 "100k":{ask:["第一桶金要多久","怎样存到第一个十万","多久可以存到 10 万"],kw:"第一桶金 十万块 100k 存到",cue:{pv:"已经 现在有 存了 有了",m:"每个月 每月 存 可以存"}},
 flexi:{ask:["多余的钱拿去还房贷还是投资","要不要提早还清房贷","flexi loan 多放钱进去好吗","房贷要不要早点还完"],kw:"提早还 还清房贷 flexi loan 多放 debt free",cue:{m:"每个月 多出来 每月",r:"利率 利息 房贷"}},
 card:{cx:"IE",ask:["有卡债要先还还是先存紧急基金","先还信用卡还是先存钱","欠信用卡要不要先投资","先还债还是先存钱"],kw:"先还债 先存钱 先投资",cue:{b:"卡债 欠 信用卡",r:"利息 利率"},main:"b"},
 dsr:{cx:"ID",ask:["我的贷款会不会太多","每个月供多少才安全","dsr 多少才健康","负债比率多少才对"],kw:"负债比率 debt service ratio debt 负债 供太多 太多贷款 车贷 房贷 供车 供屋 收入 占收入"},
 car:{cx:"ID",ask:["我月薪 3k 可以买车吗","我能买多少钱的车","买得起什么车","月入 5000 买什么车","买车首期要放多少"],kw:"买得起 车价 多少钱的车 新车 首期 downpayment 刚出来工作"},
 house:{cx:"ID",ask:["我可以买多少钱的房子","月入 8k 买得起房子吗","银行会批我多少房贷","买房首期要准备多少"],kw:"买得起房 房价 首期 downpayment 银行批多少 第一间房 预算 first house 太早"},
 rent:{ask:["租房还是买房好","租屋会不会浪费钱","租房是不是帮别人供房子","租好还是买好"],kw:"租屋 浪费 帮人供",cue:{p:"房价 房子",rent:"租金 月租 租"},main:"p"},
 carhouse:{cx:"ID",ask:["先买车还是先买房","车和房子哪个先","可以同时买车买房吗"],kw:"哪个先 同时供"},
 retire:{cx:"AE",ask:["我要存多少钱才可以退休","想 50 岁退休要多少钱","财务自由需要多少钱","退休要准备几百万"],kw:"财务自由 退休要多少 退休金够吗 提早退休",cue:{ra:"退休 想",sp:"花 开销 生活费 每月"}},
 epf:{cx:"AIE",ask:["只靠 epf 够退休吗","公积金够不够我退休","kwsp 的钱够用吗","退休光靠公积金可以吗"],kw:"公积金 够用 退休够吗 epf 够不够",cue:{bal:"epf 现在有 公积金 户口",gross:"月薪 薪水 工资 gross",sp:"花 开销 每月"}},
 edu:{ask:["孩子读大学要存多少","小孩教育基金要准备多少","孩子出国留学要多少钱","sspn 要存多少"],kw:"教育基金 学费 留学 sspn 读书 大学费用",cue:{age:"孩子 小孩 儿子 女儿",per:"学费 一年 每年",yrs:"读"}},
 order:{cx:"IE",ask:["好几个目标先存哪个","目标太多怎么排","先存钱还是先投资还是先还债","理财的顺序是什么"],kw:"理财顺序 九大阶梯 先后 优先 排顺序 好多东西 没有存款"},
 worth:{cx:"IA",ask:["我这个年纪应该有多少钱","30 岁要有多少存款","40 岁应该存到多少","我算不算落后"],kw:"同龄人 落后 应该存到 存款多少才正常 应该有多少 算多吗",cue:{have:"有 资产 投资"}},
 ins:{cx:"I",ask:["保险要买多少才够","人寿保额要多少","保费占收入多少才对","每个月保险花多少"],kw:"保额 保费 人寿 买多少保险 年薪十倍 太多 保费太贵 保险太多"},
 tax:{ask:["怎样合法省税","有什么可以扣税","prs 和 sspn 可以扣多少税","怎么拿回 tax refund"],kw:"省税 扣税 tax relief prs sspn 少交税",cue:{br:"税率 tax bracket bracket"}},
 raise:{cx:"A",ask:["加薪了多出来的钱怎么用","拿到 bonus 应该怎么分","花红要怎么用"],kw:"花红 bonus 年终 加人工 多出来的钱",cue:{r:"加 多了 涨"},main:"r"},
 start:{cx:"A",ask:["钱不多可以开始投资吗","几岁开始投资比较好","等有钱才投资可以吗","年轻人要投资吗"],kw:"开始投资 钱很少 小额投资 迟一点 年轻 学生",cue:{m:"每个月 每月 投"},main:"m"},
 fear:{ask:["投资会不会亏钱","怕亏钱不敢投资","股票亏了怎么办","投资安全吗"],kw:"亏钱 不敢投资 风险 波动 害怕 下跌 风险高"},
 couple:{cx:"I",ask:["结婚后钱要怎么管","夫妻要不要 joint account","老公老婆的钱分开还是一起","另一半乱花钱怎么办"],kw:"joint account 分开 一起管 私房钱 谈钱",cue:{p:"另一半 老公 老婆 太太 丈夫",own:"零用钱 各自"}},
 layoff:{cx:"ED",ask:["被裁员了怎么办","失业了钱可以撑多久","明天被炒钱够用吗"],kw:"撑多久 失业 被裁 runway 倒闭",cue:{cash:"存款 现金 有 存了"},main:"cash"},
 million:{cx:"AIE",ask:["怎样变成百万富翁","每个月投资多少才有一百万","几年可以存到一百万"],kw:"一百万 百万富翁 多少年",cue:{y:"年后 年内 年"}},
 minpay:{kw:"利息怎么算",ask:["信用卡利息怎么算","只还最低还款可以吗","信用卡只还 5% 会怎样","每个月只还 minimum 有问题吗","信用卡还一部分可以吗"]},
 cardhelp:{ask:["卡债还不起怎么办","欠了很多信用卡还不完","卡债太多压力很大","要不要去 akpk"]},
 flat:{kw:"车贷利率 车贷 其实",ask:["personal loan 利率怎么看","平息和实际利率有什么分别","4% 的私人贷款便宜吗","车贷利息怎么算"]},
 ccuse:{ask:["信用卡要怎么用","信用卡好还是 debit card 好","信用卡额度要多少","怎样用信用卡赚 cashback"]},
 ctos:{kw:"信用卡 买房 房贷 影响",ask:["ctos 分数低怎么办","ccris 有迟还记录会怎样","贷款被拒怎么办","怎样提高信用评分"]},
 refi:{ask:["要不要 refinance","房贷转银行划算吗","refinance 可以省多少"]},
 carkeep:{ask:["车驾几年换比较好","要不要换新车","车子几年换一次"]},
 savins:{ask:["储蓄保险值得买吗","投资型保险好吗","agent 推荐的储蓄计划要买吗","保险加投资的配套好吗"]},
 medcard:{kw:"保费起 repricing",ask:["医药卡怎么选","medical card 要买多少","医药卡要看什么"]},
 will:{ask:["要不要写遗嘱","需要做信托吗","我死后钱怎么给家人"]},
 fdsafe:{ask:["钱放 fd 安全吗","放银行就好了吧","存银行有什么不好","为什么不能只放定存"]},
 utfee:{ask:["unit trust 值得买吗","基金手续费贵吗","agent 卖的基金好吗","新手应该买什么投资","买 etf 还是基金"]},
 timing:{ask:["现在可以进场吗","股市高要等跌吗","什么时候买股票最好","要不要等股灾才买"]},
 scam:{ask:["每个月保证回报可以投吗","这个投资是不是骗局","有人说稳赚不赔","朋友介绍的高回报投资"]},
 passive:{ask:["要多少钱才可以靠股息生活","被动收入要投资多少","靠股息退休要多少钱"]},
 biz:{ask:["想辞职创业要存多少","创业前要准备什么","要不要裸辞去做生意"]},
 networth:{ask:["净资产怎么算","我的身家算多还是少","我的净资产达标吗"]},
 selfemp:{ask:["没有 epf 怎么准备退休","自雇人士怎样存退休金","老板没有公积金怎么办"]},
 epf3:{ask:["epf 第三户口要不要提","account 3 的钱可以拿来用吗","要不要把 akaun fleksibel 拿出来"]},
 invprop:{ask:["买第二间房投资好吗","买房收租划算吗","投资房地产会赚吗"]},
 lend:{ask:["朋友借钱要借吗","亲戚跟我借钱怎么办","借钱给别人不还怎么办"]},
 impulse:{ask:["很想买 iphone 要买吗","怎样控制冲动消费","这个东西该不该买","买名牌包值得吗"]},
 budget:{kw:"零用钱 不固定开销",ask:["记账记不下去","怎样控制开销","总是乱花钱怎么办","怎样做预算"]}
};
ASK.forEach(q=>{ const x=ASK_PLUS[q.id]; if(!x) return; if(x.ask) q.ask=x.ask; if(x.kw) q.kw+=" "+x.kw; if(x.cx!=null) q.cx=x.cx;
  (q.params||[]).forEach(p=>{ if(x.cue&&x.cue[p.k]&&!p.cue) p.cue=x.cue[p.k]; if(x.main===p.k) p.main=1; }); });
let ASKCAT="all", ASKQ="", ASKLAST=null, ASKACTS=[], ASKFROM=null;   // ASKFROM：从搜索打的句子选进来的 {id, text, pk 参数, xk 资料}
const ASKX={};   // 句子里的数字换掉的收入 / 开销 / 月供 / 年龄（只在这一题、这一次，不存）
const ASKP={};   // numbers you typed into a question; only for this visit, not saved
function askParams(q,c){ const P={}, e=ASKP[q.id]||{}; (q.params||[]).forEach(p=>{ P[p.k]=p.k in e?e[p.k]:p.d(c); }); return P; }
function askSuggest(c){
  const out=[], add=id=>{ if(!out.includes(id)) out.push(id); }, act=activeSorted(), ty=new Set(act.map(g=>g.type));
  if(!c.efGoals.length||!efFull()) add("ef");
  if(c.hasI&&c.D/c.I>.35) add("dsr");
  if(c.hasI&&c.hasE&&c.sur/c.I<.2) add("nosave");
  if(!c.hasI) add("split");
  if(liveDebts().some(d=>d.kind==="card")) add("minpay");
  if(S.job==="pre") add("biz");
  [["car","car"],["house","house"],["retire","epf"],["education","edu"],["wedding","couple"]].forEach(([t,id])=>{ if(ty.has(t)) add(id); });
  if(act.length>=3) add("order");
  ["worth","start","retire"].forEach(add);
  return out.slice(0,3);
}
const ASK_T2S="丟丢並并亂乱亞亚佈布佔占併并來来侶侣侷局係系俬私倆俩個个們们倫伦側侧備备傢家傭佣傳传債债傷伤僱雇價价億亿儘尽優优儲储兒儿內内兩两冊册凈净凍冻別别刪删則则剛刚創创劃划動动務务勵励勸劝匯汇區区卻却卽即厤历參参員员唸念問问啓启啟启喫吃單单嗎吗嘍喽噹当嚇吓嚮向嚴严囑嘱圍围圓圆圖图團团執执堅坚報报場场塊块墻墙壓压壞坏壽寿夠够奬奖娛娱媽妈學学實实審审寫写寵宠寶宝專专尋寻對对屜屉層层屬属峴岘島岛嵗岁師师帳帐帶带幀帧幣币幫帮幾几庫库廠厂廢废廣广廳厅張张強强彆别彈弹彔录彙汇後后從从復复徵征愛爱態态慣惯慮虑慶庆慼戚慾欲憑凭應应懷怀戶户捨舍捲卷掃扫換换損损摺折撐撑撿捡擁拥擇择擊击擋挡擔担據据擠挤擬拟擺摆攢攒攤摊敎教敗败敵敌數数斷断於于昇升時时暫暂曆历曏向書书會会朮术査查桿杆條条棄弃棊棋業业極极構构槍枪槓杠樂乐樓楼標标樣样機机橫横檔档檢检檯台檳槟欄栏權权歐欧歡欢歲岁歷历歸归殘残氣气決决沒没沖冲況况淨净淺浅減减測测準准溫温滙汇滾滚滿满漣涟漲涨漸渐潔洁潤润濟济瀏浏災灾為为無无煙烟煩烦爲为爺爷牆墙犧牺狀状獎奖現现環环產产産产畢毕畫画畵画當当疊叠療疗發发盃杯盡尽盤盘眞真矯矫碩硕確确磯矶礎础祕秘禮礼稅税種种稱称穀谷積积穩稳窮穷竪竖筆笔箇个節节範范簡简簽签籤签糧粮糰团糾纠紀纪約约紅红紐纽紙纸級级紛纷細细紹绍終终組组結结絕绝絡络給给統统絶绝綁绑經经綠绿綫线維维網网綵彩緊紧緑绿線线編编緩缓緻致縮缩總总績绩繫系繳缴繼继續续纍累纔才罰罚罵骂義义習习翫玩聞闻聯联聲声職职聽听脩修脫脱脹胀腦脑腳脚臺台與与舉举舊旧華华菸烟萬万葯药蒐搜蓋盖蔘参薦荐藍蓝藥药蘭兰處处虛虚號号虧亏蝕蚀螢萤術术衕同衚胡衝冲裏里補补裝装裡里製制複复襬摆覈核見见規规視视親亲覺觉覽览觀观觸触訂订計计訊讯討讨託托記记訣诀設设許许訴诉註注証证詐诈評评詞词試试話话該该詳详誌志認认語语誤误說说説说誰谁調调談谈請请論论講讲證证識识議议讀读變变讓让豎竖貓猫負负財财貨货責责貴贵貶贬買买貸贷費费貼贴資资賠赔賣卖賬账賭赌賺赚購购贏赢趕赶車车軟软較较載载輕轻輛辆輩辈輪轮輯辑輸输轉转辦办辭辞迴回這这連连進进遊游運运過过達达遠远適适遲迟選选遺遗邁迈還还邊边醫医釐厘釦扣鈕钮鈡钟銀银銷销錄录錢钱錯错録录錶表鍋锅鍵键鍾钟鎖锁鏈链鐘钟長长門门閃闪閉闭開开閑闲閒闲間间閤合閱阅閲阅闆板關关陞升陰阴陽阳隊队階阶際际隨随險险隱隐隻只雙双離离難难雲云電电靈灵靜静韆千響响頁页頂顶項项順顺預预頓顿領领頭头頻频題题額额顏颜顔颜願愿類类顧顾顯显風风颱台飄飘飛飞飯饭飾饰養养餘余饋馈馬马馳驰駁驳駐驻駕驾駡骂騙骗驟骤體体髮发鬆松鬍胡鬧闹鮮鲜麪面麫面麵面麼么麽么黃黄點点齡龄齣出龐庞𡻕岁";   // 繁体 → 简体，每两个字一对（只收网页里用得到的字）
const T2S=(()=>{ const m=new Map(), a=Array.from(ASK_T2S); for(let i=0;i+1<a.length;i+=2) m.set(a[i],a[i+1]); return m; })();
/* ---- 问 Brader：听得懂更多问法（全部在这个网页里算，不连网、不用 AI） ----
   1. 先统一写法：全形变半形、大写变小写、繁体变简体（ASK_T2S 对照表）。
   2. 同义词展开（ASK_SYN）：一组里的说法都换成同一个记号，例如「卡债 / 信用卡欠钱 / credit card debt」。
      三个字以上的说法打错一个字也认得（公基金 → 公积金）；英文拼错一两个字母也认得（refinace）。
   3. 打分：同义词记号 + 两个字一组（bigram）+ 英文字，每一项按「几题有它」加权（越少题有，分数越高）；
      每题自己的口语问法（ask）整句对得上，再加分。
   4. 分数不够高 → 「这题还没有，最接近的是……」列 2 到 3 题。
   5. 句子里的数字（3k / 3千 / RM3,000 / 三千 / 18% / 30岁 / 5年）照旁边的字，带进那一题的参数或收入、开销、年龄。 */
const ASK_SYN=[
 "卡债|信用卡债|信用卡欠钱|信用卡欠款|信用卡的债|欠信用卡|欠卡债|卡欠|卡数|刷爆|爆卡|cc debt|credit card debt|hutang kad kredit|kad kredit hutang",
 "信用卡|credit card|creditcard|cc|kad kredit|信用咭|信用卡片",
 "最低还款|minimum payment|还最少|付最少|最低额|min payment|minimum|最低还|最少还|还最低|只还一点",
 "救命的钱|救命钱|备着|以备不时之需|不时之需|万一出事|万一有事|突然要用钱|临时要用钱|突发状况|备用金|紧急基金|紧急存款|紧急备用金|紧急储备|应急钱|应急金|急用钱|预备金|emergency fund|emergency|ef|duit kecemasan|急用|紧急用|紧急的时候|应急|紧急状况|紧急金|急用金",
 "公积金|epf|kwsp|i-akaun|iakaun|公积金局",
 "第三户口|account 3|第3户口|第3个户口|akaun 3|akaun fleksibel|fleksibel|第三户头|户口3|户口三|第三个户口|acc 3|灵活户口",
 "首期|downpayment|down payment|头期|首付|dp|deposit 房子",
 "月薪|薪水|工资|人工|薪金|薪资|salary|gaji|月入|income|收入|净收入|一个月拿|进账|入账|出粮|领薪水|拿薪水|paycheck|payday|发薪",
 "开销|开支|支出|花费|花销|生活费|expenses|expense|belanja|每个月花|一个月花",
 "车|汽车|car|kereta|city|civic|vios|yaris|camry|alza|aruz|ativa|persona|iriz|exora|x50|x70|hrv|hr-v|crv|cr-v|almera|mazda|nissan|kia|hyundai|vellfire|alphard|myvi|proton|perodua|honda|toyota|bezza|axia|saga|tesla|byd|bmw|mercedes|车子",
 "房子|房屋|屋子|house|rumah|condo|apartment|property|房产|产业|买屋|楼|公寓|排屋",
 "房贷|房屋贷款|housing loan|home loan|mortgage|屋贷|屋子贷款|房子贷款|供屋|供房",
 "车贷|汽车贷款|car loan|hire purchase|hp loan|供车",
 "私人贷款|personal loan|个人贷款|私人借贷|pinjaman peribadi",
 "贷款|loan|pinjaman|借贷|借款",
 "保险|insurance|insuran|takaful|保单|保费|买保险|policy",
 "医药卡|medical card|medical insurance|医疗卡|医药保险|医疗保险|住院保险|med card",
 "人寿|life insurance|人寿保险|寿险|term life|定期人寿|保额",
 "储蓄保险|savings plan|saving plan|储蓄型保险|投资型保险|investment linked|investment-linked|ilp|投资联结|储蓄型保单|投资型保单|教育保险|退休保险",
 "投资|invest|investment|investing|labur|pelaburan|投资理财|理财投资",
 "股票|stock|stocks|saham|股市|stock market|炒股|股价",
 "etf|指数基金|index fund|s&p500|s&p 500|sp500|s and p|voo|标普|大盘|vt",
 "基金|unit trust|ut|单位信托|mutual fund|基金经理|fund manager",
 "退休|retire|retirement|pencen|pension|bersara|养老|退休金|retired",
 "存钱|储蓄|saving|savings|save money|save|simpan duit|储钱|攒钱|存一笔",
 "定期存款|fd|fixed deposit|定存|银行定期|放银行|存银行|放在银行|存在银行|银行里|储蓄户口|savings account",
 "孩子|小孩|儿子|女儿|kids|kid|anak|children|child|宝宝|子女|儿女|baby",
 "夫妻|老婆|太太|老公|丈夫|wife|husband|另一半|配偶|spouse|伴侣|男朋友|女朋友|情侣|结婚|婚后|另外一半",
 "父母|爸妈|爸爸妈妈|parents|老爸老妈",
 "朋友|亲戚|兄弟|姐妹|哥哥|弟弟|姐姐|妹妹|堂弟|表弟|表妹|cousin|friend|friends|kawan|同事|兄弟姐妹|表哥|表姐|堂哥",
 "借钱|借我钱|开口借|开口跟我借|担保人|做担保|当担保|guarantor|penjamin|跟我借|向我借|找我借|借给|借他|借她|pinjam|borrow|lend|借一笔",
 "遗嘱|will|wasiat|遗书|写遗嘱",
 "遗产|传承|我死了|死了以后|死了之后|死掉|去世|离世|身故|不在了|nominee|penama|受益人|beneficiary|过世|死后|走了以后|离开以后|inheritance|harta pusaka",
 "信托|trust|amanah|trust fund",
 "创业|辞职创业|开公司|开店|自己创业|start business|startup|start up|bisnes sendiri|自己开|开档|摆摊|开餐厅|做小生意|开kedai|出来自己做|自己出来做|出来做|自己做|辞工|辞职|resign|quit job|不做工|网店|online shop",
 "老板|自雇|self employed|self-employed|freelancer|freelance|自由职业|自由业|bos|boss|拿佣金|commission|grab driver|做 grab|个体户|做生意的人",
 "撑多久|撑几个月|撑得了多久|能撑多久|撑得了|撑多少个月|runway",
 "裁员|retrench|retrenchment|layoff|laid off|被炒|失业|没工作|丢工作|被裁|fired|丢了工作|没有工作|倒闭|公司倒|关门|没收入|收入没了|断粮",
 "加薪|raise|人工涨|薪水涨|工资涨|涨人工|涨工资|加了人工|加了薪|ot|overtime|加班费|ot钱|外快|额外收入|多赚的钱|extra income|side income|increment|涨薪|调薪|升职|加人工|bonus|花红|年终奖",
 "税|tax|income tax|cukai|lhdn|所得税|报税|扣税|税务|tax relief|退税",
 "百万|million|一百万|1 million|jutawan|百万富翁|millionaire|1m",
 "财务自由|financial freedom|不用做工|不必做工|不需要做工|不用上班|不需要工作|不必工作|fire|不用工作|提早退休|早退休|躺平",
 "被动收入|passive income|股息|dividend|收息|dividen|passive",
 "净资产|net worth|资产和负债|资产跟负债|资产与负债|净值|资产净值|资产减负债|资产减去负债|资产扣负债|assets minus liabilities|自己有多少钱|总共有多少钱|一共有多少钱|networth|身家|资产负债|总资产",
 "财务健康|financial health|健康检查|财务状况|财务体检|财务健不健康",
 "refinance|再融资|refi|转贷|重新贷款|换银行贷款|refinancing|转银行|换银行|换到|换成",
 "ctos|ccris|信用评分|credit score|信用记录|信用报告|黑名单|blacklist|credit report|信用分数",
 "akpk|债务重组|debt restructuring|dmp|debt management|debt consolidation|债务合并|合并债务|consolidate",
 "平息|flat rate|flat|实际利率|effective rate|eir|平息利率|其实是多少|真正的利率|真实利率|真正利息|真正的利息",
 "记账|记帐|budgeting|记录开销|track expenses|记开销|记录花费",
 "预算|budget|分配|分钱",
 "分期|installment|instalment|ansuran|easy payment|bnpl|paylater|spaylater|atome|先买后付|0%分期|分24期|分期付款",
 "骗局|scam|骗子|money game|传销|ponzi|庞氏|诈骗|骗钱|penipuan|割韭菜|老鼠会|mlm|forex|外汇|炒外汇",
 "保证|guarantee|零风险|无风险|没有风险|guaranteed|包赚|稳赚|保本|稳稳赚|一定赚",
 "通胀|通货膨胀|inflation|通膨|inflasi|物价上涨|东西越来越贵|越来越少|越放越少|贬值|越来越穷|越放越穷|购买力",
 "租房|租屋|rent|sewa|租房子|租金|月租",
 "换车|换新车|换一辆|换掉车|upgrade 车|换车子|驾了|驾几年|开了几年|驾多久|几年换|换一次车|驾到|掉价|折旧|depreciation|不值钱|卖不值钱|车价掉",
 "教育金|教育基金|学费|大学|读书|留学|university|college|uni|sspn|读大学|念书",
 "冲动消费|乱花钱|购物欲|购物瘾|买买买|shopping addict|乱买|冲动|剁手|忍不住买|好想买|很想买|该不该买|就想买|看到就买|一看到就买",
 "被动|躺着赚",
 "利息|interest|利率|faedah",
 "手机|iphone|phone|handphone|电话|samsung",
 "名牌|名牌包|包包|handbag|lv|gucci|prada|奢侈品",
 "第二间房|第二间屋|炒房|炒楼|炒屋|房地产投资|投资房地产|second house|投资房|投资屋|投资产业|investment property|收租房|收租|出租|shoplot|shop lot|店屋|商业产业|factory|工厂|commercial property|产业投资|投资产业",
 "首尔|旅行|旅游|travel|holiday|出国玩|去玩",
 "debit card|debit|扣账卡|提款卡|atm card",
 "保底|backup plan|后路|plan b",
 "月供|每个月供|每月供|一个月供",
 "买得起|负担得起|负担多少|可以负担|负担到多少|afford|买不买得起|供得起|买多少钱|买得了|买的起|负担的起|能负担|负担不负担得起",
 "先后|哪个先|先做哪样|哪样先|哪一样先|先哪样|先还是|顺序|哪一个先|排先后|先存哪个|先存哪一个|先存什么|先做哪个|还是先|先做哪一个|先哪个|priority|优先",
 "亏钱|亏损|亏本|亏了|rugi|蚀本|赔钱|lose money|亏掉|会亏|血本无归|亏光|亏完",
 "开始投资|迟点投资|迟一点投资|start invest|start investing|几岁开始|早点投资|越早投资|开始理财|迟一点才投资",
 "额度|credit limit|信用额度|limit 多少",
 "迟还|late payment|拖欠|迟付|迟交|没有准时还",
 "被拒|rejected|reject|拒绝|批不到|不批|借不到|贷不到|loan 不过",
 "批贷|会批|批我|批多少|银行批|批准|approve|approved|批到|可以借多少",
 "多久|几年|几时才|几时会|什么时候才|how long|多长时间|几时可以|要多少年|多少年",
 "存不到|透支|一毛不剩|一分不剩|不剩|总是不够|老是不够|永远都不够|超支|入不敷出|overspend|花多过赚|不知道去了哪|钱去了哪|都去了哪|overdraft|不够钱用|月光|月光族|花光|花完|没剩|钱不够|钱不够用|一直不够用|不够花|永远不够|存不了|储不到|剩不到钱|不知道去哪|不知道花去哪|钱去哪了|花去哪里|去哪了|到手就没|一到手就没|就没了|一下就花完|就花完了|全部花完|一发薪水就没",
 "储蓄率|存多少巴仙|存几巴仙|存百分之|saving rate|savings rate|存几percent|存几成|比例|巴仙|百分比",
 "五二三|50/20/30|50 20 30|50-20-30|502030|532|622|4221",
 "十万|10万|100k|100,000|100000|一十万|十万块",
 "提早还|早还|early settle|early settlement|提前还|全部还完|还完房贷|还清房贷|早点还完|提早还清|多还|多还一点|多付一点|多供",
 "太多|会不会太多|一大堆|一堆|banyak|太高|太重|too much|过多|太多了|供太多|很多|好多",
 "只还|还一部分|只够还|只能还|只够付|只能付|只付|只还一些|部分还|只还最低|还一点点",
 "应该有多少|应该有多少钱|应该存到多少|要有多少钱|该有多少|应该存多少钱才正常",
 "钱不多|钱很少|小钱|几百块|少少钱|小额|也要投资|没什么钱",
 "够不够|够吗|够用吗|够退休|够不够用|enough|足够吗|够养老",
 "害怕|好怕|很怕|会怕|担心|不敢|scared|afraid|worried|worry|怕怕|焦虑",
 "下跌|跌了|大跌|股灾|崩盘|crash|跌很多|跌下来|暴跌|market crash",
 "还不起|还不完|喘不过气|透不过气|压得我|不知道怎样还|不知道怎么还|不知道要怎么还|tak boleh bayar|tak mampu bayar|tak mampu|cannot pay|can't pay|cant pay|还不到|还不清|付不了|还不了|越滚越多|越欠越多|付不起|不够还|滚雪球|还不出",
 "降息|利息降了|利率降了|降利率|利息低了|利率低了|opr 降",
 "高点|最高点|新高|all time high|高位|最高的时候|很高|太高了",
 "回报|return|回酬|roi|收益|赚多少|利润|每个月赚|保证回报|每个月回报|一个月回报|月回报|monthly return|每月回报",
 "零用钱|零花钱|allowance|pocket money|自由花费|guilt free|guilt-free|娱乐开销|不固定开销|不固定的开销|给自己多少",
 "时事|财政预算|预算案|财政案|belanjawan|budget 2027|budget 2026|最新政策|新闻|现在的股息|今年的股息|最新股息|股息是多少|派多少|今年派",
 "太早|太迟|来得及|会不会太早|迟了吗|太晚|too early",
 "比一比|算多吗|比别人|跟别人比|和别人比|比人家|存得少|存得比较少|同龄人|同龄|同年纪|同年龄的人|身边的人|别人都存|算不算多|算多还是少|算少|多不多|算落后|及格|达标",
 "零存款|没有存款|零储蓄|一点存款都没有|没有储蓄|从零开始|没有任何存款|什么都没有",
 "多目标|好多东西|好几个|很多目标|几样东西|太多目标|很多东西想|好几样",
 "新鲜人|刚出来工作|刚毕业|fresh grad|fresh graduate|第一份工|刚出社会|刚出来做工|新毕业生|毕业生",
 "年轻|学生|大学生|年轻人|young|二十几岁|还年轻",
 "风险|risk|risiko|安全吗|危险|风险高|有风险",
 "住院|hospital|入院|开刀|手术|看医生|医药费|医院",
 "打折|promotion|promo|折扣|大减价|11.11|双十一|特价|优惠|flash sale",
 "家人|家里人|家属|老婆孩子|老婆和孩子|妻儿|老婆小孩|family|keluarga",
 "进场|入场|进市场|入市|买进去|masuk market",
 "闲钱|多余的钱|余钱|spare cash|extra cash|spare money|余下的钱",
 "第一间房|第一间屋|第一间房子|第一间屋子|first house|first home|首购族|首次购屋",
 "定期定额|定投|dca|dollar cost averaging|固定投资|分批买|分批投资|一次过投资|一次过买|一次过放|lump sum|等便宜",
 "dsr|debt service ratio|负债比率|债务比率|debt ratio|供款比率",
 "管钱|理钱|管理钱|管理金钱|manage money|money management|管好钱|管理财务",
 "保费起|保费涨|起保费|涨保费|保费越来越贵|保费每年起|保费一直起|repricing|保费调高",
 "一分钱|一毛钱|一分一毫|车牌|停车|泊车|洗车|车祸|撞车|车位|塞车|堵车|火车|车站|搭车|坐车|地铁|电车|晕车"   // 只是拿掉：「一分钱」不是分钱（分配）；「塞车」不是买车
];
const ASK_STOP2=["请问","想问","问一下","问下","布拉德","老师","你好","哈喽","请教","帮我看","帮我","一下","这个","那个","哪一个","哪个","如何","为什么","是不是","有没有","能不能","可不可以","可以","好不好","比较","到底","真的","一个","一直","应该","我的","我们","我","你","他","她","吗","呢","吧","啊","呀","啦","咯","了","的","要","会","是","还是","什么","怎么办","怎么","怎样","如果","现在","多少","就","都","也","很","太"];
const ASK_LSTOP=new Set(["i","a","an","the","my","me","is","are","am","to","can","could","should","how","what","much","many","do","does","did","for","of","in","on","it","and","or","if","so","be","need","want","with","have","has","get","go","la","lah","leh","meh","ah","ka","ke","ya","yg","nak","ada","boleh","tak","saya","ni","tu","brader","hi","hello","please","pls","tq"]);
const askBase=s=>Array.from(String(s||"").normalize("NFKC").toLowerCase()).map(ch=>T2S.get(ch)||ch).join("");
const ASK_FUZZ=new Set(["公积金","救命钱","救命的钱","紧急基金","紧急存款","备用金","信用卡","第三户口","储蓄保险","医药卡","净资产","定期存款","被动收入","财务自由","教育金","教育基金","房屋贷款","私人贷款","百万富翁","实际利率","再融资","债务重组","投资型保险","信用评分","退休金","首期","冲动消费","遗嘱","信托"]);   // 打错一个字也认得的说法
const ASK_RX=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const SYNV=(()=>{ const out=[]; ASK_SYN.forEach((g,gi)=>g.split("|").forEach(v0=>{ const v=askBase(v0).trim(); if(!v) return; const lat=/^[a-z0-9&.%\- ]+$/.test(v);
  if(lat||Array.from(v).length>=2) out.push({v,c:gi,lat,re:lat?new RegExp("(^|[^a-z0-9])"+ASK_RX(v).replace(/ /g,"\\s*")+"(?![a-z0-9])","g"):null,n:Array.from(v).length}); }));
  return out.sort((a,b)=>b.n-a.n); })();
const ASK_SYNI=g=>ASK_SYN.findIndex(x=>x.split("|")[0]===g);
const ASK_SYN1=[["怕","害怕"],["车","车"],["房","房子"],["屋","房子"],["税","税"],["租","租房"]].map(([ch,g])=>[ch,ASK_SYN.findIndex(x=>x.split("|")[0]===g)]);
const SYNL=SYNV.filter(x=>x.lat&&!/ /.test(x.v)&&x.v.length>=5);   // 英文单字：拼错也认得
function lev(a,b,cap){ if(Math.abs(a.length-b.length)>cap) return cap+1; let p=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){ const q=[i]; let mn=i; for(let j=1;j<=b.length;j++){ q[j]=Math.min(p[j]+1,q[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); if(q[j]<mn) mn=q[j]; } if(mn>cap) return cap+1; p=q; } return p[b.length]; }
const CJK=/[㐀-鿿]/;
// 一段文字 → 特征：c = 同义词记号，g = 两个字一组，w = 英文字
function askFeat(text,loose){
  let s=" "+askBase(text)+" "; const c=new Set();
  s=s.replace(/(\d)\s+(?=[万千])/g,"$1").replace(/(^|[^a-z])rm\s*(?=\d)/g,"$1 ").replace(/第\s+(?=\d)/g,"第").replace(/(\d)\s+(?=[个户])/g,"$1");   // 「10 万」→ 10万；「rm100k」→ 100k
  // 长的说法先换；同样长度的中文说法换完，打错一个字的也一起认（「公基金」要先认成公积金，不要先被「基金」拿走）
  let i=0;
  while(i<SYNV.length){ const L=SYNV[i].n; let j=i;
    for(;j<SYNV.length&&SYNV[j].n===L;j++){ const x=SYNV[j];
      if(x.lat){ x.re.lastIndex=0; if(x.re.test(s)){ c.add(x.c); x.re.lastIndex=0; s=s.replace(x.re,(m,p)=>p+" \u0001 "); } }
      else if(s.includes(x.v)){ c.add(x.c); s=s.split(x.v).join(" \u0001 "); } }
    if(loose&&L>=3){ const ch=Array.from(s);
      for(let k=i;k<j;k++){ const x=SYNV[k]; if(x.lat||c.has(x.c)||!ASK_FUZZ.has(x.v)) continue; const v=Array.from(x.v);
        for(let t=0;t+L<=ch.length;t++){ let d=0; for(let u=0;u<L&&d<2;u++){ const a=ch[t+u]; if(!CJK.test(a)){ d=2; break; } if(a!==v[u]) d++; }
          if(d===1&&ch[t]===v[0]&&ch[t+L-1]===v[L-1]){ c.add(x.c); for(let u=0;u<L;u++) ch[t+u]=" "; break; } } }
      s=ch.join(""); }
    i=j; }
  ASK_SYN1.forEach(([ch,gi])=>{ if(s.includes(ch)) c.add(gi); });
  if(/开\s*[\u3400-\u9fff]{0,4}\s*(店|档|餐厅|公司|cafe|kedai|诊所|工作室|补习)/.test(s)) c.add(ASK_SYNI("创业"));
  if(loose&&/\d\s*岁|[十二三四五六七八九]十[一二三四五六七八九]?岁/.test(s)&&c.has(ASK_SYNI("十万"))&&!c.has(ASK_SYNI("多久"))&&(c.has(ASK_SYNI("比一比"))||/正常|normal|别人|人家|一般|平均|算可以|算好|算不错|ok吗|ok 吗/.test(s))) c.delete(ASK_SYNI("十万"));   // 「我 40 岁存款 10 万 正常吗」：十万是现在有的钱，不是目标
  if(loose&&(c.has(ASK_SYNI("车贷"))||c.has(ASK_SYNI("私人贷款")))&&/\d\s*%|巴仙/.test(s)&&/低|便宜|cheap|划算|高吗|贵吗|真的吗/.test(s)) c.add(ASK_SYNI("平息"));   // 「车贷 2.5% 算低吗」
  if(/(^|[^会])不会亏/.test(askBase(text))) c.add(ASK_SYNI("保证"));   // 「存银行不会亏」= 保本（「会不会亏」是问会不会亏，不算）
  if(loose&&(c.has(ASK_SYNI("信用卡"))||/卡/.test(s))&&(/欠|还没还|没还|未还|hutang|debt|owe|outstanding|爆了/.test(s.replace(/(不会|不要|不想|避免|别|不)欠/g,""))||!c.has(ASK_SYNI("月薪"))&&!c.has(ASK_SYNI("额度"))&&!/cashback|回扣|积分|point|limit|年费|annual fee/.test(s)&&/\d\s*(k(?![a-z])|千|万)|[一二两三四五六七八九十]\s*[千万]/.test(s))) c.add(ASK_SYNI("卡债"));   // 信用卡 + 欠 / 一个金额 = 卡债
  if(loose&&(c.has(ASK_SYNI("车"))||c.has(ASK_SYNI("房子")))&&c.has(ASK_SYNI("预算"))&&!c.has(ASK_SYNI("记账"))){ c.add(ASK_SYNI("买得起")); c.delete(ASK_SYNI("预算")); }   // 「第一辆车预算多少」= 买得起多少
  if(loose&&/开始|start/.test(s)&&["股票","etf","基金"].some(g=>c.has(ASK_SYNI(g)))) c.add(ASK_SYNI("开始投资"));   // 「22 岁要不要开始买股票」
  if(loose&&c.has(ASK_SYNI("保险"))&&!c.has(ASK_SYNI("医药卡"))&&/(保险|保单|insurance).{0,4}(储蓄|存钱|投资|回酬|回报|saving)|(储蓄|存钱|投资|回报|saving).{0,3}的?(保险|保单)/.test(askBase(text))) c.add(ASK_SYNI("储蓄保险"));   // 「买保险顺便储蓄」   // 「信用卡欠了一万五」= 卡债
  if(loose&&c.has(ASK_SYNI("手机"))&&!/买|换|要不要|值得|分期|贵|新款|最新|升级|upgrade|buy|该不该|想要/.test(s)) c.delete(ASK_SYNI("手机"));   // 「手机没电了」不是想买手机
  if(loose&&c.has(ASK_SYNI("投资"))&&![["百万"],["被动收入"],["退休"]].some(([g])=>c.has(ASK_SYNI(g)))&&/(^|[^\d.,])[1-9]\d{0,2}\s*(块|令吉|ringgit|元)|(^|[^a-z])rm\s*[1-9]\d{0,2}(?![\d,.]|\s*[k万千])/.test(askBase(text))) c.add(ASK_SYNI("钱不多"));   // 「每个月只有 200 块可以投资吗」
  if(c.has(ASK_SYNI("车"))&&!c.has(ASK_SYNI("车贷"))&&/换/.test(s)) c.add(ASK_SYNI("换车"));
  if(c.has(ASK_SYNI("投资"))&&!c.has(ASK_SYNI("退休"))&&/(^|[^\d])(1[6-9]|2\d)\s*岁/.test(s)||c.has(ASK_SYNI("投资"))&&/二十[一二三四五六七八九]?岁|十[六七八九]岁/.test(s)) c.add(ASK_SYNI("年轻"));
  if(c.has(ASK_SYNI("房贷"))&&/换|转/.test(s)) c.add(ASK_SYNI("refinance"));   // 单字（车、房、税）：记下来，但不拿掉，「买车」「房价」还要用
  if(loose){   // 英文拼错：只用在你打的问题，不用在题库
    const lw=s.match(/[a-z][a-z0-9&]{4,}/g)||[];
    lw.forEach(w=>{ if(ASK_LSTOP.has(w)) return; for(const x of SYNL){ if(c.has(x.c)||w===x.v) continue; const cap=x.v.length>=8?2:1; if(lev(w,x.v,cap)<=cap){ c.add(x.c); s=s.replace(w," "); break; } } });
    // 两个英文字的说法（credit card、personal loan）拼错也认得
    const ws=(s.match(/[a-z]+/g)||[]);
    for(const x of SYNV){ if(!x.lat||!/ /.test(x.v)||c.has(x.c)) continue; const k=x.v.split(/\s+/).length;
      for(let i=0;i+k<=ws.length;i++){ const ph=ws.slice(i,i+k).join(" "); if(ph.length>=8&&lev(ph,x.v,2)<=(ph.length>=12?2:1)){ c.add(x.c); break; } } }
  }
  ASK_STOP2.forEach(w=>{ s=s.split(w).join(" "); });
  const g=new Set(), w=new Set();
  (s.match(/[㐀-鿿]+/g)||[]).forEach(r=>{ const a=Array.from(r); for(let i=0;i+1<a.length;i++) g.add(a[i]+a[i+1]); });
  (s.match(/[a-z][a-z0-9&]+/g)||[]).forEach(x=>{ if(!ASK_LSTOP.has(x)) w.add(x); });
  return {c,g,w};
}
const ASK_RARE=Math.log(1+47/7);   // 七题以内才有的词，才算「有把握」的证据
let ASKIX=null;   // 题库的特征和权重，第一次搜索才算
function askIndex(){
  if(ASKIX) return ASKIX;
  const docs=ASK.map(q=>{ const all=askFeat([q.q,q.kw,(q.ask||[]).join(" "),ASK_CAT_NAME[q.cat]].join(" ")), ph=[q.q].concat(q.ask||[]).map(t=>askFeat(t)), kw=String(q.kw||"").split(/\s+/).filter(t=>t.length>=2).map(t=>askFeat(t)).filter(f=>f.c.size+f.g.size+f.w.size>0);
    return {q,all,ph,kw}; });
  const df=new Map(), N=docs.length, bump=k=>df.set(k,(df.get(k)||0)+1);
  docs.forEach(d=>{ d.all.c.forEach(x=>bump("c"+x)); d.all.g.forEach(x=>bump("g"+x)); d.all.w.forEach(x=>bump("w"+x)); });
  const idf=k=>Math.log(1+N/(df.get(k)||N));
  return ASKIX={docs,idf};
}
// 一题和你问的话对得上几分
function askScore(d,F,idf,short){
  let s=0, strong=0; const rare=k=>short||idf(k)>=ASK_RARE;
  F.c.forEach(x=>{ if(d.all.c.has(x)){ const v=4*idf("c"+x); s+=v; if(rare("c"+x)) strong+=v; } });
  F.g.forEach(x=>{ if(d.all.g.has(x)) s+=idf("g"+x); });
  F.w.forEach(x=>{ if(d.all.w.has(x)){ const v=2.5*idf("w"+x); s+=v; if(rare("w"+x)) strong+=v; } else if(x.length>=5){ for(const y of d.all.w){ if(y.length>=5&&lev(x,y,1)<=1){ s+=1.5*idf("w"+y); strong+=1; break; } } } });
  let rh=false;   // 对得上的部分里，有没有「少见」的词
  const cov=f=>{ let t=0,h=0,r=false; const add=(k,v,hit)=>{ t+=v; if(hit){ h+=v; if(rare(k)) r=true; } };
    f.c.forEach(x=>add("c"+x,4*idf("c"+x),F.c.has(x))); f.g.forEach(x=>add("g"+x,idf("g"+x),F.g.has(x))); f.w.forEach(x=>add("w"+x,2.5*idf("w"+x),F.w.has(x))); rh=r; return t?h/t:0; };
  let best=0, bestR=false; d.ph.forEach(f=>{ const v=cov(f); if(v>best){ best=v; bestR=rh; } });
  if(best>=.6){ s+=7*best; if(bestR||best>=.95) strong+=7*best; }
  d.kw.forEach(f=>{ if(f.g.size+f.c.size+f.w.size>=1&&cov(f)>=.999){ s+=1.2; } });
  return {s,strong};
}
// 你打的字 → {list: 对得上的题（最对的在前面）, sure: 有没有把握, near: 没把握时最接近的}
const ASK_GOALC=["车","房子","首期","首尔","夫妻","孩子","退休","教育金","救命的钱"].map(ASK_SYNI);
function askFind(text){
  const t=String(text||"").trim(); if(!t) return {list:[],sure:false,near:[]};
  const {docs,idf}=askIndex(), F=askFeat(t,true), nf=F.c.size+F.g.size+F.w.size;
  const short=Array.from(t.replace(/\s+/g,"")).length<=6&&nf<=3, goals=ASK_GOALC.filter(g=>F.c.has(g)).length, wg=/(^|[^刚已新])结婚(?!后|前|了|以后|之后|以前|之前|的|时)/.test(askBase(t)), carH=F.c.has(ASK_SYNI("车"))&&F.c.has(ASK_SYNI("房子"))&&ASK_GOALC.filter(g=>F.c.has(g)&&(wg||g!==ASK_SYNI("夫妻"))).length===2, order=goals>=3&&!carH?(F.c.has(ASK_SYNI("先后"))?20:8):goals>=2&&!carH&&F.c.has(ASK_SYNI("先后"))?12:0, ch=carH&&/先/.test(t)?10:0, wb=/\d\s*岁|[十二三四五六七八九]十[一二三四五六七八九]?岁/.test(askBase(t))&&(F.c.has(ASK_SYNI("比一比"))||/正常|normal|别人|人家|一般|平均|算可以|算好|算不错|ok吗|ok 吗/.test(askBase(t)))?8:0;   // 「我 30 岁有 10 万，算多吗」→ 以年龄来比
  const r=docs.map((d,i)=>{ const x=askScore(d,F,idf,short); if(order&&d.q.id==="order"){ x.s+=order; x.strong+=order; } if(ch&&d.q.id==="carhouse"){ x.s+=ch; x.strong+=ch; } if(wb&&d.q.id==="worth"){ x.s+=wb; x.strong+=wb; } return {q:d.q,s:x.s,st:x.strong,i}; }).filter(x=>x.s>0).sort((a,b)=>b.s-a.s||a.i-b.i);
  const top=r[0];
  const sure=!!top&&(top.st>0&&(top.s>=7||short&&top.s>=2.5));
  if(sure) return {list:r.filter(x=>x.s>=top.s*.4).slice(0,8).map(x=>x.q),sure:true,near:[]};
  return {list:[],sure:false,near:r.slice(0,3).map(x=>x.q)};
}
/* 句子里的数字 */
const CNN={"零":0,"〇":0,"一":1,"二":2,"两":2,"俩":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9};
function cnNum(s){ let tot=0, sec=0, n=null, last=1, zero=false;
  for(const ch of s){ if(ch in CNN){ if(CNN[ch]===0) zero=true; else n=CNN[ch]; }
    else if(ch==="十"||ch==="百"||ch==="千"){ const u={"十":10,"百":100,"千":1000}[ch]; sec+=(n==null?1:n)*u; n=null; last=u; zero=false; }
    else if(ch==="万"||ch==="亿"){ const u=ch==="万"?1e4:1e8; tot=(tot+sec+(n||0))*u; sec=0; n=null; last=u; zero=false; } }
  if(n!=null) sec+=zero||last===1?n:n*last/10;
  return tot+sec; }
const ASK_NRE=/(rm\s*)?(百分之)?(\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[零〇一二两俩三四五六七八九十][零〇一二两俩三四五六七八九十百千万亿]*)\s*(百万|千万|million|mil|万|千|k(?![a-z])|m(?![a-z])|w(?![a-z]))?(\d(?![\d.,]))?\s*(块钱|块|令吉|ringgit|元|%|巴仙|percent|岁|yo(?![a-z])|years old|年|years?|yrs?|个月|months?)?/g;
function askNums(text){
  const s=askBase(text), out=[]; let m; ASK_NRE.lastIndex=0;
  while((m=ASK_NRE.exec(s))){ if(!m[0].trim()){ ASK_NRE.lastIndex++; continue; }
    const [all,rmP,pctP,num,mul,tail,unit]=m, cn=!/\d/.test(num);
    let v=cn?cnNum(num):Number(num.replace(/,/g,"")); if(!isFinite(v)) continue;
    if(cn&&!mul&&!unit&&!rmP&&!pctP&&!/[十百千万亿]/.test(num)) continue;   // 「一下」「第一」这种不是数字
    const M={"百万":1e6,"千万":1e7,million:1e6,mil:1e6,"万":1e4,"千":1e3,k:1e3,m:1e6,w:1e4}[mul]||1; v*=M; if(tail&&M>1) v+=Number(tail)*M/10;
    let kind;
    if(pctP||unit==="%"||unit==="巴仙"||unit==="percent") kind="pct";
    else if(unit==="岁"||unit==="yo"||unit==="years old") kind="age";
    else if(unit&&/^(年|years?|yrs?)$/.test(unit)) kind=M===1&&v>=1900&&v<=2200?"cal":"yrs";
    else if(unit&&/^(个月|months?)$/.test(unit)) kind="mon";
    else if(rmP||M>1||unit) kind="money";
    else kind=v>=100?"money":"plain";
    out.push({v,kind,a:m.index,b:m.index+all.replace(/\s+$/,"").length,raw:all.trim()});
  }
  return {s,list:out};
}
const ASK_CXC={I:"月薪 薪水 工资 人工 收入 月入 净收入 salary income gaji 赚 进账 出粮",E:"开销 开支 花 支出 生活费 expenses",D:"月供 供 installment 贷款 车贷 房贷",A:"我 今年 age"};
const ASK_CXL={I:"净收入",E:"开销",D:"贷款月供",A:"年龄"};
// 把句子里的数字放进这一题：参数（ASKP）或者收入、开销、年龄、月供（ASKX）
function askApplyNums(q,text){
  const {s,list}=askNums(text); if(!list.length) return null;
  const T=[], cue=w=>String(w||"").split(/\s+/).filter(Boolean).map(askBase);
  (q.params||[]).forEach(p=>T.push({k:p.k,p,u:p.u==="RM"?"money":p.u==="%"?"pct":p.u==="岁"?"age":p.u==="年"?"yrs":"x",cues:cue(p.cue),main:p.main}));
  String(q.cx||"").split("").forEach(k=>T.push({k,ctx:1,u:k==="A"?"age":"money",cues:cue(ASK_CXC[k])}));
  const dist=(n,t)=>{ let best=Infinity; t.cues.forEach(w=>{ let i=s.indexOf(w); while(i>=0){ const e=i+w.length; if(e<=n.a&&n.a-e<=12) best=Math.min(best,n.a-e); else if(i>=n.b&&i-n.b<=5) best=Math.min(best,i-n.b+4.5); else if(i<n.b&&e>n.a) best=Math.min(best,0); i=s.indexOf(w,i+1); } }); return best; };
  const ok=(t,v)=>t.ctx?(t.k==="A"?v>=16&&v<=100:v>0&&v<=1e8):(v>=(t.p.min??0)&&(t.p.max==null||v<=t.p.max));
  const used=new Set(), P={}, X={};
  list.forEach(n=>{
    let v=n.v, kind=n.kind; if(kind==="cal"){ v=n.v-new Date().getFullYear(); kind=v>0?"yrs":"x"; }
    const plain=kind==="plain", cand=T.filter(t=>!used.has(t)&&(t.u===kind||plain&&(t.u==="yrs"||t.u==="pct"))).map(t=>({t,d:dist(n,t)})).filter(x=>ok(x.t,v)&&(!plain||x.d<=3));
    let pick=null; cand.forEach(x=>{ if(x.d<Infinity&&(!pick||x.d<pick.d||x.d===pick.d&&!x.t.ctx&&pick.t.ctx)) pick=x; });
    if(!pick){ const same=cand.filter(x=>!x.t.ctx); const mains=same.filter(x=>x.t.main);
      if(kind==="money"&&mains.length) pick=mains[0];
      else if((kind==="pct"||kind==="yrs")&&same.length===1) pick=same[0];
      else if(kind==="age"){ const a=cand.filter(x=>x.t.u==="age"); if(a.length===1) pick=a[0]; } }
    if(!pick) return;
    used.add(pick.t); if(pick.t.ctx) X[pick.t.k]=v; else P[pick.t.k]=v;
  });
  if(!Object.keys(P).length&&!Object.keys(X).length) return null;
  return {P,X};
}
const paramHTML=(p,v)=>`<label class="pf"><span>${p.l}</span><span class="inp">${p.u==="RM"?"<span>RM</span>":""}<input type="number" inputmode="decimal" data-pk="${p.k}" value="${v==null?"":v}" min="${p.min??0}"${p.max!=null?` max="${p.max}"`:""} step="${p.step||"any"}"${p.opt?' placeholder="可选"':""}>${p.u!=="RM"?`<span class="suf">${p.u}</span>`:""}</span>${p.hint?`<small>${p.hint}</small>`:""}</label>`;
function askBodyHTML(q,c,P){
  let a; try{ a=q.ans(c,P); }catch(e){ ASKACTS=[]; return `<p>这一题现在算不到，请检查上面的数字。</p>`; }
  ASKACTS=a.acts||[];
  const miss=(q.needs||"").split("").filter(k=>(k==="I"&&!c.hasI)||(k==="E"&&!c.hasE));
  // the numbers above are only an example: do not turn them into a goal, ask for the real ones first
  if(miss.length&&ASKACTS.some(x=>x.goal)) ASKACTS=[{l:"先填我的资料，再变成目标",pri:1,f:openProfile}].concat(ASKACTS.filter(x=>!x.goal));
  const fx=askFromTxt(q,P);
  const missTxt=miss.length?`<p class="miss">其实我不知道你的${miss.map(k=>k==="I"?"收入":"开销").join("和")}，所以先用${miss.map(k=>k==="I"?"净收入 "+rm(c.I):"开销 "+rm(c.E)).join("、")}举例。<button class="linkbtn" type="button" data-act="prof">在「我的资料」填好</button>，我就用你的数字算。</p>`:"";
  return `${fx}${missTxt}<p>${a.open}</p>
    <div class="tool"><div class="tt">${a.tool.t}</div>${a.tool.h}</div>
    ${a.calc.map(x=>`<div class="para">${x}</div>`).join("")}
    ${a.fork?`<p class="fork"><span class="fl">看你的情况</span>${a.fork}</p>`:""}
    <p class="flip">${flipB(a.re)}</p>
    <p class="so">${a.so}</p>
    ${ASKACTS.length?`<div class="aacts">${ASKACTS.map((x,i)=>`<button class="btn ${x.pri?"pri":"ghost"} sm" type="button" data-act="${i}">${esc(x.l)}</button>`).join("")}</div>`:""}
    ${(q.rel||[]).length?`<div class="rel"><span class="fl">接着问</span><div class="chips">${q.rel.map(id=>{ const r=ASK.find(x=>x.id===id); return r?`<button class="chip" type="button" data-rel="${id}">${esc(r.q)}</button>`:""; }).join("")}</div></div>`:""}
`;
}
// 第 25 轮 S：「很多人以为」那段是普通段落，第一句加粗（不另外开一个框）
const flipB=t=>{ const m=/^([^<。！？]{2,48}[。！？])/.exec(t||""); return m?`<b>${m[1]}</b>${t.slice(m[1].length)}`:t; };
function askFromTxt(q,P){
  if(!ASKFROM||ASKFROM.id!==q.id) return ""; const ox=ASKX[q.id]||{}, e=ASKP[q.id]||{}, out=[];
  ASKFROM.xk.forEach(k=>{ if(ox[k]==null) return; out.push(k==="A"?`年龄 ${ox[k]} 岁`:`${ASK_CXL[k]} ${rm(ox[k])}`); });
  ASKFROM.pk.forEach(k=>{ const p=(q.params||[]).find(x=>x.k===k); if(!p||!(k in e)||e[k]==null) return; out.push(`${p.l} ${p.u==="RM"?rm(e[k]):e[k]+(p.u==="%"?"%":" "+p.u)}`); });
  return out.length?`<p class="qx">我用了你问题里的数字：${out.join("、")}。只在这一题这样算，不会存进你的资料。${ASKFROM.xk.length?`<button class="linkbtn" type="button" data-act="unx">用回我的资料</button>`:""}</p>`:"";
}
function askUnx(){ const f=ASKFROM; if(!f) return; delete ASKX[f.id]; if(ASKP[f.id]) f.pk.forEach(k=>{ delete ASKP[f.id][k]; }); ASKFROM=null; render(); }
// 从搜索选一题：句子里的数字带进去
function askPickTyped(id){
  const q=ASK.find(x=>x.id===id); if(!q) return; const text=ASKQ.trim(), r=text?askApplyNums(q,text):null;
  delete ASKX[id]; ASKFROM={id,text,pk:[],xk:[]};
  if(r){ const pk=Object.keys(r.P), xk=Object.keys(r.X); if(pk.length){ ASKP[id]=Object.assign(ASKP[id]||{},r.P); ASKFROM.pk=pk; } if(xk.length){ ASKX[id]=r.X; ASKFROM.xk=xk; } }
  pickQ(id,true);
}
function bindAskBody(){
  const box=$("#ansBody"); if(!box) return;
  box.querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>{ if(b.dataset.act==="prof"){ openProfile(); return; } if(b.dataset.act==="unx"){ askUnx(); return; } const x=ASKACTS[+b.dataset.act]; if(x) x.f(); });
  box.querySelectorAll("[data-rel]").forEach(b=>b.onclick=()=>pickQ(b.dataset.rel));
}
function renderQList(c,cur){
  const box=$("#qList"); if(!box) return; const curId=cur?cur.id:null;
  const item=(q,sug)=>`<button class="qitem${sug?" sug":""}" type="button" data-q="${q.id}" title="${esc(q.q)}"${q.id===curId?' aria-current="true"':""}><span class="qt">${esc(q.q)}</span><span class="qc">${sug?"推荐":ASK_CAT_NAME[q.cat]}</span></button>`;
  let html;
  if(ASKQ.trim()){ const R=askFind(ASKQ), r=R.list.filter(q=>ASKCAT==="all"||q.cat===ASKCAT);
    if(R.sure&&r.length) html=r.map(q=>item(q)).join("");
    else{ const near=(R.sure?R.list:R.near).slice(0,3); askSuggest(c).concat(["ef","split","order"]).forEach(id=>{ const q=ASK.find(x=>x.id===id); if(q&&near.length<3&&!near.includes(q)) near.push(q); });
      html=`<p class="qnone">${R.sure?"这个类别里没有。其他类别":"这题还没有，"}最接近的是：</p>`+near.map(q=>item(q)).join(""); } }
  else{ const list=ASK.filter(q=>ASKCAT==="all"||q.cat===ASKCAT), sg=ASKCAT==="all"?askSuggest(c):[];
    html=(sg.length?`<div class="qgrp">根据你的资料，先看这几题</div>${sg.map(id=>item(ASK.find(q=>q.id===id),true)).join("")}<div class="qgrp">其他题目</div>`:"")+list.filter(q=>!sg.includes(q.id)).map(q=>item(q)).join(""); }
  box.innerHTML=html;
  box.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>ASKQ.trim()?askPickTyped(b.dataset.q):pickQ(b.dataset.q));
}
function renderAsk(){
  let cur=ASK.find(x=>x.id===(VIEW.id||ASKLAST))||null, auto=false;
  if(!cur&&!isPh()&&innerWidth>1100&&!ASKQ.trim()){ const s0=askSuggest(askCtx())[0]; cur=ASK.find(x=>x.id===s0)||ASK[0]; auto=true; } // 第 13 轮：电脑一进来右边就先打开推荐的第一题
  if(ASKFROM&&(!cur||ASKFROM.id!==cur.id)){ delete ASKX[ASKFROM.id]; ASKFROM=null; }
  const c=askCtx(cur&&cur.id), sg=askSuggest(c), typed=ASKFROM&&cur&&ASKFROM.id===cur.id&&ASKFROM.text;
  const P=cur?askParams(cur,c):null, edited=cur&&ASKP[cur.id]&&Object.keys(ASKP[cur.id]).length;
  $("#main").innerHTML=`
    <div class="phead"><div><h1>问 Brader</h1><div class="meta"><span>一题只讲一件事，用你的资料算给你看</span>${(u=>isPh()?`<details class="askuse" id="askUse"${ASKUSE?" open":""}><summary>用到的资料</summary><span class="au-b">${u.replace(/^用到：/,"")}</span></details>`:`<span>${u}</span>`)(`用到：净收入 ${c.hasI?rm(S.income):"未填"} · 开销 ${c.hasE?rm(S.expense):"未填"} · ${c.DL} ${rm(c.D)} · ${c.A} 岁 <button class="linkbtn" type="button" id="askProf">改</button>`)}</div></div></div>
    <div class="askgrid">
      <section class="card qpick" aria-label="选一题">
        <div class="inp qsearch">${svgI("search")}<input id="qFind" type="search" placeholder="找题目：买车、卡债…" value="${esc(ASKQ)}" autocomplete="off" aria-label="找题目"></div>
        <div class="chips qcats" role="group" aria-label="类别">${ASK_CATS.map(([k,l],i)=>`<button class="chip" type="button" data-cat="${k}" aria-pressed="${ASKCAT===k}"${i>=5&&!ASKMORE&&ASKCAT!==k&&!isPh()?" hidden":""}>${l}</button>`).join("")}${ASK_CATS.length>5&&!isPh()?`<button class="chip qmore" type="button" id="qCatMore" aria-expanded="${ASKMORE}">${ASKMORE?"收起":"更多类别"}</button>`:""}</div>
        <div class="qlist" id="qList" data-nomask></div>
      </section>
      <div class="ansbox" id="ansBox">${cur?`
        <div class="qbub${auto?" qauto":""}" data-nomask><div><small>${auto?"推荐你先看":"你问"}</small>${esc(typed||cur.q)}${typed?`<small class="qas">Brader 用这一题回答：${esc(cur.q)}</small>`:""}</div></div>
        <article class="card ans pop" id="ansCard" tabindex="-1" aria-label="Brader 的回答">${beamHTML(true)}
          <div class="who"><div class="mark" aria-hidden="true">B</div><div><b>理财Brader</b><small>${ASK_CAT_NAME[cur.cat]}</small></div></div>
          ${(cur.params||[]).length?`<div class="aparams"><div class="hd"><span>改成你的数字，答案马上重算</span><button class="linkbtn" type="button" id="pReset"${edited?"":" hidden"}>用回默认</button></div><div class="pgrid">${cur.params.map(p=>paramHTML(p,P[p.k])).join("")}</div></div>`:""}
          <div class="abody" id="ansBody">${askBodyHTML(cur,c,P)}</div>
        </article>`
      :`<section class="card empty askempty"><h2>选一题，Brader 用你的数字回答</h2>
          ${isPh()?"":"<p>一题只讲一件事：先给你一个工具，再用你的收入和开销算一遍，最后一句话告诉你怎么做。</p>"}
          <p class="askpick">${isPh()||innerWidth<=1100?"↑ 在上面选一题":"← 在左边选一题"}</p></section>`}</div>
    </div>
    <p class="note">回报率是假设情景，用来做规划，不是保证。</p>`;
  renderQList(c,cur);
  $("#askProf").onclick=openProfile;
  { const au=$("#askUse"); if(au) au.addEventListener("toggle",()=>{ ASKUSE=au.open; }); }
  // 手机类别一排左右滑：选中的那个滑进来看得到
  { const qc=$("#main .qcats"), on=qc&&qc.querySelector("[aria-pressed=true]"); if(isPh()&&qc&&on&&on.offsetLeft+on.offsetWidth>qc.clientWidth) qc.scrollLeft=on.offsetLeft-16; }
  const fi=$("#qFind");
  fi.addEventListener("input",()=>{ ASKQ=fi.value; renderQList(askCtx(),cur); });
  { const mb=$("#qCatMore"); if(mb) mb.onclick=()=>{ ASKMORE=!ASKMORE; mb.textContent=ASKMORE?"收起":"更多类别"; mb.setAttribute("aria-expanded",String(ASKMORE)); $("#main").querySelectorAll("[data-cat]").forEach((x,i)=>{ x.hidden=i>=5&&!ASKMORE&&x.getAttribute("aria-pressed")!=="true"; }); }; }
  fi.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); const f=$("#qList [data-q]"); if(f) ASKQ.trim()?askPickTyped(f.dataset.q):pickQ(f.dataset.q); } });
  $("#main").querySelectorAll("[data-cat]").forEach(b=>b.onclick=()=>{ ASKCAT=b.dataset.cat; $("#main").querySelectorAll("[data-cat]").forEach(x=>x.setAttribute("aria-pressed",String(x===b))); renderQList(askCtx(),cur); });
  if(!cur){ $("#ansBox").querySelectorAll("[data-rel]").forEach(b=>b.onclick=()=>pickQ(b.dataset.rel)); return; }
  bindAskBody();
  const redo=()=>{ const c2=askCtx(cur.id); $("#ansCard").classList.remove("pop"); $("#ansBody").innerHTML=askBodyHTML(cur,c2,askParams(cur,c2)); bindAskBody(); };
  $("#ansBox").querySelectorAll("[data-pk]").forEach(inp=>inp.addEventListener("input",()=>{
    const p=cur.params.find(x=>x.k===inp.dataset.pk), raw=inp.value.trim(), v=Number(raw);
    const bad=(inp.validity&&inp.validity.badInput)||(raw===""?!p.opt:(!isFinite(v)||v<(p.min??0)||(p.max!=null&&v>p.max)));
    inp.setAttribute("aria-invalid",bad?"true":"false"); inp.closest(".pf").classList.toggle("err",bad);
    if(bad) return;
    (ASKP[cur.id]=ASKP[cur.id]||{})[p.k]=raw===""?null:v; const rs=$("#pReset"); if(rs) rs.hidden=false; redo(); }));
  const rs=$("#pReset"); if(rs) rs.onclick=()=>{ delete ASKP[cur.id]; render(); };
}
function pickQ(id,keep){
  if(!keep&&ASKFROM){ delete ASKX[ASKFROM.id]; ASKFROM=null; }
  ASKLAST=id; const wasAsk=VIEW.page==="ask"; VIEW={page:"ask",id}; if(!wasAsk){ ENTER=true; if(!isPh()) MEM.clear(); } render();
  const box=$("#ansBox"), card=$("#ansCard"); if(!box) return;
  const r=box.getBoundingClientRect();
  if(innerWidth<=1100||r.top<0) box.scrollIntoView({block:"start",behavior:REDUCE.matches?"auto":"smooth"});
  if(card) card.focus({preventScroll:true});
}

/* ================= done / paused ================= */
function renderDoneV1(){
  const done=GOALS.filter(g=>g.status==="done").sort((a,b)=>(b.doneAt||"").localeCompare(a.doneAt||""));
  const wins=Array.isArray(S.debtWins)?S.debtWins:[];
  if(!done.length&&!wins.length){ $("#main").innerHTML=`<div class="phead"><div><h1>成就墙</h1><div class="meta"><span>完成的目标会收在这里</span></div></div></div>
    <section class="card empty"><div class="big">${svgI("trophy")}</div><h2>第一个奖杯在等你</h2><p>目标存够了，在目标页面的「更多操作」按「标记完成」，它就会出现在这里。</p></section>`; return; }
  const sum=done.reduce((a,g)=>a+g.target,0);
  const early=done.reduce((a,g)=>{ const m=monthsBetween(g.doneAt||today(),deadlineDate(g.deadline)); return a+(m>=1?Math.round(m):0); },0); // 跟每张卡一样：早 1 个月以上才算提早
  $("#main").innerHTML=`<div class="phead"><div><h1>成就墙</h1><div class="meta"><span>每一个都是你自己存出来的。</span></div></div></div>
    ${done.length?`<section class="card hallhead">${beamHTML(true)}<div>${sparklesHTML(3)}<div class="l">完成的目标</div><div class="v">${tk("h1",done.length,"int")}</div></div><div><div class="l">一共存到</div><div class="v">${tk("h2",sum)}</div></div><div><div class="l">${early>=1?"一共提早":"准时完成"}</div><div class="v">${early>=1?durTxt(early):done.length+" 个"}</div></div></section>`:""}
    <div class="hall">${wins.map(w=>`<article class="card trophy tilt" data-win="1">${glareHTML}<div class="medal" aria-hidden="true">${icon("💳","debt")}${sparklesHTML(3)}</div><h2>高利息债全部还清</h2><div class="amt">${rm(w.amt)}</div><div class="s">${dLabel(w.d)} 还清 · 一共 ${w.n} 笔</div></article>`).join("")}${done.map(g=>{ const took=monthsBetween(g.start,g.doneAt||today()), diff=monthsBetween(g.doneAt||today(),deadlineDate(g.deadline));
      return `<article class="card trophy tilt">${glareHTML}<div class="medal" aria-hidden="true">${icon(g)}${sparklesHTML(3)}</div><h2>${esc(g.name)}</h2><div class="amt">${rm(Math.max(g.saved,g.target))}</div>
        <div class="s">${g.doneAt?dLabel(g.doneAt)+" ":""}完成 · 用了 ${durTxt(took)}</div>
        <div class="s">${diff>=1?`<span class="early">比期限早 ${durTxt(diff)}</span>`:"准时完成"}</div>
        <div class="acts"><button class="btn ghost sm" type="button" data-view="${esc(g.id)}">查看</button>${g.type==="emergency"?`<button class="btn ghost sm" type="button" data-efused="${esc(g.id)}">${g.saved<g.target?"补回来":"用掉了"}</button>`:""}</div></article>`; }).join("")}</div>`;
  $("#main").querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>go("goal",b.dataset.view));
  $("#main").querySelectorAll("[data-efused]").forEach(b=>b.onclick=()=>openEFUsed(GOALS.find(x=>x.id===b.dataset.efused)));
}
// ---- 第 15 轮：成就墙（票根）和空白页 ----
// 最接近完成的进行中目标（成就墙「下一张会是」、空白页「最快的是」）
function nearGoal(){ const L=activeSorted().filter(g=>g.saved<g.target).map(g=>({g,s:stat(g)})); return L.length?L.sort((a,b)=>b.s.pct-a.s.pct)[0]:null; }
// 「1 年 3 个月」→ 数字照旧，单位字（年 / 个月 / 个）小一号（.un）
const unitH=t=>String(t).replace(/(\d[\d,.]*)\s*(年|个月|个)/g,'$1<span class="un"> $2</span>');
// 空白页的小插图：200×120，线条跟图标一样粗，只用米色、珊瑚、青绿
function emptyArt(k){ const W=(x,d)=>`<rect class="ea-b ea-d" x="${x}" y="46" width="36" height="54" rx="7"/>`;
  const body=k==="debt"?`<rect class="ea-b ea-bf" x="42" y="44" width="76" height="48" rx="8" transform="rotate(-8 80 68)"/><rect class="ea-c ea-cf" x="58" y="34" width="80" height="52" rx="8"/><path class="ea-c" d="M58 49h80M68 74h18"/><path class="ea-t ea-dot" d="M142 88c9-1 15-7 17-16"/><circle class="ea-t" cx="170" cy="56" r="11"/><path class="ea-t" d="M165 56.5l3.5 3.5 6.5-7"/><text class="ea-tx" x="170" y="86" text-anchor="middle">RM0</text>`
    :`<path class="ea-b" d="M30 106h140"/>${W(38)}${W(126)}`+(k==="pause"?`<rect class="ea-b ea-bf" x="80" y="36" width="40" height="64" rx="8"/><path class="ea-c" d="M94 56v22M106 56v22"/>`
      :`<rect class="ea-t ea-tf" x="80" y="36" width="40" height="64" rx="8"/><g class="ea-t" transform="translate(88 44)">${IC.trophy}</g><path class="ea-t" d="M92 84h16"/><path class="ea-c" d="M56 24v8M52 28h8"/><path class="ea-t" d="M146 20l1.8 4.2L152 26l-4.2 1.8L146 32l-1.8-4.2L140 26l4.2-1.8z"/>`);
  return `<svg class="eart" viewBox="0 0 200 120" aria-hidden="true" focusable="false">${body}</svg>`; }
// 成就墙、目标「完成」「暂停」分页的空白（电脑、手机同一个）；按钮用 data-egoal / data-eseg / data-eadd（下面统一接）
function emptyHTML(k,txt){ const nx=nearGoal();
  if(k==="done") return `<section class="card empty eempty" data-empty="done">${emptyArt("wall")}<h2>第一个奖杯在等你</h2><p>目标存满以后，它会挂在中间这一格。</p>`
    +(nx?`<button class="btn ghost e-go" type="button" data-egoal="${esc(nx.g.id)}">最快的是「${esc(nmS(nx.g.name))}」<span class="nw">（${pctS(nx.s)}%，还差 ${rm(Math.max(0,nx.g.target-nx.g.saved))}）›</span></button>`:`<button class="btn pri e-go" type="button" data-eadd>${svgI("plus")}新目标</button>`)
    +`<p class="e-small">${txt}</p></section>`;
  return `<section class="card empty eempty" data-empty="paused">${emptyArt("pause")}<h2>没有暂停的目标</h2><p>${txt}</p>`
    +(activeSorted().length?`<button class="btn ghost e-go" type="button" data-eseg="active">看进行中的目标 ›</button>`:`<button class="btn pri e-go" type="button" data-eadd>${svgI("plus")}新目标</button>`)+`</section>`; }
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest("[data-egoal],[data-eseg],[data-eadd]"); if(!b||!$("#main")||!$("#main").contains(b)) return;
  if(b.dataset.egoal) go("goal",b.dataset.egoal); else if(b.dataset.eseg){ PZSEG=b.dataset.eseg; render(); } else openAdd(""); });
// 第 20 轮：成就墙票根的存钱路线（一级一级的线，取出会往下掉）。没有记录、一路都是同一个数字的就不画
function tkLine(g){ const P=actualSeries(g).slice(), endT=Math.max(0,monthsBetween(g.start,g.doneAt||today()));
  if(endT>P[P.length-1].t+.01) P.push({t:endT,v:g.saved});
  if(P.length<2||!P.some(p=>Math.abs(p.v-P[0].v)>=.5)) return "";
  const T=Math.max(.5,P[P.length-1].t), M=Math.max(g.target,...P.map(p=>p.v))||1, x=t=>(Math.max(0,t)/T*200).toFixed(1), y=v=>(38-Math.max(0,v)/M*34).toFixed(1);
  let d=`M0 ${y(P[0].v)}`; for(let i=1;i<P.length;i++) d+=` H${x(P[i].t)} V${y(P[i].v)}`;
  const L=g.log.filter(l=>!l.base&&l.k!=="set"), nIn=L.filter(l=>l.a>0).length, nOut=L.filter(l=>l.a<0).length;
  return `<div class="tk-line"><svg viewBox="0 0 200 40" preserveAspectRatio="none" role="img" aria-label="存钱路线：从 ${rm(P[0].v)} 存到 ${rm(g.saved)}，存了 ${nIn} 次${nOut?`，取出过 ${nOut} 次`:""}"><path class="ar" d="${d} H200 V40 H0 Z"/><path class="ln" d="${d} H200"/></svg></div>`; }
function renderDone(){
  const done=GOALS.filter(g=>g.status==="done").sort((a,b)=>(b.doneAt||"").localeCompare(a.doneAt||""));
  const wins=Array.isArray(S.debtWins)?S.debtWins:[];
  if(!done.length&&!wins.length){ $("#main").innerHTML=`<div class="phead"><div><h1>成就墙</h1><div class="meta"><span>完成的目标会收在这里</span></div></div></div>${emptyHTML("done","目标存够了，在目标页面的「更多操作」按「标记完成」，它就会出现在这里。")}`; return; }
  const sum=done.reduce((a,g)=>a+g.target,0);
  const early=done.reduce((a,g)=>{ const m=monthsBetween(g.doneAt||today(),deadlineDate(g.deadline)); return a+(m>=1?Math.round(m):0); },0); // 跟每张票根一样：早 1 个月以上才算提早
  const nx=nearGoal(), nf=nx?flowWhen(flowOf(nx.g.id)):null;
  const tk1=g=>{ const took=monthsBetween(g.start,g.doneAt||today()), diff=monthsBetween(g.doneAt||today(),deadlineDate(g.deadline)), st=String(g.start||"").slice(0,7);
    return `<article class="card trophy tkt" data-tkt="${esc(g.id)}"><button class="tk-hit" type="button" data-view="${esc(g.id)}" aria-label="看「${esc(g.name)}」"></button>
      <div class="tk-top"><span class="gic medal" data-t="${esc(g.type)}" aria-hidden="true">${icon(g)}</span><div class="tk-mn"><h2>${esc(g.name)}</h2><div class="amt">${rmBig(Math.max(g.saved,g.target))}</div></div></div>
      <div class="tk-cut" aria-hidden="true"></div>
      ${tkLine(g)}<div class="tk-bot"><div class="s">${st?`<span class="nw">${ymLabel(st)} 开始</span> → `:""}<span class="nw">${g.doneAt?dLabel(g.doneAt)+" ":""}完成</span><br><b>用了 ${durTxt(took)}</b></div><span class="tk-ok">${diff>=1?`早 ${durTxt(diff)} ✓`:diff<=-1?"完成 ✓":"准时 ✓"}</span></div>
      ${g.type==="emergency"?`<div class="tk-acts"><button class="btn ghost sm" type="button" data-efused="${esc(g.id)}">${g.saved<g.target?"补回来":"用掉了"}</button></div>`:""}</article>`; };
  const tkW=w=>`<article class="card trophy tkt" data-win="1"><div class="tk-top"><span class="medal tk-dic" aria-hidden="true">${icon("💳","debt")}</span><div class="tk-mn"><h2>高利息债全部还清</h2><div class="amt">${rmBig(w.amt)}</div></div></div>
      <div class="tk-cut" aria-hidden="true"></div><div class="tk-bot"><div class="s">${dLabel(w.d)} 还清<br><b>一共 ${w.n} 笔</b></div><span class="tk-ok">还清 ✓</span></div></article>`;
  const next=nx?`<button class="card tk-next" type="button" data-view="${esc(nx.g.id)}"><span class="gic" data-t="${esc(nx.g.type)}" aria-hidden="true">${icon(nx.g)}</span><span class="tk-nx"><small>下一张会是</small><b>${esc(nx.g.name)} · ${pctS(nx.s)}%</b><span class="bar" aria-hidden="true"><i style="width:${Math.min(100,nx.s.pct*100).toFixed(1)}%"></i></span><small><span class="nw">还差 ${rm(Math.max(0,nx.g.target-nx.g.saved))}</span>${nf?` · <span class="nw">预计 ${ymLabel(nf)}</span>`:""}</small></span></button>`:"";
  $("#main").innerHTML=`<div class="phead"><div><h1>成就墙</h1><div class="meta"><span>每一个都是你自己存出来的。</span></div></div></div>
    ${done.length?`<section class="hallhead hallsum"><p><span class="nw">完成了 <b class="hn">${tk("h1",done.length,"int")}</b> 个目标，</span><span class="nw">一共存到 <b class="hn">${rmBig(sum,"h2")}</b></span>${early>=1?`，<span class="nw">一共提早 <b class="hn">${unitH(durTxt(early))}</b></span>`:""}</p></section>`:""}
    <div class="hall tkhall">${wins.map(tkW).join("")}${done.map(tk1).join("")}${next}</div>`;
  $("#main").querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>go("goal",b.dataset.view));
  $("#main").querySelectorAll("[data-efused]").forEach(b=>b.onclick=()=>openEFUsed(GOALS.find(x=>x.id===b.dataset.efused)));
}
function renderPaused(){
  const p=GOALS.filter(g=>g.status==="paused");
  $("#main").innerHTML=`<div class="phead"><div><h1>暂停中的目标</h1><div class="meta"><span>暂停的目标不算进每月要存的钱，也不会显示会晚。存了的钱还在。</span></div></div></div>
    ${p.length?`<div class="list">${p.map(g=>`<div class="card pcard"><div class="who"><span class="gic" aria-hidden="true">${icon(g)}</span><div style="min-width:0"><b>${esc(g.name)}</b><div class="sub" style="margin:2px 0 0">${rm(g.saved)} / ${rm(g.target)} · ${g.pausedAt?g.pausedAt+" 暂停":"暂停中"}</div></div></div>
      <div class="acts"><button class="btn ghost sm" type="button" data-view="${esc(g.id)}">查看</button><button class="btn pri sm" type="button" data-resume="${esc(g.id)}">恢复</button></div></div>`).join("")}</div>`
    :`<section class="card empty"><div class="big">${svgI("pause")}</div><h2>没有暂停的目标</h2><p>有些目标暂时不想存，可以在目标页面的「更多操作」按「暂停目标」，以后再拿出来。</p></section>`}`;
  $("#main").querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>go("goal",b.dataset.view));
  $("#main").querySelectorAll("[data-resume]").forEach(b=>b.onclick=()=>resumeGoal(GOALS.find(x=>x.id===b.dataset.resume)));
}

/* ================= modals ================= */
let LASTFOCUS=null, CLOSE_T=0;
/* 连点两下只算一下：表格正在关的时候不再收任何动作；表格刚关掉或刚打开，同一个地方马上来的第二下也不算（不会按到后面的东西）。按住 Enter 不放也只算一次 */
let TAPAT={x:-99,y:-99}, SHEET_AT=-1e9;
const ghostTap=e=>e.isTrusted&&e.detail>0&&performance.now()-SHEET_AT<400&&Math.hypot(e.clientX-TAPAT.x,e.clientY-TAPAT.y)<24;
["pointerdown","mousedown","touchstart","click","submit","keydown"].forEach(ty=>document.addEventListener(ty,e=>{
  const sh=$("#shade"), el=e.target, stop=()=>{ e.stopPropagation(); if(e.cancelable&&ty!=="touchstart"&&ty!=="pointerdown") e.preventDefault(); };
  if(ty==="keydown"&&e.key!=="Enter"&&e.key!==" ") return;
  if(ty==="keydown"&&e.key==="Enter"&&e.repeat&&el.tagName!=="TEXTAREA"){ stop(); return; }
  if(sh&&sh.classList.contains("closing")&&sh.contains(el)){ stop(); return; }
  if(ty!=="click") return;
  if(ghostTap(e)){ stop(); return; }
  if(e.isTrusted&&e.detail>0) TAPAT={x:e.clientX,y:e.clientY};
},true));
function modal({title,sub,body,foot,form,onMount,focus,cls}){
  clearTimeout(CLOSE_T); SHEET_AT=performance.now(); ovPush();
  if(!$("#shade")) LASTFOCUS=document.activeElement;
  const inner=`<div class="mbody">${body}</div>${foot?`<div class="mfoot">${foot}</div>`:""}`;
  $("#sheetRoot").innerHTML=`<div class="shade" id="shade"><div class="modal${cls?" "+cls:""}" role="dialog" aria-modal="true" aria-labelledby="mTitle"><div class="pz-grab" aria-hidden="true"></div>
    <div class="mhead"><div><h2 id="mTitle">${title}</h2>${sub?`<p>${sub}</p>`:""}</div><button class="x" type="button" id="xBtn" aria-label="关闭">×</button></div>
    ${form?`<form id="${form}" novalidate>${inner}</form>`:inner}</div></div>`;
  $("#xBtn").onclick=closeSheet;
  $("#shade").addEventListener("mousedown",e=>{ if(e.target.id==="shade"&&!ghostTap(e)) closeSheet(); });
  onMount&&onMount(); pzDrag();
  if(PZMORPH){ PZMORPH=false; pzMorph(); }
  const f=(focus&&$(focus))||$("#sheetRoot .mbody input:not([type=hidden]),#sheetRoot .mbody select,#sheetRoot .mbody textarea")||$("#sheetRoot .mfoot .btn");
  if(f) setTimeout(()=>{ if(!f.isConnected) return; if(isPh()&&!/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)){ const m=$("#sheetRoot .modal"); if(m){ m.tabIndex=-1; m.style.outline="none"; m.focus({preventScroll:true}); } } else f.focus(); },30);
}
// 关掉窗口后焦点回到原本的按钮；原本的按钮已经被重画（例如存钱后、暂停后），就找同一个 id / data-* 的新按钮，再不行就放到内容（#main），不会掉到 <body>
function focusBack(el){ if(!el||el===document.body||!el.tagName) return; if(el.isConnected){ el.focus({preventScroll:true}); return; }
  let k=el.id?"#"+CSS.escape(el.id):""; if(!k){ const ds=[...el.attributes].filter(a=>a.name.startsWith("data-")); if(ds.length) k=el.tagName.toLowerCase()+ds.map(a=>`[${a.name}="${CSS.escape(a.value)}"]`).join(""); }
  let n=null; try{ n=k?[...document.querySelectorAll(k)].find(x=>x.offsetParent!==null&&!x.closest("#sheetRoot")):null; }catch(e){}
  const m=$("#main"); (n||m)&&(n||m).focus({preventScroll:true}); }
function closeSheet(){
  const sh=$("#shade"); if(!sh||sh.classList.contains("closing")) return;
  SHEET_AT=performance.now(); ovPop();
  const done=()=>{ $("#sheetRoot").innerHTML=""; focusBack(LASTFOCUS); LASTFOCUS=null; setTimeout(flushPending,0); };
  if(REDUCE.matches){ done(); return; }
  const m=sh.querySelector(".modal"); let morph=!!m&&m.classList.contains("pz-morph"); if(morph&&m.style.transform){ m.classList.remove("pz-morph"); morph=false; } // 往下拉关掉的，照样往下走
  sh.classList.add("closing"); CLOSE_T=setTimeout(done,DUR(1)); // 跟 CSS 关窗口的时间一样（--dur-1）
}
function confirmBox({title,text,sub,ok,danger,onOk}){
  modal({title,body:`<p class="ctext">${text}</p>${sub?`<p>${sub}</p>`:""}`,
    foot:`<button class="btn ghost" type="button" id="cNo">取消</button><button class="btn ${danger?"danger":"pri"}" type="button" id="cYes">${ok}</button>`,
    focus:"#cNo",onMount:()=>{ $("#cNo").onclick=closeSheet; $("#cYes").onclick=()=>{ closeSheet(); onOk(); }; }});
}
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){ if(MENU){ closeMenu(true); return; } if($("#shade")){ closeSheet(); return; } if(DRAWER){ setDrawer(false); const mb=$("#menuBtn"); if(mb) mb.focus(); } return; }
  if(e.key==="Tab"&&$("#shade")){ // keep focus inside the open window
    const fs=[...$("#shade").querySelectorAll("button,input,select,textarea,[tabindex]:not([tabindex='-1'])")].filter(x=>!x.disabled&&x.offsetParent!==null);
    if(!fs.length) return; const a=fs[0], z=fs[fs.length-1];
    if(e.shiftKey&&document.activeElement===a){ e.preventDefault(); z.focus(); } else if(!e.shiftKey&&document.activeElement===z){ e.preventDefault(); a.focus(); } }
});
// field helpers: number check + inline error
var FERRN=0;
function fieldErr(id,msg){ const f=$(id); if(!f) return; f.classList.toggle("err",!!msg); const e=f.querySelector(".ferr"), i=f.querySelector("input,select,textarea");
  if(e){ if(!e.id) e.id=(f.id||"fe"+(++FERRN))+"-err"; e.textContent=msg||""; if(msg) e.setAttribute("role","alert"); else e.removeAttribute("role"); } // 读屏：有错就念出来
  if(i){ i.setAttribute("aria-invalid",msg?"true":"false"); if(e){ const d=(i.getAttribute("aria-describedby")||"").split(/\s+/).filter(x=>x&&x!==e.id); d.push(e.id); i.setAttribute("aria-describedby",d.join(" ")); } } }
// 金额取到分（0.01）；max 默认 RM10 亿，太大的数字多半是打错
const MAXRM=1e9;
function readNum(inputSel,{required,min,gt,label,max=MAXRM}={}){
  const el=$(inputSel), raw=el.value.trim();
  if(el.validity&&el.validity.badInput) return {err:"请输入有效的数字"};
  if(raw===""){ return required?{err:`请输入${label||"金额"}`}:{v:null}; }
  let v=Number(raw); if(!isFinite(v)) return {err:"请输入有效的数字"};
  if(v>max) return {err:`${label||"金额"}太大了，最多 ${rmRaw(max)}`};
  v=cent(v);
  if(gt===0&&!(v>0)&&Number(raw)>0) return {err:`${label||"金额"}最少 RM0.01`};
  if(gt!=null&&!(v>gt)) return {err:`${label||"金额"}要大于 ${gt}${label?"":"，例如 300"}`};
  if(min!=null&&v<min) return {err:min===0?"不能是负数":`不能少过 ${min}`};
  return {v};
}
/* 第 25 轮 S：金额输入框显示千位逗号（1,234,567）。只管前面写「RM」的金额格子：
   type=number 换成 type=text（数字格子放不了逗号），inputmode 照旧 decimal（手机照样跳数字键盘）。
   el.value 读出来永远是没有逗号的数字（readNum 和别的程序照旧），只有画面上有逗号；打字、贴上、删除时光标留在同一个数字后面，删到逗号会直接删前面那个数字。 */
const MNY_D=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");
const mnyRaw=s=>{ s=String(s==null?"":s).replace(/[^\d.\-]/g,""); const neg=s.charAt(0)==="-"; s=s.replace(/-/g,""); const i=s.indexOf("."); if(i>=0) s=s.slice(0,i+1)+s.slice(i+1).replace(/\./g,""); return (neg?"-":"")+s; };
const mnyFmt=r=>{ const m=/^(-?)(\d*)(\.?\d*)$/.exec(r); return m?m[1]+m[2].replace(/\B(?=(\d{3})+(?!\d))/g,",")+m[3]:r; };
const mnySig=s=>s.replace(/[^\d.\-]/g,"").length; // 光标前面有几个「数字、点、负号」
function mnyPut(el,raw,sig){ const f=mnyFmt(raw); if(MNY_D.get.call(el)!==f) MNY_D.set.call(el,f); if(sig==null||document.activeElement!==el) return; let i=0,n=0; while(i<f.length&&n<sig){ if(/[\d.\-]/.test(f[i])) n++; i++; } try{ el.setSelectionRange(i,i); }catch(e){} }
function mnyUp(el){ if(el.dataset.mny) return; el.dataset.mny="1"; const v=MNY_D.get.call(el);
  el.type="text"; el.inputMode="decimal"; el.classList.add("mny"); if(!el.getAttribute("autocomplete")) el.setAttribute("autocomplete","off");
  Object.defineProperty(el,"value",{configurable:true,get(){ return mnyRaw(MNY_D.get.call(this)); },set(x){ mnyPut(this,mnyRaw(x)); }});
  mnyPut(el,mnyRaw(v));
  el.addEventListener("beforeinput",e=>{ const s=MNY_D.get.call(el), a=el.selectionStart; if(a==null||a!==el.selectionEnd) return;
    let raw=null,sig=0; if(e.inputType==="deleteContentBackward"&&a>1&&s[a-1]===","){ raw=s.slice(0,a-2)+s.slice(a-1); sig=mnySig(s.slice(0,a-2)); }
    else if(e.inputType==="deleteContentForward"&&s[a]===","&&a+1<s.length){ raw=s.slice(0,a+1)+s.slice(a+2); sig=mnySig(s.slice(0,a)); }
    if(raw==null) return; e.preventDefault(); mnyPut(el,mnyRaw(raw),sig); el.dispatchEvent(new Event("input",{bubbles:true})); });
  el.addEventListener("input",()=>{ const s=MNY_D.get.call(el), c=el.selectionStart; mnyPut(el,mnyRaw(s),c==null?null:mnySig(s.slice(0,c))); }); }
const mnyScan=()=>document.querySelectorAll('.inp input[type=number]:not([data-mny])').forEach(el=>{ const sp=el.parentElement&&el.parentElement.querySelector(":scope>span"); if(sp&&/RM/.test(sp.textContent)) mnyUp(el); });
try{ new MutationObserver(mnyScan).observe(document.documentElement,{childList:true,subtree:true}); mnyScan(); }catch(e){}
function ymOptions(sel){ const out=[]; let found=false; for(let i=1;i<=480;i++){ const v=addMonthsYM(i); if(v===sel) found=true; out.push(`<option value="${v}"${v===sel?" selected":""}>${ymLabel(v)}${i<=36?"（"+durTxt(i)+"后）":""}</option>`); }
  if(sel&&!found) out.unshift(`<option value="${sel}" selected>${ymLabel(sel)}（已过）</option>`); return out.join(""); }

/* ---- new goal ---- */
function createGoal({type,text,name,target,deadline,saved,extra,pos,trip}){ const g=norm({id:uid(),type,text,name,target,deadline,start:today(),startAmt:saved,saved,log:[],extra,status:"active"}); if(type==="travel"&&trip) g.trip=trip;
  GOALS.push(g); insertAt(g.id,pos); save(); closeSheet(); toast("目标已建立"); go("goal",g.id); if(fxOn()) setTimeout(()=>burstAt(innerWidth/2,innerHeight*.3,80,10),220); afterGoal(g); }
// 新目标排在第 pos 个：它分得到多少、会不会让别的目标或还债变晚
function rankImpact(tmp,pos){ const F0=flowNow(), F1=flowSim({add:tmp,at:pos}), x=F1.items.find(y=>y.id===tmp.id);
  if(!F1.hasI) return '<span class="dim">填了收入和开销，就能看到排这里会不会让别的目标变晚。</span>';
  if(!x) return "";
  const L=lateOf(x), me=x.want0-x.a0>=.5?`<span class="wn">这个目标每月只分到 ${rm(x.a0)}（要 ${rm(x.want0)}），${L===Infinity?"存不够":L>=1?`会晚 ${durTxt(L)}`:"后面会补上"}</span>`
    :L>=1?`<span class="wn">现在分得到，但后面会分不够，会晚 ${durTxt(L)}</span>`:`<span class="gd">✓ 每月 ${rm(x.want0)} 分得到，准时</span>`;
  const hurt=[]; F1.items.forEach(b=>{ if(b.id===tmp.id) return; const a=F0.items.find(y=>y.id===b.id); if(!a) return;
    if(b.k==="g"){ const da=lateOf(a), db=lateOf(b); if(db===Infinity&&da!==Infinity) hurt.push(`${itemName(b.id)}会因此存不够`); else if(isFinite(db)&&db>=1&&db-Math.max(0,da)>=1) hurt.push(`${itemName(b.id)}会因此晚 ${durTxt(db-Math.max(0,da))}`); }
    else if(isFinite(a.fin)&&b.fin-a.fin>=1) hurt.push(isFinite(b.fin)?`高利息债会晚 ${durTxt(b.fin-a.fin)}还清`:"高利息债会还不清"); });
  return me+(hurt.length?`<ul>${hurt.slice(0,4).map(h=>`<li class="wn">${h}</li>`).join("")}${hurt.length>4?`<li class="wn">还有 ${hurt.length-4} 个会变晚</li>`:""}</ul>`:"");
}
// 难不难：用钱说，不用百分比（小白看得懂）。others = 其他目标每月已经要用掉多少
function easeHTML(m,free,others){
  if(m<=0) return `<span class="ok">✓ 轻松：已经存够了</span>`;
  if(!S.income) return `<span class="dim">在「我的资料」填收入和开销，就能算难度</span>`;
  if(free<=0) return others>0?`<span class="wn">△ 每月剩下的钱，已经被其他目标用完了</span>，多给它一点时间会轻松很多`:`<span class="wn">△ 现在每个月没有剩钱</span>，先看看哪一项大开销可以减少`;
  const lead=others>0?`扣掉其他目标，每月还剩 ${rm(free)}`:`每月剩 ${rm(free)}`, r=m/free;
  return r<=.25?`<span class="ok">✓ 轻松</span> · ${lead}，它只要 ${rm(m)}`:r<=.6?`<span class="ok">✓ 做得到</span> · ${lead}，它要 ${rm(m)}`:r<=1?`<span class="wn">△ 有点紧</span> · ${lead}，它要 ${rm(m)}，只剩 ${rm(free-m)}`:`<span class="bd">✕ 不够</span> · ${lead}，它要 ${rm(m)}，差 ${rm(m-free)}。期限放长一点会轻松很多`;
}
const EX=["存够救命的钱","两年后买 MacBook Pro","明年去首尔 6天5夜 两个人","三年后换 RM120k 的车","五年后买 RM550k 的房","后年结婚","55岁退休","孩子以后读医科"];
// over (optional, from 问 Brader): {name, target, months, saved, how} replaces what the one-line guess estimated
function openAdd(prefill,over){
  modal({title:"新目标",sub:"用一句话写下你想完成的事，马上算给你看。",form:"addForm",
    body:`<div class="quick"><div class="field" id="fText"><label class="flabel" for="aText">你想完成什么？</label>
        <div class="inp"><input id="aText" type="text" enterkeyhint="done" placeholder="例如：明年跟女朋友去首尔 6天5夜" value="${esc(prefill||"")}" autocomplete="off"></div><div class="ferr"></div></div>
        <div class="chips" id="aChips" data-nomask>${EX.map(e=>`<button class="chip" type="button">${esc(e)}</button>`).join("")}</div></div>
      <div class="calc" id="aCalc" aria-live="polite"></div>
      <div id="aEst"></div>
      <div class="field svd" id="fSaved" hidden><label for="aSaved">已经存了多少？<span class="opt-t">（还没开始就留空）</span></label><div class="inp"><span>RM</span><input id="aSaved" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></div><div class="ferr"></div></div>
      <button class="linkbtn amore" type="button" id="aFold" aria-expanded="false" aria-controls="aFields"></button>
      <div id="aFields" hidden>
      <div class="field" id="fName"><label for="aName">目标名称</label><div class="inp"><input id="aName" type="text" maxlength="40" placeholder="例如：首尔旅行金" autocomplete="off"></div><div class="ferr"></div></div>
      <div class="two"><div class="field" id="fTarget"><label for="aTarget">目标金额</label><div class="inp"><span>RM</span><input id="aTarget" type="number" inputmode="decimal" min="1" step="any" placeholder="10000"></div><div class="ferr"></div></div>
        <div class="field" id="fDue"><label for="aDue">截止日期</label><div class="inp"><select id="aDue">${ymOptions(addMonthsYM(12))}</select></div><div class="ferr"></div></div></div>
      </div>`,
    foot:`<button class="btn ghost" type="button" id="aCancel">取消</button><button class="btn pri" type="submit" id="aSubmit">建立目标</button>`,
    focus:prefill?"#aSubmit":"#aText",
    onMount:()=>{
      let G=null, gT=0, POS=null, WHY=false; // POS = 排第几（从 0 算），默认最后；救命的钱默认排第 1（Brader 的顺序），用户自己选过就照他的
      const TOUCH=new Set(); // 用户自己改过的栏位，重新估算时不盖掉
      const moreLabel=()=>{ const b=$("#aFold"), open=!$("#aFields").hidden; b.setAttribute("aria-expanded",String(open));
        b.textContent=open?"收起":G?(G.rough?"填你的预算":"修改金额和日期"):"自己填名称、金额和日期";
        b.hidden=!open&&!!G&&!G.rough&&(parseFloat($("#aTarget").value)||0)>0; // 金额、期限已经写在小卡最上面那一行，点它就能改
        const tg=$("#aTgt"); if(tg){ tg.setAttribute("aria-expanded",String(open)); const e=tg.querySelector(".atgt-e"); if(e) e.lastChild.textContent=open?"收起":"改"; } };
      const setMore=open=>{ $("#aFields").hidden=!open; moreLabel(); };
      const typeNow=()=>G?G.type:detectType($("#aName").value);
      const calc=()=>{
        const t=parseFloat($("#aTarget").value)||0, sv=Math.max(0,parseFloat($("#aSaved").value)||0), due=$("#aDue").value, box=$("#aCalc");
        $("#fSaved").hidden=!(t>0)&&!TOUCH.has("saved"); // 有目标金额了才问「已经存了多少」
        if(t<=0){ box.innerHTML=""; return; }
        const n=monthsBetween(today(),deadlineDate(due)), k=recFor(typeNow(),due), O=OPTS[k], m=t>sv?needN(t,sv,mrate(O.r),n):0;
        const [yy,mm]=due.split("-"), due2=(+yy+1)+"-"+mm, n2=monthsBetween(today(),deadlineDate(due2)), m2=t>sv?needN(t,sv,mrate(OPTS[recFor(typeNow(),due2)].r),n2):0;
        const vis=visOrder(), N=vis.length; if(!TOUCH.has("pos")) POS=typeNow()==="emergency"?0:N; if(POS==null||POS>N) POS=N;
        // 排第 1 的先拿钱：难度只扣掉排在它前面的目标
        const sur=S.income?S.income-S.expense:0, used=activeSorted().filter(x=>{ const i=vis.indexOf(x.id); return i>=0&&i<POS; }).reduce((a,x)=>a+planM(x,stat(x)),0), free=sur-used;
        const ease=easeHTML(m,free,used);
        const canExt=[...$("#aDue").options].some(o=>o.value===due2), easy=m>0&&m2>0&&m2<m-.5&&canExt;
        // 排第几：放在哪个前面，马上看会不会让别的目标变晚
        const tmpN=m>0?norm({id:"__new",type:typeNow(),name:$("#aName").value.trim()||"这个目标",target:t,saved:sv,startAmt:sv,start:today(),deadline:due,log:[],status:"active"}):null, tmp=N?tmpN:null;
        // 钱够不够：跟「排第几」同一个算法（flowSim / lateOf）。这个月分不到钱、或会晚，就是不够
        let SH=null; if(tmpN&&S.income){ const F1=flowSim({add:tmpN,at:POS}), x=F1.hasI?F1.items.find(y=>y.id==="__new"):null; if(x){ const L=lateOf(x); if(L>=1||x.a0<.5) SH={L}; } }
        // 会晚 N 个月：找最早准时的期限（同一个 flowSim / lateOf），按钮直接给这个月份
        let FIX=null; if(SH&&SH.L>=1&&isFinite(SH.L)){ const ok=new Set([...$("#aDue").options].map(o=>o.value)); for(let k=Math.ceil(SH.L);k<=Math.ceil(SH.L)+24;k++){ const d2=ymPlus(due,k); if(!ok.has(d2)) break; const F2=flowSim({add:norm({...tmpN,deadline:d2}),at:POS}), y=F2.hasI?F2.items.find(z=>z.id==="__new"):null; if(y&&lateOf(y)<1){ FIX=d2; break; } } }
        const rk=tmp?`<dt>排第几</dt><dd id="tRank"><div class="rkpick"><div class="inp"><select id="aPos" aria-label="排第几">${Array.from({length:N+1},(_,i)=>`<option value="${i}"${i===POS?" selected":""}>第 ${i+1}${i===N?"（最后）":`（${esc(itemName(vis[i]))}前面）`}</option>`).join("")}</select></div></div><div class="rkout" id="tRankOut">${typeNow()==="emergency"&&POS===0?'<span class="dim">Brader 的顺序：救命的钱排第一，你也可以改。</span><br>':""}${rankImpact(tmp,POS)}</div></dd>`:"";
        const sum=`${esc($("#aName").value.trim()||"这个目标")} · ${rm(t)} · ${ymLabel(due)}`, fOpen=!$("#aFields").hidden;
        const tgt=`<button class="atgt" type="button" id="aTgt" aria-controls="aFields" aria-expanded="${fOpen}"><span class="atgt-t"><span>目标 <b>${rm(t)}</b></span> · <span>期限 <b>${ymLabel(due)}</b></span></span><span class="atgt-e">${svgI("pen")}${fOpen?"收起":"改"}</span></button>`;
        if(SH) box.innerHTML=`<div class="ares${SH.L>=1?" late":""}" id="aHero">${tgt}<span class="an">${SH.L>=1?"照你现在的钱":esc($("#aName").value.trim()||"这个目标")}</span><b class="ad">${SH.L>=1?(isFinite(SH.L)?`会晚 ${durTxt(SH.L)}`:"到期也存不够"):`每月 ${rm(m)}`}</b>${SH.L>=1?`<span class="am" id="tCalc">要准时：每天 ${dayRM(m)} · 每月 ${rm(m)}</span>${FIX?`<button class="btn ghost sm aext" type="button" id="tExt">改成 ${ymLabel(FIX)} 就准时</button>`:easy?`<button class="btn ghost sm aext" type="button" id="tExt">改成 ${ymLabel(due2)}（每月 ${rm(m2)}）</button>`:""}`:`<span class="am" id="tCalc">${ymLabel(due)} 准时 · 每天 ${dayRM(m)}</span><span class="am aq">${N&&POS>=N?"排在最后，":""}这个月先分不到钱：前面的存完，钱会转过来。</span>`}</div>
          <div class="est"><dl><dt>放哪里</dt><dd id="tOpt"><b>${O.name}</b> <span class="dim">${O.range} · ${O.risk}</span>${O.brief?`<small class="obrief">${O.brief}</small>`:""}</dd>${rk}</dl>
          <details class="awhy" id="aWhy"${WHY?" open":""}><summary>为什么？</summary><div class="awhy-b" id="aWhyB"><p>${sum}</p><p id="tEase">${ease}</p></div></details></div>`;
        else         box.innerHTML=`<div class="ares" id="aHero">${tgt}<span class="an">${esc($("#aName").value.trim()||"这个目标")}</span>${m<=0?`<b class="ad">已经存够了</b>`:`<b class="ad">每天存 ${dayRM(m)}</b><span class="am" id="tCalc">每月 ${rm(m)}${treat(m)?` · ${treat(m)}`:""}</span>`}</div>
          <div class="est"><dl><dt>放哪里</dt><dd id="tOpt"><b>${O.name}</b> <span class="dim">${O.range} · ${O.risk}</span>${O.brief?`<small class="obrief">${O.brief}</small>`:""}</dd>
          <dt>难度</dt><dd id="tEase">${ease}</dd>${rk}
          ${easy?`<dt>轻松模式</dt><dd id="tEasy">多给它一年（${ymLabel(due2)}），每月只要 <b>${rm(m2)}</b> · <button class="linkbtn" type="button" id="tExt">用这个日期</button></dd>`:""}</dl></div>`;
        const ex=$("#tExt"); if(ex) ex.onclick=()=>{ TOUCH.add("due"); $("#aDue").value=FIX||due2; calc(); };
        const ap=$("#aPos"); if(ap) ap.onchange=()=>{ TOUCH.add("pos"); POS=+ap.value; calc(); const b=$("#aPos"); if(b) b.focus(); };
        const tg=$("#aTgt"); if(tg) tg.onclick=()=>{ const op=$("#aFields").hidden; setMore(op); if(op){ const i=$("#aTarget"); if(i){ i.focus({preventScroll:true}); i.scrollIntoView({block:"center",behavior:REDUCE.matches?"auto":"smooth"}); } } };
        if(SH){ const ro=$("#tRankOut"), wb=$("#aWhyB"), wd=$("#aWhy"); if(ro&&wb) wb.appendChild(ro); if(wd) wd.addEventListener("toggle",()=>{ WHY=wd.open; }); }
      };
      const setDue=n=>{ const v=addMonthsYM(n); $("#aDue").value=v; if($("#aDue").value!==v){ $("#aDue").insertAdjacentHTML("afterbegin",`<option value="${v}">${ymLabel(v)}</option>`); $("#aDue").value=v; } };
      // mode: 不写 = 打字时自动估；"go" = 马上估；"reset" = 点例子，全部重新估
      const runGuess=mode=>{ clearTimeout(gT); if(!$("#aText")) return; const txt=$("#aText").value.trim();
        $("#aChips").hidden=!!txt;
        if(!txt){ G=null; $("#aEst").innerHTML=""; if(!TOUCH.has("name")) $("#aName").value=""; if(!TOUCH.has("target")) $("#aTarget").value=""; moreLabel(); calc(); return; }
        if(!mode&&txt.length<2) return;
        if(mode==="reset") TOUCH.clear();
        if(DEBT_TXT.test(txt)){ G=null; if(!TOUCH.has("name")) $("#aName").value=""; if(!TOUCH.has("target")) $("#aTarget").value=""; calc(); $("#aCalc").innerHTML=""; $("#fSaved").hidden=true;
          $("#aEst").innerHTML=`<div class="ares" id="aDebt"><span class="an">这是还债，不是存钱</span><b class="ad" style="font-size:var(--fs-title)">去还债计划排好顺序</b><span class="am">算出先还哪一笔、几时还清。</span><button class="btn pri sm" type="button" id="aToDebt" style="margin-top:10px">去还债计划</button></div>`;
          $("#aToDebt").onclick=()=>{ const pre={kind:debtKindOf(txt),bal:parseAmount(txt)||""}; go("debt"); openDebtForm(null,pre); }; moreLabel(); return; }
        G=guess(txt); G.src=txt;
        if(!TOUCH.has("name")) $("#aName").value=G.name;
        if(!TOUCH.has("target")) $("#aTarget").value=G.target;
        if(!TOUCH.has("due")) setDue(G.months);
        if(G.rough){ if(!TOUCH.has("target")) $("#aTarget").value=""; setMore(true); }
        $("#aEst").innerHTML=`<div class="est"><dl><dt>识别目标</dt><dd><b>${icon(G)} ${G.what?esc(G.what):TYPE_LABEL[G.type]}</b></dd><dt>怎么估</dt><dd class="guess">${esc(G.how)}</dd></dl>${ASK_TXT.test(txt)?`<p class="sub">这比较像一个问题。<button class="linkbtn" type="button" id="aToAsk">去问 Brader</button></p>`:""}</div>`;
        if($("#aToAsk")) $("#aToAsk").onclick=()=>{ closeSheet(); go("ask"); };
        ["#fText","#fName","#fTarget","#fSaved"].forEach(id=>fieldErr(id,"")); moreLabel(); calc(); };
      $("#aFold").onclick=()=>setMore($("#aFields").hidden);
      $("#aText").addEventListener("input",e=>{ fieldErr("#fText",""); if(e.isComposing) return; clearTimeout(gT); gT=setTimeout(()=>runGuess(),260); });
      $("#aText").addEventListener("compositionend",()=>{ clearTimeout(gT); gT=setTimeout(()=>runGuess(),120); });
      $("#aText").addEventListener("keydown",e=>{ if(e.key!=="Enter"||e.isComposing) return; e.preventDefault();
        // 第 25 轮：电脑上已经算好（看得到结果）就等于按「建立目标」，跟存钱窗口一样；手机的「完成」键照旧只收起键盘
        const txt=e.target.value.trim(), ready=()=>!!txt&&!!G&&G.src===txt&&!$("#aToDebt")&&+$("#aTarget").value>0;
        if(!isPh()&&ready()){ const f=$("#addForm"); if(f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit",{cancelable:true})); return; }
        runGuess("go"); if(window.matchMedia&&matchMedia("(pointer:coarse)").matches) e.target.blur();
        if(isPh()||$("#aToDebt")) return;
        if(!txt){ fieldErr("#fText","先写一句你想完成的事"); return; }
        let h=$("#aHint"); if(!h){ h=document.createElement("p"); h.id="aHint"; h.className="sub ahint"; h.setAttribute("aria-live","polite"); $("#fText").appendChild(h); e.target.addEventListener("input",()=>{ const x=$("#aHint"); if(x) x.remove(); },{once:true}); }
        if(ready()) h.textContent="算好了，看一下下面的数字，再按 Enter 就建立目标。";
        else { h.textContent="估不出要多少钱，在下面填「目标金额」，再按 Enter。"; const t=$("#aTarget"); if(t&&!t.closest("[hidden]")) t.focus(); } });
      $("#sheetRoot").querySelectorAll(".chip").forEach(c=>c.onclick=()=>{ $("#aText").value=c.textContent; runGuess("reset"); });
      [["#aTarget","target"],["#aSaved","saved"],["#aName","name"]].forEach(([id,k])=>$(id).addEventListener("input",()=>{ TOUCH.add(k); fieldErr("#f"+id.slice(2),""); calc(); }));
      $("#aDue").addEventListener("change",()=>{ TOUCH.add("due"); calc(); });
      $("#aCancel").onclick=closeSheet;
      moreLabel();
      $("#addForm").onsubmit=e=>{ e.preventDefault();
        const typed=$("#aText").value.trim(); if(typed&&(!G||G.src!==typed)) runGuess("go");
        if($("#aToDebt")){ $("#aToDebt").click(); return; }
        const name=$("#aName").value.trim(), t=readNum("#aTarget",{required:true,gt:0,label:"目标金额"}), sv=readNum("#aSaved",{min:0});
        fieldErr("#fName",name?"":"请输入目标名称"); fieldErr("#fTarget",t.err||""); fieldErr("#fSaved",sv.err||"");
        const bad=!name?"#aName":t.err?"#aTarget":sv.err?"#aSaved":null;
        if(bad==="#aSaved"){ $("#fSaved").hidden=false; $(bad).focus(); return; }
        if(bad){
          if($("#aFields").hidden&&!typed){ ["#fName","#fTarget","#fSaved"].forEach(id=>fieldErr(id,"")); fieldErr("#fText","先写一句你想完成的事"); $("#aText").focus(); return; }
          setMore(true); $(bad).focus(); return; }
        const saved=sv.v||0, type=typeNow();
        const ex=Object.assign({},G?G.extra:{}); if(TOUCH.has("target")||(G&&t.v!==G.target)) delete ex.efEst;
        createGoal({type,text:G?G.src:"",name,target:t.v,deadline:$("#aDue").value,saved,extra:ex,pos:POS,trip:G?G.trip:null}); };
      if(prefill) runGuess("reset");
      if(over&&G){ if(over.name) $("#aName").value=over.name; if(over.target>0){ G.target=Math.round(over.target/10)*10; $("#aTarget").value=G.target; }
        if(over.months>0) setDue(Math.max(1,Math.round(over.months))); if(over.saved>0) $("#aSaved").value=Math.round(over.saved);
        if(over.how){ G.how=over.how; const gs=$("#aEst .guess"); if(gs) gs.textContent=over.how; } calc(); }
    }});
}

/* ---- update progress ---- */
// 记了这一笔以后是多少：跟真的存的时候同一个算法（recomputeSaved），预览和结果一定一样
function savedAfter(g,entry){ const t={startAmt:g.startAmt,start:g.start,saved:0,log:g.log.concat([entry])}; recomputeSaved(t); return t.saved; }
// 这一笔最早可以记哪一天：不能早过目标开始的日期；存入/取出不能早过最后一笔「更新总额」（会被它盖掉）；更新总额不能早过最后一笔记录
function dateRule(g,mode,d){ const L=g.log.filter(l=>!l.base), lastSet=L.filter(l=>l.k==="set").reduce((a,l)=>l.d>a?l.d:a,""), last=L.reduce((a,l)=>l.d>a?l.d:a,"");
  if(d<g.start) return `日期不能早过这个目标开始的日期（${ymdLabel(g.start)}）`;
  if(mode==="set"&&last&&d<last) return `「改总额」是现在一共有多少，日期不能早过最后一笔记录（${ymdLabel(last)}）`;
  if(mode!=="set"&&lastSet&&d<lastSet) return `${ymdLabel(lastSet)} 已经记了「改总额」，这天以前的存钱、取出不会算进去。请选这天或之后的日期`;
  return ""; }
function openUpdate(g){
  const pct=v=>Math.min(100,Math.max(0,v/Math.max(1,g.target)*100));
  modal({title:"记一笔",sub:esc(g.name),form:"uForm",
    body:`<div class="qprev" id="uPrev" aria-live="polite"></div>
      <div class="seg" role="group" aria-label="记哪一种"><button type="button" data-m="add" aria-pressed="true">存钱</button><button type="button" data-m="out" aria-pressed="false">取出</button><button type="button" data-m="set" aria-pressed="false">改总额</button></div>
      <div class="field" id="fAmt"><label for="uAmt" id="uLbl">这次存多少</label><div class="inp"><span>RM</span><input id="uAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="例如 300"></div><div class="ferr"></div></div>
      <p class="sub" id="uOutTip" hidden style="margin:-6px 0 12px">${g.type==="emergency"?"用了救命的钱？用得对。取出以后，网站会帮你算好每个月慢慢补回来，不用一个月补完。":hasParts(g)?"钱是拿去付这个目标的吗（例如先买了机票）？那就不用按取出，在「拆成几样」按「买好了」，进度照算。":"钱是拿去付这个目标的吗（例如先买了机票）？那就不用按取出，进度照算。户口里的钱会比网站上少，这是正常的。"}${inAcct(g)>=1&&moveTargets(g).length?` <button class="linkbtn" type="button" id="uMove">不是花掉，是转去别的目标</button>`:""}</p>
      <div class="two"><div class="field" id="fDate"><label for="uDate">日期</label><div class="inp"><input id="uDate" type="date" value="${today()}" max="${today()}"></div><div class="ferr"></div></div>
        <div class="field"><label for="uNote">备注 <span class="opt-t">（可选）</span></label><div class="inp"><input id="uNote" type="text" maxlength="60" placeholder="例如：花红"></div></div></div>`,
    foot:`${isPh()?`<div class="pz-hb" id="uHb">${holdHTML("uHold","按住","存钱")}<p class="pz-tip" id="uTip" aria-live="polite"></p></div>`:""}<button class="btn ghost" type="button" id="uCancel"${isPh()?" hidden":""}>取消</button><button class="btn pri" type="submit" id="uOk"${isPh()?" hidden":""}>确认更新</button>`,
    focus:"#uAmt",
    onMount:()=>{
      let mode="add", busyOk=false, bigOk=""; const ph=isPh();
      const footFor=()=>{ if(!ph) return; const add=mode==="add"; $("#uHb").hidden=!add; $("#uCancel").hidden=add; $("#uOk").hidden=add; }; // 手机：存入用按住充能，取出和更新总额用普通按钮
      const UP=paidSum(g), LBL={add:"这次存多少",out:"这次取出多少",set:UP>0?`户口现在一共有多少（已经付出去的 ${rm(UP)} 不用算）`:"户口现在一共有多少（包括投资赚的）"};
      const wps=wpsOf(g);
      const mi=g.status==="active"&&!isExp(g,stat(g))?mInfo(g):null;
      const prev=()=>{ const v=parseFloat($("#uAmt").value);
        if(!(v>=0)){ qPrev($("#uPrev"),g,null,{done:mode==="add"&&!!mi&&mi.share>0&&mi.rest<=0}); return; }
        const dv=$("#uDate").value||today(), ns=savedAfter(g,{id:"__p",d:dv,a:mode==="out"?-v:mode==="set"?r2(v+UP):v,k:mode==="set"?"set":"add"});
        qPrev($("#uPrev"),g,ns,{rest:mode==="add"&&mi&&dv.slice(0,7)===today().slice(0,7)?mi.rest:0}); };
      $("#sheetRoot").querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{ mode=b.dataset.m; $("#sheetRoot").querySelectorAll("[data-m]").forEach(x=>x.setAttribute("aria-pressed",String(x===b))); $("#uLbl").textContent=LBL[mode]; $("#uOutTip").hidden=mode!=="out"; fieldErr("#fAmt",""); footFor(); prev(); });
      $("#uAmt").addEventListener("input",()=>{ fieldErr("#fAmt",""); prev(); }); prev();
      $("#uDate").addEventListener("input",()=>{ fieldErr("#fDate",""); prev(); });
      if($("#uMove")) $("#uMove").onclick=()=>openMove(g);
      $("#uCancel").onclick=closeSheet;
      const check=()=>{ const r=readNum("#uAmt",mode==="set"?{required:true,min:0}:{required:true,gt:0});
        let err=r.err||""; if(!err&&mode==="out"&&r.v>inAcct(g)+1e-9) err=UP>0?`取出的钱不能超过户口里的 ${rm(inAcct(g))}`:`取出的钱不能超过目前已存的 ${rm(g.saved)}`;
        const d=$("#uDate").value, dErr=!d||!YMDRE.test(d)?"请选择日期":d>today()?"日期不能在未来":dateRule(g,mode,d);
        fieldErr("#fAmt",err); fieldErr("#fDate",dErr);
        if(err){ $("#uAmt").focus(); return null; } if(dErr){ $("#uDate").focus(); return null; }
        if(mode!=="out"&&bigAmt(g,r.v,mode)&&bigOk!==mode+r.v){ bigOk=mode+r.v; fieldErr("#fAmt",bigMsg(g,r.v,mode,ph&&mode==="add"?"再按住一次":"再按一次")); $("#uAmt").focus(); return null; }
        return {v:r.v,d}; };
      $("#uForm").onsubmit=e=>{ e.preventDefault(); if(ph&&mode==="add"){ const a=document.activeElement; if(a&&a.blur) a.blur(); return; } commit(); };
      if(ph){ footFor(); bindHold($("#uHold"),{tip:"#uTip",verb:"存钱",ready:()=>!!check(),done:()=>commit()}); }
      function commit(){ const c=check(); if(!c) return; const {v,d}=c;
        const wpN=x=>wps.filter(w=>x>=g.target*w.f-.5).length, wb=wpN(g.saved);
        if(busyOk) return; busyOk=true;
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, s0=g.saved, H0=mode==="add"?heroSnap():null;
        g.log.push({id:uid(),d,a:mode==="out"?-v:mode==="set"?r2(v+UP):v,k:mode==="set"?"set":"add",n:$("#uNote").value.trim()}); recomputeSaved(g); save(); if(mode==="add") askSafe();
        if(ph&&mode==="add"&&pzMotion()&&g.saved>s0){ const done=g.saved>=g.target&&g.status==="active", hit=!done&&wpN(g.saved)>wb?wps[wpN(g.saved)-1]:null, from=$("#uHold").getBoundingClientRect(); closeSheet();
          pzDepositStage(g,v,s0,done,hit,from,()=>{ if(done){ completeGoal(g,snap,view,true); return; } heroRender(H0); offerUndo(`存好了 ${rmAmt(v)}，现在 ${pctOf(g,g.saved)}%`+(hit?`，${hit.hit}`:"")+freeGain(v),snap,view,nextUp(g)); }); return; }
        const finish=()=>{ closeSheet();
        if(g.saved>=g.target&&g.status==="active"){ buzz("full"); completeGoal(g,snap,view); }
        else { const hit=wpN(g.saved)>wb?wps[wpN(g.saved)-1]:null;
          heroRender(H0); if(g.saved>s0){ sfx(hit?"milestone":"coin"); if(hit) buzz("ms"); }
          offerUndo((mode==="out"?`已取出 ${rmAmt(v)}`:mode==="set"?`总额改好了，现在一共 ${rm(g.saved)}`:`存好了 ${rmAmt(v)}，现在 ${pctOf(g,g.saved)}%`)+(hit?`，${hit.hit}`:"")+(mode==="add"?freeGain(v):""),snap,view,mode==="add"?nextUp(g):null);
          if(hit) setTimeout(()=>{ const rg=$("#main .hero .ring"), b=rg?rg.getBoundingClientRect():null; milestoneBurst(b?b.left+b.width/2:innerWidth/2,b?b.top+b.height/2:innerHeight/3); },260); } };
        if(fxOn()){ const ob=$("#uOk"); ob.classList.add("doneok"); ob.textContent="✓ 已更新"; ob.disabled=true; setTimeout(finish,420); } else finish(); }
    }});
}

/* ---- edit goal ---- */
// 编辑目标「储蓄方式」每一行的字（k 空 = 照 Brader 推荐）
function eOptTxt(k,term,type){ if(!k) return `照 Brader 推荐（现在是 ${OPTS[recommend(term,type)].name}）`; const su=suit(k,term,type);
  return `${OPTS[k].name} · ${OPTS[k].range}${su==="no"?(type==="emergency"?"（不适合）":"（期限太短）"):su==="low"?"（跑不赢通胀）":""}`; }
function openEdit(g){
  const term=termOf(g), rec=recommend(term,g.type);
  modal({title:"编辑目标",sub:"改金额或日期，每月要存的钱会从今天重新算。",form:"eForm",
    body:`<div class="field" id="fEName"><label for="eName">目标名称</label><div class="inp"><input id="eName" type="text" maxlength="40" value="${esc(g.name)}"></div><div class="ferr"></div></div>
      <div class="two"><div class="field" id="fETarget"><label for="eTarget">目标金额</label><div class="inp"><span>RM</span><input id="eTarget" type="number" inputmode="decimal" min="1" step="any" value="${g.target}"></div><div class="ferr"></div>${hasParts(g)?`<span class="sphint">拆成了 ${partsOn(g).length} 样，改总额会照比例调还没买的</span>`:""}${g.type==="emergency"&&S.expense>0?`<button class="linkbtn" type="button" id="eRe">按最新开销重算（${rm(S.expense)} × ${efMonths(S)} 个月）</button>`:""}</div>
        <div class="field"><label for="eDue">截止日期</label><div class="inp"><select id="eDue">${ymOptions(g.deadline)}</select></div></div></div>
      <div class="field"><label for="eOpt">储蓄方式（钱放哪里）</label><div class="inp"><select id="eOpt"><option value=""${g.option?"":" selected"}>${eOptTxt("",term,g.type)}</option>${OPT_ORDER.map(k=>`<option value="${k}"${g.option===k?" selected":""}>${eOptTxt(k,term,g.type)}</option>`).join("")}</select></div></div>
      <div class="field" id="fEBudget"><label for="eBudget">我每个月可以放 <span class="opt-t">（可选，不填就照每月需要存）</span></label><div class="inp"><span>RM</span><input id="eBudget" type="number" inputmode="decimal" min="0" step="any" value="${g.budget||""}" placeholder="${HIDE?"****":Math.round(stat(g).monthly)}"></div><div class="ferr"></div></div>`,
    foot:`<button class="btn ghost" type="button" id="eCancel">取消</button><button class="btn pri" type="submit" id="eOk">保存修改</button>`,
    onMount:()=>{
      const re=$("#eRe"); if(re) re.onclick=()=>{ $("#eTarget").value=S.expense*efMonths(S); fieldErr("#fETarget",""); };
      $("#eDue").addEventListener("change",()=>{ const t2=calMonths(today(),$("#eDue").value); [...$("#eOpt").options].forEach(o=>{ o.textContent=eOptTxt(o.value,t2,g.type); }); });
      ["#eName","#eTarget","#eBudget"].forEach(id=>$(id).addEventListener("input",()=>fieldErr("#fE"+id.slice(2),"")));
      $("#eCancel").onclick=closeSheet;
      $("#eForm").onsubmit=e=>{ e.preventDefault();
        const name=$("#eName").value.trim(), t=readNum("#eTarget",{required:true,gt:0,label:"目标金额"}), b=readNum("#eBudget",{min:0}); if(!t.err&&hasParts(g)&&t.v<paidSum(g)-.004) t.err=`已经付出去 ${rm(paidSum(g))}，目标不能比这个少`;
        if(!t.err&&hasParts(g)&&g.parts.length>=PART_MAX&&!partsOn(g).some(p=>p.paid==null)&&t.v>paidSum(g)+.004) t.err=`${PART_MAX} 样都买好了，不能再加。先把其中一样改回「还没买」`;
        fieldErr("#fEName",name?"":"请输入目标名称"); fieldErr("#fETarget",t.err||""); fieldErr("#fEBudget",b.err||"");
        const bad=!name?"#eName":t.err?"#eTarget":b.err?"#eBudget":null; if(bad){ $(bad).focus(); return; }
        const nt=t.v, nd=$("#eDue").value;
        // amount or date changed: restart the plan from today, so earlier savings are not judged against the new target
        if((nt!==g.target||nd!==g.deadline)&&g.status!=="done"){ g.log.forEach(l=>{ l.base=true; }); g.start=today(); g.startAmt=g.saved; }
        g.name=name; g.target=nt; g.deadline=nd; if(hasParts(g)&&!partsFit(g,nt)){ delete g.parts; delete g.trip; }
        const o=$("#eOpt").value; if(o) g.option=o; else delete g.option;
        g.budget=b.v>0?b.v:0;
        save(); closeSheet(); toast("已保存修改"); render(); };
    }});
}

/* ---- profile ---- */
// 第 25 轮 S：工作情况的选项只写种类，救命的钱要存几个月写在下面一行（手机选项才不会被切掉）
const jobHint=j=>j==="biz"||j==="pre"?"救命的钱：存 12 个月的开销":"救命的钱：净收入 RM5,000 以下存 3 个月的开销，以上存 6 个月";
function openProfile(){
  modal({title:"我的资料",sub:"用来算每个月够不够存、救命的钱要多少，也用在财务健康检查。不填也可以用。",form:"pForm",
    body:`<div class="two">
        <div class="field" id="fInc"><label for="sInc" id="lInc">${incOn()?"平常每月收入":"每月净收入"}</label><div class="inp"><span>RM</span><input id="sInc" type="number" inputmode="decimal" min="0" step="any" value="${(incOn()?S.incAvg:S.income)||""}"></div><div class="ferr"></div></div>
        <div class="field" id="fExp"><label for="sExp">每月总开销</label><div class="inp"><span>RM</span><input id="sExp" type="number" inputmode="decimal" min="0" step="any" value="${S.expense||""}"></div><div class="ferr"></div></div>
        <div class="field" id="fDebt"><label for="sDebt">每月要还的债</label><div class="inp"><span>RM</span><input id="sDebt" type="number" inputmode="decimal" min="0" step="any" value="${S.debt||""}"${liveDebts().length?" disabled":""}></div><span class="sphint">${liveDebts().length?'<span class="lockt">由还债计划自动算，这里改不了</span> <button class="linkbtn" type="button" id="sDebtGo">去还债页 ›</button>':"已经算在总开销里"}</span><div class="ferr"></div></div>
        <div class="field" id="fAge"><label for="sAge">年龄</label><div class="inp"><input id="sAge" type="number" inputmode="numeric" min="0" max="100" step="1" value="${S.age||""}"></div><div class="ferr"></div></div></div>
      ${incFieldsHTML()}
      <div class="field"><label for="sJob">工作情况</label><div class="inp"><select id="sJob">
        <option value="auto"${S.job==="auto"?" selected":""}>打工</option>
        <option value="biz"${S.job==="biz"?" selected":""}>自己做生意</option>
        <option value="pre"${S.job==="pre"?" selected":""}>打工，准备创业</option></select></div><span class="sphint" id="sJobH">${jobHint(S.job)}</span></div>
      <p class="sub" style="margin:0 0 6px">净收入是扣完 EPF、SOCSO、所得税之后真正进户口的钱。不知道每月开销多少？<button class="linkbtn" type="button" id="pSpend">帮我算</button></p>`,
    foot:`<button class="btn ghost" type="button" id="pCancel">取消</button><button class="btn pri" type="submit" id="sSave">保存</button>`,
    onMount:()=>{
      $("#pCancel").onclick=closeSheet; incBind(); $("#pSpend").onclick=()=>openSpend();
      $("#sJob").onchange=()=>{ $("#sJobH").textContent=jobHint($("#sJob").value); }; if($("#sDebtGo")) $("#sDebtGo").onclick=()=>{ closeSheet(); go("debt"); }; // 第 25 轮 S
      $("#pForm").onsubmit=e=>{ e.preventDefault();
        const F=[["#sInc","#fInc"],["#sExp","#fExp"],["#sDebt","#fDebt"]].map(([i,f])=>{ const r=readNum(i,{min:0,max:1e7,label:"金额"}); fieldErr(f,r.err||""); return r; });
        const a=readNum("#sAge",{min:0,max:1e9}); let aErr=a.err||(a.v!=null&&a.v>100?"年龄不能超过 100":""); fieldErr("#fAge",aErr);
        const bad=F.findIndex(r=>r.err); if(bad>=0){ $(["#sInc","#sExp","#sDebt"][bad]).focus(); return; } if(aErr){ $("#sAge").focus(); return; }
        const IV=incRead(F[0]); if(!IV) return; incPut(IV); S.expense=F[1].v||0; S.debt=F[2].v||0; S.age=a.v||30; S.job=$("#sJob").value; if(debtList().length) rebaseDebt(); save(); closeSheet(); toast("已保存"); render(); maybeEFFix(); };
    }});
}

/* ---- backup & restore ---- */
function openBackup(){ const P=prevData(), PV=P&&dataSum(P.d.goals,P.d.S.debts);
  const bkDays=S.lastBackup?daysAgo(S.lastBackup):null;
  modal({title:"备份与恢复",sub:CLOUD_STATE==="synced"?"资料存在你的 claude.ai 账号，手机和电脑会同步。想多一份保险，可以下载备份。":"资料只存在这台设备的这个浏览器。换手机、换电脑、清浏览器之前，先下载备份。",
    body:`<p class="cur">${bkDays==null?"还没备份过。":bkDays<=0?"今天备份过。":`上次备份：${dLabel(S.lastBackup)}（${bkDays} 天前）`}</p>
      ${canSend()?sendBoxHTML():""}<div class="bk"><button class="btn ${canSend()?"ghost":"pri"}" type="button" id="bOut">${svgI("save")}下载备份</button><button class="btn ghost" type="button" id="bInBtn">还原备份</button>${PHONE?`<button class="btn ghost" type="button" id="bPaste">贴上资料</button>`:""}<input id="bIn" type="file" accept="application/json,.json" hidden></div>${canSend()?"":sendBoxHTML()}
      ${PV?`<p class="sub" style="margin:10px 0 0">改错了？这台设备还留着上一份资料（${PV.n} 个目标 · 已存 ${rm(PV.saved)}）。<button class="linkbtn" type="button" id="bPrev">换回上一份</button></p>`:""}
      ${(()=>{ try{ return localStorage.getItem(BROKEN_KEY)?`<p class="sub" style="margin:10px 0 0">之前有一份读不出来的资料另外存着。<button class="linkbtn" type="button" id="bBroken">下载它</button></p>`:""; }catch(e){ return ""; } })()}
      <p class="sub" style="margin:12px 0 6px">还原会用备份文件里的资料，取代现在这里的全部资料。</p>`,
    foot:`<button class="btn ghost" type="button" id="bClose">关闭</button>`,
    focus:"#bOut",
    onMount:()=>{
      $("#bClose").onclick=closeSheet; $("#bInBtn").onclick=()=>$("#bIn").click();
      $("#bOut").onclick=downloadBackup; $("#bSend").onclick=()=>sendBackup();
      if($("#bPaste")) $("#bPaste").onclick=pasteRestore;
      if($("#bPrev")) $("#bPrev").onclick=()=>askRestore(P.v,{prev:1});
      if($("#bBroken")) $("#bBroken").onclick=()=>{ let t=""; try{ t=localStorage.getItem(BROKEN_KEY)||""; }catch(e){} if(t) dlText(t,"读不出来的资料-"+today()+".json"); };
      $("#bIn").onchange=e=>restoreFile(e.target.files[0],e.target);
    }});
}
function downloadBackup(){
  const prevBk=S.lastBackup; S.lastBackup=today(); save(); const json=JSON.stringify(saveObj(),null,1), fn="财务目标备份-"+today()+".json";
  const undo=msg=>{ S.lastBackup=prevBk; save(); if(msg) toast(msg,"err"); };
  const done=msg=>{ obSet("bk",dataSig()); ERR_HOLD=0; toast(msg); closeSheet(); render(); };
  const saveFile=()=>{ const blob=new Blob([json],{type:"application/json"}), a=document.createElement("a"), url=URL.createObjectURL(blob); a.href=url; a.download=fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); done("备份已下载"); };
  if(window.claude&&typeof window.claude.use==="function"){
    // inside the claude.ai link the page cannot start a download itself; the downloads capability asks the viewer instead
    (async()=>{ let dl=null; try{ dl=await window.claude.use("downloads"); }catch(e){}
      if(!dl) return undo("这里下载不了备份");
      try{ await dl.save({filename:fn,data:json}); done("备份已下载"); }catch(e){ undo(e&&e.code==="declined"?"没有下载":"现在下载不了，等一下再试"); } })();
    return; }
  // iPhone：用系统的分享菜单「存储到文件」，主屏幕 App 里也能用
  if(IOS&&navigator.share&&navigator.canShare&&typeof File==="function"){ let f=null; try{ f=new File([json],fn,{type:"application/json"}); }catch(e){}
    if(f&&navigator.canShare({files:[f]})){ navigator.share({files:[f]}).then(()=>done("备份已保存")).catch(e=>{ if(e&&e.name==="AbortError") undo(); else saveFile(); }); return; } }
  saveFile();
}
function applyBackup(d,quiet){ const c=loadData(d); if(c.why) throw new Error(c.why); d=c.d; const gs=d.goals.map(norm); ["debts","debtBase","debtUpd","debtWins","spend","order","debtX","mplan","checks","incVar","incAvg","incAsk"].forEach(k=>{ delete S[k]; }); /* 发薪日留着（备份里有就用备份的） */ S=Object.assign(S,d.S||{}); GOALS=gs; save(); obSet("bk",dataSig()); closeSheet(); if(!quiet) toast("已还原 "+GOALS.length+" 个目标"); go("overview"); }
/* 还原之前先给用户看清楚：备份里有什么、现在这里有什么，按「取代」才换；换了以后还可以按「撤销」换回来。
   这里还没有资料（第一次打开），就直接还原，没有东西会不见。 */
const dataSum=(goals,debts)=>{ const gs=Array.isArray(goals)?goals.filter(Boolean):[], ds=Array.isArray(debts)?debts.filter(Boolean):[];
  return {n:gs.length,saved:gs.reduce((a,g)=>a+Math.max(0,+g.saved||0),0),debts:ds.length}; };
const hasData=()=>GOALS.length>0||(Array.isArray(S.debts)&&S.debts.length>0);
function askRestore(d,o){ const pv=!!(o&&o.prev); // pv：换回上一份（自动留的），不是备份文件
  const c=loadData(d); if(c.why){ const msg="这份资料有问题："+c.why+"。没有还原，现在的资料没有改。"; if($("#fCode")) fieldErr("#fCode",msg); else toast(msg,"err",{ms:6000}); return false; }
  d=c.d;
  if(!hasData()){ applyBackup(d); return true; }
  const B=dataSum(d.goals,d.S&&d.S.debts), N=dataSum(GOALS,S.debts), when=d.S&&/^\d{4}-\d{2}-\d{2}$/.test(String(d.S.lastBackup||""))?d.S.lastBackup:"";
  // 现在这里有哪些存款记录是备份里没有的（照每一笔记录比，备份当天之后存的也算）：取代以后，这些会不见
  const inB=new Set(d.goals.flatMap(g=>g.log.map(l=>l.id))), newer=GOALS.reduce((a,g)=>a+(g.log||[]).filter(l=>!l.base&&!inB.has(l.id)).length,0);
  const col=(l,t,x)=>`<div class="rc"><span class="l">${l}</span><b>${t}</b><span><span class="nw">${x.n} 个目标</span> · <span class="nw">已存 ${rm(x.saved)}</span>${x.debts?` · <span class="nw">${x.debts} 笔债</span>`:""}</span></div>`;
  modal({title:pv?"换回上一份资料？":"用这份备份取代现在的资料？",
    body:`<div class="rcmp">${col(pv?"上一份":"这份备份",pv?"上一次存的":when?ymdLabel(when)+" 备份":"不知道哪天备份的",B)}<span class="ra" aria-hidden="true">${svgI("next")}</span>${col("现在这里","今天",N)}</div>
      ${newer?`<p class="rwarn">现在这里有 <b>${newer} 笔存款记录</b>是这份备份里没有的，取代以后会不见。</p>`:""}
      <p class="sub" style="margin:12px 0 0">取代以后，现在的目标、存款记录和还债资料，都会换成备份里的。按错了，马上按「撤销」就能换回来。</p>`,
    foot:`<button class="btn ghost" type="button" id="rNo">取消</button><button class="btn danger" type="button" id="rYes">取代现在的资料</button>`,focus:"#rNo",
    onMount:()=>{ $("#rNo").onclick=closeSheet;
      $("#rYes").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; applyBackup(d,true); offerUndo("已还原 "+GOALS.length+" 个目标",snap,view); }; }});
  return true;
}
function restoreFile(f,inp){ if(!f) return; const r=new FileReader(); r.onload=()=>{ if(inp) inp.value=""; // 同一个文件再选一次也会有反应
    const d=loadData(String(r.result)).m; // 读不懂 → undefined；旧的备份先升到最新版再看
    if(!d||!Array.isArray(d.goals)){ toast("这个文件不是规划器的备份。请选名字像「财务目标备份-日期.json」的文件","err"); return; }
    askRestore(d); }; r.readAsText(f); }

/* ================= 传给自己（第 25 轮 B）：把备份传到自己的 WhatsApp / Telegram / 电邮 / iCloud =================
   资料只在这台设备。手机用系统的分享：能分享文件就分享备份文件（.json），不能就分享备份码（BRADER1:… 文字）。
   分享真的成功（不是取消）才算「备份过了」（S.lastBackup、OB.bk，跟下载备份一样）；取消什么都不做，也不显示错误。
   电脑（或分享不了）：下载备份文件 + 复制备份码，窗口里说清楚怎么传、怎么还原。资料还是只在用户自己手上。 */
function canSend(){ return PHONE&&typeof navigator.share==="function"; }
function bkMark(){ S.lastBackup=today(); save(); obSet("bk",dataSig()); ERR_HOLD=0; }
function sendTip(){ return "换手机时：在新手机打开 Brader →「备份与恢复」→「还原备份」选那个文件，或按「贴上资料」贴上备份码。"; }
function sendCodeTxt(){ return "Brader 财务目标的备份（"+dLabel(today())+"）。换手机时：打开 Brader →「备份与恢复」→「贴上资料」，把这整段贴进去。\n\n"+toCode(); }
// full = 写完整「传给自己（WhatsApp、Telegram…）」；不然只写「传给自己」（小按钮）
function sendBtn(id,pri,sm,full){ return `<button class="btn ${pri?"pri":"ghost"}${sm?" sm":""}" type="button" id="${id}"${full?"":` aria-label="传给自己（WhatsApp、Telegram…）"`}>${full?svgI("share"):""}传给自己${full?"（WhatsApp、Telegram…）":""}</button>`; }
function sendBoxHTML(){ return `<div class="sendbk">${sendBtn("bSend",canSend(),0,1)}<p class="sub">传给你自己；Brader 看不到你的资料。${sendTip()}</p></div>`; }
// 对账卡底部：手机「传给自己」是主按钮（下载的文件还在同一台手机）；电脑「下载备份」是主按钮
function bkPair(k){ const dl=p=>`<button class="btn ${p?"pri":"ghost"} sm" type="button" id="${k}Bak">下载备份</button>`; return canSend()?sendBtn(k+"Send",1,1)+dl(0):dl(1)+sendBtn(k+"Send",0,1); }
// 工具页「留住你的计划」的备份那行
function kbBakRow(){ const b=(id,t)=>`<button class="linkbtn kb-b" type="button" id="${id}">${t} ›</button>`;
  return `<div class="kb-r kb-bak"><span class="kb-ic" aria-hidden="true">${svgI("save")}</span><span class="kb-t">有新资料还没备份<span class="vh">：传给自己的 WhatsApp、Telegram 或电邮，或者下载一份。换手机或资料不见时可以一键恢复。</span></span><span class="kb-bs">${canSend()?b("kSend","传给自己")+b("kBak","下载"):b("kBak","下载")+b("kSend","传给自己")}</span></div>`; }
// after：分享成功以后先做的事（对账卡：把那个月标成对完）
function sendBackup(after){ const json=JSON.stringify(saveObj(),null,1), fn="财务目标备份-"+today()+".json";
  if(!canSend()){ sendPc(json,fn,after,0); return; }
  let d=null; try{ const f=new File([json],fn,{type:"application/json"}); if(navigator.canShare&&navigator.canShare({files:[f]})) d={files:[f]}; }catch(e){}
  if(!d) d={title:"Brader 财务目标备份",text:sendCodeTxt()};
  let p; try{ p=navigator.share(d); }catch(e){ p=Promise.reject(e); }
  return Promise.resolve(p).then(()=>{ if(after) after(); bkMark(); closeSheet(); render(); toast(d.files?"传好了。换手机时，在「备份与恢复」选这个文件就能还原":"传好了。换手机时，在「备份与恢复」按「贴上资料」贴上它","ok",{ms:5000}); },
    e=>{ if(e&&e.name==="AbortError") return; sendPc(json,fn,after,1); }); }
function sendPc(json,fn,after,failed){
  if(window.claude&&typeof window.claude.use==="function"){ downloadBackup(); return; }
  const cp=copyText(toCode()), blob=new Blob([json],{type:"application/json"}), a=document.createElement("a"), url=URL.createObjectURL(blob);
  a.href=url; a.download=fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000);
  if(after) after(); bkMark(); render();
  return cp.then(ok=>{ modal({title:"传给自己",sub:failed?"分享没有成功，所以帮你做好了这两样：":(PHONE?"这里":"这台电脑")+"不能直接分享，所以帮你做好了这两样：",
    body:`<ul class="sendl"><li>${svgI("check")}<span>下载了备份文件「${esc(fn)}」</span></li><li class="${ok?"":"no"}">${ok?svgI("check"):svgI("alert")}<span id="sdCode">${ok?"复制了备份码（一长串字）":"备份码复制不了，用文件就好"}</span></li></ul>
      <p class="ctext">打开 WhatsApp、Telegram 或电邮，把文件拖进去（或贴上备份码），传给你自己。</p>
      <p class="sub">传给你自己；Brader 看不到你的资料。${sendTip()}</p>`,
    foot:`<button class="btn ghost" type="button" id="sdCopy">再复制一次备份码</button><button class="btn pri" type="button" id="sdOk">知道了</button>`,focus:"#sdOk",
    onMount:()=>{ $("#sdOk").onclick=closeSheet; $("#sdCopy").onclick=async()=>{ const r=await copyText(toCode()), b=$("#sdCopy"); if(b) b.textContent=r?"✓ 已复制":"复制不了，用文件就好"; }; }}); }); }

/* ================= 年度回顾（第 25 轮 B） =================
   只看资料，不改资料。1 月看的是去年。
   存了多少 = 存钱减取出（「改总额」不算，目标之间转来转去也不算）；base 的记录是改目标以前真的存的，照算。
   债少了多少 = 每笔债年初的余额 − 年底（或今天）的余额（照用户更新的账单）。
   首页小卡：12 月 1 日到隔年 1 月 31 日；按 × 记在 OB.yrOff（这台设备，记年份），那一年不再出现。 */
function yrOf(){ const d=new Date(); return d.getMonth()===0?d.getFullYear()-1:d.getFullYear(); }
function yrData(Y){ const y=String(Y), td=today(), nowYM=td.slice(0,7), over=nowYM.slice(0,4)>y, endYM=over?y+"-12":nowYM, yEnd=over?y+"-12-31":td, y0=y+"-01-01", inY=d=>String(d||"").slice(0,4)===y&&String(d)<=yEnd;
  let ins=0, outs=0, n=0, sets=0, first=""; const mon={}, dep=new Set();
  GOALS.forEach(g=>{ if(inY(g.start)&&(!first||g.start<first)) first=g.start;
    (g.log||[]).forEach(l=>{ if(!inY(l.d)) return; if(!first||l.d<first) first=l.d; if(l.k==="set"){ sets++; return; } if(l.mv) return;
      const a=+l.a||0, m=l.d.slice(0,7); if(a>0){ ins+=a; n++; dep.add(m); } else if(a<0) outs-=a; mon[m]=(mon[m]||0)+a; }); });
  debtList().forEach(x=>{ if(inY(x.start)&&(!first||x.start<first)) first=x.start; });
  const old=GOALS.some(g=>g.start<y0||(g.log||[]).some(l=>l.d<y0))||debtList().some(x=>x.start<y0), from=old||!first?y+"-01":first.slice(0,7);
  const best=Object.keys(mon).filter(m=>mon[m]>=.5).sort((a,b)=>mon[b]-mon[a]||a.localeCompare(b))[0]||"";
  const done=GOALS.filter(g=>g.status==="done"&&inY(g.doneAt));
  const balAt=(x,d)=>{ if(x.paidAt&&x.paidAt<=d) return 0; const L=(x.log||[]).filter(l=>l.d<=d); return L.length?L.reduce((p,l)=>l.d>=p.d?l:p).b:x.startBal; };
  const debts=debtList().filter(x=>x.start<=yEnd&&!(x.paidAt&&x.paidAt<y0)).map(x=>({x,b0:x.start<y0?balAt(x,(Y-1)+"-12-31"):x.startBal,b1:over?balAt(x,yEnd):(x.paidAt?0:x.bal)}));
  const less=debts.reduce((a,o)=>a+Math.max(0,o.b0-o.b1),0), paid=debts.filter(o=>inY(o.x.paidAt)).map(o=>o.x);
  const ef=GOALS.filter(g=>g.type==="emergency"&&g.status!=="paused"), efS=ef.reduce((a,g)=>a+Math.max(0,g.saved),0);
  const live=activeSorted().filter(g=>g.saved<g.target), next=Math.round(live.reduce((a,g)=>a+mInfo(g).share,0));
  const near=live.map(g=>({g,p:Math.min(1,stat(g).pct)})).sort((a,b)=>b.p-a.p)[0]||null;
  return {Y,from,endYM,over,span:Math.max(1,ymDiff(from,endYM)+1),ins:r2(ins),outs:r2(outs),net:r2(ins-outs),n,months:dep.size,best,bestA:best?r2(mon[best]):0,sets,done,debts,less:r2(less),paid,
    ef:ef.length,efS,efM:ef.length&&S.expense>0?efS/S.expense:null,efRec:efMonths(S),next,near}; }
// 「2026 一整年」「11 月到今天」「这个月」
function yrSpan(D){ const fm=Number(D.from.slice(5,7)), em=Number(D.endYM.slice(5,7));
  if(D.span<=1) return D.over?`${D.Y} 年 ${em} 月`:"这个月"; if(fm===1) return D.over?`${D.Y} 一整年`:`${D.Y} 年到今天`; return D.over?`${fm} 月到 12 月`:`${fm} 月到今天`; }
const yrM1=v=>String(Math.floor(v*10+1e-9)/10);
// 一行一件事。money = rm（画面，跟着「遮住金额」）/ rmRaw（图片）/ null（图片不显示金额）；count = 加一行「存钱几次」
function yrRows(D,money,count){ const R=[], M=money||(()=>""), has=!!money;
  if(count&&D.n) R.push({ic:"piggy",t:`存钱 ${D.n} 次`,d:D.span>1?`${D.span} 个月里，有 ${D.months} 个月存了钱`:""});
  if(D.done.length) R.push({ic:"trophy",t:`完成了 ${D.done.length} 个目标`,d:D.done.map(g=>iconE(g)+" "+g.name).join("、"),c:"good"});
  else if(D.near&&D.near.p>0) R.push({ic:"trophy",t:"还没有完成的目标",d:`最接近的是「${D.near.g.name}」，已经 ${Math.floor(D.near.p*100)}%`});
  if(D.debts.length){ const n=D.paid.length, ls=has&&D.less>=.5;
    R.push(n||D.less>=.5?{ic:"debt",t:ls?`债少了 ${M(D.less)}`:n?`还清了 ${n} 笔债`:"债少了",d:n?(ls?`还清了 ${n} 笔：`:"")+D.paid.map(x=>x.name).join("、"):"照你更新的账单算",c:n?"good":""}
      :{ic:"debt",t:"债还没少下来",d:"每个月照账单更新一次，就看得到它变少"}); }
  if(D.months>=2&&D.best) R.push({ic:"trend",t:`存最多是 ${monLabel(D.best)}`,d:has?`那个月存了 ${M(D.bestA)}`:""});
  if(D.outs>=.5) R.push({ic:"receipt",t:has?`取出 ${M(D.outs)}`:"有取出过",d:(has?`存进 ${M(D.ins)}，取出 ${M(D.outs)}。`:"")+"钱用在需要的地方，记下来就好。"});
  if(D.ef) R.push(D.efS<1?{ic:"shield",t:"救命的钱还没开始存",d:`Brader 建议存 ${D.efRec} 个月的开销`}:D.efM!=null?{ic:"shield",t:`救命的钱够 ${yrM1(D.efM)} 个月`,d:D.efM>=D.efRec-.05?`存够 Brader 建议的 ${D.efRec} 个月开销了`:`Brader 建议存 ${D.efRec} 个月的开销`,c:D.efM>=D.efRec-.05?"good":""}
      :{ic:"shield",t:has?`救命的钱存了 ${M(D.efS)}`:"救命的钱在存了",d:"在「我的资料」填每月开销，就知道够几个月"});
  else R.push({ic:"shield",t:"还没有救命的钱",d:`Brader 的第一步：先存 ${D.efRec} 个月的开销`});
  if(has&&D.next>=1){ const dec=new Date().getMonth()===11; R.push({ic:"cal",t:dec?`${D.Y+1} 年 1 月大约要存 ${M(D.next)}`:`这个月要存 ${M(D.next)}`,d:"照现在的计划算，跟首页同一个数字"}); }
  return R; }
function yrHeroHTML(D){ const fm=Number(D.from.slice(5,7)), late=fm>1?`<span class="yr-s">你从 ${fm} 月开始用 Brader。</span>`:"";
  if(!D.n) return `<span class="yr-l">${yrSpan(D)}</span><b class="yr-big tx">还没记过存钱</b><span class="yr-s">存了钱按「存钱」记下来，明年这里就有你的数字。</span>${late}`;
  const cnt=`存钱 ${D.n} 次${D.span>1?` · ${D.months} 个月有存`:""}`;
  if(D.net<.5) return `<span class="yr-l">${yrSpan(D)}</span><span class="yr-k">存进去的钱</span><b class="yr-big">${rm(D.ins)}</b><span class="yr-s">${cnt}。取出的比存的多，明年再来。</span>${late}`;
  return `<span class="yr-l">${yrSpan(D)}</span><span class="yr-k">存下来的钱</span><b class="yr-big">${rm(D.net)}</b><span class="yr-s">${cnt}</span>${late}`; }
function openYear(){ const Y=yrOf(), D=yrData(Y), R=yrRows(D,rm,0);
  modal({title:`你的 ${Y}`,cls:"yrm",
    body:`<section class="card hero yr-hero" aria-label="${Y} 年度回顾">${yrHeroHTML(D)}</section>
      <div class="yr-list">${R.map(r=>`<div class="yr-row${r.c?" "+r.c:""}"><span class="yr-ri" aria-hidden="true">${svgI(r.ic)}</span><div><b>${esc(r.t)}</b>${r.d?`<span class="d">${esc(r.d)}</span>`:""}</div></div>`).join("")}</div>
      ${D.sets?`<p class="sub yr-note">「改总额」改出来的数字（例如利息、对余额）没有算在「存下来的钱」里。</p>`:""}
      <div class="yr-img"><label class="euchk"><input type="checkbox" id="yrNoAmt"${HIDE?" checked":""}> 图片不显示金额</label></div>`,
    foot:`<button class="btn ghost" type="button" id="yrClose">关闭</button><button class="btn pri" type="button" id="yrSave">${svgI("save")}存成图片</button>`,focus:"#yrSave",
    onMount:()=>{ $("#yrClose").onclick=closeSheet; $("#yrSave").onclick=()=>yrSaveImg(D,$("#yrNoAmt").checked); }});
  if(fxOn()&&(D.net>=1||D.done.length||D.paid.length)) setTimeout(()=>{ if($("#sheetRoot .yrm")) celebrate(); },320); }
// 存成图片：canvas 画（颜色从深蓝大卡的变量拿），手机用分享、电脑下载；noAmt = 图片里不写任何金额
function yrCanvas(D,noAmt){ const W=1080, H=1350, c=document.createElement("canvas"); c.width=W; c.height=H; const x=c.getContext("2d");
  const ref=document.createElement("div"); ref.className="card hero yr-hero"; ref.style.cssText="position:fixed;left:-9999px;top:0;visibility:hidden"; document.body.appendChild(ref);
  const cs=getComputedStyle(ref), V=k=>cs.getPropertyValue(k).trim(), C={bg:V("--hero-bg"),ink:V("--ink"),ink2:V("--ink2"),mut:V("--muted"),sun:V("--sun"),good:V("--good"),line:V("--line2")}, FB=V("--f-body")||"sans-serif", FN=V("--f-num")||FB; ref.remove();
  const mask=t=>noAmt?String(t).replace(MONEY_RE,MASK):String(t), P=88;
  const fit=(t,w)=>{ t=mask(t); if(x.measureText(t).width<=w) return t; while(t.length>1&&x.measureText(t+"…").width>w) t=t.slice(0,-1); return t+"…"; };
  const T=(t,y,wt,size,col,font,w)=>{ x.font=`${wt} ${size}px ${font}`; x.fillStyle=col; x.fillText(fit(t,w||W-2*P),P,y); };
  x.fillStyle=C.bg; x.fillRect(0,0,W,H);
  [[880,128,16,0],[968,214,10,1],[812,236,8,2],[1004,104,7,3],[918,318,12,4],[1012,300,8,5],[760,150,6,6]].forEach(([a,b,r,i])=>{ x.fillStyle=PALETTE[i%PALETTE.length]; x.beginPath(); x.arc(a,b,r,0,Math.PI*2); x.fill(); });
  T("Brader 财务目标",150,600,34,C.mut,FB); T(`我的 ${D.Y}`,270,800,104,C.ink,FN); T(yrSpan(D),340,400,40,C.ink2,FB);
  if(D.n&&!noAmt){ T(D.net>=.5?"存下来的钱":"存进去的钱",450,400,38,C.ink2,FB); T(rmRaw(D.net>=.5?D.net:D.ins),590,800,128,C.sun,FN); }
  else if(D.n){ T("这一年",450,400,38,C.ink2,FB); T(`存钱 ${D.n} 次`,590,800,120,C.sun,FN); }
  else { T("这一年",450,400,38,C.ink2,FB); T("开始记下我的目标",570,800,84,C.sun,FN); }
  x.fillStyle=C.line; x.fillRect(P,650,W-2*P,2);
  const R=yrRows(D,noAmt?null:rmRaw,!noAmt).filter(r=>r.ic!=="receipt").slice(0,4); /* 图片是拿来分享的：取出那行只留在 App 里 */ let y=736;
  R.forEach(r=>{ x.fillStyle=r.c==="good"?C.good:C.sun; x.beginPath(); x.arc(P+10,y-16,9,0,Math.PI*2); x.fill();
    x.font=`600 46px ${FB}`; x.fillStyle=C.ink; x.fillText(fit(r.t,W-2*P-40),P+40,y);
    if(r.d){ x.font=`400 32px ${FB}`; x.fillStyle=C.ink2; x.fillText(fit(r.d,W-2*P-40),P+40,y+50); } y+=r.d?124:92; });
  x.fillStyle=C.line; x.fillRect(P,H-130,W-2*P,2); T("每个月发薪水，先存钱给未来的自己",H-70,400,32,C.mut,FB);
  return c; }
function yrSaveImg(D,noAmt){ let c=null, blob=null; const fn=`我的${D.Y}-Brader.png`;
  try{ c=yrCanvas(D,noAmt); const u=c.toDataURL("image/png"), s=atob(u.split(",")[1]), b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); blob=new Blob([b],{type:"image/png"}); }catch(e){}
  if(!blob){ toast("图片做不出来，请再试一次","err"); return; }
  const dl=()=>{ const a=document.createElement("a"), url=URL.createObjectURL(blob); a.href=url; a.download=fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); toast(noAmt?"图片已下载（没有金额）":"图片已下载"); };
  if(canSend()){ let f=null; try{ f=new File([blob],fn,{type:"image/png"}); if(!(navigator.canShare&&navigator.canShare({files:[f]}))) f=null; }catch(e){ f=null; }
    if(f){ let p; try{ p=navigator.share({files:[f]}); }catch(e){ p=Promise.reject(e); } return Promise.resolve(p).then(()=>toast("图片好了"),e=>{ if(!(e&&e.name==="AbortError")) dl(); }); } }
  dl(); }
// 首页小卡（12 月、1 月）：放在最下面，不跟对账卡、下一步抢
function yrCardHTML(){ const m=new Date().getMonth(), Y=yrOf(); if((m!==11&&m!==0)||String(OB.yrOff||"")===String(Y)||!hasData()) return ""; { const D=yrData(Y); if(D.months<2&&!(D.less>0)) return ""; } // 只还债的人：债有还少也放
  return `<section class="yrbar" id="yrCard" aria-label="${Y} 年度回顾"><button class="yr-go" type="button" id="yrGo"><span class="yr-ic" aria-hidden="true">${svgI("spark")}</span><span class="yr-t"><b>看看你的 ${Y}</b><small>${m===0?"去年":"今年"}存了多少、完成了什么</small></span>${svgI("next")}</button><button class="kx" type="button" id="yrX" aria-label="不看了">×</button></section>`; }
function yrToolLi(li){ if(!hasData()) return ""; const m=new Date().getMonth(); return li("tYear","spark",`${yrOf()} 年度回顾`,m===0?"去年存了多少、完成了什么":m===11?"今年存了多少、完成了什么":"今年到现在存了多少"); }
// 这几个按钮用同一个地方接（不用改别的画面的绑定）
document.addEventListener("click",e=>{ const b=e.target&&e.target.closest&&e.target.closest("#yrGo,#yrX,#tYear,#kSend"); if(!b) return;
  if(b.id==="kSend"){ sendBackup(); return; }
  if(b.id==="yrX"){ obSet("yrOff",String(yrOf())); const c=$("#yrCard"); if(c) c.remove(); toast("收起来了。想看的话，在「工具」里","info"); return; }
  openYear(); });
setTimeout(()=>{ if(window.__B) Object.assign(window.__B,{sendBackup,canSend,yrData,yrOf,openYear,yrCanvas,yrRows,fromCode,toCode}); },0);

/* ================= Confetti (Magic UI): milestone bursts, fireworks when a goal is completed ================= */
const CF={P:[],raf:0};
function burstAt(x,y,n,power){
  const c=$("#confetti"); if(c.hidden){ c.hidden=false; c.width=innerWidth; c.height=innerHeight; }
  const cols=["#FF6B5B","#2EC4A6","#FFC43D","#5B7CFA","#FF8FB1","#14233C","#FFFFFF"]; // 彩带：C 风的颜色
  for(let i=0;i<n;i++){ const a=Math.random()*Math.PI*2, sp=(Math.random()*.7+.3)*power;
    CF.P.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-power*.35,s:Math.random()*5+3,c:cols[Math.floor(Math.random()*cols.length)],r:Math.random()*6,k:Math.random()<.35,life:0}); }
  if(!CF.raf) CF.raf=requestAnimationFrame(cfTick);
}
function cfTick(){
  const c=$("#confetti"), ctx=c.getContext("2d"); ctx.clearRect(0,0,c.width,c.height);
  CF.P=CF.P.filter(p=>p.life<130);
  CF.P.forEach(p=>{ p.life++; p.vy+=.26; p.vx*=.985; p.x+=p.vx; p.y+=p.vy; p.r+=.12; ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.r); ctx.globalAlpha=Math.max(0,1-p.life/130); ctx.fillStyle=p.c;
    if(p.k){ ctx.beginPath(); for(let j=0;j<5;j++){ const a=j*Math.PI*.8; ctx.lineTo(Math.cos(a)*p.s*.75,Math.sin(a)*p.s*.75); } ctx.closePath(); ctx.fill(); } else ctx.fillRect(-p.s/2,-p.s/4,p.s,p.s/2); ctx.restore(); });
  if(CF.P.length) CF.raf=requestAnimationFrame(cfTick); else { CF.raf=0; ctx.clearRect(0,0,c.width,c.height); c.hidden=true; }
}
function milestoneBurst(x,y){ if(fxOn()) burstAt(x,y,70,9); }
function celebrate(){
  if(REDUCE.matches) return;
  if(!fxOn()){ burstAt(innerWidth/2,innerHeight*.38,110,11); return; }
  [[.5,.35,0],[.22,.45,260],[.78,.45,420],[.5,.28,650]].forEach(([fx,fy,d])=>setTimeout(()=>burstAt(innerWidth*fx,innerHeight*fy,90,12),d));
}

/* ================= Cool Mode (Magic UI): primary buttons throw little particles ================= */
function coolBurst(x,y){
  if(!fxOn()) return;
  let box=document.getElementById("coolfx"); if(!box){ box=document.createElement("div"); box.id="coolfx"; box.setAttribute("aria-hidden","true"); document.body.appendChild(box); }
  const cols=["#FF6B5B","#2EC4A6","#FFC43D","#5B7CFA","#FF8FB1"];
  const P=Array.from({length:12},()=>{ const s=[6,8,10,12,14][Math.floor(Math.random()*5)], el=document.createElement("i"), col=cols[Math.floor(Math.random()*cols.length)];
    el.style.cssText=`width:${s}px;height:${s}px;background:${col};box-shadow:0 2px 0 rgba(0,0,0,.15)`; box.appendChild(el); return {el,x,y,s,vx:(Math.random()-.5)*7,vy:-(Math.random()*6+3),life:0}; });
  (function tick(){ let alive=0; P.forEach(p=>{ if(p.life>55) return; p.life++; alive++; p.vy+=.28; p.x+=p.vx; p.y+=p.vy;
      p.el.style.transform=`translate(${(p.x-p.s/2).toFixed(1)}px,${(p.y-p.s/2).toFixed(1)}px)`; p.el.style.opacity=String(1-p.life/55); if(p.life>55) p.el.remove(); });
    if(alive) requestAnimationFrame(tick); })();
}
document.addEventListener("pointerdown",e=>{ const b=e.target.closest&&e.target.closest(".btn.pri"); if(b) coolBurst(e.clientX,e.clientY); });

// 第 25 轮 S：同一个目标在各处同一个颜色 = 目标图标的颜色（style.css 的 --t-*，跟 .gi[data-t] 一样）。同一种颜色第二个起淡一点，分得出来
const TCOL_G={debt:"emergency",education:"gadget"}, TCOL_K=["emergency","gadget","travel","car","house","wedding","retire","renovation","other"];
function tcolOf(id,seen){ const t=id===DROW?"debt":((GOALS.find(g=>g.id===id)||{}).type||"other"), k0=TCOL_G[t]||t, k=TCOL_K.includes(k0)?k0:"other", n=seen?(seen[k]=(seen[k]||0)+1):1;
  return n<=1?`var(--t-${k})`:`color-mix(in srgb,var(--t-${k}) ${Math.max(40,100-30*(n-1))}%,var(--card))`; }
/* 现金流卡：照先后顺序，每个目标这个月分到多少、准时还是晚几个月；下面预告存完之后钱转去哪里 */
function forderHTML(F){ const vis=visOrder(); if(!vis.length) return "";
  const TC={}, rows=vis.map((id,i)=>{ const c=tcolOf(id,TC), x=F.items.find(y=>y.id===id), dot=`<i style="background:${c}"></i>`;
    if(id===DROW){ if(!x) return ""; const short=x.want0-x.a0>=.5;
      return `<li data-fid="${DROW}"><span class="rk">${i+1}</span><span class="fn">${dot}${icon("💳","debt")} 多还高利息债</span><span class="fa">${rm(x.p0)}${short?`<small> / 要 ${rm(x.want0)}</small>`:""}</span><span class="ft">${x.wait0?'<span class="pill paused">先存满救命的钱，再开始多还</span>':short?'<span class="pill warn">分不够</span>':""}${isFinite(x.fin)?`<span>预计 ${ymLabel(finYM(x.fin))} 还清</span>`:'<span class="pill bad">照现在还不清</span>'}${x.spare0>=1?`<span>（含分完剩下的 ${rm(x.spare0)}）</span>`:""}${x.virt&&x.wait0&&x.vp0>=1?`<span>这 ${rm(x.vp0)} 每月先存进救命的钱（还没建立目标）</span>`:""}</span></li>`; }
    const g=GOALS.find(y=>y.id===id);
    if(!x) return `<li data-fid="${id}"><span class="rk">${i+1}</span><span class="fn">${dot}${esc(g.name)}</span><span class="fa">—</span><span class="ft"><span class="pill bad">已到期，要设新日期</span></span></li>`;
    if(x.fin===0) return `<li data-fid="${id}"><span class="rk">${i+1}</span><span class="fn">${dot}${esc(g.name)}</span><span class="fa">—</span><span class="ft"><span class="pill good">金额够了</span></span></li>`;
    const short=x.want0-x.a0>=.5, w=flowWhen(x), gift=x.p0-x.a0>=.5;
    return `<li data-fid="${id}"><span class="rk">${i+1}</span><span class="fn">${dot}${esc(g.name)}</span><span class="fa">${rm(x.p0)}${short?`<small> / 要 ${rm(x.want0)}</small>`:""}</span><span class="ft">${F.hasI?lateTag(x,true):lateTag(x)}${w?`<span>${lateOf(x)>=1||lateOf(x)<=-1?"预计 ":""}${ymLabel(w)}</span>`:""}${gift?`<span>（含还债的 ${rm(x.p0-x.a0)}，先存满它）</span>`:""}</span></li>`; }).join("");
  const left=F.hasI&&!F.DI&&F.left0>=1?`<li class="fleft"><span class="rk">+</span><span class="fn">剩下的放长期投资</span><span class="fa">${rm(F.left0)}</span><span class="ft"></span></li>`:"";
  const ev=F.ev.filter(e=>e.fill.length||e.to).slice(0,3).map(e=>{ const x=F.items.find(y=>y.id===e.id), parts=e.fill.map(f=>`${rm(f.amt)} 补给${itemName(f.id)}`);
    if(e.to) parts.push(`${rm(e.rest)} 转去${itemName(e.to)}`);
    const one=parts.length===1&&Math.abs((e.fill[0]?e.fill[0].amt:e.rest)-e.freed)<1, body=one?parts[0].replace(/^RM[\d,]+ /,"全部"):parts.join("，");
    return e.id===DROW?`<li>高利息债 ${ymLabel(finYM(e.t))} 还清：每月多还的 ${rm(e.freed)} ${one?body:"回到目标："+body}</li>`
      :`<li>${itemName(e.id)}${ymLabel(flowWhen(x)||finYM(e.t))}存完：到时候它每月的 ${rm(e.freed)}${one?" "+body:" 空出来，"+body}</li>`; }).join(""); // 到时候的金额（跟这个月的本月计划不一样是正常的）
  return `<ol class="forder" id="fOrder" aria-label="照先后顺序，每个月的钱怎么分">${rows}${left}</ol>${ev?`<ul class="fev" id="fEv" aria-label="存完之后">${ev}</ul>`:""}<p style="margin:8px 0 0"><button class="linkbtn" type="button" id="ovOrd">${vis.length>1?"排先后顺序 ›":"看我的目标 ›"}</button></p>`; }
/* ================= Animated Beam: money flowing from the surplus into each goal ================= */
// 这个月每一份钱去哪里：照先后顺序，分到 0 的不画；没有高利息债才有「长期投资」
function flowParts(F){ const out=[]; const TC={}; visOrder().forEach((id,i)=>{ const c=tcolOf(id,TC), x=F.items.find(y=>y.id===id); if(!x||!(x.p0>=.5)) return; out.push({id,n:id===DROW?"多还高利息债":x.g.name,a:x.p0,c}); });
  if(F.DI&&F.DI.virt&&F.DI.wait0&&F.DI.vp0>=.5) out.push({id:"vef",n:"救命的钱（还没建立）",a:F.DI.vp0,c:"var(--t-emergency)"});
  if(!F.DI&&F.left0>=.5&&isFinite(F.left0)) out.push({id:"inv",n:"长期投资",a:F.left0,c:"#7FE3CF"}); return out; }
function flowBeamHTML(F){ const surplus=F.sur;
  let items=flowParts(F);
  if(items.length>6){ const rest=items.slice(5); items=items.slice(0,5).concat([{n:`其他 ${rest.length} 个`,a:rest.reduce((s,x)=>s+x.a,0),c:"#8998B5"}]); }
  const max=Math.max(1,...items.map(x=>x.a));
  return `<div class="flowbeam" aria-hidden="true"><div class="fb-src"><span>每月盈余</span><b>${rm(surplus)}</b></div><svg></svg>
    <div class="fb-dst">${items.map(x=>`<span data-w="${(1.5+3.5*x.a/max).toFixed(1)}"><i style="background:${x.c};color:${x.c}"></i><span class="nm">${esc(x.n)}</span><b>${rm(x.a)}</b></span>`).join("")}</div></div>`;
}
function drawBeams(){
  document.querySelectorAll(".flowbeam").forEach(fb=>{
    const svg=fb.querySelector("svg"), W=svg.clientWidth, H=svg.clientHeight; if(!W||!H) return;
    const sr=svg.getBoundingClientRect(), y0=H/2, dst=[...fb.querySelectorAll(".fb-dst>span")];
    svg.setAttribute("viewBox",`0 0 ${W} ${H}`);
    svg.innerHTML=
      dst.map((s,i)=>{ const r=s.getBoundingClientRect(), y=(r.top+r.height/2-sr.top).toFixed(1), d=`M0 ${y0} C ${(W*.5).toFixed(1)} ${y0}, ${(W*.5).toFixed(1)} ${y}, ${W} ${y}`;
        return `<path class="bline" d="${d}" stroke-width="${s.dataset.w}"/>`; }).join(""); });
}
let BMT=0; addEventListener("resize",()=>{ clearTimeout(BMT); BMT=setTimeout(drawBeams,120); });
/* ================= Morphing Text: Brader 的话 changes every 6 seconds ================= */
let QT=0;
function startQuotes(){ clearInterval(QT); const q=$("#main .quote blockquote"); if(!q||!fxOn()||!AMBIENT) return; let i=Math.max(0,QUOTES.indexOf(q.textContent));
  QT=setInterval(()=>{ if(!q.isConnected||!fxOn()){ clearInterval(QT); return; } if(q.matches(":hover")) return;
    q.classList.remove("in"); q.classList.add("out"); setTimeout(()=>{ i=(i+1)%QUOTES.length; q.textContent=QUOTES[i]; q.classList.remove("out"); q.classList.add("in"); },350); },6000); }
/* ================= Hyper Text: English tags decode on entry ================= */
function hyperText(root){
  const CH="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%";
  root.querySelectorAll(".kpi .l em").forEach(el=>{ const txt=el.textContent, t0=performance.now(), dur=700;
    const f=now=>{ const k=Math.min(1,(now-t0)/dur), upto=k*txt.length; el.textContent=[...txt].map((c,i)=>i>=upto&&/[A-Z]/.test(c)?CH[Math.floor(Math.random()*CH.length)]:c).join(""); if(k<1&&el.isConnected) requestAnimationFrame(f); else el.textContent=txt; };
    requestAnimationFrame(f); });
}
/* ================= Ripple Button + 3D tilt ================= */
document.addEventListener("pointerdown",e=>{ if(!fxOn()) return; const b=e.target.closest&&e.target.closest(".btn"); if(!b) return; const r=b.getBoundingClientRect(), d=Math.max(r.width,r.height)*2.4;
  const s=document.createElement("span"); s.className="rip"; s.style.cssText=`left:${e.clientX-r.left}px;top:${e.clientY-r.top}px;--d:${d}px`; b.appendChild(s); setTimeout(()=>s.remove(),650); });
document.addEventListener("pointermove",e=>{ if(!fxOn()||e.pointerType==="touch") return; const el=e.target.closest?e.target.closest(".tilt"):null; if(!el) return; const r=el.getBoundingClientRect();
  el.style.setProperty("--ry",(((e.clientX-r.left)/r.width-.5)*10).toFixed(2)+"deg"); el.style.setProperty("--rx",((.5-(e.clientY-r.top)/r.height)*10).toFixed(2)+"deg"); },{passive:true});

/* ================= Magic Card spotlight, scroll progress ================= */
document.addEventListener("pointermove",e=>{ if(!fxOn()) return; const el=e.target.closest?e.target.closest(".card,.kpi"):null; if(!el) return; const r=el.getBoundingClientRect();
  el.style.setProperty("--mx",(e.clientX-r.left)+"px"); el.style.setProperty("--my",(e.clientY-r.top)+"px"); },{passive:true});
let SCR=0; addEventListener("scroll",e=>{ const c=pzSC(); if(c&&e.target!==c) return; if(SCR||!fxOn()) return; SCR=requestAnimationFrame(()=>{ SCR=0; const d=pzSC()||document.documentElement, p=d.scrollTop/Math.max(1,d.scrollHeight-d.clientHeight); $("#scrollbar").style.transform=`scaleX(${Math.min(1,Math.max(0,p)).toFixed(3)})`; }); },{passive:true,capture:true});

/* ================= backdrop: Particles (Magic UI) + Light Rays ================= */
const PT={raf:0,stars:[],W:0,H:0,mx:0,my:0,tx:0,ty:0,bound:false};
function particles(){
  const c=$("#stars"); if(!c||!c.getContext) return; const ctx=c.getContext("2d");
  if(!AMBIENT){ cancelAnimationFrame(PT.raf); PT.raf=0; ctx.clearRect(0,0,c.width,c.height); return; }
  // C 风：珊瑚红、青绿、黄色的小圆点，加上几个慢慢往上飘的小金币
  const PC=LIGHT?{w:"29,36,51",c:"239,91,75",p:"46,196,166",y:"255,186,40",k:.55}:{w:"244,241,234",c:"255,107,91",p:"46,196,166",y:"255,196,61",k:.8};
  cancelAnimationFrame(PT.raf); PT.raf=0;
  const size=()=>{ const dpr=Math.min(2,window.devicePixelRatio||1); PT.W=innerWidth; PT.H=innerHeight; c.width=Math.round(PT.W*dpr); c.height=Math.round(PT.H*dpr); ctx.setTransform(dpr,0,0,dpr,0,0); };
  const still=()=>{ size(); ctx.clearRect(0,0,PT.W,PT.H); let seed=11; const r=()=>(seed=(seed*16807)%2147483647)/2147483647; const n=Math.round(Math.min(70,PT.W*PT.H/16000));
    for(let i=0;i<n;i++){ const x=r()*PT.W, y=r()*PT.H, z=r(), a=.12+r()*.3, k=r(); ctx.beginPath(); ctx.arc(x,y,.8+z*1.6,0,6.283); ctx.fillStyle=`rgba(${k<.3?PC.p:k<.6?PC.c:k<.8?PC.y:PC.w},${(a*PC.k*(k<.8?1:.4)).toFixed(2)})`; ctx.fill(); } };
  const mk=()=>{ const z=Math.random(), k=Math.random(), coin=k<.12; return {x:Math.random()*PT.W,y:Math.random()*PT.H,z,r:coin?3.2+z*2.6:.9+z*2.1,a:(.35+Math.random()*.5)*PC.k,tw:Math.random()*6.28,sp:.008+Math.random()*.02,vy:-(.04+z*.1),coin,
    col:coin?PC.y:k<.4?PC.p:k<.7?PC.c:k<.85?PC.y:PC.w}; };
  const frame=()=>{ ctx.clearRect(0,0,PT.W,PT.H); PT.mx+=(PT.tx-PT.mx)*.05; PT.my+=(PT.ty-PT.my)*.05;
    for(const s of PT.stars){ s.tw+=s.sp; s.y+=s.vy; if(s.y<-8){ s.y=PT.H+8; s.x=Math.random()*PT.W; }
      const px=s.x+PT.mx*s.z*26+Math.sin(s.tw*.7)*3, py=s.y+PT.my*s.z*26, al=s.a*(.6+.4*Math.sin(s.tw));
      if(s.coin){ ctx.beginPath(); ctx.arc(px,py,s.r,0,6.283); ctx.fillStyle=`rgba(${s.col},${al.toFixed(3)})`; ctx.fill(); // 小金币：圆片 + 里面一圈
        ctx.beginPath(); ctx.arc(px,py,s.r*.62,0,6.283); ctx.strokeStyle=`rgba(255,255,255,${(al*.7).toFixed(3)})`; ctx.lineWidth=1; ctx.stroke(); continue; }
      ctx.beginPath(); ctx.arc(px,py,s.r,0,6.283); ctx.fillStyle=`rgba(${s.col},${(s.col===PC.w?al*.35:al).toFixed(3)})`; ctx.fill(); } };
  const loop=()=>{ frame(); PT.raf=requestAnimationFrame(loop); };
  if(!PT.bound){ PT.bound=true; let t;
    addEventListener("resize",()=>{ clearTimeout(t); t=setTimeout(particles,150); });
    addEventListener("pointermove",e=>{ PT.tx=(e.clientX/Math.max(1,PT.W)-.5)*-2; PT.ty=(e.clientY/Math.max(1,PT.H)-.5)*-2; },{passive:true});
    document.addEventListener("visibilitychange",()=>{ cancelAnimationFrame(PT.raf); PT.raf=0; if(!document.hidden&&fxOn()) loop(); }); }
  if(!fxOn()){ still(); return; }
  size(); PT.stars=Array.from({length:Math.round(Math.min(90,PT.W*PT.H/14000))},mk); loop();
}
function lightRays(){ const box=$("#rays"); if(!box||!AMBIENT) return;
  box.innerHTML=Array.from({length:7},(_,i)=>`<i style="--l:${rnd(8,92).toFixed(0)}%;--w:${rnd(150,300).toFixed(0)}px;--rot:${rnd(-26,26).toFixed(1)}deg;--sw:${rnd(1,3).toFixed(1)}deg;--int:${rnd(.5,.95).toFixed(2)};--d:${rnd(9,15).toFixed(1)}s;--dl:${(-rnd(0,12)).toFixed(1)}s;--c:${i%2?"rgba(255,196,61,.34)":"rgba(255,107,91,.26)"}"></i>`).join(""); }

/* ================= cloud sync =================
   Opened as the claude.ai link: the data lives in the viewer's own private db document (data/users/<id>/planner)
   and follows them across phone and computer. Opened as a local file (no window.claude): everything stays in this
   browser's localStorage exactly as before. Last writer wins; this browser's copy is kept as a cache. */
let CLOUD=null, CLOUD_STATE=window.claude&&typeof window.claude.use==="function"?"connecting":"local";
let PENDING=null, NEED_RENDER=false, pushTimer=0, pushing=false, dirtyEarly=false, everSynced=false;
const KNOWN=[]; // canonical copies of the states this page wrote or applied, so its own echoes are ignored
const remember=c=>{ if(!KNOWN.includes(c)){ KNOWN.push(c); if(KNOWN.length>8) KNOWN.shift(); } };
const canon=v=>Array.isArray(v)?"["+v.map(canon).join(",")+"]":v&&typeof v==="object"?"{"+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+":"+canon(v[k])).join(",")+"}":JSON.stringify(v===undefined?null:v);
const stateObj=()=>JSON.parse(JSON.stringify(saveObj()));
function storageNote(){ return CLOUD_STATE==="synced"?"资料存在你的 claude.ai 账号里，手机和电脑会自动同步。":CLOUD_STATE==="connecting"?"正在连接云端，先显示这个浏览器里的资料。":CLOUD_STATE==="offline"?"云端暂时连不上，这次的改动可能只存在这个浏览器。":"资料只存在这台设备的浏览器里，记得在「备份与恢复」下载备份。"; }
function busy(){ if($("#shade")) return true; const a=document.activeElement; return !!(a&&a!==document.body&&a.closest&&a.closest("#main")&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); }
function softRender(){ if(busy()){ NEED_RENDER=true; return; } NEED_RENDER=false; render(); }
function flushPending(){ if(busy()) return;
  if(LS_WAIT&&!CLOUD){ LS_WAIT=false; let raw=null; try{ raw=localStorage.getItem(KEY); }catch(e){} if(raw!==LS_LAST){ lsApply(raw); return; } }
  if(PENDING){ const p=PENDING; PENDING=null; applyRemote(p); } else if(NEED_RENDER){ softRender(); } }
document.addEventListener("focusout",()=>setTimeout(flushPending,0));
function cloudPush(){ if(!CLOUD){ if(!everSynced&&CLOUD_STATE!=="local") dirtyEarly=true; return; } clearTimeout(pushTimer); pushTimer=setTimeout(flushPush,600); }
async function flushPush(){
  if(!CLOUD) return;
  if(pushing){ clearTimeout(pushTimer); pushTimer=setTimeout(flushPush,400); return; }
  const body=stateObj(), c=canon(body);
  if(KNOWN[KNOWN.length-1]===c) return;
  pushing=true; remember(c);
  for(let attempt=0;attempt<2;attempt++){
    try{ await CLOUD.ref.set(body); break; }
    catch(e){ const code=e&&e.code;
      if(code==="unavailable"&&attempt===0){ await new Promise(r=>setTimeout(r,700+Math.random()*700)); continue; }
      toast(code==="quota_exceeded"||code==="invalid_argument"?"资料太大，云端存不下了，先下载备份":"云端暂时存不了，改动先留在这个浏览器","err");
      CLOUD_STATE="offline"; softRender(); break; }
  }
  pushing=false;
}
function applyRemote(body){
  const c=canon(body); if(KNOWN.includes(c)) return;
  if(busy()){ PENDING=body; return; }
  PENDING=null; remember(c); const cl=loadData(Object.assign({goals:[]},body)); if(cl.why) return; dropUndo(); // 云端来的资料也要先检查
  S=Object.assign({income:0,expense:0,debt:0,age:30,job:"auto"},cl.d.S); GOALS=cl.d.goals.map(norm);
  try{ localStorage.setItem(KEY,JSON.stringify(saveObj())); }catch(e){}
  NEED_RENDER=false; render();
}
async function initCloud(){
  if(CLOUD_STATE!=="connecting") return;
  let db=null,user=null,uidv=null,ref=null;
  try{ [db,user]=await Promise.all([window.claude.use("db"),window.claude.use("user")]); if(user) uidv=await user.id(); }catch(e){}
  try{ if(db&&uidv) ref=db.doc("data/users/"+uidv+"/planner"); }catch(e){ ref=null; }
  if(!ref){ CLOUD_STATE="local"; softRender(); return; }
  const timer=setTimeout(()=>{ if(!everSynced){ CLOUD_STATE="offline"; softRender(); } },10000);
  ref.onSnapshot(snap=>{
    if(snap.metadata.hasPendingWrites) return; // this page's own write, not yet confirmed
    const definitive=!snap.metadata.fromCache;
    if(snap.exists){
      if(!everSynced&&dirtyEarly&&definitive) toast("已载入云端的资料，刚才的改动请再做一次","info");
      applyRemote(JSON.parse(JSON.stringify(snap.data()||{}))); // delivered bodies are frozen: work on a copy
    }
    if(definitive&&!everSynced){
      everSynced=true; clearTimeout(timer); CLOUD={ref}; CLOUD_STATE="synced";
      if(!snap.exists&&(GOALS.length||S.income||S.expense||dirtyEarly)) flushPush(); // first visit: carry this browser's data up
      dirtyEarly=false; softRender();
    } else if(definitive&&CLOUD_STATE!=="synced"){ CLOUD_STATE="synced"; softRender(); }
  }, ()=>{ clearTimeout(timer); CLOUD=null; CLOUD_STATE="offline"; softRender(); });
}

/* ================= 手机版：底部标签、一屏首页、存钱面板、分页 ================= */
function renderTabs(){ const el=$("#tabbar"); if(!el) return;
  document.documentElement.classList.toggle("pz-new",isPh()&&!GOALS.length&&!liveDebts().length&&VIEW.page==="overview");
  if(!isPh()){ el.innerHTML=""; return; }
  const cur=VIEW.page==="goal"||VIEW.page==="paused"?"goals":navActive();
  if(!el.firstChild){ const item=(p,ic,l)=>`<button class="pz-tab" type="button" data-tab="${p}">${svgI(ic)}<span>${l}</span></button>`; // 只建一次，按钮才弹得回来、亮点才滑得过去
    el.innerHTML=item("overview","home","首页")+item("goals","target","目标")+`<button class="pz-plus" type="button" id="tabPlus" aria-label="存钱"><span class="pz-pc">${svgI("piggy")}</span><span>存钱</span></button>`+item("debt","debt","还债")+item("tools","tool","工具")+'<i class="pz-ind" aria-hidden="true"></i>';
    el.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>go(b.dataset.tab));
    $("#tabPlus").onclick=()=>{ PZMORPH=true; const fg=fabGoal(); if(fg) openQuick(fg,{pick:true}); else openSave(); PZMORPH=false; }; }
  { const fg=fabGoal(); $("#tabPlus").setAttribute("aria-label",fg?`存钱到「${fg.name}」`:"存钱"); }
  el.querySelectorAll("[data-tab]").forEach(b=>{ if(b.dataset.tab===cur) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
  const me=el.querySelector('[data-tab="tools"]'), dot=me.querySelector(".pz-dot"), want=needBackup(); // 红点只在要备份的时候亮
  if(want&&!dot) me.insertAdjacentHTML("beforeend",'<i class="pz-dot" aria-hidden="true"></i>'); else if(!want&&dot) dot.remove();
  pzInd();
}
// 底部的亮点跟着现在的分页滑过去
function pzInd(){ const el=$("#tabbar"), i=el&&el.querySelector(".pz-ind"), b=el&&el.querySelector('[aria-current="page"]'); if(!i) return;
  if(!b||!b.offsetWidth){ i.style.opacity="0"; return; }
  const first=i.style.opacity!=="1"; if(first) i.style.transition="none";
  i.style.opacity="1"; i.style.transform=`translateX(${(b.offsetLeft+b.offsetWidth/2-14).toFixed(1)}px)`;
  if(first){ void i.offsetWidth; i.style.transition=""; } }
addEventListener("resize",pzInd);
function pzTop(){ const g=VIEW.page==="goal"?GOALS.find(x=>x.id===VIEW.id):null, canBack=["goal","done","ask"].includes(VIEW.page);
  // 问 Brader 不再固定在右上角：收进「工具」，还债页、我的目标在对的时候给入口
  $("#topbar").innerHTML=`${canBack?`<button class="btn ghost icon" type="button" id="topBack" aria-label="返回">${svgI("back")}</button>`:'<div class="mark" aria-hidden="true">B</div>'}
    ${g?`<h1 class="t">${esc(g.name)}</h1>`:`<div class="t">${VIEW.page==="overview"?"首页":VIEW.page==="goals"||VIEW.page==="paused"?"目标":PAGE_NAME[VIEW.page]||"Brader"}</div>`}
    ${g?"":`<button class="btn ghost icon" type="button" id="topEye" aria-label="遮住金额" aria-pressed="${HIDE}">${svgI(HIDE?"eyeoff":"eye")}</button>`}`;
  const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#topBack",()=>{ if(navIdx()>0&&!(history.state||{}).ov){ if(VIEW.page==="goal"){ const x=GOALS.find(y=>y.id===VIEW.id); PZSEG=x&&x.status==="paused"?"paused":x&&x.status==="done"?"done":"active"; } history.back(); return; } if(VIEW.page==="goal"){ const x=GOALS.find(y=>y.id===VIEW.id); PZSEG=x&&x.status==="paused"?"paused":x&&x.status==="done"?"done":"active"; go("goals"); } else if(VIEW.page==="done") go("tools"); else go(PZPREV&&PZPREV!=="ask"?PZPREV:"overview"); });
  on("#topAsk",()=>go("ask")); on("#topEye",()=>setHide(!HIDE));
}
// 这个月这个目标还要存多少（和「这个月要做的事」同一个算法）
// 对账时选了「补回来」：那个月照原本的计划再加上差的钱（最多到还差的金额）
function monthNeed(g,s){ if(g.saved>=g.target||s.left<=0) return {need:0,got:0,rest:0}; const z=ndGet(g); if(z!=null){ const got=Math.max(0,monthIn(g)); return {need:z,got,rest:Math.max(0,z-got)}; } return monthNeed0(g,s); }
// 现算（不看这个月记下来的数字）：notePlan 要记新的时候用
function monthNeed0(g,s){ if(g.saved>=g.target||s.left<=0) return {need:0,got:0,rest:0}; const got=Math.max(0,monthIn(g)), base=s.budget||needG(g,Math.max(0,g.saved-got),s.r,s.left), c=carryOf(g);
  const need=Math.round(c?Math.min(s.budget?s.budget+c.a:Math.max(base,(+c.b||0)+c.a),Math.max(base,g.target-(g.saved-got))):base); return {need,got,rest:Math.max(0,need-got)}; }
/* ================= 每月对账：发薪日回来一次 =================
   S.mplan = {ym, by:{目标id: 本月计划}, prev:{ym, by}}：每个月的「本月计划」记下来（存资料、打开网页的时候更新）。
   新的月份一到，上个月的变成 prev，首页最上面出现一张对账卡：每个目标一行「照计划存了 ✓ / 改金额」；
   没存够给 3 个选择：补回来（加到下个月）/ 期限往后延 / 这个月跳过。对完顺手提醒备份。
   S.checks = {"2026-11": {d, r:{目标id: "ok"|"short"|"carry"|"later"|"skip"}, done, off}}；g.carry = {ym, a, b}（补回来）。
   全部是可选的栏位：旧资料照常打开，没有就当作还没开始记。 */
const ymPrev=ym=>ymPlus(ym,-1), monLabel=ym=>Number(String(ym).slice(5,7))+" 月";
const mEnd=ym=>{ const [y,m]=ym.split("-").map(Number); return ym+"-"+pad(new Date(y,m,0).getDate()); };
// 某个月存入减取出（跟「这个月」同一个算法，「更新总额」不算）
const gotIn=(g,ym)=>g.log.filter(l=>l.k!=="set"&&!l.mv&&String(l.d).slice(0,7)===ym).reduce((a,l)=>a+l.a,0);
// 补回来：这个月要多存的（只在那个月算）
const carryOf=g=>plainObj(g.carry)&&g.carry.ym===today().slice(0,7)&&g.carry.a>0?g.carry:null;
function planNow(){ const by={}; activeSorted().forEach(g=>{ const s=stat(g); if(g.saved>=g.target||isExp(g,s)) return; by[g.id]=mInfo(g).share; }); return by; }
// 有改到才回传 true（呼叫的人再存）
/* 第 25 轮 P：S.mplan.nd = {目标id: [这个月要多少, 记号]}：一个月第一次算好就固定，转账清单整个月不会自己变。
   记号只看这个目标自己的设定和「这个月以前」的余额：改了目标才重算；这个月存钱、取出不算改。 */
function ndSig(g){ const c=plainObj(g.carry)?[g.carry.ym,g.carry.a,g.carry.b]:0, t=CJ([g.target,g.deadline,g.budget||0,optOf(g),g.type,g.status,g.start,g.startAmt,c,paidSum(g),r2(g.saved-monthIn(g))]);
  let h=5381; for(let i=0;i<t.length;i++) h=(Math.imul(h,33)^t.charCodeAt(i))>>>0; return h.toString(36); }
function ndGet(g){ const P=S.mplan; if(!plainObj(P)||P.ym!==today().slice(0,7)||!plainObj(P.nd)) return null; const e=P.nd[g.id]; return Array.isArray(e)&&isFinite(e[0])&&e[1]===ndSig(g)?e[0]:null; }
// 这个月每个进行中的目标：记号一样就留着旧的，不一样（或还没有）就现算
function ndNow(old){ const o={}; GOALS.forEach(g=>{ if(g.status!=="active") return; const s=stat(g); if(isExp(g,s)) return; const k=ndSig(g), e=plainObj(old)?old[g.id]:null;
    o[g.id]=Array.isArray(e)&&isFinite(e[0])&&e[1]===k?[e[0],k]:[monthNeed0(g,s).need,k]; }); return o; }
// 读进来的资料：认得的留着，坏的拿掉（换了新 id 的跟着换）
function ndClean(b,ren){ if(!plainObj(b)) return null; const o={}; Object.keys(b).forEach(k=>{ const e=b[k], n=Array.isArray(e)&&e.length===2?numIn(e[0]):NaN;
    if(k!=="__proto__"&&IDRE.test(k)&&isFinite(n)&&n>=0&&n<=DATA_MAX&&typeof e[1]==="string"&&/^[0-9a-z]{1,8}$/.test(e[1])) o[(ren&&ren[k])||k]=[n,e[1]]; }); return Object.keys(o).length?o:null; }
function notePlan(){ if(!GOALS.length&&!S.mplan) return false; const ym=today().slice(0,7), P=plainObj(S.mplan)&&YMRE.test(S.mplan.ym)&&plainObj(S.mplan.by)?S.mplan:null;
  if(P&&P.ym>ym) return false; // 时钟往回调了：不动
  const cur=!!P&&P.ym===ym, nx={ym,by:Object.assign({},cur?P.by:{},planNow())}, prev=cur?P.prev:P?{ym:P.ym,by:P.by}:null; if(plainObj(prev)) nx.prev=prev;
  { const nd=ndNow(cur?P.nd:null); if(Object.keys(nd).length) nx.nd=nd; } // 第 25 轮：这个月每个目标要多少，记下来
  if(P&&canon(nx)===canon(P)) return false; S.mplan=nx; return true; }
let CKEDIT=null; // 正在「改金额」的那一行（只在画面上）
function checkDue(){ const P=S.mplan, cur=today().slice(0,7); if(!plainObj(P)||P.ym!==cur||!plainObj(P.prev)||P.prev.ym!==ymPrev(cur)||!plainObj(P.prev.by)) return null;
  const ym=P.prev.ym, C=plainObj(S.checks)&&plainObj(S.checks[ym])?S.checks[ym]:{}; if(C.done||C.off) return null;
  const r=plainObj(C.r)?C.r:{};
  const rows=Object.keys(P.prev.by).map(id=>{ const g=GOALS.find(x=>x.id===id), plan=Math.round(+P.prev.by[id]||0); if(!g||!(plan>=1)||g.status==="paused") return null;
    const got=Math.round(gotIn(g,ym)*100)/100, st=r[id]||(got>=plan-.5||g.status==="done"||g.saved>=g.target?"auto":"");
    return {g,plan,got,st}; }).filter(Boolean);
  const R=new Map(orderAll().map((id,i)=>[id,i])); rows.sort((a,b)=>(R.get(a.g.id)??99)-(R.get(b.g.id)??99)); // 照先后顺序
  return rows.length?{ym,rows}:null; }
const ckDone=st=>["ok","auto","carry","later","skip"].includes(st);
// 期限往后延几个月：差的钱照原本的每月金额，要多存几个月
const ckLater=x=>ymPlus(x.g.deadline,Math.max(1,Math.ceil((x.plan-x.got)/Math.max(1,x.plan))));
// 补回来的钱这个月真的分得到多少：照先后顺序，前面的目标先拿，排后面的未必多拿得到（只算，不改资料）
function ckRoom(g,a,b,ym){ const keep=g.carry; try{ g.carry={ym,a,b}; const m=mInfo(g); return {share:m.share,full:m.share>=m.want-.5}; } finally{ if(keep===undefined) delete g.carry; else g.carry=keep; } }
// 「存了吗」每一行的按钮：小字「改金额」「没存」+ 右边一个主按钮「存了 ✓」（k = ck 这个月 / bk 好几个月）
// 第 25 轮：x = 对账那一行；已经记了一部分（还不够计划）的话，按钮写清楚金额
const ckPart=x=>!!x&&x.got>=.5&&x.got<x.plan-.5;
const ckBtns=(k,x)=>ckPart(x)?`<span class="dbtns"><span class="ck-sub"><button class="btn ck-tx" type="button" data-${k}e="1">改金额</button><button class="btn ck-tx" type="button" data-${k}n="1">只存了 ${rm(x.got)}</button></span><button class="btn ck-ok" type="button" data-${k}o="1" aria-label="存了 ${rm(x.plan)}，会补记 ${rm(x.plan-x.got)}">存了 ${rm(x.plan)} ✓</button></span>`:`<span class="dbtns"><span class="ck-sub"><button class="btn ck-tx" type="button" data-${k}e="1">改金额</button><button class="btn ck-tx" type="button" data-${k}n="1">没存</button></span><button class="btn ck-ok" type="button" data-${k}o="1">存了 ✓</button></span>`;
function checkHTML(){ const K=backDue(); if(K) return backHTML(K); const D=checkDue(); if(!D) return balCardHTML(); const {ym,rows}=D, P=rows.reduce((a,x)=>a+x.plan,0), Gt=rows.reduce((a,x)=>a+Math.max(0,x.got),0), cur=today().slice(0,7), all=rows.every(x=>ckDone(x.st));
  const row=x=>{ const g=x.g, nm=`<b>${esc(g.name)}</b>`, sh=Math.max(0,x.plan-x.got), id=esc(g.id);
    if(CKEDIT&&CKEDIT.ym===ym&&CKEDIT.id===g.id) return `<div class="td-row ck-row" data-ck="${id}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main">${nm}<span class="d">计划 ${rm(x.plan)}。${monLabel(ym)}其实存了多少？</span>
      <div class="ck-edit ck-e1"><div class="inp"><span>RM</span><input id="ckAmt" type="number" inputmode="decimal" min="0" step="any" value="${Math.max(0,x.got)}" aria-label="${esc(g.name)} ${monLabel(ym)}存了多少"></div><button class="btn pri sm" type="button" id="ckSave">好</button><button class="btn ghost sm" type="button" id="ckCancel">取消</button></div><span class="d wn" id="ckErr" aria-live="polite"></span></div></div>`;
    if(ckDone(x.st)){ const t=x.st==="carry"?(m=>`${monLabel(cur)}多存 ${rm(sh)} 补回来${m.share<m.want-.5?`（前面的目标先分钱，${monLabel(cur)}它只分得到 ${rm(m.share)}）`:""}`)(mInfo(g)):x.st==="later"?`期限改到 ${ymLabel(g.deadline)}，每月照旧`:x.st==="skip"?`${x.got>=.5?"这个月跳过":"没存"}，差的钱分到之后几个月（${monLabel(cur)}计划 ${rm(mInfo(g).share)}）`:g.status==="done"||g.saved>=g.target?"存满了":`存了 ${rm(Math.max(0,x.got))}，照计划`;
      return `<div class="td-row td-ok ck-row" data-ck="${id}"><span class="td-ic" aria-hidden="true">${svgI("check")}</span><div class="td-main">${nm}<span class="d">${t}</span></div></div>`; }
    if(x.st==="short"){ const R=ckRoom(g,Math.round(sh),x.plan,cur);
    return `<div class="td-row td-warn ck-row" data-ck="${id}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main">${nm}<span class="d">计划 ${rm(x.plan)} · 存了 ${rm(Math.max(0,x.got))}，差 ${rm(sh)}。怎么办？</span>
      <div class="ck-ch"><button class="btn ghost sm" type="button" data-ckc="carry">补回来：${monLabel(cur)}多存 ${rm(sh)}${R.full?"":`（钱先分给排前面的目标，${monLabel(cur)}它只分得到 ${rm(R.share)}，补不完的会分到之后几个月）`}</button><button class="btn ghost sm" type="button" data-ckc="later">期限往后延到 ${ymLabel(ckLater(x))}</button><button class="btn ghost sm" type="button" data-ckc="skip">这个月跳过</button></div></div></div>`; }
    return `<div class="td-row ck-row ck1" data-ck="${id}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main">${nm}<span class="d"><span class="nw">计划 ${rm(x.plan)}</span><span class="ck-sep${ckPart(x)?" ck-gp":""}"> · </span><span class="nw${ckPart(x)?" ck-gp":""}">记了 ${rm(Math.max(0,x.got))}</span>${ckPart(x)?`<span class="ck-sep ck-gp"> · </span><span class="nw ck-gp">差 ${rm(sh)}</span>`:""}</span></div>${ckBtns("ck",x)}</div>`; };
  const foot=all?`<div class="ck-foot" id="ckFoot"><b>${monLabel(ym)}对完了 ✓</b>${needBackup()?`<span class="dbtns"><button class="btn ghost sm" type="button" id="ckBak">下载备份</button><button class="btn pri sm" type="button" id="ckFin">好了</button></span>`:`<span class="dbtns"><button class="btn pri sm" type="button" id="ckFin">好了</button></span>`}</div>`:"";
  return `<section class="card todo ck" id="ckCard" aria-labelledby="ckH"><div class="chead"><div><h2 id="ckH">${monLabel(ym)}存了吗？</h2><p class="sub">计划 ${rm(P)}，你记了 ${rm(Gt)}。${all?"每个目标都对好了。":"每个目标对一下，下个月才算得准。"}${payDay()?` 发薪日：${payTxt(payDay())}。`:""}</p></div>${all?"":`<button class="kx" type="button" id="ckOff" aria-label="这个月先不对">×</button>`}</div>${rows.map(row).join("")}${foot}</section>`; }
function ckSet(ym,id,st){ if(!plainObj(S.checks)) S.checks={}; const C=plainObj(S.checks[ym])?S.checks[ym]:(S.checks[ym]={}); C.d=today(); if(!plainObj(C.r)) C.r={}; if(id) C.r[id]=st;
  const ks=Object.keys(S.checks).sort(); while(ks.length>24) delete S.checks[ks.shift()]; return C; } // 只留最近两年
// 记在那个月的最后一天（不早过目标开始的日期）；那天以后有「更新总额」的话，那一笔已经算进去了，就不另外记
function ckDeposit(g,ym,amt,note){ if(Math.abs(amt)<.005) return 0; let d=mEnd(ym); if(d>today()) d=today(); if(d<g.start) d=g.start;
  const lastSet=g.log.filter(l=>!l.base&&l.k==="set").reduce((a,l)=>l.d>a?l.d:a,""); if(lastSet&&lastSet>=d) return 0;
  g.log.push({id:uid(),d,a:Math.round(amt*100)/100,k:"add",n:note}); recomputeSaved(g); return amt; }
function bindCheck(){ const card=$("#ckCard"); if(!card) return;
  card.addEventListener("click",e=>{ if(e.detail>1&&e.target.closest("button")){ e.preventDefault(); e.stopPropagation(); } },true); // 按一下画面就换了，连点的第二下不会按到下一个目标
  bindBal(card); const K=backDue(); if(K){ bindBack(card,K); return; } const D=checkDue(); if(!D) return; const {ym}=D, cur=today().slice(0,7);
  const rowOf=el=>{ const id=el.closest("[data-ck]").dataset.ck; return D.rows.find(x=>x.g.id===id); };
  const act=(fn,msg)=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; const m=fn(); save(); render(); offerUndo(m||msg,snap,view); };
  card.querySelectorAll("[data-cko]").forEach(b=>b.onclick=()=>{ const x=rowOf(b), g=x.g, need=Math.max(0,x.plan-x.got);
    act(()=>{ const r=ckDeposit(g,ym,need,"对账补记"); ckSet(ym,g.id,"ok"); return r?(ckPart(x)?`补记了 ${rm(need)} 到「${g.name}」（${monLabel(ym)}），一共 ${rm(x.plan)}`:`记了 ${rm(need)} 到「${g.name}」（${monLabel(ym)}）`):`「${g.name}」${monLabel(ym)}照计划存了`; }); });
  card.querySelectorAll("[data-ckn]").forEach(b=>b.onclick=()=>{ const x=rowOf(b), g=x.g;
    if(ckPart(x)){ act(()=>{ ckSet(ym,g.id,"short"); return `「${g.name}」${monLabel(ym)}存了 ${rm(x.got)}，差 ${rm(x.plan-x.got)}`; }); return; } // 只存了一部分：跟「改金额」一样，问差的钱怎么办
    act(()=>{ ckSet(ym,g.id,"skip"); return `「${g.name}」${monLabel(ym)}没存，之后每月会多一点`; }); });
  card.querySelectorAll("[data-cke]").forEach(b=>b.onclick=()=>{ const x=rowOf(b); CKEDIT={ym,id:x.g.id}; render(); const i=$("#ckAmt"); if(i){ i.focus(); i.select(); } });
  const ed=$("#ckAmt");
  if(ed){ const x=D.rows.find(y=>y.g.id===CKEDIT.id), ok=()=>{ const v=readNum("#ckAmt",{required:true,min:0,label:"金额"}); if(v.err){ $("#ckErr").textContent=v.err; ed.focus(); return; }
      CKEDIT=null; act(()=>{ const g=x.g, diff=v.v-Math.max(0,x.got); ckDeposit(g,ym,diff,diff>=0?"对账补记":"对账调整"); const full=v.v>=x.plan-.5; ckSet(ym,g.id,full?"ok":"short");
        return full?`「${g.name}」${monLabel(ym)}存了 ${rm(v.v)}，照计划`:`「${g.name}」${monLabel(ym)}存了 ${rm(v.v)}，差 ${rm(x.plan-v.v)}`; }); };
    $("#ckSave").onclick=ok; $("#ckCancel").onclick=()=>{ CKEDIT=null; render(); };
    ed.addEventListener("keydown",e=>{ if(e.key==="Enter"&&!e.isComposing){ e.preventDefault(); ok(); } else if(e.key==="Escape"){ e.preventDefault(); CKEDIT=null; render(); } }); }
  card.querySelectorAll("[data-ckc]").forEach(b=>b.onclick=()=>{ const x=rowOf(b), g=x.g, k=b.dataset.ckc, sh=Math.round(Math.max(0,x.plan-x.got));
    act(()=>{ ckSet(ym,g.id,k);
      if(k==="carry"){ g.carry={ym:cur,a:sh,b:x.plan}; return `${monLabel(cur)}「${g.name}」多存 ${rm(sh)}，补回来`; }
      if(k==="later"){ const to=ckLater(x); g.deadline=to; return `「${g.name}」期限改到 ${ymLabel(to)}，每月照旧`; }
      return `「${g.name}」${monLabel(ym)}跳过了，之后每月会多一点`; }); });
  const fin=()=>{ const C=ckSet(ym,null); C.done=1; balHoldSet(); }; // 第 25 轮 R：对完账今天先不问余额（下次打开小横条会问）
  if($("#ckFin")) $("#ckFin").onclick=()=>{ fin(); save(); render(); toast(`${monLabel(ym)}对完了，下个月见`); };
  if($("#ckBak")) $("#ckBak").onclick=()=>{ fin(); save(); downloadBackup(); };
  if($("#ckSend")) $("#ckSend").onclick=()=>sendBackup(fin);
  if($("#ckOff")) $("#ckOff").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; ckSet(ym,null).off=1; BALHOLD=today(); save(); render(); offerUndo(`${monLabel(ym)}先不对了`,snap,view); };
}

/* ---- 回来一次补记：有一个月以上没回来，先出一张卡「这 3 个月自动转了 RM622 × 3，对吗？」，每个目标按「对」或「改」 ---- */
let BKEDIT=null;
const rangeTxt=(a,b)=>a===b?monLabel(a):a.slice(0,4)===b.slice(0,4)?`${Number(a.slice(5,7))}–${monLabel(b)}`:`${ymLabel(a)}到${ymLabel(b)}`;
// 每个月要补记多少：已经记过的不重复，有「更新总额」的月份不用补，最多补到存满
function backList(g,ms,m){ const lastSet=g.log.filter(l=>!l.base&&l.k==="set").reduce((a,l)=>l.d>a?l.d:a,""); let left=r2(g.target-g.saved); const L=[];
  ms.forEach(ym=>{ const e=mEnd(ym); if(e<g.start||(lastSet&&lastSet>=e)) return; const a=r2(Math.min(left,Math.max(0,m-Math.max(0,gotIn(g,ym))))); if(a>=.5){ L.push({ym,a}); left=r2(left-a); } }); return L; }
function backDue(){ const P=S.mplan, cur=today().slice(0,7), last=ymPrev(cur);
  if(!plainObj(P)||P.ym!==cur||!plainObj(P.prev)||!plainObj(P.prev.by)||!(P.prev.ym<last)) return null;
  const C=plainObj(S.checks)&&plainObj(S.checks[last])?S.checks[last]:{}; if(C.done||C.off) return null;
  const r=plainObj(C.r)?C.r:{}, ms=[]; for(let y=P.prev.ym>ymPlus(last,-35)?P.prev.ym:ymPlus(last,-35);y<=last&&ms.length<36;y=ymPlus(y,1)) ms.push(y);
  const rows=Object.keys(P.prev.by).map(id=>{ const g=GOALS.find(x=>x.id===id), plan=Math.round(+P.prev.by[id]||0); if(!g||!(plan>=1)||g.status==="paused") return null;
    const auto=g.steps.auto&&g.autoAmt>0?Math.round(g.autoAmt):0, m=auto||plan, L=backList(g,ms,m);
    return {g,m,auto,L,amt:r2(L.reduce((a,x)=>a+x.a,0)),st:r[id]||(g.status==="done"||g.saved>=g.target||!L.length?"auto":"")}; }).filter(Boolean);
  const R=new Map(orderAll().map((id,i)=>[id,i])); rows.sort((a,b)=>(R.get(a.g.id)??99)-(R.get(b.g.id)??99));
  return rows.length?{ms,last,rows}:null; }
const bkSum=L=>!L.length?rm(0):L.length>1&&L.every(x=>Math.abs(x.a-L[0].a)<.5)?`${rm(L[0].a)} × ${L.length} = ${rm(r2(L.reduce((a,x)=>a+x.a,0)))}`:rm(r2(L.reduce((a,x)=>a+x.a,0)));
function backHTML(K){ const {ms,last,rows}=K, all=rows.every(x=>ckDone(x.st)), span=rangeTxt(ms[0],last);
  const row=x=>{ const g=x.g, id=esc(g.id), nm=`<b>${esc(g.name)}</b>`, n=x.L.length;
    if(BKEDIT===g.id&&!ckDone(x.st)) return `<div class="td-row ck-row" data-ck="${id}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main">${nm}<span class="d">${span}其实存了多少？</span>
      <div class="ck-edit"><div class="inp"><span>每月 RM</span><input id="bkAmt" type="number" inputmode="decimal" min="0" step="any" value="${x.m}" aria-label="${esc(g.name)} 每个月存了多少"></div><span class="bkg"><span class="bkx" aria-hidden="true">×</span><div class="inp bkn"><select id="bkN" aria-label="存了几个月">${Array.from({length:ms.length},(_,i)=>`<option value="${i+1}"${i+1===Math.max(1,n)?" selected":""}>${i+1} 个月</option>`).join("")}</select></div></span><button class="btn pri sm" type="button" id="bkSave">好</button><button class="btn ghost sm" type="button" id="bkCancel">取消</button></div><span class="d" id="bkOut" aria-live="polite"></span></div></div>`;
    if(ckDone(x.st)){ const got=r2(ms.reduce((a,m)=>a+Math.max(0,gotIn(g,m)),0)), t=x.st==="skip"?`没有存，差的钱分到之后几个月（${monLabel(today().slice(0,7))}计划 ${rm(mInfo(g).share)}）`:g.status==="done"||g.saved>=g.target?"存满了":got>=1?`${span}一共存了 ${rm(got)}`:g.start>mEnd(last)?"最近改过，从那天重新算，不用补":"已经记在总额里";
      return `<div class="td-row td-ok ck-row" data-ck="${id}"><span class="td-ic" aria-hidden="true">${svgI("check")}</span><div class="td-main">${nm}<span class="d">${t}</span></div></div>`; }
    const eq=n>1&&x.L.every(y=>Math.abs(y.a-x.L[0].a)<.5), got=r2(ms.reduce((a,m)=>a+Math.max(0,gotIn(g,m)),0));
    return `<div class="td-row ck-row ck1" data-ck="${id}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main">${nm}<span class="d"><span class="ck-p">${x.auto?"自动转":"计划"} <span class="nw">${eq?rm(x.L[0].a):rm(x.amt)}</span>${eq?` <span class="nw">× ${n} 个月</span>`:""}</span><span class="ck-sep"> · </span><span class="nw">记了 ${rm(got)}</span>${x.amt>=g.target-g.saved-.5?`<span class="ck-sep"> · </span><span class="nw">刚好存满</span>`:""}</span></div>${ckBtns("bk")}</div>`; };
  const foot=all?`<div class="ck-foot" id="ckFoot"><b>${span}补好了 ✓</b>${needBackup()?`<span class="dbtns"><button class="btn ghost sm" type="button" id="bkBak">下载备份</button><button class="btn pri sm" type="button" id="bkFin">好了</button></span>`:`<span class="dbtns"><button class="btn pri sm" type="button" id="bkFin">好了</button></span>`}</div>`:"";
  return `<section class="card todo ck" id="ckCard" aria-labelledby="ckH"><div class="chead"><div><h2 id="ckH">${span}存了吗？</h2><p class="sub">${all?"每个目标都对好了。":`有 ${ms.length} 个月没记。存了的按「存了 ✓」，一次记好，进度才会准。`}</p></div>${all?"":`<button class="kx" type="button" id="bkOff" aria-label="先不记">×</button>`}</div>${rows.map(row).join("")}${foot}</section>`; }
function bindBack(card,K){ const {ms,last,rows}=K, span=rangeTxt(ms[0],last), rowOf=el=>rows.find(x=>x.g.id===el.closest("[data-ck]").dataset.ck);
  const act=fn=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, m=fn(); BKEDIT=null; save(); render(); offerUndo(m,snap,view); };
  const put=(g,L)=>{ L.forEach(x=>ckDeposit(g,x.ym,x.a,"补记")); ms.forEach(m=>ckSet(m,g.id,"ok")); };
  card.querySelectorAll("[data-bko]").forEach(b=>b.onclick=()=>{ const x=rowOf(b); act(()=>{ put(x.g,x.L); return `记好了：「${x.g.name}」${rm(x.amt)}`; }); });
  card.querySelectorAll("[data-bkn]").forEach(b=>b.onclick=()=>{ const x=rowOf(b); act(()=>{ ms.forEach(m=>ckSet(m,x.g.id,"skip")); return `「${x.g.name}」${span}没有存，之后每月会多一点`; }); });
  card.querySelectorAll("[data-bke]").forEach(b=>b.onclick=()=>{ BKEDIT=rowOf(b).g.id; render(); const i=$("#bkAmt"); if(i){ i.focus(); i.select(); } });
  const ed=$("#bkAmt");
  if(ed){ const x=rowOf(ed), list=()=>{ const v=parseFloat(ed.value); return v>0?backList(x.g,ms,v).slice(0,+$("#bkN").value):[]; };
    const out=()=>{ const L=list(), v=parseFloat(ed.value), o=$("#bkOut"); o.classList.remove("wn"); o.textContent=L.length?`会记 ${bkSum(L)}${L.length<+$("#bkN").value?"（其他月份已经记了，或者已经存满）":""}`:v>0?"这几个月已经记过这么多了":""; };
    const ok=()=>{ const v=readNum("#bkAmt",{required:true,min:0,label:"金额"}); if(v.err){ $("#bkOut").textContent=v.err; $("#bkOut").classList.add("wn"); ed.focus(); return; } const L=list();
      act(()=>{ if(!(v.v>0)){ ms.forEach(m=>ckSet(m,x.g.id,"skip")); return `「${x.g.name}」${span}没有存，之后每月会多一点`; } put(x.g,L); return L.length?`记好了：「${x.g.name}」${rm(r2(L.reduce((a,y)=>a+y.a,0)))}`:`「${x.g.name}」不用再记了`; }); };
    ed.addEventListener("input",out); $("#bkN").onchange=out; out(); $("#bkSave").onclick=ok; $("#bkCancel").onclick=()=>{ BKEDIT=null; render(); };
    ed.addEventListener("keydown",e=>{ if(e.key==="Enter"&&!e.isComposing){ e.preventDefault(); ok(); } else if(e.key==="Escape"){ e.preventDefault(); BKEDIT=null; render(); } }); }
  const fin=()=>{ ms.forEach(m=>{ ckSet(m,null).done=1; }); balHoldSet(); };
  if($("#bkFin")) $("#bkFin").onclick=()=>{ fin(); save(); render(); toast("记好了，下个月见"); };
  if($("#bkBak")) $("#bkBak").onclick=()=>{ fin(); save(); downloadBackup(); };
  if($("#bkSend")) $("#bkSend").onclick=()=>sendBackup(fin);
  if($("#bkOff")) $("#bkOff").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; BKEDIT=null; ckSet(last,null).off=1; BALHOLD=today(); save(); render(); offerUndo("先不记了",snap,view); }; }

/* ---- 每 3 个月对一次余额：户口里现在有多少？多出来的就是钱帮你赚的 ----
   排在对账的后面（先把上个月存的记好，才不会把忘了记的存款当成赚的）。记成一笔「更新总额」，多出来的写在 l.e。 */
let BALDONE={}; // 这次打开对好的：{目标id: {k 哪一种, v 户口里多少, d 差多少}}（只在画面上）
const balNote=x=>x.k==="same"?`户口里 ${rm(x.v)}，跟网站一样`:x.k==="dep"?`户口里 ${rm(x.v)}，记了存钱 ${rm(x.d)}`:x.k==="out"?`户口里 ${rm(x.v)}，记了取出 ${rm(-x.d)}`:`户口里 ${rm(x.v)} · ${x.d>0?`<span class="gd">你的钱帮你赚了 ${rm(x.d)} ${icon("🌱","good")}</span>`:`比上次少 ${rm(-x.d)}`}`;
const balRef=g=>{ const L=g.log||[], set=L.filter(l=>l.k==="set").reduce((a,l)=>l.d>a?l.d:a,""), first=L.reduce((a,l)=>!a||l.d<a?l.d:a,""), a=set||(first&&first<g.start?first:g.start), b=g.balAt||""; return b>a?b:a; };
const balNeed=g=>g.status==="active"&&inAcct(g)>=100&&daysAgo(balRef(g))>=90;
const balRows=()=>S.balOff===today().slice(0,7)?[]:activeSorted().filter(balNeed);
const moTxt=d=>{ const n=Math.round(d/30.4); return n>=1?n+" 个月":d+" 天"; };
function balFin(){ if(balRows().length) S.balOff=today().slice(0,7); BALDONE={}; }
function balRowsHTML(only){ const P=balRows(), D=Object.keys(BALDONE).map(id=>GOALS.find(g=>g.id===id)).filter(g=>g&&!P.includes(g)); if(!P.length&&!D.length) return "";
  return (only?"":`<div class="s3hd" id="balHd"><b>顺便对一下余额</b><span class="d">打开银行或 MMF 的 app，户口里现在有多少？</span></div>`)
    +D.map(g=>`<div class="td-row td-ok ck-row" data-bal="${esc(g.id)}"><span class="td-ic" aria-hidden="true">${svgI("check")}</span><div class="td-main"><b>${esc(g.name)}</b><span class="d">${balNote(BALDONE[g.id])}</span></div></div>`).join("")
    +P.slice(0,isPh()?2:3).map(g=>`<div class="td-row ck-row" data-bal="${esc(g.id)}"><span class="td-ic" aria-hidden="true">${icon(g)}</span><div class="td-main"><b>${esc(g.name)}</b><span class="d">网站记的是 ${rm(inAcct(g))} · 上次对余额：${dLabel(balRef(g))}</span></div><span class="dbtns"><button class="btn ghost sm" type="button" data-balf="1">填余额</button><button class="btn ghost sm" type="button" data-bals="1">一样 ✓</button></span></div>`).join("")+(P.length>(isPh()?2:3)?`<p class="sub ckmore">还有 ${P.length-(isPh()?2:3)} 个，对好上面的就会出来。</p>`:""); }
let BALHOLD=""; // 今天按了「先不对账」：这次打开先不问余额
// 对完账：今天都先不问余额（同一天重新打开也不问），记在 brader-ob，不是资料
function balHoldSet(){ BALHOLD=today(); try{ obSet("balHold",BALHOLD); }catch(e){} }
function balHeld(){ if(BALHOLD===today()) return true; try{ return JSON.parse(localStorage.getItem("brader-ob")||"{}").balHold===today(); }catch(e){ return false; } }
function balCardHTML(){ if(balHeld()) return ""; const P=balRows(), n=P.length; if(!n) return "";
  return `<section class="balbar" id="ckCard" aria-label="对余额"><button class="bb-go" type="button" id="balBarGo"><span class="bb-ic" aria-hidden="true">${svgI("clock")}</span><span class="bb-t"><b id="ckH">${n>1?`${n} 个目标该对余额了`:`「${esc(nmS(P[0].name,10))}」该对余额了`}</b><span class="bb-sep"> · </span><span class="d">银行里的钱对不对？每 3 个月一次</span></span><span class="bb-go-i" aria-hidden="true">${svgI("next")}</span></button><button class="kx" type="button" id="blOff" aria-label="这个月先不对余额">×</button></section>`; }
// 第 12 轮：首页大卡下面最多一条提醒（手机第一屏要看得到目标清单）
// 「存了吗」卡是这个月要先做的事：有它就只放它；对余额 + 下一步同时有：合成一行「有 2 件事要处理」，按一下才打开
let HTODO=false; // 这次打开有没有点开（× 或撤销以后照旧）
function nsHTML(ns,PH){ if(!ns) return "";
  return PH?`<button class="next ${ns.tone} pz-next" type="button" id="nsBtn"><span class="t"><span class="ic">${svgI(ns.ic)}</span><span><b>下一步：${ns.t}</b></span></span>${svgI("next")}</button>`
    :`<div class="next ${ns.tone} mt"><div class="t"><span class="ic">${svgI(ns.ic)}</span><div><b>下一步：${ns.t}</b><span>${ns.d}</span></div></div><button class="btn ghost sm" type="button" id="nsBtn">${ns.b}</button></div>`; }
function homeTodoHTML(ns,PH){ const ia=incAskHTML(); return ia||homeTodo0(ns,PH); } // 首页大卡下面最多一条提醒：先问收入（按一下就答完），对余额、下一步之后再出来
function homeTodo0(ns,PH){ const ck=checkHTML(), bar=ck.startsWith('<section class="balbar"');
  if(ck&&!bar) return ck;
  if(!ck||!ns) return ck+nsHTML(ns,PH);
  return `<section class="htodo ${ns.tone}${HTODO?" open":""}" id="hTodo" aria-label="要处理的事"><button class="ht-go" type="button" id="htGo" aria-expanded="${HTODO}" aria-controls="htBody"><span class="ht-n" aria-hidden="true">2</span><span class="ht-t"><b>有 2 件事要处理</b><span class="ht-sep"> · </span><span class="d">对余额、${ns.t}</span></span><span class="ht-chev" aria-hidden="true">${svgI("next")}</span></button><div class="ht-body" id="htBody"${HTODO?"":" hidden"}>${ck}${nsHTML(ns,PH)}</div></section>`; }
function bindHTodo(){ const b=$("#htGo"); if(!b) return;
  b.onclick=()=>{ HTODO=!HTODO; const box=$("#hTodo"), body=$("#htBody"); box.classList.toggle("open",HTODO); body.hidden=!HTODO; b.setAttribute("aria-expanded",String(HTODO)); }; }
// 小横条点开：照先后顺序一个一个问（同一个填余额窗口），对好一个接着下一个
function balSeq(){ const L=balRows(); if(L.length) openBal(L[0],false,{n:1,of:L.length}); }
function balNext(seq){ const L=balRows(); if(L.length) openBal(L[0],false,{n:Math.min(seq.of,seq.n+1),of:seq.of}); }
function bindBal(card){ const of=el=>GOALS.find(g=>g.id===el.closest("[data-bal]").dataset.bal);
  card.querySelectorAll("[data-balf]").forEach(b=>b.onclick=()=>{ const g=of(b); if(g) openBal(g,true); });
  card.querySelectorAll("[data-bals]").forEach(b=>b.onclick=()=>{ const g=of(b); if(!g) return; const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.balAt=today(); BALDONE[g.id]={k:"same",v:inAcct(g),d:0}; save(); render(); offerUndo(`「${g.name}」余额对好了`,snap,view); });
  if($("#blFin")) $("#blFin").onclick=()=>{ BALDONE={}; render(); };
  if($("#balBarGo")) $("#balBarGo").onclick=balSeq;
  if($("#blOff")) $("#blOff").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; balFin(); save(); render(); offerUndo("这个月先不对余额",snap,view); }; }
// 多出来的钱像不像是赚的：照这个放法的回报，算到 2.5 倍为止；再多就问一下是不是存了没记
function balGuess(g,diff){ const s=stat(g), d=Math.max(1,daysAgo(balRef(g))); if(diff>0) return diff<=Math.max(5,inAcct(g)*s.O.r*d/365*2.5)?"earn":""; return ["bal","grow"].includes(s.key)?"earn":"out"; }
function openBal(g,card,seq){ const P=paidSum(g), A=inAcct(g), ref=balRef(g);
  modal({title:"户口里现在有多少？",sub:esc(g.name)+(seq&&seq.of>1?` · ${seq.n}/${seq.of}`:""),form:"blForm",
    body:`<p class="cur">网站记的是 <b>${rm(A)}</b>${P>0?`（已经付出去的 ${rm(P)} 不算在里面）`:""}<span class="d bl-ref">上次对余额：<span class="nw">${dLabel(ref)}</span></span></p>
      <div class="field" id="fBL"><label for="blAmt">打开银行或 MMF 的 app，看现在的余额</label><div class="inp"><span>RM</span><input id="blAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="${HIDE?"****":Math.round(A)}" autocomplete="off"></div><div class="ferr"></div></div>
      <div id="blOut" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="blNo">取消</button>${seq?`<button class="btn ghost" type="button" id="blSame">跟网站一样 ✓</button>`:""}<button class="btn pri" type="submit" id="blOk">好了</button>`,focus:"#blAmt",
    onMount:()=>{ let kind="", picked=""; $("#blNo").onclick=closeSheet;
      if(seq) $("#blSame").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; g.balAt=today(); save(); closeSheet(); render(); offerUndo(`「${g.name}」余额对好了`,snap,view); balNext(seq); };
      const paint=()=>{ const v=parseFloat($("#blAmt").value), box=$("#blOut"); if(!(v>=0)){ box.innerHTML=""; kind=""; return; } const diff=r2(v-A);
        if(Math.abs(diff)<.5){ kind="same"; box.innerHTML=`<p class="balres">跟网站一样 ✓</p>`; return; }
        const opt=diff>0?[["earn","我的钱赚的"],["dep","我存了，忘了记"]]:[["out","我拿来用了"],["earn","投资跌了或收费"]]; kind=opt.some(o=>o[0]===picked)?picked:balGuess(g,diff);
        box.innerHTML=`<p class="balres ${diff>0?"up":"dn"}">${kind==="earn"&&diff>0?`你的钱帮你赚了 <b>${rm(diff)}</b> ${icon("🌱","good")}`:`比网站${diff>0?"多":"少"} <b>${rm(Math.abs(diff))}</b>`}</p>${kind?"":`<p class="sub" style="margin:0 0 8px">这笔比平常的利息多，是哪一种？</p>`}
          <div class="seg" role="group" aria-label="${diff>0?"多":"少"}的钱是什么">${opt.map(([k,t])=>`<button type="button" data-blk="${k}" aria-pressed="${kind===k}">${t}</button>`).join("")}</div>`;
        box.querySelectorAll("[data-blk]").forEach(b=>b.onclick=()=>{ picked=b.dataset.blk; fieldErr("#fBL",""); paint(); const x=$("#blOut [aria-pressed=true]"); if(x) x.focus(); }); };
      $("#blAmt").addEventListener("input",()=>{ picked=""; fieldErr("#fBL",""); paint(); });
      $("#blForm").onsubmit=e=>{ e.preventDefault(); const r=readNum("#blAmt",{required:true,min:0,label:"余额"}); fieldErr("#fBL",r.err||""); if(r.err){ $("#blAmt").focus(); return; } paint();
        if(!kind){ fieldErr("#fBL","先选这笔钱是哪一种"); const b=$("#blOut [data-blk]"); if(b) b.focus(); return; }
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, diff=r2(r.v-A), put=l=>{ g.log.push(Object.assign({id:uid(),d:today()},l)); recomputeSaved(g); };
        let msg;
        if(kind==="same") msg=`「${g.name}」余额对好了`;
        else if(kind==="dep"){ put({a:diff,k:"add",n:"对余额补记"}); msg=`记好了：「${g.name}」存了 ${rm(diff)}`; }
        else if(kind==="out"){ put({a:diff,k:"add",n:"对余额：拿来用了"}); msg=`「${g.name}」记了取出 ${rm(-diff)}`; }
        else { put({a:r2(r.v+P),k:"set",n:"对余额",e:diff}); msg=diff>0?`你的钱帮你赚了 ${rm(diff)}`:`余额更新好了，比上次少 ${rm(-diff)}`; }
        g.balAt=today(); if(card) BALDONE[g.id]={k:kind,v:r.v,d:diff}; save(); closeSheet(); render(); if(diff>0) sfx("coin"); offerUndo(msg,snap,view); if(seq) balNext(seq); };
    }}); }

// ＋存钱先选哪一个：救命的钱这个月还没存好就选它；不然照你排的先后，选第一个这个月还没存好的
function saveTarget(){ const all=activeSorted().filter(g=>g.saved<g.target); if(!all.length) return null;
  const act=all.filter(g=>!isExp(g,stat(g))); if(!act.length) return all[0];
  return act.find(g=>g.type==="emergency"&&mInfo(g).rest>0)||act.find(g=>mInfo(g).rest>0)||act.find(g=>g.type==="emergency")||act[0]; }
// 存好一个，接着问下一个：这个目标这个月存好了，就找照先后顺序、这个月还没存好的下一个
function nextUp(g){ if(!g||g.status!=="active"||g.saved>=g.target||mInfo(g).rest>0) return null;
  const n=activeSorted().find(x=>x.id!==g.id&&x.saved<x.target&&!isExp(x,stat(x))&&mInfo(x).rest>0); return n?{l:"存下一个",t:`下一个：「${n.name}」这个月 ${rm(mInfo(n).rest)}`,fn:()=>openQuick(n,{pick:true})}:null; }
// 列表上「这个月」那一句
function monthTxt(g){ const mi=mInfo(g); return mi.rest>0?`这个月还要存 ${rm(mi.rest)}`:mi.hasI&&mi.under&&mi.share<=0?(mAlloc().sur<1?"每月没有剩钱可以存":"这个月轮不到它"):"这个月的存好了"; }
// 底部存钱圆钮在目标页：存进正在看的这个目标（进行中、还没存满）；其他页照旧
function fabGoal(){ if(VIEW.page!=="goal") return null; const g=GOALS.find(x=>x.id===VIEW.id); return g&&g.status==="active"&&g.saved<g.target?g:null; }
function openSave(){ const g=saveTarget(); if(g) openQuick(g,{pick:true}); else openAdd(""); }
function openGoalPick(cur){ const L=activeSorted().filter(g=>g.saved<g.target);
  const efD=GOALS.find(g=>g.type==="emergency"&&g.status==="done");
  modal({title:"存进哪一个目标？",body:`<div class="pz-list">${L.map(g=>{ const s=stat(g); return `<button class="pz-li" type="button" data-pick="${esc(g.id)}"${g.id===cur?' aria-current="true"':""}><span class="gic" aria-hidden="true">${icon(g)}</span><span class="pz-lt"><b>${esc(g.name)}</b><small>${pctS(s)}% · ${isExp(g,s)?"已到期":monthTxt(g)}</small></span>${g.id===cur?svgI("check"):""}</button>`; }).join("")}${efD?`<button class="pz-li" type="button" id="pickEF"><span class="gic" aria-hidden="true">${icon("emergency")}</span><span class="pz-lt"><b>救命的钱用掉了？</b><small>记下来，排好怎么慢慢补回来</small></span>${svgI("next")}</button>`:""}</div>`,
    onMount:()=>{ $("#sheetRoot").querySelectorAll("[data-pick]").forEach(b=>b.onclick=()=>openQuick(GOALS.find(x=>x.id===b.dataset.pick),{pick:true})); if($("#pickEF")) $("#pickEF").onclick=()=>openEFUsed(efD); }});
}
// 首页大卡讲的那一件事（手机和电脑同一个）：这个月先存多少，按一下就去存
// 首页大卡放不下很长的名字：截短加「…」（完整名字在目标页）
const nmS=(t,n=12)=>{ t=String(t??""); return t.length>n?t.slice(0,n-1)+"…":t; };
// 高利息债：每月还的钱追不上利息（债会越滚越大）
function debtStuck(){ if(!hiDebts().length) return false; try{ return !planDebt().done; }catch(e){ return false; } }
function heroFocus(c){ const {act,stats}=c; let F;
  const live=stats.filter(x=>x.g.saved<x.g.target), H=hiDebts(), stuck=debtStuck();
  const debtF=()=>{ const p=planDebt(), pay=p.each.reduce((a,x)=>a+(x.first||0),0)+loDebts().reduce((a,d)=>a+d.min,0);
    return stuck?{l:"这个月要还",n:pay,s:`<span class="wn">每月还的钱追不上利息，债会越滚越大。</span>先去还债页看看办法。`,b:"看还债计划",f:()=>go("debt")}
      :{l:"这个月要还",n:pay,s:H.length?`先还「${esc(nmS(H[0].name))}」${p.done?` · 预计 ${ymLabel(finYM(p.months))} 还清`:""}`:"照银行单付月供就好。",b:"更新账单",f:openDebtUpdate}; };
  // 只有债、还没有目标：首页讲还债（电脑、手机一样）
  if(!act.length&&liveDebts().length) F=debtF();
  // 花得比赚得多（或刚好花完）：没有钱可以存，不能说「这个月都存好了」
  else if(live.length&&S.income>0&&S.income-S.expense<=0){ const gap=S.expense-S.income;
    F=gap>0?{l:"每个月花得比赚得多",n:gap,s:"开销比收入多这么多，目标存不了。先看看钱花去哪里，把它变回正数。",b:"帮我算开销",f:()=>openSpend()}
      :{l:"这个月没有钱可以存",big:"收入刚好花完",s:"开销等于收入，目标存不了。先看看哪里可以省一点。",b:"帮我算开销",f:()=>openSpend(),txt:1}; }
  // 大数字永远是用户自己的目标：这个月全部要存的合计，下面一行照先后顺序拆开（会晚、救命的钱、还债这些放在「下一步」）
  else if(live.length){ const R=live.map(x=>({g:x.g,m:mInfo(x.g)})), rest=R.reduce((a,x)=>a+x.m.rest,0), need=R.reduce((a,x)=>a+x.m.share,0), todo=R.filter(x=>x.m.rest>0), FV=flowView();
    const nLate=rest>0?0:FV.hasI?FV.items.filter(x=>x.k==="g"&&lateOf(x)>=1).length:0; // 分到的存好了，但有目标会晚：要说实话，不能只说「都存好了」
    // 这个月没有分到要存的钱（目标都到期了、每月没有剩钱……）：不写 RM0、环不写 0/0，照旧是总进度
    if(need<1){ const allExp=live.every(x=>isExp(x.g,x.s));
      F={l:"这个月",big:"没有要存的钱",txt:1,s:allExp?"目标都到期了，设新日期后才会算每月要存多少。":FV.hasI&&FV.sur<1?"每月没有剩钱可以存。":"这个月没有分到要存的钱。",b:"看目标",f:()=>go("goals")}; }
    // 环 = 这个月已存 ÷ 这个月要存（都是 mInfo 的数字）；清单 = 这个月分到钱的目标（照先后顺序）
    else { const done=rest<1, rows=R.filter(x=>x.m.share>=1);
      F={l:done?(FV.hasI?"这个月分到的都存好了":"这个月都存好了"):"这个月还要存",n:done?need:rest,done,ring:{p:Math.max(0,Math.min(1,(need-rest)/need)),done},rows,late:done&&nLate>0,calm:done,
        s:done?(nLate?`<span class="wn">不过${FV.items.some(x=>lateOf(x)>=1&&!ownLow(x))?"每月剩的钱不够分，":""}${nLate} 个目标会晚。</span>`:`这个月存进 ${rows.length} 个目标，下个月发薪水再存。`):"",
        b:!done?(todo.length>1?`先存「${esc(nmS(todo[0].g.name,8))}」`:"存钱"):nLate?"看怎么调到全部准时":"看目标",f:!done?openSave:nLate?openTune:()=>go("goals")}; } }
  else if(act.length) F={l:"所有目标",big:"金额都够了",s:"去目标页面按「标记完成」，收下奖杯。",b:"看目标",f:()=>go("goals"),txt:1};
  else if(GOALS.some(g=>g.status==="done")){ const D=GOALS.filter(g=>g.status==="done"), tot=r2(D.reduce((a,g)=>a+Math.max(0,g.saved),0)); // 第 25 轮 R：全部完成 = 庆祝卡
    F={l:"全部完成了 🎉",big:`完成 ${D.length} 个目标`,s:`一共存了 <b>${rm(tot)}</b>。下一个想完成什么？`,b:"定下一个目标",f:()=>openAdd(""),txt:1,alldone:D.length}; }
  else F={l:"现在",big:"没有进行中的目标",s:"暂停的目标在「目标 → 暂停」。写一句你想完成的事，马上算给你看。",b:"新目标",f:()=>openAdd(""),txt:1};
  if(live.length||liveDebts().length) F.pay=payLine();
  // 发薪日那天：倒数那句换成「今天发薪」小牌子；上个月还没对完：先对、再存（两步），主按钮先带去对
  { const pd=F.pay?payDay():""; if(pd){ const {n,d}=payIn(pd); if(n===0){ F.pay=""; F.payDay=`${d.getMonth()+1}月${d.getDate()}日`;
      const D=F.ring&&!backDue()?checkDue():null;
      if(D){ const left=D.rows.filter(x=>!ckDone(x.st)).length; F.steps={a:monLabel(D.ym),b:monLabel(today().slice(0,7)),on:left?1:2};
        if(left){ F.b=`先对 ${monLabel(D.ym)}的账（还有 ${left} 个）`; F.f=toCheck; F.calm=false; } } } } }
  if(F.payDay&&F.rows&&!F.done&&!F.s&&!(F.steps&&F.steps.on===1)) F.s=PAYLIST; // 第 25 轮：发薪日 = 照清单转账（先对账的时候不说）
  return F; }
// 按了「先对 11 月的账」：卷到「存了吗」卡，卡闪一下，第一个「存了 ✓」拿到焦点
function toCheck(){ const c=$("#ckCard"); if(!c) return; c.scrollIntoView({block:"center",behavior:REDUCE.matches?"auto":"smooth"});
  c.classList.remove("ckflash"); void c.offsetWidth; c.classList.add("ckflash"); setTimeout(()=>c.classList.remove("ckflash"),1300);
  const b=c.querySelector("[data-cko]"); if(b) setTimeout(()=>{ if(b.isConnected) b.focus({preventScroll:true}); },REDUCE.matches?0:420); }
// 第 25 轮：转账清单每一行转去哪里。第 25 轮 R：只写用户自己写下的户口；没写就不写（建议的种类在目标页「钱放哪里」）
const PAYLIST="照下面这张清单转账，转好了按一下就记下来。";
const mtoOf=g=>acctOf(g);
const heroBadge=F=>F.payDay?`<span class="pz-pay pz-payday">${svgI("cal")}<span>今天发薪 · ${F.payDay}</span></span>`:"";
const heroSteps=F=>F.steps?`<div class="msteps" role="list" aria-label="今天两步"><span role="listitem" class="mst${F.steps.on===1?" on":" ok"}"><i aria-hidden="true">${F.steps.on===1?"1":"✓"}</i>对 ${F.steps.a}</span><span class="msep" aria-hidden="true"></span><span role="listitem" class="mst${F.steps.on===2?" on":""}"><i aria-hidden="true">2</i>存 ${F.steps.b}</span></div>`:"";
// 首页大卡的零件（手机、电脑同一套）：环（这个月 / 总进度）、打勾清单、下面一行（发薪、每月盈余）
const MTICK=`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 12.5l3.6 3.6L17.5 8.5"/></svg>`;
function heroRing(F,c,ph){ const R=F.ring, cl="ring"+(ph?" pz-hr pz-fly":"");
  if(F.alldone) return `<div class="${cl} mring mdone mall">${gauge(1,"ov-all")}<div class="ring-c"><span class="mchk">${MTICK}</span><span>${F.alldone} 个完成</span></div></div>`;
  if(!R) return `<div class="${cl}">${ph?rippleHTML:""}${gauge(c.pctAll,"ov-ring")}<div class="ring-c"><b>${tk("ov-pct",Math.floor(c.pctAll*100+1e-9),"pct")}</b><span>总进度</span></div></div>`;
  if(!R.done&&F.rows&&F.rows.length) return segRing(F,cl,ph);
  const pc=R.done?100:Math.min(99,Math.floor(R.p*100+1e-9));
  return `<div class="${cl} mring${R.done?" mdone":""}">${gauge(R.done?1:R.p,"ov-mon").replace("<svg ",'<svg data-dur="600" data-ease="x" ')}<div class="ring-c">${R.done?`<span class="mchk">${MTICK}</span><span class="vh">存好了，</span>`:`<b>${tk("ov-mp",pc,"pct")}</b>`}<span>这个月</span></div></div>`; }
// 第 15 轮：这个月的环分成「一个目标一格」。数字全部来自 F.rows（mInfo）：长短 = share，存了多少 = share - rest
let HSEG=null, HPOP=new Set();
function segRing(F,cl,ph){ const L=F.rows, nx=saveTarget(), ym=today().slice(0,7), MAX=6, C=2*Math.PI*45;
  let G=L.map(({g,m})=>{ const ok=m.rest<1; return {id:g.id,share:m.share,got:ok?m.share:Math.max(0,Math.min(m.share,m.share-m.rest)),ok,nx:!ok&&!!nx&&nx.id===g.id}; });
  if(G.length>MAX){ const k=G.slice(MAX-1); G=G.slice(0,MAX-1).concat([{id:"__more",share:k.reduce((a,x)=>a+x.share,0),got:k.reduce((a,x)=>a+x.got,0),ok:k.every(x=>x.ok),nx:k.some(x=>x.nx)}]); }
  const prev=HSEG&&HSEG.ym===ym?HSEG.by:null, by={}, pop=new Set();
  G.forEach(x=>{ by[x.id]={ok:x.ok,got:x.got}; const o=prev&&prev[x.id]; x.pop=!!o&&x.ok&&!o.ok; x.grow=!!o&&!x.ok&&x.got>o.got+.5; if(x.pop) pop.add(x.id); });
  HSEG={ym,by}; HPOP=pop; MEM.set("ov-mon",F.ring.p); // 存满那一下，环从现在的位置转满（第 8 轮的勾照旧）
  // 一格之间留约 5px：圆头会往两边伸出半个线宽，所以空格 = 线宽 + 5px（电脑 184px、线宽 14px；手机 112px、线宽 10px）
  const n=G.length, sw=ph?9:7.6, pxu=ph?1.12:1.84, gap=n>1?sw+5/pxu:0, tot=G.reduce((a,x)=>a+x.share,0)||1, avail=C-n*gap, minL=n>1?1.5:0;
  let at=0; const arcs=G.map(x=>{ const len=Math.max(minL,avail*x.share/tot), rot=(-90+(at+gap/2)/C*360).toFixed(2), st=x.ok?"ok":x.nx?"nx":""; at+=len+gap;
    const one=(c,l)=>`<circle class="sg${c}" cx="50" cy="50" r="45" data-id="${esc(x.id)}" stroke-dasharray="${l.toFixed(2)} ${C.toFixed(2)}" transform="rotate(${rot} 50 50)"/>`;
    const part=!x.ok&&x.got>=.5?one(" ok part"+(x.grow?" pop":""),len*x.got/x.share):"";
    const dots=st==="nx"&&len>2?`<circle class="sg nxd" cx="50" cy="50" r="45" stroke-dasharray="${Array.from({length:Math.max(1,Math.floor((len-1)/3.2))},()=>"0.01 3.2").join(" ")} ${C.toFixed(2)}" transform="rotate(${(+rot+0.5/C*360).toFixed(2)} 50 50)"/>`:"";
    return one((st?" "+st:"")+(x.pop?" pop":""),len)+part+dots; }).join("");
  const done=L.filter(x=>x.m.rest<1).length;
  return `<div class="${cl} mring mseg${pop.size?" mbump":""}"><svg viewBox="0 0 100 100" data-seg="${n}" data-to="${F.ring.p}" aria-hidden="true" focusable="false">${arcs}</svg><div class="ring-c"><b>${done}<span class="msl">/${L.length}</span></b><span class="vh">份存好了</span></div></div>`; }
// 清单最多 4 行（先留还没存好的），多的写「还有 N 个 ›」；每行按一下 = 存钱到那个目标
function heroRows(F){ const L=F.rows; if(!L||!L.length) return ""; const nx=saveTarget(), MAX=4; let show=L;
  if(L.length>MAX){ const keep=new Set(L.filter(x=>x.m.rest>0).slice(0,MAX).map(x=>x.g.id)); L.forEach(x=>{ if(keep.size<MAX) keep.add(x.g.id); }); show=L.filter(x=>keep.has(x.g.id)); }
  return `<div class="mlist">${show.map(({g,m})=>{ const ok=m.rest<1, cur=!ok&&!!nx&&nx.id===g.id;
    return `<button class="mrow${ok||!mtoOf(g)?"":" mt2"}${ok?" ok":""}${cur?" nx":""}${HPOP.has(g.id)?" mhop":""}" type="button" data-mq="${esc(g.id)}" aria-label="${esc(g.name)}：${ok?"这个月的存好了":"这个月还要存 "+rm(m.rest)+(mtoOf(g)?"，转去 "+esc(mtoOf(g)):"")}。按一下存钱"><span class="mck" aria-hidden="true">${ok?MTICK:""}</span><span class="gic" data-t="${esc(g.type)}" aria-hidden="true">${icon(g)}</span><span class="mnm" title="${esc(g.name)}">${esc(g.name)}</span><span class="mam">${ok?"存好了 ✓":rmH(m.rest)}</span>${ok||!mtoOf(g)?"":`<small class="mto" title="${esc(mtoOf(g))}">→ ${esc(mtoOf(g))}</small>`}</button>`; }).join("")}${L.length>show.length?`<button class="mrow mmore" type="button" data-mmore>还有 ${L.length-show.length} 个 ›</button>`:""}</div>`; }
const heroGap=(F,c)=>!F.ring&&c&&c.target-c.saved>=1&&c.pctAll<.005?`<span class="pz-s hgap">目标一共还差 <b>${rm(c.target-c.saved)}</b></span>`:""; // 第 23 轮
const heroFoot=(F,c)=>{ const t=payHTML(F)+heroFlowHTML(c,F)+stkHTML(); return t?`<div class="mhfoot">${t}</div>`:""; };
/* 第 25 轮：连续几个月照计划存钱。每个月是三种之一：
   1 照计划：那个月对完账（S.checks[ym].done），没有一个目标是「没存 / 补回来 / 延期 / 少存」；
            或者是上个月、还在等对账，可是每个目标都已经存够那个月的计划（跟对账卡自动打勾同一个算法）；
            或者是这个月，分到钱的目标都存好了（跟首页大卡「这个月都存好了」同一个数字）
   0 没照计划：对账记了「没存、补回来、延期、少存」→ 从下一个照计划的月份重新算（不显示负面字、不扣东西）
   null 算不准：还没开始用（第一个目标开始以前）、那个月没有计划、这个月还没存完、上个月还没对完、按了「先不对」、没有纪录 → 不加也不断；
            可是有目标的月份连续 3 个月都没有纪录（很久没打开），就当作重新开始，免得把很久以前的也连起来 */
const STK_MISS=["short","carry","later","skip"], STK_AT=[3,6,12];
function stkMonth(ym){ const cur=today().slice(0,7), C=plainObj(S.checks)&&plainObj(S.checks[ym])?S.checks[ym]:null, r=C&&plainObj(C.r)?C.r:{};
  if(Object.keys(r).some(id=>STK_MISS.includes(r[id]))) return 0;
  if(C&&C.done) return 1;
  if(ym===cur){ const L=activeSorted().filter(g=>g.saved<g.target).map(g=>mInfo(g)).filter(m=>m.share>=1); return L.length&&L.every(m=>m.rest<1)?1:null; }
  const P=S.mplan; if(!(plainObj(P)&&plainObj(P.prev)&&P.prev.ym===ym&&plainObj(P.prev.by))) return null;
  const rows=Object.keys(P.prev.by).map(id=>{ const g=GOALS.find(x=>x.id===id), plan=Math.round(+P.prev.by[id]||0); if(!g||!(plan>=1)||g.status==="paused") return null;
    return r[id]==="ok"||g.status==="done"||g.saved>=g.target||gotIn(g,ym)>=plan-.5; }).filter(x=>x!==null);
  return rows.length&&rows.every(Boolean)?1:null; }
const stkHad=ym=>GOALS.some(g=>String(g.start).slice(0,7)<=ym&&(g.status==="active"||String((g.status==="done"?g.doneAt:g.pausedAt)||"").slice(0,7)>ym));
function streakOf(){ const cur=today().slice(0,7), P=S.mplan, wait=plainObj(P)&&plainObj(P.prev)?P.prev.ym:"";
  const first=GOALS.reduce((a,g)=>{ const m=String(g.start||"").slice(0,7); return YMRE.test(m)&&(!a||m<a)?m:a; },"");
  let n=0, last=null, start=null, gap=0; if(!first) return {n,last,start};
  for(let ym=cur,i=0;i<36&&ym>=first;i++,ym=ymPrev(ym)){ const v=stkMonth(ym);
    if(v===0) break;
    if(v===1){ n++; if(!last) last=ym; start=ym; gap=0; continue; }
    if(ym!==cur&&ym!==wait&&stkHad(ym)&&++gap>=3) break; }
  return {n,last,start}; }
function stkHTML(){ let k; try{ k=streakOf(); }catch(e){ return ""; } if(k.n<2) return "";
  return `<span class="pz-pay stk${STK_AT.includes(k.n)?" stk-hi":""}" id="stkPill">${svgI("spark")}<span>连续 <b>${k.n}</b> 个月照计划存钱${STK_AT.includes(k.n)?" 🎉":""}</span></span>`; }
// 到 3、6、12 个月：同一段纪录每一级只庆祝一次（记在 brader-ob，不是资料）；特效关掉就只有上面那行字
function stkCheer(){ let k; try{ k=streakOf(); }catch(e){ return; } const m=STK_AT.filter(x=>x<=k.n).pop(); if(!m||!k.start) return;
  const o=plainObj(OB.stkC)?OB.stkC:{}; if(o.s===k.start&&o.m>=m) return; obSet("stkC",{s:k.start,m});
  const el=$("#stkPill"); if(!el||!fxOn()) return;
  setTimeout(()=>{ if(!el.isConnected) return; sfx("milestone"); bump(el); const b=el.getBoundingClientRect(); milestoneBurst(b.left+b.width/2,b.top+b.height/2); },REDUCE.matches?0:900); }
if(/[?&]t=1(&|$)/.test(location.search)) setTimeout(()=>{ if(window.__B) Object.assign(window.__B,{whereOf,openAcct,stkMonth,streakOf,mtoOf}); },0); // 测试接口（第 25 轮 C）
const heroBig=F=>F.txt?F.big:rmBig(F.n,"pz-n")+(F.done?`<span class="mtick" aria-hidden="true">✓</span>`:"");
const heroCta=(F,ph)=>`<button class="btn ${F.calm?"ghost pz-calm":"pri"} lg${ph?" pz-cta":""}" type="button" id="pzCta">${F.b}</button>`;
// 画好大卡以后：清单按一下存钱；这个月第一次合起来（而且是在这一次打开里存满的）：环转满、勾跳出来、里程碑庆祝，一个月只一次
let HEROM=null;
function bindHero(F){ const m=$("#main"); try{ stkCheer(); }catch(e){}
  m.querySelectorAll("[data-mq]").forEach(b=>b.onclick=()=>{ const g=GOALS.find(x=>x.id===b.dataset.mq); if(g) openQuick(g,{pick:true}); });
  m.querySelectorAll("[data-mmore]").forEach(b=>b.onclick=()=>openGoalPick());
  m.querySelectorAll("[data-hgo]").forEach(b=>b.onclick=()=>{ const k=b.dataset.hgo; if(k.startsWith("g:")) go("goal",k.slice(2)); else go(k); });
  const ym=today().slice(0,7), done=!!(F.ring&&F.ring.done), prev=HEROM; HEROM={ym,done}; if(!done) return;
  const first=OB.mDone!==ym; if(first) obSet("mDone",ym);
  if(!first||!prev||prev.ym!==ym||prev.done) return;
  const rg=$("#pzHero .mring"); if(!rg) return; rg.classList.add("mclose");
  setTimeout(()=>{ if(!rg.isConnected) return; sfx("milestone"); bump(rg); const b=rg.getBoundingClientRect(); milestoneBurst(b.left+b.width/2,b.top+b.height/2); },REDUCE.matches?0:620); }
// 发薪日倒数：今天发薪 / 还有几天（设了发薪日才有）
function payIn(day,now=new Date()){ const at=(y,m)=>new Date(y,m,day==="L"?new Date(y,m+1,0).getDate():+day), t=new Date(now.getFullYear(),now.getMonth(),now.getDate()); let d=at(t.getFullYear(),t.getMonth()); if(d<t) d=at(t.getFullYear(),t.getMonth()+1); return {n:Math.round((d-t)/864e5),d}; }
function payLine(){ const p=payDay(); if(!p) return ""; const {n,d}=payIn(p); return n===0?"今天发薪，先存给未来的自己":n===1?"明天发薪":`还有 <b>${n}</b> 天发薪<span class="nw pdt">（${d.getMonth()+1}月${d.getDate()}日）</span>`; }
const payHTML=F=>F.pay?`<span class="pz-pay">${svgI("cal")}<span>${F.pay}</span></span>`:"";
// 首页小卡打开的窗口：现金流、健康检查、时光机
function openOvPanel(k,c){ const {stats,flowCard,health,tm}=c; if(k==="health"&&!health){ openSpend(); return; }
  const P={flow:["每月现金流",flowCard],health:["财务健康检查",health],tm:["时光机",tm]}[k]; if(!P||!P[1]) return;
  modal({title:P[0],body:P[1],cls:"pz-panel",onMount:()=>{ const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; }; on("#ovSet",openProfile); on("#ovSpend",()=>openSpend()); on("#ovOrd",()=>{ closeSheet(); go("goals"); }); on("#ovTune",openTune); on("#ovExp",()=>{ const x=stats.find(y=>isExp(y.g,y.s)); if(x) openEdit(x.g); }); if(k==="tm") bindTM(stats); runAnims($("#sheetRoot")); drawBeams(); }}); }
// 首页不再放「每月现金流」卡（工具里有）：有会晚的目标时，大卡里一行小字连过去
// 第 25 轮 R：会晚的目标（首页列表、目标列表的「会晚」药丸同一个算法）：进行中、还没存够、没到期
const lateList=()=>{ const F=flowView(); return activeSorted().map(g=>{ const s=stat(g); return {g,s,v:stv(g,s,F)}; }).filter(x=>x.g.saved<x.g.target&&!isExp(x.g,x.s)&&isLateV(x.v)); };
// 第 25 轮 R：原本的「每月盈余 ›」+「有 N 件事」里的会晚，合成大卡里一行。填了收入：打开每月现金流（跟以前一样）；没填：去那个目标 / 目标列表
function heroFlowHTML(c,H){ if(H&&H.alldone) return `<button class="linkbtn hflow" type="button" data-hgo="done">看成就墙 ›</button>`;
  if(H&&H.late) return ""; const L=lateList(); if(!L.length) return ""; const hasI=flowView().hasI, one=L.length===1;
  return `<button class="linkbtn hflow hlate" type="button" id="hLate"${hasI?' data-pz="flow"':` data-hgo="${one?"g:"+esc(L[0].g.id):"goals"}"`}><span class="hl-dot" aria-hidden="true"></span>${one?`「${esc(nmS(L[0].g.name,10))}」${esc(L[0].v.t)}`:`${L.length} 个目标会晚`} ›</button>`; }
// 首页那一排小卡（现在只有工具页的现金流用到同一个窗口）
function ovTilesHTML(c){ const {surplus,overBy}=c;
  // 要的钱比盈余多，但照先后顺序全部还是准时：不用黄色吓人；真的有目标会晚才用黄色
  const F=flowView(), nLate=F.hasI?F.items.filter(x=>lateOf(x)>=1).length:0;
  const tile=(k,ic,t,d,cl="")=>`<button class="pz-tile${cl}" type="button" data-pz="${k}">${svgI(ic)}<b>${t}</b><small>${d}</small></button>`;
  // 首页只留现金流（大数字从哪里来）；健康检查、时光机收进「工具」
  return `<div class="pz-tiles">${tile("flow","chart","每月现金流",surplus==null?"还没填收入":surplus<=0?"花得比赚得多":nLate?`${nLate} 个目标会晚`:overBy>0?"照先后顺序，全部会准时":"每月盈余 "+rm(surplus),surplus!=null&&(surplus<=0||nLate)?" over":"")}</div>`; }
function renderHomePh(c){ const {ns}=c; const F=heroFocus(c), P=c;
  $("#main").innerHTML=`<h1 class="vh">首页</h1><section class="card pz-hero${F.ring?" mhero":""}" id="pzHero">${beamHTML()}${meteorsHTML(5)}${heroBadge(F)}
      <div class="pz-hl"><span class="pz-l">${F.l}</span><b class="pz-big${F.txt?" tx":""}" id="pzBig"${F.txt?"":` style="--n:${rm(F.n).length-(F.done?0:1)}"`}>${heroBig(F)}</b>${F.s?`<span class="pz-s">${F.s}</span>`:""}${heroGap(F,P)}</div>
      ${heroRing(F,P,1)}${heroRows(F)}${heroSteps(F)}${heroFoot(F,P)}
      ${heroCta(F,1)}</section>${homeTodoHTML(ns,1)}
    ${homeListPh(P)}${freeHTML(1)}${yrCardHTML()}`;
  $("#pzCta").onclick=F.f; if(ns&&$("#nsBtn")) $("#nsBtn").onclick=ns.f; bindHTodo(); bindHero(F);
  $("#main").querySelectorAll("[data-hopen]").forEach(b=>b.onclick=()=>go("goal",b.dataset.hopen)); { const a=$("#hAll"); if(a) a.onclick=()=>go("goals"); }
  $("#main").querySelectorAll("[data-pz]").forEach(b=>b.onclick=()=>openOvPanel(b.dataset.pz,P)); bindCheck(); bindFree();
}
// 手机首页下面：进行中的目标（精简，最多 4 个，跟电脑总览的列表同一个顺序）
// 每行：图标（类别淡底色）+ 名字 +「还差 RMx · 期限」+ 细进度条（会晚是琥珀色）；右边百分比 + 准时 / 会晚（「这个月要存多少」在大卡的清单）
function homeListPh(c){ const L=activeSorted(); if(!L.length) return ""; const top=L.slice(0,4), F=flowView();
  return `<section class="card mt pz-list hlist" aria-labelledby="hlH"><div class="chead"><div><h2 id="hlH">进行中的目标</h2></div>${L.length>1?`<button class="linkbtn" type="button" id="hAll">全部 ${L.length} 个 ›</button>`:""}</div>${totHTML(c)}
    ${top.map(g=>{ const s=stat(g), left=Math.max(0,g.target-g.saved), exp=isExp(g,s), v=stv(g,s,F), late=isLateV(v), p=+(Math.min(1,s.pct)*100).toFixed(1);
      const sub=left<=0?"金额够了":exp?`<span class="wn">已到期</span> · 还差 ${rm(left)}`:`<span class="nw">还差 ${rm(left)}</span> · ${ymLabel(g.deadline)}`, st=left<=0||exp?"":late?"会晚":v.c==="good"?"准时":v.c==="queue"?"轮不到":"";
      return `<button class="pz-li" type="button" data-hopen="${esc(g.id)}"><span class="gic" data-t="${esc(g.type)}" aria-hidden="true">${icon(g)}</span><span class="pz-lt"><b>${esc(g.name)}${st?` <span class="hpl">${stTag(Object.assign({},v,{rem:0}))}</span>`:""}</b><small>${sub}</small><span class="bar hbar${late?" late":""}" aria-hidden="true"><i data-bar="hl-${esc(g.id)}" data-to="${p}" style="width:${p}%"></i>${barTicks(g)}</span></span><span class="hnum"><span class="pz-amt">${pctS(s)}%</span></span></button>`; }).join("")}</section>`; }
function renderWelcomePh(){
  $("#main").innerHTML=`<section class="welcome pz-welcome"><div class="mark" aria-hidden="true">B${sparklesHTML(4)}</div><h1>你想完成什么？</h1><p class="lead">写一句话，马上算出每天要存多少。</p>
    <div class="inp"><input id="wText" type="text" enterkeyhint="done" placeholder="例如：明年去首尔 6天5夜" autocomplete="off" aria-label="你想完成什么"></div>
    <div class="wexw" id="wChips" data-nomask><p class="wor"><span>或者按一个例子</span></p><div class="wex">${[["存够救命的钱","emergency","失业、生病也撑得住","rgba(255,107,91,.14)"],["两年后买 MacBook Pro","gadget","想买的东西，分开每月存","rgba(91,124,250,.14)"],["明年去首尔 6天5夜 两个人","travel","自动估机票、住宿","rgba(46,196,166,.16)"],["五年后买 RM550k 的房","house","首期 + 律师费、印花税","rgba(142,124,255,.14)"]].map(([e,t,d,bg],i)=>`<button class="wcard${i?"":" first"}" type="button" data-ex="${esc(e)}"><span class="gic" style="background:${bg}" aria-hidden="true">${icon({type:t,name:e})}</span><b>${esc(e)}</b>${i?"":'<span class="pill wtag">先做这个</span>'}<small>${d}</small></button>`).join("")}</div></div>
    <div id="wRes" aria-live="polite"></div>
    ${IOS&&STANDALONE?`<div class="wmove"><b>刚从 Safari 过来？</b><span>把复制好的资料贴上，就能继续用。</span><button class="btn ghost sm" type="button" id="wMove">贴上资料</button></div>`:""}
    <p class="wrest">不用注册，资料只存在你自己的设备。<br>已经有备份？<button class="linkbtn" type="button" id="wRestore">一键恢复</button>${!(IOS&&STANDALONE)?` · <button class="linkbtn" type="button" id="wPaste">贴上资料</button>`:""}</p>
    <input id="wFile" type="file" accept="application/json,.json" hidden></section>`;
  let t=0; const inp=$("#wText");
  const show=()=>{ clearTimeout(t); if(!$("#wRes")) return; const txt=inp.value.trim(), box=$("#wRes"); $("#wChips").hidden=!!txt; if(txt.length<2){ box.innerHTML=""; return; }
    if(DEBT_TXT.test(txt)){ box.innerHTML=`<div class="ares" id="aDebt"><span class="an">这是还债，不是存钱</span><b class="ad" style="font-size:var(--fs-title)">去还债计划排好顺序</b><button class="btn pri lg pz-cta" type="button" id="wDebt">去还债计划</button></div>`; $("#wDebt").onclick=()=>{ const pre={kind:debtKindOf(txt),bal:parseAmount(txt)||""}; go("debt"); openDebtForm(null,pre); }; return; }
    const G=guess(txt), plan=(t,mo,sv=0)=>{ const due=addMonthsYM(mo), n=monthsBetween(today(),deadlineDate(due)), O=OPTS[recFor(G.type,due)]; return {due,O,m:t>sv?needN(t,sv,mrate(O.r),n):0}; };
    // 已经存了多少（可以留空）：填了，每天、每月的数字马上跟着变
    const svOld=$("#wSaved")?$("#wSaved").value:"", svHTML=`<div class="field svd" id="wSv"><label for="wSaved">已经存了多少？<span class="opt-t">（还没开始就留空）</span></label><div class="inp"><span>RM</span><input id="wSaved" type="number" inputmode="decimal" min="0" step="any" enterkeyhint="done" placeholder="0" value="${esc(svOld)}"></div><div class="ferr"></div></div>`;
    const svNow=()=>{ const r=readNum("#wSaved",{min:0,label:"已存金额"}); fieldErr("#wSv",r.err||""); return r.err?NaN:r.v||0; };
    const bindSv=f=>{ const i=$("#wSaved"); i.addEventListener("input",f); i.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); e.target.blur(); } }); };
    if(G.rough){ const old=$("#wAmt")?$("#wAmt").value:"";
      box.innerHTML=`<div class="ares" id="aHero"><span class="an">${esc(G.name)}</span><b class="ad" style="font-size:var(--fs-title)">这个目标要多少钱？</b><span class="am">填一个数字，马上算每天要存多少。</span><div class="inp" style="margin-top:10px"><span>RM</span><input id="wAmt" type="number" inputmode="decimal" min="1" step="any" enterkeyhint="done" placeholder="例如 5000" aria-label="目标金额" value="${esc(old)}"></div><span class="am" id="wAmtRes" aria-live="polite"></span></div>${svHTML}
        <button class="btn pri lg pz-cta" type="button" id="wCreate" disabled>建立目标</button>`;
      let P=null, T=0, SV=0; const upd=()=>{ T=Math.round(parseFloat($("#wAmt").value)||0); SV=svNow(); $("#wSv").hidden=!(T>0); const big=T>MAXRM; P=T>0&&!big&&isFinite(SV)?plan(T,parseMonths(txt)||(T>=50000?60:T>=20000?36:12),SV):null; $("#wCreate").disabled=!P; $("#wAmtRes").innerHTML=big?`<span class="wn">金额太大了，最多 ${rmRaw(MAXRM)}</span>`:P?P.m<=0?`<b>已经存够了</b> · ${ymLabel(P.due)}`:`<b>每天存 ${dayRM(P.m)}</b> · 每月 ${rm(P.m)} · ${ymLabel(P.due)} · 放 ${P.O.name}`:""; };
      $("#wAmt").addEventListener("input",upd); $("#wAmt").addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); e.target.blur(); } }); bindSv(upd); upd();
      $("#wCreate").onclick=()=>{ if(P) createGoal({type:G.type,text:txt,name:G.name,target:T,deadline:P.due,saved:SV,extra:G.extra}); }; return; }
    if(!(G.target<=MAXRM)){ box.innerHTML=`<div class="ares" id="aHero"><span class="an">${esc(G.name)}</span><b class="ad" style="font-size:var(--fs-title)">金额太大了</b><span class="am">最多 ${rmRaw(MAXRM)}，是不是多打了几个 0？改一下就好。</span></div>`; return; } // 打错的超大金额：不建目标（建了下次打开会读不出来）
    const {due}=plan(G.target,G.months);
    box.innerHTML=`<div class="ares" id="aHero"><span class="an">${esc(G.name)} · ${rm(G.target)} · ${ymLabel(due)}</span><b class="ad" id="wDay"></b><span class="am" id="wMon"></span><span class="ah" id="wHow"><b>怎么估：</b>${esc(G.how)}</span></div>${svHTML}
      <button class="btn pri lg pz-cta" type="button" id="wCreate">建立目标</button><button class="linkbtn amore" type="button" id="wEdit">修改金额和日期</button>`;
    let SV=0; const upd=()=>{ SV=svNow(); const p=plan(G.target,G.months,SV||0); $("#wDay").textContent=p.m<=0?"已经存够了":"每天存 "+dayRM(p.m); $("#wMon").textContent=p.m<=0?"建好目标就可以标记完成":`每月 ${rm(p.m)} · 放 ${p.O.name}`; $("#wCreate").disabled=!isFinite(SV); };
    bindSv(upd); upd();
    $("#wCreate").onclick=()=>{ if(isFinite(SV)) createGoal({type:G.type,text:txt,name:G.name,target:G.target,deadline:due,saved:SV,extra:G.extra,trip:G.trip}); }; $("#wEdit").onclick=()=>openAdd(txt,SV>0?{saved:SV}:null); };
  inp.addEventListener("input",e=>{ if(e.isComposing) return; clearTimeout(t); t=setTimeout(show,260); });
  inp.addEventListener("compositionend",()=>{ clearTimeout(t); t=setTimeout(show,120); });
  inp.addEventListener("keydown",e=>{ if(e.key==="Enter"&&!e.isComposing){ e.preventDefault(); show(); inp.blur(); } });
  $("#wChips").querySelectorAll("[data-ex]").forEach(c=>c.onclick=()=>{ inp.value=c.dataset.ex; show(); });
  $("#wRestore").onclick=()=>$("#wFile").click(); $("#wFile").onchange=e=>restoreFile(e.target.files[0],e.target);
  ["#wMove","#wPaste"].forEach(id=>{ const b=$(id); if(b) b.onclick=pasteRestore; });
}
function renderGoalsPh(){ const L={active:activeSorted(),paused:GOALS.filter(g=>g.status==="paused"),done:GOALS.filter(g=>g.status==="done")}, cur=L[PZSEG]?PZSEG:"active", list=L[cur];
  const F=flowView(), vis=cur==="active"?visOrder():null, ordOn=!!vis&&vis.length>1;
  const drow=i=>{ const x=F.DI; if(!x) return ""; return `<div class="pz-rw" data-id="${DROW}"><div class="pz-row"><button class="pz-rm" type="button" data-debtrow>${ordOn?`<span class="rk" data-rk aria-hidden="true">${i+1}</span><span class="vh">第 ${i+1} 名：</span>`:""}<span class="pz-dic" aria-hidden="true">${icon("💳","debt")}</span><span class="pz-lt"><b>多还高利息债</b><small data-lt="dph">${ltFor(DROW,F,"dph")}</small></span></button><button class="btn ghost sm" type="button" data-debtx aria-label="改每月多还多少">改多还</button></div></div>`; };
  const row=(g,i)=>{ const s=stat(g), left=Math.max(0,g.target-g.saved), sub=cur==="active"?(left>0?(isExp(g,s)?`<span class="wn">已到期，要设新日期</span>`:`<span class="nw">${stv(g,s,F).c==="queue"?"排前面的存完，就轮到它":monthTxt(g)}</span>`):"金额够了"):cur==="paused"?`${rm(g.saved)} / ${rm(g.target)}`:`${g.doneAt?dLabel(g.doneAt)+" ":""}完成`;
    return `<div class="pz-rw" data-id="${esc(g.id)}">${cur==="done"?"":`<button class="pz-act" type="button" tabindex="-1" aria-hidden="true" ${cur==="active"?`data-pzpause="${esc(g.id)}">暂停`:`data-pzresume="${esc(g.id)}">恢复`}</button>`}
      <div class="pz-row"><button class="pz-rm" type="button" data-open="${esc(g.id)}">${ordOn?`<span class="rk" data-rk aria-hidden="true">${i+1}</span><span class="vh">第 ${i+1} 名：</span>`:""}<span class="ring pz-rr${cur==="active"&&isLateV(stv(g,s,F))?" late":""}" data-fly="${esc(g.id)}" aria-hidden="true">${gauge(s.pct,"pr-"+g.id,ringTicks(g))}<span class="ring-c"><b>${pctS(s)}%</b></span></span><span class="pz-lt"><b>${esc(g.name)}<span class="vh">，存了 ${pctS(s)}%，</span>${cur==="active"?` <span data-lt="pill">${ltFor(g.id,F,"pill")}</span>`:""}</b><small>${sub}</small></span></button>${cur==="active"&&left>0?`<button class="qadd" type="button" data-qadd="${esc(g.id)}" aria-label="存钱到「${esc(g.name)}」">${svgI("piggy")}</button>`:""}</div></div>`; };
  $("#main").innerHTML=`<h1 class="vh">目标</h1><div class="pz-gh"><div class="pz-seg" role="tablist" aria-label="目标状态">${[["active","进行中"],["paused","暂停"],["done","完成"]].map(([k,t])=>`<button type="button" role="tab" data-seg="${k}" aria-selected="${cur===k}">${t}${L[k].length?` ${L[k].length}`:""}</button>`).join("")}</div><button class="btn pri gnew" type="button" id="gAdd" aria-label="新目标">${svgI("plus")}<span>新目标</span></button></div>
    ${list.length?`${cur==="active"?orderNoteHTML(F):""}<section class="card pz-rows"${cur==="active"?' id="pzOrder"':""}>${cur==="active"?vis.map((id,i)=>id===DROW?drow(i):row(GOALS.find(x=>x.id===id),i)).join(""):list.map(row).join("")}</section>`:cur!=="active"?emptyHTML(cur,cur==="paused"?"在目标上往左滑，就可以暂停。":"存够之后按「标记完成」，它就会出现在这里。"):`<section class="card empty"><div class="big">${svgI(cur==="done"?"trophy":cur==="paused"?"pause":"target")}</div><h2>${cur==="done"?"第一个奖杯在等你":cur==="paused"?"没有暂停的目标":"还没有进行中的目标"}</h2><p>${cur==="active"?"写一句你想完成的事，系统会帮你算每个月要存多少。":cur==="paused"?"在目标上往左滑，就可以暂停。":"存够之后按「标记完成」，它就会出现在这里。"}</p></section>`}
    ${cur==="active"&&list.length?`<p class="note pz-hint">${ordOn&&!orderNoteHTML(F)?"长按再拖可以排先后 · ":""}往左滑可以暂停目标</p>${ordOn?askHint("order"):""}`:""}${cur==="done"&&(list.length||(Array.isArray(S.debtWins)&&S.debtWins.length))?`<p class="note morelinks"><button class="linkbtn" type="button" data-go="done">看成就墙 ›</button></p>`:""}`;
  $("#gAdd").onclick=()=>openAdd("");
  $("#main").querySelectorAll("[data-seg]").forEach(b=>b.onclick=()=>{ PZSEG=b.dataset.seg; render(); }); $("#main").querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));
  $("#main").querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{ PZLIST={id:b.dataset.open,y:pageY()}; go("goal",b.dataset.open,{from:b.closest(".pz-rw")}); });
  $("#main").querySelectorAll("[data-pzpause]").forEach(b=>b.onclick=()=>confirmPause(GOALS.find(x=>x.id===b.dataset.pzpause)));
  $("#main").querySelectorAll("[data-pzresume]").forEach(b=>b.onclick=()=>resumeGoal(GOALS.find(x=>x.id===b.dataset.pzresume)));
  $("#main").querySelectorAll("[data-debtrow]").forEach(b=>b.onclick=()=>go("debt"));
  $("#main").querySelectorAll("[data-debtx]").forEach(b=>b.onclick=e=>{ e.stopPropagation(); openDebtX(); });
  const os=$("#ordSet"); if(os) os.onclick=openProfile; const ot=$("#ordTune"); if(ot) ot.onclick=openTune;
  bindQuick(); bindAskHint(); const box=$("#pzOrder"); if(box&&ordOn) bindReorder(box,".pz-rw[data-id]");
  // 滑开的那一行，「暂停 / 恢复」才按得到、念得出来；没滑开时它被盖住，Tab 不会停在上面
  const actOn=()=>$("#main").querySelectorAll(".pz-rw").forEach(w=>{ const a=w.querySelector(".pz-act"); if(!a) return; const o=w.classList.contains("open"); a.tabIndex=o?0:-1; a.setAttribute("aria-hidden",String(!o)); });
  $("#main").querySelectorAll(".pz-rw").forEach(w=>{ if(!w.querySelector(".pz-act")) return; const r=w.querySelector(".pz-row"), W=84; let x0=0,y0=0,dx=0,base=0,drag=false;
    r.addEventListener("touchstart",e=>{ x0=e.touches[0].clientX; y0=e.touches[0].clientY; dx=0; drag=false; base=w.classList.contains("open")?-W:0; r.style.transition="none"; },{passive:true});
    r.addEventListener("touchmove",e=>{ if(REORD) return; dx=e.touches[0].clientX-x0; const dy=e.touches[0].clientY-y0; if(!drag&&Math.abs(dx)>10&&Math.abs(dx)>Math.abs(dy)){ drag=true; w.classList.add("sw"); } if(drag) r.style.transform=`translateX(${Math.max(-W,Math.min(0,base+dx))}px)`; },{passive:true});
    r.addEventListener("touchend",()=>{ r.style.transition=""; w.classList.remove("sw"); if(!drag){ r.style.transform=""; return; } const open=base+dx<-W/2; $("#main").querySelectorAll(".pz-rw.open").forEach(o=>{ if(o!==w){ o.classList.remove("open"); o.querySelector(".pz-row").style.transform=""; } }); w.classList.toggle("open",open); r.style.transform=open?`translateX(${-W}px)`:""; actOn(); });
    r.addEventListener("click",e=>{ if(w.classList.contains("open")){ e.preventDefault(); e.stopPropagation(); w.classList.remove("open"); r.style.transform=""; actOn(); } },true); });
}
function pzGoal(g,s,left){ const M=$("#main"); M.classList.add("pz-goal"); if(PZT.id!==g.id) PZT={id:g.id,tab:"now"};
  const DONE=g.status==="done", T=DONE?[["now","总结"],["log","记录"]]:[["now","这个月"],["plan","计划"],["log","记录"]]; if(DONE&&PZT.tab==="plan") PZT.tab="now"; // 存完的目标没有「计划」可看
  [...M.children].forEach(el=>{ let k="now"; if(el.matches(".back,.phead,.kpis")) return; if(el.matches(".hero")) k="now"; else if(el.matches('.gwhen,.gwhere,.s3plan,details[data-sec="plan"],details[data-sec="steps"]')||(el.matches("#msCard")&&!DONE)) k="plan"; else if(el.matches('details[data-sec="chart"],details[data-sec="log"],.note')) k="log"; el.dataset.pzt=k; });
  M.querySelectorAll("details.sec").forEach(d=>{ d.open=true; const su=d.querySelector("summary"); su.tabIndex=-1; su.addEventListener("click",e=>e.preventDefault()); });
  const row=(k,el)=>{ if(!el) return; const d=document.createElement("div"); d.className="pz-gact"; d.dataset.pzt=k; d.appendChild(el); const first=M.querySelector(`[data-pzt="${k}"]`); first?first.before(d):M.appendChild(d); };
  row(g.status==="done"?"log":"plan",$("#aEdit")); row("now",$("#aEFUsed")); { const gn=$("#gnAll"); if(gn) gn.onclick=()=>pzTab("plan"); }
  // 手机：存钱用「这个月要做的事」和底部的存钱钮；「取出 / 改总额」放在记录最下面
  const up=$("#aUpd"); if(up) up.remove(); if(g.status!=="done"){ const lg=M.querySelector('details[data-sec="log"]'); if(lg){ const d=document.createElement("div"); d.className="pz-gact"; d.dataset.pzt="log"; d.innerHTML=`<button class="btn ghost" type="button" id="aMod">取出 / 改总额</button>`; lg.after(d); d.querySelector("#aMod").onclick=()=>openUpdate(g); } }
  const more=M.querySelector(".more"); if(more) $("#topbar").appendChild(more);
  const top=document.createElement("div"); top.className="pz-gtop";
  top.innerHTML=`<div class="pz-gsum"><span class="ring pz-rr pz-fly${isLateV(stv(g,s))?" late":""}">${gauge(s.pct,"gs-"+g.id)}<span class="ring-c"><b>${pctS(s)}%</b></span></span><span class="pz-lt"><b>${g.status==="done"?"完成于 "+ymLabel((g.doneAt||today()).slice(0,7)):left>0?"还差 "+rm(left):"存了 "+rm(g.saved)}</b><small>截止 ${ymLabel(g.deadline)}</small></span>${g.status==="paused"||g.status==="active"&&(g.saved>=g.target||isExp(g,s))?"":stvPill(g,s)}</div>
    <div class="pz-seg" role="tablist" aria-label="目标内容">${T.map(([k,t])=>`<button type="button" role="tab" data-pzg="${k}">${t}</button>`).join("")}</div>`;
  M.prepend(top); pzMini(top); top.querySelectorAll("[data-pzg]").forEach(b=>b.onclick=()=>pzTab(b.dataset.pzg)); pzTab(PZT.tab);
}
function pzMini(top){ const lay=$("#layout"), gs=top.querySelector(".pz-gsum"); if(!lay||!gs) return; top.style.setProperty("--gsh",(gs.offsetHeight+8)+"px");
  const f=()=>{ if(!top.isConnected){ lay.removeEventListener("scroll",f); return; } const y=lay.scrollTop; if(y>40) top.classList.add("mini"); else if(y<10) top.classList.remove("mini"); };
  lay.addEventListener("scroll",f,{passive:true}); f(); }
function pzTab(k){ PZT.tab=k; const M=$("#main"); M.querySelectorAll("[data-pzt]").forEach(el=>el.classList.toggle("pz-on",el.dataset.pzt===k)); M.querySelectorAll("[data-pzg]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.pzg===k))); drawBeams(); }
// 目标详情左右滑换分页（滑杆、图表、里程碑上面不算）
(()=>{ let x0=0,y0=0,skip=true; const M=$("#main");
  M.addEventListener("touchstart",e=>{ skip=!M.classList.contains("pz-goal")||!!e.target.closest("input,textarea,select,.ms,.chart,.tscroll"); x0=e.touches[0].clientX; y0=e.touches[0].clientY; },{passive:true});
  M.addEventListener("touchend",e=>{ if(skip) return; const t=e.changedTouches[0], dx=t.clientX-x0, dy=t.clientY-y0; if(Math.abs(dx)<70||Math.abs(dy)>50) return; const K=[...M.querySelectorAll("[data-pzg]")].map(b=>b.dataset.pzg), i=K.indexOf(PZT.tab)+(dx<0?1:-1); if(K[i]) pzTab(K[i]); },{passive:true}); })();
/* ================= 工具（第二层） =================
   第一层只有：首页一个数字、目标、存钱、还债。问 Brader、现金流、健康检查、时光机、如果…、方案比较、进度图、
   成就墙、暂停中的目标，还有我的资料、备份、设定，都收在这里（电脑和手机同一页），一个功能都没删。 */
function renderTools(){ const rows=keepRows(), C=ovData(), act=C.act, live=act.filter(g=>g.saved<g.target&&!isExp(g,stat(g)));
  const li=(id,ic,t,d,v)=>`<button class="pz-li" type="button" id="${id}"><span class="tl-ic" aria-hidden="true">${svgI(ic)}</span><span class="pz-lt"><b>${t}</b>${d?`<small>${d}</small>`:""}</span>${v?`<span class="tl-v">${v}</span>`:""}${svgI("next")}</button>`; // v = 放在右边的数字
  const sw=(id,ic,t,on,st)=>`<button class="side-link fxsw pz-sw" type="button" id="${id}" role="switch" aria-checked="${on}">${svgI(ic)}<span>${t}${st?` <span class="st">${st}</span>`:""}</span><span class="sw" aria-hidden="true"></span></button>`;
  const wins=(Array.isArray(S.debtWins)?S.debtWins.length:0)+GOALS.filter(g=>g.status==="done").length, nP=GOALS.filter(g=>g.status==="paused").length, hc=S.income>0?Math.round(S.expense/S.income*100):null;
  $("#main").innerHTML=`${isPh()?`<h1 class="vh">工具</h1>`:`<div class="phead"><div><h1>工具</h1><div class="meta"><span>不是每个月都要用的，都在这里</span></div></div></div>`}
    ${rows.length?`<section class="kbar" id="keep" aria-label="留住你的计划"><div class="kb-rows">${rows.join("")}</div><button class="kx" type="button" id="kOff" aria-label="不用了">×</button></section>`:""}
    <section class="card${rows.length?"":" mt"} pz-list tools" aria-label="工具">
      ${(()=>{ const grp=(t,h)=>h?`<h3 class="tgrp">${t}</h3><div class="tgl" data-tg="${t}">${h}</div>`:""; // 分 3 组，一组最多 4 项
        return grp("看我的钱",li("tFlow","flow","每月现金流",C.surplus==null?"还没填收入":"每月盈余",C.surplus==null?"":rm(C.surplus))+li("tHealth","shield","财务健康检查",hc==null?"还没填收入":"开销占收入",hc==null?"":hc+"%")+li("tSpend","receipt","帮我算开销",S.expense?"每月开销":"一项一项估",S.expense?rm(S.expense):"")+li("tBonus","gift","收到一笔额外的钱","花红、年终、退税、红包，帮你分"))
          +grp("看未来",(C.tm?li("tTm","clock","时光机","拖到未来，看每个目标存到哪里"):"")+(live.length?li("tWhat","sliders","如果每月多存一点","拖一拖，看几时存够"):"")+(live.length?li("tOpts","layers","方案比较","这笔钱放哪里，几种放法比一比"):"")+(act.length?li("tChart","trend","进度图","存款记录和进度图"):"")+freeToolLi(li))
          +grp("其他",li("tAsk","chat","问 Brader","理财问题，用你自己的数字算")+li("tWall","trophy","成就墙",wins?"完成的目标、还清的债":"完成的目标会在这里",wins?wins+" 个":"")+(nP?li("tPaused","pause","暂停中的目标","",nP+" 个"):"")+yrToolLi(li)); })()}</section>
    <section class="card mt pz-list" aria-labelledby="myH"><div class="chead"><div><h2 id="myH">我的</h2></div></div>
      ${li("meProfile","user","我的资料",S.income?incLbl():"还没填",S.income?rm(S.income):"")}${li("mePay","cal","发薪日",payDay()?payTxt(payDay())+" · 可以加进日历提醒你":"还没设")}${li("meBak","save","备份与恢复",S.lastBackup?"上次 "+dLabel(S.lastBackup):"还没备份")}${li("meShare","share","分享给朋友")}${li("meLink","link","做一条目标链接","点开就填好一个目标")}${live.length?li("meSLink","piggy","做一条存钱链接","发薪日用手机「捷径」打开，直接存"):""}</section>
    ${isPh()?`<section class="card mt pz-list">${sw("meFx","spark","特效",FX,FX?"酷炫":"简洁")}${sw("meSound",SOUND?"sound":"mute","声音和震动",SOUND,"存钱和庆祝时")}${sw("meTap","piggy","点一下就存",TAP,"不用按住")}${sw("meHide",HIDE?"eyeoff":"eye","遮住金额",HIDE)}${sw("meTheme","moon","深色主题",!LIGHT)}</section>`:""}
    <p class="note">回报率是假设情景，用来做规划，不是保证。${storageNote()}</p>`;
  const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#tAsk",()=>go("ask")); on("#tFlow",()=>openOvPanel("flow",C)); on("#tHealth",()=>openOvPanel("health",C)); on("#tTm",()=>openOvPanel("tm",C));
  on("#tWhat",()=>pickGoal("看哪一个目标？",live,g=>goGoalSec(g,"whatif"))); on("#tOpts",()=>pickGoal("看哪一个目标？",live,g=>goGoalSec(g,"opts"))); on("#tChart",()=>pickGoal("看哪一个目标？",act,g=>goGoalSec(g,"chart")));
  on("#tSpend",()=>openSpend()); on("#tBonus",()=>openBonus()); on("#tWall",()=>go("done")); on("#tPaused",()=>go("paused"));
  on("#meProfile",openProfile); on("#mePay",()=>openPay()); on("#meBak",openBackup); on("#meShare",shareApp); on("#meLink",openGLink); on("#meSLink",openSLink);
  on("#meFx",()=>setFX(!FX,$("#meFx"))); on("#meSound",()=>setSound(!SOUND)); on("#meTap",()=>setTap(!TAP)); on("#meHide",()=>setHide(!HIDE)); on("#meTheme",()=>setTheme(!LIGHT,$("#meTheme"))); bindKeep();
}
// 工具里要先选一个目标的（如果…、方案比较、进度图）：只有一个就直接去
function pickGoal(title,list,fn){ if(!list.length) return; if(list.length===1){ fn(list[0]); return; }
  modal({title,body:`<div class="pz-list">${list.map(g=>{ const s=stat(g); return `<button class="pz-li" type="button" data-gp="${esc(g.id)}"><span class="gic" aria-hidden="true">${icon(g)}</span><span class="pz-lt"><b>${esc(g.name)}</b><small>${pctS(s)}% · 截止 ${ymLabel(g.deadline)}</small></span>${svgI("next")}</button>`; }).join("")}</div>`,
    onMount:()=>{ $("#sheetRoot").querySelectorAll("[data-gp]").forEach(b=>b.onclick=()=>{ const g=GOALS.find(x=>x.id===b.dataset.gp); closeSheet(); if(g) setTimeout(()=>fn(g),REDUCE.matches?0:170); }); }}); }
// 打开目标页，直接到「如果…」「方案比较」或「进度图」
function goGoalSec(g,k){ if(k==="opts"){ SEC.plan=true; SEC.allOpts=true; } else if(k==="whatif") SEC.plan=true; else SEC.log=true;
  if(isPh()) PZT={id:g.id,tab:k==="chart"?"log":"plan"};
  go("goal",g.id);
  setTimeout(()=>{ const el=$(k==="whatif"?"#whatif":k==="opts"?"#optList":"#main .chart"); if(el) el.scrollIntoView({block:"center",behavior:REDUCE.matches?"auto":"smooth"}); },60); }
// 手机上往下拉就关掉窗口
/* 手机键盘（2026-12-04）：键盘出来时 visualViewport 变矮（innerHeight 不变）。量出键盘高度，html 加 .kb，
   CSS 把遮罩和弹窗放进看得到的那一块，主按钮就贴在键盘上面；focus 的输入框卷到中间。没有 visualViewport 就什么都不做。 */
const kbCenter=()=>{ const a=document.activeElement; if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest("#sheetRoot .mbody")) a.scrollIntoView({block:"center",inline:"nearest"}); };
(()=>{ const vv=window.visualViewport; if(!vv) return; const R=document.documentElement; let was=false;
  const sync=()=>{ const kb=Math.max(0,Math.round(innerHeight-vv.height-vv.offsetTop)), on=isPh()&&kb>80&&vv.scale<1.05;
    if(on){ R.style.setProperty("--vvt",Math.max(0,Math.round(vv.offsetTop))+"px"); R.style.setProperty("--vvh",Math.round(vv.height)+"px"); R.style.setProperty("--kb",kb+"px"); }
    else if(was) ["--vvt","--vvh","--kb"].forEach(k=>R.style.removeProperty(k));
    R.classList.toggle("kb",on); if(on&&!was) setTimeout(kbCenter,60); was=on; };
  vv.addEventListener("resize",sync); vv.addEventListener("scroll",sync);
  document.addEventListener("focusin",e=>{ if(isPh()&&e.target.closest&&e.target.closest("#sheetRoot .mbody")&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) setTimeout(()=>{ sync(); kbCenter(); },320); });
})();
function pzDrag(){ if(!isPh()) return; const m=$("#sheetRoot .modal"), b=$("#sheetRoot .mbody"); if(!m) return; let y0=0,dy=0,on=false;
  m.addEventListener("touchstart",e=>{ const head=e.target.closest(".pz-grab,.mhead"), inBody=b&&b.contains(e.target)&&b.scrollTop<=0&&!e.target.closest("input,textarea,select,.tscroll"); if((!head&&!inBody)||e.target.closest("#xBtn,.pz-hold")) return; on=true; y0=e.touches[0].clientY; dy=0; m.style.transition="none"; },{passive:true});
  m.addEventListener("touchmove",e=>{ if(!on) return; dy=e.touches[0].clientY-y0; if(dy<0){ on=false; m.style.transform=""; return; } m.style.transform=`translateY(${dy}px)`; },{passive:true});
  m.addEventListener("touchend",()=>{ if(!on) return; on=false; m.style.transition=""; if(dy>90) closeSheet(); else m.style.transform=""; }); }

/* ================= 手机版交互：按住充能、存入庆祝、换页动画、按压手感 ================= */
// 动画时间和曲线读 style.css 最上面的变量（--dur-1/2/3、--ease-out），JS 做的动画跟 CSS 一样
function cssVar(n,d){ try{ return getComputedStyle(document.documentElement).getPropertyValue(n).trim()||d; }catch(e){ return d; } }
function DUR(k){ return parseFloat(cssVar("--dur-"+k,""))||[0,150,250,400][k]; }
const pzMotion=()=>isPh()&&fxOn();
const HOLD_MS=800, PZ_EASE=cssVar("--ease-out","cubic-bezier(.2,.7,.2,1)"), PZ_RANK={overview:0,goals:1,paused:1,goal:1.5,debt:2,tools:3,me:3,done:4,ask:5};
function holdHTML(id,a,b){ if(TAP) return `<button class="btn pri lg pz-tapbtn" type="button" id="${id}">${b}</button>`; return `<button class="pz-hold" type="button" id="${id}" aria-label="${a}${b}"><svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="t" cx="50" cy="50" r="46"/><circle class="p" cx="50" cy="50" r="46" pathLength="100" transform="rotate(-90 50 50)"/></svg><span class="pz-hc"><b>${a}</b><b>${b}</b></span></button>`; }
// 按住 0.8 秒，圆圈转满才算数；中途放手、手指滑开或切去别的 App 都当作没按
let PZHOLD=null; document.addEventListener("visibilitychange",()=>{ if(document.hidden&&PZHOLD) PZHOLD(); });
function bindHold(btn,{ready,done,tip,verb}){ let t0=0,raf=0,pid=null,x0=0,y0=0,fired=false,stop=null,touchAt=0,keyOn=false;
  if(btn.classList.contains("pz-tapbtn")){ const tEl=tip?$(tip):null; // 「点一下就存」：普通按钮，按一下就确认
    btn.addEventListener("click",e=>{ e.preventDefault(); if(fired) return; const r=ready?ready():true; if(r===true){ fired=true; buzz("save")||iosTick(); done(btn); } else if(tEl) tEl.textContent=typeof r==="string"?r:""; }); return; }
  const ring=btn.querySelector(".p"), tipEl=tip?$(tip):null;
  const paint=p=>{ ring.style.strokeDashoffset=String(100-100*p); btn.style.setProperty("--hp",p.toFixed(3)); };
  const say=m=>{ if(tipEl) tipEl.textContent=m||""; if(m){ btn.classList.remove("shake"); void btn.offsetWidth; btn.classList.add("shake"); } };
  const check=()=>{ const r=ready?ready():true; if(r===true) return true; say(typeof r==="string"?r:""); return false; };
  const quiet=()=>{ cancelAnimationFrame(raf); raf=0; pid=null; keyOn=false; PZHOLD=null; if(stop){ stop(); stop=null; } btn.classList.remove("on"); };
  const fire=()=>{ if(fired) return; fired=true; quiet(); paint(1); btn.classList.add("full"); if(!buzz("save")) iosTickUp(); done(btn); };
  const abort=silent=>{ if(fired||!raf) return; quiet(); btn.classList.add("pz-back"); paint(0); if(!silent) say(`按住不放才会${verb||"存钱"}`); };
  const tick=now=>{ if(!btn.isConnected){ abort(true); return; } const p=Math.min(1,(now-t0)/HOLD_MS); paint(p); if(p>=1) fire(); else raf=requestAnimationFrame(tick); };
  const begin=()=>{ if(fired||raf||!check()) return false; say(""); btn.classList.remove("pz-back","shake"); btn.classList.add("on"); t0=performance.now(); PZHOLD=()=>abort(true); stop=chargeTone(HOLD_MS); buzz("down")||iosTick(); raf=requestAnimationFrame(tick); return true; };
  btn.addEventListener("pointerdown",e=>{ if(e.button||pid!=null) return; touchAt=performance.now(); x0=e.clientX; y0=e.clientY; if(begin()){ pid=e.pointerId; try{ btn.setPointerCapture(pid); }catch(_){} } });
  btn.addEventListener("pointermove",e=>{ if(e.pointerId===pid&&Math.hypot(e.clientX-x0,e.clientY-y0)>44) abort(); });
  ["pointerup","pointercancel"].forEach(t=>btn.addEventListener(t,e=>{ if(e.pointerId===pid) abort(); }));
  btn.addEventListener("contextmenu",e=>e.preventDefault());
  btn.addEventListener("keydown",e=>{ if(e.key!==" "&&e.key!=="Enter") return; e.preventDefault(); touchAt=performance.now(); if(!e.repeat&&!keyOn&&begin()) keyOn=true; });
  btn.addEventListener("keyup",e=>{ if(e.key!==" "&&e.key!=="Enter") return; e.preventDefault(); touchAt=performance.now(); if(keyOn){ keyOn=false; abort(); } });
  btn.addEventListener("blur",()=>{ if(keyOn){ keyOn=false; abort(true); } });
  // 读屏软件只会送一个「按一下」，没办法按住，这种情况直接确认
  btn.addEventListener("click",e=>{ e.preventDefault(); if(fired||(touchAt&&performance.now()-touchAt<1500)) return; if(check()) fire(); });
}
/* 存入之后的画面，分三级：平时约 1 秒、到里程碑约 2 秒、存满约 3 秒。钱在播放之前已经存好，按一下画面可以跳过 */
// 落点 = 圆环上青绿弧线的尾巴（p = 存之前的进度，0 在正上方，顺时针），不盖住中间的百分比
function pzCoins(from,toEl,p){ const r=toEl.getBoundingClientRect(), a=(Math.min(1,Math.max(0,p||0))*360-90)*Math.PI/180, R=r.width*.45, x1=r.left+r.width/2+R*Math.cos(a)-15, y1=r.top+r.height/2+R*Math.sin(a)-15, x0=from.left+from.width/2-15, y0=from.top+from.height/2-15;
  [0,70,140].forEach((d,i)=>{ const c=document.createElement("i"); c.className="pz-coin"; c.setAttribute("aria-hidden","true"); c.textContent=CUR_SYM; document.body.appendChild(c);
    const mx=(x0+x1)/2+(i-1)*46, my=Math.min(y0,y1)-36; let gone=false; const rm1=()=>{ if(!gone){ gone=true; c.remove(); } };
    try{ c.animate([{transform:`translate(${x0}px,${y0}px) scale(.7)`,opacity:0},{transform:`translate(${mx}px,${my}px) scale(1.1)`,opacity:1,offset:.55},{transform:`translate(${x1}px,${y1}px) scale(.55)`,opacity:.9}],{duration:300,delay:d,easing:"cubic-bezier(.4,0,.3,1)",fill:"both"}).onfinish=rm1; }catch(e){ rm1(); }
    setTimeout(rm1,700); }); }
function pzStage(o){ const old=$("#pzStage"); if(old) old.remove();
  const lv=o.lv||1, dur={1:1000,2:2000,3:3000}[lv], pctT=p=>(p>=1?100:Math.min(99,Math.floor(p*100+1e-9)))+"%", el=document.createElement("div"); el.id="pzStage"; el.className="pz-stage lv"+lv; el.setAttribute("role","status");
  el.innerHTML=`<div class="pz-st-c"><div class="ring pz-st-r">${gauge(o.p0,"st")}<div class="ring-c"><b>${pctT(o.p0)}</b></div></div><p class="pz-st-n"></p><p class="pz-st-a" data-nomask></p><p class="pz-st-h"></p></div>`;
  el.querySelector(".pz-st-n").textContent=o.name; el.querySelector(".pz-st-a").textContent=o.amt; el.querySelector(".pz-st-h").textContent=o.hit||"";
  document.body.appendChild(el);
  const ring=el.querySelector(".pz-st-r"), svg=ring.querySelector("svg"), num=ring.querySelector("b"), T=[]; svg.removeAttribute("data-gauge"); setGauge(svg,o.p0);
  let hitDone=false, peaked=false, over=false;
  const land=()=>{ if(hitDone) return; hitDone=true; bump(ring); if(o.sound) sfx(o.sound); if(lv>1) buzz(lv===3?"full":"ms"); tween(o.p0,o.p1,420,v=>{ setGauge(svg,v); num.textContent=pctT(v); }); };
  const peak=()=>{ if(peaked) return; peaked=true; el.classList.add("peak"); const r=ring.getBoundingClientRect(); if(lv===2) milestoneBurst(r.left+r.width/2,r.top+r.height/2); if(lv===3) celebrate(); };
  const fin=()=>{ if(over) return; over=true; T.forEach(clearTimeout); land(); peak(); el.classList.add("out"); setTimeout(()=>el.remove(),180); if(o.after) o.after(); };
  el.addEventListener("pointerdown",fin);
  if(o.from) pzCoins(o.from,ring,o.p0);
  T.push(setTimeout(land,320),setTimeout(peak,760),setTimeout(fin,dur-160));
}
function pzDepositStage(g,v,s0,done,hit,from,after){ const T=Math.max(1,g.target);
  pzStage({name:g.name,amt:"+"+rm(v),p0:Math.min(1,s0/T),p1:Math.min(1,g.saved/T),lv:done?3:hit?2:1,hit:done?`「${g.name}」存满了！\n恭喜你！`:hit?hit.hit:"",sound:done?"complete":hit?"milestone":"coin",from,after}); }
/* 换页动画 */
function pzFinish(){ if(PZFX){ const f=PZFX; PZFX=null; f(); } }
function pzRun(clean,ms){ let t=0; const end=()=>{ clearTimeout(t); if(PZFX===end) PZFX=null; clean(); }; PZFX=end; t=setTimeout(end,ms+40); }
// 把现在的页面拍一份，留着做动画；真的页面马上换好，可以照常使用
function pzGhost(){ const m=$("#main"), r=m.getBoundingClientRect(), box=document.createElement("div"), c=m.cloneNode(true); box.className="pz-ghost"; box.setAttribute("aria-hidden","true"); box.inert=true;
  c.classList.remove("enter"); c.removeAttribute("tabindex"); c.querySelectorAll("[id]").forEach(e=>e.removeAttribute("id")); c.style.cssText=`position:absolute;left:0;right:0;top:${r.top}px;margin:0`; box.appendChild(c); return box; }
function pzLeave(page,id,o){ if(!pzMotion()||document.documentElement.classList.contains("pz-new")) return null; pzFinish();
  if(VIEW.page===page&&(VIEW.id||null)===(id||null)) return null;
  const from=VIEW.page, gid=VIEW.id, ghost=pzGhost();
  if(o&&o.from&&o.from.querySelector(".pz-rr")){ const r0=o.from.getBoundingClientRect(), ring0=o.from.querySelector(".pz-rr").getBoundingClientRect(); return ()=>pzExpand(ghost,r0,ring0); }
  const top=from==="goal"&&page==="goals"?$("#main .pz-gsum .pz-rr"):null; if(top){ const ring1=top.getBoundingClientRect(); return ()=>pzCollapse(ghost,gid,ring1); }
  const dir=(PZ_RANK[page]||0)>=(PZ_RANK[from]||0)?1:-1; return ()=>pzSlide(ghost,dir); }
function pzSlide(ghost,dir){ const m=$("#main"), H=document.documentElement, T={duration:DUR(2),easing:PZ_EASE}; $("#layout").appendChild(ghost); H.classList.add("pz-sliding"); let a=null;
  try{ a=m.animate([{transform:`translateX(${dir*100}%)`},{transform:"translateX(0)"}],T); ghost.firstChild.animate([{transform:"translateX(0)"},{transform:`translateX(${-dir*100}%)`}],Object.assign({fill:"forwards"},T)); }catch(e){}
  pzRun(()=>{ try{ if(a) a.cancel(); }catch(e){} ghost.remove(); H.classList.remove("pz-sliding"); },T.duration); }
function pzRingFly(src,from,to,D){ const f=src.cloneNode(true), k=from.width/to.width, dx=from.left-to.left, dy=from.top-to.top; f.classList.add("pz-flyring"); f.removeAttribute("data-fly"); f.style.cssText=`left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px`; $("#layout").appendChild(f);
  try{ f.animate([{transform:`translate(${dx}px,${dy}px) scale(${k})`},{transform:`translate(${dx*.18}px,${dy*.18}px) scale(1.2)`,offset:.68},{transform:"translate(0,0) scale(1)"}],{duration:D,easing:PZ_EASE}); }catch(e){} return f; }
// 卡片放大成详情页，圆环飞到顶部变大
function pzExpand(ghost,r0,ring0){ const m=$("#main"), ring=m.querySelector(".pz-gsum .pz-rr"); if(!ring){ pzSlide(ghost,1); return; }
  const D=DUR(3); m.classList.add("pz-exp"); $("#layout").appendChild(ghost); const mr=m.getBoundingClientRect(), r1=ring.getBoundingClientRect(), t=r0.top-mr.top, b=mr.height-(r0.bottom-mr.top), l=r0.left-mr.left, rr=mr.right-r0.right;
  let a=null; try{ a=m.animate([{clipPath:`inset(${t}px ${rr}px ${b}px ${l}px round 14px)`,opacity:.55},{clipPath:"inset(0px 0px 0px 0px round 0px)",opacity:1}],{duration:D,easing:PZ_EASE}); ghost.animate([{opacity:1},{opacity:0}],{duration:D*.6,fill:"forwards"}); }catch(e){}
  const f=pzRingFly(ring,ring0,r1,D); ring.style.visibility="hidden";
  pzRun(()=>{ try{ if(a) a.cancel(); }catch(e){} m.classList.remove("pz-exp"); ghost.remove(); f.remove(); ring.style.visibility=""; },D); }
// 返回时缩回列表原来的位置
function pzCollapse(ghost,gid,ring1){ const m=$("#main"), y=PZLIST&&PZLIST.id===gid?PZLIST.y:0; PZLIST=null; pageTo(y);
  const w=m.querySelector(`.pz-rw[data-id="${gid}"]`), ring=w&&w.querySelector(".pz-rr"); if(!ring){ pzSlide(ghost,-1); return; }
  if(w.getBoundingClientRect().bottom<70||w.getBoundingClientRect().top>innerHeight-100) w.scrollIntoView({block:"center"});
  const D=DUR(3), r0=w.getBoundingClientRect(), r=ring.getBoundingClientRect(); ghost.classList.add("pz-gcol"); $("#layout").appendChild(ghost); const W=ghost.clientWidth, H=ghost.clientHeight;
  try{ ghost.animate([{clipPath:"inset(0px 0px 0px 0px round 0px)",opacity:1},{clipPath:`inset(${r0.top}px ${W-r0.right}px ${H-r0.bottom}px ${r0.left}px round 14px)`,opacity:.2}],{duration:D,easing:PZ_EASE,fill:"forwards"}); m.animate([{opacity:.35},{opacity:1}],{duration:D}); }catch(e){}
  const f=pzRingFly(ring,ring1,r,D); ring.style.visibility="hidden";
  pzRun(()=>{ ghost.remove(); f.remove(); ring.style.visibility=""; },D); }
// 按＋时，＋直接涨大变成存钱窗口
function pzMorph(){ if(!pzMotion()) return; const m=$("#sheetRoot .modal"), p=$("#tabPlus .pz-pc"); if(!m||!p||!p.offsetWidth) return; m.classList.add("pz-morph"); const a=m.getBoundingClientRect(), b=p.getBoundingClientRect(); m.style.setProperty("--mx",(b.left+b.width/2-a.left).toFixed(1)+"px"); m.style.setProperty("--my",(b.top+b.height/2-a.top).toFixed(1)+"px"); }
/* 按压手感：一按就缩一下、边框发亮，放手弹回来。快速点一下也看得到 */
(()=>{ const SEL="button:not(.pz-hold),summary,a[href]"; let cur=null, t0=0, x0=0, y0=0;
  const off=()=>{ if(!cur) return; const b=cur; cur=null; setTimeout(()=>b.classList.remove("pz-pressed"),Math.max(0,90-(performance.now()-t0))); };
  document.addEventListener("pointerdown",e=>{ if(!isPh()) return; off(); const b=e.target.closest&&e.target.closest(SEL); if(!b||b.disabled) return; cur=b; t0=performance.now(); x0=e.clientX; y0=e.clientY; b.classList.add("pz-pressed"); },{capture:true,passive:true});
  document.addEventListener("pointermove",e=>{ if(cur&&Math.hypot(e.clientX-x0,e.clientY-y0)>12) off(); },{capture:true,passive:true});
  ["pointerup","pointercancel"].forEach(t=>document.addEventListener(t,off,{capture:true,passive:true}));
  addEventListener("scroll",off,{capture:true,passive:true}); })();
// 手机浏览器要手指放开之后才准播声音，所以第一次按任何东西时先把声音打开，第一次充能才听得到
// iPhone 切去别的 App、锁屏或来电之后，系统会把声音暂停；所以每次按都检查一次，暂停了就重新打开（不是只开第一次）
(()=>{ const un=()=>{ if(!sndOn()) return; if(AC&&AC.state==="running") return; acGet(); }; ["pointerup","touchend","click"].forEach(t=>addEventListener(t,un,{capture:true,passive:true})); })();

/* ================= 还债计划 =================
   顺序照理财九大阶梯：先存满救命的钱，再还清超过 8% 利息的债，从利息最高的开始。
   每月开销已经包含各笔月供，所以「多还的钱」就是每月盈余。计算假设利率不变、不再新增债务。 */
const DEBT_HI=8;
const DEBT_KINDS={card:{n:"信用卡",r:18},pl:{n:"Personal loan",r:10},bnpl:{n:"BNPL 分期",r:18},car:{n:"车贷",r:3},house:{n:"房贷",r:4},ptptn:{n:"PTPTN",r:1},other:{n:"其他贷款",r:""}};
const debtList=()=>Array.isArray(S.debts)?S.debts:[];
// 平息（flat rate）的 personal loan 不排进「多还高利息债」：利息借的时候已经算好，每月多还通常省不到利息
const isHi=d=>d.rate>DEBT_HI&&d.rt!=="flat";
// 平息换成真正的年利率（假设 5 年、每月固定还），只用来告诉用户
function flatEIR(f,yrs=5){ const n=yrs*12, pay=(1+f/100*yrs)/n; let lo=0, hi=.1; for(let i=0;i<60;i++){ const r=(lo+hi)/2, pv=pay*(1-Math.pow(1+r,-n))/r; if(pv>1) lo=r; else hi=r; } return Math.round(lo*1200*10)/10; }
const flatTip=d=>d.rt==="flat"&&d.rate>0?(e=>`合约 ${d.rate}% 平息 ≈ 真正利率大约 ${e}%${e>DEBT_HI?"，算高的。平息贷款每月多还，通常省不到利息。以后有一笔闲钱，可以问银行：一次过还清能少付多少利息（rebate），有没有罚款。":"。"}`)(flatEIR(d.rate)):"";
const liveDebts=()=>debtList().filter(d=>!d.paidAt);
const hiDebts=()=>liveDebts().filter(isHi).sort((a,b)=>b.rate-a.rate||a.bal-b.bal);
const loDebts=()=>liveDebts().filter(d=>!isHi(d)).sort((a,b)=>b.rate-a.rate);
// 已经还清、但还在这一轮计划里的月供，继续滚到下一笔
const rollM=()=>debtList().filter(d=>d.paidAt&&isHi(d)&&!d.won).reduce((a,d)=>a+d.min,0);
function syncDebtM(){ if(debtList().length) S.debt=Math.round(liveDebts().reduce((a,d)=>a+d.min,0)); }
// 有「救命的钱」目标就用目标的金额，全站「还差多少」只有一个数字；还没有目标才用建议金额
function efGapFor(inc,exp){ const L=GOALS.filter(g=>g.type==="emergency"&&g.status!=="paused"); if(L.length) return efFull()?0:L.reduce((a,g)=>a+Math.max(0,g.target-g.saved),0);
  return Math.max(0,exp*Math.min(efMonths(Object.assign({},S,{income:inc})),6)); }
function efLowTxt(){ const L=GOALS.filter(g=>g.type==="emergency"&&g.status!=="paused"), rec=S.expense*Math.min(efMonths(S),6); return L.length&&rec>0&&L.reduce((a,g)=>a+g.target,0)<rec-1?` Brader 建议存到 ${rm(rec)}，比你现在的目标多，可以在目标里改。`:""; }
const otherGoalsList=()=>activeSorted().filter(g=>g.type!=="emergency"&&g.saved<g.target&&stat(g).left>0);
const otherGoalsM=()=>otherGoalsList().reduce((a,g)=>{ const st=stat(g); return a+(st.budget||st.monthly); },0);
function debtFunds({inc=S.income,exp=S.expense,paused=false}={}){ const sur=inc>0?Math.max(0,inc-exp):0, goals=paused?0:otherGoalsM(); return {sur,goals,extra:Math.max(0,sur-goals),gap:inc>0?efGapFor(inc,exp):0}; }
// noRoll = 只付银行单上的最低还款，还清一笔之后不滚到下一笔。
// 信用卡的最低还款照银行的做法：当期余额（加了利息）的 5%，最少 RM50，所以余额越少、付得越少；其他贷款的月供固定
const cardMin=b=>Math.max(50,b*.05);
function simDebts(extra,gap,noRoll){
  const L=hiDebts().map(d=>({id:d.id,b:d.bal,r:d.rate/1200,m:d.min,c:d.kind==="card",n:null,i:0})), base=L.reduce((a,x)=>a+x.m,0)+(noRoll?0:rollM());
  let t=0, ef=gap, interest=0, efN=gap>0?null:0;
  while(L.some(x=>x.n==null)&&t<600){ t++;
    L.forEach(x=>{ if(x.n==null){ const it=x.b*x.r; x.b+=it; x.i+=it; x.lt=it; interest+=it; } });
    let bonus=noRoll?0:extra; if(ef>0){ const p=Math.min(ef,bonus); ef-=p; bonus-=p; if(ef<=.005&&efN==null) efN=t; }
    let pool=noRoll?L.filter(x=>x.n==null).reduce((a,x)=>a+(x.c?cardMin(x.b-x.lt):x.m),0):base+bonus;
    L.forEach(x=>{ if(x.n==null){ const p=Math.min(x.b,noRoll&&x.c?cardMin(x.b-x.lt):x.m); x.b-=p; pool-=p; if(t===1) x.first=(x.first||0)+p; } });
    if(!noRoll) for(const x of L){ if(pool<=.005) break; if(x.n==null&&x.b>.005){ const p=Math.min(x.b,pool); x.b-=p; pool-=p; if(t===1) x.first=(x.first||0)+p; } }
    L.forEach(x=>{ if(x.n==null&&x.b<=.005){ x.b=0; x.n=t; } });
  }
  const done=L.every(x=>x.n!=null);
  return {done,months:done?t:Infinity,interest,each:L,efN};
}
/* ================= 每个月的钱怎么分（目标互相影响） =================
   每个月的盈余照「先后顺序」分：排前面的先拿够每月要存的钱，后面的拿剩下的；分不够的会变晚（只显示，不会自己改目标）。
   一个目标存够了，它每月的钱先补给分不够的，剩下的加给排第一、还在存的那个（预告；真的「标记完成」或删除时才改，见 rollPlan）。
   多还高利息债：每月多还 debtXOf()（默认 12 个月还清）。排在它前面的救命的钱还没存满，这笔钱先放进救命的钱
   （Brader：先存满救命的钱，再还卡债）。有高利息债的时候，分完还剩的钱也拿去还债，不放长期投资。
   债还清了，它的钱回到分不够的目标，剩下的才放长期投资。没填收入：每个目标都当作分得到，只算「存完转下一个」。
   照计划的目标，每个月要多少会重新算（跟网页真的每个月重算一样）：前面少存了，后面就多要一点，前面的目标存完、钱空出来就补得回来；
   期限过了还没存够，就把剩下的当作「要」。自己定金额的、收到转来的钱的目标，每月金额固定不变。
   o: inc / exp 换收入开销；vis = 试排的先后；add + at = 试加一个新目标；skip = 当作没有这个目标；
      needOf = {id: 每月金额}（金额够了也照这个算）；debtX = 试另一个多还金额；months = 只算几个月 */
function debtStart(){ const L=hiDebts().map(d=>({id:d.id,b:d.bal,r:d.rate/1200,m:d.min,n:null,i:0})); return {L,base:L.reduce((a,x)=>a+x.m,0)+rollM(),interest:0}; }
function debtStep(D,t,bonus){ const L=D.L;
  L.forEach(x=>{ if(x.n==null){ const it=x.b*x.r; x.b+=it; x.i+=it; D.interest+=it; } });
  let pool=D.base+bonus;
  L.forEach(x=>{ if(x.n==null){ const p=Math.min(x.b,x.m); x.b-=p; pool-=p; if(t===1) x.first=(x.first||0)+p; } });
  for(const x of L){ if(pool<=.005) break; if(x.n==null&&x.b>.005){ const p=Math.min(x.b,pool); x.b-=p; pool-=p; if(t===1) x.first=(x.first||0)+p; } }
  L.forEach(x=>{ if(x.n==null&&x.b<=.005){ x.b=0; x.n=t; } });
  return L.every(x=>x.n!=null); }
// 默认每月多还多少：12 个月内还清所有高利息债（最低还款以外）；填了收入、盈余不够的话，最多用全部盈余（debtAuto12 = 不看盈余的数字）
function debtAuto(){ const a=debtAuto12(); if(!(S.income>0)) return a; return Math.min(a,Math.max(0,Math.floor(S.income-S.expense))); }
function debtAuto12(){ if(!hiDebts().length) return 0; const n=x=>simDebts(x,0).months; if(n(0)<=12) return 0;
  let lo=0, hi=Math.max(1,hiDebts().reduce((a,d)=>a+d.bal,0)); for(let i=0;i<40;i++){ const m=(lo+hi)/2; if(n(m)<=12) hi=m; else lo=m; } return Math.ceil(hi/10)*10; }
const debtXOf=()=>typeof S.debtX==="number"&&S.debtX>=0?S.debtX:debtAuto();
// 和下面逐月模拟同一个算法（同样的误差容许），照计划的目标才不会多出或少掉一个月
function reachN(T,b,p,r){ if(b>=T-.005) return 0; for(let n=1;n<=900;n++){ b=b*(1+r)+p; if(b>=T-.005) return n; } return Infinity; }
const ymPlus=(ym,n)=>{ const [y,m]=ym.split("-").map(Number), k=y*12+m-1+Math.round(n); return Math.floor(k/12)+"-"+pad(k%12+1); };
// 平常一个月存多少：最后一个月常常只差一点点，存完以后转出去的钱照平常的算（上个月的本月计划；没有记录就用原本的计划）。
// 救命的钱的本月计划可能包括先放进来的还债钱，那部分本来就要还回去，所以最多算原本的计划
function typM(g,s,need){ if(s.budget||s.left>=1) return need; const P=plainObj(S.mplan)&&plainObj(S.mplan.prev)&&plainObj(S.mplan.prev.by)?+S.mplan.prev.by[g.id]:NaN, t=P>=1?P:s.plan; return Math.max(need,g.type==="emergency"&&hiDebts().length?Math.min(t,s.plan):t); }
// 每月要的比全部盈余还多（差 1% 以上）：排第一也分不够，照分得到的钱算晚几个月
function sumLate(x,sur){ if(x.k!=="g") return; x.d=x.d0; if(x.fin===0||x.d>=1||x.s.budget||!(x.s.left>0)||!isFinite(sur)||x.want0-x.a0<1||x.want0-sur<Math.max(1,x.want0*.01)) return;
  const n=reachG(x.g,x.g.target,x.g.saved,Math.max(0,sur),x.s.r); x.d=isFinite(n)?Math.max(1,ymDiff(x.g.deadline,finYM(n))):Infinity; }
function flowSim(o={}){
  const inc=o.inc!=null?o.inc:S.income, exp=o.exp!=null?o.exp:S.expense, hasI=inc>0, sur=hasI?Math.max(0,inc-exp):Infinity;
  let ord=o.vis?mergeVis(o.vis):orderAll(); const add=o.add||null;
  if(add){ const vs=ord.filter(id=>id===DROW?debtRowOn():(GOALS.find(g=>g.id===id)||{}).status==="active");
    if(o.at==null||o.at>=vs.length) ord=ord.concat(add.id); else { ord=ord.slice(); ord.splice(ord.indexOf(vs[o.at]),0,add.id); } }
  const items=[];
  ord.forEach(id=>{
    if(id===DROW){ if(hasI&&hiDebts().length) items.push({k:"d",id,need:o.debtX!=null?o.debtX:debtXOf(),plus:0,fin:null,live0:true,a0:0,p0:0,D:debtStart()}); return; }
    const g=add&&id===add.id?add:GOALS.find(x=>x.id===id); if(!g||g.status!=="active"||id===o.skip) return;
    const s=stat(g); if(isExp(g,s)) return; // 过期的目标要先设新日期，不分钱
    const forced=!!o.needOf&&o.needOf[id]!=null, full=g.saved>=g.target&&!forced, need=forced?o.needOf[id]:full?0:planM(g,s);
    const P=paidSum(g); // 已经付出去的，不再算利息
    items.push({k:"g",id,g,s,P,bal:g.saved-P,T:g.target-P,r:s.r,need,typ:forced||full?need:typM(g,s,need),fix:forced||full||s.budget>0,plus:0,fin:full?0:null,live0:!full,a0:0,p0:0,want0:need,ser:[Math.min(g.saved,g.target)],
      base:full?0:reachN(g.target-P,g.saved-P,need,s.r), // 只靠利息就会存够的，每月要存 0
      due:!full&&!forced&&s.budget>0?s.left:null}); // 自己定金额的：准不准时照期限算（跟目标页「比期限早／晚」同一个算法）
  });
  const live=x=>x.fin==null, DI=items.find(x=>x.k==="d")||null, ev=[], TM=o.months||600;
  const pour=()=>{ let av=sur; const A=new Map(); items.forEach(x=>{ if(!live(x)) return; const a=Math.min(x.need+x.plus,av); av-=a; A.set(x.id,a); }); return {A,left:av}; };
  // x 存够了（或债还清了）：比一比少了它之后每个人多分到多少 = 补给分不够的；剩下的给排第一、还在存的（债还清的不给）
  const roll=(x,t,keep)=>{ const A=pour().A, freed=A.get(x.id)||0; x.fin=t; if(freed<.5) return; const B=pour().A; let abs=0; const fill=[];
    B.forEach((v,id)=>{ const d=v-(A.get(id)||0); if(d>=.5){ fill.push({id,amt:d}); abs+=d; } });
    const rest=Math.max(0,freed-abs), to=!keep&&rest>=.5?items.find(live)||null:null; if(to){ to.plus+=rest; to.fix=true; } // 收到转来的钱：每月金额从这个月起固定（跟 applyRoll 一样）
    ev.push({t,id:x.id,freed,fill,rest:to?rest:0,to:to?to.id:null,left:to?0:rest}); };
  // 第 n 个月每个目标要多少（typ = 平常一个月的金额；最后一个月常常只差一点点，转出去的钱照平常的算）
  const replan=n=>items.forEach(x=>{ if(x.k!=="g"||x.fix||!live(x)||x.bal>=x.T-.005) return; const l=x.s.left-(n-1); x.need=needN(x.T,x.bal,x.r,l); if(l>=1) x.typ=x.need; });
  let t=0, a1={A:new Map(),left:sur};
  // 还没有「救命的钱」目标（或暂停了）：跟以前一样，先把建议的救命钱存够，才开始多还债
  let vef=DI&&!GOALS.some(g=>g.type==="emergency"&&g.status!=="paused")&&!(add&&add.type==="emergency")?efGapFor(inc,exp):0;
  if(DI) DI.virt=vef>.005;
  while(t<TM&&items.some(live)){ t++; if(t>1) replan(t);
    const P=pour(); if(t===1) a1=P;
    const di=DI&&live(DI)?items.indexOf(DI):-1, efW=di>=0?items.find((x,i)=>i<di&&x.k==="g"&&live(x)&&x.g.type==="emergency")||null:null;
    let vrem=null; // 存够建议救命钱的那个月，多出来的当月就拿去还债
    if(di>=0&&vef>.005){ const v=(P.A.get(DI.id)||0)+(isFinite(P.left)?P.left:0), tk=Math.min(vef,v); vef-=tk; if(t===1) DI.vp0=tk; if(vef<=.005){ DI.vefN=t; vrem=v-tk; } else vrem=0; }
    const spare=di>=0&&isFinite(P.left)?P.left:0; // 有高利息债：分完还剩的也拿去还债（还在等救命的钱就先放进救命的钱）
    const done=[];
    items.forEach(x=>{ if(!live(x)) return; const a=P.A.get(x.id)||0;
      if(x.k==="g"){ let p=a; if(x===efW) p+=(P.A.get(DI.id)||0)+spare; if(t===1){ x.a0=a; x.p0=p; x.want0=x.need+x.plus; } x.bal=x.bal*(1+x.r)+p; x.ser.push(x.P+Math.min(x.T,x.bal)); if(x.bal>=x.T-.005) done.push(x); }
      else { const w=!!efW||vrem===0, p=efW?0:vrem!=null?vrem:a+spare; if(t===1){ x.a0=a; x.p0=p; x.spare0=w?0:spare; x.wait0=w; x.want0=x.need; } if(w) x.waitN=t; if(debtStep(x.D,t,p)) done.push(x); } });
    if(done.length){ replan(t+1); done.forEach(x=>{ if(x.k==="g") x.need=x.typ; }); done.forEach(x=>roll(x,t,x.k==="d")); }
  }
  items.forEach(x=>{ if(x.fin==null) x.fin=Infinity; if(x.k==="g"){ const b=x.due||x.base; x.d0=x.fin===Infinity?(isFinite(b)?Infinity:0):x.due?ymDiff(x.g.deadline,finYM(x.fin)):x.fin-b; sumLate(x,sur); } });
  return {hasI,sur,items,ev,DI,a1,left0:a1.left};
}
let FLOWC={k:null,v:null};
function flowNow(){ const k=snapState(); if(FLOWC.k!==k) FLOWC={k,v:flowSim()}; return FLOWC.v; }
const flowOf=id=>flowView().items.find(x=>x.id===id)||null; // 画面用的
// 画面用的分法：几时存完、会不会晚照现在算（flowNow）；「这个月分到多少」用月初定好的（mAlloc），整个网站只有一个数字
let FVC={k:null,v:null};
function flowView(){ const F=flowNow(), A=mAlloc().F, k=FLOWC.k+"|"+MALLOC.k; if(FVC.k===k) return FVC.v;
  const m=new Map(A.items.map(x=>[x.id,x])), items=F.items.map(x=>{ const y=m.get(x.id); return y?Object.assign({},x,{a0:y.a0,p0:y.p0,want0:y.want0,spare0:y.spare0,wait0:y.wait0,vp0:y.vp0}):Object.assign({},x); });
  items.forEach(x=>sumLate(x,F.sur));
  FVC={k,v:Object.assign({},F,{items,DI:items.find(x=>x.k==="d")||null,left0:A.left0,a1:A.a1})}; return FVC.v; }
/* ---- 这个月的钱怎么分：月初就定好，存钱不会让它跳 ----
   每个目标「这个月要多少」用这个月存钱之前的余额算（和「这个月要做的事」同一个算法），再照先后顺序分一次。
   share = 这个月分到多少（救命的钱包括先放进来的多还卡债的钱）；want = 要准时每月要多少；rest = 这个月还要存多少。
   没填收入：每个目标都分得到自己要的，跟以前一样。 */
let MALLOC={k:null,v:null};
function mAlloc(){ const k=snapState()+"|"+today().slice(0,7); if(MALLOC.k===k) return MALLOC.v;
  const needOf={}; GOALS.forEach(g=>{ if(g.status!=="active") return; const s=stat(g); if(isExp(g,s)) return; const z=g.saved>=g.target?ndGet(g):null; needOf[g.id]=z!=null?z:monthNeed(g,s).need; }); // 第 25 轮：这个月存满的，照月初记下的数字（别的目标分到的不会变）
  const F=flowSim({needOf,months:1}), by={}; F.items.forEach(x=>{ if(x.k==="g") by[x.id]={a0:x.a0,p0:x.p0,want:x.want0}; });
  MALLOC={k,v:{hasI:F.hasI,sur:F.sur,by,F,needOf}}; return MALLOC.v; }
function mInfo(g){ const s=stat(g), b=monthNeed(g,s), A=mAlloc(), x=A.by[g.id];
  // rest 取整到 RM1（跟画面上 rm() 一样）：首页大卡的合计 = 每一项加起来，不会差 RM1、RM3
  if(!x) return {share:b.need,want:b.need,got:b.got,rest:Math.max(0,Math.round(b.need-b.got)),under:false,park:0,s,hasI:A.hasI};
  const share=Math.round(x.p0), park=Math.max(0,Math.round(x.p0-x.a0));
  return {share,want:Math.round(x.want),got:b.got,rest:g.saved>=g.target?0:Math.max(0,Math.round(share-b.got)),under:A.hasI&&x.want-x.a0>=1,park,s,hasI:A.hasI}; }
// 显示用的状态只有三种说法：准时 / 会晚 / 这个月轮不到（已完成、暂停、金额够了、到期是目标本身的状态，照旧）。
// 填了收入：照「每个月的钱怎么分」来说；没填收入：照原本的计划比（落后 = 照原本的每月金额会晚）。
// 会晚的话 d = 晚几个月（算得出来才有），when = 预计哪个月存够；目标页的「预计完成」用同一个数，两边不会打架。
// 每月金额是自己定的、分得到全部，还是赶不上期限：是自己定的金额太少，不是先后顺序
const ownLow=x=>!!x&&x.k==="g"&&x.s.budget>0&&x.want0-x.a0<.5&&lateOf(x)>=1;
const behindS=s=>!!s.stale&&!s.budget&&s.monthly-s.plan>=Math.max(50,s.plan*.05); // 一个多月没存，每月要存的钱变多了
const restartG=g=>{ g.log.forEach(l=>{ l.base=true; }); g.start=today(); g.startAmt=g.saved; }; // 从今天重新算
function stv(g,s,F){ s=s||stat(g); const st=s.st;
  if(g.status!=="active"||g.saved>=g.target||s.left<=0) return st;
  F=F||flowView();
  const behind=behindS(s);
  const x=F.items.find(y=>y.id===g.id), own=ownLow(x)?{own:1}:{};
  // 太久没记一笔（每月要存的钱变多了）：状态照算，另外加一个提醒 rem（画在状态牌旁边，不占状态的位置）
  const R0=behind?{rem:1}:{};
  if(!F.hasI&&!own.own) return st.c==="good"||s.budget>0&&!!x&&!(lateOf(x)>=1)?{c:"good",t:"准时",...(behind?{behind:1}:{}),...R0}:{c:st.c==="bad"?"bad":"warn",t:"会晚",behind:1,...R0};
  if(!x) return {c:"good",t:"准时",...R0};
  const d=lateOf(x), under=x.want0-x.a0>=1, none=x.p0<1&&x.want0>=1;
  if(d===Infinity) return {c:"bad",t:"会晚 · 存不够",d:Infinity,...own,...R0};
  if(d>=1) return {c:"warn",t:"会晚 "+durTxt(d),d,when:flowWhen(x),...own,...R0};
  if(none) return {c:"queue",t:"这个月轮不到",...R0};
  // 照先后顺序会提早、或这个月分得少但后面会补上：都是准时（前面的存完，钱会转过来）
  if(d<=-1||under) return {c:"good",t:"准时",...R0};
  return {c:"good",t:"准时",...(behind?{behind:1}:{}),...R0}; }
// 状态牌 + 「该记一笔了」小提醒（灰色小点 + 小字，在状态牌旁边）
const remTag=v=>v&&v.rem?'<span class="remind">该记一笔了</span>':"";
const pillC=v=>v.c+(v.c==="bad"&&v.d===Infinity?" lt":""); // 第 23 轮：会晚 · 存不够用琥珀色
const stTag=v=>v.rem?`<span class="stw"><span class="pill ${pillC(v)}">${v.t}</span>${remTag(v)}</span>`:`<span class="pill ${pillC(v)}">${v.t}</span>`;
// 最后一次记一笔的日期（没有记录就是开始的日期）
const NOTEW={"对账补记":"对账时记的","对账调整":"改了金额","补记":"回来记的","对余额补记":"对余额时记的"};
const noteW=n=>NOTEW[n]||n||"";
const lastRecD=g=>(g.log||[]).reduce((a,l)=>l.d>a?l.d:a,"")||g.start;
// 字的颜色：准时、这个月轮不到 = 青绿；该记一笔了 = 灰；会晚 = 琥珀
const stCls=v=>v.c==="good"||v.c==="queue"?"gd":v.c==="stale"?"dim":"wn";
// 会晚（进度条、进度环改琥珀色）
const isLateV=v=>!!v&&(v.c==="warn"||v.c==="bad");
// 这个月分不到钱的时候怎么说：会晚就说清楚会晚多久
const qTxt=v=>v&&v.d===Infinity?"这个月轮不到它，照现在存不够":v&&v.d>=1?`这个月轮不到它，所以会晚 ${durTxt(v.d)}`:"这个月轮不到";
const stvPill=(g,s,F)=>stTag(stv(g,s,F));
// 前面少存了，每月要存的钱会比原本计划多（只说明，不骂人）
const catchTxt=(g,s)=>!s.budget&&g.status==="active"&&g.saved<g.target&&s.left>0&&s.monthly-s.plan>=Math.max(50,s.plan*.05)?`比原本计划每月多 ${rm(s.monthly-s.plan)}，因为前面少存了一些`:"";
// 预计哪个月存够：照计划（没有自己定金额）跟期限走，和目标页面同一个算法
const flowWhen=x=>!x||!isFinite(x.fin)?null:x.k==="d"?finYM(x.fin):!x.s.budget&&x.s.left>0?ymPlus(x.g.deadline,x.d):finYM(x.fin);
const lateOf=x=>!x||x.k!=="g"||x.fin===0?0:x.d;
function lateTag(x,on){ const d=lateOf(x); return d===Infinity?'<span class="pill bad lt">会晚 · 存不够</span>':d>=1?`<span class="pill warn">会晚 ${durTxt(d)}</span>`:on?(x&&x.k==="g"&&x.p0<1&&x.want0>=1?'<span class="pill queue">这个月轮不到</span>':'<span class="pill good">准时</span>'):""; }
const itemName=id=>id===DROW?"多还高利息债":"「"+((GOALS.find(g=>g.id===id)||{}).name||"新目标")+"」";
// 「标记完成」或删除 g：它每月的钱要去哪里。只算不改；applyRoll 才改
function rollPlan(g){
  if(!g||g.status!=="active") return null; const s=stat(g); if(isExp(g,s)) return null;
  // 每月的钱：自己定的金额；不然是这个月开始时每月要存的钱（最后一个月照平常的算，见 typM）；上个月以前就存满了，用当初计划的每月金额
  const got=monthIn(g), nd=s.budget||(g.saved-got<g.target?needG(g,Math.max(0,g.saved-got),s.r,s.left):s.plan), m=Math.round(typM(g,s,nd)), usual=m>Math.round(nd);
  if(!(m>=1)) return null;
  // 其他目标用「本月计划」同一套金额（mAlloc），空出来、补给别人的数字才会跟画面上的一样
  const A=mAlloc(), need0=Object.assign({},A.needOf); delete need0[g.id];
  const F=flowSim({needOf:Object.assign({},need0,{[g.id]:m}),months:1}), x=F.items.find(y=>y.id===g.id); if(!x) return null;
  const freed=x.a0; if(freed<1) return null;
  const G=flowSim({skip:g.id,needOf:need0,months:1}); let abs=0; const fill=[];
  G.items.forEach(y=>{ const y0=F.items.find(z=>z.id===y.id), d=y.a0-(y0?y0.a0:0); if(d>=.5){ fill.push({id:y.id,amt:Math.round(d)}); abs+=d; } });
  const rest=Math.round(Math.max(0,freed-abs)), to=rest>=1?G.items.find(y=>y.live0)||null:null;
  return {id:g.id,m:Math.round(freed),usual,park:Math.max(0,Math.round(x.p0-x.a0)),fill,rest:to?rest:0,to:to?{id:to.id,k:to.k}:null,left:to?0:rest};
}
// 回传改了什么（was → now），存进完成的目标（g.roll）；移回进行中时 unRoll 照这个收回来
function applyRoll(R){ if(!R||!R.to) return null;
  if(R.to.k==="d"){ const was=typeof S.debtX==="number"?S.debtX:null; S.debtX=Math.round(debtXOf()+R.rest); return {to:R.to,rest:R.rest,was,now:S.debtX}; }
  const tg=GOALS.find(x=>x.id===R.to.id); if(!tg) return null; const was=tg.budget||0; tg.budget=Math.round(planM(tg,stat(tg))+R.rest); return {to:R.to,rest:R.rest,was,now:tg.budget}; }
// 完成时转出去的每月金额收回来（之后又自己改过的，就只扣回转过去的那部分）。回传收回给了谁
function unRoll(g){ const R=g.roll; delete g.roll; if(!R||!R.to) return "";
  if(R.to.k==="d"){ if(S.debtX===R.now){ if(R.was==null) delete S.debtX; else S.debtX=R.was; } else if(typeof S.debtX==="number") S.debtX=Math.max(0,Math.round(S.debtX-R.rest)); return itemName(DROW); }
  const tg=GOALS.find(x=>x.id===R.to.id); if(!tg) return "";
  if((tg.budget||0)===R.now) tg.budget=R.was||0; else if(tg.budget>0) tg.budget=Math.max(0,Math.round(tg.budget-R.rest));
  return itemName(tg.id); }
// F0 = 改之前的 flow（目标还在）；F1 = 改之后
function rollTxt(R,F0,F1){ if(!R) return "";
  const f0=id=>F0.items.find(y=>y.id===id), f1=id=>F1.items.find(y=>y.id===id), parts=R.fill.map(f=>{ const a=f0(f.id), b=f1(f.id), fixed=a&&b&&a.k==="g"&&lateOf(a)>=1&&!(lateOf(b)>=1); return `${rm(f.amt)} 补给${itemName(f.id)}${fixed?"，回到准时":""}`; });
  if(R.to){ const a=f0(R.to.id), b=f1(R.to.id), e=a&&b&&isFinite(a.k==="g"?a.base:a.fin)&&isFinite(b.fin)?(a.k==="g"?a.base:a.fin)-b.fin:0;
    parts.push(`${rm(R.rest)} 转去${itemName(R.to.id)}${e>=1?`，早 ${durTxt(e)}${R.to.k==="d"?"还清":"存够"}`:""}`); }
  else if(R.left) parts.push(`${rm(R.left)} 可以放进长期投资`);
  if(R.park>=1) parts.push(`${rm(R.park)} 本来就是多还债的钱，回去多还高利息债`); // 本月计划里先放进救命的钱的还债钱
  return `${R.usual?"每月":"本月计划"}的 ${rm(R.m+(R.park||0))} 空出来：${parts.join("；")}`; }
function planDebt(o){ o=o||{};
  if(o.paused||!((o.inc!=null?o.inc:S.income)>0)){ const f=debtFunds(o), p=simDebts(f.extra,f.gap); return Object.assign(p,f); } // 暂停其他目标（全部盈余拿去还）、没填收入：照旧
  const F=o.inc!=null||o.exp!=null?flowSim({inc:o.inc,exp:o.exp}):flowNow(), D=F.DI, sur=F.sur;
  if(!D) return {done:true,months:0,interest:0,each:[],efN:0,sur,goals:0,extra:0,gap:0};
  const ef=D.wait0?F.items.find(x=>x.k==="g"&&x.g.type==="emergency"&&x.live0&&F.items.indexOf(x)<F.items.indexOf(D)):null;
  const goals=F.items.filter(x=>x.k==="g"&&x.g.type!=="emergency").reduce((a,x)=>a+x.a0,0);
  return {done:isFinite(D.fin),months:D.fin,interest:D.D.interest,each:D.D.L,efN:ef&&isFinite(ef.fin)?ef.fin:D.virt?(D.vefN||null):null,efWhen:ef&&isFinite(ef.fin)?flowWhen(ef):null,sur,goals,extra:D.p0,gap:D.wait0?efGapFor(o.inc!=null?o.inc:S.income,o.exp!=null?o.exp:S.expense):0,wait:D.wait0,flow:F};
}
function rebaseDebt(){ const p=planDebt(); S.debtBase=p.done?addMonthsYM(p.months):null; }
const ymGap=(a,b)=>{ const [x,y]=a.split("-").map(Number), [u,v]=b.split("-").map(Number); return (x*12+y)-(u*12+v); };

// 这个月的账单还没更新：「更新账单」按钮旁边一个小点（读屏念「这个月的账单还没更新」）
const updDot=()=>S.debtUpd&&S.debtUpd.slice(0,7)===today().slice(0,7)?"":'<i class="udot" aria-hidden="true"></i><span class="vh">（这个月的账单还没更新）</span>';
function renderDebt(){
  const hi=hiDebts(), lo=loDebts(), paid=debtList().filter(d=>d.paidAt).sort((a,b)=>b.paidAt.localeCompare(a.paidAt));
  const head=`<div class="phead"><div><h1>还债</h1><div class="meta"><span>先存满救命的钱，再还清超过 ${DEBT_HI}% 利息的债</span></div></div>
    <div class="acts">${hi.length||lo.length?`<button class="btn ghost" type="button" id="dAdd">${svgI("plus")}新增一笔债</button>`:""}</div></div>`;
  const paidHTML=paid.length?`<section class="card mt todo"><div class="chead"><div><h2>已经还清</h2></div></div>${paid.map(d=>`<div class="td-row td-ok"><span class="td-ic" aria-hidden="true">${svgI("check")}</span><div class="td-main"><b>${esc(d.name)}</b><span class="d">${d.paidAt} 还清 · 原本还欠 ${rm(d.startBal)}</span></div><button class="linkbtn ddel" type="button" data-ddel="${esc(d.id)}">删除</button></div>`).join("")}</section>`:"";
  if(!hi.length&&!lo.length){
    $("#main").innerHTML=head+`${!paid.length&&OB.noDebt?`<section class="card dnone" id="dEmpty"><span class="dn-ok" aria-hidden="true">${svgI("check")}</span><b>没有债，很好</b><button class="linkbtn" type="button" id="dAdd">新增一笔债</button></section>`
      :`<section class="card empty eempty" id="dEmpty">${emptyArt("debt")}<h2>${paid.length?"现在没有要还的债":"把所有的债列出来"}</h2><p>${paid.length?"做得好。有新的贷款再加进来。":"信用卡、personal loan、BNPL、车贷、房贷、PTPTN 都可以填。会帮你排好先还哪一笔，算出几时变 RM0。"}</p><div class="e-btns"><button class="btn pri" type="button" id="dAdd">${svgI("plus")}新增一笔债</button>${paid.length?"":`<button class="btn ghost" type="button" id="dNone">我没有债</button>`}</div></section>`}${paidHTML}`;
    bindDebt(); return; }
  const p=planDebt(), only=simDebts(0,0,true), sum=hi.reduce((a,d)=>a+d.bal,0), eta=p.done?addMonthsYM(p.months):null, etaL=p.done?finYM(p.months):null, each=Object.fromEntries(p.each.map(x=>[x.id,x]));
  const save1=only.done&&p.done?Math.max(0,only.interest-p.interest):null, paus=otherGoalsList(), noInc=!(S.income>0), alerts=[], pzL=[];
  // 只付银行单上的最低还款要多久、多少利息；最大的秘诀是每月固定付一样多
  const hasCard=hi.some(d=>d.kind==="card"), roundI=v=>rm(Math.round(v/10)*10);
  const alert=(tone,ic,t,d,b,id)=>`<div class="next ${tone} dalert"><div class="t"><span class="ic">${svgI(ic)}</span><div><b>${t}</b><span>${d}</span></div></div>${b?`<button class="btn ghost sm" type="button" id="${id}">${b}</button>`:""}</div>`;
  if(hi.length){
    if(noInc) alerts.push(alert("info","user","先填收入和开销","填了才知道每月可以多还多少，现在只照最低还款算。","帮我算开销","dSpend"));
    else if(!p.done) alerts.push(alert("warn","alert","现在的还款追不上利息","你现在每个月的盈余，连利息都还不够。还不起的话，先探索分期：转 installment 或 balance transfer；真的逼不得已，才找 AKPK。","帮我算开销","dSpend"));
    let efA=null, pzA=null; // 救命的钱 + 一键暂停：两个都有的时候合成一个横幅，不要一开头叠两个
    if(!noInc&&p.gap>0) efA=["info","shield","救命的钱还差 "+rm(p.gap),`先存满它，这些债暂时每月照付 ${rm(hi.reduce((a,d)=>a+d.min,0))}，不要跟着银行单上的最低还款越付越少。不然一有紧急状况又要刷卡应急，回到原点。${efLowTxt()}${p.efWhen?` 照现在的盈余，预计 ${ymLabel(p.efWhen)} 存满。`:p.efN?` 照现在的盈余，大约 ${durTxt(p.efN)}存满。`:""}`,GOALS.some(g=>g.type==="emergency"&&g.status!=="paused")?"查看":"建立救命的钱","dEF"];
    if(!noInc&&paus.length){ const q=planDebt({paused:true}), early=p.done&&q.done?p.months-q.months:null, less=p.done&&q.done?p.interest-q.interest:0;
      const pm=paus.reduce((a,g)=>a+mInfo(g).share,0); // 跟目标页「本月计划」同一个数字
      if((!p.done&&q.done)||early>=1||less>=1) pzA=["warn","pause",`暂停 ${paus.length} 个其他目标，先还债`,`${esc(paus.map(g=>g.name).slice(0,3).join("、"))}${paus.length>3?" 等":""}这个月的本月计划一共 ${rm(pm)}。${early>=1?`暂停后可以早 ${durTxt(early)}还清，少付 ${rm(less)} 利息。`:p.done&&pm>=1?`暂停后每月可以多还 ${rm(pm)}，少付 ${rm(less)} 利息。`:p.done?`暂停后少付 ${rm(less)} 利息。`:`暂停后，${durTxt(q.months)}就能还清。`}`,"一键暂停","dPause",less]; PZ_LAST=pzA; pzL.push(early>=1?`早 ${durTxt(early)}还清${less>=1?`，少付 ${rm(less)} 利息`:""}`:less>=1?`少付 ${rm(less)} 利息`:!p.done&&q.done?`${durTxt(q.months)}就能还清`:""); }
    // 救命的钱还没存满：一句话 + 两个按钮，其他数字收进「为什么？」
    if(efA){ const hm=hi.reduce((a,d)=>a+d.min,0), when=p.efWhen?`，约 <span class="nob">${ymLabel(p.efWhen)}</span>`:p.efN?`，大约 <span class="nob">${durTxt(p.efN)}</span>`:"";
      alerts.push(`<div class="next info dalert dshort" id="dBan"><div class="t"><span class="ic">${svgI("shield")}</span><div><b>先存满救命的钱（还差 ${rm(p.gap)}${when}），这段时间${hasCard?"信用卡":"这些债"}每月照付 ${rm(hm)}。</b>`
        +`<div class="dwhy" id="dWhyBox" hidden><p>为什么先存救命的钱：不然一有紧急状况又要刷卡应急，回到原点。所以这段时间每月照付 ${rm(hm)}，不要跟着银行单上的最低还款越付越少。${efLowTxt()}</p>${pzA?`<p>也可以${pzA[2]}：${pzA[3]}</p>`:""}<p><button class="linkbtn" type="button" id="dEF">${efA[4]==="查看"?"看救命的钱":efA[4]} ›</button></p></div></div></div>`
        +`<div class="dbtns"><button class="btn ghost sm" type="button" id="dWhy" aria-expanded="false" aria-controls="dWhyBox">为什么？</button></div></div>`); }
    
  }
  // 第 25 轮 R：大卡下面一行「暂停其他目标」+ 大卡里「每月多还 RMx ›」，两个最有用的动作都不用先展开
  const pzH=pzL.length?`<div class="rtip dpz" id="dPzLine"><span class="hb-ic" aria-hidden="true">${svgI("pause")}</span><span class="hb-t"><b>暂停 ${paus.length} 个其他目标，先还债</b><span class="d">${pzL[0]?pzL[0]+"。":""}存了的钱不会动。</span></span><button class="btn ghost sm" type="button" id="dPause">一键暂停</button></div>`:"";
  const dxI=hi.length&&debtRowOn()?flowView().DI:null, dxB=dxI?`<button class="linkbtn hflow dxbtn" type="button" id="dX2">每月多还 ${rm(dxI.need)} ›</button>`:"";
  const upd=S.debtUpd&&S.debtUpd.slice(0,7)===today().slice(0,7);
  let pace="";
  if(hi.length&&eta&&S.debtBase&&debtList().some(d=>d.log&&d.log.length)){ const g=ymGap(S.debtBase,eta); pace=g>=1?`<span class="pill good">比计划早 ${durTxt(g)}</span>`:g<=-1?`<span class="pill warn">比计划晚 ${durTxt(-g)}</span>`:`<span class="pill good">照计划进行</span>`; }
  const top0=hi[0], first0=top0&&each[top0.id]?each[top0.id].first||top0.min:0;
  const hero=hi.length?`<section class="card pz-hero pz-dh ddh mt" id="dHero"><h2 class="vh">高利息债</h2><div class="pz-hl"><b class="pz-dn"><span class="vh">现在先还：</span>${esc(top0.name)} <span class="pill warn">${top0.rate}%</span></b><span class="pz-l" style="margin-top:12px">这个月还</span><b class="pz-big" id="pzPay">${rmBig(first0)}</b><button class="btn pri lg pz-cta ddh-cta" type="button" id="dUpd">更新账单${updDot()}</button>${dxB}</div><div class="ddh-r">${debtPathsHTML(p,only,etaL,save1,hasCard,pace)}</div></section>`
    :`<section class="card mt dnohi" id="dHero"><p style="margin:0">没有超过 ${DEBT_HI}% 利息的债。下面这些照常付月供就好，不用急着提前还。</p><button class="btn pri pz-cta ddh-cta" type="button" id="dUpd">更新账单${updDot()}</button></section>`;
  const row=(d,i)=>{ const x=each[d.id], pay=x&&x.first!=null?x.first:d.min, pc=Math.max(0,Math.min(100,(1-d.bal/Math.max(1,d.startBal))*100));
    return `<div class="td-row drow" data-debt="${esc(d.id)}"><span class="td-ic drank" aria-hidden="true">${i+1}</span><div class="td-main"><b>${esc(d.name)} <span class="pill warn">${d.rate}%</span>${i===0?' <span class="pill navy">先还这一笔</span>':""}</b>
      <span class="d">还欠 ${rm(d.bal)}${i===0&&hi.length===1?"":` · 这个月还 ${rm(pay)}${x&&x.n!=null?` · 预计 ${ymLabel(finYM(x.n))} 还清`:""}`}</span><span class="bar"><i style="width:${pc.toFixed(1)}%"></i></span></div>
      <div class="dbtns"><button class="btn ghost sm" type="button" data-dedit="${esc(d.id)}">修改</button><button class="linkbtn ddel" type="button" data-ddel="${esc(d.id)}">删除</button></div></div>`; };
  const loRow=d=>`<div class="td-row drow" data-debt="${esc(d.id)}"><span class="td-ic" aria-hidden="true">${svgI("clock")}</span><div class="td-main"><b>${esc(d.name)} <span class="pill paused">${d.rate}%${d.rt==="flat"?" 平息":""}</span></b><span class="d">还欠 ${rm(d.bal)} · 每月照常付 ${rm(d.min)}</span>${flatTip(d)?`<span class="d" data-flat>${esc(flatTip(d))}</span>`:""}</div>
      <div class="dbtns"><button class="btn ghost sm" type="button" data-dedit="${esc(d.id)}">修改</button><button class="linkbtn ddel" type="button" data-ddel="${esc(d.id)}">删除</button></div></div>`;
  const minSum=liveDebts().reduce((a,d)=>a+d.min,0), lowExp=S.income>0&&S.expense<minSum;
  // 第 18 轮：提醒、排第几、为什么，全部收进大卡下面一行小字（id="dMore"，点了展开）；「计算假设…」那句也收进去（开销比月供少的提醒照旧放外面）
  const lead=!hi.length?null:noInc?["info","user","先填收入和开销"]:!p.done?["warn","alert","现在的还款追不上利息"]:p.gap>0?["info","shield","先存满救命的钱"]:alerts.length?["warn","pause",`暂停 ${paus.length} 个其他目标，先还债`]:null;
  const rk=hi.length?dxRank():null, dx=hi.length?dxLine():"", dwhy=hi.length?debtWhyHTML(p,etaL,hasCard):"", note0="计算假设利率不变、不再新增债务，实际以银行账单为准。";
  const dmS=[lead?`<span class="dm-l ${lead[0]}">${svgI(lead[1])}${lead[2]}</span>`:"",rk?`<span class="nw">多还债排第 ${rk.i+1}${rk.i?`（前面 ${rk.i} 个先分钱）`:"（最先分钱）"}</span>`:""].filter(Boolean);
  const more=alerts.length||dx||dwhy?`<details class="dmore" id="dMore"${DMORE?" open":""}><summary><span class="dm-s">${dmS.length?dmS.join('<span class="dm-dot" aria-hidden="true">·</span>'):"看细节"}</span><span class="dm-c">${DMORE?"收起":"展开"}</span></summary><div class="dm-b">${alerts.join("")}${dx}${dwhy}${lowExp?"":`<p class="note dm-note">${note0}</p>`}</div></details>`:"";
  const noteH=more&&!lowExp?"":`<p class="note">${lowExp?`<span class="wn">你填的每月开销比这些月供（${rm(minSum)}）还少，记得把月供算进开销。</span> `:""}${note0}</p>`;
  if(isPh()){ const top=hi[0], first=top&&each[top.id]?each[top.id].first||top.min:0, sh=(d,i)=>`<button class="pz-li drow" type="button" data-debt="${esc(d.id)}" data-dopen="${esc(d.id)}">${i!=null?`<span class="td-ic drank" aria-hidden="true">${i+1}</span>`:`<span class="td-ic" aria-hidden="true">${svgI("clock")}</span>`}<span class="pz-lt"><b>${esc(d.name)} <span class="pill ${i!=null?"warn":"paused"}">${d.rate}%${d.rt==="flat"?" 平息":""}</span></b>${i===0&&hi.length===1&&!flatTip(d)?"":"<small>"}${i===0&&hi.length===1?"":i!=null&&each[d.id]&&each[d.id].n!=null?`预计 ${ymLabel(finYM(each[d.id].n))} 还清`:`每月 ${rm(d.min)}`}${flatTip(d)?`<br><span data-flat>${esc(flatTip(d))}</span>`:""}${i===0&&hi.length===1&&!flatTip(d)?"":"</small>"}</span><b class="pz-amt">${rmH(d.bal)}</b></button>`;
    $("#main").innerHTML=`<h1 class="vh">还债</h1>`+(top?`<section class="card pz-hero pz-dh" id="dHero"><div class="pz-hl"><b class="pz-dn"><span class="vh">现在先还：</span>${esc(top.name)} <span class="pill warn">${top.rate}%</span></b><span class="pz-l" style="margin-top:10px">这个月还</span><b class="pz-big" id="pzPay">${rmBig(first)}</b>${debtPathsHTML(p,only,etaL,save1,hasCard,pace)}</div><button class="btn pri lg pz-cta" type="button" id="dUpd">更新账单${updDot()}</button>${dxB}</section>`
      :`<section class="card" id="dHero"><p style="margin:0 0 12px">没有超过 ${DEBT_HI}% 利息的债。下面这些照常付月供就好，不用急着提前还。</p><button class="btn pri lg pz-cta" type="button" id="dUpd">更新账单${updDot()}</button></section>`)+pzH+more+
      (hi.length?`<section class="card mt pz-list" id="dHi"><div class="chead"><div><h2>还款顺序</h2></div></div>${hi.map((d,i)=>sh(d,i)).join("")}</section>`:"")+
      (lo.length?`<section class="card mt pz-list" id="dLo"><div class="chead"><div><h2>照常付月供</h2></div></div>${lo.map(d=>sh(d)).join("")}</section>`:"")+
      askHint("card")+`<button class="btn ghost lg pz-cta mt" type="button" id="dAdd">${svgI("plus")}新增一笔债</button>`+(paid.length?`<details class="sec mt" id="dPaid"><summary>已经还清<span class="hint">${paid.length} 笔</span></summary><div class="body">${paidHTML}</div></details>`:"")+
      noteH;
    bindDebt(); return; }
  $("#main").innerHTML=head+hero+pzH+more+askHint("card")+
    (hi.length?`<section class="card mt todo" id="dHi"><div class="chead"><div><h2>还款顺序</h2><p class="sub">利息最高的先还，其他的先付最低还款${hi.length>1?` · 一共还欠 ${rm(sum)}`:""}</p></div></div>${hi.map(row).join("")}</section>`:"")+
    (lo.length?`<section class="card mt todo" id="dLo"><div class="chead"><div><h2>照常付月供</h2><p class="sub">${DEBT_HI}% 或以下，不用急着提前还</p></div></div>${lo.map(loRow).join("")}</section>`:"")+paidHTML+
    noteH;
  bindDebt();
}
// 第 15 轮：还债大卡的「两条路」。p = planDebt()、only = simDebts(0,0,true)、etaL = finYM(p.months)、save1 = 少付的利息（都是 renderDebt 算好的）
function debtPathsHTML(p,only,etaL,save1,hasCard,pace){
  if(!p.done||!etaL) return `<p class="dp-sum dp-no">照现在的还款还不清，要先增加每月还款。</p>`;
  const pn=Math.max(1,Math.ceil(p.months-1e-9)), oY=only.done?finYM(only.months):null, max=Math.max(pn,only.done?only.months:pn), roundI=v=>rm(Math.round(v/10)*10);
  const wP=Math.max(3,pn/max*100), wO=only.done?Math.max(3,only.months/max*100):100, early=oY?ymGap(oY,etaL):0;
  const sumT=!only.done?`只付最低还款永远还不完；照计划 <b class="nw">${durTxt(pn)}</b> 就还清`
    :early>=1?`早 <b class="nw">${durTxt(early)}</b> 还清${save1>=1?`，少付 <b class="nw">${rm(save1)}</b> 利息`:""}`
    :save1>=1?`少付 <b class="nw">${rm(save1)}</b> 利息`:"现在跟只付最低还款差不多。每月多还一点，就能早点还清。";
  return `<div class="dpaths" role="group" aria-label="两种还法比一比">
    <div class="dp" id="dPlan"><div class="dp-h"><b>照你的计划</b>${pace?" "+pace:""}<span class="dp-r">${ymLabel(etaL)} 还清</span></div><div class="dp-bar" aria-hidden="true"><i style="width:${wP.toFixed(1)}%"></i></div><small>${durTxt(pn)} · 利息 ${rm(p.interest)}</small></div>
    <div class="dp dp-min" id="dMin"><div class="dp-h"><b>只付最低还款</b><span class="dp-r">${oY?ymLabel(oY):"还不完"}</span></div><div class="dp-bar" aria-hidden="true"><i style="width:${wO.toFixed(1)}%"></i></div><small>${only.done?`大约 ${durTxt(only.months)} · 利息约 ${roundI(only.interest)}`:"利息越滚越多，永远还不完"}</small></div>
    <p class="dp-sum">${sumT}</p></div>`; }
// 第 18 轮：「为什么照计划会早还清」（秘诀）放在大卡下面展开的地方
function debtWhyHTML(p,etaL,hasCard){ if(!p.done||!etaL) return "";
  const why=`${hasCard?"信用卡的最低还款是欠款的 5%（最少 RM50），欠得越少付得越少，所以只付最低还款要还很久。<b>秘诀：每个月固定付一样多，不要跟着最低还款越付越少。</b>":"只付最低还款，每个月的钱大部分拿去付利息。"}照计划每个月多还的钱，先还利息最高的那一笔，所以早还清、少付利息。`;
  return `<div class="dm-why"><button class="linkbtn dp-why" type="button" id="dpWhy" aria-expanded="false" aria-controls="dpWhyBox">为什么照计划会早还清？</button><p class="dp-wbox" id="dpWhyBox" hidden>${why}</p></div>`; }
// 多还高利息债在先后顺序里排第几（跟 dxLine 同一个来源）
function dxRank(){ if(!debtRowOn()) return null; const F=flowView(), vis=visOrder(), i=vis.indexOf(DROW); return F.DI&&i>=0?{i,n:vis.length}:null; }
let DMORE=false; // 还债页下面那一行有没有打开（重画页面时照旧）
// 多还高利息债在先后顺序里排第几、每月多还多少
function dxLine(){ if(!debtRowOn()) return ""; const F=flowView(), x=F.DI, vis=visOrder(), i=vis.indexOf(DROW); if(!x) return "";
  return `<p class="sub dxline" id="dxLine">多还高利息债在存钱的先后顺序排第 ${i+1}（共 ${vis.length} 个）：每个月剩的钱，排前面的先分到。最低还款以外每月多还 <b>${rm(x.need)}</b>${x.wait0?"，救命的钱存满后才开始":x.want0-x.a0>=.5?`，<span class="wn">这个月只分到 ${rm(x.a0)}</span>`:""}${x.spare0>=1?`；分完剩下的 ${rm(x.spare0)} 也拿来还`:""}。 <button class="linkbtn" type="button" id="dX">改每月多还多少</button> · <button class="linkbtn" type="button" id="dOrd">排先后</button></p>`; }
// 问 Brader 不常驻：在用得到的地方给一个入口（还债页：先还债还是先存钱？我的目标：先存哪一个？）
const askHint=id=>{ const q=ASK.find(x=>x.id===id); return q?`<p class="askhint"><button class="linkbtn" type="button" data-askq="${esc(id)}">${svgI("chat")}${esc(q.q)} 问 Brader ›</button></p>`:""; };
const bindAskHint=()=>$("#main").querySelectorAll("[data-askq]").forEach(b=>b.onclick=()=>go("ask",b.dataset.askq));
function bindDebt(){ const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; }; bindAskHint();
  on("#dAdd",()=>openDebtForm()); on("#dUpd",openDebtUpdate); on("#dNone",()=>{ obSet("noDebt",1); render(); const a=$("#dAdd"); if(a) a.focus({preventScroll:true}); }); on("#dX",openDebtX); on("#dX2",openDebtX); on("#dOrd",()=>go("goals")); on("#dUpd2",openDebtUpdate); on("#dSpend",()=>openSpend()); on("#dPause",pauseForDebt);
  { const dm=$("#dMore"); if(dm) dm.addEventListener("toggle",()=>{ DMORE=dm.open; const c=dm.querySelector(".dm-c"); if(c) c.textContent=dm.open?"收起":"展开"; }); }
  on("#dpWhy",()=>{ const b=$("#dpWhyBox"), x=$("#dpWhy"); if(!b) return; b.hidden=!b.hidden; x.setAttribute("aria-expanded",String(!b.hidden)); });
  on("#dWhy",()=>{ const b=$("#dWhyBox"), x=$("#dWhy"); if(!b) return; b.hidden=!b.hidden; x.setAttribute("aria-expanded",String(!b.hidden)); });
  on("#dEF",()=>{ const g=GOALS.find(x=>x.type==="emergency"&&x.status!=="paused"); if(g) go("goal",g.id); else openAdd("存够救命的钱"); });
  $("#main").querySelectorAll("[data-dedit]").forEach(b=>b.onclick=()=>openDebtForm(debtList().find(d=>d.id===b.dataset.dedit)));
  $("#main").querySelectorAll("[data-dopen]").forEach(b=>b.onclick=()=>{ const d=debtList().find(x=>x.id===b.dataset.dopen); modal({title:esc(d.name),sub:`一年利率 ${d.rate}%`,body:`<div class="est"><dl><dt>还欠</dt><dd><b>${rm(d.bal)}</b></dd><dt>每月还款</dt><dd>${rm(d.min)}</dd><dt>开始</dt><dd>${dLabel(d.start)}</dd></dl></div>`,foot:`<button class="btn ghost" type="button" id="dmDel">删除</button><button class="btn pri" type="button" id="dmEdit">修改</button>`,onMount:()=>{ $("#dmEdit").onclick=()=>openDebtForm(d); $("#dmDel").onclick=()=>delDebt(d); }}); });
  $("#main").querySelectorAll("[data-ddel]").forEach(b=>b.onclick=()=>delDebt(debtList().find(x=>x.id===b.dataset.ddel)));
}
function delDebt(d){ confirmBox({title:"删除这笔债？",text:`「${esc(d.name)}」`,sub:"这笔债和它的更新记录都会删除。",ok:"删除",danger:true,
    onOk:()=>{ S.debts=debtList().filter(x=>x.id!==d.id); if(S.debts.length) syncDebtM(); else { delete S.debts; delete S.debtBase; delete S.debtUpd; S.debt=0; } if(S.debts) rebaseDebt(); save(); toast("已删除「"+d.name+"」"); render(); }}); }
var PZ_LAST=null; // var：还债页在这行之前就可能画出来；还债页上一次算好的「暂停会怎样」（标题、说明），给确认窗口用
function pauseForDebt(){ const L=otherGoalsList(); if(!L.length) return; const P=PZ_LAST;
  modal({title:`暂停 ${L.length} 个目标，先还债？`,
    body:`<ul class="pzlist">${L.map(g=>`<li>${icon(g)} <b>${esc(g.name)}</b> <span class="sub">已存 ${rm(g.saved)}</span></li>`).join("")}</ul>`
      +(P?`<p class="ctext">${P[3]}</p>`:"")
      +`<p class="sub" style="margin:8px 0 0">已经存的钱留着，不会动。暂停的时候，它们每月不分钱，省下来的拿去还债。高利息债还清以后，会问你要不要一起恢复；也可以在「目标 → 暂停」随时恢复。</p>`,
    foot:`<button class="btn ghost" type="button" id="pzNo">取消</button><button class="btn pri" type="button" id="pzYes">暂停 ${L.length} 个目标</button>`,focus:"#pzNo",
    onMount:()=>{ $("#pzNo").onclick=closeSheet; $("#pzYes").onclick=()=>{ closeSheet(); pauseNow(L); }; }}); }
function pauseNow(L){ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id};
  L.forEach(g=>{ g.status="paused"; g.pausedAt=today(); g.pausedBy="debt"; }); rebaseDebt(); save(); render(); offerUndo(`已暂停 ${L.length} 个目标，先还债`,snap,view); }
function openDebtForm(d,pre){ pre=pre||{}; const kind=d?d.kind:pre.kind||"card", K=DEBT_KINDS[kind];
  const sugg=b=>b>0?Math.max(50,Math.ceil(b*.05)):"";
  modal({title:d?"修改这笔债":"新增一笔债",sub:"看账单或贷款合约填。不确定的先填大概。",form:"dForm",
    body:`<div class="two"><div class="field"><label for="dKind">种类</label><div class="inp"><select id="dKind">${Object.entries(DEBT_KINDS).map(([k,v])=>`<option value="${k}"${k===kind?" selected":""}>${v.n}</option>`).join("")}</select></div></div>
        <div class="field" id="fDName"><label for="dName">名称 <span class="opt-t">（可选）</span></label><div class="inp"><input id="dName" type="text" maxlength="30" placeholder="${esc(K.n)}" value="${esc(d?d.name:"")}" autocomplete="off"></div><div class="ferr"></div></div></div>
      <div class="field" id="fDBal"><label for="dBal">现在还欠多少</label><div class="inp"><span>RM</span><input id="dBal" type="number" inputmode="decimal" min="0" step="any" value="${d?d.bal:pre.bal||""}"></div><div class="ferr"></div></div>
      <div class="two"><div class="field" id="fDRate"><label for="dRate">一年利率</label><div class="inp"><input id="dRate" type="number" inputmode="decimal" min="0" max="60" step="any" value="${d?d.rate:K.r}"><span>%</span></div><div class="ferr"></div></div>
        <div class="field" id="fDMin"><label for="dMin">每月最低还款或月供</label><div class="inp"><span>RM</span><input id="dMin" type="number" inputmode="decimal" min="0" step="any" value="${d?d.min:kind==="card"?sugg(pre.bal):""}"></div><div class="ferr"></div></div></div>
      <div class="field" id="fDRt"${kind==="pl"?"":" hidden"}><label for="dRt">合约上的利率是哪一种？</label><div class="inp"><select id="dRt"><option value="">不知道</option><option value="flat"${d&&d.rt==="flat"?" selected":""}>flat rate（平息）</option><option value="eir"${d&&d.rt==="eir"?" selected":""}>真正利率（EIR）</option></select></div></div>
      <p class="sub" id="dHint" aria-live="polite" style="margin:0"></p>`,
    foot:`<button class="btn ghost" type="button" id="dNo">取消</button><button class="btn pri" type="submit" id="dOk">保存</button>`,focus:d?"#dBal":pre.bal?"#dRate":"#dBal",
    onMount:()=>{ let rateT=!!d, minT=!!d; $("#dNo").onclick=closeSheet;
      const hint=()=>{ const b=parseFloat($("#dBal").value)||0, r=parseFloat($("#dRate").value)||0, m=parseFloat($("#dMin").value)||0, it=b*r/1200, pl=$("#dKind").value==="pl", rt=pl?$("#dRt").value:"";
        $("#dHint").innerHTML=b>0&&m>0&&m<=it?`<span class="wn">这个还款连每月利息 ${rm(it)} 都不够，债只会越滚越大。</span>`:rt==="flat"&&r>0?esc(flatTip({rt,rate:r}))+(flatEIR(r)>DEBT_HI?" 所以不会排进优先还款。":" 照常付月供就好。"):(r>DEBT_HI?`超过 ${DEBT_HI}% 利息，会排进优先还款。`:r>0||$("#dRate").value!==""?`${DEBT_HI}% 或以下，照常付月供就好。`:"")+(pl&&!rt?" 不确定是哪一种利率，看贷款的产品说明书（PDS），平息和真正利率两个都有写。":""); };
      $("#dRt").onchange=hint;
      $("#dKind").onchange=()=>{ const k=$("#dKind").value; $("#fDRt").hidden=k!=="pl"; $("#dName").placeholder=DEBT_KINDS[k].n; if(!rateT) $("#dRate").value=DEBT_KINDS[k].r; if(!minT) $("#dMin").value=k==="card"?sugg(parseFloat($("#dBal").value)||0):""; hint(); };
      $("#dBal").addEventListener("input",()=>{ fieldErr("#fDBal",""); if(!minT&&$("#dKind").value==="card") $("#dMin").value=sugg(parseFloat($("#dBal").value)||0); hint(); });
      $("#dRate").addEventListener("input",()=>{ rateT=true; fieldErr("#fDRate",""); hint(); });
      $("#dMin").addEventListener("input",()=>{ minT=true; fieldErr("#fDMin",""); hint(); }); hint();
      $("#dForm").onsubmit=e=>{ e.preventDefault();
        const b=readNum("#dBal",{required:true,gt:0,label:"还欠金额"}), r=readNum("#dRate",{required:true,min:0,label:"利率",max:1e9}), m=readNum("#dMin",{required:true,gt:0,label:"每月还款"}), rErr=r.err||(r.v>60?"利率不能超过 60%":"");
        fieldErr("#fDBal",b.err||""); fieldErr("#fDRate",rErr); fieldErr("#fDMin",m.err||"");
        if(b.err){ $("#dBal").focus(); return; } if(rErr){ $("#dRate").focus(); return; } if(m.err){ $("#dMin").focus(); return; }
        const k=$("#dKind").value, name=$("#dName").value.trim()||DEBT_KINDS[k].n, rt=k==="pl"?$("#dRt").value:"";
        if(d){ Object.assign(d,{kind:k,name,bal:b.v,rate:r.v,min:m.v,startBal:Math.max(d.startBal,b.v)}); if(rt) d.rt=rt; else delete d.rt; }
        else { S.debts=debtList(); const nd={id:uid(),kind:k,name,bal:b.v,rate:r.v,min:m.v,start:today(),startBal:b.v,log:[],paidAt:null}; if(rt) nd.rt=rt; S.debts.push(nd); S.debtUpd=today(); }
        syncDebtM(); rebaseDebt(); save(); closeSheet(); toast(d?"已修改":"已加进还债计划"); if(VIEW.page==="debt") render(); else go("debt"); };
    }});
}
function openDebtUpdate(){ const L=hiDebts().concat(loDebts()); if(!L.length) return;
  modal({title:"更新这个月的账单",sub:"照账单填现在还欠多少，利息和新刷的卡都算在里面。还清了就填 0。",form:"duForm",
    body:L.map(d=>`<div class="field" id="fU_${esc(d.id)}"><label for="u_${esc(d.id)}">${esc(d.name)} <span class="opt-t">${d.rate}%</span></label><div class="inp"><span>RM</span><input id="u_${esc(d.id)}" type="number" inputmode="decimal" min="0" step="any" value="${d.bal}"></div><div class="ferr"></div></div>`).join(""),
    foot:isPh()?`<div class="pz-hb">${holdHTML("duHold","按住","更新")}<p class="pz-tip" id="duTip" aria-live="polite"></p></div>`:`<button class="btn ghost" type="button" id="uNo">取消</button><button class="btn pri" type="submit" id="uOk">确认更新</button>`,
    onMount:()=>{ const ph=isPh(); if(!ph) $("#uNo").onclick=closeSheet;
      const read=()=>{ const V=L.map(d=>{ const r=readNum("#u_"+d.id,{required:true,min:0,label:"还欠金额"}); fieldErr("#fU_"+d.id,r.err||""); return r; }), bad=V.findIndex(r=>r.err); if(bad>=0){ $("#u_"+L[bad].id).focus(); return null; } return V; };
      $("#duForm").onsubmit=e=>{ e.preventDefault(); if(ph){ const a=document.activeElement; if(a&&a.blur) a.blur(); return; } commit(); };
      if(ph) bindHold($("#duHold"),{tip:"#duTip",verb:"更新",ready:()=>!!read(),done:()=>commit()});
      function commit(){ const V=read(); if(!V) return;
        const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, cleared=[], owe=()=>L.reduce((a,d)=>a+d.bal,0), base=L.reduce((a,d)=>a+Math.max(d.startBal||0,d.bal),0), b0=owe();
        L.forEach((d,i)=>{ const v=V[i].v; if(v!==d.bal){ d.log=d.log||[]; d.log.push({d:today(),b:v}); } d.bal=v; if(v<=0){ d.bal=0; d.paidAt=today(); cleared.push(d); } });
        S.debtUpd=today(); syncDebtM();
        const hiDone=cleared.filter(isHi), allHi=hiDone.length>0&&!hiDebts().length; let win=null;
        if(allHi){ const W=debtList().filter(d=>d.paidAt&&isHi(d)&&!d.won); win={d:today(),n:W.length,amt:W.reduce((a,d)=>a+d.startBal,0),m:W.reduce((a,d)=>a+d.min,0),ds:W}; S.debtWins=(Array.isArray(S.debtWins)?S.debtWins:[]).concat({d:win.d,n:win.n,amt:win.amt}); W.forEach(d=>{ d.won=true; }); }
        save();
        const loDone=cleared.filter(d=>!isHi(d)), loM=loDone.reduce((a,d)=>a+d.min,0);
        const after=()=>{ if(win){ showDebtWin(win,snap,view,loDone); return; }
          if(loDone.length&&S.income>0){ askCut(loDone,snap,view,hiDone.length?`「${hiDone[0].name}」也还清了，原本的月供加到「${(hiDebts()[0]||{}).name}」。`:""); return; }
          if(hiDone.length){ const nx=hiDebts()[0]; offerUndo(`「${hiDone[0].name}」还清了！原本的 ${rm(hiDone.reduce((a,d)=>a+d.min,0))} 月供加到「${nx.name}」`,snap,view); return; }
          offerUndo(cleared.length?`「${cleared[0].name}」还清了！`:"账单已更新",snap,view); };
        const b1=owe(), less=b0-b1;
        if(ph&&pzMotion()&&(cleared.length||less>0)){ const from=$("#duHold").getBoundingClientRect(), T=Math.max(1,base), pc=b=>Math.max(0,Math.min(1,1-b/T)); closeSheet();
          pzStage({name:"还债进度",amt:less>0?"少欠 "+rm(less):"",p0:pc(b0),p1:pc(b1),lv:cleared.length?3:1,hit:cleared.length?(cleared.length>1?`${cleared.length} 笔债还清了！`:`「${cleared[0].name}」还清了！`):"",sound:cleared.length?"complete":"coin",from,after:()=>{ render(); after(); }}); return; }
        closeSheet(); render();
        if(cleared.length){ celebrate(); sfx("complete"); }
        after(); }
    }});
}
/* 一笔债还清，月供空出来：问开销有没有包括它，有的话从开销减掉，这笔钱就分给目标（高利息债要全部还清才问，不然月供还在滚去还下一笔） */
function cutGain(m){ const F0=flowNow(), F1=flowSim({exp:Math.max(0,S.expense-m)});
  const best=F1.items.filter(x=>x.k==="g").map(x=>{ const a=F0.items.find(y=>y.id===x.id); return {x,e:!a?0:!isFinite(a.fin)&&isFinite(x.fin)?Infinity:isFinite(a.fin)&&isFinite(x.fin)?a.fin-x.fin:0}; }).sort((a,b)=>b.e-a.e)[0];
  return best&&best.e>=1?(best.e===Infinity?`「${best.x.g.name}」从存不够变成存得够`:`「${best.x.g.name}」会早 ${durTxt(best.e)}`):`每月多出 ${rm(m)}，可以放进长期投资`; }
function cutExpense(ds){ const m=ds.reduce((a,d)=>a+d.min,0); S.expense=Math.max(0,Math.round((S.expense-m)*100)/100);
  if(S.spend){ ds.forEach(d=>{ let k=d.kind==="car"?"car":d.kind==="house"?"home":"other", left=d.min; [k,"other"].forEach(c=>{ const v=+S.spend[c]||0, t=Math.min(v,left); S.spend[c]=v-t; left-=t; }); }); } }
function cutHTML(ds){ const m=ds.reduce((a,d)=>a+d.min,0); return `<div class="flowtip" id="cutBox">每月 <b>${rm(m)}</b> 的月供空出来了。你填的每月开销 <b>${rm(S.expense)}</b>，有包括这笔吗？有的话从开销减掉，${esc(cutGain(m))}。<div class="fbtns"><button class="btn pri sm" type="button" id="cutYes">有，从开销减掉</button><button class="btn ghost sm" type="button" id="cutNo">没有包括 / 先不要</button></div></div>`; }
function bindCut(ds,onNo){ const m=ds.reduce((a,d)=>a+d.min,0);
  $("#cutYes").onclick=()=>{ const snap2=undoSnap(), view2={page:VIEW.page,id:VIEW.id}, gain=cutGain(m); cutExpense(ds); if(debtList().length) rebaseDebt(); save(); render();
    $("#cutBox").innerHTML=`已经从开销减掉 ${rm(m)}，现在每月开销 ${rm(S.expense)}。${esc(gain)}。`; offerUndo(`开销减掉 ${rm(m)}`,snap2,view2); };
  $("#cutNo").onclick=onNo; }
function askCut(ds,snap,view,extra){ const name=ds.length>1?`${ds.length} 笔债`:`「${ds[0].name}」`;
  modal({title:`${name}还清了！`,body:`${extra?`<p>${esc(extra)}</p>`:""}${cutHTML(ds)}`,foot:`<button class="btn ghost" type="button" id="cutOk">知道了</button>`,
    onMount:()=>{ const no=()=>{ closeSheet(); offerUndo(`${name}还清了！`,snap,view); }; $("#cutOk").onclick=()=>{ if($("#cutYes")) no(); else closeSheet(); }; bindCut(ds,no); }}); }
function showDebtWin(w,snap,view,lo){ const P=GOALS.filter(g=>g.status==="paused"&&g.pausedBy==="debt"), ds=(w.ds||[]).concat(lo||[]);
  modal({title:"高利息债全部还清了！",body:`<p class="ctext" id="dWin">你一共清掉 <b>${rm(w.amt)}</b> 的高利息债，已经收进成就墙。</p>${S.income>0&&ds.length?cutHTML(ds):`<p>原本每月还债的 ${rm(w.m)} 空出来了，记得到「我的资料」更新每月开销。</p>`}`,
    foot:`<button class="btn ghost" type="button" id="wNo">知道了</button>${P.length?`<button class="btn pri" type="button" id="wGo">恢复 ${P.length} 个暂停的目标</button>`:`<button class="btn pri" type="button" id="wWall">去成就墙</button>`}`,
    onMount:()=>{ $("#wNo").onclick=closeSheet; if($("#wWall")) $("#wWall").onclick=()=>{ closeSheet(); go("done"); }; if($("#cutYes")) bindCut(ds,()=>{ $("#cutBox").innerHTML="好，开销不变。以后想改，到「我的资料」。"; });
      if($("#wGo")) $("#wGo").onclick=()=>{ P.forEach(g=>{ g.status="active"; delete g.pausedBy; }); save(); closeSheet(); const late=P.some(g=>deadlineDate(g.deadline)<new Date()); toast(late?"已恢复。有目标的期限过了，请设新日期":"已恢复暂停的目标",late?"info":"ok"); go("goals"); }; }});
}

/* ================= 第 25 轮 A：额外的钱怎么分 + 收入不固定 =================
   额外的钱（花红、年终、退税、红包、卖东西）：先留一部分给自己花（Brader 的 50% 加薪法则：最多一半拿去享受，
   另外一半存起来；有高利息债就先选 0%，先还债），剩下的照「先后顺序」（orderAll，跟每个月分钱同一个顺序）分：
   救命的钱 → 多还高利息债（利息高的先）→ 其他目标，排前面的存满才轮到下一个。全部满了还有剩，就是「剩下的」（不记进目标）。
   只是预览；按「照这样存」才记：每个目标一笔存钱记录（备注写来源），每笔债记一次新的余额。可以撤销。
   收入不固定（「我的资料」打开）：S.incVar = true，S.incAvg = 平常大约多少，S.income = 收入少的月份。
   网站全部计划都用 S.income 算，所以差的月份也做得到；关掉时 S.income 换回平常的数字。
   对完账以后，首页问一次「上个月收入比少的月份多吗？」，多的话直接用上面的分法。S.incAsk = 这个月问过了（YYYY-MM）。
   全部是可选栏位：旧资料没有就当作没开。 */
function incOn(){ return S.incVar===true&&S.incAvg>0; }
function incLbl(){ return incOn()?"收入少的月份":"净收入"; }
// 资料检查（cleanData 叫它）：坏的拿掉，不会让整份资料读不进来
function incClean(S0){
  if("incVar" in S0&&S0.incVar!==true) delete S0.incVar;
  if("incAvg" in S0){ const n=numIn(S0.incAvg); if(isFinite(n)&&n>0&&n<=DATA_MAX) S0.incAvg=n; else delete S0.incAvg; }
  if(S0.incVar&&!(S0.incAvg>0)) delete S0.incVar; // 没有平常的数字：当作没开
  if(!S0.incVar) delete S0.incAvg; else if(S0.incAvg<(+S0.income||0)) S0.incAvg=+S0.income;
  if("incAsk" in S0&&!YMRE.test(S0.incAsk)) delete S0.incAsk; }
Object.assign(IC,{gift:GI.gift});
function bnSources(){ return ["花红","年终","退税","红包","卖东西","其他"]; }
function bnPcts(){ return [0,.1,.2,.3,.5]; }
function bnSpend0(){ return hiDebts().length?0:.5; }
// 怎么分（只算，不改资料）：rows = 自己花、（照先后顺序）救命的钱 / 每笔高利息债 / 目标、剩下的。max = 最多放多少（存满、还清）
function bonusPlan(amt,pct){ amt=r2(Math.max(0,+amt||0)); const sp=r2(amt*Math.max(0,Math.min(1,+pct||0))); let left=r2(amt-sp);
  const rows=[{k:"spend",id:"spend",a:sp}], take=max=>{ const a=r2(Math.max(0,Math.min(left,max))); left=r2(left-a); return a; };
  orderAll().forEach(id=>{
    if(id===DROW){ hiDebts().forEach(d=>{ const max=r2(d.bal); if(max>=.01) rows.push({k:"d",id:d.id,d,max,a:take(max)}); }); return; }
    const g=GOALS.find(x=>x.id===id); if(!g||g.status!=="active") return; if(isExp(g,stat(g))) return; // 过期的要先设新日期
    const max=r2(g.target-g.saved); if(max>=.01) rows.push({k:"g",id:g.id,g,max,a:take(max)}); });
  rows.push({k:"rest",id:"rest",a:left}); return rows; }
// 照这样存：一次记好，回传 {nG,sumG,nD,sumD,full,cleared,win}
function bonusApply(rows,note){ const out={nG:0,sumG:0,nD:0,sumD:0,full:[],cleared:[],win:null};
  rows.forEach(r=>{ const a=r2(r.a); if(!(a>=.01)) return;
    if(r.k==="g"){ const g=GOALS.find(x=>x.id===r.id); if(!g||g.status!=="active") return; g.log.push({id:uid(),d:today(),a,k:"add",n:note}); recomputeSaved(g); out.nG++; out.sumG=r2(out.sumG+a); if(g.saved>=g.target-.005) out.full.push(g); }
    else if(r.k==="d"){ const d=liveDebts().find(x=>x.id===r.id); if(!d) return; const v=r2(Math.max(0,d.bal-a)); d.log=Array.isArray(d.log)?d.log:[]; d.log.push({d:today(),b:v}); d.bal=v; if(v<=.005){ d.bal=0; d.paidAt=today(); out.cleared.push(d); } out.nD++; out.sumD=r2(out.sumD+a); } });
  if(out.nD) syncDebtM();
  if(out.cleared.some(isHi)&&!hiDebts().length){ const W=debtList().filter(d=>d.paidAt&&isHi(d)&&!d.won); if(W.length){ // 高利息债全部还清：跟「更新账单」一样收进成就墙
    out.win={d:today(),n:W.length,amt:W.reduce((a,d)=>a+d.startBal,0),m:W.reduce((a,d)=>a+d.min,0),ds:W}; S.debtWins=(Array.isArray(S.debtWins)?S.debtWins:[]).concat({d:out.win.d,n:out.win.n,amt:out.win.amt}); W.forEach(d=>{ d.won=true; }); } }
  out.full.forEach(g=>{ const R=rollPlan(g); g.status="done"; g.doneAt=today(); const back=applyRoll(R); if(back) g.roll=back; else delete g.roll; }); // 存满的目标：跟存钱存满一样标记完成
  return out; }
/* 「收到一笔额外的钱」窗口。o.amt = 预填金额；o.inc = 从「上个月收入比少的月份多吗」进来（YYYY-MM） */
function openBonus(o={}){ const rm=rmAmt, SRC=bnSources(), // 这个窗口的金额有角有分就写到分（RM0.55 不会变 RM1）
  PC=bnPcts(), inc=typeof o.inc==="string"&&YMRE.test(o.inc)?o.inc:null;
  let src=inc?"":"花红", pct=bnSpend0(), amt=o.amt>0?cent(o.amt):null, rows=null, edited=false, busy=false;
  const hint=()=>`Brader 的 50% 法则：多出来的钱，最多一半拿去享受，另外一半存起来。${hiDebts().length?"你还有高利息债：Brader 说先存好救命的钱、还清高利息债，才提高生活，所以先选 0%。":""}`;
  modal({title:inc?`${monLabel(inc)}多出来的钱`:"收到一笔额外的钱",sub:inc?`收入超过 ${rm(S.income)} 的那部分，帮你分掉。`:"花红、年终、退税、红包、卖东西，帮你分好。",form:"bnForm",
    body:`${inc?"":`<div class="chips bn-src" role="group" aria-label="是什么钱">${SRC.map(s=>`<button type="button" class="chip" data-bns="${s}" aria-pressed="${s===src}">${s}</button>`).join("")}</div>`}
      <div class="field" id="fBn"><label for="bnAmt">${inc?`${monLabel(inc)}超过 ${rm(S.income)} 多少`:"收到多少"}</label><div class="inp"><span>RM</span><input id="bnAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="例如 3000" autocomplete="off" value="${amt||""}"></div><div class="ferr"></div></div>
      <div class="field bn-pct"><span class="bn-l" id="bnPL">留多少给自己花</span><div class="seg" role="group" aria-labelledby="bnPL">${PC.map(p=>`<button type="button" data-bnp="${p}" aria-pressed="${p===pct}">${Math.round(p*100)}%</button>`).join("")}</div><span class="sphint">${hint()}</span></div>
      <div id="bnList" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="bnNo">取消</button><button class="btn pri" type="submit" id="bnOk">照这样存</button>`,focus:"#bnAmt",
    onMount:()=>{ $("#bnNo").onclick=closeSheet;
      const nm=r=>r.k==="spend"?"留给自己花":r.k==="rest"?"剩下的":r.k==="d"?`多还「${esc(r.d.name)}」`:esc(r.g.name);
      const ic=r=>r.k==="spend"?icon("🛍","other"):r.k==="rest"?icon("🌱","other"):r.k==="d"?icon("💳","debt"):icon(r.g);
      const sub=r=>{ const a=r2(r.a);
        if(r.k==="spend") return "不记进目标，放心花";
        if(r.k==="rest") return rows.some(x=>x.k==="g"||x.k==="d")?"不记进目标：放长期投资（例如 EPF 自愿供款、ETF），或先留着":"还没有在存的目标：放长期投资（例如 EPF 自愿供款、ETF），或先留着";
        if(r.k==="d") return `${r.d.rate}% · 还欠 ${rm(r.max)}${a>=r.max-.005?' → <span class="gd">还清 ✓</span>':a>0?` → 还欠 ${rm(r.max-a)}`:""}`;
        return `还差 ${rm(r.max)}${a>=r.max-.005?' → <span class="gd">存满 ✓</span>':a>0?` → ${pctStep(r.g,r.g.saved+a)}%`:""}`; };
      const restOf=()=>{ const amtR=amt||0; return r2(amtR-rows.filter(r=>r.k!=="rest").reduce((s,r)=>s+r2(r.a),0)); };
      const rowHTML=(r,i)=>`<div class="bn-row${r.k==="rest"?" bn-rest":""}" data-bnr="${i}"><span class="td-ic" aria-hidden="true">${ic(r)}</span><div class="bn-m"><b>${nm(r)}</b><span class="d" data-bnd="${i}">${sub(r)}</span></div>${r.k==="rest"?`<b class="bn-v" data-bnv="${i}">${rm(r.a)}</b>`:`<div class="inp bn-in"><span>RM</span><input type="number" inputmode="decimal" min="0" step="any" value="${r2(r.a)}" data-bni="${i}" aria-label="${r.k==="spend"?"留给自己花":r.k==="d"?"多还「"+esc(r.d.name)+"」":esc(r.g.name)}分多少"></div>`}<span class="ferr bn-err" data-bne="${i}"></span></div>`;
      const errs=()=>rows.map((r,i)=>{ if(r.k==="rest") return r.a<-.005?`多分了 ${rm(-r.a)}，哪一行减少一点`:""; const el=$(`#bnList [data-bni="${i}"]`); if(!el) return "";
        if(el.validity&&el.validity.badInput) return "请输入有效的数字"; const v=el.value.trim()===""?0:Number(el.value); if(!isFinite(v)) return "请输入有效的数字"; if(v<0) return "不能是负数";
        if(r.k==="g"&&v>r.max+.005) return `最多 ${rm(r.max)}，再多就超过目标了`; if(r.k==="d"&&v>r.max+.005) return `最多 ${rm(r.max)}，就还清了`; return ""; });
      const tot=()=>{ const by=k=>r2(rows.filter(r=>r.k===k).reduce((s,r)=>s+r2(r.a),0)), rest=rows.find(r=>r.k==="rest").a, P=[`自己花 ${rm(by("spend"))}`];
        if(rows.some(r=>r.k==="g")) P.push(`存进目标 ${rm(by("g"))}`); if(rows.some(r=>r.k==="d")) P.push(`多还债 ${rm(by("d"))}`); if(rest>=.005) P.push(`剩下 ${rm(rest)}`);
        return `一共 <b>${rm(amt)}</b>：${P.join(" · ")}`; };
      const keep=()=>by2()>=.01, by2=()=>rows.filter(r=>r.k==="g"||r.k==="d").reduce((s,r)=>s+r2(r.a),0);
      const paint=()=>{ if(!rows) return; const rr=rows.find(r=>r.k==="rest"); rr.a=restOf();
        rows.forEach((r,i)=>{ const d=$(`#bnList [data-bnd="${i}"]`); if(d) d.innerHTML=sub(r); const v=$(`#bnList [data-bnv="${i}"]`); if(v) v.textContent=rm(r.a); });
        const E=errs(); E.forEach((e,i)=>{ const x=$(`#bnList [data-bne="${i}"]`); if(x) x.textContent=e; const row=$(`#bnList [data-bnr="${i}"]`); if(row) row.classList.toggle("err",!!e); });
        const bad=E.some(Boolean); $("#bnTot").innerHTML=bad&&rr.a<-.005?`<span class="wn">多分了 ${rm(-rr.a)}</span>，一共只有 ${rm(amt)}`:tot();
        $("#bnNone").hidden=keep()||bad; $("#bnRe").hidden=!edited; $("#bnOk").disabled=bad||!keep(); };
      const build=()=>{ const L=$("#bnList"); if(!(amt>0)){ rows=null; L.innerHTML=`<p class="sub bn-how">填了金额，就会看到怎么分。</p>`; $("#bnOk").disabled=true; return; }
        rows=bonusPlan(amt,pct); edited=false; const any=rows.some(r=>r.k==="g"||r.k==="d"), noEF=!GOALS.some(g=>g.type==="emergency"&&g.status!=="paused");
        L.innerHTML=`<p class="sub bn-how">${any?"照你排的先后顺序分（跟每个月分钱一样）：排前面的存满，才轮到下一个。":"你还没有在存的目标，也没有高利息债。"}${noEF&&any?" 你还没有「救命的钱」目标：Brader 说先存 3–6 个月的开销，再还债、存别的。":""}</p>
          <div class="bn-rows">${rows.map(rowHTML).join("")}</div><p class="bn-tot" id="bnTot"></p>
          <p class="sub bn-none" id="bnNone">${any?"现在没有钱分进目标或还债，不用记。":`没有要记的。<button class="linkbtn" type="button" id="bnAdd">加一个目标 ›</button>`}</p><p class="sub bn-re" id="bnRe" hidden><button class="linkbtn" type="button" id="bnReB">照 Brader 重新分</button></p>`;
        L.querySelectorAll("[data-bni]").forEach(el=>el.addEventListener("input",()=>{ const i=+el.dataset.bni, v=el.value.trim()===""?0:cent(Number(el.value)); rows[i].a=isFinite(v)&&v>=0?v:0; edited=true; paint(); }));
        if($("#bnAdd")) $("#bnAdd").onclick=()=>{ closeSheet(); setTimeout(()=>openAdd(),REDUCE.matches?0:170); };
        $("#bnReB").onclick=()=>{ build(); const f=$("#bnList [data-bni]"); if(f) f.focus(); };
        paint(); };
      $("#sheetRoot").querySelectorAll("[data-bns]").forEach(b=>b.onclick=()=>{ src=b.dataset.bns; $("#sheetRoot").querySelectorAll("[data-bns]").forEach(x=>x.setAttribute("aria-pressed",String(x===b))); });
      $("#sheetRoot").querySelectorAll("[data-bnp]").forEach(b=>b.onclick=()=>{ pct=+b.dataset.bnp; $("#sheetRoot").querySelectorAll("[data-bnp]").forEach(x=>x.setAttribute("aria-pressed",String(x===b))); build(); });
      // 在格子里按 Enter：不会马上存（先看清楚怎么分），只是跳到「照这样存」
      $("#bnForm").addEventListener("keydown",e=>{ if(e.key!=="Enter"||e.isComposing||!e.target.matches("input")) return; e.preventDefault(); const b=$("#bnOk"); if(b&&!b.disabled) b.focus(); });
      $("#bnAmt").addEventListener("input",()=>{ fieldErr("#fBn",""); const v=cent(parseFloat($("#bnAmt").value)); amt=v>0&&v<=MAXRM?v:null; build(); });
      $("#bnForm").onsubmit=e=>{ e.preventDefault(); if(busy) return;
        const r=readNum("#bnAmt",{required:true,gt:0,label:"金额"}); if(r.err){ fieldErr("#fBn",r.err); $("#bnAmt").focus(); return; }
        if(!rows||r.v!==amt){ amt=r.v; build(); }
        if(errs().some(Boolean)||!keep()){ const i=errs().findIndex(Boolean), f=i>=0?$(`#bnList [data-bni="${i}"]`):null; if(f) f.focus(); return; }
        busy=true; const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}, sp=r2(rows[0].a), rest=rows.find(x=>x.k==="rest").a;
        const note=inc?`收入多出来（${monLabel(inc)}）`:src||"额外的钱";
        const R=bonusApply(rows,note); if(inc) S.incAsk=today().slice(0,7);
        save(); askSafe(); closeSheet(); render();
        const P=[]; if(R.nG) P.push(`${R.nG} 个目标存了 ${rm(R.sumG)}`); if(R.nD) P.push(`多还债 ${rm(R.sumD)}`); if(sp>=.01) P.push(`自己花 ${rm(sp)}`); if(rest>=.01) P.push(`剩下 ${rm(rest)}`);
        const done=R.full.length?`。${R.full.length>1?`${R.full.length} 个目标`:`「${R.full[0].name}」`}存满了，已经完成！`:R.cleared.length?`。「${R.cleared[0].name}」还清了！`:"";
        if(R.full.length||R.cleared.length){ celebrate(); sfx("complete"); buzz("full"); } else sfx("coin");
        offerUndo(`分好了 ${rm(amt)}：${P.join("，")}${done}`,snap,view);
        if(R.win) showDebtWin(R.win,snap,view,[]); };
      build(); }}); }
// 首页：对完账以后问一次「上个月收入比少的月份多吗？」（「存了吗」卡还在的时候先不问）
function incAskHTML(){ const cur=today().slice(0,7); if(!incOn()||!(S.income>0)||S.incAsk===cur) return ""; try{ if(checkDue()||backDue()) return ""; }catch(e){ return ""; } const ym=ymPrev(cur);
  return `<section class="incbar" id="incAsk" aria-labelledby="incAskH"><span class="bb-ic" aria-hidden="true">${svgI("gift")}</span><span class="ia-t"><b id="incAskH">${monLabel(ym)}收入有超过 ${rm(S.income)} 吗？</b><span class="d">你的计划照 ${rm(S.income)} 算。超过的那部分，帮你分去目标。</span></span><span class="dbtns"><button class="btn ghost sm" type="button" data-ia="n">没有</button><button class="btn pri sm" type="button" data-ia="y">${isPh()?"有":"有，帮我分"}</button></span></section>`; }
document.addEventListener("click",e=>{ const b=e.target&&e.target.closest?e.target.closest("#incAsk [data-ia]"):null; if(!b) return; const cur=today().slice(0,7), ym=ymPrev(cur);
  if(b.dataset.ia==="y"){ openBonus({inc:ym}); return; }
  const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id}; S.incAsk=cur; save(); render(); offerUndo(`好，${monLabel(ym)}照计划`,snap,view); });
// 「我的资料」：收入不固定
function incFieldsHTML(){ const on=incOn();
  return `<label class="spdrop incsw"><input type="checkbox" id="sVar"${on?" checked":""}><span><b>我的收入每个月不一样</b><span class="d">Grab、做生意、佣金、OT 多的人</span></span></label>
    <div class="field" id="fLow"${on?"":" hidden"}><label for="sLow">收入少的月份大约多少</label><div class="inp"><span>RM</span><input id="sLow" type="number" inputmode="decimal" min="0" step="any" value="${on&&S.income?S.income:""}"></div><span class="sphint">全部计划都照这个数字算，差的月份也做得到。收入多的月份，首页会问你，帮你把多出来的分掉。</span><div class="ferr"></div></div>`; }
function incBind(){ const c=$("#sVar"); if(!c) return; c.onchange=()=>{ $("#fLow").hidden=!c.checked; $("#lInc").textContent=c.checked?"平常每月收入":"每月净收入"; fieldErr("#fLow",""); if(c.checked&&!$("#sLow").value) $("#sLow").focus(); }; }
// r0 = 收入那一格 readNum 的结果。回传 null = 有错（已经显示）
function incRead(r0){ const on=!!$("#sVar")&&$("#sVar").checked; if(!on) return {on:false,inc:r0.v||0};
  if(!(r0.v>0)){ fieldErr("#fInc","收入不固定的话，填平常大约多少"); $("#sInc").focus(); return null; }
  const r=readNum("#sLow",{required:true,gt:0,label:"收入少的月份",max:1e7}), e=r.err||(r.v>r0.v?"要比平常的少（或一样）":""); fieldErr("#fLow",e); if(e){ $("#sLow").focus(); return null; }
  return {on:true,inc:r.v,avg:r0.v}; }
function incPut(x){ if(x.on){ S.incVar=true; S.incAvg=x.avg; S.income=x.inc; return; } S.income=x.inc; delete S.incVar; delete S.incAvg; delete S.incAsk; }
if(/[?&]t=1(&|$)/.test(location.search)) queueMicrotask(()=>{ if(window.__B) Object.assign(window.__B,{openBonus,bonusPlan,bonusApply,incOn,incAskHTML,incClean,cleanData}); });

/* ================= 帮我算开销 ================= */
// 每月开销 = 每月的格子 + 一年一次的开销 ÷ 12（旧资料没有 year，就当 0）
const subSum=(L,off)=>(Array.isArray(L)?L:[]).reduce((a,s)=>a+(off&&!s.no?0:Math.max(0,+s.a||0)),0); // off = 只算勾了「其实不用」的
const spendTotal=v=>SPEND.reduce((a,[k])=>a+(+v[k]||0),0)+subSum(v.subs)+Math.round((+v.year||0)/12);
const SUBS=["Netflix","Spotify","YouTube Premium","iCloud+","Disney+ Hotstar","健身房","其他"];
const subRow=s=>`<div class="subrow${s.no?" off":""}"><input class="subn" type="text" maxlength="30" value="${esc(s.n||"")}" placeholder="名字" aria-label="订阅名字" autocomplete="off"><div class="inp suba"><span>RM</span><input type="number" inputmode="decimal" min="0" step="any" placeholder="每月" value="${s.a||""}" aria-label="${esc(s.n||"这个订阅")}每月多少"></div><label class="subno"><input type="checkbox"${s.no?" checked":""}>其实不用</label><button type="button" class="subx" aria-label="删掉${esc(s.n||"这个订阅")}">×</button></div>`;
const SPEND=[["home","房子","房租或房贷、管理费"],["car","车和交通","车贷、油钱、停车、过路费"],["food","吃饭","三餐、买菜、咖啡"],["bills","账单","水电、网络、电话"],["ins","保险","人寿、医药卡"],["parents","给父母","每月给家里的钱"],["fun","娱乐","逛街、看戏、旅行"],["other","其他","卡债还款、孩子、其他"]];
function openSpend(opt){ opt=opt||{}; const cur=opt.vals||S.spend||{}, inc0=opt.inc||S.income||"", dm=liveDebts().reduce((a,d)=>a+d.min,0);
  modal({title:"帮我算开销",sub:"估一个大概就好，两分钟填完。",form:"spForm",
    body:`<div class="field" id="fSpI"><label for="spI">${incOn()?"收入少的月份":"每月净收入"}</label><div class="inp"><span>RM</span><input id="spI" type="number" inputmode="decimal" min="0" step="any" value="${inc0}"></div><div class="ferr"></div></div>
      <div class="two">${SPEND.map(([k,n,h])=>`<div class="field" id="fSp_${k}"><label for="sp_${k}">${n}</label><div class="inp"><span>RM</span><input id="sp_${k}" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="${cur[k]||""}"></div><span class="sphint">${h}</span><div class="ferr"></div></div>`).join("")}</div>
      <div class="field subs" id="fSubs"><label>订阅 <span class="opt-t">（每月，可以不填）</span></label><div class="subchips" role="group" aria-label="加一个订阅">${SUBS.map(n=>`<button type="button" class="chip subadd" data-sub="${esc(n)}">＋ ${esc(n)}</button>`).join("")}</div><div id="subRows">${(Array.isArray(cur.subs)?cur.subs:[]).map(subRow).join("")}</div><p class="subsum" id="subSum" aria-live="polite"></p><span class="sphint">填了这里，「娱乐」就不要再算订阅。勾「其实不用」，看取消了能早多久存够。</span><div class="ferr"></div></div>
      <div class="field" id="fSp_year"><label for="sp_year">一年一次的开销（一年加起来）</label><div class="inp"><span>RM</span><input id="sp_year" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="${cur.year||""}"></div><span class="sphint">路税、车险、年缴保险、过年、开学。上面每月格子已经算进去的，还有已经开了目标的（例如旅行），不要再填。</span><div class="ferr"></div></div>
      ${dm>0?`<p class="sub" style="margin:0 0 8px">还债计划里的月供一共 ${rm(dm)}，记得算在上面。</p>`:""}<p class="sptotal" id="spTotal" aria-live="polite"></p>`,
    foot:`<button class="btn ghost" type="button" id="spNo">取消</button><button class="btn pri" type="submit" id="spGo">看结果</button>`,focus:inc0?"#sp_home":"#spI",
    onMount:()=>{ $("#spNo").onclick=closeSheet;
      const subs=()=>[...document.querySelectorAll("#subRows .subrow")].map(r=>({n:r.querySelector(".subn").value.trim().slice(0,30),a:Math.round(Math.max(0,parseFloat(r.querySelector(".suba input").value)||0)*100)/100,no:r.querySelector(".subno input").checked})).filter(s=>s.n||s.a>0).map(s=>Object.assign(s,{n:s.n||"订阅"}));
      const yr=()=>Math.max(0,parseFloat($("#sp_year").value)||0), tot=()=>SPEND.reduce((a,[k])=>a+Math.max(0,parseFloat($("#sp_"+k).value)||0),0)+subSum(subs())+Math.round(yr()/12);
      const subPaint=()=>{ const L=subs(), a=subSum(L), o=subSum(L,1), n=L.filter(s=>s.no).length; document.querySelectorAll("#subRows .subrow").forEach(r=>r.classList.toggle("off",r.querySelector(".subno input").checked));
        $("#subSum").innerHTML=a>0?`订阅一共每月 <b>${rm(a)}</b>，一年 <b>${rm(a*12)}</b>${o>0?`。勾了不用的 ${n} 个，一年省 <b class="gd">${rm(o*12)}</b>`:""}`:""; };
      const addSub=n=>{ const box=$("#subRows"), oth=n==="其他", have=oth?null:[...box.querySelectorAll(".subrow")].find(r=>r.querySelector(".subn").value.trim()===n);
        if(have){ have.querySelector(".suba input").focus(); return; } box.insertAdjacentHTML("beforeend",subRow({n:oth?"":n})); const r=box.lastElementChild; (oth?r.querySelector(".subn"):r.querySelector(".suba input")).focus(); show(); };
      $("#fSubs").addEventListener("click",e=>{ const a=e.target.closest(".subadd"), x=e.target.closest(".subx"); if(a) addSub(a.dataset.sub); else if(x){ const r=x.closest(".subrow"), nx=r.nextElementSibling||r.previousElementSibling; r.remove(); show(); (nx?nx.querySelector(".subn"):$("#fSubs .subadd")).focus(); } });
      const show=()=>{ subPaint(); const t=tot(), i=parseFloat($("#spI").value)||0; $("#spTotal").innerHTML=t>0?`每月开销合计 <b>${rm(t)}</b>${yr()>0?`（包括一年一次的开销每月 ${rm(Math.round(yr()/12))}）`:""}${i>0?`，占净收入 ${Math.round(t/i*100)}%`:""}`:""; };
      $("#spForm").addEventListener("input",show); show();
      $("#spForm").onsubmit=e=>{ e.preventDefault(); const I=readNum("#spI",{required:true,gt:0,label:"每月净收入",max:1e7}); fieldErr("#fSpI",I.err||""); if(I.err){ $("#spI").focus(); return; }
        const vals={}; let bad=null; SPEND.concat([["year"]]).forEach(([k])=>{ const r=readNum("#sp_"+k,{min:0,max:1e7}); fieldErr("#fSp_"+k,r.err||""); if(r.err&&!bad) bad="#sp_"+k; vals[k]=r.v||0; }); if(bad){ $(bad).focus(); return; }
        const SL=subs(), sb=SL.find(s=>s.a>1e7); fieldErr("#fSubs",sb?`「${sb.n}」的金额太大了`:""); if(sb){ $("#subRows .suba input").focus(); return; } if(SL.length) vals.subs=SL;
        if(tot()<=0){ fieldErr("#fSp_home","至少填一项开销"); $("#sp_home").focus(); return; }
        showSpend(vals,I.v,opt); };
    }});
}
function showSpend(vals,inc,opt){ const total=spendTotal(vals), yrM=Math.round((+vals.year||0)/12), pct=Math.round(total/inc*100), sur=inc-total, top=SPEND.map(([k,n])=>({k,n,v:vals[k]})).sort((a,b)=>b.v-a.v)[0];
  const subA=subSum(vals.subs), subO=subSum(vals.subs,1), subN=(vals.subs||[]).filter(s=>s.no).length;
  const tone=pct<=85?"good":pct<=100?"warn":"bad", say=pct<=85?"符合 Brader 的标准：不超过净收入 85%":pct<=100?"超过 85% 就有问题：先 cut 最大的开销":"花得比赚得多，现金流是 negative";
  const step=top.v<100?1:top.v<500?10:50, max=Math.max(step,Math.floor(top.v/step)*step), v0=Math.min(max,Math.max(step,Math.round(top.v*.1/step)*step));
  const out=a=>{ const s2=inc-(total-a); let t=`每月盈余变成 <b>${rm(s2)}</b>`;
    if(s2<=0) return t+"，还是不够，要再省多一点。";
    if(hiDebts().length){ const p0=planDebt({inc,exp:total}), p1=planDebt({inc,exp:total-a}); return t+(p1.done&&!p0.done?`，高利息债 <b class="gd">${durTxt(p1.months)}</b>就能还清。`:p0.done&&p1.done&&p0.months-p1.months>=1?`，高利息债<b class="gd">早 ${durTxt(p0.months-p1.months)}</b>还清。`:"，高利息债还清的时间差不多。"); }
    const g=activeSorted().find(x=>x.saved<x.target&&stat(x).left>0);
    if(g){ const st=stat(g), b=st.budget||st.monthly, n0=reachG(g,g.target,g.saved,b,st.r), n1=reachG(g,g.target,g.saved,b+a,st.r), e=n0-n1; return t+(isFinite(n1)&&(!isFinite(n0)||e>=1)?`，「${esc(g.name)}」${isFinite(n0)?`<b class="gd">早 ${durTxt(e)}</b>存够`:`<b class="gd">${durTxt(n1)}</b>就能存够`}。`:`，一年多存 <b class="gd">${rm(a*12)}</b>。`); }
    return t+`，一年多存 <b class="gd">${rm(a*12)}</b>。`; };
  modal({title:"你的开销结果",
    body:`<div class="ares" id="spRes"><span class="an">每月开销 · 占净收入 ${pct}%</span><b class="ad">${rm(total)}</b><span class="am"><span class="pill ${tone}">${say}</span></span></div>
      <p class="ainfo">每月盈余 <b>${rm(sur)}</b> · 最大的开销是<b id="spTop">「${top.n}」${rm(top.v)}</b>，占开销 ${Math.round(top.v/total*100)}%。</p>${yrM>0?`<p class="ainfo" id="spYear">一年一次的开销，已经帮你每月留了 <b>${rm(yrM)}</b>。</p>`:""}${subA>0?`<p class="ainfo" id="spSubs">订阅每月 <b>${rm(subA)}</b>，一年 <b>${rm(subA*12)}</b>${subO>0?`。勾了「其实不用」的 ${subN} 个，取消了一年省 <b class="gd">${rm(subO*12)}</b>：${out(subO)}`:"。"}</p>${subO>0?`<label class="spdrop"><input type="checkbox" id="spDrop">我会取消这 ${subN} 个，保存时从开销减掉每月 ${rm(subO)}</label>`:""}`:""}
      <div class="field" style="margin:14px 0 4px"><label for="spTry">如果「${top.n}」每月省 <b id="spAmt">${rm(v0)}</b></label><input class="sprange" id="spTry" type="range" min="${step}" max="${max}" step="${step}" value="${v0}"></div><p class="ainfo" id="spOut" aria-live="polite">${out(v0)}</p>`,
    foot:`<button class="btn ghost" type="button" id="spBack">返回修改</button><button class="btn pri" type="button" id="spSave">保存这个开销</button>`,focus:"#spSave",
    onMount:()=>{ $("#spTry").addEventListener("input",e=>{ const a=+e.target.value; $("#spAmt").textContent=rm(a); $("#spOut").innerHTML=out(a); });
      $("#spBack").onclick=()=>openSpend(Object.assign({},opt,{vals,inc}));
      $("#spSave").onclick=()=>{ const drop=!!($("#spDrop")&&$("#spDrop").checked), V=drop?Object.assign({},vals,{subs:vals.subs.filter(s=>!s.no)}):vals; if(V.subs&&!V.subs.length) delete V.subs;
        S.income=inc; if(incOn()&&inc>S.incAvg) S.incAvg=inc; S.expense=Math.round(spendTotal(V)*100)/100; S.spend=Object.assign({},V,{d:today()}); if(debtList().length) rebaseDebt(); save(); closeSheet(); toast("开销已保存"); render(); if(opt.goal&&opt.setup) maybeEFFix(()=>openSetup(opt.goal,Object.assign({res:1},opt.setup))); else maybeEFFix(); }; }});
}

/* ================= 公开版：问收入、发薪日提醒、主屏幕、搬资料、备份提醒、分享 ================= */
const APP_URL=/^https?:$/.test(location.protocol)?location.origin+location.pathname:"https://derektan0819.github.io/brader/";
const UA=navigator.userAgent||"";
const IOS=/iPhone|iPad|iPod/.test(UA)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const ANDROID=/Android/i.test(UA), PHONE=IOS||ANDROID;
const STANDALONE=navigator.standalone===true||!!(window.matchMedia&&matchMedia("(display-mode: standalone)").matches);
const INAPP=/FBAN|FBAV|FB_IAB|Instagram|\bLine\/|MicroMessenger|XiaoHongShu|xhsdiscover|TikTok|musical_ly|BytedanceWebview/i.test(UA);
Object.assign(IC,{next:'<path d="M9 18l6-6-6-6"/>',chart:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',debt:'<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20M6 15h4"/>',share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  tool:'<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',phone:'<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>'});
// 这些小记号只存在这台设备，不放进备份
const OBKEY="brader-ob";
const OB=(()=>{ try{ return JSON.parse(localStorage.getItem(OBKEY)||"{}")||{}; }catch(e){ return {}; } })();
function obSet(k,v){ OB[k]=v; try{ localStorage.setItem(OBKEY,JSON.stringify(OB)); }catch(e){} }
// 「本月计划」（mplan）是网站自己记的，不算新资料
const dataSig=()=>{ const s=canon({S:Object.assign({},S,{lastBackup:0,mplan:0}),goals:GOALS}); let h=5381; for(let i=0;i<s.length;i++) h=(Math.imul(h,33)^s.charCodeAt(i))>>>0; return s.length+"-"+h; };
// 要备份：有存钱（或已存金额）以后还没备份过；备份过的话，有新资料而且离上次备份 30 天以上（第 24 轮：7 天太常提醒）
// 按过「先不用」：安静 30 天（OB.bkSkip 存日期；旧版存的是资料签名，照旧比对）
const BK_DAYS=30;
const needBackup=()=>{ if(!GOALS.length) return false; const s=dataSig(); if(OB.bk===s||OB.bkSkip===s) return false;
  if(typeof OB.bkSkip==="string"&&YMDRE.test(OB.bkSkip)&&daysAgo(OB.bkSkip)<BK_DAYS) return false;
  if(!S.lastBackup) return GOALS.some(g=>g.saved>0||(g.log||[]).some(l=>!l.base)); return daysAgo(S.lastBackup)>=BK_DAYS; };
// 请浏览器不要自动清掉这个网站的资料（不会跳窗口，答不答应由浏览器决定，画面上不说）
function askPersist(){ if(OB.persist) return; try{ const st=navigator.storage; if(st&&typeof st.persist==="function"&&GOALS.some(g=>g.saved>0)){ obSet("persist",1); const r=st.persist(); if(r&&r.catch) r.catch(()=>{}); } }catch(e){} }
let BIP=null;
addEventListener("beforeinstallprompt",e=>{ e.preventDefault(); BIP=e; softRender(); });
addEventListener("appinstalled",()=>{ BIP=null; obSet("home",1); softRender(); });

/* 建好目标后问一次收入和开销，可以跳过 */
// 跳过的人：建第二个目标的时候再温和地问一次，只多问这一次
function afterGoal(g){ const n=GOALS.filter(x=>x.status!=="done").length; if(S.income||OB.income&&(OB.income2||n<2)){ askPay(); return; }
  setTimeout(()=>{ if($("#shade")||S.income||VIEW.page!=="goal"||VIEW.id!==g.id){ askPay(); return; } if(OB.income) obSet("income2",1); else obSet("income",1); openSetup(g,{pay:!payDay()&&!OB.payAsk&&GOALS.length===1}); },1600); }
/* 救命的钱是网站先估的（RM20,000）：知道收入和开销以后，照 Brader 的月数提议改，期限照每月盈余算。用户自己填的金额不劝 */
function efEstGoal(){ return GOALS.find(g=>g.type==="emergency"&&g.status==="active"&&g.extra&&g.extra.efEst)||null; }
function maybeEFFix(after){ const g=efEstGoal(); if(!g||!(S.expense>0)){ if(after) after(); return; }
  const mo=efMonths(S), rec=Math.round(S.expense*mo/10)*10, sur=S.income-S.expense;
  if(Math.abs(rec-g.target)<10){ delete g.extra.efEst; save(); if(after) after(); return; }
  const n=sur>0?Math.max(12,Math.ceil(Math.max(0,rec-g.saved)/sur)):null, due=n?addMonthsYM(n):g.deadline;
  modal({title:"救命的钱要存多少",body:`<p class="ctext" id="efFix">照你的收入和开销，Brader 建议存 <b>${rm(rec)}</b>（${mo} 个月的开销）。</p><p>${n?`你每月剩 ${rm(sur)}，大约 ${durTxt(n)}存满（${ymLabel(due)}）。`:"你现在每个月没有盈余，先看看哪一项大开销可以减少。"}现在的 ${rm(g.target)} 是还没填开销的时候先估的。</p>`,
    foot:`<button class="btn ghost" type="button" id="efKeep">保留 ${rm(g.target)}</button><button class="btn pri" type="button" id="efUse">改成 ${rm(rec)}</button>`,focus:"#efUse",
    onMount:()=>{ $("#efKeep").onclick=()=>{ delete g.extra.efEst; save(); closeSheet(); if(after) after(); };
      $("#efUse").onclick=()=>{ const snap=undoSnap(), view={page:VIEW.page,id:VIEW.id};
        g.log.forEach(l=>{ l.base=true; }); g.start=today(); g.startAmt=g.saved; g.target=rec; g.deadline=due; delete g.extra.efEst;
        save(); closeSheet(); render(); offerUndo(`救命的钱改成 ${rm(rec)}，${ymLabel(due)} 存满`,snap,view); if(after) after(); }; }}); }
/* 建好第一个目标：一个窗口问完。1/2 收入和开销（结果直接显示在下面）→ 2/2 发薪日。两步都可以先跳过 */
function openSetup(g,o={}){ const pay=!!o.pay, N=pay?2:1, tag=k=>N>1?` <span class="stepn">${k}/${N}</span>`:"";
  let res=false;
  const resHTML=()=>{ const st=stat(g), m=st.budget||st.monthly, sur=S.income-S.expense, others=activeSorted().filter(x=>x.id!==g.id).reduce((a,x)=>a+planM(x,stat(x)),0);
    return `<p class="ainfo setres" id="oEase">${sur<=0?`<span class="wn">△ 现在每个月没有盈余</span>，先看看哪一项大开销可以减少`:easeHTML(m,sur-others,others)}</p>`; };
  const step2=()=>{ obSet("payAsk",1); const h=$("#mTitle"), sp=$("#sheetRoot .mhead p"), f=$("#incForm"); if(!h||!f) return;
    h.innerHTML="你哪一天发薪水？"+tag(2); if(sp) sp.textContent="每个月发薪水那天回来一次：对一下上个月存了没有，这个月要存多少。";
    f.innerHTML=`<div class="mbody">${payFormHTML()}</div><div class="mfoot"><button class="btn ghost" type="button" id="cClose">先跳过</button><button class="btn pri" type="button" id="cOk">好了</button></div>`;
    f.onsubmit=e=>e.preventDefault(); bindPayForm(); const d=$("#cPay [aria-pressed=true]"); if(d&&!isPh()) d.focus(); };
  const next=()=>{ if(pay) step2(); else closeSheet(); };
  modal({title:"这个目标难不难？"+tag(1),sub:"填两个数字就能算。资料只存在你的设备里。",form:"incForm",focus:isPh()?"#oGo":null,
    body:`<div class="two"><div class="field" id="fOI"><label for="oI">${incOn()?"收入少的月份":"每月净收入"}</label><div class="inp"><span>RM</span><input id="oI" type="number" inputmode="decimal" min="0" step="any" placeholder="4000" value="${o.res&&S.income?S.income:""}"></div><div class="ferr"></div></div>
      <div class="field" id="fOE"><label for="oE">每月开销</label><div class="inp"><span>RM</span><input id="oE" type="number" inputmode="decimal" min="0" step="any" placeholder="2500" value="${o.res&&S.income?S.expense:""}"></div><div class="ferr"></div></div></div>
      <p class="sub" style="margin:0">净收入是扣完 EPF、SOCSO、所得税之后真正进户口的钱。${incOn()?"":"收入每个月不一样？先填收入少的月份。"}不知道开销多少？<button class="linkbtn" type="button" id="oSpend">帮我算</button></p>
      <div id="oRes" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="oSkip">先跳过</button><button class="btn pri" type="submit" id="oGo">算一下</button>`,
    onMount:()=>{ const btn=$("#oGo");
      const show=()=>{ res=true; $("#oRes").innerHTML=resHTML(); btn.textContent=pay?"下一步":"好了"; };
      $("#oSkip").onclick=next; $("#oSpend").onclick=()=>openSpend({goal:g,setup:{pay}});
      ["#oI","#oE"].forEach(id=>$(id).addEventListener("input",()=>{ if(!res) return; res=false; $("#oRes").innerHTML=""; btn.textContent="算一下"; }));
      $("#incForm").onsubmit=e=>{ e.preventDefault(); if(res){ next(); return; }
        const a=readNum("#oI",{required:true,gt:0,label:"每月净收入",max:1e7}), b=readNum("#oE",{required:true,min:0,label:"每月开销",max:1e7});
        fieldErr("#fOI",a.err||""); fieldErr("#fOE",b.err||""); if(a.err){ $("#oI").focus(); return; } if(b.err){ $("#oE").focus(); return; }
        S.income=a.v; if(incOn()&&a.v>S.incAvg) S.incAvg=a.v; S.expense=b.v; save(); render();
        let sync=true; maybeEFFix(()=>{ if(sync) show(); else openSetup(g,{pay,res:1}); }); sync=false; }; // 救命的钱要改金额的话，先问那个，回来再接着
      if(o.res&&S.income) show();
    }});
}

/* 留住你的计划：发薪日提醒、主屏幕、备份 */
function keepRows(){
  if(!GOALS.length) return [];
  const row=(id,ic,t,d,b)=>`<div class="kb-r"><span class="kb-ic" aria-hidden="true">${svgI(ic)}</span><span class="kb-t">${t}<span class="vh">：${d}</span></span><button class="linkbtn kb-b" type="button" id="${id}">${b} ›</button></div>`; // 第 18 轮：一行小提示
  let rows=[];
  if(!OB.keepOff){
    const home=PHONE&&!STANDALONE&&!OB.home?row("kHome","phone",INAPP?"先用浏览器打开，资料才存得稳":IOS?"加到主屏幕，资料更安全":"加到主屏幕，打开就像 App",INAPP?"这个 App 里的浏览器存不稳资料。":IOS?"iPhone 的 Safari 可能清掉太久没打开的网站资料，加到主屏幕更安全。":"打开就像 App，不用再找链接。",BIP?"安装":"怎么做",IOS):"";
    rows=[home]; // 第 13 轮：发薪日提醒只在「我的 → 发薪日」（同一个窗口，不放两次）
  }
  if(S.spend&&S.spend.d&&daysAgo(S.spend.d)>=90) rows.push(row("kSpend","clock","开销 3 个月没复查了","花费有变的话，每月能存多少也会变。","复查"));
  if(needBackup()) rows.push(kbBakRow());
  return rows.filter(Boolean); }
function keepHTML(){ if(isPh()) return ""; const rows=keepRows(); if(!rows.length) return "";
  return `<section class="card mt todo keep" id="keep"><div class="chead"><div><h2>留住你的计划</h2></div><button class="kx" type="button" id="kOff" aria-label="先不用">×</button></div>${rows.join("")}</section>`;
}
function bindKeep(){ const on=(id,f)=>{ const el=$(id); if(el) el.onclick=f; };
  on("#kCal",openCal); on("#kBak",downloadBackup); on("#kSpend",()=>openSpend());
  on("#kHome",()=>{ if(BIP){ const p=BIP; BIP=null; p.prompt(); p.userChoice.then(c=>{ if(c&&c.outcome==="accepted") obSet("home",1); softRender(); }).catch(()=>{}); } else openHome(); });
  on("#kOff",()=>{ obSet("keepOff",1); obSet("bkSkip",today()); render(); }); }

/* 发薪日提醒：做成日历文件，提醒里不写金额 */
const PAY_T="发薪日：先存钱给未来的自己", PAY_D="打开 Brader 财务目标，把这个月要存的钱存进去：";
function nextPay(day){ const n=new Date(), at=(y,m)=>new Date(y,m,day==="L"?new Date(y,m+1,0).getDate():+day,9,0,0); let d=at(n.getFullYear(),n.getMonth()); if(d<=n) d=at(n.getFullYear(),n.getMonth()+1); return d; }
const icsTime=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+"T"+pad(d.getHours())+pad(d.getMinutes())+"00";
const icsEsc=t=>String(t).replace(/\\/g,"\\\\").replace(/([,;])/g,"\\$1").replace(/\r?\n/g,"\\n");
function icsFold(line){ const enc=new TextEncoder(); let out="", cur="", n=0; for(const ch of line){ const w=enc.encode(ch).length; if(n+w>73){ out+=cur+"\r\n "; cur=""; n=0; } cur+=ch; n+=w; } return out+cur; }
const payRule=day=>`FREQ=MONTHLY;BYMONTHDAY=${day==="L"?-1:+day}`;
function payIcs(day){ const a=nextPay(day), b=new Date(a.getTime()+9e5), now=new Date();
  const stamp=now.getUTCFullYear()+pad(now.getUTCMonth()+1)+pad(now.getUTCDate())+"T"+pad(now.getUTCHours())+pad(now.getUTCMinutes())+pad(now.getUTCSeconds())+"Z";
  return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Brader//Financial Goals//ZH","CALSCALE:GREGORIAN","METHOD:PUBLISH","BEGIN:VEVENT",`UID:brader-payday@${location.hostname||"brader.local"}`,`DTSTAMP:${stamp}`,`DTSTART:${icsTime(a)}`,`DTEND:${icsTime(b)}`,`RRULE:${payRule(day)}`,
    `SUMMARY:${icsEsc(PAY_T)}`,`DESCRIPTION:${icsEsc(PAY_D+APP_URL)}`,`URL:${APP_URL}`,"BEGIN:VALARM","ACTION:DISPLAY",`DESCRIPTION:${icsEsc(PAY_T)}`,"TRIGGER:PT0M","END:VALARM","END:VEVENT","END:VCALENDAR"].map(icsFold).join("\r\n")+"\r\n"; }
function payGoogle(day){ const a=nextPay(day), b=new Date(a.getTime()+9e5); let tz="Asia/Kuala_Lumpur"; try{ tz=Intl.DateTimeFormat().resolvedOptions().timeZone||tz; }catch(e){}
  return "https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:PAY_T,details:PAY_D+APP_URL,dates:icsTime(a)+"/"+icsTime(b),recur:"RRULE:"+payRule(day),ctz:tz}).toString(); }
// 发薪日：存在资料里（S.payday，可选，备份会带着走）；以前只存在这台设备的（OB.pay）也认得
const PAYRE=/^([1-9]|1\d|2[0-8]|L)$/;
const payDay=()=>PAYRE.test(String(S.payday||""))?String(S.payday):OB.cal&&PAYRE.test(String(OB.pay||""))?String(OB.pay):"";
const payTxt=d=>d==="L"?"每月最后一天":`每月 ${d} 号`;
// first：建好第一个目标、看到结果以后问一次（可以跳过）
const PAYCH=[["1","1 号"],["7","7 号"],["15","15 号"],["25","25 号"],["28","28 号"],["L","月底"]];
function payFormHTML(){ const cur=String(payDay()||"25"), inCh=PAYCH.some(c=>c[0]===cur);
  const opts=[...Array.from({length:28},(_,i)=>[String(i+1),`每月 ${i+1} 号`]),["L","每月最后一天"]].map(([v,t])=>`<option value="${v}"${v===String(cur)?" selected":""}>${t}</option>`).join("");
  return `<div class="field"><label for="cDay" id="cDayL">发薪日</label>
      <div class="paych" id="cPay" role="group" aria-labelledby="cDayL">${PAYCH.map(([v,t])=>`<button class="btn ghost pdc" type="button" data-pd="${v}" aria-pressed="${v===cur}">${t}</button>`).join("")}<button class="btn ghost pdc pdo" type="button" id="cOther" aria-pressed="${!inCh}" aria-expanded="${!inCh}" aria-controls="cMore">其他日子…</button></div>
      <div class="inp pdsel" id="cMore"${inCh?" hidden":""}><select id="cDay">${opts}</select></div></div>
      <p class="sub" style="margin:0 0 10px">要的话，顺手加进日历提醒你（提醒里不会写你的金额）：</p>
      <div class="bk"><button class="btn ghost" type="button" id="cIcs">${svgI("cal")}加到日历</button><button class="btn ghost" type="button" id="cG">用 Google 日历</button></div>`; }
function bindPayForm(){ $("#cClose").onclick=closeSheet;
      { const sel=$("#cDay"), more=$("#cMore"), mark=()=>{ const v=sel.value, inCh=PAYCH.some(c=>c[0]===v); $("#cPay").querySelectorAll("[data-pd]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.pd===v))); $("#cOther").setAttribute("aria-pressed",String(!inCh)); $("#cOther").setAttribute("aria-expanded",String(!more.hidden)); };
        $("#cPay").querySelectorAll("[data-pd]").forEach(b=>b.onclick=()=>{ sel.value=b.dataset.pd; more.hidden=true; mark(); });
        $("#cOther").onclick=()=>{ more.hidden=false; mark(); sel.focus(); };
        sel.addEventListener("change",mark); }
      const keep=()=>{ const v=$("#cDay").value; S.payday=v; obSet("pay",v); save(); return v; };
      const fin=msg=>{ keep(); obSet("cal",1); toast(msg,"info"); closeSheet(); render(); };
      $("#cOk").onclick=()=>{ const v=keep(); closeSheet(); render(); toast(`好，${payTxt(v)}回来记一笔`); };
      $("#cIcs").onclick=()=>{ const blob=new Blob([payIcs($("#cDay").value)],{type:"text/calendar;charset=utf-8"}), a=document.createElement("a"), url=URL.createObjectURL(blob); a.href=url; a.download="发薪日提醒.ics"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000); fin("下载好之后打开文件，就能加进日历"); };
      $("#cG").onclick=()=>{ window.open(payGoogle($("#cDay").value),"_blank","noopener"); fin("在 Google 日历按「保存」就好了"); }; }
function openPay(o={}){ if(o.first) obSet("payAsk",1);
  modal({title:o.first?"你哪一天发薪水？":"发薪日",sub:"每个月发薪水那天回来一次：对一下上个月存了没有，这个月要存多少。",body:payFormHTML(),
    foot:`<button class="btn ghost" type="button" id="cClose">${o.first?"先跳过":"关闭"}</button><button class="btn pri" type="button" id="cOk">好了</button>`,focus:"#cPay [aria-pressed=true]",onMount:bindPayForm});
}
const openCal=()=>openPay();
// 第一个目标建好、看到结果（和收入、难度的窗口）以后，问一次发薪日
let PAYT=0;
function askPay(){ if(payDay()||OB.payAsk||GOALS.length!==1) return; clearTimeout(PAYT); let n=0;
  const tick=()=>{ if(payDay()||OB.payAsk||GOALS.length!==1) return; if($("#shade")||$("#pzStage")||PZHOLD||$("#toastRoot .tact")&&n<12){ if(++n<240) PAYT=setTimeout(tick,250); return; } openPay({first:true}); };
  PAYT=setTimeout(tick,1600); }

/* 加到主屏幕。iPhone 主屏幕上的 App 和 Safari 资料是分开的，所以先复制资料再搬过去 */
const CODEHD="BRADER1:";
function toCode(){ const b=new TextEncoder().encode(JSON.stringify(saveObj())); let s=""; for(let i=0;i<b.length;i+=8192) s+=String.fromCharCode.apply(null,b.subarray(i,i+8192)); return CODEHD+btoa(s); }
function fromCode(t){ const c=(String(t||"").replace(/\s+/g,"").match(/BRADER1:[A-Za-z0-9+\/=]+/)||[""])[0]; if(!c.startsWith(CODEHD)) throw 0; const s=atob(c.slice(CODEHD.length)), b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); const r=loadData(new TextDecoder().decode(b)); if(r.bad) throw 0; return r.v; }
async function copyText(t){ try{ await navigator.clipboard.writeText(t); return true; }catch(e){}
  try{ const a=document.createElement("textarea"); a.value=t; a.setAttribute("readonly",""); a.style.cssText="position:fixed;top:0;left:0;opacity:0"; ($("#shade")||document.body).appendChild(a); a.select(); a.setSelectionRange(0,t.length); const r=document.execCommand("copy"); a.remove(); return r; }catch(e){ return false; } }
function openPaste(code){
  modal({title:"贴上资料",sub:"把刚才复制的资料贴到这里，现在这里的资料会被取代。",
    body:`<div class="field" id="fCode"><label for="pCode">你的资料</label><div class="inp"><textarea id="pCode" autocomplete="off" autocapitalize="off" spellcheck="false">${esc(code||"")}</textarea></div><div class="ferr"></div></div>`,
    foot:`<button class="btn ghost" type="button" id="pNo">取消</button><button class="btn pri" type="button" id="pGo">恢复资料</button>`,focus:code?"#pGo":"#pCode",
    onMount:()=>{ $("#pNo").onclick=closeSheet; $("#pGo").onclick=()=>{ try{ askRestore(fromCode($("#pCode").value)); }catch(e){ fieldErr("#fCode","这不是规划器的资料，请回去再复制一次"); } }; }});
}
async function pasteRestore(){ let t=""; try{ t=await navigator.clipboard.readText(); }catch(e){}
  const has=!!t&&t.includes(CODEHD);
  if(has&&hasData()) return openPaste(t.trim()); // 这里已经有资料（目标或债）：先让用户看到「会被取代」，按了才换
  if(has){ let d=null; try{ d=fromCode(t); }catch(e){} if(d&&askRestore(d)){ copyText("").catch(()=>{}); return; } if(d) return; }
  openPaste(); }
/* 第一次存钱之后，问一次怎么把资料保住（每台设备只问一次） */
function safeKind(){ if(OB.safeAsk||!GOALS.length) return ""; if(INAPP) return "inapp"; if(IOS&&!STANDALONE&&!OB.home) return "ios"; return needBackup()?"backup":""; }
let SAFET=0;
function askSafe(){ askPersist(); clearTimeout(SAFET); let n=0; const tick=()=>{ const k=safeKind(); if(!k) return; if($("#pzStage")||$("#shade")||$(".flyamt")||$("#toastRoot .tact")){ if(++n<100) SAFET=setTimeout(tick,250); return; } showSafe(k); }; SAFET=setTimeout(tick,600); }
function showSafe(k){ obSet("safeAsk",1);
  const T={ios:["先把资料保住","你的资料只存在这台手机，没有上传到任何地方。<b>iPhone 的 Safari 超过 7 天没打开这个网站，资料可能会被清掉。</b>加到主屏幕之后就安全多了。","加到主屏幕"],
    inapp:["这里存不稳资料","你现在用的是 App 里面的浏览器，<b>资料可能留不住。</b>换到 Safari 或 Chrome 打开，再继续存钱。","看怎么做"],
    backup:["存一份备份",`你的资料只存在这个浏览器，没有上传到任何地方。<b>下载一份备份</b>，换${PHONE?"手机":"电脑"}或资料不见时，可以一键恢复。`,"下载备份"]}[k];
  modal({title:T[0],body:`<p class="ctext" id="sfTxt">${T[1]}</p>${k==="backup"?"":'<p class="sub" style="margin:12px 0 0"><button class="linkbtn" type="button" id="sfBak">或者先下载一份备份</button></p>'}`,
    foot:`<button class="btn ghost" type="button" id="sfLater">先不用</button><button class="btn pri" type="button" id="sfGo">${T[2]}</button>`,focus:"#sfGo",
    onMount:()=>{ $("#sfLater").onclick=closeSheet; const bak=()=>{ downloadBackup(); closeSheet(); }; if($("#sfBak")) $("#sfBak").onclick=bak; $("#sfGo").onclick=k==="backup"?bak:openHome; }}); }
function openHome(){
  const foot=`<button class="btn ghost" type="button" id="hLater">等下再做</button><button class="btn pri" type="button" id="hDone">我做好了</button>`;
  const bind=()=>{ $("#hLater").onclick=closeSheet; $("#hDone").onclick=()=>{ obSet("home",1); closeSheet(); render(); };
    const c=$("#hCopy"); if(c) c.onclick=async()=>{ const r=await copyText(toCode()); c.textContent=r?"✓ 已复制":"复制不了，请改用下载备份"; };
    const l=$("#hLink"); if(l) l.onclick=async()=>{ const r=await copyText(APP_URL); l.textContent=r?"✓ 已复制":APP_URL; }; };
  if(INAPP) return modal({title:"先用浏览器打开",sub:"这个 App 里的浏览器存不稳资料，也不能加到主屏幕。",
    body:`<ol class="hsteps"><li><b>复制你的资料</b><span>到了浏览器就可以贴回来。</span><button class="btn ghost sm" type="button" id="hCopy">复制我的资料</button></li>
      <li><b>按右上角的菜单</b><span>选「用浏览器打开」。打不开的话，复制链接贴到 ${IOS?"Safari":"Chrome"}。</span><button class="btn ghost sm" type="button" id="hLink">复制链接</button></li>
      <li><b>在浏览器按「贴上资料」</b><span>再回到这里的步骤，把它加到主屏幕。</span></li></ol>`,foot,onMount:bind});
  if(IOS) return modal({title:"加到主屏幕",sub:"iPhone 的 Safari 可能清掉太久没打开的网站资料。加好之后打开就像 App，资料也更安全。",
    body:`<ol class="hsteps"><li><b>复制你的资料</b><span>主屏幕上的 App 和 Safari 的资料是分开的，先复制才搬得过去。</span><button class="btn ghost sm" type="button" id="hCopy">复制我的资料</button></li>
      <li><b>按 Safari 下面的分享按钮</b><span>往下找，选「添加到主屏幕」。</span></li>
      <li><b>从主屏幕打开 Brader</b><span>按「贴上资料」，资料就搬好了。</span></li></ol>`,foot,focus:"#hCopy",onMount:bind});
  modal({title:"加到主屏幕",sub:"加好之后打开就像 App，资料会自动跟着过去。",
    body:`<ol class="hsteps"><li><b>按浏览器右上角的 ⋮</b><span>打开浏览器的菜单。</span></li><li><b>选「添加到主屏幕」或「安装应用」</b><span>再按「添加」。</span></li><li><b>从主屏幕打开 Brader</b><span>以后就从这里打开。</span></li></ol>`,foot,onMount:bind});
}

/* 带目标的链接：网址加 ?g=一句话，点开就填好（不会自己建目标，不带任何追踪）。打开后马上把网址变回干净的 */
const GLINK=t=>APP_URL.replace(/index\.html$/,"")+"?g="+encodeURIComponent(t);
const gText=t=>String(t||"").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]/g," ").replace(/\s+/g," ").trim().slice(0,60);
// 第 20 轮：存钱链接 ?save=<目标代号>&amt=<金额，可以没有>。点开只打开存钱窗口，还是要自己按住（或按「存钱」）才会存
const SLINK=(id,a)=>APP_URL.replace(/index\.html$/,"")+"?save="+encodeURIComponent(id)+(a>0?"&amt="+a:"");
function openSaveLink(){ let id="", a=0; try{ const q=new URLSearchParams(location.search); if(!q.has("save")) return; id=String(q.get("save")||"").slice(0,80); a=Math.round((parseFloat(q.get("amt"))||0)*100)/100; q.delete("save"); q.delete("amt"); const s=q.toString(); history.replaceState(history.state,"",location.pathname+(s?"?"+s:"")+location.hash); }catch(e){ return; }
  if(BROKEN) return; const g=GOALS.find(x=>x.id===id)||GOALS.find(x=>x.name===id);
  if(!g){ toast("这条存钱链接找不到目标：要用做链接的同一部手机、同一个浏览器打开","info",{ms:5000}); return; }
  if(g.status!=="active"||g.saved>=g.target){ toast(`「${g.name}」${g.status==="done"?"已经完成了":g.status==="paused"?"暂停中":"金额够了"}，这次不用存`,"info",{ms:4000}); return; }
  go("goal",g.id); setTimeout(()=>{ openQuick(g); if(a>0&&a<=MAXRM){ const i=$("#qAmt"); if(i){ i.value=String(a); i.dispatchEvent(new Event("input",{bubbles:true})); } } },REDUCE.matches?50:400); }
function openSLink(){ const live=activeSorted().filter(x=>x.saved<x.target&&!isExp(x,stat(x))); if(!live.length){ toast("现在没有要存的目标","info"); return; }
  modal({title:"做一条存钱链接",sub:"点开链接，就打开这个目标的存钱窗口。还是要你自己按住（电脑按「存钱」）才会存。",
    body:`<div class="field"><label for="slG">存进哪一个目标</label><div class="inp"><select id="slG">${live.map(g=>`<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></div></div>
      <div class="field" id="fSL"><label for="slA">金额 <span class="opt-t">（留空 = 每次用那个月建议的金额）</span></label><div class="inp"><span>RM</span><input id="slA" type="number" inputmode="decimal" min="0" step="any" placeholder="留空" autocomplete="off"></div><div class="ferr"></div></div>
      <div class="field"><label for="slUrl">链接</label><div class="inp"><input class="glurl" id="slUrl" type="text" readonly></div></div>
      <div class="slhow"><b>发薪日自动打开（iPhone）</b><ol><li>打开「捷径」App →「自动化」→ 新自动化 →「每月」，选发薪那天。</li><li>动作选「打开 URL」，贴上这条链接，关掉「运行前询问」。</li></ol>${IOS&&STANDALONE?'<p class="wn">你现在是从主屏幕图标打开的。捷径会用 Safari 打开链接，Safari 里的资料跟这里不一样，要先在 Safari 也放好资料（工具 → 备份与恢复）。</p>':"<p>链接里只有目标的代号和金额，没有你其他的资料。要用同一部手机、同一个浏览器打开，才找得到目标。</p>"}</div>`,
    foot:`<button class="btn ghost" type="button" id="slNo">关闭</button><button class="btn pri" type="button" id="slCopy">复制链接</button>`,focus:"#slG",
    onMount:()=>{ const paint=()=>{ const a=Math.round((parseFloat($("#slA").value)||0)*100)/100; $("#slUrl").value=SLINK($("#slG").value,a>0&&a<=MAXRM?a:0); $("#slCopy").textContent="复制链接"; };
      $("#slG").onchange=paint; $("#slA").addEventListener("input",paint); paint(); $("#slNo").onclick=closeSheet; $("#slUrl").onfocus=()=>$("#slUrl").select();
      $("#slCopy").onclick=async()=>{ const u=$("#slUrl").value; if(await copyText(u)){ $("#slCopy").textContent="✓ 已复制"; toast("链接已复制","ok",{force:true}); } else { $("#slUrl").select(); toast("复制不了，请长按链接自己复制","info"); } }; } }); }
function openFromLink(){ let t=""; try{ const q=new URLSearchParams(location.search); if(!q.has("g")) return; t=gText(q.get("g")); q.delete("g"); const s=q.toString(); history.replaceState(history.state,"",location.pathname+(s?"?"+s:"")+location.hash); }catch(e){}
  if(!t||BROKEN) return;
  if(!GOALS.length&&!liveDebts().length){ const i=$("#wText"); if(i){ i.value=t; i.dispatchEvent(new Event("input",{bubbles:true})); return; } }
  openAdd(t); }
function openGLink(){
  modal({title:"做一条目标链接",sub:"写一句目标，别人点开链接就已经填好，自己改金额和日期就能用。",
    body:`<div class="field" id="fGL"><label for="glText">目标写一句话</label><div class="inp"><input id="glText" type="text" maxlength="60" placeholder="例如：明年去首尔 6天5夜" autocomplete="off"></div><div class="ferr"></div></div>
      <div id="glOut" aria-live="polite"></div>`,
    foot:`<button class="btn ghost" type="button" id="glNo">关闭</button><button class="btn ghost" type="button" id="glTry" disabled>点开看看</button><button class="btn pri" type="button" id="glCopy" disabled>复制链接</button>`,focus:"#glText",
    onMount:()=>{ let url="", txt=""; $("#glNo").onclick=closeSheet;
      const paint=()=>{ txt=gText($("#glText").value); const ok=txt.length>=2; url=ok?GLINK(txt):""; $("#glCopy").disabled=$("#glTry").disabled=!ok; $("#glCopy").textContent="复制链接"; if(!ok){ $("#glOut").innerHTML=""; return; }
        const d=DEBT_TXT.test(txt), G=d?null:guess(txt);
        $("#glOut").innerHTML=`<div class="est"><dl><dt>点开会看到</dt><dd>${d?"还债计划":`${icon(G)} ${esc(G.name)}${G.rough?"，金额让对方自己填":` · ${rm(G.target)} · ${durTxt(G.months)}`}`}</dd><dt>链接</dt><dd><input class="glurl" id="glUrl" type="text" readonly aria-label="链接" value="${esc(url)}"></dd></dl></div><p class="sub" style="margin:10px 0 0">链接里只有这一句话，没有你的资料，也没有追踪。</p>`;
        const u=$("#glUrl"); u.onfocus=()=>u.select(); };
      $("#glText").addEventListener("input",paint);
      $("#glTry").onclick=()=>{ if(!url) return; const t=txt; closeSheet(); setTimeout(()=>openAdd(t),REDUCE.matches?0:180); };
      $("#glCopy").onclick=async()=>{ if(!url) return; if(await copyText(url)){ $("#glCopy").textContent="✓ 已复制"; toast("链接已复制","ok",{force:true}); } else { const u=$("#glUrl"); if(u) u.select(); toast("复制不了，请长按链接自己复制","info"); } };
    }}); }
/* 分享：只分享链接，不带任何金额 */
async function shareApp(){ const d={title:"Brader 财务目标",text:"写下你的财务目标，马上知道每天要存多少。免费，不用注册。",url:APP_URL};
  if(PHONE&&navigator.share){ try{ await navigator.share(d); return; }catch(e){ if(e&&e.name==="AbortError") return; } } // 电脑直接复制链接，比系统分享窗口好用
  if(await copyText(APP_URL)){ toast("链接已复制，贴给朋友就可以"); return; }
  modal({title:"分享给朋友",sub:"复制这个链接发给朋友。",body:`<div class="field"><label for="sUrl">链接</label><div class="inp"><input id="sUrl" type="text" readonly value="${esc(APP_URL)}"></div></div>`,
    foot:`<button class="btn pri" type="button" id="sOk">知道了</button>`,focus:"#sUrl",onMount:()=>{ $("#sOk").onclick=closeSheet; $("#sUrl").select(); }}); }

/* ================= 快捷键 ================= */
const MAC=/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent||"");
const PAGE_KEYS=["overview","goals","debt","ask","done","paused","tools"]; // 1–6 跟以前一样（问 Brader、成就墙、暂停中的目标现在在「工具」里面），7 = 工具
function openKeys(){
  const K=[["N","新目标"],["U","取出 / 改总额（在目标页面）"],["1 – 7","首页、目标、还债、问 Brader、成就墙、暂停的目标、工具"],["/","找题目（问 Brader）"],[(MAC?"⌥":"Alt")+" ↑ ↓","排先后（在「目标」页，先按 Tab 选好一个目标）"],["H","遮住 / 显示金额"],["T","深色 / 浅色主题"],[MAC?"⌘ Z":"Ctrl Z","撤销刚才的存钱、取出、删除记录"],["?","打开这个说明"],["Esc","关掉窗口"]];
  modal({title:"快捷键",sub:"在输入框里打字的时候，这些键不会触发。",body:`<dl class="keys">${K.map(([k,d])=>`<dt>${k.split(" ").filter(x=>x).map(x=>x==="–"?"–":`<kbd>${x}</kbd>`).join("")}</dt><dd>${d}</dd>`).join("")}</dl>`,
    foot:`<button class="btn pri" type="button" id="kOk">知道了</button>`,focus:"#kOk",onMount:()=>{ $("#kOk").onclick=closeSheet; }}); }
document.addEventListener("keydown",e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey) return;
  const t=e.target, typing=!!(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
  if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&(e.key==="z"||e.key==="Z")){ if(!typing&&!$("#shade")&&UNDO){ e.preventDefault(); doUndo(); } return; }
  if(e.metaKey||e.ctrlKey||typing||$("#shade")||MENU) return;
  const k=e.key||"";
  if(k==="?"){ e.preventDefault(); setDrawer(false); openKeys(); return; }
  if(e.shiftKey) return;
  if(k==="/"){ e.preventDefault(); if(VIEW.page!=="ask") go("ask"); const f=$("#qFind"); if(f){ f.focus(); f.select(); } return; }
  const num=/^Digit[1-7]$/.test(e.code||"")?+e.code.slice(5):/^[1-7]$/.test(k)?+k:0;
  if(num){ e.preventDefault(); go(PAGE_KEYS[num-1]); return; }
  const key=k.toLowerCase();
  if(key==="n"){ e.preventDefault(); setDrawer(false); openAdd(""); }
  else if(key==="u"){ e.preventDefault(); const g=VIEW.page==="goal"?GOALS.find(x=>x.id===VIEW.id):null; if(g&&g.status!=="done") openUpdate(g); else toast("先打开一个进行中的目标，再按 U","info"); }
  else if(key==="h"){ e.preventDefault(); setHide(!HIDE); }
  else if(key==="t"){ e.preventDefault(); setTheme(!LIGHT,$("#themeBtn")); }
});
// printing: open every section so nothing is folded away, then put them back
let PRINT_OPEN=null;
addEventListener("beforeprint",()=>{ PRINT_OPEN=[...document.querySelectorAll("details.sec")].map(d=>[d,d.open]); PRINT_OPEN.forEach(([d])=>{ d.open=true; }); });
addEventListener("afterprint",()=>{ if(PRINT_OPEN) PRINT_OPEN.forEach(([d,o])=>{ d.open=o; }); PRINT_OPEN=null; });

document.documentElement.lang="zh-CN";
applyTheme(); applyHide(); applyFX(); particles(); lightRays();
if(REDUCE.addEventListener) REDUCE.addEventListener("change",()=>{ applyFX(); particles(); render(); });
$("#scrim").onclick=()=>setDrawer(false);
if(window.matchMedia) matchMedia("(min-width:961px)").addEventListener("change",e=>{ if(e.matches&&DRAWER) setDrawer(false); });
if(PHQ.addEventListener) PHQ.addEventListener("change",()=>{ applyPh(); closeSheet(); ENTER=true; render(); });
try{ const w=navRead(); if(w) VIEW=w; const st=history.state; history.replaceState({page:VIEW.page,id:VIEW.id||null,i:st&&+st.i>0?+st.i:0},"",navURL(VIEW.page,VIEW.id)); }catch(e){}
try{ const r=JSON.parse(sessionStorage.getItem("brader-ptr")||"null"); sessionStorage.removeItem("brader-ptr"); if(r&&r.v&&r.v.page&&isPh()){ VIEW=r.v; PZSEG=r.seg||PZSEG; PZT=r.t||PZT; PZPREV=r.prev||null; } }catch(e){}
try{ if(!BROKEN&&(notePlan()||!CLOUD&&LS_LAST!=null&&LS_LAST!==JSON.stringify(saveObj()))) save(); }catch(e){} // 新的月份：上个月的计划留着对账
render();
initCloud();
watchFX();
// 「留住你的计划」不再一打开就跳出来：放在「工具」里；对完账的时候顺手提醒备份
// 打开时资料读不出来：原文已经另外存好，告诉用户、给他下载
function showBroken(){ if(!BROKEN) return; const B0=BROKEN, P=prevData(), PV=P&&dataSum(P.d.goals,P.d.S.debts);
  modal({title:"之前的资料读不出来",sub:"原因："+esc(B0.why),
    body:`<p>${B0.kept?"原本的资料另外存了一份，没有被删掉，也不会被新的资料盖掉。":"原本的资料还在这个窗口里，关掉之前请先下载。"}</p><p class="sub">先把它下载下来留着；有之前下载的备份，可以直接还原。</p>${PV?`<p class="sub">这台设备还留着上一份读得懂的资料（${PV.n} 个目标 · 已存 ${rm(PV.saved)}）。<button class="linkbtn" type="button" id="brPrev">换回上一份</button></p>`:""}<input id="brFile" type="file" accept="application/json,.json" hidden>`,
    foot:`<button class="btn ghost" type="button" id="brNo">先用空白的开始</button><button class="btn ghost" type="button" id="brRes">还原备份</button><button class="btn pri" type="button" id="brDl">下载读不出来的资料</button>`,focus:"#brDl",
    onMount:()=>{ $("#brNo").onclick=closeSheet; $("#brRes").onclick=()=>$("#brFile").click(); $("#brFile").onchange=e=>restoreFile(e.target.files[0],e.target);
      if($("#brPrev")) $("#brPrev").onclick=()=>askRestore(P.v,{prev:1});
      $("#brDl").onclick=()=>{ if(dlText(B0.raw,"读不出来的资料-"+today()+".json")){ B0.dl=1; toast("已下载","ok",{force:true}); } }; }}); }
if(BROKEN) setTimeout(showBroken,500); else { openFromLink(); openSaveLink(); }
// 测试用：网址加 ?t=1 才打开，用户看不到
if(/[?&]t=1(&|$)/.test(location.search)) window.__B={loadData,migrate,prevData,SCHEMA,merge3,openTune,tuneLate,openParts,openBuy,partTpl,partsSum,planSnap,withGoal,openLog,openMove,confirmDelete,payIn,payLine,guess,openGLink,openFromLink,recomputeSaved,fixEarn,checkDue,backDue,balRows,openBal,earned,inAcct,paidSum,notePlan,save,flowSim,flowNow,rollPlan,visOrder,orderAll,debtXOf,debtAuto,planDebt,stat,lateOf,flowWhen,fixDue,mInfo,mAlloc,stv,flowView,needBackup,saveTarget,nextUp,efFull,simDebts,monthNeed,askRestore,heroFocus,openQuick,openAdd,openProfile,openBackup,openSpend,openOvPanel,ovData,openUpdate,openEdit,openPay,openDebtX,askFind,askNums,askApplyNums,askFeat,get ASK(){ return ASK; },get S(){ return S; },get G(){ return GOALS; },render,go,wpsOf,nextWp,rm,setHide,actualSeries,openSLink,openSaveLink,sceneHTML,openSpend,spendTotal,after3,nearFull};
/* ================= 手机版：页面固定（没有回弹）+ 下拉刷新 ================= */
(()=>{ const TH=72, MAX=104, HID=-52;
  const el=document.createElement("div"); el.id="pzPtr"; el.setAttribute("aria-hidden","true");
  el.innerHTML='<svg viewBox="0 0 24 24" focusable="false"><circle class="pt" cx="12" cy="12" r="8.5"/><circle class="pa" cx="12" cy="12" r="8.5" pathLength="100"/></svg>';
  document.body.appendChild(el);
  const arc=el.querySelector(".pa"), svg=el.querySelector("svg"); let T=null, busy=false;
  const on=()=>document.documentElement.classList.contains("phone");
  // 手指底下还能往这个方向滑的内容（里面的列表滑到尽头，就轮到外面的页面）
  const mov=(n,dir)=>{ for(let e=n;e&&e!==document.body;e=e.parentElement){ if(!/auto|scroll/.test(getComputedStyle(e).overflowY)||e.scrollHeight<=e.clientHeight+1) continue; if(dir<0?e.scrollTop>0:e.scrollTop+e.clientHeight<e.scrollHeight-1) return e; } return null; };
  const hSc=n=>{ for(let e=n;e&&e!==document.body;e=e.parentElement){ if(/auto|scroll/.test(getComputedStyle(e).overflowX)&&e.scrollWidth>e.clientWidth+1) return e; } return null; };
  const canPull=t=>!busy&&!REORD&&!$("#shade")&&!$("#pzStage")&&!PZHOLD&&pageY()<=0&&!t.closest("input,textarea,select,.pz-hold,#tabbar,.pz-ghost")&&!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||"");
  const paint=d=>{ const p=Math.min(1,d/TH); el.style.transition="none"; el.style.opacity=d>0?Math.min(1,.3+p).toFixed(2):"0"; el.style.transform=`translate(-50%,${(HID+d).toFixed(1)}px)`; arc.style.strokeDasharray=`${p>=1?100:(p*82).toFixed(1)} 100`; svg.style.transform=`rotate(${(d*3.2).toFixed(0)}deg)`; el.classList.toggle("ready",p>=1); };
  const retract=()=>{ el.style.transition=""; el.classList.remove("ready"); el.style.opacity="0"; el.style.transform=`translate(-50%,${HID}px)`; };
  const refresh=()=>{ busy=true; el.style.transition=""; el.classList.remove("ready"); el.classList.add("spin"); arc.style.strokeDasharray=""; svg.style.transform=""; el.style.opacity="1"; el.style.transform=`translate(-50%,${HID+64}px)`;
    try{ sessionStorage.setItem("brader-ptr",JSON.stringify({v:VIEW,seg:PZSEG,t:PZT,prev:PZPREV})); }catch(e){}
    setTimeout(()=>location.reload(),520); };
  const end=ok=>{ const t=T; T=null; if(!t||!t.pull) return; if(ok&&t.d>=TH) refresh(); else retract(); };
  document.addEventListener("touchstart",e=>{ if(!on()) return; if(e.touches.length!==1){ end(false); return; } const t=e.touches[0], tg=e.target.nodeType===1?e.target:e.target.parentElement; T={x0:t.clientX,y0:t.clientY,y:t.clientY,axis:"",tg,ok:canPull(tg),pull:false,block:false,free:false,d:0,base:0}; },{passive:true,capture:true});
  document.addEventListener("touchmove",e=>{ if(!T||!on()) return; if(e.touches.length!==1){ end(false); return; }
    const t=e.touches[0], dx=t.clientX-T.x0, dy=t.clientY-T.y0, step=t.clientY-T.y, stop=()=>{ if(e.cancelable) e.preventDefault(); }; T.y=t.clientY;
    if(busy||REORD){ stop(); return; }
    if(!T.axis){ if(Math.abs(dx)<5&&Math.abs(dy)<5) return; T.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
      if(T.axis==="x") T.free=!!(T.tg.closest("input,textarea")||hSc(T.tg));
      else if(!mov(T.tg,dy>0?-1:1)){ if(T.ok&&dy>0){ T.pull=true; T.base=dy; const b=$("#topbar").getBoundingClientRect(); el.classList.remove("spin"); el.style.top=(b.height?b.bottom:0)+"px"; } else T.block=true; } }
    if(T.axis==="x"){ if(!T.free) stop(); return; }
    const m=step?mov(T.tg,step>0?-1:1):null;
    if(T.pull){ stop(); if(T.d<=0&&m){ m.scrollTop-=step; T.base+=step; return; } const raw=dy-T.base; T.d=raw>0?MAX*(1-Math.exp(-raw/120)):0; paint(T.d); return; }
    if(T.block){ stop(); if(m) m.scrollTop-=step; return; }
    if(step&&!m) stop();
  },{passive:false,capture:true});
  document.addEventListener("touchend",e=>{ if(!e.touches.length) end(true); },{passive:true,capture:true});
  document.addEventListener("touchcancel",()=>end(false),{passive:true,capture:true});
  document.addEventListener("focusout",()=>setTimeout(()=>{ if(on()&&window.scrollY) window.scrollTo(0,0); },120));
})();
/* 没网也能打开：只在正式网址注册，本地文件不用 */
if("serviceWorker" in navigator&&/(^|\.)github\.io$|^localhost$|^127\.0\.0\.1$/.test(location.hostname)) addEventListener("load",()=>{ navigator.serviceWorker.register("sw.js").catch(()=>{}); });
})();
// 跳到内容：键盘第一个 Tab 停在这里，按 Enter 直接到主要内容（不用 Tab 过整个侧边栏）
(function(){ const k=document.getElementById("skipLink"); if(k) k.addEventListener("click",e=>{ e.preventDefault(); const m=document.getElementById("main"); if(m){ m.focus({preventScroll:true}); m.scrollIntoView({block:"start"}); } }); })();

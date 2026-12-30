// 금·은·동 PWA - 클라이언트 로직
const TROY_OZT_PER_TONNE = 32150.7466; // 1 tonne = 32,150.75 troy oz
const LB_PER_TONNE = 2204.62;          // 동 USD/lb -> USD/톤
const UNIT = {gold:"$", silver:"¥", copper:"$"}; // 금 USD/oz, 은 위안/kg(SGE), 동 USD/톤

const fmt = (n,d=0)=>n==null?"—":Number(n).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
const money = (k,n,d=0)=>n==null?"—":UNIT[k]+fmt(n,d);
const $ = id => document.getElementById(id);
let HIST = [];   // 월평균 (data.json)
let LIVE = {gold:null, silver:null, copper:null, ok:false};

// GitHub Actions가 갱신한 data.json은 Pages에 바로 재배포되지 않으므로 저장소 원본을 먼저 읽음
function dataUrls(){
  const m = location.hostname.match(/^(.+)\.github\.io$/), repo = location.pathname.split("/")[1];
  return (m && repo ? [`https://raw.githubusercontent.com/${m[1]}/${repo}/HEAD/data.json`] : []).concat("data.json");
}
async function fetchData(){
  for(const u of dataUrls()){
    try{ const r = await fetch(u,{cache:"no-store"}); if(r.ok) return await r.json(); }catch(e){}
  }
  return null;
}
async function fetchPrice(sym){
  const r = await fetch(`https://api.gold-api.com/price/${sym}`, {cache:"no-store"});
  if(!r.ok) throw new Error("HTTP "+r.status);
  const j = await r.json();
  if(!(+j.price>0)) throw new Error("no price");
  return +j.price;
}

let latest = {};
async function refresh(){
  const btn = $("refreshBtn"); btn.classList.add("spin");
  const [data,g,c] = await Promise.all([fetchData(), fetchPrice("XAU").catch(()=>null), fetchPrice("HG").catch(()=>null)]);
  if(data){ HIST = data.months; latest = data.latest; }
  const old = k => latest[k] ? `최근 종가 (${latest[k].at.slice(5)})` : "조회 실패";
  LIVE.gold = g!=null ? +g.toFixed(2) : latest.gold?.price ?? null;
  LIVE.copper = c!=null ? Math.round(c*LB_PER_TONNE) : latest.copper?.price ?? null;
  LIVE.silver = latest.silver?.price ?? null;
  LIVE.ok = g!=null && c!=null;
  setStatus("gSt", g!=null?"실시간":old("gold"), g!=null);
  setStatus("cSt", c!=null?"실시간 (COMEX 환산)":old("copper"), c!=null);
  setStatus("sSt", latest.silver?`상하이 현지 ${latest.silver.at.slice(5)} 기준`:"조회 실패", !!latest.silver);
  // 지난달 월평균이 비어 있으면 알림
  const now = new Date(), prev = ymd(new Date(now.getFullYear(), now.getMonth(), 0)).slice(0,7);
  const last = HIST.filter(d=>d.gold!=null&&d.silver!=null&&d.copper!=null).pop();
  $("warn").textContent = !HIST.length ? "월별 시세를 불러오지 못했습니다. 인터넷 연결을 확인하세요."
    : !last || last.m < prev ? `${prev} 월평균이 아직 모두 갱신되지 않았습니다.` : "";
  render();
  btn.classList.remove("spin");
}
function setStatus(id,txt,ok){ const el=$(id); el.textContent=txt; el.className="st "+(ok?"ok":"est"); }

function render(){
  const {gold,silver,copper} = LIVE, mul = (n,k)=>n==null?null:n*k;
  $("gVal").textContent=money("gold",gold,2);
  $("sVal").textContent=money("silver",silver);
  $("cVal").textContent=money("copper",copper);
  // 환산
  $("gOz").textContent=money("gold",gold,2)+" / oz";
  $("gT").textContent="→ "+money("gold",mul(gold,TROY_OZT_PER_TONNE))+" / 톤";
  $("sKg").textContent=money("silver",silver)+" / kg";
  $("sT").textContent="→ "+money("silver",mul(silver,1000))+" / 톤";
  $("cT").textContent=money("copper",copper)+" / 톤";
  $("cOz").textContent="→ "+money("copper",mul(copper,1/TROY_OZT_PER_TONNE),4)+" / oz";
  // 배지 + 시각
  const badge=$("liveBadge");
  if(LIVE.ok){ badge.textContent="● LIVE"; badge.className="live-badge"; }
  else{ badge.textContent="● 오프라인"; badge.className="live-badge off"; }
  const ts = new Date().toLocaleString("ko-KR",{dateStyle:"medium",timeStyle:"short"});
  $("updated").textContent = (LIVE.ok?"실시간 조회: ":"마지막 시도: ")+ts;
  $("foot").textContent = "업데이트 "+ts;
  buildTable();
  drawChart(curKey);
}

// ── 데이터(오늘 포함) ─────────────────────────────
function ymd(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
function fullData(){
  return HIST.concat([{m:ymd(new Date()),gold:LIVE.gold,silver:LIVE.silver,copper:LIVE.copper,today:true}]);
}
function buildTable(){
  const tb=$("tbody"); tb.innerHTML="";
  // 폰에서는 최신 달이 먼저 보이도록 역순
  fullData().reverse().forEach(d=>{
    const tr=document.createElement("tr");
    if(d.today) tr.className="today-row";
    tr.innerHTML=`<td>${d.today?d.m.slice(5)+" (오늘)":d.m}</td>
      <td class="g">${money("gold",d.gold)}</td><td class="s">${money("silver",d.silver)}</td><td class="c">${money("copper",d.copper)}</td>`;
    tb.appendChild(tr);
  });
}

// ── 차트 (탭 전환) ─────────────────────────────
let chart=null, curKey="gold";
const COLORS={gold:"#d4af37",silver:"#9aa0a6",copper:"#b87333"};
function drawChart(key){
  curKey=key;
  if(!window.Chart) return;
  const data=fullData();
  const labels=data.map(d=>d.m);
  const opt=(unit)=>({responsive:true,animation:false,plugins:{legend:{display:key==="norm"},tooltip:{callbacks:{label:c=>` ${unit}${c.parsed.y.toLocaleString()}`}}},
    scales:{x:{ticks:{color:"#9aa0a6",maxRotation:60,minRotation:60,font:{size:9},autoSkip:true,maxTicksLimit:8},grid:{color:"#2a2e37"}},
      y:{ticks:{color:"#9aa0a6",font:{size:10}},grid:{color:"#2a2e37"}}}});
  const line=(c)=>({borderColor:c,backgroundColor:c+"22",fill:key!=="norm",tension:.3,pointRadius:2,borderWidth:2});
  let ds, options;
  if(key==="norm"){
    const base=data[0], nz=k=>data.map(d=>d[k]==null||!base[k]?null:+(d[k]/base[k]*100).toFixed(1));
    ds=[{label:"금",data:nz("gold"),...line(COLORS.gold),fill:false},
        {label:"은",data:nz("silver"),...line(COLORS.silver),fill:false},
        {label:"동",data:nz("copper"),...line(COLORS.copper),fill:false}];
    options=opt("");
    options.plugins.legend.labels={color:"#e6e8eb"};
  }else{
    ds=[{data:data.map(d=>d[key]),...line(COLORS[key])}];
    options=opt(UNIT[key]);
  }
  if(chart) chart.destroy();
  chart=new Chart($("chart"),{type:"line",data:{labels,datasets:ds},options});
}
document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>{
  document.querySelectorAll(".tab").forEach(x=>x.classList.remove("active"));
  t.classList.add("active"); drawChart(t.dataset.k);
}));

// ── 다운로드 ─────────────────────────────
function dl(content,filename,type){
  const blob=new Blob(["﻿"+content],{type});const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();
  document.body.removeChild(a);URL.revokeObjectURL(url);
}
function downloadCSV(){
  const h="월,금(USD/oz),은(위안/kg),동(USD/톤)";
  const rows=fullData().map(d=>`${d.today?d.m+" (오늘)":d.m},${d.gold??""},${d.silver??""},${d.copper??""}`);
  dl([h,...rows].join("\r\n"),`금은동_${ymd(new Date())}.csv`,"text/csv;charset=utf-8");
}
function downloadJSON(){
  const today=ymd(new Date());
  dl(JSON.stringify({title:"금·은·동 시세",date:today,units:{gold:"USD/troy oz",silver:"CNY/kg (SGE Ag(T+D))",copper:"USD/tonne"},live:LIVE,data:fullData()},null,2),`금은동_${today}.json`,"application/json");
}

// ── PWA 설치 ─────────────────────────────
let deferredPrompt=null;
window.addEventListener("beforeinstallprompt",e=>{ e.preventDefault(); deferredPrompt=e; $("installBar").classList.add("show"); });
$("installBtn").addEventListener("click",async()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt(); await deferredPrompt.userChoice;
  deferredPrompt=null; $("installBar").classList.remove("show");
});
window.addEventListener("appinstalled",()=>$("installBar").classList.remove("show"));

// ── Service Worker ─────────────────────────────
if("serviceWorker" in navigator){
  navigator.serviceWorker.register("sw.js").catch(()=>{});
}

// ── 시작 ─────────────────────────────
$("refreshBtn").addEventListener("click",refresh);
refresh();
setInterval(refresh, 60000); // 60초마다 자동 갱신

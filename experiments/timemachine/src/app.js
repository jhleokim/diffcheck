const DATA = __DATA__;
const $ = id => document.getElementById(id);

const {sim,preambleOf,align,alignOverride,esc,wdiff,parseArticles,scanBlanks,scanRefs,scanScope,delegated,buildReview}=DiffcheckCore;
const W=DiffcheckWorkspace;
let workspace=W.create(DATA), localStore=null, storageProblem="", ready=false;
try { localStore=window.localStorage; const saved=W.load(localStore); if(saved)workspace=saved; }
catch(e){ storageProblem=e.message;localStore=null; }

/* ═══ 계약서 파일 판독 — hwpx / docx는 ZIP+XML이라 JSZip으로 직접 연다 ═══ */
function xmlText(xml, tag, paraEnd){
  // 태그 안의 텍스트만 모으고, 문단 끝에서 줄바꿈
  const out=[];
  const re=new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>|<\\/${paraEnd}>`,"g");
  let m;
  while((m=re.exec(xml))!==null){
    if(m[1]!==undefined) out.push(m[1].replace(/<[^>]+>/g,""));
    else out.push("\n");
  }
  return out.join("")
    .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"')
    .replace(/&#(\d+);/g,(_,d)=>String.fromCharCode(+d)).replace(/&amp;/g,"&");
}
function needZip(){
  if(typeof JSZip==="undefined"){
    const e=new Error("내장 압축 모듈이 누락되었습니다. 파일을 다시 빌드하거나 정상 배포본을 사용하세요. 인터넷 연결은 필요하지 않습니다.");
    e.title="모듈 로드 실패"; e.guide=true; throw e;
  }
}
async function readHwpx(buf){
  needZip();
  const z=await JSZip.loadAsync(buf);
  const names=Object.keys(z.files)
    .filter(n=>/^Contents\/section\d+\.xml$/i.test(n))
    .sort((a,b)=>(+a.match(/\d+/)[0])-(+b.match(/\d+/)[0]));
  if(!names.length) throw new Error("hwpx 구조가 아닙니다");
  let t="";
  for(const n of names) t += xmlText(await z.file(n).async("string"),"hp:t","hp:p")+"\n";
  return t;
}
async function readDocx(buf){
  needZip();
  const z=await JSZip.loadAsync(buf);
  const f=z.file("word/document.xml");
  if(!f) throw new Error("docx 구조가 아닙니다");
  return xmlText(await f.async("string"),"w:t","w:p");
}
const LEGACY={hwp:["한글(HWP) 구버전","한글에서 열고 [다른 이름으로 저장] → 형식을 «한글 문서 (*.hwpx)»로 저장한 뒤 다시 올려주세요."],
              doc:["Word 구버전(DOC)","Word에서 열고 [다른 이름으로 저장] → 형식을 «Word 문서 (*.docx)»로 저장한 뒤 다시 올려주세요."],
              pdf:["PDF","현재 버전은 PDF 본문 추출을 지원하지 않습니다. 원본 hwpx·docx가 있으면 그쪽을 올려주세요."]};
async function readContract(file){
  const ext=(file.name.match(/\.([a-z0-9]+)$/i)||[,""])[1].toLowerCase();
  if(LEGACY[ext]){ const [n,how]=LEGACY[ext]; const e=new Error(how); e.title=n; e.guide=true; throw e; }
  if(ext==="hwpx") return await readHwpx(await file.arrayBuffer());
  if(ext==="docx") return await readDocx(await file.arrayBuffer());
  if(["txt","md","html","htm","xml"].includes(ext)) return await file.text();
  const e=new Error("지원하지 않는 형식입니다. hwpx 또는 docx로 올려주세요."); e.title=ext.toUpperCase(); e.guide=true; throw e;
}

/* ═══ 3. 상태 ═══ */
let SETI=workspace.activeSet, VS=[];
let L=0,R=1,hover=-1,opened=new Set(),tab="hist",merge=new Map(),rows=[],checkSide=null;
let pendingRestore=null;
function pairKey(){return JSON.stringify([VS[L].id,VS[R].id]);}
function choiceKey(i){const r=rows[i];return JSON.stringify([VS[L].id,VS[R].id,VS[L].articles.indexOf(r.L),VS[R].articles.indexOf(r.R)]);}
function duplicateLabels(arts){const labels=arts.map(a=>a.label.replace(/\s/g,""));return new Set(labels).size!==labels.length;}
function linksForPair(a,b){if(duplicateLabels(a.articles)||duplicateLabels(b.articles))return {};return workspace.sets[SETI].links[JSON.stringify([a.id,b.id])]||{};}
function currentLinks(){return linksForPair(VS[L],VS[R]);}
function captureWorkspace(){
 if(!VS.length)return;
 const st=workspace.sets[SETI];st.versions=VS;st.choices=Object.fromEntries(merge);
 st.view={leftId:VS[L].id,rightId:VS[R].id,tab,checkSide};workspace.activeSet=SETI;
}
function persistWorkspace(){
 if(!ready)return; captureWorkspace();
 try{const when=W.save(localStore,workspace);storageProblem="";$("saveStatus").textContent="자동저장 · "+new Date(when).toLocaleTimeString("ko-KR");}
 catch(e){storageProblem=e.message;$("saveStatus").textContent="자동저장 불가 · 작업 파일 저장 필요";}
 $("saveStatus").title=storageProblem||"현재 브라우저에만 저장됩니다. 중요한 작업은 파일로 백업하세요.";
}
/* 예전 판독 규칙으로 조를 나눠 저장한 회차인지. 채택 선택이 조 순번에 묶여 있어 저장된 조 구분은 바꾸지 않고 알리기만 한다. */
function parsedDifferently(v){const s=v.source;return !!s&&typeof s.raw==="string"&&!s.derived&&parseArticles(s.raw).length!==v.articles.length;}
function loadSet(i){
 if(VS.length)captureWorkspace();SETI=i;const st=workspace.sets[i];MODE=st.mode;VS=st.versions;
 VS.forEach(v=>{v.articles.warn=v.warnings||[];v.articles.source=v.source||null;v.outdated=parsedDifferently(v);});
 const view=st.view;L=Math.max(0,VS.findIndex(v=>v.id===view.leftId));
 R=VS.findIndex(v=>v.id===view.rightId);if(R<0)R=Math.min(1,VS.length-1);
 opened=new Set();merge=new Map(Object.entries(st.choices));tab=view.tab;checkSide=view.checkSide;hover=-1;
 $("src").textContent=st.source||"";syncTabs();
}
/* 모드에 따라 같은 정렬 결과가 다른 의미를 갖는다.
   version: 버전 간 변경 추적 / override: 특약이 본문을 뒤집는 관계 */
const LABELS={
 version:{SYM:{same:"=",moved:"⇅",edited:"~",inserted:"+",deleted:"−",review:"?"},NAME:{same:"동일",moved:"번호 이동 · 참조 검토",edited:"내용 변경",inserted:"신설",deleted:"삭제",review:"정렬 확인 필요"},fold:"same",foldText:n=>"동일한 조 "+n+"개",voidL:"이 버전에 없음",voidR:"삭제됨"},
 override:{SYM:{same:"↔",moved:"↔",edited:"↔",inserted:"?",deleted:"?",unmet:"!",review:"?"},NAME:{same:"대응 관계 검토",moved:"대응 관계 검토",edited:"대응 관계 검토",inserted:"본문 대응 미확인",deleted:"대응 특약 미확인",unmet:"위임 대응 미확인 후보",review:"유사도 후보 · 확인 필요"},fold:"never-auto-fold-unresolved",foldText:n=>"검토한 조 "+n+"개",voidL:"본문 대응 미확인",voidR:"특약 대응 미확인"}
};
function evidenceLabel(r){return ({"explicit-reference":"명시 인용","manual-link":"사용자 연결","manual-none":"대응 없음 사용자 확인","similarity-candidate":"유사도 후보","unresolved":"대응 미확인","not-compared":"서문·표지 · 대조하지 않음"})[r.evidence?.type]||NAME()[r.status]||"검토 필요";}
let MODE="version";
const SYM=()=>LABELS[MODE].SYM, NAME=()=>LABELS[MODE].NAME;

/* ═══ 4. 렌더 ═══ */
function recompute(){
 rows=MODE==="override"?alignOverride(VS[L].articles,VS[R].articles,currentLinks()):align(VS[L].articles,VS[R].articles);
 if(MODE==="override")rows.forEach(r=>{if(!r.R&&r.part!=="preamble"&&delegated(r.L))r.status="unmet";});
}

function render(){
  recompute();
  renderSets(); renderSeg(); renderRail(); renderHead(); renderRows(); renderInspector();
  hover=-1;persistWorkspace();
}
function renderSets(){
  const el=$("sets"); el.innerHTML="";
  workspace.sets.forEach((st,i)=>{
    const b=document.createElement("button"); b.type="button"; b.textContent=st.name;
    b.setAttribute("aria-pressed", i===SETI?"true":"false");
    b.onclick=()=>{ loadSet(i); render(); };
    el.appendChild(b);
  });
}
function renderSeg(){
  const s=$("seg"); s.innerHTML="";
  if(MODE==="override"){ s.style.display="none"; return; }
  s.style.display="";
  VS.forEach((v,i)=>{ if(i===0)return;
    const b=document.createElement("button"); b.type="button";
    b.textContent=`${VS[i-1].short} → ${v.short}`;
    b.setAttribute("aria-pressed", (L===i-1&&R===i)?"true":"false");
    b.onclick=()=>{L=i-1;R=i;opened=new Set();render();};
    s.appendChild(b);
  });
  const b=document.createElement("button"); b.type="button"; b.textContent="처음 → 끝";
  b.setAttribute("aria-pressed",(L===0&&R===VS.length-1&&VS.length>2)?"true":"false");
  b.onclick=()=>{L=0;R=VS.length-1;opened=new Set();render();};
  s.appendChild(b);
}
function renderHead(){
  $("hl").textContent=VS[L].label; $("hlm").textContent=`${VS[L].date} · ${VS[L].actor} · ${VS[L].articles.length}개 조`;
  $("hr").textContent=VS[R].label; $("hrm").textContent=`${VS[R].date} · ${VS[R].actor} · ${VS[R].articles.length}개 조`;
  const st={}; rows.forEach(r=>st[r.status]=(st[r.status]||0)+1);
  const rep=(st.edited||0)+(st.moved||0)+(st.same||0);
  $("tally").innerHTML = MODE==="override"
    ? `<span class="t-mod">대응 검토 ${rep}</span><span class="t-add">본문 미확인 ${st.inserted||0}</span>`+
      (st.unmet?`<span class="t-del">위임 대응 후보 ${st.unmet}</span>`:"")+
      `<span style="opacity:.8">특약 미확인 ${st.deleted||0}</span>`
    : `<span class="t-del">−${st.deleted||0}</span>`+
      `<span class="t-add">+${st.inserted||0}</span>`+
      `<span class="t-mod">~${(st.edited||0)+(st.moved||0)}</span>`;
  const pairs=rows.filter(r=>r.L&&r.R&&r.evidence.type!=="not-compared");
  const ver=pairs.filter(r=>r.L.uid&&r.R.uid);
  const ok=ver.filter(r=>r.L.uid===r.R.uid).length;
  const a=$("acc");
  if(ver.length){ a.textContent=`샘플 라벨 일치 ${ok}/${ver.length}`+(ok<ver.length?` · 검수필요 ${ver.length-ok}`:"");
    a.className="acc"+(ok<ver.length?" bad":""); }
  else { a.textContent=`검토할 대응쌍 ${pairs.length}`; a.className="acc"; }
}
function rowHTML(r,i){
  const long=d=>d&&d.text.length>190;
  const bad=(r.L&&r.R&&r.L.uid&&r.R.uid&&r.L.uid!==r.R.uid);
  const cell=(side,d,html)=> d
    ? `<div class="cell ${side}" data-row="${i}"><div><span class="ano">${esc(d.label)}</span><span class="atl">${esc(r.evidence.type==="not-compared"?"대조하지 않음":d.title)}</span></div>`+
      `<div class="atx${long(d)?" clamp":""}">${html||esc(d.text)}</div></div>`
    : side==="r"&&r.status==="unmet"
    ? `<div class="cell r void hint" data-row="${i}"><span class="voidm">대응 특약을 확인하지 못함</span>`+
      `<span class="hintm">본문에 특약을 언급한 자리입니다. <b>위임 범위와 대응 조항을 직접 확인하세요.</b><br>`+
      `연결 실패만으로 특약 부재나 법적 효과를 확정할 수 없습니다</span></div>`
    : `<div class="cell ${side} void" data-row="${i}"><span class="voidm">${r.part==="preamble"?"서문·표지 없음":side==="r"?LABELS[MODE].voidR:LABELS[MODE].voidL}</span></div>`;
  const hi = MODE!=="override";   // 특약은 본문을 고친 게 아니라 새로 쓴 것이라 어절 diff가 의미 없다
  return cell("l",r.L,hi?r.lh:null)+
    `<div class="gut s-${r.status}" data-row="${i}" title="${esc(evidenceLabel(r))}${bad?" · 정렬 검수 필요":""}">`+
    `<span class="sym">${SYM()[r.status]}</span>${r.L&&r.R&&r.evidence.type!=="not-compared"?`<span>${r.score.toFixed(2)}</span>`:""}</div>`+
    cell("r",r.R,hi?r.rh:null);
}
function renderRows(){
  const g=$("grid"); const out=[]; let run=[];
  [...new Set([VS[L],VS[R]])].filter(v=>v.outdated).forEach(v=>out.push(`<div class="fold pin"><button type="button" disabled>⚠ ${esc(v.label)} · 예전 규칙으로 읽어 일부 조가 서문이나 앞 조에 붙어 있습니다`+
    `<span style="opacity:.7">원본 파일을 다시 추가하면 나뉩니다</span></button></div>`));
  // 위임 미이행은 "변화가 없어서" 눈에 안 띄는 항목이다. 접기 대상에서 빼는 것만으로는
  // 부족해서 최상단으로 끌어올린다. 인덱스는 data-row로 박히므로 순서를 바꿔도 트래킹은 유지된다.
  const pin=rows.reduce((v,r,i)=>(r.status==="unmet"&&v.push(i),v),[]);
  if(pin.length){
    out.push(`<div class="fold pin"><button type="button" disabled>⚠ 위임 대응을 확인하지 못한 후보 · ${pin.length}건`+
      `<span style="opacity:.7">${pin.map(i=>esc(rows[i].L.label)).join(" · ")}</span></button></div>`);
    pin.forEach(i=>out.push(rowHTML(rows[i],i)));
  }
  const flush=()=>{ if(!run.length)return;
    if(run.length>=3 && !opened.has(run[0])){
      const a=rows[run[0]],b=rows[run[run.length-1]];
      out.push(`<div class="fold"><button type="button" data-fold="${run[0]}">▸ ${LABELS[MODE].foldText(run.length)}`+
        `<span style="opacity:.6">${(a.L||a.R).label}–${(b.L||b.R).label}</span></button></div>`);
    } else run.forEach(i=>out.push(rowHTML(rows[i],i)));
    run=[]; };
  const FOLD=LABELS[MODE].fold;
  rows.forEach((r,i)=>{ if(r.status==="unmet")return;         // 위에서 이미 올렸다
    if(r.status===FOLD&&r.part!=="preamble")run.push(i); else{flush();out.push(rowHTML(r,i));} });
  flush(); g.innerHTML=out.join("");
}
$("grid").addEventListener("click",e=>{
  const f=e.target.closest("[data-fold]");
  if(f){opened.add(+f.dataset.fold);renderRows();return;}
  const c=e.target.closest(".cell"); if(!c)return;
  document.querySelectorAll(`.cell[data-row="${c.dataset.row}"] .atx`).forEach(t=>t.classList.toggle("clamp"));
});

/* ═══ 5. 마우스 트래킹 + 좌우 동시 하이라이트 ═══ */
const sc=$("scroll"), ruler=$("ruler"); let raf=null,my=0;
function rowAt(y){
  const sr=sc.getBoundingClientRect();
  const el=document.elementFromPoint(sr.left+22,y); if(!el)return -1;
  const c=el.closest("[data-row]"); if(!c||c.parentElement!==$("grid"))return -1;
  return +c.dataset.row;
}
function select(i){
  $("grid").querySelectorAll(".is-track").forEach(e=>e.classList.remove("is-track"));
  hover=i;
  if(i<0){status(null);if(tab==="hist")renderInspector();return;}
  $("grid").querySelectorAll(`[data-row="${i}"]`).forEach(e=>e.classList.add("is-track"));
  status(rows[i]); if(tab==="hist")renderInspector();
}
sc.addEventListener("mousemove",e=>{ my=e.clientY; if(raf)return;
  raf=requestAnimationFrame(()=>{ raf=null;
    const sr=sc.getBoundingClientRect();
    ruler.classList.add("on"); ruler.style.top=(my-sr.top+sc.scrollTop)+"px";
    const i=rowAt(my); if(i!==hover)select(i);
  });
});
sc.addEventListener("mouseleave",()=>{ ruler.classList.remove("on");
  $("grid").querySelectorAll(".is-track").forEach(e=>e.classList.remove("is-track"));
  hover=-1; status(null); if(tab==="hist")renderInspector(); });
function status(r){
  if(!r){$("stLive").textContent="조문 위에 마우스를 올리면 좌·우가 동시에 추적됩니다";
    $("stSep").textContent="";$("stDet").textContent="";return;}
  $("stLive").textContent=`${r.L?r.L.label:"—"} ↔ ${r.R?r.R.label:"—"}`;
  $("stSep").textContent="│";
  const b=[MODE==="override"?evidenceLabel(r):NAME()[r.status]];
  if(r.L&&r.R){ b.push(`문구 유사도 ${r.score.toFixed(2)} · 확률 아님`);
    if(r.L.uid&&r.R.uid&&r.L.uid!==r.R.uid)b.push("⚠ 정렬 검수 필요");
    if(MODE!=="override"){
      const ins=(r.rh.match(/<ins>/g)||[]).length, del=(r.lh.match(/<del>/g)||[]).length;
      if(ins||del)b.push(`추가 ${ins}곳 · 삭제 ${del}곳`); } }
  $("stDet").textContent=b.join(" · ");
}

/* ═══ 6. 버전 레일 — 드래그로 순서 변경/끼워넣기, 체크로 대비표 대상 선택 ═══ */
let dragFrom=null;
function renderRail(){
  const list=$("vlist"); list.innerHTML=""; $("vcount").textContent=`${VS.length}개`;
  VS.forEach((v,i)=>{
    const dz=document.createElement("div"); dz.className="vdrop"; dz.dataset.at=i; list.appendChild(dz);
    const c=document.createElement("div");
    c.className="vcard"+(i===L?" isL":"")+(i===R?" isR":"");
    c.draggable=true; c.dataset.i=i;
    c.innerHTML=`<div class="vtop"><input class="vchk" type="checkbox" data-c="${i}">`+
      `<span class="vname">${esc(v.label)}</span>`+
      `<button class="vstar${v.final?" on":""}" data-star="${i}" type="button" `+
      `title="${v.final?"최종본 지정 해제":"이 버전을 최종본으로 지정"}">${v.final?"★":"☆"}</button>`+
      `<span class="vside">${i===L?"좌":i===R?"우":""}</span></div>`+
      `<div class="vmeta">${esc(v.date)} · ${esc(v.actor)} · ${v.articles.length}조</div>`+
      (v.final?`<div class="vfinal">최종본</div>`:``);
    c.addEventListener("dragstart",e=>{dragFrom=i;c.classList.add("dragging");e.dataTransfer.effectAllowed="move";});
    c.addEventListener("dragend",()=>{dragFrom=null;c.classList.remove("dragging");
      document.querySelectorAll(".vdrop").forEach(d=>d.classList.remove("over"));});
    c.addEventListener("click",e=>{
      if(e.target.classList.contains("vchk"))return;
      if(e.target.dataset.star!==undefined){e.stopPropagation();setFinal(+e.target.dataset.star);return;}
      if(e.shiftKey||i<L){L=i; if(R<=L)R=Math.min(VS.length-1,L+1);} else R=i;
      if(L===R){L=Math.max(0,R-1);} opened=new Set(); render();
    });
    list.appendChild(c);
  });
  const dz=document.createElement("div"); dz.className="vdrop"; dz.dataset.at=VS.length; list.appendChild(dz);
  list.querySelectorAll(".vdrop").forEach(d=>{
    d.addEventListener("dragover",e=>{e.preventDefault();d.classList.add("over");});
    d.addEventListener("dragleave",()=>d.classList.remove("over"));
    d.addEventListener("drop",e=>{
      e.preventDefault(); d.classList.remove("over");
      if(dragFrom===null)return;
      let at=+d.dataset.at; const v=VS[dragFrom];
      VS.splice(dragFrom,1); if(at>dragFrom)at--;
      VS.splice(at,0,v); dragFrom=null;
      L=Math.min(L,VS.length-2); R=L+1; opened=new Set(); render();
    });
  });
  list.querySelectorAll(".vchk").forEach(k=>k.addEventListener("change",()=>{
    const sel=[...list.querySelectorAll(".vchk:checked")];
    if(sel.length>2){k.checked=false;return;}
    $("btnCmp").disabled = sel.length!==2;
  }));
}
function selectedPair(){
  const s=[...$("vlist").querySelectorAll(".vchk:checked")].map(k=>+k.dataset.c).sort((a,b)=>a-b);
  return s.length===2?s:null;
}

/* ═══ 7. 버전 추가 — 붙여넣기 / 드래그앤드롭 ═══ */
function addVersion(articles,label,actor){
  if(!articles.length){alert("조문을 찾지 못했습니다. 「제1조(총칙)」 형식의 조 제목이 있어야 합니다.");return;}
  const d=new Date();
  VS.push({id:"u"+Date.now(),label:label||`추가 버전 ${VS.length+1}`,
    short:label?label.slice(0,4):`v${VS.length}`,
    date:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`,
    actor:actor||"직접 추가",articles,source:articles.source||null,warnings:[...(articles.warn||[])]});
  L=Math.max(0,VS.length-2); R=VS.length-1; opened=new Set(); render();
}
$("btnPaste").onclick=()=>openModal("paste");
const dz=$("dz");
["dragenter","dragover"].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add("over");}));
["dragleave","drop"].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove("over");}));
async function importContractFile(f){
 if(!f)return;const destinationWorkspace=workspace,destinationSet=workspace.sets[SETI];dz.textContent="읽는 중…";
 try{
  if(f.size>W.MAX_BYTES)throw new Error("25MB 이하의 문서만 열 수 있습니다.");
  const txt=await readContract(f);
  if(workspace!==destinationWorkspace||workspace.sets[SETI]!==destinationSet)throw new Error("읽는 동안 작업 또는 문서 세트가 변경되어 파일을 추가하지 않았습니다. 올바른 세트에서 다시 열어주세요.");
  const arts=parseArticles(txt);
  if(!arts.length)throw new Error("조문을 찾지 못했습니다. 원본의 조 제목과 문서 형식을 확인하세요.");
  arts.source={...(arts.source||{}),fileName:f.name,extraction:"텍스트 추출본: 원본 서식/표 구조/수정 이력은 보존하지 않습니다."};
  addVersion(arts,f.name.replace(/\.[^.]+$/,""),"파일");
  if(arts.warn?.length)openModal("warn",{name:f.name,n:arts.length,warn:arts.warn});
 }catch(err){openModal("err",{title:err.title||"파일을 읽지 못했습니다",msg:err.message,name:f.name});}
 finally{dz.innerHTML=DZ_HTML;$("contractFile").value="";}
}
$("btnFile").onclick=()=>$("contractFile").click();
$("contractFile").onchange=()=>importContractFile($("contractFile").files[0]);
dz.addEventListener("drop",e=>importContractFile(e.dataTransfer.files[0]));
$("btnSaveWork").onclick=async()=>{
 try{captureWorkspace();const raw=W.stringify(workspace);const r=await saveFile("diffcheck-"+new Date().toLocaleDateString("sv-SE")+".diffcheck.json",new Blob([raw],{type:"application/json;charset=utf-8"}));
 if(r==="failed")throw new Error("다운로드를 시작하지 못했습니다.");}
 catch(e){openModal("err",{title:"작업 저장 실패",msg:e.message,name:"작업 파일"});}
};
$("btnLoadWork").onclick=()=>$("workspaceFile").click();
$("workspaceFile").onchange=async()=>{
 const f=$("workspaceFile").files[0];if(!f)return;
 try{if(f.size>W.MAX_BYTES)throw new Error("25MB를 초과합니다.");pendingRestore=W.parse(await f.text());openModal("restore",{name:f.name});}
 catch(e){pendingRestore=null;openModal("err",{title:"복원 실패 · 기존 작업 유지",msg:e.message,name:f.name});}
 finally{$("workspaceFile").value="";}
};
const DZ_HTML=dz.innerHTML;

/* ═══ 8. 인스펙터: 조항 이력 / 문서 점검 / 검토본 만들기 ═══ */
$("tabHist").onclick=()=>{tab="hist";syncTabs();renderInspector();};
$("tabCheck").onclick=()=>{tab="check";syncTabs();renderInspector();};
$("tabMerge").onclick=()=>{tab="merge";syncTabs();renderInspector();};
function syncTabs(){if(ready)persistWorkspace();$("tabMerge").textContent=MODE==="override"?"특약 연결":"검토본 만들기";$("tabHist").setAttribute("aria-selected",tab==="hist");
  $("tabCheck").setAttribute("aria-selected",tab==="check");
  $("tabMerge").setAttribute("aria-selected",tab==="merge");}
let linkBodyIndex=0;
function renderOverrideEditor(b){
 const left=VS[L].articles,right=VS[R].articles;
 if(duplicateLabels(left)||duplicateLabels(right)){b.innerHTML='<div class="ih">중복 조 번호 확인 필요</div><div class="note">동일한 조 번호가 둘 이상인 문서는 수동 연결 대상을 구분할 수 없습니다. 원문 번호를 확인한 후 다시 열어주세요. 기존 수동 연결은 적용하지 않습니다.</div>';return;}
 linkBodyIndex=Math.min(linkBodyIndex,left.length-1);
 const current=left[linkBodyIndex], saved=currentLinks()[current.label];
 const auto=rows.filter(r=>r.L===current&&r.R).map(r=>r.R.label);const selected=saved||auto;
 b.innerHTML='<div class="ih">특약 연결 검토 · 1:N</div><div class="note">본문·특약을 자동 병합하지 않습니다. 명시 인용도 법적 대체 효과를 뜻하지 않으며, 유사도 후보는 직접 확인해야 합니다.</div>'+
 '<div class="link-editor"><label for="linkBody">본문 조문</label><select id="linkBody">'+left.map((a,i)=>'<option value="'+i+'" '+(i===linkBodyIndex?'selected':'')+'>'+esc(a.label+' '+a.title)+'</option>').join('')+'</select>'+
 '<label for="linkSpecial">대응 특약 (Ctrl/Shift로 복수 선택)</label><select id="linkSpecial" multiple>'+right.map((a,i)=>'<option value="'+i+'" '+(selected.includes(a.label)?'selected':'')+'>'+esc(a.label+' '+a.title)+'</option>').join('')+'</select>'+
 '<button class="btn" id="linkSave">선택 연결 저장</button> <button class="btn" id="linkNone">대응 없음 확인</button><p><button class="btn" id="linkReset">자동 후보로 되돌리기</button></p></div>'+
 '<div class="note">'+(saved===undefined?'자동 후보: 미확인':saved.length?'사용자 확인 연결':'사용자가 대응 없음을 확인함')+' · 연결 기록은 작업 파일에 보존됩니다. 같은 특약을 여러 본문 조에 연결할 수 있습니다.</div>';
 $("linkBody").onchange=()=>{linkBodyIndex=+$("linkBody").value;renderInspector();};
 const setLinks=values=>{const set=workspace.sets[SETI];const key=pairKey();if(!set.links[key])set.links[key]={};set.links[key][current.label]=values;render();};
 $("linkSave").onclick=()=>{const values=[...$("linkSpecial").selectedOptions].map(o=>right[+o.value].label);if(!values.length){openModal("err",{title:"특약을 선택하세요",msg:"대응이 없음을 확인한 경우에는 별도 버튼을 사용하세요.",name:current.label});return;}setLinks(values);};
 $("linkNone").onclick=()=>setLinks([]);
 $("linkReset").onclick=()=>{const links=workspace.sets[SETI].links[pairKey()];if(links)delete links[current.label];render();};
}
function renderInspector(){
  const b=$("ibody");
  if(tab==="hist"){
    const r=hover>=0?rows[hover]:null;
    if(!r){b.innerHTML=`<div class="ih">조항 이력</div><div class="iempty">조문 위에 마우스를 올리면 그 조항이 모든 버전에서 어떻게 움직였는지 보여줍니다.</div>`;return;}
    if(MODE==="override"){b.innerHTML=`<div class="ih">특약 대응 근거</div><div class="lt">${esc(evidenceLabel(r))}</div><p>${esc(r.evidence?.note||"연결은 법적 효과를 확정하지 않습니다.")}</p><div class="note">특약 연결 탭에서 1:N 대응을 직접 보정할 수 있습니다.</div>`;return;}
    const probe=r.R||r.L;
    const steps=VS.map(v=>{
      if(r.part==="preamble")return {v,a:preambleOf(v.articles)};
      let best=null,bs=0;
      for(const a of v.articles){const s=sim(probe,a); if(s>bs){bs=s;best=a;}}
      return {v,a:bs>=0.55?best:null,s:bs};
    });
    const mx=Math.max(...steps.map(x=>x.a?x.a.text.length:0),1);
    let prev=null;
    const html=steps.map(x=>{
      let cls="";
      if(!x.a)cls="gone";
      else if(!prev)cls="born";
      else if(prev.label!==x.a.label||prev.text!==x.a.text)cls="chg";
      const row=`<div class="ls ${cls}"><span class="v">${esc(x.v.short)}</span>`+
        `<span class="lb">${x.a?esc(x.a.label):"없음"}</span>`+
        `<span class="bar"><i style="width:${x.a?Math.round(x.a.text.length/mx*100):0}%"></i></span></div>`;
      if(x.a)prev=x.a; return row;
    }).join("");
    b.innerHTML=`<div class="ih">조항 이력</div><div class="lt">${esc(probe.title||probe.label)}</div>${html}`+
      `<div class="note">막대 길이 = 조문 분량. 색이 바뀐 회차가 그 조항이 실제로 손대진 지점입니다.</div>`;
    return;
  }
  if(tab==="check"){
    // 이 탭은 비교가 아니라 문서 한 건을 본다. 그래서 어느 쪽을 볼지 고르게 한다 —
    // 버전 비교에서는 최신 제출본(우), 본문↔특약에서는 신고 약관 본문(좌)이 보통 관심 대상이다.
    if(checkSide===null)checkSide=MODE==="override"?"L":"R";
    const v=checkSide==="L"?VS[L]:VS[R], arts=v.articles;
    const bl=scanBlanks(arts), rf=scanRefs(arts,{externalContractRefs:MODE==="override"&&checkSide==="R"}), sc=scanScope(arts);
    const sec=(t,n,body,tone)=>`<div class="ck ${tone||""}"><div class="ckh">${t}`+
      `<span class="ckn">${n}</span></div>${body}</div>`;
    b.innerHTML=`<div class="ih">문서 점검</div>`+
      `<div class="mpick" style="margin-bottom:9px">`+
      `<button type="button" data-side="L" aria-pressed="${checkSide==="L"}">${esc(VS[L].short)}</button>`+
      `<button type="button" data-side="R" aria-pressed="${checkSide==="R"}">${esc(VS[R].short)}</button></div>`+
      `<div class="lt">${esc(v.label)} · ${arts.length}개 조</div>`+
      sec("잔존 공란",bl.length, bl.length
        ? bl.map(x=>`<div class="cki"><b>${esc(x.label)}</b> ${esc(x.kind)}<span>…${esc(x.ctx)}…</span></div>`).join("")
        : `<div class="cki ok">현재 탐지 규칙에서 공란을 찾지 못했습니다</div>`, bl.length?"bad":"")+
      sec("깨진 상호참조",rf.broken.length, rf.broken.length
        ? rf.broken.map(x=>`<div class="cki"><b>${esc(x.label)}</b> → ${esc(x.to)} <span>그 조가 이 문서에 없습니다</span></div>`).join("")
        : `<div class="cki ok">탐지한 내부 참조 ${rf.total}건에서 없는 조 번호를 찾지 못했습니다</div>`, rf.broken.length?"bad":"")+
      sec("용어 범위의 국소 재정의",sc.length, sc.length
        ? sc.map(x=>`<div class="cki"><b>${esc(x.label)}</b><span>${esc(x.ctx)}</span></div>`).join("")
        : `<div class="cki ok">현재 탐지 규칙에서 재정의 표현을 찾지 못했습니다</div>`)+
      `<div class="note">탐지 결과는 <b>확인 후보</b>입니다. 파싱 누락·오탐이 있을 수 있습니다. 용어 재정의는 <b>의도된 것</b>일 수 있어 `+
      `판정하지 않고 목록만 냅니다 — 같은 낱말의 범위가 조마다 다른지 직접 보세요.</div>`+
      (v.warnings?.length?`<div class="note">원문 인식 경고 ${v.warnings.length}건<ul>${v.warnings.map(w=>`<li>${esc(w)}</li>`).join("")}</ul></div>`:"");
    b.querySelectorAll("[data-side]").forEach(btn=>btn.onclick=()=>{
      checkSide=btn.dataset.side;persistWorkspace();renderInspector(); });
    return;
  }
  if(MODE==="override"){renderOverrideEditor(b);return;}
  // 검토본 만들기
  const chg=rows.map((r,i)=>({r,i})).filter(x=>x.r.status!=="same");
  const list=chg.map(({r,i})=>{
    const p=merge.get(choiceKey(i))||(r.R?"R":"X");
    const t=(r.R||r.L);
    return `<div class="mrow"><div class="mt">${esc(t.label)} ${esc(t.title)} · ${NAME()[r.status]}</div>`+
      `<div class="mpick">`+
      `<button type="button" data-m="${i}" data-p="L" aria-pressed="${p==="L"}" ${r.L?"":"disabled"}>좌 채택</button>`+
      `<button type="button" data-m="${i}" data-p="R" aria-pressed="${p==="R"}" ${r.R?"":"disabled"}>우 채택</button>`+
      `<button type="button" data-m="${i}" data-p="X" aria-pressed="${p==="X"}">제외</button>`+
      `</div></div>`;
  }).join("");
  b.innerHTML=`<div class="ih">검토본 만들기 · 변경 ${chg.length}건</div>`+
    (chg.length?list:`<div class="iempty">두 버전의 추출 본문이 동일합니다. 서식·그림과 Word 머리말·꼬리말·각주는 비교하지 않습니다.</div>`)+
    `<div style="display:flex;gap:6px;margin-top:10px">`+
    `<button class="btn pri" id="btnMake" style="flex:1">검토본 생성</button>`+
    `<button class="btn" id="btnDocx" style="flex:1">계약서 추출</button></div>`+
    `<div class="note">동일한 조는 자동으로 그대로 계승됩니다. 생성하면 타임라인 마지막 버전이 되고, 확정되면 버전 카드의 ☆를 눌러 최종본으로 지정할 수 있습니다.</div>`;
  b.querySelectorAll("[data-m]").forEach(btn=>btn.onclick=()=>{
    merge.set(choiceKey(+btn.dataset.m),btn.dataset.p); persistWorkspace();renderInspector();
  });
  $("btnMake").onclick=()=>makeFinal(false);
  const exportReview=(accept=false)=>{const arts=buildFinal(accept,()=>exportReview(true));if(arts)exportContract(arts);};
  $("btnDocx").onclick=()=>exportReview(false);
}
function buildFinal(acceptWarnings=false,onContinue){
 if(MODE==="override"){openModal("err",{title:"자동 병합하지 않습니다",msg:"본문과 특약은 서로 다른 문서입니다. 대조표로 관계를 확인한 뒤 별도로 검토하세요.",name:"특약 대조"});return null;}
 const decisions=new Map(rows.map((r,i)=>[i,merge.get(choiceKey(i))||(r.R?"R":"X")]));
 const result=buildReview(rows,decisions);
 const hard=result.issues.filter(x=>["duplicate-label","dangling-reference","invalid-choice","missing-choice"].includes(x.code));
 const message=x=>x.message||({"duplicate-label":"중복 조 번호: "+x.label,"dangling-reference":"존재하지 않는 참조: "+x.label+" → "+x.to,"alignment-review-required":"조항 연결 확인 필요: "+x.label,"source-warning":"원문 인식 경고"}[x.code])||x.code;
 if(hard.length){openModal("err",{title:"검토본 생성 전 확인 필요",msg:"원래 조 번호를 유지했습니다. 아래 문제를 먼저 해결하세요.\n"+hard.map(message).join("\n"),name:"검토본"});return null;}
 if(result.issues.length&&!acceptWarnings){openModal("reviewWarnings",{messages:[...new Set(result.issues.map(message))],onContinue});return null;}
 return result.articles;
}
function makeFinal(acceptWarnings=false){
  const arts=buildFinal(acceptWarnings,()=>makeFinal(true));if(!arts)return;
  const d=new Date();
  const n=VS.filter(v=>/^검토본/.test(v.label)).length+1;
  VS.push({id:"rev"+Date.now(),label:`검토본 ${n}차`,short:`검토${n}`,
    date:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`,
    actor:"검토",articles:arts,source:{...(arts.source||{})},warnings:[...(arts.warn||[])]});
  L=Math.max(0,VS.length-2); R=VS.length-1; opened=new Set(); render();
}
/* 어떤 버전이든 언제든 최종본으로 지정/해제 — 한 번에 하나만 */
function setFinal(i){
  const on=!VS[i].final;
  VS.forEach(v=>v.final=false);
  VS[i].final=on;
  renderRail(); renderHead();persistWorkspace();
}

/* ═══ 9. 문서 추출 — JSZip으로 실제 .docx(OOXML) 생성 ═══ */
let DL=null;
(async()=>{ try{ if(window.claude&&claude.use) DL=await claude.use("downloads"); }catch(e){} })();
async function saveFile(filename,data){
  if(DL){ try{ await DL.save({filename,data}); return "saved"; }
    catch(e){ if(e&&e.code==="declined")return "declined";
      console.warn("downloads:",e&&e.code); } }
  try{ const blob=data instanceof Blob?data:new Blob([data]);
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob);
    a.download=filename; document.body.appendChild(a); a.click();
    setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1000); return "saved";
  }catch(e){ return "failed"; }
}
function xe(s){return String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function para(text,opt={}){
  const rpr=`<w:rPr>${opt.b?"<w:b/>":""}${opt.color?`<w:color w:val="${opt.color}"/>`:""}`+
    `<w:sz w:val="${opt.sz||18}"/><w:szCs w:val="${opt.sz||18}"/></w:rPr>`;
  const segs=String(text||"").split("\n");
  return segs.map(s=>`<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>`+
    `${opt.align?`<w:jc w:val="${opt.align}"/>`:""}</w:pPr>`+
    `<w:r>${rpr}<w:t xml:space="preserve">${xe(s)}</w:t></w:r></w:p>`).join("");
}
function cell(content,w,fill){
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>`+
    (fill?`<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`:"")+
    `<w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/>`+
    `<w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tcMar>`+
    `</w:tcPr>${content}</w:tc>`;
}
const BORDERS=`<w:tblBorders>`+
  ["top","left","bottom","right","insideH","insideV"].map(s=>
    `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="B7BEC6"/>`).join("")+`</w:tblBorders>`;
async function docxBlob(bodyXml,landscape){
  needZip();
  const sect = landscape
    ? `<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>`+
      `<w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850"/></w:sectPr>`
    : `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>`+
      `<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>`;
  const doc=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`+
    `<w:body>${bodyXml}${sect}</w:body></w:document>`;
  const ct=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`+
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`+
    `<Default Extension="xml" ContentType="application/xml"/>`+
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`+
    `</Types>`;
  const rels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`+
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`+
    `</Relationships>`;
  const zip=new JSZip();
  zip.file("[Content_Types].xml",ct);
  zip.folder("_rels").file(".rels",rels);
  zip.folder("word").file("document.xml",doc);
  return await zip.generateAsync({type:"blob",
    mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}
/* 산출물 2 규격: 가로 A4 · No./조항/【전】/【후】/사유 · 지정 색상 */
function cmpRows(a,b){
  const rs=MODE==="override"?alignOverride(a.articles,b.articles,linksForPair(a,b)):align(a.articles,b.articles);
  let n=0;
  return rs.filter(r=>MODE==="override"||r.status!=="same").map(r=>{
    n++;
    const t=(r.R||r.L);
    const preamble=r.part==="preamble";
    const reason=MODE==="override"?(evidenceLabel(r)+" · "+(r.evidence?.note||"법적 대체 효과는 별도 검토")):preamble?"서문·표지 변경 — 당사자·금액·기간 등 조문 밖 내용 확인":{inserted:"신설 조항 — 도입 취지와 법리 근거 확인 필요",
      deleted:"삭제된 조항 — 삭제 사유와 대체 장치 확인 필요",
      edited:"본문 변경 — 변경된 어절의 의미 변화 검토",
      moved:"조 번호 이동 — 내용 동일, 인용 조문 정합성 확인"}[r.status];
    return {no:`${MODE==="override"?"E":({inserted:"A",deleted:"B",edited:"C",moved:"D",review:"R"}[r.status]||"R")}-${n}`,
      clause:`${t.label} ${t.title}`.trim(),
      before:r.L?`${r.L.label} ${r.L.title}\n${r.L.text}`:preamble?"(서문·표지 없음)":"(해당 조항 없음)",
      after:r.R?`${r.R.label} ${r.R.title}\n${r.R.text}`:preamble?"(서문·표지 없음)":(MODE==="override"?"(대응 특약 미확인)":"(삭제됨)"),
      reason, status:r.status};
  });
}
async function exportCompare(li,ri){
  const a=VS[li],b=VS[ri],data=cmpRows(a,b);
  const head=`<w:tr><w:trPr><w:tblHeader/></w:trPr>`+
    [["No.",900],["조항",2400],["【전】 "+a.label,4300],["【후】 "+b.label,4300],["수정 사유 / 법리근거",3200]]
      .map(([t,w])=>cell(para(t,{b:true,color:"FFFFFF",sz:17}),w,"1F3A5F")).join("")+`</w:tr>`;
  const body=data.map(d=>`<w:tr>`+
    cell(para(d.no,{sz:16,b:true}),900)+
    cell(para(d.clause,{sz:16}),2400)+
    cell(para(d.before,{sz:16,color:"C00000"}),4300,"FFF5F5")+
    cell(para(d.after,{sz:16,color:"0070C0"}),4300,"F0F8E8")+
    cell(para(d.reason,{sz:16}),3200,"FFFEF0")+`</w:tr>`).join("");
  const xml=para(`${a.label} → ${b.label} 변경 대비표`,{b:true,sz:28})+
    para(`${a.date} → ${b.date} · 변경 ${data.length}건 · diffcheck 자동 생성`,{sz:16,color:"666666"})+
    para("")+
    `<w:tbl><w:tblPr><w:tblW w:w="15100" w:type="dxa"/>${BORDERS}<w:tblLayout w:type="fixed"/></w:tblPr>`+
    `<w:tblGrid>${[900,2400,4300,4300,3200].map(w=>`<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${head}${body}</w:tbl>`;
  let blob; try{ blob=await docxBlob(xml,true); }
  catch(e){ openModal("err",{title:e.title||"추출 실패",msg:e.message,name:"대비표.docx"}); return "failed"; }
  const r=await saveFile(`대비표_${a.short}_${b.short}.docx`,blob);
  if(r==="failed")openModal("err",{title:"추출 실패",msg:"파일을 저장하지 못했습니다.",name:"대비표.docx"});
  return r;
}
async function exportContract(arts){
  // "최종본"이라 부르지 않는다 — 무엇이 최종이 될지는 검토가 끝나야 안다(설계 §7.7).
  const xml=para("계약서 검토본 · 원래 조 번호 유지",{b:true,sz:32,align:"center"})+
    para(`diffcheck 검토 결과 · ${arts.length}개 조 · 원본 서식을 재현한 문서가 아닙니다`,{sz:16,color:"666666",align:"center"})+para("")+
    (arts.source?.preamble?para(arts.source.preamble)+para(""):"")+
    arts.map(a=>para(`${a.label}(${a.title})`,{b:true,sz:20})+para(a.text,{sz:18})+para("")).join("");
  let blob; try{ blob=await docxBlob(xml,false); }
  catch(e){ openModal("err",{title:e.title||"추출 실패",msg:e.message,name:"계약서.docx"}); return; }
  const r=await saveFile(`계약서_${(VS[R].label||"검토본").replace(/\s/g,"")}.docx`,blob);
  if(r==="failed")openModal("err",{title:"추출 실패",msg:"파일을 저장하지 못했습니다.",name:"계약서.docx"});
}

/* ═══ 10. 모달 ═══ */
const mask=$("mask"),modal=$("modal");
mask.addEventListener("click",e=>{if(e.target===mask)closeModal();});
function closeModal(){mask.classList.remove("on");modal.innerHTML="";}
function openModal(kind,arg){
  if(kind==="reviewWarnings"){
   modal.innerHTML=`<h2>원문·정렬 확인 후 진행</h2><div class="mb"><p>번호를 다시 매기지 않습니다. 선택한 조항의 원문과 대응 관계를 검토했는지 확인하세요.</p><ul>${arg.messages.map(m=>`<li>${esc(m)}</li>`).join("")}</ul></div><div class="mf"><button class="btn" id="reviewCancel">돌아가기</button><button class="btn pri" id="reviewProceed">확인했으며 선택대로 생성</button></div>`;
   $("reviewCancel").onclick=closeModal;$("reviewProceed").onclick=()=>{closeModal();if(arg.onContinue)arg.onContinue();};
  }
  if(kind==="restore"){
    modal.innerHTML=`<h2>작업 파일 복원</h2><div class="mb">${esc(arg.name)}<p>현재 작업을 파일의 회차·검토 선택·특약 연결로 교체합니다. 필요한 현재 작업은 먼저 파일로 백업하세요.</p></div><div class="mf"><button class="btn" id="restoreCancel">취소</button><button class="btn pri" id="restoreApply">복원</button></div>`;
    $("restoreCancel").onclick=()=>{pendingRestore=null;closeModal();};
    $("restoreApply").onclick=()=>{if(!pendingRestore)return;workspace=pendingRestore;pendingRestore=null;VS=[];loadSet(workspace.activeSet);closeModal();render();syncTabs();};
  }
  if(kind==="paste"){
    modal.innerHTML=`<h2>붙여넣기로 버전 추가</h2><div class="mb">`+
      `<div class="fld"><label>버전 이름</label><input type="text" id="pName" placeholder="예: 시공사 3차 제출"></div>`+
      `<div class="fld"><label>작성 주체</label><input type="text" id="pActor" placeholder="예: 시공사"></div>`+
      `<div class="fld"><label>계약서 전문 — 「제1조(총칙)」 형식의 조 제목이 있어야 인식됩니다</label>`+
      `<textarea id="pText" placeholder="제1조(총칙) ...&#10;제2조(정의) ..."></textarea></div></div>`+
      `<div class="mf"><button class="btn" id="pC">취소</button><button class="btn pri" id="pO">추가</button></div>`;
    $("pC").onclick=closeModal;
    $("pO").onclick=()=>{ const arts=parseArticles($("pText").value);
      if(!arts.length){alert("조문을 찾지 못했습니다.");return;}
      addVersion(arts,$("pName").value.trim()||null,$("pActor").value.trim()||null); closeModal();
      if(arts.warn&&arts.warn.length)openModal("warn",{name:"붙여넣은 텍스트",n:arts.length,warn:arts.warn}); };
  }
  if(kind==="err"){
    modal.innerHTML=`<h2>${esc(arg.title)}</h2><div class="mb">`+
      `<div style="font-family:var(--mono);font-size:11px;color:var(--ink-3);margin-bottom:9px">${esc(arg.name)}</div>`+
      `<div style="font-size:12.5px;line-height:1.75">${esc(arg.msg)}</div>`+
      `<div class="note" style="margin-top:12px">문서 입력: <b>.hwpx</b> · <b>.docx</b> · .txt · .md<br>작업 복원: .diffcheck.json 작업 파일<br>`+
      `구버전 .hwp / .doc와 .pdf는 본문 구조를 신뢰할 수 있게 읽어낼 수 없어 받지 않습니다.</div></div>`+
      `<div class="mf"><button class="btn pri" id="eC">확인</button></div>`;
    $("eC").onclick=closeModal;
  }
  if(kind==="warn"){
    // 조 인식은 끝났지만 미심쩍은 것이 남았다. 진행은 막지 않되 숨기지도 않는다(§7.4와 같은 원칙).
    modal.innerHTML=`<h2>조 ${arg.n}개를 인식했습니다 — 확인이 필요합니다</h2><div class="mb">`+
      `<div style="font-family:var(--mono);font-size:11px;color:var(--ink-3);margin-bottom:9px">${esc(arg.name)}</div>`+
      `<ul style="font-size:12.5px;line-height:1.9;padding-left:18px;margin:0">`+
      arg.warn.map(w=>`<li>${esc(w)}</li>`).join("")+`</ul>`+
      `<div class="note" style="margin-top:12px">인용문이 조 제목으로 잘못 잡히는 것을 막기 위해 걸러낸 것입니다. `+
      `원문은 작업 파일에 보존했습니다. 조문 앞 서문·인용문·누락 가능성을 원본과 확인하세요.</div></div>`+
      `<div class="mf"><button class="btn pri" id="wC">확인</button></div>`;
    $("wC").onclick=closeModal;
  }
  if(kind==="cmp"){
    const [li,ri]=arg, a=VS[li], b=VS[ri], data=cmpRows(a,b);
    modal.innerHTML=`<h2>${esc(a.label)} → ${esc(b.label)} 변경 대비표 · ${data.length}건</h2>`+
      `<div class="mb"><table class="cmp">`+
      `<colgroup><col style="width:7%"><col style="width:16%"><col style="width:28%">`+
      `<col style="width:28%"><col style="width:21%"></colgroup>`+
      `<thead><tr><th>No.</th><th>조항</th>`+
      `<th>【전】 ${esc(a.short)}</th><th>【후】 ${esc(b.short)}</th><th>수정 사유</th></tr></thead><tbody>`+
      data.map(d=>`<tr><td class="no">${d.no}</td><td>${esc(d.clause)}</td>`+
        `<td class="o">${esc(d.before).replace(/\n/g,"<br>")}</td>`+
        `<td class="n">${esc(d.after).replace(/\n/g,"<br>")}</td>`+
        `<td class="w">${esc(d.reason)}</td></tr>`).join("")+
      `</tbody></table></div>`+
      `<div class="mf"><button class="btn" id="cC">닫기</button>`+
      `<button class="btn pri" id="cO">.docx 추출 (가로 A4)</button></div>`;
    $("cC").onclick=closeModal;
    $("cO").onclick=async()=>{const outcome=await exportCompare(li,ri);if(outcome==="saved")closeModal();};
  }
  mask.classList.add("on");
}
$("btnCmp").onclick=()=>{ const p=selectedPair(); if(p)openModal("cmp",p); };

loadSet(workspace.activeSet);ready=true;render();syncTabs();
if(storageProblem)$("saveStatus").title=storageProblem;

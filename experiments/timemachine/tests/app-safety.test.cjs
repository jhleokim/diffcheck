'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../src/app.js'),'utf8');
function between(a,b){const start=app.indexOf(a),end=app.indexOf(b,start);assert.ok(start>=0&&end>start);return app.slice(start,end);}
const core=require('../src/core.js');
test('comparison links come from the exported pair, never the displayed pair',()=>{
 const versions=[{id:'A',articles:[{label:'제1조',title:'',text:''}]},{id:'B',articles:[{label:'제2조',title:'',text:''}]},{id:'C',articles:[{label:'제3조',title:'',text:''}]}];
 const links={'["A","B"]':{'제1조':['제2조']},'["A","C"]':{'제1조':['제3조']}};
 const ctx=vm.createContext({workspace:{sets:[{links}]},SETI:0,VS:versions,L:0,R:1,MODE:'override',calls:[],evidenceLabel:()=>''});
 ctx.alignOverride=(a,b,manual)=>{ctx.calls.push(manual);return [];};ctx.align=()=>[];
 vm.runInContext(between('function duplicateLabels','function captureWorkspace'),ctx);
 vm.runInContext(between('function cmpRows','async function exportCompare'),ctx);
 vm.runInContext('cmpRows(VS[0],VS[2])',ctx);
 assert.deepEqual(ctx.calls,[links['["A","C"]']]);
});
test('duplicate label occurrences get separate choices; ambiguous manual links are not applied',()=>{
 const left=[{label:'제1조'},{label:'제1조'}],right=[{label:'제1조'},{label:'제1조'}];
 const ctx=vm.createContext({VS:[{id:'A',articles:left},{id:'B',articles:right}],L:0,R:1,rows:[{L:left[0],R:right[0]},{L:left[1],R:right[1]}],SETI:0,workspace:{sets:[{links:{'["A","B"]':{'제1조':['제1조']}}}]}});
 vm.runInContext(between('function choiceKey','function captureWorkspace'),ctx);
 assert.notEqual(vm.runInContext('choiceKey(0)',ctx),vm.runInContext('choiceKey(1)',ctx));
 assert.equal(Object.keys(vm.runInContext('currentLinks()',ctx)).length,0);
});
test('document import cannot cross a workspace or set while reading asynchronously',async()=>{
 let resolveRead;const errors=[],added=[];const target={};const ctx=vm.createContext({workspace:{sets:[target]},SETI:0,dz:{textContent:'',innerHTML:''},DZ_HTML:'drop',W:{MAX_BYTES:99999},readContract:()=>new Promise(r=>resolveRead=r),parseArticles:core.parseArticles,addVersion:(...args)=>added.push(args),openModal:(kind,data)=>errors.push(data),$:()=>({value:''})});
 vm.runInContext(between('async function importContractFile','$("btnFile").onclick'),ctx);
 const pending=vm.runInContext('importContractFile({name:"test.txt",size:50})',ctx);
 ctx.workspace={sets:[{}]};resolveRead('제1조(목적)\n원문');await pending;
 assert.equal(added.length,0);assert.match(errors[0].msg,/변경되어 파일을 추가하지 않았습니다/);
});
test('export failures retain their error modal rather than closing it immediately',()=>{
 assert.match(app,/const outcome=await exportCompare\(li,ri\);if\(outcome==="saved"\)closeModal\(\)/);
 assert.match(between('async function exportCompare','async function exportContract'),/return "failed"/);
});
const contract=(amount,clause='본문')=>core.parseArticles(`공사도급계약서\n계약금액: 금 ${amount}원\n제1조(목적) ${clause}\n제2조(기간) 1년`);
function reviewTab(a,b){
 const box={innerHTML:'',querySelectorAll:()=>[]},rows=core.align(a,b);
 const ctx=vm.createContext({tab:'merge',MODE:'version',hover:-1,merge:new Map(),VS:[{id:'A',articles:a},{id:'B',articles:b}],L:0,R:1,rows,NAME:()=>({}),esc:core.esc,$:id=>id==='ibody'?box:{}});
 vm.runInContext(between('function choiceKey','function duplicateLabels'),ctx);
 vm.runInContext(between('function renderInspector','function buildFinal'),ctx);
 vm.runInContext('renderInspector()',ctx);return box.innerHTML;
}
test('the review tab never says identical when only the cover differs',()=>{
 const differs=reviewTab(contract('10억'),contract('15억'));
 assert.doesNotMatch(differs,/동일합니다/);assert.match(differs,/변경 1건/);assert.match(differs,/서문·표지/);
 const same=reviewTab(contract('10억'),contract('10억'));
 assert.match(same,/동일합니다/);assert.match(same,/머리말·꼬리말·각주[^<]*비교하지 않습니다/);
});
test('comparison table lists cover changes, and says so when override mode does not compare covers',()=>{
 const ctx=vm.createContext({MODE:'version',evidenceLabel:r=>r.evidence.type,linksForPair:()=>({}),align:core.align,alignOverride:core.alignOverride,A:{articles:contract('10억')},B:{articles:contract('15억')},C:{articles:core.parseArticles('제1조(목적) 본문\n제2조(기간) 1년')}});
 vm.runInContext(between('function cmpRows','async function exportCompare'),ctx);
 const rows=vm.runInContext('cmpRows(A,B)',ctx);
 assert.equal(rows.length,1);assert.equal(rows[0].clause,'서문·표지');assert.match(rows[0].before,/금 10억원/);assert.match(rows[0].after,/금 15억원/);assert.match(rows[0].reason,/금액/);
 assert.equal(vm.runInContext('cmpRows(A,A)',ctx).length,0);
 assert.match(vm.runInContext('cmpRows(C,A)',ctx)[0].before,/서문·표지 없음/);
 ctx.MODE='override';const over=vm.runInContext('cmpRows(A,C)',ctx)[0];
 assert.equal(over.clause,'서문·표지');assert.match(over.reason,/not-compared · .*대조하지 않았습니다/);assert.match(over.after,/서문·표지 없음/);
});
test('stored versions read with older rules are flagged, not silently re-split',()=>{
 const ctx=vm.createContext({parseArticles:core.parseArticles});
 vm.runInContext(between('function parsedDifferently','function loadSet'),ctx);
 const raw='공사도급계약서\n제1조(목적) 본문\n제2조(기간) 1년',old=[{label:'제2조',title:'기간',text:' 1년'}];
 assert.equal(ctx.parsedDifferently({articles:old,source:{raw}}),true);
 assert.equal(ctx.parsedDifferently({articles:core.parseArticles(raw),source:{raw}}),false);
 for(const source of [null,undefined,{preamble:'표지'},{derived:true,raw}])assert.equal(ctx.parsedDifferently({articles:old,source}),false);
 assert.equal(old.length,1);
});
test('override rows show on screen, not only in a tooltip, that covers were not compared',()=>{
 const ctx=vm.createContext({esc:core.esc,rows:core.alignOverride(contract('10억'),core.parseArticles('제1조(변경) 본 계약 제1조를 변경한다.'))});
 vm.runInContext(between('const LABELS=','/* ═══ 4. 렌더')+between('function rowHTML','function renderRows'),ctx);
 const html=vm.runInContext('MODE="override";rowHTML(rows[0],0)',ctx),visible=html.replace(/<[^>]*>/g,' ');
 assert.match(visible,/서문·표지\s+대조하지 않음/);assert.match(visible,/금 10억원/);assert.match(visible,/서문·표지 없음/);assert.doesNotMatch(visible,/0\.00/);
 assert.doesNotMatch(vm.runInContext('rowHTML(rows[1],1)',ctx),/대조하지 않음/);
});

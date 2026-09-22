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

'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const W=require('../src/workspace.js');
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../sets.json'),'utf8'));
function store(){ const values=new Map(); return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,v)}; }
test('workspace preserves every set, added versions, source, choices, final flag and manual 1:N links',()=>{
 const w=W.create(data), s=w.sets[0], base=s.versions[0];
 const long='원문\n'.repeat(2000)+'끝표식';
 s.versions.push({id:'user-1',label:'검토 추가',short:'추가',date:'2026-09-22',actor:'담당자',final:true,
 articles:[{label:'제3조의2',title:'보존',text:long,source_span:{start:1,end:long.length+1}}],source:{raw:long,preamble:'표지'},warnings:['검토 필요']});
 s.choices['v0::user-1::제3조::제3조']='L';
 s.links['v0::user-1']={'제1조':['제3조의2'],'제2조':['제3조의2']};
 s.view={leftId:base.id,rightId:'user-1',tab:'merge',checkSide:'R'}; w.activeSet=1;
 const loaded=W.parse(W.stringify(w));
 assert.equal(loaded.activeSet,1); assert.equal(loaded.sets[0].versions.at(-1).articles[0].text,long);
 assert.equal(loaded.sets[0].versions.at(-1).source.preamble,'표지');
 assert.equal(loaded.sets[0].versions.at(-1).final,true);
 assert.deepEqual(loaded.sets[0].choices,s.choices); assert.deepEqual(loaded.sets[0].links,s.links);
 assert.deepEqual(loaded.sets[0].view,s.view);
});
test('local autosave and reload restore data, not derived similarity caches',()=>{
 const w=W.create(data), storage=store();
 w.sets[0].versions[0].articles[0]._t=new Map([['x',1]]);
 W.save(storage,w); const loaded=W.load(storage);
 assert.equal(loaded.sets[0].versions[0].articles[0]._t,undefined);
 assert.equal(loaded.sets[0].versions[0].articles[0].text,w.sets[0].versions[0].articles[0].text);
 assert.ok(loaded.savedAt);
});
test('invalid restore and invalid save do not change previous persisted workspace',()=>{
 const storage=store(), w=W.create(data); W.save(storage,w); const before=storage.getItem(W.STORAGE_KEY);
 assert.throws(()=>W.parse('{not json')); assert.equal(storage.getItem(W.STORAGE_KEY),before);
 const bad=JSON.parse(W.stringify(w));bad.sets[0].versions[0].articles[0].text=9;
 assert.throws(()=>W.save(storage,bad));assert.equal(storage.getItem(W.STORAGE_KEY),before);
});
test('storage quota/security failures are reported, not claimed as saved',()=>{
 assert.throws(()=>W.save({setItem(){throw new Error('quota');}},W.create(data)),/quota/);
 assert.throws(()=>W.save(null,W.create(data)),/자동저장/);
});
test('rejects schema changes, duplicate IDs, executable/prototype metadata and malformed links',()=>{
 const w=W.create(data); assert.throws(()=>W.parse(JSON.stringify({...w,version:99})));
 const dup=W.parse(W.stringify(w));dup.sets[0].versions.push(dup.sets[0].versions[0]);assert.throws(()=>W.validate(dup),/중복/);
 const unsafe=W.parse(W.stringify(w));unsafe.sets[0].versions[0].source=JSON.parse('{"__proto__":{"polluted":true}}');assert.throws(()=>W.validate(unsafe),/속성/);
 const links=W.parse(W.stringify(w));links.sets[0].links={pair:{'제1조':'제2조'}};assert.throws(()=>W.validate(links),/연결/);
 assert.equal({}.polluted,undefined);
});
test('comparison choices stay scoped by immutable version pair rather than row number',()=>{
 const w=W.create(data), s=w.sets[0];s.choices['first-pair::제1조']='L';s.choices['other-pair::제1조']='R';
 const r=W.parse(W.stringify(w));assert.equal(r.sets[0].choices['first-pair::제1조'],'L');assert.equal(r.sets[0].choices['other-pair::제1조'],'R');
});

test('warning metadata cannot replace a valid autosave with a later render crash',()=>{
 const storage=store(),w=W.create(data);W.save(storage,w);const before=storage.getItem(W.STORAGE_KEY);
 for(const mutate of [v=>v.warnings='warning',v=>v.articles[0].parserWarnings={},v=>v.source={warnings:'wrong'}]){
  const invalid=W.parse(W.stringify(w));mutate(invalid.sets[0].versions[0]);
  assert.throws(()=>W.parse(JSON.stringify(invalid)),/문자열 배열/);
  assert.throws(()=>W.save(storage,invalid),/문자열 배열/);
  assert.equal(storage.getItem(W.STORAGE_KEY),before);
 }
});

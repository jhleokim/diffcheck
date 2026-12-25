'use strict';
// Bounded offline regression: no packages, browser, network, fixture writes, or built-HTML writes.
// Readers and exporters below are extracted verbatim from app.js, not reimplemented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {build, INPUTS, inlineData, inlineScript} = require('../build.cjs');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name));
const text = name => new TextDecoder('utf-8', {fatal:true}).decode(read(name)).replace(/\r\n?/g, '\n');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const app = text('src/app.js');
const built = build();
const scripts = [...built.html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map(m => ({
  attributes:m[1], id:/\bid="([^"]+)"/.exec(m[1])?.[1], body:m[2].replace(/^\n|\n$/g, '')
}));
const script = id => {
  const found = scripts.filter(s => s.id === id);
  assert.equal(found.length, 1, `exactly one ${id} script`);
  return found[0].body;
};
function between(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `actual app source boundaries: ${start} / ${end}`);
  return source.slice(a, b);
}
function harness() {
  const requests = [], saves = [], modals = [];
  const blocked = (...args) => { requests.push(args); throw Error('Offline test forbids network'); };
  const context = vm.createContext({
    console, Buffer, Blob, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer,
    setTimeout, clearTimeout, setImmediate, clearImmediate,
    fetch:blocked, XMLHttpRequest:blocked, WebSocket:blocked, EventSource:blocked,
    navigator:{sendBeacon:blocked},
    saveFile:async (filename, blob) => { saves.push({filename, blob}); return 'saved'; },
    openModal:(kind, argument) => { modals.push({kind, argument}); }
  });
  // The browser-global vendor path is exercised: no CommonJS require/module in this VM.
  vm.runInContext(script('diffcheck-jszip'), context, {filename:'embedded-jszip.js', timeout:5000});
  vm.runInContext(script('diffcheck-core'), context, {filename:'embedded-core.js', timeout:5000});
  vm.runInContext(script('diffcheck-workspace'), context, {filename:'embedded-workspace.js', timeout:5000});
  const readers = between(app, 'function xmlText(', '/* ═══ 3. 상태');
  const exports = between(app, 'function xe(', '/* ═══ 10. 모달');
  vm.runInContext(`const {parseArticles,align,alignOverride}=DiffcheckCore;
    let VS=[], R=0, MODE='version';
    ${readers}\n${exports}\n
    globalThis.appApi={xmlText,needZip,readHwpx,readDocx,readContract,para,docxBlob,cmpRows,exportContract,exportCompare,
      parseArticles, setVersions(v,r=0){VS=v;R=r;}, versions(){return VS;}};`, context, {filename:'actual-app-readers-exports.js', timeout:5000});
  return {api:context.appApi, zip:context.JSZip, context, requests, saves, modals};
}
const xmlEscape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const preamble = '공동주택 공사계약서 원문 서문 · 한국어 漢字 é Ω';
const longBody = '① 원래 조항의 모든 내용을 보존한다. 한글 漢字 café Ω 𝄞 😀 & <원문> "인용". '.repeat(240) + '끝표식_1400자_이후_보존';
const fixtureArticles = [
  {label:'제7조', title:'장문 원문', text:longBody},
  {label:'제7조의2', title:'별도 특약', text:'② 순번을 바꾸지 않는다. Unicode: 한글 日本語 é 𝄞 😀.'},
  {label:'제19조', title:'종료', text:'마지막 원문. 최종_끝표식.'}
];
const paragraphLines = [preamble, ...fixtureArticles.flatMap(a => [`${a.label}(${a.title})`, a.text])];
function version(articles, label='원문 보존 회차') {
  return {id:label, label, short:label, date:'2026-09-22', articles, source:articles.source || {preamble}};
}
function fakeFile(name, bytes) {
  return {name, arrayBuffer:async () => Uint8Array.from(bytes).buffer};
}
async function fixtureDocx(h, lines=paragraphLines) {
  const z = new h.zip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + lines.map(p => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(p)}</w:t></w:r></w:p>`).join('') + '</w:body></w:document>');
  return z.generateAsync({type:'uint8array', compression:'DEFLATE'});
}
async function fixtureHwpx(h, sections=[[10, paragraphLines.slice(5)], [2, paragraphLines.slice(3,5)], [0, paragraphLines.slice(0,3)]]) {
  const z = new h.zip();
  z.file('mimetype', 'application/hwp+zip');
  for (const [n, lines] of sections) z.file(`Contents/section${n}.xml`, '<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">' + lines.map(p => `<hp:p><hp:run><hp:t>${xmlEscape(p)}</hp:t></hp:run></hp:p>`).join('') + '</hs:sec>');
  z.file('Contents/header.xml', '<hp:t>NOT_SECTION_HEADER</hp:t>');
  z.file('Contents/section1.xml.bak', '<hp:t>NOT_SECTION_BACKUP</hp:t>');
  return z.generateAsync({type:'uint8array', compression:'DEFLATE'});
}
function assertArticles(articles) {
  assert.deepEqual(Array.from(articles, a => a.label), fixtureArticles.map(a => a.label));
  for (let i=0; i<fixtureArticles.length; i++) {
    assert.equal(articles[i].title, fixtureArticles[i].title);
    // Parser deliberately preserves heading/body boundary newlines; export adds layout paragraphs.
    // Compare every content character, and separately verify exact original source offsets.
    assert.equal(articles[i].text.replace(/^\n+|\n+$/g, ''), fixtureArticles[i].text);
    assert.equal(articles[i].text, articles.source.raw.slice(articles[i].textStart, articles[i].textEnd));
  }
  assert.ok(articles[0].text.length > 1400);
  assert.ok(articles[0].text.replace(/\n+$/g, '').endsWith('끝표식_1400자_이후_보존'));
}
async function inspectExport(h, saved, landscape=false) {
  assert.equal(saved.blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const bytes = new Uint8Array(await saved.blob.arrayBuffer());
  assert.equal(Buffer.from(bytes.subarray(0,2)).toString(), 'PK');
  const z = await h.zip.loadAsync(bytes, {checkCRC32:true});
  for (const name of ['[Content_Types].xml','_rels/.rels','word/document.xml']) assert.ok(z.file(name), name);
  const xml = await z.file('word/document.xml').async('string');
  assert.match(xml, /^<\?xml[^>]+encoding="UTF-8"/);
  assert.match(xml, /<w:body>[\s\S]+<w:sectPr>[\s\S]+<\/w:sectPr><\/w:body>/);
  assert.match(xml, /xmlns:w="http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main"/);
  assert.match(await z.file('[Content_Types].xml').async('string'), /PartName="\/word\/document.xml"/);
  assert.match(await z.file('_rels/.rels').async('string'), /Target="word\/document.xml"/);
  assert.equal(xml.includes('w:orient="landscape"'), landscape);
  assert.equal(h.modals.length, 0, JSON.stringify(h.modals));
  assert.equal(h.requests.length, 0);
  return {bytes, xml};
}

test('in-memory build is deterministic and leaves the existing HTML untouched', () => {
  const destination = path.join(root, 'timemachine.html');
  const before = fs.existsSync(destination) ? fs.readFileSync(destination) : null;
  assert.equal(build().html, built.html);
  assert.deepEqual(build().report, built.report);
  if (before) assert.deepEqual(fs.readFileSync(destination), before);
  else assert.equal(fs.existsSync(destination), false);
  assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(built.html)), built.html);
  assert.ok(!built.html.includes('\uFFFD'));
});

test('self-contained HTML has UTF-8, restrictive offline CSP, and no external resource requests', () => {
  assert.match(built.html, /<meta charset="utf-8">/i);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/i.exec(built.html)?.[1];
  assert.ok(policy);
  for (const directive of ['default-src','connect-src','font-src','object-src','base-uri','form-action','frame-src','worker-src']) assert.ok(policy.split(';').some(p => p.trim() === `${directive} 'none'`), directive);
  assert.ok(scripts.every(s => !/\bsrc\s*=/i.test(s.attributes)));
  // Ignore JS string literals/license URLs; inspect only real HTML markup and CSS resource directives.
  const markup = built.html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  assert.doesNotMatch(markup, /<(?:iframe|object|embed|link)\b/i);
  assert.doesNotMatch(markup, /\b(?:src|srcset|poster|data)\s*=\s*["']\s*(?:https?:|\/\/)/i);
  assert.doesNotMatch(text('src/app.css'), /@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i);
  for (const name of ['src/app.js','src/core.js','src/workspace.js']) assert.doesNotMatch(text(name), /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/, name);
});

test('embedded vendor, core, workspace and app are valid JS and app is embedded exactly once', () => {
  assert.equal(scripts.length, 6);
  for (const id of ['diffcheck-jszip','diffcheck-core','diffcheck-workspace','diffcheck-app']) assert.doesNotThrow(() => new vm.Script(script(id), {filename:id}));
  assert.equal(script('diffcheck-app'), inlineScript(app.replace('__DATA__', () => inlineData(text('sets.json')))));
  assert.equal((built.html.match(/const DATA =/g)||[]).length, 1);
  assert.equal((app.match(/__DATA__/g)||[]).length, 1);
  for (const [id,name] of [['diffcheck-jszip','src/vendor/jszip-3.10.1.min.js'],['diffcheck-core','src/core.js'],['diffcheck-workspace','src/workspace.js']]) assert.equal(script(id), inlineScript(text(name)));
  const h=harness();
  assert.equal(h.zip.version, '3.10.1');
  assert.equal(typeof h.context.DiffcheckCore.parseArticles, 'function');
  assert.equal(typeof h.context.DiffcheckWorkspace.create, 'function');
  assert.equal(h.requests.length, 0);
});

test('vendor hashes, MIT notices and all source hashes match embedded provenance', () => {
  const provenance = JSON.parse(text('src/vendor/provenance.json'));
  assert.equal(provenance.version, '3.10.1');
  assert.equal(provenance.licenseChoice, 'MIT');
  for (const name of ['jszip-3.10.1.min.js','LICENSE','PAKO-LICENSE']) assert.equal(hash(read('src/vendor/'+name)), provenance.files[name].sha256, name);
  for (const name of ['LICENSE','PAKO-LICENSE']) assert.match(text('src/vendor/'+name), /Permission is hereby granted/);
  const licenses=JSON.parse(script('diffcheck-licenses'));
  assert.equal(licenses, text('src/vendor/LICENSE')+'\n\nBundled pako dependency:\n'+text('src/vendor/PAKO-LICENSE'));
  const report=JSON.parse(script('diffcheck-build'));
  assert.deepEqual(report, built.report);
  assert.deepEqual(Object.keys(report.sources), INPUTS);
  for (const name of INPUTS) assert.equal(report.sources[name], hash(read(name)), name);
});

test('build fails closed on vendor tampering and missing modules without touching files', () => {
  function alteredBuild(alter) {
    const context=vm.createContext({module:{exports:{}}, __dirname:root, TextDecoder,
      require:name => name === 'node:fs' ? {readFileSync:p => alter(String(p),fs.readFileSync(p))} : require(name)});
    vm.runInContext(text('build.cjs'),context,{filename:'actual-build.cjs',timeout:5000});
    return () => context.module.exports.build();
  }
  assert.throws(alteredBuild((p,b) => p.endsWith('jszip-3.10.1.min.js') ? Buffer.concat([b,Buffer.from('\n// tampered')]) : b), /Vendor integrity mismatch/);
  assert.throws(alteredBuild((p,b) => { if(p.endsWith('core.js')) throw Error('ENOENT core.js'); return b; }), /ENOENT core.js/);
});

test('app/core source contains no legacy 1400-character truncation', () => {
  for (const name of ['src/app.js','src/core.js']) assert.doesNotMatch(text(name), /\.(?:slice|substring|substr)\s*\([^)]*\b1400\b[^)]*\)/, name);
});

test('actual HWPX reader reads every section in numeric order and retains the complete source', {timeout:15000}, async () => {
  const h=harness(), bytes=await fixtureHwpx(h);
  const source=await h.api.readContract(fakeFile('다중구역.HWPX',bytes));
  assert.doesNotMatch(source,/NOT_SECTION/);
  assert.ok(source.indexOf('제7조(') < source.indexOf('제7조의2('));
  assert.ok(source.indexOf('제7조의2(') < source.indexOf('제19조('));
  const articles=h.api.parseArticles(source);
  assertArticles(articles);
  assert.equal(articles.source.raw,source);
  assert.equal(articles.source.preamble.trim(),preamble);
  assert.equal(h.requests.length,0);
});

test('actual DOCX reader retains the full long body, original labels and Unicode', {timeout:15000}, async () => {
  const h=harness(), bytes=await fixtureDocx(h);
  const source=await h.api.readContract(fakeFile('장문.DOCX',bytes));
  assert.equal(source,paragraphLines.join('\n')+'\n');
  const articles=h.api.parseArticles(source);
  assertArticles(articles);
  assert.equal(articles.source.raw,source);
  assert.equal(h.requests.length,0);
});

for (const format of ['hwpx','docx']) test(`actual ${format.toUpperCase()} import → contract export → DOCX read/parse preserves full text and original labels`, {timeout:15000}, async () => {
  const h=harness();
  const bytes=await (format==='hwpx'?fixtureHwpx(h):fixtureDocx(h));
  const source=await h.api.readContract(fakeFile('원본.'+format,bytes));
  const articles=h.api.parseArticles(source);
  assertArticles(articles);
  h.api.setVersions([version(articles)]);
  await h.api.exportContract(articles);
  assert.equal(h.saves.length,1);
  assert.match(h.saves[0].filename,/^계약서_.*\.docx$/);
  const exported=await inspectExport(h,h.saves[0]);
  assert.match(exported.xml,/원래 조 번호 유지/);
  assert.ok(exported.xml.includes(xmlEscape(longBody)));
  assert.ok(exported.xml.includes(xmlEscape(preamble)));
  const roundtrip=await h.api.readDocx(exported.bytes);
  assertArticles(h.api.parseArticles(roundtrip));
  assert.ok(roundtrip.includes(preamble));
});

for (const format of ['hwpx','docx']) test(`actual ${format.toUpperCase()} import keeps article 1 directly under the contract title`, {timeout:15000}, async () => {
  const h=harness();
  const load=async rate => {
    const lines=['공사도급계약서',`제1조(지체상금)`,`지체상금률은 ${rate}로 한다.`,'제2조(기간)','1년','제3조(관할)','서울중앙지방법원'];
    return h.api.parseArticles(await h.api.readContract(fakeFile('계약.'+format,await (format==='hwpx'?fixtureHwpx(h,[[0,lines]]):fixtureDocx(h,lines)))));
  };
  h.api.setVersions([version(await load('1/1000'),'전'),version(await load('3/1000'),'후')],1);
  const data=h.api.cmpRows(...h.api.versions());
  assert.deepEqual(Array.from(data,d=>[d.clause,d.status]),[['제1조 지체상금','edited']]);
  assert.match(data[0].before,/1\/1000/);assert.match(data[0].after,/3\/1000/);
});

test('actual exports carry a changed cover into the comparison table and the chosen cover into the contract', {timeout:15000}, async () => {
  const h=harness();
  const load=async amount => h.api.parseArticles(await h.api.readContract(fakeFile('계약.docx',await fixtureDocx(h,['공사도급계약서',`계약금액: 금 ${amount}원`,'제1조(목적)','본문']))));
  const before=await load('10억'),after=await load('15억');
  h.api.setVersions([version(before,'전'),version(after,'후')],1);
  await h.api.exportCompare(0,1);
  const table=(await inspectExport(h,h.saves[0],true)).xml;
  assert.match(table,/변경 1건/);assert.match(table,/금 10억원/);assert.match(table,/금 15억원/);
  // 좌측 서문을 채택하면 우측 회차의 서문이 아니라 채택한 서문이 나간다.
  const core=h.context.DiffcheckCore, review=core.buildReview(core.align(before,after),{0:'L'});
  await h.api.exportContract(review.articles);
  const contract=(await inspectExport(h,h.saves[1])).xml;
  assert.match(contract,/금 10억원/);assert.doesNotMatch(contract,/금 15억원/);
});

test('actual comparison export contains full original before/after bodies and labels in OOXML table', {timeout:15000}, async () => {
  const h=harness();
  const before=h.api.parseArticles(paragraphLines.join('\n'));
  const changed=longBody.replace('① 원래 조항','① 수정된 원래 조항')+'\n추가된_마지막_내용';
  const after=h.api.parseArticles(paragraphLines.map(x=>x===longBody?changed:x).join('\n'));
  h.api.setVersions([version(before,'원래 제출 회차'),version(after,'수정 제출 회차')],1);
  await h.api.exportCompare(0,1);
  assert.equal(h.saves.length,1);
  const {bytes,xml}=await inspectExport(h,h.saves[0],true);
  assert.match(xml,/<w:tbl>/);
  assert.match(xml,/<w:tblLayout w:type="fixed"\/>/);
  assert.match(xml,/<w:tblGrid>(?:<w:gridCol w:w="\d+"\/>){5}<\/w:tblGrid>/);
  assert.match(xml,/【전】 원래 제출 회차/);
  assert.match(xml,/【후】 수정 제출 회차/);
  const source=await h.api.readDocx(bytes);
  assert.ok(source.includes(longBody));
  assert.ok(source.includes(changed));
  assert.ok(source.includes('제7조 장문 원문'));
  assert.ok(source.includes('추가된_마지막_내용'));
});

test('actual readers fail for missing ZIP parts and unsupported legacy formats, without network', {timeout:15000}, async () => {
  const h=harness(), z=new h.zip(); z.file('irrelevant.txt','not a document');
  const bytes=await z.generateAsync({type:'uint8array'});
  await assert.rejects(h.api.readDocx(bytes),/docx 구조가 아닙니다/);
  await assert.rejects(h.api.readHwpx(bytes),/hwpx 구조가 아닙니다/);
  for(const ext of ['hwp','doc','pdf']) await assert.rejects(h.api.readContract(fakeFile('원문.'+ext,bytes)),error=>error.guide===true);
  assert.equal(h.requests.length,0);
});

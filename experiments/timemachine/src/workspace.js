/* Local, versioned backups. No network, executable content or silent partial restore. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiffcheckWorkspace = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const FORMAT = 'diffcheck-workspace', VERSION = 1;
  const STORAGE_KEY = 'diffcheck.workspace.v1';
  const MAX_BYTES = 25 * 1024 * 1024;
  const fail = message => { throw new Error('작업 파일: ' + message); };
  const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
  function text(value, field, max = 2000) {
    if (typeof value !== 'string' || value.length > max) fail(field + ' 형식/길이가 올바르지 않습니다.');
    return value;
  }
  function jsonValue(value, depth = 0) {
    if (depth > 16) fail('중첩이 너무 깊습니다.');
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (Array.isArray(value)) return value.map(v => jsonValue(v, depth + 1));
    if (!plain(value)) fail('지원하지 않는 값입니다.');
    const out = {};
    for (const key of Object.keys(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) fail('허용되지 않은 속성입니다.');
      if (key.startsWith('_')) continue; // similarity caches are derived, not user data
      out[key] = jsonValue(value[key], depth + 1);
    }
    return out;
  }
  function stringList(value, field) {
    if (!Array.isArray(value) || value.some(v => typeof v !== 'string')) fail(field + '는 문자열 배열이어야 합니다.');
    return value.slice();
  }
  function sourceValue(value) {
    const out = jsonValue(value);
    if (plain(out) && out.warnings !== undefined) out.warnings = stringList(out.warnings, '원문 경고');
    return out;
  }
  function article(a) {
    if (!plain(a)) fail('조문 형식이 올바르지 않습니다.');
    const out = {label:text(a.label, '조 번호', 100), title:text(a.title || '', '조 제목', 4000), text:text(a.text, '조 본문', MAX_BYTES)};
    for (const key of ['uid','rawText','source_span','source','originalLabel','reviewRequired','warnings','parserWarnings','start','end','textStart','textEnd'])
      if (a[key] !== undefined) out[key] = ['warnings','parserWarnings'].includes(key) ? stringList(a[key], '조문 경고') : key === 'source' ? sourceValue(a[key]) : jsonValue(a[key]);
    return out;
  }
  function validate(input) {
    if (!plain(input) || input.format !== FORMAT || input.version !== VERSION) fail('지원하는 diffcheck 작업 파일이 아닙니다.');
    if (!Array.isArray(input.sets) || !input.sets.length || input.sets.length > 50) fail('문서 세트 수가 올바르지 않습니다.');
    const sets = input.sets.map((s, si) => {
      if (!plain(s) || !['version','override'].includes(s.mode)) fail('비교 모드가 올바르지 않습니다.');
      if (!Array.isArray(s.versions) || !s.versions.length || s.versions.length > 500) fail('회차 수가 올바르지 않습니다.');
      const ids = new Set();
      const versions = s.versions.map(v => {
        if (!plain(v) || !Array.isArray(v.articles) || !v.articles.length || v.articles.length > 5000) fail('회차/조문 수가 올바르지 않습니다.');
        const id = text(String(v.id || ''), '회차 ID', 200);
        if (!id || ids.has(id)) fail('회차 ID가 없거나 중복됩니다.');
        ids.add(id);
        const out = {id,label:text(v.label, '회차 이름'),short:text(v.short || v.label, '회차 약칭'),
          date:text(v.date || '', '날짜'),actor:text(v.actor || '', '작성 주체'),final:v.final === true,articles:v.articles.map(article)};
        for (const key of ['source','warnings','reviewIssues']) if (v[key] !== undefined) out[key] = key === 'warnings' ? stringList(v[key], '회차 경고') : key === 'source' ? sourceValue(v[key]) : jsonValue(v[key]);
        return out;
      });
      if (versions.filter(v => v.final).length > 1) fail('최종본이 한 세트에 두 개 이상입니다.');
      const choices = {};
      for (const [key, value] of Object.entries(s.choices || {})) {
        text(key, '검토 선택 키', 2000);
        if (!['L','R','X'].includes(value)) fail('검토 선택 값이 올바르지 않습니다.');
        if (['__proto__','constructor','prototype'].includes(key)) fail('허용되지 않은 키입니다.');
        choices[key] = value;
      }
      const links = jsonValue(s.links || {});
      if (!plain(links)) fail('특약 연결 형식이 올바르지 않습니다.');
      for (const pair of Object.values(links)) {
        if (!plain(pair)) fail('특약 연결 형식이 올바르지 않습니다.');
        for (const values of Object.values(pair)) {
          if (!Array.isArray(values) || values.some(v => typeof v !== 'string')) fail('특약 연결 값이 올바르지 않습니다.');
        }
      }
      const view = s.view || {};
      const leftId = ids.has(view.leftId) ? view.leftId : versions[0].id;
      const rightId = ids.has(view.rightId) ? view.rightId : versions[Math.min(1,versions.length-1)].id;
      return {id:text(s.id || 'set-' + si,'세트 ID'),name:text(s.name || '문서 세트','세트 이름'),mode:s.mode,
        source:text(s.source || '', '출처', 20000),versions,choices,links,
        view:{leftId,rightId,tab:['hist','check','merge'].includes(view.tab)?view.tab:'hist',checkSide:['L','R'].includes(view.checkSide)?view.checkSide:null}};
    });
    const activeSet = Number.isInteger(input.activeSet) && input.activeSet >= 0 && input.activeSet < sets.length ? input.activeSet : 0;
    return {format:FORMAT,version:VERSION,savedAt:typeof input.savedAt==='string'?input.savedAt:'',activeSet,sets};
  }
  function create(data) {
    return validate({format:FORMAT,version:VERSION,activeSet:0,sets:data.sets.map((s,i)=>({...s,id:s.id||'set-'+i,mode:s.mode||'version'}))});
  }
  function stringify(value) {
    const result = JSON.stringify({...validate(value),savedAt:new Date().toISOString()}, null, 2);
    if (new TextEncoder().encode(result).length > MAX_BYTES) fail('25MB를 초과합니다.');
    return result;
  }
  function parse(raw) {
    if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > MAX_BYTES) fail('파일이 너무 크거나 텍스트가 아닙니다.');
    let obj;
    try { obj = JSON.parse(raw); } catch (_) { fail('JSON을 읽을 수 없습니다. 기존 작업은 변경하지 않았습니다.'); }
    return validate(obj);
  }
  function save(storage, value) {
    if (!storage || typeof storage.setItem !== 'function') throw new Error('이 환경에서는 브라우저 자동저장을 사용할 수 없습니다. 작업 파일로 저장하세요.');
    const raw = stringify(value); // validate completely before touching the previous save
    storage.setItem(STORAGE_KEY, raw);
    return JSON.parse(raw).savedAt;
  }
  function load(storage) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null ? null : parse(raw);
  }
  return {FORMAT,VERSION,STORAGE_KEY,MAX_BYTES,create,validate,stringify,parse,save,load};
});

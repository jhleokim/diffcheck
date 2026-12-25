'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../src/core.js');
const datasets = JSON.parse(fs.readFileSync(path.join(__dirname, '../sets.json'), 'utf8')).sets;
const art = (label, title = '', text = '') => ({ label, title, text });
const recover = s => s.replace(/<\/?(?:del|ins)>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function lossless(raw, arts) {
  assert.equal(arts.source.raw, raw);
  assert.equal(arts.source.preamble + arts.map(a => a.source.raw).join(''), raw);
  for (const a of arts) {
    assert.equal(raw.slice(a.source.start, a.source.end), a.source.raw);
    assert.equal(raw.slice(a.source.textStart, a.source.textEnd), a.text);
    assert.equal(raw.slice(a.source.headingStart, a.source.headingEnd), a.source.heading);
  }
}

test('CommonJS and standalone browser UMD expose the preserved public API', () => {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8'), ctx);
  for (const name of ['ngrams', 'cos', 'contain', 'refs', 'artNo', 'sim', 'align', 'esc', 'wdiff',
    'parseArticles', 'scanBlanks', 'scanRefs', 'scanScope', 'buildReview', 'alignOverride', 'delegated']) {
    assert.equal(typeof core[name], 'function', name);
    assert.equal(typeof ctx.DiffcheckCore[name], 'function', name);
  }
  assert.ok(core.RE_DELEG instanceof RegExp);
});

test('one and two titled clauses do not disappear into a bare-heading fallback', () => {
  for (const raw of ['제1조(목적) 짧은 본문', '제1조(목적) 하나\n제2조(효력) 둘']) {
    const parsed = core.parseArticles(raw);
    assert.equal(parsed.length, raw.includes('제2조') ? 2 : 1);
    assert.equal(parsed[0].title, '목적');
    lossless(raw, parsed);
  }
});

test('long clauses, exact whitespace, CRLF, indentation and preamble offsets survive', () => {
  const raw = '\uFEFF계약서 제목\r\n  서문  \r\n  제 1 조 (목적)\r\n\t  ' + '가나다\t '.repeat(2500) + '\r\n 제2조의 3(추가)\r\n끝  ';
  const parsed = core.parseArticles(raw);
  assert.equal(parsed.length, 2);
  assert.ok(parsed[0].text.length > 1400);
  assert.equal(parsed[0].label, '제 1 조');
  assert.equal(parsed[1].label, '제2조의 3');
  assert.ok(parsed.source.preamble.includes('서문'));
  assert.ok(parsed.warn.length);
  assert.equal(parsed.source.complete, false);
  lossless(raw, parsed);
});

test('numbered subclauses and short untitled clauses are not thrown away', () => {
  const raw = '제1조 목적\n① 첫 항\n1. 첫 호\n2. 둘째 호\n제1조의2(추가)\n② 둘째 항\n제2조 효력\n본문';
  const arts = core.parseArticles(raw);
  assert.deepEqual(arts.map(a => a.label), ['제1조', '제1조의2', '제2조']);
  assert.ok(arts[0].text.includes('1. 첫 호\n2. 둘째 호'));
  assert.ok(arts.warn.some(w => w.includes('괄호 제목 없는')));
  lossless(raw, arts);
});

test('quoted and cited headings are excluded as boundaries but retained verbatim', () => {
  const raw = '제1조(목적)\n신탁계약 제15조(분양)에도 불구하고 적용한다.\n「민법」 제9조(인용)는 별도다.\n“제8조(인용)\n인용한 문장”\n제22조에 따른다.\n제2조(효력) 끝';
  const arts = core.parseArticles(raw);
  assert.deepEqual(arts.map(a => a.label), ['제1조', '제2조']);
  assert.ok(arts[0].text.includes('제15조(분양)'));
  assert.ok(arts.warn.some(w => w.includes('인용')));
  lossless(raw, arts);
});

test('duplicate and backwards headings are preserved and flagged, including subnumbers', () => {
  const raw = '제2조(첫째) A\n제2조(둘째) B\n제1조의2(가지) C\n제1조의1(역행) D';
  const arts = core.parseArticles(raw);
  assert.equal(arts.length, 4);
  assert.ok(arts.warn.some(w => w.includes('중복')));
  assert.equal(core.scanRefs(arts).duplicates[0].count, 2);
  assert.equal(core.scanRefs(arts).reviewRequired, true);
  lossless(raw, arts);
});

test('unparsed input is preserved and a no-issues scan never hides source uncertainty', () => {
  const raw = '표지\r\n서명: ______\n조문 없는 짧은 문서';
  const arts = core.parseArticles(raw);
  assert.equal(arts.length, 0);
  assert.equal(arts.source.preamble, raw);
  assert.ok(arts.warn.length);
  assert.equal(core.scanRefs(arts).complete, false);
  assert.equal(core.scanRefs(arts).reviewRequired, true);
  assert.ok(core.scanBlanks(arts).warn.length);
  assert.ok(core.scanScope(arts).warn.length);
});

test('self references default to internal; named laws/contracts are external including quotes and lists', () => {
  const arts = [art('제1조', '', '본 계약 제2조, 이 계약 제3조. 제1조의2. 「민법」 제99조 및 제100조. 신탁계약 제88조 및 제89조. 「건설산업기본법」 제54조.'), art('제2조')];
  const rf = core.scanRefs(arts);
  assert.equal(rf.total, 3);
  assert.deepEqual(rf.broken.map(x => x.to), ['제3조', '제1조의2']);
  assert.equal(rf.excluded.length, 5);
  const special = core.scanRefs(arts, { externalContractRefs: true });
  assert.equal(special.total, 1);
  assert.deepEqual(special.broken.map(x => x.to), ['제1조의2']);
});

test('refs preserve article-of subnumbers without aliasing them to their parent', () => {
  const a = art('제9조', '', '원 계약 제1조의2 및 제3조. 신탁계약 제7조.');
  const refs = core.refs(a);
  assert.ok(refs.has('제1조의2'));
  assert.ok(!refs.has(1));
  assert.ok(refs.has(3));
  assert.ok(refs.has(7));
  assert.equal(core.artNo(art('제 1 조의 2')), 1);
});

test('similarity caching does not mutate inputs and updates when text changes', () => {
  const a = Object.freeze(art('제1조', '목적', '가나다라마바사'));
  const b = art('제1조', '목적', '가나다라마바사');
  const initial = core.sim(a, b);
  b.title = '정산'; b.text = '하하하호호호';
  assert.ok(core.sim(a, b) < initial);
  assert.equal(a._b, undefined);
});

test('normal word diff and HTML escaping roundtrip ALL original characters', () => {
  const a = '가나다  <script>\r\n"A" & B\t끝';
  const b = '가나다  <div>\r\n"A" & C\t끝';
  const d = core.wdiff(a, b);
  assert.equal(recover(d[0]), a); assert.equal(recover(d[1]), b);
  assert.ok(!d[0].includes('<script>'));
  assert.equal(d.detailOmitted, false);
});

test('large differing clauses bound quadratic work and preserve full inputs in fallback', () => {
  const a = 'prefix ' + Array.from({ length: 10000 }, (_, i) => 'left' + i).join(' \n') + ' suffix';
  const b = 'prefix ' + Array.from({ length: 10000 }, (_, i) => 'right' + i).join(' \n') + ' suffix';
  const d = core.wdiff(a, b);
  assert.equal(d.detailOmitted, true);
  assert.equal(d.cells, 0);
  assert.ok(d.note.includes('생략'));
  assert.equal(recover(d[0]), a); assert.equal(recover(d[1]), b);
});

test('large common prefixes/suffixes use a small exact diff, not an unnecessary fallback', () => {
  const prefix = '공통 '.repeat(12000), suffix = '\n끝 '.repeat(1000);
  const a = prefix + '변경 전' + suffix, b = prefix + '변경 후' + suffix;
  const d = core.wdiff(a, b);
  assert.equal(d.detailOmitted, false);
  assert.ok(d.cells < core.limits.MAX_DIFF_CELLS);
  assert.equal(recover(d[0]), a); assert.equal(recover(d[1]), b);
});

test('FLOOR is part of NW optimization, not a split after an invalid diagonal won', () => {
  const docs = ['abcd efgh', 'abcd uvwx', 'zzzz qqqq', 'uvwx efgh', 'abcd efgh zzzz'];
  for (let k = 0; k < docs.length; k++) {
    const A = [art('제1조', '', docs[k]), art('제2조', '', docs[(k + 1) % docs.length]), art('제3조', '', docs[(k + 2) % docs.length])];
    const B = [art('제1조', '', docs[(k + 3) % docs.length]), art('제2조', '', docs[k]), art('제3조', '', docs[(k + 4) % docs.length])];
    const rows = core.align(A, B);
    const D = Array.from({ length: 4 }, () => Array(4).fill(-Infinity)); D[0][0] = 0;
    for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) {
      if (i) D[i][j] = Math.max(D[i][j], D[i - 1][j] - core.GAP);
      if (j) D[i][j] = Math.max(D[i][j], D[i][j - 1] - core.GAP);
      if (i && j) { const s = core.sim(A[i - 1], B[j - 1]); if (s >= core.FLOOR) D[i][j] = Math.max(D[i][j], D[i - 1][j - 1] + s); }
    }
    assert.ok(Math.abs(rows.reduce((n, r) => n + (r.L && r.R ? r.score : -core.GAP), 0) - D[3][3]) < 1e-9);
    assert.ok(rows.filter(r => r.L && r.R).every(r => r.score >= core.FLOOR));
  }
});

test('sample version datasets retain all verified matching pairs', () => {
  const versions = datasets.find(s => s.mode === 'version').versions;
  const counts = [];
  for (const [i, j] of [[0, 1], [1, 2], [2, 3], [0, 3]]) {
    const A = versions[i].articles, B = versions[j].articles, rows = core.align(A, B);
    const pairs = rows.filter(r => r.L && r.R);
    counts.push(pairs.length);
    assert.ok(pairs.every(r => r.L.uid === r.R.uid));
    assert.equal(rows.filter(r => r.L).length, A.length);
    assert.equal(rows.filter(r => r.R).length, B.length);
    assert.ok(rows.every(r => r.evidence.legalCertainty === false));
  }
  assert.deepEqual(counts, [42, 43, 44, 43]);
});

test('all existing datasets roundtrip through lossless parser', () => {
  for (const set of datasets) for (const v of set.versions) {
    const raw = v.articles.map(a => `${a.label}(${a.title})\n${a.text}`).join('\n');
    const parsed = core.parseArticles(raw);
    assert.equal(parsed.length, v.articles.length, `${set.name}: ${v.label}`);
    assert.deepEqual(parsed.map(a => a.label), v.articles.map(a => a.label));
    lossless(raw, parsed);
  }
});

test('override explicit references work out of order and in both directions of 1:N', () => {
  const A = [art('제1조', '일'), art('제2조의3', '이'), art('제3조', '삼')];
  const B = [art('제9조', '', '원계약 제3조 및 제1조에도 불구하고 변경.'), art('제4조', '', '본 계약 제2조의3을 변경.'), art('제5조', '', '원 도급계약 제1조를 보완.')];
  const rows = core.alignOverride(A, B);
  assert.deepEqual(rows.filter(r => r.L && r.R).map(r => [r.L.label, r.R.label]), [
    ['제1조', '제9조'], ['제1조', '제5조'], ['제2조의3', '제4조'], ['제3조', '제9조']]);
  assert.ok(rows.every(r => r.reviewRequired && !r.legalCertainty));
  assert.ok(rows.every(r => r.evidence.type === 'explicit-reference'));
});

test('manual links override suggestions and [] is the only confirmed-no-match state', () => {
  const A = [art('제1조', '', '신탁특약에서 정하는 업무'), art('제2조'), art('제3조')];
  const B = [art('제8조', '', '원계약 제1조.'), art('제9조', '', '별도')];
  const rows = core.alignOverride(A, B, { '제1조': [], '제2조': ['제9조', '제8조'], '제3조': ['제9조'] });
  const none = rows.find(r => r.L.label === '제1조');
  assert.equal(none.absenceConfirmed, true); assert.equal(none.evidence.type, 'manual-none');
  assert.equal(none.status, 'unmet');
  assert.equal(rows.filter(r => r.L.label === '제2조').length, 2);
  assert.equal(rows.filter(r => r.R && r.R.label === '제9조').length, 2);
});

test('invalid manual references warn and do not silently restore automatic matches', () => {
  const rows = core.alignOverride([art('제1조')], [art('제9조', '', '원계약 제1조')], { '제1조': ['제404조'], '제999조': [] });
  assert.ok(rows.warn.length >= 2);
  assert.equal(rows.find(r => r.L).R, null);
  assert.equal(rows.find(r => r.L).absenceConfirmed, false);
});

test('unmatched delegated clauses and false similarity candidates remain review warnings', () => {
  const none = core.alignOverride([art('제1조', '업무', '신탁특약에서 정하는 업무')], [art('제9조', '외국어', 'zzzxxxqqq')]);
  const r = none.find(x => x.L);
  assert.equal(r.status, 'unmet'); assert.equal(r.matchState, 'unresolved');
  assert.equal(r.absenceConfirmed, false); assert.equal(r.reviewRequired, true);
  const candidate = core.alignOverride([art('제1조', '권리와 의무', '계약의 이행')], [art('제9조', '권리와 의무', '전혀 다른 책임')]).find(x => x.L && x.R);
  assert.ok(candidate); assert.equal(candidate.evidence.type, 'similarity-candidate');
  assert.equal(candidate.matchState, 'candidate'); assert.equal(candidate.reviewRequired, true);
  assert.equal(candidate.legalCertainty, false);
});

test('existing override samples expose uncertainty and all explicit references, not legal certainty', () => {
  const set = datasets.find(s => s.mode === 'override');
  const A = set.versions[0].articles, B = set.versions[1].articles;
  const rows = core.alignOverride(A, B);
  for (const b of B) for (const label of core.refs(b).labels) {
    const a = A.find(x => x.label === label);
    if (a) assert.ok(rows.some(r => r.L === a && r.R === b));
  }
  for (const a of A) assert.ok(rows.some(r => r.L === a));
  for (const b of B) assert.ok(rows.some(r => r.R === b));
  assert.ok(rows.every(r => !r.legalCertainty));
  assert.ok(rows.filter(r => !r.R).every(r => !r.absenceConfirmed && r.reviewRequired));
  assert.ok(A.some(core.delegated));
});

test('review preserves source labels/references and reports duplicate and dangling labels', () => {
  const a = art('제1조', '목적', '본 계약 제3조 및 제4조의2를 따른다.');
  const b = art('제3조', '절차', '원문');
  const rows = [{ L: a, R: a, status: 'same' }, { L: b, R: b }, { L: art('제3조', '중복', '다름'), R: null }];
  const review = core.buildReview(rows);
  assert.deepEqual(review.articles.map(a => a.label), ['제1조', '제3조', '제3조']);
  assert.equal(review.articles[0].text, a.text);
  assert.ok(review.issues.some(i => i.code === 'duplicate-label'));
  assert.ok(review.issues.some(i => i.code === 'dangling-reference' && i.to === '제4조의2'));
  assert.equal(a.label, '제1조');
  const excluded = core.buildReview(rows, new Map([[1, 'X'], [2, 'X']]));
  assert.equal(excluded.articles.length, 1);
  assert.ok(excluded.issues.some(i => i.code === 'dangling-reference' && i.to === '제3조'));
});

test('review preserves parsing warnings even if all uncertain rows are excluded', () => {
  const A = core.parseArticles('서문\n제1조(목적) A');
  const rows = core.align(A, []);
  const review = core.buildReview(rows, { 0: 'X' });
  assert.ok(review.issues.some(i => i.code === 'source-warning'));
});

test('blank and scope scanners remain available without treating local definitions as errors', () => {
  const arts = [art('제1조', '', '연 [ ]% 매월 ______원 년 월 일. 수익자(우선수익자를 포함하지 아니한다)')];
  assert.equal(core.scanBlanks(arts).length, 3);
  assert.equal(core.scanScope(arts).length, 1);
});

test('empty arrays and oversized alignment return complete input coverage with warnings', () => {
  assert.equal(core.align([], []).length, 0);
  const A = Array.from({ length: 1001 }, (_, i) => art(`제${i + 1}조`, '제목', '본문'));
  const rows = core.align(A, A);
  assert.equal(rows.length, 2002);
  assert.ok(rows.warn.length);
  assert.ok(rows.every(r => !r.absenceConfirmed));
});

test('nested and fullwidth title parentheses retain exact body boundaries', () => {
  for (const heading of ['제13조(채권(채무) 상환의 정의)', '제13조（채권(채무) 상환의 정의）']) {
    const raw = heading + '\n원문 본문 끝표식';
    const a = core.parseArticles(raw);
    assert.equal(a.length, 1);
    assert.equal(a[0].title, '채권(채무) 상환의 정의');
    assert.equal(a[0].text, '\n원문 본문 끝표식');
    assert.equal(a[0].source.bodyStart, heading.length);
    lossless(raw, a);
  }
});

test('a document title or chapter heading on the line above never hides the article below it', () => {
  const labels = arts => arts.map(a => a.label.replace(/\s/g, ''));
  for (const title of ['공사도급계약서', '민간건설공사\n표준도급계약서', '부동산담보신탁계약서', '서비스 이용약관', '취업규칙', '「공사도급계약서」', '제1장 지급기준'])
    for (const gap of ['\n', '\r\n', '\n\n', '\n  ', '\n\u3000']) for (const heading of ['제1조(목적)', '제 1 조 (목적)', '제1조【목적】', '제1조 목적']) {
      const raw = title + gap + heading + '\n지체상금률은 1/1000이다.\n제2조(기간) 1년\n';
      const arts = core.parseArticles(raw);
      assert.deepEqual(labels(arts), ['제1조', '제2조'], JSON.stringify(raw));
      assert.ok(!arts.warn.some(w => w.includes('인용 조문 후보')), JSON.stringify(raw));
      lossless(raw, arts);
    }
  // 본문 중간의 장 제목, 명사로 끝난 목록·별첨 표제 다음의 조도 같은 규칙을 쓴다.
  const raw = '제1조(정의) 다음과 같다.\n1. 관계 법령\n2. 발주처 지급기준\n제2조(대금) 10억원\n제2장 하자담보 기준\n제3조(하자) 2년.\n[별첨5] 신탁특약 운영규정\n제1조 적용';
  const arts = core.parseArticles(raw);
  assert.deepEqual(labels(arts), ['제1조', '제2조', '제3조', '제1조']);
  lossless(raw, arts);
});

test('changing article 1 right under the contract title is reported as a change', () => {
  const doc = rate => `공사도급계약서\n\n제1조(지체상금) 지체상금률은 ${rate}로 한다.\n제2조(기간) 1년\n제3조(관할) 서울중앙지방법원`;
  const rows = core.align(core.parseArticles(doc('1/1000')), core.parseArticles(doc('3/1000')));
  const changed = rows.filter(r => r.status !== 'same');
  assert.deepEqual(changed.map(r => [r.L.label, r.R.label, r.status]), [['제1조', '제1조', 'edited']]);
  assert.ok(changed[0].rh.includes('<ins>3/1000'));
});

test('citations inside a sentence stay out of the boundaries even when the line wraps before them', () => {
  for (const cited of [
    '분쟁은 민법 제1조에 따른다.', '분쟁은 민법 제1조(법원)를 준용한다.', '「민법」 제1조(법원) 및 제2조(신의성실)에 따른다.',
    '수급인은 건설산업기본법\n제28조(하자담보책임)에 따른 책임을 진다.',
    '수급인은 건설산업기본법\n제28조(하자담보책임) 및 민법 제667조(수급인의 담보책임)에 따른다.',
    '수급인은 건설산업기본법\n제28조(하자담보책임) 제1항에 따른다.',
    '수급인은 건설산업기본법\n제28조(하자담보책임)의 규정에 의한다.', '수급인은 건설산업기본법\n제28조(하자담보책임) 규정에 의한다.',
    '수급인은 건설산업기본법\n제28조(하자담보책임), 제29조(하도급)를 지킨다.',
    '도급인은 본 계약\n제3조 및 제4조에 따라 지급한다.', '도급인은 대금을 지급하고 신탁계약\n제15조 위반 시 해지한다.',
    '도급인이 대금을 늦게\n지급하고 도급계약\n제15조 위반이 겹치면 해지한다.', '수급인은\n건설산업기본법\n제28조 위반 시 책임진다.'
  ]) for (const eol of ['\n', '\r\n']) {
    const raw = ('제1조(목적) 이 계약의 목적은 다음과 같다.\n' + cited + '\n제2조(효력) 끝').replace(/\n/g, eol);
    const arts = core.parseArticles(raw);
    assert.deepEqual(arts.map(a => a.label), ['제1조', '제2조'], JSON.stringify(cited));
    lossless(raw, arts);
  }
});

test('a wrapped citation with a bracketed title is not an article whatever words follow it', () => {
  const before = '제1조(목적) 이 계약의 목적은 다음과 같다.\n제2조(책임) ', labels = raw => core.parseArticles(raw).map(a => a.label);
  const tails = [' 위반 시 책임진다.', '\n위반 시 책임진다.', '에 근거하여 처리한다.', '에 해당하는 경우', '에 위반하여', '\n에 따른 책임', ' 각 호의 사유', ' 단서에 따른다.', ' 본문에 따른다.', ' 등에 따른다.', '\n등에 따른다.', '\n및 제29조에 따른다.',
    '상의 감액', '가 적용된다.', '은 적용하지 않는다.', '이 정하는 책임', '로 정한 기간', '만 적용한다.', '(이하 "해당 조"라 한다)에 따른다.', ' 관련 분쟁은 협의한다.'];
  for (const eol of ['\n', '\r\n']) for (const head of ['건설산업기본법', '수급인이 「건설산업기본법」', '하자 발생 시 건설산업기본법 시행령', '당사자가 체결한 신탁계약', '이 계약'])
    for (const cited of ['제28조(하자담보책임)', '제28조(건설공사 수급인 등의\n하자담보책임)', '제28조의2(직접 시공)']) for (const tail of tails) {
      const raw = (before + head + '\n' + cited + tail + '\n제3조(효력) 끝').replace(/\n/g, eol), arts = core.parseArticles(raw);
      assert.deepEqual(arts.map(a => a.label), ['제1조', '제2조', '제3조'], JSON.stringify(head + '|' + cited + tail));
      lossless(raw, arts);
    }
  // 인용한 번호가 마침 다음 조 번호와 같아도 꼬리로 구분한다.
  assert.deepEqual(labels(before + '건설산업기본법\n제3조(기본이념) 위반 시 책임진다.\n제3조(효력) 끝'), ['제1조', '제2조', '제3조']);
  // 이 계약에 같은 번호의 조가 있어도 검토본이 중복 번호로 막히지 않는다.
  const doc = Array.from({ length: 30 }, (_, i) => `제${i + 1}조(제목${i + 1}) ` + (i === 1 ? '하자가 발견된 경우 건설산업기본법\n제28조(건설공사 수급인 등의 하자담보책임) 위반 시 책임을 진다.' : '본문')).join('\n');
  const arts = core.parseArticles(doc);
  assert.equal(arts.length, 30);
  assert.ok(!core.buildReview(core.align(arts, arts)).issues.some(i => i.code === 'duplicate-label'));
});

test('real articles below a title, a chapter heading or a list of statutes are kept', () => {
  const before = '제1조(목적) 이 계약의 목적을 정한다.\n제2조(책임) 책임을 정한다.\n';
  for (const [raw, expected] of [
    ['공사도급계약서\n제1조(목적)이 계약은 목적을 정한다.\n제2조(기간) 1년', '1 2'], ['운영규정\n제1조(목적)\n이 규정은 목적을 정한다.\n제2조(적용) 전체', '1 2'],
    ['공사도급계약서\n제1조(의무)\n을은 갑에게 이행한다.\n제2조(협의)\n상의하여 정한다.', '1 2'], ['이용약관\n제1조(자격)\n만 19세 이상으로 한다.\n제2조(비용) 등기 비용은 을이 낸다.', '1 2'],
    ['공사도급계약서\n제1조(공사의\n범위) 범위를 정한다.\n제2조(기간) 1년', '1 2'], ['공사도급계약서\n제5조(대금) 10억원\n제6조(기간) 1년', '5 6'],
    ['하도급거래 공정화에 관한 법률\n제13조(하도급대금의 지급 등) ① 지급한다.\n제14조(직접 지급) ① 지급한다.', '13 14'],
    [before + '제2장 지급기준\n제3조(제재) 위반 시 손해를 배상한다.', '1 2 3'], [before + '제2장 지급기준\n제3조(해제) 각 호의 사유가 있으면 해제한다.', '1 2 3'],
    [before + '제3장 하자담보 기준\n제9조(하자) 2년', '1 2 9'], [before + '제3장 대금 산정방법\n제9조(하자) 2년', '1 2 9'],
    [before + '1. 건설산업기본법\n2. 하도급거래 공정화에 관한 법률\n제3조(준수) 관련 법령을 지킨다.', '1 2 3'], [before + '적용 법령: 민법, 건설산업기본법\n제3조(효력)\n① 유효하다.', '1 2 3'],
    [before + '1. 신탁법\n제2조의2(특례) 특례를 둔다.\n2. 민법\n제2조의3(기타) 기타', '1 2 2의2 2의3'],
    [before + '[별첨1] 관리규정\n제1조(목적) 이 규정은 안전을 정한다.\n제2조(범위) 범위는, 하자보수기준\n제3조(담당) 1명', '1 2 1 2 3']
  ]) for (const eol of ['\n', '\r\n']) {
    const text = raw.replace(/\n/g, eol), arts = core.parseArticles(text);
    assert.equal(arts.map(a => a.label.replace(/[제조]/g, '')).join(' '), expected, JSON.stringify(raw));
    lossless(text, arts);
  }
});

const cover = (amount, end) =>`공사도급계약서\n도급인: 갑 주식회사\n수급인: 을 주식회사\n계약금액: 금 ${amount}원\n준공일: ${end}\n\n제1장 총칙\n제1조(목적) 이 계약의 목적을 정한다.\n제2조(기간) 1년\n제2장 지급기준\n제3조(관할) 서울중앙지방법원\n위 계약을 증명하기 위하여 2부를 작성한다.\n[별첨1] 공사 내역\n1. 철근콘크리트공사\n`;

test('cover and preamble changes are compared as their own row, never reported as identical', () => {
  const A = core.parseArticles(cover('1,000,000,000', '2026-03-31')), B = core.parseArticles(cover('1,500,000,000', '2026-09-30'));
  const rows = core.align(A, B), changed = rows.filter(r => r.status !== 'same');
  assert.equal(changed.length, 1);
  assert.equal(changed[0], rows[0]);
  assert.equal(changed[0].part, 'preamble'); assert.equal(changed[0].status, 'edited'); assert.equal(changed[0].reviewRequired, true);
  assert.ok(changed[0].lh.includes('<del>1,000,000,000원')); assert.ok(changed[0].rh.includes('<ins>1,500,000,000원'));
  assert.ok(changed[0].rh.includes('2026-09-30'));
  assert.deepEqual(rows.slice(1).map(r => r.L.label), ['제1조', '제2조', '제3조']);
  const same = core.align(A, core.parseArticles(cover('1,000,000,000', '2026-03-31')));
  assert.ok(same.every(r => r.status === 'same')); assert.equal(same[0].part, 'preamble');
  assert.equal(core.align(A, core.parseArticles('제1조(목적) 이 계약의 목적을 정한다.'))[0].status, 'deleted');
  assert.equal(core.align(core.parseArticles('제1조(목적) 이 계약의 목적을 정한다.'), A)[0].status, 'inserted');
  assert.ok(core.align(core.parseArticles('\n제1조(목적) A'), core.parseArticles('제1조(목적) A')).every(r => r.part !== 'preamble'));
});

test('no visible character anywhere in a contract can change without a non-same row', () => {
  const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
  for (const [raw, step] of [[cover('1,000,000,000', '2026-03-31'), 1], ['민간건설공사 표준도급계약서\n계약금액: 금 일십억원\n\n' + fixture('construction-public.txt') + '\n[별첨] 산출내역서\n제1조(범위) 별첨 범위\n서명: 홍길동\n', 997]]) {
    const A = core.parseArticles(raw);
    for (let i = 0; i < raw.length; i += step) {
      if (/[\s()]/.test(raw[i])) continue;
      const rows = core.align(A, core.parseArticles(raw.slice(0, i) + '★' + raw.slice(i + 1)));
      assert.ok(rows.some(r => r.status !== 'same'), `offset ${i}: ${JSON.stringify(raw.slice(Math.max(0, i - 15), i + 15))}`);
    }
  }
});

test('versions stored before the title fix still show a changed article 1 through the preamble', () => {
  // 예전 파서는 표제 아래 제1조를 source.preamble에 넣은 채 작업 파일로 저장했다.
  const stored = rate => Object.assign([art('제2조', '기간', ' 1년')], { source: { preamble: `공사도급계약서\n제1조(지체상금) ${rate}\n` } });
  const rows = core.align(stored('1/1000'), stored('3/1000'));
  assert.deepEqual(rows.map(r => r.status), ['edited', 'same']);
  assert.ok(rows[0].rh.includes('<ins>3/1000'));
  assert.deepEqual(core.align([art('제1조', '목적', '본문')], [art('제1조', '목적', '본문')]).map(r => [r.part, r.status]), [[undefined, 'same']]);
});

test('review keeps the chosen preamble as source text and never turns it into an article', () => {
  const A = core.parseArticles(cover('1,000,000,000', '2026-03-31')), B = core.parseArticles(cover('1,500,000,000', '2026-09-30'));
  const rows = core.align(A, B);
  for (const [choice, expected] of [[{}, B.source.preamble], [{ 0: 'L' }, A.source.preamble], [{ 0: 'X' }, '']]) {
    const review = core.buildReview(rows, choice);
    assert.deepEqual(review.articles.map(a => a.label), ['제1조', '제2조', '제3조']);
    assert.equal(review.articles.source.preamble, expected);
    assert.ok(!review.issues.some(i => i.code === 'dangling-reference' || i.code === 'duplicate-label'));
  }
  assert.ok(core.buildReview(rows).issues.some(i => i.code === 'alignment-review-required' && i.row === 0));
});

test('preamble survives the oversized-alignment fallback and is marked as not compared in override mode', () => {
  const many = Object.assign(Array.from({ length: 1001 }, (_, i) => art(`제${i + 1}조`, '제목', '본문')), { source: { preamble: '계약금액 1억원' } });
  assert.equal(core.align(many, many)[0].part, 'preamble');
  const body = core.parseArticles('신탁계약서 신탁특약에서 정하는 바\n제1조(목적) 본문'), special = core.parseArticles('특약사항\n제1조(변경) 본 계약 제1조를 변경한다.');
  const rows = core.alignOverride(body, special), pre = rows.filter(r => r.part === 'preamble');
  assert.equal(pre.length, 1); assert.equal(rows[0], pre[0]);
  assert.equal(pre[0].evidence.type, 'not-compared'); assert.equal(pre[0].status, 'review'); assert.equal(pre[0].reviewRequired, true);
  assert.equal(pre[0].L.text, body.source.preamble); assert.equal(pre[0].R.text, special.source.preamble);
  assert.deepEqual(rows.slice(1).map(r => [r.L.label, r.R.label]), [['제1조', '제1조']]);
});

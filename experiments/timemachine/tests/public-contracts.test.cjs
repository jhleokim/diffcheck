'use strict';
// Original-text corpus tests; generated graph behavior examples are separate below.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const core = require('../src/core.js');
const dir = path.join(__dirname, 'fixtures');
const root = path.resolve(__dirname, '../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'public-contracts.manifest.json'), 'utf8'));
const sha = data => createHash('sha256').update(data).digest('hex');
const normalizeLabel = s => s.replace(/\s+/g, '');

for (const corpus of manifest.corpora) {
  const raw = fs.readFileSync(path.join(dir, corpus.file), 'utf8');
  test('REAL SOURCE: ' + corpus.id + ' original PDF and extracted fixture identities', () => {
    assert.equal(sha(fs.readFileSync(path.join(root, corpus.original))), corpus.originalSha256);
    assert.equal(sha(Buffer.from(raw)), corpus.fixtureSha256);
    if (corpus.extractedOriginal) assert.equal(sha(fs.readFileSync(path.join(root, corpus.extractedOriginal))), corpus.extractedOriginalSha256);
    assert.equal(corpus.expected.length, corpus.expectedCount);
  });
  test('REAL PARSER: ' + corpus.id + ' exact article count and every reviewed heading', () => {
    const articles = core.parseArticles(raw);
    assert.equal(articles.length, corpus.expectedCount);
    assert.deepEqual(articles.map(a => [normalizeLabel(a.label), a.title.trim()]), corpus.expected.map(a => [a.label, a.title]));
  });
  test('REAL PRESERVATION: ' + corpus.id + ' complete bodies, tails and independent source offsets', () => {
    const articles = core.parseArticles(raw);
    assert.equal(articles.length, corpus.expectedCount);
    for (let i = 0; i < corpus.expected.length; i++) {
      const expected = corpus.expected[i], actual = articles[i];
      assert.equal(actual.start, expected.start, expected.label + ' start');
      assert.equal(actual.end, expected.end, expected.label + ' end');
      assert.equal(actual.textStart, expected.headingEnd, expected.label + ' heading boundary');
      assert.equal(actual.text.trim().length, expected.bodyLength, expected.label + ' full length');
      assert.equal(sha(actual.text.trim()), expected.bodySha256, expected.label + ' untruncated body');
      assert.ok(actual.text.trim().endsWith(expected.tail), expected.label + ' tail preserved');
      assert.equal(actual.source.raw, raw.slice(expected.start, expected.end));
    }
    assert.ok(corpus.expected.some(a => a.bodyLength > 900), 'real long clause exercises former 900-character truncation');
    assert.equal(articles.source.preamble + articles.map(a => a.source.raw).join(''), raw);
  });
}

test('REAL SOURCE: construction subarticle and nested trust heading remain distinct', () => {
  const construction = core.parseArticles(fs.readFileSync(path.join(dir, 'construction-public.txt'), 'utf8'));
  assert.equal(construction.filter(a => normalizeLabel(a.label) === '제22조의2').length, 1);
  assert.equal(normalizeLabel(construction.at(-1).label), '제42조');
  const trust = core.parseArticles(fs.readFileSync(path.join(dir, 'wooriat-public.txt'), 'utf8'));
  assert.equal(trust.find(a => normalizeLabel(a.label) === '제13조').title, '채권(채무) 상환의 정의');
});

// The fixtures start at article 1. Contracts arrive with a title and cover, so the title is put back here.
for (const corpus of manifest.corpora) test('REAL TITLE: ' + corpus.id + ' keeps every article when the document title is present', () => {
  const body = fs.readFileSync(path.join(dir, corpus.file), 'utf8');
  const expected = corpus.expected.map(a => [a.label, a.title]);
  const headings = raw => core.parseArticles(raw).map(a => [normalizeLabel(a.label), a.title.trim()]);
  for (const title of ['민간건설공사 표준도급계약서\n\n', '토지신탁계약서\n', '이용약관\r\n']) assert.deepEqual(headings(title + body), expected, title.trim());
  if (corpus.extractedOriginal) assert.deepEqual(headings(fs.readFileSync(path.join(root, corpus.extractedOriginal), 'utf8')), expected, 'full extraction with cover and annexes');
});

// Statute citations are inserted into the public texts and wrapped right before the article number, as pasted PDF text often is.
const CITED = ['수급인은 건설산업기본법|제28조(건설공사 수급인 등의 하자담보책임) 위반 시 책임을 진다.', '도급인은 「하도급거래 공정화에 관한 법률」|제14조(하도급대금의 직접 지급) 각 호의 사유가 생기면 지급한다.',
  '수급인이 산업안전보건법|제38조(안전조치)에 위반하여 생긴 손해를 배상한다.', '하자 발생 시 건설산업기본법 시행령|제30조(하자담보책임)|에 따른 기간을 적용한다.', '당사자는 민법|제398조(배상액의 예정)상의 감액을 청구할 수 있다.',
  '건설산업기본법|제28조의2(건설공사의|직접 시공) 단서에 해당하면 그러하지 아니하다.', '주택법|제15조 위반 시 계약을 해제할 수 있다.'];
for (const corpus of manifest.corpora) test('REAL TEXT, INSERTED CITATIONS: ' + corpus.id + ' never gains articles or a blocked review from wrapped statute citations', () => {
  const raw = fs.readFileSync(path.join(dir, corpus.file), 'utf8'), expected = corpus.expected.map(a => [a.label, a.title]);
  for (let shift = 0; shift < CITED.length; shift++) {
    const doc = gap => '공사도급계약서\n' + corpus.expected.map((a, i) => raw.slice(a.start, a.end).trimEnd() + '\n' + CITED[(i + shift) % CITED.length].replaceAll('|', gap) + '\n').join('');
    const wrapped = core.parseArticles(doc('\n')), joined = core.parseArticles(doc(' '));
    assert.deepEqual(wrapped.map(a => [normalizeLabel(a.label), a.title.trim()]), expected);
    assert.equal(wrapped.source.preamble + wrapped.map(a => a.source.raw).join(''), doc('\n'));
    assert.ok(!core.buildReview(core.align(wrapped, wrapped)).issues.some(i => i.code === 'duplicate-label'));
    // Only the line breaks differ, so nothing may look added or deleted.
    assert.ok(core.align(joined, wrapped).every(r => r.L && r.R && r.L.label === r.R.label));
  }
});

// GENERATED behavior examples, NOT real project special agreements.
test('SYNTHETIC ONLY: one original article links to multiple special articles', () => {
  const A = core.parseArticles('제1조(비용) 비용을 정한다.');
  const B = core.parseArticles('제7조(부담) 본 계약 제1조에 따른 부담.\n제8조(지급) 본 계약 제1조에 따른 지급.');
  const rows = core.alignOverride(A, B);
  assert.deepEqual(rows.filter(r => r.L && r.R).map(r => [normalizeLabel(r.L.label), normalizeLabel(r.R.label)]), [['제1조', '제7조'], ['제1조', '제8조']]);
  assert.ok(rows.every(r => r.legalCertainty === false));
});
test('SYNTHETIC ONLY: one special article references multiple original articles', () => {
  const A = core.parseArticles('제1조(비용) 비용.\n제2조(지급) 지급.');
  const B = core.parseArticles('제7조(정산) 본 계약 제1조 및 제2조에 따른 정산.');
  const rows = core.alignOverride(A, B);
  assert.deepEqual(rows.filter(r => r.L && r.R).map(r => [normalizeLabel(r.L.label), normalizeLabel(r.R.label)]), [['제1조', '제7조'], ['제2조', '제7조']]);
});

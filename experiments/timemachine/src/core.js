/* Dependency-free contract comparison primitives. No legal-effect determination.
 * Offsets are half-open UTF-16 indices into the ORIGINAL input, including CRLF.
 * deleted/inserted/unmet are compatibility statuses, NOT proof of legal absence.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DiffcheckCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const GAP = 0.40, FLOOR = 0.25;
  const MAX_DIFF_CELLS = 250000, MAX_DIFF_TOKENS = 20000, MAX_ALIGN_CELLS = 1000000;
  const str = x => x == null ? '' : String(x);
  const LABEL = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/g;
  function labelOf(x) {
    const m = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/.exec(str(x));
    return m ? `제${Number(m[1])}조${m[2] ? `의${Number(m[2])}` : ''}` : str(x).trim();
  }
  function artNo(a) { const m = /제\s*(\d+)\s*조/.exec(str(a && a.label)); return m ? +m[1] : null; }
  function ngrams(s, n) {
    s = str(s).replace(/\s+/g, ''); n = n == null ? 3 : n;
    const m = new Map(); if (!Number.isInteger(n) || n < 1) return m;
    for (let i = 0; i + n <= s.length; i++) { const g = s.slice(i, i + n); m.set(g, (m.get(g) || 0) + 1); }
    return m;
  }
  function cos(a, b) {
    let d = 0, na = 0, nb = 0;
    for (const v of a.values()) na += v * v;
    for (const [k, v] of b) { nb += v * v; d += (a.get(k) || 0) * v; }
    return na && nb ? d / Math.sqrt(na * nb) : 0;
  }
  function contain(a, b) {
    let hit = 0, total = 0; const [sm, lg] = a.size <= b.size ? [a, b] : [b, a];
    for (const [k, v] of sm) { total += v; if (lg.has(k)) hit += v; }
    return total ? hit / total : 0;
  }
  // Recompute when text changes; do not write stale _r/_t/_b fields into callers.
  const features = new WeakMap();
  function feature(a) {
    const title = str(a && a.title), text = str(a && a.text);
    let f = a && features.get(a);
    if (!f || f.title !== title || f.text !== text) {
      f = { title, text, t: ngrams(title, 2), b: ngrams(text, 3), r: refs(a) };
      if (a && typeof a === 'object') features.set(a, f);
    }
    return f;
  }
  function contextKind(prefix) {
    const p = prefix.replace(/[\s「」『』“”"'‘’«»<>《》]+$/g, '');
    if (/(?:법|법률|시행령|시행규칙|규칙|조례|약관|규정|기준)$/.test(p)) return 'law';
    if (/(?:본|이)\s*계약(?:서)?$/.test(p)) return 'self-contract';
    if (/(?:계약|계약서)$/.test(p)) return 'external-contract';
    if (/(?:본|이)\s*특약$/.test(p)) return 'self';
    return null;
  }
  function referenceDetails(a) {
    const text = str(a && a.text), out = []; const re = new RegExp(LABEL.source, 'g');
    let m, previous = null;
    while ((m = re.exec(text))) {
      let kind = contextKind(text.slice(Math.max(0, m.index - 160), m.index));
      if (!kind && previous) {
        const between = text.slice(previous.end, m.index);
        // Carry the document qualifier across a reference LIST, not a new sentence.
        if (/^(?:\s|[,·ㆍ및와과]|또는|내지|부터|까지|제\s*\d+\s*[항호]|[()（][^()）\r\n]*[)）])*$/.test(between)) kind = previous.kind;
      }
      const d = { label: labelOf(m[0]), raw: m[0], start: m.index, end: re.lastIndex, kind: kind || 'internal' };
      out.push(d); previous = d;
    }
    return out;
  }
  function refs(a) {
    const details = referenceDetails(a).filter(r => r.kind === 'external-contract' || r.kind === 'self-contract');
    // Preserve .has(number) for simple article numbers; subarticles have exact string keys.
    const set = new Set(details.map(r => /의/.test(r.label) ? r.label : artNo({ label: r.label })));
    set.labels = new Set(details.map(r => r.label)); set.details = details;
    return set;
  }
  function sim(a, b) {
    if (!a || !b) return 0;
    const x = feature(a), y = feature(b), bonus = y.r.labels.has(labelOf(a.label)) ? 0.5 : 0;
    return Math.min(1, bonus + 0.35 * contain(x.t, y.t) + 0.65 * cos(x.b, y.b));
  }
  function esc(s) { return str(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function wdiff(a, b) {
    a = str(a); b = str(b);
    if (a === b) return Object.assign([esc(a), esc(b)], { detailOmitted: false, cells: 0 });
    const at = a.match(/\S+|\s+/g) || [], bt = b.match(/\S+|\s+/g) || [];
    let first = 0, ae = at.length, be = bt.length;
    while (first < ae && first < be && at[first] === bt[first]) first++;
    while (ae > first && be > first && at[ae - 1] === bt[be - 1]) { ae--; be--; }
    const prefix = esc(at.slice(0, first).join('')), suffix = esc(at.slice(ae).join(''));
    const n = ae - first, m = be - first, cells = (n + 1) * (m + 1);
    if (cells > MAX_DIFF_CELLS || n + m > MAX_DIFF_TOKENS) {
      const left = at.slice(first, ae).join(''), right = bt.slice(first, be).join('');
      return Object.assign([prefix + (left ? '<del>' + esc(left) + '</del>' : '') + suffix,
        prefix + (right ? '<ins>' + esc(right) + '</ins>' : '') + suffix],
      { detailOmitted: true, reason: 'resource-limit', note: '세부 차이 생략. 원문 전체는 보존됩니다.', cells: 0 });
    }
    const D = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      D[i][j] = at[first + i] === bt[first + j] ? D[i + 1][j + 1] + 1 : Math.max(D[i + 1][j], D[i][j + 1]);
    let i = 0, j = 0, ah = prefix, bh = prefix, da = '', db = '';
    function flush() { if (da) ah += '<del>' + esc(da) + '</del>'; if (db) bh += '<ins>' + esc(db) + '</ins>'; da = db = ''; }
    while (i < n && j < m) {
      if (at[first + i] === bt[first + j]) { flush(); const t = esc(at[first + i]); ah += t; bh += t; i++; j++; }
      else if (D[i + 1][j] >= D[i][j + 1]) da += at[first + i++];
      else db += bt[first + j++];
    }
    while (i < n) da += at[first + i++]; while (j < m) db += bt[first + j++]; flush();
    return Object.assign([ah + suffix, bh + suffix], { detailOmitted: false, cells });
  }
  function warningList(arts) {
    return [...new Set([...(arts.warn || []), ...((arts.source && arts.source.warnings) || []),
      ...arts.flatMap(a => a.parserWarnings || [])])];
  }
  function decorate(L, R, score, evidence, extra) {
    const status = !R ? 'deleted' : !L ? 'inserted' :
      L.title !== R.title || L.text !== R.text ? 'edited' : L.label !== R.label ? 'moved' : 'same';
    const diff = L && R ? wdiff(L.text, R.text) : [esc(L && L.text), esc(R && R.text)];
    return Object.assign({ L: L || null, R: R || null, status, score, lh: diff[0], rh: diff[1],
      evidence: Object.assign({ legalCertainty: false }, evidence), legalCertainty: false,
      reviewRequired: true, absenceConfirmed: false, diffDetailOmitted: !!diff.detailOmitted,
      diffNote: diff.note || null }, extra);
  }
  function rowMetadata(rows, A, B, mode, warnings) {
    rows.mode = mode; rows.warn = [...new Set([...warningList(A), ...warningList(B), ...(warnings || [])])];
    rows.sources = [A.source, B.source].filter(Boolean); rows.reviewRequired = rows.warn.length > 0 || rows.some(r => r.reviewRequired);
    return rows;
  }
  // 첫 조 앞의 글(표제·당사자·계약금액·기간·제1장 제목)은 조문이 아니지만 비교에서 빠지면 안 된다. 가상의 조문 한 건으로 다룬다.
  function preambleOf(arts) {
    const text = str(arts && arts.source && arts.source.preamble);
    return text.trim() ? { label: '서문·표지', title: '', text } : null;
  }
  function preambleRow(A, B) {
    const L = preambleOf(A), R = preambleOf(B); if (!L && !R) return [];
    const exact = !!L && !!R && L.text === R.text, score = exact ? 1 : cos(ngrams(L && L.text), ngrams(R && R.text));
    return [decorate(L, R, score, { type: exact ? 'exact-text' : 'preamble-text',
      note: exact ? '문자열 일치이며 법적 동일성 판정이 아닙니다.' : '첫 조 앞의 글이 다릅니다. 당사자·금액·기간을 검토하세요.' }, { part: 'preamble', reviewRequired: !exact })];
  }
  function align(A, B) {
    const n = A.length, m = B.length, preamble = preambleRow(A, B);
    if ((n + 1) * (m + 1) > MAX_ALIGN_CELLS) {
      const evidence = { type: 'unresolved', reason: 'alignment-resource-limit', note: '정렬 상세 생략. 미매칭은 부재의 증거가 아닙니다.' };
      return rowMetadata([...preamble, ...A.map(a => decorate(a, null, 0, evidence)), ...B.map(b => decorate(null, b, 0, evidence))], A, B, 'version', ['조문 수가 많아 자동 정렬을 생략했습니다. 모든 조문은 보존됩니다.']);
    }
    const P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
    const SIM = Array.from({ length: n }, () => new Float64Array(m));
    let previous = new Float64Array(m + 1);
    for (let j = 1; j <= m; j++) { previous[j] = -j * GAP; P[0][j] = 3; }
    for (let i = 1; i <= n; i++) {
      const current = new Float64Array(m + 1); current[0] = -i * GAP; P[i][0] = 2;
      for (let j = 1; j <= m; j++) {
        const s = SIM[i - 1][j - 1] = sim(A[i - 1], B[j - 1]);
        // Ineligible pairs must NEVER improve the global objective.
        const dg = s >= FLOOR ? previous[j - 1] + s : -Infinity;
        const up = previous[j] - GAP, left = current[j - 1] - GAP;
        if (dg >= up && dg >= left) { current[j] = dg; P[i][j] = 1; }
        else if (up >= left) { current[j] = up; P[i][j] = 2; }
        else { current[j] = left; P[i][j] = 3; }
      }
      previous = current;
    }
    const out = []; let i = n, j = m;
    while (i || j) {
      const p = i && j ? P[i][j] : i ? 2 : 3;
      if (p === 1) {
        const a = A[--i], b = B[--j], exact = a.title === b.title && a.text === b.text;
        out.push(decorate(a, b, SIM[i][j], { type: exact ? 'exact-text' : 'similarity-candidate',
          note: exact ? '문자열 일치이며 법적 동일성 판정이 아닙니다.' : '유사도 기반 후보. 대응관계와 법적 효과를 검토하세요.' },
        { reviewRequired: !exact || a.label !== b.label || !!a.reviewRequired || !!b.reviewRequired }));
      } else if (p === 2) out.push(decorate(A[--i], null, 0, { type: 'unresolved', note: '대응 후보 미확인. 삭제 또는 부재를 확정하지 않습니다.' }));
      else out.push(decorate(null, B[--j], 0, { type: 'unresolved', note: '대응 후보 미확인. 신규 조문임을 확정하지 않습니다.' }));
    }
    return rowMetadata([...preamble, ...out.reverse()], A, B, 'version');
  }
  const RE_DELEG = /(?:신탁\s*특약|특약(?:사항)?)[^.。]{0,60}?정(?:하|한|해|할)/;
  const delegated = a => !!a && RE_DELEG.test(str(a.text));
  function alignOverride(A, B, manualLinks = {}) {
    const manual = new Map(), warnings = [], used = new Set(), out = [];
    const entries = manualLinks instanceof Map ? manualLinks.entries() : Object.entries(manualLinks);
    for (const [key, values] of entries) manual.set(labelOf(key), values);
    const bodyLabels = new Set(A.map(a => labelOf(a.label)));
    for (const key of manual.keys()) if (!bodyLabels.has(key)) warnings.push(`수동 연결의 본문 조문을 찾지 못했습니다: ${key}`);
    const referenceIndex = B.map(b => refs(b));
    for (let i = 0; i < B.length; i++) for (const lab of referenceIndex[i].labels)
      if (!bodyLabels.has(lab)) warnings.push(`${B[i].label}의 원계약 참조 ${lab}를 본문에서 찾지 못했습니다.`);
    const duplicateBody = duplicates(A), duplicateSpecial = duplicates(B);
    for (const d of [...duplicateBody, ...duplicateSpecial]) warnings.push(`중복 조 번호: ${d.label}. 연결 대상을 검토하세요.`);
    const preambleA = preambleOf(A), preambleB = preambleOf(B);
    if (preambleA || preambleB) out.push(decorate(preambleA, preambleB, 0, { type: 'not-compared',
      note: '본문과 특약의 서문·표지는 서로 대응하는 글이 아니어서 대조하지 않았습니다. 양쪽 원문을 직접 확인하세요.' }, { part: 'preamble', status: 'review', matchState: 'not-compared' }));
    for (const a of A) {
      const key = labelOf(a.label), isManual = manual.has(key); let links = [];
      if (isManual) {
        const values = manual.get(key);
        if (!Array.isArray(values)) warnings.push(`${a.label}: 수동 연결은 특약 번호의 배열이어야 합니다.`);
        else if (!values.length) {
          out.push(decorate(a, null, 0, { type: 'manual-none', note: '사용자가 대응 특약 없음을 확인했습니다. 법적 효과는 별도 검토 대상입니다.' },
            { status: delegated(a) ? 'unmet' : 'deleted', matchState: 'confirmed-none', absenceConfirmed: true, reviewRequired: delegated(a) || !!a.reviewRequired }));
          continue;
        } else for (const label of new Set(values.map(labelOf))) {
          const found = B.map((b, j) => ({ b, j })).filter(x => labelOf(x.b.label) === label);
          if (!found.length) warnings.push(`${a.label}: 지정한 특약 ${label}를 찾지 못했습니다.`);
          links.push(...found.map(x => ({ ...x, type: 'manual-link' })));
        }
      } else {
        links = B.map((b, j) => ({ b, j, type: 'explicit-reference' })).filter(x => referenceIndex[x.j].labels.has(key));
        if (!links.length) {
          // Suggestions only; no candidate at all below FLOOR. No forced low-score match.
          let best = FLOOR, candidates = [];
          for (let j = 0; j < B.length; j++) {
            if (referenceIndex[j].labels.size) continue; // explicit targets take precedence
            const score = sim(a, B[j]);
            if (score > best + 1e-9) { best = score; candidates = [{ b: B[j], j, type: 'similarity-candidate' }]; }
            else if (score >= FLOOR && Math.abs(score - best) < 1e-9) candidates.push({ b: B[j], j, type: 'similarity-candidate' });
          }
          links = candidates;
        }
      }
      if (!links.length) out.push(decorate(a, null, 0, { type: 'unresolved',
        note: '대응 특약을 확인하지 못했습니다. 유사도 실패만으로 특약 부재나 위임 미이행을 확정할 수 없습니다.' },
      { status: delegated(a) ? 'unmet' : 'deleted', matchState: 'unresolved', delegated: delegated(a) }));
      for (const x of links) {
        used.add(x.j); const semantic = x.type === 'similarity-candidate';
        out.push(decorate(a, x.b, sim(a, x.b), { type: x.type,
          references: x.type === 'explicit-reference' ? referenceIndex[x.j].details.filter(d => d.label === key) : [],
          note: semantic ? '유사도 후보이며 오매칭 가능성이 있습니다. 특약의 대체·면책 효과를 확정하지 않습니다.' : '연결 근거이며 대체·변경의 법적 효과를 확정하지 않습니다.' },
        { matchState: semantic ? 'candidate' : 'linked', relation: semantic ? 'candidate' : 'reference', reviewRequired: true, delegated: delegated(a) }));
      }
    }
    B.forEach((b, j) => { if (!used.has(j)) out.push(decorate(null, b, 0, { type: 'unresolved', note: '본문 대응 미확인. 신규 특약 또는 본문 부재를 확정하지 않습니다.' }, { matchState: 'unresolved' })); });
    return rowMetadata(out, A, B, 'override', warnings);
  }
  function quoteRanges(text) {
    const pairs = { '「': '」', '『': '』', '“': '”', '‘': '’', '«': '»', '《': '》', '"': '"' };
    const ranges = []; let stack = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (stack.length && c === stack[stack.length - 1].close) {
        const q = stack.pop(); ranges.push([q.start, i + 1]);
      } else if (pairs[c]) stack.push({ start: i, close: pairs[c] });
    }
    // Unclosed quotation marks do not swallow the rest of the document silently.
    return { ranges: ranges.sort((a, b) => a[0] - b[0]), unclosed: stack.length > 0 };
  }
  function balancedHeading(text, start) {
    let open = start;
    while (text[open] === ' ' || text[open] === '\t') open++;
    if (text[open] !== '(' && text[open] !== '（') return null;
    const stack = [];
    for (let i = open; i < text.length && i - open < 4096; i++) {
      const c = text[i];
      if (c === '\n' || c === '\r') return null;
      if (c === '(' || c === '（') stack.push(c === '(' ? ')' : '）');
      else if (c === ')' || c === '）') {
        if (stack.pop() !== c) return null;
        if (!stack.length) return [text.slice(start, i + 1), text.slice(open + 1, i)];
      }
    }
    return null;
  }
  const CITATION_SUFFIX = /^(?:에(?:도|서|\s*따|\s*의|\s*정|\s*규)|의(?!\s*\d)|을|를|과|와|부터|까지|내지|및|제\s*\d+\s*[항호])/;
  // 아래 넷은 윗줄이 외부 문서 이름으로 끝났을 때만 쓴다.
  // 조 제목 바로 뒤에는 올 수 없는 꼬리. '이'는 '제1조(목적)이 계약은…'일 수 있어 뒷말까지 본다.
  const WRAPPED_CITATION = /^(?:[ \t]*(?:[,·ㆍ]|(?:의\s*)?규정(?:에|을)|제\s*\d+\s*[항호]|[(（]\s*이하)|\s*(?:(?:및|또는|내지)\s|등(?:에|의|을|은|이|\s*관))|에(?:\s|는|의)|[은는가]\s|으?로(?:\s|서|써)|상의\s|이\s*(?:정[하한해]|적용|준용|규정[하한된되])|\s*[\r\n]\s*(?:에(?:\s|서|는|의|따)|[는를]\s))/;
  // 본문의 첫말일 수도 있는 꼬리.
  const MAYBE_CITATION = /^(?:만\s|\s*(?:위반|위배|각\s*호|단서|전단(?!지)|후단|본문[에의]|소정의|관련(?!\s*법)))/;
  // 계약서의 표제는 법령 이름이나 '이 계약'으로 끝나지 않는다. '산정방법', '시공공법'은 법령이 아니다.
  const NOT_A_TITLE = /(?:(?:^|[^방공기])법|법률|시행령|시행규칙|조례|[본이]\s*계약서?)[」』”"’'》>\s]*$/;
  const WRAPPED_TITLE = /^[ \t]*(?:[(（](?:[^()（）]|[(（][^()（）]*[)）]){0,120}[)）]|[【〔［\[<〈][^】〕］\]>〉]{0,120}[】〕］\]>〉])/;
  // 표제·장 제목처럼 홀로 선 줄 바로 아래인지 본다. 줄바꿈된 문장이면 윗줄 어딘가에 쉼표나 조사가 남는다.
  function belowStandaloneLine(above) {
    const lines = above.split(/\r\n|\r|\n/); lines.pop();
    let line = lines.pop();
    if (!line.trim() || /^\s*제\s*\d+\s*[편장절관]/.test(line)) return true;
    for (; line !== undefined && line.trim() && !/[.。]\s*$/.test(line); line = lines.pop())
      if (line.length > 60 || /[,;，；]|(?:[은는을를]|하여|따라)(?:\s|$)/.test(line)) return false;
    return true;
  }
  // 앞서 읽은 조에 이어지는 번호인지 본다. 문장 속에 인용한 법조문 번호는 대개 이 순서에 맞지 않는다.
  function inOrder(number, hits, standalone) {
    const [no, sub] = number, before = h => sub ? h.number[0] === no && h.number[1] === (sub > 2 ? sub - 1 : 0) : h.number[0] === no - 1;
    if (no === 1 && !sub) return true;
    if (!hits.length) return standalone;
    return before(hits[hits.length - 1]) || hits.some(before) && !hits.some(h => h.number[0] === no && h.number[1] === sub);
  }
  function parseArticles(raw) {
    const text = str(raw), warn = [], hits = [], quoted = quoteRanges(text); let quoteAt = 0;
    if (quoted.unclosed) warn.push('닫히지 않은 인용부호가 있습니다. 조문 경계를 확인하세요.');
    if (/<\/?[a-z][^>]*>/i.test(text)) warn.push('마크업을 원문 그대로 보존했습니다. 텍스트 추출 및 조문 경계를 확인하세요.');
    const re = new RegExp(LABEL.source, 'g'); let m;
    while ((m = re.exec(text))) {
      const start = m.index, labelEnd = re.lastIndex;
      const titleMatch = balancedHeading(text, labelEnd);
      const headingEnd = labelEnd + (titleMatch ? titleMatch[0].length : 0);
      const lineStart = Math.max(text.lastIndexOf('\n', start - 1), text.lastIndexOf('\r', start - 1)) + 1;
      const atLineStart = /^\s*$/.test(text.slice(lineStart, start));
      if (!titleMatch && !atLineStart) continue;
      while (quoteAt < quoted.ranges.length && quoted.ranges[quoteAt][1] <= start) quoteAt++;
      const inQuote = quoteAt < quoted.ranges.length && quoted.ranges[quoteAt][0] <= start && quoted.ranges[quoteAt][1] > start;
      let kind = contextKind(text.slice(Math.max(0, start - 160), start));
      const after = text.slice(headingEnd), number = [+m[1], +(m[2] || 0)];
      // 윗줄이 '계약서·약관·기준'으로 끝나도 줄 처음의 조 제목은 인용이 아니다. 문장이 줄바꿈된 흔적이 있을 때만 인용으로 남긴다.
      if (kind && atLineStart) {
        const above = text.slice(Math.max(0, lineStart - 400), lineStart), below = text.slice(labelEnd, labelEnd + 200);
        const titled = /^[ \t]*[(（【〔［\[<〈]/.test(below), tail = titled ? below.replace(WRAPPED_TITLE, '') : below;
        const standalone = belowStandaloneLine(above);
        // 흔적이 하나뿐이면 조문, 둘 이상이면 줄바꿈된 인용으로 본다.
        const signs = [!standalone || NOT_A_TITLE.test(above), !inOrder(number, hits, standalone), MAYBE_CITATION.test(tail)];
        if ((titled || standalone) && !CITATION_SUFFIX.test(tail) && !WRAPPED_CITATION.test(tail) && signs.filter(Boolean).length < 2) kind = null;
      }
      if (inQuote || kind || CITATION_SUFFIX.test(after)) {
        if (titleMatch || atLineStart) warn.push(`인용 조문 후보를 경계에서 제외하고 원문에 보존했습니다: ${labelOf(m[0])} (위치 ${start})`);
        continue;
      }
      const parserWarnings = [];
      if (!atLineStart) parserWarnings.push(`줄 중간의 조 제목입니다. 경계를 확인하세요: ${labelOf(m[0])}`);
      if (!titleMatch) parserWarnings.push(`괄호 제목 없는 조문 후보입니다. 경계를 확인하세요: ${labelOf(m[0])}`);
      const prior = hits[hits.length - 1];
      if (prior && (number[0] < prior.number[0] || number[0] === prior.number[0] && number[1] <= prior.number[1]))
        parserWarnings.push(`중복 또는 역행 조 번호를 삭제하지 않고 보존했습니다: ${labelOf(m[0])}`);
      warn.push(...parserWarnings);
      hits.push({ start, headingEnd, label: m[0], title: titleMatch ? titleMatch[1] : '', number, parserWarnings });
      re.lastIndex = headingEnd;
    }
    if (!hits.length) warn.push('조문 경계를 인식하지 못했습니다. 원문 전체를 source.preamble에 보존했습니다.');
    const arts = hits.map((h, i) => {
      const end = i + 1 < hits.length ? hits[i + 1].start : text.length;
      const source = { start: h.start, end, headingStart: h.start, headingEnd: h.headingEnd,
        bodyStart: h.headingEnd, textStart: h.headingEnd, textEnd: end,
        heading: text.slice(h.start, h.headingEnd), raw: text.slice(h.start, end), offsetUnit: 'utf-16' };
      return { label: h.label, title: h.title, text: text.slice(h.headingEnd, end),
        start: h.start, end, textStart: h.headingEnd, textEnd: end, source,
        parserWarnings: h.parserWarnings, reviewRequired: h.parserWarnings.length > 0 };
    });
    for (const d of duplicates(arts)) warn.push(`중복 조 번호: ${d.label} (${d.count}건). 모두 보존했습니다.`);
    for (let i = 1; i < hits.length; i++) if (hits[i].number[0] > hits[i - 1].number[0] + 1)
      warn.push(`조 번호 간격이 있습니다: ${hits[i - 1].label} → ${hits[i].label}. 원문 또는 부분 발췌 여부를 확인하세요.`);
    const preambleEnd = hits.length ? hits[0].start : text.length;
    if (text.slice(0, preambleEnd).trim()) warn.push("첫 조 앞의 글은 '서문·표지' 한 건으로 비교합니다. 그 안에 조문이 섞여 있지 않은지 확인하세요.");
    const source = { raw: text, preamble: text.slice(0, preambleEnd), preambleStart: 0, preambleEnd,
      offsetUnit: 'utf-16', format: 'text', lossless: true, complete: hits.length > 0 && warn.length === 0, warnings: warn };
    // complete means no parser warnings, never a finding of legal completeness.
    return Object.assign(arts, { warn, source, reviewRequired: warn.length > 0 });
  }
  function duplicates(arts) {
    const seen = new Map();
    arts.forEach((a, i) => { const key = labelOf(a.label); if (!seen.has(key)) seen.set(key, []); seen.get(key).push(i); });
    return [...seen].filter(x => x[1].length > 1).map(([label, indices]) => ({ label, count: indices.length, indices }));
  }
  const BLANKS = [['빈칸 [ ]', /\[\s*\]/g], ['밑줄 공란', /_{3,}/g], ['빈 괄호', /\(\s{2,}\)/g],
    ['날짜 미기재', /년\s+월\s+일/g], ['○○ 표기', /[○◯]{2,}/g], ['미정 표기', /(?:\bTBD\b|미정|추후\s*협의)/g]];
  function scanBlanks(arts) {
    const out = [];
    for (const a of arts) for (const [kind, re] of BLANKS) {
      re.lastIndex = 0; let m; const t = str(a.text);
      while ((m = re.exec(t))) out.push({ label: a.label, kind, ctx: t.slice(Math.max(0, m.index - 22), m.index + m[0].length + 12), offset: m.index });
    }
    return Object.assign(out, { warn: warningList(arts), reviewRequired: out.length > 0 || warningList(arts).length > 0 });
  }
  function scanRefs(arts, options = {}) {
    const have = new Set(arts.map(a => labelOf(a.label))), broken = [], excluded = [], references = []; let total = 0;
    for (const a of arts) for (const r of referenceDetails(a)) {
      if (r.kind === 'law' || r.kind === 'external-contract' || options.externalContractRefs === true && r.kind === 'self-contract') {
        excluded.push({ ...r, from: a.label }); continue;
      }
      total++; const item = { label: a.label, to: r.label, offset: r.start }; references.push(item);
      if (!have.has(r.label)) broken.push(item);
    }
    const dups = duplicates(arts), warnings = warningList(arts);
    return { total, broken, duplicates: dups, references, excluded, warnings, warn: warnings,
      reviewRequired: !!(broken.length || dups.length || warnings.length), complete: warnings.length === 0 && arts.length > 0 };
  }
  const RE_SCOPE = /(?:[^\s(（]{2,12})\s*[(（][^)）]{0,80}?(?:포함한다|포함하지\s*아니한다|포함되지\s*아니하며|포함되지\s*않으며|제외한다)/g;
  function scanScope(arts) {
    const out = [];
    for (const a of arts) { RE_SCOPE.lastIndex = 0; let m;
      while ((m = RE_SCOPE.exec(str(a.text)))) out.push({ label: a.label, ctx: m[0], offset: m.index });
    }
    return Object.assign(out, { warn: warningList(arts), reviewRequired: out.length > 0 || warningList(arts).length > 0 });
  }
  function buildReview(rows, choices = {}) {
    const articles = [], issues = []; let preamble = '';
    rows.forEach((r, i) => {
      const choice = choices instanceof Map ? choices.get(i) : choices[i];
      const side = choice == null ? (r.R ? 'R' : 'L') : choice;
      if (side === 'X') return;
      if (side !== 'L' && side !== 'R') { issues.push({ code: 'invalid-choice', row: i, choice: side }); return; }
      const picked = r[side];
      if (!picked) { issues.push({ code: 'missing-choice', row: i, side }); return; }
      if (r.part === 'preamble') preamble = picked.text;
      else articles.push({ ...picked }); // NEVER renumber or rewrite self references.
      if (r.reviewRequired) issues.push({ code: 'alignment-review-required', row: i, label: picked.label, evidence: r.evidence });
    });
    const warnings = [...new Set([...(rows.warn || []), ...warningList(articles)])];
    articles.warn = warnings;
    articles.source = { derived: true, preamble, sources: rows.sources || [], warnings, lossless: false };
    for (const warning of warnings) issues.push({ code: 'source-warning', message: warning });
    const scan = scanRefs(articles);
    for (const d of scan.duplicates) issues.push({ code: 'duplicate-label', ...d });
    for (const r of scan.broken) issues.push({ code: 'dangling-reference', ...r });
    if (rows.mode === 'override') issues.push({ code: 'override-not-consolidated', message: '본문과 특약의 연결은 통합 계약서가 아닙니다. 채택 범위와 중복을 검토하세요.' });
    return { articles, issues };
  }
  return { ngrams, cos, contain, refs, artNo, sim, preambleOf, align, alignOverride, esc, wdiff, parseArticles,
    scanBlanks, scanRefs, scanScope, buildReview, RE_DELEG, delegated,
    limits: Object.freeze({ MAX_DIFF_CELLS, MAX_DIFF_TOKENS, MAX_ALIGN_CELLS }), GAP, FLOOR };
});

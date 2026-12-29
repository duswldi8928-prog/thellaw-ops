/* THE L 사건초안 생성기 v3 — 무료·로컬 스캔본 OCR (Tesseract.js 한국어)
 * · 문서 이미지는 이 브라우저 메모리 안에서만 처리 → 외부 전송 0건 · 비용 0원
 * · OCR 때만 vendor/tesseract/ 의 엔진·한국어 데이터(약 7MB)를 같은 사이트에서 lazy load
 * · 글자 PDF(v2) 결과와 섞지 않고, OCR 결과는 모두 ocr:true 배지로 따로 표시
 */
(function (root) {
  'use strict';
  var T = root.THEL = root.THEL || {};

  var VENDOR = 'vendor/tesseract/';
  var OCR_TARGET_WIDTH = 1650;   // 쪽 가로 목표 픽셀 (A4 595pt → 약 200dpi)
  var OCR_MAX_PAGES_PER_DOC = 10;
  var OCR_MAX_PAGES_TOTAL = 60;

  var CAT_ORDER = ['debt', 'creditor', 'income', 'insurance', 'property', 'health', 'account', 'pension', 'family', 'statement', 'application', 'other'];

  /* ═════════════════ 텍스트 정리 유틸 ═════════════════ */
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  /* OCR은 한글 글자 사이에 공백을 흔히 넣는다("원 금 잔 액") → 한글-한글 공백만 붙인다 */
  function despaceLine(line) {
    var s = String(line == null ? '' : line).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < 4; i++) {
      var n = s.replace(/([가-힣])\s+([가-힣])/g, '$1$2');
      if (n === s) break;
      s = n;
    }
    s = s.replace(/(\d)\s*,\s*(?=\d)/g, '$1,');
    return s;
  }
  function normalizeOcrText(text) {
    return String(text || '').replace(/\r/g, '')
      .split('\n').map(despaceLine).filter(function (l) { return l.length > 0; })
      .join('\n');
  }

  var AMT_RX = /\d{1,3}(?:,\s*\d{2,4})+|\d{5,}/g;
  function amountsIn(line) {
    var out = [], m;
    AMT_RX.lastIndex = 0;
    while ((m = AMT_RX.exec(line))) {
      var start = m.index, end = m.index + m[0].length;
      var before = start > 0 ? line.charAt(start - 1) : '';
      var after = end < line.length ? line.charAt(end) : '';
      if (/[\d.,\-\/:]/.test(before) || /[\d.,\-\/:]/.test(after)) continue;
      var v = parseInt(m[0].replace(/[^\d]/g, ''), 10) || 0;
      if (v < 1000) continue;
      var tail = line.slice(end, end + 4).replace(/\s+/g, '');
      if (/^%/.test(tail)) continue;
      out.push({ v: v, raw: m[0] });
    }
    return out;
  }

  /* a + b ≈ c (OCR 숫자 한 자리 오인식은 허용하되 합계는 a+b 로 계산) */
  function isSum(a, b, c) {
    if (!(a >= 50000) || !(c >= 50000)) return false;
    if (a > 3000000000 || c > 3000000000) return false;
    if (b < 0 || b > a) return false;
    var tol = Math.max(2, Math.round(0.0002 * (a + b)));
    return Math.abs((a + b) - c) <= tol;
  }

  var COMPANY_CORE = '저축은행|은행|카드|캐피탈|조합|농협|수협|신협|새마을금고|손해보험|생명보험|화재|해상|보험|생명|대부|리드코프|페이|뱅크|증권|자산운용|상호저축';
  var COMPANY_RX = new RegExp('(?:[A-Za-z0-9]+\\s*)?(?:(?:주식회사|\\(\\s*주\\s*\\)|㈜)\\s*)?[가-힣]{0,8}?(?:' + COMPANY_CORE + ')(?:\\s*\\(\\s*주\\s*\\)|\\s*주식회사)?', 'g');
  var ISSUER_RX = /(은행연합회|금융감독원|신용정보원|금융결제원|대법원|법원행정처|서민금융진흥원|신용보증재단|신용보증기금|기술보증기금)/;
  var GENERIC_NAME_RX = /^(신용|체크|직불|선불)?카드(대금)?$|^(은행|저축은행|캐피탈|조합|보험|생명보험|손해보험|증권|뱅크|페이)$/;

  function cleanCompany(raw) {
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^\d{1,3}\s+(?=[가-힣A-Za-z])/, '');   // OCR이 앞에 붙인 숫자 잡음("6 신한카드" 등) 제거
    s = s.replace(/\(\s*주\s*\)/g, '(주)');
    s = s.replace(/\s*\(\s*/g, '(').replace(/\s*\)\s*/g, ')');
    if (/^주식회사\S/.test(s)) s = '주식회사 ' + s.slice(4);
    else if (/\S주식회사$/.test(s)) s = s.slice(0, -4).trim() + ' 주식회사';
    return s.replace(/\s+/g, ' ').trim();
  }

  function extractCompanies(line) {
    var out = [], m;
    COMPANY_RX.lastIndex = 0;
    while ((m = COMPANY_RX.exec(line))) {
      var raw = m[0];
      var nm = cleanCompany(raw);
      if (!nm) continue;
      if (ISSUER_RX.test(nm)) continue;
      if (GENERIC_NAME_RX.test(nm.replace(/\s+/g, ''))) continue;
      out.push({ name: nm, index: m.index, end: m.index + raw.length, raw: raw });
    }
    return out;
  }

  var CAUSE_LIST = ['자동차담보대출', '자동차담보', '신용카드대금', '카드대금', '마이너스대출', '사업자금대출', '보험계약대출', '학자금대출', '햇살론', '일반대출', '신용대출', '담보대출'];
  var COMPANY_FAMILIES = ['저축은행', '캐피탈', '카드', '은행', '보험', '조합', '농협', '수협', '신협', '새마을금고', '대부', '페이', '증권', '뱅크'];
  function companyFamily(name) {
    var n = String(name || '');
    for (var i = 0; i < COMPANY_FAMILIES.length; i++) if (n.indexOf(COMPANY_FAMILIES[i]) >= 0) return COMPANY_FAMILIES[i];
    return n.replace(/\s+/g, '');
  }
  function findCause(text) {
    for (var i = 0; i < CAUSE_LIST.length; i++) if (String(text).indexOf(CAUSE_LIST[i]) >= 0) return CAUSE_LIST[i];
    return '';
  }

  function findOcrBasisDate(flat) {
    var m = flat.match(/기\s*준\s*일\s*자?\s*[:：]?\s*(\d{4})\s*\D{0,4}\s*(\d{1,2})\s*\D{0,4}\s*(\d{1,2})/);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    m = flat.match(/(\d{4})\s*년\s*(\d{1,2})\s*\S{0,2}\s*(\d{1,2})\s*\S?\s*현재/);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    return '';
  }

  /* 스캔 부채증명서 한 묶음(여러 쪽일 수 있음)에서 채권자 후보 행 뽑기 */
  function pickGroupName(text) {
    var lm = text.match(/채\s*권\s*자\s*명\s*[:：]?\s*([^\n]{2,60})/);
    if (lm) {
      var val = lm[1].replace(/\s+/g, ' ').trim();
      val = val.replace(/^[:：]\s*/, '').replace(/^주\s*[:：]\s*/, '').replace(/\(?\s*(서명|날인|또는).*$/, '').trim();
      if (val) {
        var cs = extractCompanies(val);
        if (cs.length) return cs[0].name;
        if (val.replace(/[^\w가-힣]/g, '').length >= 2) return cleanCompany(val);
      }
    }
    var mentions = [];
    text.split('\n').forEach(function (line) {
      extractCompanies(line).forEach(function (c) {
        var lc = line.replace(/\s+/g, '').replace(/[.,:;()\[\]]/g, '');
        var mc = c.raw.replace(/\s+/g, '').replace(/[.,:;()\[\]]/g, '');
        mentions.push({ name: c.name, whole: lc === mc });
      });
    });
    if (!mentions.length) return '';
    function pickMost(list) {
      if (!list.length) return '';
      var cnt = {}, first = list[0].name;
      list.forEach(function (m) { cnt[m.name] = (cnt[m.name] || 0) + 1; });
      var best = first, bc = 0;
      Object.keys(cnt).forEach(function (k) { if (cnt[k] > bc) { bc = cnt[k]; best = k; } });
      return best;
    }
    // 1순위: 한 줄 전체가 회사명 + 법인격 표기(주식회사·(주)) → 2순위: 한 줄 전체가 회사명 → 3순위: 아무 언급
    var wholeFormal = mentions.filter(function (m) { return m.whole && /(주식회사|\(주\))/.test(m.name); });
    if (wholeFormal.length) return pickMost(wholeFormal);
    var whole = mentions.filter(function (m) { return m.whole; });
    if (whole.length) return pickMost(whole);
    var cnt = {}, firstM = '';
    mentions.forEach(function (m) { cnt[m.name] = (cnt[m.name] || 0) + 1; if (!firstM) firstM = m.name; });
    var best2 = firstM, bc2 = 0;
    Object.keys(cnt).forEach(function (k) { if (cnt[k] > bc2) { bc2 = cnt[k]; best2 = k; } });
    return best2;
  }

  function parseDebtGroup(group) {
    var text = group.text;                       // 쪽별 정규화 텍스트(PSM3+PSM11) joined '\n'
    var lines = text.split('\n');
    var flat = lines.join(' ');
    var groupName = pickGroupName(text);
    var basisDate = findOcrBasisDate(flat);
    var secHit = /설정\s*내역|설정\s*금액|근저당|저당권|별제권|질권/.test(flat);
    var sm = flat.match(/설정\s*금\s*액\s*[:：]?\s*([\d,]{4,})/);
    var secAmt = sm ? parseInt(sm[1].replace(/[^\d]/g, ''), 10) : 0;
    var groupCause = findCause(flat);
    var rows = [];

    function addRow(name, p, i, extra) {
      if (!(p >= 50000) || p > 3000000000) return;
      i = Math.max(0, i || 0);
      if (i > p) return;
      for (var k = 0; k < rows.length; k++) if (rows[k].principal === p && rows[k].interest === i) return;
      // 여러 행의 원금·이자 합계(표의 '합계' 줄)는 채권자 행이 아니다
      if (rows.length >= 1) {
        var sp = 0, si2 = 0;
        rows.forEach(function (r) { sp += r.principal; si2 += r.interest; });
        if (p === sp && i === si2) return;
      }
      rows.push(Object.assign({ name: name || groupName || '채권자(확인 필요)', principal: p, interest: i }, extra || {}));
    }

    // A) 한 줄 안에 원금·이자·합계가 함께 있는 표 행 (PSM 6 등)
    lines.forEach(function (line) {
      if (/^(합계|총계|소계)/.test(line)) return;
      var ams = amountsIn(line);
      if (ams.length < 2) return;
      var pick = null;
      for (var i = 0; i + 2 < ams.length; i++) {
        if (isSum(ams[i].v, ams[i + 1].v, ams[i + 2].v)) { pick = { p: ams[i].v, i: ams[i + 1].v }; break; }
      }
      if (!pick && ams.length === 2 && ams[0].v >= 50000 && ams[0].v === ams[1].v) pick = { p: ams[0].v, i: 0 };
      if (!pick) return;
      var company = extractCompanies(line)[0];
      addRow(company ? company.name : '', pick.p, pick.i, { causeLine: findCause(line), fromLine: true });
    });

    // B) 라벨형 — 원금잔액 · 이자 · 채무총액
    var lp = flat.match(/원\s*금\s*잔\s*액\s*[:：]?\s*([\d,]{4,})/);
    var principalLabel = lp ? parseInt(lp[1].replace(/[^\d]/g, ''), 10) : 0;
    var interestLabel = null;
    var irx = /(연체이자|지연이자|이자율|미수이자|이자)\s*[:：]?\s*([\d,]{3,})/g, im;
    while ((im = irx.exec(flat))) {
      if (/^(연체이자|지연이자|이자율)$/.test(im[1])) continue;
      interestLabel = parseInt(im[2].replace(/[^\d]/g, ''), 10) || 0;
      break;
    }
    var tm = flat.match(/(?:채무\s*[총종]\s*액|원리금)\s*[:：]?\s*([\d,]{4,})/);
    var totalLabel = tm ? parseInt(tm[1].replace(/[^\d]/g, ''), 10) : 0;
    if (principalLabel >= 50000) {
      if (interestLabel != null) addRow(groupName, principalLabel, interestLabel, { fromLabel: true });
      else if (totalLabel > principalLabel) {
        var diff = totalLabel - principalLabel;
        if (diff <= Math.max(2000, principalLabel * 0.6)) addRow(groupName, principalLabel, diff, { fromLabel: true });
      }
    }

    // C) 금액 흐름 — 1차: a + b ≈ c (원금·이자·합계)
    var stream = [], streamLines = [];
    lines.forEach(function (line) {
      if (/^(합계|총계|소계)/.test(line)) return;
      if (/(고객|발급|보증)\s*번호|주민\s*등록/.test(line)) return;
      amountsIn(line).forEach(function (a) {
        if (a.v > 3000000000) return;
        stream.push(a.v); streamLines.push(line);
      });
    });
    var usedInTriple = {};
    for (var si = 0; si + 2 < stream.length; si++) {
      var a = stream[si], b = stream[si + 1], c = stream[si + 2];
      if (isSum(a, b, c)) {
        addRow(groupName, a, b, { fromStream: true });
        usedInTriple[si] = usedInTriple[si + 1] = usedInTriple[si + 2] = 1;
        si += 2;
      }
    }
    // C-2) 이자 0 인 행: 같은 금액 두 번 (a, a) — 이미 다른 행의 원금·이자로 쓰인 금액은 제외
    if (/원금|대출|카드|보증|잔액|미수이자|채권/.test(flat)) {
      var usedVals = {};
      rows.forEach(function (r) { usedVals[r.principal] = 1; usedVals[r.interest] = 1; });
      for (var ei = 0; ei + 1 < stream.length; ei++) {
        if (stream[ei] >= 200000 && stream[ei] === stream[ei + 1] && !usedVals[stream[ei]] && !(usedInTriple[ei] && usedInTriple[ei + 1])) {
          addRow(groupName, stream[ei], 0, { fromStream: true });
          usedVals[stream[ei]] = 1;
          ei += 1;
        }
      }
    }

    // 비고 · 출처 정리 (OCR 값임을 반드시 표시)
    var pageLabel = group.pageNos.length > 1 ? ('p.' + group.pageNos[0] + '~' + group.pageNos[group.pageNos.length - 1]) : ('p.' + group.pageNos[0]);
    rows.forEach(function (r) {
      var note = 'OCR 인식값 — 원본 눈으로 확인 (0↔8, 1↔7 주의)';
      if (secHit) note += ' · 설정내역 있음(담보) — 별제권부 여부·금액 직접 확인' + (secAmt ? ' (설정금액 ' + T.fmt(secAmt) + '원)' : '');
      r.note = note;
      r.basisDate = basisDate;
      r.cause = r.causeLine || groupCause || '대출금(부채증명서)';
      r.pageLabel = pageLabel;
    });
    return rows;
  }

  var DEBT_TITLE_RX = /부채잔액증명서|부채잔액|부채증명서|채무잔액확인서|잔액확인서|매각채권|채무증명서|부채잔액증명/;

  function pageMarker(text) {
    var m = text.match(/\[\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\]/);
    if (m) return { cur: parseInt(m[1], 10), total: parseInt(m[2], 10) };
    m = text.match(/(?:Page|페이지)\s*\[?\s*(\d{1,2})\s*\/\s*(\d{1,2})/i);
    if (m) return { cur: parseInt(m[1], 10), total: parseInt(m[2], 10) };
    m = text.match(/^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/m);
    if (m) return { cur: parseInt(m[1], 10), total: parseInt(m[2], 10) };
    return null;
  }

  /* 쪽들을 부채증명서 묶음 단위로 나눈다 (한 PDF 안에 여러 금융사 증명서가 섞인 경우 대비) */
  function groupPages(pages) {
    var groups = [], cur = null;
    pages.forEach(function (p) {
      var t = p.text || '';
      var compact = t.replace(/\s+/g, '');
      var mk = pageMarker(t);
      var title = DEBT_TITLE_RX.test(compact);
      if (cur && (title || (mk && mk.cur === 1))) { groups.push(cur); cur = null; }
      if (!cur) cur = { pages: [], pageNos: [], text: '' };
      cur.pages.push(t); cur.pageNos.push(p.pageNo);
      if (mk && mk.total > 1 && mk.cur < mk.total) return;      // 다음 쪽으로 이어짐
      groups.push(cur); cur = null;
    });
    if (cur) groups.push(cur);
    groups.forEach(function (g) { g.text = g.pages.join('\n'); });
    return groups;
  }

  /* 스캔 부채증명서(쪽별 OCR 텍스트) → 채권자 후보 행들 + 메모 */
  function parseDebtPages(pages) {
    var groups = groupPages(pages);
    var rows = [], notes = [];
    groups.forEach(function (g) {
      var rs = parseDebtGroup(g);
      rs.forEach(function (r) { rows.push(r); });
      var flat = g.text.split('\n').join(' ');
      if (!rs.length) {
        if (/보\s*증\s*잔\s*액|신용보증재단|서민금융진흥원/.test(flat)) notes.push('보증잔액 확인서 — 보증채무는 별도 채권 행으로 넣지 않았습니다 (원 채권자와 중복 확인)');
        else if (/매각\s*채권/.test(flat)) notes.push('매각채권 부채증명서 — 채권 없음(0건) 또는 표 판독 실패 · 원본 확인');
      }
    });
    return { rows: rows, notes: notes };
  }

  function distinctCompanyFamilies(text) {
    var fams = {};
    String(text || '').split('\n').forEach(function (line) {
      extractCompanies(line).forEach(function (c) { fams[companyFamily(c.name)] = 1; });
    });
    return Object.keys(fams);
  }

  /* ═════════════════ Tesseract.js lazy load ═════════════════ */
  var libPromise = null;
  function loadLib() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = new URL(VENDOR + 'tesseract.min.js', location.href).href;
      s.async = true;
      s.onload = function () { root.Tesseract ? resolve(root.Tesseract) : reject(new Error('OCR 엔진을 불러오지 못했습니다')); };
      s.onerror = function () { libPromise = null; reject(new Error('OCR 엔진 파일을 불러오지 못했습니다 — 네트워크 확인 후 다시 시도해 주세요')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }

  var worker = null;
  var logHook = null;
  function endWorker() {
    var w = worker; worker = null; logHook = null;
    if (w) { try { var p = w.terminate(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
  }
  async function ensureWorker(onLog) {
    if (worker) { logHook = onLog; return worker; }
    if (!root.Worker || !root.WebAssembly) throw new Error('이 브라우저에서는 무료 OCR을 쓸 수 없습니다 (WebAssembly/Worker 미지원)');
    await loadLib();
    logHook = onLog;
    var base = new URL(VENDOR, location.href).href;
    var langDir = new URL(VENDOR + 'lang/', location.href).href;
    worker = await root.Tesseract.createWorker('kor', 1, {
      workerPath: base + 'worker.min.js',
      corePath: base,
      langPath: langDir,
      workerBlobURL: false,
      logger: function (m) { if (logHook) logHook(m); }
    });
    return worker;
  }
  function statusText(status) {
    if (!status) return '';
    if (/loading tesseract core/.test(status)) return '무료 OCR 엔진 불러오는 중…';
    if (/loading language traineddata/.test(status)) return '한국어 인식 데이터 불러오는 중… (약 7MB · 처음 한 번만 같은 사이트에서)';
    if (/initializing/.test(status)) return 'OCR 준비 중…';
    if (/recognizing text/.test(status)) return '글자 읽는 중…';
    return status;
  }

  /* ═════════════════ 실행: 스캔본 PDF → 쪽 렌더 → OCR → 정리 ═════════════════ */
  T.OCR = {
    version: 'v3',
    maxPagesPerDoc: OCR_MAX_PAGES_PER_DOC,
    maxPagesTotal: OCR_MAX_PAGES_TOTAL,

    run: async function (model, opts) {
      opts = opts || {};
      var emit = opts.onProgress || function () {};
      var isCancelled = opts.isCancelled || function () { return false; };
      var t0 = Date.now();

      var scans = (model.scans || []).filter(function (s) { return s && s.pages > 0; });
      var jobs = await T.collectScanJobs(model._ocrInputs || [], scans);
      if (!jobs.length) throw new Error('스캔본 PDF를 다시 찾지 못했습니다 — 서류를 다시 올려 주세요');

      // 중요한 서류(부채증명서 → 채권자목록 → 소득 …)부터
      jobs.sort(function (a, b) {
        var ca = CAT_ORDER.indexOf(a.category), cb = CAT_ORDER.indexOf(b.category);
        return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
      });

      var docs = jobs.map(function (j) {
        return {
          job: j, name: j.name, category: j.category, pages: j.pages,
          readPages: Math.min(j.pages, OCR_MAX_PAGES_PER_DOC),
          pagesRead: 0, texts: [], confs: [], chars: 0, error: '', tablePass: false, notes: []
        };
      });
      // 전체 쪽 예산
      var budget = OCR_MAX_PAGES_TOTAL, totalPages = 0;
      docs.forEach(function (d) {
        if (budget <= 0) { d.readPages = 0; d.notes.push('쪽 수 제한으로 건너뜀'); return; }
        if (d.readPages > budget) { d.readPages = budget; d.notes.push('쪽 수 제한으로 앞 ' + budget + '쪽만 읽음'); }
        budget -= d.readPages; totalPages += d.readPages;
      });
      var totalRead = 0;

      emit({ phase: 'engine', label: '무료 OCR 엔진 준비 중…', sub: '처음 한 번만 같은 사이트에서 한국어 데이터(약 7MB)를 받습니다', pct: 2 });
      try {
        var w = await ensureWorker(function (m) {
          if (isCancelled()) return;
          var st = statusText(m && m.status);
          if (m && /recognizing text/.test(m.status || '')) return; // 쪽 진행률은 아래에서 따로 보냄
          emit({ phase: 'engine', sub: st, pct: 2 });
        });

        for (var di = 0; di < docs.length; di++) {
          var d = docs[di];
          if (!d.readPages) continue;
          if (isCancelled()) { endWorker(); return { cancelled: true }; }
          var bytes = null, pdf = null;
          try {
            bytes = await d.job.getBytes();
            pdf = await root.pdfjsLib.getDocument({ data: bytes.slice(0), isEvalSupported: false, disableFontFace: true }).promise;
            var numRead = Math.min(d.readPages, pdf.numPages);
            for (var pn = 1; pn <= numRead; pn++) {
              if (isCancelled()) { endWorker(); try { pdf.destroy(); } catch (e) {} return { cancelled: true }; }
              var pctNow = Math.round(4 + ((totalRead) / Math.max(1, totalPages)) * 88);
              emit({ phase: 'ocr', label: (totalRead + 1) + '/' + totalPages + '쪽 읽는 중…', sub: d.name + ' · ' + (T.CAT_LABEL[d.category] || d.category), pct: pctNow, page: pn, done: totalRead, total: totalPages });
              var page = await pdf.getPage(pn);
              var vp1 = page.getViewport({ scale: 1 });
              var scale = Math.max(1.5, Math.min(3.0, OCR_TARGET_WIDTH / vp1.width));
              if (vp1.height * scale > 2400) scale = 2400 / vp1.height;
              var vp = page.getViewport({ scale: scale });
              var cv = document.createElement('canvas');
              cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
              var ctx = cv.getContext('2d', { willReadFrequently: true });
              ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
              await page.render({ canvasContext: ctx, viewport: vp }).promise;
              try { page.cleanup(); } catch (e) {}

              await w.setParameters({ tessedit_pageseg_mode: '3' });
              var r3 = await w.recognize(cv);
              if (isCancelled()) { cv.width = 1; cv.height = 1; endWorker(); try { pdf.destroy(); } catch (e) {} return { cancelled: true }; }
              await w.setParameters({ tessedit_pageseg_mode: '11' });
              var r11 = await w.recognize(cv);
              cv.width = 1; cv.height = 1; // 캔버스 메모리 즉시 해제
              if (isCancelled()) { endWorker(); try { pdf.destroy(); } catch (e) {} return { cancelled: true }; }
              var t3 = (r3 && r3.data && r3.data.text) || '';
              var t11 = (r11 && r11.data && r11.data.text) || '';
              d.texts.push(t3 + '\n' + t11);
              d.confs.push((((r3.data.confidence || 0) + (r11.data.confidence || 0)) / 2) || 0);
              d.pagesRead = pn; totalRead++;
            }

            // 부채증명서류인데 1차 결과에서 채권자가 0행이면 표 전용 방식(PSM 6)으로 쪽을 다시 읽는다
            var cat1 = T._internal.classify(d.name, d.texts.join('\n').replace(/\s+/g, '').slice(0, 4000));
            var debtLike = (d.category === 'debt' || d.category === 'creditor' || cat1 === 'debt' || cat1 === 'creditor');
            if (debtLike && numRead > 0) {
              var pg1 = d.texts.map(function (t, k) { return { pageNo: k + 1, text: normalizeOcrText(t) }; });
              var probe = parseDebtPages(pg1);
              var needRescue = !probe.rows.length;
              if (!needRescue && !probe.rows.some(function (r) { return r.fromLine || r.fromLabel; })) {
                // 행이 전부 금액 흐름에서 나왔는데 문서에 다른 회사가 더 보이면 표 모드로 다시 읽는다
                var rowFams = {};
                probe.rows.forEach(function (r) { rowFams[companyFamily(r.name)] = 1; });
                var docFams = distinctCompanyFamilies(pg1.map(function (p) { return p.text; }).join('\n'));
                if (docFams.length > Object.keys(rowFams).length) needRescue = true;
              }
              if (needRescue) {
                d.tablePass = true;
                for (var pn2 = 1; pn2 <= numRead; pn2++) {
                  if (isCancelled()) { endWorker(); try { pdf.destroy(); } catch (e) {} return { cancelled: true }; }
                  emit({ phase: 'ocr2', label: '표 다시 읽는 중… ' + pn2 + '/' + numRead + '쪽', sub: d.name + ' · 2차(표 모드)', pct: Math.round(4 + ((totalRead) / Math.max(1, totalPages)) * 88) });
                  var page2 = await pdf.getPage(pn2);
                  var vp1b = page2.getViewport({ scale: 1 });
                  var sc2 = Math.max(1.5, Math.min(3.0, OCR_TARGET_WIDTH / vp1b.width));
                  if (vp1b.height * sc2 > 2400) sc2 = 2400 / vp1b.height;
                  var vp2 = page2.getViewport({ scale: sc2 });
                  var cv2 = document.createElement('canvas');
                  cv2.width = Math.round(vp2.width); cv2.height = Math.round(vp2.height);
                  var ctx2 = cv2.getContext('2d', { willReadFrequently: true });
                  ctx2.fillStyle = '#fff'; ctx2.fillRect(0, 0, cv2.width, cv2.height);
                  await page2.render({ canvasContext: ctx2, viewport: vp2 }).promise;
                  try { page2.cleanup(); } catch (e) {}
                  await w.setParameters({ tessedit_pageseg_mode: '6' });
                  var r6 = await w.recognize(cv2);
                  cv2.width = 1; cv2.height = 1;
                  if (isCancelled()) { endWorker(); try { pdf.destroy(); } catch (e) {} return { cancelled: true }; }
                  d.texts[pn2 - 1] += '\n' + ((r6 && r6.data && r6.data.text) || '');
                }
              }
            }
          } catch (perr) {
            d.error = (perr && perr.message) || String(perr);
          } finally {
            try { if (pdf) await pdf.destroy(); } catch (e) {}
            bytes = null;
          }
        }
      } catch (err) {
        endWorker();
        throw err;
      }
      endWorker();
      emit({ phase: 'parse', label: 'OCR 글자를 정리하는 중…', sub: '', pct: 95 });

      /* ═══════ 결과 정리 ═══════ */
      var agg = T._internal.createAgg();
      var result = {
        done: true, at: Date.now(), seconds: Math.max(1, Math.round((Date.now() - t0) / 1000)),
        pagesRead: 0, docsRead: 0, confidence: 0,
        creditors: [], incomeCandidates: [], courts: [], docs: [], notes: []
      };
      var confSum = 0, confN = 0;

      docs.forEach(function (doc) {
        var meta = {
          name: doc.name, category: doc.category, pages: doc.pages, pagesRead: doc.pagesRead,
          tablePass: doc.tablePass, confidence: 0, chars: 0, creditors: 0, income: 0,
          notes: doc.notes.slice(), error: doc.error || ''
        };
        if (!doc.pagesRead) { result.docs.push(meta); return; }
        var rawText = doc.texts.join('\n');
        var norm = normalizeOcrText(rawText);
        meta.chars = norm.replace(/\s+/g, '').length;
        if (doc.confs.length) {
          meta.confidence = Math.round(doc.confs.reduce(function (a, b) { return a + b; }, 0) / doc.confs.length);
          confSum += meta.confidence * doc.pagesRead; confN += doc.pagesRead;
        }
        result.pagesRead += doc.pagesRead; result.docsRead++;

        // 1) 일반 판독기(소득·관할법원·보험 등)에 OCR 글자를 넣어 본다 — 채권자 파싱은 아래에서 따로
        try {
          var cat = doc.category;
          if (cat === 'other') cat = T._internal.classify(doc.name, norm.slice(0, 4000));
          T._internal.ingestPdf({
            name: doc.name, base: T._internal.stripExt(doc.name), size: doc.job.size, pages: doc.pagesRead,
            chars: meta.chars, isScan: false, category: cat, forceCategory: cat, skipCreditorParse: true,
            zipName: doc.job.zipName, text: norm, ocrText: true
          }, agg);
        } catch (e) { doc.notes.push('글자 정리 일부 실패: ' + ((e && e.message) || e)); }

        // 2) 스캔 부채증명서 → 채권자 후보
        var debtLike2 = (doc.category === 'debt' || doc.category === 'creditor' || /부채잔액|부채증명|채무잔액|매각채권|채무증명/.test(norm.slice(0, 2000)));
        if (debtLike2) {
          var pages = doc.texts.map(function (t, k) { return { pageNo: k + 1, text: normalizeOcrText(t) }; });
          var parsed = parseDebtPages(pages);
          parsed.rows.forEach(function (r) {
            result.creditors.push({
              no: '', name: r.name, cause: r.cause, principal: r.principal, interest: r.interest,
              basisDate: r.basisDate || '', intDate: '',
              security: '무담보(OCR 확인 필요)', attach: '', note: r.note, contact: '', address: '', phone: '',
              kind: 'unsecured', unsecuredBase: r.principal,
              source: doc.name, confidence: 'OCR',
              ocr: true, ocrSource: doc.name, ocrPages: r.pageLabel, ocrConfidence: meta.confidence
            });
            meta.creditors++;
          });
          parsed.notes.forEach(function (n) { if (doc.notes.indexOf(n) < 0) doc.notes.push(n); });
          if (!parsed.rows.length && !doc.error) meta.notes.push('채권자 자동 추출 0행 — 원본 직접 확인');
        }
        meta.income = 0;
        meta.notes = doc.notes.slice();
        result.docs.push(meta);
      });

      // 3) OCR 글자에서 나온 소득 후보 · 관할법원
      agg.incomeCands.forEach(function (c) {
        var amount = c.amount;
        if (!(amount > 0)) return;
        var exists = result.incomeCandidates.some(function (x) { return Math.abs(x.amount - amount) <= Math.max(1000, Math.round(0.005 * amount)); });
        if (exists) return;
        var copy = Object.assign({}, c, { ocr: true });
        result.incomeCandidates.push(copy);
        // 어느 문서에서 나왔는지 집계
        result.docs.forEach(function (dd) {
          if (dd.name === copy.source) { dd.income = (dd.income || 0) + 1; }
        });
      });
      Object.keys(agg.courtCounts).forEach(function (ct) {
        result.courts.push({ court: ct, count: agg.courtCounts[ct], sources: agg.courtSources[ct] || [] });
      });

      // 4) 같은 OCR 행끼리 중복 정리 (같은 이름 + 같은 금액)
      var deduped = [];
      result.creditors.forEach(function (c) {
        var dup = deduped.some(function (x) { return x.principal === c.principal && x.interest === c.interest && x.name.replace(/\s+/g, '') === c.name.replace(/\s+/g, ''); });
        if (!dup) deduped.push(c);
      });
      // docs[].creditors 재집계
      result.creditors = deduped;
      result.docs.forEach(function (dd) {
        dd.creditors = deduped.filter(function (c) { return c.ocrSource === dd.name; }).length;
      });

      result.confidence = confN ? Math.round(confSum / confN) : 0;
      result.seconds = Math.max(1, Math.round((Date.now() - t0) / 1000));
      result.incomeCandidates.forEach(function (c, i) { c.key = 'oc' + i; });
      emit({ phase: 'done', label: 'OCR 완료', pct: 100 });
      return result;
    },

    /* 테스트·검증용 (브라우저 안에서만) */
    _parseDebtPages: parseDebtPages,
    _normalizeText: normalizeOcrText,
    _amountsIn: amountsIn
  };
})(typeof window !== 'undefined' ? window : this);

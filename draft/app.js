/* THE L 사건초안 생성기 v3 — 앱 로직 (PIN 잠금 · 업로드 · 렌더 · 복사 · CSV · 무료 OCR)
 * 파일 내용은 이 페이지의 메모리에만 존재합니다. 서버·스토리지 저장 없음. */
(function () {
  'use strict';
  var T = window.THEL;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var fmt = T.fmt;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtBytes(b) {
    b = Number(b) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1024 / 1024).toFixed(1) + ' MB';
  }
  function sum(arr, fn) { return arr.reduce(function (a, x) { return a + (fn ? fn(x) : x); }, 0); }
  function num(v) { return parseInt(String(v == null ? '' : v).replace(/[^\d-]/g, ''), 10) || 0; }

  /* ═══════════════ PIN 잠금 ═══════════════ */
  var PIN_HASH = 'b96789d7'; // fnv1a('thel-draft:1226')
  var lockDigits = '';
  function fnv1a(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function lockPaint(errMsg) {
    var dots = $$('#lockDots i');
    dots.forEach(function (d, i) { d.classList.toggle('on', i < lockDigits.length); });
    if (errMsg != null) $('#lockErr').textContent = errMsg;
  }
  function unlock() {
    document.body.classList.remove('locking');
    $('#lockScreen').hidden = true;
    $('#app').hidden = false;
    try { sessionStorage.setItem('thelDraftUnlocked', '1'); } catch (e) {}
  }
  function lockNow() {
    // 메모리에서 파일 분석 결과를 즉시 지운다
    epoch++;
    real = null; realState = null; lastCalc = null; fileListOpen = false;
    ocrBusy = false; ocrProg = null;
    $('#realSummary').hidden = true; $('#fileList').hidden = true; $('#fileList').innerHTML = '';
    $('#sampleReal').hidden = true; $('#miniReal').hidden = true;
    cur = 'A'; resetSampleState('A');
    lockDigits = '';
    $('#lockErr').textContent = '';
    $('#app').hidden = true;
    $('#lockScreen').hidden = false;
    document.body.classList.add('locking');
    try { sessionStorage.removeItem('thelDraftUnlocked'); } catch (e) {}
    lockPaint('');
    syncSampleButtons();
    render();
  }
  function tryUnlock() {
    if (lockDigits.length !== 4) { lockPaint('PIN 4자리를 입력하세요'); return; }
    if (fnv1a('thel-draft:' + lockDigits) === PIN_HASH) {
      lockDigits = '';
      $('#lockErr').textContent = '';
      lockPaint('');
      unlock();
    } else {
      lockDigits = '';
      lockPaint('PIN이 맞지 않습니다');
    }
  }

  /* ═══════════════ 상태 ═══════════════ */
  var cur = 'A';            // 'A' | 'B' | 'real'
  var sampleStates = {};
  var sampleConfirmed = { A: {}, B: {} };
  var real = null;          // 실전 분석 결과 (메모리 전용)
  var realState = null;
  var lastCalc = null;
  var fileListOpen = false;
  var busy = false;
  var epoch = 0; // 잠금/지우기 중에 끝난 오래된 분석 결과를 버리기 위한 토큰
  var ocrBusy = false;   // 무료 OCR 실행 중
  var ocrProg = null;    // { label, sub, pct } — 진행률 표시용

  function resetSampleState(id) {
    sampleStates[id] = Object.assign({}, T.SAMPLES[id].presets.basic);
    sampleConfirmed[id] = {};
  }
  resetSampleState('A'); resetSampleState('B');

  function sameState(st, preset) {
    return Object.keys(preset).every(function (k) { return String(st[k]) === String(preset[k]); });
  }

  /* ═══════════════ 실전 모델 초기화/계산 ═══════════════ */
  function initRealState(model) {
    var cands = model.incomeCandidates;
    var st = {
      dep: '1', ratio: 60, term: 36, extra: 0,
      incomeKey: cands.length ? cands[0].key : 'custom',
      customIncome: 0,
      court: model.courts.length ? model.courts[0].court : '',
      incomeType: model.incomeType || '급여소득자',
      insGross: model.insurance.refund != null ? Math.max(0, model.insurance.refund) : 0,
      insExempt: model.insurance.exempt === 1500000 ? 1500000 : 2500000,
      insDeduct: false,
      insLoan: model.insurance.loan != null ? Math.max(0, model.insurance.loan) : 0,
      assetInclude: {}, assetAmounts: {},
      lastPay: null,
      confirmed: {}
    };
    model.assets.forEach(function (a) {
      st.assetInclude[a.key] = false;
      st.assetAmounts[a.key] = a.amount || 0;
    });
    return st;
  }

  function realCalc() {
    if (!real || !realState) return null;
    var st = realState;
    var income = 0;
    if (st.incomeKey === 'custom') income = Math.max(0, Math.round(st.customIncome || 0));
    else {
      var c = real.incomeCandidates.filter(function (x) { return x.key === st.incomeKey; })[0];
      income = c ? c.amount : 0;
    }
    var ins = real.insurance;
    var gross = Math.max(0, Math.round(st.insGross || 0));
    var exempt = Math.max(0, st.insExempt || 0);
    var loanRaw = Math.max(0, Math.round(st.insLoan || 0));
    var loan = st.insDeduct ? loanRaw : 0;
    var insNet = gross > 0 ? Math.max(0, gross - exempt - loan) : 0;
    var lines = [];
    if (gross > 0) {
      var tail;
      if (st.insDeduct) tail = ' − 보험계약대출 ' + fmt(loan) + ' (공제)';
      else if (loanRaw > 0) tail = ' (보험계약대출 ' + fmt(loanRaw) + '원 공제 안 함)';
      else tail = '';
      lines.push('<b>보험 ' + fmt(insNet) + '원</b> — 해약환급금 ' + fmt(gross) + ' − 압류금지 ' + fmt(exempt) + tail);
    } else if (ins.hasRefundDoc) {
      lines.push('<b>보험 0원</b> — 해약환급금 0원 (' + esc(ins.refundSource || '해지예상환급금 문서') + ')');
    } else {
      lines.push('<b>보험 0원</b> — 해약환급금 자동 추출 없음' + (ins.contracts ? ' (보험 ' + ins.contracts + '건 조회됨 · 해약환급금은 스캔본 확인/직접 입력)' : ' (스캔본이면 아래 보험 카드에 직접 입력)'));
    }
    var othersSum = 0;
    real.assets.forEach(function (a) {
      var amt = Math.max(0, Math.round(st.assetAmounts[a.key] || 0));
      if (st.assetInclude[a.key]) {
        othersSum += amt;
        lines.push('<b>' + esc(a.label) + ' ' + fmt(amt) + '원</b> — ' + esc(a.note || a.sourceText || '직접 입력'));
      } else if (amt > 0) {
        lines.push('<span class="muted">' + esc(a.label) + ' ' + fmt(amt) + '원 — 제외됨 (체크하면 반영)</span>');
      }
    });
    var liq = insNet + othersSum;

    var credView = real.creditors.map(function (c, i) { return Object.assign({}, c, { _idx: i }); })
      .filter(function (c) { return (c.name && c.name.trim()) || c.principal || c.interest; });

    var calc = T.calcCore({
      income: income, dep: st.dep, ratio: st.ratio, extra: st.extra, term: st.term, lastPay: st.lastPay,
      creditors: credView, assets: { liq: liq, lines: lines }
    });
    calc.court = st.court || '미확정';
    calc.incomeType = st.incomeType || '급여소득자';
    calc.real = true;
    calc.insNet = insNet;
    calc.othersSum = othersSum;
    return calc;
  }

  /* ═══════════════ 공통 렌더: 입력값 표 · 청산가치 · 제안 ═══════════════ */
  function rowHtml(r) {
    return '<tr>' +
      '<th class="lbl" scope="row">' + r.label + (r.sub ? '<small>' + r.sub + '</small>' : '') + '</th>' +
      '<td class="v">' + r.v + (r.u ? '<span class="unit">' + r.u + '</span>' : '') + '</td>' +
      '<td class="a"><button type="button" class="copy-btn" data-copy="' + esc(r.copy) + '" data-label="' + esc(r.label) + '" aria-label="' + esc(r.label) + ' 복사">복사</button></td>' +
      '</tr>';
  }
  function tableHtml(rows) {
    return rows.map(function (r) {
      return r.grp ? '<tr><th class="grp" colspan="3">' + r.grp + '</th></tr>' : rowHtml(r);
    }).join('');
  }

  function renderValues(c) {
    var depNum = Math.round(c.dep * 10) / 10;
    var depText = depNum + '인';
    var medianSub = '2026년 · ' + depNum + '인 기준';
    var L = [
      { grp: '기본' },
      { label: '관할법원', v: esc(c.court), copy: c.court },
      { label: '소득구분', v: esc(c.incomeType), copy: c.incomeType },
      { grp: '소득 · 생계비' },
      { label: '월 평균 수입', v: fmt(c.income), u: '원', copy: String(c.income) },
      { label: '부양가족 수', v: depText, copy: String(depNum) },
      { label: '기준중위소득', v: fmt(c.median), u: '원', copy: String(c.median), sub: medianSub },
      { label: '생계비 비율', v: String(c.ratio), u: '%', copy: String(c.ratio) },
      { label: '인정 생계비', v: fmt(c.living), u: '원', copy: String(c.living), sub: '기준중위소득 × 비율' },
      { label: '추가생계비', v: fmt(c.extra), u: '원', copy: String(c.extra) }
    ];
    var lastSub = (c.lastPay < c.monthly) ? '마지막 회차 ' + fmt(c.lastPay) + '원 (원금 맞춤)' : '19~60회 조정 가능';
    var totalSub = (c.lastPay < c.monthly) ? '원금 100% 맞춤 (마지막 회차 조정)' : '월 변제금 × 횟수';
    var R = [
      { grp: '변제계획' },
      { label: '월 변제금', v: fmt(c.monthly), u: '원', copy: String(c.monthly), sub: '월 가용소득 = 수입 − 생계비' },
      { label: '변제 횟수', v: String(c.term), u: '회', copy: String(c.term), sub: lastSub },
      { label: '총 변제예정액', v: fmt(c.total), u: '원', copy: String(c.total), sub: totalSub },
      { label: '현재가치', v: fmt(c.pv), u: '원', copy: String(c.pv), sub: '첫 3회 적립 + 연 5% 할인' },
      { label: '변제율', v: c.rateStr, u: '%', copy: c.rateStr, sub: '무담보 원금 대비' },
      { grp: '채권 · 청산가치' },
      { label: '청산가치', v: fmt(c.liq), u: '원', copy: String(c.liq) },
      { label: '총 채권액', v: fmt(c.totalClaim), u: '원', copy: String(c.totalClaim) },
      { label: '담보부 채권', v: fmt(c.securedClaim), u: '원', copy: String(c.securedClaim) },
      { label: '무담보 채권', v: fmt(c.unsecuredClaim), u: '원', copy: String(c.unsecuredClaim) }
    ];
    $('#valsL').innerHTML = tableHtml(L);
    $('#valsR').innerHTML = tableHtml(R);
  }

  function renderBasis(c) {
    $('#basisLines').innerHTML = (c.assets.lines || []).map(function (l) {
      return '<p class="basis-line">· ' + l + '</p>';
    }).join('');
    var chk = $('#checkLine');
    if (c.liq <= 0) {
      chk.className = 'check-line ok';
      chk.textContent = '✓ 청산가치 0원 — 재산 없음 · 현재가치 ' + fmt(c.pv) + '원 전액이 변제에 쓰입니다 (청산가치 보장 자동 충족)';
    } else if (c.ok) {
      chk.className = 'check-line ok';
      chk.textContent = '✓ 청산가치 보장 충족 — 현재가치 ' + fmt(c.pv) + '원 ≥ 청산가치 ' + fmt(c.liq) + '원 (여유 ' + fmt(c.pv - c.liq) + '원)';
    } else {
      chk.className = 'check-line warn';
      chk.textContent = '⚠ 청산가치 보장 미달 — 현재가치 ' + fmt(c.pv) + '원 < 청산가치 ' + fmt(c.liq) + '원 (부족 ' + fmt(c.liq - c.pv) + '원) · 변제기간 연장 또는 생계비 비율 조정이 필요합니다';
    }
    renderSuggest(c);
  }

  function renderSuggest(c) {
    var el = $('#suggestLine');
    if (!(c.unsecuredPrincipalBase > 0)) { el.hidden = true; return; }
    var s = c.suggest;
    if (s) {
      if (s.term < c.term) {
        el.className = 'suggest-line';
        el.innerHTML = '<span>원금 100% 초과 — <b>' + s.term + '회</b>로 단축 가능 (마지막 회차 ' + fmt(s.lastPay) + '원 · 총변제 ' + fmt(s.total) + '원)</span>' +
          '<button type="button" class="btn btn-navy" data-act="applyTerm">' + s.term + '회로 단축</button>';
      } else if (s.term > c.term) {
        el.className = 'suggest-line';
        el.innerHTML = '<span><b>' + s.term + '회</b>로 늘리면 무담보 원금 100% 변제 (월 ' + fmt(c.monthly) + '원 · 마지막 회차 ' + fmt(s.lastPay) + '원 · 총변제 ' + fmt(s.total) + '원)</span>' +
          '<button type="button" class="btn btn-navy" data-act="applyTerm">' + s.term + '회로 맞추기</button>';
      } else if (c.lastPay === s.lastPay) {
        el.className = 'suggest-line ok';
        el.innerHTML = '<span>✓ 원금 100% 변제 — ' + c.term + '회 · 마지막 회차 ' + fmt(c.lastPay) + '원으로 맞춰져 있습니다 (총변제 ' + fmt(c.total) + '원)</span>';
      } else {
        el.className = 'suggest-line';
        el.innerHTML = '<span>현재 ' + c.term + '회로 원금 100% 변제 — 마지막 회차를 <b>' + fmt(s.lastPay) + '원</b>으로 맞추면 딱 맞습니다 (총변제 ' + fmt(c.total) + ' → ' + fmt(s.total) + '원)</span>' +
          '<button type="button" class="btn btn-navy" data-act="applyTerm">마지막 회차 맞추기</button>';
      }
    } else {
      el.className = 'suggest-line warn';
      el.innerHTML = '<span>19~60회 범위에서 원금 100% 변제 불가 — 60회 최대 변제 ' + fmt(c.monthly * 60) + '원 (무담보 원금 ' + fmt(c.unsecuredPrincipalBase) + '원 · 면책 대상 ' + fmt(Math.max(0, c.unsecuredPrincipalBase - c.monthly * 60)) + '원)</span>';
    }
    el.hidden = false;
  }

  /* ═══════════════ 샘플 렌더 ═══════════════ */
  function renderSample() {
    var smp = T.SAMPLES[cur];
    var st = sampleStates[cur];
    var c = T.calcSample(cur, st);
    lastCalc = c;
    $('#sampleTitle').textContent = smp.title;
    $('#sampleMeta').textContent = smp.meta;
    $('#sampleDesc').textContent = smp.desc;
    $('#basicTag').textContent = smp.presetTags.basic;
    $('#thelTag').textContent = smp.presetTags.thel;
    var match = Object.keys(smp.presets).filter(function (p) { return sameState(st, smp.presets[p]); })[0];
    $$('#presetSwitch .seg').forEach(function (b) {
      var on = b.dataset.preset === match;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('#presetWrap').hidden = false;
    $('#realPresetWrap').hidden = true;
    $('#criteriaCard').hidden = true;
    $('#addCreditor').hidden = true;

    renderSampleFlags(smp, st, c);
    renderValues(c);
    renderBasis(c);
    renderCsvSample(c);
    updateUploadNotice();
    syncSampleButtons();
  }

  function impactTextSample(smp, st, c, flag) {
    var altOpt = flag.options.filter(function (o) { return String(o.v) !== String(st[flag.key]); })[0];
    if (!altOpt) return '';
    var altSt = Object.assign({}, st);
    altSt[flag.key] = altOpt.v;
    delete altSt.lastPay;
    var alt = T.calcSample(cur, altSt);
    var parts = [];
    if (alt.living !== c.living) parts.push('생계비 ' + fmt(alt.living));
    if (alt.monthly !== c.monthly) parts.push('월변제금 ' + fmt(alt.monthly));
    if (alt.term !== c.term) parts.push('회차 ' + alt.term + '회');
    if (alt.total !== c.total) parts.push('총변제 ' + fmt(alt.total));
    if (alt.rateStr !== c.rateStr) parts.push('변제율 ' + alt.rateStr + '%');
    if (alt.liq !== c.liq) parts.push('청산가치 ' + fmt(alt.liq));
    if (!alt.ok && c.ok) parts.push('현재가치 ' + fmt(alt.pv) + ' < 청산가치 보장 미달');
    if (alt.ok && !c.ok) parts.push('현재가치 ' + fmt(alt.pv) + ' ≥ 청산가치 보장');
    return '↔ 바꾸면: <b>' + parts.join('</b> · <b>') + '</b>';
  }

  function renderSampleFlags(smp, st, c) {
    var grid = $('#flagGrid');
    grid.innerHTML = smp.flags.map(function (f, i) {
      var curV = String(st[f.key]);
      var conf = !!sampleConfirmed[cur][f.key];
      var opts = f.options.map(function (o) {
        return '<button type="button" class="flag-opt ' + (String(o.v) === curV ? 'active' : '') + '" data-flag="' + f.key + '" data-val="' + o.v + '" aria-pressed="' + (String(o.v) === curV) + '">' +
          '<span>' + o.label + '</span>' + (o.sub ? '<span class="o-sub">' + o.sub + '</span>' : '') + (o.thel ? '<span class="tag">더엘 기준</span>' : '') +
          '</button>';
      }).join('');
      return '<article class="flag-card ' + (conf ? 'is-confirmed' : '') + '" data-key="' + f.key + '">' +
        '<div class="flag-top"><span class="flag-badge">' + (conf ? '확인 완료' : '확인 ' + (i + 1)) + '</span><span class="flag-title">' + f.title + '</span></div>' +
        '<p class="flag-desc">' + f.desc + '</p>' +
        '<div class="flag-opts">' + opts + '</div>' +
        '<div class="flag-impact">' + impactTextSample(smp, st, c, f) + '</div>' +
        '<div class="flag-foot">' +
        '<label class="confirm-label"><input type="checkbox" data-confirm="' + f.key + '"' + (conf ? ' checked' : '') + '><span>확인함</span></label>' +
        '<span class="flag-opt-hint">최종 판단: 담당자</span></div>' +
        '</article>';
    }).join('');
    updateFlagCount();
    $('#flagSub').textContent = '사람이 최종 판단할 항목만 모았습니다. 선택을 바꾸면 아래 숫자가 바로 다시 계산됩니다.';
  }

  function updateFlagCount() {
    var cards = $$('#flagGrid .flag-card');
    var done = cards.filter(function (c) { return c.classList.contains('is-confirmed'); }).length;
    var el = $('#flagCount');
    el.textContent = done + '/' + cards.length + ' 확인' + (cards.length > 0 && done === cards.length ? ' 완료' : '');
    el.classList.toggle('all', cards.length > 0 && done === cards.length);
  }

  /* ═══════════════ 실전 렌더 ═══════════════ */
  function renderReal() {
    if (!real || !realState) { cur = 'A'; renderSample(); return; }
    var c = realCalc();
    lastCalc = c;
    var s = real.summary;
    $('#sampleTitle').textContent = '실전 분석 결과';
    $('#sampleMeta').textContent = 'PDF ' + s.pdfCount + '개 · 채권자 ' + c.creditors.length + '명 · 스캔본 ' + s.scanCount + '개' +
      (real.ocr && real.ocr.done ? ' · OCR ' + real.ocr.pagesRead + '쪽' : '');
    var descParts = ['관할법원 ' + (realState.court || '미확정'), '월수입 ' + fmt(c.income) + '원', '청산가치 ' + fmt(c.liq) + '원'];
    if (s.scanCount) descParts.push('스캔본 ' + s.scanCount + '개 직접 확인 필요');
    if (!c.creditors.length) descParts.push('채권자 0명 — 부채증명서 스캔본 확인/직접 입력');
    $('#sampleDesc').textContent = descParts.join(' · ');
    $('#presetWrap').hidden = true;
    $('#realPresetWrap').hidden = false;
    $('#criteriaCard').hidden = false;
    $('#addCreditor').hidden = false;

    syncCriteriaUI();
    renderRealFlags(c);
    renderValues(c);
    renderBasis(c);
    renderCsvReal(c);
    updateUploadNotice();
    syncSampleButtons();
  }

  function syncCriteriaUI() {
    var st = realState;
    if (!st) return;
    $$('#depSeg button').forEach(function (b) { b.classList.toggle('active', b.dataset.dep === String(st.dep)); });
    $('#ratioVal').textContent = st.ratio + '%';
    if (document.activeElement !== $('#ratioRange')) $('#ratioRange').value = st.ratio;
    $('#termVal').textContent = st.term + '회';
    if (document.activeElement !== $('#termRange')) $('#termRange').value = st.term;
    if (document.activeElement !== $('#extraInput')) $('#extraInput').value = st.extra || 0;
    var fh = $('#familyHint');
    var famN = (real && real.catCounts && real.catCounts.family) || 0;
    if (famN > 0) {
      fh.hidden = false;
      fh.innerHTML = '👪 가족관계·등본 문서 <b>' + famN + '개</b> 감지 — 부양가족 수는 등본·가족관계증명서를 직접 보고 위 <b>부양가족 수</b>에서 고르세요 (기본 1명 · 80/100건).';
    } else {
      fh.hidden = true; fh.innerHTML = '';
    }
  }

  function renderRealFlags(c) {
    var st = realState;
    var list = [];

    // 1) 월수입 기준
    (function () {
      var cands = real.incomeCandidates;
      var shownCands = cands.filter(function (cd) { return !cd.ocr; }).slice(0, 5);
      cands.forEach(function (cd) { if (cd.ocr && shownCands.length < 6) shownCands.push(cd); });
      var hasOcrIncome = cands.some(function (cd) { return cd.ocr; });
      var opts = shownCands.map(function (cd) {
        var on = st.incomeKey === cd.key;
        return '<button type="button" class="inc-opt ' + (on ? 'active' : '') + (cd.ocr ? ' ocr-inc' : '') + '" data-income-key="' + cd.key + '" aria-pressed="' + on + '">' +
          '<span class="inc-amt">' + (cd.ocr ? '<span class="ocr-badge" title="스캔본 OCR 인식값 — 원본 눈으로 확인 (0↔8, 1↔7 주의)">OCR</span>' : '') + fmt(cd.amount) + '<small>원</small></span>' +
          '<span class="inc-lbl">' + esc(cd.label) + '</span>' +
          '<span class="inc-sub">' + esc(cd.detail || '') + (cd.source ? ' · ' + esc(cd.source) : '') + '</span>' +
          (cd.ocr ? '<span class="inc-sub ocr-warn-t">⚠ 스캔본 OCR 인식값 — 원본 눈으로 확인 (0↔8, 1↔7 주의)</span>' : '') +
          '</button>';
      }).join('');
      if (!cands.length) opts = '<p class="flag-desc" style="margin:0">문서에서 월수입을 찾지 못했습니다. 스캔본이면 아래에 직접 입력하세요.</p>';
      if (cands.length > shownCands.length) opts += '<p class="scan-hint">후보 ' + shownCands.length + '개 표시 / 전체 ' + cands.length + '개 — 다른 값은 직접 입력하세요.</p>';
      var customOn = st.incomeKey === 'custom';
      var body = '<div class="inc-list">' + opts + '</div>' +
        '<div class="custom-row"><input type="number" id="incomeCustomInput" class="amount-input" inputmode="numeric" placeholder="직접 입력" value="' + (customOn ? (st.customIncome || '') : '') + '"' + (customOn ? ' aria-current="true"' : '') + '><span>원</span>' +
        '<button type="button" class="mini-btn ' + (customOn ? 'active' : '') + '" data-act="applyIncomeCustom">적용</button></div>' +
        '<div class="inline-select"><label for="incomeTypeSelect">소득구분</label><select id="incomeTypeSelect">' +
        ['급여소득자', '영업소득자', '급여+기타', '기타'].map(function (t) { return '<option' + (st.incomeType === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
        '</select></div>';
      list.push({
        key: 'income', title: '월수입 기준',
        desc: cands.length
          ? '문서에서 찾은 월수입 후보 ' + cands.length + '개입니다. 실제 통장·명세서와 맞는 값을 고르세요. (100건 중 사람이 정하는 건 월수입 기준과 생계비 비율·기간뿐)'
            + (hasOcrIncome ? ' · 노란 OCR 배지 후보는 스캔본 인식값 — 원본 확인 (0↔8, 1↔7 주의)' : '')
          : '문서에서 월수입을 찾지 못했습니다. 급여명세서·통장·소득금액증명을 보고 직접 입력하세요.',
        body: body,
        impact: '현재 월수입 <b>' + fmt(c.income) + '원</b> → 월 변제금 <b>' + fmt(c.monthly) + '원</b> · 총변제 <b>' + fmt(c.total) + '원</b> · 변제율 <b>' + c.rateStr + '%</b>'
      });
    })();

    // 2) 관할법원
    (function () {
      var cands = real.courts;
      var selected = st.court || '';
      var opts = cands.map(function (cd) {
        var on = selected === cd.court;
        return '<button type="button" class="flag-opt ' + (on ? 'active' : '') + '" data-court="' + esc(cd.court) + '" aria-pressed="' + on + '" style="flex:0 1 auto;min-width:120px"><span>' + (cd.ocr ? '<span class="ocr-badge sm">OCR</span> ' : '') + esc(cd.court) + '</span><span class="o-sub">' + (cd.ocr ? 'OCR ' : '문서 ') + cd.count + '회</span></button>';
      }).join('');
      var allOpts = '<option value="">— 직접 선택 —</option>' + T.COURTS.map(function (ct) { return '<option' + (selected === ct ? ' selected' : '') + '>' + ct + '</option>'; }).join('');
      var body = (opts ? '<div class="flag-opts" style="flex-wrap:wrap">' + opts + '</div>' : '') +
        '<div class="inline-select"><label for="courtSelect">목록에서 선택</label><select id="courtSelect">' + allOpts + '</select></div>';
      var srcTxt = cands.length
        ? '문서에서 추정: ' + cands.map(function (cd) { return cd.sources[0] || ''; }).slice(0, 2).join(', ') + ' · 주소지와 다르면 직접 바꾸세요.'
        : '문서에서 관할법원을 찾지 못했습니다. 주소지 기준으로 직접 선택하세요.';
      list.push({
        key: 'court', title: '관할법원',
        desc: srcTxt, body: body,
        impact: '현재 관할법원 <b>' + esc(selected || '미확정') + '</b>'
      });
    })();

    // 3) 보험 해약환급금
    (function () {
      var ins = real.insurance;
      var gross = Math.round(st.insGross || 0);
      var head = ins.contracts
        ? '생명보험협회 조회 ' + ins.contracts + '건 (유지 ' + ins.states.active + ' · 실효 ' + ins.states.expired + ' · 만기 ' + ins.states.mature + (ins.states.canceled ? ' · 소멸 ' + ins.states.canceled : '') + ')'
        : '보험 조회 문서 없음';
      var desc = head + (ins.refundPositive ? ' · 해약환급금 ' + fmt(ins.refund) + '원 (' + esc(ins.refundSource || '문서') + ')' : (ins.hasRefundDoc ? ' · 해약환급금 0원 (' + esc(ins.refundSource || '문서') + ')' : ' · 해약환급금 자동 추출 없음 — 스캔본이면 직접 입력'));
      if (ins.loan) desc += ' · 보험계약대출 ' + fmt(ins.loan) + '원 확인 (공제는 100건 중 2건뿐)';
      var exemptOpts = [[2500000, '압류금지 250만'], [1500000, '압류금지 150만'], [0, '공제 없음']].map(function (x) {
        return '<button type="button" class="mini-btn ' + (st.insExempt === x[0] ? 'active' : '') + '" data-ins-exempt="' + x[0] + '">' + x[1] + '</button>';
      }).join('');
      var deductOpts = '<button type="button" class="mini-btn ' + (!st.insDeduct ? 'active' : '') + '" data-ins-deduct="0">공제 안 함 (기본)</button>' +
        '<button type="button" class="mini-btn ' + (st.insDeduct ? 'active' : '') + '" data-ins-deduct="1">보험계약대출 공제</button>';
      var body = '<div class="amount-row"><label for="insGrossInput">해약환급금</label><input type="number" id="insGrossInput" inputmode="numeric" value="' + gross + '"><span>원</span></div>' +
        '<div class="mini-seg">' + exemptOpts + '</div>' +
        '<div class="mini-seg">' + deductOpts + '</div>' +
        '<div class="amount-row"><label for="insLoanInput">보험계약대출</label><input type="number" id="insLoanInput" inputmode="numeric" value="' + Math.round(st.insLoan || 0) + '"' + (st.insDeduct ? '' : ' disabled') + '><span>원</span></div>';
      list.push({
        key: 'insurance', title: '보험 해약환급금', desc: desc, body: body,
        impact: '보험 순액 <b>' + fmt(c.insNet) + '원</b> → 청산가치 <b>' + fmt(c.liq) + '원</b>'
      });
    })();

    // 4) 청산가치 후보 (기타 재산)
    if (real.assets.length) (function () {
      var rows = real.assets.map(function (a) {
        var inc = !!st.assetInclude[a.key];
        var amt = Math.round(st.assetAmounts[a.key] || 0);
        return '<div class="asset-row">' +
          '<label class="asset-chk"><input type="checkbox" data-asset-include="' + a.key + '"' + (inc ? ' checked' : '') + '><span>' + esc(a.label) + '</span></label>' +
          '<input type="number" class="asset-amt" data-asset-amount="' + a.key + '" inputmode="numeric" value="' + amt + '"><span class="won">원</span>' +
          '<span class="asset-src">' + esc(((a.note || '') ? a.note + ' · ' : '') + a.sourceText) + '</span>' +
          '</div>';
      }).join('');
      list.push({
        key: 'assets', title: '청산가치 후보 (기타 재산)',
        desc: '문서에서 감지된 재산 후보입니다. 금액을 확인해 체크한 것만 청산가치에 반영됩니다. (스캔본은 직접 입력)',
        body: '<div class="asset-list">' + rows + '</div>',
        impact: '기타 재산 합계 <b>' + fmt(c.othersSum) + '원</b> → 청산가치 <b>' + fmt(c.liq) + '원</b>'
      });
    })();

    // 5) 스캔본 + 무료 OCR
    if (real.summary.scanCount > 0) (function () {
      var groups = {};
      real.scans.forEach(function (sc) { groups[sc.category] = (groups[sc.category] || 0) + 1; });
      var chips = Object.keys(groups).map(function (k) {
        return '<span class="scan-chip">' + (T.CAT_LABEL[k] || k) + ' <b>' + groups[k] + '</b></span>';
      }).join('');
      var total = real.summary.scanCount;
      var ocr = real.ocr;
      var title, desc;
      if (ocr && ocr.done) {
        title = '스캔본 ' + total + '개 · OCR ' + ocr.pagesRead + '쪽 읽음';
        desc = '스캔본을 이 PC 안에서 무료 OCR로 읽었습니다. OCR로 뽑은 값은 노란 OCR 배지로 구분했습니다 — 원본 눈으로 확인 (0↔8, 1↔7 주의).';
      } else if (ocrBusy) {
        title = '스캔본 ' + total + '개 — 무료 OCR 읽는 중…';
        desc = '스캔본을 이 PC 안에서 글자로 읽고 있습니다. 문서는 어디에도 전송되지 않습니다.';
      } else {
        title = '스캔본 ' + total + '개 — 무료 OCR로 읽기';
        desc = '글자가 없어 자동 판독하지 못한 PDF입니다. 이 PC 안에서 무료 OCR(Tesseract 한국어)로 읽을 수 있습니다 — 비용 0원 · 외부 전송 0건.';
      }
      list.push({
        key: 'scans', title: title, desc: desc,
        body: '<div class="scan-chips">' + chips + '</div>' + ocrBoxHtml(total) +
          '<p class="scan-hint">스캔본은 텍스트 PDF 결과와 섞지 않고 OCR 배지로 따로 표시합니다 — 채권자·금액·월수입 후보는 원본과 대조하세요.</p>',
        impact: '자동 판독 완료 <b>' + real.summary.textCount + '개</b> · 스캔본 <b>' + total + '개</b>' +
          (ocr && ocr.done ? ' · OCR <b>' + ocr.pagesRead + '쪽</b>' : '') + ' (전체 ' + real.summary.pdfCount + '개 PDF)'
      });
    })();

    var grid = $('#flagGrid');
    grid.innerHTML = list.map(function (f, i) {
      var conf = !!st.confirmed[f.key];
      return '<article class="flag-card real flag-' + f.key + ' ' + (conf ? 'is-confirmed' : '') + '" data-key="' + f.key + '">' +
        '<div class="flag-top"><span class="flag-badge">' + (conf ? '확인 완료' : '확인 ' + (i + 1)) + '</span><span class="flag-title">' + esc(f.title) + '</span></div>' +
        '<p class="flag-desc">' + f.desc + '</p>' +
        '<div class="flag-body">' + f.body + '</div>' +
        '<div class="flag-impact">' + f.impact + '</div>' +
        '<div class="flag-foot"><label class="confirm-label"><input type="checkbox" data-confirm="' + f.key + '"' + (conf ? ' checked' : '') + '><span>확인함</span></label><span class="flag-opt-hint">최종 판단: 담당자</span></div>' +
        '</article>';
    }).join('');
    updateFlagCount();
    $('#flagSub').textContent = '문서에서 자동으로 뽑은 값 중 사람이 확인해야 할 항목입니다. 바꾸면 아래 숫자가 바로 다시 계산됩니다.';
  }

  /* ═══════════════ 무료 OCR (v3) ═══════════════ */
  function ocrBoxHtml(total) {
    var ocr = real.ocr;
    if (ocrBusy) {
      var p = ocrProg || { label: '무료 OCR 준비 중…', pct: 1, sub: '' };
      return '<div class="ocr-box ocr-busy" id="ocrBox">' +
        '<div class="ocr-head"><span class="ocr-badge">무료 OCR</span><b id="ocrProgLabel">' + esc(p.label || '') + '</b><span class="ocr-pct" id="ocrProgPct">' + Math.round(p.pct || 0) + '%</span></div>' +
        '<div class="progress-bar"><i id="ocrProgFill" style="width:' + Math.max(2, Math.round(p.pct || 0)) + '%"></i></div>' +
        '<div class="ocr-sub" id="ocrProgSub">' + esc(p.sub || '문서는 이 PC 밖으로 나가지 않습니다') + '</div>' +
        '<div class="ocr-actions"><button type="button" class="mini-btn" id="ocrCancel">중지</button><span class="ocr-hint">🔒 이 PC 안에서만 읽습니다 · 외부 전송 0건</span></div>' +
        '</div>';
    }
    if (ocr && ocr.done) {
      var sums = 'OCR 채권자 <b>' + ocr.addedCreditors + '행 추가</b>' + (ocr.skippedDuplicates ? ' (이미 표에 있어 중복 ' + ocr.skippedDuplicates + '행 제외)' : '') +
        ' · 월수입 후보 <b>' + ocr.addedIncome + '개</b>' + (ocr.addedCourts ? ' · 관할법원 후보 ' + ocr.addedCourts + '개' : '');
      var docRows = (ocr.docs || []).filter(function (d) { return d.pagesRead > 0; }).map(function (d) {
        return '<li>' + esc(d.name) + ' · ' + (T.CAT_LABEL[d.category] || d.category) + ' ' + d.pagesRead + '쪽 · 신뢰도 ' + d.confidence + '%' +
          (d.tablePass ? ' · 표 2차' : '') + (d.creditors ? ' · 채권자 ' + d.creditors + '행' : '') + (d.income ? ' · 수입 ' + d.income + '개' : '') +
          (d.error ? ' · 오류: ' + esc(d.error) : '') + (d.notes && d.notes.length ? ' — ' + esc(d.notes.join(' · ')) : '') + '</li>';
      }).join('');
      return '<div class="ocr-box ocr-done" id="ocrBox">' +
        '<div class="ocr-head"><span class="ocr-badge">OCR</span><b>스캔본 ' + ocr.pagesRead + '쪽 읽음 (' + ocr.seconds + '초 · 평균 신뢰도 ' + ocr.confidence + '%)</b></div>' +
        '<p class="ocr-sum">' + sums + '</p>' +
        (docRows ? '<ul class="ocr-docs">' + docRows + '</ul>' : '') +
        '<p class="ocr-warn">⚠ OCR 인식값은 노란 <b>OCR</b> 배지로 구분했습니다. 반드시 원본을 눈으로 확인하세요 (0↔8, 1↔7 주의)</p>' +
        (ocr.notes && ocr.notes.length ? '<p class="ocr-hint">' + esc(ocr.notes.join(' · ')) + '</p>' : '') +
        '<div class="ocr-actions"><button type="button" class="btn btn-ghost btn-sm" id="ocrStart">다시 읽기 (무료 OCR)</button><span class="ocr-hint">비용 0원 · 외부 전송 0건</span></div>' +
        '</div>';
    }
    var pagesTotal = 0; real.scans.forEach(function (sc) { pagesTotal += (sc.pages || 0); });
    return '<div class="ocr-box" id="ocrBox">' +
      '<div class="ocr-head"><span class="ocr-badge">무료 OCR</span><b>스캔본을 이 PC에서 글자로 읽기</b></div>' +
      '<p class="ocr-desc">스캔본 ' + total + '개(총 ' + pagesTotal + '쪽)를 무료 오픈소스 OCR(Tesseract 한국어)로 이 브라우저 안에서만 읽습니다. <b>비용 0원 · 외부 전송 0건.</b> 처음 한 번만 같은 사이트에서 한국어 인식 데이터(약 7MB)를 받습니다.</p>' +
      '<div class="ocr-actions"><button type="button" class="btn btn-navy btn-sm" id="ocrStart">🔍 스캔본 읽기 (무료 OCR)</button><span class="ocr-hint">총 ' + pagesTotal + '쪽 · 쪽당 약 2~5초 · 결과는 원본 확인 필요</span></div>' +
      '</div>';
  }

  function updateOcrProgress(p) {
    ocrProg = Object.assign({}, ocrProg || {}, p);
    var lb = document.getElementById('ocrProgLabel'); if (lb && p.label != null) lb.textContent = p.label;
    var pc = document.getElementById('ocrProgPct'); if (pc && p.pct != null) pc.textContent = Math.round(p.pct) + '%';
    var fl = document.getElementById('ocrProgFill'); if (fl && p.pct != null) fl.style.width = Math.max(2, Math.round(p.pct)) + '%';
    var sb = document.getElementById('ocrProgSub'); if (sb && p.sub != null) sb.textContent = p.sub;
  }

  function normNameKey(n) { return String(n || '').replace(/\s+/g, '').replace(/[()\[\]·.,\-_]/g, '').toLowerCase(); }
  function credFamily(n) {
    var list = ['저축은행', '캐피탈', '카드', '은행', '보험', '조합', '농협', '수협', '신협', '새마을금고', '대부', '페이', '증권', '뱅크'];
    for (var i = 0; i < list.length; i++) if (String(n || '').indexOf(list[i]) >= 0) return list[i];
    return String(n || '').replace(/\s+/g, '');
  }
  function isSameCreditor(a, b) {
    var pa = a.principal || 0, pb = b.principal || 0, ia = a.interest || 0, ib = b.interest || 0;
    var tolP = Math.max(1000, Math.round(0.005 * Math.max(pa, pb)));
    var tolI = Math.max(1000, Math.round(0.02 * Math.max(ia, ib)));
    if (Math.abs(pa - pb) > tolP || Math.abs(ia - ib) > tolI) return false;
    var na = normNameKey(a.name), nb = normNameKey(b.name);
    if (!na || !nb) return false;
    if (na === nb) return true;
    // OCR이 상호를 일부만 읽었어도('8\ 캐피탈(주)' ↔ '비엔케이캐피탈(주)') 업종 핵심어가 같고 금액이 같으면 같은 채권자로 본다
    var fa = credFamily(a.name), fb = credFamily(b.name);
    return fa === fb && fa.length >= 2 && (pa === pb);
  }

  function removeOcrApplied() {
    if (!real) return;
    real.creditors = real.creditors.filter(function (c) { return !c.ocr; });
    real.incomeCandidates = (real.incomeCandidates || []).filter(function (c) { return !c.ocr; });
    real.courts = (real.courts || []).filter(function (c) { return !c.ocr; });
    if (realState) {
      if (realState.incomeKey && realState.incomeKey.indexOf('oc') === 0) {
        realState.incomeKey = real.incomeCandidates.length ? real.incomeCandidates[0].key : 'custom';
      }
      if (!real.courts.some(function (c) { return c.court === realState.court; })) {
        realState.court = real.courts.length ? real.courts[0].court : '';
      }
    }
    real.ocr = null; real.ocrError = null;
  }

  function applyOcrResult(res) {
    if (!real) return { addedCreditors: 0, skippedDuplicates: 0, addedIncome: 0, addedCourts: 0 };
    var added = 0, skipped = 0;
    (res.creditors || []).forEach(function (cr) {
      if (!(cr.principal > 0)) return;
      var dup = real.creditors.some(function (x) { return isSameCreditor(x, cr); });
      if (dup) { skipped++; return; }
      cr.ocr = true;
      cr.kind = 'unsecured';            // 담보 여부는 원본 확인 후 사람이 바꾼다 (note에 설정내역 안내)
      cr.unsecuredBase = cr.principal;
      cr.no = String(real.creditors.length + 1);
      real.creditors.push(cr); added++;
    });
    var addedIncome = 0;
    (res.incomeCandidates || []).forEach(function (cd) {
      if (!(cd.amount > 0)) return;
      var exists = real.incomeCandidates.some(function (x) { return Math.abs(x.amount - cd.amount) <= Math.max(1000, Math.round(0.005 * cd.amount)); });
      if (exists) return;
      real.incomeCandidates.push(Object.assign({}, cd, { ocr: true, key: 'oc' + addedIncome }));
      addedIncome++;
    });
    var addedCourts = 0;
    (res.courts || []).forEach(function (ct) {
      if (real.courts.some(function (x) { return x.court === ct.court; })) return;
      real.courts.push({ court: ct.court, count: ct.count || 1, sources: ct.sources || [], ocr: true });
      addedCourts++;
    });
    /* OCR 전에 소득 후보가 없어 '직접 입력(0원)' 상태였다면, 처음 나온 OCR 수입 후보를 자동 선택한다
       (이미 텍스트 PDF에서 고른 소득 후보가 있으면 건드리지 않는다) */
    if (realState && addedIncome > 0 && realState.incomeKey === 'custom' && !(realState.customIncome > 0)) {
      var firstOcrInc = real.incomeCandidates.filter(function (c) { return c.ocr; })[0];
      if (firstOcrInc) { realState.incomeKey = firstOcrInc.key; realState.lastPay = null; }
    }
    if (realState && addedCourts > 0 && !realState.court) {
      var firstOcrCourt = real.courts.filter(function (c) { return c.ocr; })[0];
      if (firstOcrCourt) realState.court = firstOcrCourt.court;
    }
    real.ocr = {
      done: true, seconds: res.seconds || 0, pagesRead: res.pagesRead || 0, docsRead: res.docsRead || 0,
      confidence: res.confidence || 0,
      addedCreditors: added, skippedDuplicates: skipped, addedIncome: addedIncome, addedCourts: addedCourts,
      docs: res.docs || [], notes: (res.notes || []).slice()
    };
    /* 문서별 메모를 OCR 결과에 합친다 */
    (res.docs || []).forEach(function (d) {
      (d.notes || []).forEach(function (n) { if (real.ocr.notes.indexOf(n) < 0 && real.ocr.notes.length < 8) real.ocr.notes.push(n); });
    });
    return real.ocr;
  }

  async function startOcr() {
    if (cur !== 'real' || !real || ocrBusy) return;
    if (!T.OCR || !T.OCR.run) { toast('OCR 모듈을 불러오지 못했습니다'); return; }
    removeOcrApplied();
    var myEpoch = epoch;
    ocrBusy = true;
    ocrProg = { label: '무료 OCR 엔진 준비 중…', sub: '처음 한 번만 같은 사이트에서 한국어 데이터(약 7MB)를 받습니다', pct: 2 };
    render();
    try {
      var res = await T.OCR.run(real, {
        onProgress: function (p) { if (myEpoch !== epoch) return; updateOcrProgress(p); },
        isCancelled: function () { return myEpoch !== epoch; }
      });
      if (myEpoch !== epoch) {
        // 그사이 잠금·지우기·중지됨 → 결과를 적용하지 않는다
        ocrBusy = false; ocrProg = null;
        if (cur === 'real' && real) render();
        return;
      }
      ocrBusy = false; ocrProg = null;
      if (!res || res.cancelled) { render(); toast('OCR을 중지했습니다'); return; }
      var sum = applyOcrResult(res);
      render();
      toast('OCR 완료 — 채권자 ' + sum.addedCreditors + '행 추가' + (sum.skippedDuplicates ? ' · 중복 ' + sum.skippedDuplicates + '행 제외' : '') + ' · 원본 확인 필요');
    } catch (err) {
      ocrBusy = false; ocrProg = null;
      if (myEpoch !== epoch) { if (cur === 'real' && real) render(); return; }
      real.ocrError = (err && err.message) || String(err);
      render();
      toast('OCR 오류: ' + real.ocrError);
    }
  }

  function cancelOcr() {
    if (!ocrBusy) return;
    epoch++;              // 실행 중인 OCR 루프가 isCancelled()=true 로 멈춘다 (곧 풀려서 결과를 버림)
    toast('OCR을 중지합니다…');
  }

  /* ═══════════════ CSV 표 ═══════════════ */
  function renderCsvSample(c) {
    $('#csvHead').innerHTML = '<tr>' +
      '<th class="c">번호</th><th>채권자명</th><th>채권의 원인</th>' +
      '<th class="num">원금</th><th class="num">이자</th><th class="num">합계</th>' +
      '<th>담보</th><th class="num">월 변제예정액</th></tr>';
    $('#csvBody').innerHTML = c.creditors.map(function (cr, i) {
      var tag = cr.kind === 'secured'
        ? '<span class="tag sec" title="' + esc(cr.security) + '">별제권부</span>'
        : '<span class="tag unsec" title="' + esc(cr.security) + '">무담보</span>';
      return '<tr>' +
        '<td class="c">' + (i + 1) + '</td>' +
        '<td class="name">' + esc(cr.name) + '</td>' +
        '<td class="cause">' + esc(cr.cause) + '</td>' +
        '<td class="num">' + fmt(cr.principal) + '</td>' +
        '<td class="num">' + fmt(cr.interest) + '</td>' +
        '<td class="num"><b>' + fmt(cr.principal + cr.interest) + '</b></td>' +
        '<td>' + tag + '</td>' +
        '<td class="num">' + fmt(c.allocs[i]) + '</td>' +
        '</tr>';
    }).join('');
    var sumAlloc = sum(c.allocs);
    $('#csvFoot').innerHTML = '<tr>' +
      '<td class="c">합계</td><td>' + c.creditors.length + '행</td><td class="cause">원금 + 이자 = 채권현재액</td>' +
      '<td class="num">' + fmt(c.totalPrincipal) + '</td><td class="num">' + fmt(c.totalInterest) + '</td><td class="num">' + fmt(c.totalClaim) + '</td>' +
      '<td>담보부 ' + fmt(c.securedClaim) + '</td><td class="num">' + fmt(sumAlloc) + '</td></tr>';
    $('#csvSummary').textContent = c.creditors.length + '행 · 원금 ' + fmt(c.totalPrincipal) + '원 + 이자 ' + fmt(c.totalInterest) + '원 = ' + fmt(c.totalClaim) + '원 · 월 변제예정액 합계 ' + fmt(sumAlloc) + '원';
    $('#emptyCred').hidden = true;
    var ocrNoteEl0 = $('#ocrCsvNote'); if (ocrNoteEl0) { ocrNoteEl0.hidden = true; ocrNoteEl0.innerHTML = ''; }
  }

  function renderCsvReal(c) {
    var allocByIdx = {};
    c.creditors.forEach(function (cr, k) { if (cr._idx != null) allocByIdx[cr._idx] = c.allocs[k]; });
    $('#csvHead').innerHTML = '<tr>' +
      '<th class="c">번호</th><th>채권자명</th><th>채권의 원인</th>' +
      '<th class="num">원금</th><th class="num">이자</th><th class="num">합계</th>' +
      '<th>담보</th><th class="num">월 변제예정액</th><th class="c">삭제</th></tr>';
    var ocrRowCount = 0;
    var rows = real.creditors.map(function (cr, i) {
      var total = (cr.principal || 0) + (cr.interest || 0);
      var isOcr = !!cr.ocr;
      if (isOcr) ocrRowCount++;
      var badge = isOcr ? '<span class="ocr-badge" title="스캔본 OCR 인식값 — 원본 눈으로 확인 (0↔8, 1↔7 주의)">OCR</span>' : '';
      var amtCls = isOcr ? ' ocr-amt' : '';
      return '<tr data-row="' + i + '"' + (isOcr ? ' class="ocr-row"' : '') + '>' +
        '<td class="c">' + (i + 1) + '</td>' +
        '<td><div class="name-wrap">' + badge + '<input class="cell-input name" data-csv-field="name" data-idx="' + i + '" value="' + esc(cr.name || '') + '" placeholder="채권자명" aria-label="채권자명"></div></td>' +
        '<td><input class="cell-input cause" data-csv-field="cause" data-idx="' + i + '" value="' + esc(cr.cause || '') + '" placeholder="채권의 원인" aria-label="채권의 원인"></td>' +
        '<td class="num"><input class="cell-input num' + amtCls + '" inputmode="numeric" data-csv-field="principal" data-idx="' + i + '" value="' + fmt(cr.principal || 0) + '" aria-label="원금"></td>' +
        '<td class="num"><input class="cell-input num' + amtCls + '" inputmode="numeric" data-csv-field="interest" data-idx="' + i + '" value="' + fmt(cr.interest || 0) + '" aria-label="이자"></td>' +
        '<td class="num"><b>' + fmt(total) + '</b>' + (isOcr ? '<span class="ocr-badge sm" title="원본 눈으로 확인 (0↔8, 1↔7 주의)">OCR</span>' : '') + '</td>' +
        '<td><select class="cell-select" data-csv-field="kind" data-idx="' + i + '" aria-label="담보"><option value="unsecured"' + (cr.kind === 'secured' ? '' : ' selected') + '>무담보</option><option value="secured"' + (cr.kind === 'secured' ? ' selected' : '') + '>별제권부</option></select></td>' +
        '<td class="num">' + fmt(allocByIdx[i] || 0) + '</td>' +
        '<td class="c"><button type="button" class="row-del" data-del-creditor="' + i + '" aria-label="' + i + '번 채권자 삭제">×</button></td>' +
        '</tr>';
    }).join('');
    $('#csvBody').innerHTML = rows;
    $('#emptyCred').hidden = real.creditors.length > 0;
    var ocrNoteEl = $('#ocrCsvNote');
    if (ocrNoteEl) {
      if (ocrRowCount > 0) {
        ocrNoteEl.hidden = false;
        ocrNoteEl.innerHTML = '⚠ 노란 <b>OCR</b> 배지 행(' + ocrRowCount + '행)은 스캔본에서 자동 인식한 값입니다 — 원본을 눈으로 확인하세요 (0↔8, 1↔7 주의). 담보(별제권부) 여부는 OCR로 확정하지 않았습니다.';
      } else { ocrNoteEl.hidden = true; ocrNoteEl.innerHTML = ''; }
    }
    var sumAlloc = sum(c.allocs);
    $('#csvFoot').innerHTML = '<tr>' +
      '<td class="c">합계</td><td>' + c.creditors.length + '행</td><td class="cause">원금 + 이자 = 채권현재액</td>' +
      '<td class="num">' + fmt(c.totalPrincipal) + '</td><td class="num">' + fmt(c.totalInterest) + '</td><td class="num">' + fmt(c.totalClaim) + '</td>' +
      '<td>담보부 ' + fmt(c.securedClaim) + '</td><td class="num">' + fmt(sumAlloc) + '</td><td></td></tr>';
    $('#csvSummary').textContent = c.creditors.length + '행 · 원금 ' + fmt(c.totalPrincipal) + '원 + 이자 ' + fmt(c.totalInterest) + '원 = ' + fmt(c.totalClaim) + '원 · 월 변제예정액 합계 ' + fmt(sumAlloc) + '원 · 칸을 눌러 직접 고칠 수 있습니다';
  }

  /* ═══════════════ CSV 다운로드 ═══════════════ */
  var CSV_DETAIL_HEADER = ['번호', '채권자명', '채권의 원인', '원금', '이자', '합계', '산정기준일', '이자 기산일', '담보/압류 비고', '부속서류(별제권부)', '비고', '주소 및 연락처', '월 변제예정액'];
  var CSV_LF_HEADER = ['체크(기본값 F)', '구분', '채권자목록번호', '구분번호', '채권자명', '인격구분', '도로명주소1(도로명 건물번호까지)', '도로명주소2(상세주소)', '우편번호', '휴대전화번호', '전화번호', '팩스번호', '이메일'];

  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsvDetail(c) {
    var rows = [CSV_DETAIL_HEADER];
    c.creditors.forEach(function (cr, i) {
      rows.push([i + 1, cr.name, cr.cause || '', cr.principal, cr.interest, cr.principal + cr.interest,
        cr.basisDate || '', cr.intDate || '', cr.security || (cr.kind === 'secured' ? '별제권부' : '무담보'), cr.attach || '',
        cr.note || '', cr.contact || '', c.allocs[i]]);
    });
    rows.push(['합계', c.creditors.length + '행', '', c.totalPrincipal, c.totalInterest, c.totalClaim, '', '',
      '담보부 ' + fmt(c.securedClaim) + ' / 무담보 ' + fmt(c.unsecuredClaim), '', '', '', sum(c.allocs)]);
    return '\uFEFF' + rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
  }
  function phoneOf(cr) {
    if (cr.phone) return cr.phone;
    var m = String(cr.contact || '').match(/(\d{2,4}-\d{3,4}-\d{4}|1\d{3}-\d{4})/);
    return m ? m[1] : '';
  }
  function isCorpName(name) {
    return /(은행|카드|캐피탈|조합|농협|수협|신협|새마을금고|보험|생명|화재|금융|저축|대부|주식회사|\(주\)|㈜|증권|페이|뱅크|리드코프)/.test(name || '');
  }
  function buildCsvLf(c) {
    var rows = [CSV_LF_HEADER];
    c.creditors.forEach(function (cr, i) {
      var addr = cr.address || '';
      var addr1 = addr, addr2 = '';
      var ci = addr.lastIndexOf(',');
      if (ci > 8) { addr2 = addr.slice(ci + 1).trim(); addr1 = addr.slice(0, ci).trim(); }
      rows.push(['F', '채권자', i + 1, '', cr.name, isCorpName(cr.name) ? '법인' : '개인', addr1, addr2, '', '', phoneOf(cr), '', '']);
    });
    return '\uFEFF' + rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
  }
  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/csv') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function downloadCsvLf() {
    if (!lastCalc) return;
    var name = lastCalc.real ? '리걸프렌즈_채권자목록.csv' : (T.SAMPLES[cur].lfName + '.csv');
    downloadText(name, buildCsvLf(lastCalc), 'text/csv');
    toast('리걸프렌즈 CSV 다운로드 — ' + name + ' (' + lastCalc.creditors.length + '행)');
  }
  function downloadCsvDetail() {
    if (!lastCalc) return;
    var name = lastCalc.real ? '채권자목록_상세.csv' : (T.SAMPLES[cur].csvName + '.csv');
    downloadText(name, buildCsvDetail(lastCalc), 'text/csv');
    toast('상세 CSV 다운로드 — ' + name + ' (' + lastCalc.creditors.length + '행)');
  }

  /* ═══════════════ 복사 ═══════════════ */
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }
  function copyText(text, okMsg) {
    function finish() { toast(okMsg); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { finish(); return true; })
        .catch(function () {
          try { legacyCopy(text); finish(); return true; }
          catch (e) { toast('복사에 실패했습니다 — 길게 눌러 직접 복사해 주세요'); return false; }
        });
    }
    try { legacyCopy(text); finish(); return Promise.resolve(true); }
    catch (e) { toast('복사에 실패했습니다 — 길게 눌러 직접 복사해 주세요'); return Promise.resolve(false); }
  }
  function buildAllText(c) {
    var title = c.real ? '[THE L 사건초안 생성기 v3 · 실전 분석 결과]' : '[THE L 사건초안 생성기 v3 · ' + T.SAMPLES[cur].title + ' · 가상 예시 데이터]';
    var depNum = Math.round(c.dep * 10) / 10;
    var lines = [];
    lines.push(title);
    lines.push('관할법원: ' + c.court);
    lines.push('소득구분: ' + c.incomeType);
    lines.push('월 평균 수입: ' + fmt(c.income) + '원');
    lines.push('부양가족 수: ' + depNum + '인');
    lines.push('기준중위소득(2026년): ' + fmt(c.median) + '원');
    lines.push('생계비 비율: ' + c.ratio + '%');
    lines.push('인정 생계비: ' + fmt(c.living) + '원');
    lines.push('추가생계비: ' + fmt(c.extra) + '원');
    lines.push('월 변제금(월 가용소득): ' + fmt(c.monthly) + '원');
    lines.push('변제 횟수: ' + c.term + '회' + (c.lastPay < c.monthly ? ' (마지막 회차 ' + fmt(c.lastPay) + '원)' : ''));
    lines.push('총 변제예정액: ' + fmt(c.total) + '원');
    lines.push('현재가치: ' + fmt(c.pv) + '원 (첫 3회 적립 + 연 5% 할인)');
    lines.push('변제율: ' + c.rateStr + '% (무담보 원금 ' + fmt(c.unsecuredPrincipalBase) + '원 기준)');
    lines.push('청산가치: ' + fmt(c.liq) + '원');
    lines.push('총 채권액: ' + fmt(c.totalClaim) + '원 (담보부 ' + fmt(c.securedClaim) + '원 / 무담보 ' + fmt(c.unsecuredClaim) + '원)');
    lines.push('※ 청산가치 보장: ' + (c.ok ? '충족 (현재가치 ≥ 청산가치)' : '미달 — ' + fmt(c.liq - c.pv) + '원 부족'));
    lines.push('※ 리걸프렌즈 고정값: 진술서 서술 0자 · 신청서류 체크 0/21 (100건 모두 동일)');
    if (c.real && real && real.ocr && real.ocr.done) lines.push('※ 스캔본 무료 OCR ' + real.ocr.pagesRead + '쪽 읽음 — OCR 배지 행은 원본 눈으로 확인 (0↔8, 1↔7 주의)');
    return lines.join('\n');
  }

  /* ═══════════════ 업로드 / 실전 요약 ═══════════════ */
  function showProgress(p) {
    var w = $('#progressWrap');
    w.hidden = false;
    $('#progressLabel').textContent = p.label + (p.current ? ' — ' + p.current : '');
    $('#progressPct').textContent = Math.round(p.pct || 0) + '%';
    $('#progressFill').style.width = Math.max(2, Math.round(p.pct || 0)) + '%';
  }
  function hideProgress() { $('#progressWrap').hidden = true; }

  function renderUploadPanel() {
    var sumEl = $('#realSummary');
    if (!real) {
      sumEl.hidden = true; sumEl.innerHTML = '';
      $('#fileList').hidden = true; $('#fileList').innerHTML = '';
      return;
    }
    var s = real.summary;
    sumEl.hidden = false;
    sumEl.innerHTML =
      '<div class="sum-main">PDF <b>' + s.pdfCount + '개</b> 분석 · 글자 판독 <b>' + s.textCount + '개</b> · 스캔본 <b class="warn-t">' + s.scanCount + '개</b>' +
      (s.skippedMerged ? ' · 통합본 ' + s.skippedMerged + '개 건너뜀' : '') + (s.dupes ? ' · 중복 ' + s.dupes + '개 제외' : '') +
      (s.otherCount ? ' · 기타 파일 ' + s.otherCount + '개' : '') + '</div>' +
      '<div class="sum-sub">채권자 <b>' + real.creditors.length + '명</b> · 소득 후보 <b>' + real.incomeCandidates.length + '개</b> · 보험 <b>' +
      (real.insurance.contracts ? real.insurance.contracts + '건' : (real.insurance.refund != null ? '1건' : '0')) + '</b> · 재산 후보 <b>' + real.assets.length + '개</b> · 총 ' + s.totalPages + '쪽' + (real.totalBytes ? ' · ' + fmtBytes(real.totalBytes) : '') + '</div>' +
      '<div class="sum-actions"><button type="button" id="toggleFiles">' + (fileListOpen ? '파일별 결과 접기' : '파일별 결과 보기 (' + real.files.length + ')') + '</button><button type="button" id="clearReal">분석 결과 지우기</button></div>';
    if (!fileListOpen) { $('#fileList').hidden = true; }
    else renderFileList();
  }

  function renderFileList() {
    if (!real) return;
    var files = real.files.slice().sort(function (a, b) { return (b.isScan ? 1 : 0) - (a.isScan ? 1 : 0); });
    var html = files.map(function (f) {
      var ocrMeta = '';
      if (f.isScan && real.ocr && real.ocr.done) {
        var od = (real.ocr.docs || []).filter(function (d) { return d.name === f.name; })[0];
        if (od && od.pagesRead > 0) ocrMeta = ' · OCR ' + od.pagesRead + '쪽 읽음';
      }
      var meta = (T.CAT_LABEL[f.category] || '기타') + ' · ' + (f.pages ? f.pages + '쪽' : '쪽수 미확인') + (f.isScan ? ' · 스캔본(글자 없음)' : ' · 글자 ' + fmt(f.chars || 0) + '자') + ocrMeta + (f.zipName ? ' · ' + f.zipName : '');
      var notes = (f.notes && f.notes.length) ? '<div class="file-notes">' + esc(f.notes.join(' · ')) + '</div>' : '';
      return '<div class="file-item">' +
        '<span class="file-ico pdf" aria-hidden="true">PDF</span>' +
        '<div class="file-body"><div class="file-name" title="' + esc(f.name) + '">' + esc(f.name) + '</div>' +
        '<div class="file-meta">' + esc(meta) + '</div>' + notes + '</div>' +
        '<span class="file-status ' + (f.isScan ? 'scan' : 'ok') + '">' + (f.isScan ? '스캔본' : '판독') + '</span>' +
        '</div>';
    }).join('');
    if (real.notes && real.notes.length) {
      html += '<div class="file-notes" style="padding:2px 4px">※ ' + esc(real.notes.join(' · ')) + '</div>';
    }
    var list = $('#fileList');
    list.hidden = false;
    list.innerHTML = html;
  }

  function updateUploadNotice() {
    var n = $('#uploadNotice');
    if (real && cur !== 'real') {
      n.hidden = false;
      n.innerHTML = '<span>실전 분석 결과가 준비되어 있습니다 — <b>채권자 ' + real.creditors.length + '명 · 스캔본 ' + real.summary.scanCount + '개</b></span><button type="button" id="goReal">실전 결과 보기</button>';
    } else {
      n.hidden = true; n.innerHTML = '';
    }
  }

  function syncSampleButtons() {
    $$('.sample-btn').forEach(function (b) {
      var on = b.dataset.sample === cur;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#sampleMini button').forEach(function (b) { b.classList.toggle('active', b.dataset.sample === cur); });
  }

  function switchSample(id) {
    if (id === 'real') {
      if (!real) { toast('먼저 고객 서류를 넣어 주세요'); return; }
      cur = 'real';
    } else {
      if (!T.SAMPLES[id]) return;
      cur = id;
      resetSampleState(id);
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function loadRealModel(model) {
    real = model;
    realState = initRealState(model);
    fileListOpen = false;
    ocrBusy = false; ocrProg = null;
    cur = 'real';
    $('#sampleReal').hidden = false;
    $('#miniReal').hidden = false;
    $('#sampleRealSub').textContent = 'PDF ' + model.summary.pdfCount + '개 · 채권자 ' + model.creditors.length + '명 · 스캔본 ' + model.summary.scanCount + '개';
    renderUploadPanel();
    syncSampleButtons();
  }

  function clearReal() {
    epoch++;
    real = null; realState = null; lastCalc = null; fileListOpen = false;
    ocrBusy = false; ocrProg = null;
    $('#realSummary').hidden = true; $('#realSummary').innerHTML = '';
    $('#fileList').hidden = true; $('#fileList').innerHTML = '';
    $('#sampleReal').hidden = true; $('#miniReal').hidden = true;
    if (cur === 'real') { cur = 'A'; resetSampleState('A'); }
    render();
    toast('분석 결과를 지웠습니다 — 파일 내용은 남아 있지 않습니다');
  }

  /* ═══════════════ 파일 분석 실행 ═══════════════ */
  async function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if (busy) { toast('이미 분석 중입니다 — 잠시만 기다려 주세요'); return; }
    if (ocrBusy) { toast('스캔본 OCR 중입니다 — 끝나거나 중지한 뒤 다시 올려 주세요'); return; }
    busy = true;
    var myEpoch = epoch;
    $('#dropzone').classList.remove('is-drag');
    showProgress({ label: '서류를 준비하는 중…', pct: 2 });
    try {
      var model = await T.analyzeFiles(files, showProgress);
      if (myEpoch !== epoch) return; // 그사이 잠금/지우기 됨 → 버림
      loadRealModel(model);
      render();
      toast('분석 완료 — 채권자 ' + model.creditors.length + '명 · 스캔본 ' + model.summary.scanCount + '개');
    } catch (err) {
      console.error(err);
      toast('분석 중 오류: ' + (err && err.message || err));
    } finally {
      busy = false;
      hideProgress();
    }
  }

  /* ═══════════════ 이벤트 ═══════════════ */
  function bindEvents() {
    // ── PIN 잠금 ──
    $('#lockPad').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lk]');
      if (!b) return;
      var k = b.dataset.lk;
      if (k === 'bs') { lockDigits = lockDigits.slice(0, -1); lockPaint(''); }
      else if (k === 'ok') { tryUnlock(); }
      else if (/^\d$/.test(k) && lockDigits.length < 4) { lockDigits += k; lockPaint(''); }
    });
    document.addEventListener('keydown', function (e) {
      if (document.body.classList.contains('locking')) {
        if (/^\d$/.test(e.key) && lockDigits.length < 4) { lockDigits += e.key; lockPaint(''); e.preventDefault(); }
        else if (e.key === 'Backspace') { lockDigits = lockDigits.slice(0, -1); lockPaint(''); e.preventDefault(); }
        else if (e.key === 'Enter') { tryUnlock(); e.preventDefault(); }
      }
    });
    $('#lockBtn').addEventListener('click', lockNow);

    // ── 샘플 전환 ──
    $$('.sample-btn').forEach(function (b) { b.addEventListener('click', function () { switchSample(b.dataset.sample); }); });
    $('#sampleMini').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-sample]');
      if (b) switchSample(b.dataset.sample);
    });

    // ── 샘플 계산 기준 프리셋 ──
    $('#presetSwitch').addEventListener('click', function (e) {
      var btn = e.target.closest('.seg');
      if (!btn || cur === 'real') return;
      var pid = btn.dataset.preset;
      var smp = T.SAMPLES[cur];
      var target = smp.presets[pid];
      if (!target) return;
      Object.keys(target).forEach(function (k) {
        if (String(sampleStates[cur][k]) !== String(target[k])) {
          sampleStates[cur][k] = target[k];
          sampleConfirmed[cur][k] = false;
        }
      });
      delete sampleStates[cur].lastPay;
      render();
    });

    // ── 빨간딱지 (샘플 + 실전 공통 위임) ──
    var grid = $('#flagGrid');
    grid.addEventListener('click', function (e) {
      if (cur === 'real') {
        if (e.target.closest('#ocrStart')) { startOcr(); return; }
        if (e.target.closest('#ocrCancel')) { cancelOcr(); return; }
        var inc = e.target.closest('[data-income-key]');
        if (inc) {
          realState.incomeKey = inc.dataset.incomeKey; realState.customIncome = 0;
          realState.lastPay = null; realState.confirmed.income = false; render(); return;
        }
        var applyInc = e.target.closest('[data-act="applyIncomeCustom"]');
        if (applyInc) {
          var iv = num($('#incomeCustomInput') ? $('#incomeCustomInput').value : 0);
          if (!(iv > 0)) { toast('월수입을 입력해 주세요'); return; }
          realState.incomeKey = 'custom'; realState.customIncome = iv;
          realState.lastPay = null; realState.confirmed.income = false; render(); return;
        }
        var ct = e.target.closest('[data-court]');
        if (ct) { realState.court = ct.dataset.court; realState.confirmed.court = false; render(); return; }
        var ex = e.target.closest('[data-ins-exempt]');
        if (ex) { realState.insExempt = num(ex.dataset.insExempt); realState.confirmed.insurance = false; render(); return; }
        var dd = e.target.closest('[data-ins-deduct]');
        if (dd) { realState.insDeduct = dd.dataset.insDeduct === '1'; realState.confirmed.insurance = false; render(); return; }
        return;
      }
      // 샘플
      var btn = e.target.closest('.flag-opt');
      if (!btn) return;
      var key = btn.dataset.flag, val = btn.dataset.val;
      if (String(sampleStates[cur][key]) === val) return;
      sampleStates[cur][key] = val;
      delete sampleStates[cur].lastPay;
      sampleConfirmed[cur][key] = false;
      render();
    });
    grid.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('input[data-confirm]')) {
        var key = t.dataset.confirm;
        if (cur === 'real' && realState) realState.confirmed[key] = t.checked;
        else sampleConfirmed[cur][key] = t.checked;
        var card = t.closest('.flag-card');
        if (card) {
          card.classList.toggle('is-confirmed', t.checked);
          var idx = $$('#flagGrid .flag-card').indexOf(card);
          var badge = card.querySelector('.flag-badge');
          if (badge) badge.textContent = t.checked ? '확인 완료' : '확인 ' + (idx + 1);
        }
        updateFlagCount();
        return;
      }
      if (cur !== 'real' || !realState) return;
      if (t.id === 'incomeTypeSelect') { realState.incomeType = t.value; render(); return; }
      if (t.id === 'courtSelect') { realState.court = t.value; realState.confirmed.court = false; render(); return; }
      if (t.id === 'insGrossInput') { realState.insGross = Math.max(0, num(t.value)); realState.confirmed.insurance = false; render(); return; }
      if (t.id === 'insLoanInput') { realState.insLoan = Math.max(0, num(t.value)); realState.confirmed.insurance = false; render(); return; }
      if (t.matches('input[data-asset-include]')) {
        realState.assetInclude[t.dataset.assetInclude] = t.checked; realState.confirmed.assets = false; render(); return;
      }
      if (t.matches('input[data-asset-amount]')) {
        realState.assetAmounts[t.dataset.assetAmount] = Math.max(0, num(t.value)); realState.confirmed.assets = false; render(); return;
      }
    });
    grid.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.id === 'incomeCustomInput') {
        e.preventDefault();
        var b = grid.querySelector('[data-act="applyIncomeCustom"]');
        if (b) b.click();
      }
    });

    // ── 실전 계산 기준 조정 ──
    $('#depSeg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-dep]');
      if (!b || cur !== 'real' || !realState) return;
      realState.dep = b.dataset.dep; realState.lastPay = null; render();
    });
    $('#ratioRange').addEventListener('input', function (e) {
      if (cur !== 'real' || !realState) return;
      realState.ratio = parseInt(e.target.value, 10); realState.lastPay = null; render();
    });
    $('#ratioQuick').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-ratio]');
      if (!b || cur !== 'real' || !realState) return;
      realState.ratio = parseInt(b.dataset.ratio, 10); realState.lastPay = null; render();
    });
    $('#termRange').addEventListener('input', function (e) {
      if (cur !== 'real' || !realState) return;
      realState.term = parseInt(e.target.value, 10); realState.lastPay = null; render();
    });
    $('#termQuick').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-term]');
      if (!b || cur !== 'real' || !realState) return;
      realState.term = parseInt(b.dataset.term, 10); realState.lastPay = null; render();
    });
    $('#extraInput').addEventListener('input', function (e) {
      if (cur !== 'real' || !realState) return;
      realState.extra = Math.max(0, num(e.target.value)); realState.lastPay = null; render();
    });
    $('#resetBasicReal').addEventListener('click', function () {
      if (cur !== 'real' || !realState) return;
      realState.dep = '1'; realState.ratio = 60; realState.term = 36; realState.extra = 0; realState.lastPay = null;
      realState.confirmed = {};
      render();
      toast('기본값으로 되돌렸습니다 — 부양 1명 · 60% · 36회');
    });

    // ── 원금 100% 회차 맞춤 ──
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act="applyTerm"]');
      if (!b || !lastCalc || !lastCalc.suggest) return;
      var s = lastCalc.suggest;
      if (cur === 'real' && realState) {
        realState.term = s.term; realState.lastPay = s.lastPay;
      } else if (T.SAMPLES[cur]) {
        sampleStates[cur].term = String(s.term);
        sampleStates[cur].lastPay = s.lastPay;
      }
      render();
      toast(s.term + '회차 · 마지막 회차 ' + fmt(s.lastPay) + '원으로 맞췄습니다');
    });

    // ── 입력값 표 복사 ──
    $('.values-card').addEventListener('click', function (e) {
      var b = e.target.closest('.copy-btn');
      if (!b) return;
      var txt = b.dataset.copy, label = b.dataset.label;
      copyText(txt, '‘' + label + '’ 복사됨').then(function (ok) {
        if (!ok) return;
        b.classList.add('done'); b.textContent = '복사됨';
        setTimeout(function () { b.classList.remove('done'); b.textContent = '복사'; }, 1200);
      });
    });
    $('#copyAll').addEventListener('click', function () {
      if (!lastCalc) return;
      copyText(buildAllText(lastCalc), '리걸프렌즈 입력값 전체가 복사되었습니다');
    });

    // ── CSV 다운로드 ──
    $('#csvDownload').addEventListener('click', downloadCsvLf);
    $('#csvDetailDownload').addEventListener('click', downloadCsvDetail);

    // ── 실전 채권자 표 편집 ──
    $('#addCreditor').addEventListener('click', function () {
      if (cur !== 'real' || !real) return;
      real.creditors.push({
        no: String(real.creditors.length + 1), name: '', cause: '', principal: 0, interest: 0,
        basisDate: '', intDate: '', security: '무담보', attach: '', note: '', contact: '', address: '', phone: '',
        kind: 'unsecured', unsecuredBase: 0, source: '직접 입력', confidence: '직접 입력'
      });
      render();
      var inputs = $$('#csvBody input[data-csv-field="name"]');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    $('#csvBody').addEventListener('change', function (e) {
      if (cur !== 'real' || !real) return;
      var t = e.target;
      if (t.matches('[data-csv-field]')) {
        var idx = parseInt(t.dataset.idx, 10);
        var field = t.dataset.csvField;
        var cr = real.creditors[idx];
        if (!cr) return;
        if (field === 'principal' || field === 'interest') cr[field] = Math.max(0, num(t.value));
        else if (field === 'kind') {
          cr.kind = t.value === 'secured' ? 'secured' : 'unsecured';
          cr.security = cr.kind === 'secured' ? '별제권부' : '무담보';
          cr.attach = cr.kind === 'secured' ? '○' : '';
          cr.securedAmount = cr.kind === 'secured' ? null : undefined;
          cr.unsecuredBase = cr.kind === 'secured' ? 0 : cr.principal;
        } else cr[field] = t.value;
        render();
      }
    });
    $('#csvBody').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del-creditor]');
      if (!del || cur !== 'real' || !real) return;
      var idx = parseInt(del.dataset.delCreditor, 10);
      if (isNaN(idx)) return;
      real.creditors.splice(idx, 1);
      render();
      toast('채권자 1행을 삭제했습니다');
    });

    // ── 업로드 ──
    var dz = $('#dropzone');
    var fileInput = $('#fileInput');
    dz.addEventListener('click', function () { if (!busy) fileInput.click(); });
    dz.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && !busy) { e.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', async function (e) {
      await handleFiles(e.target.files);
      fileInput.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); dz.classList.add('is-drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); dz.classList.remove('is-drag'); });
    });
    dz.addEventListener('drop', async function (e) {
      var fs = e.dataTransfer && e.dataTransfer.files;
      if (fs && fs.length) await handleFiles(fs);
    });
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) { e.preventDefault(); });

    // ── 실전 요약 버튼 ──
    $('#realSummary').addEventListener('click', function (e) {
      if (e.target.closest('#toggleFiles')) {
        fileListOpen = !fileListOpen;
        renderUploadPanel();
      } else if (e.target.closest('#clearReal')) {
        clearReal();
      }
    });
    $('#uploadNotice').addEventListener('click', function (e) {
      if (e.target.closest('#goReal')) switchSample('real');
    });

    // ── 실전 CSV 다운로드 버튼 토스트 (호환) ──
    window.addEventListener('pagehide', function () {
      // 메모리 정리 — 파일 내용은 저장하지 않는다
      real = null; realState = null;
    });
  }

  /* ═══════════════ 렌더 ═══════════════ */
  function render() {
    if (cur === 'real' && real) renderReal();
    else {
      if (cur === 'real') cur = 'A';
      renderSample();
    }
  }

  /* ═══════════════ 시작 ═══════════════ */
  function boot() {
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href;
    }
    bindEvents();
    lockPaint('');
    var unlocked = false;
    try { unlocked = sessionStorage.getItem('thelDraftUnlocked') === '1'; } catch (e) {}
    if (unlocked) unlock();
    syncSampleButtons();
    render();
  }
  boot();
})();

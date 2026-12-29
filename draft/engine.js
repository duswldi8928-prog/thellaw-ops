/* THE L 사건초안 생성기 v2 — 계산 엔진 + 가상 샘플 데이터 (실제 고객 정보 없음)
 * 기준: 더엘 송무팀 완료 100건 공식표 (2026-12-28)
 *  - 인정 생계비 = 2026 기준중위소득 × 생계비 비율(%) + 추가생계비       (100/100)
 *  - 월 변제금   = 월 평균수입 − 인정 생계비                              (97/100, 예외는 회생위원 보수 3건)
 *  - 총 변제금   = 월 변제금 × 회차 (마지막 회차 조정 가능)               (89/100 + 11건 마지막 회차 조정)
 *  - 현재가치    = 첫 3회 적립(할인 없음) + 나머지 회차 연 5% 월복리 할인 → 청산가치 보장 비교
 *  - 보험 압류금지 250만(52건) / 150만(25건), 보험계약대출 공제 2건뿐
 *  - 진술서 서술 0자 · 신청서류 체크 0/21 (100/100)
 */
(function (root) {
  'use strict';
  var T = root.THEL = root.THEL || {};

  /* 2026년 기준중위소득 (보건복지부 고시 제2025-135호) — 가구원 수(소수점은 선형 보간) */
  var MEDIAN_2026 = { 1: 2564238, 2: 4199292, 3: 5359036, 4: 6494738, 5: 7558719, 6: 8555952, 7: 9515150 };
  T.MEDIAN_2026 = MEDIAN_2026;
  T.medianIncome = function (n) {
    var lo = Math.floor(n), hi = Math.ceil(n);
    if (!MEDIAN_2026[lo]) return 0;
    if (lo === hi) return MEDIAN_2026[lo];
    if (!MEDIAN_2026[hi]) return MEDIAN_2026[lo];
    return Math.round(MEDIAN_2026[lo] + (MEDIAN_2026[hi] - MEDIAN_2026[lo]) * (n - lo));
  };

  /* 최대잔여법 배분 (합계 = monthly 정확히 일치) */
  T.allocate = function (monthly, weights) {
    var sumW = weights.reduce(function (a, b) { return a + (b || 0); }, 0);
    if (!(sumW > 0) || !(monthly > 0)) return weights.map(function () { return 0; });
    var raw = weights.map(function (w) { return monthly * (w || 0) / sumW; });
    var floors = raw.map(function (x) { return Math.floor(x); });
    var rem = monthly - floors.reduce(function (a, b) { return a + b; }, 0);
    var order = raw.map(function (r, i) { return { i: i, frac: r - floors[i] }; })
      .sort(function (a, b) { return b.frac - a.frac || a.i - b.i; });
    var out = floors.slice();
    for (var k = 0; k < rem; k++) out[order[k % order.length].i] += 1;
    return out;
  };

  /* 현재가치 — 첫 3회 적립(할인 없음) + 나머지 회차 연 5% 월복리 할인 (기말)
   * 실전 검산: 월 2,378,124 × 36회 → 80,313,993원 (실제 사건값 일치) */
  T.PV_ANNUAL_RATE = 0.05;
  T.presentValue = function (payments) {
    var r = T.PV_ANNUAL_RATE / 12;
    var pv = 0;
    for (var i = 0; i < payments.length; i++) {
      var p = payments[i] || 0;
      var m = i + 1;
      if (m <= 3) pv += p;
      else pv += p / Math.pow(1 + r, m - 3);
    }
    return Math.round(pv);
  };

  /* 원금 100% 변제 최단 회차 제안 (100건 관행 최소 19회 · 최대 60회)
   * 반환: {term, lastPay, total} 또는 null(60회로도 미달) */
  T.suggestTerm = function (monthly, principalBase, maxTerm) {
    maxTerm = maxTerm || 60;
    if (!(monthly > 0) || !(principalBase > 0)) return null;
    for (var n = 19; n <= maxTerm; n++) {
      if (monthly * n >= principalBase) {
        var last = principalBase - monthly * (n - 1);
        if (last <= 0) last = monthly;
        if (last > monthly) last = monthly;
        return { term: n, lastPay: last, total: monthly * (n - 1) + last };
      }
    }
    return null;
  };

  /* 공통 계산 코어
   * p = { income, dep, ratio, extra, term, lastPay, creditors, assets:{liq, lines} } */
  T.calcCore = function (p) {
    var dep = parseFloat(p.dep) || 1;
    var ratio = Math.max(0, Math.min(100, parseFloat(p.ratio) || 0));
    var median = T.medianIncome(dep);
    var living = Math.round(median * ratio / 100);
    var extra = Math.max(0, Math.round(p.extra || 0));
    var income = Math.max(0, Math.round(p.income || 0));
    var monthly = Math.max(0, income - living - extra);
    var term = Math.max(1, Math.min(120, Math.round(p.term || 36)));

    var payments = [];
    for (var i = 0; i < term; i++) payments.push(monthly);
    var lastPay = monthly;
    if (p.lastPay != null && p.lastPay >= 0 && p.lastPay <= monthly) {
      payments[term - 1] = Math.round(p.lastPay);
      lastPay = Math.round(p.lastPay);
    }
    var total = payments.reduce(function (a, b) { return a + b; }, 0);
    var pv = T.presentValue(payments);

    var creds = (p.creditors || []).filter(function (c) { return c && (c.name || c.principal || c.interest); });
    var totalPrincipal = 0, totalInterest = 0, securedClaim = 0, unsecuredPrincipalBase = 0;
    creds.forEach(function (c) {
      var pr = Math.max(0, Math.round(c.principal || 0));
      var it = Math.max(0, Math.round(c.interest || 0));
      totalPrincipal += pr;
      totalInterest += it;
      if (c.kind === 'secured') {
        var sa = (c.securedAmount != null) ? c.securedAmount : (pr + it);
        securedClaim += Math.max(0, Math.round(sa));
        unsecuredPrincipalBase += Math.max(0, Math.round(c.unsecuredBase || 0));
      } else {
        unsecuredPrincipalBase += pr;
      }
    });
    var totalClaim = totalPrincipal + totalInterest;
    var unsecuredClaim = Math.max(0, totalClaim - securedClaim);
    var rate = unsecuredPrincipalBase > 0 ? (total / unsecuredPrincipalBase * 100) : 0;
    var rateStr = rate.toFixed(1);
    var weights = creds.map(function (c) {
      return c.kind === 'secured' ? Math.max(0, Math.round(c.unsecuredBase || 0)) : Math.max(0, Math.round(c.principal || 0));
    });
    var allocs = T.allocate(monthly, weights);

    var liq = Math.max(0, Math.round((p.assets && p.assets.liq) || 0));
    var ok = pv >= liq;

    // 원금 100% 변제 제안
    var sug = T.suggestTerm(monthly, unsecuredPrincipalBase, 60);
    var totalPrincipalAll = totalPrincipal; // 참고용
    var fullRepayNow = unsecuredPrincipalBase > 0 && total >= unsecuredPrincipalBase;

    return {
      dep: dep,
      depValue: (dep === Math.floor(dep) ? String(dep) : String(dep)),
      median: median, ratio: ratio, living: living, extra: extra,
      income: income, monthly: monthly, term: term, lastPay: lastPay, payments: payments,
      total: total, pv: pv, rate: rate, rateStr: rateStr,
      creditors: creds, allocs: allocs, weights: weights,
      totalPrincipal: totalPrincipal, totalInterest: totalInterest, totalClaim: totalClaim,
      securedClaim: securedClaim, unsecuredClaim: unsecuredClaim,
      unsecuredPrincipalBase: unsecuredPrincipalBase,
      liq: liq, ok: ok,
      assets: p.assets || { liq: 0, lines: [] },
      suggest: sug,
      fullRepayNow: fullRepayNow,
      remainingPrincipal: Math.max(0, unsecuredPrincipalBase - total)
    };
  };

  /* ───────────── 가상 예시 데이터 (실제 고객 정보 없음) ───────────── */

  // 샘플 A — 급여소득자형
  var CRED_A_BASE = [
    { no: '1', name: '○○캐피탈(주)', cause: '2025.04.10 자동차담보대출(일반대출)', principal: 7650000, interest: 120000,
      basisDate: '2026-12-15', intDate: '2026-12-16',
      security: '별제권부(자동차 1대, 저당 2025.04.10 1순위, 설정액 8,900,000)', attach: '○',
      note: '별제권 ③ 6,000,000 · ④ 1,770,000 · ⑤ 6,000,000 / 대출계약 2025AB-0001',
      contact: '[송달주소 확인] / 1588-0000', kind: 'secured', securedAmount: 6000000, unsecuredBase: 1770000 },
    { no: '2', name: '주식회사 △△은행', cause: '2024.11.20 신용대출(금융채)', principal: 32400000, interest: 380000,
      basisDate: '2026-12-14', intDate: '2026-12-15',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0001', kind: 'unsecured' },
    { no: '3', name: '□□카드(주)', cause: '2019.03.12 신용카드대금', principal: 48600000, interest: 720000,
      basisDate: '2026-12-14', intDate: '2026-12-15',
      security: '무담보', attach: '', note: '부채증명서 기준일 2026-12-14', contact: '[송달주소 확인] / 1588-0002', kind: 'unsecured' },
    { no: '4', name: '□□카드(주)', cause: '2022.07.05 신용카드대금', principal: 8900000, interest: 95000,
      basisDate: '2026-12-14', intDate: '2026-12-15',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0002', kind: 'unsecured' },
    { no: '5', name: '◇◇저축은행', cause: '2023.02.08 신용대출', principal: 14100000, interest: 160000,
      basisDate: '2026-12-16', intDate: '2026-12-17',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0003', kind: 'unsecured' }
  ];
  var CRED_A_KB = { no: '6', name: 'KB손해보험(주)', cause: '2026.01.15 보험계약대출', principal: 2120000, interest: 0,
    basisDate: '2026-12-17', intDate: '—',
    security: '무담보(보험계약대출)', attach: '', note: '해약환급금 공제 대신 채권자로 등재',
    contact: '[송달주소 확인] / 1588-0004', kind: 'unsecured' };

  // 샘플 B — 영업/고채무형
  var CRED_B_BASE = [
    { no: '1', name: '◇◇은행', cause: '2023.05.12 부동산 담보대출(근저당)', principal: 48000000, interest: 900000,
      basisDate: '2026-12-15', intDate: '2026-12-16',
      security: '별제권부(임야 공유지분 1/2, 근저당 2023.05.12 1순위, 설정액 60,000,000)', attach: '○',
      note: '별제권 ③ 48,900,000 · ④ 0 · ⑤ 48,900,000 / 설정액 60,000,000',
      contact: '[송달주소 확인] / 1588-0010', kind: 'secured', securedAmount: 48900000, unsecuredBase: 0 },
    { no: '2', name: '□□카드(주)', cause: '2018.09.01 신용카드대금', principal: 128400000, interest: 2650000,
      basisDate: '2026-12-14', intDate: '2026-12-15',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0011', kind: 'unsecured' },
    { no: '3', name: '△△캐피탈(주)', cause: '2024.02.19 사업자금대출', principal: 96000000, interest: 1980000,
      basisDate: '2026-12-15', intDate: '2026-12-16',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0012', kind: 'unsecured' },
    { no: '4', name: '◇◇저축은행', cause: '2022.06.30 신용대출', principal: 112500000, interest: 2340000,
      basisDate: '2026-12-16', intDate: '2026-12-17',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0013', kind: 'unsecured' },
    { no: '5', name: '○○신용협동조합', cause: '2021.12.03 신용대출', principal: 76000000, interest: 1230000,
      basisDate: '2026-12-14', intDate: '2026-12-15',
      security: '무담보', attach: '', note: '', contact: '[송달주소 확인] / 1588-0014', kind: 'unsecured' }
  ];

  var SAMPLES = {
    A: {
      id: 'A',
      title: '예시 A · 급여소득자',
      meta: '자녀 2명 · 배우자 동거 · 가상 데이터',
      desc: '수원회생법원 · 월수입 2,760,000원 · 보험 해약환급금·자동차 담보 포함 · 가상 데이터',
      court: '수원회생법원',
      incomeType: '급여소득자',
      income: 2760000,
      extra: 0,
      csvName: '샘플A_채권자목록_예시',
      lfName: '샘플A_리걸프렌즈_채권자목록',
      presets: {
        basic: { dep: '1', term: '36', ins: 'deduct' },
        thel: { dep: '1.5', term: '60', ins: 'deduct' }
      },
      presetTags: { basic: '1인 60% · 36회', thel: '1.5인 59% · 60회' },
      flags: [
        { key: 'dep', title: '부양가족 수',
          desc: '주민등록상 4인 가구(배우자·자녀 2명)지만, 더엘 기준은 부양 1인(60%) 또는 1.5인(59%)으로 보수적으로 잡습니다. 1.5인 중위소득은 1인·2인의 중간값 3,381,765원.',
          options: [{ v: '1', label: '1인 · 60%' }, { v: '1.5', label: '1.5인 · 59%', thel: true }] },
        { key: 'term', title: '변제 횟수',
          desc: '청산가치 8,030,000원은 36회로도 충분히 보장됩니다(현재가치 41,251,040원). 60회는 총 변제액을 늘려 채권자 이의를 줄이는 선택입니다.',
          options: [{ v: '36', label: '36회' }, { v: '60', label: '60회', thel: true }] },
        { key: 'ins', title: '보험계약대출 2,120,000원 처리',
          desc: 'KB손해보험 보험계약대출을 해약환급금에서 공제할지, 채권자로 등재할지. 등재하면 청산가치가 2,120,000원 오르고 무담보 원금도 늘어납니다. (100건 중 공제는 2건뿐)',
          options: [{ v: 'deduct', label: '재산에서 공제' }, { v: 'claim', label: '채권자로 등재' }] }
      ],
      derive: function (st) {
        var dep = parseFloat(st.dep) || 1;
        return { dep: dep, ratio: dep === 1.5 ? 59 : 60, term: parseInt(st.term, 10) || 36 };
      },
      creditors: function (st) {
        var list = CRED_A_BASE.map(function (c) { return Object.assign({}, c); });
        if (st.ins === 'claim') list.push(Object.assign({}, CRED_A_KB));
        return list;
      },
      assets: function (st) {
        var insGross = 8420000, insExempt = 2500000, insLoan = 2120000;
        var claim = st.ins === 'claim';
        var insNet = claim ? insGross - insExempt : insGross - insExempt - insLoan;
        var carPrice = 12000000, carSet = 8900000, carDebt = 7770000;
        var carDeduct = Math.min(carSet, carDebt);
        var carNet = Math.max(0, carPrice - carDeduct);
        var insLine = claim
          ? '<b>보험 ' + T.fmt(insNet) + '원</b> — 해약환급금 ' + T.fmt(insGross) + ' − 압류금지 ' + T.fmt(insExempt) + ' (보험계약대출 ' + T.fmt(insLoan) + '원은 채권자로 등재)'
          : '<b>보험 ' + T.fmt(insNet) + '원</b> — 해약환급금 ' + T.fmt(insGross) + ' − 압류금지 ' + T.fmt(insExempt) + ' − 보험계약대출 ' + T.fmt(insLoan) + ' (KB손해보험)';
        var carLine = '<b>자동차 ' + T.fmt(carNet) + '원</b> — 시가 ' + T.fmt(carPrice) + ' − 담보 ' + T.fmt(carDeduct) + ' (설정액 ' + T.fmt(carSet) + '·실채무 ' + T.fmt(carDebt) + ' 중 적은 금액)';
        return { liq: insNet + carNet, lines: [insLine, carLine] };
      }
    },
    B: {
      id: 'B',
      title: '예시 B · 영업·고채무형',
      meta: '1인 가구 · 사업소득 · 가상 데이터',
      desc: '부산회생법원 · 월수입 4,250,000원 · 총채권 470,000,000원(4.7억) · 공유지분 임야·압류보험 포함 · 가상 데이터',
      court: '부산회생법원',
      incomeType: '영업소득자',
      income: 4250000,
      extra: 0,
      csvName: '샘플B_채권자목록_예시',
      lfName: '샘플B_리걸프렌즈_채권자목록',
      presets: {
        basic: { ratio: '60', term: '36', land: 'half' },
        thel: { ratio: '40', term: '60', land: 'half' }
      },
      presetTags: { basic: '60% · 36회', thel: '40% · 60회' },
      flags: [
        { key: 'ratio', title: '생계비 비율',
          desc: '영업소득자·1인 가구(부양 0). 생계비를 60%로 잡을지, 40%로 낮춰 더 갚게 할지 — 법원·회생위원 관행과 채권자 이의를 보고 판단합니다. 60%·36회는 현재가치가 청산가치에 미달해, 더엘 기준안은 40%·60회.',
          options: [{ v: '60', label: '60%' }, { v: '40', label: '40%', thel: true }] },
        { key: 'term', title: '변제 횟수',
          desc: '공유지분 1/2 기준 청산가치 95,200,000원. 60%·36회는 총변제 97,612,452원이지만 현재가치 91,571,313원으로 보장 미달입니다. 60회(40%)로 현재가치를 올립니다.',
          options: [{ v: '36', label: '36회' }, { v: '60', label: '60회', thel: true }] },
        { key: 'land', title: '공유지분 임야',
          desc: '형제와 1/2 공유한 임야(시가 216,000,000원). 기본은 본인 지분 1/2(108,000,000원)만 반영합니다. 등기부에서 전액 본인 소유로 확인되면 청산가치가 203,200,000원으로 올라, 어떤 조합으로도 보장이 미달합니다.',
          options: [{ v: 'half', label: '본인 지분 1/2', sub: '108,000,000원' }, { v: 'full', label: '전액 본인 소유', sub: '216,000,000원' }] }
      ],
      derive: function (st) {
        return { dep: 1, ratio: parseInt(st.ratio, 10) || 60, term: parseInt(st.term, 10) || 36 };
      },
      creditors: function (st) {
        return CRED_B_BASE.map(function (c) { return Object.assign({}, c); });
      },
      assets: function (st) {
        var landFull = 216000000;
        var share = st.land === 'full' ? landFull : Math.round(landFull / 2);
        var landDebt = 48900000;
        var landNet = Math.max(0, share - landDebt);
        var insGross = 38600000, insExempt = 2500000;
        var insNet = insGross - insExempt;
        var landLine = '<b>임야 ' + T.fmt(landNet) + '원</b> — ' + (st.land === 'full' ? '전액' : '공유지분 1/2') + ' 시가 ' + T.fmt(share) + ' − 근저당 채무 ' + T.fmt(landDebt);
        var insLine = '<b>압류보험 ' + T.fmt(insNet) + '원</b> — 해약환급금 ' + T.fmt(insGross) + ' − 압류금지 ' + T.fmt(insExempt) + ' (개시결정 시 압류 효력 정지 전제)';
        return { liq: landNet + insNet, lines: [landLine, insLine] };
      }
    }
  };
  T.SAMPLES = SAMPLES;

  /* 샘플 계산 */
  T.calcSample = function (id, st) {
    var smp = SAMPLES[id];
    var d = smp.derive(st);
    var assets = smp.assets(st);
    var creds = smp.creditors(st);
    var c = T.calcCore({
      income: smp.income, dep: d.dep, ratio: d.ratio, extra: smp.extra, term: d.term,
      lastPay: (st.lastPay != null ? st.lastPay : null),
      creditors: creds, assets: assets
    });
    c.court = smp.court;
    c.incomeType = smp.incomeType;
    c.sampleId = id;
    return c;
  };

  T.fmt = function (n) {
    n = Number(n);
    if (!isFinite(n)) n = 0;
    return Math.round(n).toLocaleString('ko-KR');
  };
})(typeof window !== 'undefined' ? window : this);

/* THE L 사건초안 생성기 v2 — 실전 파일 파서 (100% 브라우저 메모리 안에서만 동작)
 * · ZIP(JSZip, 한글 파일명 EUC-KR/CP949/UTF-8 자동) + 다중 PDF(pdf.js) 텍스트 추출
 * · 부채증명서/금융거래확인서 → 채권자(이름·원금·이자·합계·기준일·담보)
 * · 채권자목록 PDF/CSV → 채권자 (별제권 ③④⑤ 포함)
 * · 원천징수·급여입금내역·급여명세서·소득금액증명·부가가치세 → 월수입 후보
 * · 생명보험협회·해지예상환급금 → 보험 계약 수·해약환급금
 * · 등기부·지적전산·임대차·자동차·통장·연금 → 청산가치 재산 후보
 * · 글자 없는 스캔 PDF는 솔직하게 스캔본으로 분류
 * ※ 파일 내용은 어떤 서버로도 전송/저장하지 않음. 메모리에서만 읽고 끝.
 */
(function (root) {
  'use strict';
  var T = root.THEL = root.THEL || {};

  var MAX_PDF_PAGES = 30;
  var MAX_PDF_JOBS = 150;
  var MAX_TOTAL_BYTES = 600 * 1024 * 1024;

  /* 실제 리걸프렌즈 사건목록(2,025건)의 관할법원 표기 15곳 */
  var COURTS = [
    '서울회생법원', '수원회생법원', '부산회생법원', '대전회생법원', '대구회생법원', '광주회생법원',
    '인천지방법원', '의정부지방법원', '청주지방법원', '전주지방법원', '창원지방법원', '울산지방법원',
    '제주지방법원', '춘천지방법원 강릉지원', '춘천지방법원'
  ];
  T.COURTS = COURTS;

  var CAT_LABEL = {
    debt: '부채증명서', creditor: '채권자목록', income: '소득·급여', insurance: '보험',
    health: '건강보험', family: '가족·주민', property: '재산', pension: '연금',
    statement: '진술·경력', application: '신청서류', account: '통장', other: '기타'
  };
  T.CAT_LABEL = CAT_LABEL;

  var COMPANY_RE = /(은행|저축은행|카드|캐피탈|조합|농협|수협|신협|새마을금고|보험|생명|화재|해상|금융|대부|리드코프|페이|뱅크|증권|자산운용|예탁원|상호저축|론|할부)/;
  var ISSUER_RE = /(은행연합회|금융감독원|신용정보원|한국신용정보원|금융결제원|대법원|법원행정처)/;

  /* ───────────── 기본 유틸 ───────────── */
  function num(s) { return parseInt(String(s == null ? '' : s).replace(/[^\d-]/g, ''), 10) || 0; }
  function fmt(n) { return T.fmt ? T.fmt(n) : String(n); }
  function extOf(name) {
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }
  function baseName(path) {
    var s = String(path || '').replace(/\\/g, '/');
    return s.slice(s.lastIndexOf('/') + 1);
  }
  function stripExt(name) { return String(name || '').replace(/\.[^.]+$/, ''); }
  function normName(s) { return String(s || '').replace(/\s+/g, '').replace(/[()\[\]·.,\-]/g, '').toLowerCase(); }
  function uniq(arr) { var o = [], seen = {}; arr.forEach(function (x) { if (!seen[x]) { seen[x] = 1; o.push(x); } }); return o; }
  function normDate(s) {
    var m = String(s || '').match(/(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/);
    if (!m) return '';
    return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  }

  /* 팩스 표지·페이지 번호 같은 껍데기를 걷어낸다 */
  function cleanBoilerplate(text) {
    return String(text || '')
      .replace(/\d{2,4}\.\s*\d{1,2}\.\s*\d{1,2}\.\s*(오전|오후)\s*\d{1,2}\s*:\s*\d{2}/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/Document/g, ' ')
      .replace(/(?:^|\n)\s*\(?\s*\d{1,2}\s*\/\s*\d{1,2}\s*\)?\s*(?=\n|$)/g, ' ')
      .replace(/현재페이지는\s*\[\s*\d+\s*\/\s*\d+\s*\]\s*페이지\s*입니다\.?/g, ' ');
  }
  function meaningfulChars(text) {
    return cleanBoilerplate(text).replace(/\s+/g, '').length;
  }

  /* EUC-KR/CP949/UTF-8 자동 파일명 디코더 (JSZip decodeFileName) */
  var _utf8Fatal = null, _utf8 = null, _euckr = null;
  function decodeZipName(u8) {
    try { if (!_utf8Fatal) _utf8Fatal = new TextDecoder('utf-8', { fatal: true }); } catch (e) { _utf8Fatal = null; }
    try { if (!_utf8) _utf8 = new TextDecoder('utf-8'); } catch (e) { _utf8 = null; }
    try { if (!_euckr) _euckr = new TextDecoder('euc-kr'); } catch (e) { _euckr = null; }
    // BOM 제거
    if (u8 && u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) u8 = u8.subarray(3);
    if (_utf8Fatal) {
      try { return _utf8Fatal.decode(u8); } catch (e) { /* UTF-8 아님 → CP949 */ }
    }
    if (_euckr) {
      try { return _euckr.decode(u8); } catch (e) { /* fallthrough */ }
    }
    try { return _utf8 ? _utf8.decode(u8) : ''; } catch (e2) { return ''; }
  }

  /* PDF 텍스트 아이템 → 줄바꿈·띄어쓰기 보정 */
  function buildPageText(tc) {
    var items = (tc && tc.items) || [];
    var s = '', lastY = null, prevXEnd = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var str = it.str != null ? it.str : '';
      var tr = it.transform || null;
      var x = tr ? tr[4] : null;
      var y = tr ? tr[5] : null;
      var w = it.width || 0;
      if (y !== null && lastY !== null && Math.abs(y - lastY) > 2.5) {
        if (s && !/\n$/.test(s)) s += '\n';
        prevXEnd = null;
      }
      if (x !== null && prevXEnd !== null && x - prevXEnd > 4.5 && s && !/[\n\s]$/.test(s) && !/^\s/.test(str)) {
        s += ' ';
      }
      s += str;
      if (it.hasEOL) s += '\n';
      if (y !== null) lastY = y;
      if (x !== null) prevXEnd = x + w;
    }
    return s;
  }

  /* ───────────── PDF 읽기 (pdf.js) ───────────── */
  async function readPdf(bytes) {
    if (!root.pdfjsLib) throw new Error('pdf.js를 불러오지 못했습니다');
    var pdf = await root.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true }).promise;
    var pages = pdf.numPages;
    var texts = [];
    var meaningful = 0;
    var maxP = Math.min(pages, MAX_PDF_PAGES);
    for (var p = 1; p <= maxP; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      var s = buildPageText(tc);
      texts.push(s);
      meaningful += meaningfulChars(s);
      try { page.cleanup(); } catch (e) {}
      if (p >= 3 && meaningful < 25) break; // 스캔본으로 판단 → 앞 3쪽만 보고 중단
    }
    try { await pdf.destroy(); } catch (e) {}
    return { pages: pages, texts: texts, chars: meaningful, isScan: meaningful < 25 };
  }

  /* ───────────── 파일 분류 (파일명 우선 → 이름이 애매할 때만 내용 키워드) ───────────── */
  function classify(name, text) {
    var n = String(name || '').replace(/\s+/g, '');
    var c = String(text || '').replace(/\s+/g, '').slice(0, 4000);
    // 1) 파일명
    if (/채권자목록/.test(n)) return 'creditor';
    if (/부채증명|부채잔액|채무잔액|매각채권|채무증명|금융거래확인|신용정보조회/.test(n)) return 'debt';
    if (/생명보험협회|보험조회|해지예상환급금|해약환급금|보험내역/.test(n)) return 'insurance';
    if (/건강보험|건보/.test(n)) return 'health';
    if (/근로소득원천|원천징수|급여명세|급여입금|급여통장|소득금액증명|부가가치세|매입매출|사업소득/.test(n)) return 'income';
    if (/등기부등본|임대차|자동차등록|지적전산|지방세|시세|시가|공시지가|차량/.test(n)) return 'property';
    if (/가족관계|혼인관계|주민등록|등초본|등본|초본/.test(n)) return 'family';
    if (/국민연금|연금산정|퇴직/.test(n)) return 'pension';
    if (/경위서|이력서|진술서/.test(n)) return 'statement';
    if (/개시신청서|변제계획|재산목록|수입및지출|금지명령|소송위임|위임장|체크리스트/.test(n)) return 'application';
    if (/통장/.test(n)) return 'account';
    // 2) 내용 키워드
    if (/개인회생채권자목록|채권자별채권현재액/.test(c)) return 'creditor';
    if (/부채증명서|부채잔액증명|부채잔액\s*증명|채무잔액\s*확인|매각채권|채무증명서|금융거래확인서/.test(c)) return 'debt';
    if (/보험가입내역조회결과|해지환급금증명서/.test(c)) return 'insurance';
    if (/건강보험자격득실|건강보험납부확인/.test(c)) return 'health';
    if (/근로소득원천징수영수증|소득금액증명|부가가치세과세표준증명|전자세금계산서매입매출/.test(c)) return 'income';
    if (/등기사항전부증명서|지적전산자료조회결과/.test(c)) return 'property';
    if (/개인회생절차개시신청서|변제계획안|재산목록|수입및지출에관한목록/.test(c)) return 'application';
    return 'other';
  }

  /* ───────────── 채권자목록 PDF 파서 (생성 문서 2종 형식 — 라벨과 값이 같은 줄이어도 처리) ───────────── */
  function parseCreditorListDoc(doc) {
    var text = doc.text;
    var out = [];
    // 상세 블록: '채권번호 1 …' 부터 다음 '채권번호 N' 전까지
    var chunks = text.split(/(?=채\s*권\s*번\s*호\s*\d)/);
    chunks.forEach(function (ch) {
      var noM = ch.match(/^\s*채\s*권\s*번\s*호\s*(\d+(?:\s*-\s*\d+)?)/);
      if (!noM) return;
      var no = noM[1].replace(/\s/g, '');
      var nameM = ch.match(/채\s*권\s*자(?:\s*명)?\s+([^\n]+?)(?=\s*(?:채\s*권\s*의\s*원\s*인|부\s*속\s*서\s*류|주\s*소|채\s*권\s*의\s*내\s*용|채\s*권\s*현\s*재\s*액|\n|$))/);
      if (!nameM) return;
      var name = nameM[1].trim();
      if (!name || /^(채권자|채권번호|채권자명)$/.test(name)) return;

      var causeM = ch.match(/채\s*권\s*의\s*원\s*인\s+([\s\S]{1,180}?)(?=\s*(?:부\s*속\s*서\s*류|주\s*소\s*및|채\s*권\s*의\s*내\s*용|채\s*권\s*현\s*재\s*액))/);
      var cause = causeM ? causeM[1].replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim() : '';

      var principal = null, interest = null;
      // 형식 B: 채권현재액(원금) 11,778,333원
      var pm = ch.match(/채권현재액\s*\(\s*원금\s*\)\s*([\d,]+)\s*원/);
      var im = ch.match(/채권현재액\s*\(\s*이자\s*\)\s*([\d,]+)\s*원/);
      if (pm) { principal = num(pm[1]); interest = im ? num(im[1]) : 0; }
      // 형식 A: 채권현재액 원금 3,674,923 원 … 이자 0 원
      if (principal == null) {
        var am = ch.match(/채\s*권\s*현\s*재\s*액[\s\S]{0,40}?원\s*금\s*([\d,]+)\s*원/);
        var bim = ch.match(/(?:^|[\s\n])이\s*자\s*([\d,]+)\s*원/);
        if (am) { principal = num(am[1]); interest = bim ? num(bim[1]) : 0; }
      }
      if (principal == null) return;

      var dateM = ch.match(/산\s*정\s*근\s*거\s*(?:일)?\s+(\d{4}\s*[.\-]\s*\d{1,2}\s*[.\-]\s*\d{1,2})/);
      var intM = ch.match(/이\s*자\s*기\s*산\s*일\s+(\d{4}\s*[.\-]\s*\d{1,2}\s*[.\-]\s*\d{1,2})/);
      var noteM = ch.match(/비\s*고\s+([^\n]+)/);
      var phoneM = ch.match(/\(전화\)\s*\n?\s*([\d\-]{8,})/);
      var addrM = ch.match(/\(주소\)\s*([^\n]+?)\s*(?:\(전화\)|\n)/);
      var addr = addrM ? addrM[1].trim() : '';
      if (addr && /송달주소/.test(addr)) addr = '';

      var secText = cause + ' ' + (noteM ? noteM[1] : '');
      var isSec = !/별제권\s*아님|별제권\s*없|무담보|정부보증/.test(secText) && /자동차\s*담보|근저당|저당권|별제권|질권/.test(secText);
      out.push({
        no: no, name: name, cause: cause || '채권의 원인 미기재',
        principal: principal, interest: interest || 0,
        basisDate: dateM ? normDate(dateM[1]) : '',
        intDate: intM ? normDate(intM[1]) : '',
        security: isSec ? '별제권부' : '무담보',
        attach: isSec ? '○' : '',
        note: noteM ? noteM[1].trim() : '',
        address: addr,
        phone: phoneM ? phoneM[1].trim() : '',
        contact: (addr ? addr + ' / ' : '[송달주소 확인] / ') + (phoneM ? phoneM[1].trim() : ''),
        kind: isSec ? 'secured' : 'unsecured',
        unsecuredBase: isSec ? 0 : principal,
        source: doc.name, confidence: '채권자목록 문서'
      });
    });

    // 별지 — 별제권부 채권 내역 (③ ④ ⑤): "1  비엔케이캐피탈(주)  11,778,333 62,925 3,000,000 8,778,333 3,000,000"
    var lastIdx = -1, mRe = /별\s*제\s*권\s*부\s*채\s*권\s*내\s*역/g, mm;
    while ((mm = mRe.exec(text))) lastIdx = mm.index;
    if (lastIdx >= 0) {
      var tail = text.slice(lastIdx);
      var rx = /(?:^|\n)\s*(\d{1,2})\s+([^\n\d]+?)\s+((?:[\d,]+\s+){4}[\d,]+)(?=\s*(?:\n|$))/g;
      var sm;
      while ((sm = rx.exec(tail))) {
        var nm = sm[2].trim();
        var nums = sm[3].trim().split(/\s+/).map(num);
        if (nums.length !== 5 || !(nums[0] > 0)) continue;
        if (/채권|번호|원금|이자|합계/.test(nm)) continue;
        for (var k = 0; k < out.length; k++) {
          if (normName(out[k].name) === normName(nm)) {
            out[k].kind = 'secured';
            out[k].securedAmount = nums[4] > 0 ? nums[4] : nums[2];
            out[k].unsecuredBase = nums[3];
            out[k].attach = '○';
            out[k].security = '별제권부';
            out[k].note = (out[k].note ? out[k].note + ' / ' : '') + '별제권 ③ ' + fmt(nums[2]) + ' · ④ ' + fmt(nums[3]) + ' · ⑤ ' + fmt(nums[4]);
            break;
          }
        }
      }
    }
    return out;
  }

  /* ───────────── 부채증명서/금융거래확인서 텍스트 파서 ───────────── */
  var COMPANY_TOKEN_RE = /((?:주식회사|\(주\))\s*)?[^\s]{1,18}?(?:저축은행|은행|카드|캐피탈|조합|농협|수협|신협|새마을금고|손해보험|생명보험|보험|생명|화재|해상|대부|리드코프|페이|뱅크|증권|자산운용|상호저축)\s*(?:\(주\))?/;
  function findCompanyName(lines, aroundLi, fallback) {
    function extract(ln) {
      var m = ln.match(COMPANY_TOKEN_RE);
      if (m) return m[0].replace(/\s+/g, ' ').trim();
      if (/^(채권자명?|금융회사|대출금융회사|기관명|상호)\s*[:：]?\s*/.test(ln)) {
        var v = ln.replace(/^(채권자명?|금융회사|대출금융회사|기관명|상호)\s*[:：]?\s*/, '').trim();
        if (v) return v;
      }
      return '';
    }
    for (var d = 0; d <= 18; d++) {
      var li = aroundLi - d;
      if (li < 0) break;
      var ln = (lines[li] || '').trim();
      if (!ln || ln.length > 120) continue;
      if (ISSUER_RE.test(ln)) continue;
      if (/^(합계|원금|이자|기준일|성명|주소|전화|대출종류|상품명|계좌번호|잔액|연체)/.test(ln)) continue;
      var tok = extract(ln);
      if (tok) return tok;
    }
    for (var d2 = 1; d2 <= 10; d2++) {
      var lj = aroundLi + d2;
      if (lj >= lines.length) break;
      var l2 = (lines[lj] || '').trim();
      if (l2 && l2.length <= 120 && !ISSUER_RE.test(l2) && !/^(합계|원금|이자|기준일)/.test(l2)) {
        var tok2 = extract(l2);
        if (tok2) return tok2;
      }
    }
    return fallback || '';
  }

  function findBasisDate(text) {
    var m = String(text).match(/기준일\s*[:：]?\s*(\d{4}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2})/);
    if (m) return normDate(m[1]);
    m = String(text).match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*현재/);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    return '';
  }

  function parseDebtCert(doc) {
    var text = doc.text;
    var lines = text.split('\n').map(function (s) { return s.replace(/\u00a0/g, ' ').trim(); });
    var out = [];
    var seen = {};

    function pushRow(r) {
      if (!r || !(r.principal > 0) || r.principal < 5000) return;
      var key = normName(r.name) + '|' + r.principal + '|' + r.interest;
      if (seen[key]) return;
      seen[key] = 1;
      out.push(r);
    }

    var CAUSE_RE = /자동차담보대출|신용카드대금|카드대금|신용대출|담보대출|마이너스대출|사업자금대출|보험계약대출|할부|대출/;
    // Pass 1 — "원금 / 이자 / 합계" 라벨이 붙은 줄 단위
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^(합\s*계|총\s*계)/.test(line)) continue;
      var pm = line.match(/원\s*금\s*[:：]?\s*([\d,]{4,})/);
      if (!pm && /^원\s*금$/.test(line) && i + 1 < lines.length) {
        var nx = lines[i + 1].replace(/\s/g, '').match(/^([\d,]{4,})원?$/);
        if (nx) pm = [null, nx[1]];
      }
      if (!pm) continue;
      var principal = num(pm[1]);
      var interest = 0, total = 0, basis = '';
      for (var j = i + 1; j < Math.min(lines.length, i + 7); j++) {
        var l = lines[j];
        var im = l.match(/이\s*자\s*[:：]?\s*([\d,]+)/);
        if (im) interest = num(im[1]);
        var tm = l.match(/(?:합\s*계|원\s*리\s*금|총\s*액)\s*[:：]?\s*([\d,]{4,})/);
        if (tm) total = num(tm[1]);
        if (/원\s*금/.test(l) && j > i) break;
      }
      if (!total) total = principal + interest;
      if (Math.abs(principal + interest - total) > 2) total = principal + interest;

      var name = findCompanyName(lines, i, '채권자(확인 필요)');
      if (!name) name = '채권자(확인 필요)';
      var ctx = lines.slice(Math.max(0, i - 4), Math.min(lines.length, i + 6)).join(' ');
      var secured = /근저당|저당권|별제권|질권|담보대출/.test(line) && !/무담보/.test(line);
      if (!secured) secured = /근저당|저당권|별제권|질권/.test(ctx) && !/무담보/.test(ctx);

      pushRow({
        name: name,
        cause: (CAUSE_RE.exec(line) || CAUSE_RE.exec(ctx) || ['대출금(부채증명서)'])[0],
        principal: principal, interest: interest, total: total,
        basisDate: findBasisDate(text), intDate: '',
        security: secured ? '별제권부' : '무담보', attach: secured ? '○' : '',
        note: '부채증명서 자동 추출 (' + doc.name + ')',
        contact: '', address: '', phone: '',
        kind: secured ? 'secured' : 'unsecured',
        unsecuredBase: secured ? 0 : principal,
        source: doc.name, confidence: '부채증명서 문서'
      });
    }

    // Pass 2 — 원금 + 이자 = 합계 가 연속으로 나오는 표 형식 (숫자 3연속)
    var tokens = [];
    lines.forEach(function (line, li) {
      var rx = /(\d{1,3}(?:,\d{3})+|\d{5,})/g, m;
      while ((m = rx.exec(line))) {
        var st = m.index, en = rx.lastIndex;
        var before = line[st - 1] || '', after = line[en] || '';
        if (/[.\-\/]/.test(before) || /[.\-\/]/.test(after)) continue;
        var v = num(m[1]);
        if (v < 1000) continue;
        tokens.push({ v: v, li: li });
      }
    });
    for (var t = 0; t + 2 < tokens.length; t++) {
      var a = tokens[t], b = tokens[t + 1], c = tokens[t + 2];
      if (/^(합\s*계|총\s*계)/.test(lines[a.li] || '')) { t += 2; continue; }
      if (a.v >= 5000 && b.v >= 0 && c.v >= 5000 && Math.abs(a.v + b.v - c.v) <= 2 && c.li - a.li <= 6) {
        var key2 = a.v + '|' + b.v + '|' + c.v;
        if (seen[key2]) { t += 2; continue; }
        // pass1에서 같은 원금·합계가 이미 있으면 중복
        var dup = out.some(function (r) { return r.principal === a.v && r.interest === b.v; });
        if (!dup) {
          var nm2 = findCompanyName(lines, a.li, '채권자(확인 필요)');
          var rowLine = [lines[a.li] || '', lines[a.li + 1] || ''].join(' ');
          var ctx2 = lines.slice(Math.max(0, a.li - 1), Math.min(lines.length, c.li + 2)).join(' ');
          var sec2 = /근저당|저당권|별제권|질권|담보대출/.test(rowLine) && !/무담보/.test(rowLine);
          if (!sec2) sec2 = /근저당|저당권|별제권|질권/.test(ctx2) && !/무담보/.test(rowLine);
          pushRow({
            name: nm2 || '채권자(확인 필요)',
            cause: (CAUSE_RE.exec(rowLine) || CAUSE_RE.exec(ctx2) || ['대출금(부채증명서)'])[0],
            principal: a.v, interest: b.v, total: c.v,
            basisDate: findBasisDate(text), intDate: '',
            security: sec2 ? '별제권부' : '무담보', attach: sec2 ? '○' : '',
            note: '부채증명서 자동 추출 (' + doc.name + ')',
            contact: '', address: '', phone: '',
            kind: sec2 ? 'secured' : 'unsecured',
            unsecuredBase: sec2 ? 0 : a.v,
            source: doc.name, confidence: '부채증명서 문서'
          });
        }
        seen[key2] = 1;
        t += 2;
      }
    }
    return out;
  }

  /* ───────────── CSV 파서 ───────────── */
  function parseCsvText(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
        } else cur += ch;
      } else {
        if (ch === '"') q = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\r') { /* skip, handle \n */ }
        else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
        else cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  function parseCreditorCsv(text, filename) {
    var rows = parseCsvText(text);
    if (!rows.length) return [];
    var head = rows[0].map(function (s) { return s.replace(/\s+/g, ''); });
    var iName = head.findIndex(function (h) { return /채권자명/.test(h); });
    var iPrin = head.findIndex(function (h) { return /^원금$/.test(h); });
    var iInt = head.findIndex(function (h) { return /^이자$/.test(h); });
    if (iName < 0 || iPrin < 0) return []; // 리걸프렌즈 주소용 CSV(금액 없음)는 채권 금액으로 쓰지 않음
    var iCause = head.findIndex(function (h) { return /채권의원인/.test(h); });
    var iDate = head.findIndex(function (h) { return /산정기준일/.test(h); });
    var iIntDate = head.findIndex(function (h) { return /이자기산일/.test(h); });
    var iSec = head.findIndex(function (h) { return /담보/.test(h); });
    var iAttach = head.findIndex(function (h) { return /부속서류/.test(h); });
    var iNote = head.findIndex(function (h) { return /^비고$/.test(h); });
    var iContact = head.findIndex(function (h) { return /주소및연락처|연락처/.test(h); });
    var out = [];
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      if (!row || !row[iName]) continue;
      if (/^(합계|총계)/.test(String(row[0] || '').trim()) || /^(합계|총계)/.test(row[iName].trim())) continue;
      if (/^\d+행/.test(row[iName].trim())) continue;
      var principal = num(row[iPrin]), interest = iInt >= 0 ? num(row[iInt]) : 0;
      if (principal <= 0 && interest <= 0) continue;
      var sec = iSec >= 0 ? (row[iSec] || '') : '';
      var secFlag = /별제권|담보/.test(sec) && !/무담보/.test(sec);
      var contact = iContact >= 0 ? (row[iContact] || '') : '';
      var phoneM = contact.match(/(\d{2,4}-\d{3,4}-\d{4}|1\d{3}-\d{4})/);
      out.push({
        name: (row[iName] || '').trim(),
        cause: iCause >= 0 ? (row[iCause] || '').trim() : '',
        principal: principal, interest: interest,
        basisDate: iDate >= 0 ? normDate(row[iDate]) : '',
        intDate: iIntDate >= 0 ? normDate(row[iIntDate]) : '',
        security: sec || (secFlag ? '별제권부' : '무담보'),
        attach: iAttach >= 0 ? (row[iAttach] || '') : (secFlag ? '○' : ''),
        note: iNote >= 0 ? (row[iNote] || '') : '',
        contact: contact,
        address: '', phone: phoneM ? phoneM[1] : '',
        kind: secFlag ? 'secured' : 'unsecured',
        unsecuredBase: secFlag ? 0 : principal,
        source: filename, confidence: '채권자목록 CSV'
      });
    }
    return out;
  }

  /* ───────────── 소득 파서 ───────────── */
  function parseWoncheon(doc, cands) {
    var compact = doc.text.replace(/\s+/g, '');
    if (!/근로소득원천징수영수증|소득세법시행규칙/.test(compact)) return;
    var amtPat = '(\\d{1,3}(?:,\\d{3})+|\\d{5,})';
    var salaryM = compact.match(new RegExp('⑬급여' + amtPat)) || compact.match(new RegExp('21총급여(?:\\([^)]*\\))?' + amtPat));
    if (!salaryM) return;
    var salary = num(salaryM[1]);
    if (salary < 1000000) return;

    var months = null, periodTxt = '';
    var wm = compact.match(/⑪근무기간(\d{4})-(\d{2})-(\d{2})~(\d{4}-)?(\d{2})-(\d{2})/);
    if (wm) {
      var y1 = +wm[1], m1 = +wm[2], d1 = +wm[3];
      var y2 = wm[4] ? +wm[4] : y1, m2 = +wm[5], d2 = +wm[6];
      var dt1 = Date.UTC(y1, m1 - 1, d1), dt2 = Date.UTC(y2, m2 - 1, d2);
      var days = Math.max(28, Math.round((dt2 - dt1) / 86400000) + 1);
      months = days / 30.4375;
      periodTxt = y1 + '.' + m1 + '.' + d1 + '~' + (wm[4] ? y2 + '.' : '') + m2 + '.' + d2;
    }
    if (!months) months = 12;
    if (months < 0.8) months = 1;
    var monthly = Math.round(salary / months);
    if (monthly < 500000) return;
    var yr = (compact.match(/21총급여[^0-9]{0,20}([\d,]+)/) && false) || '';
    cands.push({
      amount: monthly,
      label: '원천징수 급여 ' + fmt(salary) + '원 ÷ ' + (Math.round(months * 10) / 10) + '개월',
      detail: periodTxt ? '근무기간 ' + periodTxt + ' · 세전 급여 기준' : '원천징수영수증 급여 기준',
      source: doc.name, priority: 40
    });
  }

  function parsePayrollDeposits(doc, cands) {
    var compact = doc.text.replace(/\s+/g, '');
    if (!/급여/.test(compact)) return;
    // 통장 거래내역 형태(날짜+시간)일 때만
    if (!/\d{4}\.\d{2}\.\d{2}\s+\d{2}:\d{2}:\d{2}/.test(doc.text) && !/거래일자|입금액/.test(compact)) return;
    var lines = doc.text.split('\n').map(function (s) { return s.trim(); });
    var amounts = [];
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (!/급여/.test(l) || /상여|명세|소득|월평균|급여소득|급여정산|급여계|급여이체확인/.test(l)) continue;
      var amts = [], rx = /([\d,]{2,})\s*원/g, m;
      while ((m = rx.exec(l))) { var v = num(m[1]); if (v >= 200000) amts.push(v); }
      if (!amts.length && (/^급여$/.test(l) || /급여\s*$/.test(l))) {
        for (var j = i + 1; j < Math.min(lines.length, i + 5); j++) {
          var am2 = lines[j].replace(/\s/g, '').match(/^([\d,]{5,})원$/);
          if (am2) { var v2 = num(am2[1]); if (v2 >= 200000) amts.push(v2); break; }
        }
      }
      if (amts.length) amounts.push(amts[0]); // 출금 0 원 다음 첫 큰 금액 = 입금액
    }
    if (!amounts.length) return;
    var avg = Math.round(amounts.reduce(function (a, b) { return a + b; }, 0) / amounts.length);
    if (avg < 300000) return;
    cands.push({
      amount: avg,
      label: '급여 입금 ' + amounts.length + '건 평균',
      detail: '통장 급여 입금액 평균 · 실수령 기준 (최소 ' + fmt(Math.min.apply(null, amounts)) + ' ~ 최대 ' + fmt(Math.max.apply(null, amounts)) + ')',
      source: doc.name, priority: 20
    });
  }

  function parsePayrollSlip(doc, cands) {
    if (!/급여명세|급여\s*명세|지급액|실수령|공제액/.test(doc.text)) return;
    var lines = doc.text.split('\n');
    var found = [];
    lines.forEach(function (l) {
      var m = l.match(/(지급액\s*계|지급\s*합계|총\s*지급액|실수령액|급여\s*합계|월\s*급여)[^\d]{0,14}([\d,]{6,})/);
      if (m) { var v = num(m[2]); if (v >= 500000) found.push({ v: v, k: m[1].replace(/\s+/g, '') }); }
    });
    if (!found.length) return;
    var pick = found.find(function (f) { return /실수령/.test(f.k); }) || found[0];
    cands.push({
      amount: pick.v,
      label: '급여명세서 ' + pick.k + ' ' + fmt(pick.v) + '원',
      detail: '급여명세서 지급액 기준', source: doc.name, priority: 15
    });
  }

  function parseIncomeCert(doc, cands) {
    var flat = doc.text.replace(/\s+/g, '');
    if (!/소득금액증명/.test(flat)) return;
    var lines = doc.text.split('\n').map(function (s) { return s.trim(); });
    var yearM = flat.match(/\((\d{4})년귀속\)/);
    var year = yearM ? yearM[1] : '';
    function numsOfLine(line) {
      var out = [], rx = /\d{1,3}(?:,\d{3})+|\d+/g, m;
      while ((m = rx.exec(line))) out.push(num(m[0]));
      return out;
    }
    var revSeq = null, incSeq = null;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i], c = ln.replace(/\s+/g, '');
      if (!revSeq && /^수입금액/.test(c)) { var s1 = numsOfLine(ln); if (s1.length >= 7) revSeq = s1; }
      else if (!incSeq && /^소득금액/.test(c) && !/소득금액증명/.test(ln)) { var s2 = numsOfLine(ln); if (s2.length >= 7) incSeq = s2; }
    }
    if (revSeq) {
      var bizRev = revSeq[2], totalRev = revSeq[6];
      if (bizRev >= 1000000) {
        cands.push({
          amount: Math.round(bizRev / 12),
          label: '소득금액증명 사업 수입금액(연) ' + fmt(bizRev) + ' → 월',
          detail: (year ? year + '년 귀속 · ' : '') + '사업 수입금액 ÷ 12개월 · 필요경비 차감 전 매출',
          source: doc.name, priority: 30
        });
      }
      if (totalRev >= 1000000 && totalRev !== bizRev) {
        cands.push({
          amount: Math.round(totalRev / 12),
          label: '소득금액증명 수입금액 합계(연) ' + fmt(totalRev) + ' → 월',
          detail: (year ? year + '년 귀속 · ' : '') + '종합소득 수입금액 합계 ÷ 12개월',
          source: doc.name, priority: 42
        });
      }
    }
    if (incSeq) {
      var bizInc = incSeq[2], totalInc = incSeq[6];
      if (bizInc >= 1000000) {
        cands.push({
          amount: Math.round(bizInc / 12),
          label: '소득금액증명 사업 소득금액(연) ' + fmt(bizInc) + ' → 월',
          detail: (year ? year + '년 귀속 · ' : '') + '사업 소득금액 ÷ 12개월 · 경비 차감 후',
          source: doc.name, priority: 60
        });
      }
      if (totalInc >= 1000000 && totalInc !== bizInc) {
        cands.push({
          amount: Math.round(totalInc / 12),
          label: '소득금액증명 소득금액 합계(연) ' + fmt(totalInc) + ' → 월',
          detail: (year ? year + '년 귀속 · ' : '') + '종합소득 소득금액 합계 ÷ 12개월',
          source: doc.name, priority: 62
        });
      }
    }
  }

  function parseVatCert(doc, cands) {
    var flat = doc.text.replace(/\s+/g, '');
    if (!/부가가치세과세표준증명/.test(flat)) return;
    var rx = /(\d{4})\/(\d{2})\/(\d{2})\s+(\d{4})\/(\d{2})\/(\d{2})\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)/g, m;
    while ((m = rx.exec(doc.text))) {
      var y1 = m[1], mm1 = m[2], y2 = m[4], mm2 = m[5];
      var amount = num(m[7]);
      if (amount < 1000000) continue;
      var sameYear = y1 === y2;
      var months;
      if (sameYear && mm1 === '01' && mm2 === '12') months = 12;
      else if (sameYear) months = Math.max(1, parseInt(mm2, 10) - parseInt(mm1, 10) + 1);
      else months = Math.max(1, Math.round((Date.UTC(+y2, +mm2, 1) - Date.UTC(+y1, +mm1, 1)) / (30.44 * 86400000)) + 1);
      cands.push({
        amount: Math.round(amount / months),
        label: '부가가치세 과세표준 ' + y1 + (sameYear ? '' : '~' + y2) + ' ' + fmt(amount) + ' → 월',
        detail: y1 + '.' + mm1 + '~' + y2 + '.' + mm2 + ' 매출 ' + fmt(amount) + ' ÷ ' + months + '개월 · 경비 차감 전 매출',
        source: doc.name, priority: 38
      });
    }
  }

  function parseMonthlyIncomeForms(doc, cands) {
    var text = doc.text;
    var m = text.match(/월\s*평균\s*수입\s*[\[\(]?\s*([\d,]{6,})/);
    if (!m) m = text.match(/월\s*평균\s*수입\s*\[\s*([\d,]{6,})\s*\]/);
    if (m) {
      var v = num(m[1]);
      if (v >= 500000) {
        cands.push({
          amount: v,
          label: '수입·지출 목록 월 평균 수입 ' + fmt(v) + '원',
          detail: '개시신청서·수입및지출 목록의 월 평균 수입', source: doc.name, priority: 10
        });
      }
    }
  }

  /* ───────────── 보험 파서 ───────────── */
  function parseInsuranceContracts(doc) {
    var compact = doc.text.replace(/\s+/g, '');
    if (!/보험내역조회결과/.test(compact)) return null;
    var totalM = compact.match(/총(\d+)건/);
    var total = totalM ? parseInt(totalM[1], 10) : 0;
    var t = doc.text;
    function countRe(re) { var mm = t.match(re); return mm ? mm.length : 0; }
    var st = {
      active: countRe(/유지\s*\(\s*정상\s*\)/g),
      expired: countRe(/(?:^|\s)실효(?=\s|$)/g),
      mature: countRe(/(?:^|\s)만기(?=\s|$)/g),
      canceled: countRe(/소멸\s*\(\s*해약포함\s*\)/g),
      other: countRe(/(?:^|\s)기타(?=\s|$)/g)
    };
    var companies = [], cm, crx = /(?:^|\s)([가-힣A-Za-z]{2,12}(?:생명보험|생명|화재|해상|손해보험|라이프))(?=\s|$)/g;
    while ((cm = crx.exec(t))) {
      var cn = cm[1];
      if (companies.indexOf(cn) < 0) companies.push(cn);
    }
    return { total: total, states: st, companies: companies, source: doc.name };
  }

  function parseInsuranceRefund(doc) {
    var t = doc.text;
    var res = { refund: null, loan: null, exempt: null, source: doc.name };
    // 해지예상환급금·해약환급금 증명서류에서만 합계를 읽는다 (요약 문서는 parseGuaranteeSummary 사용)
    var isRefundDoc = doc.category === 'insurance' || /해지예상환급금|해약환급금|해지환급금/.test(doc.name || '');
    if (!isRefundDoc) return res;
    var m = t.match(/(?:\( ?해약 ?\)|\( ?해지 ?\)|해약|해지)?\s*환\s*급\s*금\s*합\s*계\s*(?:\([^)]*\))?\s*[:：]?\s*\n?\s*([\\₩]?\s*[\d,]{1,})/);
    if (m) res.refund = num(m[1]);
    if (res.refund == null) {
      var m2 = t.match(/해약환급금\s*합계\s*(?:\([^)]*\))?\s*\n?\s*([\d,]{3,})/);
      if (m2) res.refund = num(m2[1]);
    }
    var lm = t.match(/보험계약대출[^\d\n]{0,20}([\d,]{4,})/);
    if (lm) res.loan = num(lm[1]);
    var em = t.match(/압류금지금액?\s*\n?\s*([\d,]{4,})/);
    if (em) res.exempt = num(em[1]);
    return res;
  }

  function parseGuaranteeSummary(doc) {
    // 재산목록·수입및지출 등 생성 문서의 보험 합계 요약
    var t = doc.text;
    var res = { refund: null, loan: null, exempt: null, source: doc.name };
    var m1 = t.match(/해약환급금\s*합계\s*(?:\([^)]*\))?\s*\n?\s*([\d,]{3,})/);
    if (m1) res.refund = num(m1[1]);
    var m2 = t.match(/압류금지금액?\s*\n?\s*([\d,]{4,})/);
    if (m2) res.exempt = num(m2[1]);
    var m3 = t.match(/보험계약대출\s*원리금\s*\([^)]*\)\s*([\d,]{4,})/) ||
      t.match(/보험계약대출\s*원리금[^\n]*?합계\s*([\d,]{4,})/) ||
      t.match(/보험계약대출\s*원리금[^\n]{0,80}\n\s*([\d,]{4,})/) ||
      t.match(/보험계약대출\s*([\d,]{5,})/);
    if (m3) res.loan = num(m3[1]);
    return res;
  }

  /* ───────────── 재산 신호 ───────────── */
  function detectAssetSignals(doc, agg) {
    var name = doc.name, base = doc.base || stripExt(doc.name);
    var compact = doc.text.replace(/\s+/g, '');
    var cat = doc.category;

    if (cat === 'property') {
      if (/등기부등본/.test(name) || /등기사항전부증명서/.test(compact)) {
        var note = /거주지|사업장/.test(name) ? '임차 목적물일 수 있음 — 소유자·시가 직접 확인' : '소유자·시가 직접 확인';
        agg.assetSignals.push({ kind: 'realestate', source: doc.name, amount: 0, note: note });
      }
      if (/지적전산/.test(name) || /지적전산자료조회결과/.test(compact)) {
        if (/조회결과가\s*없습니다/.test(compact)) {
          agg.notes.push('지적전산자료: 조회 결과 토지 없음 (' + doc.name + ')');
        } else {
          var vals = [], rx = /가액\s*:\s*([\d,]{4,})\s*원/g, m;
          while ((m = rx.exec(doc.text))) vals.push(num(m[1]));
          var landVal = vals.length ? Math.max.apply(null, vals) : 0;
          if (landVal > 0) {
            agg.assetSignals.push({ kind: 'realestate', source: doc.name, amount: landVal, note: '지적전산자료 개별지가 합계 ' + fmt(landVal) + '원 — 공시지가 기준, 시가 아님' });
          } else {
            agg.assetSignals.push({ kind: 'realestate', source: doc.name, amount: 0, note: '토지 있음 — 개별지가·시가 확인' });
          }
        }
      }
      if (/임대차/.test(name)) agg.assetSignals.push({ kind: 'deposit', source: doc.name, amount: 0, note: '보증금·임차인·사업장 여부 확인' });
      if (/자동차등록|시세자료.*차|차량/.test(name)) agg.assetSignals.push({ kind: 'car', source: doc.name, amount: 0, note: '시가·담보설정액 확인' });
    }
    if (cat === 'account') agg.assetSignals.push({ kind: 'bank', source: doc.name, amount: 0, note: '잔액·압류금지 공제 후 확인' });
    if (cat === 'pension' && /국민연금|연금산정/.test(name)) agg.assetSignals.push({ kind: 'severance', source: doc.name, amount: 0, note: '예상퇴직금 — 1/2 공제 후 확인' });
  }

  /* ───────────── 집계 그릇 (원본 분석·OCR 결과 정리 공용) ───────────── */
  function createAgg() {
    return {
      files: [], creditors: [], incomeCands: [], courtCounts: {}, courtSources: {},
      insurance: { contracts: 0, states: { active: 0, expired: 0, mature: 0, canceled: 0, other: 0 }, companies: [], docs: [], refunds: [], summaries: [] },
      assetSignals: [], scans: [], notes: [], catCounts: {}, skippedMerged: 0, dupes: 0
    };
  }

  /* ───────────── PDF 1개 분석 → agg 누적 ───────────── */
  function ingestPdf(doc, agg) {
    var cat = doc.category = doc.forceCategory || classify(doc.name, doc.text);
    var compact = doc.text.replace(/\s+/g, '');
    var f = {
      name: doc.name, base: doc.base, size: doc.size, pages: doc.pages, chars: doc.chars,
      isScan: doc.isScan, category: cat, zipName: doc.zipName, notes: []
    };
    agg.files.push(f);
    agg.catCounts[cat] = (agg.catCounts[cat] || 0) + 1;

    if (doc.isScan) {
      agg.scans.push({ name: doc.name, category: cat, pages: doc.pages, size: doc.size });
      return;
    }

    // 1) 채권자 (OCR 문서는 ocr.js가 따로 정리하므로 건너뛴다)
    var credsBefore = agg.creditors.length;
    if (!doc.skipCreditorParse) {
      if (cat === 'creditor' || /개인회생채권자목록|채권자별채권현재액/.test(compact)) {
        var cl = parseCreditorListDoc(doc);
        if (cl.length) {
          cl.forEach(function (c) { agg.creditors.push(c); });
          f.notes.push('채권자 ' + cl.length + '명');
        }
      } else if (cat === 'debt' || /부채증명|채무증명|금융거래확인/.test(compact)) {
        var dl = parseDebtCert(doc);
        if (dl.length) {
          dl.forEach(function (c) { agg.creditors.push(c); });
          f.notes.push('채권자 ' + dl.length + '명');
        } else {
          f.notes.push('부채증명서 — 채권자 자동 추출 0명');
        }
      }
    }

    // 2) 소득 후보
    var inc = [];
    parseWoncheon(doc, inc);
    parsePayrollDeposits(doc, inc);
    parsePayrollSlip(doc, inc);
    parseIncomeCert(doc, inc);
    parseVatCert(doc, inc);
    parseMonthlyIncomeForms(doc, inc);
    if (inc.length) {
      inc.forEach(function (c) { agg.incomeCands.push(c); });
      f.notes.push('소득 후보 ' + inc.length + '개');
    }

    // 3) 관할법원
    var courtFound = [];
    COURTS.forEach(function (ct) {
      var re = new RegExp(ct.replace(/\s+/g, '\\s*'), 'g');
      var mm = compact.match(re);
      if (mm && mm.length) {
        agg.courtCounts[ct] = (agg.courtCounts[ct] || 0) + mm.length;
        agg.courtSources[ct] = agg.courtSources[ct] || [];
        if (agg.courtSources[ct].indexOf(doc.name) < 0) agg.courtSources[ct].push(doc.name);
        courtFound.push(ct);
      }
    });
    if (courtFound.length) f.notes.push('관할법원 추정: ' + courtFound[0]);

    // 4) 보험
    var ins = parseInsuranceContracts(doc);
    if (ins) {
      agg.insurance.contracts = Math.max(agg.insurance.contracts, ins.total);
      agg.insurance.states.active += ins.states.active;
      agg.insurance.states.expired += ins.states.expired;
      agg.insurance.states.mature += ins.states.mature;
      agg.insurance.states.canceled += ins.states.canceled;
      agg.insurance.states.other += ins.states.other;
      ins.companies.forEach(function (c) { if (agg.insurance.companies.indexOf(c) < 0) agg.insurance.companies.push(c); });
      agg.insurance.docs.push(doc.name);
      f.notes.push('보험 ' + (ins.total || (ins.states.active + ins.states.expired + ins.states.mature + ins.states.canceled + ins.states.other)) + '건');
    }
    var rf = parseInsuranceRefund(doc);
    if (rf.refund != null) {
      agg.insurance.refunds.push(rf);
      f.notes.push('해약환급금 ' + fmt(rf.refund) + '원');
    }
    var gs = parseGuaranteeSummary(doc);
    if (gs.refund != null || gs.loan != null || gs.exempt != null) {
      agg.insurance.summaries.push(gs);
    }

    // 5) 재산 신호
    detectAssetSignals(doc, agg);
  }

  /* ───────────── 모델 빌드 ───────────── */
  function dedupeCreditors(list) {
    var out = [], idx = {};
    list.forEach(function (c) {
      if (!c || !c.name) return;
      var key = normName(c.name) + '|' + (c.principal || 0) + '|' + (c.interest || 0);
      if (idx[key] == null) { idx[key] = out.length; out.push(Object.assign({}, c)); }
      else {
        var t = out[idx[key]];
        // 더 자세한 쪽을 유지
        if ((!t.basisDate && c.basisDate)) t.basisDate = c.basisDate;
        if ((!t.cause || t.cause === '채권의 원인 미기재') && c.cause) t.cause = c.cause;
        if ((!t.note) && c.note) t.note = c.note;
        if ((!t.contact || t.contact === '[송달주소 확인] / ') && c.contact && c.contact !== '[송달주소 확인] / ') t.contact = c.contact;
        if ((!t.phone && c.phone)) t.phone = c.phone;
        if ((!t.address && c.address)) t.address = c.address;
        if (c.kind === 'secured' && t.kind !== 'secured') { t.kind = 'secured'; t.securedAmount = c.securedAmount; t.unsecuredBase = c.unsecuredBase; t.security = c.security; t.attach = '○'; }
      }
    });
    return out;
  }

  function dedupeIncome(list) {
    var out = [], byAmt = {};
    list.forEach(function (c) {
      if (!c || !(c.amount > 0)) return;
      var k = Math.round(c.amount / 1000);
      if (byAmt[k] == null) { byAmt[k] = out.length; out.push(Object.assign({}, c)); }
      else if (c.priority < out[byAmt[k]].priority) {
        var old = out[byAmt[k]];
        c.detail = c.detail + ' / ' + old.label;
        out[byAmt[k]] = c;
      }
    });
    out.sort(function (a, b) { return a.priority - b.priority || b.amount - a.amount; });
    out.forEach(function (c, i) { c.key = 'inc' + i; });
    return out;
  }

  function buildReal(agg, meta) {
    var creds = dedupeCreditors(agg.creditors);
    creds.forEach(function (c, i) { c.no = String(i + 1); });

    var inc = dedupeIncome(agg.incomeCands);
    var incLabels = inc.map(function (c) { return c.label; }).join(' ');
    var incomeType = /영업|사업|부가가치세|소득금액/.test(incLabels) && !/급여|원천징수/.test(incLabels) ? '영업소득자' : '급여소득자';

    var courts = Object.keys(agg.courtCounts).sort(function (a, b) { return agg.courtCounts[b] - agg.courtCounts[a]; });
    var courtCands = courts.map(function (c) { return { court: c, count: agg.courtCounts[c], sources: agg.courtSources[c] || [] }; });

    // 보험 요약
    var ins = agg.insurance;
    var refundDoc = null, refundVal = null, loanVal = null, exemptVal = null;
    // 해지예상환급금 문서에서 나온 값을 우선
    var refundsSorted = ins.refunds.slice().sort(function (a, b) { return (b.refund > 0 ? 1 : 0) - (a.refund > 0 ? 1 : 0); });
    if (refundsSorted.length) { refundDoc = refundsSorted[0]; refundVal = refundDoc.refund; loanVal = refundDoc.loan; exemptVal = refundDoc.exempt; }
    if (refundVal == null || refundVal === 0) {
      // 요약 문서 값이 더 있으면 사용
      var bestSum = null;
      ins.summaries.forEach(function (s) { if (s.refund != null && s.refund > 0 && (!bestSum || s.refund > bestSum.refund)) bestSum = s; });
      if (bestSum) { refundVal = bestSum.refund; if (loanVal == null) loanVal = bestSum.loan; if (exemptVal == null) exemptVal = bestSum.exempt; }
      else if (refundVal == null) {
        var anySum = ins.summaries.find(function (s) { return s.refund != null; });
        if (anySum) refundVal = anySum.refund;
      }
    }
    if (loanVal == null) {
      var ls = ins.refunds.find(function (r) { return r.loan != null; }) || ins.summaries.find(function (s) { return s.loan != null; });
      if (ls) loanVal = ls.loan;
    }
    if (exemptVal == null) {
      var es = ins.refunds.find(function (r) { return r.exempt != null; }) || ins.summaries.find(function (s) { return s.exempt != null; });
      if (es) exemptVal = es.exempt;
    }
    var insurance = {
      contracts: ins.contracts,
      states: ins.states,
      companies: ins.companies,
      docs: uniq(ins.docs),
      refund: refundVal,
      refundPositive: (refundVal != null && refundVal > 0),
      hasRefundDoc: (refundDoc != null && refundDoc.refund != null),
      loan: loanVal,
      exempt: exemptVal,
      refundSource: refundDoc ? refundDoc.source : (ins.summaries.length ? ins.summaries[0].source : '')
    };

    // 재산 후보 그룹
    var kindMeta = {
      realestate: { label: '부동산', key: 'realestate' },
      car: { label: '자동차', key: 'car' },
      deposit: { label: '임차보증금', key: 'deposit' },
      bank: { label: '예금', key: 'bank' },
      severance: { label: '예상퇴직금', key: 'severance' }
    };
    var order = ['realestate', 'car', 'deposit', 'bank', 'severance'];
    var assets = [];
    order.forEach(function (kind) {
      var sigs = agg.assetSignals.filter(function (s) { return s.kind === kind; });
      if (!sigs.length) return;
      var sources = uniq(sigs.map(function (s) { return s.source; }));
      var amt = 0, notes = [];
      sigs.forEach(function (s) { if (s.amount > amt) amt = s.amount; if (s.note && notes.indexOf(s.note) < 0) notes.push(s.note); });
      assets.push({
        key: kind, kind: kind, label: kindMeta[kind].label,
        amount: amt, sources: sources,
        sourceText: sources.join(', '),
        note: notes.join(' · ')
      });
    });

    var textCount = agg.files.filter(function (f) { return !f.isScan && !f.skipped && !f.error; }).length;
    var scanCount = agg.scans.length;
    return {
      loaded: true,
      analyzedAt: Date.now(),
      files: agg.files,
      summary: {
        pdfCount: agg.files.filter(function (f) { return !f.skipped; }).length,
        textCount: textCount,
        scanCount: scanCount,
        skippedMerged: agg.skippedMerged || 0,
        dupes: agg.dupes || 0,
        otherCount: meta.otherCount || 0,
        csvCount: meta.csvCount || 0,
        uploadedCount: meta.uploadedCount || 0,
        totalPages: agg.files.reduce(function (a, f) { return a + (f.pages || 0); }, 0)
      },
      creditors: creds,
      incomeCandidates: inc,
      incomeType: incomeType,
      courts: courtCands,
      insurance: insurance,
      assets: assets,
      scans: agg.scans,
      notes: agg.notes,
      catCounts: agg.catCounts
    };
  }

  /* ───────────── 진입점: 파일 목록 분석 ───────────── */
  T.analyzeFiles = async function (fileList, onProgress) {
    var files = Array.prototype.slice.call(fileList || []);
    onProgress = onProgress || function () {};
    var agg = createAgg();
    var jobs = [], csvJobs = [], otherCount = 0, csvCount = 0, uploadedCount = files.length;
    var totalBytes = files.reduce(function (a, f) { return a + (f.size || 0); }, 0);

    onProgress({ phase: 'read', label: 'ZIP·PDF 목록을 펼치는 중…', done: 0, total: files.length, pct: 4 });

    for (var fi = 0; fi < files.length; fi++) {
      var f = files[fi];
      var ext = extOf(f.name);
      try {
        if (ext === 'zip') {
          var buf = await f.arrayBuffer();
          var zip = await root.JSZip.loadAsync(buf, { decodeFileName: decodeZipName });
          var keys = Object.keys(zip.files).filter(function (k) {
            var bn = baseName(k);
            if (zip.files[k].dir) return false;
            if (/^__MACOSX\//.test(k) || bn === '.DS_Store' || /^\._/.test(bn) || bn === 'Thumbs.db') return false;
            return true;
          });
          var pdfKeys = keys.filter(function (k) { return extOf(k) === 'pdf'; });
          var hasIndividuals = pdfKeys.filter(function (k) { return !/통합|00_/.test(baseName(k)); }).length >= 2;
          for (var ki = 0; ki < keys.length; ki++) {
            var key = keys[ki];
            var kext = extOf(key);
            var bn = baseName(key);
            var zobj = zip.files[key];
            var size = (zobj._data && zobj._data.uncompressedSize) || 0;
            if (kext === 'pdf') {
              if (hasIndividuals && /(통합|제출본_통합)/.test(bn) && /^00_/.test(bn)) {
                agg.skippedMerged++;
                continue;
              }
              jobs.push({ name: bn, path: key, size: size, zipName: f.name, getBytes: (function (o) { return function () { return o.async('uint8array'); }; })(zobj) });
            } else if (kext === 'csv') {
              csvCount++;
              csvJobs.push({ name: bn, zipName: f.name, getText: (function (o) { return function () { return o.async('string'); }; })(zobj) });
            } else {
              otherCount++;
            }
          }
        } else if (ext === 'pdf') {
          var pbuf = new Uint8Array(await f.arrayBuffer());
          jobs.push({ name: f.name, size: f.size, zipName: null, getBytes: (function (buf) { return function () { return Promise.resolve(buf); }; })(pbuf) });
        } else if (ext === 'csv') {
          csvCount++;
          csvJobs.push({ name: f.name, zipName: null, getText: function () { return f.text(); } });
        } else {
          otherCount++;
        }
      } catch (err) {
        agg.notes.push('파일을 읽지 못했습니다: ' + f.name + ' (' + (err && err.message || err) + ')');
      }
    }

    // 중복 PDF 제거 (같은 파일명+크기)
    var seen = {}, deduped = [];
    jobs.forEach(function (j) {
      var k = j.name.toLowerCase() + '|' + (j.size || 0);
      if (seen[k]) { agg.dupes++; return; }
      seen[k] = 1; deduped.push(j);
    });
    jobs = deduped.slice(0, MAX_PDF_JOBS);
    if (deduped.length > MAX_PDF_JOBS) agg.notes.push('PDF가 너무 많아 앞 ' + MAX_PDF_JOBS + '개만 분석했습니다.');

    // PDF 순차 분석
    for (var ji = 0; ji < jobs.length; ji++) {
      var job = jobs[ji];
      var pct = jobs.length ? Math.round(8 + (ji / jobs.length) * 86) : 94;
      onProgress({ phase: 'pdf', label: 'PDF 글자 읽는 중 (' + (ji + 1) + '/' + jobs.length + ')', current: job.name, done: ji, total: jobs.length, pct: pct });
      var doc = { name: job.name, base: stripExt(job.name), size: job.size, zipName: job.zipName, pages: 0, chars: 0, texts: [], text: '', isScan: true, category: 'other' };
      try {
        var bytes = await job.getBytes();
        var res = await readPdf(bytes);
        doc.pages = res.pages; doc.chars = res.chars; doc.texts = res.texts; doc.text = res.texts.join('\n'); doc.isScan = res.isScan;
        ingestPdf(doc, agg);
      } catch (err) {
        doc.isScan = true;
        doc.error = (err && err.message) || String(err);
        doc.category = classify(doc.name, '');
        agg.files.push({ name: doc.name, base: doc.base, size: doc.size, pages: 0, chars: 0, isScan: true, category: doc.category, zipName: doc.zipName, notes: ['PDF 열기 실패: ' + doc.error], error: doc.error });
        agg.scans.push({ name: doc.name, category: doc.category, pages: 0, size: doc.size });
      }
      // 이벤트 루프 양보 (UI 진행률 표시)
      if (ji % 2 === 1) await new Promise(function (r) { setTimeout(r, 0); });
    }

    // CSV 안의 채권자목록
    for (var ci = 0; ci < csvJobs.length; ci++) {
      try {
        var txt = await csvJobs[ci].getText();
        var cc = parseCreditorCsv(txt, csvJobs[ci].name);
        if (cc.length) {
          cc.forEach(function (c) { agg.creditors.push(c); });
          agg.notes.push('CSV에서 채권자 ' + cc.length + '명 인식 (' + csvJobs[ci].name + ')');
        }
      } catch (e) {}
    }

    onProgress({ phase: 'calc', label: '공식표 기준으로 초안을 계산하는 중…', done: jobs.length, total: jobs.length, pct: 97 });
    await new Promise(function (r) { setTimeout(r, 0); });

    var real = buildReal(agg, { otherCount: otherCount, csvCount: csvCount, uploadedCount: uploadedCount });
    real.totalBytes = totalBytes;
    /* 스캔본 OCR(v3)이 필요할 때만 원본 파일에서 다시 읽도록 File 목록을 숨은 속성으로 붙여 둔다 */
    try { Object.defineProperty(real, '_ocrInputs', { value: files, enumerable: false, configurable: true }); }
    catch (e) { real._ocrInputs = files; }
    onProgress({ phase: 'done', label: '분석 완료', done: jobs.length, total: jobs.length, pct: 100 });
    return real;
  };

  /* ───────────── v3 OCR: 스캔본 PDF 들의 원본 바이트를 다시 꺼내는 도우미 ─────────────
   * analyzeFiles가 남긴 scans(name·size·pages·category)와 원본 File 목록을 매칭해
   * 해당 스캔본 PDF만 읽어 온다. 읽은 내용은 브라우저 메모리 안에서만 쓰고 버린다. */
  T.collectScanJobs = async function (files, scans) {
    var want = {};
    (scans || []).forEach(function (s) {
      if (!s || !s.name || !(s.pages > 0)) return;
      want[s.name + '|' + (s.size || 0)] = s;
    });
    var out = [];
    for (var fi = 0; fi < (files || []).length; fi++) {
      var f = files[fi];
      var ext = extOf(f.name);
      try {
        if (ext === 'zip') {
          var buf = await f.arrayBuffer();
          var zip = await root.JSZip.loadAsync(buf, { decodeFileName: decodeZipName });
          var keys = Object.keys(zip.files).filter(function (k) {
            var bn = baseName(k);
            if (zip.files[k].dir) return false;
            if (/^__MACOSX\//.test(k) || bn === '.DS_Store' || /^\._/.test(bn) || bn === 'Thumbs.db') return false;
            return true;
          });
          for (var ki = 0; ki < keys.length; ki++) {
            var key = keys[ki];
            if (extOf(key) !== 'pdf') continue;
            var bn2 = baseName(key);
            var zobj = zip.files[key];
            var size = (zobj._data && zobj._data.uncompressedSize) || 0;
            var sc = want[bn2 + '|' + size];
            if (!sc) continue;
            out.push({
              name: bn2, category: sc.category, pages: sc.pages, size: size, zipName: f.name,
              getBytes: (function (o) { return function () { return o.async('uint8array'); }; })(zobj)
            });
          }
        } else if (ext === 'pdf') {
          var sc2 = want[f.name + '|' + (f.size || 0)];
          if (!sc2) continue;
          out.push({
            name: f.name, category: sc2.category, pages: sc2.pages, size: f.size, zipName: null,
            getBytes: (function (file) { return function () { return file.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }; })(f)
          });
        }
      } catch (e) { /* 읽지 못한 파일은 건너뛴다 */ }
    }
    return out;
  };

  T._internal = {
    classify: classify, parseCreditorListDoc: parseCreditorListDoc, parseDebtCert: parseDebtCert,
    parseCreditorCsv: parseCreditorCsv, meaningfulChars: meaningfulChars, decodeZipName: decodeZipName,
    parseCsvText: parseCsvText,
    createAgg: createAgg, ingestPdf: ingestPdf, normName: normName, normDate: normDate, stripExt: stripExt
  };
})(typeof window !== 'undefined' ? window : this);

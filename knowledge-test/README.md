# THE L · INSIGHTS — 개인회생·파산 백과 v1.1 (테스트 빌드 · 라이브 테스트)

더엘법무사사무소 **개인회생·파산 백과(SEO·GEO/AEO)** 의 **v1.1 업그레이드 빌드**입니다.
기존 운영 시스템·`thellaw.kr` 홈페이지·운영관리 앱(`thellaw-ops` 기존 파일)은 전혀 수정하지 않았습니다.

## v1.1에서 새로 반영한 것 (검수 의견 IMG_2930~2932)
1. **검색 허브 업그레이드 (`index.html`)**
   - 히어로: `THE L · INSIGHTS` / `개인회생·파산 백과` / `궁금한 법률정보를 쉽고 정확하게.` / 검색창 `월급 250인데 개인회생 될까요?`
   - 검색창 아래 **추천 검색어 칩 4개**: `배우자 몰래` · `자동차 유지` · `통장 압류` · `변제금` (누르면 즉시 검색)
   - 신뢰 한 줄: `법무사가 직접 검수한 법률정보 · 검수 완료된 정보만 공개합니다.` (그 아래 테스트 빌드 안내로 검수 대기 30개 상태를 정직하게 표시)
   - **`많이 찾는 질문 TOP 3`** (`01 회사에서 알게 되나요?` → `02 배우자 몰래 신청할 수 있나요?` → `03 자동차를 유지할 수 있나요?`, 골드 번호)
2. **일상어 유의어 검색 사전 내장 (`SYNONYMS`)**
   - `남편 몰래` · `아내 몰래` · `와이프` · `차 뺏기나요` · `차량 압류` · `빚 때문에 힘들어요` · `독촉` · `통장 묶임` · `급여 차압` · `직장 짤리나` · `프리랜서` · `주식` · `코인` · `도박` · `집 날아가나` 등을 검색하면 관련 Q&A가 바로 매칭됩니다.
   - 검색이 질문·키워드뿐 아니라 상세 설명·추가 Q&A·법적 근거 문장까지 훑고, 유의어로 바꿔 찾은 경우 결과 위에 `‘남편’ → ‘배우자’` 안내를 보여 줍니다.
3. **관리자 화면 `카드형 → 업무용 목록형 테이블` (`admin/index.html`)**
   - 상단 요약 3칸: **`검수 대기 30`** | **`공개 완료 0`** | **`업데이트 필요 0`** (누르면 해당 항목만 보기)
   - 한 줄 필터 바: `질문 검색` 입력칸 + `카테고리 ∨` 드롭다운
   - 목록형 테이블 `질문 | 상태` — 행을 누르면 모달 편집기에서 **AI 초안 → 법무사 검수 → 관리자 승인 → 공개 게시** 4단계 관리 (+반려·업데이트 필요 표시·추가·수정·삭제·JSON 내보내기/불러오기)
4. **기존 v1 장점 유지** — 독립 Q&A 30개(`qna/{slug}/index.html`), 카테고리 6개, 두괄식 핵심 답변, `검수 대기` 배지, FAQPage/BreadcrumbList JSON-LD, `sitemap.xml`, `robots.txt`, `llms.txt`, 0건 검색 시 `비공개로 1:1 답변 받기`(DB 전환) 버튼, 투트랙 CTA.

## 라이브 테스트 링크 (테스트 전용 · noindex)
- **https://duswldi8928-prog.github.io/thellaw-ops/knowledge-test/**
- `thellaw-ops` 저장소의 **새 폴더 `knowledge-test/`** 로만 배포했습니다. 루트 `index.html`·`calendar/`·`tracker/`·`partner/`·`debt-center-test/`·`docs/` 등 기존 파일은 바꾸지 않았습니다.
- 테스트용이므로 이 폴더의 **모든 HTML에 `<meta name="robots" content="noindex, nofollow">`** 가 붙어 있습니다. 검색엔진·AI 검색에 노출되지 않습니다.
- **정식 오픈 시**: `thellaw.kr/knowledge/` 로 이전하고 빌드 설정(`build.py`의 `NOINDEX = False`)에서 `noindex` 를 해제합니다. canonical·JSON-LD·sitemap 주소는 처음부터 정식 주소(`https://www.thellaw.kr/knowledge/`) 기준으로 되어 있습니다.
- 관리자 화면 테스트 링크: **https://duswldi8928-prog.github.io/thellaw-ops/knowledge-test/admin/** (내부 전용 · noindex)

## 구성
- `index.html` — 검색 허브 (히어로·추천 검색어 칩·신뢰 한 줄·많이 찾는 질문 TOP 3·6개 카테고리 타일·자주 묻는 질문 30·0건 이탈 방지 1:1 답변 버튼·투트랙 CTA)
- `category/{slug}/index.html` — 카테고리 6개 목록 페이지
- `qna/{slug}/index.html` — 핵심 질문 30개 독립 URL 페이지 (핵심 답변 · 상세 설명 · 법적 근거 · 검수 상태 · 검수자 · 최종 수정일 · FAQPage/BreadcrumbList JSON-LD · canonical · OG)
- `admin/index.html` — 코딩 없는 관리자 화면 (noindex, nofollow). 목록형 테이블 + 3칸 요약 + 필터 바 + 모달 편집기(4단계 상태 관리·반려·업데이트 필요), 추가·수정·삭제, JSON 내보내기/불러오기, (접기) 퍼널 추적 설계표·작업 로그
- `sitemap.xml` — 홈 + 카테고리 6 + Q&A 30 (37개 URL, 정식 주소 기준)
- `robots.txt` — 정식 오픈용 정책 파일 (공개 검색엔진·AI 검색 크롤러 허용 / 내부 화면 차단). 테스트 배포에는 적용하지 않음
- `llms.txt` — AI 검색용 구조 안내
- `data/qna.json` — 전체 데이터(관리자 내보내기 파일과 같은 형식, `needsUpdate` 필드 포함)

## 미리보기 방법 (내려받은 ZIP)
1. `index.html`을 브라우저로 엽니다 (더블클릭으로도 대부분 동작).
2. 관리자 저장(localStorage)과 설정을 정확히 확인하려면 폴더에서 로컬 서버를 실행하는 것을 권장합니다:
   `python3 -m http.server 8080` → `http://localhost:8080/index.html`
3. 관리자 화면: `admin/index.html` (공개 허브의 ‘승인 완료분만 보기’는 `index.html?mode=published`)

## 테스트 빌드에서 시뮬레이션되는 부분
- 관리자 화면의 변경(단계 이동·반려·공개·추가·수정·삭제)은 **이 브라우저의 localStorage에만** 저장됩니다(외부 전송 0건).
- 허브는 관리자 화면이 저장한 상태를 읽어 **‘승인 완료분만 보기’** 필터에 반영합니다. (예: 관리자에서 한 글을 ‘공개 게시’로 바꾸면 허브의 승인 완료분 목록에 나타남)
- ‘JSON 내보내기’ 파일을 개발 담당에게 주시면 정적 페이지·sitemap·qna.json에 반영됩니다.
- 실제 운영에서는 서버 기반 저장·관리자 인증·권한 분리·검수 이력·변경 기록이 필요합니다(현재는 테스트용 브라우저 로컬 저장).

## 연결 링크 (테스트 기준)
- `내 예상 변제금 알아보기` → **https://www.thellaw.kr/debt-center-test** (채무 솔루션 센터 테스트 화면)
- `24시간 비공개 사전상담 접수` → **https://www.thellaw.kr/debt-center-test** (위 테스트 화면의 비공개 사전상담 버튼으로 연결)
- 문의처: `https://www.thellaw.kr/`
- 모든 CTA에는 `utm_source=insights` · `utm_campaign=kc_calc/kc_consult` · `kc_from` · `kc_q` 가 자동으로 붙습니다.

## 검수 상태에 대해
초기 30개는 모두 **검수 대기**(AI 초안)이며, 각 페이지에 `검수 대기` 배지 · `검수자: 법무사 검수 예정` · `최종 수정일: 2026-12-26`이 표시됩니다.
법무사 검수 전에는 ‘검수 완료’로 표시하지 않습니다. 일부 수치·기준은 `법무사 검수 시 확인`으로 표시해 두었습니다.

## 개인정보·내부정보 분리
- 백과 HTML·JSON 어디에도 고객 이름·연락처·사건번호·관리자 비밀번호·시트 URL이 없습니다.
- 내부 화면(`/admin/`, `/partner/`, `/tracker/`, `/ops/`, `/knowledge/admin/`)은 `robots.txt`에서 차단하고, 관리자 페이지에는 `<meta name="robots" content="noindex, nofollow">`를 넣었습니다.

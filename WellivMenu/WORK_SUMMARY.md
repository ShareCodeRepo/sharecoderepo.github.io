# WellivMenu 작업 요약

## 1. 앱 동작 복구
- 문제: `/api/menu`가 `502 crawl_failed` 반환.
- 원인: Cloudflare Browser Run(Playwright) 실행 실패
  - `429 Rate limit exceeded`
  - 간헐적 `ERR_BLOCKED_BY_CLIENT`
- 조치:
  - `worker/menu.js`에서 Playwright/Browser Run 의존 제거
  - 직접 `fetch` + `TextDecoder("euc-kr")` + HTML 파싱으로 변경
  - `worker/parse.js`에 `parseMenuHtml(html)` 추가
- 배포: Cloudflare Worker 배포 완료
- 검증: API 정상 응답, GitHub Pages 앱에서 메뉴 정상 표시

## 2. 우즈벡어 번역 개선
- 기존 `UZ_PHRASES`를 Google Translate 기반으로 212개 항목 재생성
- 카테고리 번역 보강 (한식, 간편식, 선식, 주식, 샐러드, 컵밥, 음료 등)
- 부자연스러운 표현 일부 수동 보정
  - 예: `Susan yog'i` → `kunjut yog'i`
- 남은 과제:
  - 고유명사/일부 메뉴명은 추가 현지 검수 필요

## 3. 변경 파일
- `worker/menu.js`
- `worker/parse.js`
- `worker/uz-dict.js`

## 4. 커밋
- `ba407b6` Fix WellivMenu: replace Browser Run crawl with direct fetch and refresh Uzbek translations

## 5. 현재 상태
- 앱 동작: 정상
- API: 정상
- 우즈벡어: 커버리지 대폭 개선, 추가 현지 검수 여지 있음
PY
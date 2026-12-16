---
name: skt-scroll-reading
description: 긴 글 화면을 "시장 이야기 글" SKT형 스크롤 읽기(왼쪽 제목·목차 고정 + 오른쪽 본문) 스타일로 만들거나 맞출 때 사용 - "SKT 스타일로", "시장 이야기 글처럼", "스크롤 읽기형으로" 요청
---

# SKT형 스크롤 읽기 스타일

트리거 예시: "이 페이지도 SKT 스타일로", "시장 이야기 글처럼 바꿔", "왼쪽 목차 고정 스크롤로"

## 원본 (복사 금지, 재사용)

- 기준 원본: `css/briefing-post.css`의 `.nbp-layout` (시장 이야기 글)
- 적용 사례: `css/learn-cards.css` 하단 `html.lsk-on` 블록 + `js/learn-cards.js` `buildSideLayout` (경제이야기, PR #1566)
- 새 화면에 적용할 때는 먼저 위 두 곳을 읽고 같은 수치를 쓴다. 값이 달라지면 원본을 고치고 이 문서를 갱신한다.

## 확정 수치 (PC, min-width 1001px)

| 요소 | 값 |
|---|---|
| 전체 폭 | max-width 1440px |
| 단 구성 | grid `minmax(280px,398fr) minmax(0,750fr)`, 간격 `clamp(48px,6.4vw,92px)` |
| 왼쪽 단 | `position:sticky; top:32px`, 스크롤바 숨김 |
| 큰 제목 | 명조(`--font-serif`) 400, `clamp(30px,2.6vw,40px)`/1.5, 자간 -.03em, keep-all |
| 목차 | Pretendard 700 20px/1.6, 위아래 1px 선, 기본 `#c4c4c4` → hover `#767676` → 현재 위치 검정 |
| 본문 p·li | 24px / 1.8, 라이트 `#484848` |
| 본문 강조 b·strong | Pretendard 600, `#000` |
| 본문 안 소제목 h2 | Pretendard 700 18px 라벨, 섹션 아래 여백 72px |
| 캡션·출처·표 | 16px/1.7, 표 셀 18px |
| 배경 | 라이트 흰색, 카드 박스·그림자·둥근 모서리 없음 |

## 규칙

- 1000px 이하(모바일)는 한 단 기존 모습을 유지한다.
- 다크모드는 목차 기본색 `#5b6a85`, 현재 위치는 화면 잉크색.
- 목차 현재 위치(`li.is-on`)는 스크롤 위치로 JS가 표시한다 - 기존 `buildSideLayout` 방식을 재사용.
- 마켓 브리핑 단락 제목은 h2 → section 안 h2 → 칸 하나 표 → h3 → 굵은 번호 줄 순으로 찾는다(2026-12-16). 제목 막대·앞 번호·글머리 동그라미·카드 테두리는 쓰지 않는다.
- 루트 클래스(`html.lsk-on` 같은)로 켜고 끄게 해 기존 화면을 깨지 않는다.
- 배포·작업이력은 CLAUDE.md 공통 규칙을 따른다.

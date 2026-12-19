# 블로그·GitHub·티스토리 작업 규칙 (2026-12-20)

- 저장소 tistory-ticker(master 하나, push가 Oracle·Pages 반영). `skin.html` 고정, 화면은 외부 CSS·JS로만. 양식은 저장소 원본을 매번 읽어 사용
- 공용 CSS: `style.css`, `css/briefing-post.css`, `css/ui-system.css`, `js/skin-main.js`. 마켓 브리핑 양식 `docs/MARKET_BRIEFING_POST_TEMPLATE.md`
- 홈 시장 이야기·경제이야기 카드형 교체(2026-12-11), 모바일 하단 탭바 개편, 종목 스토리 카드

## 티스토리 글쓰기 자동화
- 브라우저 자동화, 임시저장까지만(발행은 직접), 로그인은 사람
- 마지막에 공용 CSS 최종 미리보기 필수

## 배포·승인
- tistory-ticker 개발이 끝나면 따로 확인받지 말고 push해서 배포·적용까지 진행. 적용 후 실제 반영 경로(Pages·Oracle)에서 정상 반영 여부를 확인하고 보고
- 예외(사전 승인 필요): autotrader-private/main, 실계좌 주문, 실제 장부 삭제, 운영 서비스 재시작

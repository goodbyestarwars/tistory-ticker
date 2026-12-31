# 마켓 브리핑 글 양식 (2026-12-10 확정 · ChatGPT·Claude 공용)

티스토리 "마켓 브리핑" 카테고리 글 본문 HTML 양식이다. 어떤 AI가 쓰든 이 문서만 보고 같은 결과를 내야 한다.
사이트(`js/skin-main.js` + `css/briefing-post.css`)는 이 카테고리 글에 같은 디자인을 자동으로 다시 입힌다. 인라인 스타일은 티스토리 앱·RSS에서도 같게 보이게 하는 폴백이다.

원문(raw): https://raw.githubusercontent.com/goodbyestarwars/tistory-ticker/master/docs/MARKET_BRIEFING_POST_TEMPLATE.md

## 출력 규칙

1. 결과는 티스토리 HTML 편집기에 그대로 붙여 넣을 **HTML 코드 블록 하나**. `<html>`·`<head>`·`<style>`·`<script>`·class 없이 **인라인 `style=""`만** 쓴다.
2. 순서: 기준일 줄 → 본문(제목·문단·표·그래프 반복) → 자료 출처 → 작성기준 한 줄.
3. **제목**: 아래 h2 그대로. 위·아래 1px 얇은 선, 검정 `#111111`, 명조, `1.12em`. **번호(1. / Q1. 등)를 붙이지 않는다.** 첫 제목만 `margin:0 0 14px`.
4. **표·그래프**: 상자 배경 `#FAF8F3`, 표 칸은 왼쪽 정렬·검은 글자, 본문 전체 폭(620/680px 고정 금지). 열 비율은 `<colgroup>`.
5. 투자 주체(개인·외국인·기관) 표의 첫 머리칸은 반드시 **"오늘의 행동"**.
6. 숫자 강조: 상승·플러스 `#d60000` 굵게, 하락·마이너스 `#1261c4` 굵게. 그 밖 강조는 `<b>`만. 종목명 앞에 `$`.
7. 문체: 음슴체(개조식, "~중임/~정리").
8. **출처**: 링크 글자는 `뉴스이름 | 제목`. 실제 확인한 원문 URL만 쓴다. URL·제목을 지어내지 않는다. 확인 못 한 자료는 빼고 그 사실을 알린다.
9. 금지: 둥근 띠 제목, 굵은 검정 윗선, 포스트잇(노란 배경·그림자) 상자, 글꼴·자간·장평 지정, 620px 고정 표.

## 표·그래프 색 (2027-01-01 사용자 확정, 이야기 시리즈 공통)

시장 이야기와 경제 이야기에 똑같이 적용한다.

- **표**: 머리칸과 모든 칸 왼쪽 정렬, 글자는 검정. 표 안 링크도 검정.
- **청록 글자 금지**: 제목·본문·표 어디에도 청록(`#075759` 등)을 쓰지 않는다. 상승 빨강·하락 파랑만 예외.
- **막대그래프**: 보통 막대는 회색 `#C9CBCE`, 강조할 막대만 검정 `#111111`. 청록 막대 금지.
- **단독 그래프**(한 가지 값만 보여 주는 그래프): 검정. 시간 순서면 막대 대신 **검은 선 그래프**로 그린다.
- +·-로 오르내림을 보이는 막대는 빨강·파랑을 유지하고, 여러 대상을 색으로 나눈 선·원그래프는 구분색을 유지한다.
- 이미 올린 글은 사이트가 자동으로 바꿔 보인다(`js/skin-main.js` `NineStoryCharts`, `css/briefing-post.css` `.nbp-bar`·`.nbp-line`). 새 글은 처음부터 이 색으로 쓴다.

## 조각별 HTML

기준일 줄(글 맨 위):
```html
<p style="margin:0 0 18px;padding:0 0 12px;border-bottom:1px solid #ECE8E1;font-size:13px;line-height:1.7;color:#888888;">기준일 YYYY.MM.DD(요일) 오전/오후 KST · MM.DD(요일) 정규장 확정 종가 · 배당·세금·거래비용 제외</p>
```

제목(첫 제목은 margin만 `0 0 14px`):
```html
<h2 style="margin:36px 0 14px;padding:10px 2px;border:0;border-top:1px solid #ECE8E1;border-bottom:1px solid #ECE8E1;background:none;color:#111111;font-family:'Noto Serif KR',serif;font-size:1.12em;font-weight:700;line-height:1.45;">제목 텍스트</h2>
```

표(열 수에 맞게 `<col>`·칸만 조정):
```html
<div style="max-width:100%;overflow-x:auto;box-sizing:border-box;margin:8px auto 20px;padding:6px 12px;border-radius:14px;background:#FAF8F3;">
  <table style="width:100%;max-width:100%;margin:0 auto;border-collapse:collapse;font-family:inherit;font-size:inherit;text-align:left;">
    <colgroup><col style="width:34%;"><col style="width:33%;"><col style="width:33%;"></colgroup>
    <thead>
      <tr>
        <th style="padding:8px 10px;border-bottom:1px solid #ECE8E1;font-weight:700;text-align:left;">오늘의 행동</th>
        <th style="padding:8px 10px;border-bottom:1px solid #ECE8E1;font-weight:700;text-align:left;">코스피</th>
        <th style="padding:8px 10px;border-bottom:1px solid #ECE8E1;font-weight:700;text-align:left;">코스닥</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #ECE8E1;text-align:left;font-weight:700;">외국인</td>
        <td style="padding:8px 10px;border-bottom:1px solid #ECE8E1;text-align:left;"><b style="color:#d60000;">+0,000억</b></td>
        <td style="padding:8px 10px;border-bottom:1px solid #ECE8E1;text-align:left;"><b style="color:#1261c4;">-000억</b></td>
      </tr>
    </tbody>
  </table>
</div>
```

그래프 상자(SVG 또는 이미지):
```html
<div style="margin:18px auto;padding:18px;border-radius:14px;background:#FAF8F3;text-align:center;">
  <!-- <svg viewBox="..." style="max-width:100%;height:auto;">…</svg> 또는 <img src="..." style="max-width:100%;height:auto;"> -->
</div>
```

막대그래프(강조 줄만 검정·굵게, 폭 %는 최댓값=100 기준):
```html
<div style="margin:18px auto;padding:18px;border-radius:14px;background:#FAF8F3;">
  <div style="display:flex;align-items:center;margin:0 0 6px;font-size:13px;line-height:1.5;"><span style="flex:0 0 82px;white-space:nowrap;">5월</span><span style="flex:1 1 auto;display:flex;"><span style="flex:0 0 93%;display:block;height:16px;border-radius:3px;background:#C9CBCE;">&nbsp;</span></span><span style="flex:0 0 70px;text-align:right;">8,476.15</span></div>
  <div style="display:flex;align-items:center;margin:0 0 6px;font-size:13px;line-height:1.5;"><span style="flex:0 0 82px;white-space:nowrap;"><b>6/22 최고</b></span><span style="flex:1 1 auto;display:flex;"><span style="flex:0 0 100%;display:block;height:16px;border-radius:3px;background:#111111;">&nbsp;</span></span><span style="flex:0 0 70px;text-align:right;"><b>9,114.55</b></span></div>
</div>
```

자료 출처(제목 1개 + 자료마다 한 줄):
```html
<h2 style="margin:40px 0 8px;padding:16px 0 0;border:0;border-top:1px solid #ECE8E1;background:none;font-family:inherit;font-size:13px;font-weight:700;line-height:1.6;">자료 출처</h2>
<p style="margin:0 0 6px;font-size:13px;line-height:1.75;"><a href="확인한 원문 URL" target="_blank" rel="noopener noreferrer" style="font-size:inherit;line-height:inherit;text-decoration:underline;text-underline-offset:2px;">뉴스이름 | 제목</a></p>
```

작성기준(글 마지막 한 줄):
```html
<p style="margin:24px 0 0;font-size:13px;line-height:1.7;color:#888888;">작성기준 YYYY.MM.DD(요일) 오전/오후 KST · 데이터 기준 · 투자 권유 아님</p>
```

## 출력 전 검사

- 깨진 문자(`�`)·반복 문자 없음
- 제목 전부 위 h2 그대로, 번호 없음, 첫 제목 위 여백 0
- 표·그래프 `#FAF8F3` 상자·전체 폭, 표 칸 왼쪽 정렬·검은 글자, 막대 회색(강조만 검정), 단독 그래프 검은 선, `colgroup` 수 = 열 수
- 투자 주체 표 머리칸 "오늘의 행동"
- 출처 `뉴스이름 | 제목` + 실제 URL, 글 끝 작성기준 한 줄

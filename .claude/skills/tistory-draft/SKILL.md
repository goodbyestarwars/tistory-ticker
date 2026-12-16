---
name: tistory-draft
description: 티스토리(ghlee) 글을 브라우저 자동화로 임시저장할 때 사용 - Codex는 Playwright MCP, Claude는 내장 브라우저. 본문은 tistory-post-html 양식, 마지막은 공용 CSS 최종 미리보기
---

# 티스토리 임시저장 자동화 (Codex·Claude 공용)

트리거 예시: "티스토리에 임시저장해", "브리핑 올려줘(임시저장)", "이 HTML 티스토리에 넣어줘"

티스토리 공식 Open API는 없다. 브라우저로 글쓰기 화면을 조작한다.

## 원칙

- **임시저장까지만** 한다. 발행(`#publish-layer-btn`, "완료")은 사용자가 그 글을 명시해 요청하고 확인한 경우에만 누른다.
- **마지막은 반드시 공용 CSS 최종 미리보기**를 사용자에게 보여준다(2026-12-17 사용자 지시). 이 단계 없이 완료로 보고하지 않는다.
- 비밀번호·인증번호를 코드·설정·로그에 넣지 않는다. 로그인은 사용자가 직접 한다(카카오 계정 + 문자 2단계 인증 또는 카카오톡 QR).
- 캡차·보안 확인이 뜨면 우회하지 않고 멈춘 뒤 알린다.
- `skin.html`·`style.css`는 수정하지 않는다. 이 절차는 글 본문만 다룬다.
- 결과는 3줄로 요약 보고한다.

## 본문 HTML

- 마켓 브리핑 본문은 `docs/MARKET_BRIEFING_POST_TEMPLATE.md`(공용 원본)와 `.claude/skills/tistory-post-html/SKILL.md`(검수 목록)를 그대로 따른다. 여기서 양식을 다시 정의하지 않는다.
- 요점: 인라인 `style=""`만, class·`<style>`·`<script>` 금지. 사이트 `js/skin-main.js` + `css/briefing-post.css`가 '마켓 브리핑' 카테고리 글에 공용 디자인을 다시 입힌다. 그래서 **카테고리는 반드시 '마켓 브리핑'**.
- 모양 기준 글: https://ghlee.tistory.com/1319 , https://ghlee.tistory.com/1320

## 도구 준비

### Codex (Playwright MCP, PC 로컬)

`~/.codex/config.toml`:

```toml
[mcp_servers.playwright]
command = "npx"
args = ["@playwright/mcp@latest", "--browser", "chrome", "--user-data-dir", "C:\\mcp\\playwright-tistory"]
```

- `--user-data-dir`로 전용 프로필을 고정해야 카카오 로그인이 다음 실행에도 유지된다. 평소 쓰는 Chrome 프로필을 지정하지 않는다.
- 첫 실행 때 열린 창에서 사용자가 직접 로그인한다. 이후에는 세션이 만료될 때만 다시 로그인한다.
- 쓰는 도구: `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_evaluate`, `browser_network_requests`, `browser_take_screenshot`.

### Claude (데스크톱 앱 내장 브라우저)

- `mcp__Claude_Browser__*` / `mcp__remote-devices__Claude_Browser__*` 도구. 로그인 필요 시 `browser_form_request`(로그인 카드), 2단계 인증칸은 `fields:[{ref, kind:"code"}]`, `with_code:true`.

## 절차

1. 본문 HTML을 위 양식대로 만들고 `tistory-post-html` 검수 목록을 통과시킨다(사용자가 준 HTML이면 그대로 쓴다). `posts/<날짜>-<주제>.html`에 저장한다.
2. `https://www.tistory.com/` 를 열어 `/manage` 링크로 로그인 여부를 확인한다. 없으면 `https://www.tistory.com/auth/login` → "카카오계정으로 로그인" → 사용자가 로그인.
3. `https://ghlee.tistory.com/manage/newpost` 로 이동한다.
4. 페이지 안에서 실행(Codex: `browser_evaluate`, Claude: `javascript_tool`):

```js
const TITLE = '글 제목';
const CATEGORY_ID = '1287523';   // 마켓 브리핑
const HTML = '...본문 HTML...';
const setVal = (el, v) => {
  const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  d.set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
setVal(document.querySelector('#post-title-inp'), TITLE);
document.querySelector('#category-btn').click();
await new Promise(r => setTimeout(r, 400));
document.querySelector('#category-item-' + CATEGORY_ID).click();
tinymce.activeEditor.setContent(HTML);
tinymce.activeEditor.fire('change');
```

5. 태그가 있으면 `#tagText`에 입력 후 Enter(태그마다 반복).
6. 하단 "임시저장" 버튼을 누른다.
7. 저장 확인: 상단 "작성 중인 글이 저장되었습니다." 또는 네트워크 `POST https://ghlee.tistory.com/manage/drafts → 200`.
8. **최종 미리보기(필수)** — 아래.
9. 3줄 보고 + 미리보기 캡처 첨부.

## 최종 미리보기 (공용 CSS)

임시저장 글은 공개 주소가 없다. 저장소 도구로 사이트와 같은 화면을 만든다.

```bash
node scripts/tools/post_preview.js posts/<파일>.html "<글 제목>"
```

- origin/master의 `style.css`·`css/briefing-post.css`·`js/skin-main.js`를 넣어 SKT형 배치(PC 왼쪽 제목·목차, 오른쪽 본문)를 재현한다.
- 만들어진 `*.preview.html`을 PC 폭 1200px, 모바일 폭 390px로 캡처해 사용자에게 보여준다. `.nine-briefing-post` 적용 여부를 확인한다.
- 웹폰트가 없는 환경에서는 글꼴만 실제와 다를 수 있다. 배치·색·표 모양이 기준이다.
- 도구를 쓸 수 없으면 그 사실을 알리고, 글쓰기 화면 하단 "미리보기"를 사용자가 직접 눌러 확인하도록 안내한다.

## 선택자 (2026-12-17 확인)

| 항목 | 선택자 |
|---|---|
| 제목 | `#post-title-inp` |
| 카테고리 버튼 / 항목 | `#category-btn` / `#category-item-<id>` |
| 에디터 모드 | `#editor-mode-layer-btn-open` → `#editor-mode-html-tistory` |
| 본문 | TinyMCE `editor-tistory` (iframe `#editor-tistory_ifr`) |
| 태그 | `#tagText` |
| 발행 | `#publish-layer-btn` (요청 시에만) |

## ghlee 카테고리 ID

| 카테고리 | ID |
|---|---|
| 마켓 브리핑 | 1287523 |
| 일상다반사 | 1287533 |
| 일기장 (비공개) | 97339 |
| Insight Archive | 1287522 |
| - The 맛있는 여행 | 705893 |
| - 일상생활 | 97340 |
| - 공부 | 97332 |
| - Knowledge, research (비공개) | 590282 |
| 카테고리 없음 | 0 |

선택자나 ID가 바뀌어 실패하면 글쓰기 화면에서 `#category-btn`을 열어 `[id^="category-item"]` 목록을 다시 읽고 이 표를 갱신한다.

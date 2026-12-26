> **필수 진입 규칙:** 모든 작업 전에 루트 [CLAUDE.md](CLAUDE.md)를 읽고 상시 정책을 적용한다. 사용자가 해당 문서나 공통 모듈 재사용을 별도로 언급할 때까지 기다리지 않는다.

# AI 작업 진입점

이 저장소의 공통 작업 규칙과 주제별 세부 정책 경로는 `CLAUDE.md`에서 확인한다.

ChatGPT, Codex 및 기타 코딩 에이전트는 작업을 시작하기 전에 루트의
`CLAUDE.md`를 읽고 해당 규칙을 따른다.

반복 작업 절차는 `.claude/skills/*/SKILL.md`를 찾아 따른다(예: "SKT 스타일로" → `skt-scroll-reading`).

`AGENTS.md`에는 규칙을 중복 작성하지 않는다.

## Claude Code 설정 매핑 (새 파일을 만들지 않고 그대로 쓴다)

- 화면 파일(CSS·JS·HTML)을 고치면 커밋 전에 `node scripts/check_css_style.js`를 실행한다(Claude Code의 `.claude/settings.json` hook과 같은 검사).
- CSS·화면 수정을 push하기 전 검토는 `.claude/agents/css-reviewer.md`의 지시를 따른다.
- 경로별 규칙은 `.claude/rules/*.md`를 확인한다.

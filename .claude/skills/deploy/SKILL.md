---
name: deploy
description: 9Pay 변경의 Git 반영과 GitHub Pages, VM, GAS, Tistory 배포 경로를 점검할 때 사용
---

# 배포 점검

1. 변경 파일과 현재 브랜치를 확인한다.
2. 관련 없는 변경을 포함하지 않는다.
3. 필요한 검증을 실행한다.
4. `master` 반영 여부를 확인한다.
5. 파일별 배포 경로를 판정한다.
   - `js/`, `css/`, `data/`: GitHub Pages 자동 반영
   - `scripts/cloud-vm/`: VM 자동 배포 확인(`/health`의 `deployedCommitShort`)
   - `gas/ticker-proxy.gs`: Oracle 서버가 `/gas`로 실행한다. VM 자동 배포 뒤 `/gas` 응답을 확인한다(GAS·clasp 배포는 2026-12-30 제거)
   - `skin.html`: 운영에 반영되지 않는 고정본. 화면 변경은 `js/`·`css/`·`style.css`로 한다
6. 커밋, 검증, 자동·수동 배포 항목을 요약한다.

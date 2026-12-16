# Shopl 화면 전후 검증 Implementation Plan

> **Implement task-by-task with the test-driven-development skill.**

**Goal:** 개인 Pi의 Shopl 화면 작업에서 구현 전에 재현을 시도하고, 같은 조건의 전후 캡처와 판정을 제공한다.

**Architecture:** 개인 `~/.pi/agent/AGENTS.md`는 화면 변경을 `~/.agents/skills/shopl-dev-ui-verify/SKILL.md`로 연결한다. 정본은 `resources/skills/shopl/shopl-dev-ui-verify/`에 두고, 기존 ego-browser를 이용해 얻은 검수된 PNG만 오프라인 HTML에 담는다. 팀 규칙과 실제 서비스에는 변경을 가하지 않는다.

**Tech Stack:** Markdown, ego-browser, Node.js 내장 모듈

1. `scripts/report.test.mjs`에 전후 비교, 근거 누락, 미검증, 민감한 원본 제외, HTML 이스케이프 검증을 작성하고 실패 확인.
2. `scripts/report.mjs` 구현 후 `node --test scripts/report.test.mjs`로 확인.
3. `SKILL.md`와 개인 지침에 화면 작업 범위, 승인, 로그인 인계, 수정 전후 절차, 미재현 규칙, 제출 방식 명시. 개인 링크만 설치.
4. Pi에서 스킬 탐색 확인. 합성 로컬 페이지로 ego lite 전후 캡처·보고서 확인. 실제 Shopl 기능 검증과 구분한다.

## 2026-12-15 추가

- 평가 스킬 `shopl-dev-ui-verify-eval`(예제 a·b, 기대값, `grade.mjs`, 라운드 래퍼 `round.sh`)을 같은 분류에 추가. 첫 시험 실행에서 스크린샷 최신 프레임 확인 절차가 없다는 결함 확인.

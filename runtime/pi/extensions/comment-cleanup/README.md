# Comment Cleanup

## 목차

- [기능](#기능)
- [동작](#동작)
- [규칙 수정](#규칙-수정)
- [한계](#한계)
- [설치](#설치)
- [검증](#검증)

## 기능

에이전트가 코딩 중 새로 쓴 주석을 파일을 수정한 직후에 점검시키는 Pi 확장.

- 주석 규칙을 시스템 프롬프트에 넣어 처음부터 불필요한 주석을 쓰지 않게 함
- 그래도 새 주석이 생기면 그 수정의 도구 결과 끝에 목록을 덧붙여, 에이전트가 작업 도중에 조용히 정리
- 추가 실행이 없어서 응답의 마지막은 작업 결론으로 남음
- 원래 있던 주석과 주석 외 코드는 대상 아님
- 명령어와 설정 없음. 설치하면 자동 동작

## 동작

| 시점 | hook | 하는 일 |
|------|------|---------|
| 실행 시작 | `before_agent_start` | `rules.md`를 시스템 프롬프트의 `<comment_rules>` 섹션으로 추가하고 이전 실행의 기록을 비움 |
| 파일 수정 직전 | `tool_call` | `edit`·`write` 호출마다 대상 파일의 수정 전 상태를 기록 |
| 파일 수정 직후 | `tool_result` | `edit`의 패치나 `write`에 전달한 본문을 기준으로 새 주석을 찾아 도구 결과에 짧게 덧붙임 |

- 안내는 다음 모델 요청에 포함된다. Pi 화면은 성공한 `edit`·`write`의 결과 문구를 그리지 않는다.
- 추가 모델 호출을 열지 않는다. 바꾸지 않은 주석은 다시 알리지 않고, 삭제한 주석을 다시 쓰면 새로 알린다.
- 실패한 수정의 결과는 건드리지 않음
- 안내 목록은 수정 1회당 최대 40개. 넘는 분량은 개수만 전달

### 요청에서 제외하는 주석

- 수정 전에 같은 내용으로 있던 주석 (위치가 바뀌어도 제외)
- 도구가 해석하는 주석: `eslint-disable`, `@ts-expect-error`, `noinspection`, `# noqa`, `//go:build`, 포매터 on/off, `// language=SQL`, 라이선스 표기, shebang 등
- `// given`, `// when`, `// then`: 수정 전 파일이 이미 쓰고 있던 경우에 한함

### 대상 파일

아래 확장자의 코드 파일만 확인한다. 작업 디렉터리와 상위 Git 저장소 모두의 범위 밖에 있는 임시 경로(`$TMPDIR`, `/tmp`, `/var/tmp`)는 제외한다. 같은 저장소의 `../sql`은 계속 확인한다.

- `//`, `/* */`: ts, tsx, js, jsx, mjs, cjs, java, kt, kts, groovy, gradle, scala, go, rs, swift, dart, c, h, cc, cpp, hpp, cs
- `#`: py(docstring 포함), rb, sh, bash, zsh
- `--`, `/* */`: sql

## 규칙 수정

규칙 본문은 [`rules.md`](./rules.md). 실행을 시작할 때마다 다시 읽으므로 수정 후 `/reload` 불필요.

판단은 모델 몫. 확장은 새 주석을 찾아 알리기만 하고, 지울지는 규칙을 읽은 에이전트가 결정. 사용자가 주석을 직접 요청한 경우 규칙에 따라 유지.

## 한계

- `bash`·`ctx_execute` 안에서 직접 쓴 파일은 감지하지 않는다. 꼭 셸로 수정해야 한다면 리뷰·커밋 전에 해당 변경의 diff만 본다.
- `codemode`의 하위 `edit`·`write`도 훅을 탄다. 다만 스크립트가 그 결과를 출력하지 않거나 출력이 잘리면 알림이 모델에게 전달되지 않을 수 있다.
- `edit` 결과에 패치가 없으면 수정 전후 파일을 비교한다. 결과 확인 전에 다른 편집이 같은 행을 다시 쓰거나 옮기면 일부 주석을 놓칠 수 있다.
- 자동 삭제하지 않는다. 주석 탐지는 구문 분석이 아닌 문자열 규칙이므로 후보가 잘못 분류될 수 있다. 주석 내용을 고치면 새 후보로 알린다.

## 설치

저장소에 추가하는 작업과 전역 Pi에 설치하는 작업은 별개. 저장소 루트에서 실행:

```bash
bash scripts/install-pi --restore
```

이 디렉터리가 `~/.pi/agent/extensions/comment-cleanup`에 연결됨. 설치 후 Pi에서 `/reload` 실행 또는 재시작. 한 번만 써 보려면:

```bash
pi -e runtime/pi/extensions/comment-cleanup/index.ts
```

## 검증

```bash
node --test runtime/pi/extensions/comment-cleanup/comment-cleanup.test.mjs
bash scripts/check-resources --quiet
```

테스트는 설치된 Pi의 확장 로더와 `edit` 도구로 임시 파일의 변경을 재현한다. 실제 Pi 세션에서 병렬 `codemode` 편집의 두 알림이 다음 모델 요청에 전달되는지도 확인한다. 모델 응답은 테스트가 대신 생성하므로 외부 호출이나 실제 API 키가 필요 없다.

Pi 패키지는 `~/.pi/agent/install`의 현재 버전, 없으면 전역 npm 경로에서 탐색. 다른 위치라면 패키지 루트 지정:

```bash
PI_PACKAGE_DIR=/path/to/node_modules/@earendil-works/pi-coding-agent \
  node --test runtime/pi/extensions/comment-cleanup/comment-cleanup.test.mjs
```

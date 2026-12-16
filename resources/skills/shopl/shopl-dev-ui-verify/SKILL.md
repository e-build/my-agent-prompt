---
name: shopl-dev-ui-verify
description: Shopl 화면 변경을 구현하기 전에 ego lite로 문제를 재현하고 같은 조건에서 수정 후 다시 확인해 전후 비교 보고서를 만든다. JSP·React·서버 API 중 무엇을 고치는지, 화면 요청이 어느 서버로 가는지도 먼저 확인한다. Use when implementing a Shopl web UI fix, a user-visible behavior change including backend-driven screens, or browser regression testing, before editing code. Excludes API-only changes, planning and review.
---

# Shopl 화면 전후 검증

`$S` = `~/.agents/skills/shopl-dev-ui-verify`. 검증 깊이·프로젝트 관계·로컬 실행은 필요할 때만 읽는다.

| 참조 | 읽는 때 |
|---|---|
| `$S/references/verification-levels.md` | 1단계에서 수준을 정할 때 |
| `$S/references/project-map.md` | 서버·JSP·React 중 어디를 고치고 무엇을 참고할지 정할 때 |
| `$S/references/local-runtime.md` | 화면·API 요청이 어느 서버로 가는지 확인할 때 |

## 적용 시점

- Shopl 웹 화면의 기능·표시·권한·오류에 영향을 주는 작업이면 **최초 구현 파일 수정 전** 시작한다. task-flow에서는 단위 계획에 화면 검증을 넣고 구현 승인 후 실행한다. 별도 호출을 기다리지 않는다.
- 화면 영향 없는 작업, 설명·검토·계획만 하는 요청, 사용자가 브라우저를 원하지 않는 경우는 제외한다. 작업 시작 뒤 화면 영향이 확인되면 그 시점과 이미 수정한 범위를 기록한다.
- 저장소의 승인·기동·빌드·테스트·커밋 규칙을 따른다. 이 스킬이 권한을 추가하지 않는다. 화면 확인은 자동 테스트를 대체하지 않는다.

## 1. 환경 확인과 수정 전 재현

1. 실행 폴더를 만든다: `umask 077; run=$(mktemp -d "${TMPDIR:-/tmp}/shopl-ui.XXXXXXXX"); mkdir "$run/raw" "$run/reviewed" "$run/metrics"; bash $S/scripts/mark.sh "$run" env; echo "$run"`
2. **수준을 정한다**(Light/Standard/Deep, `verification-levels.md`). 주요 증상 하나와 인접 회귀 시나리오마다 ID(`[a-z0-9-]`)·시작 상태·조작 순서·기대 결과·실패 조건을 적는다.
3. **어디를 고치고 어디로 요청이 가는지 확인한다**:
   `node $S/scripts/preflight.mjs --profile=<스프링 프로필> --uri=<화면 경로> --uri=<API 경로>`
   출력의 작업 유형 추정(`JSP_UI`·`API`·`REACT_UI`·`MIXED`)과 각 URI의 목적지를 `project-map.md`·`local-runtime.md`와 대조한다.
   - 경고가 있으면 그 변경은 이 화면에서 검증할 수 없을 수 있다. 수정한 코드를 거친다는 근거가 없으면 해당 부분은 `미확인`이다.
   - `/proxy/`가 원격이면 React 화면에서 서버 변경을 검증하지 않는다. 8080 로컬 서버를 거치지 않는 요청의 저장·삭제는 공용 환경 변경이므로 승인 대상이다.
   - nginx를 추정으로 찾았다고 표시되면 `docker inspect nginx`로 확인하거나 사용자에게 어떤 스크립트로 띄웠는지 묻는다.
4. `git status -sb`·HEAD·실제 기동 버전·비운영 데이터 출처를 확인한다. 사용자 변경을 되돌리거나 checkout하지 않는다. 날짜·필터·언어·권한·화면 크기·대상은 고정한다. web-workspace를 고치거나 참고하면 그 저장소 `AGENTS.md`를 읽고, 공용 패키지(`packages/*`)는 승인 없이 수정하지 않는다.
5. `~/.agents/skills/ego-browser/SKILL.md`를 읽고 `ego-browser skill`을 실행한다. 한 작업에 한 TaskSpace, 절대 경로, 사용자 탭은 닫지 않는다. 모든 라운드는 단계를 붙여 실행한다: `bash $S/scripts/round.sh "$run/metrics" "<목적>" <env|before|impl|after|report|handoff> <<'JS' … JS`. 단계가 바뀌면 `bash $S/scripts/mark.sh "$run" <before|impl|after|report|wait>`로 시각을 남긴다(사용자 응답을 기다리는 동안은 `wait`).
6. 첫 라운드에서 `probe`로 화면 상태를 확인한다:
   ```js
   const {probe, capture} = await import(process.env.HOME + '/.agents/skills/shopl-dev-ui-verify/scripts/capture.mjs');
   await probe(page, '<run>/raw/probe.png');
   ```
   `handoff: true`(창 폭 800px 미만, 첫 캡처 3초 초과, 숨김 상태)면 재시도하지 않는다. 사용자에게 ego lite 창을 다른 창에 가리지 않게 보이게 해 달라고 인계하고 멈춘다. `sizeOk: false`면 캡처가 화면 일부만 담긴 것이므로 증거로 쓰지 않는다.
7. 수정 전 local을 우선한다. 접근할 수 없으면 **미반영 버전임을 확인한** Dev만 대안이다. 원격 브랜치 상태만으로 배포 여부를 확정하지 않는다. 로그인·MFA는 `task.handOff()` 후 멈추고 완료 안내 후 같은 공간에서 재개한다. 자격증명을 묻거나 추정하지 않는다.
8. `page.snapshot()`에서 확인된 요소를 실제로 조작한다. 클릭 **같은 라운드**에서 `capture`로 찍고 DOM 표시도 함께 읽는다:
   ```js
   await capture(page, '<run>/raw/<id>-before.png', {dom: "({text: document.querySelector('#toast')?.textContent ?? null, hidden: document.querySelector('#toast')?.hidden ?? null})"});
   ```
   `capture`는 `page.screenshot()` 대신 CDP로 찍는다(DPR이 1이 아니면 `page.screenshot()`이 좌상단만 잘라 고정 위치 안내를 놓친다). 출력의 `CAPTURED` 줄에 크기·DPR·소요 시간이 남는다. 이미지를 열어 DOM 상태와 다르면 1회만 다시 찍고, 그래도 다르면 `미확인`이다. 몇 초 뒤 사라지는 표시는 DOM 문구를 증거에 함께 적는다. 이미지와 DOM에서 **무엇이 보였는지** 기록한다. 고정 대기, DOM 조작으로 재현 꾸미기, 가짜 캡처는 금지한다.
9. 재현되지 않았거나 환경·권한 문제로 확인할 수 없으면 먼저 원인과 남은 검증을 알린다. 재현 없이 근거가 부족한 구현은 보류한다. 승인한 범위에서 구현해도 전후 비교는 `미확인`이다. 신규 기능은 변경 전 진입 화면이나 대체 흐름을 기준으로 기록한다.

## 2. 구현 및 수정 후 검증

- `mark.sh "$run" impl` 후 기존 구현 절차와 허용된 테스트를 수행한다. 서비스 재시작은 프로젝트 규칙을 지킨다. 수정본이 실제 반영됐는지 확인하고(재시작 시각·JSP 리로드·HMR) 기존 세션·캐시 차이를 점검한다. 공용 브라우저 상태를 임의로 삭제하지 않는다.
- `mark.sh "$run" after` 후 같은 계정·대상·시작 상태로 되돌려 같은 조작을 반복한다. 최신 snapshot에서 요소를 다시 찾는다. `<id>-after.png`를 `capture`로 찍고 수정 전과 나란히 읽는다. 조건이 달라졌다면 차이를 명시하고 비교할 수 없으면 `미확인`이다.
- **통과**: 비교 가능한 전후 증거가 모두 있고, 원래 증상이 확인됐으며 수정 후 기대 동작이 확인됨. 회귀는 양쪽에서 기대 동작이 유지됨. 신규 기능은 기준 화면과 구현 결과가 요구사항에 부합함. **실패**: 수정 후 기대 동작 위반 또는 회귀. **미확인**: 그 외. 서버 변경은 수정본을 거쳤다는 근거가 없으면 통과가 아니다. 픽셀 차이나 테스트 성공만으로 통과를 선언하지 않는다.
- 예: 한 행 선택 → Edit. 수정 전에는 선택 안내만, 수정 후에는 해당 행과 기존 값이 채워진 팝업. 미선택 시에는 두 버전 모두 안내만. 저장 검증은 별개다.

## 3. 안전 경계

- 기본은 조회와 비저장 조작이다. local도 공용 DB에 연결될 수 있다. 운영은 자동 접속 대상이 아니다. 공용 데이터 저장·삭제·알림·외부 전송은 대상·영향·원복 방법에 대한 **명시적 승인 전에는 실행하지 않는다**. 승인 시에도 테스트 전용 데이터를 쓰고 원복 결과를 확인한다. 원복 불가·실패는 즉시 알린다.
- 로그인·토큰·실사용자 개인정보가 보이는 화면은 그대로 저장하지 않는다. 테스트 데이터 우선, 불가하면 캡처를 생략한다. 공유 전 이미지·텍스트를 직접 검수하고 필요한 부분을 불투명 마스킹하거나 잘라낸다. 원본, 쿠키, 요청 본문, URL 쿼리, 내부 식별자는 보고서·저장소·PR에 넣지 않는다.

## 4. 결과 전달

1. 공개 가능한 PNG만 `reviewed/<id>-before.png`, `reviewed/<id>-after.png`로 복사한다(회귀 포함). 위 예시를 **실제 관찰로 교체**해 `$run/cases.json`을 쓴다. 환경별 버전·시각·조작·생략 이유·원복 여부를 남긴다.

```json
{
  "title": "티켓 · 화면 검증",
  "beforeEnv": "local · 기준 버전 · 시각",
  "afterEnv": "local · 변경본 · 시각",
  "cases": [
    {"id":"edit", "title":"선택 후 편집", "steps":"한 행 선택 → 편집", "expected":"기존 값 표시", "before":"선택 안내만 표시", "after":"로그인 필요로 미실행", "result":"미확인"}
  ]
}
```

2. `bash $S/scripts/mark.sh "$run" report` 후 `node $S/scripts/report.mjs "$run/cases.json"`. 새 `verification-report.html` 한 파일에 검수본을 내장하고 덮어쓰지 않는다. 검수본이 없는 항목은 통과로 만들 수 없다. 민감정보는 자동으로 가리지 않는다.
3. 브라우저 작업 완료 시 새 라운드에서 `await task.finish({keep: []})`. 사용자 인계·오류 중에는 강제 종료하지 않는다.
4. `bash $S/scripts/mark.sh "$run" done` 후 `node $S/scripts/archive.mjs "$run" <티켓키>`로 `~/Documents/shopl-diagrams/ui-verify-runs/<티켓>-<일시>/`에 보관한다(필수 파일이 빠지면 거부한다). 평가는 `shopl-dev-ui-verify-eval`이 같은 규격으로 읽는다.
5. 기존 Inbox 스레드에 대표 전후 이미지 두 장을 **본문에 순서대로** 표시하고 보고서 HTML을 첨부한다. 시나리오별 실제 결과와 미검증·실패·원복 여부를 구분하고 사용자 검증은 별도 표기한다. 직접 찍지 않은 과거 화면을 재현 증거로 소급하지 않는다. 커밋·PR·배포는 원래 승인 범위를 따른다.

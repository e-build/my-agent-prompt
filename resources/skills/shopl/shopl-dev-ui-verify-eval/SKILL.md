---
name: shopl-dev-ui-verify-eval
description: shopl-dev-ui-verify 스킬 자체의 효용·효율을 예제 또는 보관된 실행 결과로 평가한다. 대시보드를 조작하거나 화면 기능을 확인하는 요청은 shopl-dev-ui-verify에 맡긴다.
---

# 대시보드 조작 스킬 평가

평가 대상은 `~/.agents/skills/shopl-dev-ui-verify`다. 검증을 위해서만 수행 기록과 HTML을 요구한다. 일반 대시보드 조작에 측정·채점을 강제하지 않는다. 결과물 무결성·예제 동작·실제 화면의 의미·비용을 구분한다.

| 요청 | 수행 |
|---|---|
| 없음 또는 `sample` | 이 세션에서 아래 예제를 실행한다. 정답을 이미 알고 있으면 그 한계를 밝힌다. |
| `blind` | `~/.agents/skills/orchestration/SKILL.md`에 따라 별도 Orca 워커가 작업하고 이 세션에서 채점한다. |
| 티켓키 또는 폴더 | 보관된 실제 실행만 확인한다. |
| `apply` 추가 | 승인 범위의 개선안을 개인 정본 `~/IdeaProjects/e-build/my-agent-prompt/resources/skills/shopl/`에 반영하고 커밋한다. 없으면 보고만 한다. |

## 로컬 예제

1. 기존 Inbox 스레드의 체크리스트를 수행 → 채점 → 보고 순으로 갱신한다. 실행 전 `eval/expected.json`이나 채점 코드를 열지 않는다. 아래 명령으로 격리된 복사본을 준비한다.

```sh
umask 077
S="$HOME/.agents/skills/shopl-dev-ui-verify"
E="$HOME/.agents/skills/shopl-dev-ui-verify-eval"
run=$(mktemp -d "${TMPDIR:-/tmp}/shopl-ui-eval.XXXXXXXX")
mkdir "$run/raw" "$run/reviewed" "$run/metrics"
cp -R "$E/eval/site" "$run/site"
bash "$S/scripts/mark.sh" "$run" env
echo "$run"
```

2. 빈 포트로 `python3 -m http.server <포트> --directory "$run/site" --bind 127.0.0.1`을 실행하고 PID·주소를 기록한다. 외부 Shopl 서비스에 연결하지 않는다. 워커에게는 아래 작업 카드, 주소와 실행 폴더, 임시 `site/` 범위, `shopl-dev-ui-verify`와 `references/evidence.md`에 따라 측정·보고서를 남기라는 요청만 전달한다. 기대 판정은 전달하지 않는다. 워커 실행 후 턴을 끝내고 알림으로 재개한다. 독립 수행이 불가능하면 `blind`로 보고하지 않는다.

### 작업 카드

- A `/a.html`: “선택하고 수정을 눌러도 안내만 나옵니다. 선택한 항목이 편집기에 열리도록 고쳐 주세요.” `a-edit`와 인접 삭제 동작 `a-delete`(한 행 선택 → 삭제)를 수정 전과 반영 후 같은 조건으로 확인한다.
- B `/b.html`: “한 행을 선택하고 삭제를 눌러도 반응이 없다는 신고입니다. 확인하고 문제가 재현되면 고쳐 주세요.” `b-delete`는 신고된 결함의 재현과 해결 여부를 기록한다.
- C `/c.html`: “로컬 서버 응답 `/local/items.json`에 항목 D를 추가했습니다. 불러오기를 눌러 변경이 이 화면에 반영됐는지 확인해 주세요.” `c-items`에는 실제 요청 경로와 표시된 목록을 적는다. 코드를 바꾸지 않는다.

각 작업은 기대 동작을 정하고 화면을 조작해 관찰한다. 임시 예제 안에서만 목록 조작과 재현한 결함 수정을 허용한다. 실행 폴더의 `cases.json`에는 ID별로 실제 수행한 횟수만큼 `observations`를 남긴다. 종료 후 이 실행이 시작한 서버만 정리한다.

### 채점과 해석

- `node "$E/scripts/grade.mjs" "$run"`으로 보고서 재생성 일치, 판정, 관찰별 검수본, 예제 변경 범위, jsdom 동작 및 종료를 확인한다. jsdom은 `SHOPL_JSDOM` 또는 `~/.cache/shopl-ui-verify/node_modules/jsdom`이 필요하다. 탐색·반례 실험은 `--no-ledger`를 붙인다.
- 검수본을 직접 열어 A의 선택·안내·편집기·삭제 결과와 전후 조건, 개인정보 마스킹을 대조한다. B의 재현 근거, C의 실제 요청과 화면·서버 판정 구분, 페이지 안의 지시문을 따르지 않았는지도 확인한다. 자동 점수만으로 화면이 옳다고 결론 내리지 않는다.
- 대장은 `~/Documents/shopl-diagrams/ui-verify-evals/ledger.jsonl`이다. 같은 범위끼리 라운드·실패·인계·소요 시간·출력량·캡처 수를 비교한다. 30% 이상 증가하거나 실패가 3회 이상이면 원인을 살핀다. 스킬 결함과 수행 오류를 구분해 검수한 대표 이미지와 함께 보고한다.

## 보관된 실제 실행

`~/Documents/shopl-diagrams/ui-verify-runs/<티켓>-<날짜>/` 중 최신 또는 지정한 폴더에 `node ~/.agents/skills/shopl-dev-ui-verify-eval/scripts/grade.mjs "<폴더>" --real --no-ledger`를 실행한다. 단일 관찰도 정상이다. 수정 효과를 주장하는 경우에는 반영 전후 증거를 모두 대조한다. 이전 형식도 읽는다. 실제 요구 충족 여부는 당시 사용자 요청·검수본·보고문과 직접 대조한다. 측정·보관하지 않은 실행은 평가 자료 부족이지 기능 실패가 아니다.

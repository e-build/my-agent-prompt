# 관찰을 기록할 때

단순 이동·조회는 관찰 결과만 전달해도 된다. UI 변경 작업은 가능하면 수정 전과 반영 후에 같은 조건으로 캡처한다. 보고서·보관·평가가 필요한 작업에서는 아래 절차를 사용한다. 평가자가 이미 만든 실행 폴더가 있으면 재사용한다.

## 준비와 캡처

```sh
umask 077
S="$HOME/.agents/skills/shopl-dev-ui-verify"
run=$(mktemp -d "${TMPDIR:-/tmp}/shopl-ui.XXXXXXXX")
mkdir "$run/raw" "$run/reviewed" "$run/metrics"
bash "$S/scripts/mark.sh" "$run" env
echo "$run"
```

라운드마다 `bash "$S/scripts/round.sh" "$run/metrics" "목적" observe`의 표준입력으로 ego-browser JS를 전달한다. 첫 라운드는 `env`, 조작은 `observe`, 완료는 `report`. 단계 전환 때 `bash "$S/scripts/mark.sh" "$run" observe`처럼 시각을 남긴다. 대기 중 `wait`, 개발 작업 구간은 필요하면 `impl`로 구분한다. 로그도 보관되므로 민감정보나 전체 snapshot을 출력하지 않는다. 셸에서 export한 임의 환경변수가 ego-browser에 전달된다고 가정하지 말고, JS에는 확인한 절대 경로를 직접 넣는다.

```js
const {probe, capture} = await import(process.env.HOME + '/.agents/skills/shopl-dev-ui-verify/scripts/capture.mjs');
```

- 안전한 화면에서 먼저 `await probe(page, '<절대경로>/raw/probe.png')`. `handoff`(폭 800px 미만, 숨김, 3초 초과)면 반복하지 말고 사용자에게 창 확인을 요청한다. `sizeOk`가 거짓이면 증거로 쓰지 않는다.
- 조작과 같은 라운드에서 `await capture(page, '<절대경로>/raw/edit-1.png', {dom: "document.querySelector('#editor')?.hidden"})`. 실제 확인한 요소를 쓴다. CDP 캡처의 크기와 뷰포트×DPR을 대조한 `ok`를 확인한다. 이미지와 직후 DOM을 대조하고 일시 안내도 기록한다. 불일치는 한 번만 재시도하고 그래도 확인할 수 없으면 미확인이다.
- 원본을 직접 검수하고 필요하면 불투명 마스킹·잘라내기를 거쳐 `reviewed/<id>-<관찰 순번>.png`로 둔다. 개인정보 노출이 예상되면 캡처 자체를 생략한다. 원본이나 로그는 공유하지 않는다.

## 보고서가 필요한 경우

`$run/cases.json`에 요구사항마다 한 항목을 만든다. 같은 조작을 다시 하면 같은 항목의 `observations`에 추가한다. 한 번만 확인했다면 한 건으로 충분하다. 아래는 형식 예시다.

```json
{
  "title":"판매목표 · 편집",
  "cases":[{
    "id":"edit", "title":"선택한 항목 편집", "steps":"항목 A 선택 → Edit",
    "expected":"편집기에 항목 A가 열린다",
    "observations":[{"env":"local · 확인한 버전과 시각", "actual":"항목 A가 열린다"}],
    "result":"통과"
  }]
}
```

- ID는 `[a-z0-9-]+`. 통과는 요구사항 충족과 관찰별 검수본이 모두 필요하다. 실패는 기대 위반, 미확인은 증거 부족·환경 불일치 등이다. 재현 여부와 요구 충족 여부를 혼동하지 않는다. 최종 판정이 앞선 관찰과 다르면 어떤 조건이 바뀌었는지 명시한다. 미실행이면 이유만 적고 이미지를 꾸미지 않는다.
- 재진입·회귀·수정 효과를 주장하려면 필요한 관찰이 모두 있어야 한다. 사용자 검증과 에이전트 관찰은 구별한다. 이전 `before`·`after` 형식은 과거 보고서 호환용이다.
- `bash "$S/scripts/mark.sh" "$run" report` 후 `node "$S/scripts/report.mjs" "$run/cases.json"`으로 검수본을 내장한 `verification-report.html`을 만든다. 덮어쓰지 않는다. 완료 시 새 라운드에서 `await task.finish({keep: []})`를 실행하고 `bash "$S/scripts/mark.sh" "$run" done`을 한 번 호출한다.
- 보관 시 `metrics/` 로그와 검수본까지 민감정보가 없는지 확인한 뒤 `node "$S/scripts/archive.mjs" "$run" <티켓키>`로 `~/Documents/shopl-diagrams/ui-verify-runs/`에 보관한다. 평가 예제는 별도 보관하지 않는다. Inbox에는 검수한 대표 이미지를 본문에 관찰 순서대로 넣고 HTML만 첨부한다.

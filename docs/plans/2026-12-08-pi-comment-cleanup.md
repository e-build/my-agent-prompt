# Pi 주석 정리 개선 계획

**목표:** 주석 알림을 짧게 유지하고, 현재 편집에서 추가·수정한 주석만 알린다. 저장소 밖 임시 스크립트에는 알리지 않는다.

## 구현

- `runtime/pi/extensions/comment-cleanup/index.ts`: 지원 파일의 주석을 도구 호출 직전에 기록한다. `edit`는 Pi가 반환한 패치의 추가 행으로 후보를 좁히고, `write`는 도구에 전달한 본문을 사용한다. 패치가 없는 편집은 파일 스캔으로 비교한다. 작업 루트나 Git 저장소 안의 파일은 임시 경로에 있더라도 유지한다.
- `runtime/pi/extensions/comment-cleanup/rules.md`: `edit`·`write`를 우선하고, 셸 수정이 필요한 경우 그 변경분만 리뷰·커밋 전에 확인하도록 안내한다. 판단·정리 지시는 결과마다 반복하지 않는다.
- 셸 전체를 감시하거나 주석을 자동 삭제하지 않는다. 정규식 기반 스캐너도 그대로 둔다.

## 검증

1. `comment-cleanup.test.mjs`에서 저장소 밖 임시 파일, 같은 저장소의 형제 `sql/`, 삭제한 주석의 재추가, 셸 수정 직후 직접 편집, 병렬 편집의 패치 경계를 재현한다. 먼저 현재 코드에서 실패를 확인한다.
2. 구현 후 `node --test runtime/pi/extensions/comment-cleanup/comment-cleanup.test.mjs`와 `bash scripts/check-resources --quiet`를 실행한다.
3. 같은 디렉터리의 `README.md`가 새 범위와 남은 한계(셸·하위 도구의 결과 전달)를 설명하는지 확인한다.

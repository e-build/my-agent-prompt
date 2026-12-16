# 화면에서 관련 코드까지

시작점은 **현재 경로, 눈에 보이는 문구, 조작으로 발생한 요청 중 하나**다. URL은 단서일 뿐이다. 현재 화면을 그리는 저장소부터 보고, API 계약·이동·iframe 경계를 넘을 때만 상대 저장소를 연다. 참고와 수정 권한은 별개다. 각 저장소의 `AGENTS.md`와 대상 하위 규칙(`AGENTS.override.md` 포함)을 따른다.

## JSP

서버 체크아웃의 `shopl/` 기준. `shopl-server`와 `shopl-server-sub`는 별개다.

```sh
W=shopl-api-boot/src/main/webapp/WEB-INF
A=shopl-api-boot/src/main/resources/static
J=api/src/main/java/com/planetory/io/feature
```

| 단서 | 좁혀 가는 순서 |
|---|---|
| 메뉴명·화면 이동 | `$W/jsp-layout/nav.jsp`에서 URL 조각 → 링크·폼·이동 함수. 클릭이 POST라면 URL 직접 열기로 대체하지 않는다. |
| `/admin/tam/view/target/detail` | `rg -n 'Mapping|return "tam/' "$J/tam/controller/WebTamViewController.java"` → 클래스 `/admin/tam/view` + 메서드 `/target/detail` → `tam/detailTargetView` → `$W/view/tam/detailTargetView.jsp`. 전체 URL이 한 문자열로 없을 수 있다. |
| 팝업·체크박스·클릭 | `rg -n 'jsp:include|/js/jsp/' "$W/view/tam/detailTargetView.jsp"` → `segmentWeightListView.jsp` → `popup/segmentFilterView.jsp`. 이벤트 함수·요소 ID로 해당 폴더와 `$A/js/jsp/tam`만 검색한다. 스타일은 `$A/css/jsp/tam`. |
| 목록·저장 요청 | Network에서 확인한 경로 끝부분 → 해당 도메인의 controller 매핑. 레거시 `api/src/main/{java,kotlin}`에서 못 찾을 때만 `shopl-api/api-*/src/main`의 해당 도메인으로 넓힌다. |

`tam`은 판매목표 예시다. 다른 기능은 URL 또는 뷰 이름에서 도메인을 바꾼다. JSP 내 다국어는 화면 원문보다 메시지 키·DOM id가 유용하다. `nav.jsp`의 AI 툴박스처럼 외곽은 JSP, 내부는 `/dv2/connector/shopl-ai` React iframe일 수도 있다. 열기 문제와 내부 기능 문제를 구별한다.

## React

`shopl-web-workspace` 기준. `/dv2`는 **버전 2 코드만을 뜻하지 않는다**. 경로 상수와 라우터의 import가 실제 구현을 결정한다.

```sh
D=apps/shopl-dashboard/src
rg -n -F 'user/list/view' "$D/version2/shared/constants/pageUrl.ts"
rg -n 'URL\.구성원_관리\b|import UserManagementStatusPage' "$D/version1/pages/Main.tsx"
```

- `/dv2/user/list/view` → 접두사와 쿼리 제거 → `구성원_관리` → `UserManagementStatusPage` → `version1/pages/user/userManagement/status/`. 상세는 `user/info/:userId` → `구성원_상세` → `version2/pages/user/UserInfoPage`. 동적 ID는 제외하고 고정 경로만 검색한다.
- 전역 로그인·리다이렉트·예외 경로는 `src/Router.tsx`의 `routeMain`부터, 메뉴 권한은 실제 guard와 `version2/shared/constants/routeRolePolicy.ts`를 본다. `backoffice`는 별도 앱 `apps/backoffice/src/app/router.tsx` → `pages/`로 시작한다.
- 버튼·팝업은 페이지가 import한 자식과 핸들러만 따라간다. v1은 `views`, `components`, `hooks`, `apis`가 후보이고 v2는 `widgets`, `features`, `entities`, `shared`가 후보다. 번역문은 해당 앱의 키부터, 생성 타입·빌드 산출물은 처음부터 검색하지 않는다.
- 네트워크는 조작 직후 요청 → 해당 컴포넌트의 query/mutation → API 함수 → 실제 client 순으로 확인한다. `@shopl/api` 타입은 `packages/shopl-api`, 서버 계약은 `2_Dashboard`가 단서다. 타입만 보고 목적지를 단정하거나 OpenAPI 재생성·공용 패키지 수정을 하지 않는다.
- React에서 판매목표로 이동하는 링크는 `version1/views/home/goal/GoalView.tsx`와 `pageUrl.ts`가 단서지만 도착 화면은 JSP다. 이동이 끝나면 최종 경로·문서·프레임 기준으로 다시 판단한다.

검색 결과는 경로 목록이나 매칭 줄부터 읽고 필요한 함수만 확장한다. 화면 결과로 이미 답할 수 있으면 코드 탐색을 멈춘다.

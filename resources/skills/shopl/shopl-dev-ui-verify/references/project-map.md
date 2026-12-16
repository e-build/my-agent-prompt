# Shopl 프로젝트 지도 — 어느 저장소를 고치고 무엇을 참고하나

2026-12-16 코드 기준. 경로·줄 번호가 달라졌으면 `preflight.mjs`와 현재 코드를 우선한다.

## 저장소

| 저장소 | 역할 | 규칙 문서 |
|---|---|---|
| `shopl-server/shopl` (이 체크아웃은 `shopl-server-sub`에도 있다) | Spring Boot 8080. JSP 화면 + `@RestController` API + 정적 css/js | `shopl/AGENTS.md`, `docs/conventions/*` |
| `shopl-web-workspace` | React(pnpm 모노레포). `apps/shopl-dashboard`가 `/dv2`, `apps/backoffice`가 `/backoffice` | 저장소 `AGENTS.md`, `apps/shopl-dashboard/AGENTS.md` |

- 서버 저장소 안에는 프론트 빌드가 없다. gradle에 node 플러그인도 없다.
- `shopl-server`와 `shopl-server-sub`는 **서로 다른 체크아웃**이다. 8080에 떠 있는 서버가 어느 쪽인지 `preflight`로 확인한다.
- web-workspace 작업은 팀 규칙을 따른다: `tasks/<티켓>/` 산출물, 다국어는 `language.ko.ts` 재사용(없으면 `TEMP__` 임시키, 남아 있으면 push 거부), `packages/ui-kit`·`packages/shopl-*` 같은 공용 패키지는 사용자 승인 없이 수정하지 않는다. 그 저장소에서 세션을 시작하는 것이 원칙이다.

## 작업 유형 판단

URL은 힌트일 뿐이다. 판매목표 상세(`/admin/tam/view/target/detail`)는 JSP 화면이고 그 화면이 부르는 `/admin/tam/card/segment/weight/*`는 서버 API다. React도 같은 JSP URL로 이동한다(`GoalView.tsx`, `pageUrl.ts`). 변경 파일로 판단하고 `preflight.mjs`가 같은 규칙으로 추정한다.

| 유형 | 수정 | 참고만 | 확인할 것 |
|---|---|---|---|
| `JSP_UI` | server `WEB-INF/view`, `jsp-layout`, `static/js·css` | 그 화면이 부르는 API | JSP 응답이 로컬 서버에서 오는지 |
| `API` | server `@RestController`, mapper | web `packages/shopl-api` 타입 | 요청이 로컬 서버를 거치는지 |
| `REACT_UI` | web `apps/*/src` | server API 계약(`/api-docs/2_Dashboard`) | 화면(Vite)과 API(`/proxy/`) 목적지 |
| `MIXED` | 양쪽 각각 | 상대 저장소 호출부 | 위 둘 모두. 저장소별 브랜치 |

- API가 React 화면에 영향을 주면 React 쪽을 **참고**한다. 수정 권한은 별개다. 승인 없이 상대 저장소를 고치지 않는다.
- 새 API를 React가 쓰려면 web `packages/shopl-api`에서 `openapi:refresh*`를 실행해야 한다. 실행 여부는 사용자에게 묻는다(그 저장소 규칙).
- JSP 안에 React 섬이 있다: `nav.jsp`의 shopl AI 툴박스는 외곽이 JSP, 안쪽이 `/dv2/connector/shopl-ai` iframe. 부모·자식 화면을 모두 본다.
- JSP 메뉴가 `/dv2/...`로 이동한다(`nav.jsp`). JSP↔React 이동은 세션 쿠키를 공유하므로 같은 오리진(`localhost:80`)에서만 확인된다.

## 서버가 React를 직접 서빙하는 경로

`WebMvcConfiguration`이 `/_dv2/**`를 `file:${io.dir.v2.resources}/`에서 읽고 `/dv2/**`를 `/_dv2/index.html`로 포워드한다(`/backoffice`도 같은 방식). 이 경로용 빌드가 `pnpm --filter shopl-dashboard build:loc-server`(vite base `/_dv2`)다. 설정 값이 가리키는 폴더에 `index.html`이 없으면 쓸 수 없다. `preflight`가 확인한다.

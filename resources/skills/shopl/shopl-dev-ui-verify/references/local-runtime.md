# 로컬 실행 구성과 요청 목적지

2026-12-16 코드 기준. **실제 목적지는 생성된 nginx 설정과 브라우저 요청으로 확인한다.** 이 문서는 어디를 볼지 알려 주는 용도다.

## 프로세스

| 포트 | 프로세스 | 기동 |
|---|---|---|
| 8080 | Spring Boot (JSP + API) | `./gradlew :shopl-api-boot:bootRun --args='--spring.profiles.active=<프로필>'` |
| 3001 | dashboard Vite (`/dv2`) | web에서 `pnpm --filter shopl-dashboard loc` (또는 `pnpm dev:dashboard`) |
| 3002 | backoffice Vite (`/backoffice`) | `pnpm --filter backoffice loc` |
| 3003 | shopl-ai | web `apps/shopl-ai` |
| 80 | nginx 컨테이너 `nginx` | 아래 두 스크립트 중 하나 |

nginx를 띄우는 스크립트가 두 저장소에 있고 **둘 다 컨테이너 이름 `nginx`, 포트 80**이라 동시에 쓸 수 없다. 이미 떠 있으면 사용자 작업일 수 있으니 임의로 끄지 않고 알린다.

| 진입 | 명령 | 화면(JSP) | `/dv2` | API |
|---|---|---|---|---|
| 서버 단독 | bootRun | 8080 로컬 | 없음 | 8080 로컬 |
| web nginx | web `pnpm startup:nginx` (`dev`\|`qa`) | 원격 | 로컬 Vite | 원격 |
| 서버 nginx jsp | server `local_reverse_proxy/startup.sh -t jsp -e dev [--local-dv2]` | 목록(`jsp_uris/local_uris.txt`)만 로컬 | `--local-dv2`면 로컬 Vite | 원격 |
| 서버 nginx backend | 같은 스크립트 `-t backend` | 원격 | `--local-dv2`면 로컬 Vite | `/admin`·`/rest` 등 목록(`backend_uris/local_uris.txt`)만 로컬 |

생성 파일: 서버 `local_reverse_proxy/nginx_generated.conf`, web `script/nginx_generated.conf`.

## 가장 흔한 함정: `/proxy/`

React `loc`/`DEV` 모드의 API 클라이언트는 baseUrl이 `/proxy`다(`apps/shopl-dashboard/src/version1/apis/utils/Client.ts`, `@shopl/api`·UI Kit도 같다). 두 nginx 모두 `location /proxy/`를 **Dev 또는 QA 서버**로 보낸다. 서버 nginx를 `backend --local-dv2`로 띄워도 같다.

그래서 React 화면에서 서버 API 변경을 검증하려면 `/proxy/…` 요청이 로컬 서버로 가는지 직접 확인해야 한다. 가지 않으면 그 변경은 이 화면에서 `미확인`이다(대안: 서버 단독 8080에서 API를 확인하고 화면은 별도로 본다). 원격으로 가는 화면에서의 저장·삭제는 공용 환경 변경이므로 승인 대상이다.

## 확인 순서 (`preflight.mjs`가 앞의 대부분을 한다)

1. 어느 저장소·브랜치·HEAD에서 작업하는가, 8080 프로세스의 작업 폴더가 그 저장소 안인가.
2. 실행 중 nginx 설정(`docker inspect nginx`의 마운트 → 없으면 최근 생성 파일로 **추정**, 추정이라고 표시).
3. 화면 URL과 API URL이 각각 어디로 가는가(`--uri=<경로>`를 넘긴다).
4. 브라우저에서 확인: 조작 직후 실제 요청 경로를 보고(`page.evaluate`로 `performance.getEntriesByType('resource')`) 서버 로그나 응답의 변경 흔적과 대조한다.
5. 수정본이 반영됐는지: bootRun 재시작 시각, JSP는 리로드 여부, React는 Vite HMR 여부.

`dev`·`qa` 접속이 보이면 그 사실을 보고서의 환경 칸에 적는다. 운영(`dashboard.shoplworks.com` 등)은 자동 접속 대상이 아니다.

## 인증과 데이터

- 로그인이 필요하면 `task.handOff()` 후 멈춘다. 자격증명을 묻거나 추정하지 않는다.
- 로컬이어도 DB·인증·외부 연동은 공용(Dev)일 수 있다. 저장·삭제는 명시 승인과 테스트 전용 데이터, 원복 확인이 있어야 한다.

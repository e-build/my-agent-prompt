# 화면과 API가 어디에서 실행되는가

페이지를 띄운 서버와 데이터를 처리한 서버를 따로 확인한다. 서버 변경 검증이나 저장이 필요할 때는 DB·인증 대상도 별개다. 기존 환경을 우선하며, 기동·재시작·빌드·설정 변경은 각 저장소 규칙과 승인 범위 안에서만 한다.

## 로컬 구성을 짧게 확인

```sh
S="$HOME/.agents/skills/shopl-dev-ui-verify"
node "$S/scripts/preflight.mjs" --profile=jimmy-local \
  --uri=/admin/tam/view/target/detail --uri=/admin/tam/card/segment/weight/list
```

- 대상 경로와 실제 프로필로 바꾼다. 경로는 쿼리·개인 식별값 없이 전달한다. 서버 git 루트와 하위 `shopl/`를 구분한다. web에서 시작하면 어느 서버를 쓸지 추측하지 않는다. 필요한 경우에만 `--server=<체크아웃 또는 shopl 절대 경로>`와 `--web=<web 루트>`를 지정한다.
- 변경 파일 분류는 참고용이다. `NONE`이어도 브라우저를 조작할 수 있다. 8080 프로세스의 작업 폴더·실행 시각·반영 버전, Vite의 작업 폴더·HMR, JSP 리로드를 대조한다. HEAD만으로 실행 버전을 증명할 수 없다.
- 도구는 80번 nginx의 **후보 설정**에서 exact·접두사 매핑을 추정한다. `--conf=` 지정 파일, 최신 생성 파일, 실행 컨테이너의 마운트 모두 실제 처리 증거가 아니다. 다른 포트로 직접 진입했다면 nginx 추정을 적용하지 않는다. 정규식·rewrite·변수·여러 server 블록은 실제 설정과 요청으로 확인한다.

## 진입 주소에 따라 볼 곳

| 진입 | 화면 | 실제 API 확인 |
|---|---|---|
| Spring `:8080` | JSP와 REST. `/dv2/**` → `/_dv2/index.html`, `/backoffice/**` → `/_backoffice/index.html` | 상대 요청은 Spring이 받지만 인증·DB 등이 로컬이라는 뜻은 아니다. |
| Vite 직접 `:3001/dv2`, `:3002/backoffice` | dashboard, backoffice 개발 서버 | 각 앱 `vite.config.ts`의 `server.proxy`와 실행 mode. dashboard `/proxy`는 접두사를 제거해 `VITE_API_URL`로 전달한다. |
| web nginx `localhost:80` | `/dv2` → 3001, `/backoffice` → 3002, `/ai-api/` → 3003. 일반 JSP는 기본 원격 | `script/nginx_generated.conf` 확인. `/proxy/` 기본 Dev·QA 원격. |
| 서버 nginx `:80` | `local_reverse_proxy/startup.sh -t jsp` 또는 `-t backend`. `--local-dv2`·`--local-backoffice`는 각각 Vite로 연결 | `local_reverse_proxy/nginx_generated.conf`, `{jsp,backend}_uris/{local,remote}_uris.txt`를 실제 경로별 대조한다. 두 모드는 단순 반전이 아니다. |

예: 판매목표 상세는 `jsp`에서 명시적 로컬, `backend`에서는 `/admin` 로컬 후보지만, 가중치 목록 API는 `jsp`에서 원격, `backend`에서 로컬 후보다. 더 구체적인 경로가 우선한다. `/dv2`는 별도 옵션이 없으면 `jsp`에서 Spring, `backend`에서 원격 후보다.

**React 화면이 로컬이어도 서버가 로컬이라는 뜻은 아니다.** `apps/shopl-dashboard/src/version1/apis/utils/Client.ts`는 `loc` 또는 `DEV`에서 공통 client·`@shopl/api`·UI Kit에 `/proxy`를 적용한다. 서버 nginx의 `backend --local-dv2`도 `/proxy/`는 기본 원격이다. 전용 client와 중첩 exact 예외를 확인한다.

1. 클릭 직전 해당 프레임의 `performance.getEntriesByType('resource').length`를 기록한다. 클릭 후 추가된 fetch/XHR 중 대상 요청의 **민감값을 제외한 경로**만 확인한다. 전체 URL·헤더·본문은 출력하지 않는다. 문서 이동·캐시·iframe은 별도로 본다.
2. 브라우저에서 본 경로를 해당 포트의 프록시와 대조하고 로컬 서버 처리 로그나 해당 빌드에만 있는 응답 특징을 확인한다. 브라우저 경로만으로 프록시 뒤의 서버를 단정하지 않는다.
3. 확인되지 않은 서버 변경은 `미확인`이다. 화면에서 본 결과는 그대로 기록한다. 요청을 임의로 우회하거나 공용 서버에 시험 저장하지 않는다.

## 기동 방식 식별용 단서

- Spring: `:shopl-api-boot:bootRun`과 활성 프로필. `WebMvcConfiguration.java`와 `io.dir.v2.resources`·`io.dir.backoffice.resources`의 실제 `dist/index.html` 확인. `build:loc-server`의 base는 `/_dv2`·`/_backoffice`다. 과거 WebstormProjects 경로와 현재 체크아웃이 다를 수 있다. preflight의 프로필 검사는 dashboard YAML 정적 값만 본다.
- web: `pnpm --filter shopl-dashboard loc`(3001), `pnpm --filter backoffice loc`(3002), `pnpm startup:nginx`(기본 dev). 서버: `local_reverse_proxy/startup.sh -t jsp|backend -e dev|dev-titan|qa` 및 선택 옵션 `--local-auth` 등. 인증·JSP↔React 이동은 같은 origin으로 진입해 확인한다. 두 nginx는 컨테이너 이름 `nginx`와 80번 포트를 공유하므로 동시에 띄우거나 기존 컨테이너를 임의로 내리지 않는다.

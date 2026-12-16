import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archive } from './archive.mjs';
import { judgeProbe, judgeSize } from './capture.mjs';
import { missingFiles, pngSize } from './contract.mjs';
import { classifyChanges, classifyTarget, parseNginx, routeFor, resolveRoots } from './preflight.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+kdWcGQAAAABJRU5ErkJggg==', 'base64');

const CONF = `
events {}
http {
    server {
        listen 80;
        location /proxy/ {
            location = /proxy/admin/app-update-policies/inhouse-builds {
                proxy_pass https://dev.shopl.work/admin/app-update-policies/inhouse-builds;
            }
            proxy_pass https://qa-dashboard.shoplworks.com/;
        }
        location /dv2 {
            proxy_pass http://host.docker.internal:3001/dv2;
        }
        location /admin {
            proxy_pass http://host.docker.internal:8080/admin;
        }
        location /admin/att/commutestatus {
            proxy_pass https://qa-dashboard.shoplworks.com/admin/att/commutestatus;
        }
        location / {
            proxy_pass https://qa-dashboard.shoplworks.com/;
        }
    }
}`;

test('서버 git 루트와 앱 폴더를 구분하고 web에서 임의로 서버를 선택하지 않는다', t => {
  const base = mkdtempSync(join(tmpdir(), 'shopl-roots-'));
  t.after(() => rmSync(base, {recursive:true, force:true}));
  const server = join(base, 'server/shopl'), web = join(base, 'web');
  mkdirSync(join(server, 'shopl-api-boot'), {recursive:true});
  mkdirSync(join(web, 'apps/shopl-dashboard'), {recursive:true});
  assert.deepEqual(resolveRoots({top:join(base, 'server'), web}), {server, web});
  assert.deepEqual(resolveRoots({top:web, server}), {server, web});
  assert.deepEqual(resolveRoots({top:web}), {server:null, web});
});

test('nginx의 중첩 exact 예외를 기본 접두사보다 우선한다', () => {
  const locations = parseNginx(CONF);
  assert.equal(locations.length, 6);
  assert.deepEqual(routeFor(locations, '/proxy/admin/x'), {uri: '/proxy/', target: 'remote:qa-dashboard.shoplworks.com'});
  assert.deepEqual(routeFor(locations, '/dv2/user/list'), {uri: '/dv2', target: 'local-dashboard'});
  assert.deepEqual(routeFor(locations, '/admin/tam/view/list'), {uri: '/admin', target: 'local-server'});
  assert.deepEqual(routeFor(locations, '/admin/att/commutestatus'), {uri: '/admin/att/commutestatus', target: 'remote:qa-dashboard.shoplworks.com'});
  assert.deepEqual(routeFor(locations, '/proxy/admin/app-update-policies/inhouse-builds'), {uri: '/proxy/admin/app-update-policies/inhouse-builds', target: 'remote:dev.shopl.work'});
  assert.deepEqual(routeFor(locations, '/anything'), {uri: '/', target: 'remote:qa-dashboard.shoplworks.com'});
});

test('치환되지 않은 변수나 알 수 없는 포트는 추정하지 않는다', () => {
  assert.equal(classifyTarget('$SHOPL_SERVER_DOMAIN'), 'unknown');
  assert.equal(classifyTarget(null), 'unknown');
  assert.equal(classifyTarget('http://host.docker.internal:9999/x'), 'local:9999');
  assert.equal(classifyTarget('http://localhost:8080/'), 'local-server');
});

test('변경 파일로 작업 유형을 분류하고 문서·테스트는 제외한다', () => {
  const jsp = {repo: 'server', path: 'shopl-api-boot/src/main/webapp/WEB-INF/view/tam/a.jsp'};
  const api = {repo: 'server', path: 'api/src/main/kotlin/com/x/WebTamCardController.kt'};
  const react = {repo: 'web', path: 'apps/shopl-dashboard/src/version2/a.tsx'};
  const shared = {repo: 'web', path: 'packages/ui-kit/src/a.tsx'};
  const doc = {repo: 'server', path: 'docs/plans/a.md'};
  const test = {repo: 'server', path: 'shopl-api-boot/src/test/javascript/a.cjs'};
  assert.equal(classifyChanges([jsp, doc, test]).type, 'JSP_UI');
  assert.equal(classifyChanges([api]).type, 'API');
  assert.equal(classifyChanges([react]).type, 'REACT_UI');
  assert.equal(classifyChanges([react, api]).type, 'MIXED');
  assert.equal(classifyChanges([react, jsp]).type, 'MIXED');
  assert.equal(classifyChanges([doc, test]).type, 'NONE');
  assert.equal(classifyChanges([shared]).needsApproval, true);
});

test('캡처 크기는 뷰포트×DPR과 비교하고 환경 문제는 인계로 판정한다', () => {
  const view = {innerWidth: 1091, innerHeight: 1083, dpr: 1.1};
  assert.equal(judgeSize({width: 1200, height: 1191}, view).ok, true);
  assert.equal(judgeSize({width: 992, height: 985}, view).ok, false);
  assert.equal(judgeSize(null, view).ok, false);
  assert.equal(judgeProbe({innerWidth: 1091, visibility: 'visible'}, 40).handoff, false);
  assert.equal(judgeProbe({innerWidth: 165, visibility: 'visible'}, 40).handoff, true);
  assert.equal(judgeProbe({innerWidth: 1091, visibility: 'visible'}, 4300).handoff, true);
  assert.equal(judgeProbe({innerWidth: 1091, visibility: 'hidden'}, 40).handoff, true);
  assert.deepEqual(pngSize(png), {width: 1, height: 1});
  assert.equal(pngSize(Buffer.from('not a png')), null);
});

function makeRun() {
  const run = mkdtempSync(join(tmpdir(), 'ui-archive-'));
  mkdirSync(join(run, 'metrics')); mkdirSync(join(run, 'reviewed'));
  writeFileSync(join(run, 'cases.json'), '{}'); writeFileSync(join(run, 'verification-report.html'), '<html/>');
  writeFileSync(join(run, 'metrics', 'rounds.tsv'), '1\topen\t0\t1\t1\t0\tenv\n');
  writeFileSync(join(run, 'reviewed', 'a-before.png'), png);
  writeFileSync(join(run, 'start'), '1'); writeFileSync(join(run, 'end'), '2');
  return run;
}

test('보관은 필수 파일과 검수 이미지가 모두 있을 때만 하고 덮어쓰지 않는다', t => {
  const run = makeRun(); const base = mkdtempSync(join(tmpdir(), 'ui-base-'));
  t.after(() => { rmSync(run, {recursive: true, force: true}); rmSync(base, {recursive: true, force: true}); });
  const at = new Date('2026-12-16T01:02:03Z');
  const dest = archive(run, 'OP-1', base, at);
  assert.ok(dest.endsWith('OP-1-20261216-0102'));
  for (const rel of ['cases.json', 'verification-report.html', 'start', 'end', 'metrics/rounds.tsv', 'reviewed/a-before.png', 'manifest.json']) assert.ok(existsSync(join(dest, rel)), rel);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dest, 'manifest.json'), 'utf8')).images), ['a-before.png']);
  assert.throws(() => archive(run, 'OP-1', base, at), /덮어쓰지/);
  assert.throws(() => archive(run, '../x', base, at), /티켓/);
  rmSync(join(run, 'end'));
  assert.deepEqual(missingFiles(run), ['end']);
  assert.throws(() => archive(run, 'OP-2', base, at), /end/);
});

test('round.sh는 단계를 검증하고 mark.sh는 시작·종료 시각을 남긴다', t => {
  const work = mkdtempSync(join(tmpdir(), 'ui-round-'));
  t.after(() => rmSync(work, {recursive: true, force: true}));
  const bad = spawnSync('bash', [join(dir, 'round.sh'), work, 'x', 'bogus'], {input: '', encoding: 'utf8'});
  assert.equal(bad.status, 2);
  assert.equal(spawnSync('bash', [join(dir, 'mark.sh'), work, 'env'], {encoding: 'utf8'}).status, 0);
  execFileSync('bash', [join(dir, 'mark.sh'), work, 'observe']);
  execFileSync('bash', [join(dir, 'mark.sh'), work, 'done']);
  assert.deepEqual(readFileSync(join(work, 'marks.tsv'), 'utf8').trim().split('\n').map(l => l.split('\t')[1]), ['env', 'observe', 'done']);
  assert.ok(existsSync(join(work, 'start')) && existsSync(join(work, 'end')));
  assert.equal(spawnSync('bash', [join(dir, 'mark.sh'), work, 'bogus'], {encoding: 'utf8'}).status, 2);
  assert.equal(spawnSync('bash', [join(dir, 'mark.sh'), join(work, 'none'), 'env'], {encoding: 'utf8'}).status, 2);
});

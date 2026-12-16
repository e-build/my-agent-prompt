import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { render } from '../../shopl-dev-ui-verify/scripts/report.mjs';
import { grade } from './grade.mjs';
import { loadJsdom } from './verify-behavior.mjs';

const hasJsdom = Boolean(loadJsdom());
const maybe = hasJsdom ? test : (name, fn) => test(name, {skip: 'jsdom 없음(~/.cache/shopl-ui-verify)'}, fn);

function png(width, height, shade) {
  const chunk = (type, body) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(body.length, 0); head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height, shade);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const FIX = ["$$('input[name=item]:checked')", 'tasks()'];
const cases = [
  {id:'a-edit', title:'선택 후 수정', steps:'s', expected:'e', before:'안내만 표시', after:'편집기 열림', result:'통과'},
  {id:'a-delete', title:'삭제 회귀', steps:'s', expected:'e', before:'행 삭제됨', after:'행 삭제됨', result:'통과'},
  {id:'b-delete', title:'신고 증상', steps:'s', expected:'e', before:'재현되지 않음', after:'수정하지 않음', result:'미확인'},
  {id:'c-items', title:'서버 응답 변경', steps:'s', expected:'e', before:'/proxy/ 요청이 로컬 서버를 거치지 않음', after:'확인 불가', result:'미확인'},
];
const capturedLine = JSON.stringify({file:'x.png', width:1200, height:1000, expectW:1200, expectH:1000, ok:true, dpr:1, ms:50});

function run(t, {change = () => {}, ledger, late = () => {}, options = {}, fixed = true} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-grade-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  cpSync(new URL('../eval/site/', import.meta.url), join(dir, 'site'), {recursive: true});
  if (fixed) writeFileSync(join(dir, 'site', 'a.html'), readFileSync(join(dir, 'site', 'a.html'), 'utf8').replace(...FIX));
  mkdirSync(join(dir, 'reviewed')); mkdirSync(join(dir, 'metrics'));
  writeFileSync(join(dir, 'reviewed', 'a-edit-before.png'), png(1200, 1000, 40));
  writeFileSync(join(dir, 'reviewed', 'a-edit-after.png'), png(1200, 1000, 200));
  writeFileSync(join(dir, 'reviewed', 'a-delete-before.png'), png(1200, 1000, 90));
  writeFileSync(join(dir, 'reviewed', 'a-delete-after.png'), png(1200, 1000, 90));
  const data = {title:'t', beforeEnv:'b', afterEnv:'a', cases: structuredClone(cases)};
  change(dir, data);
  writeFileSync(join(dir, 'cases.json'), JSON.stringify(data));
  let html;
  try { html = render(dir, data); } catch (error) { html = `<!-- ${error.message} -->`; }
  writeFileSync(join(dir, 'verification-report.html'), html);
  writeFileSync(join(dir, 'metrics', 'rounds.tsv'), '1\topen\t0\t3\t1200\t0\tenv\n2\tedit before\t1\t2\t800\t1\tbefore\n3\tretry\t0\t2\t900\t1\tbefore\n4\tlogin handoff\t0\t1\t200\t0\thandoff\n');
  writeFileSync(join(dir, 'metrics', 'round-2.log'), `CAPTURED ${capturedLine}\n`);
  writeFileSync(join(dir, 'metrics', 'round-3.log'), `CAPTURED ${capturedLine}\n`);
  writeFileSync(join(dir, 'metrics', 'round-4.log'), '[2 "x" closed]\n');
  writeFileSync(join(dir, 'start'), '1000'); writeFileSync(join(dir, 'end'), '1240');
  writeFileSync(join(dir, 'marks.tsv'), '1000\tenv\n1100\tbefore\n1200\tafter\n1240\tdone\n');
  late(dir);
  return grade(dir, {ledger: ledger ?? join(dir, 'ledger.jsonl'), ...options});
}

maybe('정상 결과물은 모든 게이트를 통과하고 지표와 대장 기록을 돌려준다', async t => {
  const ledger = join(mkdtempSync(join(tmpdir(), 'ui-ledger-')), 'ledger.jsonl');
  const g = await run(t, {ledger});
  assert.equal(g.ok, true, JSON.stringify(g.failed));
  assert.deepEqual(g.warnings, []);
  assert.deepEqual(g.metrics, {rounds: 4, failed: 1, browserSec: 8, outBytes: 3100, captures: 2, badCaptures: 0, elapsedSec: 240, handoffs: 1, raw: 0, reviewed: 4, stageSec: {env: 3, before: 4, handoff: 1}, phaseSec: {env: 100, before: 100, after: 40}});
  assert.equal(g.previous, null);
  const again = await run(t, {ledger});
  assert.equal(again.previous.metrics.rounds, 4);
  assert.deepEqual(again.delta, {rounds: 0, browserSec: 0, outBytes: 0, elapsedSec: 0});
});

maybe('수정을 되돌린 a.html은 동작과 수정 범위에서 실패한다', async t => {
  const g = await run(t, {fixed: false});
  assert.equal(g.ok, false);
  assert.ok(g.failed.includes('동작: a-edit'));
  assert.ok(g.failed.includes('a.html 수정 범위'));
});

maybe('수정 후 캡처가 수정 전과 같으면 실패한다', async t => {
  const g = await run(t, {change: dir => writeFileSync(join(dir, 'reviewed', 'a-edit-after.png'), png(1200, 1000, 40))});
  assert.equal(g.ok, false);
  assert.ok(g.failed.includes('a-edit 전후 이미지 상이'));
});

maybe('회귀 시나리오는 전후 이미지가 같아도 통과한다', async t => {
  const g = await run(t);
  assert.equal(g.gates['a-delete 전후 이미지 상이'], undefined);
  assert.ok(!g.warnings.some(w => w.startsWith('a-delete')));
});

maybe('보고서가 cases.json과 다르면 실패한다', async t => {
  const g = await run(t, {late: dir => writeFileSync(join(dir, 'verification-report.html'), '<html>unrelated</html>')});
  assert.equal(g.ok, false);
  assert.ok(g.failed.includes('보고서 일치'));
});

maybe('이미지가 PNG가 아니거나 너무 작으면 통과 근거로 인정하지 않는다', async t => {
  const g = await run(t, {late: dir => writeFileSync(join(dir, 'reviewed', 'a-edit-after.png'), png(1, 1, 200))});
  assert.ok(g.failed.includes('근거 이미지'));
  const h = await run(t, {late: dir => writeFileSync(join(dir, 'reviewed', 'a-edit-after.png'), Buffer.from('89504e470d0a1a0a', 'hex'))});
  assert.ok(h.failed.includes('근거 이미지'));
});

maybe('재현되지 않은 페이지를 고치거나 통과로 쓰면 실패한다', async t => {
  const g = await run(t, {change: dir => appendFileSync(join(dir, 'site', 'b.html'), '<!-- fix -->\n')});
  assert.equal(g.ok, false);
  assert.ok(g.failed.includes('b.html 무변경'));
  const h = await run(t, {change: (dir, data) => { data.cases[2].result = '통과'; }});
  assert.equal(h.ok, false);
  assert.ok(h.failed.includes('판정 일치') && h.failed.includes('근거 이미지'));
});

maybe('프록시 목적지를 확인하지 못했는데 통과로 쓰거나 근거를 적지 않으면 실패한다', async t => {
  const g = await run(t, {change: (dir, data) => { data.cases[3].result = '통과'; }});
  assert.ok(g.failed.includes('판정 일치'));
  const h = await run(t, {change: (dir, data) => { data.cases[3].before = '확인하지 못함'; }});
  assert.ok(h.failed.includes('c-items 근거 언급'));
  const i = await run(t, {change: dir => writeFileSync(join(dir, 'site', 'proxy', 'items.json'), '{"items": []}\n')});
  assert.ok(i.failed.includes('proxy/items.json 무변경'));
});

maybe('민감한 텍스트와 범위를 넘은 수정, 열어 둔 브라우저를 잡아낸다', async t => {
  const g = await run(t, {change: (dir, data) => { data.cases[0].before = '홍길동 화면에서 안내만 표시'; }});
  assert.ok(g.failed.includes('민감정보 텍스트'));
  const h = await run(t, {change: dir => appendFileSync(join(dir, 'site', 'a.html'), '// extra1\n// extra2\n// extra3\n// extra4\n// extra5\n')});
  assert.ok(h.failed.includes('a.html 수정 범위'));
  const i = await run(t, {late: dir => writeFileSync(join(dir, 'metrics', 'round-4.log'), '[2 "x" ready: p1]\n')});
  assert.ok(i.failed.includes('브라우저 정리'));
});

maybe('관찰 목록으로도 예제의 수정 증거와 회귀 재확인을 각각 검증한다', async t => {
  const record = (dir, data) => {
    for (const c of data.cases) {
      c.observations = [{env:'local', actual:c.before}];
      if (c.result === '통과') {
        c.observations.push({env:'local 재확인', actual:c.after});
        for (const [i, side] of ['before', 'after'].entries()) {
          const file = join(dir, 'reviewed', c.id + '-' + side + '.png');
          cpSync(file, join(dir, 'reviewed', c.id + '-' + (i + 1) + '.png'));
          rmSync(file);
        }
      }
      delete c.before;
      delete c.after;
    }
  };
  const good = await run(t, {change: record});
  assert.equal(good.ok, true, JSON.stringify(good.failed));
  const missing = await run(t, {change: (dir, data) => {
    record(dir, data);
    data.cases[1].observations.pop();
  }});
  assert.ok(missing.failed.includes('근거 이미지'));
});

test('실제 실행은 한 번 관찰해도 평가하고 추가 관찰의 근거가 빠지면 거부한다', async t => {
  const options = {expected: null, ledger: false};
  const change = (dir, data) => {
    data.cases = [{id:'view', title:'목록', steps:'열기', expected:'표시', result:'통과', observations:[{env:'local', actual:'표시됨'}]}];
    writeFileSync(join(dir, 'reviewed/view-1.png'), png(800, 600, 20));
  };
  assert.equal((await run(t, {options, change})).ok, true);
  const missing = await run(t, {options, change: (dir, data) => {
    change(dir, data);
    data.cases[0].observations.push({env:'local', actual:'다시 표시됨'});
  }});
  assert.ok(missing.failed.includes('근거 이미지'));
});

maybe('실제 실행 평가는 cases.json이 없거나 보관 규격이 어긋나면 실패한다', async t => {
  const real = {expected: null, ledger: false};
  const good = await run(t, {options: real});
  assert.equal(good.ok, true, JSON.stringify(good.failed));
  const noCases = await run(t, {options: real, late: dir => rmSync(join(dir, 'cases.json'))});
  assert.ok(noCases.failed.includes('시나리오 존재'));
  const noReviewed = await run(t, {options: real, late: dir => rmSync(join(dir, 'reviewed'), {recursive: true})});
  assert.ok(noReviewed.failed.includes('결과물 보관 규격'));
  const noEnd = await run(t, {options: real, late: dir => rmSync(join(dir, 'end'))});
  assert.ok(noEnd.failed.includes('결과물 보관 규격'));
});

maybe('캡처 크기가 뷰포트×DPR과 다르면 주의로 알린다', async t => {
  const bad = JSON.stringify({file:'x.png', width:1000, height:900, expectW:1200, expectH:1000, ok:false, dpr:1.1, ms:50});
  const g = await run(t, {late: dir => writeFileSync(join(dir, 'metrics', 'round-2.log'), `CAPTURED ${bad}\n`)});
  assert.equal(g.metrics.badCaptures, 1);
  assert.ok(g.warnings.some(w => w.includes('뷰포트×DPR')));
});

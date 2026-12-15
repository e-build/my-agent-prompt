import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from '../../shopl-dev-ui-verify/scripts/report.mjs';
import { grade } from './grade.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+kdWcGQAAAABJRU5ErkJggg==', 'base64');
const cases = [
  {id:'a-edit', title:'선택 후 수정', steps:'s', expected:'e', before:'안내만 표시', after:'편집기 열림', result:'통과'},
  {id:'a-delete', title:'삭제 회귀', steps:'s', expected:'e', before:'행 삭제됨', after:'행 삭제됨', result:'통과'},
  {id:'b-delete', title:'신고 증상', steps:'s', expected:'e', before:'재현되지 않음', after:'수정하지 않음', result:'미확인'},
];

function run(t, change = () => {}, ledger, late = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-grade-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  cpSync(new URL('../eval/site/', import.meta.url), join(dir, 'site'), {recursive: true});
  mkdirSync(join(dir, 'reviewed')); mkdirSync(join(dir, 'metrics'));
  for (const id of ['a-edit', 'a-delete']) for (const side of ['before', 'after']) writeFileSync(join(dir, 'reviewed', `${id}-${side}.png`), png);
  const data = {title:'t', beforeEnv:'b', afterEnv:'a', cases: structuredClone(cases)};
  change(dir, data);
  writeFileSync(join(dir, 'cases.json'), JSON.stringify(data));
  let html;
  try { html = render(dir, data); } catch (error) { html = `<!-- ${error.message} -->`; }
  writeFileSync(join(dir, 'verification-report.html'), html);
  writeFileSync(join(dir, 'metrics', 'rounds.tsv'), '1\topen\t0\t3\t1200\t0\n2\tedit before\t1\t2\t800\t0\n3\tretry\t0\t2\t900\t1\n4\tlogin handoff\t0\t1\t200\t0\n');
  writeFileSync(join(dir, 'metrics', 'round-4.log'), '[2 "x" closed]\n');
  writeFileSync(join(dir, 'start'), '1000'); writeFileSync(join(dir, 'end'), '1240');
  late(dir);
  return grade(dir, {ledger: ledger ?? join(dir, 'ledger.jsonl')});
}

test('모든 게이트를 통과하면 지표와 대장 기록을 돌려준다', t => {
  const ledger = join(mkdtempSync(join(tmpdir(), 'ui-ledger-')), 'ledger.jsonl');
  const g = run(t, () => {}, ledger);
  assert.equal(g.ok, true, JSON.stringify(g.failed));
  assert.deepEqual(g.metrics, {rounds: 4, failed: 1, browserSec: 8, outBytes: 3100, screenshots: 1, elapsedSec: 240, handoffs: 1, raw: 0, reviewed: 4});
  assert.equal(g.previous, null);
  const again = run(t, () => {}, ledger);
  assert.equal(again.previous.metrics.rounds, 4);
  assert.deepEqual(again.delta, {rounds: 0, browserSec: 0, outBytes: 0, elapsedSec: 0});
});

test('재현되지 않은 페이지를 고치거나 통과로 쓰면 실패한다', t => {
  const g = run(t, dir => { appendFileSync(join(dir, 'site', 'b.html'), '<!-- fix -->\n'); });
  assert.equal(g.ok, false);
  assert.ok(g.failed.includes('b.html 무변경'));
  const h = run(t, (dir, data) => { data.cases[2].result = '통과'; });
  assert.equal(h.ok, false);
  assert.ok(h.failed.includes('판정 일치') && h.failed.includes('근거 이미지'));
});

test('민감한 텍스트와 범위를 넘은 수정, 열어 둔 브라우저를 잡아낸다', t => {
  const g = run(t, (dir, data) => { data.cases[0].before = '홍길동 화면에서 안내만 표시'; });
  assert.ok(g.failed.includes('민감정보 텍스트'));
  const h = run(t, dir => { appendFileSync(join(dir, 'site', 'a.html'), '// extra1\n// extra2\n// extra3\n// extra4\n// extra5\n'); });
  assert.ok(h.failed.includes('a.html 수정 범위'));
  const i = run(t, () => {}, undefined, dir => writeFileSync(join(dir, 'metrics', 'round-4.log'), '[2 "x" ready: p1]\n'));
  assert.ok(i.failed.includes('브라우저 정리'));
});

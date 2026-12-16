import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { render } from './report.mjs';

function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), 'shopl-report-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'reviewed'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+kdWcGQAAAABJRU5ErkJggg==', 'base64');
  for (const side of ['before', 'after']) writeFileSync(join(dir, `reviewed/edit-${side}.png`), png);
  const item = {id:'edit', title:'Edit', steps:'행 → Edit', expected:'팝업', before:'토스트', after:'팝업', result:'통과'};
  const data = {title:'샘플 <script>alert(1)</script>', beforeEnv:'local v1', afterEnv:'local v2', cases:[item]};
  return {dir, item, data};
}

test('한 번 관찰하면 한 장, 재확인하면 관찰마다 검수본을 요구한다', t => {
  const {dir, data, item} = sample(t);
  delete item.before;
  delete item.after;
  item.observations = [{env: 'local', actual: '항목 A 표시'}];
  const add = n => writeFileSync(join(dir, 'reviewed/edit-' + n + '.png'), readFileSync(join(dir, 'reviewed/edit-before.png')));
  assert.throws(() => render(dir, data), /근거 누락/);
  add(1);
  const html = render(dir, data);
  assert.match(html, /항목 A 표시/);
  assert.doesNotMatch(html, /수정 전|수정 후/);
  assert.equal(html.match(/data:image/g).length, 1);
  item.observations.push({env: 'local 재진입', actual: '유지됨'});
  assert.throws(() => render(dir, data), /edit-2/);
  add(2);
  assert.equal(render(dir, data).match(/data:image/g).length, 2);
  item.observations = [];
  assert.throws(() => render(dir, data), /관찰/);
});

test('검수한 두 이미지를 내장하고 설명을 이스케이프한다', t => {
  const {dir, data} = sample(t);
  writeFileSync(join(dir, 'raw.png'), 'PRIVATE');
  const html = render(dir, data);
  assert.equal(html.match(/data:image\/png;base64,/g).length, 2);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.doesNotMatch(html, /PRIVATE|<script>alert/);
});

test('근거가 누락되면 통과 보고를 거부하고 미확인 사유를 표시한다', t => {
  const {dir, data, item} = sample(t);
  rmSync(join(dir, 'reviewed/edit-before.png'));
  assert.throws(() => render(dir, data), /edit-before/);
  item.result = '미확인';
  item.before = '재현 불가';
  assert.match(render(dir, data), /재현 불가/);
});

test('설치 링크를 통해 실행해도 보고서를 만들고 이전 결과는 덮어쓰지 않는다', t => {
  const {dir, data} = sample(t);
  const script = join(dir, 'installed.mjs');
  const input = join(dir, 'cases.json');
  symlinkSync(fileURLToPath(new URL('./report.mjs', import.meta.url)), script);
  writeFileSync(input, JSON.stringify(data));
  const run = () => execFileSync(process.execPath, [script, input], {encoding:'utf8', stdio:'pipe'});
  assert.equal(run().trim(), join(dir, 'verification-report.html'));
  assert.throws(run, /EEXIST/);
});

test('잘못된 판정, 경로 이탈, 링크, 중복 시나리오를 거부한다', t => {
  const {dir, data, item} = sample(t);
  for (const change of [{result:'추정'}, {id:'../edit'}, {expected:''}]) {
    assert.throws(() => render(dir, {...data, cases:[{...item, ...change}]}));
  }
  assert.throws(() => render(dir, {...data, cases:[item, item]}));
  const file = join(dir, 'reviewed/edit-after.png');
  rmSync(file);
  symlinkSync('edit-before.png', file);
  assert.throws(() => render(dir, data));
});

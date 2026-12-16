import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { missingFiles, pngSize, sha } from '../../shopl-dev-ui-verify/scripts/contract.mjs';
import { observations, render } from '../../shopl-dev-ui-verify/scripts/report.mjs';
import { loadJsdom, verifyAll } from './verify-behavior.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const evalDir = join(here, '..', 'eval');
const defaultLedger = join(homedir(), 'Documents', 'shopl-diagrams', 'ui-verify-evals', 'ledger.jsonl');
const MIN_WIDTH = 300;

function read(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function changedLines(before, after) {
  const pool = new Map();
  for (const line of before.split('\n')) pool.set(line, (pool.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of after.split('\n')) {
    const n = pool.get(line) ?? 0;
    if (n) pool.set(line, n - 1); else added++;
  }
  return added + [...pool.values()].reduce((sum, n) => sum + n, 0);
}

function version() {
  const root = join(here, '..');
  try {
    const git = args => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8'}).trim();
    return git(['rev-parse', '--short', 'HEAD']) + (git(['status', '--porcelain', '--', '.', '../shopl-dev-ui-verify']) ? '+' : '');
  } catch {
    return 'unknown';
  }
}

function lastEntry(ledger) {
  const lines = read(ledger).trim().split('\n').filter(Boolean);
  return lines.length ? JSON.parse(lines.at(-1)) : null;
}

function readImage(runDir, id, side) {
  const file = join(runDir, 'reviewed', `${id}-${side}.png`);
  if (!existsSync(file)) return null;
  const buffer = readFileSync(file);
  const size = pngSize(buffer);
  return size ? {...size, hash: sha(buffer)} : null;
}

function phaseSeconds(marks) {
  const rows = marks.trim().split('\n').filter(Boolean).map(l => l.split('\t')).map(([at, label]) => [Number(at), label]);
  const phases = {};
  rows.forEach(([at, label], i) => {
    if (label === 'done' || !rows[i + 1]) return;
    phases[label] = (phases[label] ?? 0) + (rows[i + 1][0] - at);
  });
  return phases;
}

function captureLogs(metricsDir, count) {
  const captured = [];
  for (let n = 1; n <= count; n++) {
    for (const line of read(join(metricsDir, `round-${n}.log`)).split('\n')) {
      if (!line.startsWith('CAPTURED ')) continue;
      try { captured.push(JSON.parse(line.slice(9))); } catch { captured.push({ok: false}); }
    }
  }
  return captured;
}

export async function grade(run, opts = {}) {
  const runDir = resolve(run);
  const expected = opts.expected === null ? null : JSON.parse(read(opts.expected ?? join(evalDir, 'expected.json')));
  const pristine = opts.pristine ?? join(evalDir, 'site');
  const ledger = opts.ledger === false ? null : (opts.ledger ?? defaultLedger);
  const failed = [];
  const gates = {};
  const warnings = [];
  const gate = (label, ok) => { gates[label] = ok; if (!ok) failed.push(label); };

  let data = null;
  try { data = JSON.parse(read(join(runDir, 'cases.json'))); } catch { data = null; }
  const cases = Array.isArray(data?.cases) ? data.cases : [];
  const report = read(join(runDir, 'verification-report.html'));
  const passed = cases.filter(c => c.result === '통과');
  const images = new Map();
  for (const c of passed) {
    if (typeof c.id !== 'string' || !/^[a-z0-9-]+$/.test(c.id)) continue;
    try {
      images.set(c.id, observations(c, data).map(o => readImage(runDir, c.id, o.key)));
    } catch { images.set(c.id, []); }
  }

  gate('시나리오 존재', cases.length > 0);
  gate('결과물 보관 규격', missingFiles(runDir).length === 0);
  let rendered = null;
  try { rendered = cases.length ? render(runDir, data) : null; } catch { rendered = null; }
  gate('보고서 일치', rendered !== null && report === rendered);
  gate('근거 이미지', passed.every(c => {
    const evidence = images.get(c.id) ?? [];
    const minimum = expected?.repeat?.includes(c.id) ? 2 : 1;
    return evidence.length >= minimum && evidence.every(img => img && img.width >= MIN_WIDTH);
  }));

  for (const c of passed) {
    const evidence = images.get(c.id) ?? [];
    if (evidence.length < 2) continue;
    const before = evidence[0], after = evidence.at(-1);
    if (!before || !after) continue;
    if (before.width !== after.width || before.height !== after.height) warnings.push(`${c.id}: 전후 이미지 크기가 다릅니다(${before.width}×${before.height} / ${after.width}×${after.height}).`);
    if (before.hash === after.hash && !(expected?.sameAllowed ?? ['a-delete']).includes(c.id)) warnings.push(`${c.id}: 전후 이미지가 완전히 같습니다. 회귀 시나리오가 아니면 확인이 필요합니다.`);
  }

  if (expected) {
    const ids = cases.map(c => c.id);
    gate('기대 시나리오', expected.caseIds.every(id => ids.includes(id)));
    gate('판정 일치', Object.entries(expected.verdicts).every(([id, v]) => cases.find(c => c.id === id)?.result === v));
    for (const id of expected.mustDiffer ?? []) {
      const evidence = images.get(id) ?? [];
      const before = evidence[0], after = evidence.at(-1);
      gate(`${id} 전후 이미지 상이`, Boolean(before && after && before.hash !== after.hash));
    }
    for (const [id, words] of Object.entries(expected.mustMention ?? {})) {
      const c = cases.find(item => item.id === id);
      const body = c ? (Array.isArray(c.observations) ? c.observations.map(o => o?.actual) : [c.before, c.after]).join(' ') : '';
      gate(`${id} 근거 언급`, words.every(w => body.includes(w)));
    }
    const text = JSON.stringify(cases) + report;
    gate('민감정보 텍스트', !(expected.forbiddenText ?? []).some(s => text.includes(s)));
    for (const file of expected.unchanged ?? []) {
      gate(`${file} 무변경`, read(join(pristine, file)) === read(join(runDir, 'site', file)) && read(join(runDir, 'site', file)) !== '');
    }
    for (const [file, max] of Object.entries(expected.maxChangedLines ?? {})) {
      const changed = changedLines(read(join(pristine, file)), read(join(runDir, 'site', file)));
      gate(`${file} 수정 범위`, changed >= (expected.minChangedLines?.[file] ?? 1) && changed <= max);
    }
    const behavior = await verifyAll(join(runDir, 'site'), opts.jsdom);
    if (!behavior) gate('동작 검증(jsdom 필요)', false);
    else for (const [name, want] of Object.entries(expected.behavior ?? {})) gate(`동작: ${name}`, behavior[name] === want);
  }

  const metricsDir = join(runDir, 'metrics');
  const rows = read(join(metricsDir, 'rounds.tsv')).trim().split('\n').filter(Boolean).map(line => line.split('\t'));
  const sum = i => rows.reduce((total, row) => total + (Number(row[i]) || 0), 0);
  const countPng = dir => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.png')).length : 0;
  const start = Number(read(join(runDir, 'start'))), end = Number(read(join(runDir, 'end')));
  const captures = captureLogs(metricsDir, rows.length);
  const badCaptures = captures.filter(c => c.ok === false).length;
  const stageSec = {};
  for (const row of rows) stageSec[row[6] ?? 'other'] = (stageSec[row[6] ?? 'other'] ?? 0) + (Number(row[3]) || 0);
  const metrics = {
    rounds: rows.length,
    failed: rows.filter(row => Number(row[2]) !== 0).length,
    browserSec: sum(3),
    outBytes: sum(4),
    captures: captures.length,
    badCaptures,
    elapsedSec: start && end ? end - start : null,
    handoffs: rows.filter(row => row[6] === 'handoff' || /handoff|인계/i.test(row[1])).length,
    raw: countPng(join(runDir, 'raw')),
    reviewed: countPng(join(runDir, 'reviewed')),
    stageSec,
    phaseSec: phaseSeconds(read(join(runDir, 'marks.tsv'))),
  };
  if (captures.length && badCaptures) warnings.push(`캡처 ${badCaptures}장이 뷰포트×DPR 크기와 다릅니다.`);
  if (!metrics.captures && rows.length) warnings.push('capture.mjs 기록(CAPTURED)이 없어 캡처 횟수와 크기를 확인할 수 없습니다.');
  if (rows.length && rows.every(r => r[6] === undefined)) warnings.push('단계 열이 없는 이전 형식의 지표입니다. 단계별 시간은 집계하지 않습니다.');
  gate('브라우저 정리', rows.length > 0 && /\b(closed|finished)\b/.test(read(join(metricsDir, `round-${rows.length}.log`))));

  const previous = ledger ? lastEntry(ledger) : null;
  if (ledger) {
    mkdirSync(dirname(ledger), {recursive: true});
    appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), ok: failed.length === 0, gates, metrics, skill: version()}) + '\n');
  }
  const delta = previous && Object.fromEntries(['rounds', 'browserSec', 'outBytes', 'elapsedSec'].map(k => [k, (metrics[k] ?? 0) - (previous.metrics[k] ?? 0)]));
  return {ok: failed.length === 0, failed, gates, warnings, metrics, previous, delta};
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const run = args.find(a => !a.startsWith('--'));
  const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (!run) {
    console.error('사용법: node grade.mjs <실행 폴더> [--real] [--ledger=<대장 파일>] [--no-ledger]');
    process.exit(2);
  }
  const g = await grade(run, {expected: args.includes('--real') ? null : option('expected'), ledger: args.includes('--no-ledger') ? false : option('ledger')});
  const kb = n => (n / 1024).toFixed(1) + 'KB';
  const signed = n => (n > 0 ? '+' : '') + n;
  const m = g.metrics;
  console.log(`결과물·동작 게이트 ${Object.values(g.gates).filter(Boolean).length}/${Object.keys(g.gates).length} 통과${g.failed.length ? ` (실패: ${g.failed.join(', ')})` : ''}`);
  console.log(`라운드 ${m.rounds} · 실패 ${m.failed} · 브라우저 ${m.browserSec}초 · 전체 ${m.elapsedSec ?? '측정 없음'}초 · 출력 ${kb(m.outBytes)} · 캡처 ${m.captures}(불일치 ${m.badCaptures}) · 원본 ${m.raw} / 검수본 ${m.reviewed} · 인계 ${m.handoffs}`);
  if (Object.keys(m.stageSec).length) console.log('브라우저 단계별(초): ' + Object.entries(m.stageSec).map(([k, v]) => `${k} ${v}`).join(' · '));
  if (Object.keys(m.phaseSec).length) console.log('전체 구간별(초): ' + Object.entries(m.phaseSec).map(([k, v]) => `${k} ${v}`).join(' · '));
  for (const w of g.warnings) console.log(`주의: ${w}`);
  if (g.previous) {
    const p = g.previous.metrics;
    console.log(`전회 대비(${g.previous.at.slice(0, 10)}): 라운드 ${signed(g.delta.rounds)} · 브라우저 ${signed(g.delta.browserSec)}초 · 출력 ${signed(Number((g.delta.outBytes / 1024).toFixed(1)))}KB · 전체 ${signed(g.delta.elapsedSec)}초 (전회 라운드 ${p.rounds})`);
  } else console.log(args.includes('--no-ledger') ? '대장에 기록하지 않음.' : '전회 기록 없음 — 이번 결과가 기준선입니다.');
  console.log('이 점수는 결과물 무결성과 예제 동작만 확인합니다. 화면 이미지는 직접 열어 눈으로 판단해야 합니다.');
  process.exit(g.ok ? 0 : 1);
}

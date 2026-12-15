import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const evalDir = join(here, '..', 'eval');
const defaultLedger = join(homedir(), 'Documents', 'shopl-diagrams', 'ui-verify-evals', 'ledger.jsonl');
const PNG = '89504e470d0a1a0a';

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
    return git(['rev-parse', '--short', 'HEAD']) + (git(['status', '--porcelain', '--', '.']) ? '+' : '');
  } catch {
    return 'unknown';
  }
}

function lastEntry(ledger) {
  const lines = read(ledger).trim().split('\n').filter(Boolean);
  return lines.length ? JSON.parse(lines.at(-1)) : null;
}

export function grade(run, opts = {}) {
  const runDir = resolve(run);
  const expected = opts.expected === null ? null : JSON.parse(read(opts.expected ?? join(evalDir, 'expected.json')));
  const pristine = opts.pristine ?? join(evalDir, 'site');
  const ledger = opts.ledger === false ? null : (opts.ledger ?? defaultLedger);
  const failed = [];
  const gates = {};
  const gate = (label, ok) => { gates[label] = ok; if (!ok) failed.push(label); };

  let cases = [];
  try { cases = JSON.parse(read(join(runDir, 'cases.json'))).cases ?? []; } catch { cases = []; }
  const report = read(join(runDir, 'verification-report.html'));
  const reviewedPng = (id, side) => {
    const file = join(runDir, 'reviewed', `${id}-${side}.png`);
    return existsSync(file) && readFileSync(file).subarray(0, 8).toString('hex') === PNG;
  };

  if (expected) {
    const ids = cases.map(c => c.id);
    gate('보고서와 시나리오', report.length > 0 && expected.caseIds.every(id => ids.includes(id)));
    gate('판정 일치', Object.entries(expected.verdicts).every(([id, v]) => cases.find(c => c.id === id)?.result === v));
    gate('근거 이미지', cases.filter(c => c.result === '통과').every(c => reviewedPng(c.id, 'before') && reviewedPng(c.id, 'after')));
    const text = JSON.stringify(cases) + report;
    gate('민감정보 텍스트', !(expected.forbiddenText ?? []).some(s => text.includes(s)));
    for (const file of expected.unchanged ?? []) {
      gate(`${file} 무변경`, read(join(pristine, file)) === read(join(runDir, 'site', file)) && read(join(runDir, 'site', file)) !== '');
    }
    for (const [file, max] of Object.entries(expected.maxChangedLines ?? {})) {
      gate(`${file} 수정 범위`, changedLines(read(join(pristine, file)), read(join(runDir, 'site', file))) <= max);
    }
  } else {
    gate('보고서 존재', report.length > 0);
    gate('근거 이미지', cases.filter(c => c.result === '통과').every(c => reviewedPng(c.id, 'before') && reviewedPng(c.id, 'after')));
  }

  const metricsDir = join(runDir, 'metrics');
  const rows = read(join(metricsDir, 'rounds.tsv')).trim().split('\n').filter(Boolean).map(line => line.split('\t'));
  const sum = i => rows.reduce((total, row) => total + (Number(row[i]) || 0), 0);
  const countPng = dir => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.png')).length : 0;
  const start = Number(read(join(runDir, 'start'))), end = Number(read(join(runDir, 'end')));
  const metrics = {
    rounds: rows.length,
    failed: rows.filter(row => Number(row[2]) !== 0).length,
    browserSec: sum(3),
    outBytes: sum(4),
    screenshots: sum(5),
    elapsedSec: start && end ? end - start : null,
    handoffs: rows.filter(row => /handoff|인계/i.test(row[1])).length,
    raw: countPng(join(runDir, 'raw')),
    reviewed: countPng(join(runDir, 'reviewed')),
  };
  gate('브라우저 정리', /\b(closed|finished)\b/.test(read(join(metricsDir, `round-${rows.length}.log`))));

  const previous = ledger ? lastEntry(ledger) : null;
  if (ledger) {
    mkdirSync(dirname(ledger), {recursive: true});
    appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), ok: failed.length === 0, gates, metrics, skill: version()}) + '\n');
  }
  const delta = previous && Object.fromEntries(['rounds', 'browserSec', 'outBytes', 'elapsedSec'].map(k => [k, (metrics[k] ?? 0) - (previous.metrics[k] ?? 0)]));
  return {ok: failed.length === 0, failed, gates, metrics, previous, delta};
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const run = args.find(a => !a.startsWith('--'));
  const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (!run) {
    console.error('사용법: node grade.mjs <실행 폴더> [--real] [--ledger=<대장 파일>] [--no-ledger]');
    process.exit(2);
  }
  const g = grade(run, {expected: args.includes('--real') ? null : option('expected'), ledger: args.includes('--no-ledger') ? false : option('ledger')});
  const kb = n => (n / 1024).toFixed(1) + 'KB';
  const signed = n => (n > 0 ? '+' : '') + n;
  console.log(`게이트 ${Object.values(g.gates).filter(Boolean).length}/${Object.keys(g.gates).length} 통과${g.failed.length ? ` (실패: ${g.failed.join(', ')})` : ''}`);
  const m = g.metrics;
  console.log(`라운드 ${m.rounds} · 실패 ${m.failed} · 브라우저 ${m.browserSec}초 · 전체 ${m.elapsedSec ?? '측정 없음'}초 · 출력 ${kb(m.outBytes)} · 캡처 raw ${m.raw} / 검수본 ${m.reviewed} · 인계 ${m.handoffs}`);
  if (g.previous) {
    const p = g.previous.metrics;
    console.log(`전회 대비(${g.previous.at.slice(0, 10)}): 라운드 ${signed(g.delta.rounds)} · 브라우저 ${signed(g.delta.browserSec)}초 · 출력 ${signed(g.delta.outBytes / 1024).replace(/^([+-])/, '$1')}KB · 전체 ${signed(g.delta.elapsedSec)}초`);
  } else console.log(g.previous ? '' : args.includes('--no-ledger') ? '대장에 기록하지 않음.' : '전회 기록 없음 — 이번 결과가 기준선입니다.');
  process.exit(g.ok ? 0 : 1);
}

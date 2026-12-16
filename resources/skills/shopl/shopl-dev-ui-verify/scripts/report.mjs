import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function text(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('설명과 실제 결과를 모두 입력하세요.');
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function image(dir, item, side) {
  const reviewed = join(dir, 'reviewed');
  const file = join(reviewed, `${item.id}-${side}.png`);
  if (existsSync(reviewed) && !lstatSync(reviewed).isDirectory()) throw Error(reviewed);
  if (!existsSync(file)) {
    if (item.result === '통과') throw Error(`통과 근거 누락: ${file}`);
    return '<p>캡처 없음</p>';
  }
  if (!lstatSync(file).isFile()) throw Error(file);
  const png = readFileSync(file);
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error(`PNG 필요: ${file}`);
  return `<img src="data:image/png;base64,${png.toString('base64')}" alt="${item.id} ${side}">`;
}

export function observations(item, data) {
  if (item.observations === undefined) {
    return ['before', 'after'].map(key => ({
      key, label: key === 'before' ? '수정 전' : '수정 후', env: data[key+'Env'], actual: item[key],
    }));
  }
  if (!Array.isArray(item.observations) || !item.observations.length) throw Error('관찰 기록이 없습니다.');
  return item.observations.map(({env, actual}, i) => ({key: String(i + 1), label: '관찰 ' + (i + 1), env, actual}));
}

export function render(dir, data) {
  const statuses = ['통과', '실패', '미확인'];
  const ids = new Set();
  if (!Array.isArray(data.cases) || !data.cases.length) throw Error('시나리오가 없습니다.');
  const cards = data.cases.map(item => {
    if (typeof item.id !== 'string' || !/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id)) throw Error('시나리오 ID 확인 필요');
    ids.add(item.id);
    if (!statuses.includes(item.result)) throw Error('판정 확인 필요');
    const sections = observations(item, data).map(({key, label, env, actual}) => `<section><h3>${label} · ${text(env)}</h3>
      <p>${text(actual)}</p>${image(dir, item, key)}</section>`).join('');
    return `<details open><summary><b class="s${statuses.indexOf(item.result)}">${item.result}</b> ${text(item.title)}</summary>
      <p>절차 · ${text(item.steps)}<br>기대 · ${text(item.expected)}</p><div>${sections}</div></details>`;
  });
  const counts = statuses.map(s => `${s} ${data.cases.filter(c => c.result === s).length}`).join('　');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
  <title>${text(data.title)}</title><style>
  body{margin:3vw auto;padding:0 3vw;max-width:1500px;background:#f5f5f5;color:#2d3142;font:16px/1.6 system-ui;overflow-wrap:anywhere}
  h1{margin:0;font-size:1.6rem}h3{font-size:1rem;margin:0}details{padding:1.3rem;background:white;border-radius:10px;margin:1rem 0}
  summary{cursor:pointer;font-weight:650;font-size:1.15rem}b{margin-right:1em}.s0{color:#18734c}.s1{color:#bf4520}.s2{color:#865e14}
  div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}p{white-space:pre-line}img{width:100%;border:1px solid #ddd}
  @media(max-width:760px){div{grid-template-columns:1fr}}</style>
  <h1>${text(data.title)}</h1><p>${counts}</p>${cards.join('')}</html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const input = resolve(process.argv[2]);
  const dir = dirname(input);
  const html = render(dir, JSON.parse(readFileSync(input, 'utf8')));
  const output = join(dir, 'verification-report.html');
  writeFileSync(output, html, {mode: 0o600, flag: 'wx'});
  console.log(output);
}

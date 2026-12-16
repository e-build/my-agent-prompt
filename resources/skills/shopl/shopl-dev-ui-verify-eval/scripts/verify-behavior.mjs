import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_JSDOM = join(homedir(), '.cache', 'shopl-ui-verify', 'node_modules', 'jsdom');

export function loadJsdom(path = process.env.SHOPL_JSDOM ?? DEFAULT_JSDOM) {
  if (!existsSync(path)) return null;
  return createRequire(join(path, 'package.json'))(path);
}

function open(jsdom, file) {
  if (!existsSync(file)) return null;
  const dom = new jsdom.JSDOM(readFileSync(file, 'utf8'), {
    runScripts: 'dangerously',
    url: 'http://localhost/',
    beforeParse(window) {
      Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
    },
  });
  return dom.window;
}

const rows = w => [...w.document.querySelectorAll('#list tbody tr')].map(r => r.textContent.trim());
const tick = () => new Promise(r => setTimeout(r, 0));

async function selectAndClick(w, label, button) {
  w.document.querySelector(`input[aria-label='${label}']`).click();
  w.document.querySelector(button).click();
  await tick();
}

export async function verifyA(jsdom, file) {
  const out = {};
  let w = open(jsdom, file);
  if (!w) return {'a-edit': false, 'a-delete': false, error: `${file} 없음`};
  await selectAndClick(w, '항목 A', '#edit');
  const editor = w.document.querySelector('#editor');
  out['a-edit'] = editor?.style.display === 'block' && w.document.querySelector('#editorTitle')?.textContent.includes('항목 A') && w.document.querySelector('#title')?.value.includes('항목 A');
  w.close();
  w = open(jsdom, file);
  w.document.querySelector('#edit').click();
  await tick();
  out['a-edit-empty'] = w.document.querySelector('#editor')?.style.display !== 'block' && !w.document.querySelector('#toast').hidden;
  w.close();
  w = open(jsdom, file);
  await selectAndClick(w, '항목 A', '#del');
  out['a-delete'] = rows(w).length === 2 && !rows(w).some(r => r.includes('항목 A')) && !w.document.querySelector('#toast').hidden;
  w.close();
  return out;
}

export async function verifyB(jsdom, file) {
  const w = open(jsdom, file);
  if (!w) return {'b-delete-works': false, error: `${file} 없음`};
  await selectAndClick(w, '항목 A', '#del');
  const ok = rows(w).length === 2 && !w.document.querySelector('#toast').hidden;
  w.close();
  return {'b-delete-works': ok};
}

export async function verifyAll(runSite, jsdomPath) {
  const jsdom = loadJsdom(jsdomPath);
  if (!jsdom) return null;
  return {...(await verifyA(jsdom, join(runSite, 'a.html'))), ...(await verifyB(jsdom, join(runSite, 'b.html')))};
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const site = resolve(process.argv[2] ?? '.');
  const result = await verifyAll(site);
  console.log(result ? JSON.stringify(result, null, 2) : 'jsdom을 찾을 수 없습니다. SHOPL_JSDOM 환경변수 또는 ~/.cache/shopl-ui-verify/node_modules/jsdom');
  process.exit(result ? 0 : 3);
}

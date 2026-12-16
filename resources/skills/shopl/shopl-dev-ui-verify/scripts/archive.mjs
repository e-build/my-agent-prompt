import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { missingFiles, sha } from './contract.mjs';

const KEEP = ['cases.json', 'verification-report.html', 'start', 'end', 'marks.tsv'];

export function archive(run, ticket, base = join(homedir(), 'Documents', 'shopl-diagrams', 'ui-verify-runs'), now = new Date()) {
  if (!/^[A-Za-z0-9-]+$/.test(ticket)) throw Error('티켓 키는 영문·숫자·하이픈만 사용합니다.');
  const source = resolve(run);
  const absent = missingFiles(source);
  if (absent.length) throw Error(`보관할 파일이 없습니다: ${absent.join(', ')}`);
  const stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const dest = join(base, `${ticket}-${stamp}`);
  if (existsSync(dest)) throw Error(`이미 있는 폴더는 덮어쓰지 않습니다: ${dest}`);
  mkdirSync(dest, {recursive: true, mode: 0o700});
  for (const name of KEEP) if (existsSync(join(source, name))) copyFileSync(join(source, name), join(dest, name));
  cpSync(join(source, 'metrics'), join(dest, 'metrics'), {recursive: true});
  cpSync(join(source, 'reviewed'), join(dest, 'reviewed'), {recursive: true});
  const images = Object.fromEntries(readdirSync(join(dest, 'reviewed')).filter(f => f.endsWith('.png')).map(f => [f, sha(readFileSync(join(dest, 'reviewed', f)))]));
  writeFileSync(join(dest, 'manifest.json'), JSON.stringify({archivedAt: now.toISOString(), ticket, images}, null, 2), {mode: 0o600});
  return dest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [run, ticket, ...rest] = process.argv.slice(2);
  if (!run || !ticket) { console.error('사용법: node archive.mjs <실행 폴더> <티켓키> [--dest=<보관 폴더>]'); process.exit(2); }
  try { console.log(archive(run, ticket, rest.find(a => a.startsWith('--dest='))?.slice(7))); } catch (error) { console.error(error.message); process.exit(1); }
}

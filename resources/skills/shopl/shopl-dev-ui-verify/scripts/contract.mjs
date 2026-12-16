import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 검증 실행 폴더의 보관 규격. archive.mjs가 복사하고 평가 스킬의 grade.mjs가 같은 목록으로 검사한다.
export const REQUIRED = ['cases.json', 'verification-report.html', 'metrics/rounds.tsv', 'reviewed', 'start', 'end'];
export const STAGES = ['env', 'observe', 'before', 'impl', 'after', 'report', 'handoff', 'other'];

const SIGNATURE = '89504e470d0a1a0a';

export function pngSize(buf) {
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== SIGNATURE || buf.subarray(12, 16).toString('latin1') !== 'IHDR') return null;
  return {width: buf.readUInt32BE(16), height: buf.readUInt32BE(20)};
}

export const sha = buf => createHash('sha256').update(buf).digest('hex');

export function missingFiles(dir) {
  const absent = REQUIRED.filter(rel => !existsSync(join(dir, rel)));
  if (existsSync(join(dir, 'reviewed')) && !readdirSync(join(dir, 'reviewed')).some(f => f.endsWith('.png'))) absent.push('reviewed/*.png');
  return absent;
}

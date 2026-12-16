import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_WEB = join(homedir(), 'IdeaProjects', 'organization', 'shopl-web-workspace');
const PORTS = [80, 8080, 3001, 3002, 3003];

export function classifyChanges(files) {
  const kinds = new Set();
  for (const {repo, path} of files) {
    if (/(^|\/)(docs|tasks)\//.test(path) || /\/src\/test\//.test(path) || /(\.test\.|\.spec\.)/.test(path)) continue;
    if (repo === 'server') {
      if (/\/WEB-INF\/(view|jsp-layout)\//.test(path) || /\/static\/(js|css)\//.test(path)) kinds.add('jsp');
      else if (/\/src\/main\/.*\.(kt|java|xml|yml)$/.test(path)) kinds.add('server');
    } else if (/^apps\/[^/]+\/src\//.test(path)) kinds.add('react');
    else if (/^packages\//.test(path)) kinds.add('shared');
  }
  let type = 'NONE';
  if (kinds.has('react') && (kinds.has('server') || kinds.has('jsp'))) type = 'MIXED';
  else if (kinds.has('react') || kinds.has('shared')) type = 'REACT_UI';
  else if (kinds.has('jsp')) type = 'JSP_UI';
  else if (kinds.has('server')) type = 'API';
  return {type, kinds: [...kinds], needsApproval: kinds.has('shared')};
}

export function parseNginx(conf) {
  const locations = [];
  const stack = [];
  for (const raw of conf.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const open = line.match(/^location\s+(=\s+)?(\S+)\s*\{$/);
    if (open) {
      const entry = {kind: 'location', exact: Boolean(open[1]), uri: open[2], proxyPass: null, topLevel: stack.at(-1)?.kind === 'server'};
      stack.push(entry);
      if (entry.topLevel) locations.push(entry);
      continue;
    }
    if (line.endsWith('{')) { stack.push({kind: /^server\b/.test(line) ? 'server' : 'block'}); continue; }
    if (line === '}') { stack.pop(); continue; }
    const pass = line.match(/^proxy_pass\s+([^;]+);/);
    if (pass && stack.at(-1)?.kind === 'location' && stack.at(-1).topLevel) stack.at(-1).proxyPass = pass[1];
  }
  return locations;
}

export function classifyTarget(proxyPass) {
  if (!proxyPass) return 'unknown';
  if (proxyPass.includes('$')) return 'unknown';
  let url;
  try { url = new URL(proxyPass); } catch { return 'unknown'; }
  const local = ['host.docker.internal', 'localhost', '127.0.0.1'].includes(url.hostname);
  if (!local) return `remote:${url.host}`;
  return ({8080: 'local-server', 3001: 'local-dashboard', 3002: 'local-backoffice', 3003: 'local-shopl-ai', 9000: 'local-auth'})[url.port] ?? `local:${url.port}`;
}

export function routeFor(locations, path) {
  const exact = locations.find(l => l.exact && l.uri === path);
  const hit = exact ?? locations.filter(l => !l.exact && path.startsWith(l.uri)).sort((a, b) => b.uri.length - a.uri.length)[0];
  return hit ? {uri: hit.uri, target: classifyTarget(hit.proxyPass)} : {uri: null, target: 'none'};
}

function run(cmd, args, cwd) {
  try { return execFileSync(cmd, args, {cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore']}).trim(); } catch { return null; }
}

function gitInfo(root) {
  if (!root || !existsSync(root)) return null;
  const top = run('git', ['rev-parse', '--show-toplevel'], root);
  if (!top) return null;
  const status = run('git', ['status', '--porcelain'], top) ?? '';
  const changed = status.split('\n').filter(Boolean).map(l => l.slice(3).replace(/^.* -> /, ''));
  return {
    root: top,
    branch: run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], top),
    head: run('git', ['rev-parse', '--short', 'HEAD'], top),
    dirty: changed.length > 0,
    changed,
  };
}

function listener(port) {
  const out = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']);
  const pid = out?.split('\n').find(l => l.startsWith('p'))?.slice(1);
  if (!pid) return null;
  const cwd = run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'])?.split('\n').find(l => l.startsWith('n'))?.slice(1) ?? null;
  const command = run('ps', ['-p', pid, '-o', 'command=']);
  return {pid: Number(pid), cwd, command: command?.slice(0, 120) ?? null};
}

function activeNginx(server, web) {
  const candidates = [join(server, 'local_reverse_proxy', 'nginx_generated.conf'), join(web, 'script', 'nginx_generated.conf')].filter(existsSync);
  const mounts = run('docker', ['inspect', 'nginx', '--format', '{{json .Mounts}}']);
  if (mounts) {
    try {
      const source = JSON.parse(mounts).map(m => m.Source).find(s => s?.endsWith('nginx_generated.conf'));
      if (source && existsSync(source)) return {file: source, inferred: false};
    } catch { /* docker 출력 형식이 다르면 추정으로 넘어간다 */ }
  }
  const newest = candidates.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  return newest ? {file: newest, inferred: true} : null;
}

function reactProxyBase(web) {
  const file = join(web, 'apps', 'shopl-dashboard', 'src', 'version1', 'apis', 'utils', 'Client.ts');
  if (!existsSync(file)) return null;
  return /['"]\/proxy['"]/.test(readFileSync(file, 'utf8'));
}

function springReactDir(server, profile) {
  if (!profile) return null;
  const file = join(server, 'api', 'src', 'main', 'resources', `application-${profile}.yml`);
  if (!existsSync(file)) return {file, exists: false};
  const dir = readFileSync(file, 'utf8').match(/^\s*v2:\s*\n\s*resources:\s*(\S+)/m)?.[1] ?? null;
  return {file, dir, dirExists: Boolean(dir && existsSync(dir)), indexExists: Boolean(dir && existsSync(join(dir, 'index.html')))};
}

export function inspect({server, web, profile, uris = [], conf}) {
  const report = {server: gitInfo(server), web: gitInfo(web), listeners: {}, warnings: [], routes: []};
  for (const port of PORTS) report.listeners[port] = listener(port);
  const changes = [...(report.server?.changed ?? []).map(path => ({repo: 'server', path})), ...(report.web?.changed ?? []).map(path => ({repo: 'web', path}))];
  report.change = classifyChanges(changes);
  report.reactUsesProxy = web ? reactProxyBase(web) : null;
  report.springReact = springReactDir(server, profile);

  const nginx = conf ? {file: conf, inferred: false} : activeNginx(server, web);
  report.nginx = nginx;
  const locations = nginx ? parseNginx(readFileSync(nginx.file, 'utf8')) : [];
  const probes = [...new Set(['/proxy/', '/dv2', '/admin', ...uris])];
  report.routes = probes.map(path => ({path, ...routeFor(locations, path)}));

  const proxy = report.routes.find(r => r.path === '/proxy/');
  if (!nginx) report.warnings.push('실행 중인 nginx 설정을 찾지 못했습니다. 요청 목적지를 확인할 수 없으면 해당 검증은 미확인입니다.');
  else if (nginx.inferred) report.warnings.push('실행 중인 nginx 설정을 최근 생성 파일로 추정했습니다. docker 마운트로 확인되지 않았습니다.');
  if (report.reactUsesProxy && proxy?.target.startsWith('remote')) report.warnings.push(`React loc의 API 요청(/proxy/)은 ${proxy.target}로 갑니다. 서버 코드 변경은 이 화면에서 검증할 수 없습니다.`);
  if (report.change.kinds.includes('server') && !report.listeners[8080]) report.warnings.push('서버 코드를 바꿨는데 8080에서 실행 중인 서버가 없습니다.');
  const local = report.listeners[8080];
  if (local?.cwd && server && !realpathSync(local.cwd).startsWith(realpathSync(server))) report.warnings.push(`8080 서버의 작업 폴더(${local.cwd})가 대상 저장소 밖입니다.`);
  if (report.springReact && !report.springReact.indexExists) report.warnings.push('서버가 서빙할 React 빌드(index.html)가 없습니다. 서버 직접 서빙 경로는 쓸 수 없습니다.');
  if (report.change.needsApproval) report.warnings.push('공용 패키지(packages/*) 변경이 포함됩니다. 수정 전 사용자 승인이 필요합니다.');
  return report;
}

export function summarize(report) {
  const lines = [];
  for (const [name, repo] of [['server', report.server], ['web', report.web]]) {
    lines.push(repo ? `${name}: ${repo.branch} @ ${repo.head}${repo.dirty ? ' (변경 있음)' : ''} ${repo.root}` : `${name}: 저장소 없음`);
  }
  lines.push(`작업 유형 추정: ${report.change.type} [${report.change.kinds.join(', ') || '-'}]`);
  lines.push('실행 중: ' + (Object.entries(report.listeners).filter(([, v]) => v).map(([port, v]) => `${port}(pid ${v.pid})`).join(' ') || '없음'));
  lines.push(`nginx: ${report.nginx ? report.nginx.file + (report.nginx.inferred ? ' (추정)' : '') : '없음'}`);
  for (const r of report.routes) lines.push(`  ${r.path} → ${r.target}${r.uri ? ` (location ${r.uri})` : ''}`);
  for (const w of report.warnings) lines.push(`경고: ${w}`);
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opt = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const server = resolve(opt('server') ?? run('git', ['rev-parse', '--show-toplevel']) ?? process.cwd());
  const web = resolve(opt('web') ?? process.env.SHOPL_WEB_WORKSPACE ?? DEFAULT_WEB);
  const uris = args.filter(a => a.startsWith('--uri=')).map(a => a.slice(6));
  const report = inspect({server, web, profile: opt('profile'), uris, conf: opt('conf')});
  console.log(args.includes('--json') ? JSON.stringify(report, null, 2) : summarize(report));
}

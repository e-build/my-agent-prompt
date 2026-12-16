import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pngSize } from './contract.mjs';

// ego-browser 스크립트에서 `await import('<절대경로>/capture.mjs')`로 쓴다.
// page.screenshot()은 화면 확대(DPR≠1)에서 좌상단만 잘려 나오므로 CDP 캡처를 쓰고 크기를 검증한다.

const SETTLE = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))';
const VIEW = '({innerWidth, innerHeight, dpr: devicePixelRatio, visibility: document.visibilityState})';

export function judgeSize(size, view, tolerance = 2) {
  const expectW = Math.round(view.innerWidth * view.dpr);
  const expectH = Math.round(view.innerHeight * view.dpr);
  const ok = Boolean(size) && Math.abs(size.width - expectW) <= tolerance && Math.abs(size.height - expectH) <= tolerance;
  return {expectW, expectH, ok};
}

export function judgeProbe(view, captureMs) {
  const reasons = [];
  if (view.innerWidth < 800) reasons.push(`창 폭 ${view.innerWidth}px (800px 미만)`);
  if (captureMs > 3000) reasons.push(`첫 캡처 ${captureMs}ms (3초 초과)`);
  if (view.visibility !== 'visible') reasons.push(`visibilityState=${view.visibility}`);
  return {handoff: reasons.length > 0, reasons};
}

export async function capture(page, file, {dom} = {}) {
  mkdirSync(dirname(file), {recursive: true});
  const view = await page.evaluate(VIEW);
  await page.evaluate(SETTLE);
  const started = Date.now();
  const {data} = await page.cdp('Page.captureScreenshot', {format: 'png'});
  const ms = Date.now() - started;
  const buffer = Buffer.from(data, 'base64');
  writeFileSync(file, buffer, {mode: 0o600});
  const size = pngSize(buffer);
  const result = {file, width: size?.width ?? null, height: size?.height ?? null, ...judgeSize(size, view), dpr: view.dpr, ms};
  if (dom) result.dom = await page.evaluate(dom);
  console.log('CAPTURED ' + JSON.stringify(result));
  return result;
}

export async function probe(page, file) {
  const result = await capture(page, file);
  const view = await page.evaluate(VIEW);
  const verdict = judgeProbe(view, result.ms);
  console.log('PROBE ' + JSON.stringify({...view, captureMs: result.ms, sizeOk: result.ok, ...verdict}));
  return {...view, captureMs: result.ms, sizeOk: result.ok, ...verdict};
}

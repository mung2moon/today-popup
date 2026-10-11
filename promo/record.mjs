// 홍보 영상 촬영: 실제 위젯·배경 화면(src/)을 무대(stage.html)에 올리고, 각본대로 마우스를 움직이며
// 가상 시계로 한 프레임씩 찍어 ffmpeg 로 mp4 를 만든다.
//   node record.mjs            → out/today-popup.mp4 (2560×1440, 60fps)
//   node record.mjs --draft    → out/draft.mp4 (1440×810, 30fps, 빠른 확인용)
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const draft = process.argv.includes('--draft');
const FPS = draft ? 30 : 60;
const DPR = draft ? 1 : 2;
const W = 1440, H = 810;
const DURATION = 36.5;
const out = join(here, 'out', draft ? 'draft.mp4' : 'today-popup.mp4');
const EDGE = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

// --- 저장소를 그대로 내보내는 작은 서버 (iframe 끼리 같은 출처여야 무대가 위젯을 다룰 수 있다) -------------
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// --- 각본 ------------------------------------------------------------------
// 커서 이동: [시작, 끝, 목표]. 목표는 좌표이거나 위젯 안 요소를 가리키는 식(그 요소 가운데, 이동 시작 때 잰다)
const moves = [
  [3.9, 5.3, "$$('#todos li:not(.group)')[0]"],     // 첫 할 일
  [6.3, 6.9, "$$('#todos li:not(.group)')[3]"],     // 다른 할 일
  [7.9, 8.8, "$('grabber')"],
  [10.2, 11.2, [720, 520]],                               // 펼친 영역 안으로
  [13.5, 14.2, "$('grabber')"],
  [14.9, 15.6, "$('tuck')"],
  [16.2, 17.4, [880, 560]],
  [18.2, 19.0, [720, 22]],                                // 위쪽 가운데: 알약이 내려온다
  [19.3, 19.6, "$('reveal')"],
  [20.4, 21.4, [1010, 560]],
  // 테마 순회 동안 천천히 화면을 가로지른다 (배경이 커서에 조금씩 반응)
  [22.6, 24.6, [360, 640]], [25.6, 27.6, [1100, 600]], [28.6, 30.6, [430, 520]], [31.6, 33.2, [980, 690]],
];

const ease = (x) => (x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

let page, widget, stage;
const W$ = (code) => widget.evaluate(code);
const S$ = (code) => stage.evaluate(code);
const click = async () => {
  await S$(`document.getElementById('cursor').classList.add('down')`);
  await page.mouse.down();
  await page.mouse.up();
  await S$(`setTimeout(() => document.getElementById('cursor').classList.remove('down'), 140)`);
};
const caption = (text) => S$(`(() => { const c = document.getElementById('cap'); if (${JSON.stringify(text)}) c.textContent = ${JSON.stringify(text)}; c.classList.toggle('on', ${!!text}); })()`);
let scroll = null;   // [시작, 끝, from, to]

// 테마 바꾸기: 잠금 화면처럼 검게 → 숨긴 채 다음 테마 → 걷히면서 패널이 내려온다
const themeSwap = (t) => [
  [t, () => S$(`document.getElementById('cover').classList.remove('off')`)],
  [t + 0.4, () => W$(`resetSheet(); stage.classList.add('hidden'); emptySheet(); document.documentElement.dataset.theme = nextTheme(); tellWall()`)],
  [t + 0.5, () => S$(`document.getElementById('cover').classList.add('off')`)],
  [t + 0.75, () => W$(`void open()`)],
];

const cues = [
  [0.1, () => S$(`document.getElementById('cover').classList.add('off')`)],
  [4.1, () => caption('오늘 할 일과 프로젝트를, 바탕화면에서.')],
  [5.6, click],
  [7.2, click],
  [7.8, () => caption('')],
  [9.2, () => caption('아래로 굴리면 뉴스와 핀 보드.')],
  // 손잡이에 머물러 살짝 보인 뒤(0.35초), 아래로 굴려 끌어낸다
  ...Array.from({ length: 10 }, (_, i) => [9.5 + i * 0.033, () => page.mouse.wheel({ deltaY: 28 })]),
  [11.4, () => { scroll = [11.4, 12.6, 0, 520]; }],
  [12.9, () => { scroll = [12.9, 13.6, 520, 0]; }],
  [13.6, () => caption('')],
  [14.3, click],                                          // 접기
  [15.0, () => caption('숨기면 시계만 남습니다.')],
  [15.7, click],                                          // 숨기기
  [19.0, () => caption('')],
  [19.7, click],                                          // 다시 열기
  [21.6, () => caption('잠금을 풀 때마다, 다음 테마로.')],
  ...themeSwap(22.0), ...themeSwap(25.0), ...themeSwap(28.0), ...themeSwap(31.0),
  [33.6, () => caption('')],
  [34.0, () => S$(`document.getElementById('end').classList.add('on')`)],
];

// --- 촬영 ------------------------------------------------------------------
const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  args: [`--window-size=${W},${H}`, '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: DPR },
});
page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.evaluateOnNewDocument(await readFile(join(here, 'clock.js'), 'utf8'));
// 위젯의 예시 데이터(dev-mock.js)가 만든 invoke 를, 앱이 붙잡기 전에 감싸서 핀만 무대의 그림으로 준다
await page.evaluateOnNewDocument(() => {
  if (!location.pathname.endsWith('/src/index.html')) return;
  let t;
  Object.defineProperty(window, '__TAURI__', {
    configurable: true,
    get: () => t,
    set(v) {
      const invoke = v.core.invoke;
      v.core.invoke = async (cmd, args) => (cmd === 'pins' ? structuredClone(window.top.PINS) : invoke(cmd, args));
      t = v;
    },
  });
});
await page.goto(`${base}/promo/stage.html`, { waitUntil: 'load' });
stage = page.mainFrame();
widget = page.frames().find((f) => f.url().includes('/src/index.html'));
await page.evaluate(() => document.fonts.ready);
await widget.evaluate(() => document.fonts.ready);
await page.mouse.move(1180, 760);
await S$(`setCursor(1180, 760)`);

await mkdir(join(here, 'out'), { recursive: true });
const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  ...(draft ? [] : ['-vf', 'scale=2560:1440:flags=lanczos']),
  '-c:v', 'libx264', '-preset', draft ? 'veryfast' : 'slow', '-crf', draft ? '23' : '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
{ stdio: ['pipe', 'inherit', 'inherit'] });

let cx = 1180, cy = 760;
const done = new Set();
const frames = Math.round(DURATION * FPS);
const started = Date.now();
for (let f = 0; f < frames; f++) {
  const t = f / FPS;
  for (const c of cues) if (!done.has(c) && t >= c[0]) { done.add(c); await c[1](); }

  for (const m of moves) {
    const [t0, t1, to] = m;
    if (t < t0 || t > t1 + 1 / FPS) continue;
    if (!m.from) {
      m.from = [cx, cy];
      m.to = Array.isArray(to) ? to : await W$(`(() => { const $$ = (q) => document.querySelectorAll(q); const r = (${to}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    }
    const k = ease(Math.min(1, (t - t0) / (t1 - t0)));
    cx = m.from[0] + (m.to[0] - m.from[0]) * k;
    cy = m.from[1] + (m.to[1] - m.from[1]) * k;
    await page.mouse.move(cx, cy);
    await S$(`setCursor(${cx}, ${cy})`);
  }
  if (scroll && t >= scroll[0]) {
    const k = ease(Math.min(1, (t - scroll[0]) / (scroll[1] - scroll[0])));
    await W$(`more.scrollTop = ${scroll[2] + (scroll[3] - scroll[2]) * k}`);
    if (k >= 1) scroll = null;
  }

  await page.evaluate((ms) => window.__vt.advance(ms), t * 1000);
  const shot = await page.screenshot({ type: 'jpeg', quality: 94, optimizeForSpeed: true });
  if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once('drain', r));
  if (f % FPS === 0) process.stdout.write(`\r${t.toFixed(0)}s / ${DURATION}s  (${((Date.now() - started) / 1000).toFixed(0)}s 경과)`);
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await browser.close();
server.close();
console.log(`\n${out}`);

// Iris 테마 배경 영상 굽기: tools/iris/water.html 을 헤드리스 Edge 로 열어 한 프레임씩 그리고, ffmpeg 로 반복 영상을 만든다.
//   node tools/make_iris_video.mjs                    → src/wallpapers/iris.mp4 (1920×1200, 24fps, AV1, 한 바퀴 약 23 MB)
//   node tools/make_iris_video.mjs --still 5,40,70    → tools/.cache/iris/still-5.png … (그 순간 한 장씩)
//   node tools/make_iris_video.mjs --from 18 --to 32  → 그 구간만 짧게 (넘어가는 모양 확인용, tools/.cache/iris/part.mp4)
//   --w 1440 --h 900 --fps 30 --crf 20 --gop 48 --codec h264|av1|ffv1 --out 파일 로 바꿀 수 있다 (ffv1 은 손실 없는 중간본)
// 영상은 산출물이라 커밋하지 않는다 (src/wallpapers/ 는 .gitignore). 앱을 빌드하면 exe 에 같이 들어간다.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const { default: puppeteer } = await import(pathToFileURL(join(root, 'promo/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js')).href);

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
// 24fps: 물은 천천히 움직여 24 프레임이면 충분하고, 실제 앱에서 30fps 보다 재생 부담이 적었다 (2026-11-07 잰 값은 README)
const W = +arg('w', 1920), H = +arg('h', 1200), FPS = +arg('fps', 24), CODEC = arg('codec', 'av1');
const CRF = arg('crf', CODEC === 'av1' ? '38' : '24');
// 키프레임은 맨 처음 한 장만: 2초마다 두면 키프레임이 앞 프레임보다 또렷해서 잔잔한 장면이 2초마다 살짝 튀었다
// (2026-11-07, 30~46초를 손실 없이 구워 비교: 원본 튐 0, 2초 간격 5, 한 장만 0 이고 파일도 23% 작다).
// 앱은 처음부터 끝까지 틀고 처음으로 돌아갈 뿐이라 중간에 키프레임이 필요 없다
const GOP = arg('gop', '9999');
// 코덱: AV1 이 같은 화질에 H.264 의 절반쯤 크기다. WebView2(Chromium)는 AV1 을 재생하고, 요즘 GPU 는 하드웨어로 푼다
const ENC = {
  h264: ['-c:v', 'libx264', '-preset', 'slow', '-crf', CRF, '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-tune', 'film', '-g', GOP],
  av1: ['-c:v', 'libsvtav1', '-preset', '5', '-crf', CRF, '-pix_fmt', 'yuv420p10le', '-g', GOP, '-svtav1-params', 'tune=0'],
  ffv1: ['-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'yuv444p'],
}[CODEC];
const still = arg('still', null);
const EDGE = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const cache = join(root, 'tools/.cache/iris');
await mkdir(cache, { recursive: true });

// 저장소를 그대로 내보내는 작은 서버
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': extname(path) === '.html' ? 'text/html' : 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/tools/iris/water.html?w=${W}&h=${H}`);
await page.waitForFunction(() => window.renderAt && window.readFrame);
const gpu = await page.evaluate(() => { const g = document.getElementById('c').getContext('webgl2'); const x = g.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; });
console.log('renderer:', gpu);
const LOOP = await page.evaluate(() => window.LOOP);

async function frame(t) {
  const b64 = await page.evaluate((t) => { window.renderAt(t); return window.readFrame(); }, t);
  return Buffer.from(b64, 'base64');
}

function ffmpeg(args) {
  const p = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = new Promise((ok, no) => p.on('close', (c) => (c === 0 ? ok() : no(new Error('ffmpeg ' + c)))));
  return { p, done };
}
const raw = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-'];

if (still) {
  for (const t of still.split(',').map(Number)) {
    const { p, done } = ffmpeg([...raw, '-frames:v', '1', join(cache, `still-${t}.png`)]);
    p.stdin.end(await frame(t));
    await done;
    console.log('still', t);
  }
} else {
  const from = +arg('from', 0), to = +arg('to', LOOP), part = process.argv.includes('--from');
  const out = arg('out', null) || (part ? join(cache, CODEC === 'ffv1' ? 'part.mkv' : 'part.mp4') : join(root, 'src/wallpapers/iris.mp4'));
  // 한 바퀴의 프레임 수를 딱 맞춘다: 마지막 프레임 다음이 첫 프레임이어야 이음매가 없다
  const n = Math.round((to - from) * FPS);
  const { p, done } = ffmpeg([...raw, ...ENC, ...(CODEC === 'ffv1' ? [] : ['-movflags', '+faststart']), out]);
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const buf = await frame(from + i / FPS);
    if (!p.stdin.write(buf)) await new Promise((r) => p.stdin.once('drain', r));
    if (i % FPS === 0) process.stdout.write(`\r${i}/${n} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  p.stdin.end();
  await done;
  console.log(`\n${out}`);
}
await browser.close();
server.close();

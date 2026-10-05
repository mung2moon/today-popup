// 바탕화면 배경 창. 위젯 창이 테마·패널 상태를 알려 주고, Rust 가 커서 위치와 가려짐을 알려 준다.
// 미리보기(브라우저)에서는 ?theme=neoc&open=0 으로 상태를 정하고 마우스를 직접 쓴다.
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const tauri = window.__TAURI__;
const root = document.documentElement;
let paused = false;

// --- 테마·패널 상태 ---------------------------------------------------------

function apply({ theme, open }) {
  if (theme) root.dataset.theme = theme;
  $('wclock').classList.toggle('show', open === false);
}

if (tauri) {
  tauri.event.listen('wall-state', (e) => apply(e.payload));
  tauri.event.listen('wall-visible', (e) => { paused = !e.payload; document.body.classList.toggle('paused', paused); });
  tauri.event.listen('cursor', (e) => pointer(e.payload.x, e.payload.y));
  tauri.event.emit('wall-ready');               // 늦게 떴으면 지금 상태를 다시 받는다
} else {
  const q = new URLSearchParams(location.search);
  apply({ theme: q.get('theme') || 'neoc', open: q.get('open') !== '0' });
  addEventListener('mousemove', (e) => pointer(e.clientX, e.clientY));
}

// --- 시계·날짜 (분이 바뀔 때만 다시 쓴다) ---------------------------------------

let lastDay = '';
function tick() {
  const d = new Date();
  $('wTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $('wDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const day = d.toDateString();
  if (day !== lastDay) { lastDay = day; dayChanged(d); }
  setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
}

function dayChanged(d) {
  const mon = d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase();
  const wd = d.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase();
  $('nPoster').textContent = `${mon}\n${pad(d.getDate())}`;
  $('nNo').textContent = wd;
  const words = [`${wd} ${pad(d.getDate())} ${mon}`, 'TODAY', 'KEEP MAKING', 'NEO C', 'STAY LOUD', '✶'];
  const line = Array.from({ length: 6 }, () => words).flat().map((w) => `<span>${w}</span>`).join('');
  $('nRun').innerHTML = line + line;          // 두 번 이어 붙여 -50% 에서 끊김 없이 돈다
}
tick();

// --- 커서: 몇 px 시차, 가까운 것만 들썩 ----------------------------------------

const movers = [...document.querySelectorAll('.neoc .sticker, .neoc .card')];
let centers = [];
const measure = () => {
  centers = movers.map((el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
};
addEventListener('resize', measure);
setTimeout(measure, 300);

let px = 0, py = 0, queued = false;
function pointer(x, y) {
  px = x; py = y;
  if (!queued) { queued = true; requestAnimationFrame(frame); }
}
function frame() {
  queued = false;
  if (root.dataset.theme !== 'neoc') return;
  const scene = document.querySelector('.scene.neoc');
  scene.style.setProperty('--mx', ((px / innerWidth) - .5).toFixed(3));
  scene.style.setProperty('--my', ((py / innerHeight) - .5).toFixed(3));
  movers.forEach((el, i) => {
    const [cx, cy] = centers[i] || [0, 0];
    el.classList.toggle('near', Math.hypot(px - cx, py - cy) < 140);
  });
}

// --- 흐르는 띠: 초당 12번만 옮긴다 ------------------------------------------------
// 배경 창은 레이어드 창이라 한 픽셀만 움직여도 화면 전체를 다시 합성한다.
// CSS 애니메이션(60fps)은 GPU 를 코어 하나의 약 10% 썼다
const SPEED = 24;                                 // px/초
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let offset = 0, last = performance.now();
setInterval(() => {
  const now = performance.now(), dt = (now - last) / 1000;
  last = now;
  if (paused || still || root.dataset.theme !== 'neoc') return;
  const run = $('nRun');
  offset = (offset + SPEED * dt) % (run.scrollWidth / 2);
  run.style.transform = `translateX(${-offset.toFixed(1)}px)`;
}, 1000 / 12);

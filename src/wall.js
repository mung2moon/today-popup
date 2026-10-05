// 바탕화면 배경 창. 위젯 창이 테마·패널 상태를 알려 주고, Rust 가 커서 위치와 가려짐을 알려 준다.
// 미리보기(브라우저)에서는 ?theme=neoc&open=0 으로 상태를 정하고 마우스를 직접 쓴다.
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const tauri = window.__TAURI__;
const root = document.documentElement;

// --- 테마·패널 상태 ---------------------------------------------------------

function apply({ theme, open }) {
  if (theme) root.dataset.theme = theme;
  $('wclock').classList.toggle('show', open === false);
}

if (tauri) {
  tauri.event.listen('wall-state', (e) => apply(e.payload));
  tauri.event.listen('wall-visible', (e) => document.body.classList.toggle('paused', !e.payload));
  tauri.event.listen('wall-battery', (e) => document.body.classList.toggle('battery', e.payload));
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
  root.style.setProperty('--t', ((d.getHours() * 60 + d.getMinutes()) / 1440).toFixed(4));   // Aurora: 하루 중 지금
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

  const monthLong = d.toLocaleDateString('en-GB', { month: 'long' });
  const weekdayLong = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const week = Math.ceil(((d - new Date(d.getFullYear(), 0, 1)) / 864e5 + new Date(d.getFullYear(), 0, 1).getDay() + 1) / 7);
  // 밝은 유리
  $('gDay').textContent = pad(d.getDate());
  $('gMonth').textContent = `${monthLong} ${d.getFullYear()}`;
  $('gWeek').textContent = weekdayLong;
  // Orchard
  $('oDay').textContent = pad(d.getDate());
  $('oMonth').textContent = monthLong;
  $('oWeekday').textContent = weekdayLong;
  $('oWeek').textContent = `Week ${week}`;
  $('oYear').textContent = `${mon} ${d.getFullYear()}`;
  // Spectrum
  $('sBig').innerHTML = `<small>${weekdayLong}</small>${mon[0]}${mon.slice(1).toLowerCase()} ${pad(d.getDate())}`;
  $('sDate').textContent = `Week ${week}`;
  // Aurora
  $('aWord').textContent = weekdayLong;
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
  root.style.setProperty('--mx', ((px / innerWidth) - .5).toFixed(3));   // 시차 (모든 장면)
  root.style.setProperty('--my', ((py / innerHeight) - .5).toFixed(3));
  root.style.setProperty('--cx', `${px.toFixed(0)}px`);                  // 유리 빛·Orchard 십자선
  root.style.setProperty('--cy', `${py.toFixed(0)}px`);
  const rowH = innerHeight * .06;                                          // Orchard 형광펜: 6vh 줄에 맞춰 붙는다
  root.style.setProperty('--row', `${Math.floor(py / rowH) * rowH}px`);
  if (root.dataset.theme !== 'neoc') return;
  movers.forEach((el, i) => {
    const [cx, cy] = centers[i] || [0, 0];
    el.classList.toggle('near', Math.hypot(px - cx, py - cy) < 140);
  });
}

// --- 박자: 띠와 고리는 몇 초마다 짧게 움직이고 쉰다 ------------------------------
// 4K 배경을 60fps 로 계속 움직이면 코어 하나의 25% 안팎을 썼다. 움직이는 1.5초만 합성하고 나머지는 쉰다
const BEAT = 7000;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let tickerX = 0, tickerI = 0, ringDeg = 0;
setInterval(() => {
  const body = document.body;
  if (still || body.classList.contains('paused') || body.classList.contains('battery')) return;
  const theme = root.dataset.theme;
  if (theme === 'neoc') {
    const run = $('nRun');
    const half = run.scrollWidth / 2;
    if (tickerX >= half) {                       // 같은 글이 두 번 이어져 있어 반 바퀴 되돌려도 똑같아 보인다
      tickerX -= half;
      tickerI -= run.children.length / 2;
      run.style.transition = 'none';
      run.style.transform = `translateX(${-tickerX}px)`;
      run.getBoundingClientRect();
    }
    tickerX += run.children[tickerI++ % run.children.length].offsetWidth;   // 단어 하나만큼
    run.style.transition = 'transform 1.4s var(--ease-out)';
    run.style.transform = `translateX(${-tickerX}px)`;
  } else if (theme === 'spectrum') {
    ringDeg += 12;
    document.querySelector('.spectrum .ring').style.transform = `rotate(${ringDeg}deg)`;
  }
}, BEAT);

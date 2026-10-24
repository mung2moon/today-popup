// 바탕화면 배경 창. 위젯 창이 테마·패널 상태를 알려 주고, Rust 가 커서 위치와 가려짐을 알려 준다.
// 미리보기(브라우저)에서는 ?theme=neoc&open=0 으로 상태를 정하고 마우스를 직접 쓴다.
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const tauri = window.__TAURI__;
const root = document.documentElement;

// --- 테마·패널 상태 ---------------------------------------------------------

function apply({ theme, open }) {
  if (theme) root.dataset.theme = theme;
  root.classList.toggle('closed', open === false);     // Livery 시계: 패널이 닫히면 차 뒤에서 솟는다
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

// 장면 글꼴을 미리 읽어 둔다 (테마가 바뀌는 순간 큰 글자가 깜빡이지 않게)
['Archivo Wide', 'Plex Mono', 'Instrument Serif', 'Gaegu', 'Righteous', 'Pacifico', 'Shrikhand', 'Audiowide', 'Mr Dafoe']
  .forEach((f) => document.fonts.load(`700 16px "${f}"`).catch(() => {}));

// --- 시계·날짜 (분이 바뀔 때만 다시 쓴다) ---------------------------------------

let lastDay = '';
function tick() {
  const d = new Date();
  $('wTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $('wDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('lvTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $('lvDate').textContent = $('wDate').textContent;
  // Windows 95 바늘 시계 (초침은 CSS 가 60초에 한 바퀴)
  $('w95H').style.transform = `rotate(${(d.getHours() % 12) * 30 + d.getMinutes() / 2}deg)`;
  $('w95M').style.transform = `rotate(${d.getMinutes() * 6}deg)`;
  $('w95T').textContent = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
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
  // Riso
  $('rDay').textContent = $('rDayP').textContent = pad(d.getDate());
  $('rMonth').textContent = mon;
  $('rWeekday').textContent = weekdayLong.toLowerCase();
  $('rNote').textContent = 'today!';
  // Groovy · Synthwave
  $('gyDay').textContent = weekdayLong;
  $('gyDate').textContent = `${d.getDate()} ${monthLong}`;
  $('swDay').textContent = weekdayLong;
  $('swDate').textContent = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
  // Windows 95 달력: 이번 달, 오늘은 남색
  $('w95Month').textContent = `${d.getMonth() + 1}월`;
  $('w95Year').textContent = d.getFullYear();
  const first = new Date(d.getFullYear(), d.getMonth(), 1).getDay();
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  $('w95Cal').innerHTML = ['일', '월', '화', '수', '목', '금', '토'].map((w) => `<i class="wd">${w}</i>`).join('')
    + '<i></i>'.repeat(first)
    + Array.from({ length: days }, (_, i) => `<i${i + 1 === d.getDate() ? ' class="today"' : ''}>${i + 1}</i>`).join('');
}
tick();
$('w95S').style.animationDelay = `-${new Date().getSeconds()}s`;

// Windows 95 솔리테어: 카드 네 장이 튀며 남긴 자국 (한 번만 그린다)
(function solitaire() {
  const box = $('w95Cards');
  const W = innerWidth, H = innerHeight;
  const faces = [];
  [['A', '♥', 1], ['A', '♠', 0], ['A', '♦', 1], ['A', '♣', 0]].forEach(([v, s, red], k) => {
    let x = W * (.1 + k * .035), y = H * (.4 + k * .05), vx = 3.2 + k * 1.5, vy = -2 - k;
    const trail = [];
    for (let i = 0; i < 64; i++) {
      trail.push([x, y]);
      x += vx; y += vy; vy += 1.05;
      if (y > H - 104) { y = H - 104; vy *= -.74; }
    }
    const [ex, ey] = trail[trail.length - 1];
    // 지나온 자리: 빈 카드 한 장의 그림자 여러 겹 (앞쪽일수록 위에 그려지게 거꾸로)
    const ghost = document.createElement('div');
    ghost.className = 'card';
    Object.assign(ghost.style, { left: ex + 'px', top: ey + 'px' });
    ghost.style.boxShadow = trail.slice(0, -1).reverse().map(([tx, ty]) =>
      `${tx - ex}px ${ty - ey}px 0 0 #fff, ${tx - ex}px ${ty - ey}px 0 1px #000`).join(',');
    box.prepend(ghost);
    // 카드 앞면은 모든 자국보다 위에
    const card = document.createElement('div');
    card.className = 'card' + (red ? ' red' : '');
    card.textContent = v + s;
    card.dataset.s = s;
    Object.assign(card.style, { left: ex + 'px', top: ey + 'px' });
    faces.push(card);
  });
  box.append(...faces);
})();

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

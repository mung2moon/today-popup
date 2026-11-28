// 바탕화면 배경 창. 위젯 창이 테마·패널 상태를 알려 주고, Rust 가 가려짐·배터리를 알려 준다.
// 미리보기(브라우저)에서는 ?theme=court&open=0 으로 상태를 정한다.
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const tauri = window.__TAURI__;
const root = document.documentElement;

// --- 테마·패널 상태 ---------------------------------------------------------

function apply({ theme, open }) {
  if (theme) root.dataset.theme = theme;
  root.classList.toggle('closed', open === false);     // Livery 시계: 패널이 닫히면 차 뒤에서 솟는다
}

if (tauri) {
  tauri.event.listen('wall-state', (e) => apply(e.payload));
  tauri.event.listen('wall-visible', (e) => document.body.classList.toggle('paused', !e.payload));
  tauri.event.listen('wall-battery', (e) => document.body.classList.toggle('battery', e.payload));
  tauri.event.emit('wall-ready');               // 늦게 떴으면 지금 상태를 다시 받는다
} else {
  const q = new URLSearchParams(location.search);
  apply({ theme: q.get('theme') || 'court', open: q.get('open') !== '0' });
}

// 장면 글꼴을 미리 읽어 둔다 (테마가 바뀌는 순간 큰 글자가 깜빡이지 않게)
['Archivo Wide', 'Anton', 'Plex Mono'].forEach((f) => document.fonts.load(`700 16px "${f}"`).catch(() => {}));
document.fonts.load('italic 16px "Instrument Serif"').catch(() => {});
document.fonts.load('16px "Instrument Serif"').catch(() => {});

// --- Livery 시계·날짜 (분이 바뀔 때만 다시 쓴다). Court 는 court.js 가 캔버스에 그린다 -------------------

// 설정의 Livery·Viola 꾸미기 (looks.livery·looks.viola): clock 24 | 12, date 보이기. 미리보기는 ?h12=1&nodate=1
let looks = {};
const hm = (d, h12) => { const h = d.getHours(); return `${h12 ? h % 12 || 12 : pad(h)}:${pad(d.getMinutes())}`; };
function draw() {
  const d = new Date();
  const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('lvTime').textContent = hm(d, looks.livery?.clock === 12);
  $('viTime').textContent = hm(d, looks.viola?.clock === 12);
  $('lvDate').textContent = date;
  $('viDate').textContent = date;
  $('riTime').textContent = $('riTimeP').textContent = hm(d, false);
  document.querySelector('.riso .pink .ri-date').textContent = date;
  $('riDate').textContent = date;
  root.classList.toggle('lv-nodate', looks.livery?.date === false);
  root.classList.toggle('vi-nodate', looks.viola?.date === false);
}
function tick() {
  draw();
  setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
}
const setLooks = (l) => { looks = l || {}; draw(); };
if (tauri) {
  tauri.core.invoke('get_config').then((c) => setLooks(c?.looks)).catch(() => {});
  tauri.event.listen('theme-look', (e) => setLooks(e.payload));
} else {
  const q = new URLSearchParams(location.search), one = { clock: q.get('h12') ? 12 : 24, date: !q.get('nodate') };
  looks = { livery: one, viola: one };
}
tick();

// --- Riso 망점: 왼쪽 아이콘 열 오른쪽부터 분홍 해 안쪽 30% 까지 (겹친 곳이 보라. 해 크기는 wall.css 의 .ri-sun 과 같은 식), 화면 아래 44%. 12px 격자, 아래로 갈수록·가운데로 갈수록 점이 커진다 ---
function risoDots() {
  const W = innerWidth, H = innerHeight, sun = Math.min(W * .46, H * .82, H * .6 + W * .14), x0 = 140, x1 = W * 1.09 - sun + sun * .3, y0 = H * .56;
  const S = Math.max(10, Math.round(W / 120)), R = S * .46;
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  let c = '';
  for (let y = Math.round(y0 + S / 2); y < H + S; y += S) for (let x = Math.round(x0 + S / 2); x < x1; x += S) {
    const r = R * sm(y0, H * .97, y) * (1 - sm(x1 - sun * .45, x1, x));
    if (r >= 1.2) c += `<circle cx="${x}" cy="${y}" r="${r.toFixed(2)}"/>`;   // 1.2px 보다 작은 점은 얼룩으로 보여 찍지 않는다
  }
  $('riDots').innerHTML = c;
}
risoDots();
addEventListener('resize', risoDots);

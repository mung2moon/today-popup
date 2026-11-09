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

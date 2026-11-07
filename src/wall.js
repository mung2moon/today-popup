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
  irisSync();
}

// --- Iris 영상: 이 테마일 때만 읽어 들이고, 바탕화면이 가려지면 멈춘다 (다른 테마로 가면 풀어서 메모리도 돌려준다) ----
// 앱에 넣은 파일을 바로 틀면 처음으로 돌아갈 때마다 파일을 다시 읽느라 잠깐 멈춘다. 한 번 통째로 읽어 메모리에 두고 튼다
const irVideo = $('irVideo');
let irUrl = null, irLoading = null;
function irisSync() {
  const on = root.dataset.theme === 'iris', run = on && !document.body.classList.contains('paused');
  if (!on) {
    if (irUrl) { irVideo.pause(); irVideo.removeAttribute('src'); irVideo.load(); URL.revokeObjectURL(irUrl); irUrl = null; }
    return;
  }
  if (!irUrl) {
    irLoading ||= fetch('wallpapers/iris.mp4').then((r) => r.blob()).then((b) => {
      irLoading = null;
      if (root.dataset.theme !== 'iris') return;
      irUrl = URL.createObjectURL(b); irVideo.src = irUrl; irisSync();
    }).catch(() => { irLoading = null; });
    return;
  }
  if (run) irVideo.play().catch(() => {}); else irVideo.pause();
}

if (tauri) {
  tauri.event.listen('wall-state', (e) => apply(e.payload));
  tauri.event.listen('wall-visible', (e) => { document.body.classList.toggle('paused', !e.payload); irisSync(); });
  tauri.event.listen('wall-battery', (e) => document.body.classList.toggle('battery', e.payload));
  tauri.event.emit('wall-ready');               // 늦게 떴으면 지금 상태를 다시 받는다
} else {
  const q = new URLSearchParams(location.search);
  apply({ theme: q.get('theme') || 'court', open: q.get('open') !== '0' });
}

// 장면 글꼴을 미리 읽어 둔다 (테마가 바뀌는 순간 큰 글자가 깜빡이지 않게)
['Archivo Wide', 'Anton', 'Plex Mono'].forEach((f) => document.fonts.load(`700 16px "${f}"`).catch(() => {}));
document.fonts.load('italic 16px "Instrument Serif"').catch(() => {});

// --- Livery 시계·날짜 (분이 바뀔 때만 다시 쓴다). Court 는 court.js 가 캔버스에 그린다 -------------------

function tick() {
  const d = new Date();
  $('lvTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $('lvDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('viTime').textContent = $('lvTime').textContent;
  $('viDate').textContent = $('lvDate').textContent;
  $('irTime').textContent = $('lvTime').textContent;
  $('irDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).replace(/,/g, '');
  setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
}
tick();

// 바탕화면 배경 창. 위젯 창이 테마·패널 상태를 알려 주고, Rust 가 가려짐·배터리를 알려 준다.
// 미리보기(브라우저)에서는 ?theme=court&open=0 으로 상태를 정한다.
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const tauri = window.__TAURI__;
const root = document.documentElement;

// --- 테마·패널 상태 ---------------------------------------------------------

function apply({ theme, open }) {
  if (theme) root.dataset.theme = theme;
  root.classList.toggle('closed', open === false);     // 패널이 닫혔는지 (장면이 쓰고 싶으면)
}

if (tauri) {
  tauri.event.listen('wall-state', (e) => apply(e.payload));
  tauri.event.listen('wall-visible', (e) => document.body.classList.toggle('paused', !e.payload));
  tauri.event.listen('wall-battery', (e) => document.body.classList.toggle('battery', e.payload));
  tauri.event.emit('wall-ready');               // 늦게 떴으면 지금 상태를 다시 받는다
  // 배터리인지는 브라우저에도 묻는다: 위 알림은 바뀔 때만 와서, 이 창이 늦게 뜨면 처음 상태를 놓친다 (Satellite 절전 '배터리일 때'가 안 켜졌다)
  navigator.getBattery?.().then((bt) => {
    const set = () => document.body.classList.toggle('battery', !bt.charging);
    set(); bt.addEventListener('chargingchange', set);
  }).catch(() => {});
} else {
  const q = new URLSearchParams(location.search);
  apply({ theme: q.get('theme') || 'court', open: q.get('open') !== '0' });
}

// 장면 글꼴을 미리 읽어 둔다 (테마가 바뀌는 순간 큰 글자가 깜빡이지 않게)
['Archivo Wide', 'Anton', 'Plex Mono'].forEach((f) => document.fonts.load(`700 16px "${f}"`).catch(() => {}));
document.fonts.load('italic 16px "Instrument Serif"').catch(() => {});
document.fonts.load('16px "Instrument Serif"').catch(() => {});

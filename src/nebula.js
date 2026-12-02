// Nebula: Webb 망원경이 찍은 성운 사진 한 장이 아주 천천히 흐르고 다가왔다 물러난다. 배경만 쓰는 테마 (2026-12-01 추가).
// - 가볍게: 사진 한 장(<img>)을 올려 두고 자리·크기(transform)만 바꾼다. 그리는 일은 합성 단계가 하므로 셰이더·캔버스가 없다.
//   1초에 12번만 옮긴다 (한 번에 0.2픽셀 남짓이라 그보다 자주 옮겨도 눈에 같다). 배터리면 5번, 바탕화면이 가려지면 멈춘다
// - 다른 테마로 가면 사진을 내려놓는다 (풀어 둔 사진 약 34MB). 사진·출처는 textures/nebula/SOURCES.txt
// - 설정 Nebula 꾸미기: looks.nebula.motion (멈춤·느리게·보통). 미리보기는 wall.html?theme=nebula&motion=normal&t=120
(() => {
  const root = document.documentElement, host = document.querySelector('.scene.nebula');
  const tauri = window.__TAURI__, q = new URLSearchParams(location.search);
  const active = () => root.dataset.theme === 'nebula';

  // 사진: 크기(픽셀)와, 화면이 사진보다 길쭉하거나 넓적할 때 가운데에 둘 자리(0~1)
  const PICS = { cliffs: { file: 'textures/nebula/cliffs.jpg', w: 3840, h: 2224 } };
  const MOTION = { off: 0, slow: 1, normal: 2.4 };   // 시간이 흐르는 빠르기
  const FPS = 12, BATTERY_FPS = 5;
  // 한 바퀴에 걸리는 시간(초, '느리게' 기준): 가로·세로로 흐르기, 다가왔다 물러나기. 서로 달라 같은 장면이 되풀이되지 않는다
  const TX = 610, TY = 830, TZ = 720;
  const ZOOM = [1.05, 1.15];                           // 화면을 덮는 크기의 몇 배 사이를 오가나 (1 보다 커야 흐를 여유가 있다)

  const pick = (l, base = {}) => { const v = { ...base, ...(l || {}) }; return { pic: PICS[v.pic] ? v.pic : 'cliffs', motion: v.motion in MOTION ? v.motion : 'slow' }; };
  let want = pick({ pic: q.get('pic'), motion: q.get('motion') });
  let img = null, shown = '', raf = 0, last = 0, sim = +(q.get('t') || 0);

  function place() {
    if (!img) return;
    const P = PICS[shown], W = innerWidth, H = innerHeight;
    const cover = Math.max(W / P.w, H / P.h);
    const s = cover * (ZOOM[0] + (ZOOM[1] - ZOOM[0]) * (.5 - .5 * Math.cos(sim / TZ * 6.2832)));
    const sx = P.w * s - W, sy = P.h * s - H;          // 화면 밖으로 남는 폭 (흐를 수 있는 거리)
    const x = -sx * (.5 + .46 * Math.sin(sim / TX * 6.2832 + .6)), y = -sy * (.5 + .46 * Math.sin(sim / TY * 6.2832 + 2.1));
    img.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
  }

  function loop(ts) {
    if (!img) { raf = 0; return; }
    raf = requestAnimationFrame(loop);
    const b = document.body.classList, k = MOTION[want.motion];
    if (b.contains('paused') || !k) { last = ts; return; }
    if (ts - last < 1000 / (b.contains('battery') ? BATTERY_FPS : FPS) - 6) return;
    sim += Math.min((ts - last) / 1000, .5) * k;
    last = ts;
    place();
  }

  function start() {
    if (img && shown === want.pic) return;
    release(true);
    const name = shown = want.pic, el = img = new Image();
    el.decoding = 'async'; el.alt = ''; el.draggable = false;
    el.src = PICS[name].file;
    el.decode().catch(() => {}).then(() => {
      if (img !== el || !active()) return;             // 그새 테마나 사진이 바뀌었다
      host.append(el);
      place();
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    });
  }

  // 다른 테마로 바뀌면 장면이 사라진 뒤 사진을 내려놓는다 (nebula 가 아닐 때는 메모리를 쓰지 않는다)
  function release(force) {
    if ((!force && active()) || !img) return;
    cancelAnimationFrame(raf); raf = 0;
    img.remove(); img.src = ''; img = null; shown = '';
  }

  const setLook = (looks) => { want = pick(looks?.nebula, want); if (active()) { start(); place(); } };
  let ready = Promise.resolve();
  if (tauri) {
    ready = Promise.race([tauri.core.invoke('get_config').then((c) => { want = pick(c?.looks?.nebula, want); }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    tauri.event.listen('theme-look', (e) => setLook(e.payload));
  }
  addEventListener('resize', place);
  new MutationObserver(() => (active() ? ready.then(() => active() && start()) : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (active()) ready.then(() => active() && start());
})();

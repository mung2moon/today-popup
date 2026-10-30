// Pool 테마: 귤이 떠 있는 물 사진(src/wallpapers/pool.jpg, 가로로 눕혀 둔 것, git 에 없음) 바닥에,
// 수면에 떠 있는 (보이지 않는) 숫자가 드리운 그림자가 시계다. wall.js 다음에 읽는다.
// 사진은 화면 크기가 바뀔 때만 한 번 깔고, 숫자가 놓일 띠 안에서만 물결 기울기·바닥 밝기·귤 자리를 미리 재 둔다. 1분마다 그림자만 다시 얹는다.
// 그림자: 사진 속 귤 그림자 색으로 칠하고(그 안의 햇빛 무늬는 막혀서 지워진다), 가장자리는 사진의 물결 밝기 기울기만큼 휜다.
// 귤·잎은 수면 위에 있으니 그림자가 그 밑으로 지나간다 (색으로 찾아 건드리지 않는다)
// 해는 움직이지 않는다 (사진의 빛 그대로)
(() => {
  const { min, max, round, pow } = Math, clamp = (v, a, b) => max(a, min(b, v));
  const box = document.querySelector('.scene.pool');
  // 조절 값 (미리보기: wall.html?theme=pool&t=10:00)
  const PT = window.poolTune = Object.assign({
    time: null,            // 'HH:MM' 이면 그 시각으로 고정
    size: .34,             // 숫자 높이 (화면 높이 대비)
    warp: 570,             // 그림자 가장자리가 물결 따라 휘는 세기 (사진 밝기 기울기 × 이것 = px)
    maxWarp: 12,           // 휘는 최대 거리 (1800px 높이 기준 px). 넘으면 그림자 속에 구멍이 난다
    soft: 4,               // 그림자 가장자리 무름 (px, 1800px 기준)
    shadow: [6, 58, 84],   // 그림자 색 (사진 속 귤 그림자에서 뽑음)
    keep: .2,              // 그림자 안에 바닥 결을 남기는 정도
  }, window.POOL_TUNE || {});
  const FONT = (px) => `800 ${px}px "Archivo Wide"`;
  let W, H, U, photo = null, cache = null, lastKey = '';

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const free = (...cs) => cs.forEach((c) => { c.width = c.height = 0; });
  const loadImg = () => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'wallpapers/pool.jpg'; });

  // 숫자가 놓일 띠: 가운데 가로로 길게
  const band = () => { const DH = H * PT.size, y0 = round(H / 2 - DH * .78), y1 = round(H / 2 + DH * .78); return { x: round(W * .06), y: y0, w: round(W * .88), h: y1 - y0, DH }; };

  // --- 화면 크기가 바뀔 때: 사진 깔기 + 띠 안의 물결·바닥 밝기 재기 ---------------------------------------------
  async function prepare() {
    const img = await loadImg();
    const pc = canvas(W, H), g = pc.getContext('2d');
    if (img) {
      const s = max(W / img.width, H / img.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    } else { g.fillStyle = '#86b9cf'; g.fillRect(0, 0, W, H); }   // 사진이 없으면 물빛 단색
    const r = band();
    const blurred = (px) => { const c = canvas(r.w, r.h), x = c.getContext('2d', { willReadFrequently: true }); x.filter = `blur(${px}px)`; x.drawImage(pc, -r.x, -r.y); const d = x.getImageData(0, 0, r.w, r.h).data; free(c); return d; };
    const sm = blurred(6 * U), wv = blurred(12 * U), big = blurred(26 * U), base = blurred(40 * U);
    const px = g.getImageData(r.x, r.y, r.w, r.h), pd = px.data;
    const lum = (a, i) => a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11;
    // 귤(주황)·잎(초록). 흐린 사진으로도 봐서 반 자른 귤의 흰 속·가장자리 구멍까지 메운다
    const orange = (a, i) => (a[i] > a[i + 1] * 1.25 && a[i] > a[i + 2] * 1.6 && a[i] > 90) || (a[i + 1] > a[i + 2] * 1.05 && a[i + 1] > a[i] * 1.15 && a[i + 2] < 90);
    const n = r.w * r.h, ox = new Int8Array(n), oy = new Int8Array(n), bl = new Uint8Array(n), fr = new Uint8Array(n), L = PT.maxWarp * U, K = PT.warp * U;
    for (let y = 1; y < r.h - 1; y++) for (let x = 1; x < r.w - 1; x++) {
      const j = y * r.w + x, i = j * 4;
      ox[j] = round(clamp((lum(wv, i + 4) - lum(wv, i - 4)) / 255 * K, -L, L));
      oy[j] = round(clamp((lum(wv, i + r.w * 4) - lum(wv, i - r.w * 4)) / 255 * K, -L, L));
      bl[j] = lum(base, i);
      fr[j] = orange(pd, i) || orange(sm, i) || orange(wv, i) || (orange(big, i) && lum(pd, i) > 150) ? 1 : 0;
    }
    if (photo) free(photo);                                           // 다 만든 뒤에 옛 사진을 놓는다
    photo = pc; cache = { r, ox, oy, bl, fr, px };
  }

  // --- 1분마다: 숫자 그림자 얹기 -----------------------------------------------------------------------
  function render(now) {
    const { r, ox, oy, bl, fr, px } = cache;
    const str = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const mk = canvas(r.w, r.h), m = mk.getContext('2d', { willReadFrequently: true });
    m.filter = `blur(${PT.soft * U}px)`; m.font = FONT(r.DH * 1.36); m.fontStretch = 'semi-condensed';
    m.textAlign = 'center'; m.textBaseline = 'middle';
    m.fillText(str, W / 2 - r.x, H / 2 - r.y + r.DH * .03);
    const md = m.getImageData(0, 0, r.w, r.h).data; free(mk);
    const out = new ImageData(new Uint8ClampedArray(px.data), r.w, r.h), d = out.data, SH = PT.shadow;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const j = y * r.w + x;
      if (fr[j]) continue;
      const mx = clamp(x - ox[j], 0, r.w - 1), my = clamp(y - oy[j], 0, r.h - 1);
      const a = md[(my * r.w + mx) * 4 + 3] / 255;
      if (a < .004) continue;
      const i = j * 4, l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
      const rel = pow(clamp(l / max(30, bl[j]), .6, 1.6), PT.keep);         // 바닥 결은 조금 남긴다
      for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - a) + min(d[i + c], SH[c] * rel) * a;
    }
    const cv = canvas(W, H), g = cv.getContext('2d');
    g.drawImage(photo, 0, 0); g.putImageData(out, r.x, r.y);
    return cv;
  }

  // --- 언제 그리나: court.js 와 같다 (테마가 pool 일 때, 분이 바뀌는 순간, 가려져 있다가 다시 보일 때) ----------
  const root = document.documentElement, q = new URLSearchParams(location.search), urlTime = q.get('t');
  let timer = 0, busy = false, dirty = false;
  const active = () => root.dataset.theme === 'pool';

  async function draw() {
    clearTimeout(timer);
    if (!active()) return;
    if (document.body.classList.contains('paused') || busy) { dirty = true; return; }
    busy = true; dirty = false;
    try {
      const dpr = devicePixelRatio || 1, w = round(innerWidth * dpr), h = round(innerHeight * dpr);
      if (!w || !h) return;                                          // 창이 아직 크기가 없으면 resize 때 그린다
      const key = `${w}x${h} ${PT.size} ${PT.warp} ${PT.maxWarp}`;
      if (!cache || key !== lastKey) {
        W = w; H = h; U = H / 1800;
        await document.fonts.load(FONT(100));
        await prepare(); lastKey = key;
      }
      let now = new Date();
      const fixed = PT.time || urlTime;
      if (fixed) { const [hh, mm] = fixed.split(':').map(Number); now = new Date(now.setHours(hh, mm)); }
      show(render(now));
    } finally { busy = false; }
    if (!active()) return release();                                  // 그리는 사이에 다른 테마로 바뀌었으면
    if (dirty) draw();
    else if (!PT.time && !urlTime) timer = setTimeout(draw, 60000 - (Date.now() % 60000) + 50);
  }
  function show(cv) {
    const old = [...box.querySelectorAll('canvas')];
    box.append(cv);
    requestAnimationFrame(() => requestAnimationFrame(() => cv.classList.add('on')));
    setTimeout(() => old.forEach((c) => { c.remove(); free(c); }), 1000);
  }
  function release() {
    if (active() || busy) return;
    clearTimeout(timer);
    box.querySelectorAll('canvas').forEach((c) => { c.remove(); free(c); });
    if (photo) free(photo);
    photo = cache = null; lastKey = '';
  }
  new MutationObserver(() => (active() ? draw() : setTimeout(release, 1000))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(() => { if (dirty && !document.body.classList.contains('paused')) draw(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(draw, 300); });
  window.poolRedraw = draw;
  draw();
})();

// Frost: 극지 연구기지 창문 (2026-11-07, 2026-11-08 사진으로 바꿈). 성에 낀 유리 너머 실제 사진(극야의 하늘·오로라·눈과 얼음 들판),
// 가운데 입김 서린 자리에 손가락으로 쓴 지금 시각. 분이 바뀌면 입김을 불어 이전 글씨를 덮고, 그 김 위에 새로 쓴다.
//
// 그리는 차례 (WebGL2):
//   1. 사진: 켤 때·잠금을 풀어 사진이 바뀔 때 한 번. 원본(sRGB → 선형)과, 가우스로 한 단씩 흐린 피라미드(1/2 ~ 1/128)
//   2. 글씨: 시각이 바뀔 때만. 획(선분 + 굵기 + 지나간 시각)으로 거리장을 만든다. 채널 넷 = 지금 글씨와 이전 글씨 셋
//   3. 합성: 성에 두께 → 사진이 그대로 비치는 몫과 흩어져 번진 몫(피라미드를 B-스플라인으로 읽어 계단 없이).
//      별은 반짝이고, 사진 속 오로라는 빛줄기가 옆으로 흐르며 밝기가 물결친다. 방 안 등불이 성에·김을 비춘다
// 성에 무늬는 그날 날짜로 씨앗을 정해 켤 때 한 번 만든다 (유리 전체에 옅은 막, 아래로 갈수록 두껍고, 아래·모서리에서 자란 잔 고사리 무늬,
// 가운데는 입김이 얼어붙은 자리).
// 테마가 frost 일 때만 돌고, 바탕화면이 덮이면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다.
// 미리보기: wall.html?theme=frost&at=23:43:05 (그 시각으로), &photo=0~4 (사진), &hour=12 (오로라 세기만 그 시간대로), &view=out|frost
(() => {
  const root = document.documentElement;
  const scene = document.querySelector('.scene.frost');
  if (!scene) return;
  const q = new URLSearchParams(location.search);
  const active = () => root.dataset.theme === 'frost';
  const paused = () => document.body.classList.contains('paused');

  // 시험용 시각: ?at=HH:MM[:SS] 이면 오늘 그 시각부터 흐른다
  let clockOffset = 0;
  if (q.get('at')) {
    const [h, m, s = 0] = q.get('at').split(':').map(Number), d = new Date();
    d.setHours(h, m, s, 0);
    clockOffset = d.getTime() - Date.now();
  }
  const now = () => Date.now() + clockOffset;

  const FPS = 20;                 // 별·오로라가 부드럽게 움직일 만큼. 입김·글씨를 쓰는 동안만 화면 주기로
  const GLYPH_H = 0.06125;        // 글씨 높이: 화면 높이의 6.1% (3차 8.75%의 70%, 4차 요청)
  const HALF_W = { plain: 0.088, wobbly: 0.075 };   // 손가락 굵기의 반 (글씨 높이 대비): 반듯한 글씨(1차)·삐뚤빼뚤(2·3차)
  const LEAD = 1.6;               // 입김을 불기 시작하고 쓰기 시작하기까지 (초): 숨을 다 내쉬어 김이 서린 뒤
  const BREATH = [3.0, 1.45];     // 입김 자리의 반지름 (글씨 높이 단위, 가로·세로). 글씨를 넉넉히 덮는다
  const CRYSTAL = 0.55;           // 성에 결정(고사리 무늬) 크기: 2차의 0.55배

  // 창밖 사진 (tools/make_frost_photos.py 가 src/wallpapers 에 만든다). 기지 안에서 내다보는 설정이라 건물·사람·불빛이 없는 사진만.
  // 좌표는 사진 안의 비율 (y 아래로)
  //   horizon: 이보다 아래는 별이 아니다. still: 별이 아닌 밝은 점이 있는 곳(산·달·행성·별똥별)
  //   aur: 오로라로 볼 초록 정도 [시작, 끝], 움직임 세기, 기준 밝기. aurH: 오로라가 움직일 수 있는 아래 끝 y = min(a, b + c·x) (그 아래 눈밭·물은 그대로)
  //   aurC: 그 사진 오로라 빛의 색 (넘치는 초록 1당 r,g,b). 오로라 없는 하늘(3차 다항식)을 뺀 나머지를 마스크 × 넘치는 초록으로 회귀해 잼
  //   star: 별로 볼 밝기 [시작, 끝], 반짝임 세기
  //   gain: 노출. 글씨 자리(사진 가운데 40%×28%) 평균 밝기를 1차의 밤 풍경만큼(선형 0.045)으로 맞춘 값 = 0.045 / 그 평균.
  //         사진은 장노출이라 밝다. 그대로 두면 성에가 사진보다 밝아지지 못해 창이 맑아 보이고 닦은 글씨가 묻힌다 (3차 추가 요청)
  const PHOTOS = [
    { src: 'wallpapers/frost-twilight.jpg', focus: [0.5, 0.5], gain: 0.242, horizon: 0.64, still: [],
      aur: [0.08, 0.3, 1, 0.03], aurH: [0.66, 0.66, 0], aurC: [0.13, 1.03, 0], star: [0.01, 0.04, 1] },
    { src: 'wallpapers/frost-peaks.jpg', focus: [0.5, 0.5], gain: 0.105, horizon: 0.53, still: [],
      aur: [0.02, 0.22, 1, 0.05], aurH: [0.62, 0.62, 0], aurC: [1.24, 1.94, 0.5], star: [0.01, 0.04, 1] },
    { src: 'wallpapers/frost-coast.jpg', focus: [0.5, 0.5], gain: 0.274, horizon: 0.73, still: [[0, 0.54, 0.38, 1], [0.72, 0.63, 0.78, 0.67]],
      aur: [0.08, 0.35, 1, 0.02], aurH: [0.74, 0.74, 0], aurC: [0.28, 1.35, 0], star: [0.008, 0.035, 1] },
    { src: 'wallpapers/frost-lake.jpg', focus: [0.5, 0.5], gain: 0.251, horizon: 0.55, still: [[0.08, 0.38, 0.42, 1]],
      aur: [0.08, 0.35, 1, 0.02], aurH: [0.56, 0.56, 0], aurC: [0.61, 1.54, 0.13], star: [0.008, 0.035, 1] },
    { src: 'wallpapers/frost-valley.jpg', focus: [0.5, 0.5], gain: 0.214, horizon: 0.6, still: [[0, 0.44, 0.3, 1], [0.42, 0.51, 0.46, 0.56], [0.545, 0.52, 0.575, 0.55]],
      aur: [0.3, 0.75, 1, 0.03], aurH: [0.6, 0.44, 0.47], aurC: [0.44, 1.49, 0.46], star: [0.008, 0.035, 1] },
  ];
  const wrap = (i) => ((i % PHOTOS.length) + PHOTOS.length) % PHOTOS.length;
  let photoIdx = 0;
  try { photoIdx = wrap(+localStorage.getItem('frost.photo') || 0); } catch {}
  if (q.get('photo') != null) photoIdx = wrap(+q.get('photo'));
  const storedIdx = () => { try { return wrap(+localStorage.getItem('frost.photo') || 0); } catch { return 0; } };
  // 설정의 'Frost 꾸미기' (config.json 의 looks.frost — settings.js 가 'theme-look' 으로 알려 준다).
  //   photo: 'cycle' 이면 잠금 풀 때마다 다음 사진, 0~4 면 그 사진 고정. hand: 'plain' 반듯한 글씨(1차) · 'wobbly' 삐뚤빼뚤(2·3차).
  //   motion: 별 반짝임·오로라 움직임. 미리보기는 &hand=wobbly, &motion=0
  const LOOK0 = { photo: 'cycle', hand: 'plain', motion: true };
  let look = { ...LOOK0, ...(q.get('hand') ? { hand: q.get('hand') } : {}), ...(q.get('motion') === '0' ? { motion: false } : {}) };

  // ---------------------------------------------------------------------------
  // 잡음 (JS: 성에 무늬 만들기용)
  // ---------------------------------------------------------------------------
  const hash2 = (ix, iy, seed) => {
    let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const vnoise = (x, y, seed) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm = (x, y, seed, oct = 4) => {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, seed + i * 17); n += a; f *= 2.03; a *= 0.5; }
    return s / n;
  };
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------------------------------------------------------------------------
  // 성에 무늬: R = 결정 줄기(고사리 무늬·서리꽃), G = 성에 막 두께
  // ---------------------------------------------------------------------------
  function makeFrost(W, H, seed) {
    const rnd = rng(seed);
    const s = H / 1800;                          // 1800px 높이 화면 기준 크기
    const aspect = W / H;
    const brx = BREATH[0] * GLYPH_H / aspect, bry = BREATH[1] * GLYPH_H;   // 입김 자리 (화면 비율)

    // 1) 막 두께 (낮은 해상도로 계산해 늘린다): 유리 전체에 옅게, 화면 위 1/3 아래로는 두꺼운 띠, 가장자리·모서리는 더 두껍게,
    //    가운데는 분마다 분 입김이 얼어붙은 자리 (고르고 하얗게). 두께는 1차(2026-11-07)와 같다 — 2차에서 줄였다가 사용자가 되돌림
    const fw = 288, fh = Math.max(2, Math.round(fw / aspect));
    const film = new Float32Array(fw * fh), bound = new Float32Array(fw);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const u = x / (fw - 1), v = y / (fh - 1);
      const warp = (fbm(u * 3.1, v * 3.1, seed + 11) - 0.5) * 0.09;
      const dl = u * aspect + warp, dr = (1 - u) * aspect + warp, dt = v + warp * 0.7, db = 1 - v + warp;
      let edge = Math.max(Math.exp(-dl / 0.075), Math.exp(-dr / 0.075), 1.05 * Math.exp(-db / 0.13), 0.75 * Math.exp(-dt / 0.05));
      edge += 0.35 * Math.exp(-Math.hypot(Math.min(dl, dr), db) / 0.22);          // 아래 모서리는 더 두껍게
      const bnd = 0.34 + 0.1 * (fbm(u * 2.1, 0.3, seed + 31) - 0.5) * 2 + 0.04 * (fbm(u * 7, 1.1, seed + 33) - 0.5) * 2;
      const lower = smooth(bnd - 0.08, bnd + 0.12, v);
      let mid = 0.05 + 0.05 * fbm(u * 5, v * 5, seed + 3);
      mid += lower * (0.22 + 0.08 * (fbm(u * 2.6 + 5, v * 2.6, seed + 3) - 0.5) * 2 + 0.05 * (fbm(u * 9, v * 9, seed + 7) - 0.5) * 2);
      // 입김이 언 자리: 가장자리가 들쭉날쭉한 둥근 판
      const bx = (u - 0.5) / brx, by = (v - 0.5) / bry, br = Math.hypot(bx, by), ang = Math.atan2(by, bx);
      const bR = 1 + 0.16 * (fbm(Math.cos(ang) * 1.4 + 5, Math.sin(ang) * 1.4 + 5, seed + 41) - 0.5) * 2 + 0.05 * (fbm(u * 22, v * 22, seed + 43) - 0.5) * 2;
      const cz = 1 - smooth(bR * 0.3, bR * 1.02, br);            // 가운데가 짙고 둘레로 옅어진다
      mid = mid * (1 - cz) + (0.44 + 0.06 * (fbm(u * 8, v * 8, seed + 45) - 0.5) * 2) * cz;
      film[y * fw + x] = Math.min(1, mid + 0.42 * edge * (0.75 + 0.5 * fbm(u * 6 + 2, v * 6, seed + 5)));
      bound[x] = bnd;
    }

    // 2) 결정 줄기: 가장자리·먼지에서 자라는 나무. 줄기에서 60°로 가지, 가지에서 다시 60°로 잔가지 (얼음은 육각).
    //    크기는 2차의 CRYSTAL 배 (사용자 요청으로 작게). 마디·격자도 함께 줄어 잔가지가 촘촘한 작은 결정이 된다
    const ridge = new Float32Array(W * H);
    const k = CRYSTAL, kw = Math.sqrt(CRYSTAL);
    const cs = Math.max(1.5, 2.4 * s * kw), gw = Math.ceil(W / cs), gh = Math.ceil(H / cs);
    const occ = new Int32Array(gw * gh);
    const cell = (x, y) => Math.floor(y / cs) * gw + Math.floor(x / cs);
    const zoneR = (x, y) => (((x / W - 0.5) / (brx * 1.15)) ** 2 + ((y / H - 0.5) / (bry * 1.15)) ** 2) - 1
      - 0.5 * (vnoise(x / (90 * s), y / (90 * s), seed + 21) - 0.5) - 0.3 * (vnoise(x / (30 * s), y / (30 * s), seed + 23) - 0.5);
    const stamp = (x, y, r, v) => {
      const R = r + 1.2, xa = Math.max(0, Math.floor(x - R)), xb = Math.min(W - 1, Math.ceil(x + R));
      const ya = Math.max(0, Math.floor(y - R)), yb = Math.min(H - 1, Math.ceil(y + R));
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
        const d = Math.hypot(xx + 0.5 - x, yy + 0.5 - y), a = 1 - d / (r + 0.9);
        if (a <= 0) continue;
        const val = v * Math.sqrt(a), i = yy * W + xx;
        if (val > ridge[i]) ridge[i] = val;
      }
    };
    const line = (x0, y0, x1, y1, w, v) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.8));
      for (let i = 0; i <= n; i++) stamp(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, w * 0.5, v);
    };
    const feather = (f) => Math.pow(Math.sin(Math.PI * Math.min(1, f * 1.15 + 0.05)), 0.6);
    let tid = 0;
    function grow(x0, y0, a0, len, bright, branchy = 1) {
      const id = ++tid;
      const fk = 0.55 + 0.9 * rnd();                           // 깃털마다 가지 길이가 다르다
      const stack = [[x0, y0, a0, len, 0]];
      while (stack.length) {
        let [x, y, a, L, depth] = stack.pop();
        const step = (depth === 0 ? 2.6 : depth === 1 ? 2.0 : 1.6) * s * kw;
        const n = Math.max(1, Math.floor(L / step));
        const curl = (rnd() - 0.5) * (depth === 0 ? 0.012 : 0.03);
        const width = (depth === 0 ? 1.25 : depth === 1 ? 0.95 : 0.7) * Math.max(0.8, s) * (0.5 + 0.5 * kw);
        const v = bright * (depth === 0 ? 1 : depth === 1 ? 0.78 : 0.55);
        const every = depth === 0 ? 3 : 2;
        const phase = Math.floor(rnd() * every);
        for (let i = 0; i < n; i++) {
          a += curl + (rnd() - 0.5) * (depth === 0 ? 0.05 : 0.1);
          const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
          if (nx < -4 || ny < -4 || nx > W + 4 || ny > H + 4) break;
          const zr = zoneR(nx, ny);
          if (zr < 0) break;                                   // 입김 자리에는 고사리 무늬가 들어오지 않고, 다가갈수록 옅어진다
          if (nx >= 0 && ny >= 0 && nx < W && ny < H) {
            const c = cell(nx, ny);
            if (occ[c] && occ[c] !== id) break;                // 다른 결정에 닿으면 멈춘다
            occ[c] = id;
          }
          line(x, y, nx, ny, width * (1 - 0.35 * i / n), v * (1 - 0.3 * i / n) * Math.min(1, 0.3 + zr / 0.5));
          if (depth < 2 && i > 1 && (i + phase) % every === 0) {
            const f = i / n;
            for (const side of [-1, 1]) {
              if (rnd() > (depth === 0 ? 0.9 : 0.62) * branchy) continue;
              const bl = depth === 0 ? L * 0.3 * fk * feather(f) * (0.55 + 0.6 * rnd()) : L * 0.42 * (1 - f) * (0.4 + 0.8 * rnd());
              const ba = a + side * (Math.PI / 3 + (rnd() - 0.5) * 0.22);
              if (depth === 0 && rnd() < 0.05) stack.push([nx, ny, ba, L * (0.35 + 0.4 * rnd()), 0]);   // 가지가 새 깃털이 된다
              else if (bl > 3 * s * kw) stack.push([nx, ny, ba, bl, depth + 1]);
            }
          }
          x = nx; y = ny;
        }
      }
    }
    const seeds = [];
    // 아래 가장자리: 촘촘하게, 길이는 들쭉날쭉 (긴 것은 드물다)
    for (let x = rnd() * 20 * s; x < W; x += (20 + rnd() * 34) * s * 0.7) seeds.push([x, H + 2, -Math.PI / 2 + (rnd() - 0.5) * 1.1, (40 + Math.pow(rnd(), 1.8) * 300) * s * k, 0.65 + rnd() * 0.3]);
    // 아래 띠 안: 먼지에서 핀 깃털
    for (let j = 0; j < 50; j++) {
      const x = W * rnd(), bv = bound[Math.min(fw - 1, Math.floor(x / W * fw))], y = H * (bv + 0.02 + (1 - bv) * rnd());
      if (zoneR(x, y) < 0.3) continue;
      seeds.push([x, y, -Math.PI / 2 + (rnd() - 0.5) * 2.2, (30 + Math.pow(rnd(), 1.5) * 150) * s * k, 0.55 + rnd() * 0.35]);
    }
    // 양옆: 아래쪽일수록 많이
    for (const side of [0, 1]) for (let y = rnd() * 30 * s; y < H; y += (40 + rnd() * 60) * s * 0.7) {
      if (rnd() > 0.12 + 0.7 * (y / H) ** 2) continue;
      seeds.push([side ? W + 2 : -2, y, (side ? Math.PI : 0) + (rnd() - 0.5) * 1.0, (60 + rnd() * 200) * s * k, 0.55 + rnd() * 0.35]);
    }
    // 위: 드물고 짧게
    for (let x = rnd() * 120 * s; x < W; x += (130 + rnd() * 220) * s * 0.75) seeds.push([x, -2, Math.PI / 2 + (rnd() - 0.5) * 0.9, (30 + rnd() * 90) * s * k, 0.45 + rnd() * 0.3]);
    // 먼지에서 핀 서리꽃: 여섯 갈래 별 (드물게)
    for (let j = 0; j < 12; j++) {
      const x = W * rnd(), y = H * (0.25 + 0.75 * rnd());
      if (zoneR(x, y) < 0.6) continue;
      const a0 = rnd() * Math.PI, r = (16 + rnd() * 40) * s * k;
      for (let j = 0; j < 6; j++) seeds.push([x, y, a0 + j * Math.PI / 3 + (rnd() - 0.5) * 0.12, r * (0.7 + 0.5 * rnd()), 0.55 + rnd() * 0.3, 0.8]);
    }
    for (let i = seeds.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
    for (const [x, y, a, L, b, br] of seeds) grow(x, y, a, L, b, br);

    // 3) 결정 둘레의 잔서리: 줄기를 넷으로 줄여 흐린 것 → 막 두께에 더한다
    const lw = Math.ceil(W / 4), lh = Math.ceil(H / 4), glow = new Float32Array(lw * lh);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) glow[(y >> 2) * lw + (x >> 2)] += ridge[y * W + x] / 16;
    const blur = (a, w, h, r) => {            // 가로·세로 상자 흐림
      const t = new Float32Array(a.length), k = 1 / (2 * r + 1);
      for (let y = 0; y < h; y++) {
        const row = y * w; let acc = 0;
        for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) { t[row + x] = acc * k; acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
      }
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let y = -r; y <= r; y++) acc += t[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) { a[y * w + x] = acc * k; acc += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; }
      }
    };
    for (let i = 0; i < 3; i++) blur(glow, lw, lh, Math.max(1, Math.round(3 * s)));

    // 4) 합치기
    const out = new Uint8Array(W * H * 4);
    const bil = (a, w, h, x, y) => {
      x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y));
      const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * w + ix;
      return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy;
    };
    const kx = (fw - 1) / (W - 1), ky = (fh - 1) / (H - 1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4;
      const f = bil(film, fw, fh, x * kx, y * ky) + 0.3 * bil(glow, lw, lh, x / 4 - 0.5, y / 4 - 0.5);
      out[o] = Math.min(255, ridge[i] * 255);
      out[o + 1] = Math.min(255, f * 255);
      out[o + 3] = 255;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 손글씨: 글자마다 획(이어 그리는 점들). 높이 1, y 는 아래로. 한 획 안에서 꺾이는 곳은 run 을 나눈다
  // ---------------------------------------------------------------------------
  const dot = (cx, cy) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [cx + 0.028 * Math.cos(i * 1.05), cy + 0.028 * Math.sin(i * 1.05)]);
  const GLYPHS = {
    0: { w: 0.62, s: [[[[0.36, 0.02], [0.14, 0.1], [0.04, 0.42], [0.1, 0.82], [0.3, 0.99], [0.51, 0.88], [0.59, 0.52], [0.53, 0.15], [0.36, 0.02], [0.25, 0.07]]]] },
    1: { w: 0.4, s: [[[[0.06, 0.24], [0.19, 0.11], [0.3, 0.01]], [[0.3, 0.01], [0.3, 0.5], [0.29, 1]]]] },
    2: { w: 0.62, s: [[[[0.06, 0.24], [0.18, 0.06], [0.36, 0], [0.53, 0.09], [0.56, 0.29], [0.42, 0.53], [0.2, 0.77], [0.03, 0.98]], [[0.03, 0.98], [0.31, 0.97], [0.6, 0.98]]]] },
    3: { w: 0.6, s: [[[[0.06, 0.12], [0.25, 0.01], [0.46, 0.04], [0.54, 0.2], [0.45, 0.37], [0.25, 0.46]], [[0.25, 0.46], [0.47, 0.53], [0.58, 0.71], [0.51, 0.9], [0.3, 0.99], [0.04, 0.9]]]] },
    4: { w: 0.64, s: [[[[0.4, 0.01], [0.22, 0.34], [0.03, 0.68]], [[0.03, 0.68], [0.32, 0.67], [0.63, 0.67]]], [[[0.47, 0.3], [0.47, 0.65], [0.46, 1]]]] },
    5: { w: 0.6, s: [[[[0.13, 0.02], [0.1, 0.45]], [[0.1, 0.45], [0.3, 0.38], [0.51, 0.47], [0.58, 0.69], [0.49, 0.91], [0.27, 0.99], [0.04, 0.9]]], [[[0.13, 0.02], [0.36, 0.02], [0.58, 0.01]]]] },
    6: { w: 0.6, s: [[[[0.5, 0.03], [0.3, 0.13], [0.13, 0.36], [0.05, 0.62], [0.11, 0.88], [0.3, 0.99], [0.5, 0.9], [0.57, 0.7], [0.46, 0.53], [0.27, 0.52], [0.08, 0.64]]]] },
    7: { w: 0.6, s: [[[[0.02, 0.03], [0.3, 0.02], [0.6, 0.02]], [[0.6, 0.02], [0.4, 0.47], [0.23, 1]]]] },
    8: { w: 0.6, s: [[[[0.52, 0.14], [0.36, 0.01], [0.13, 0.06], [0.08, 0.24], [0.3, 0.44], [0.53, 0.6], [0.58, 0.82], [0.38, 0.99], [0.12, 0.92], [0.06, 0.72], [0.26, 0.5], [0.48, 0.36], [0.55, 0.2], [0.5, 0.1]]]] },
    9: { w: 0.6, s: [[[[0.54, 0.28], [0.38, 0.45], [0.14, 0.42], [0.04, 0.24], [0.15, 0.04], [0.38, 0], [0.55, 0.14], [0.56, 0.45], [0.5, 0.75], [0.42, 1]]]] },
    ':': { w: 0.3, dots: true, s: [[dot(0.14, 0.37)], [dot(0.14, 0.8)]] },
  };

  // 같은 run 안의 점들을 부드럽게 (캣멀롬). 끝점은 그대로 지난다
  function spline(pts) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const n = Math.max(2, Math.min(8, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.035)));
      for (let k = 1; k <= n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
      }
    }
    return out;
  }
  // 곧은 run 인가: 점이 둘이거나, 가운데 점들이 양 끝을 이은 선에서 그 길이의 6% 안에 있다
  const straightRun = (run) => {
    if (run.length < 3) return true;
    const [a, b] = [run[0], run[run.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return run.slice(1, -1).every(([x, y]) => Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / l < 0.06 * l);
  };
  // 최소 저크 곡선의 역: 획의 몇 %를 지났을 때 시간의 몇 %인가 (처음과 끝은 느리고 가운데는 빠르다)
  const minJerk = (t) => t * t * t * (10 - 15 * t + 6 * t * t);
  const invMinJerk = (f) => { let a = 0, b = 1; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (minJerk(m) < f) a = m; else b = m; } return (a + b) / 2; };
  const cumLen = (pts) => { const l = [0]; for (let i = 1; i < pts.length; i++) l.push(l[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return l; };

  // 반듯한 글씨 (1차, 2026-11-07): 줄 전체 기울임은 거의 같고, 점마다 아주 작게만 흔들린다. 4차에서 사용자가 이 글씨체로 되돌림
  function writePlain(text, rectW, rectH, gh, minuteSeed) {
    const r = rng(minuteSeed);
    const hw = HALF_W.plain * gh * (1 + (r() - 0.5) * 0.08);
    const slant = 0.13 + (r() - 0.5) * 0.04, rot = (r() - 0.5) * 0.012;
    const gap = 0.1, glyphs = [...text].map((c) => GLYPHS[c]).filter(Boolean);
    const total = glyphs.reduce((a, g) => a + g.w, 0) + gap * (glyphs.length - 1);
    let x0 = -total / 2 + (r() - 0.5) * 0.04;
    const oy = (r() - 0.5) * 0.03;
    const segs = [];
    let t = 0.05;
    const speed = 3.6;                              // 글씨 높이 / 초
    for (const g of glyphs) {
      const sc = 1 + (r() - 0.5) * 0.05, by = (r() - 0.5) * 0.03;
      for (const stroke of g.s) {
        let pts = [];
        for (const run of stroke) {
          const jit = run.map(([x, y]) => [x + (r() - 0.5) * 0.012, y + (r() - 0.5) * 0.012]);
          const sp = spline(jit);
          pts = pts.length ? pts.concat(sp.slice(1)) : sp;
        }
        // 글자 상자 → 화면: 크기·기울임(위가 오른쪽으로)·약간 돌림, 가운데 기준
        pts = pts.map(([x, y]) => {
          let X = x0 + x * sc + (0.5 - y) * slant, Y = (y - 0.5) * sc + by + oy;
          const c = Math.cos(rot), s = Math.sin(rot);
          return [rectW / 2 + (X * c - Y * s) * gh, rectH / 2 + (X * s + Y * c) * gh];
        });
        const lens = cumLen(pts);
        const L = lens[lens.length - 1];
        const dur = Math.max(0.16, L / (speed * gh));
        const ph = r() * 6;
        const time = (i) => t + invMinJerk(L ? lens[i] / L : 1) * dur;
        const width = (i) => {
          const f = L ? lens[i] / L : 0;
          return hw * (1 + 0.12 * Math.exp(-f / 0.07) - 0.07 * Math.max(0, (f - 0.85) / 0.15) + 0.05 * Math.sin(f * 7 + ph));
        };
        for (let i = 1; i < pts.length; i++) segs.push([...pts[i - 1], ...pts[i], width(i - 1), width(i), time(i - 1), time(i)]);
        t += dur + 0.09;
      }
      t += 0.12;
      x0 += g.w + gap;
    }
    return { segs, dur: t };
  }
  const writeTime = (...a) => (look.hand === 'wobbly' ? writeWobbly : writePlain)(...a);

  // 시각 글자를 선분 목록으로: [ax, ay, bx, by, wa, wb, ta, tb] (사각형 안 px, 초). 같은 분이면 같은 모양.
  // 사람 손처럼: 줄 전체가 기울고 살짝 휘며, 글자마다 크기·높이·기울기·간격이 다르고, 곡선 획은 천천히 굽이치며 끝을 더 긋거나 덜 긋는다.
  // 곧은 획(1·4·7, 2·5 의 가로획)은 사람이 그어도 곧으니 양 끝만 흔들고 곧게 긋는다
  function writeWobbly(text, rectW, rectH, gh, minuteSeed) {
    const r = rng(minuteSeed);
    const J = (a) => (r() - 0.5) * 2 * a;                        // ±a
    const hw = HALF_W.wobbly * gh * (1 + J(0.1));
    const slant = 0.12 + J(0.08), tilt = J(0.06), arc = J(0.06);
    const glyphs = [...text].map((c) => GLYPHS[c]).filter(Boolean);
    const gaps = glyphs.map((g, i) => (i ? 0.09 + J(0.06) : 0));
    const total = glyphs.reduce((a, g) => a + g.w, 0) + gaps.reduce((a, b) => a + b, 0);
    let x0 = -total / 2 + J(0.06);
    const oy = J(0.05);
    const segs = [];
    let t = 0.05;
    for (let gi = 0; gi < glyphs.length; gi++) {
      const g = glyphs[gi];
      x0 += gaps[gi];
      const sx = 1 + J(0.08), sy = 1 + J(0.11), by = J(0.07), rot = J(0.08), sl = slant + J(0.07);
      const cx = x0 + g.w * sx / 2;
      const lineY = oy + arc * (1 - (cx / (total / 2)) ** 2);   // 줄이 살짝 휜다
      const dotShift = [J(0.05), J(0.05)];
      for (const stroke of g.s) {
        let pts = [], curvy = [], prev = null;
        for (const run of stroke) {
          let jit;
          const straight = !g.dots && straightRun(run);
          if (g.dots) jit = run.map(([x, y]) => [x + dotShift[0], y + dotShift[1]]);
          else {
            const n = run.length - 1, a = prev || [run[0][0] + J(0.03), run[0][1] + J(0.03)], b = [run[n][0] + J(0.03), run[n][1] + J(0.03)];
            if (straight) {                                    // 가운데 점들은 두 끝을 이은 선 위에 (아주 살짝만 휜다)
              const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, bow = J(0.006);
              jit = run.map((p, i) => { const t = i / n, o = bow * Math.sin(Math.PI * t); return [a[0] + dx * t - dy / l * o, a[1] + dy * t + dx / l * o]; });
            } else jit = run.map(([x, y], i) => (i === 0 ? a : i === n ? b : [x + J(0.03), y + J(0.03)]));
            prev = b;                                          // 꺾이는 곳은 앞 run 의 끝과 같은 점
          }
          const sp = spline(jit);
          const cv = sp.map(() => (straight || g.dots ? 0 : 1));
          if (pts.length) { pts = pts.concat(sp.slice(1)); curvy = curvy.concat(cv.slice(1)); } else { pts = sp; curvy = cv; }
        }
        // 곡선 쪽 굽이침은 곧은 획과 만나는 곳에서 0 으로 잦아든다
        const wob = curvy.map((c, i) => { if (!c) return 0; let m = 1; for (let j = Math.max(0, i - 3); j <= Math.min(curvy.length - 1, i + 3); j++) if (!curvy[j]) m = Math.min(m, Math.abs(i - j) / 4); return m; });
        if (!g.dots) {
          // 끝을 조금 더 긋거나 덜 긋는다
          const ext = (p, q, d) => { const dx = p[0] - q[0], dy = p[1] - q[1], l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * d, p[1] + dy / l * d]; };
          const n = pts.length - 1;
          pts[0] = ext(pts[0], pts[1], 0.01 + J(0.03));
          pts[n] = ext(pts[n], pts[n - 1], 0.015 + J(0.045));
          // 손 떨림: 획을 따라 천천히 굽이친다 (획에 수직으로)
          const lens = cumLen(pts);
          const A = 0.012 + r() * 0.018, l1 = 0.45 + r() * 0.5, l2 = 0.16 + r() * 0.14, p1 = r() * 6.28, p2 = r() * 6.28;
          pts = pts.map((p, i) => {
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)];
            let nx = -(b[1] - a[1]), ny = b[0] - a[0];
            const nl = Math.hypot(nx, ny) || 1;
            const off = A * wob[i] * (0.7 * Math.sin(2 * Math.PI * lens[i] / l1 + p1) + 0.3 * Math.sin(2 * Math.PI * lens[i] / l2 + p2));
            return [p[0] + nx / nl * off, p[1] + ny / nl * off];
          });
        }
        // 글자 상자 → 화면: 글자마다 크기·돌림·기울임(위가 오른쪽으로), 줄 전체 기울기, 가운데 기준
        pts = pts.map(([x, y]) => {
          const gx = (x - g.w / 2) * sx, gy = (y - 0.5) * sy;
          let X = gx * Math.cos(rot) - gy * Math.sin(rot), Y = gx * Math.sin(rot) + gy * Math.cos(rot);
          X += cx - Y * sl; Y += by + lineY;
          return [rectW / 2 + (X * Math.cos(tilt) - Y * Math.sin(tilt)) * gh, rectH / 2 + (X * Math.sin(tilt) + Y * Math.cos(tilt)) * gh];
        });
        const lens = cumLen(pts);
        const L = lens[lens.length - 1];
        const speed = 3.6 * (1 + J(0.25));                     // 글씨 높이 / 초
        const dur = Math.max(0.16, L / (speed * gh));
        const ph = r() * 6, ph2 = r() * 6, press = 1 + J(0.12);
        const time = (i) => t + invMinJerk(L ? lens[i] / L : 1) * dur;
        const width = (i) => {
          const f = L ? lens[i] / L : 0;
          return hw * press * (1 + 0.14 * Math.exp(-f / 0.07) - 0.1 * Math.max(0, (f - 0.85) / 0.15) + 0.07 * Math.sin(f * 7 + ph) + 0.04 * Math.sin(f * 19 + ph2));
        };
        for (let i = 1; i < pts.length; i++) segs.push([...pts[i - 1], ...pts[i], width(i - 1), width(i), time(i - 1), time(i)]);
        t += dur + 0.08 + r() * 0.08;
      }
      t += 0.1 + r() * 0.08;
      x0 += g.w * sx;
    }
    return { segs, dur: t };
  }

  // ---------------------------------------------------------------------------
  // 셰이더
  // ---------------------------------------------------------------------------
  const COMMON = `#version 300 es
precision highp float;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
// 격자점 해시는 정수로: 좌표가 크면(시간으로 밀린 잡음) 실수 해시는 옆 칸에서 같은 점을 다르게 반올림해 칸 경계가 끊긴다
float ihash(vec2 p){ uvec2 x = uvec2(ivec2(p)); uvec2 q = 1103515245U * ((x >> 1U) ^ x.yx); uint n = 1103515245U * (q.x ^ (q.y >> 3U)); return float(n) * (1. / 4294967295.); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(ihash(i), ihash(i + vec2(1, 0)), u.x), mix(ihash(i + vec2(0, 1)), ihash(i + vec2(1, 1)), u.x), u.y); }
float noise1(float x){ float i = floor(x), f = fract(x); return mix(hash11(i), hash11(i + 1.), f * f * (3. - 2. * f)); }
`;
  const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

  // 피라미드 한 단: 아래 단을 반으로 줄이며 가우스로 흐린다 (6×6 이항 [1 5 10 10 5 1] 을 쌍선형 3×3 번으로).
  // 다음 단을 쌍선형으로 읽어도 계단이 지지 않을 만큼 매끈하다
  const DOWN = COMMON + `
uniform sampler2D uSrc; uniform vec2 uSrcSize;
out vec4 o;
void main(){
  vec2 c = gl_FragCoord.xy * 2. / uSrcSize, px = 1. / uSrcSize;
  const float A = 1.6667;
  vec3 s = vec3(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    float w = (i == 0 ? 20. : 6.) * (j == 0 ? 20. : 6.) / 1024.;
    s += w * textureLod(uSrc, c + vec2(float(i), float(j)) * A * px, 0.).rgb;
  }
  o = vec4(s, 1.);
}`;

  // 글씨 거리장: 선분 텍스처(행 = 채널)에서 이 화소까지 가장 가까운 획 가장자리. 쓰는 중이면 지금까지 지난 데까지만
  const WRITE = COMMON + `
uniform highp sampler2D uSeg; uniform int uCount, uRow; uniform float uNow, uRange; uniform vec2 uSize;
out vec4 o;
void main(){
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  float d = 1e5;
  for (int i = 0; i < 2048; i++) {
    if (i >= uCount) break;
    vec4 A = texelFetch(uSeg, ivec2(2 * i, uRow), 0), B = texelFetch(uSeg, ivec2(2 * i + 1, uRow), 0);
    if (B.z > uNow) continue;
    vec2 a = A.xy, b = A.zw; float wa = B.x, wb = B.y;
    if (B.w > uNow) { float f = (uNow - B.z) / max(B.w - B.z, 1e-4); b = mix(a, b, f); wb = mix(wa, wb, f); }
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0., 1.);
    d = min(d, length(pa - ba * h) - mix(wa, wb, h));
  }
  o = vec4(clamp(.5 + d / (2. * uRange), 0., 1.));
}`;

  // 합성
  const COMPOSE = COMMON + `
uniform sampler2D uFrost, uPhoto, uPyr, uWrite;
uniform vec2 uRes, uLamp, uPyr0, uPhoto0, uBRad;
uniform vec3 uAurC, uAurH;
uniform vec4 uRect, uAge, uOld, uBreath, uMap, uAur, uSky, uStar, uEx0, uEx1, uEx2;
uniform float uRange, uS, uGain, uTime, uTimeB, uBlend, uAct, uHue, uMaxLod, uMotion;
uniform int uView;
out vec4 o;

// 잔서리 결정: 지터 격자의 가장 가까운 점 → 그 결정 한 조각의 밝기와 경계
vec2 flake(vec2 p){
  vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9., hv = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), r = g + vec2(hash12(i + g), hash12(i + g + 19.7)) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; hv = hash12(i + g + 7.3); } else if (d < d2) d2 = d;
  }
  return vec2(hv, sqrt(d2) - sqrt(d1));
}

// 피라미드 한 단을 3차 B-스플라인으로 (쌍선형 네 번). 거친 단을 늘려도 마름모·계단이 안 보인다
vec3 bsp(float lod, vec2 uv){
  vec2 sz = max(floor(uPyr0 / exp2(lod)), vec2(1.));
  vec2 p = uv * sz - .5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w2 = (1. + 3. * f + 3. * f2 - 3. * f3) / 6., w3 = f3 / 6.;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - .5 + w1 / g0) / sz, h1 = (i + 1.5 + w3 / g1) / sz;
  return g0.y * (g0.x * textureLod(uPyr, h0, lod).rgb + g1.x * textureLod(uPyr, vec2(h1.x, h0.y), lod).rgb)
       + g1.y * (g0.x * textureLod(uPyr, vec2(h0.x, h1.y), lod).rgb + g1.x * textureLod(uPyr, h1, lod).rgb);
}
vec3 blurAt(vec2 uv, float lv){
  lv = clamp(lv, 0., uMaxLod);
  float l0 = floor(lv);
  vec3 a = bsp(l0, uv);
  return lv - l0 < .02 ? a : mix(a, bsp(min(l0 + 1., uMaxLod), uv), lv - l0);
}

// 시간 잡음: 공간은 매끈하고, 시간은 칸마다 다음 무늬로 부드럽게 넘어간다
float tnoise(vec2 p, float t){ float i = floor(t), f = fract(t); f = f * f * (3. - 2. * f); return mix(vnoise(p + i * 17.31), vnoise(p + (i + 1.) * 17.31), f); }

// 사진 속 오로라: 초록이 빨강·파랑보다 두드러진 곳 (밝기 대비 비율이라 어두운 오로라도 잡힌다)
float aurW(vec3 c){
  float lum = dot(c, vec3(.25, .6, .15));
  float ex = (c.g - max(c.r, c.b)) / (lum + .002);
  return smoothstep(uAur.x, uAur.y, ex) * smoothstep(uAur.w * .3, uAur.w * 1.5, lum);
}
// 오로라 움직임: 빛줄기가 옆으로 흐르며 깜박이고(fine), 밝기의 물결이 띠를 따라 지나가고, 덩어리째 천천히 숨 쉰다
float aurModT(vec2 p, float fine, float t){
  float x = p.x * uPhoto0.x / uPhoto0.y;
  float xr = x + (vnoise(vec2(p.y * 2.2, t * .04 + 3.)) - .5) * .08;          // 빛줄기가 곧지 않고 조금씩 휜다 (거의 수직)
  float rays = (tnoise(vec2(xr * 36. - t * .6, p.y * 1.3), t * .7) - .5) * 1.3
             + (tnoise(vec2(xr * 95. + t * 1.1, p.y * 2.2 + 9.), t * 1.3) - .5) * .7;
  float wave = sin(xr * 8. - t * .55 + (vnoise(vec2(xr * 1.3, t * .03)) - .5) * 5.);
  float pulse = (tnoise(vec2(xr * 2.4, 40.), t * .12) - .5) * 2.;
  return max(1. + fine * uAur.z * .35 * rays + uAur.z * (.2 * wave + .3 * pulse), 0.) * uAct;
}
// 시간 무늬는 자정마다 처음으로 돌아간다. 그 직전 20초 동안 다음 날 첫 무늬(uTimeB: 음수 시각)로 섞어 넘겨서 끊기지 않는다
float aurMod(vec2 p, float fine){ float a = aurModT(p, fine, uTime); return uBlend > 0. ? mix(a, aurModT(p, fine, uTimeB), uBlend) : a; }
float twinkle(vec2 p){ float a = tnoise(p, uTime * 2.5 + 3.); return uBlend > 0. ? mix(a, tnoise(p, uTimeB * 2.5 + 3.), uBlend) : a; }
vec3 aurHue(){ return mix(vec3(.88, 1., 1.12), vec3(1.12, 1., .86), uHue); }   // 몇 시간에 걸쳐 푸른 초록 ↔ 노란 초록
// 사진 속 오로라 빛만: 초록이 빨강·파랑보다 넘치는 만큼 (m: 오로라 자리를 고를 흐린 색). 이 빛만 세기·색을 바꾸고 뒤의 하늘은 그대로 둔다
// (화소째 곱하면 낮에 오로라를 줄일 때 뒤 하늘까지 어두워져 오로라 모양대로 검은 테가 생겼다)
float aurG(vec2 p){ return smoothstep(.02, -.02, p.y - min(uAurH.x, uAurH.y + uAurH.z * p.x)); }   // 그 아래 눈밭·물에 비친 빛은 그대로
vec3 aurL(vec3 c, vec3 m, vec2 p){ return aurW(m) * aurG(p) * max(c.g - max(c.r, c.b), 0.) * uAurC; }

// 별로 볼 수 있는 하늘: 지평선 위, 건물·탑이 아닌 곳
float inR(vec2 p, vec4 r){ return step(r.x, p.x) * step(p.x, r.z) * step(r.y, p.y) * step(p.y, r.w); }
float skyM(vec2 p){ return smoothstep(uSky.x, uSky.x - .02, p.y) * (1. - inR(p, uEx0)) * (1. - inR(p, uEx1)) * (1. - inR(p, uEx2)); }

// 입김 앞선: 숨을 내쉬는 1.3초 동안 입 앞 작은 자리에서 둥글게 번져 나간다 (처음엔 빠르고 점점 느려진다).
// rn: 입김 자리 안 거리 (0 가운데 ~ 1 가장자리), jag: 앞선이 고르지 않게. 앞선이 닿은 자리는 0.4초쯤에 걸쳐 김이 앉는다
float bFront(float rn, float age, float jag){
  float ex = clamp(age / 1.3, 0., 1.);
  float front = .15 + .85 * (1. - (1. - ex) * (1. - ex)) + jag;
  return smoothstep(rn - .03, rn + .22, front);
}
// 입김: 글씨 자리에 둥글게 서린 김. 가운데가 짙고 가장자리로 갈수록 옅다. 숨을 내쉬는 1.3초 동안 번지며 차츰 짙어지고,
// 2.8초부터 옅은 가장자리부터 걷혀 11초쯤 사라진다. peak: 이 자리에 김이 서릴 자리인지 (모양만) — 이전 글씨를 덮는 데 쓴다
float breath(vec2 fc, out float peak, out float rn, out float jag){
  vec2 d = (fc - uBreath.xy) / uBRad;
  float r = length(d), sd = uBreath.w;
  vec2 dir = d / max(r, 1e-4);                                 // 둘레의 들쭉날쭉함 (각도 대신 방향으로: 이음매가 없다)
  float R = 1. + .12 * (vnoise(dir * 1.3 + sd) - .5) * 2. + .05 * (vnoise(dir * 4. + sd * 3.) - .5) * 2. + .03 * (vnoise(fc / (14. * uS) + sd) - .5) * 2.;
  rn = r / R;
  jag = .1 * (vnoise(dir * 2.2 + sd * 5.) - .5) + .04 * (vnoise(fc / (26. * uS) + sd) - .5);
  float prof = 1. - smoothstep(.1, 1., rn);                   // 가운데 1 → 가장자리 0
  peak = smoothstep(.0, .25, prof);
  float age = uBreath.z;
  if (age < 0. || age > 12.) return 0.;
  float e = smoothstep(2.8, 11., age);                         // 옅은 데부터 마른다
  float dens = clamp((prof - e) / (1. - e + .001), 0., 1.) * bFront(rn, age, jag);
  float build = .3 + .7 * smoothstep(0., 1.3, age);            // 숨이 쌓이며 전체가 짙어진다
  return pow(dens, .7) * (1. - .4 * e) * build * smoothstep(0., .25, age);
}

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);     // 화소, y 아래로
  vec2 uv = fc / uRes;
  vec4 F = texture(uFrost, uv);
  float ridge = F.r, film = F.g;
  float mott = vnoise(fc / (48. * uS) + 71.) * .6 + vnoise(fc / (15. * uS) + 13.) * .4;   // 성에가 고르지 않게 앉은 얼룩
  vec2 fl = flake(fc / (3.2 * uS));
  vec2 fl2 = flake(fc / (1.3 * uS) + 31.);
  float grain = fl.x * .65 + fl2.x * .35;
  float T = film * (.7 + .6 * mott) * (.8 + .4 * (grain - .5)) + ridge * .9 + smoothstep(.12, 0., fl.y) * .05 * film;

  float peakB = 0., rnB = 0., jagB = 0.;
  float fog = breath(fc, peakB, rnB, jagB);

  // 글씨: 지운 자리(투명), 밀려 쌓인 테두리, 갓 지운 자리의 물기. 다음 분 입김이 서리면(old: 그 뒤로 지난 초) 덮여 사라진다
  float clr = 0., rim = 0., wet = 0., sdc = 0.;
  vec2 nrm = vec2(0.);
  vec2 lp = fc - uRect.xy;
  if (lp.x > 0. && lp.y > 0. && lp.x < uRect.z && lp.y < uRect.w) {
    vec2 wuv = vec2(lp.x / uRect.z, 1. - lp.y / uRect.w);
    vec4 S = texture(uWrite, wuv);
    vec4 Sx = texture(uWrite, wuv + vec2(1. / uRect.z, 0.)), Sy = texture(uWrite, wuv - vec2(0., 1. / uRect.w));
    float ns = vnoise(fc / (1.5 * uS)) - .5, ns2 = vnoise(fc / (5.5 * uS) + 3.);
    for (int k = 0; k < 4; k++) {
      float age = uAge[k], old = uOld[k];
      if (age < 0.) continue;
      float sd = (S[k] * 2. - 1.) * uRange;                    // 획 가장자리까지 (안쪽이 -)
      if (sd > 6. * uS) continue;
      float e = -sd + ns * 1.5 * uS;                           // 결정에 걸려 들쭉날쭉한 가장자리
      float cov = old < 0. ? 0. : smoothstep(.1, .5, peakB) * bFront(rnB, old, jagB) * smoothstep(.1, 1.1, old);   // 김이 닿아 짙어지는 만큼 덮인다
      float c = smoothstep(-.7 * uS, .7 * uS, e) * (1. - cov);
      if (c > clr) { clr = c; nrm = vec2(Sx[k] - S[k], Sy[k] - S[k]); sdc = sd; }
      rim = max(rim, exp(-pow((sd - 1.3 * uS) / (1.2 * uS), 2.)) * (1. - cov) * (.45 + .8 * ns2));   // 밀려 쌓인 성에 (고르지 않게)
      wet = max(wet, c * exp(-age / 30.) * exp(-max(e, 0.) / (2.2 * uS)));
    }
  }
  // 닦은 자리에도 물기가 얇게 남아 손가락 결을 따라 줄진다 (등불을 받아 검은 구멍이 아니라 젖은 유리로 보인다)
  float smear = clr * (.018 + .03 * vnoise(vec2(sdc / (.6 * uS) + vnoise(fc / (30. * uS)) * 3., 5.)));
  T = T * (1. - clr) + rim * .65 * (1. - clr) + smear;
  float Tf = fog * .45 * (1. - clr);                           // 김 (손가락이 지나간 자리는 김도 닦였다)
  float Ta = T + Tf;

  // 등불: 방 안, 창 아래 오른쪽. 그 둘레 성에는 따뜻하게 빛나고 먼 곳은 하늘빛을 받아 푸르스름하다. 결정 줄기는 등불 쪽 면이 밝다
  vec2 toL = (uLamp - uv) * vec2(uRes.x / uRes.y, 1.);
  float dl = length(toL);
  float lampI = 1. / pow(1. + dl * dl / .22, 1.5);
  float rx = texture(uFrost, uv + vec2(1. / uRes.x, 0.)).r - ridge, ry = texture(uFrost, uv + vec2(0., 1. / uRes.y)).r - ridge;
  vec3 n = normalize(vec3(-rx * 5., -ry * 5., 1.));
  vec3 L = normalize(vec3(toL, .5));
  float ndl = max(dot(n, L), 0.);
  // amb: 방 안 벽·천장에서 돌아온 빛. 성에가 이것을 받아 1차처럼 회색 우윳빛으로 보인다 (닦은 획은 어두운 창밖)
  vec3 lampC = vec3(1., .74, .5), amb = vec3(.012, .017, .027) + .05 * vec3(.92, 1., 1.08);

  // 창밖 (사진): 그대로 지나는 몫과, 성에·김에 흩어져 번진 몫. 결정은 바깥을 살짝 굴절한다
  vec2 ip = uv * uMap.xy + uMap.zw + (vec2(rx, -ry) * .006 + nrm * wet * .015) * uMap.xy;
  float tau = exp(-3.2 * Ta);
  vec3 col = vec3(0.);
  if (tau > .01) {
    vec3 c0 = texture(uPhoto, ip).rgb;
    vec3 hp = max(c0 - textureLod(uPyr, ip, 1.).rgb, 0.);                  // 작은 밝은 점 = 별
    float sm = skyM(ip) * smoothstep(uStar.x, uStar.y, dot(hp, vec3(.3, .5, .2)));
    float tw = twinkle(ip * uPhoto0 / 7.);
    // 그대로 지나는 몫도 성에가 끼면 번진다: 두께 T 에서 반지름 약 4.2·2^(2.5T) px — 1차(바깥을 1/3 해상도로 그려 mip .5+2.5T)와
    // 같은 흐림. 그래야 닦은 획만 또렷한 창이 되어 글씨가 읽힌다. 위쪽 옅은 막(T<0.1)과 닦은 자리는 또렷하게 둔다 (별이 반짝이게)
    float rd = 4.24 * exp2(2.5 * Ta) * smoothstep(.1, .3, Ta);
    vec3 sharp = Ta < .01 ? c0 : rd > 1.8 ? blurAt(ip, log2(rd / 1.8)) : mix(c0, bsp(0., ip), max(smoothstep(0., .25, Ta), rd / 1.8));
    sharp += hp * sm * (tw - .5) * 2. * uStar.z * (1. - smoothstep(.05, .3, Ta)) * (1. - smoothstep(.6, 2., rd)) * uMotion;   // 별이 반짝인다 (번진 곳은 빼고)
    sharp += aurL(sharp, textureLod(uPyr, ip, 2.).rgb, ip) * (aurMod(ip, 1.) * aurHue() - 1.) * uMotion;
    col += sharp * tau;
  }
  if (tau < .99) {
    vec3 sc = blurAt(ip, log2(15.8 * exp2(5. * Ta) / 1.8));          // 두꺼울수록 넓게 번진다 (1차와 같은 폭: 15.8·2^(5T) px)
    sc += aurL(sc, sc, ip) * (aurMod(ip, 0.) * aurHue() - 1.) * uMotion;
    col += sc * (1. - tau) * .62;                              // 성에는 흩어진 바깥 빛의 6할쯤만 넘긴다 (나머지는 밖으로 되돌아간다)
  }
  col *= uGain;
  float scat = 1. - exp(-2.6 * Ta);
  col += (lampC * lampI * 1.2 * (.85 + .3 * grain) + amb) * scat;
  col += (lampC * lampI * .04 + vec3(.0015, .002, .003)) * (1. - scat);   // 맨유리에 비친 방 안 (등불 쪽이 조금 밝다)
  float facet = hash12(floor(fc / (2.5 * uS)) + 3.7);                     // 결정 면마다 빛을 받는 정도가 다르다
  col += (lampC * lampI * (.3 + .9 * ndl) + amb * 1.5) * ridge * (.45 + .9 * facet * facet);   // 결정 줄기는 빛을 더 많이 흩뜨린다
  col += (lampC * lampI * .15 + vec3(.012, .015, .02)) * Tf * (.85 + .3 * vnoise(fc / (1.2 * uS) + 5.));   // 김은 고운 물방울이라 더 희고 고르다

  // 반짝임: 결정 면 몇 개가 등불·하늘을 정확히 비춘다
  vec2 cell = floor(fc / (6. * uS));
  float h = hash12(cell + .37);
  if (h > .8) {
    vec2 pos = (cell + .15 + .7 * vec2(hash12(cell + 1.7), hash12(cell + 5.3))) * 6. * uS;
    float d2 = dot(fc - pos, fc - pos) / (uS * uS);
    col += (lampC * lampI * 3.5 + vec3(.06, .08, .12)) * pow(hash12(cell + 9.1), 7.) * exp(-d2 / .5) * smoothstep(.12, .45, T);
  }
  // 갓 지운 자리의 물기: 가장자리 물이 등불을 비춘다
  if (wet > .01) {
    vec2 g = normalize(nrm + 1e-6);
    float spec = pow(max(dot(-g, normalize(toL)), 0.), 6.);
    col += lampC * lampI * wet * spec * .9;
  }

  if (uView == 1) col = texture(uPhoto, uv * uMap.xy + uMap.zw).rgb * uGain;
  if (uView == 2) col = vec3(Ta * .5, ridge, film);
  col = mix(col, .65 + .35 * (1. - exp(-(col - .65) / .35)), step(.65, col));   // 밝은 데만 부드럽게 눌러 사진은 그대로
  col = mix(col * 12.92, 1.055 * pow(max(col, 0.), vec3(1. / 2.4)) - .055, step(.0031308, col));
  o = vec4(col + (hash12(fc + fract(uTime)) - .5) / 255., 1.);
}`;

  // ---------------------------------------------------------------------------
  // WebGL 준비·해제
  // ---------------------------------------------------------------------------
  let gl = null, cv = null, P = null, R = null, running = false, raf = 0, timer = 0, building = null, gen = 0;
  const writes = [null, null, null, null];        // 채널마다 { minute, bt(입김 ms), at(쓰기 ms), count, dur, done, bx, by, bs }

  function compile(src, type) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(frag) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(p, compile(frag, gl.FRAGMENT_SHADER));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function texture(w, h, internal, format, type, data, filter = gl.LINEAR, mips = false) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  function fbo(t) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return f;
  }

  // 사진 → 선형 텍스처(밉맵) + 가우스 피라미드. 다 되면 지금 사진과 바꿔 끼운다
  async function loadPhoto(i) {
    const my = gen;
    const ph = PHOTOS[wrap(i)];
    const img = new Image();
    img.src = ph.src;
    await img.decode();
    if (!gl || my !== gen) return;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const photo = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);

    const w0 = Math.max(1, iw >> 1), h0 = Math.max(1, ih >> 1), levels = 7;
    const pyr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, pyr);
    gl.texStorage2D(gl.TEXTURE_2D, levels, R.half ? gl.RGBA16F : gl.RGBA8, w0, h0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.useProgram(P.down.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(P.down.u.uSrc, 0);
    for (let k = 0; k < levels; k++) {
      const sw = k ? Math.max(1, w0 >> (k - 1)) : iw, sh = k ? Math.max(1, h0 >> (k - 1)) : ih;
      if (k) {                                                 // 바로 아래 단만 읽게 (같은 텍스처의 다른 단에 쓴다)
        gl.bindTexture(gl.TEXTURE_2D, pyr);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, k - 1);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, k - 1);
      } else gl.bindTexture(gl.TEXTURE_2D, photo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pyr, k);
      gl.viewport(0, 0, Math.max(1, w0 >> k), Math.max(1, h0 >> k));
      gl.uniform2f(P.down.u.uSrcSize, sw, sh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindTexture(gl.TEXTURE_2D, pyr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels - 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);

    // 화면을 꽉 채우게 (남는 쪽은 focus 를 중심으로 잘라 낸다)
    const As = R.W / R.H, Ai = iw / ih;
    const sx = As > Ai ? 1 : As / Ai, sy = As > Ai ? Ai / As : 1;
    const fx = Math.min(1 - sx / 2, Math.max(sx / 2, ph.focus[0])), fy = Math.min(1 - sy / 2, Math.max(sy / 2, ph.focus[1]));
    if (R.photo) { gl.deleteTexture(R.photo); gl.deleteTexture(R.pyr); }
    Object.assign(R, { photo, pyr, ph, iw, ih, w0, h0, levels, map: [sx, sy, fx - sx / 2, fy - sy / 2], photoIdx: wrap(i) });
  }

  async function setup() {
    const my = ++gen;
    cv = document.createElement('canvas');
    scene.append(cv);
    const dpr = devicePixelRatio || 1;
    const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    cv.width = W; cv.height = H;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('webgl2 없음');
    const half = !!gl.getExtension('EXT_color_buffer_float');
    P = { down: program(DOWN), write: program(WRITE), comp: program(COMPOSE) };
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const day = new Date(now()); const seed = day.getFullYear() * 400 + day.getMonth() * 32 + day.getDate();
    const t0 = performance.now();
    const frost = makeFrost(W, H, seed);
    const genMs = Math.round(performance.now() - t0);
    const gh = Math.round(GLYPH_H * H);
    const rw = Math.round(gh * 4.8), rh = Math.round(gh * 2.1);
    R = {
      W, H, gh, rw, rh, genMs, half,
      rect: [Math.round(W / 2 - rw / 2), Math.round(H / 2 - rh / 2), rw, rh],
      range: Math.max(10, 18 * H / 1800),
      frost: texture(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, frost, gl.LINEAR, true),
      write: texture(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null),
      seg: texture(4096, 4, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST),
      vb,
    };
    R.writeF = fbo(R.write);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.writeF);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    writes.fill(null);
    const t1 = performance.now();
    await loadPhoto(photoIdx);
    if (my !== gen || !gl) throw new Error('stale');
    R.photoMs = Math.round(performance.now() - t1);
  }

  function teardown() {
    gen++;
    if (!gl) return;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    gl = cv = P = R = null;
    writes.fill(null);
  }

  // ---------------------------------------------------------------------------
  // 글씨 관리: 분마다 채널 하나 (분 % 4). 켜거나 다시 보일 때는 지난 세 분의 글씨를 이미 쓴(그리고 덮인) 것으로 채운다
  // ---------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  function place(ch, minute, bt) {
    const d = new Date(minute * 60000);
    const text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const { segs, dur } = writeTime(text, R.rw, R.rh, R.gh, minute * 7 + 3);
    const data = new Float32Array(4096 * 4);
    segs.slice(0, 2048).forEach((s, i) => { data.set(s.slice(0, 4), i * 8); data.set(s.slice(4), i * 8 + 4); });
    gl.bindTexture(gl.TEXTURE_2D, R.seg);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, ch, 4096, 1, gl.RGBA, gl.FLOAT, data);
    const r = rng(minute * 13 + 5);
    writes[ch] = {
      minute, bt, at: bt + LEAD * 1000, count: Math.min(2048, segs.length), dur, done: false,
      bx: R.W / 2 + (r() - 0.5) * 0.3 * R.gh, by: R.H / 2 + (r() - 0.5) * 0.2 * R.gh, bs: (minute % 97) * 1.37,
    };
  }
  function updateWrites(t) {
    const m = Math.floor(t / 60000);
    for (let i = 3; i >= 0; i--) {
      const mm = m - i, ch = ((mm % 4) + 4) % 4;
      if (writes[ch]?.minute === mm) continue;
      // 지금 분: 분이 막 바뀌었으면 그 순간에, 아니면(켜거나 다시 보였을 때) 지금 입김을 불고 쓴다. 지난 분들은 그 분이 시작할 때
      place(ch, mm, i === 0 && t - mm * 60000 >= 1500 ? t : mm * 60000);
    }
  }
  function drawWrites(t) {
    let animating = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.writeF);
    gl.viewport(0, 0, R.rw, R.rh);
    gl.useProgram(P.write.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.seg);
    gl.uniform1i(P.write.u.uSeg, 0);
    gl.uniform2f(P.write.u.uSize, R.rw, R.rh);
    gl.uniform1f(P.write.u.uRange, R.range);
    for (let ch = 0; ch < 4; ch++) {
      const w = writes[ch];
      if (!w || w.done) continue;
      const el = (t - w.at) / 1000;
      gl.colorMask(ch === 0, ch === 1, ch === 2, ch === 3);
      gl.uniform1i(P.write.u.uRow, ch);
      gl.uniform1i(P.write.u.uCount, w.count);
      gl.uniform1f(P.write.u.uNow, Math.max(0, el));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (el > w.dur + 0.05) w.done = true; else animating = true;
    }
    gl.colorMask(true, true, true, true);
    return animating;
  }

  // 오로라 세기: 자정 무렵 가장 세고 한낮에 약하다. 20분 남짓한 주기로 천천히 숨 쉰다.
  // 색은 몇 시간에 걸쳐 푸른 초록 ↔ 노란 초록으로 바뀐다
  function sky(t) {
    const d = new Date(t);
    const hour = q.get('hour') != null ? +q.get('hour') : d.getHours() + d.getMinutes() / 60;
    const night = 0.5 + 0.5 * Math.cos((2 * Math.PI * (hour - 23.5)) / 24);
    const breathe = 0.9 + 0.1 * Math.sin(t / 1000 / 1300 * 2 * Math.PI) * Math.sin(t / 1000 / 470 * 2 * Math.PI + 1);
    const hrs = t / 3.6e6;
    return { act: (0.9 + 0.2 * night) * breathe,             // 사진 속 오로라가 기준: 낮에도 크게 흐리지 않는다 (낮 0.72~0.9, 자정 0.88~1.1)
             hue: 0.5 + 0.5 * Math.sin(2 * Math.PI * hrs / 9.1 + 2.3) };
  }

  function render() {
    if (!gl || !R || !R.photo) return false;
    const t = now();
    updateWrites(t);
    let animating = drawWrites(t);
    const { act, hue } = sky(t);
    const ph = R.ph;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, R.W, R.H);
    gl.useProgram(P.comp.p);
    const uc = P.comp.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.frost); gl.uniform1i(uc.uFrost, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, R.photo); gl.uniform1i(uc.uPhoto, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, R.pyr); gl.uniform1i(uc.uPyr, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, R.write); gl.uniform1i(uc.uWrite, 3);
    gl.uniform2f(uc.uRes, R.W, R.H);
    gl.uniform2f(uc.uLamp, 0.68, 1.22);
    gl.uniform2f(uc.uPyr0, R.w0, R.h0);
    gl.uniform2f(uc.uPhoto0, R.iw, R.ih);
    gl.uniform1f(uc.uMaxLod, R.levels - 1);
    gl.uniform4f(uc.uMap, ...R.map);
    gl.uniform4f(uc.uAur, ...ph.aur);
    gl.uniform3f(uc.uAurC, ...ph.aurC);
    gl.uniform3f(uc.uAurH, ...ph.aurH);
    gl.uniform4f(uc.uSky, ph.horizon, 0, 0, 0);
    gl.uniform4f(uc.uStar, ...ph.star, 0);
    const ex = [...ph.still, [2, 2, 2, 2], [2, 2, 2, 2], [2, 2, 2, 2]];
    gl.uniform4f(uc.uEx0, ...ex[0]); gl.uniform4f(uc.uEx1, ...ex[1]); gl.uniform4f(uc.uEx2, ...ex[2]);
    gl.uniform1f(uc.uGain, ph.gain);
    gl.uniform1f(uc.uAct, act);
    gl.uniform1f(uc.uHue, hue);
    gl.uniform1f(uc.uMotion, look.motion ? 1 : 0);
    const d0 = new Date(t), mid = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime();
    const next = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1).getTime(), toNext = (next - t) / 1000;
    gl.uniform1f(uc.uTime, (t - mid) / 1000);                // 자정부터 지난 초 (정수 해시라 하루치도 정밀하다)
    gl.uniform1f(uc.uTimeB, -toNext);                        // 다음 날 0시 기준으로 본 지금
    gl.uniform1f(uc.uBlend, toNext < 20 ? 1 - toNext / 20 : 0);
    gl.uniform4f(uc.uRect, ...R.rect);
    const ages = writes.map((w) => (w ? Math.max(0, (t - w.at) / 1000) : -1)).map((a) => (a > 1500 ? -1 : a));
    gl.uniform4f(uc.uAge, ...ages);
    // 다음 분 입김이 서리기 시작한 뒤로 지난 초 (아직이면 -1)
    const olds = writes.map((w) => {
      const nx = w && writes.find((x) => x && x.minute === w.minute + 1);
      return nx && t >= nx.bt ? (t - nx.bt) / 1000 : -1;
    });
    gl.uniform4f(uc.uOld, ...olds);
    // 가장 최근 입김
    const last = writes.reduce((a, w) => (w && (!a || w.minute > a.minute) ? w : a), null);
    const bAge = last ? (t - last.bt) / 1000 : -1;
    gl.uniform4f(uc.uBreath, last ? last.bx : R.W / 2, last ? last.by : R.H / 2, bAge, last ? last.bs : 0);
    gl.uniform2f(uc.uBRad, BREATH[0] * R.gh, BREATH[1] * R.gh);
    if (bAge >= 0 && bAge < 12) animating = true;            // 김이 서리고 걷히는 동안은 부드럽게
    gl.uniform1f(uc.uRange, R.range);
    gl.uniform1f(uc.uS, R.H / 1800);
    gl.uniform1i(uc.uView, { out: 1, frost: 2 }[q.get('view')] || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    return animating;
  }

  function loop() {
    raf = 0;
    if (!running) return;
    const animating = render();
    if (animating) raf = requestAnimationFrame(loop);
    else timer = setTimeout(() => { timer = 0; if (running) raf = requestAnimationFrame(loop); }, 1000 / (look.motion ? FPS : 1));   // 움직임을 끄면 1초에 한 번만 (분 바뀜 확인)
  }
  function start() {
    if (running) return;
    running = true;
    if (gl && R?.photo) { loop(); return; }
    if (building) return;
    building = (gl ? loadPhoto(photoIdx) : setup())
      .then(() => { building = null; if (R && R.photoIdx !== photoIdx) loadPhoto(photoIdx).catch((e) => console.error('frost:', e)); if (running) loop(); })   // 짓는 동안 설정이 사진을 바꿨으면
      .catch((e) => { building = null; if (e?.message !== 'stale') console.error('frost:', e); running = false; teardown(); });
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(timer);
    raf = timer = 0;
  }
  let releaseTimer = 0;
  function sync() {
    clearTimeout(releaseTimer);
    if (!active()) { stop(); releaseTimer = setTimeout(() => { if (!active()) teardown(); }, 1200); return; }
    if (paused()) stop(); else start();
  }
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => {
    if (!gl) return;
    const dpr = devicePixelRatio || 1;
    if (Math.round(innerWidth * dpr) === R.W && Math.round(innerHeight * dpr) === R.H) return;   // 크기가 그대로면 그대로 둔다
    const was = running; stop(); teardown(); if (was || active()) sync();
  });
  // 잠금을 풀 때마다 다음 사진으로 (다른 테마일 때도 순서는 넘긴다)
  function nextPhoto(step = 1) {
    if (look.photo !== 'cycle') return;                      // 한 장 고정이면 그대로
    photoIdx = wrap(photoIdx + step);
    try { localStorage.setItem('frost.photo', String(photoIdx)); } catch {}
    if (gl && R?.photo && !building) loadPhoto(photoIdx).catch((e) => console.error('frost:', e));
  }
  window.__TAURI__?.event?.listen('unlock', () => nextPhoto());
  // 설정에서 바꾸면 바로: 사진은 그 자리에서 바꾸고, 글씨체를 바꾸면 지금 시각을 입김 불고 새 글씨체로 다시 쓴다
  function setLook(l) {
    const prev = look;
    look = { ...LOOK0, ...(l || {}) };
    const want = q.get('photo') != null ? photoIdx : look.photo === 'cycle' ? (prev.photo === 'cycle' ? photoIdx : storedIdx()) : wrap(+look.photo);
    if (want !== photoIdx) { photoIdx = want; if (gl && R?.photo && !building) loadPhoto(photoIdx).catch((e) => console.error('frost:', e)); }
    if (prev.hand !== look.hand && gl && R) writes.fill(null);
    if (running && !raf) { clearTimeout(timer); timer = 0; raf = requestAnimationFrame(loop); }
  }
  window.__TAURI__?.core?.invoke('get_config').then((c) => setLook(c?.looks?.frost)).catch(() => {});
  window.__TAURI__?.event?.listen('theme-look', (e) => setLook(e.payload?.frost));
  sync();

  // 시험용: 정해진 시각으로 한 장 그리기, 사진 넘기기
  window.__frost = {
    at(ms) { clockOffset = ms - Date.now(); writes.fill(null); },
    frame() { return render(); },
    next: () => nextPhoto(),
    look: (l) => setLook(l),
    info: () => R && { W: R.W, H: R.H, genMs: R.genMs, photoMs: R.photoMs, rect: R.rect, gh: R.gh, photo: R.photoIdx, look: { ...look }, iw: R.iw, ih: R.ih, ready: !!R.photo },
  };
})();

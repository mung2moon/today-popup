// Frost: 북극 연구기지 창문 (2026-11-07). 성에 낀 유리 너머 극야의 하늘·별·오로라·설원,
// 가운데 성에 위에 손가락으로 쓴 지금 시각. 1분마다 새로 쓰고, 이전 글씨는 김이 서리며 가장자리부터 다시 언다.
//
// 그리는 차례 (WebGL2):
//   1. 바깥: 화면의 1/3 해상도. 하늘·별은 방향으로, 오로라는 접힌 커튼 세 장과 시선이 만나는 곳을 모두 찾아 그린다.
//      밉맵을 만들어 성에 두께만큼 흐리게 읽는다
//   2. 글씨: 시각이 바뀔 때만. 획(선분 + 굵기 + 지나간 시각)으로 거리장을 만든다. 채널 넷 = 지금 글씨와 이전 글씨 셋
//   3. 합성: 성에 두께 → 바깥이 비치는 정도·흐림, 방 안 등불이 성에를 비춘다. 지운 획으로는 바깥이 또렷하다
// 성에 무늬는 그날 날짜로 씨앗을 정해 켤 때 한 번 만든다 (가장자리에서 자란 고사리 무늬 + 고른 막. 날마다 다르다).
// 테마가 frost 일 때만 돌고, 바탕화면이 덮이면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다.
// 미리보기: wall.html?theme=frost&at=23:43:05 (그 시각으로), &hour=12 (하늘만 그 시간대로)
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

  const FPS = 10;                 // 오로라·김 서림은 느려서 이 정도면 충분하다. 글씨를 쓰는 동안만 화면 주기로
  const OUT_DIV = 3;              // 바깥은 화면의 1/3 해상도 (대부분 성에에 가려 흐리게 보인다)
  const GLYPH_H = 0.05;           // 글씨 높이: 화면 높이의 5%
  const HALF_W = 0.088;           // 손가락 굵기의 반 (글씨 높이 대비)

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

  // ---------------------------------------------------------------------------
  // 성에 무늬: R = 결정 줄기(고사리 무늬·서리꽃), G = 성에 막 두께
  // ---------------------------------------------------------------------------
  function makeFrost(W, H, seed) {
    const rnd = rng(seed);
    const s = H / 1800;                          // 1800px 높이 화면 기준 크기
    const aspect = W / H;

    // 1) 막 두께 (낮은 해상도로 계산해 늘린다): 가운데는 얇고 고르게, 가장자리·아래로 갈수록 두껍게
    const fw = 288, fh = Math.max(2, Math.round(fw / aspect));
    const film = new Float32Array(fw * fh), bound = new Float32Array(fw);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const u = x / (fw - 1), v = y / (fh - 1);
      const warp = (fbm(u * 3.1, v * 3.1, seed + 11) - 0.5) * 0.09;
      const dl = u * aspect + warp, dr = (1 - u) * aspect + warp, dt = v + warp * 0.7, db = 1 - v + warp;
      let edge = Math.max(Math.exp(-dl / 0.075), Math.exp(-dr / 0.075), 1.05 * Math.exp(-db / 0.13), 0.75 * Math.exp(-dt / 0.05));
      edge += 0.35 * Math.exp(-Math.hypot(Math.min(dl, dr), db) / 0.22);          // 아래 모서리는 더 두껍게
      const bnd = 0.34 + 0.1 * (fbm(u * 2.1, 0.3, seed + 31) - 0.5) * 2 + 0.04 * (fbm(u * 7, 1.1, seed + 33) - 0.5) * 2;
      const lower = Math.min(1, Math.max(0, (v - (bnd - 0.08)) / 0.2));
      let mid = 0.05 + 0.05 * fbm(u * 5, v * 5, seed + 3);
      mid += lower * lower * (3 - 2 * lower) * (0.22 + 0.08 * (fbm(u * 2.6 + 5, v * 2.6, seed + 3) - 0.5) * 2 + 0.05 * (fbm(u * 9, v * 9, seed + 7) - 0.5) * 2);
      const cz = Math.exp(-(((u - 0.5) / 0.13) ** 2 + ((v - 0.5) / 0.08) ** 2));    // 글씨 자리는 고르게 (둘레와 같은 두께로)
      mid = mid * (1 - 0.8 * cz) + 0.33 * 0.8 * cz;
      film[y * fw + x] = Math.min(1, mid + 0.42 * edge * (0.75 + 0.5 * fbm(u * 6 + 2, v * 6, seed + 5)));
      bound[x] = bnd;
    }

    // 2) 결정 줄기: 가장자리·먼지·긁힌 자국에서 자라는 나무. 줄기에서 60°로 가지, 가지에서 다시 60°로 잔가지 (얼음은 육각)
    const ridge = new Float32Array(W * H);
    const cs = Math.max(2, 2.4 * s), gw = Math.ceil(W / cs), gh = Math.ceil(H / cs);
    const occ = new Int32Array(gw * gh);
    const cell = (x, y) => Math.floor(y / cs) * gw + Math.floor(x / cs);
    const zoneR = (x, y) => (((x / W - 0.5) / 0.105) ** 2 + ((y / H - 0.5) / 0.085) ** 2) - 1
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
        const step = (depth === 0 ? 2.6 : depth === 1 ? 2.0 : 1.6) * s;
        const n = Math.max(1, Math.floor(L / step));
        const curl = (rnd() - 0.5) * (depth === 0 ? 0.012 : 0.03);
        const width = (depth === 0 ? 1.25 : depth === 1 ? 0.95 : 0.7) * Math.max(0.8, s);
        const v = bright * (depth === 0 ? 1 : depth === 1 ? 0.78 : 0.55);
        const every = depth === 0 ? 3 : 2;
        const phase = Math.floor(rnd() * every);
        for (let i = 0; i < n; i++) {
          a += curl + (rnd() - 0.5) * (depth === 0 ? 0.05 : 0.1);
          const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
          if (nx < -4 || ny < -4 || nx > W + 4 || ny > H + 4) break;
          const zr = zoneR(nx, ny);
          if (zr < 0) break;                                   // 글씨 자리에는 고사리 무늬가 들어오지 않고, 다가갈수록 옅어진다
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
              else if (bl > 3 * s) stack.push([nx, ny, ba, bl, depth + 1]);
            }
          }
          x = nx; y = ny;
        }
      }
    }
    const seeds = [];
    // 아래 가장자리: 촘촘하고 길게
    for (let x = rnd() * 20 * s; x < W; x += (14 + rnd() * 24) * s) seeds.push([x, H + 2, -Math.PI / 2 + (rnd() - 0.5) * 1.1, (60 + Math.pow(rnd(), 1.6) * 520) * s, 0.7 + rnd() * 0.3]);
    for (let k = 0; k < 140; k++) {
      const x = W * rnd(), bv = bound[Math.min(fw - 1, Math.floor(x / W * fw))], y = H * (bv + 0.04 + (1 - bv) * rnd());
      if (zoneR(x, y) < 0.3) continue;
      seeds.push([x, y, -Math.PI / 2 + (rnd() - 0.5) * 2.2, (40 + Math.pow(rnd(), 1.4) * 260) * s, 0.6 + rnd() * 0.35]);
    }
    // 양옆: 아래쪽일수록 많이
    for (const side of [0, 1]) for (let y = rnd() * 30 * s; y < H; y += (28 + rnd() * 50) * s) {
      if (rnd() > 0.35 + 0.65 * (y / H)) continue;
      seeds.push([side ? W + 2 : -2, y, (side ? Math.PI : 0) + (rnd() - 0.5) * 1.0, (90 + rnd() * 300) * s, 0.6 + rnd() * 0.35]);
    }
    // 위: 드물고 짧게
    for (let x = rnd() * 80 * s; x < W; x += (70 + rnd() * 120) * s) seeds.push([x, -2, Math.PI / 2 + (rnd() - 0.5) * 0.9, (50 + rnd() * 140) * s, 0.5 + rnd() * 0.3]);
    // 긁힌 자국: 그 줄을 따라 양쪽으로 짧은 깃털
    for (let k = 0; k < 2; k++) {
      const x0 = W * (0.1 + 0.8 * rnd()), y0 = H * (0.62 + 0.3 * rnd()), ang = (rnd() - 0.5) * 1.2, L = (220 + rnd() * 260) * s;
      for (let t = 0; t < L; t += (9 + rnd() * 8) * s) {
        const x = x0 + Math.cos(ang) * t, y = y0 + Math.sin(ang) * t;
        for (const side of [-1, 1]) if (rnd() < 0.8) seeds.push([x, y, ang + side * (Math.PI / 2 + (rnd() - 0.5) * 0.5), (18 + rnd() * 50) * s, 0.55 + rnd() * 0.3, 0.6]);
      }
    }
    // 먼지에서 핀 서리꽃: 여섯 갈래 별
    for (let k = 0; k < 22; k++) {
      const x = W * rnd(), y = H * rnd();
      if (zoneR(x, y) < 0.6) continue;
      const a0 = rnd() * Math.PI, r = (22 + rnd() * 60) * s;
      for (let j = 0; j < 6; j++) seeds.push([x, y, a0 + j * Math.PI / 3 + (rnd() - 0.5) * 0.12, r * (0.7 + 0.5 * rnd()), 0.6 + rnd() * 0.3, 0.8]);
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
    ':': { w: 0.3, s: [[dot(0.14, 0.37)], [dot(0.14, 0.8)]] },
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
  // 최소 저크 곡선의 역: 획의 몇 %를 지났을 때 시간의 몇 %인가 (처음과 끝은 느리고 가운데는 빠르다)
  const minJerk = (t) => t * t * t * (10 - 15 * t + 6 * t * t);
  const invMinJerk = (f) => { let a = 0, b = 1; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (minJerk(m) < f) a = m; else b = m; } return (a + b) / 2; };

  // 시각 글자를 선분 목록으로: [ax, ay, bx, by, wa, wb, ta, tb] (사각형 안 px, 초). 같은 분이면 같은 모양
  function writeTime(text, rectW, rectH, gh, minuteSeed) {
    const r = rng(minuteSeed);
    const hw = HALF_W * gh * (1 + (r() - 0.5) * 0.08);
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
        const lens = [0];
        for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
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

  // ---------------------------------------------------------------------------
  // 셰이더
  // ---------------------------------------------------------------------------
  const COMMON = `#version 300 es
precision highp float;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }
float noise1(float x){ float i = floor(x), f = fract(x); return mix(hash11(i), hash11(i + 1.), f * f * (3. - 2. * f)); }
float fbm1(float x){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise1(x); x = x * 2.03 + 17.1; a *= .5; } return s / .9375; }
`;
  const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

  // 바깥: 카메라는 수평에서 12° 위를 본다 (세로 시야 55°). 지평선은 화면 아래에서 30% 쯤.
  // 오로라는 동서로 걸린 커튼 세 장 (북쪽으로 170·280·550km, 밑단 높이 100km). 크게 굽이치고 잘게 접힌다.
  // 시선마다 커튼과 만나는 곳을 모두 찾아(구간을 나눠 부호가 바뀌는 곳) 그 자리의 빛을 더한다. 접혀서 옆으로 보이는 곳일수록 밝다
  const OUTSIDE = COMMON + `
uniform vec2 uRes; uniform float uAspect, uTime, uAct, uTwi, uSeed, uRed, uHue;
out vec4 o;
const float FOV = .52, PITCH = .21;
const float TU = 256. / 86400.;   // 시간은 하루에 잡음 256칸만큼 흐르고 잡음은 256칸마다 되풀이된다: 하루가 넘어가도 이음매가 없다
const vec3 RED = vec3(.9, .08, .1), PINK = vec3(1., .2, .5);
const float CZ[3] = float[3](.17, .28, .55), CA[3] = float[3](.045, .06, .1), CF[3] = float[3](7., 6., 4.), CB[3] = float[3](.6, .9, .7);

float hp(float i){ return hash11(mod(i, 256.)); }
float np(float x){ float i = floor(x), f = fract(x); return mix(hp(i), hp(i + 1.), f * f * (3. - 2. * f)); }
// 굽이: 네 겹의 잡음이 저마다 다른 빠르기·방향으로 흘러, 커튼이 옆으로 미끄러지지 않고 모양이 천천히 바뀐다
float fold(float x, float t){
  return (np(x + t) * .5 + np(x * 2. + 17. - t * 2.) * .25 + np(x * 4. + 31. + t * 3.) * .125 + np(x * 8. + 53. - t * 5.) * .0625) / .9375;
}
float cz(int k, float x, float t){ return CZ[k] + CA[k] * (fold(x * CF[k] + float(k) * 41. + uSeed, t) - .5) * 2.; }

vec3 aurora(vec3 d){
  vec3 col = vec3(0.);
  if (d.y < .02) return col;
  float t = uTime * TU, pxa = 2. * FOV / uRes.y;
  vec3 green = mix(vec3(.1, 1., .45), vec3(.32, 1., .22), uHue);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float t0 = max((CZ[k] - CA[k]) / d.z, .092 / d.y), t1 = min((CZ[k] + CA[k]) / d.z, .62 / d.y);
    if (t1 <= t0) continue;
    float dt = (t1 - t0) / 18., ta = t0, fa = d.z * t0 - cz(k, d.x * t0, t);
    for (int i = 1; i <= 18; i++) {
      float tb = t0 + dt * float(i), fb = d.z * tb - cz(k, d.x * tb, t);
      if (fa * fb <= 0. && fa != fb) {
        float tx = ta + (tb - ta) * fa / (fa - fb);
        vec3 P = d * tx;
        float x = P.x;
        float hb = .1 + .006 * (np(x * 26. + fk * 7. + t * 3.) - .5) * 2.;      // 밑단 높이
        float da = P.y - hb, pw = pxa * tx;                                      // pw: 그 거리에서 화소 하나 (밑단 계단 방지)
        float edge = smoothstep(-.0015 - pw, .0015 + pw, da);
        if (edge > 0.) {
          float cp = (cz(k, x + .002, t) - cz(k, x - .002, t)) / .004;
          float path = 1. / max(abs(d.z - cp * d.x) / sqrt(1. + cp * cp), .2);   // 막을 비스듬히 지날수록 빛이 겹친다 (최대 5배)
          float r1 = np(x * 170. + fk * 37. + t * 9.), r2 = np(x * 61. + fk * 11. - t * 4.);
          float ray = .3 + 1.4 * pow(r1 * .55 + r2 * .45, 2.);                     // 자기력선을 따라 선 빛줄기
          float hs = .02 * (.55 + 1.2 * r2);                                        // 빛줄기마다 높이가 다르다
          float h = max(da, 0.);
          float g = edge * (.82 * exp(-h / hs) + .18 * exp(-h / .08));             // 초록(산소 557.7nm): 밑단 바로 위가 가장 밝다
          float rd = smoothstep(.05, .15, h) * exp(-max(h - .15, 0.) / .12) * (.03 + .2 * uRed);   // 붉은 윗단(산소 630nm)
          float pk = edge * exp(-pow(h / .0035, 2.)) * .4 * uRed;                 // 활발할 때 밑단의 분홍(질소)
          float I = CB[k] * smoothstep(.22, .72, fold(x * 2.4 + fk * 13. + uSeed * 1.3, t * 2.)) * ray * path;
          col += I * (g * green + rd * RED + pk * PINK) * exp(-tx * .3);
        }
      }
      ta = tb; fa = fb;
    }
  }
  return col * uAct * .3;
}

vec3 stars(vec3 d){
  if (d.y < -.01) return vec3(0.);
  vec2 sp = vec2(atan(d.x, d.z), asin(clamp(d.y, -1., 1.)));
  vec3 c = vec3(0.);
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 42. : 110.;
    vec2 g = sp * sc, id = floor(g);
    float h = hash12(id + float(l) * 37.1 + uSeed);
    if (h > (l == 0 ? .74 : .72)) {
      vec2 pos = id + .2 + .6 * vec2(hash12(id + 3.1), hash12(id + 7.7));
      float dd = length((g - pos) / sc) * uRes.y / (2. * FOV);            // 화소 단위 거리
      float b = pow(hash12(id + 11.3), l == 0 ? 7. : 12.) * (l == 0 ? 2. : .8);
      float tw = .8 + .2 * sin(uTime * (1.1 + 2.3 * h) + h * 50.);
      vec3 tint = mix(vec3(1., .84, .7), vec3(.75, .86, 1.), hash12(id + 5.5));
      c += tint * b * tw * exp(-dd * dd / .45);
    }
  }
  return c * smoothstep(-.01, .12, d.y);
}

void main(){
  vec2 ndc = gl_FragCoord.xy / uRes * 2. - 1.;
  vec3 d0 = normalize(vec3(ndc.x * uAspect * FOV, ndc.y * FOV, 1.));
  float c = cos(PITCH), s = sin(PITCH);
  vec3 d = vec3(d0.x, d0.y * c + d0.z * s, -d0.y * s + d0.z * c);
  float el = asin(clamp(d.y, -1., 1.)), az = atan(d.x, d.z);

  // 하늘: 천정은 짙은 남색, 지평선 쪽은 조금 밝다. 한낮(극야의 박명)에는 지평선이 푸르고 아래가 살짝 분홍
  vec3 sky = mix(vec3(.010, .020, .045), vec3(.0022, .0045, .013), pow(smoothstep(0., 1.1, el), .55));
  sky += vec3(.002, .008, .004) * exp(-pow((el - .12) / .07, 2.));                      // 대기광
  sky += uTwi * (vec3(.045, .03, .05) * exp(-max(el, 0.) / .07) + vec3(.012, .03, .075) * exp(-max(el, 0.) / .35));
  vec3 aur = aurora(d) * (1. - .75 * uTwi);
  sky += aur + vec3(.004, .018, .009) * uAct * smoothstep(.0, .25, el) * (1. - uTwi);  // 오로라에 하늘이 옅게 물든다
  sky += stars(d) * (1. - .85 * uTwi) * .9;

  // 땅: 먼 산줄기와 눈벌판, 기지의 불빛
  float ridge = .012 + .03 * fbm1(az * 4.3 + 2. + uSeed) + .012 * fbm1(az * 17. + 1.) * smoothstep(.3, .7, fbm1(az * 2.));
  vec3 col = sky;
  if (el < ridge) {
    float k = smoothstep(ridge, ridge - .02, el);
    vec3 snowLit = vec3(.010, .017, .030) + aur * .06 + uTwi * vec3(.02, .025, .04);
    col = mix(sky * .6, snowLit * (.6 + .4 * vnoise(vec2(az * 220., el * 900.))), clamp(.55 + .45 * k, 0., 1.));
  }
  if (el < 0.) {
    float g = smoothstep(0., -.35, el);
    vec3 snow = mix(vec3(.014, .022, .038), vec3(.006, .010, .019), g) + aur * .05 + uTwi * vec3(.025, .03, .05) * (1. - g);
    snow *= .85 + .3 * vnoise(vec2(az * 60., -el * 400.));
    col = mix(col, snow, smoothstep(.0, -.004, el));
  }
  // 기지 불빛 (따뜻한 점): 방위·높이
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 L = vec2(.06 + .07 * fi + .02 * sin(fi * 3.7), -.006 - .006 * hash11(fi + 2.));
    float dd = length(vec2(az, el) - L) * uRes.y / (2. * FOV);
    float b = (.6 + .8 * hash11(fi + 5.)) * (i == 3 ? 1.6 : 1.);
    col += vec3(1., .62, .3) * b * (exp(-dd * dd / .5) * 2.2 + exp(-dd / 3.) * .05);
  }
  // 안테나 끝의 붉은 등
  { float dd = length(vec2(az, el) - vec2(.27, .045)) * uRes.y / (2. * FOV); col += vec3(1., .12, .06) * (exp(-dd * dd / .4) * 1.4 + exp(-dd / 3.) * .03); }
  o = vec4(col, 1.);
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
uniform sampler2D uFrost, uOut, uWrite;
uniform vec2 uRes, uLamp; uniform vec4 uRect, uAge, uOld; uniform float uRange, uS, uExpo; uniform int uView;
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

  // 글씨: 지운 자리(투명), 밀려 쌓인 테두리, 갓 지운 자리의 물기
  float clr = 0., rim = 0., wet = 0.;
  vec2 nrm = vec2(0.);
  vec2 lp = fc - uRect.xy;
  if (lp.x > 0. && lp.y > 0. && lp.x < uRect.z && lp.y < uRect.w) {
    vec2 wuv = vec2(lp.x / uRect.z, 1. - lp.y / uRect.w);
    vec4 S = texture(uWrite, wuv);
    vec4 Sx = texture(uWrite, wuv + vec2(1. / uRect.z, 0.)), Sy = texture(uWrite, wuv - vec2(0., 1. / uRect.w));
    float ns = vnoise(fc / (1.5 * uS)) - .5, ns2 = vnoise(fc / (5.5 * uS) + 3.);
    // 지금 글씨는 그 분 내내 또렷하다. 다음 분 글씨가 쓰이기 시작하면(old: 그 뒤로 지난 초) 금세 김이 서려 뿌옇게 되고,
    // 가장자리부터 다시 얼어 2~3분이면 닫힌다. 채널은 4분이면 다음 글씨에 넘어가니 그 전에 흔적이 사라지게
    for (int k = 0; k < 4; k++) {
      float age = uAge[k], old = uOld[k];
      if (age < 0.) continue;
      float sd = (S[k] * 2. - 1.) * uRange;                    // 획 가장자리까지 (안쪽이 -)
      if (sd > 6. * uS) continue;
      float e = -sd + ns * 1.5 * uS;                           // 결정에 걸려 들쭉날쭉한 가장자리
      float grow = 8. * uS * pow(max(old - 4., 0.) / 150., .8) * (.55 + .9 * ns2);   // 가장자리부터 다시 어는 앞선
      float c = smoothstep(grow - .7 * uS, grow + .7 * uS, e);
      float fog = max(1. - exp(-age / 420.), old < 0. ? 0. : (1. - exp(-old / 5.)) * .9);   // 지운 유리에 김이 서린다
      float ck = c * (1. - .85 * fog);
      if (ck > clr) { clr = ck; nrm = vec2(Sx[k] - S[k], Sy[k] - S[k]); }
      float scar = smoothstep(.5 * uS, -1. * uS, sd) * (old < 0. ? 1. : exp(-old / 60.));   // 다시 언 자리는 한동안 얇다
      T = mix(T, T * .5, scar);
      rim = max(rim, exp(-pow((sd - 1.3 * uS) / (1.2 * uS), 2.)) * (old < 0. ? 1. : exp(-old / 30.)) * (.45 + .8 * ns2));   // 밀려 쌓인 성에 (고르지 않게)
      wet = max(wet, c * exp(-age / 30.) * exp(-max(e, 0.) / (2.2 * uS)));
    }
  }
  T = T * (1. - clr) + rim * .65 * (1. - clr);

  // 등불: 방 안, 창 아래 오른쪽. 그 둘레 성에는 따뜻하게 빛나고 먼 곳은 하늘빛을 받아 푸르스름하다. 결정 줄기는 등불 쪽 면이 밝다
  vec2 toL = (uLamp - uv) * vec2(uRes.x / uRes.y, 1.);
  float dl = length(toL);
  float lampI = 1. / pow(1. + dl * dl / .22, 1.5);
  float rx = texture(uFrost, uv + vec2(1. / uRes.x, 0.)).r - ridge, ry = texture(uFrost, uv + vec2(0., 1. / uRes.y)).r - ridge;
  vec3 n = normalize(vec3(-rx * 5., -ry * 5., 1.));
  vec3 L = normalize(vec3(toL, .5));
  float ndl = max(dot(n, L), 0.);
  vec3 lampC = vec3(1., .74, .5), amb = vec3(.012, .017, .027);

  // 바깥 빛: 그대로 지나는 몫과 성에에 흩어져 흐려진 몫. 초점은 성에에 맞아 있어 바깥은 지운 자리로도 조금 흐리다. 결정은 바깥을 살짝 굴절한다
  float tau = exp(-3.2 * T);
  vec2 ouv = vec2(uv.x, 1. - uv.y) + nrm * wet * .02 + vec2(rx, -ry) * .01;
  vec3 sharp = textureLod(uOut, ouv, .5 + T * 2.5).rgb;
  vec3 blur = textureLod(uOut, ouv, clamp(2.4 + T * 5., 0., 7.)).rgb;
  vec3 col = sharp * tau + blur * (1. - tau) * .62;            // 성에는 흩어진 바깥 빛의 6할쯤만 넘긴다 (나머지는 밖으로 되돌아간다)
  float scat = 1. - exp(-2.6 * T);
  col += (lampC * lampI * 1.2 * (.85 + .3 * grain) + amb) * scat;
  float facet = hash12(floor(fc / (2.5 * uS)) + 3.7);                     // 결정 면마다 빛을 받는 정도가 다르다
  col += (lampC * lampI * (.3 + .9 * ndl) + amb * 1.5) * ridge * (.45 + .9 * facet * facet);   // 결정 줄기는 빛을 더 많이 흩뜨린다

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

  if (uView == 1) col = textureLod(uOut, vec2(uv.x, 1. - uv.y), 0.).rgb;
  if (uView == 2) col = vec3(T * .5, ridge, film);
  col = 1. - exp(-col * uExpo);
  col = pow(col, vec3(1. / 2.2)) + (hash12(fc + fract(uS * 7.)) - .5) / 255.;
  o = vec4(col, 1.);
}`;

  // ---------------------------------------------------------------------------
  // WebGL 준비·해제
  // ---------------------------------------------------------------------------
  let gl = null, cv = null, P = null, R = null, running = false, raf = 0, timer = 0;
  const writes = [null, null, null, null];        // 채널마다 { minute, at(ms), count, dur, done }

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

  function setup() {
    cv = document.createElement('canvas');
    scene.append(cv);
    const dpr = devicePixelRatio || 1;
    const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    cv.width = W; cv.height = H;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('webgl2 없음');
    const half = !!gl.getExtension('EXT_color_buffer_float');
    P = { out: program(OUTSIDE), write: program(WRITE), comp: program(COMPOSE) };
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const day = new Date(now()); const seed = day.getFullYear() * 400 + day.getMonth() * 32 + day.getDate();
    const t0 = performance.now();
    const frost = makeFrost(W, H, seed);
    const genMs = Math.round(performance.now() - t0);
    const ow = Math.ceil(W / OUT_DIV), oh = Math.ceil(H / OUT_DIV);
    const gh = Math.round(GLYPH_H * H);
    const rw = Math.round(gh * 4.8), rh = Math.round(gh * 2.1);
    R = {
      W, H, ow, oh, gh, rw, rh, genMs, seed: (seed % 97) * 0.731,
      rect: [Math.round(W / 2 - rw / 2), Math.round(H / 2 - rh / 2), rw, rh],
      range: Math.max(10, 14 * H / 1800),
      frost: texture(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, frost, gl.LINEAR, true),
      out: texture(ow, oh, half ? gl.RGBA16F : gl.RGBA8, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null, gl.LINEAR, true),
      write: texture(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null),
      seg: texture(4096, 4, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST),
      vb,
    };
    R.outF = fbo(R.out); R.writeF = fbo(R.write);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.writeF);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    writes.fill(null);
  }

  function teardown() {
    if (!gl) return;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    gl = cv = P = R = null;
    writes.fill(null);
  }

  // ---------------------------------------------------------------------------
  // 글씨 관리: 분마다 채널 하나 (분 % 4). 켜거나 다시 보일 때는 지난 세 분의 글씨를 이미 쓴 것으로 채운다
  // ---------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  function place(ch, minute, at) {
    const d = new Date(minute * 60000);
    const text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const { segs, dur } = writeTime(text, R.rw, R.rh, R.gh, minute * 7 + 3);
    const data = new Float32Array(4096 * 4);
    segs.slice(0, 2048).forEach((s, i) => { data.set(s.slice(0, 4), i * 8); data.set(s.slice(4), i * 8 + 4); });
    gl.bindTexture(gl.TEXTURE_2D, R.seg);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, ch, 4096, 1, gl.RGBA, gl.FLOAT, data);
    writes[ch] = { minute, at, count: Math.min(2048, segs.length), dur, done: false };
  }
  function updateWrites(t) {
    const m = Math.floor(t / 60000);
    for (let i = 3; i >= 0; i--) {
      const mm = m - i, ch = ((mm % 4) + 4) % 4;
      if (writes[ch]?.minute === mm) continue;
      // 지금 분: 분이 막 바뀌었으면 그 순간부터, 아니면(켜거나 다시 보였을 때) 지금부터 쓴다. 지난 분들은 그 분이 시작할 때 쓴 것으로
      const at = i === 0 ? (t - mm * 60000 < 1500 ? mm * 60000 : t) : mm * 60000 + 800;
      place(ch, mm, at);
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
  // 색은 몇 시간에 걸쳐 바뀐다: 푸른 초록 ↔ 노란 초록, 붉은 윗단과 분홍 밑단이 생겼다 사라진다 (미리보기: &red=0~1)
  function sky(t) {
    const d = new Date(t);
    const hour = q.get('hour') != null ? +q.get('hour') : d.getHours() + d.getMinutes() / 60;
    const night = 0.5 + 0.5 * Math.cos((2 * Math.PI * (hour - 23.5)) / 24);
    const breathe = 0.75 + 0.25 * Math.sin(t / 1000 / 1300 * 2 * Math.PI) * Math.sin(t / 1000 / 470 * 2 * Math.PI + 1);
    const twi = Math.pow(Math.max(0, Math.cos((2 * Math.PI * (hour - 12)) / 24)), 2.2);
    const hrs = t / 3.6e6;
    const red = q.get('red') != null ? +q.get('red') : Math.min(1, Math.max(0, 0.5 + 0.7 * Math.sin(2 * Math.PI * hrs / 6.4 + 1.1))) * (0.4 + 0.6 * night);
    const hue = 0.5 + 0.5 * Math.sin(2 * Math.PI * hrs / 9.1 + 2.3);
    return { act: (0.35 + 0.75 * night) * breathe, twi, red, hue };
  }

  function render() {
    if (!gl) return false;
    const t = now();
    updateWrites(t);
    const animating = drawWrites(t);
    const { act, twi, red, hue } = sky(t);
    const secs = (t / 1000) % 86400;

    gl.bindFramebuffer(gl.FRAMEBUFFER, R.outF);
    gl.viewport(0, 0, R.ow, R.oh);
    gl.useProgram(P.out.p);
    const uo = P.out.u;
    gl.uniform2f(uo.uRes, R.ow, R.oh);
    gl.uniform1f(uo.uAspect, R.W / R.H);
    gl.uniform1f(uo.uTime, secs);
    gl.uniform1f(uo.uAct, act);
    gl.uniform1f(uo.uTwi, twi);
    gl.uniform1f(uo.uSeed, R.seed);
    gl.uniform1f(uo.uRed, red);
    gl.uniform1f(uo.uHue, hue);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, R.out);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, R.W, R.H);
    gl.useProgram(P.comp.p);
    const uc = P.comp.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.frost); gl.uniform1i(uc.uFrost, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, R.out); gl.uniform1i(uc.uOut, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, R.write); gl.uniform1i(uc.uWrite, 2);
    gl.uniform2f(uc.uRes, R.W, R.H);
    gl.uniform2f(uc.uLamp, 0.68, 1.22);
    gl.uniform4f(uc.uRect, ...R.rect);
    const ages = writes.map((w) => (w ? Math.max(0, (t - w.at) / 1000) : -1)).map((a) => (a > 1500 ? -1 : a));
    gl.uniform4f(uc.uAge, ...ages);
    // 다음 분 글씨가 쓰이기 시작한 뒤로 지난 초 (아직이면 -1)
    const olds = writes.map((w) => {
      const nx = w && writes.find((x) => x && x.minute === w.minute + 1);
      return nx && t >= nx.at ? (t - nx.at) / 1000 : -1;
    });
    gl.uniform4f(uc.uOld, ...olds);
    gl.uniform1f(uc.uRange, R.range);
    gl.uniform1f(uc.uS, R.H / 1800);
    gl.uniform1f(uc.uExpo, 1.35);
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
    else timer = setTimeout(() => { timer = 0; if (running) raf = requestAnimationFrame(loop); }, 1000 / FPS);
  }
  function start() {
    if (running) return;
    try { if (!gl) setup(); } catch (e) { console.error('frost:', e); teardown(); return; }
    running = true;
    loop();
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
  sync();

  // 시험용: 정해진 시각으로 한 장 그리기
  window.__frost = {
    at(ms) { clockOffset = ms - Date.now(); writes.fill(null); },
    frame() { return render(); },
    info: () => R && { W: R.W, H: R.H, genMs: R.genMs, rect: R.rect, gh: R.gh },
  };
})();

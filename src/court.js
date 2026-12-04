// Court 테마: 코트 위에 선 숫자 조형물과 그 그림자로 시각을 보여 준다. wall.js · court-sun.js · court-cam.js 다음에 읽는다.
// 캔버스 한 장에 1분에 한 번 그린다. 바닥(실사 질감)은 화면 크기가 바뀔 때만 한 번 만들어 둔다.
// 세상 좌표: x 동쪽, y 북쪽, z 위 (미터). 원점 = 코트 가운데. 카메라는 남쪽 하늘에서 조금(CT.tilt) 기울여 내려다본다 (직교 투영 = 망원 렌즈)
// 해는 늘 낮다고 가정한다(그림자 = 높이 × 3.1). 밤에는 카메라 뒤쪽(남쪽)의 조명 하나가 그림자를 만들고, 색은 늘 황혼
(() => {
  const R = Math.PI / 180, { sin, cos, min } = Math;
  const clamp = (v, a, b) => Math.max(a, min(b, v)), mix = (a, b, t) => a + (b - a) * t;
  const mixC = (a, b, t) => a.map((v, i) => Math.round(mix(v, b[i], t)));
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  const box = document.querySelector('.scene.court');
  // 조절 값. court-tune.html(미리보기 조절판)에서 같은 이름으로 움직여 보고, 정한 값을 여기 기본값으로 옮긴다 (2026-10-24 사용자 조절값 반영)
  const CT = window.courtTune = Object.assign({
    time: null,          // 'HH:MM' 이면 그 시각으로 고정 (미리보기용)
    tilt: COURT_CAM.tilt,       // 카메라 피치 (°, 0 = 바로 위에서). 카메라 셋은 위젯 글씨와 같이 쓰므로 court-cam.js 에 둔다
    persp: COURT_CAM.persp,     // 원근: 화면 아래가 위보다 이만큼 더 크다
    margin: COURT_CAM.margin,   // 코트 둘레 여백 (코트 짧은 쪽 너비 대비)
    long: 3.4,           // 그림자 길이 = 숫자 높이 × 이것 (한낮)
    longLow: .6,         // 해가 낮을 때(아침·늦은 오후) 더 길어지는 비율
    sweep: 55,           // 하루 동안 그림자가 좌우로 기우는 최대 각도 (°)
    blur: 1.5,           // 숫자 발치 쪽 그림자 흐림 (px)
    penumbra: 4.4,       // 먼 쪽 그림자 흐림 = blur × 이것
    sharpLen: 26.5,        // 발치에서 또렷하게 남는 구간 (m)
    shadowDay: 0.68,      // 한낮 그림자 진하기
    shadowLow: 0.64,       // 해가 낮을 때 그림자 진하기
    shadowNight: 0.53,     // 밤 조명 그림자 진하기
    satDay: 0.92,        // 낮 채도 배수
    satNight: 1.48,      // 밤 채도 배수
    haze: .07,           // 옅은 공기빛
    vignette: 0.6,        // 가장자리 어둡기
    grain: 0.15,           // 필름 결
    digitH: 5.4,         // 숫자 높이 (m)
    digitDepth: .7,      // 숫자 두께 (m)
    jitter: 0.9,           // 숫자 자리마다 틀어진 정도 (0 = 완벽히 일직선)
  }, window.COURT_TUNE || {});
  let TILT = CT.tilt * R, HM = CT.digitH, DEPTH = CT.digitDepth;
  const CW = 23.77, CH = 10.97;                                    // 복식 코트
  const FPX = 100, Y0 = -CH / 2 - 4.2;                              // 숫자는 코트 남쪽 4.2m 앞 클레이 위
  const LAMP = { x: 2, y: -27, h: 9 };                              // 밤 조명: 카메라 뒤쪽 높은 기둥 하나
  const FONT = `800 ${FPX}px "Archivo Wide"`;
  let W, H, DPR, S, CX, CY;

  const P = (x, y, z) => [CX + S * x, CY - S * (y * cos(TILT) + z * sin(TILT))];
  // (u,v) → 세상 좌표가 선형이면 화면 좌표도 아핀이다. 세 점으로 행렬을 만든다
  function affine(map) {
    const o = P(...map(0, 0)), a = P(...map(1, 0)), b = P(...map(0, 1));
    return [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]];
  }
  const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
  const free = (...cs) => cs.forEach((c) => { c.close ? c.close() : (c.width = c.height = 0); });     // 큰 캔버스는 다 쓰면 바로 메모리를 돌려준다 (보관해 둔 바닥은 ImageBitmap)
  // 바닥 그림 보관 (IndexedDB 에 PNG 한 장): 바닥을 새로 만들면 화면이 1초쯤 멈추므로, 한 번 만든 것을 두었다가 다음에는 읽기만 한다
  const GROUND_VER = 1;              // 바닥 그리는 법을 바꾸면 올린다 (예전 보관본을 버린다)
  const cache = (mode, fn) => new Promise((ok) => {
    try {
      const r = indexedDB.open('court-cache', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => ok(null);
      r.onsuccess = () => {
        const tx = r.result.transaction('kv', mode), q = fn(tx.objectStore('kv'));
        tx.oncomplete = () => { r.result.close(); ok(q?.result ?? null); };
        tx.onerror = tx.onabort = () => { r.result.close(); ok(null); };
      };
    } catch { ok(null); }
  });
  const tick = () => new Promise((r) => setTimeout(r));   // 무거운 단계 사이에 화면이 한 번 그려질 틈
  function noise(w, h, lo, hi) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), d = x.createImageData(w, h);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = lo + Math.random() * (hi - lo); d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0); return c;
  }
  const grainTile = noise(256, 256, 40, 215), stoneGrain = noise(256, 256, 70, 190);
  // 기공(짙은 점)과 이 빠짐(지울 점). 화면 픽셀 크기라 DPR 에 맞춰 만든다
  function dots(n, rMin, rMax, color) {
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'), k = devicePixelRatio || 1;
    x.fillStyle = color;
    for (let i = 0; i < n; i++) { x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, (rMin + Math.random() * (rMax - rMin)) * k, 0, 7); x.fill(); }
    return c;
  }
  const pitTile = dots(70, .4, 1.1, 'rgba(60,52,46,.4)'), chipTile = dots(14, .5, 1.2, '#000');

  // --- 질감 (색을 뺀 결 지도, 평균 회색). 바닥을 만든 뒤에는 숫자용(stone)만 남기고 놓아준다 -----------
  const TEX = {};
  const loadTex = (n) => TEX[n] ? Promise.resolve() : new Promise((ok) => {
    const i = new Image(); i.onload = () => { TEX[n] = i; ok(); }; i.onerror = ok; i.src = `textures/court/${n}.jpg`;
  });
  function texFill(g, name, sizeM, alpha, op, rect, rot = 0, off = [0, 0]) {
    if (!TEX[name]) return;
    const p = g.createPattern(TEX[name], 'repeat');
    p.setTransform(new DOMMatrix().translate(off[0], off[1]).rotate(rot).scale(sizeM / TEX[name].width));
    g.globalCompositeOperation = op; g.globalAlpha = alpha; g.fillStyle = p; g.fillRect(...rect);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }

  // --- 바닥: 세상 좌표(미터, 그리기 좌표의 y 는 아래 = 남쪽)로 그린다 -------------------------------
  let ground = null;
  function buildGround() {
    const [c, g] = layer();
    g.setTransform(...affine((a, b) => [a, -b, 0]));
    const all = [-40, -40, 80, 80];
    g.fillStyle = '#b8543f'; g.fillRect(...all);
    // 클레이: 야구장 흙(3m)을 두 번 돌려 얹어 반복 무늬를 지우고, 드론으로 찍은 다진 흙(25m 한 장)으로 비질·발자국·얼룩
    // 무늬 크기가 실제보다 크면 코트가 미니어처처럼 보인다 → 흙 결은 사진보다 작게(1.6m, 11m), 다른 크기·각도로 한 번 더 겹쳐 반복을 지운다
    texFill(g, 'clay', 1.6, .9, 'overlay', all);
    texFill(g, 'clay', 2.3, .45, 'soft-light', all, 37, [1.3, .7]);
    texFill(g, 'clay_wide', 11, .36, 'overlay', all, 0, [-7, -4]);         // 두 장을 서로 다른 크기·각도로 옅게 겹쳐야 반복 격자가 안 보인다
    texFill(g, 'clay_wide', 17.3, .34, 'overlay', all, 113, [3, 5]);
    // 하드코트: 아스팔트 근접 결(2.1m) + 드론으로 찍은 포장면(30m 한 장)의 미끄럼 자국
    const court = [-CW / 2 - 1.2, -CH / 2 - 1.2, CW + 2.4, CH + 2.4];
    // 가장자리는 자로 그은 직선이 아니다: 칠이 1~3cm 씩 들쭉날쭉하고 길게 보면 살짝 물결친다
    const edge = new Path2D(), [ex, ey, ew, eh] = court, ph = Math.random() * 9;
    const wob = (t) => (Math.random() - .5) * .028 + .018 * sin(t * 1.7 + ph) + .01 * sin(t * 4.3 + ph * 2);
    let first = true;
    const run = (x0, y0, x1, y1, nx, ny) => {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(len / .12);
      for (let i = 0; i <= n; i++) {
        const t = i / n, o = wob(t * len), x = mix(x0, x1, t) + nx * o, y = mix(y0, y1, t) + ny * o;
        first ? edge.moveTo(x, y) : edge.lineTo(x, y); first = false;
      }
    };
    run(ex, ey, ex + ew, ey, 0, 1); run(ex + ew, ey, ex + ew, ey + eh, -1, 0); run(ex + ew, ey + eh, ex, ey + eh, 0, -1); run(ex, ey + eh, ex, ey, 1, 0);
    edge.closePath();
    g.save(); g.filter = `blur(${1.6 * DPR}px)`; g.strokeStyle = 'rgba(40,20,14,.35)'; g.lineWidth = .05; g.stroke(edge); g.restore();   // 이음매
    g.fillStyle = '#7ba54a'; g.fill(edge);
    g.save(); g.clip(edge);
    texFill(g, 'hard', 1.4, .9, 'overlay', court);
    texFill(g, 'hard', 2.2, .4, 'soft-light', court, 51, [.6, 1.1]);
    texFill(g, 'hard_wide', 18, .8, 'overlay', court, 90, [3, -2]);
    // 선수가 서는 자리(베이스라인 가운데)가 닳아서 밝다
    g.globalCompositeOperation = 'screen';
    for (const sx of [-1, 1]) {
      const px = sx * (CW / 2 - .6), rg = g.createRadialGradient(px, 0, 0, px, 0, 3.2);
      rg.addColorStop(0, 'rgba(205,215,165,.28)'); rg.addColorStop(1, 'rgba(205,215,165,0)');
      g.fillStyle = rg; g.fillRect(px - 4, -4, 8, 8);
    }
    g.restore();
    // 선: 흰 칠도 바닥 결을 따라 살짝 얼룩진다
    const hx = CW / 2, hy = CH / 2, sy = 4.115, sv = 6.40, lines = new Path2D();
    const L = (x1, y1, x2, y2, w = .05) => { const r = w / 2; x1 === x2 ? lines.rect(x1 - r, -Math.max(y1, y2), w, Math.abs(y2 - y1)) : lines.rect(Math.min(x1, x2), -y1 - r, Math.abs(x2 - x1), w); };
    L(-hx, -hy, hx, -hy); L(-hx, hy, hx, hy); L(-hx, -sy, hx, -sy); L(-hx, sy, hx, sy);
    L(-hx, -hy, -hx, hy, .1); L(hx, -hy, hx, hy, .1);
    L(-sv, -sy, -sv, sy); L(sv, -sy, sv, sy); L(-sv, 0, sv, 0); L(-hx, 0, -hx + .2, 0); L(hx - .2, 0, hx, 0);
    g.fillStyle = 'rgba(238,236,226,.94)'; g.fill(lines);
    // 클레이 흙이 코트 안쪽으로 흩뿌려져 있다 (가장자리에 빽빽하고 안으로 갈수록 드물게, 선 위에도)
    g.save(); g.clip(edge);
    const sides = [[ex, ey, 1, 0, 0, 1, ew], [ex + ew, ey, 0, 1, -1, 0, eh], [ex, ey + eh, 1, 0, 0, -1, ew], [ex, ey, 0, 1, 1, 0, eh]];
    for (let i = 0; i < 9000; i++) {
      const [sx0, sy0, dx, dy, nx, ny, len] = sides[i % 4], t = Math.random() * len, d = 1.1 * Math.random() ** 3.2;
      const r = .004 + Math.random() * .016 * (1 - d);
      g.fillStyle = `rgba(${170 + Math.random() * 30 | 0},${78 + Math.random() * 20 | 0},${56 + Math.random() * 14 | 0},${(.25 + Math.random() * .45) * (1 - d * .7)})`;
      g.beginPath(); g.arc(sx0 + dx * t + nx * d, sy0 + dy * t + ny * d, r, 0, 7); g.fill();
    }
    g.restore();
    g.save(); g.clip(lines); texFill(g, 'hard', 1.4, .45, 'overlay', all); texFill(g, 'hard_wide', 18, .35, 'overlay', all, 90, [3, -2]); g.restore();
    ['clay', 'hard', 'clay_wide', 'hard_wide'].forEach((n) => delete TEX[n]);
    return c;
  }

  // --- 코트 위 소품: 눕혀 둔 라켓 하나 + 공 하나 (라켓 원점 = 손잡이 끝, u = 길이 방향, v = 폭 방향, 미터) ----
  const RK = { x: -9.9, y: -.4, rot: -32 * R, h: .022 }, BALL = { x: -8.95, y: -1.45, r: .0335 };
  const rk = (() => {
    const head = new Path2D(), inner = new Path2D(), handle = new Path2D(), throat = new Path2D(), strings = new Path2D();
    const hu = .515, ra = .172, rb = .13, fw = .014;
    head.ellipse(hu, 0, ra, rb, 0, 0, 7); head.ellipse(hu, 0, ra - fw, rb - fw, 0, 0, 7);
    inner.ellipse(hu, 0, ra - fw, rb - fw, 0, 0, 7);
    handle.rect(0, -.016, .21, .032); handle.rect(0, -.019, .012, .038);
    for (const sv of [-1, 1]) { throat.moveTo(.2, sv * .014); throat.quadraticCurveTo(.3, sv * .03, hu - ra * .86, sv * rb * .55); }
    for (let v = -rb; v <= rb; v += .017) { strings.moveTo(hu - ra, v); strings.lineTo(hu + ra, v); }
    for (let u = hu - ra; u <= hu + ra; u += .017) { strings.moveTo(u, -rb); strings.lineTo(u, rb); }
    return { head, inner, handle, throat, strings };
  })();
  const rkMap = (ox, oy, z) => (a, b) => [RK.x + ox + a * cos(RK.rot) - b * sin(RK.rot), RK.y + oy + a * sin(RK.rot) + b * cos(RK.rot), z];
  function racketSolid(c, map) {   // 라켓의 단단한 부분 (틀·목·손잡이)
    c.setTransform(...affine(map));
    c.fill(rk.head, 'evenodd'); c.fill(rk.handle);
    c.lineWidth = .013; c.lineCap = 'round'; c.stroke(rk.throat);
  }
  function drawProps(c, lit) {
    c.save(); c.setTransform(...affine(rkMap(0, 0, RK.h * .6))); c.clip(rk.inner);
    c.strokeStyle = 'rgba(236,236,226,.8)'; c.lineWidth = .0024; c.stroke(rk.strings); c.restore();
    c.fillStyle = c.strokeStyle = '#272b35'; racketSolid(c, rkMap(0, 0, RK.h));
    c.setTransform(...affine(rkMap(0, 0, RK.h)));
    c.fillStyle = '#ebe7dc'; c.fillRect(.014, -.016, .19, .032);                        // 흰 그립
    c.strokeStyle = 'rgba(120,115,105,.5)'; c.lineWidth = .002; c.beginPath();
    for (let u = .03; u < .2; u += .022) { c.moveTo(u, -.016); c.lineTo(u + .012, .016); } c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = .004; c.beginPath(); c.ellipse(.515, 0, .168, .126, 0, Math.PI * .9, Math.PI * 1.6); c.stroke();
    // 공: 빛이 오는 쪽이 밝은 펠트 공 + 흰 솔기
    c.setTransform(1, 0, 0, 1, 0, 0);
    const [bx, by] = P(BALL.x, BALL.y, BALL.r), br = BALL.r * S;
    const bg = c.createRadialGradient(bx + lit[0] * br * .45, by - lit[1] * br * .45, br * .1, bx, by, br * 1.05);
    bg.addColorStop(0, '#f3fa7a'); bg.addColorStop(.6, '#d6e23a'); bg.addColorStop(1, '#8e9a1e');
    c.fillStyle = bg; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill();
    c.strokeStyle = 'rgba(255,255,250,.85)'; c.lineWidth = br * .14; c.beginPath(); c.arc(bx - br * .9, by - br * .2, br * .75, -.9, .9); c.stroke();
  }
  // 그림자 층에 소품 그림자를 그리고, 소품 자체가 놓인 자리는 지운다 (자기 그림자가 자기를 덮지 않게)
  function propShadows(s, off) {
    const [ox, oy] = off(RK.x, RK.y, RK.h);
    racketSolid(s, rkMap(ox, oy, 0));
    s.save(); s.setTransform(...affine(rkMap(ox * .8, oy * .8, 0))); s.clip(rk.inner);
    s.globalAlpha = .3; s.lineWidth = .003; s.stroke(rk.strings); s.restore(); s.globalAlpha = 1;
    // 공의 그림자: 빛 방향으로 늘어난 타원, 공이 바닥에 닿은 점에서 시작
    const o = off(BALL.x, BALL.y, BALL.r), L = Math.hypot(o[0], o[1]) / BALL.r, dx = o[0] / (L * BALL.r), dy = o[1] / (L * BALL.r);
    const maj = BALL.r * Math.sqrt(1 + L * L), cx = BALL.x + o[0], cy = BALL.y + o[1];
    s.setTransform(...affine((a, b) => [cx + a * maj * dx - b * BALL.r * dy, cy + a * maj * dy + b * BALL.r * dx, 0]));
    s.beginPath(); s.arc(0, 0, 1, 0, 7); s.fill();
    s.globalCompositeOperation = 'destination-out';
    racketSolid(s, rkMap(0, 0, RK.h));
    s.setTransform(1, 0, 0, 1, 0, 0); const [bx, by] = P(BALL.x, BALL.y, BALL.r);
    s.beginPath(); s.arc(bx, by, BALL.r * S, 0, 7); s.fill();
    s.globalCompositeOperation = 'source-over';
  }

  // --- 한 장 그리기 ----------------------------------------------------------------------------
  async function render(now) {   // 무거운 단계 사이마다 한 번씩 쉬어(tick) 화면이 길게 멈추지 않게 한다
    const sun = courtSun(now), { dayK, golden } = sun, nightK = 1 - dayK, dev = sun.dev * CT.sweep / 55;
    HM = CT.digitH; DEPTH = CT.digitDepth;
    // 해 그림자는 해가 낮아질수록(아침·늦은 오후) 길어지고, 일몰 직전까지 진하게 남는다. 조명 그림자는 해 그림자가 거의 사라진 뒤에 나타난다
    const LONG = CT.long * (1 + CT.longLow * golden);
    const sunVis = clamp(dayK / .35, 0, 1), lampVis = clamp((.45 - dayK) / .45, 0, 1);
    const sx = sin(dev), sy = cos(dev);
    const [cv, ctx] = layer();
    const fnt = (c) => { c.font = FONT; c.fontStretch = 'semi-condensed'; c.textBaseline = 'alphabetic'; };
    fnt(ctx);
    // 글자 배치. 둥근 숫자는 기준선 아래로 살짝 내려가므로(오버슈트) 글자 맨 아래를 바닥에 맞춘다 (desc)
    const str = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const cap = ctx.measureText('0').actualBoundingBoxAscent, m = HM / cap, track = 8;
    const glyphs = []; let u = 0;
    for (const ch of str) { const mt = ctx.measureText(ch); glyphs.push({ ch, u, w: mt.width, desc: mt.actualBoundingBoxDescent }); u += mt.width + track; }
    const total = (u - track) * m;
    // 다섯 자리는 손으로 세운 조각이라 아주 조금씩 다르다: 돌아간 각도(°), 앞뒤 위치(m), 표면 밝기. 자리마다 고정이라 분이 바뀌어도 그대로
    const SLOT = [[-.6, .05, 1], [.45, -.035, .97], [-.2, .02, 1.02], [.7, -.06, .98], [-.4, .04, 1.01]];
    glyphs.forEach((g, i) => {
      g.x0 = -total / 2 + g.u * m; g.xc = g.x0 + g.w * m / 2;
      [g.rot, g.dy, g.br] = SLOT[i]; g.rot *= R * CT.jitter; g.dy *= CT.jitter;
    });
    // 글자 안 한 점(가로 um 미터, 두께 쪽 d 미터) → 바닥 위치. 글자 가운데를 축으로 돌린다
    const at = (g, um, d) => {
      const du = um - g.w * m / 2;
      return [g.xc + du * cos(g.rot) - d * sin(g.rot), Y0 + g.dy + du * sin(g.rot) + d * cos(g.rot)];
    };

    // 1) 바닥과 소품
    ctx.drawImage(ground, 0, 0);
    drawProps(ctx, dayK > .5 ? [-sx, -sy] : [0, -1]);

    await tick();
    // 2) 그림자: 한 장에 모아 그린 뒤(겹친 곳이 두 번 어두워지지 않게) 곱하기로 얹는다
    let off;   // (x, y, 높이) → 그 점의 그림자가 바닥에서 밀려나는 양
    const shadow = (mapFor, color, alpha, blur) => {
      const [sc, s] = layer(); fnt(s); s.fillStyle = s.strokeStyle = '#000';
      for (const g of glyphs) for (let i = 0; i <= 8; i++) { s.setTransform(...affine(mapFor(g, DEPTH * i / 8))); s.fillText(g.ch, 0, -g.desc); }
      // 네트 (그물이라 빛이 대부분 통과한다: 옅은 띠 + 위 줄과 기둥만 진하게)
      s.setTransform(1, 0, 0, 1, 0, 0);
      const ny = CH / 2 + .9, mid = (y) => mix(.914, 1.07, Math.abs(y) / ny);
      const top = (y) => { const o = off(0, y, mid(y)); return P(o[0], y + o[1], 0); };
      s.globalAlpha = .12; s.beginPath(); s.moveTo(...P(0, -ny, 0)); for (let y = -ny; y <= ny + .01; y += ny / 8) s.lineTo(...top(y)); s.lineTo(...P(0, ny, 0)); s.fill();
      s.globalAlpha = 1; s.lineWidth = 2.6 * DPR; s.beginPath(); for (let y = -ny; y <= ny + .01; y += ny / 8) s.lineTo(...top(y)); s.stroke();
      for (const y of [-ny, ny]) { s.beginPath(); s.moveTo(...P(0, y, 0)); s.lineTo(...top(y)); s.lineWidth = 3.4 * DPR; s.stroke(); }
      s.globalCompositeOperation = 'source-in'; s.fillStyle = color; s.fillRect(0, 0, W, H);
      // 반그림자: 숫자 발치는 또렷하고 멀어질수록 퍼진다. 크게 흐린 판 위에, 발치 쪽만 남긴 또렷한 판을 겹쳐 한 장으로 만든 뒤 곱한다
      const [mc2, m2] = layer(); m2.filter = `blur(${blur * CT.penumbra * DPR}px)`; m2.drawImage(sc, 0, 0); m2.filter = 'none';
      const [tc, t] = layer(); t.filter = `blur(${blur * DPR}px)`; t.drawImage(sc, 0, 0); t.filter = 'none';
      const baseY = P(0, Y0, 0)[1], fade = t.createLinearGradient(0, baseY, 0, baseY - CT.sharpLen * S);
      fade.addColorStop(0, '#000'); fade.addColorStop(.45, 'rgba(0,0,0,.85)'); fade.addColorStop(1, 'rgba(0,0,0,.25)');
      t.globalCompositeOperation = 'destination-in'; t.fillStyle = fade; t.fillRect(0, 0, W, H);
      m2.drawImage(tc, 0, 0); free(tc);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = alpha;
      ctx.drawImage(mc2, 0, 0); free(mc2);
      // 작은 소품의 그림자는 덜 흐리게
      s.setTransform(1, 0, 0, 1, 0, 0); s.globalCompositeOperation = 'source-over'; s.clearRect(0, 0, W, H);
      propShadows(s, off);
      s.setTransform(1, 0, 0, 1, 0, 0); s.globalCompositeOperation = 'source-in'; s.fillStyle = color; s.fillRect(0, 0, W, H);
      ctx.filter = `blur(${.5 * DPR}px)`; ctx.globalAlpha = alpha * 1.1; ctx.drawImage(sc, 0, 0);
      ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      free(sc);
    };
    const sunMap = (g, d) => (a, b) => { const [x, y] = at(g, a * m, d); return [x - b * m * LONG * sx, y - b * m * LONG * sy, 0]; };
    const lampMap = (g, d) => {
      const k = 1 / (LAMP.h - HM * .55), dx = (g.xc - LAMP.x) * k, dy = (Y0 + g.dy - LAMP.y) * k;
      return (a, b) => { const [x, y] = at(g, a * m, d); return [x - b * m * dx, y - b * m * dy, 0]; };
    };

    // 3) 낮: 따뜻한 햇빛을 곱하고 해 그림자
    const sunTint = mixC([255, 246, 232], [255, 214, 160], golden);
    if (dayK > 0) {
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = dayK; ctx.fillStyle = rgb(sunTint); ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      off = (x, y, h) => [h * LONG * sx, h * LONG * sy];
      shadow(sunMap, '#3e4470', sunVis * mix(CT.shadowDay, CT.shadowLow, golden), CT.blur);
    }
    //    밤(늘 황혼): 푸른 보랏빛으로 어둡게 + 남쪽 조명의 따뜻한 빛 + 그 조명의 그림자 하나 + 서쪽 하늘의 노을빛
    if (nightK > 0) {
      const tw = ctx.createLinearGradient(0, 0, 0, H);
      tw.addColorStop(0, '#5f78c0'); tw.addColorStop(.6, '#7c88c4'); tw.addColorStop(1, '#9c90bc');
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = nightK; ctx.fillStyle = tw; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = '#16142c'; ctx.fillRect(0, 0, W, H);
      const [lx, ly] = P(LAMP.x, LAMP.y + 8, 0);
      const pool = ctx.createRadialGradient(lx, ly, 0, lx, ly, H * 1.15);
      pool.addColorStop(0, 'rgba(255,190,120,.62)'); pool.addColorStop(.45, 'rgba(255,172,110,.3)'); pool.addColorStop(1, 'rgba(255,170,120,0)');
      ctx.fillStyle = pool; ctx.fillRect(0, 0, W, H);
      const sky = ctx.createLinearGradient(0, 0, 0, H * .7);
      sky.addColorStop(0, 'rgba(255,120,110,.22)'); sky.addColorStop(1, 'rgba(255,120,110,0)');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      off = (x, y, h) => { const k = h / (LAMP.h - h); return [(x - LAMP.x) * k, (y - LAMP.y) * k]; };
      shadow(lampMap, '#241a3a', lampVis * CT.shadowNight, 2.4);
      const glow = ctx.createRadialGradient(-W * .1, -H * .2, 0, -W * .1, -H * .2, W * .95);
      glow.addColorStop(0, 'rgba(255,128,96,.5)'); glow.addColorStop(.45, 'rgba(236,110,140,.2)'); glow.addColorStop(1, 'rgba(200,100,160,0)');
      ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = nightK; ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // 발밑 그림자: 글자 모양을 발밑 띠로 납작하게 눌러서 (잉크가 있는 자리만 어두워지게)
    {
      const [ac, a2] = layer(); fnt(a2); a2.fillStyle = '#000';
      for (const g of glyphs) { a2.setTransform(...affine((a, b) => [...at(g, a * m, DEPTH * .5 - b * m * (DEPTH * 1.3 / HM)), 0])); a2.fillText(g.ch, 0, -g.desc); }
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = .4; ctx.filter = `blur(${2.5 * DPR}px)`; ctx.drawImage(ac, 0, 0);
      ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      free(ac);
    }

    await tick();
    // 4) 네트: 위에서 보면 그물 띠 + 흰 띠. 그물은 바람에 살짝 처지고(좌우 몇 cm), 흰 띠는 군데군데 바래고, 가운데 끈과 둥근 기둥 머리
    const ny = CH / 2 + .9, sag = (y) => (1 - (y / ny) ** 2) * (.018 + .02 * sin(y * .8 + 1.3) + .008 * sin(y * 2.7 + .4));
    const tapeZ = (y) => mix(.914, 1.07, (y / ny) ** 2);
    ctx.save();
    ctx.setTransform(...affine((a, b) => [a, b, 0]));          // 그물: 성긴 격자 (짙은 실이 반투명하게 겹친다)
    ctx.strokeStyle = 'rgba(18,20,18,.5)'; ctx.lineWidth = .006;
    for (let y = -ny; y < ny; y += .045) {
      ctx.beginPath(); ctx.moveTo(sag(y) - .02, y); ctx.lineTo(sag(y) + .025, y + .045); ctx.moveTo(sag(y) + .025, y); ctx.lineTo(sag(y) - .02, y + .045); ctx.stroke();
    }
    ctx.restore(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineCap = 'butt';
    for (let i = 0; i < 160; i++) {                              // 흰 띠: 짧은 마디마다 밝기를 조금씩 달리 (바램·주름)
      const y0 = mix(-ny, ny, i / 160), y1 = mix(-ny, ny, (i + 1) / 160), v = 222 + Math.random() * 26 | 0;
      ctx.strokeStyle = `rgba(${v},${v - 2},${v - 8},.95)`; ctx.lineWidth = (.05 + Math.random() * .006) * S;
      ctx.beginPath(); ctx.moveTo(...P(sag(y0), y0, tapeZ(y0))); ctx.lineTo(...P(sag(y1), y1, tapeZ(y1))); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = .012 * S; ctx.beginPath();     // 띠 한쪽 가장자리의 그늘
    for (let y = -ny; y <= ny; y += .2) { const [x, yy] = P(sag(y) + .03, y, tapeZ(y)); y === -ny ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke();
    ctx.fillStyle = 'rgba(240,238,230,.9)';                                               // 가운데 끈
    { const [x0, y0] = P(sag(0), 0, .914), [, y1] = P(0, 0, 0); ctx.fillRect(x0 - .025 * S, y0, .05 * S, y1 - y0); }
    for (const y of [-ny, ny]) {                                                          // 기둥: 위에서 본 둥근 머리
      const [x, yy] = P(0, y, 1.07), r = .045 * S, gr = ctx.createRadialGradient(x - r * .3, yy - r * .3, r * .1, x, yy, r);
      gr.addColorStop(0, '#6a6d68'); gr.addColorStop(1, '#151614');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, yy, r, 0, 7); ctx.fill();
    }

    // 5) 숫자: 뒤(북쪽)에서 앞으로 겹겹이 쌓아 두께(윗면)를 만들고 맨 앞에 얼굴을 그린다.
    //    명암: 앞면(남향)은 하늘 절반 + 해·조명을 정면으로, 윗면은 하늘 전체 + 스치는 빛 (해가 낮으니 윗면이 더 어둡다)
    const ALB = [222, 217, 206], E = Math.atan(1 / LONG);
    const shade = (n, amb, ambC, lc) => ALB.map((a, i) => Math.round(clamp(a * (amb * ambC[i] + n * .8 * lc[i]), 0, 255)));
    const lv = [LAMP.x, LAMP.y - Y0, LAMP.h - HM * .5], ll = Math.hypot(...lv);
    const dFront = [sy * cos(E), -lv[1] / ll], dTop = [sin(E), lv[2] / ll];         // [낮, 밤]
    const sunC = sunTint.map((v) => v / 255 * .95), skyC = [.72, .76, .86], lampC = [1, .74, .5], duskC = [.42, .42, .6];
    const face = mixC(shade(dFront[1], .4, duskC, lampC), shade(dFront[0], .45, skyC, sunC), dayK);
    const side = mixC(shade(dTop[1], .75, duskC, lampC), shade(dTop[0], .62, skyC, sunC), dayK);
    const [dc, d] = layer(); fnt(d);
    for (const g of glyphs) {
      const gf = face.map((v) => Math.round(clamp(v * g.br, 0, 255))), gs = side.map((v) => Math.round(clamp(v * g.br, 0, 255)));
      for (let i = 26; i >= 1; i--) {
        const t = i / 26;
        d.setTransform(...affine((a, b) => [...at(g, a * m, DEPTH * t), -b * m]));
        d.fillStyle = rgb(mixC(gs, mixC(gs, [40, 40, 60], .25), t * .3)); d.fillText(g.ch, 0, -g.desc);
      }
      d.setTransform(...affine((a, b) => [...at(g, a * m, .03), -b * m]));          // 앞면 위 모서리에 스치는 빛
      d.fillStyle = rgb(mixC(gf, [255, 250, 240], .55)); d.fillText(g.ch, 0, -g.desc);
      d.setTransform(...affine((a, b) => [...at(g, a * m, 0), -b * m]));
      const fg = d.createLinearGradient(0, -cap, 0, 0);                            // 아래쪽은 바닥 반사로 살짝 어둡게
      fg.addColorStop(0, rgb(gf)); fg.addColorStop(.7, rgb(gf)); fg.addColorStop(1, rgb(mixC(gf, gs, .3)));
      d.fillStyle = fg; d.fillText(g.ch, 0, -g.desc);
    }
    d.setTransform(1, 0, 0, 1, 0, 0);
    await tick();
    // 미장 벽 결 + 고운 알갱이. 겹치기 모드는 빈 곳에도 칠하므로 글자 모양으로 다시 오린다
    // 결을 입히는 일은 숫자가 있는 네모 안에서만 한다 (화면 전체에 겹치기 칠을 하면 1분마다 0.7초쯤 멈춘다. 네모 밖은 어차피 다시 오려 내 비는 곳)
    let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
    for (const g of glyphs) for (const t of [0, 1]) {
      const M = affine((a, b) => [...at(g, a * m, DEPTH * t), -b * m]);
      for (const a of [-cap * .2, g.w + cap * .2]) for (const b of [-(cap * 1.3 + g.desc), cap * .2]) {
        const x = M[0] * a + M[2] * b + M[4], y = M[1] * a + M[3] * b + M[5];
        bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
      }
    }
    const padB = 24 * DPR;
    bx0 = Math.max(0, Math.floor(bx0 - padB)); by0 = Math.max(0, Math.floor(by0 - padB));
    const bw = Math.max(1, Math.min(W, Math.ceil(bx1 + padB)) - bx0), bh = Math.max(1, Math.min(H, Math.ceil(by1 + padB)) - by0);
    const [mc, mk] = layer(); mk.drawImage(dc, bx0, by0, bw, bh, bx0, by0, bw, bh);
    d.save(); d.beginPath(); d.rect(bx0, by0, bw, bh); d.clip();
    if (TEX.stone) {
      const p = d.createPattern(TEX.stone, 'repeat'); p.setTransform(new DOMMatrix().scale(3 * S / TEX.stone.width));
      d.globalCompositeOperation = 'overlay'; d.globalAlpha = .9; d.fillStyle = p; d.fillRect(0, 0, W, H);
      const p2 = d.createPattern(TEX.stone, 'repeat'); p2.setTransform(new DOMMatrix().translate(W * .3, 0).rotate(70).scale(11 * S / TEX.stone.width));
      d.globalAlpha = .4; d.fillStyle = p2; d.fillRect(0, 0, W, H);    // 더 큰 얼룩 (비바람에 바랜 콘크리트)
    }
    // 부어 만든 콘크리트의 작은 기공과, 모서리가 군데군데 아주 조금 떨어져 나간 자리 (테두리·면이 너무 완벽하지 않게)
    d.globalCompositeOperation = 'source-atop'; d.globalAlpha = 1; d.fillStyle = d.createPattern(pitTile, 'repeat'); d.fillRect(0, 0, W, H);
    d.globalCompositeOperation = 'overlay'; d.globalAlpha = .14; d.fillStyle = d.createPattern(stoneGrain, 'repeat'); d.fillRect(0, 0, W, H);
    d.globalAlpha = 1; d.globalCompositeOperation = 'destination-in'; d.drawImage(mc, 0, 0);
    d.globalCompositeOperation = 'destination-out'; d.fillStyle = d.createPattern(chipTile, 'repeat'); d.fillRect(0, 0, W, H);
    d.globalCompositeOperation = 'source-over';
    d.restore();
    free(mc);
    ctx.filter = `blur(${.45 * DPR}px)`; ctx.drawImage(dc, 0, 0); ctx.filter = 'none';   // 사진 속 물체처럼 가장자리가 아주 살짝 무르게
    if (nightK > 0) {   // 조명을 받은 숫자 얼굴이 렌즈에서 살짝 번진다
      ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = nightK * .28; ctx.filter = `blur(${10 * DPR}px)`; ctx.drawImage(dc, 0, 0);
      ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    free(dc);

    await tick();
    // 6) 렌즈: 옅은 빛 기운(공기)을 얹어 부드럽게 + 가장자리는 살짝만 어둡게 + 고운 필름 결
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 1;
    ctx.fillStyle = dayK > .5 ? `rgba(255,236,214,${CT.haze})` : `rgba(200,180,230,${CT.haze * .85})`; ctx.fillRect(0, 0, W, H);
    const vg = ctx.createRadialGradient(W / 2, H * .5, H * .4, W / 2, H * .5, W * .8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${CT.vignette})`);
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = CT.grain; ctx.fillStyle = ctx.createPattern(grainTile, 'repeat'); ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // 채도: 낮은 조금, 밤(늘 황혼)은 더 많이 올린다
    await tick();
    const [vc, v] = layer(); v.filter = `saturate(${mix(CT.satNight, CT.satDay, dayK).toFixed(3)})`; v.drawImage(cv, 0, 0); free(cv);
    await tick();
    const out = keystone(vc); free(vc);
    return out;
  }

  // 원근: 다 그린 그림을 줄마다 가운데 기준으로 넓힌다. 위(먼 쪽)는 그대로, 아래(가까운 쪽)로 갈수록 PERSP 만큼 더 크게.
  // 세로도 같은 비율로 늘어나 가까운 쪽 칸이 조금 길어진다 (8° 기울인 카메라의 사다리꼴 원근을 흉내)
  function keystone(src) {
    const PERSP = Math.max(CT.persp, .001);
    const [out, o] = layer();
    for (let Y = 0; Y < H; Y += 2) {
      const y = (Math.sqrt(1 + 2 * PERSP * Y / H) - 1) * H / PERSP, k = 1 + PERSP * y / H, w = W / k;
      o.drawImage(src, (W - w) / 2, y, w, 2 / k, 0, Y, W, 2);
    }
    return out;
  }

  // --- 언제 그리나: 테마가 court 일 때, 1분마다(분이 바뀌는 순간), 화면이 가려져 있으면 다시 보일 때 ---------
  const root = document.documentElement, q = new URLSearchParams(location.search);
  const urlTime = q.get('t');        // 미리보기: wall.html?theme=court&t=20:30
  let timer = 0, busy = false, dirty = false, lastKey = '';
  const active = () => root.dataset.theme === 'court';

  async function draw() {
    clearTimeout(timer);
    if (!active()) return;
    if (document.body.classList.contains('paused')) { dirty = true; return; }
    if (busy) { dirty = true; return; }
    busy = true; dirty = false;
    try {
      const dpr = devicePixelRatio || 1, w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
      const key = `${w}x${h} ${CT.tilt} ${CT.persp} ${CT.margin}`;    // 바닥은 화면 크기·카메라가 바뀔 때만 다시 만든다
      if (!ground || key !== lastKey) {
        if (ground) free(ground);
        DPR = dpr; W = w; H = h;
        ({ S, CX, CY, TILT } = courtCamera(W, H, CT));                    // 코트를 화면 가운데에 (court-cam.js)
        ground = null;
        const gkey = `v${GROUND_VER} ${key}`;
        const [, , kept] = await Promise.all([document.fonts.load(FONT), loadTex('stone'), cache('readonly', (s) => s.get(gkey))]);
        if (kept) try { ground = await createImageBitmap(kept); } catch {}
        if (!ground) {
          await Promise.all(['clay', 'hard', 'clay_wide', 'hard_wide'].map(loadTex));
          ground = buildGround();
          ground.toBlob((b) => b && cache('readwrite', (s) => { s.clear(); return s.put(b, gkey); }), 'image/png');   // 한 장만 둔다
          await tick();
        }
        lastKey = key;
      }
      let now = new Date();
      const fixedTime = CT.time || urlTime;
      if (fixedTime) { const [hh, mm] = fixedTime.split(':').map(Number); now = new Date(now.setHours(hh, mm)); }
      // 읽고 그리는 사이에 테마가 바뀌었으면 (바닥을 놓아주었으면) 그리지 않고 버린다. 그새 다시 돌아왔으면 아래 dirty 가 다시 그린다
      const cv = active() && ground ? await render(now) : null;
      if (cv && active() && ground) { show(cv); await tick(); sendLight(cv); }
      else { if (cv) free(cv); if (!active() && ground) { free(ground); ground = null; } }
    } finally { busy = false; }
    if (dirty) draw();
    else if (!CT.time && !urlTime) timer = setTimeout(draw, 60000 - (Date.now() % 60000) + 50);
  }
  // 새 그림을 위에 올려 0.9초 동안 서서히 나타나게 하고, 아래 그림은 다 덮인 뒤 메모리째 버린다
  function show(cv) {
    const old = [...box.querySelectorAll('canvas')];
    box.append(cv);
    requestAnimationFrame(() => requestAnimationFrame(() => cv.classList.add('on')));
    setTimeout(() => old.forEach((c) => { c.remove(); free(c); }), 1000);
  }
  // 위젯 창의 라인 글씨(court-lines.js)가 이 장면과 같은 빛을 받도록, 화면 위쪽 띠(글씨 자리)의 바닥색을 1/4 로 줄여 보낸다.
  // 줄이면서 흙 결은 뭉개지고 그림자·조명·노을 같은 큰 빛만 남는다. 위젯은 이것을 한낮 흙색으로 나눠 '그 자리에 닿는 빛'으로 쓴다
  const LIGHT_FRAC = .34;            // 화면 위에서부터 이 비율까지
  let lastLight = null;
  function sendLight(cv) {
    const w = Math.round(innerWidth / 4), h = Math.round(innerHeight * LIGHT_FRAC / 4);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(cv, 0, 0, cv.width, Math.round(cv.height * LIGHT_FRAC), 0, 0, w, h);
    lastLight = { type: 'court-light', url: c.toDataURL('image/png'), frac: LIGHT_FRAC };
    free(c);
    tellLight();
  }
  // 앱에서는 위젯 창에 이벤트로, 미리보기(court-preview)에서는 바깥 쪽에 메시지로. 위젯이 늦게 뜨면 다시 달라고 한다
  function tellLight() {
    if (!lastLight || !active()) return;
    if (window.__TAURI__) window.__TAURI__.event.emitTo('main', 'court-light', lastLight).catch(() => {});
    else if (parent !== window) parent.postMessage(lastLight, '*');
  }
  window.__TAURI__?.event.listen('court-light-ask', tellLight);
  addEventListener('message', (e) => { if (e.data?.type === 'court-light-ask') tellLight(); });

  // 다른 테마로 바뀌면 장면이 사라진 뒤 그림과 바닥을 모두 놓아준다 (court 가 아닐 때는 메모리를 쓰지 않는다)
  function release() {
    if (active()) return;
    clearTimeout(timer);
    box.querySelectorAll('canvas').forEach((c) => { c.remove(); free(c); });
    if (ground) { free(ground); ground = null; }
    delete TEX.stone;
  }
  new MutationObserver(() => (active() ? draw() : setTimeout(release, 1000))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(() => { if (dirty && !document.body.classList.contains('paused')) draw(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(draw, 300); });
  window.courtRedraw = draw;
  // 설정의 Court 꾸미기: 해 (court-sun.js 의 window.COURT_SUN). 바뀌면 바로 다시 그린다
  const setSun = (looks) => { const v = looks?.court?.sun || 'real'; if (v === window.COURT_SUN) return; window.COURT_SUN = v; draw(); };
  if (q.get('sun')) window.COURT_SUN = q.get('sun');           // 미리보기: wall.html?theme=court&sun=night
  else window.__TAURI__?.core?.invoke('get_config').then((c) => setSun(c?.looks)).catch(() => {});
  window.__TAURI__?.event?.listen('theme-look', (e) => setSun(e.payload));
  draw();
})();

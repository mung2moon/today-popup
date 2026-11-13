// Gallery 방의 재료표: 벽·바닥·조명·벽 색·붓질·둘레 액자 수마다 고를 수 있는 것을 여기 모은다.
// 세 곳이 같이 읽는다: gallery.js(배경), gallery-wall.js(벽과 같은 빛으로 칠하는 글씨), settings.js(설정의 고르기).
// 고른 값은 config.json 의 gallery 에 이름으로 저장한다. 없거나 모르는 이름이면 맨 앞 것을 쓴다.
// 미리보기 콘솔에서 GALLERY_ROOM.light[1].power = …; galleryRedraw() 로 움직여 보고 정한 값을 여기로 옮긴다
window.GALLERY_ROOM = (() => {
  // 벽: 재질의 결만 있고 색은 paint 가 칠한다. 어느 벽에 어느 색이든 어울리게.
  //  tile: 그림 한 장이 덮는 벽 (m). 미장은 두 배율·각도를 섞어 반복을 숨기고, 무늬가 곧은 것은 섞지 않는다 (one: 1)
  //  plaster: 결이 색을 흔드는 세기, bump: 굴곡이 빛을 흔드는 세기, off: 그림을 미는 양 (m)
  const wall = [
    { id: 'plaster', name: '미장', tex: 'wall', tile: [3.2, 1.9], one: 0, off: [0, 0], plaster: .35, bump: .18 },
    { id: 'panel', name: '나무 패널', tex: 'wall-panel', tile: [4.4, 4.4], one: 1, off: [2.2, -.082], plaster: .22, bump: 1 },   // 판 가운데가 그림 가운데, 아래 가로대가 바닥에 온다
    { id: 'silk', name: '직물', tex: 'wall-silk', tile: [1.9, 1.9], one: 1, off: [0, 0], plaster: .55, bump: .4 },
  ];
  //  tile: 그림 한 장이 덮는 바닥 (m), cells: 그 안의 판 수 (판마다 살짝 다른 색·기울기. 0 이면 판이 곧지 않아 쓰지 않는다)
  //  tint: 사진 색에 곱하는 값, gloss: 반사 세기, blur: 반사 흐림 (빛이 퍼지는 각, rad)
  const floor = [
    { id: 'granite', name: '화강암', tex: 'floor', tile: 3, cells: 5, tint: [1, 1, 1], gloss: .85, blur: .012 },
    { id: 'parquet', name: '헤링본 마루', tex: 'floor-parquet', tile: 3.4, cells: 0, tint: [.72, .64, .56], gloss: .6, blur: .02 },
    { id: 'marble', name: '체크 대리석', tex: 'floor-marble', tile: 3, cells: 4, tint: [.9, .88, .86], gloss: .8, blur: .009 },
  ];
  // 조명. kind 0 핀 조명, 1 트랙 조명, 2 창으로 드는 해.
  //  color·power: 빛의 색과 세기, ambient·fill: 방 안을 도는 빛의 세기와 색 (선형), shadow·soft: 액자 그림자의 진하기와 흐림 (mip 단계)
  const light = [
    // 치수 근거: 조명은 수직에서 30° 로 그림 가운데를 겨눈다(CCI Notes 2/3), 그림과 주변의 밝기 비 1:10 남짓(ERCO 의 강한 대비). 3000K 쯤
    { id: 'spot', name: '핀 조명', kind: 0, color: [1, .86, .7], power: 105, ambient: .22, fill: [1, .93, .86], shadow: .9, soft: 2.5, exposure: 1, vignette: .38,
      lampH: 6.5, aim: 30, beam: 8.5, flag: 37 },   // lampH: 높이 (m), aim: 기운 각, beam: 빛이 반으로 줄어드는 각, flag: 갓 가리개 (수직에서 이보다 눕는 빛을 줄인다)
    // 전시실의 트랙 조명: 벽 가까이 줄지은 조명이 벽을 씻어 내리고, 먼 트랙의 조명 하나가 그림을 겨눈다. 그림이 벽보다 서너 배 밝아 벽의 재질도 같이 보인다
    { id: 'track', name: '트랙 조명', kind: 1, color: [1, .9, .78], power: 100, ambient: .16, fill: [1, .93, .86], shadow: .85, soft: 3, exposure: 1, vignette: .4,
      lampH: 6.5, aim: 30, beam: 7.5, flag: 45,
      row: { gap: 2.5, high: 5.6, off: .9, edge: [27, 35], power: 2.6 } },   // 줄지은 조명: 간격, 높이, 벽에서 떨어진 거리 (m), 빛 원뿔의 가장자리가 시작·끝나는 각 (수직에서), 세기. 하나는 그림 바로 위에 온다
    // 왼쪽 벽의 창으로 낮게 드는 저녁 해: 2500K 쯤. 그림자는 푸른 하늘빛
    { id: 'dusk', name: '저녁 창빛', kind: 2, color: [1, .55, .24], power: 1.8, ambient: .16, fill: [.6, .68, 1], shadow: .94, soft: 1.5, exposure: 1, vignette: .42,
      sun: [-.7, .3, .65], winX: 11, patch: [-.1, 2.66, 6.6, 4.6], panes: [3, 2], bar: .05 },   // patch: 벽에 떨어지는 창 그림 (가운데 x·y, 폭, 높이). 그림이 한 칸에 들게 잡았다. panes: 창살 칸 수, bar: 창살 절반 두께 (m)
  ];
  // 벽 색 (선형). 옛 그림 전시실의 어두운 세 색
  const paint = [
    { id: 'charcoal', name: '먹회색', rgb: [.11, .1, .092] },
    { id: 'oxblood', name: '옥스블러드', rgb: [.09, .027, .028] },
    { id: 'green', name: '짙은 녹색', rgb: [.033, .066, .052] },
  ];
  // 붓질. '곡마다' 면 곡 이름으로 하나를 고른다 (같은 곡은 늘 같은 그림)
  //  radius: 쿠와하라 반경, wobble: 가장자리 일렁임, len·cell: 붓 자국 길이·굵기 (px, 긴 변 600px 기준), stroke: 붓 자국 결, impasto: 물감 두께 그늘, varnish: 누런 바니시,
  //  line: 쿠와하라가 지운 가는 선(흰 바탕의 줄눈·글씨 획)을 가는 붓으로 다시 긋는 세기
  const brush = [
    { id: 'auto', name: '곡마다' },
    { id: 'oil', name: '유화', medium: 'Oil on canvas', radius: 6, hard: 2, sharp: 4, wobble: 2.2, stroke: 1, len: 9, cell: 2, impasto: 1, varnish: .5, sat: .72, contrast: .97, lift: .05, line: .8 },
    { id: 'master', name: '옛 거장', medium: 'Oil on panel, varnished', radius: 7, hard: 2.5, sharp: 4, wobble: 1.6, stroke: .6, len: 7, cell: 1.7, impasto: .7, varnish: .85, sat: .62, contrast: 1.08, lift: .07, line: .85 },
    { id: 'impression', name: '인상파', medium: 'Oil on canvas, alla prima', radius: 4.5, hard: 1.5, sharp: 3, wobble: 2.8, stroke: 1.3, len: 6, cell: 2.6, impasto: 1.2, varnish: .25, sat: .85, contrast: .95, lift: .04, line: .6 },
    // 쿠와하라 그림 위에 붓질을 한 층씩 얹는 둘 (gallery.js 의 FS_DABS). layers: [칸 크기 px, 길이, 폭 (칸 크기의 배), 앞 층과 이만큼 다른 곳에만 얹는다]
    { id: 'knife', name: '나이프', medium: 'Oil on canvas, palette knife', radius: 7, hard: 2.5, sharp: 4, wobble: 1.2, stroke: .5, len: 6, cell: 3, impasto: 1.5, varnish: .3, sat: .9, contrast: 1.02, lift: .03, line: .15,
      dabs: { dots: 0, ground: 0, layers: [[13, 1.8, .6, 0], [7.5, 1.7, .55, .06], [4.5, 1.5, .5, .08]] } },
    { id: 'point', name: '점묘', medium: 'Oil on canvas, divisionist', radius: 4, hard: 1.5, sharp: 3, wobble: .6, stroke: 0, len: 4, cell: 2, impasto: .5, varnish: .12, sat: 1, contrast: 1, lift: .02, line: 0,
      dabs: { dots: 1, ground: .6, layers: [[8, 1, .8, 0], [6, 1, .62, 0]] } },
  ];

  // 둘레 액자 수: 가운데 그림 둘레에 할 일·재생 정보와 지난 곡 몇 점을 살롱식으로 건다 (gallery.js·gallery-salon.js). recent: 지난 곡 몇 점
  const salon = [
    { id: 'five', name: '다섯 점', recent: 2 },
    { id: 'nine', name: '아홉 점', recent: 6 },
  ];
  // 둘레 액자 종류: mix 는 그림마다 비율이 가장 가까운 액자, same 은 가운데 그림과 같은 액자(같은 사진과 그 넓힌 판 가운데 비율이 가까운 것)
  const frame = [
    { id: 'mix', name: '제각각' },
    { id: 'same', name: '가운데와 같게' },
  ];

  const parts = { wall, floor, light, paint, brush, salon, frame };
  const find = (part, id) => parts[part].find((x) => x.id === id) || parts[part][0];
  const pick = (g) => Object.fromEntries(Object.keys(parts).map((k) => [k, find(k, g?.[k]).id]));
  const rad = (d) => (d * Math.PI) / 180;
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

  // 조명 값을 셰이더에 넣을 모양으로. lit: 재생 상태에 따른 밝기 (1 재생, 낮을수록 멈춤),
  // at: 가운데 그림의 가운데 [x, y] (m). 살롱식으로 걸면 가운데 그림도 옆으로 옮겨 가서 조명이 따라간다 (숫자 하나면 x 0 에 그 높이)
  function lightU(l, lit, at) {
    const [hx, hy] = Array.isArray(at) ? at : [0, at];
    const u = { uKind: { int: l.kind }, uLight: l.color.map((v) => v * l.power * lit), uAmb: l.fill.map((v) => v * l.ambient * (.4 + .6 * lit)) };
    if (l.kind < 2) {
      const z = (l.lampH - hy) * Math.tan(rad(l.aim)), ax = unit([0, hy - l.lampH, -z]);
      Object.assign(u, { uLamp: [hx, l.lampH, z], uAxis: ax, uBeam: rad(l.beam), uFlag: rad(l.flag) });
      if (l.row) Object.assign(u, { uRow: [l.row.gap, l.row.high, l.row.off], uRowX: hx, uRowCut: l.row.edge.map((d) => Math.cos(rad(d))).reverse(), uRowK: l.row.power / l.power });
      return u;
    }
    const s = unit(l.sun), a = s[2] / -s[0], b = s[1] / -s[0], [cx, cy, w, h] = l.patch, y = cy + (l.winX + cx) * b;
    return Object.assign(u, { uLamp: s, uWinX: l.winX, uBar: l.bar, uPaneN: l.panes, uPatch: [cx, cy], uPane: [(l.winX + cx - w / 2) * a, (l.winX + cx + w / 2) * a, y - h / 2, y + h / 2] });
  }

  // 작은 액자마다 하나씩 더하는 핀 조명 (창빛에는 없다). at: 액자 가운데 [[x, y], ...] (m). 가운데 그림이 주인공이라 조금 약하고 넓다.
  // 여덟까지. 넷보다 많으면 빛 웅덩이가 겹쳐 무리 전체가 밝아지므로 하나하나를 줄인다 (넷일 때와 모은 빛이 비슷하게)
  const XMAX = 8;
  function lightX(l, at) {
    const n = l.kind < 2 ? Math.min(XMAX, at.length) : 0, lamp = [], axis = [];
    for (let i = 0; i < XMAX; i++) {
      const [x, y] = at[i] || [0, 1.5], z = (l.lampH - y) * Math.tan(rad(l.aim));
      lamp.push(x, l.lampH, z); axis.push(...unit([0, y - l.lampH, -z]));
    }
    return { uXLamp: { v: lamp, n: 3 }, uXAxis: { v: axis, n: 3 }, uXN: { int: n }, uXK: .3 * Math.sqrt(4 / Math.max(4, n)), uXBeam: rad(l.beam * 1.45) };
  }

  // 벽 어느 자리에 오는 빛. L 에 빛이 오는 방향을 돌려준다. 받는 빛의 세기 = 돌려준 값 × max(n·L, 0)
  const glsl = `
uniform int uKind;
uniform vec3 uLamp, uAxis, uLight, uRow;
uniform float uBeam, uFlag, uWinX, uBar, uRowK, uRowX;
uniform vec2 uPaneN, uPatch, uRowCut;
uniform vec4 uPane;
uniform vec3 uXLamp[8], uXAxis[8];   // 가운데 둘레의 작은 액자마다 겨눈 핀 조명 (gallery.js 가 걸린 것만 켠다)
uniform float uXK, uXBeam;
uniform int uXN;
float paneHash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float paneNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(paneHash(i), paneHash(i + vec2(1, 0)), f.x), mix(paneHash(i + vec2(0, 1)), paneHash(i + vec2(1, 1)), f.x), f.y);
}
float spotA(vec3 dir, vec3 axis, float beam) {      // 조명에서 나가는 방향의 빛 세기: 부드러운 중심 + 반사갓이 흘리는 넓은 빛
  float x = acos(clamp(dot(dir, axis), -1.0, 1.0)) / beam;
  float flag = 1.0 - 0.85 * smoothstep(uFlag - 0.03, uFlag + 0.05, atan(-dir.z, -dir.y));   // 위쪽 가리개: 수직에서 uFlag 보다 눕는 빛을 줄인다
  return (exp(-0.693 * x * x) + 0.05 * exp(-0.077 * x * x)) * flag;
}
float spotK(vec3 dir) { return spotA(dir, uAxis, uBeam); }
vec3 spotsX(vec3 P) {        // 작은 액자들의 핀 조명: 빛이 오는 방향 × 세기 (여럿이면 더해서 한 방향으로 본다)
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uXN) break;
    vec3 v = uXLamp[i] - P; float r2 = dot(v, v); vec3 l = v * inversesqrt(r2);
    acc += l * (uXK * spotA(-l, uXAxis[i], uXBeam) / r2);
  }
  return acc;
}
float pane(vec3 P) {         // 이 자리에서 해 쪽으로 간 선이 왼쪽 벽의 창을 지나면 1. 창살은 가는 띠, 가장자리는 창까지 거리만큼 번진다 (해의 시직경)
  float t = (-uWinX - P.x) / uLamp.x;
  vec2 q = vec2(P.z + t * uLamp.z, P.y + t * uLamp.y), lo = uPane.xz, hi = uPane.yw, e = vec2(0.0055 * t);
  vec2 a = smoothstep(lo - e, lo + e, q) * (1.0 - smoothstep(hi - e, hi + e, q));
  vec2 cell = (hi - lo) / uPaneN, d = abs(fract((q - lo) / cell + 0.5) - 0.5) * cell;
  vec2 b = smoothstep(vec2(uBar) - e, vec2(uBar) + e, d);
  float leaf = 0.62 * paneNoise(q * 0.8) + 0.38 * paneNoise(q * 2.1 + 7.0);       // 창밖 나뭇가지와 유리 얼룩이 빛을 조금씩 가린다
  return a.x * a.y * b.x * b.y * mix(0.66, 1.0, smoothstep(0.3, 0.62, leaf));
}
vec3 bounce(vec3 P) {        // 창빛이 벽과 바닥에서 튀어 둘레를 따뜻하게 물들인다
  if (uKind != 2) return vec3(0.0);
  vec3 d = P - vec3(uPatch, 0.0);
  return uLight * 0.07 * exp(-dot(d, d) / 22.0);
}
vec3 lightAt(vec3 P, out vec3 L) {
  if (uKind == 2) { L = uLamp; return uLight * pane(P); }
  vec3 v = uLamp - P; float r2 = dot(v, v);
  L = v * inversesqrt(r2);
  float k = spotK(-L) / r2;
  if (uKind == 0 && uXN == 0) return uLight * k;
  vec3 acc = k * L + spotsX(P);
  if (uKind == 0) { L = normalize(acc); return uLight * length(acc); }          // 트랙: 아래를 보는 빛 원뿔이 벽을 잘라 위가 둥근 부채꼴이 되고, 조명에서 멀어지는 만큼 아래로 옅어진다
  for (int i = -4; i <= 4; i++) {
    vec3 w = vec3(float(i) * uRow.x + uRowX, uRow.y, uRow.z) - P;   // 줄의 하나는 가운데 그림 바로 위에
    float s = inversesqrt(dot(w, w));
    acc += w * s * (uRowK * s * s * smoothstep(uRowCut.x, uRowCut.y, w.y * s));
  }
  L = normalize(acc);
  return uLight * length(acc);
}
`;

  return { ...parts, parts, find, pick, lightU, lightX, glsl };
})();

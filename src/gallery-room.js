// Gallery 방의 재료표: 벽·바닥·조명·벽 색·붓질마다 고를 수 있는 것을 여기 모은다.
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
  // 조명. kind 0 핀 조명, 1 천창, 2 창으로 드는 해.
  //  color·power: 빛의 색과 세기, ambient·fill: 방 안을 도는 빛의 세기와 색 (선형), shadow·soft: 액자 그림자의 진하기와 흐림 (mip 단계)
  const light = [
    // 치수 근거: 조명은 수직에서 30° 로 그림 가운데를 겨눈다(CCI Notes 2/3), 그림과 주변의 밝기 비 1:10 남짓(ERCO 의 강한 대비). 3000K 쯤
    { id: 'spot', name: '핀 조명', kind: 0, color: [1, .86, .7], power: 105, ambient: .22, fill: [1, .93, .86], shadow: .9, soft: 2.5, exposure: 1, vignette: .38,
      lampH: 6.5, aim: 30, beam: 8.5, flag: 37 },   // lampH: 높이 (m), aim: 기운 각, beam: 빛이 반으로 줄어드는 각, flag: 갓 가리개 (수직에서 이보다 눕는 빛을 줄인다)
    // 흐린 날 낮의 천창: 5500K 쯤. 그림이 벽보다 크게 밝지 않아서 방 전체가 보인다
    { id: 'sky', name: '천창', kind: 1, color: [1, .985, .96], power: 200, ambient: .3, fill: [1, .985, .96], shadow: .55, soft: 5, exposure: 1, vignette: .3,
      centre: [0, 9, 5], half: [9, 2.6] },          // 천창 가운데 (m), 절반 크기 (x, z)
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

  const parts = { wall, floor, light, paint, brush };
  const find = (part, id) => parts[part].find((x) => x.id === id) || parts[part][0];
  const pick = (g) => Object.fromEntries(Object.keys(parts).map((k) => [k, find(k, g?.[k]).id]));
  const rad = (d) => (d * Math.PI) / 180;
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

  // 조명 값을 셰이더에 넣을 모양으로. lit: 재생 상태에 따른 밝기 (1 재생, 낮을수록 멈춤), hang: 그림 가운데 높이 (m)
  function lightU(l, lit, hang) {
    const u = { uKind: { int: l.kind }, uLight: l.color.map((v) => v * l.power * lit), uAmb: l.fill.map((v) => v * l.ambient * (.4 + .6 * lit)) };
    if (l.kind === 0) {
      const z = (l.lampH - hang) * Math.tan(rad(l.aim)), ax = unit([0, hang - l.lampH, -z]);
      return Object.assign(u, { uLamp: [0, l.lampH, z], uAxis: ax, uBeam: rad(l.beam), uFlag: rad(l.flag) });
    }
    if (l.kind === 1) return Object.assign(u, { uLamp: l.centre, uPane: [...l.half, 0, 0] });
    const s = unit(l.sun), a = s[2] / -s[0], b = s[1] / -s[0], [cx, cy, w, h] = l.patch, y = cy + (l.winX + cx) * b;
    return Object.assign(u, { uLamp: s, uWinX: l.winX, uBar: l.bar, uPaneN: l.panes, uPatch: [cx, cy], uPane: [(l.winX + cx - w / 2) * a, (l.winX + cx + w / 2) * a, y - h / 2, y + h / 2] });
  }

  // 벽 어느 자리에 오는 빛. L 에 빛이 오는 방향을 돌려준다. 받는 빛의 세기 = 돌려준 값 × max(n·L, 0)
  const glsl = `
uniform int uKind;
uniform vec3 uLamp, uAxis, uLight;
uniform float uBeam, uFlag, uWinX, uBar;
uniform vec2 uPaneN, uPatch;
uniform vec4 uPane;
float paneHash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float paneNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(paneHash(i), paneHash(i + vec2(1, 0)), f.x), mix(paneHash(i + vec2(0, 1)), paneHash(i + vec2(1, 1)), f.x), f.y);
}
float spotK(vec3 dir) {      // 조명에서 나가는 방향의 빛 세기: 부드러운 중심 + 반사갓이 흘리는 넓은 빛
  float x = acos(clamp(dot(dir, uAxis), -1.0, 1.0)) / uBeam;
  float flag = 1.0 - 0.85 * smoothstep(uFlag - 0.03, uFlag + 0.05, atan(-dir.z, -dir.y));   // 위쪽 가리개: 수직에서 uFlag 보다 눕는 빛을 줄인다
  return (exp(-0.693 * x * x) + 0.05 * exp(-0.077 * x * x)) * flag;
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
  if (uKind == 1) {          // 천창: 넓은 면을 열다섯 점으로 나눠 더한다 (각 점의 빛 = 아래를 보는 각 / 거리²)
    vec3 acc = vec3(0.0); float sum = 0.0;
    for (int i = -2; i <= 2; i++) for (int j = -1; j <= 1; j++) {
      vec3 v = uLamp + vec3(0.5 * float(i) * uPane.x, 0.0, float(j) * uPane.y) - P;
      float r = inversesqrt(dot(v, v)), w = v.y * r * r * r * (0.35 + max(v.z * r, 0.0));   // 미술관 천창의 루버처럼 빛을 바닥보다 벽 쪽으로 돌린다
      acc += w * v * r; sum += w;
    }
    L = normalize(acc);
    return uLight * sum / 15.0;
  }
  if (uKind == 2) { L = uLamp; return uLight * pane(P); }
  vec3 v = uLamp - P; float r2 = dot(v, v);
  L = v * inversesqrt(r2);
  return uLight * spotK(-L) / r2;
}
`;

  return { ...parts, parts, find, pick, lightU, glsl };
})();

// Cielo: 창 너머로 하늘과 바다가 보이는 방. 장면 넷을 같은 그림으로 그린다 (설정 Finestra 에서 고른 창이 wall-state 의 scene 으로 온다)
//   cielo  좁고 깊은 산호빛 통로. 끝이 통째로 열려 있고, 그 위 상인방에 시각이 뚫려 있다 (레퍼런스 사진 3)
//   bianca 흰 회벽의 나무 내리닫이 창 (사진 1),  ocra 그늘진 녹빛 벽의 깊은 사각 창 (사진 2),  marina 등 뒤에서 해가 드는 붉은 벽의 아치 창 (사진 4)
// 하늘(대기·구름·별·달·오로라·무지개·비·눈·번개)은 loggia.js 와 같은 방식이고, 날씨표·해와 달의 자리는 loggia-sky.js 를 같이 쓴다.
// 지평선 아래는 바다: 물결이 하늘·해·달을 비추고(프레넬·미세면 반짝임), 바람·비를 따라 거칠어진다.
// 방의 빛: 창으로 드는 하늘·바다빛(면광원, 형태 계수), 해·달이 떨어뜨리는 창·글자 모양의 빛, 벽끼리 되비치는 빛(패치 1008개 radiosity),
// 공기 속 빛줄기, 번개. cielo 는 비가 오면 문턱 쪽 바닥이 젖어 하늘을 비추고, 눈이 오면 쌓인다.
//
// 세상 좌표는 미터. 눈 = (cam.x, cam.y, 0) 에서 -z 쪽(창)을 본다. loggia-sky.js 의 dirOf 와 같은 방향이다 (밖이 -z)
//   방: x -W/2..W/2, y 0..H, 끝 벽 면 z = -L, 눈 뒤로 z = back 까지. 끝 벽에 창(op: 사각 또는 아치)이 두께 thick 로 뚫려 있고, 그 위에 시계 글자가 뚫려 있다
//   상자(boxes): 창틀·턱·문틀 같은 작은 덩이 (재료별 [x0, y0, dz0, x1, y1, dz1], dz 는 끝 벽 면에서 방 쪽으로 잰 거리)
// 그리는 차례 (WebGL2)
//   1. 굽기 (장면·화면 크기가 바뀔 때): 화면의 각 점이 창의 네 구역(하늘·바다 × 왼쪽·오른쪽)을 보는 몫, 되비침 패치의 자리
//   2. 대기 표 (수 초에 한 번), 3. 구름 (초당 10번), 4. 하늘과 바다 (매 프레임, 창·시계 사각형 둘레만): loggia.js 와 같다
//   5. 하늘·바다빛 평균 (4 픽셀), 6. 되비침: 패치마다 받는 빛 → 서로 모으기 (프레임마다 한 번 되풀이해 차츰 맞아 간다)
//   7. 합성 (화면 해상도), 8. 내리는 것 (비·눈·유성·번개, 창 너머로 보이는 곳에만)
// 테마가 cielo 일 때만 돌고, 바탕화면이 덮이면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다.
// 미리보기: wall.html?theme=cielo&scene=marina&time=dusk&season=winter&sky=rain&at=17:30&date=2026-11-09
//   scene: cielo|bianca|ocra|marina, time: real|dawn|day|dusk|night, season: real|spring|summer|autumn|winter, sky: 하나 고정 (loggia-sky.js 의 id),
//   skies: 쉼표로 이은 랜덤 후보 (예 skies=rain,storm,snow), pace: slow|often|fast, motion=0, slot=N (랜덤 칸 건너뛰기)
(() => {
  const root = document.documentElement;
  const scene = document.querySelector('.scene.cielo');
  if (!scene) return;
  const q = new URLSearchParams(location.search);
  const SKY = window.LOGGIA, { clamp, lerp, smooth, hash } = SKY;
  const active = () => root.dataset.theme === 'cielo';
  const paused = () => document.body.classList.contains('paused');

  // 시험용 시각: ?at=HH:MM[:SS] &date=YYYY-MM-DD
  let clockOffset = 0;
  if (q.get('at') || q.get('date')) {
    const d = new Date(q.get('date') ? `${q.get('date')}T12:00:00` : Date.now());
    if (q.get('at')) { const [h, m, s = 0] = q.get('at').split(':').map(Number); d.setHours(h, m, s, 0); } else { const n = new Date(); d.setHours(n.getHours(), n.getMinutes(), n.getSeconds(), 0); }
    clockOffset = d.getTime() - Date.now();
  }
  const now = () => Date.now() + clockOffset;

  // 장면. W·H·L 방 폭·높이·깊이, back 눈 뒤로 이어지는 길이, backOpen 뒤쪽 면이 열려 있다 (등 뒤에서 해가 든다), backTop 열린 뒤쪽의 높이 (그 위는 막혀 끝 벽 위쪽이 그늘진다),
  //   backK 열린 뒤쪽으로 드는 하늘·땅빛의 배 (뒤쪽 지붕이 깊어 하늘이 덜 보이면 작게)
  //   바깥 벽 (bianca): 방을 아주 크게 하고 뒤를 열면 해가 벽을 바로 비추는 마당이 된다
  //   cam 눈 [x, y], aim 화면 가운데(sx, sy)에 올 끝 벽의 점, fit·fitH 끝 벽의 fitH 높이가 화면 높이의 fit 배 (초점 거리. 건축 사진의 시프트 렌즈처럼 소실점을 옮긴다)
  //   op 창 [x0, x1, y0, y1] (arch > 0 이면 위쪽이 반지름 arch 의 반원), thick 벽 두께, clk 시계 자리 [x0, y0, x1, y1], clockT 글자 구멍 깊이 (두꺼우면 올려다볼 때 글자가 막힌다)
  //   clock: digit 숫자 높이, timeY 숫자 바닥선, dateH 날짜 글자 크기, dateY 날짜 바닥선 (시계 자리 위 끝에서 잰 m)
  //   paint 칠 (sRGB, walls 는 좌우·뒤 벽, 나머지는 end 를 따른다), tex 재료별 [미장 결 배, 굴곡 배, 종류 0 미장 1 돌 2 나무 3 매끈]
  //   gain 방 밝기 배, gi 되비침 배, wet 비에 젖고 눈이 쌓이는 바닥, seaH 바다 위 눈높이 (m), bow 'anti' 무지개를 해 반대쪽에
  //   sunYaw·moonYaw 해·달을 돌려 놓는 각, mirror 해의 좌우를 뒤집는다 (yaw 180 과 같이 쓰면 노을빛이 등 뒤 오른쪽에서 든다)
  const SCENES = {
    cielo: {
      W: 2.6, H: 4.4, L: 14, back: 2, cam: [0, 1.5], fit: .48, fitH: 4.4, aim: [0, 2.2],
      op: [-1.3, 1.3, 0, 3.1], arch: 0, thick: .55, clk: [-1.3, 3.1, 1.3, 4.4], clockT: .18,
      clock: { digit: .5, timeY: .75, dateH: .105, dateY: 1.01 },
      paint: { left: '#e3967e', right: '#c98e99', ceil: '#8c4a50', floor: '#6c5361', end: '#8c4a50', back: '#8c4a50', jl: '#e3967e', jr: '#c98e99', head: '#8c4a50', sill: '#6c5361' },
      gain: 1, gi: 1, wet: true, seaH: 16,
    },
    bianca: {
      // 사진 1: 해가 비치는 흰 바깥 벽. 눈이 창턱보다 낮아 창으로는 하늘만 보인다
      W: 40, H: 30, L: 3.6, back: 2.5, backOpen: true, cam: [0, .35], fit: .5, fitH: 1.96, aim: [0, 2.3],
      op: [-.56, .56, 1, 2.96], arch: 0, thick: .16, clk: [-.95, 3.22, .95, 3.98], clockT: .012,
      clock: { digit: .34, timeY: .45, dateH: .095, dateY: .67 },
      paint: { walls: '#e9e7e1', ceil: '#efeeea', floor: '#cfc8bd', end: '#edebe6', jl: '#e6e4de', jr: '#e6e4de', head: '#e6e4de', sill: '#e6e4de', ledge: '#f1f0ec', trim: '#f3f2ee', frame: '#6e3519', sash: '#5e2b13' },
      tex: { end: [.55, .7, 0], trim: [.3, .4, 3], ledge: [.35, .5, 3], frame: [.9, .6, 2], sash: [.9, .6, 2] },
      boxes: {
        trim: [[-.69, .96, 0, -.56, 3.09, .025], [.56, .96, 0, .69, 3.09, .025], [-.69, 2.96, 0, .69, 3.09, .025]],
        ledge: [[-.77, .88, 0, .77, .98, .08]],
        frame: [[-.56, 1, -.11, -.48, 2.96, -.03], [.48, 1, -.11, .56, 2.96, -.03], [-.56, 2.88, -.11, .56, 2.96, -.03], [-.56, 1, -.11, .56, 1.08, -.03]],
        sash: [[-.48, 1.92, -.085, .48, 2, -.015]],
      },
      gain: .42, gi: 1, wet: false, seaH: 16, sunYaw: 180, mirror: true, moonYaw: 0,
    },
    ocra: {
      // 사진 2: 그늘진 녹빛 벽의 깊은 사각 창. 눈 뒤쪽 낮은 곳이 열려 벽이 까맣지 않다
      W: 7, H: 5.2, L: 4.4, back: 3, backOpen: true, backTop: 2.4, cam: [-.32, 1.45], fit: .42, fitH: 1.62, aim: [0, 2.7],
      op: [-.65, .65, 1.62, 3.24], arch: 0, thick: .6, clk: [-.95, 3.5, .95, 4.3], clockT: .05,
      clock: { digit: .36, timeY: .48, dateH: .075, dateY: .67 },
      paint: { walls: '#a8643a', ceil: '#8c5030', floor: '#7a4a30', end: '#b46a3a', jl: '#c86a2a', jr: '#c86a2a', head: '#c0642a', sill: '#e2c39a', ledge: '#d0a47a', trim: '#b8683a' },
      tex: { ledge: [.5, .6, 3], trim: [.6, .6, 0] },
      boxes: {
        trim: [[-.73, 1.62, 0, -.65, 3.32, .018], [.65, 1.62, 0, .73, 3.32, .018], [-.73, 3.24, 0, .73, 3.32, .018]],
        ledge: [[-.82, 1.53, 0, .82, 1.62, .1]],
      },
      gain: 1.2, gi: 1.6, wet: false, seaH: 16,
    },
    marina: {
      // 사진 4: 오른쪽 뒤에서 낮은 해가 벽을 비스듬히 스쳐 아치 왼쪽 안쪽 면이 빛난다. 뒤쪽은 6.2m 까지만 열려 있어 벽 위쪽은 그늘.
      //   방을 아주 넓게 해 옆 벽이 비스듬한 해를 가리지 않게 했다
      W: 70, H: 7, L: 4.4, back: 1.2, backOpen: true, backTop: 6.2, backK: .5, cam: [-.2, 1.55], fit: .52, fitH: 2.82, aim: [-.4, 2.3],
      op: [-.72, .72, .6, 3.42], arch: .72, thick: .5, clk: [-1.2, 3.7, 1.2, 4.6], clockT: .05,
      clock: { digit: .4, timeY: .52, dateH: .08, dateY: .74 },
      paint: { walls: '#a05244', ceil: '#5a2418', floor: '#9a8a78', end: '#a85a48', jl: '#b46450', jr: '#b46450', head: '#a85a48', sill: '#b46450' },
      tex: { floor: [.8, 1, 1], end: [1.5, 1.9, 0], jl: [1.3, 1.6, 0], jr: [1.3, 1.6, 0], head: [1.3, 1.6, 0], sill: [1.3, 1.6, 0] },
      gain: .23, gi: 1.8, wet: false, seaH: 22, sunYaw: 125, mirror: true, moonYaw: 0, bow: 'anti',
    },
  };
  // 재료 번호 (셰이더의 uAlb·uMatK 칸). 0~5 는 방의 면, 6~9 는 창 안쪽 면 (왼쪽·오른쪽 문설주, 윗면·아치, 문턱), 10~ 상자
  const MAT = ['left', 'right', 'ceil', 'floor', 'end', 'back', 'jl', 'jr', 'head', 'sill', 'ledge', 'frame', 'trim', 'sash'];
  const PAINT_UP = { left: 'walls', right: 'walls', back: 'walls', walls: 'end', ceil: 'end', floor: 'end', jl: 'end', jr: 'end', head: 'end', sill: 'end', ledge: 'end', trim: 'end', frame: 'end', sash: 'frame' };

  // 설정의 Cielo 꾸미기 (looks.cielo). 기본값은 settings.js 의 LOOK0 과 같다
  //   skies: 랜덤으로 돌릴 날씨들 (하나면 그 날씨로 고정). 꽃잎·낙엽은 창과 하늘만 두는 테마라 뺐다
  const SKIES = ['clear', 'clouds', 'fog', 'rain', 'storm', 'snow', 'aurora', 'meteor', 'bow'];
  const LOOK0 = { scene: 'cielo', skies: SKIES, time: 'real', season: 'real', pace: 'often', motion: true };
  const fromQuery = (l) => {
    for (const k of ['scene', 'time', 'season', 'pace']) if (q.get(k)) l[k] = q.get(k);
    if (q.get('sky')) l.skies = [q.get('sky')];
    if (q.get('skies')) l.skies = q.get('skies').split(',');
    if (q.get('motion') === '0') l.motion = false;
    return l;
  };
  let look = fromQuery({ ...LOOK0 }), place = null;
  // 장면: 앱이 wall-state 로 보낸 창 (설정 Finestra 에서 고른 것, 또는 돌아가며 고른 것)이 먼저. 미리보기는 ?scene=
  let wallScene = null;
  const sceneId = () => (SCENES[wallScene] ? wallScene : SCENES[look.scene] ? look.scene : 'cielo');
  // loggia-sky.js 의 env 가 받는 모양으로: 하나면 고정, 여럿이면 그 안에서 랜덤. 일부만 골랐으면 철이 아닌 날씨도 가끔 나오게 (floor)
  function skyLook(l) {
    let s = (Array.isArray(l.skies) ? l.skies : SKIES).filter((x) => SKIES.includes(x));
    if (!s.length) s = SKIES;
    return { time: l.time, season: l.season, pace: l.pace, sky: s.length === 1 ? s[0] : 'random', only: s, floor: s.length < SKIES.length ? .6 : 0 };
  }
  const slotBias = +(q.get('slot') || 0);

  // 조절 값. 미리보기 콘솔에서 cieloTune.x = …; 로 움직여 보고 (장면 치수를 바꿨으면 cieloRebuild()) 정한 값을 여기로 옮긴다
  const T = window.cieloTune = Object.assign({
    plaster: .32, bump: .24, tile: [3.2, 1.9],     // Gallery '미장' 벽과 같은 그림, 결·굴곡 세기
    wb: .55, gain: 12, night: .2, gi: 1.5, giSat: .75, sun: .05, shaft: .012, grain: .1, vignette: .26, font: 600,
    // wb 화이트 밸런스(밤에는 덜 해서 푸른 기를 남긴다), gain 방 밝기, night 밤의 방 밝기 배 (밤에는 창이 방보다 밝아야 밤 같다),
    // gi 되비침 세기, giSat 되비친 빛의 채도 (붉은 방은 되비칠수록 붉어지는데 그대로면 너무 짙다), sun 해 조각, shaft 빛줄기, font 시계 글자 굵기
  }, window.CIELO_TUNE || {});
  T.scenes = SCENES;

  const FPS_CALM = 15, FPS_BUSY = 30, SKY_K = 1.8;
  const CLOUD_MS = 100, LUT_MS = 1500;
  const srgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

  // ---------------------------------------------------------------------------
  // 셰이더
  // ---------------------------------------------------------------------------
  const VS = `#version 300 es
out vec2 v;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
in vec2 v;
out vec4 o;
const float PI = 3.14159265;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sat(float x) { return clamp(x, 0.0, 1.0); }
float remap(float x, float a, float b, float c, float d) { return c + (x - a) / (b - a) * (d - c); }
vec3 lin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

  // 방의 모양: 눈에서 나간 선이 처음 닿는 면. 굽기·되비침·합성·내리는 것이 같이 쓴다
  const GEOM = `
uniform vec2 uFull, uVP;
uniform float uF, uBack, uBackTop, uThick, uArch, uPerim;
uniform int uBackOpen, uNB;
uniform vec3 uBox, uCam;          // 방 W·H·L, 눈
uniform vec4 uOp, uClk;           // 창 x0·x1·y0·y1, 시계 자리 x0·y0·x1·y1
uniform vec3 uBmin[10], uBmax[10];
uniform int uBmat[10];
const int GT = 12;                // 되비침 패치: 면 하나를 12×12 로 (지도는 7면 × 12 = 84×12)
vec3 rayOf(vec2 fr) { return normalize(vec3((fr.x - uVP.x) / uF, (uVP.y - fr.y) / uF, -1.0)); }
float opSd(vec2 p) {              // 끝 벽 면에서 창 가장자리까지 거리 (창 안쪽이 +)
  float d = min(min(p.x - uOp.x, uOp.y - p.x), p.y - uOp.z);
  if (uArch > 0.0) { float ys = uOp.w - uArch; if (p.y > ys) d = min(d, uArch - length(p - vec2(0.5 * (uOp.x + uOp.y), ys))); }
  else d = min(d, uOp.w - p.y);
  return d;
}
float boxT(vec3 ro, vec3 rd, float tMax, out int bi, out vec3 bn) {   // 상자 중 tMax 보다 먼저 닿는 것
  float best = tMax;
  bi = -1; bn = vec3(0.0);
  vec3 sg = vec3(rd.x >= 0.0 ? 1.0 : -1.0, rd.y >= 0.0 ? 1.0 : -1.0, rd.z >= 0.0 ? 1.0 : -1.0), inv = sg / max(abs(rd), vec3(1e-7));
  for (int i = 0; i < 10; i++) {
    if (i >= uNB) break;
    vec3 a = (uBmin[i] - ro) * inv, b = (uBmax[i] - ro) * inv, tn = min(a, b), tf = max(a, b);
    float t0 = max(max(tn.x, tn.y), tn.z), t1 = min(min(tf.x, tf.y), tf.z);
    if (t0 < t1 && t0 > 1e-4 && t0 < best) {
      best = t0; bi = i;
      bn = t0 == tn.x ? vec3(-sg.x, 0.0, 0.0) : t0 == tn.y ? vec3(0.0, -sg.y, 0.0) : vec3(0.0, 0.0, -sg.z);
    }
  }
  return best;
}
struct Hit { int id; int mat; float t; vec3 P; vec3 N; };
// id: 0 왼쪽 벽, 1 오른쪽 벽, 2 천장, 3 바닥, 4 끝 벽 앞면, 5 뒤 벽, 6 창 안쪽 면 (mat 6 왼쪽 문설주 7 오른쪽 8 윗면·아치 9 문턱), 7 바깥 (하늘·바다), 8 상자
Hit hitRoom(vec3 ro, vec3 rd) {
  Hit h;
  float hw = 0.5 * uBox.x, L = uBox.z;
  float tx = rd.x > 0.0 ? (hw - ro.x) / rd.x : rd.x < 0.0 ? (-hw - ro.x) / rd.x : 1e9;
  float ty = rd.y > 0.0 ? (uBox.y - ro.y) / rd.y : rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  float tz = rd.z < 0.0 ? (-L - ro.z) / rd.z : rd.z > 0.0 ? (uBack - ro.z) / rd.z : 1e9;
  float t = min(min(tx, ty), tz);
  h.t = t; h.P = ro + rd * t;
  if (t == tz && rd.z < 0.0) {
    if (opSd(h.P.xy) <= 0.0) { h.id = 4; h.mat = 4; h.N = vec3(0.0, 0.0, 1.0); }
    else {                        // 창 구멍 안: 안쪽 면에 닿거나 바깥으로 나간다
      float te = 1e9;
      vec3 n = vec3(0.0, 0.0, 1.0);
      int m = 8;
      if (rd.x < 0.0) { float s = (uOp.x - ro.x) / rd.x; if (s < te) { te = s; n = vec3(1.0, 0.0, 0.0); m = 6; } }
      if (rd.x > 0.0) { float s = (uOp.y - ro.x) / rd.x; if (s < te) { te = s; n = vec3(-1.0, 0.0, 0.0); m = 7; } }
      if (rd.y < 0.0) { float s = (uOp.z - ro.y) / rd.y; if (s < te) { te = s; n = vec3(0.0, 1.0, 0.0); m = 9; } }
      if (uArch <= 0.0) { if (rd.y > 0.0) { float s = (uOp.w - ro.y) / rd.y; if (s < te) { te = s; n = vec3(0.0, -1.0, 0.0); m = 8; } } }
      else {                      // 아치: 축이 z 인 원기둥. 안에서 나가는 근만, 받침선 위에서만
        vec2 c = vec2(0.5 * (uOp.x + uOp.y), uOp.w - uArch), o2 = ro.xy - c;
        float a = dot(rd.xy, rd.xy), b = dot(o2, rd.xy), D = b * b - a * (dot(o2, o2) - uArch * uArch);
        if (a > 1e-9 && D > 0.0) {
          float s = (-b + sqrt(D)) / a;
          vec2 X = o2 + rd.xy * s;
          if (X.y >= 0.0 && s < te) { te = s; n = vec3(-X / uArch, 0.0); m = 8; }
        }
      }
      float tb = (-L - uThick - ro.z) / rd.z;
      if (te < tb) { h.id = 6; h.mat = m; h.t = te; h.P = ro + rd * te; h.N = n; }
      else { h.id = 7; h.mat = 4; h.t = tb; h.P = ro + rd * tb; h.N = vec3(0.0, 0.0, 1.0); }
    }
  } else if (t == tz) { h.id = 5; h.mat = 5; h.N = vec3(0.0, 0.0, -1.0); }
  else if (t == tx) { h.id = rd.x > 0.0 ? 1 : 0; h.mat = h.id; h.N = vec3(rd.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0); }
  else { h.id = rd.y > 0.0 ? 2 : 3; h.mat = h.id; h.N = vec3(0.0, rd.y > 0.0 ? -1.0 : 1.0, 0.0); }
  if (uNB > 0) {
    int bi;
    vec3 bn;
    float tb = boxT(ro, rd, h.t, bi, bn);
    if (bi >= 0) { h.id = 8; h.mat = uBmat[bi]; h.t = tb; h.P = ro + rd * tb; h.N = bn; }
  }
  return h;
}
// 창 둘레를 따라 잰 거리 s 의 점: 왼쪽 문설주(아래→위) → 윗면·아치(왼쪽→오른쪽) → 오른쪽 문설주(위→아래) → 문턱(오른쪽→왼쪽)
void perimPt(float s, out vec2 p, out vec2 n, out int mat) {
  float x0 = uOp.x, x1 = uOp.y, y0 = uOp.z, ys = uArch > 0.0 ? uOp.w - uArch : uOp.w, hs = ys - y0, arc = uArch > 0.0 ? PI * uArch : x1 - x0;
  if (s < hs) { p = vec2(x0, y0 + s); n = vec2(1.0, 0.0); mat = 6; return; }
  s -= hs;
  if (s < arc) {
    mat = 8;
    if (uArch > 0.0) { float th = PI - s / uArch; vec2 d = vec2(cos(th), sin(th)); p = vec2(0.5 * (x0 + x1), ys) + uArch * d; n = -d; }
    else { p = vec2(x0 + s, uOp.w); n = vec2(0.0, -1.0); }
    return;
  }
  s -= arc;
  if (s < hs) { p = vec2(x1, ys - s); n = vec2(-1.0, 0.0); mat = 7; return; }
  s -= hs;
  p = vec2(x1 - s, y0); n = vec2(0.0, 1.0); mat = 9;
}
float perimOf(vec3 P, int mat) {
  float x0 = uOp.x, x1 = uOp.y, y0 = uOp.z, ys = uArch > 0.0 ? uOp.w - uArch : uOp.w, hs = ys - y0, arc = uArch > 0.0 ? PI * uArch : x1 - x0;
  if (mat == 6) return P.y - y0;
  if (mat == 7) return hs + arc + (ys - P.y);
  if (mat == 9) return 2.0 * hs + arc + (x1 - P.x);
  if (uArch > 0.0) return hs + uArch * (PI - atan(max(P.y - ys, 0.0), P.x - 0.5 * (x0 + x1)));
  return hs + P.x - x0;
}
vec2 atlasUV(Hit h) {             // 되비침 지도에서 이 점의 자리 (패치 사이는 겹선형으로 잇는다). 상자는 끝 벽 칸을 쓴다
  float D = uBox.z + uBack;
  int tile = h.id == 6 ? 6 : h.id == 5 ? 5 : h.id >= 4 ? 4 : h.id;
  vec2 uv = h.id <= 1 ? vec2((h.P.z + uBox.z) / D, h.P.y / uBox.y)
          : h.id <= 3 ? vec2(h.P.x / uBox.x + 0.5, (h.P.z + uBox.z) / D)
          : h.id == 6 ? vec2(perimOf(h.P, h.mat) / uPerim, (-uBox.z - h.P.z) / uThick)
          : vec2(h.P.x / uBox.x + 0.5, h.P.y / uBox.y);
  uv = clamp(uv, vec2(0.5 / float(GT)), vec2(1.0 - 0.5 / float(GT)));
  return vec2((float(tile) + uv.x) / 7.0, uv.y);
}
`;

  // 형태 계수: 면 z 위의 다각형(창 구멍, 또는 열린 뒤쪽 면)이 점 P(법선 N)에서 보이는 몫 (Lambert). 반평면 셋으로 잘라서 잰다
  const FFF = `
uniform vec2 uPoly[16];           // 창 구멍의 꼭짓점 (끝 벽 면 x·y)
uniform int uPolyN;
const int MV = 20;
int clipH(vec2 a[MV], int n, vec3 h, out vec2 b[MV]) {   // h.x·x + h.y·y + h.z >= 0 쪽만 남긴다
  int m = 0;
  for (int i = 0; i < MV; i++) {
    if (i >= n) break;
    vec2 p = a[i], q = a[i + 1 < n ? i + 1 : 0];
    float dp = dot(h.xy, p) + h.z, dq = dot(h.xy, q) + h.z;
    if (dp >= 0.0 && m < MV) { b[m] = p; m++; }
    if (dp * dq < 0.0 && m < MV) { b[m] = mix(p, q, dp / (dp - dq)); m++; }
  }
  return m;
}
float ffOf(vec3 P, vec3 N, float z, bool back, vec3 h1, vec3 h2) {
  vec2 a[MV], b[MV];
  int n;
  if (back) { float hw = 0.5 * uBox.x; a[0] = vec2(-hw, 0.0); a[1] = vec2(hw, 0.0); a[2] = vec2(hw, uBackTop); a[3] = vec2(-hw, uBackTop); n = 4; }
  else { for (int i = 0; i < 16; i++) a[i] = uPoly[i]; n = uPolyN; }
  n = clipH(a, n, h1, b);
  n = clipH(b, n, h2, a);
  n = clipH(a, n, vec3(N.xy, N.z * (z - P.z) - dot(N.xy, P.xy) - 1e-4), b);   // 받는 면 뒤쪽은 버린다
  float s = 0.0;
  for (int i = 0; i < MV; i++) {
    if (i >= n) break;
    vec3 u = normalize(vec3(b[i], z) - P), w = normalize(vec3(b[i + 1 < n ? i + 1 : 0], z) - P), cr = cross(u, w);
    float l = length(cr);
    if (l > 1e-7) s += acos(clamp(dot(u, w), -1.0, 1.0)) * dot(N, cr / l);
  }
  return abs(s) / (2.0 * PI);
}
float ffK(vec3 P, vec3 N, bool front, float sx, float sy) {   // 창의 한 구역: sx 왼쪽(-)·오른쪽(+) 반, sy P 높이 위(+, 하늘)·아래(-, 바다)
  float cx = 0.5 * (uOp.x + uOp.y);
  vec3 h1 = vec3(sx, 0.0, -sx * cx), h2 = vec3(0.0, sy, -sy * P.y);
  float f = ffOf(P, N, -uBox.z - uThick, false, h1, h2);          // 바깥 면의 구멍
  if (front) f = min(f, ffOf(P, N, -uBox.z, false, h1, h2));       // 방 안의 점은 안쪽 면의 구멍도 지나야 한다 (둘 중 작은 쪽으로 어림)
  return f;
}
vec4 openFF(vec3 P, vec3 N, bool tun) {   // x 하늘 왼쪽, y 하늘 오른쪽, z 바다 왼쪽, w 바다 오른쪽
  bool front = !tun && P.z > -uBox.z;
  return vec4(ffK(P, N, front, -1.0, 1.0), ffK(P, N, front, 1.0, 1.0), ffK(P, N, front, -1.0, -1.0), ffK(P, N, front, 1.0, -1.0));
}
vec2 backFF(vec3 P, vec3 N) {     // 열린 뒤쪽 면: x 하늘 (P 높이 위), y 땅 (아래)
  return vec2(ffOf(P, N, uBack, true, vec3(0.0, 1.0, -P.y), vec3(0.0)), ffOf(P, N, uBack, true, vec3(0.0, -1.0, P.y), vec3(0.0)));
}
`;

  // 1. 굽기 (반 해상도): 화면의 각 점이 창의 네 구역을 보는 몫 (uMode 0), 열린 뒤쪽 면의 하늘·땅을 보는 몫 (uMode 1)
  const FS_FF = `uniform vec2 uRes;
uniform int uMode;
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uFull / uRes);
  Hit h = hitRoom(uCam, rayOf(fr));
  if (h.id == 7 || (uMode == 0 && h.id == 4)) { o = vec4(0.0); return; }
  vec3 P = h.P + h.N * 0.002;
  if (uMode == 0) o = openFF(P, h.N, h.id == 6 || P.z < -uBox.z);
  else o = vec4(backFF(P, h.N), 0.0, 0.0);
}`;

  // 5. 하늘·바다빛 평균: 픽셀 0·1 하늘 왼쪽·오른쪽, 2·3 바다 왼쪽·오른쪽. 창으로 보이는 하늘(지평선 위)과 지평선 바로 아래 띠를 잰다
  const FS_AVG = `uniform sampler2D uSky;
uniform vec4 uSkyB, uSeaB;   // u0, v0, u1, v1 (v 는 아래가 0)
void main() {
  int k = int(gl_FragCoord.x);
  vec4 B = k < 2 ? uSkyB : uSeaB;
  float um = 0.5 * (B.x + B.z);
  vec2 x = (k & 1) == 0 ? vec2(B.x, um) : vec2(um, B.z);
  vec3 s = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 6; i++) {
    vec2 f = (vec2(float(i), float(j)) + 0.5) / vec2(6.0, 4.0);
    s += textureLod(uSky, vec2(mix(x.x, x.y, f.x), mix(B.y, B.w, f.y)), 2.0).rgb;
  }
  o = vec4(s / 24.0, 1.0);
}`;

  // 잡음 3D (64³, RGBA8): R 펄린-보로노이, G·B·A 보로노이 세 배율. 전부 이음매 없이 반복된다
  const NOISE3D = `uniform float uZ;
vec3 h3(vec3 p, float per) { p = mod(p, per); p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
float gr(vec3 i, vec3 f, vec3 o, float per) { return dot(h3(i + o, per) * 2.0 - 1.0, f - o); }
float perlin(vec3 p, float per) {
  vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(gr(i, f, vec3(0, 0, 0), per), gr(i, f, vec3(1, 0, 0), per), u.x), mix(gr(i, f, vec3(0, 1, 0), per), gr(i, f, vec3(1, 1, 0), per), u.x), u.y),
             mix(mix(gr(i, f, vec3(0, 0, 1), per), gr(i, f, vec3(1, 0, 1), per), u.x), mix(gr(i, f, vec3(0, 1, 1), per), gr(i, f, vec3(1, 1, 1), per), u.x), u.y), u.z);
}
float worley(vec3 p, float per) {
  vec3 i = floor(p), f = p - i;
  float d = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(x, y, z), r = c + h3(i + c, per) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float wfbm(vec3 p, float per) { return 0.625 * worley(p * per, per) + 0.25 * worley(p * per * 2.0, per * 2.0) + 0.125 * worley(p * per * 4.0, per * 4.0); }
void main() {
  vec3 p = vec3(v, uZ);
  float pf = 0.0, a = 1.0, f = 4.0, n = 0.0;
  for (int i = 0; i < 5; i++) { pf += a * perlin(p * f, f); n += a; a *= 0.55; f *= 2.0; }
  pf = sat(pf / n * 1.5 + 0.5);
  float w = wfbm(p, 4.0);
  o = vec4(sat(remap(pf, 0.0, 1.0, w, 1.0)), w, wfbm(p, 8.0), wfbm(p, 16.0));
}`;
  // 잡음 2D (256², RGBA8): R 넓은 뭉치(구름 있는 곳/없는 곳), G 새털구름 결, B 잔 무늬(달·숲), A 가는 무늬
  const NOISE2D = NOISE3D.replace(/void main\(\) \{[\s\S]*$/, '') + `
float fbm(vec2 p, float f, int oct, float gain) { float s = 0.0, a = 1.0, n = 0.0; for (int i = 0; i < oct; i++) { s += a * perlin(vec3(p * f, 0.5 * f), f); n += a; a *= gain; f *= 2.0; } return sat(s / n * 1.6 + 0.5); }
void main() {
  float cw = fbm(v + 0.17, 4.0, 3, 0.5);
  float x = 0.0;
  o = vec4(fbm(v, 3.0, 5, 0.55), fbm(v * vec2(1.0, 1.0) + vec2(cw * 0.12, 0.0), 6.0, 5, 0.6), fbm(v, 16.0, 4, 0.55), fbm(v + 0.31, 32.0, 3, 0.6));
}`;

  // 2. 대기: 표 한 칸 = 시선(좌우각, 높이). 해와 달 둘을 광원으로 단일 산란 (Rayleigh + Mie + 오존)
  const LUT_RANGE = 'const float AZM = 0.96, EL0 = -0.035, EL1 = 0.76, SKY_K = 1.8;';
  const FS_LUT = `uniform vec3 uSunDir, uMoonDir; uniform float uMie, uSunI, uMoonI;
${LUT_RANGE}
const float Rg = 6360e3, Rt = 6440e3;
const vec3 bR = vec3(5.802e-6, 13.558e-6, 33.1e-6), bO = vec3(0.65e-6, 1.881e-6, 0.085e-6);
vec2 sph(vec3 ro, vec3 rd, float R) { float b = dot(ro, rd), c = dot(ro, ro) - R * R, d = b * b - c; if (d < 0.0) return vec2(1e12, -1e12); d = sqrt(d); return vec2(-b - d, -b + d); }
vec3 dn(float h) { return vec3(exp(-h / 8000.0), exp(-h / 1200.0), max(0.0, 1.0 - abs(h - 25e3) / 15e3)); }
vec3 od(vec3 p, vec3 d) { float L = sph(p, d, Rt).y, dt = L / 5.0; vec3 a = vec3(0.0); for (int i = 0; i < 5; i++) a += dn(length(p + d * (float(i) + 0.5) * dt) - Rg) * dt; return a; }
vec3 scatter(vec3 rd, vec3 L) {
  vec3 ro = vec3(0.0, Rg + 150.0, 0.0);
  float tMax = sph(ro, rd, Rt).y; vec2 g = sph(ro, rd, Rg); if (g.x > 0.0) tMax = min(tMax, g.x);
  float dt = tMax / 22.0, mu = dot(rd, L), gm = 0.8, bM = 3.996e-6 * uMie;
  float pR = 3.0 / (16.0 * PI) * (1.0 + mu * mu), pM = 3.0 / (8.0 * PI) * (1.0 - gm * gm) * (1.0 + mu * mu) / ((2.0 + gm * gm) * pow(1.0 + gm * gm - 2.0 * gm * mu, 1.5));
  vec3 sR = vec3(0.0), sM = vec3(0.0), o_ = vec3(0.0);
  for (int i = 0; i < 22; i++) {
    vec3 p = ro + rd * (float(i) + 0.5) * dt;
    vec3 d = dn(length(p) - Rg) * dt;
    o_ += d;
    if (sph(p, L, Rg).x > 0.0) continue;
    vec3 l = od(p, L), tr = exp(-(bR * (o_.x + l.x) + vec3(bM * 1.1) * (o_.y + l.y) + bO * (o_.z + l.z)));
    sR += d.x * tr; sM += d.y * tr;
  }
  return sR * bR * pR + sM * bM * pM + sR * bR * 0.022;   // 마지막 항: 여러 번 산란한 몫의 어림
}
void main() {
  float az = (v.x - 0.5) * 2.0 * AZM, el = mix(EL0, EL1, v.y * v.y);
  vec3 rd = normalize(vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el)));
  vec3 c = scatter(rd, uSunDir) * uSunI;
  if (uMoonI > 0.0) c += scatter(rd, uMoonDir) * uMoonI;
  o = vec4(c, 1.0);
}`;

  // 3. 구름: R 해를 받는 몫, G 하늘빛을 받는 몫, A 뒤가 비치는 몫
  const FS_CLOUD = `uniform vec2 uFull;
uniform float uS, uYh, uXh, uEye, uDist, uCover, uKind, uBase, uTop, uSigma, uScale, uMS;
uniform int uPhase;
uniform vec3 uL, uWindP;
uniform sampler2D uPrev, uWm;
uniform vec4 uSkyR;   // 계산할 곳: 끝 벽 사각형 (v 좌표)
uniform sampler3D uN3;
const float Rg = 6360e3;
vec2 sph(vec3 ro, vec3 rd, float R) { float b = dot(ro, rd), c = dot(ro, ro) - R * R, d = b * b - c; if (d < 0.0) return vec2(1e12, -1e12); d = sqrt(d); return vec2(-b - d, -b + d); }
float hf(vec3 p) { return (length(p) - Rg - uBase) / (uTop - uBase); }
float hg(float mu, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }
float prof(float h) {                    // 높이에 따른 구름 살: 낮고 납작한 구름은 얇은 띠, 뭉게구름은 밑이 평평하고 위로 둥글게 줄어든다
  float k = min(uKind, 1.0);
  return smoothstep(0.0, mix(0.2, 0.09, k), h) * (1.0 - smoothstep(mix(0.3, 0.55, k), mix(0.62, 1.0, k), h));
}
float dens(vec3 p, float h, float lod, bool det) {
  vec2 w = p.xz + uWindP.xz;
  float wm = textureLod(uWm, w / 45000.0 + 0.5, 0.0).r;
  float cov = clamp(uCover + (wm - 0.5) * mix(0.9, 0.2, uCover), 0.0, 1.0);
  vec3 q = vec3(w.x, p.y - Rg + uWindP.y, w.y) / uScale;
  vec4 n = textureLod(uN3, q, lod);
  float fb = n.g * 0.625 + n.b * 0.25 + n.a * 0.125;
  float base = remap(n.r, fb - 1.0, 1.0, 0.0, 1.0) * prof(h);
  float d = remap(base, 1.0 - cov, 1.0, 0.0, 1.0) * cov;
  if (d <= 0.0) return 0.0;
  if (det) {
    vec4 m = textureLod(uN3, q * 5.3 + vec3(0.13, 0.31, 0.07), lod);
    float f2 = m.g * 0.625 + m.b * 0.25 + m.a * 0.125;
    d = remap(d, mix(f2, 1.0 - f2, sat(h * 4.0)) * 0.34, 1.0, 0.0, 1.0);
  }
  return max(d, 0.0);
}
float lightT(vec3 p, float lod) {
  float tau = 0.0, ds = 120.0;
  vec3 c = p;
  for (int i = 0; i < 5; i++) {
    c += uL * ds;
    float h = hf(c);
    if (h > 1.0) break;
    if (h >= 0.0) tau += dens(c, h, lod + 1.0, false) * ds;
    ds *= 1.8;
  }
  return max(exp(-uSigma * tau), uMS * exp(-0.26 * uSigma * tau));
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  if ((ip.x & 1) + 2 * (ip.y & 1) != uPhase) { o = texelFetch(uPrev, ip, 0); return; }
  if (any(lessThan(v, uSkyR.xy)) || any(greaterThan(v, uSkyR.zw))) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 fr = vec2(v.x * uFull.x, (1.0 - v.y) * uFull.y);
  vec3 rd = normalize(vec3((fr.x - uXh) / uS, (uYh - fr.y) / uS, -uDist));
  vec3 ro = vec3(0.0, Rg + 100.0, 0.0);
  vec2 a = sph(ro, rd, Rg + uBase), b = sph(ro, rd, Rg + uTop);
  float t0 = max(a.y, 0.0), t1 = min(b.y, t0 + 52000.0);
  if (rd.y < -0.01 || t1 <= t0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float mu = dot(rd, uL), ph = min(0.62 * hg(mu, 0.72) + 0.38 * hg(mu, -0.25), 2.2);
  float T = 1.0, rS = 0.0, rA = 0.0, tSum = 0.0, wSum = 0.0;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  const int N = 42;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + jit) / float(N), t = mix(t0, t1, pow(f, 1.6)), dt = (t1 - t0) * 1.6 * pow(f, 0.6) / float(N);
    vec3 p = ro + rd * t;
    float h = hf(p);
    if (h < 0.0 || h > 1.0) continue;
    float lod = clamp(log2(1.0 + t / 22000.0) * 1.6, 0.0, 3.0);
    float d = dens(p, h, lod, lod < 2.2);
    if (d < 0.002) continue;
    float tau = d * uSigma * dt, s = (1.0 - exp(-tau)) * T;
    float pw = 1.0 - exp(-d * 18.0);
    rS += s * ph * lightT(p, lod) * mix(0.55, 1.0, pw) * mix(0.55, 1.0, sat(h * 1.8));
    rA += s * mix(0.3, 1.1, pow(sat(h), 0.7)) * mix(0.72, 1.0, pw);
    tSum += t * s; wSum += s;
    T *= exp(-tau);
    if (T < 0.015) break;
  }
  float dist = wSum > 0.0 ? tSum / wSum : 0.0, fade = mix(exp(-pow(dist / 42000.0, 2.0)), 1.0, smoothstep(0.75, 0.98, uCover) * 0.8);
  o = vec4(rS * fade, rA * fade, 0.0, mix(1.0, T, fade));
}`;

  // 바다 물결: 잡음(uWm.b)의 기울기를 세 배율로 겹친다. foot 은 픽셀 하나가 바다 위에서 덮는 길이 (m) — 그보다 잔 물결은 밉맵으로 흐린다
  const SEA = `
uniform float uSeaA;
vec2 wg(vec2 p, float lod) {
  float e = exp2(lod) / 256.0, c = textureLod(uWm, p, lod).b;
  return vec2(textureLod(uWm, p + vec2(e, 0.0), lod).b - c, textureLod(uWm, p + vec2(0.0, e), lod).b - c) / e;
}
vec3 waveN(vec2 X, float foot, float fine) {
  const vec2 k1 = vec2(0.0042, 0.0075), k2 = vec2(0.019, 0.031), k3 = vec2(0.07, 0.1);   // 너울은 가로로 길게 (멀리서 보면 줄무늬로)
  float t = uTime;
  vec2 g = wg(X * k1 + vec2(0.13, t * 0.0019), max(log2(foot * k1.y * 256.0), 0.0)) * k1 * 0.7
         + wg(X * k2 + vec2(t * 0.0035, 0.4 + t * 0.0062), max(log2(foot * k2.y * 256.0), 0.0)) * k2 * 0.42;
  if (fine > 0.0) g += wg(X * k3 + vec2(-t * 0.006, t * 0.011), max(log2(foot * k3.y * 256.0), 0.0)) * k3 * 0.22 * fine;
  g *= uSeaA * 12.0;
  return normalize(vec3(-g.x, 1.0, -g.y));
}
`;

  // 4. 하늘과 바다 (하늘 텍스처, 1/div 해상도. 창·시계 사각형과 지평선 띠만 계산한다)
  const FS_SKY = `uniform vec2 uFull, uCirrusP;
uniform float uS, uYh, uXh, uFog, uCirrus, uAur, uBow, uFlash, uTime, uRainV, uAurHue, uDusk, uDay, uSeaH, uSeaFoam, uPixA;
uniform vec3 uSunCol, uAmb, uFogCol, uFlashCol;
uniform vec2 uFlashP;
uniform sampler2D uLUT, uCloud, uWm;
uniform vec4 uSkyR;
uniform vec3 uBowC;   // 무지개 가운데 (해 반대쪽)
${LUT_RANGE}
${SEA}
vec2 lutUV(vec3 d) { float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1.0, 1.0)) * SKY_K; return vec2(0.5 + az / (2.0 * AZM), sqrt(sat((el - EL0) / (EL1 - EL0)))); }
float tri(float x) { return abs(fract(x) - 0.5) * 2.0; }
vec3 aurora(vec3 rd, float jit) {        // 커튼: 90~200km 높이의 얇은 판들을 지나며, 띠 무늬의 밝기를 모은다. 아래는 초록, 위는 보라
  vec3 acc = vec3(0.0);
  float rise = max(rd.y, 0.012);
  const int N = 22;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + jit) / float(N), alt = 1.0 + 1.25 * f * f;
    vec2 p = rd.xz / rise * alt * 0.05;
    vec2 w = vec2(textureLod(uWm, p * 0.16 + uTime * 0.0045, 0.0).r, textureLod(uWm, p * 0.13 - uTime * 0.0038 + 0.4, 0.0).r) - 0.5;
    vec2 c = p + w * 1.4;
    float band = pow(1.0 - tri(c.x * 3.2 + c.y * 0.55 + 0.25 * sin(uTime * 0.12 + c.y * 2.0)), 6.0);
    float fine = 0.6 + 0.8 * textureLod(uWm, vec2(c.x * 3.5 + uTime * 0.02, 0.33), 0.0).a;
    float ht = exp(-f * 3.0) * smoothstep(0.0, 0.06, f);
    vec3 col = mix(vec3(0.08, 1.0, 0.42), mix(vec3(0.35, 0.3, 1.0), vec3(0.95, 0.15, 0.6), uAurHue), smoothstep(0.3, 0.85, f));
    acc += col * band * fine * ht;
  }
  return acc / float(N) * smoothstep(0.0, 0.05, rd.y) * mix(1.0, 0.32, smoothstep(0.12, 0.4, rd.y));
}
vec3 bowCol(float x) {                   // x: 활 안쪽(-1, 보라) ~ 바깥쪽(+1, 빨강)
  vec3 c = vec3(exp(-pow((x - 0.62) / 0.34, 2.0)), exp(-pow((x + 0.05) / 0.36, 2.0)), exp(-pow((x + 0.68) / 0.34, 2.0)));
  return c;
}
vec3 skyCol(vec3 rd, vec2 q, float jit, bool aur, out float T) {   // 방향 rd 의 하늘. q 는 구름 텍스처에서 그 방향의 자리, T 는 구름 뒤가 비치는 몫
  vec3 c = textureLod(uLUT, lutUV(rd.y < 0.012 ? normalize(vec3(rd.x, 0.012, rd.z)) : rd), 0.0).rgb;
  c *= mix(vec3(1.0), vec3(0.5, 0.68, 1.45), uDusk * smoothstep(0.03, 0.3, rd.y));
  c += uDusk * vec3(0.012, 0.022, 0.06) * smoothstep(0.0, 0.3, rd.y);
  c = mix(c, mix(vec3(luma(c)), c, 0.75) * vec3(1.07, 0.88, 0.98), uDusk * exp(-abs(rd.y) / 0.09));   // 노을 띠: 레몬빛을 살구빛으로 (한 번 산란한 표는 노랑이 짙다)
  c = mix(c, vec3(luma(c)) * vec3(0.93, 0.98, 1.08), uDay * (1.0 - uDusk) * 0.6 * exp(-max(rd.y, 0.0) / 0.07));   // 낮의 지평선: 여러 번 산란해 희고 푸르다
  c = mix(c, vec3(luma(c)) * vec3(0.72, 0.86, 1.3), (1.0 - uDay) * 0.65);   // 밤: 달빛 하늘도 푸르게 (사람 눈의 밤 시각처럼)
  c += (1.0 - uDay) * vec3(0.0016, 0.0024, 0.005) * (0.6 + 0.8 * exp(-max(rd.y, 0.0) / 0.12));   // 밤하늘의 바탕빛 (대기광·먼 불빛). 그믐밤에도 창이 까맣지 않게
  if (aur && uAur > 0.001) c += aurora(rd, jit) * uAur * 0.5;
  if (uCirrus > 0.001 && rd.y > 0.0) {   // 새털구름: 아주 높은 판 하나
    vec2 pc = rd.xz / max(rd.y, 0.035);
    float s = textureLod(uWm, pc * vec2(0.022, 0.05) + uCirrusP, 0.0).g;   // uCirrusP: 바람에 흐른 자리 (JS 에서 쌓는다)
    float a = smoothstep(0.52, 0.86, s) * uCirrus * smoothstep(0.02, 0.1, rd.y);
    c = mix(c, uSunCol * 0.42 + uAmb * 0.75, a * 0.62);
  }
  vec2 cpx = 0.5 / vec2(textureSize(uCloud, 0));    // 반 칸씩 네 번: 2×2 칸을 고르게 섞어 구름을 번갈아 그린 격자(uPhase)를 지운다 (0.75 면 절반만 지워져 6px 격자가 남았다)
  vec4 cl = 0.25 * (textureLod(uCloud, q + cpx, 0.0) + textureLod(uCloud, q - cpx, 0.0) + textureLod(uCloud, q + vec2(cpx.x, -cpx.y), 0.0) + textureLod(uCloud, q + vec2(-cpx.x, cpx.y), 0.0));
  c = c * cl.a + uSunCol * cl.r + uAmb * cl.g;
  if (uFlash > 0.001) {
    vec2 e = (q - uFlashP) * vec2(uFull.x / uFull.y, 1.0);
    c += uFlashCol * uFlash * (cl.g * 1.5 + 0.12) * exp(-dot(e, e) / 0.09);
  }
  T = cl.a;
  return c;
}
vec2 qOf(vec3 r) { return clamp(vec2((uXh + uS * r.x / -r.z) / uFull.x, 1.0 - (uYh - uS * r.y / -r.z) / uFull.y), uSkyR.xy, uSkyR.zw); }
void main() {
  if (any(lessThan(v, uSkyR.xy)) || any(greaterThan(v, uSkyR.zw))) { o = vec4(0.0); return; }
  vec2 fr = vec2(v.x * uFull.x, (1.0 - v.y) * uFull.y);
  vec3 rd = normalize(vec3((fr.x - uXh) / uS, (uYh - fr.y) / uS, -1.0));
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), T;
  vec3 c;
  if (rd.y >= 0.0) {
    c = skyCol(rd, v, jit, true, T);
    if (uBow > 0.001) {                  // 무지개: 해 반대쪽을 중심으로 반지름 42도
      float th = acos(clamp(dot(rd, uBowC), -1.0, 1.0)) * 180.0 / PI;
      float x = (th - 41.4) / 1.55;
      vec3 bow = bowCol(x) * smoothstep(1.9, 1.0, abs(x));
      float y2 = (th - 51.2) / 2.3;
      vec3 sec = bowCol(-y2) * smoothstep(1.9, 1.0, abs(y2)) * 0.28;
      float inside = smoothstep(41.0, 30.0, th) * 0.1;
      float fade = smoothstep(-0.02, 0.05, rd.y) * (0.45 + 0.55 * T);
      c += (bow + sec) * uBow * fade * (0.95 * luma(uAmb) + 0.25) + vec3(inside) * uBow * luma(uAmb) * 0.5;
    }
  } else {                               // 바다: 물결 면이 하늘을 비추고(프레넬), 나머지는 물빛. 먼 바다는 지평선 빛에 묻힌다
    float dep = -rd.y, t = uSeaH / dep, Tr, Th;
    vec2 X = rd.xz * t;
    vec3 n = waveN(X, t * uPixA / max(dep, 0.012), 0.0), r = reflect(rd, n);
    r = normalize(vec3(r.x, max(r.y, 0.002), r.z));
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    vec3 refl = skyCol(r, qOf(r), jit, true, Tr);
    vec3 body = vec3(0.03, 0.085, 0.1) * luma(uAmb) + vec3(0.004, 0.012, 0.013) * luma(uSunCol);
    c = mix(body, refl, F);
    if (uSeaFoam > 0.001) {              // 센 바람: 흰 물마루
      float fm = smoothstep(0.66, 0.92, textureLod(uWm, X * 0.017 + vec2(uTime * 0.004, 0.0), 0.0).a);
      c = mix(c, uAmb * 0.9 + uSunCol * 0.25, fm * uSeaFoam * 0.45);
    }
    vec3 hz = normalize(vec3(rd.x, 0.003, rd.z));
    c = mix(c, skyCol(hz, qOf(hz), jit, false, Th), exp(-dep / 0.0045) * 0.9);
  }
  if (uRainV > 0.001) {                  // 멀리 내리는 비: 세로 결이 있는 옅은 막
    float n = textureLod(uWm, vec2(rd.x * 2.4, rd.y * 0.16 + uTime * 0.09), 0.0).b;
    c = mix(c, uFogCol, uRainV * (0.35 + 0.65 * smoothstep(0.35, 0.7, n)) * exp(-max(rd.y, 0.0) * 7.0) * 0.55);
  }
  if (uFog > 0.001) c = mix(c, uFogCol, uFog * (0.5 + 0.5 * exp(-max(rd.y, 0.0) * 16.0)) * mix(0.82, 1.0, textureLod(uWm, rd.xy * 0.5 + uTime * 0.002, 0.0).r));
  o = vec4(c, 1.0);
}`;

  // 6. 되비침 (radiosity). 패치 = 면 하나를 12×12 로 나눈 칸. 지도 84×12: 왼쪽 벽, 오른쪽 벽, 천장, 바닥, 끝 벽, 뒤 벽, 창 안쪽 면 (둘레 × 깊이)
  //    굽기 때 패치의 자리·법선을 지도에 적고, 프레임마다 (1) 패치가 직접 받는 빛 × 알베도 = 내보내는 빛, (2) 다른 패치들이 내보낸 빛을 모은다.
  //    (2) 의 결과가 다음 프레임의 (1) 에 더해지므로 프레임마다 한 번씩 더 되비친 빛이 쌓인다. 방은 볼록해서 가리는 것은 창 구멍 하나뿐이다 (상자는 뺐다)
  const PATCH = `
void patchOf(ivec2 ip, out vec3 P, out vec3 N, out vec3 du, out vec3 dv, out int mat, out float A) {   // 패치 하나: 가운데, 법선, 두 변, 재료, 넓이
  int tile = ip.x / GT;
  vec2 uv = (vec2(float(ip.x - tile * GT), float(ip.y)) + 0.5) / float(GT);
  float W = uBox.x, H = uBox.y, L = uBox.z, D = L + uBack, g = float(GT);
  du = vec3(W / g, 0.0, 0.0); dv = vec3(0.0, H / g, 0.0); mat = tile;
  if (tile <= 1) { P = vec3(tile == 0 ? -0.5 * W : 0.5 * W, uv.y * H, -L + uv.x * D); N = vec3(tile == 0 ? 1.0 : -1.0, 0.0, 0.0); du = vec3(0.0, 0.0, D / g); }
  else if (tile <= 3) { P = vec3((uv.x - 0.5) * W, tile == 2 ? H : 0.0, -L + uv.y * D); N = vec3(0.0, tile == 2 ? -1.0 : 1.0, 0.0); dv = vec3(0.0, 0.0, D / g); }
  else if (tile <= 5) { P = vec3((uv.x - 0.5) * W, uv.y * H, tile == 4 ? -L : uBack); N = vec3(0.0, 0.0, tile == 4 ? 1.0 : -1.0); }
  else {
    vec2 p, n;
    perimPt(uv.x * uPerim, p, n, mat);
    P = vec3(p, -L - uv.y * uThick); N = vec3(n, 0.0);
    du = vec3(-n.y, n.x, 0.0) * (uPerim / g); dv = vec3(0.0, 0.0, -uThick / g);
  }
  A = length(du) * length(dv);
  if (tile == 4) {                // 끝 벽: 창 자리는 뺀다 (넓이와 가운데를 남은 곳으로)
    vec3 c = vec3(0.0);
    float k = 0.0;
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
      vec3 q = P + du * ((float(i) + 0.5) / 4.0 - 0.5) + dv * ((float(j) + 0.5) / 4.0 - 0.5);
      if (opSd(q.xy) < 0.0) { c += q; k += 1.0; }
    }
    if (k > 0.0) P = c / k;
    A *= k / 16.0;
  }
  if (tile == 5 && uBackOpen > 0 && P.y < uBackTop) A = 0.0;   // 열린 뒤쪽 (그 위 막힌 곳은 벽)
}
`;
  const FS_GIG = `uniform int uOut;
void main() {
  vec3 P, N, du, dv;
  int mat;
  float A;
  patchOf(ivec2(gl_FragCoord.xy), P, N, du, dv, mat, A);
  o = uOut == 0 ? vec4(P, A) : vec4(N, float(mat));
}`;

  // 해·달이 드는 몫: 창(또는 열린 뒤쪽 면)과 시계 글자 구멍을 지나고, 상자에 가리지 않는 몫
  const LIGHT = `
uniform sampler2D uClock;
uniform float uClockK, uClkT;
float clockAt(vec2 p, float w) {  // 시계 글자 구멍 (0..1). w 는 번질 폭 (m)
  vec2 cu = (p - uClk.xy) / (uClk.zw - uClk.xy);
  if (any(lessThan(cu, vec2(0.0))) || any(greaterThan(cu, vec2(1.0)))) return 0.0;
  return textureLod(uClock, cu, log2(max(1.0, w * uClockK))).r;
}
float boxShade(vec3 P, vec3 L, float soft0) {   // 빛 쪽으로 가는 선이 상자(턱·틀)를 지나는 몫. 상자에서 멀수록 그림자가 번진다
  float sh = 0.0;
  vec3 sg = vec3(L.x >= 0.0 ? 1.0 : -1.0, L.y >= 0.0 ? 1.0 : -1.0, L.z >= 0.0 ? 1.0 : -1.0), inv = sg / max(abs(L), vec3(1e-7));
  for (int i = 0; i < 10; i++) {
    if (i >= uNB) break;
    vec3 a = (uBmin[i] - P) * inv, b = (uBmax[i] - P) * inv, tn = min(a, b), tf = max(a, b);
    float t0 = max(max(max(tn.x, tn.y), tn.z), 0.0), t1 = min(min(tf.x, tf.y), tf.z);
    if (t1 > t0) sh = max(sh, sat((t1 - t0) / (soft0 * t0 * 3.0 + 0.01)));
  }
  return sh;
}
float through(vec3 P, vec3 L, float soft0) {    // 가장자리는 지나는 곳까지 거리만큼 번진다 (soft0: 빛의 겉보기 반지름, rad)
  float a = 0.0;
  if (L.z < -0.02) {              // 끝 벽의 창으로 드는 빛
    float zf = -uBox.z, sb = (zf - uThick - P.z) / L.z;
    if (sb <= 0.0) return 0.0;
    vec3 Qb = P + sb * L;
    float wb = soft0 * sb + 0.004;
    a = smoothstep(-wb, wb, opSd(Qb.xy));
    float sf = (zf - P.z) / L.z;
    if (sf > 0.0) {               // 방 안의 점: 안쪽 면의 구멍도 지나야 한다. 시계 글자 구멍으로도 든다
      vec3 Qf = P + sf * L, Qc = P + ((zf - uClkT - P.z) / L.z) * L;
      float wf = soft0 * sf + 0.004;
      a = min(a, smoothstep(-wf, wf, opSd(Qf.xy)));
      a = max(a, min(clockAt(Qf.xy, wf), clockAt(Qc.xy, wf)));
    }
  } else if (uBackOpen > 0 && L.z > 0.02) {   // 뒤가 열린 방: 등 뒤에서 드는 빛 (천장 끝·옆 벽에 가린다)
    float s = (uBack - P.z) / L.z;
    if (s <= 0.0) return 0.0;
    vec3 Q = P + s * L;
    float w = soft0 * s + 0.004, hw = 0.5 * uBox.x;
    a = smoothstep(-w, w, hw - abs(Q.x)) * smoothstep(-w, w, uBackTop - Q.y) * smoothstep(-w, w, Q.y);
  }
  if (a > 0.001 && uNB > 0) a *= 1.0 - boxShade(P, L, soft0);
  return a;
}
`;
  // 6-1. 패치마다 직접 받는 빛 (창의 하늘·바다빛, 열린 뒤쪽, 해 3×3, 달) + 지난번에 모은 되비침 → × 알베도 = 내보내는 빛
  const FS_GID = `uniform sampler2D uAvg, uGI;
uniform vec3 uSunE, uMoonE, uSunDir, uMoonDir, uBackSky, uBackGnd;
uniform vec3 uAlb[16];
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 P, N, du, dv;
  int mat;
  float A;
  patchOf(ip, P, N, du, dv, mat, A);
  int tile = ip.x / GT;
  vec3 Po = P + N * 0.005, E = vec3(0.0);
  if (tile < 4 || tile == 6) {
    vec4 ff = openFF(Po, N, tile == 6);
    E += ff.x * texelFetch(uAvg, ivec2(0, 0), 0).rgb + ff.y * texelFetch(uAvg, ivec2(1, 0), 0).rgb + ff.z * texelFetch(uAvg, ivec2(2, 0), 0).rgb + ff.w * texelFetch(uAvg, ivec2(3, 0), 0).rgb;
  }
  if (uBackOpen > 0 && tile != 5) { vec2 b = backFF(Po, N); E += b.x * uBackSky + b.y * uBackGnd; }
  float cs = dot(N, uSunDir);
  if (cs > 0.0 && dot(uSunE, uSunE) > 1e-12) {
    float a = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) a += through(Po + du * (float(i) / 3.0) + dv * (float(j) / 3.0), uSunDir, 0.0047);
    E += uSunE * cs * a / 9.0;
  }
  float cm = dot(N, uMoonDir);
  if (cm > 0.0 && dot(uMoonE, uMoonE) > 1e-14) E += uMoonE * cm * through(Po, uMoonDir, 0.0047);
  o = vec4(uAlb[mat] * (E + texelFetch(uGI, ip, 0).rgb), 1.0);
}`;
  // 6-2. 모으기: 패치 i 가 받는 되비침 = Σ 내보내는 빛_j × cos_i × cos_j × 넓이_j / (π r² + 넓이_j)
  //      패치가 1008개뿐이라 한 패치가 1008개를 혼자 돌면 GPU 가 놀면서 기다린다. 보내는 쪽을 GK 조각으로 나눠 따로 모으고 (지도 GK 장), 6-3 에서 더한다
  const GK = 8;
  const FS_GIB = `uniform sampler2D uGP, uGN, uGS;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy), ip = ivec2(q.x, q.y % GT);
  int n = 7 * GT * GT, per = (n + ${GK} - 1) / ${GK}, j0 = (q.y / GT) * per, j1 = min(j0 + per, n);
  vec3 Pi = texelFetch(uGP, ip, 0).xyz, Ni = texelFetch(uGN, ip, 0).xyz;
  bool ti = Pi.z < -uBox.z - 1e-3;
  vec3 sum = vec3(0.0);
  for (int j = j0; j < j1; j++) {
    ivec2 jp = ivec2(j % (7 * GT), j / (7 * GT));
    vec4 pj = texelFetch(uGP, jp, 0);
    vec3 d = pj.xyz - Pi;
    float r2 = dot(d, d);
    if (pj.w <= 0.0 || r2 < 1e-5) continue;
    vec3 w = d * inversesqrt(r2), Nj = texelFetch(uGN, jp, 0).xyz;
    float ci = dot(Ni, w), cj = -dot(Nj, w);
    if (ci <= 0.0 || cj <= 0.0) continue;
    if (ti != (pj.z < -uBox.z - 1e-3) && opSd(Pi.xy + d.xy * ((-uBox.z - Pi.z) / d.z)) < 0.0) continue;   // 방과 창 안쪽 면 사이는 창 구멍으로만 보인다
    sum += texelFetch(uGS, jp, 0).rgb * ci * cj * pj.w / (PI * r2 + pj.w);
  }
  o = vec4(sum, 1.0);
}`;
  // 6-3. 조각마다 모은 것을 더한다
  const FS_GISUM = `uniform sampler2D uPart;
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 s = vec3(0.0);
  for (int k = 0; k < ${GK}; k++) s += texelFetch(uPart, ivec2(ip.x, ip.y + k * GT), 0).rgb;
  o = vec4(s, 1.0);
}`;

  // 벽 그림 묶기 (켤 때 한 번): Gallery 의 미장 굴곡(RG 기울기)과 결(B)을 한 장에. 합성에서 한 번 읽어 둘 다 얻는다
  const FS_PACK = `uniform sampler2D uW, uN;
void main() { o = vec4(textureLod(uN, v, 0.0).rg, textureLod(uW, v, 0.0).r, 1.0); }`;

  // 7. 합성 (화면 해상도). 방의 색 = 알베도 × 받는 빛(π 로 나눈 조도) × uGain.
  //    uGain: 사진가가 방 안에 노출을 맞추듯 방을 하늘보다 밝게 보여 준다 (하늘은 그대로라 날아가지 않는다)
  const FS_COMP = `uniform vec4 uSkyPx, uWallTile, uOpenPx;
uniform vec2 uFlashP;
uniform float uNight, uWB, uExpo, uGain, uGrain, uVig, uSunV, uMoonR, uAge, uStars, uTime, uWet, uPile, uFlash, uBloom, uClockLod, uPlaster, uBump, uGIk, uGISat, uSeaH, uSeaS, uGlit, uGlitM;
uniform int uWetOn;
uniform vec3 uSunDir, uMoonDir, uSunE, uMoonE, uSunCol, uMoonCol, uFlashCol, uFlashDir, uShaftC, uMShaftC, uBackSky, uBackGnd;
uniform vec3 uAlb[16];
uniform vec4 uMatK[16];           // 재료마다 미장 결 배, 굴곡 배, 종류 (0 미장 1 돌 2 나무 3 매끈)
uniform sampler2D uFF, uFFB, uAvg, uSky, uCloud, uWm, uWallP, uGIt;
${SEA}
vec3 surface(vec2 p, vec3 col, vec4 mk, out vec3 n) {   // gallery.js·loggia.js 의 벽과 같은 미장 (두 배율·각도를 섞어 반복을 숨긴다) + 재료별 무늬
  vec2 tu = p / uWallTile.x, tv = mat2(0.8, 0.6, -0.6, 0.8) * p / uWallTile.y + 0.37;
  vec4 A = texture(uWallP, tu), B = texture(uWallP, tv);
  float det = 0.6 * A.b + 0.4 * B.b;
  vec2 nx = 0.6 * (A.rg * 2.0 - 1.0) + 0.4 * (B.rg * 2.0 - 1.0);
  n = vec3(nx, sqrt(max(1.0 - dot(nx, nx), 0.0)));
  float bk = uBump * mk.y;
  vec3 c = col * (1.0 + (det - 0.5) * 2.4 * uPlaster * mk.x);
  if (mk.z > 0.5 && mk.z < 1.5) {        // 돌: 줄눈 있는 판석 (어긋나게 깔았다)
    vec2 g = p / vec2(0.62, 0.41);
    g.x += 0.5 * floor(g.y);
    vec2 id = floor(g), f = fract(g);
    float e = min(min(f.x, 1.0 - f.x) * 0.62, min(f.y, 1.0 - f.y) * 0.41);
    c *= mix(0.5, 1.0, smoothstep(0.003, 0.011, e)) * (0.84 + 0.3 * hash21(id + 7.1));
    bk *= mix(1.6, 1.0, smoothstep(0.0, 0.03, e));
  } else if (mk.z > 1.5 && mk.z < 2.5) { // 나무: 결
    c *= 0.82 + 0.34 * textureLod(uWm, p * vec2(2.3, 0.6), 0.0).a;
  }
  n = normalize(vec3(n.xy * bk, max(n.z, 0.2)));
  return c;
}
vec3 starL(vec2 p, float cell, float r, float pw) {
  vec2 g = p * cell, id = floor(g), f = fract(g);
  float h = hash21(id);
  vec2 c = vec2(fract(h * 37.1), fract(h * 91.7)) * 0.8 + 0.1;
  float d = length(f - c) * uF / cell;
  float bri = pow(fract(h * 13.7), pw) * exp(-d * d / (r * r));
  if (bri < 0.002) return vec3(0.0);
  float tw = 0.72 + 0.28 * sin(uTime * (1.5 + h * 5.0) + h * 40.0);
  return mix(vec3(1.0, 0.82, 0.66), vec3(0.74, 0.85, 1.0), fract(h * 53.0)) * bri * tw;
}
vec3 moon(vec3 rd) {
  vec3 M = uMoonDir;
  if (dot(rd, M) < 0.97) return vec3(0.0);
  vec3 X = normalize(cross(vec3(0.0, 1.0, 0.0), M)), Y = cross(M, X);
  vec2 d = vec2(dot(rd, X), dot(rd, Y)) / uMoonR;
  float r2 = dot(d, d);
  if (r2 > 1.05) return vec3(0.0);
  vec3 n = vec3(d, sqrt(max(1.0 - r2, 0.0)));
  float a = 2.0 * PI * uAge;
  float lit = smoothstep(-0.05, 0.1, dot(n, vec3(sin(a), 0.0, -cos(a))));
  float mare = textureLod(uWm, d * 0.14 + 0.3, 0.0).b, m2 = textureLod(uWm, d * 0.42 + 0.7, 0.0).a;
  float tone = mix(0.62, 1.12, smoothstep(0.34, 0.66, mare)) * mix(0.88, 1.1, m2);
  return uMoonCol * (lit * tone * mix(0.74, 1.0, n.z) + 0.012) * (1.0 - smoothstep(0.92, 1.03, r2));
}
vec3 skyAt(vec2 uv, vec3 rd) {           // 열린 끝·글자로 보이는 하늘: 하늘 텍스처 + 해 + 별 + 달 (구름 뒤면 가려진다)
  vec3 c = textureLod(uSky, uv, 0.0).rgb;
  float T = textureLod(uCloud, uv, 0.0).a;
  if (uSunV > 0.001) {
    float d = acos(clamp(dot(rd, uSunDir), -1.0, 1.0));
    c += uSunCol * uSunV * (120.0 * (1.0 - smoothstep(0.0095, 0.0115, d)) + 0.9 * exp(-d * d / 0.0006)) * T;
  }
  if (uStars > 0.001 && rd.y > 0.0) {
    vec2 sp = rd.xy / -rd.z + uTime * vec2(0.00004, 0.0);
    vec3 st = starL(sp, 36.0, 1.5, 22.0) * 1.8 + starL(sp + 3.1, 64.0, 1.15, 9.0) * 0.7 + starL(sp + 7.7, 120.0, 0.9, 4.0) * 0.28;
    c += st * uStars * T * smoothstep(0.0, 0.08, rd.y);
  }
  return c + moon(rd) * T;
}
float glint(vec3 n, vec3 v, vec3 l, float s2) {   // 물결 면의 반짝임 (Beckmann 미세면, s2 = 기울기 분산)
  if (l.y <= 0.0) return 0.0;
  vec3 hv = normalize(v + l);
  float c = max(dot(n, hv), 1e-3), c2 = c * c, F = 0.02 + 0.98 * pow(1.0 - max(dot(v, hv), 0.0), 5.0);
  return F * exp(-(1.0 - c2) / (c2 * s2)) / (PI * s2 * c2 * c2) / (4.0 * max(dot(n, v), 0.06));
}
vec3 seaAt(vec2 uv, vec3 rd) {           // 창으로 보이는 바다: 하늘 텍스처의 바다 + 화면 해상도의 잔물결 + 해·달의 반짝임
  vec3 c = textureLod(uSky, uv, 0.0).rgb;
  float dep = max(-rd.y, 1e-4), t = uSeaH / dep, foot = t / uF / max(dep, 0.012);
  vec2 X = rd.xz * t;
  vec3 n = waveN(X, foot, 1.0), n0 = waveN(X, foot * 3.0, 0.0), vv = -rd;
  c *= max(1.0 + 2.5 * dot(n.xz - n0.xz, rd.xz), 0.3);
  float s2 = uSeaS + foot * 0.0015, sp = 0.35 + 2.4 * pow(textureLod(uWm, X * 0.19 + vec2(0.0, uTime * 0.05), 0.0).a, 3.0);
  if (uGlit > 0.001) c += uSunCol * (uSunV * 0.0416 * uGlit * sp * glint(n, vv, uSunDir, s2));
  if (uGlitM > 0.001) c += uMoonCol * (PI * uMoonR * uMoonR * uGlitM * 0.6 * sp * glint(n, vv, uMoonDir, s2));
  return c;
}
void slab(float A, float B, float lo, float hi, inout vec2 r) {
  if (abs(B) < 1e-6) { if (A < lo || A > hi) r.y = -1.0; return; }
  float a = (lo - A) / B, b = (hi - A) / B;
  r = vec2(max(r.x, min(a, b)), min(r.y, max(a, b)));
}
float beam(vec3 ro, vec3 rd, float tMax, vec3 L) {     // 시선 중 창으로 든 빛다발 안을 지나는 길이 (m). 아치는 바깥 사각형으로 어림
  if (L.z > -0.02 || L.y < 0.0) return 0.0;
  vec2 k = L.xy / L.z, B = rd.xy - rd.z * k, r = vec2(0.0, tMax);
  vec2 Af = ro.xy + (-uBox.z - ro.z) * k, Ab = ro.xy + (-uBox.z - uThick - ro.z) * k;
  slab(Af.x, B.x, uOp.x, uOp.y, r); slab(Af.y, B.y, uOp.z, uOp.w, r);
  slab(Ab.x, B.x, uOp.x, uOp.y, r); slab(Ab.y, B.y, uOp.z, uOp.w, r);
  return max(r.y - r.x, 0.0);
}
float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 giAt(Hit h) { vec3 g = textureLod(uGIt, atlasUV(h), 0.0).rgb; return mix(vec3(luma(g)), g, uGISat) * uGIk; }
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y), uv = gl_FragCoord.xy / uFull;
  vec3 ro = uCam, rd = rayOf(fr);
  Hit h = hitRoom(ro, rd);
  vec3 P = h.P, N = h.N;
  vec3 Tu = h.id == 6 || abs(N.x) > 0.5 ? vec3(0.0, 0.0, -1.0) : vec3(1.0, 0.0, 0.0), Tv = cross(N, Tu);
  vec2 tc = h.id == 6 ? vec2(-uBox.z - P.z, perimOf(P, h.mat)) : vec2(dot(P, Tu), dot(P, Tv));
  vec3 nt, alb = surface(tc + vec2(1.37, 0.71) * float(h.mat), uAlb[h.mat], uMatK[h.mat], nt);    // 바깥 픽셀도 계산한다 (텍스처 미분이 고르게)
  vec3 nb = normalize(mat3(Tu, Tv, N) * nt);
  vec3 s0 = texelFetch(uAvg, ivec2(0, 0), 0).rgb, s1 = texelFetch(uAvg, ivec2(1, 0), 0).rgb, s2 = texelFetch(uAvg, ivec2(2, 0), 0).rgb, s3 = texelFetch(uAvg, ivec2(3, 0), 0).rgb;
  vec3 skyAll = 0.25 * (s0 + s1 + s2 + s3);
  vec3 ill = skyAll + 0.6 * (uSunE + uMoonE) + (uBackOpen > 0 ? 0.5 * uBackSky : vec3(0.0)) + 1e-5;   // 방을 비추는 빛의 색. 사진기의 화이트 밸런스처럼 그 색을 uWB 만큼 덜어 낸다
  vec3 wb = clamp(mix(vec3(1.0), vec3(luma(ill)) / ill, uWB), 0.4, 2.5);
  vec3 gi = giAt(h);
  float tIn = h.id == 7 ? (-uBox.z - ro.z) / rd.z : h.t;     // 방 안을 지나는 길이 (빛줄기)
  vec3 c;
  if (h.id == 7) c = rd.y >= 0.0 ? skyAt(uv, rd) : seaAt(uv, rd);
  else {
    vec3 E = vec3(0.0);
    if (h.id != 4) {                                                          // 창으로 드는 하늘·바다빛 (굽기 텍스처의 형태 계수 × 네 구역의 밝기)
      vec4 ff = textureLod(uFF, uv, 0.0);
      E = ff.x * s0 + ff.y * s1 + ff.z * s2 + ff.w * s3;
      vec3 toO = normalize(vec3(0.5 * (uOp.x + uOp.y), 0.5 * (uOp.z + uOp.w), -uBox.z - uThick) - P);
      E *= clamp((dot(nb, toO) + 0.3) / (dot(N, toO) + 0.3), 0.65, 1.35);    // 미장 굴곡이 하늘빛에도 드러난다
    }
    if (uBackOpen > 0) {                                                      // 열린 뒤쪽으로 드는 하늘·땅빛
      vec2 fb = textureLod(uFFB, uv, 0.0).xy;
      vec3 toB = normalize(vec3(0.0, 0.5 * uBackTop, uBack) - P);
      E += (fb.x * uBackSky + fb.y * uBackGnd) * clamp((dot(nb, toB) + 0.3) / (dot(N, toB) + 0.3), 0.65, 1.35);
    }
    E += gi;                                                                  // 벽끼리 되비친 빛
    vec3 Po = P + N * 0.003;
    float cs = dot(N, uSunDir), cm = dot(N, uMoonDir), cf = dot(N, uFlashDir);     // 빛을 등진 면은 가림을 재지 않는다
    if (cs > 0.0 && dot(uSunE, uSunE) > 1e-12) E += uSunE * max(dot(nb, uSunDir), 0.0) * sat(cs * 30.0) * through(Po, uSunDir, 0.0047);
    if (cm > 0.0 && dot(uMoonE, uMoonE) > 1e-14) E += uMoonE * max(dot(nb, uMoonDir), 0.0) * sat(cm * 30.0) * through(Po, uMoonDir, 0.0047);
    if (cf > -0.2 && uFlash > 0.001) E += uFlashCol * uFlash * 0.12 * through(Po, uFlashDir, 0.03) * max(dot(nb, uFlashDir), 0.0);
    // 모서리 어둠: 안으로 꺾인 모서리 둘레 (끝 벽과 만나는 곳은 그 자리에 끝 벽이 있을 때만)
    float hw = 0.5 * uBox.x, dz = P.z + uBox.z, dc = 1e3;
    float dE = opSd(vec2(clamp(P.x, -hw + 0.01, hw - 0.01), clamp(P.y, 0.01, uBox.y - 0.01))) < 0.0 ? dz : 1e3;
    if (h.id <= 1) dc = min(min(P.y, uBox.y - P.y), dE);
    else if (h.id <= 3) dc = min(hw - abs(P.x), dE);
    else if (h.id == 4) dc = min(min(hw - abs(P.x), uBox.y - P.y), P.y);
    else if (h.id == 6) {
      float a = P.x - uOp.x, b = uOp.y - P.x, cc = P.y - uOp.z, d = uArch > 0.0 ? 1e3 : uOp.w - P.y;
      dc = h.mat <= 7 ? min(cc, d) : (h.mat == 8 && uArch > 0.0) ? 1e3 : min(a, b);
    }
    E *= 1.0 - 0.3 * exp(-dc / 0.3);
    if (h.id == 4) for (int i = 0; i < 10; i++) {                             // 끝 벽에서 튀어나온 상자(턱·문틀) 둘레
      if (i >= uNB) break;
      float pz = uBmax[i].z + uBox.z;
      if (pz < 0.004) continue;
      float d = length(max(max(uBmin[i].xy - P.xy, P.xy - uBmax[i].xy), 0.0));
      E *= 1.0 - 0.3 * exp(-d / (0.7 * pz + 0.008));
    }
    float wet = 0.0;
    if (uWetOn > 0 && (h.id == 3 || (h.id == 6 && h.mat == 9))) {          // 문턱 쪽 바닥이 비에 젖고 눈이 쌓인다
      float nz = textureLod(uWm, P.xz * 0.21 + 0.3, 0.0).r, ex = max(max(uOp.x - P.x, P.x - uOp.y), 0.0) * 1.5;
      wet = uWet * (1.0 - smoothstep(0.4, 2.7, dz + ex + (nz - 0.5) * 1.8));
      float sn = uPile * (1.0 - smoothstep(0.1, 1.6, dz + ex + (nz - 0.5) * 1.3 - (textureLod(uWm, P.xz * 0.8, 0.0).b - 0.5) * 0.6));
      alb = mix(alb * (1.0 - 0.45 * wet), vec3(0.86, 0.88, 0.93), sn);
      wet *= 1.0 - sn;
    }
    c = alb * E * uGain * wb;
    if (wet > 0.01) {                                                         // 젖은 바닥에 창 너머 하늘과 끝 벽이 비친다
      vec3 r = vec3(rd.x, -rd.y, rd.z), Q = P + r * ((-uBox.z - P.z) / r.z);
      float inO = smoothstep(-0.05, 0.05, opSd(Q.xy));
      vec2 su = clamp(vec2(uVP.x + uF * r.x / -r.z, uVP.y - uF * r.y / -r.z), uSkyPx.xy, uSkyPx.zw);
      Hit hq;
      hq.id = 4; hq.mat = 4; hq.t = 0.0; hq.P = Q; hq.N = vec3(0.0, 0.0, 1.0);
      vec3 rc = textureLod(uSky, vec2(su.x, uFull.y - su.y) / uFull, 2.5).rgb * inO + (1.0 - inO) * uAlb[4] * giAt(hq) * uGain * wb;
      c = mix(c, rc, (0.04 + 0.96 * pow(1.0 - max(-rd.y, 0.0), 5.0)) * wet * 0.85);
    }
    if (h.id == 4) {                                                          // 시계: 끝 벽에 뚫린 글자. 앞·뒤 구멍이 겹치는 곳으로만 바깥이 보이고, 나머지는 구멍의 안쪽 면
      vec2 sz = uClk.zw - uClk.xy, cf = (P.xy - uClk.xy) / sz;
      if (all(greaterThan(cf, vec2(0.0))) && all(lessThan(cf, vec2(1.0)))) {
        float mf = textureLod(uClock, cf, uClockLod).r;
        if (mf > 0.002) {
          float mb = textureLod(uClock, (P.xy + rd.xy * (uClkT / -rd.z) - uClk.xy) / sz, uClockLod).r;
          float see = min(mf, mb), side = max(mf - see, 0.0);
          vec3 Ein = 0.25 * (s0 + s1) + 0.4 * (s2 + s3) + 0.9 * gi + (uBackOpen > 0 ? 0.3 * uBackGnd : vec3(0.0));
          c = mix(c, alb * Ein * uGain * wb, side);
          if (see > 0.0) c = mix(c, rd.y >= 0.0 ? skyAt(uv, rd) : seaAt(uv, rd), see);
        }
      }
    }
  }
  if (dot(uShaftC, uShaftC) > 1e-12) c += wb * uShaftC * beam(ro, rd, tIn, uSunDir) * hg(dot(rd, uSunDir), 0.6);     // 빛줄기
  if (dot(uMShaftC, uMShaftC) > 1e-14) c += wb * uMShaftC * beam(ro, rd, tIn, uMoonDir) * hg(dot(rd, uMoonDir), 0.6);
  vec2 dq = max(max(uOpenPx.xy - fr, fr - uOpenPx.zw), 0.0);                // 창 둘레가 번진다 (창 사각형에서 멀어질수록 옅게. 하늘 텍스처는 창·시계 둘레만 그려서 그대로 읽으면 네모난 띠가 진다)
  c += uBloom * (1.0 - 0.85 * uNight) * skyAll * exp(-length(dq) / (0.06 * uFull.y));   // 밤에는 노출을 올리니(ae) 번짐은 줄인다 (안 그러면 창 둘레가 안개처럼 뿌옇다)
  vec2 e = (fr / uFull - 0.5) * vec2(uFull.x / uFull.y, 1.0);
  c *= max(0.0, 1.0 - uVig * dot(e, e));
  float ae = mix(1.0, clamp(0.05 / max(luma(skyAll) * uExpo, 1e-6), 1.0, 5.0), uNight);   // 밤: 사진기처럼 노출을 하늘에 맞춘다 (그믐밤에도 방이 까맣지 않고 시계가 읽히게)
  c = pow(aces(c * uExpo * ae), vec3(1.0 / 2.2));
  float n = mix(40.0, 215.0, hash21(floor(gl_FragCoord.xy) * 0.37)) / 255.0;
  c = mix(c, mix(2.0 * c * n, 1.0 - 2.0 * (1.0 - c) * (1.0 - n), step(0.5, c)), uGrain);
  o = vec4(c, 1.0);
}`;

  // 창 너머(바깥)가 보이는 픽셀인가: 비·눈·유성·번개는 거기에만 그린다 (창틀·아치 모서리·벽 두께에 가린 곳은 뺀다)
  const SEE = `
bool outside(vec2 fr) {
  vec3 ro = uCam, rd = rayOf(fr);
  if (rd.z >= 0.0) return false;
  float sf = (-uBox.z - ro.z) / rd.z, sb = (-uBox.z - uThick - ro.z) / rd.z;
  if (opSd((ro + rd * sf).xy) <= 0.0 || opSd((ro + rd * sb).xy) <= 0.0) return false;
  int bi;
  vec3 bn;
  boxT(ro, rd, sb, bi, bn);
  return bi < 0;
}
`;
  const FS_HEAD = `#version 300 es
precision highp float;
precision highp int;
const float PI = 3.14159265;
`;
  // 8. 내리는 것: 사각형을 인스턴스로. 위치는 시각에서 바로 계산하므로 JS 는 씨앗만 올린다. 창 사각형 밖은 가위 시험으로 (step), 창틀·벽 두께에 가린 곳은 FS 에서 버린다
  const VS_FALL = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aS;
uniform int uKind;
uniform float uTime, uWind, uWindT, uPx;   // uWindT: 바람 세기를 시간에 따라 쌓은 값
uniform vec2 uFull;
uniform vec4 uRect;
out vec2 q; out float al; out vec3 tint; flat out int kind;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  float d = aS.z, t = uTime, h = aS.w;
  vec2 pos, ax = vec2(1.0, 0.0), ay = vec2(0.0, 1.0), sz;
  al = 1.0; tint = vec3(1.0);
  if (uKind == 0) {                      // 비
    float sp = mix(1.25, 2.6, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x - uWind * 0.05 * y + uWindT * 0.01), y);
    sz = vec2(mix(0.45, 1.3, d) * uPx, mix(0.022, 0.07, d) * uRect.w);
    ay = normalize(vec2(-uWind * 0.05 * uRect.z / uRect.w, 1.0)); ax = vec2(ay.y, -ay.x);
    al = mix(0.1, 0.34, d);
  } else if (uKind == 1) {               // 눈
    float sp = mix(0.035, 0.12, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x + uWindT * sp * 0.33 + (0.012 + 0.012 * d) * sin(t * (0.5 + h) + aS.y * 40.0)), y);
    sz = vec2(mix(1.1, 7.5, d * d * d) * uPx);
    al = 0.55;
  } else {                               // 꽃잎 (2)·낙엽 (3): 바람에 비스듬히, 돌며
    float sp = uKind == 2 ? mix(0.03, 0.075, d) : mix(0.05, 0.13, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x + uWindT * sp * 0.75 + 0.03 * sin(t * (0.4 + h * 0.6) + aS.y * 30.0)), y);
    float s = (uKind == 2 ? mix(2.2, 6.0, d) : mix(3.0, 10.5, d)) * uPx;
    float a = t * (0.4 + h * 1.5) + h * 40.0, fl = 0.35 + 0.65 * abs(cos(t * (0.8 + h) + h * 20.0));
    ax = vec2(cos(a), sin(a)); ay = vec2(-ax.y, ax.x);
    sz = vec2(s, s * fl);
    al = 0.92;
    float pick = fract(h * 7.3);
    if (uKind == 2) tint = mix(vec3(1.0, 0.76, 0.83), vec3(1.0, 0.9, 0.93), pick);
    else tint = pick < 0.4 ? vec3(0.82, 0.36, 0.1) : pick < 0.72 ? vec3(0.9, 0.62, 0.14) : vec3(0.56, 0.22, 0.1);
  }
  vec2 fr = uRect.xy + pos * uRect.zw + ax * c.x * sz.x + ay * c.y * sz.y;
  q = c; kind = uKind;
  gl_Position = vec4(fr.x / uFull.x * 2.0 - 1.0, 1.0 - fr.y / uFull.y * 2.0, 0.0, 1.0);
}`;
  const FS_FALL = FS_HEAD + `in vec2 q; in float al; in vec3 tint; flat in int kind;
out vec4 o;
uniform vec3 uCol;
${GEOM}
${SEE}
void main() {
  if (!outside(vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y))) discard;
  float a;
  vec3 c = uCol * tint;
  if (kind == 0) { a = pow(1.0 - abs(q.x), 1.5) * (1.0 - abs(q.y)); }
  else if (kind == 1) { a = smoothstep(1.0, 0.25, length(q)); }
  else {
    float y = q.y * 0.5 + 0.5, w = pow(max(sin(3.14159 * pow(y, 0.82)), 0.0), kind == 2 ? 0.7 : 0.85) * (kind == 2 ? 0.8 : 0.72);
    a = smoothstep(0.0, 0.14, w - abs(q.x));
    if (kind == 2 && y > 0.86) a *= smoothstep(0.0, 0.18, abs(q.x) - (y - 0.86) * 0.5);       // 벚꽃잎 끝의 작은 홈
    if (kind == 3) c *= 1.0 - 0.34 * smoothstep(0.08, 0.0, abs(q.x));                          // 잎맥
    c *= 0.8 + 0.25 * y;
  }
  o = vec4(c, a * al);
}`;
  // 유성·번개: 양 끝점과 굵기를 인스턴스로
  const VS_LINE = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP;
layout(location = 1) in vec2 aW;
uniform vec2 uFull;
out vec2 q; out float b;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 d = aP.zw - aP.xy, u = normalize(d), n = vec2(-u.y, u.x);
  vec2 fr = mix(aP.xy - u * aW.x, aP.zw + u * aW.x, c.x) + n * (c.y * 2.0 - 1.0) * aW.x;
  q = vec2(c.y * 2.0 - 1.0, c.x); b = aW.y;
  gl_Position = vec4(fr.x / uFull.x * 2.0 - 1.0, 1.0 - fr.y / uFull.y * 2.0, 0.0, 1.0);
}`;
  const FS_LINE = FS_HEAD + `in vec2 q; in float b;
out vec4 o;
uniform vec3 uCol;
uniform float uTail, uCore;
${GEOM}
${SEE}
void main() {
  if (!outside(vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y))) discard;
  float x = abs(q.x), a = exp(-x * x * 9.0) * 0.55 + uCore * exp(-x * x * 90.0);
  if (uTail > 0.5) a *= pow(q.y, 2.4);
  o = vec4(uCol * a * b, 1.0);
}`;

  // ---------------------------------------------------------------------------
  // GL 도구
  // ---------------------------------------------------------------------------
  let gl = null, cv = null, P = null, R = null, vaoEmpty = null;
  let running = false, raf = 0, timer = 0, building = null, gen = 0;

  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  function program(fs, vs = VS, name = '') {
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`셰이더 ${name}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`링크 ${name}: ${gl.getProgramInfoLog(p)}`);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }   // 배열은 첫 칸 자리로 통째로 올린다
    return { p, u };
  }
  // 값의 모양: 숫자 float, [2·3·4] vec, {int} int, {i1} int 배열, {v2·v3·v4} vec 배열 (Float32Array), {t3} 3D 텍스처, WebGLTexture
  function bindU(pr, u) {
    gl.useProgram(pr.p);
    let unit = 0;
    for (const k in u) {
      const loc = pr.u[k], v = u[k];
      if (loc == null || v == null) continue;
      if (v instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(loc, unit++); }
      else if (v.t3) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, v.t3); gl.uniform1i(loc, unit++); }
      else if (v.int != null) gl.uniform1i(loc, v.int);
      else if (v.i1) gl.uniform1iv(loc, v.i1);
      else if (v.v2) gl.uniform2fv(loc, v.v2);
      else if (v.v3) gl.uniform3fv(loc, v.v3);
      else if (v.v4) gl.uniform4fv(loc, v.v4);
      else if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v.length === 2) gl.uniform2fv(loc, v);
      else if (v.length === 3) gl.uniform3fv(loc, v);
      else if (v.length === 4) gl.uniform4fv(loc, v);
    }
  }
  function draw(pr, to, u) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null);
    gl.viewport(0, 0, to ? to.w : R.W, to ? to.h : R.H);
    bindU(pr, u);
    gl.bindVertexArray(vaoEmpty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function target(w, h, fmt, { mips = false, wrap = gl.CLAMP_TO_EDGE, near = false } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : near ? gl.NEAREST : gl.LINEAR);   // RGBA32F 는 NEAREST 라야 완전한 텍스처다
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  function clearT(...ts) { for (const [x, a] of ts) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearColor(0, 0, 0, a); gl.clear(gl.COLOR_BUFFER_BIT); } }
  function imgTex(img, aniso = 0) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const ex = aniso && gl.getExtension('EXT_texture_filter_anisotropic');
    if (ex) gl.texParameterf(gl.TEXTURE_2D, ex.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    return t;
  }

  // ---------------------------------------------------------------------------
  // 장면 배치
  // ---------------------------------------------------------------------------
  // 끝 벽의 fitH 높이가 화면 높이의 fit 배가 되게 초점 거리를 잡고, aim 이 화면의 (sx, sy) 에 오게 소실점을 옮긴다 (시프트 렌즈)
  function lay(S, Wp, Hp) {
    const [cx, cy] = S.cam, [ax, ay] = S.aim, L = S.L, th = S.thick;
    const f = S.fit * Hp * L / S.fitH;
    const vpX = (S.sx ?? .5) * Wp - f * (ax - cx) / L, vpY = (S.sy ?? .5) * Hp + f * (ay - cy) / L;
    const X = (x, z) => vpX + f * (x - cx) / z, Y = (y, z) => vpY - f * (y - cy) / z;
    const [ox0, ox1, oy0, oy1] = S.op, [kx0, ky0, kx1, ky1] = S.clk;
    const clip = (r) => [clamp(r[0], 0, Wp), clamp(r[1], 0, Hp), clamp(r[2], 0, Wp), clamp(r[3], 0, Hp)];
    const rectAt = (z) => [X(ox0, z), Y(oy1, z), X(ox1, z), Y(oy0, z)];
    const fr = rectAt(L), bk = rectAt(L + th);
    const open = clip([Math.max(fr[0], bk[0]), Math.max(fr[1], bk[1]), Math.min(fr[2], bk[2]), Math.min(fr[3], bk[3])]);   // 바깥이 보이는 곳 (안·바깥 면 구멍이 겹치는 곳)
    const clock = clip([X(kx0, L), Y(ky1, L), X(kx1, L), Y(ky0, L)]);
    const band = .09 * f;                                                     // 지평선 띠: 방에 드는 하늘·바다빛을 재는 곳 (눈에 안 보여도 계산한다)
    const sky = clip([Math.min(fr[0], clock[0]), Math.min(fr[1], clock[1], vpY - band), Math.max(fr[2], clock[2]), Math.max(fr[3], clock[3], vpY + band)]);
    const poly = [];
    if (S.arch > 0) {
      const r = S.arch, ys = oy1 - r, mx = (ox0 + ox1) / 2;
      poly.push([ox0, oy0], [ox1, oy0]);
      for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; poly.push([mx + r * Math.cos(a), ys + r * Math.sin(a)]); }
    } else poly.push([ox0, oy0], [ox1, oy0], [ox1, oy1], [ox0, oy1]);
    const perim = S.arch > 0 ? 2 * (oy1 - S.arch - oy0) + Math.PI * S.arch + (ox1 - ox0) : 2 * (ox1 - ox0 + oy1 - oy0);
    const bmin = new Float32Array(30), bmax = new Float32Array(30), bmat = new Int32Array(10);
    let nb = 0;
    for (const [m, list] of Object.entries(S.boxes || {})) for (const b of list) {
      if (nb >= 10) break;
      bmin.set([b[0], b[1], -L + b[2]], nb * 3); bmax.set([b[3], b[4], -L + b[5]], nb * 3); bmat[nb++] = MAT.indexOf(m);
    }
    return {
      uFull: [Wp, Hp], uVP: [vpX, vpY], uF: f, uCam: [cx, cy, 0], uBox: [S.W, S.H, L], uBack: S.back, uBackTop: S.backTop ?? S.H, uBackOpen: { int: S.backOpen ? 1 : 0 },
      uOp: [ox0, ox1, oy0, oy1], uArch: S.arch || 0, uThick: th, uClk: [kx0, ky0, kx1, ky1], uPerim: perim,
      uNB: { int: nb }, uBmin: { v3: bmin }, uBmax: { v3: bmax }, uBmat: { i1: bmat }, uPoly: { v2: new Float32Array(poly.flat().concat(Array(32).fill(0)).slice(0, 32)) }, uPolyN: { int: poly.length },
      uS: f, uYh: vpY, uXh: vpX, uDist: 1,                                    // loggia 의 구름·하늘 셰이더가 쓰는 카메라 (같은 바늘구멍)
      open, front: clip(fr), clock, sky, band,
    };
  }
  // 재료: 알베도 (선형), [미장 결 배, 굴곡 배, 종류]
  function matsOf(S) {
    const alb = new Float32Array(48), k = new Float32Array(64);
    MAT.forEach((m, i) => {
      let key = m;
      while (key && !S.paint[key]) key = PAINT_UP[key];
      alb.set(srgb(S.paint[key] || '#888888'), i * 3);
      k.set([...(S.tex?.[m] || [1, 1, 0]), 0], i * 4);
    });
    return { alb, k };
  }

  // ---------------------------------------------------------------------------
  // 준비 (켤 때 한 번) · 장면 바꾸기
  // ---------------------------------------------------------------------------
  async function setup() {
    const my = ++gen;
    cv = document.createElement('canvas');
    scene.append(cv);
    const dpr = devicePixelRatio || 1, W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    cv.width = W; cv.height = H;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('webgl2 없음');
    vaoEmpty = gl.createVertexArray();
    const G = HEAD + GEOM;
    P = {
      n3: program(HEAD + NOISE3D, VS, 'n3'), n2: program(HEAD + NOISE2D, VS, 'n2'), ff: program(G + FFF + FS_FF, VS, 'ff'), avg: program(HEAD + FS_AVG, VS, 'avg'),
      gig: program(G + PATCH + FS_GIG, VS, 'gig'), gid: program(G + FFF + PATCH + LIGHT + FS_GID, VS, 'gid'), gib: program(G + FS_GIB, VS, 'gib'), gisum: program(G + FS_GISUM, VS, 'gisum'),
      lut: program(HEAD + FS_LUT, VS, 'lut'), cloud: program(HEAD + FS_CLOUD, VS, 'cloud'), sky: program(HEAD + FS_SKY, VS, 'sky'), comp: program(G + LIGHT + FS_COMP, VS, 'comp'),
      fall: program(FS_FALL, VS_FALL, 'fall'), line: program(FS_LINE, VS_LINE, 'line'), pack: program(HEAD + FS_PACK, VS, 'pack'),
    };
    R = { W, H };
    R.div = H > 1300 ? 3 : 2;
    const SW = Math.ceil(W / R.div), SH = Math.ceil(H / R.div);

    // 잡음 3D: 판 64장을 한 장씩 그린다
    const N = 64, n3 = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_3D, n3);
    gl.texStorage3D(gl.TEXTURE_3D, 7, gl.RGBA8, N, N, N);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, N, N);
    gl.bindVertexArray(vaoEmpty);
    gl.useProgram(P.n3.p);
    for (let z = 0; z < N; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, n3, 0, z);
      gl.uniform1f(P.n3.u.uZ, (z + .5) / N);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.deleteFramebuffer(fb);
    gl.bindTexture(gl.TEXTURE_3D, n3);
    gl.generateMipmap(gl.TEXTURE_3D);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.REPEAT);
    R.n3 = n3;
    R.wm = target(256, 256, gl.RGBA8, { mips: true, wrap: gl.REPEAT });
    draw(P.n2, R.wm, {});
    gl.bindTexture(gl.TEXTURE_2D, R.wm.t); gl.generateMipmap(gl.TEXTURE_2D);

    // 벽: Gallery 의 '미장' 그림과 굴곡을 한 장으로 묶는다 (매 프레임 쓰므로 놓아주지 않는다). 비스듬한 벽이 뭉개지지 않게 이방성 4× (8× 는 0.4ms 더 들고 차이가 거의 없다)
    const [iw, iwn] = await Promise.all([load('textures/gallery/wall.jpg'), load('textures/gallery/wall_n.jpg')]);
    if (my !== gen || !gl) throw new Error('stale');
    const tw = imgTex(iw), tn = imgTex(iwn);
    R.wallP = target(iw.width, iw.height, gl.RGBA8, { mips: true, wrap: gl.REPEAT });
    draw(P.pack, R.wallP, { uW: tw, uN: tn });
    gl.bindTexture(gl.TEXTURE_2D, R.wallP.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    const ani = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.deleteTexture(tw); gl.deleteTexture(tn);

    R.ff = target(Math.ceil(W / 2), Math.ceil(H / 2), gl.RGBA16F);              // 형태 계수 (반 해상도). 열린 뒤쪽 면용 R.ffB 는 그런 장면에서만 만든다
    R.avg = target(4, 1, gl.RGBA16F);
    const GW = 7 * 12, GH = 12;                                                // 되비침 지도 (GLSL 의 GT 와 같게)
    R.gP = target(GW, GH, gl.RGBA32F, { near: true }); R.gN = target(GW, GH, gl.RGBA32F, { near: true });
    R.gS = target(GW, GH, gl.RGBA16F, { near: true }); R.gI = target(GW, GH, gl.RGBA16F);
    R.gPart = target(GW, GH * GK, gl.RGBA16F, { near: true });                // 조각마다 모은 되비침 (6-2)
    R.lut = target(96, 72, gl.RGBA16F);
    R.cloudA = target(SW, SH, gl.RGBA16F); R.cloudB = target(SW, SH, gl.RGBA16F);
    R.sky = target(SW, SH, gl.RGBA16F, { mips: true });

    // 내리는 것의 씨앗
    const MAXF = 1600, seeds = new Float32Array(MAXF * 4);
    for (let i = 0; i < MAXF; i++) { seeds[i * 4] = hash(i, 1); seeds[i * 4 + 1] = hash(i, 2); seeds[i * 4 + 2] = Math.pow(hash(i, 3), 1.6); seeds[i * 4 + 3] = hash(i, 4); }
    R.fallV = gl.createVertexArray();
    gl.bindVertexArray(R.fallV);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    // 유성·번개 조각
    R.lineV = gl.createVertexArray();
    gl.bindVertexArray(R.lineV);
    R.lineB = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
    gl.bufferData(gl.ARRAY_BUFFER, 4096 * 6 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);

    // 시계 글자 (캔버스에 쓴 것을 올린다. 해가 글자로 들 때 그림자를 번지게 하려고 밉맵을 만든다)
    R.clock = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.clock);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    await document.fonts.load(`${T.font} 100px Outfit`).catch(() => {});
    if (my !== gen || !gl) throw new Error('stale');
    applyScene();
    R.ready = true;
  }

  // 장면을 놓는다: 배치·재료, 형태 계수 굽기, 되비침 패치 자리, 하늘을 계산할 곳, 시계 캔버스 크기
  function applyScene() {
    const S = R.S = SCENES[sceneId()], L = R.L = lay(S, R.W, R.H);
    R.sceneId = sceneId();
    const M = matsOf(S);
    R.alb = M.alb; R.matK = M.k;
    draw(P.ff, R.ff, { ...L, uRes: [R.ff.w, R.ff.h], uMode: { int: 0 } });
    if (S.backOpen) {
      R.ffB = R.ffB || target(R.ff.w, R.ff.h, gl.RGBA16F);
      draw(P.ff, R.ffB, { ...L, uRes: [R.ff.w, R.ff.h], uMode: { int: 1 } });
    }
    draw(P.gig, R.gP, { ...L, uOut: { int: 0 } });
    draw(P.gig, R.gN, { ...L, uOut: { int: 1 } });
    clearT([R.gS, 0], [R.gI, 0], [R.cloudA, 1], [R.cloudB, 1]);
    R.giN = 0;
    const [sx0, sy0, sx1, sy1] = L.sky, m = 4 * R.div;                       // 구름·하늘을 계산하는 곳 (v 좌표, 아래가 0) + 하늘 텍스처 몇 칸의 여유
    R.skyR = [(sx0 - m) / R.W, 1 - (sy1 + m) / R.H, (sx1 + m) / R.W, 1 - (sy0 - m) / R.H];
    R.clockK = Math.min(2048 / (S.clk[2] - S.clk[0]), 1.6 * L.uF / S.L);      // 캔버스 px / m
    R.clockLod = Math.max(0, Math.log2(R.clockK * S.L / L.uF));               // 화면 한 픽셀이 덮는 캔버스 칸
    R.clockKey = '';
    lastLUT = lastCloud = -1e9; snowPile = wetLv = -1; ambCache = null;
  }

  function teardown() {
    gen++;
    if (!gl) return;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    gl = cv = P = R = null;
  }

  // ---------------------------------------------------------------------------
  // 시계: 끝 벽에 뚫은 글자 (R = 뚫린 곳). 구멍의 깊이(clockT)는 합성에서 앞·뒤 면을 따로 읽어 낸다
  // ---------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  function updateClock(ms) {
    const d = new Date(ms), text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase().replace(',', '');
    const key = `${text}|${date}|${R.W}|${R.sceneId}|${T.font}`;
    if (R.clockKey === key) return;
    R.clockKey = key;
    const S = R.S, C = S.clock, k = R.clockK, cw = Math.round((S.clk[2] - S.clk[0]) * k), ch = Math.round((S.clk[3] - S.clk[1]) * k);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d');
    const put = (t, y, size, ls) => { x.font = `${T.font} ${Math.round(size)}px Outfit`; x.letterSpacing = `${Math.round(ls)}px`; x.textAlign = 'center'; x.fillText(t, cw / 2 + ls / 2, y); };   // 글자 사이 띄움은 끝에도 붙으므로 반만큼 되민다
    x.fillStyle = 'rgb(255,0,0)';
    put(text, C.timeY * k, C.digit / .7 * k, C.digit * k * .03);
    put(date, C.dateY * k, C.dateH * k, C.dateH * k * .3);
    gl.bindTexture(gl.TEXTURE_2D, R.clock);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);   // 캔버스는 알파를 곱해 저장한다 (loggia.js 와 같은 까닭)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // ---------------------------------------------------------------------------
  // 하늘의 색을 JS 로도 어림한다 (해·달빛의 색, 방에 들어오는 빛). 표(LUT)와 같은 식을 작은 걸음으로
  // ---------------------------------------------------------------------------
  const Rg = 6360e3, Rt = 6440e3, bR = [5.802e-6, 13.558e-6, 33.1e-6], bO = [.65e-6, 1.881e-6, .085e-6];
  function transmit(h, sinE, mie) {
    const r = Rg + h, b = r * sinE, L = -b + Math.sqrt(b * b - r * r + Rt * Rt), n = 14, dt = L / n, c = Math.sqrt(1 - sinE * sinE);
    let a = 0, m = 0, z = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + .5) * dt, hh = Math.hypot(t * c, r + t * sinE) - Rg;
      if (hh < 0) { a += 1 * dt; m += 1 * dt; continue; }
      a += Math.exp(-hh / 8000) * dt; m += Math.exp(-hh / 1200) * dt; z += Math.max(0, 1 - Math.abs(hh - 25e3) / 15e3) * dt;
    }
    return [0, 1, 2].map((k) => Math.exp(-(bR[k] * a + 3.996e-6 * mie * 1.1 * m + bO[k] * z)));
  }
  function scatterJS(rd, Ls, mie) {
    const ro = Rg + 150, dtMax = (() => { const b = ro * rd[1]; return -b + Math.sqrt(b * b - ro * ro + Rt * Rt); })(), n = 8, dt = dtMax / n, gm = .8, bM = 3.996e-6 * mie;
    const mu = rd[0] * Ls[0] + rd[1] * Ls[1] + rd[2] * Ls[2];
    const pR = 3 / (16 * Math.PI) * (1 + mu * mu), pM = 3 / (8 * Math.PI) * (1 - gm * gm) * (1 + mu * mu) / ((2 + gm * gm) * Math.pow(1 + gm * gm - 2 * gm * mu, 1.5));
    let oR = 0, oM = 0;
    const sR = [0, 0, 0], sM = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const t = (i + .5) * dt, p = [rd[0] * t, ro + rd[1] * t, rd[2] * t], r = Math.hypot(...p), h = r - Rg;
      const dR = Math.exp(-h / 8000) * dt, dM = Math.exp(-h / 1200) * dt;
      oR += dR; oM += dM;
      const sinL = (p[0] * Ls[0] + p[1] * Ls[1] + p[2] * Ls[2]) / r;
      if (sinL < -Math.sqrt(Math.max(0, 1 - (Rg / r) ** 2))) continue;
      const tl = transmit(h, sinL, mie);
      for (let k = 0; k < 3; k++) { const v = tl[k] * Math.exp(-(bR[k] * oR + bM * 1.1 * oM)); sR[k] += dR * v; sM[k] += dM * v; }
    }
    return [0, 1, 2].map((k) => sR[k] * bR[k] * pR + sM[k] * bM * pM + sR[k] * bR[k] * .022);
  }
  const AMB_DIRS = [[0, 1, 0], [.7, .5, -.5], [-.7, .5, -.5], [0, .3, -.95], [.5, .2, .85], [-.5, .2, .85]].map((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); });
  function ambientOf(L, mie) {
    const s = [0, 0, 0];
    for (const d of AMB_DIRS) { const c = scatterJS(d, L, mie); for (let k = 0; k < 3; k++) s[k] += c[k]; }
    return s.map((v) => v / AMB_DIRS.length);
  }

  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const lum = (c) => .299 * c[0] + .587 * c[1] + .114 * c[2];
  const SUN_I = 22, SUN_C = 15, SUN_CLOUD = 3.4;      // 대기 표의 해 세기, 땅에 닿는 해, 구름이 받는 해 (loggia.js 와 같다)
  const MIE = [1.3, 1.65, .62, .85];                  // 계절별 대기의 흐린 정도 [봄, 여름, 가을, 겨울]
  const season1 = (t, sw) => sw.reduce((acc, w, i) => acc + t[i] * w, 0);
  const fullnessOf = (E) => (1 - Math.cos(2 * Math.PI * E.moonAge)) / 2;
  const vnoise = (x, s) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash(i, s), hash(i + 1, s), u); };

  let ambCache = null, lastLUT = -1e9, lastCloud = -1e9, phase = 0;
  let wx = 0, wz = 0, lastT = 0, snowPile = -1, wetLv = -1;
  // 바람에 실려 가는 것(구름 그늘·새털구름·비·눈)의 자리는 바람 세기를 시간에 따라 쌓아서 정한다 (wx 처럼).
  //   시각 × 바람으로 하면 날씨가 바뀌거나 설정을 바꿔 바람이 조금만 변해도 자리가 장마다 크게 뛰어 깜빡인다 (시각이 17억 초라 0.0001 만 변해도 수천 칸)
  let windT = 0, gateT = -1;
  // 번개: 치는 순간마다 밝기 펄스 몇 개 + (대개) 창으로 보이는 번개 줄기
  const flash = { next: 0, pulses: [], until: 0, segs: 0, p: [.5, .6], dir: [0, .3, -1], seen: 0 };
  function strike(tn) {
    const n = 2 + Math.floor(Math.random() * 3);
    let t = tn, amp = 1;
    flash.pulses = [];
    for (let i = 0; i < n; i++) { flash.pulses.push([t, amp * (.75 + Math.random() * .5), 45 + Math.random() * 90]); t += 60 + Math.random() * 130; amp *= .78; }
    flash.until = t + 500;
    flash.seen++;
    const L = R.L, [x0, y0, x1, y1] = L.open, vy = L.uVP[1];
    const cx = lerp(x0, x1, .12 + .76 * Math.random()), cy = y0 + Math.max(vy - y0, 20) * (.12 + .3 * Math.random());
    flash.p = [cx / L.uFull[0], 1 - cy / L.uFull[1]];
    const dx = (cx - L.uVP[0]) / L.uF, dy = (vy - cy) / L.uF, dl = Math.hypot(dx, dy, 1);
    flash.dir = [dx / dl, dy / dl, -1 / dl];
    flash.segs = 0;
    if (Math.random() < .35) return;                                   // 번개 줄기 없이 구름 속만 번쩍일 때도 있다
    // 줄기: 창 위 끝 너머에서 내려와 수평선 아래로 사라진다 (창 밖은 FS 에서 자른다)
    const ground = vy + Math.max(y1 - vy, 20) * (.08 + .5 * Math.random()), s = L.uFull[1] / 1800;
    const out = new Float32Array(4096 * 6);
    let o = 0;
    const seg1 = (a, b, w, br) => { if (o < out.length) { out.set([a[0], a[1], b[0], b[1], w, br * (1 - .65 * smooth(vy, ground, b[1]))], o); o += 6; } };
    const walk = (a, ang, len, wid, br, depth) => {
      let p = a, h = 0;
      while (h < len && p[1] < ground) {
        const st = (8 + Math.random() * 26) * s;
        ang = clamp(ang + (Math.random() - .5) * .95, -1.1, 1.1);
        const nx = [p[0] + Math.sin(ang) * st, p[1] + Math.cos(ang) * st];
        seg1(p, nx, wid, br);
        p = nx; h += st;
        if (depth < 3 && Math.random() < .055) walk(p, ang + (Math.random() < .5 ? -1 : 1) * (.5 + Math.random() * .6), len * (.14 + Math.random() * .22), wid * .62, br * .55, depth + 1);
      }
    };
    walk([cx, L.sky[1]], (Math.random() - .5) * .5, 9999, 4.5 * s, 1, 0);
    flash.segs = o / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, o);
  }

  // 설정을 바꾸면 하늘이 몇 초 동안 새 값으로 흐른다. 장면이 바뀌면 바로 새로 놓는다
  let fade = null, lastE = null;
  function setLook(l) {
    const a = skyLook(look), was = sceneId();
    look = fromQuery({ ...LOOK0, ...(l || {}) });
    const b = skyLook(look);
    if (lastE && (a.time !== b.time || a.season !== b.season || a.sky !== b.sky || String(a.only) !== String(b.only))) fade = { from: lastE, t0: performance.now(), dur: 4500 };
    if (R?.ready && sceneId() !== was) applyScene();
    if (running && !raf) { clearTimeout(timer); timer = 0; raf = requestAnimationFrame(loop); }
  }
  function envNow(ms, t) {
    let E = SKY.env(ms, skyLook(look), place, slotBias);
    if (fade) {
      const f = clamp((t - fade.t0) / fade.dur), k = f * f * (3 - 2 * f), A = fade.from;
      if (f >= 1) fade = null;
      else {
        const P2 = {}; for (const key in E.P) P2[key] = lerp(A.P[key], E.P[key], k);
        const sunE = lerp(A.sunE, E.sunE, k), sunA = lerp(A.sunA, E.sunA, k), moonE = lerp(A.moonE, E.moonE, k), moonA = lerp(A.moonA, E.moonA, k);
        E = { ...E, P: P2, sunE, sunA, moonE, moonA, sunDir: SKY.dirOf(sunA, sunE), moonDir: SKY.dirOf(moonA, moonE), season: E.season.map((v, i) => lerp(A.season[i], v, k)) };
      }
    }
    lastE = E;
    return E;
  }
  // 장면에 따라 해·달을 돌려 놓는다 (marina·bianca: 해가 등 뒤에서 들고, 달은 창 너머에 뜬다)
  function turn(E, S) {
    if (!S.sunYaw && !S.moonYaw && !S.mirror) return E;
    const sunA = (S.mirror ? -E.sunA : E.sunA) + (S.sunYaw || 0), moonA = E.moonA + (S.moonYaw || 0);
    return { ...E, sunA, moonA, sunDir: SKY.dirOf(sunA, E.sunE), moonDir: SKY.dirOf(moonA, E.moonE) };
  }

  const TWILIGHT = 3.2;
  const skyElev = (e) => e <= 0 ? e : e * lerp(.45, SKY_K, smooth(6, 30, e));
  const colorElev = (e) => Math.min(e, skyElev(e));

  function shade(E, dtS, ms, S) {
    const p = E.P, sw = E.season, Sdeg = E.sunE;
    const mie = season1(MIE, sw) + p.fog * .9;
    const fullness = fullnessOf(E);
    const moonUp = smooth(-3, 4, E.moonE), nightK = 1 - smooth(-11, -3, Sdeg);
    const moonI = SUN_I * .006 * (.28 + .72 * fullness) * (.2 + .8 * moonUp) * nightK;
    const sunVis = smooth(-2.6, -.6, Sdeg);
    // 해가 지평선 근처일 때 표에는 해를 3.2도 아래로 내리지 않고 밝기만 줄인다 (loggia.js 와 같은 까닭)
    const vE = Sdeg > -9 ? Math.max(colorElev(Sdeg), TWILIGHT) : Sdeg, sinV = Math.sin(vE * Math.PI / 180), twI = smooth(-9, .5, Sdeg);
    const tS = transmit(2500, Math.max(sinV, -.018), mie);
    const useMoon = Sdeg < -8;
    const moonLight = [.62, .7, .95].map((v) => v * .03 * (.3 + .7 * fullness) * moonUp);
    const sunC = useMoon ? moonLight : tS.map((v) => v * SUN_CLOUD * sunVis);
    const tG = transmit(200, Math.max(sinV, 0), mie);
    const lightG = useMoon ? [0, 0, 0] : tG.map((v) => v * SUN_C * smooth(-.6, .6, Sdeg));
    if (!ambCache || performance.now() - ambCache.t > 500 || fade) {
      ambCache = { t: performance.now(), s: ambientOf(SKY.dirOf(E.sunA, vE), mie), m: ambientOf(E.moonDir, mie) };
    }
    const base = [.0024, .0036, .0075];        // 밤하늘의 바탕빛 (대기광)
    const overcast = smooth(.55, 1, p.cover);
    const glow = [.03, .031, .04].map((v) => v * lerp(.15, 1, overcast) * nightK);   // 밤 구름은 먼 불빛을 받는다 (흐리면 더). 그믐밤에도 구름이 보이게
    const amb = [0, 1, 2].map((k) => ambCache.s[k] * SUN_I * 1.15 * twI + ambCache.m[k] * moonI * 1.3 + base[k] + glow[k]);
    const duskK = smooth(-9, -4, Sdeg) * (1 - smooth(4, 14, vE));
    const ambT = mix3(amb, mul3([.66, .56, .98], lum(amb) * 1.15), duskK * .6);
    const ambC = mul3(mix3(ambT, mul3([1, 1, 1], lum(ambT)), overcast * .82), (1 - .8 * p.dark) * lerp(.62, .55, overcast));
    const sunCl = mul3(sunC, (1 - .92 * p.dark) * lerp(1, .35, overcast) * lerp(.42, 1, smooth(1, 14, vE)) * (1 - .55 * p.bow));
    const sunThru = (1 - smooth(.5, .95, p.cover)) * (1 - p.fog * .85) * (1 - .9 * p.bow);
    const ambG = mul3(mix3(amb, mul3([1, 1, 1], lum(amb)), overcast * .7), (1 - .55 * overcast) * (1 - .6 * p.dark));
    const fogC = add3(mul3(ambG, 1.05), mul3(lightG, .025 * sunThru));
    // 번개
    const tn = performance.now();
    if (p.bolt > .5 && look.motion && !paused()) {
      if (flash.next < tn - 60000) flash.next = tn + 1500 + Math.random() * 3000;
      if (tn >= flash.next) { strike(tn); flash.next = tn + 3500 + Math.random() * 11000; }
    }
    let F = 0;
    for (const [t0, a, tau] of flash.pulses) if (tn >= t0) F += a * Math.exp(-(tn - t0) / tau);
    if (tn > flash.until) { F = 0; flash.pulses = []; flash.segs = 0; }
    F = Math.min(F, 2.2);
    const dayK = smooth(-9, 7, vE) * twI;
    const expo = lerp(5.2, .4, dayK) * lerp(1, 1.5, overcast * dayK) * (1 + .5 * p.dark * dayK);
    // 지나가는 구름: 구름이 많을수록 해가 자주, 오래 가린다 (바람에 따라 흐르는 잡음. 처음 자리만 시각에서 잡고, 그다음은 바람만큼 흐른다)
    if (gateT < 0) gateT = (ms / 1000 * .02) % 1e5;
    gateT = (gateT + dtS * (.018 + .02 * p.wind)) % 1e5;
    const tw = gateT;
    const nn = vnoise(tw, 71) * .65 + vnoise(tw * 2.7 + 13, 72) * .35;
    const gate = .18 + .82 * smooth(p.cover * 1.1 - .12, p.cover * 1.1 + .12, nn);
    // 방에 드는 해·달 (π 로 나눈 조도)
    const sunE = mul3(lightG, sunThru * gate * smooth(.5, 3, Sdeg) * T.sun);
    const moonE = mul3([.8, .86, 1], .03 * (.35 + .65 * fullness) * moonUp * nightK * (1 - smooth(.3, .9, p.cover)) * (1 - p.fog * .85));
    // 공기 속 빛줄기: 맑으면 먼지만큼 옅게, 안개·비·눈이면 짙게
    const dens = .3 + 2.2 * p.fog + .5 * Math.max(p.rain, p.snow);
    // 비에 젖고 눈이 쌓인다 (마르고 녹는 데는 시간이 더 걸린다). 처음 켤 때는 이미 그 날씨였던 것처럼
    const wetGoal = S.wet ? smooth(.12, .6, p.rain) : 0, pileGoal = S.wet && p.snow > .2 ? smooth(.2, .7, p.snow) : 0;
    if (wetLv < 0) { wetLv = wetGoal; snowPile = pileGoal; }
    wetLv += (wetGoal - wetLv) * clamp(dtS / (wetGoal > wetLv ? 25 : 150));
    snowPile += (pileGoal - snowPile) * clamp(dtS / (pileGoal > snowPile ? 45 : 90));
    return {
      twI, Fv: F * Math.min(1, 1.1 / expo), F, duskK, amb: ambC, sunCl, sunG: mul3(lightG, sunThru), ambG, fogC, expo, moonI, mie, nightK, useMoon, sunThru, fullness,
      gain: T.gain * lerp(T.night, 1, dayK) * (S.gain ?? 1), dayK, sunE, moonE, shaft: mul3(sunE, T.shaft * dens), mshaft: mul3(moonE, T.shaft * dens), wet: wetLv, pile: snowPile,
      backSky: mul3(ambG, S.backK ?? 1), backGnd: mul3(add3(mul3(sunE, Math.max(E.sunDir[1], 0)), ambG), .3 * (S.backK ?? 1)),   // 열린 뒤쪽: 등 뒤의 하늘, 해·하늘을 받는 땅 (backK: 뒤쪽 지붕이 깊어 덜 보이는 몫)
      // 바다: 물결 높이(바람·비·폭풍), 거칠기, 흰 물마루, 해·달이 물결에 반짝이는 몫
      seaA: .05 + .035 * p.wind + .08 * Math.max(p.rain, p.snow * .5) + .06 * p.bolt, seaS: .002 + .003 * p.wind, seaFoam: smooth(1.4, 2.3, p.wind) * .7,
      glit: sunThru * gate * smooth(-1, 1, Sdeg), glitM: (1 - smooth(.3, .9, p.cover)) * (1 - p.fog * .85) * moonUp,
    };
  }

  let frames = 0, lastU = null;
  function step(force) {
    frames++;
    const t = performance.now(), ms = now(), dtS = Math.min(.5, (t - lastT) / 1000 || .05);
    lastT = t;
    const S = R.S, L = R.L;
    const E = turn(envNow(ms, t), S), p = E.P, U = shade(E, dtS, ms, S);
    lastU = U;
    const tSec = (ms / 1000) % 86400;
    updateClock(ms);

    // 대기 표
    if (force || fade || t - lastLUT > LUT_MS) {
      draw(P.lut, R.lut, { uSunDir: E.sunE > -9 ? SKY.dirOf(E.sunA, Math.min(Math.max(skyElev(E.sunE), TWILIGHT), 86)) : E.sunDir, uMoonDir: E.moonE > 0 ? SKY.dirOf(E.moonA, Math.min(E.moonE * SKY_K, 86)) : E.moonDir, uMie: U.mie, uSunI: SUN_I * U.twI, uMoonI: U.moonI });
      lastLUT = t;
    }
    // 구름
    const wv = 42 * p.wind;
    wx = (wx + wv * dtS) % 90000; wz = (wz + wv * .35 * dtS) % 90000;
    windT = (windT + p.wind * dtS) % 86400;                                  // 새털구름·비·눈이 옆으로 흐른 거리 (바람 × 시간을 쌓은 것)
    const kk = p.kind;
    if (force || t - lastCloud > CLOUD_MS) {
      lastCloud = t;
      const base = lerp(1100, 1000, clamp(kk)) - p.fog * 400, top = base + (kk > 1 ? lerp(3000, 9000, clamp(kk - 1, 0, .5) * 2) : lerp(1000, 3000, clamp(kk)));
      const sig = lerp(.0052, .0115, clamp(kk)) * (1 + p.dark * .7);
      draw(P.cloud, R.cloudB, {
        ...L, uPhase: { int: phase }, uPrev: R.cloudA.t, uSkyR: R.skyR, uWm: R.wm.t, uN3: { t3: R.n3 },
        uMS: lerp(.42, .14, smooth(.55, 1, p.cover)), uCover: p.cover, uKind: kk, uBase: base, uTop: top, uSigma: sig, uScale: 15000, uL: U.useMoon ? E.moonDir : E.sunDir, uWindP: [wx, 0, wz],
      });
      const s = R.cloudA; R.cloudA = R.cloudB; R.cloudB = s;
      phase = (phase + 1) & 3;
    }
    // 하늘과 바다 (무지개 가운데는 해 반대쪽. 해가 앞에 있는 장면은 활이 창을 비스듬히 지나게 왼쪽 아래로 잡았다)
    draw(P.sky, R.sky, {
      ...L, uLUT: R.lut.t, uCloud: R.cloudA.t, uWm: R.wm.t, uSkyR: R.skyR, uBowC: S.bow === 'anti' ? SKY.dirOf(E.sunA + 180, -Math.max(E.sunE, 2)) : SKY.dirOf(-14, -34),
      uDusk: U.duskK, uDay: U.dayK, uFog: p.fog, uCirrus: p.cirrus, uAur: p.aurora * U.nightK * .42, uAurHue: .5 + .5 * Math.sin(ms / 900000 + E.moonAge * 40),
      uBow: p.bow * smooth(4, 12, E.sunE), uFlash: U.Fv, uFlashP: flash.p, uFlashCol: [1.1, 1.15, 1.45], uTime: tSec, uRainV: Math.max(p.rain, p.snow * .9) * .8, uSunCol: U.sunCl, uAmb: U.amb, uFogCol: U.fogC, uCirrusP: [.00012 * windT, .00003 * tSec],
      uSeaH: S.seaH, uSeaA: U.seaA, uSeaFoam: U.seaFoam, uPixA: R.div / L.uF,
    });
    gl.bindTexture(gl.TEXTURE_2D, R.sky.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    // 하늘·바다빛 평균 (네 구역)
    const [ox0, oy0, ox1, oy1] = L.open, vy = L.uVP[1], V = (y) => 1 - y / R.H;
    draw(P.avg, R.avg, { uSky: R.sky.t, uSkyB: [ox0 / R.W, V(vy - 2 * R.div), ox1 / R.W, V(Math.min(oy0, vy - L.band))], uSeaB: [ox0 / R.W, V(vy + L.band), ox1 / R.W, V(vy + 2 * R.div)] });
    // 되비침: 처음에는 여러 번 돌려 바로 맞추고, 그다음은 프레임마다 한 번 (패치마다 받는 빛 → 조각별로 모으기 → 더하기)
    const giU = { ...L, uAvg: R.avg.t, uGI: R.gI.t, uClock: R.clock, uClockK: R.clockK, uClkT: S.clockT, uSunE: U.sunE, uMoonE: U.moonE, uSunDir: E.sunDir, uMoonDir: E.moonDir, uBackSky: U.backSky, uBackGnd: U.backGnd, uAlb: { v3: R.alb } };
    const giB = { ...L, uGP: R.gP.t, uGN: R.gN.t, uGS: R.gS.t };
    const nIt = R.giN === 0 ? 12 : R.giN < 24 ? 4 : 1;
    for (let i = 0; i < nIt; i++) {
      draw(P.gid, R.gS, giU);
      draw(P.gib, R.gPart, giB);
      draw(P.gisum, R.gI, { uPart: R.gPart.t });
    }
    R.giN += nIt;
    // 합성 (uniform 묶음은 R.uComp 에 남겨 측정 때 다시 쓴다)
    draw(P.comp, null, R.uComp = {
      ...L, uFF: R.ff.t, uFFB: (R.ffB || R.ff).t, uAvg: R.avg.t, uSky: R.sky.t, uCloud: R.cloudA.t, uWm: R.wm.t, uWallP: R.wallP.t, uClock: R.clock, uGIt: R.gI.t,
      uAlb: { v3: R.alb }, uMatK: { v4: R.matK }, uGIk: T.gi * (S.gi ?? 1), uGISat: T.giSat, uWetOn: { int: S.wet ? 1 : 0 },
      uSkyPx: [ox0, oy0, ox1, Math.min(oy1, vy)], uOpenPx: L.open, uWallTile: [T.tile[0], T.tile[1], 0, 0], uPlaster: T.plaster, uBump: T.bump, uClockK: R.clockK, uClockLod: R.clockLod, uClkT: S.clockT,
      uNight: U.nightK, uWB: T.wb * lerp(.25, 1, U.dayK), uExpo: U.expo, uGain: U.gain, uGrain: T.grain, uVig: T.vignette, uSunV: smooth(-1.2, .4, E.sunE) * (1 - p.bow) * (1 - p.fog * .8), uMoonR: .0158, uAge: E.moonAge,
      uStars: U.nightK * (1 - p.fog * .9) * .016 / (U.expo * .17 + .001), uTime: tSec, uWet: U.wet, uPile: U.pile, uFlash: U.Fv, uFlashCol: [1.4, 1.5, 1.9], uFlashDir: flash.dir, uBloom: .022,
      uSunDir: E.sunDir, uMoonDir: E.moonDir, uSunE: U.sunE, uMoonE: U.moonE, uSunCol: U.useMoon ? [0, 0, 0] : U.sunG, uMoonCol: mul3([.95, .96, 1], .02 * (.5 + .5 * U.fullness)),
      uShaftC: U.shaft, uMShaftC: U.mshaft, uBackSky: U.backSky, uBackGnd: U.backGnd,
      uSeaH: S.seaH, uSeaA: U.seaA, uSeaS: U.seaS, uGlit: U.glit, uGlitM: U.glitM,
    });
    // 내리는 것: 창 사각형 안에만 (가위 시험). 창틀·아치 모서리에 가린 곳은 FS 가 버린다
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.floor(ox0), Math.floor(R.H - oy1), Math.ceil(ox1 - ox0), Math.ceil(oy1 - oy0));
    const box = [ox0, oy0, ox1 - ox0, oy1 - oy0];
    const tone = (v) => Math.pow(clamp(v * U.expo / (v * U.expo + .6)), 1 / 2.2);
    const skyB = tone(lum(U.ambG) * 1.2);
    const px = L.uFull[1] / 1800;
    const fall = (kind, n, col) => {
      if (n < 1) return;
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bindU(P.fall, { ...L, uKind: { int: kind }, uTime: tSec, uWind: p.wind, uWindT: windT, uPx: px * 1.6, uRect: box, uCol: col });
      gl.bindVertexArray(R.fallV);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(1600, Math.round(n)));
      gl.disable(gl.BLEND);
    };
    fall(0, p.rain * 1000, mix3([skyB, skyB, skyB], [1, 1, 1], .45));
    fall(1, p.snow * 1300, mix3([skyB, skyB, skyB * 1.04], [1, 1, 1], .55));
    // 유성
    if (p.meteor > .05) {
      const per = 1.5, b0 = Math.floor(tSec / per), o = new Float32Array(6 * 6);
      let n = 0;
      for (let i = 0; i < 6; i++) {
        const b = b0 - i, age = tSec - b * per, life = .55 + hash(b, 11) * .7;
        if (age > life || hash(b, 10) > .55 * p.meteor) continue;
        const x0 = box[0] + box[2] * hash(b, 12), y0 = box[1] + Math.max(vy - box[1], 20) * (.02 + .6 * hash(b, 13)), a = 2.1 + hash(b, 14) * 1.0, len = (200 + 280 * hash(b, 15)) * px, k = age / life;
        const hx = x0 + Math.cos(a) * len * k, hy = y0 + Math.sin(a) * len * k, tailK = Math.max(0, k - .5);
        const tx = x0 + Math.cos(a) * len * tailK, ty = y0 + Math.sin(a) * len * tailK;
        o.set([tx, ty, hx, hy, 2.2 * px, Math.sin(Math.PI * clamp(k * 1.05)) * (.6 + hash(b, 16) * .4)], n * 6); n++;
      }
      if (n) {
        gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, o, 0, n * 6);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        bindU(P.line, { ...L, uCol: [.96, .98, 1], uTail: 1, uCore: 1.6 });
        gl.bindVertexArray(R.lineV);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.disable(gl.BLEND);
      }
    }
    // 번개 줄기
    if (flash.segs && U.F > .03) {
      gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      bindU(P.line, { ...L, uCol: mul3([.86, .9, 1.1], Math.min(1, U.F * 1.5)), uTail: 0, uCore: 1.2 });
      gl.bindVertexArray(R.lineV);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flash.segs);
      gl.disable(gl.BLEND);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    return { E, U };
  }

  function loop() {
    raf = 0;
    if (!running) return;
    const { E, U } = step(false);
    const busy = E.P.rain > .02 || E.P.snow > .02 || E.P.meteor > .02;
    if (U.F > .002 || flash.pulses.length) raf = requestAnimationFrame(loop);
    else timer = setTimeout(() => { timer = 0; if (running) raf = requestAnimationFrame(loop); }, look.motion ? 1000 / (busy ? FPS_BUSY : FPS_CALM) : 20000);
  }
  function start() {
    if (running) return;
    running = true;
    if (gl && R?.ready) { loop(); return; }
    if (building) return;
    building = setup()
      .then(() => { building = null; if (running) loop(); })
      .catch((e) => { building = null; if (e?.message !== 'stale') console.error('cielo:', e); running = false; teardown(); });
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
  const rebuild = window.cieloRebuild = () => { const was = running; stop(); teardown(); if (was || active()) sync(); };
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => {
    if (!gl) return;
    const dpr = devicePixelRatio || 1;
    if (Math.round(innerWidth * dpr) !== R.W || Math.round(innerHeight * dpr) !== R.H) rebuild();
  });
  const inv = window.__TAURI__?.core?.invoke;
  inv?.('get_config').then((c) => { place = c?.weather || null; setLook(c?.looks?.cielo); }).catch(() => {});
  window.__TAURI__?.event?.listen('theme-look', (e) => setLook(e.payload?.cielo));
  window.__TAURI__?.event?.listen('wall-state', (e) => {      // 위젯 창이 고른 창 (Cielo·Bianca·Ocra·Marina). 만드는 중이면 setup 끝의 applyScene 이 읽는다
    const s = e.payload?.scene;
    if (!SCENES[s] || s === wallScene) return;
    const was = sceneId();
    wallScene = s;
    if (R?.ready && sceneId() !== was) applyScene();
  });
  sync();

  // 미리보기·측정용
  window.__cielo = {
    ready: () => !!R?.ready,
    frame: () => { step(false); return 0; },
    frames: () => frames,
    settle: (n = 6) => { for (let i = 0; i < n; i++) step(true); return 0; },
    look: (l) => setLook({ ...look, ...l }),
    scene: (id) => setLook({ ...look, scene: id }),
    strike: () => strike(performance.now()),
    env: () => lastE,
    probe: () => {
      const rd = (t, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); const a = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, a); return a; };
      const r3 = (v) => [...v].map((x) => +x.toFixed(4)), a = rd(R.avg, 4, 1), g = rd(R.gI, 84, 12);
      const tile = (k) => { const s = [0, 0, 0]; for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) for (let c = 0; c < 3; c++) s[c] += g[(y * 84 + k * 12 + x) * 4 + c] / 144; return r3(s); };
      return { avg: [0, 1, 2, 3].map((i) => r3(a.slice(i * 4, i * 4 + 3))), gi: [0, 1, 2, 3, 4, 5, 6].map(tile), sunE: r3(lastU.sunE), moonE: r3(lastU.moonE), gain: lastU.gain, expo: lastU.expo, wet: lastU.wet, pile: lastU.pile, giN: R.giN };
    },
    // GPU 시간 (ms): 타이머 쿼리가 있으면 그것으로, 없으면 gl.finish 로 기다린 CPU 시간
    gpu: async (n = 8) => {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), out = [];
      for (let i = 0; i < n; i++) {
        if (ext) {
          const qq = gl.createQuery();
          gl.beginQuery(ext.TIME_ELAPSED_EXT, qq); step(false); gl.endQuery(ext.TIME_ELAPSED_EXT);
          for (let k = 0; k < 100 && !gl.getQueryParameter(qq, gl.QUERY_RESULT_AVAILABLE); k++) await new Promise((r) => setTimeout(r, 16));
          out.push(+(gl.getQueryParameter(qq, gl.QUERY_RESULT) / 1e6).toFixed(2));
          gl.deleteQuery(qq);
        } else { gl.finish(); const t0 = performance.now(); step(false); gl.finish(); out.push(+(performance.now() - t0).toFixed(2)); }
      }
      return { timer: !!ext, ms: out };
    },
    dbg: () => ({ gl, R, P, draw }),
    info: () => R && { W: R.W, H: R.H, div: R.div, scene: R.sceneId, look: { ...look }, sky: skyLook(look), id: lastE?.id, lay: R.L },
  };
})();

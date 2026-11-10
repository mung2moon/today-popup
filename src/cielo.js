// Cielo: 한 점 투시의 깊은 방. 끝 벽이 통째로 열려 하늘이 보이고, 그 위 상인방에 시각이 뚫려 있다 (글자 사이로도 하늘이 보인다).
// 하늘(대기·구름·별·달·오로라·무지개·비·눈·번개)은 loggia.js 와 같은 방식이고, 날씨표·해와 달의 자리는 loggia-sky.js 를 같이 쓴다.
// 방의 빛은 하늘을 따른다: 열린 끝으로 드는 하늘빛(면광원), 해·달이 벽과 바닥에 떨어뜨리는 열린 끝·글자 모양의 빛,
// 그 빛이 되비친 색, 공기 속 빛줄기, 번개. 비가 오면 문턱 쪽 바닥이 젖어 하늘을 비추고, 눈이 오면 쌓인다.
//
// 세상 좌표는 미터. 눈 = (0, eye, 0) 에서 -z 쪽(열린 끝)을 본다. loggia-sky.js 의 dirOf 와 같은 방향이다 (밖이 -z)
//   방: x -W/2..W/2 (왼쪽·오른쪽 벽), y 0..H (바닥·천장), 끝 벽 면 z = -L. 그 면의 0..open 은 열려 있고 open..H 는 상인방 (두께 thick)
// 그리는 차례 (WebGL2)
//   1. 굽기 (켤 때·크기가 바뀔 때 한 번, 반 해상도): 각 점이 열린 끝의 네 구역(아래·위 × 왼쪽·오른쪽)을 보는 몫 (형태 계수)
//   2. 대기 표 (수 초에 한 번), 3. 구름 (끝 벽 사각형 안만, 초당 10번), 4. 하늘 (매 프레임): loggia.js 와 같다. 지평선 아래는 옅은 안개 바다
//   5. 하늘빛 평균 (매 프레임, 4 픽셀): 네 구역의 하늘 밝기. 방은 이 넷과 형태 계수로 하늘빛을 받는다
//   6. 합성 (화면 해상도): 방(Gallery 와 같은 미장 질감) + 하늘 + 해·달 조각 + 되비침 + 빛줄기 + 젖은 바닥·쌓인 눈 + 시계 글자
//   7. 내리는 것 (인스턴스): 비·눈·유성·번개. 열린 끝 사각형 안에만 그린다 (가위 시험)
// 테마가 cielo 일 때만 돌고, 바탕화면이 덮이면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다.
// 미리보기: wall.html?theme=cielo&time=dusk&season=winter&sky=rain&at=17:30&date=2026-11-09
//   time: real|dawn|day|dusk|night, season: real|spring|summer|autumn|winter, sky: 하나 고정 (loggia-sky.js 의 id),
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

  // 설정의 Cielo 꾸미기 (looks.cielo). 기본값은 settings.js 의 LOOK0 과 같다
  //   skies: 랜덤으로 돌릴 날씨들 (하나면 그 날씨로 고정). 꽃잎·낙엽은 창과 하늘만 두는 테마라 뺐다
  const SKIES = ['clear', 'clouds', 'fog', 'rain', 'storm', 'snow', 'aurora', 'meteor', 'bow'];
  const LOOK0 = { skies: SKIES, time: 'real', season: 'real', pace: 'often', motion: true };
  const fromQuery = (l) => {
    for (const k of ['time', 'season', 'pace']) if (q.get(k)) l[k] = q.get(k);
    if (q.get('sky')) l.skies = [q.get('sky')];
    if (q.get('skies')) l.skies = q.get('skies').split(',');
    if (q.get('motion') === '0') l.motion = false;
    return l;
  };
  let look = fromQuery({ ...LOOK0 }), place = null;
  // loggia-sky.js 의 env 가 받는 모양으로: 하나면 고정, 여럿이면 그 안에서 랜덤. 일부만 골랐으면 철이 아닌 날씨도 가끔 나오게 (floor)
  function skyLook(l) {
    let s = (Array.isArray(l.skies) ? l.skies : SKIES).filter((x) => SKIES.includes(x));
    if (!s.length) s = SKIES;
    return { time: l.time, season: l.season, pace: l.pace, sky: s.length === 1 ? s[0] : 'random', only: s, floor: s.length < SKIES.length ? .6 : 0 };
  }
  const slotBias = +(q.get('slot') || 0);

  // 조절 값. 미리보기 콘솔에서 cieloTune.x = …; 로 움직여 보고 (방 치수를 바꿨으면 cieloRebuild()) 정한 값을 여기로 옮긴다
  const T = window.cieloTune = Object.assign({
    W: 3.6, H: 4.1, L: 8.6, eye: 1.12, open: 3.0, thick: .45, back: 2,   // 방 폭·높이·깊이, 눈높이, 열린 끝 높이, 상인방 두께, 눈 뒤로 이어지는 길이 (m)
    fit: .6,                                       // 끝 벽(열린 끝 + 상인방) 높이가 화면 높이의 몇 배인가
    // 칠 (sRGB). 왼쪽 벽 산호, 오른쪽 벽 장밋빛, 천장 옥스블러드, 바닥 자두빛, 상인방은 천장과 같은 색
    left: '#e3967e', right: '#c98e99', ceil: '#8c4a50', floor: '#6c5361', lintel: '#8c4a50',
    plaster: .32, bump: .24, tile: [3.2, 1.9],     // Gallery '미장' 벽과 같은 그림, 결·굴곡 세기
    // 시계: 상인방 위 끝에서부터 잰 자리 (m). digit 숫자 높이, timeY 숫자 바닥선, dateH 날짜 글자 크기, dateY 날짜 바닥선, reveal 글자 구멍 윗면이 보이는 폭
    digit: .5, timeY: .68, dateH: .115, dateY: .92, reveal: .014,
    wb: .55, gain: 12, night: .2, fill: 6, fillSat: .5, sun: .05, shaft: .012, bounce: 1, grain: .1, vignette: .26,
    // wb 화이트 밸런스(밤에는 덜 해서 푸른 기를 남긴다), gain 방 밝기, night 밤의 방 밝기 배 (밤에는 열린 끝이 방보다 밝아야 밤 같다),
    // fill 되비침 세기(물리값의 배), fillSat 되비친 빛의 채도 (붉은 방은 되비칠수록 붉어지는데 그대로면 너무 짙다), sun 해 조각, shaft 빛줄기, bounce 해 조각의 되비침
  }, window.CIELO_TUNE || {});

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

  // 방의 모양: 눈에서 나간 선이 처음 닿는 면. 굽기와 합성이 같이 쓴다
  const GEOM = `
uniform vec2 uFull, uVP;
uniform float uF, uEye, uOpen, uLin;
uniform vec3 uBox;          // W, H, L
vec3 rayOf(vec2 fr) { return normalize(vec3((fr.x - uVP.x) / uF, (uVP.y - fr.y) / uF, -1.0)); }
// id: 0 왼쪽 벽, 1 오른쪽 벽, 2 천장, 3 바닥, 4 상인방 앞면, 5 상인방 밑면, 6 하늘 (열린 끝). t: 닿는 거리
int hitRoom(vec3 ro, vec3 rd, out float t) {
  float hw = 0.5 * uBox.x;
  float tx = rd.x > 0.0 ? (hw - ro.x) / rd.x : rd.x < 0.0 ? (-hw - ro.x) / rd.x : 1e9;
  float ty = rd.y > 0.0 ? (uBox.y - ro.y) / rd.y : rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  float tz = (uBox.z + ro.z) / max(-rd.z, 1e-6);
  t = min(min(tx, ty), tz);
  if (t == tz) {
    if (ro.y + rd.y * tz >= uOpen) return 4;
    if (rd.y > 0.0) { float ts = (uOpen - ro.y) / rd.y; if (ts < (uBox.z + uLin + ro.z) / -rd.z) { t = ts; return 5; } }
    return 6;
  }
  return t == tx ? (rd.x > 0.0 ? 1 : 0) : (rd.y > 0.0 ? 2 : 3);
}
vec3 normalOf(int id) { return id == 0 ? vec3(1.0, 0.0, 0.0) : id == 1 ? vec3(-1.0, 0.0, 0.0) : id == 3 ? vec3(0.0, 1.0, 0.0) : id == 4 || id == 6 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, -1.0, 0.0); }
// 면 위의 2D 좌표와 그 축 (미장 그림·굴곡을 붙이는 방향). 열: 그림 가로축, 세로축, 면의 법선
vec2 coordOf(int id, vec3 P) { return id == 0 ? vec2(-P.z, P.y) : id == 1 ? vec2(P.z, P.y) : id == 3 ? vec2(P.x, -P.z) : id == 4 || id == 6 ? P.xy : P.xz; }
mat3 frameOf(int id) {
  if (id == 0) return mat3(vec3(0.0, 0.0, -1.0), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0));
  if (id == 1) return mat3(vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vec3(-1.0, 0.0, 0.0));
  if (id == 3) return mat3(vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, -1.0), vec3(0.0, 1.0, 0.0));
  if (id == 4 || id == 6) return mat3(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0));
  return mat3(vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, -1.0, 0.0));
}
`;

  // 1. 굽기: 끝 벽 면의 사각형이 점 P(법선 N)에서 보이는 몫 (다각형 형태 계수, Lambert). 방 안은 볼록해서 가리는 것이 없다
  //    r 아래 왼쪽, g 아래 오른쪽, b 위 왼쪽, a 위 오른쪽 (열린 끝을 가로세로 반으로)
  const FS_FF = `uniform vec2 uRes;
float ffRect(vec3 P, vec3 N, vec2 x, vec2 y) {
  float zz = -uBox.z;
  vec3 c[4];
  c[0] = vec3(x.x, y.x, zz); c[1] = vec3(x.y, y.x, zz); c[2] = vec3(x.y, y.y, zz); c[3] = vec3(x.x, y.y, zz);
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    vec3 a = normalize(c[i] - P), b = normalize(c[(i + 1) & 3] - P), cr = cross(a, b);
    float l = length(cr);
    if (l > 1e-7) s += acos(clamp(dot(a, b), -1.0, 1.0)) * dot(N, cr / l);
  }
  return abs(s) / (2.0 * PI);
}
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uFull / uRes);
  vec3 ro = vec3(0.0, uEye, 0.0), rd = rayOf(fr);
  float t;
  int id = hitRoom(ro, rd, t);
  if (id >= 4) { o = vec4(0.0); return; }
  vec3 P = ro + rd * min(t, 60.0), N = normalOf(id);
  P.z = max(P.z, -uBox.z + 0.002);
  float hw = 0.5 * uBox.x, hm = 0.5 * uOpen;
  o = vec4(ffRect(P, N, vec2(-hw, 0.0), vec2(0.0, hm)), ffRect(P, N, vec2(0.0, hw), vec2(0.0, hm)),
           ffRect(P, N, vec2(-hw, 0.0), vec2(hm, uOpen)), ffRect(P, N, vec2(0.0, hw), vec2(hm, uOpen)));
}`;

  // 5. 하늘빛 평균: 픽셀 k 가 구역 k 의 하늘 밝기 (0 아래 왼쪽, 1 아래 오른쪽, 2 위 왼쪽, 3 위 오른쪽).
  //    눈높이에서 본 지평선 아래 안개는 방 안 대부분의 자리에서는 하늘로 보이므로, 지평선 위만 잰다
  const FS_AVG = `uniform sampler2D uSky;
uniform vec4 uOpenUV;   // 열린 끝의 하늘: 왼쪽 u, 오른쪽 u, 지평선 v, 위 끝 v (v 는 아래가 0)
void main() {
  int k = int(gl_FragCoord.x);
  float xm = 0.5 * (uOpenUV.x + uOpenUV.y), vm = mix(uOpenUV.z, uOpenUV.w, 0.45);
  vec2 x = (k & 1) == 0 ? vec2(uOpenUV.x, xm) : vec2(xm, uOpenUV.y);
  vec2 y = k < 2 ? vec2(uOpenUV.z, vm) : vec2(vm, uOpenUV.w);
  vec3 s = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 6; i++) {
    vec2 f = (vec2(float(i), float(j)) + 0.5) / vec2(6.0, 4.0);
    s += textureLod(uSky, vec2(mix(x.x, x.y, f.x), mix(y.x, y.y, f.y)), 2.0).rgb;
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
uniform float uS, uYh, uEye, uDist, uCover, uKind, uBase, uTop, uSigma, uScale, uMS;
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
  vec3 rd = normalize(vec3((fr.x - 0.5 * uFull.x) / uS, (uYh - fr.y) / uS, -uDist));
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

  // 4. 하늘
  const FS_SKY = `uniform vec2 uFull, uWindC;
uniform float uS, uYh, uEye, uDist, uFog, uCirrus, uAur, uBow, uFlash, uTime, uRainV, uAurHue, uDusk, uDay;
uniform vec3 uSunCol, uAmb, uFogCol, uFlashCol;
uniform vec2 uFlashP;
uniform sampler2D uLUT, uCloud, uWm;
uniform vec4 uSkyR;
uniform vec3 uBowC;   // 무지개 가운데 (해 반대쪽)
${LUT_RANGE}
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
void main() {
  if (any(lessThan(v, uSkyR.xy)) || any(greaterThan(v, uSkyR.zw))) { o = vec4(0.0); return; }
  vec2 fr = vec2(v.x * uFull.x, (1.0 - v.y) * uFull.y);
  vec3 rd = normalize(vec3((fr.x - 0.5 * uFull.x) / uS, (uYh - fr.y) / uS, -uDist));
  vec3 c = textureLod(uLUT, lutUV(rd.y < 0.012 ? normalize(vec3(rd.x, 0.012, rd.z)) : rd), 0.0).rgb;   // 지평선 아래는 지평선 빛이 안개로 이어진다 (표의 아래 줄은 땅에 막힌 어두운 빛)
  c *= mix(vec3(1.0), vec3(0.5, 0.68, 1.45), uDusk * smoothstep(0.03, 0.3, rd.y));
  c += uDusk * vec3(0.012, 0.022, 0.06) * smoothstep(0.0, 0.3, rd.y);
  c = mix(c, mix(vec3(luma(c)), c, 0.75) * vec3(1.07, 0.88, 0.98), uDusk * exp(-abs(rd.y) / 0.09));   // 노을 띠: 레몬빛을 살구빛으로 (한 번 산란한 표는 노랑이 짙다)
  c = mix(c, vec3(luma(c)) * vec3(0.93, 0.98, 1.08), uDay * (1.0 - uDusk) * 0.6 * exp(-max(rd.y, 0.0) / 0.07));   // 낮의 지평선: 여러 번 산란해 희고 푸르다 (한 번 산란한 표만으로는 누렇다. Loggia 에서는 산이 가렸다)
  c = mix(c, vec3(luma(c)) * vec3(0.72, 0.86, 1.3), (1.0 - uDay) * 0.65);   // 밤: 달빛 하늘도 푸르게 (사람 눈의 밤 시각처럼. 달 둘레 지평선이 누렇게 뜨지 않게)
  c += (1.0 - uDay) * vec3(0.0016, 0.0024, 0.005) * (0.6 + 0.8 * exp(-max(rd.y, 0.0) / 0.12));   // 밤하늘의 바탕빛 (대기광·먼 불빛, 지평선 쪽이 밝다). 그믐밤에도 열린 끝이 까맣지 않게
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (uAur > 0.001) c += aurora(rd, jit) * uAur * 0.5;
  if (uCirrus > 0.001 && rd.y > 0.0) {   // 새털구름: 아주 높은 판 하나
    vec2 pc = rd.xz / max(rd.y, 0.035);
    float s = textureLod(uWm, pc * vec2(0.022, 0.05) + uWindC * uTime, 0.0).g;
    float a = smoothstep(0.52, 0.86, s) * uCirrus * smoothstep(0.02, 0.1, rd.y);
    c = mix(c, uSunCol * 0.42 + uAmb * 0.75, a * 0.62);
  }
  vec2 cpx = 0.75 / vec2(textureSize(uCloud, 0)), vq = v;
  if (rd.y < 0.02) vq.y = max(v.y, 1.0 - (uYh - 0.02 * uS) / uFull.y);   // 지평선 아래 안개 바다는 지평선 바로 위 구름의 빛을 이어 받는다 (흐린 날 아래만 환하지 않게)
  vec4 cl = 0.25 * (texture(uCloud, vq + cpx) + texture(uCloud, vq - cpx) + texture(uCloud, vq + vec2(cpx.x, -cpx.y)) + texture(uCloud, vq + vec2(-cpx.x, cpx.y)));
  c = c * cl.a + uSunCol * cl.r + uAmb * cl.g;
  if (uFlash > 0.001) {
    vec2 e = (v - uFlashP) * vec2(uFull.x / uFull.y, 1.0);
    c += uFlashCol * uFlash * (cl.g * 1.5 + 0.12) * exp(-dot(e, e) / 0.09);
  }
  if (uBow > 0.001) {                    // 무지개: 해가 등 뒤라 등 뒤 해의 반대쪽을 중심으로 반지름 42도
    vec3 B = uBowC;
    float th = acos(clamp(dot(rd, B), -1.0, 1.0)) * 180.0 / PI;
    float x = (th - 41.4) / 1.55;
    vec3 bow = bowCol(x) * smoothstep(1.9, 1.0, abs(x));
    float y2 = (th - 51.2) / 2.3;
    vec3 sec = bowCol(-y2) * smoothstep(1.9, 1.0, abs(y2)) * 0.28;
    float inside = smoothstep(41.0, 30.0, th) * 0.1;
    float fade = smoothstep(-0.02, 0.05, rd.y) * (0.45 + 0.55 * cl.a);
    c += (bow + sec) * uBow * fade * (0.95 * luma(uAmb) + 0.25) + vec3(inside) * uBow * luma(uAmb) * 0.5;
  }
  if (uRainV > 0.001) {                  // 멀리 내리는 비: 세로 결이 있는 옅은 막
    float n = textureLod(uWm, vec2(rd.x * 2.4, rd.y * 0.16 + uTime * 0.09), 0.0).b;
    c = mix(c, uFogCol, uRainV * (0.35 + 0.65 * smoothstep(0.35, 0.7, n)) * exp(-max(rd.y, 0.0) * 7.0) * 0.55);
  }
  if (uFog > 0.001) c = mix(c, uFogCol, uFog * (0.5 + 0.5 * exp(-max(rd.y, 0.0) * 16.0)) * mix(0.82, 1.0, textureLod(uWm, rd.xy * 0.5 + uTime * 0.002, 0.0).r));
  if (rd.y < 0.0) {                      // 지평선 아래: 끝없는 안개 바다. 아래로 갈수록 조금 짙고, 느리게 흐르는 결이 있다
    float k = smoothstep(0.0, -0.13, rd.y), m = textureLod(uWm, rd.xz / max(-rd.y, 0.02) * 0.012 + vec2(uTime * 0.0011, 0.0), 0.0).r;
    c = mix(c, mix(vec3(luma(c)), c, 0.55) * vec3(0.86, 0.8, 0.9) * (0.93 + 0.14 * m), k);
  }
  o = vec4(c, 1.0);
}`;

  // 6. 합성 (화면 해상도). 방의 색 = 알베도 × 받는 빛(π 로 나눈 조도) × uGain.
  //    uGain: 사진가가 방 안에 노출을 맞추듯 방을 하늘보다 밝게 보여 준다 (하늘은 그대로라 날아가지 않는다)
  const FS_COMP = `uniform vec4 uSkyPx, uWallTile;
uniform vec2 uFlashP;
uniform float uNight, uWB, uExpo, uGain, uGrain, uVig, uSunV, uMoonR, uAge, uStars, uTime, uWet, uPile, uFlash, uBloom, uBounceA, uClockK, uPlaster, uBump;
uniform vec3 uSunDir, uMoonDir, uSunE, uMoonE, uSunCol, uMoonCol, uFlashCol, uFlashDir, uBounceP, uBounceN, uBounceC, uFill, uRhoK, uShaftC, uMShaftC;
uniform vec3 uPaintL, uPaintR, uPaintC, uPaintF, uPaintT;
uniform sampler2D uFF, uAvg, uSky, uCloud, uWm, uWall, uWallN, uClock;
vec3 paintOf(int id) { return id == 0 ? uPaintL : id == 1 ? uPaintR : id == 3 ? uPaintF : id >= 4 ? uPaintT : uPaintC; }
vec3 plaster(vec2 p, vec3 col, out vec3 n) {          // gallery.js·loggia.js 의 벽과 같은 미장: 두 배율·각도를 섞어 반복을 숨긴다
  vec2 tu = p / uWallTile.x, tv = mat2(0.8, 0.6, -0.6, 0.8) * p / uWallTile.y + 0.37;
  float d1 = texture(uWall, tu).r;
  vec3 n1 = texture(uWallN, tu).xyz * 2.0 - 1.0;
  float det = 0.6 * d1 + 0.4 * texture(uWall, tv).r;
  n = 0.6 * n1 + 0.4 * (texture(uWallN, tv).xyz * 2.0 - 1.0);
  n = normalize(vec3(n.xy * uBump, max(n.z, 0.2)));
  return col * (1.0 + (det - 0.5) * 2.4 * uPlaster);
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
float through(vec3 P, vec3 L, float soft0) {    // P 에서 빛 쪽으로 간 선이 열린 끝이나 글자 구멍을 지나는 몫. 가장자리는 끝 벽까지 거리만큼 번진다
  if (L.z > -0.02) return 0.0;
  float s = (-uBox.z - P.z) / L.z;
  if (s <= 0.0) return 0.0;
  vec3 Q = P + s * L;
  float w = soft0 * s + 0.004, hw = 0.5 * uBox.x;
  float top = uOpen - uLin * L.y / -L.z;        // 상인방 두께만큼 위쪽이 가려진다
  float a = smoothstep(-w, w, hw - abs(Q.x)) * smoothstep(-w, w, top - Q.y) * smoothstep(-w, w, Q.y);
  if (Q.y > uOpen - w && Q.y < uBox.y + w) {
    vec2 cu = vec2((Q.x + hw) / uBox.x, (Q.y - uOpen) / (uBox.y - uOpen));
    a = max(a, textureLod(uClock, cu, log2(max(1.0, w * uClockK))).r);
  }
  return a;
}
void slab(float A, float B, float lo, float hi, inout vec2 r) {
  if (abs(B) < 1e-6) { if (A < lo || A > hi) r.y = -1.0; return; }
  float a = (lo - A) / B, b = (hi - A) / B;
  r = vec2(max(r.x, min(a, b)), min(r.y, max(a, b)));
}
float beam(vec3 ro, vec3 rd, float tMax, vec3 L) {     // 시선 중 열린 끝으로 든 빛다발 안을 지나는 길이 (m)
  if (L.z > -0.02 || L.y < 0.0) return 0.0;
  vec2 k = L.xy / L.z, A = ro.xy + (-uBox.z - ro.z) * k, B = rd.xy - rd.z * k, r = vec2(0.0, tMax);
  slab(A.x, B.x, -0.5 * uBox.x, 0.5 * uBox.x, r);
  slab(A.y, B.y, 0.0, uOpen - uLin * L.y / -L.z, r);
  return max(r.y - r.x, 0.0);
}
float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y), uv = gl_FragCoord.xy / uFull;
  vec3 ro = vec3(0.0, uEye, 0.0), rd = rayOf(fr);
  float t;
  int id = hitRoom(ro, rd, t);
  vec3 P = ro + rd * t, N = normalOf(id);
  float hw = 0.5 * uBox.x;
  vec3 nb, alb = plaster(coordOf(id, P) + vec2(1.37, 0.71) * float(id), paintOf(id), nb);    // 하늘 픽셀도 계산한다 (텍스처 미분이 고르게)
  nb = normalize(frameOf(id) * nb);
  vec4 ck = texture(uClock, vec2((P.x + hw) / uBox.x, (P.y - uOpen) / (uBox.y - uOpen)));
  vec3 s0 = texelFetch(uAvg, ivec2(0, 0), 0).rgb, s1 = texelFetch(uAvg, ivec2(1, 0), 0).rgb, s2 = texelFetch(uAvg, ivec2(2, 0), 0).rgb, s3 = texelFetch(uAvg, ivec2(3, 0), 0).rgb;
  vec3 skyAll = 0.25 * (s0 + s1 + s2 + s3);
  vec3 ill = skyAll + 0.6 * (uSunE + uMoonE) + 1e-5;                          // 방을 비추는 빛의 색. 사진기의 화이트 밸런스처럼 그 색을 uWB 만큼 덜어 낸다
  vec3 wb = clamp(mix(vec3(1.0), vec3(luma(ill)) / ill, uWB), 0.4, 2.5);
  float tIn = id == 6 ? (uBox.z + ro.z) / -rd.z : t;     // 방 안을 지나는 길이 (빛줄기)
  vec3 c;
  if (id == 6) c = skyAt(uv, rd);
  else {
    vec3 E = vec3(0.0);
    if (id < 4) {
      vec4 ff = texture(uFF, uv);
      E = ff.r * s0 + ff.g * s1 + ff.b * s2 + ff.a * s3;
      vec3 toO = normalize(vec3(0.0, 0.5 * uOpen, -uBox.z) - P);
      E *= clamp((dot(nb, toO) + 0.3) / (dot(N, toO) + 0.3), 0.65, 1.35);    // 미장 굴곡이 하늘빛에도 드러난다
    } else if (id == 5) E = 0.5 * (s0 + s1);                                  // 상인방 밑면은 바깥 아래쪽을 바로 본다
    float near = exp(-max(P.z + uBox.z, 0.0) / (0.55 * uBox.z));
    E += (skyAll * uRhoK + uFill) * (0.55 + 0.75 * near);                    // 여러 번 되비친 빛
    if (dot(uSunE, uSunE) > 1e-9) E += uSunE * max(dot(nb, uSunDir), 0.0) * through(P, uSunDir, 0.0047);
    if (dot(uMoonE, uMoonE) > 1e-12) E += uMoonE * max(dot(nb, uMoonDir), 0.0) * through(P, uMoonDir, 0.0047);
    vec3 d = uBounceP - P;                                                    // 해 조각이 되비친 빛
    float d2 = dot(d, d);
    vec3 dn = d * inversesqrt(d2 + 1e-4);
    E += uBounceC * max(dot(N, dn), 0.0) * max(-dot(uBounceN, dn), 0.0) / (d2 + uBounceA);
    if (uFlash > 0.001) E += uFlashCol * uFlash * 0.12 * through(P, uFlashDir, 0.03) * max(dot(nb, uFlashDir), 0.0);
    float dc = id <= 1 ? min(P.y, uBox.y - P.y) : id == 4 ? min(hw - abs(P.x), uBox.y - P.y) : hw - abs(P.x);
    E *= 1.0 - 0.32 * exp(-dc / 0.32);                                        // 모서리 어둠
    float wet = 0.0;
    if (id == 3) {                                                            // 문턱 쪽 바닥이 비에 젖고 눈이 쌓인다
      float dz = P.z + uBox.z, nz = textureLod(uWm, P.xz * 0.21 + 0.3, 0.0).r;
      wet = uWet * (1.0 - smoothstep(0.4, 2.7, dz + (nz - 0.5) * 1.8));
      float sn = uPile * (1.0 - smoothstep(0.1, 1.6, dz + (nz - 0.5) * 1.3 - (textureLod(uWm, P.xz * 0.8, 0.0).b - 0.5) * 0.6));
      alb = mix(alb * (1.0 - 0.45 * wet), vec3(0.86, 0.88, 0.93), sn);
      wet *= 1.0 - sn;
    }
    c = alb * E * uGain * wb;
    if (wet > 0.01) {                                                         // 젖은 바닥에 열린 끝 너머 하늘이 비친다
      vec3 r = vec3(rd.x, -rd.y, rd.z), Q = P + r * ((-uBox.z - P.z) / r.z);
      float inO = smoothstep(-0.05, 0.05, hw - abs(Q.x)) * smoothstep(-0.05, 0.05, uOpen - Q.y);
      vec2 su = clamp(vec2(uVP.x + uF * r.x / -r.z, uVP.y - uF * r.y / -r.z), uSkyPx.xy, uSkyPx.zw);
      vec3 rc = textureLod(uSky, vec2(su.x, uFull.y - su.y) / uFull, 2.5).rgb * inO + (1.0 - inO) * skyAll * uRhoK * uGain * 2.0;
      c = mix(c, rc, (0.04 + 0.96 * pow(1.0 - max(-rd.y, 0.0), 5.0)) * wet * 0.85);
    }
    if (id == 4) {                                                            // 상인방: 뚫린 글자로 하늘이 보인다. 구멍 윗면은 바깥 아래쪽 하늘빛을 받는다
      c = mix(c, alb * 0.5 * (s0 + s1) * uGain, sat(ck.g));
      float see = sat(ck.r - ck.g);
      if (see > 0.0) c = mix(c, skyAt(uv, rd), see);
    }
  }
  if (dot(uShaftC, uShaftC) > 1e-12) c += wb * uShaftC * beam(ro, rd, tIn, uSunDir) * hg(dot(rd, uSunDir), 0.6);     // 빛줄기
  if (dot(uMShaftC, uMShaftC) > 1e-14) c += wb * uMShaftC * beam(ro, rd, tIn, uMoonDir) * hg(dot(rd, uMoonDir), 0.6);
  c += uBloom * textureLod(uSky, uv, 5.0).rgb;
  vec2 e = (fr / uFull - 0.5) * vec2(uFull.x / uFull.y, 1.0);
  c *= max(0.0, 1.0 - uVig * dot(e, e));
  float ae = mix(1.0, clamp(0.05 / max(luma(skyAll) * uExpo, 1e-6), 1.0, 5.0), uNight);   // 밤: 사진기처럼 노출을 하늘에 맞춘다 (그믐밤에도 방이 까맣지 않고 시계가 읽히게)
  c = pow(aces(c * uExpo * ae), vec3(1.0 / 2.2));
  float n = mix(40.0, 215.0, hash21(floor(gl_FragCoord.xy) * 0.37)) / 255.0;
  c = mix(c, mix(2.0 * c * n, 1.0 - 2.0 * (1.0 - c) * (1.0 - n), step(0.5, c)), uGrain);
  o = vec4(c, 1.0);
}`;

  // 6. 내리는 것: 사각형을 인스턴스로. 위치는 시각에서 바로 계산하므로 JS 는 씨앗만 올린다. 열린 끝 사각형 밖은 가위 시험으로 자른다 (step)
  const VS_FALL = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aS;
uniform int uKind;
uniform float uTime, uWind, uPx;
uniform vec2 uFull;
uniform vec4 uBox;
out vec2 q; out float al; out vec3 tint; flat out int kind;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  float d = aS.z, t = uTime, h = aS.w;
  vec2 pos, ax = vec2(1.0, 0.0), ay = vec2(0.0, 1.0), sz;
  al = 1.0; tint = vec3(1.0);
  if (uKind == 0) {                      // 비
    float sp = mix(1.25, 2.6, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x - uWind * 0.05 * y + t * uWind * 0.01), y);
    sz = vec2(mix(0.45, 1.3, d) * uPx, mix(0.022, 0.07, d) * uBox.w);
    ay = normalize(vec2(-uWind * 0.05 * uBox.z / uBox.w, 1.0)); ax = vec2(ay.y, -ay.x);
    al = mix(0.1, 0.34, d);
  } else if (uKind == 1) {               // 눈
    float sp = mix(0.035, 0.12, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x + t * uWind * sp * 0.33 + (0.012 + 0.012 * d) * sin(t * (0.5 + h) + aS.y * 40.0)), y);
    sz = vec2(mix(1.1, 7.5, d * d * d) * uPx);
    al = 0.55;
  } else {                               // 꽃잎 (2)·낙엽 (3): 바람에 비스듬히, 돌며
    float sp = uKind == 2 ? mix(0.03, 0.075, d) : mix(0.05, 0.13, d), y = fract(aS.y + t * sp);
    pos = vec2(fract(aS.x + t * uWind * sp * 0.75 + 0.03 * sin(t * (0.4 + h * 0.6) + aS.y * 30.0)), y);
    float s = (uKind == 2 ? mix(2.2, 6.0, d) : mix(3.0, 10.5, d)) * uPx;
    float a = t * (0.4 + h * 1.5) + h * 40.0, fl = 0.35 + 0.65 * abs(cos(t * (0.8 + h) + h * 20.0));
    ax = vec2(cos(a), sin(a)); ay = vec2(-ax.y, ax.x);
    sz = vec2(s, s * fl);
    al = 0.92;
    float pick = fract(h * 7.3);
    if (uKind == 2) tint = mix(vec3(1.0, 0.76, 0.83), vec3(1.0, 0.9, 0.93), pick);
    else tint = pick < 0.4 ? vec3(0.82, 0.36, 0.1) : pick < 0.72 ? vec3(0.9, 0.62, 0.14) : vec3(0.56, 0.22, 0.1);
  }
  vec2 fr = uBox.xy + pos * uBox.zw + ax * c.x * sz.x + ay * c.y * sz.y;
  q = c; kind = uKind;
  gl_Position = vec4(fr.x / uFull.x * 2.0 - 1.0, 1.0 - fr.y / uFull.y * 2.0, 0.0, 1.0);
}`;
  const FS_FALL = `#version 300 es
precision highp float;
precision highp int;
in vec2 q; in float al; in vec3 tint; flat in int kind;
out vec4 o;
uniform sampler2D uT0;
uniform vec3 uCol;
void main() {
  float m = 1.0;
  float a; vec3 c = uCol * tint;
  if (kind == 0) { a = pow(1.0 - abs(q.x), 1.5) * (1.0 - abs(q.y)); }
  else if (kind == 1) { a = smoothstep(1.0, 0.25, length(q)); }
  else {
    float y = q.y * 0.5 + 0.5, w = pow(max(sin(3.14159 * pow(y, 0.82)), 0.0), kind == 2 ? 0.7 : 0.85) * (kind == 2 ? 0.8 : 0.72);
    a = smoothstep(0.0, 0.14, w - abs(q.x));
    if (kind == 2 && y > 0.86) a *= smoothstep(0.0, 0.18, abs(q.x) - (y - 0.86) * 0.5);       // 벚꽃잎 끝의 작은 홈
    if (kind == 3) c *= 1.0 - 0.34 * smoothstep(0.08, 0.0, abs(q.x));                          // 잎맥
    c *= 0.8 + 0.25 * y;
  }
  o = vec4(c, a * al * m);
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
  const FS_LINE = `#version 300 es
precision highp float;
in vec2 q; in float b;
out vec4 o;
uniform sampler2D uT0;
uniform vec3 uCol;
uniform float uTail, uCore;
void main() {
  float m = 1.0;
  float x = abs(q.x), a = exp(-x * x * 9.0) * 0.55 + uCore * exp(-x * x * 90.0);
  if (uTail > 0.5) a *= pow(q.y, 2.4);
  o = vec4(uCol * a * b * m, 1.0);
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
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function bindU(pr, u) {
    gl.useProgram(pr.p);
    let unit = 0;
    for (const k in u) {
      const loc = pr.u[k], v = u[k];
      if (loc == null) continue;
      if (v instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(loc, unit++); }
      else if (v?.t3) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, v.t3); gl.uniform1i(loc, unit++); }
      else if (v?.int != null) gl.uniform1i(loc, v.int);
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
  function target(w, h, fmt, { mips = false, wrap = gl.CLAMP_TO_EDGE } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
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
  // 준비 (켤 때 한 번)
  // ---------------------------------------------------------------------------
  // 화면 배치: 끝 벽(열린 끝 + 상인방)이 화면 높이의 fit 배가 되게 초점 거리를 잡고, 끝 벽이 화면 가운데 오게 소실점을 내린다 (건축 사진의 시프트 렌즈처럼)
  const lay = (Wp, Hp) => {
    const f = T.fit * Hp * T.L / T.H, up = (T.H - T.eye) / T.L * f, dn = T.eye / T.L * f;
    const vpX = Wp / 2, vpY = Hp / 2 + (up - dn) / 2, hw = T.W / 2 / T.L * f;
    const ySoff = vpY - (T.open - T.eye) / (T.L + T.thick) * f;           // 상인방 밑면 아래 끝: 하늘이 실제로 보이는 위 끝
    return {
      uFull: [Wp, Hp], uVP: [vpX, vpY], uF: f, uEye: T.eye, uOpen: T.open, uLin: T.thick, uBox: [T.W, T.H, T.L],
      uS: f, uYh: vpY, uDist: 1,                                              // loggia 의 구름·하늘 셰이더가 쓰는 카메라 (같은 바늘구멍)
      far: [vpX - hw, vpY - up, vpX + hw, vpY + dn],                           // 끝 벽 사각형 (px, 위가 0)
      open: [vpX - hw, ySoff, vpX + hw, vpY + dn],                             // 하늘이 보이는 열린 끝
    };
  };

  async function setup() {
    const my = ++gen;
    cv = document.createElement('canvas');
    scene.append(cv);
    const dpr = devicePixelRatio || 1, W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    cv.width = W; cv.height = H;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('webgl2 없음');
    vaoEmpty = gl.createVertexArray();
    P = {
      n3: program(HEAD + NOISE3D, VS, 'n3'), n2: program(HEAD + NOISE2D, VS, 'n2'), ff: program(HEAD + GEOM + FS_FF, VS, 'ff'), avg: program(HEAD + FS_AVG, VS, 'avg'),
      lut: program(HEAD + FS_LUT, VS, 'lut'), cloud: program(HEAD + FS_CLOUD, VS, 'cloud'), sky: program(HEAD + FS_SKY, VS, 'sky'), comp: program(HEAD + GEOM + FS_COMP, VS, 'comp'),
      fall: program(FS_FALL, VS_FALL, 'fall'), line: program(FS_LINE, VS_LINE, 'line'),
    };
    R = { W, H, L: lay(W, H) };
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

    // 벽: Gallery 의 '미장' 그림과 굴곡 (매 프레임 쓰므로 놓아주지 않는다)
    const [iw, iwn] = await Promise.all([load('textures/gallery/wall.jpg'), load('textures/gallery/wall_n.jpg')]);
    if (my !== gen || !gl) throw new Error('stale');
    R.wall = imgTex(iw, 8); R.wallN = imgTex(iwn, 8);

    // 형태 계수 (반 해상도)
    R.ff = target(Math.ceil(W / 2), Math.ceil(H / 2), gl.RGBA16F);
    draw(P.ff, R.ff, { ...R.L, uRes: [R.ff.w, R.ff.h] });
    R.avg = target(4, 1, gl.RGBA16F);

    R.lut = target(96, 72, gl.RGBA16F);
    R.cloudA = target(SW, SH, gl.RGBA16F); R.cloudB = target(SW, SH, gl.RGBA16F);
    for (const c of [R.cloudA, R.cloudB]) { gl.bindFramebuffer(gl.FRAMEBUFFER, c.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    R.sky = target(SW, SH, gl.RGBA16F, { mips: true });
    // 구름·하늘을 계산하는 곳: 끝 벽 사각형 (v 좌표, 아래가 0) + 하늘 텍스처 몇 칸의 여유
    const [fx0, fy0, fx1, fy1] = R.L.far, m = 4 * R.div;
    R.skyR = [(fx0 - m) / W, 1 - (fy1 + m) / H, (fx1 + m) / W, 1 - (fy0 - m) / H];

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
    R.clockK = Math.min(2048 / T.W, 1.6 * R.L.uF / T.L);                       // 캔버스 px / m
    await document.fonts.load('400 100px "Instrument Serif"').catch(() => {});
    if (my !== gen || !gl) throw new Error('stale');
    R.clockKey = '';
    R.ready = true;
    lastLUT = lastCloud = -1e9;
  }

  function teardown() {
    gen++;
    if (!gl) return;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    gl = cv = P = R = null;
  }

  // ---------------------------------------------------------------------------
  // 시계: 상인방에 뚫은 글자. R 뚫린 곳, G 그중 글자 구멍의 윗면이 보이는 곳 (아래에서 올려다보므로)
  // ---------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  function updateClock(ms) {
    const d = new Date(ms), text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase().replace(',', '');
    const key = `${text}|${date}|${R.W}`;
    if (R.clockKey === key) return;
    R.clockKey = key;
    const k = R.clockK, cw = Math.round(T.W * k), ch = Math.round((T.H - T.open) * k);
    const put = (x, t, y, font, ls = '0px') => { x.font = font; x.letterSpacing = ls; x.textAlign = 'center'; x.fillText(t, cw / 2, y); };
    const big = `400 ${Math.round(T.digit / .7 * k)}px "Instrument Serif"`, small = `400 ${Math.round(T.dateH * k)}px "Instrument Serif"`;
    const yT = T.timeY * k, yD = T.dateY * k, sp = `${Math.round(T.dateH * k * .34)}px`;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'lighter';
    x.fillStyle = 'rgb(255,0,0)';
    put(x, text, yT, big); put(x, date, yD, small, sp);
    const e = document.createElement('canvas'); e.width = cw; e.height = ch;
    const y = e.getContext('2d');
    y.fillStyle = 'rgb(0,255,0)'; put(y, text, yT, big);
    y.globalCompositeOperation = 'destination-out'; put(y, text, yT + Math.max(1, T.reveal * k), big);
    x.drawImage(e, 0, 0);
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
  // 번개: 치는 순간마다 밝기 펄스 몇 개 + (대개) 열린 끝으로 보이는 번개 줄기
  const flash = { next: 0, pulses: [], until: 0, segs: 0, p: [.5, .6], dir: [0, .3, -1], seen: 0 };
  function strike(tn) {
    const n = 2 + Math.floor(Math.random() * 3);
    let t = tn, amp = 1;
    flash.pulses = [];
    for (let i = 0; i < n; i++) { flash.pulses.push([t, amp * (.75 + Math.random() * .5), 45 + Math.random() * 90]); t += 60 + Math.random() * 130; amp *= .78; }
    flash.until = t + 500;
    flash.seen++;
    const L = R.L, [x0, y0, x1, y1] = L.open, vy = L.uVP[1];
    const cx = lerp(x0, x1, .12 + .76 * Math.random()), cy = y0 + (vy - y0) * (.12 + .3 * Math.random());
    flash.p = [cx / L.uFull[0], 1 - cy / L.uFull[1]];
    const dx = (cx - L.uVP[0]) / L.uF, dy = (vy - cy) / L.uF, dl = Math.hypot(dx, dy, 1);
    flash.dir = [dx / dl, dy / dl, -1 / dl];
    flash.segs = 0;
    if (Math.random() < .35) return;                                   // 번개 줄기 없이 구름 속만 번쩍일 때도 있다
    // 줄기: 상인방 뒤에서 내려와 지평선 아래 안개 속으로 사라진다
    const ground = vy + (y1 - vy) * (.08 + .5 * Math.random()), s = L.uFull[1] / 1800;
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
    walk([cx, L.far[1]], (Math.random() - .5) * .5, 9999, 4.5 * s, 1, 0);
    flash.segs = o / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, o);
  }

  // 설정을 바꾸면 하늘이 몇 초 동안 새 값으로 흐른다
  let fade = null, lastE = null;
  function setLook(l) {
    const a = skyLook(look);
    look = fromQuery({ ...LOOK0, ...(l || {}) });
    const b = skyLook(look);
    if (lastE && (a.time !== b.time || a.season !== b.season || a.sky !== b.sky || String(a.only) !== String(b.only))) fade = { from: lastE, t0: performance.now(), dur: 4500 };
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

  const TWILIGHT = 3.2;
  const skyElev = (e) => e <= 0 ? e : e * lerp(.45, SKY_K, smooth(6, 30, e));
  const colorElev = (e) => Math.min(e, skyElev(e));

  // 방의 칠과 넓이 (되비침의 세기를 정한다)
  function paintOf() {
    const pl = srgb(T.left), pr = srgb(T.right), pc = srgb(T.ceil), pf = srgb(T.floor), pt = srgb(T.lintel), D = T.L + T.back;
    const aS = T.H * D, aC = T.W * D, aB = T.W * T.H, aT = T.W * (T.H - T.open), S = 2 * aS + 2 * aC + aB + aT;
    const rho = [0, 1, 2].map((k) => (aS * (pl[k] + pr[k]) + aC * (pc[k] + pf[k]) + aB * (pl[k] + pr[k]) / 2 + aT * pt[k]) / S);
    const k0 = rho.map((v) => T.W * T.open * v / (1 - v) / S), kl = lum(k0);
    return { l: pl, r: pr, c: pc, f: pf, t: pt, S, rhoK: k0.map((v) => lerp(kl, v, T.fillSat)), rho2: rho.map((v) => v * v / (1 - v) / S) };
  }
  // 열린 끝으로 든 해가 처음 닿는 곳 (빛다발 가운데 한 점으로 어림). 그 색으로 방을 되비춘다
  function bounceOf(S, Es, pt) {
    if (S[2] > -.02 || S[1] <= 0 || Es[0] + Es[1] + Es[2] < 1e-6) return { P: [0, -50, 0], N: [0, 1, 0], C: [0, 0, 0] };
    const d = [-S[0], -S[1], -S[2]], O = [0, T.open / 2, -T.L], hw = T.W / 2, cand = [[(T.back - O[2]) / d[2], [0, 0, -1], pt.l]];
    if (d[1] < 0) cand.push([-O[1] / d[1], [0, 1, 0], pt.f]);
    if (d[0] > 0) cand.push([(hw - O[0]) / d[0], [-1, 0, 0], pt.r]);
    if (d[0] < 0) cand.push([(-hw - O[0]) / d[0], [1, 0, 0], pt.l]);
    const [t, n, a] = cand.reduce((x, y) => (y[0] < x[0] ? y : x));
    const k = T.W * T.open * Math.abs(S[2]) / Math.PI * T.bounce;
    return { P: [O[0] + d[0] * t, O[1] + d[1] * t, O[2] + d[2] * t], N: n, C: [0, 1, 2].map((i) => Es[i] * a[i] * k) };
  }

  function shade(E, dtS, ms) {
    const p = E.P, sw = E.season, sinS = E.sunDir[1], Sdeg = E.sunE;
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
    // 지나가는 구름: 구름이 많을수록 해가 자주, 오래 가린다 (바람에 따라 흐르는 잡음)
    const tw = ms / 1000 * (.018 + .02 * p.wind);
    const nn = vnoise(tw, 71) * .65 + vnoise(tw * 2.7 + 13, 72) * .35;
    const gate = .18 + .82 * smooth(p.cover * 1.1 - .12, p.cover * 1.1 + .12, nn);
    // 방에 드는 해·달 (π 로 나눈 조도)
    const sunE = mul3(lightG, sunThru * gate * smooth(.5, 3, Sdeg) * T.sun);
    const moonE = mul3([.8, .86, 1], .03 * (.35 + .65 * fullness) * moonUp * nightK * (1 - smooth(.3, .9, p.cover)) * (1 - p.fog * .85));
    const pt = R.paint, aS = T.W * T.open * Math.max(-E.sunDir[2], 0), aM = T.W * T.open * Math.max(-E.moonDir[2], 0) * +(E.moonDir[1] > 0);
    const fill = [0, 1, 2].map((k) => (sunE[k] * aS + moonE[k] * aM) * pt.rho2[k] * T.W * T.open / (T.W * T.open));
    // 공기 속 빛줄기: 맑으면 먼지만큼 옅게, 안개·비·눈이면 짙게
    const dens = .3 + 2.2 * p.fog + .5 * Math.max(p.rain, p.snow);
    // 비에 젖고 눈이 쌓인다 (마르고 녹는 데는 시간이 더 걸린다). 처음 켤 때는 이미 그 날씨였던 것처럼
    const wetGoal = smooth(.12, .6, p.rain), pileGoal = p.snow > .2 ? smooth(.2, .7, p.snow) : 0;
    if (wetLv < 0) { wetLv = wetGoal; snowPile = pileGoal; }
    wetLv += (wetGoal - wetLv) * clamp(dtS / (wetGoal > wetLv ? 25 : 150));
    snowPile += (pileGoal - snowPile) * clamp(dtS / (pileGoal > snowPile ? 45 : 90));
    return {
      twI, Fv: F * Math.min(1, 1.1 / expo), F, duskK, amb: ambC, sunCl, sunG: mul3(lightG, sunThru), ambG, fogC, expo, moonI, mie, nightK, useMoon, sunThru, fullness,
      gain: T.gain * lerp(T.night, 1, dayK), dayK, sunE, moonE, fill, shaft: mul3(sunE, T.shaft * dens), mshaft: mul3(moonE, T.shaft * dens * 3), wet: wetLv, pile: snowPile,
      bounce: bounceOf(E.sunDir, sunE, pt), sinS,
    };
  }

  let frames = 0, lastU = null;
  function step(force) {
    frames++;
    const t = performance.now(), ms = now(), dtS = Math.min(.5, (t - lastT) / 1000 || .05);
    lastT = t;
    R.paint = R.paint || paintOf();
    const E = envNow(ms, t), p = E.P, U = shade(E, dtS, ms);
    lastU = U;
    R.paint = paintOf();                  // 칠은 cieloTune 으로 바로 바꿔 볼 수 있게 매번
    const tSec = (ms / 1000) % 86400;
    const L = R.L;
    updateClock(ms);

    // 대기 표
    if (force || fade || t - lastLUT > LUT_MS) {
      draw(P.lut, R.lut, { uSunDir: E.sunE > -9 ? SKY.dirOf(E.sunA, Math.min(Math.max(skyElev(E.sunE), TWILIGHT), 86)) : E.sunDir, uMoonDir: E.moonE > 0 ? SKY.dirOf(E.moonA, Math.min(E.moonE * SKY_K, 86)) : E.moonDir, uMie: U.mie, uSunI: SUN_I * U.twI, uMoonI: U.moonI });
      lastLUT = t;
    }
    // 구름
    const wv = 42 * p.wind;
    wx = (wx + wv * dtS) % 90000; wz = (wz + wv * .35 * dtS) % 90000;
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
    // 하늘 (무지개 가운데는 해 반대쪽 아래. 활이 열린 끝을 비스듬히 지나게 왼쪽 아래로 잡았다)
    draw(P.sky, R.sky, {
      ...L, uLUT: R.lut.t, uCloud: R.cloudA.t, uWm: R.wm.t, uSkyR: R.skyR, uBowC: SKY.dirOf(-14, -34), uDusk: U.duskK, uDay: U.dayK, uFog: p.fog, uCirrus: p.cirrus, uAur: p.aurora * U.nightK * .42, uAurHue: .5 + .5 * Math.sin(ms / 900000 + E.moonAge * 40),
      uBow: p.bow * smooth(4, 12, E.sunE), uFlash: U.Fv, uFlashP: flash.p, uFlashCol: [1.1, 1.15, 1.45], uTime: tSec, uRainV: Math.max(p.rain, p.snow * .9) * .8, uSunCol: U.sunCl, uAmb: U.amb, uFogCol: U.fogC, uWindC: [.00012 * p.wind, .00003],
    });
    gl.bindTexture(gl.TEXTURE_2D, R.sky.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    // 하늘빛 평균 (네 구역)
    const [ox0, oy0, ox1, oy1] = L.open, vy = L.uVP[1];
    draw(P.avg, R.avg, { uSky: R.sky.t, uOpenUV: [ox0 / R.W, ox1 / R.W, 1 - vy / R.H, 1 - oy0 / R.H] });
    // 합성
    const B = U.bounce, pt = R.paint;
    draw(P.comp, null, {
      ...L, uFF: R.ff.t, uAvg: R.avg.t, uSky: R.sky.t, uCloud: R.cloudA.t, uWm: R.wm.t, uWall: R.wall, uWallN: R.wallN, uClock: R.clock,
      uSkyPx: [ox0, oy0, ox1, vy], uWallTile: [T.tile[0], T.tile[1], 0, 0], uPlaster: T.plaster, uBump: T.bump, uClockK: R.clockK,
      uNight: U.nightK, uWB: T.wb * lerp(.25, 1, U.dayK), uExpo: U.expo, uGain: U.gain, uGrain: T.grain, uVig: T.vignette, uSunV: smooth(-1.2, .4, E.sunE) * (1 - p.bow) * (1 - p.fog * .8), uMoonR: .0158, uAge: E.moonAge,
      uStars: U.nightK * (1 - p.fog * .9) * .016 / (U.expo * .17 + .001), uTime: tSec, uWet: U.wet, uPile: U.pile, uFlash: U.Fv, uFlashCol: [1.4, 1.5, 1.9], uFlashDir: flash.dir, uBloom: .022,
      uSunDir: E.sunDir, uMoonDir: E.moonDir, uSunE: U.sunE, uMoonE: U.moonE, uSunCol: U.useMoon ? [0, 0, 0] : U.sunG, uMoonCol: mul3([.95, .96, 1], .02 * (.5 + .5 * U.fullness)),
      uBounceP: B.P, uBounceN: B.N, uBounceC: B.C, uBounceA: T.W * T.open * .5, uFill: mul3(U.fill, T.fill), uRhoK: mul3(pt.rhoK, T.fill), uShaftC: U.shaft, uMShaftC: U.mshaft,
      uPaintL: pt.l, uPaintR: pt.r, uPaintC: pt.c, uPaintF: pt.f, uPaintT: pt.t,
    });
    // 내리는 것: 열린 끝 안에만 (가위 시험)
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.floor(ox0), Math.floor(R.H - oy1), Math.ceil(ox1 - ox0), Math.ceil(oy1 - oy0));
    const box = [ox0, oy0, ox1 - ox0, oy1 - oy0];
    const tone = (v) => Math.pow(clamp(v * U.expo / (v * U.expo + .6)), 1 / 2.2);
    const skyB = tone(lum(U.ambG) * 1.2);
    const px = L.uFull[1] / 1800;
    const fall = (kind, n, col) => {
      if (n < 1) return;
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bindU(P.fall, { uKind: { int: kind }, uTime: tSec, uWind: p.wind, uPx: px * 1.6, uFull: L.uFull, uBox: box, uCol: col });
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
        const x0 = box[0] + box[2] * hash(b, 12), y0 = box[1] + (vy - box[1]) * (.02 + .6 * hash(b, 13)), a = 2.1 + hash(b, 14) * 1.0, len = (200 + 280 * hash(b, 15)) * px, k = age / life;
        const hx = x0 + Math.cos(a) * len * k, hy = y0 + Math.sin(a) * len * k, tailK = Math.max(0, k - .5);
        const tx = x0 + Math.cos(a) * len * tailK, ty = y0 + Math.sin(a) * len * tailK;
        o.set([tx, ty, hx, hy, 2.2 * px, Math.sin(Math.PI * clamp(k * 1.05)) * (.6 + hash(b, 16) * .4)], n * 6); n++;
      }
      if (n) {
        gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, o, 0, n * 6);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        bindU(P.line, { uFull: L.uFull, uCol: [.96, .98, 1], uTail: 1, uCore: 1.6 });
        gl.bindVertexArray(R.lineV);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.disable(gl.BLEND);
      }
    }
    // 번개 줄기
    if (flash.segs && U.F > .03) {
      gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      bindU(P.line, { uFull: L.uFull, uCol: mul3([.86, .9, 1.1], Math.min(1, U.F * 1.5)), uTail: 0, uCore: 1.2 });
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
      .then(() => { R.paint = paintOf(); building = null; if (running) loop(); })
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
  sync();

  window.__cielo = {
    ready: () => !!R?.ready,
    frame: () => { step(false); return 0; },
    frames: () => frames,
    settle: (n = 6) => { for (let i = 0; i < n; i++) step(true); return 0; },
    look: (l) => setLook(l),
    strike: () => strike(performance.now()),
    env: () => lastE,
    probe: () => { gl.bindFramebuffer(gl.FRAMEBUFFER, R.avg.f); const a = new Float32Array(16); gl.readPixels(0, 0, 4, 1, gl.RGBA, gl.FLOAT, a); const r3 = (v) => v.map((x) => +x.toFixed(4)); return { avg: [0, 1, 2, 3].map((i) => r3([...a.slice(i * 4, i * 4 + 3)])), sunE: r3(lastU.sunE), moonE: r3(lastU.moonE), fill: r3(lastU.fill), gain: lastU.gain, expo: lastU.expo, wet: lastU.wet, pile: lastU.pile }; },
    dbg: () => ({ gl, R, P, draw }),
    info: () => R && { W: R.W, H: R.H, div: R.div, look: { ...look }, sky: skyLook(look), id: lastE?.id, lay: R.L },
  };
})();

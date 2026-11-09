// Loggia: Gallery 와 같은 전시실 벽에 아치 창 셋. 창밖 하늘이 시각·계절·날씨(loggia-sky.js)를 따라 바뀌고, 방의 빛이 하늘을 따른다.
//
// 그리는 차례 (WebGL2). 세상 좌표는 gallery.js 와 같다 (미터, x 오른쪽, y 위, z 벽에서 방 안쪽, 벽 = z 0, 바닥 = y 0, 벽을 똑바로 보는 카메라)
//   1. 굽기(켤 때·크기가 바뀔 때 한 번): 벽·바닥·창 틀의 재질과, 하늘빛·조명을 얼마나 받는지를 화면 크기 텍스처에 (uT0·uT1·uT2)
//   2. 대기(수 초에 한 번): 해·달에 따른 대기 산란을 작은 표(LUT)로
//   3. 구름(1/3 해상도, 초당 10번, 한 번에 픽셀의 1/4 씩만): 체적 구름을 광선 진행으로. 색이 아니라 "해를 받는 몫·하늘빛을 받는 몫·뒤가 비치는 몫"을 저장해서
//      번개·시간 변화가 구름을 다시 계산하지 않아도 바로 반영된다
//   4. 하늘(1/3 해상도, 매 프레임): 대기 + 새털구름 + 오로라 + 구름 + 안개 + 무지개. 밉맵으로 바닥 반사와 빛 번짐에 다시 쓴다
//   5. 합성(화면 해상도, 매 프레임): 방 + 창밖(별·달·해·먼 산과 숲·유리의 물방울) + 바닥의 해 조각과 반사 + 시계
//   6. 내리는 것(인스턴스): 비·눈·꽃잎·낙엽·유성·번개
// 테마가 loggia 일 때만 돌고, 바탕화면이 덮이면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다.
// 미리보기: wall.html?theme=loggia&time=dusk&season=winter&sky=rain&at=17:30&date=2026-11-09 (time: real|dawn|day|dusk|night, season: real|spring|summer|autumn|winter, sky: random|맑음 등 loggia-sky.js 의 id)
(() => {
  const root = document.documentElement;
  const scene = document.querySelector('.scene.loggia');
  if (!scene) return;
  const q = new URLSearchParams(location.search);
  const SKY = window.LOGGIA, { clamp, lerp, smooth, hash } = SKY;
  const active = () => root.dataset.theme === 'loggia';
  const paused = () => document.body.classList.contains('paused');

  // 시험용 시각: ?at=HH:MM[:SS] &date=YYYY-MM-DD
  let clockOffset = 0;
  if (q.get('at') || q.get('date')) {
    const d = new Date(q.get('date') ? `${q.get('date')}T12:00:00` : Date.now());
    if (q.get('at')) { const [h, m, s = 0] = q.get('at').split(':').map(Number); d.setHours(h, m, s, 0); } else { const n = new Date(); d.setHours(n.getHours(), n.getMinutes(), n.getSeconds(), 0); }
    clockOffset = d.getTime() - Date.now();
  }
  const now = () => Date.now() + clockOffset;

  // 설정의 Loggia 꾸미기 (looks.loggia). 기본값은 settings.js 의 LOOK0 과 같다
  const LOOK0 = { time: 'real', season: 'real', sky: 'random', pace: 'often', motion: true };
  let look = { ...LOOK0 }, place = null;
  for (const k of ['time', 'season', 'sky', 'pace']) if (q.get(k)) look[k] = q.get(k);
  if (q.get('motion') === '0') look.motion = false;
  const slotBias = +(q.get('slot') || 0);

  // 조절 값. 미리보기 콘솔에서 loggiaTune.x = …; 로 움직여 보고 정한 값을 여기로 옮긴다
  const T = window.loggiaTune = Object.assign({
    scale: .118,         // 벽 1m 가 화면 높이의 몇 배인가
    floor: .775,         // 벽과 바닥이 만나는 선 (위에서부터 화면 높이의 비율)
    eye: 1.6, dist: 7.5,
    r: 1.35, gap: 3.85, spring: 3.45, sill: .72, reveal: .42,   // 아치 반지름, 창 사이 간격(가운데끼리), 반원이 시작하는 높이, 창턱 높이, 벽 두께 (m)
    grain: .13, vignette: .3,
  }, window.LOGGIA_TUNE || {});

  const FPS_CALM = 15, FPS_BUSY = 30, SKY_K = 1.8;
  const CLOUD_MS = 100, LUT_MS = 1500;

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

  // 창의 모양. p: 벽 면(또는 유리 면)의 좌표 (m). 음수면 창 안쪽
  const GEOM = `
uniform vec4 uArch;  // r, gap, spring, sill
uniform float uReveal;
float sdOpen(vec2 p) {
  float k = clamp(round(p.x / uArch.y), -1.0, 1.0);
  vec2 q = vec2(abs(p.x - k * uArch.y), p.y - uArch.z);
  if (q.y > 0.0) return length(q) - uArch.x;
  return max(q.x - uArch.x, uArch.w - p.y);
}
float sdBars(vec2 p) {       // 창살까지의 거리 (음수면 창살 위). 아래는 격자, 반원은 부챗살
  float k = clamp(round(p.x / uArch.y), -1.0, 1.0), r = uArch.x, d = 1e3;
  vec2 q = vec2(p.x - k * uArch.y, p.y - uArch.z);
  if (q.y < 0.0) {
    d = min(d, abs(abs(q.x) - r / 3.0) - 0.017);
    float h = (uArch.z - uArch.w) / 3.0;
    d = min(d, abs(mod(-q.y + 0.5 * h, h) - 0.5 * h) - 0.016);
  } else {
    float rr = length(q), hub = r * 0.42, s = PI / 6.0;
    d = min(d, abs(rr - hub) - 0.018);
    if (rr > hub) d = min(d, abs(mod(atan(q.y, q.x) + 0.5 * s, s) - 0.5 * s) * rr - 0.016);
  }
  d = min(d, abs(q.y) - 0.026);
  return min(d, -sdOpen(p) - 0.05);
}
`;

  // 1. 굽기: uPass 0 = 재질 색(√) + 유리 비율, 1 = 하늘빛·조명 받는 정도(√), 2 = 바닥 반사 (어긋남·흐림·세기)
  const FS_BAKE = `uniform vec2 uFull, uRes;
uniform float uS, uYh, uYf, uF, uEye, uDist, uTile, uCells, uGloss, uBlurK, uPlaster, uBump;
uniform int uPass;
uniform vec3 uWallCol, uFloorTint;
uniform vec4 uWallTile;
uniform sampler2D uWall, uWallN, uFloor, uFloorR;
${GEOM}
const float LX[5] = float[5](-5.775, -1.925, 0.0, 1.925, 5.775);
float wash(vec3 P, vec3 N) {             // 천장 조명 다섯: 창 사이 벽 기둥과 가운데 창 위(시계)를 씻어 내린다
  float acc = 0.0;
  vec3 ax = normalize(vec3(0.0, -1.0, -0.3));
  for (int i = 0; i < 5; i++) {
    vec3 w = vec3(LX[i], 9.0, 1.7) - P;
    float r2 = dot(w, w);
    vec3 L = w / sqrt(r2);
    float c = dot(-L, ax);
    acc += (0.8 * smoothstep(0.8, 0.995, c) + 0.3 * smoothstep(0.35, 0.95, c)) * (max(dot(N, L), 0.0) + 0.12) / r2 * (i == 2 ? 0.7 : 1.0);
  }
  return acc * 30.0;
}
float floorSky(vec3 P) {                 // 창 세 개(세운 면광원)에서 바닥으로 오는 빛
  float acc = 0.0;
  for (int i = -1; i <= 1; i++) {
    vec3 w = vec3(float(i) * uArch.y, 2.7, 0.0) - P;
    float r2 = dot(w, w);
    vec3 L = w / sqrt(r2);
    acc += 10.5 * max(L.y, 0.0) * max(-L.z, 0.0) / (PI * (r2 + 1.5));
  }
  return acc;
}
vec3 wallAlb(vec2 p, out vec3 n) {
  vec2 tu = (p + uWallTile.zw) / uWallTile.x, tv = mat2(0.8, 0.6, -0.6, 0.8) * p / uWallTile.y + 0.37;
  float d1 = texture(uWall, tu).r;
  vec3 n1 = texture(uWallN, tu).xyz * 2.0 - 1.0;
  float det = 0.6 * d1 + 0.4 * texture(uWall, tv).r;
  n = 0.6 * n1 + 0.4 * (texture(uWallN, tv).xyz * 2.0 - 1.0);
  n = normalize(vec3(n.xy * uBump, max(n.z, 0.2)));
  return uWallCol * (1.0 + (det - 0.5) * 2.4 * uPlaster);
}
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uFull / uRes);
  vec4 A = vec4(0.0), B = vec4(0.0), C = vec4(0.5, 0.5, 0.0, 0.0);
  float px = 1.0 / uS;
  if (fr.y < uYf) {
    vec2 p = vec2((fr.x - 0.5 * uFull.x) / uS, uEye + (uYh - fr.y) / uS);
    vec3 n, n2;
    vec3 alb = wallAlb(p, n);
    float skirt = mix(0.12, 1.0, smoothstep(0.012, 0.017, p.y));
    float sR = mix(1.0, 0.5, smoothstep(0.0, 6.0, p.y)) * skirt, lR = wash(vec3(p, 0.0), n) * skirt;
    alb *= skirt;
    float k = (uDist + uReveal) / uDist;
    vec2 g = vec2(p.x * k, uEye + (p.y - uEye) * k);
    float dO = sdOpen(p), aO = 1.0 - smoothstep(-0.5 * px, 0.5 * px, dO);
    float aG = 1.0 - smoothstep(-0.5 * px, 0.5 * px, sdOpen(g));
    if (aO > 0.0) {                      // 벽 두께: 광선이 유리에 닿기 전에 창의 옆면·위·창턱에 닿는다
      float lo = 0.0, hi = 1.0;
      for (int i = 0; i < 14; i++) {
        float m = 0.5 * (lo + hi), kk = (uDist + m * uReveal) / uDist;
        if (sdOpen(vec2(p.x * kk, uEye + (p.y - uEye) * kk)) > 0.0) hi = m; else lo = m;
      }
      float f = 0.5 * (lo + hi), kk = (uDist + f * uReveal) / uDist;
      vec2 c = vec2(p.x * kk, uEye + (p.y - uEye) * kk);
      bool sill = c.y < uArch.w + 0.03, top = c.y > uArch.z;
      vec3 a2 = wallAlb(c + vec2(f * 0.31, 0.17), n2) * 1.5;
      float s2 = sill ? mix(0.9, 2.6, f) : top ? mix(0.22, 0.95, f * f) : mix(0.35, 1.9, f * f);
      float l2 = 0.3 * (1.0 - f) * wash(vec3(p, 0.0), vec3(0.0, 0.0, 1.0));
      alb = mix(alb, a2, aO); sR = mix(sR, s2, aO); lR = mix(lR, l2, aO);
    }
    float b = 1.0 - smoothstep(-0.5 * px, 0.5 * px, sdBars(g));
    alb = mix(alb, vec3(0.03, 0.028, 0.026), aG * b);
    sR = mix(sR, 0.5, aG * b); lR = mix(lR, 0.12, aG * b);
    A = vec4(sqrt(alb), aO * aG * (1.0 - b));
    B = vec4(sqrt(sR / 3.0), sqrt(lR / 2.5), 0.0, 0.0);
  } else {
    float t = uF * uEye / (fr.y - uYh), z = uDist - t, x = (fr.x - 0.5 * uFull.x) * t / uF;
    vec3 P = vec3(x, 0.0, z);
    vec2 tu = vec2(x / uTile + 0.5, z / uTile);
    vec3 alb = lin(texture(uFloor, tu).rgb) * uFloorTint;
    float rough = texture(uFloorR, tu).r;
    vec2 id = floor(tu * uCells);
    float on = step(0.5, uCells), h1 = mix(0.5, hash21(id + 3.1), on), h2 = mix(0.5, hash21(id + 17.3), on), h3 = mix(0.5, hash21(id + 41.7), on);
    alb *= (1.0 + 0.12 * (h1 - 0.5)) * mix(0.5, 1.0, smoothstep(0.0, 0.15, z));
    A = vec4(sqrt(alb), 0.0);
    B = vec4(sqrt(floorSky(P) / 3.0), sqrt(wash(P, vec3(0.0, 1.0, 0.0)) / 2.5), 0.0, 1.0);
    float cv = uEye / length(vec3(x, uEye, t));
    float gl = uGloss * (1.0 - smoothstep(0.6, 0.75, rough)) * (0.8 + 0.4 * h3);
    float yw = uEye * z / t, path = length(vec2(z, yw));
    float bl = uBlurK * path * (0.8 + 0.8 * h1) * uS;
    C = vec4(vec2((h2 - 0.5) * 0.003, (h3 - 0.5) * 0.004) * path * uS / 64.0 + 0.5, log2(max(bl * 0.35, 1.0)) / 8.0, (0.04 + 0.96 * pow(1.0 - cv, 5.0)) * gl);
  }
  o = uPass == 0 ? A : uPass == 1 ? B : C;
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
uniform sampler2D uPrev, uMask, uWm;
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
  if (textureLod(uMask, v, 4.0).a < 0.001) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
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
uniform float uS, uYh, uEye, uDist, uFog, uCirrus, uAur, uBow, uFlash, uTime, uRainV, uAurHue, uDusk;
uniform vec3 uSunCol, uAmb, uFogCol, uFlashCol;
uniform vec2 uFlashP;
uniform sampler2D uLUT, uCloud, uWm, uMask;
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
  if (textureLod(uMask, v, 3.5).a < 0.001) { o = vec4(0.0); return; }
  vec2 fr = vec2(v.x * uFull.x, (1.0 - v.y) * uFull.y);
  vec3 rd = normalize(vec3((fr.x - 0.5 * uFull.x) / uS, (uYh - fr.y) / uS, -uDist));
  vec3 c = textureLod(uLUT, lutUV(rd), 0.0).rgb;
  c *= mix(vec3(1.0), vec3(0.5, 0.68, 1.45), uDusk * smoothstep(0.03, 0.3, rd.y));
  c += uDusk * vec3(0.012, 0.022, 0.06) * smoothstep(0.0, 0.3, rd.y);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (uAur > 0.001) c += aurora(rd, jit) * uAur * 0.5;
  if (uCirrus > 0.001 && rd.y > 0.0) {   // 새털구름: 아주 높은 판 하나
    vec2 pc = rd.xz / max(rd.y, 0.035);
    float s = textureLod(uWm, pc * vec2(0.022, 0.05) + uWindC * uTime, 0.0).g;
    float a = smoothstep(0.52, 0.86, s) * uCirrus * smoothstep(0.02, 0.1, rd.y);
    c = mix(c, uSunCol * 0.42 + uAmb * 0.75, a * 0.62);
  }
  vec2 cpx = 0.75 / vec2(textureSize(uCloud, 0));
  vec4 cl = 0.25 * (texture(uCloud, v + cpx) + texture(uCloud, v - cpx) + texture(uCloud, v + vec2(cpx.x, -cpx.y)) + texture(uCloud, v + vec2(-cpx.x, cpx.y)));
  c = c * cl.a + uSunCol * cl.r + uAmb * cl.g;
  if (uFlash > 0.001) {
    vec2 e = (v - uFlashP) * vec2(uFull.x / uFull.y, 1.0);
    c += uFlashCol * uFlash * (cl.g * 1.5 + 0.12) * exp(-dot(e, e) / 0.09);
  }
  if (uBow > 0.001) {                    // 무지개: 해가 등 뒤라 등 뒤 해의 반대쪽(창 아래쪽)을 중심으로 반지름 42도
    vec3 B = normalize(vec3(0.0, -0.43, -1.0));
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
  o = vec4(c, 1.0);
}`;

  // 5. 합성 (화면 해상도)
  const FS_COMP = `uniform vec2 uFull, uSkyPx, uFlashP;
uniform float uS, uYh, uYf, uF, uEye, uDist, uExpo, uGrain, uVig, uSunV, uMoonR, uAge, uStars, uTime, uFog, uWet, uBloom, uPile, uFlash, uPatch, uMoonPatch, uLandTex;
uniform vec3 uFloorSun, uClockL, uSunDir, uMoonDir, uSunCol, uMoonCol, uRoomSky, uLamp, uFogCol, uAmbL, uSunL, uLand0, uLand1, uLand2, uLand3, uSpeck, uFlashCol, uRefWall, uHorizon;
uniform vec4 uClockR;
uniform sampler2D uT0, uT1, uT2, uSky, uCloud, uWm, uRidge, uClock;
${GEOM}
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
  float limb = mix(0.74, 1.0, n.z);
  return uMoonCol * (lit * tone * limb + 0.012) * (1.0 - smoothstep(0.92, 1.03, r2));
}
vec3 drops(vec2 p, float t) {            // 유리의 물방울: 맺혀 있는 작은 방울 두 배율 + 흘러내리는 굵은 방울. xy 굴절, z 젖은 정도
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 42.0 : 96.0;
    vec2 g = p * sc, id = floor(g), f = fract(g) - 0.5;
    float h = hash21(id + float(k) * 7.0);
    vec2 c = (vec2(fract(h * 91.3), fract(h * 37.9)) - 0.5) * 0.55;
    float r = mix(0.05, 0.3, pow(fract(h * 11.1), 3.0)), life = fract(t * (0.04 + fract(h * 5.3) * 0.09) + h * 9.0);
    float gate = smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.8, life);
    vec2 d = f - c;
    float m = smoothstep(r, r * 0.45, length(d)) * gate;
    acc.xy += d * m / r * 1.2;
    acc.z = max(acc.z, m);
  }
  float colW = 3.2;
  float cx = floor(p.x * colW), h = hash21(vec2(cx, 3.7));
  float x = (fract(p.x * colW) - 0.5 - (h - 0.5) * 0.6) / colW + 0.012 * sin(p.y * 7.0 + h * 20.0) + 0.005 * sin(p.y * 23.0 + h * 9.0);
  float sp = 0.26 + 0.42 * fract(h * 17.0), yy = p.y * 0.42 + t * sp * 0.42 + h * 7.0, fy = fract(yy);
  float rr = 0.016 + 0.018 * fract(h * 3.3);
  vec2 head = vec2(x, (fy - 0.06) / 0.42);
  float mh = smoothstep(rr, rr * 0.45, length(head * vec2(1.0, 0.72)));
  float trail = smoothstep(rr * 0.42, rr * 0.08, abs(x)) * smoothstep(0.06, 0.2, fy) * (1.0 - smoothstep(0.2, 0.95, fy));
  acc.xy += head * mh / rr * 1.4 + vec2(x, 0.0) * trail / rr * 0.6;
  acc.z = max(acc.z, max(mh, trail * 0.55));
  return acc;
}
vec3 land(vec3 rd, vec3 c, vec2 g) {     // 창밖 먼 산과 숲: 네 겹. 멀수록 하늘빛에 잠기고, 계절에 따라 나무 색이 바뀐다
  float e = rd.y / -rd.z, x = rd.x / -rd.z, u = 0.5 + x / 1.7;
  vec4 h = texture(uRidge, vec2(u, 0.5)) ;
  float w = 0.9 / uF;
  float m0 = textureLod(uWm, vec2(x * 7.0, e * 7.0), 0.0).b;                   // 먼 숲의 잔 무늬
  float m1 = textureLod(uWm, vec2(x * 3.4, e * 6.0), 0.0).b, m2 = textureLod(uWm, vec2(x * 0.9 + 0.4, e * 2.6), 0.0).r;   // 앞 나무 덩어리, 계절 색이 섞이는 자리
  vec3 E = uAmbL + uSunL * (0.75 + 0.5 * m1);
  float a = 1.0 - smoothstep(h.r - w, h.r + w, e);
  c = mix(c, mix(uLand0 * E, uHorizon, 0.76 + 0.2 * uFog), a);
  a = 1.0 - smoothstep(h.g - w, h.g + w, e);
  c = mix(c, mix(uLand1 * E * (0.82 + 0.36 * m0), uHorizon, 0.52 + 0.46 * uFog), a);
  a = 1.0 - smoothstep(h.b - w, h.b + w, e);
  vec3 tree = mix(uLand2, uSpeck, smoothstep(0.42, 0.72, m2) * 0.3) * E * mix(1.0, 0.7 + 0.6 * m0, uLandTex);
  c = mix(c, mix(tree, uHorizon, 0.2 + 0.68 * uFog), a);
  a = 1.0 - smoothstep(h.a - w, h.a + w, e);
  float d2 = sat((h.a - e) / 0.06);
  tree = mix(uLand3, uSpeck, smoothstep(0.4, 0.74, m2) * 0.35) * E * mix(1.0, 0.62 + 0.72 * m1, uLandTex) * mix(1.0, 0.72, d2);
  return mix(c, mix(tree, uHorizon, 0.06 + 0.5 * uFog), a);
}
vec3 windowCol(vec2 fr, vec2 uv) {
  vec2 p = vec2((fr.x - 0.5 * uFull.x) / uS, (uYh - fr.y) / uS);
  float k = (uDist + uReveal) / uDist;
  vec2 g = vec2(p.x * k, uEye + p.y * k);
  vec3 rd = normalize(vec3(p, -uDist));
  vec3 dr = vec3(0.0);
  vec2 suv = uv;
  float lod = 0.0;
  if (uWet > 0.001) {
    dr = drops(g, uTime) * uWet;
    suv += dr.xy * vec2(uFull.y / uFull.x, 1.0) * 0.06;
    lod = uWet * 0.8;
  }
  vec3 c = textureLod(uSky, suv, lod).rgb;
  float T = texture(uCloud, suv).a;
  if (uSunV > 0.001) {
    float d = acos(clamp(dot(rd, uSunDir), -1.0, 1.0));
    c += uSunCol * uSunV * (120.0 * (1.0 - smoothstep(0.0095, 0.0115, d)) + 0.9 * exp(-d * d / 0.0006)) * T;
  }
  if (uStars > 0.001 && rd.y > 0.0) {
    vec2 sp = vec2(rd.x, rd.y) / -rd.z + uTime * vec2(0.00004, 0.0);
    vec3 st = starL(sp, 36.0, 1.5, 22.0) * 1.8 + starL(sp + 3.1, 64.0, 1.15, 9.0) * 0.7 + starL(sp + 7.7, 120.0, 0.9, 4.0) * 0.28;
    c += st * uStars * T * smoothstep(0.0, 0.08, rd.y);
  }
  c += moon(rd) * T;
  c = land(rd, c, g);
  if (uPile > 0.001) {                   // 창턱 바깥에 쌓이는 눈
    float x = g.x * 3.0;
    float top = uPile * (0.1 + 0.05 * textureLod(uWm, vec2(x * 0.07, 0.31), 0.0).b + 0.012 * sin(x * 7.0));
    float s = 1.0 - smoothstep(top - 0.008, top + 0.008, g.y - uArch.w);
    c = mix(c, (uAmbL + uSunL * 0.6) * vec3(0.92, 0.95, 1.0) * 1.2, s);
  }
  if (uWet > 0.001) c += dr.z * (0.05 * uAmbL + textureLod(uSky, uv + vec2(0.0, 0.03) * dr.y, 2.0).rgb * 0.22) - dr.z * c * 0.25;
  return c;
}
float sunThrough(vec3 P, vec3 L, float soft0) {     // 바닥의 점에서 빛 쪽으로 간 선이 창을 지나는가 (창살 그림자 포함). 가장자리는 창까지 거리만큼 번진다
  if (L.z > -0.02) return 0.0;
  float tG = (-uReveal - P.z) / L.z, t0 = -P.z / L.z;
  vec2 g = P.xy + tG * L.xy, w = P.xy + t0 * L.xy;
  float soft = soft0 * tG + 0.01;
  float a = (1.0 - smoothstep(-soft, soft, sdOpen(g))) * (1.0 - smoothstep(-soft, soft, sdOpen(w)));
  if (a <= 0.0) return 0.0;
  return a * smoothstep(-soft * 0.7, soft * 0.7, sdBars(g));
}
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y), uv = gl_FragCoord.xy / uFull;
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uT0, ip, 0), b = texelFetch(uT1, ip, 0);
  vec3 alb = a.rgb * a.rgb;
  float kS = b.r * b.r * 3.0, kL = b.g * b.g * 2.5;
  vec3 c = alb * (uRoomSky * kS + uLamp * kL);
  if (b.a > 0.5) {                       // 바닥: 창으로 든 해, 번개, 거울상
    float t = uF * uEye / (fr.y - uYh);
    vec3 P = vec3((fr.x - 0.5 * uFull.x) * t / uF, 0.0, uDist - t);
    vec3 dif = alb;
    vec3 add = vec3(0.0);
    if (uPatch > 0.001) add += uSunCol * vec3(1.0, 0.93, 0.82) * uPatch * sunThrough(P, uFloorSun, 0.006) * pow(max(uFloorSun.y, 0.0), 0.4);
    if (uMoonPatch > 0.001) add += uMoonCol * uMoonPatch * sunThrough(P, uMoonDir, 0.006) * max(uMoonDir.y, 0.0);
    if (uFlash > 0.001) add += uFlashCol * uFlash * 0.22 * sunThrough(P, normalize(vec3(uFlashP.x * 1.6 - 0.8, 0.55, -1.0)), 0.016);
    c += dif * add;
    vec4 cc = texture(uT2, uv);
    float F = cc.a;
    if (F > 0.002) {
      vec2 off = (cc.rg - 0.5) * 64.0;
      float lod = cc.b * 8.0;
      vec3 r = vec3(0.0); float ws = 0.0;
      for (int i = -2; i <= 2; i++) {
        float kk = float(i) / 2.0, w = 1.0 - 0.6 * abs(kk);
        vec2 m = vec2(fr.x + off.x, 2.0 * uYf - fr.y + off.y + kk * exp2(lod) * 3.0) / uFull;
        m.y = 1.0 - m.y;
        r += w * textureLod(uSky, m, lod + 0.2).rgb * textureLod(uT0, m, lod).a;
        ws += w;
      }
      r = r / ws + uRefWall;
      c = mix(c, r, F);
    }
  }
  if (fr.x > uClockR.x && fr.x < uClockR.z && fr.y > uClockR.y && fr.y < uClockR.w) {    // 시계: 벽에 붙인 놋쇠 글자. 그림자 → 글자 → 윗면 빛
    vec2 cu = (fr - uClockR.xy) / (uClockR.zw - uClockR.xy);
    vec3 m = texture(uClock, vec2(cu.x, 1.0 - cu.y)).rgb;
    c *= 1.0 - 0.62 * m.g;
    vec3 E = uRoomSky * 0.55 + uLamp * 1.1 + uClockL + uFlashCol * uFlash * 0.25;
    vec3 brass = vec3(0.86, 0.6, 0.27) * E * (0.8 + 0.2 * m.b) + vec3(1.0, 0.86, 0.6) * m.b * luma(E) * 0.8;
    c = mix(c, brass, m.r);
  }
  if (a.a > 0.0) c = mix(c, windowCol(fr, uv), a.a);
  c += uBloom * textureLod(uSky, uv, 5.0).rgb * textureLod(uT0, uv, 5.0).a;
  vec2 e = (fr / uFull - vec2(0.5, 0.52)) * vec2(uFull.x / uFull.y, 1.0);
  c *= max(0.0, 1.0 - uVig * dot(e, e));
  c = pow(aces(c * uExpo), vec3(1.0 / 2.2));
  float n = mix(40.0, 215.0, hash21(floor(gl_FragCoord.xy) * 0.37)) / 255.0;
  c = mix(c, mix(2.0 * c * n, 1.0 - 2.0 * (1.0 - c) * (1.0 - n), step(0.5, c)), uGrain);
  o = vec4(c, 1.0);
}`;

  // 6. 내리는 것: 사각형을 인스턴스로. 위치는 시각에서 바로 계산하므로 JS 는 씨앗만 올린다. 유리 뒤쪽이라 창살·벽에 가려진다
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
  float m = texelFetch(uT0, ivec2(gl_FragCoord.xy), 0).a;
  if (m < 0.01) discard;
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
  float m = texelFetch(uT0, ivec2(gl_FragCoord.xy), 0).a;
  if (m < 0.01) discard;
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
  // 먼 산과 숲의 윤곽 (tan 높이). 네 겹: 먼 산, 가까운 산, 숲, 바로 앞 나무
  const RIDGE_N = 2048;
  function makeRidge() {
    const d = new Float32Array(RIDGE_N * 4);
    const vn = (x, s) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash(i, s), hash(i + 1, s), u); };
    const fbm = (x, s, o = 4) => { let a = 1, v = 0, n = 0; for (let k = 0; k < o; k++) { v += a * vn(x, s + k); n += a; a *= .5; x *= 2.03; } return v / n; };
    // 나무 머리: 줄지어 선 둥근 봉우리들
    const crowns = (x, s, per) => { let m = 0; const i = Math.floor(x * per); for (let k = i - 2; k <= i + 2; k++) { const c = (k + hash(k, s) * .9) / per, w = (.55 + hash(k, s + 1) * .9) / per, h = .55 + hash(k, s + 2) * .45, u = (x - c) / w; if (Math.abs(u) < 1) m = Math.max(m, h * Math.sqrt(1 - u * u)); } return m; };
    for (let i = 0; i < RIDGE_N; i++) {
      const x = i / RIDGE_N;
      d[i * 4] = .004 + .042 * Math.pow(fbm(x * 5 + 2.3, 11, 5), 1.7);
      d[i * 4 + 1] = -.002 + .023 * fbm(x * 9 + 7.1, 23, 4);
      d[i * 4 + 2] = -.012 + .01 * fbm(x * 16 + 1.7, 31, 3) + .0085 * crowns(x, 41, 62);
      d[i * 4 + 3] = -.046 + .012 * fbm(x * 11 + 4.9, 47, 3) + .021 * crowns(x, 53, 24);
    }
    return d;
  }

  const MAT = { wall: 'wall', floor: 'floor', tile: [3.2, 1.9], off: [0, 0], plaster: .35, bump: .18, floorTile: 3, cells: 5, tint: [1, 1, 1], gloss: .85, blur: .012, paint: [.13, .118, .105] };
  const lay = (W, H) => {
    const S = T.scale * H, Yf = T.floor * H, Yh = Yf - T.eye * S;
    return { uFull: [W, H], uS: S, uYf: Yf, uYh: Yh, uF: S * T.dist, uEye: T.eye, uDist: T.dist, uReveal: T.reveal, uArch: [T.r, T.gap, T.spring, T.sill] };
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
      n3: program(HEAD + NOISE3D, VS, 'n3'), n2: program(HEAD + NOISE2D, VS, 'n2'), bake: program(HEAD + FS_BAKE, VS, 'bake'),
      lut: program(HEAD + FS_LUT, VS, 'lut'), cloud: program(HEAD + FS_CLOUD, VS, 'cloud'), sky: program(HEAD + FS_SKY, VS, 'sky'), comp: program(HEAD + FS_COMP, VS, 'comp'),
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

    const dir = 'textures/gallery/';
    const [iw, iwn, ifl, ifr] = await Promise.all([load(`${dir}${MAT.wall}.jpg`), load(`${dir}${MAT.wall}_n.jpg`), load(`${dir}${MAT.floor}.jpg`), load(`${dir}${MAT.floor}_rough.jpg`)]);
    if (my !== gen || !gl) throw new Error('stale');
    const tw = imgTex(iw), twn = imgTex(iwn), tf = imgTex(ifl, 12), tfr = imgTex(ifr, 12);
    // 재질과 빛을 받는 정도를 굽는다 (재질·반사표를 다 만들면 원본 그림은 놓아준다)
    R.t0 = target(W, H, gl.RGBA8, { mips: true });
    R.t1 = target(W, H, gl.RGBA8);
    R.t2 = target(Math.ceil(W / 2), Math.ceil(H / 2), gl.RGBA8);
    const ub = { ...R.L, uWall: tw, uWallN: twn, uFloor: tf, uFloorR: tfr, uWallCol: MAT.paint, uFloorTint: MAT.tint, uWallTile: [...MAT.tile, ...MAT.off], uPlaster: MAT.plaster, uBump: MAT.bump, uTile: MAT.floorTile, uCells: MAT.cells, uGloss: MAT.gloss, uBlurK: MAT.blur };
    draw(P.bake, R.t0, { ...ub, uRes: [R.t0.w, R.t0.h], uPass: { int: 0 } });
    gl.bindTexture(gl.TEXTURE_2D, R.t0.t); gl.generateMipmap(gl.TEXTURE_2D);
    draw(P.bake, R.t1, { ...ub, uRes: [R.t1.w, R.t1.h], uPass: { int: 1 } });
    draw(P.bake, R.t2, { ...ub, uRes: [R.t2.w, R.t2.h], uPass: { int: 2 } });
    for (const t of [tw, twn, tf, tfr]) gl.deleteTexture(t);

    R.lut = target(96, 72, gl.RGBA16F);
    R.cloudA = target(SW, SH, gl.RGBA16F); R.cloudB = target(SW, SH, gl.RGBA16F);
    for (const c of [R.cloudA, R.cloudB]) { gl.bindFramebuffer(gl.FRAMEBUFFER, c.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    R.sky = target(SW, SH, gl.RGBA16F, { mips: true });

    const ridge = makeRidge();
    R.ridgeD = ridge;
    R.ridge = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.ridge);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RIDGE_N, 1, 0, gl.RGBA, gl.FLOAT, ridge);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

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

    // 시계 글자 (캔버스에 쓴 것을 올린다)
    R.clock = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.clock);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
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
  // 시계: 벽에 붙인 놋쇠 글자. R 글자, G 벽에 드리운 그림자, B 윗면이 받은 빛
  // ---------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  let clockLabel = '';
  function updateClock(ms, E) {
    const d = new Date(ms), text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase().replace(',', '');
    const key = `${text}|${date}|${E.label}`;
    if (R.clockKey === key) return;
    R.clockKey = key; clockLabel = E.label;
    const H = R.H, cw = Math.round(H * .78), ch = Math.round(H * .17);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d');
    const gh = Math.round(H * .094);                  // 글꼴 크기. 숫자 높이는 이 값의 0.7 쯤 (화면 높이의 6.5%)
    const put = (t, cx, y, font, ls = '0px') => { x.font = font; x.letterSpacing = ls; x.textAlign = 'center'; x.fillText(t, cx, y); };
    const yT = ch * .62, yD = ch * .9;
    const font = `400 ${gh}px "Instrument Serif"`, small = `400 ${Math.round(H * .0135)}px "Instrument Serif"`;
    const line = `${date}   ·   ${E.label.toUpperCase()}`;
    const sp = `${Math.round(H * .0042)}px`;
    x.globalCompositeOperation = 'lighter';
    // 그림자
    x.filter = `blur(${(H * .0036).toFixed(1)}px)`; x.fillStyle = 'rgb(0,255,0)';
    put(text, cw / 2 + H * .0012, yT + H * .0036, font);
    x.filter = 'none';
    x.fillStyle = 'rgb(255,0,0)';
    put(text, cw / 2, yT, font); put(line, cw / 2, yD, small, sp);
    // 윗면 빛: 글자에서 조금 아래로 민 글자를 뺀 얇은 윗변
    const e = document.createElement('canvas'); e.width = cw; e.height = ch;
    const y = e.getContext('2d');
    y.fillStyle = '#00f'; y.font = font; y.textAlign = 'center'; y.fillText(text, cw / 2, yT);
    y.globalCompositeOperation = 'destination-out'; y.fillText(text, cw / 2, yT + Math.max(1, H * .0009));
    x.drawImage(e, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, R.clock);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);   // 캔버스는 알파를 곱해 저장한다. 곱하지 않은 값으로 올리면 번진 그림자와 글자 가장자리가 통째로 1 이 되어 스티커처럼 보인다
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    R.clockR = [R.W / 2 - cw / 2, H * .018, R.W / 2 + cw / 2, H * .018 + ch];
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
  const SUN_I = 22, SUN_C = 15, SUN_CLOUD = 3.4;      // 대기 표의 해 세기, 땅에 닿는 해, 구름이 받는 해
  // 계절별 나무 색 (앞쪽 겹 [봄, 여름, 가을, 겨울]), 얼룩 색, 대기의 흐린 정도 (가을 하늘이 가장 맑고 여름이 가장 뿌옇다)
  const LAND = {
    l0: [[.34, .4, .36], [.26, .34, .3], [.38, .36, .3], [.72, .76, .84]],
    l1: [[.14, .25, .13], [.05, .15, .07], [.28, .18, .09], [.8, .82, .87]],
    l2: [[.17, .29, .12], [.05, .15, .05], [.3, .17, .075], [.62, .64, .7]],
    l3: [[.12, .22, .08], [.03, .11, .03], [.25, .13, .05], [.46, .48, .54]],
    sp: [[.95, .62, .72], [.1, .26, .07], [.8, .52, .1], [.72, .76, .86]],
    mie: [1.3, 1.65, .62, .85],
  };
  const season4 = (t, sw) => sw.reduce((acc, w, i) => add3(acc, mul3(t[i], w)), [0, 0, 0]);
  const season1 = (t, sw) => sw.reduce((acc, w, i) => acc + t[i] * w, 0);
  const fullnessOf = (E) => (1 - Math.cos(2 * Math.PI * E.moonAge)) / 2;

  let ambCache = null, lastLUT = -1e9, lastCloud = -1e9, phase = 0;
  let wx = 0, wz = 0, lastT = 0, snowPile = 0;
  // 번개: 치는 순간마다 밝기 펄스 몇 개 + (대개) 눈에 보이는 번개 줄기
  const flash = { next: 0, pulses: [], until: 0, segs: 0, p: [.5, .6], seen: 0 };
  function strike(tn) {
    const n = 2 + Math.floor(Math.random() * 3);
    let t = tn, amp = 1;
    flash.pulses = [];
    for (let i = 0; i < n; i++) { flash.pulses.push([t, amp * (.75 + Math.random() * .5), 45 + Math.random() * 90]); t += 60 + Math.random() * 130; amp *= .78; }
    flash.until = t + 500;
    flash.seen++;
    const k = Math.floor(Math.random() * 3) - 1;                       // 어느 창에
    const L = R.L, cx = L.uFull[0] / 2 + k * T.gap * L.uS + (Math.random() - .5) * T.r * L.uS * 1.4;
    const yTop = L.uYh - (T.spring + T.r * .92 - T.eye) * L.uS;
    flash.p = [cx / L.uFull[0], 1 - (yTop + (L.uYh - yTop) * .25) / L.uFull[1]];
    flash.segs = 0;
    if (Math.random() < .35) return;                                   // 번개 줄기 없이 구름 속만 번쩍일 때도 있다
    // 줄기: 위에서 산등성이까지 흔들며 내려오고 가지를 친다
    const u = (x) => clamp(.5 + ((x - L.uFull[0] / 2) / L.uF) / 1.7, 0, .9999);
    const groundY = (x) => { const i = Math.floor(u(x) * RIDGE_N) * 4; return L.uYh - Math.max(R.ridgeD[i], R.ridgeD[i + 1]) * L.uF; };
    const out = new Float32Array(4096 * 6);
    let o = 0;
    const seg1 = (a, b, w, br) => { if (o < out.length) { out.set([a[0], a[1], b[0], b[1], w, br], o); o += 6; } };
    const walk = (a, ang, len, wid, br, depth) => {
      let p = a, h = 0;
      while (h < len && p[1] < groundY(p[0])) {
        const st = (8 + Math.random() * 26) * L.uFull[1] / 1800;
        ang = clamp(ang + (Math.random() - .5) * .95, -1.1, 1.1);
        const nx = [p[0] + Math.sin(ang) * st, p[1] + Math.cos(ang) * st];
        seg1(p, nx, wid, br);
        p = nx; h += st;
        if (depth < 3 && Math.random() < .055) walk(p, ang + (Math.random() < .5 ? -1 : 1) * (.5 + Math.random() * .6), len * (.14 + Math.random() * .22), wid * .62, br * .55, depth + 1);
      }
    };
    walk([cx, yTop], (Math.random() - .5) * .5, 9999, 5.5 * L.uFull[1] / 1800, 1, 0);
    flash.segs = o / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, o);
  }

  // 설정을 바꾸면 하늘이 몇 초 동안 새 값으로 흐른다
  let fade = null;
  let lastE = null;
  function setLook(l) {
    const prev = look;
    look = { ...LOOK0, ...(l || {}) };
    for (const k of ['time', 'season', 'sky', 'pace']) if (q.get(k)) look[k] = q.get(k);
    if (lastE && (prev.time !== look.time || prev.season !== look.season || prev.sky !== look.sky)) fade = { from: lastE, t0: performance.now(), dur: 4500 };
    if (running && !raf) { clearTimeout(timer); timer = 0; raf = requestAnimationFrame(loop); }
  }
  function envNow(ms, t) {
    let E = SKY.env(ms, look, place, slotBias);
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

  function shade(E, dtS) {
    const p = E.P, sw = E.season, sinS = E.sunDir[1], Sdeg = E.sunE;
    const mie = season1(LAND.mie, sw) + p.fog * .9;
    const fullness = fullnessOf(E);
    const moonUp = smooth(-3, 4, E.moonE), nightK = 1 - smooth(-11, -3, Sdeg);
    const moonI = SUN_I * .006 * (.28 + .72 * fullness) * (.2 + .8 * moonUp) * nightK;
    // 해·달빛
    const sunVis = smooth(-2.6, -.6, Sdeg);
    // 해가 지평선 근처일 때: 단일 산란만으로는 위쪽 하늘이 까맣게 된다. 여러 번 산란한 빛의 어림으로, 표에는 해를 3.2도 아래로 내리지 않고 밝기만 줄인다
    const vE = Sdeg > -9 ? Math.max(colorElev(Sdeg), TWILIGHT) : Sdeg, sinV = Math.sin(vE * Math.PI / 180), twI = smooth(-9, .5, Sdeg);
    const tS = transmit(2500, Math.max(sinV, -.018), mie);
    const useMoon = Sdeg < -8;
    const moonLight = [.62, .7, .95].map((v) => v * .03 * (.3 + .7 * fullness) * moonUp);
    const sunC = useMoon ? moonLight : tS.map((v) => v * SUN_CLOUD * sunVis);
    const tG = transmit(200, Math.max(sinV, 0), mie);
    const lightG = useMoon ? moonLight : tG.map((v) => v * SUN_C * smooth(-.6, .6, Sdeg));
    // 하늘빛은 비싸지 않지만 초당 몇 번이면 충분하다
    if (!ambCache || performance.now() - ambCache.t > 500 || fade) {
      ambCache = { t: performance.now(), s: ambientOf(SKY.dirOf(E.sunA, vE), mie), m: ambientOf(E.moonDir, mie) };
    }
    const base = [.0024, .0036, .0075];        // 밤하늘의 바탕빛 (대기광)
    const overcast = smooth(.55, 1, p.cover);
    const glow = [.03, .031, .04].map((v) => v * overcast * nightK);   // 흐린 밤: 구름이 땅의 불빛을 되비춘다 (없으면 창이 검은 구멍처럼 보인다)
    const amb = [0, 1, 2].map((k) => ambCache.s[k] * SUN_I * 1.15 * twI + ambCache.m[k] * moonI * 1.3 + base[k] + glow[k]);
    const duskK = smooth(-9, -4, Sdeg) * (1 - smooth(4, 14, vE));
    const ambT = mix3(amb, mul3([.66, .56, .98], lum(amb) * 1.15), duskK * .6);
    const ambC = mul3(mix3(ambT, mul3([1, 1, 1], lum(ambT)), overcast * .82), (1 - .8 * p.dark) * lerp(.62, .55, overcast));
    const sunCl = mul3(sunC, (1 - .92 * p.dark) * lerp(1, .35, overcast) * lerp(.42, 1, smooth(1, 14, vE)) * (1 - .55 * p.bow));
    // 땅과 방이 받는 빛: 구름이 많을수록 해는 줄고 하늘은 흰빛으로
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
    // 방: 하늘빛, 조명. 어두워질수록 조명이 켜진다
    const roomSky = add3(mul3(mix3(ambG, mul3([1, 1, 1], lum(ambG)), .55), 1.55), mul3(mix3(lightG, mul3([1, .9, .76], lum(lightG)), .6), .018 * sunThru * Math.max(sinS, 0) * 5));
    const dayK = smooth(-9, 7, vE) * twI;
    const expo = lerp(5.2, .4, dayK) * lerp(1, 1.5, overcast * dayK) * (1 + .5 * p.dark * dayK);
    const lampLevel = 1 - smooth(.06, .42, lum(roomSky));
    const lamp = mul3([1, .79, .56], (.08 + .42 * lampLevel) / expo);
    // 눈이 쌓였다 녹는다
    const pileGoal = p.snow > .2 ? 1 : 0;
    snowPile += (pileGoal - snowPile) * clamp(dtS / (pileGoal ? 45 : 25));
    return { twI, Fv: F * Math.min(1, 1.1 / expo), duskK, clockL: mul3([1, .82, .6], .32 / expo), amb: ambC, sunCl, sunG: mul3(lightG, sunThru), ambG, fogC, roomSky, lamp, expo, F, moonI, mie, nightK, useMoon, sunThru, pile: Math.max(snowPile, sw[3] * .6 * +(p.snow > .2)), fullness };
  }

  let frames = 0;
  function step(force) {
    frames++;
    const t = performance.now(), ms = now(), dtS = Math.min(.5, (t - lastT) / 1000 || .05);
    lastT = t;
    const E = envNow(ms, t), p = E.P, U = shade(E, dtS);
    const tSec = (ms / 1000) % 86400;
    const L = R.L;
    updateClock(ms, E);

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
        ...L, uPhase: { int: phase }, uPrev: R.cloudA.t, uMask: R.t0.t, uWm: R.wm.t, uN3: { t3: R.n3 },
        uMS: lerp(.42, .14, smooth(.55, 1, p.cover)), uCover: p.cover, uKind: kk, uBase: base, uTop: top, uSigma: sig, uScale: 15000, uL: U.useMoon ? E.moonDir : E.sunDir, uWindP: [wx, 0, wz],
      });
      const s = R.cloudA; R.cloudA = R.cloudB; R.cloudB = s;
      phase = (phase + 1) & 3;
    }
    // 하늘
    const horizon = mix3(U.fogC, add3(mul3(U.ambG, 1.1), mul3(U.sunG, .03)), 1 - p.fog);
    draw(P.sky, R.sky, {
      ...L, uLUT: R.lut.t, uCloud: R.cloudA.t, uWm: R.wm.t, uMask: R.t0.t, uDusk: U.duskK, uFog: p.fog, uCirrus: p.cirrus, uAur: p.aurora * U.nightK * .42, uAurHue: .5 + .5 * Math.sin(ms / 900000 + E.moonAge * 40),
      uBow: p.bow * smooth(4, 12, E.sunE), uFlash: U.Fv, uFlashP: flash.p, uFlashCol: [1.1, 1.15, 1.45], uTime: tSec, uRainV: Math.max(p.rain, p.snow * .9) * .8, uSunCol: U.sunCl, uAmb: U.amb, uFogCol: U.fogC, uWindC: [.00012 * p.wind, .00003],
    });
    gl.bindTexture(gl.TEXTURE_2D, R.sky.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    // 합성
    const sw = E.season;
    const box = [L.uFull[0] / 2 - (T.gap + T.r + .3) * L.uS, L.uYh - (T.spring + T.r + .3 - T.eye) * L.uS, 2 * (T.gap + T.r + .3) * L.uS, (T.spring + T.r + .3 - T.sill + .1) * L.uS];
    draw(P.comp, null, {
      ...L, uT0: R.t0.t, uT1: R.t1.t, uT2: R.t2.t, uSky: R.sky.t, uCloud: R.cloudA.t, uWm: R.wm.t, uRidge: R.ridge, uClock: R.clock, uClockR: R.clockR,
      uExpo: U.expo, uGrain: T.grain, uVig: T.vignette, uSunV: smooth(-1.2, .4, E.sunE) * (1 - p.bow) * (1 - p.fog * .8), uMoonR: .0158, uAge: E.moonAge, uStars: U.nightK * (1 - p.fog * .9) * .016 / (U.expo * .17 + .001),
      uTime: tSec, uFog: p.fog, uWet: smooth(.08, .45, p.rain), uBloom: .03, uPile: U.pile, uFlash: U.Fv, uFlashP: flash.p, uFlashCol: [1.4, 1.5, 1.9],
      uFloorSun: SKY.dirOf(E.sunA, Math.max(E.sunE, 13)), uLandTex: lerp(1, .4, sw[3]), uClockL: U.clockL, uPatch: U.sunThru * smooth(.5, 3, E.sunE) * .36, uMoonPatch: U.nightK * (1 - p.cover) * 1.2,
      uSunDir: E.sunDir, uMoonDir: E.moonDir, uSunCol: U.useMoon ? [0, 0, 0] : U.sunG, uMoonCol: mul3([.95, .96, 1], .02 * (.5 + .5 * U.fullness)),
      uRoomSky: U.roomSky, uLamp: U.lamp, uFogCol: U.fogC, uAmbL: U.ambG, uSunL: mul3(U.sunG, .055),
      uLand0: season4(LAND.l0, sw), uLand1: season4(LAND.l1, sw), uLand2: season4(LAND.l2, sw), uLand3: season4(LAND.l3, sw), uSpeck: season4(LAND.sp, sw),
      uRefWall: add3(mul3(U.roomSky, .05), mul3(U.lamp, .012)), uHorizon: horizon,
    });
    // 내리는 것 (표시 색)
    const tone = (v) => Math.pow(clamp(v * U.expo / (v * U.expo + .6)), 1 / 2.2);
    const skyB = tone(lum(U.ambG) * 1.2);
    const px = L.uFull[1] / 1800;
    const fall = (kind, n, col) => {
      if (n < 1) return;
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bindU(P.fall, { uKind: { int: kind }, uTime: tSec, uWind: p.wind, uPx: px * 1.6, uFull: L.uFull, uBox: box, uT0: R.t0.t, uCol: col });
      gl.bindVertexArray(R.fallV);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(1600, Math.round(n)));
      gl.disable(gl.BLEND);
    };
    fall(0, p.rain * 1200, mix3([skyB, skyB, skyB], [1, 1, 1], .45));
    fall(1, p.snow * 1500, mix3([skyB, skyB, skyB * 1.04], [1, 1, 1], .55));
    const leafL = clamp(skyB * 1.25 + .15);
    fall(2, p.petals * 150, [leafL, leafL, leafL]);
    fall(3, p.leaves * 130, [leafL, leafL * .96, leafL * .9]);
    // 유성
    if (p.meteor > .05) {
      const per = 1.5, b0 = Math.floor(tSec / per), o = new Float32Array(6 * 6);
      let n = 0;
      for (let i = 0; i < 6; i++) {
        const b = b0 - i, age = tSec - b * per, life = .55 + hash(b, 11) * .7;
        if (age > life || hash(b, 10) > .55 * p.meteor) continue;
        const x0 = box[0] + box[2] * hash(b, 12), y0 = box[1] + box[3] * (.02 + .42 * hash(b, 13)), a = 2.1 + hash(b, 14) * 1.0, len = (240 + 340 * hash(b, 15)) * px, k = age / life;
        const hx = x0 + Math.cos(a) * len * k, hy = y0 + Math.sin(a) * len * k, tailK = Math.max(0, k - .5);
        const tx = x0 + Math.cos(a) * len * tailK, ty = y0 + Math.sin(a) * len * tailK;
        o.set([tx, ty, hx, hy, 2.4 * px, Math.sin(Math.PI * clamp(k * 1.05)) * (.6 + hash(b, 16) * .4)], n * 6); n++;
      }
      if (n) {
        gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, o, 0, n * 6);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        bindU(P.line, { uFull: L.uFull, uT0: R.t0.t, uCol: [.96, .98, 1], uTail: 1, uCore: 1.6 });
        gl.bindVertexArray(R.lineV);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.disable(gl.BLEND);
      }
    }
    // 번개 줄기
    if (flash.segs && U.F > .03) {
      gl.bindBuffer(gl.ARRAY_BUFFER, R.lineB);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      bindU(P.line, { uFull: L.uFull, uT0: R.t0.t, uCol: mul3([.86, .9, 1.1], Math.min(1, U.F * 1.5)), uTail: 0, uCore: 1.2 });
      gl.bindVertexArray(R.lineV);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flash.segs);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    return { E, U };
  }

  function loop() {
    raf = 0;
    if (!running) return;
    const { E, U } = step(false);
    const busy = E.P.rain > .02 || E.P.snow > .02 || E.P.petals > .02 || E.P.leaves > .02 || E.P.meteor > .02;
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
      .catch((e) => { building = null; if (e?.message !== 'stale') console.error('loggia:', e); running = false; teardown(); });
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
    if (Math.round(innerWidth * dpr) === R.W && Math.round(innerHeight * dpr) === R.H) return;
    const was = running; stop(); teardown(); if (was || active()) sync();
  });
  const inv = window.__TAURI__?.core?.invoke;
  inv?.('get_config').then((c) => { place = c?.weather || null; setLook(c?.looks?.loggia); }).catch(() => {});
  window.__TAURI__?.event?.listen('theme-look', (e) => setLook(e.payload?.loggia));
  sync();

  window.__loggia = {
    ready: () => !!R?.ready,
    frame: () => { step(false); return 0; },
    frames: () => frames,
    settle: (n = 6) => { for (let i = 0; i < n; i++) step(true); return 0; },
    look: (l) => setLook(l),
    strike: () => strike(performance.now()),
    env: () => lastE,
    info: () => R && { W: R.W, H: R.H, div: R.div, label: clockLabel, look: { ...look }, id: lastE?.id },
  };
})();

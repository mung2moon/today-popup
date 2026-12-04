// Gallery 테마 배경: 미술관 벽에 지금 듣는 곡의 커버를 유화처럼 그려 옛 액자에 걸어 둔다 (wall.html 의 .scene.gallery).
// WebGL2 로 한 장을 그려 2D 캔버스에 옮기고 서서히 바꾼다. 곡·재생 상태·화면 크기가 바뀔 때만 그린다 (평소엔 GPU 를 쓰지 않는다).
// 세상 좌표(미터): x 오른쪽, y 위, z 벽에서 카메라 쪽. 벽 = z 0, 바닥 = y 0. 카메라는 눈높이에서 벽을 똑바로 본다 (세로선이 서는 건축 사진 구도)
// 치수 근거: 그림 가운데 1.47m(58인치 관례), 벽 밑동은 15mm 그늘 줄눈. 액자 사진은 메트로폴리탄 미술관 CC0 (textures/gallery/SOURCES.txt)
// 벽·바닥·조명·벽 색·붓질과 둘레 액자의 수·배치·크기는 gallery-room.js 의 표에서 고른다 (설정의 Gallery 묶음). 고르면 'gallery-room' 이벤트로 알려 준다
// 가운데 그림 둘레에는 할 일·재생 정보 판, 늘 걸어 둘 그림, 지난 곡 그림을 살롱식으로 건다 (gallery-salon.js)
// 미리보기(브라우저): wall.html?theme=gallery&art=<그림 주소>&key=<아무 글자>&playing=0&wall=panel&floor=marble&light=dusk&paint=green&brush=oil&salon=nine
//   그 밖의 고르기도 같은 이름으로: &temp=2700&level=high&layout=row&gap=wide&size=120&around=60&board=80&script=70&level=40&todo=off&pins=<그림>|<그림>&pinart=plain&frames=3808|3826&paint=custom&hex=%23445566
(() => {
  const scene = document.querySelector('.scene.gallery');
  const root = document.documentElement;
  const invoke = window.__TAURI__?.core?.invoke;
  const q = new URLSearchParams(location.search);
  const ROOM = window.GALLERY_ROOM;
  // 조절 값. 미리보기 콘솔에서 galleryTune.x = …; galleryRedraw() 로 움직여 보고 정한 값을 여기로 옮긴다
  const GT = window.galleryTune = Object.assign({
    scale: .14,          // 벽 1m 가 화면 높이의 몇 배인가 (작을수록 방이 크고 그림이 작다)
    centre: .52,         // 그림 가운데의 화면 높이 (위에서부터 비율). 위젯(위 40%) 바로 아래, 바닥에 그림 전체가 비칠 만큼 위
    eye: 1.6,            // 카메라 높이 (m)
    dist: 7.5,           // 카메라에서 벽까지 (m). 바닥 원근만 바꾼다
    hang: 1.47,          // 그림 가운데 높이 (m)
    area: 1.125,         // 그림(액자 안쪽) 넓이 (m²). 비율이 달라도 크기가 비슷해 보이게 넓이로 맞춘다
    clear: .41,          // 위젯 아래 끝 (화면 높이 비율). 액자 위 끝이 이보다 올라가면 낮춰 걸고, 그래도 넘치면 줄인다
    floorGap: .45,       // 낮춰 걸 때 액자 밑과 바닥 사이 최소 (m)
    grain: .15,          // 필름 결 (Court 와 같은 세기)
    dimPaused: .72, dimIdle: .5,
  }, window.GALLERY_TUNE || {});

  const STYLES = ROOM.brush.filter((b) => b.id !== 'auto');   // 붓질 (gallery-room.js)
  let sel = ROOM.pick(Object.fromEntries(q));                 // 지금 고른 방. 앱에서는 아래에서 설정을 읽어 바꾼다

  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

  // --- WebGL ---------------------------------------------------------------------------------------

  const VS = `#version 300 es
out vec2 v;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const HEAD = `#version 300 es
precision highp float;
precision highp int;
in vec2 v;
out vec4 o;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 lin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

  // 1. 커버를 작업 해상도로 (액자 안쪽 비율로 잘라서). 이후 그림 단계는 모두 GL 방향(아래가 0)
  const FS_PREP = `uniform sampler2D uSrc; uniform vec4 uCrop; uniform vec2 uSize; uniform float uWobble, uSeed;
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 px = v * uSize;
  vec2 j = vec2(vn(px / 14.0 + uSeed) + 0.5 * vn(px / 6.0 + uSeed + 7.0), vn(px / 14.0 + uSeed + 31.0) + 0.5 * vn(px / 6.0 + uSeed + 53.0)) - 0.75;
  vec2 q = clamp(v + j * uWobble / uSize, 0.0, 1.0);
  vec2 s = vec2(mix(uCrop.x, uCrop.z, q.x), mix(uCrop.y, uCrop.w, 1.0 - q.y));
  o = vec4(texture(uSrc, s).rgb, 1.0);
}`;

  // 2. 구조 텐서 (색의 기울기 방향): 붓질이 형태의 결을 따라가게 한다
  const FS_TENSOR = `uniform sampler2D uImg;
vec3 at(ivec2 p) { return texelFetch(uImg, clamp(p, ivec2(0), textureSize(uImg, 0) - 1), 0).rgb; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 gx = (-at(p + ivec2(-1, -1)) - 2.0 * at(p + ivec2(-1, 0)) - at(p + ivec2(-1, 1)) + at(p + ivec2(1, -1)) + 2.0 * at(p + ivec2(1, 0)) + at(p + ivec2(1, 1))) / 4.0;
  vec3 gy = (-at(p + ivec2(-1, -1)) - 2.0 * at(p + ivec2(0, -1)) - at(p + ivec2(1, -1)) + at(p + ivec2(-1, 1)) + 2.0 * at(p + ivec2(0, 1)) + at(p + ivec2(1, 1))) / 4.0;
  o = vec4(dot(gx, gx), dot(gy, gy), dot(gx, gy), 1.0);
}`;
  const FS_TBLUR = `uniform sampler2D uT;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), mx = textureSize(uT, 0) - 1;
  vec4 s = vec4(0.0); float w = 0.0;
  for (int y = -5; y <= 5; y++) for (int x = -5; x <= 5; x++) {
    float g = exp(-float(x * x + y * y) / 8.0);
    s += g * texelFetch(uT, clamp(p + ivec2(x, y), ivec2(0), mx), 0); w += g;
  }
  o = s / w;
}`;
  // 3. 비등방 쿠와하라 (Kyprianidis 2009, 다항식 가중치 판): 사진의 잔결을 지우고 결을 따라 납작한 물감 면을 만든다
  const FS_KUWA = `uniform sampler2D uImg, uT; uniform float uRadius, uHard, uSharp;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), mx = textureSize(uImg, 0) - 1;
  vec4 t = texelFetch(uT, p, 0);
  float E = t.x, G = t.y, F = t.z, D = sqrt((E - G) * (E - G) + 4.0 * F * F);
  float l1 = 0.5 * (E + G + D), l2 = 0.5 * (E + G - D);
  vec2 ev = vec2(l1 - E, -F);
  vec2 d = length(ev) > 0.0 ? normalize(ev) : vec2(0.0, 1.0);
  float phi = -atan(d.y, d.x);
  float A = (l1 + l2 > 0.0) ? (l1 - l2) / (l1 + l2) : 0.0;
  float a = uRadius * clamp(1.0 + A, 0.1, 2.0), b = uRadius * clamp(1.0 / (1.0 + A), 0.1, 2.0);
  float cp = cos(phi), sp = sin(phi);
  mat2 SR = mat2(0.5 / a, 0.0, 0.0, 0.5 / b) * mat2(cp, sp, -sp, cp);
  int rx = int(sqrt(a * a * cp * cp + b * b * sp * sp)), ry = int(sqrt(a * a * sp * sp + b * b * cp * cp));
  float zeta = 2.0 / uRadius, zc = 0.58, eta = (zeta + cos(zc)) / (sin(zc) * sin(zc));
  vec4 m[8]; vec3 s[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec3(0.0); }
  for (int y = -ry; y <= ry; y++) for (int x = -rx; x <= rx; x++) {
    vec2 u = SR * vec2(float(x), float(y));
    if (dot(u, u) > 0.25) continue;
    vec3 c = texelFetch(uImg, clamp(p + ivec2(x, y), ivec2(0), mx), 0).rgb;
    float w[8], z, sum = 0.0;
    float vxx = zeta - eta * u.x * u.x, vyy = zeta - eta * u.y * u.y;
    z = max(0.0, u.y + vxx); w[0] = z * z; z = max(0.0, -u.x + vyy); w[2] = z * z;
    z = max(0.0, -u.y + vxx); w[4] = z * z; z = max(0.0, u.x + vyy); w[6] = z * z;
    vec2 r = 0.70710678 * vec2(u.x - u.y, u.x + u.y);
    vxx = zeta - eta * r.x * r.x; vyy = zeta - eta * r.y * r.y;
    z = max(0.0, r.y + vxx); w[1] = z * z; z = max(0.0, -r.x + vyy); w[3] = z * z;
    z = max(0.0, -r.y + vxx); w[5] = z * z; z = max(0.0, r.x + vyy); w[7] = z * z;
    for (int k = 0; k < 8; k++) sum += w[k];
    float g = exp(-3.125 * dot(u, u)) / max(sum, 1e-6);
    for (int k = 0; k < 8; k++) { float wk = w[k] * g; m[k] += vec4(c * wk, wk); s[k] += c * c * wk; }
  }
  vec4 acc = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    if (m[k].w <= 0.0) continue;
    vec3 mu = m[k].rgb / m[k].w, va = abs(s[k] / m[k].w - mu * mu);
    float w = 1.0 / (1.0 + pow(uHard * 1000.0 * (va.r + va.g + va.b), 0.5 * uSharp));
    acc += vec4(mu * w, w);
  }
  o = vec4(acc.rgb / max(acc.w, 1e-6), 1.0);
}`;
  // 4. 붓 자국: 잡음을 형태의 결(텐서의 작은 고유벡터) 따라 끌어 문지른다 (선적분 합성곱). 결이 없는 곳은 비스듬한 붓질
  const FS_STROKE = `uniform sampler2D uT; uniform float uLen, uCell, uSeed;
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
vec2 flow(vec2 p, vec2 prev) {
  vec4 t = texture(uT, p / vec2(textureSize(uT, 0)));
  float E = t.x, G = t.y, F = t.z, D = sqrt((E - G) * (E - G) + 4.0 * F * F);
  float l1 = 0.5 * (E + G + D), l2 = 0.5 * (E + G - D), A = (l1 + l2 > 1e-7) ? (l1 - l2) / (l1 + l2) : 0.0;
  vec2 tg = vec2(l1 - E, -F); tg = length(tg) > 1e-9 ? normalize(vec2(-tg.y, tg.x)) : vec2(1.0, 0.0);
  vec2 dflt = vec2(0.8, 0.6);
  if (dot(tg, dflt) < 0.0) tg = -tg;
  vec2 d = normalize(mix(dflt, tg, smoothstep(0.05, 0.35, A) * smoothstep(0.03, 0.1, sqrt(l1))));   // 결이 흐린 곳(배경)은 한 방향 붓질
  return dot(d, prev) < 0.0 ? -d : d;
}
void main() {
  vec2 p0 = gl_FragCoord.xy;
  float acc = 0.0, ws = 0.0;
  for (int side = 0; side < 2; side++) {
    vec2 p = p0, d = flow(p0, vec2(0.8, 0.6)) * (side == 0 ? 1.0 : -1.0);
    for (int i = 0; i < 14; i++) {
      if (float(i) > uLen) break;
      float w = 1.0 - float(i) / (uLen + 1.0);
      acc += w * vnoise(p / uCell + uSeed); ws += w;
      d = flow(p, d); p += d;
    }
  }
  float k = 0.2 / sqrt(max(1.0, 2.0 * uLen / uCell));
  o = vec4(0.5 + 0.18 * (acc / ws - 0.5) / k, 0.0, 0.0, 1.0);        // 0.5 ± 0.18 (표준편차)
}`;
  // 4b. 나이프·점묘: 쿠와하라 그림 위에 넓은 칼자국·점을 한 층씩 얹는다 (큰 것부터. 뒤 층은 앞 층이 그림과 달라진 곳에만).
  // 화소마다 둘레 칸들의 붓질을 살펴 맨 위 것을 고른다. rgb 는 색, a 는 물감 높이 (0.5 ± 0.18 쯤)
  const FS_DABS = `uniform sampler2D uImg, uPrev, uT; uniform float uCell, uLong, uWide, uTol, uSeed, uLayer, uDots, uGround;
vec2 size;
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
vec2 grain(vec2 c) {         // 칼을 미는 방향: 텐서의 작은 고유벡터, 곧 가장자리를 따라서. 결이 흐린 곳은 한 방향
  vec4 t = texture(uT, c / size);
  float E = t.x, G = t.y, F = t.z, D = sqrt((E - G) * (E - G) + 4.0 * F * F);
  float l1 = 0.5 * (E + G + D), l2 = 0.5 * (E + G - D), A = (l1 + l2 > 1e-7) ? (l1 - l2) / (l1 + l2) : 0.0;
  vec2 tg = vec2(l1 - E, -F); tg = length(tg) > 1e-9 ? normalize(tg) : vec2(0.0, 1.0);
  vec2 dflt = vec2(0.8, 0.6);
  if (dot(tg, dflt) < 0.0) tg = -tg;
  return normalize(mix(dflt, tg, smoothstep(0.05, 0.35, A) * smoothstep(0.03, 0.1, sqrt(l1))));
}
vec3 pigment(vec3 c, vec2 id) {   // 점묘: 섞지 않은 물감 점. 채도를 올려 흔들고, 몇 점은 보색(그늘은 군청, 밝은 곳은 주황)으로 찍어 눈에서 섞이게 한다
  float l = luma(c), r1 = hash(id + 3.7), r2 = hash(id + 9.1), r3 = hash(id + 15.3);
  vec3 d = l + (c - l) * (1.7 + 1.4 * r1);
  d *= 1.0 + (r2 - 0.5) * 0.55;
  vec3 far = mix(vec3(0.16, 0.2, 0.52), vec3(0.98, 0.7, 0.3), smoothstep(0.18, 0.65, l)) * (0.45 + 1.1 * l);
  return clamp(mix(d, far, step(r3, 0.2) * 0.6), 0.0, 1.0);
}
void main() {
  size = vec2(textureSize(uImg, 0));
  vec2 p = gl_FragCoord.xy;
  vec4 prev = texelFetch(uPrev, ivec2(p), 0);
  vec4 best = uLayer < 0.5 ? vec4(mix(prev.rgb, vec3(0.86, 0.8, 0.68), uGround), 0.5) : prev;
  float top = -1.0;
  vec2 g = floor(p / uCell);
  int R = int(ceil(uLong)) + 1;
  for (int j = -R; j <= R; j++) for (int i = -R; i <= R; i++) {
    vec2 id = g + vec2(float(i), float(j)) + uSeed;
    vec2 c = (g + vec2(float(i), float(j)) + 0.5 + 0.9 * (vec2(hash(id), hash(id + 11.0)) - 0.5)) * uCell;
    float pr = hash(id + 23.0), s1 = hash(id + 31.0), s2 = hash(id + 37.0);
    if (pr <= top) continue;
    vec2 d = p - c;
    if (uDots > 0.5) {
      float r = uCell * uWide * (0.75 + 0.5 * s1), q = dot(d, d) / (r * r);
      if (q > 1.0) continue;
      top = pr;
      best = vec4(pigment(texture(uImg, c / size).rgb, id), 0.5 + 0.2 * sqrt(1.0 - q));
    } else {
      vec2 t = grain(c), a = vec2(cos((s1 - 0.5) * 0.5), sin((s1 - 0.5) * 0.5));
      t = vec2(t.x * a.x - t.y * a.y, t.x * a.y + t.y * a.x);
      float u = dot(d, t), v = dot(d, vec2(-t.y, t.x));
      float len = uCell * uLong * (0.7 + 0.6 * s2), wide = uCell * uWide * (0.75 + 0.5 * s1);
      wide *= 1.0 + 0.16 * sin(u / len * 3.0 + s2 * 6.28);         // 칼날이 고르지 않게 눌린 가장자리
      if (abs(u) > len || abs(v) > wide) continue;
      vec3 col = texture(uImg, c / size).rgb, was = texture(uPrev, c / size).rgb;
      if (uLayer > 0.5 && length(col - was) < uTol) continue;
      top = pr;
      float drag = vn(vec2(v / 1.5 + s2 * 40.0, u / (len * 3.0) + s1 * 9.0));   // 칼이 끌고 간 줄
      col = mix(col, texture(uImg, (c + t * u * 0.7) / size).rgb, 0.3);
      float e = abs(v) / wide, ridge = smoothstep(0.7, 1.0, e), lip = smoothstep(0.82, 1.0, u / len);   // 칼날 양옆으로 밀린 둑, 끝에 맺힌 턱
      best = vec4(col * (1.0 + 0.1 * (drag - 0.5)), 0.5 + 0.12 * (s1 - 0.5) + 0.2 * ridge + 0.16 * lip + 0.16 * (drag - 0.5));
    }
  }
  o = best;
}`;
  // 5. 마무리: 쿠와하라가 지운 가는 선을 다시 긋고, 붓 자국의 높낮이를 위쪽 조명으로 비추고(물감 두께), 바니시·채도·대비로 옛 그림 색을 낸다
  const FS_FINISH = `uniform sampler2D uImg, uSrc, uStroke; uniform float uStrokeAmt, uImpasto, uVarnish, uSat, uContrast, uLift, uLine, uHeightA;
float st(ivec2 p) { vec4 t = texelFetch(uStroke, clamp(p, ivec2(0), textureSize(uStroke, 0) - 1), 0); return (mix(t.r, t.a, uHeightA) - 0.5) / 0.18; }   // 물감 높이: 붓 자국은 r, 나이프·점묘는 a
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = texelFetch(uImg, p, 0).rgb, src = texelFetch(uSrc, p, 0).rgb;
  c = mix(c, src, uLine * smoothstep(0.05, 0.18, length(src - c)));     // 원본과 크게 다른 곳 = 면 칠에서 사라진 가는 선 (사진의 잔결은 차이가 작아 그대로 지워진다)
  float s0 = st(p), slope = st(p + ivec2(0, 1)) - st(p - ivec2(0, 1));   // + 면 위로 갈수록 두꺼워진다 = 면이 아래를 본다
  float thick = mix(0.6, 1.25, luma(c));                                  // 밝은 곳일수록 물감을 두껍게 얹었다
  float hi = 1.0 - 0.6 * smoothstep(0.7, 0.95, luma(c));                 // 흰 바탕은 결을 줄인다 (흰 면의 결 그늘이 줄눈·글씨 같은 가는 그림보다 진해져 그림을 덮는다)
  c *= 1.0 + uStrokeAmt * 0.05 * s0 * hi;
  c = c * (1.0 - uImpasto * 0.07 * slope * thick * hi) + uImpasto * 0.035 * max(0.0, -slope * thick * hi - 0.6);
  float l = luma(c);
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  c = mix(c, c * vec3(1.0, 0.93, 0.78), uVarnish);
  c = c * (1.0 - uLift) + uLift * vec3(0.32, 0.24, 0.15);
  vec2 e = gl_FragCoord.xy / vec2(textureSize(uImg, 0)) - 0.5;
  c *= 1.0 - 0.16 * uVarnish * smoothstep(0.3, 0.5, max(abs(e.x), abs(e.y)));
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
  // 2D 텍스처를 묶음의 한 층으로 옮긴다 (층 크기로 늘린다. 원본 mip 에서 읽어 줄어든 그림도 고르다)
  const FS_COPY = `uniform sampler2D uSrc;
void main() { o = texture(uSrc, v); }`;

  // 창밖 (방 셰이더와 창밖만 그리는 셰이더가 같이 쓴다): 등장방형 사진의 띠 (지평선 위 55° ~ 아래 35°) 를 방향으로 읽는다 — 창마다, 보는 자리마다 다른 곳이 보인다.
  // 움직임 (uTime): 풀·나무는 가림판(G)만큼 바람에 흔들리고, 하늘(R)은 두 장을 번갈아 밀며 섞어 구름이 끝없이 흐르는 것처럼 보인다 (제자리에서 uAnim.x 도 안에서만 움직인다)
  const SKY_GLSL = `uniform sampler2D uPano, uFill, uMask;   // 사진, 나무·땅을 하늘 색으로 메운 판, 가림판 (R 하늘, G 흔들릴 것)
uniform vec3 uPanoK;                     // 사진의 밝기 (방의 빛 단위로)
uniform vec4 uAnim;                      // 구름이 흐르는 폭 (도), 주기 (초), 흔들림 (도), 별의 깜박임
uniform float uPanoRot, uPanoZ, uTime, uPanoY;   // 돌림, 넓혀 보기 (창 하나에 사진이 몇 배 넓게 담기나), 올려 보기 (rad: 사진의 이만큼 위를 창 가운데에)
uniform float uLift;                     // 2층 방 (전망창): 0 이 아니면 창밖에 마당을 깔지 않는다 (1 보다 작으면 내려다보는 각도 줄인다 — 위아래 배율이 꺾여 지금은 1)
const vec3 GLASS_TINT = vec3(0.84, 0.87, 0.86);
float skyN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 skyAny(vec2 u, float lod) {         // 하늘만: 하늘이 아닌 곳은 메운 판에서
  return mix(textureLod(uFill, u, max(lod - 1.0, 0.0)).rgb, textureLod(uPano, u, lod).rgb, textureLod(uMask, u, 0.0).r);
}
vec3 skyC(vec3 d) {
  d = normalize(d);
  // 넓혀 보기: 창은 눈에서 멀고 작아 사진의 10° 남짓만 보인다. 방향의 각을 uPanoZ 배로 벌려 유명한 곳이 한눈에 들게 한다 (멀리 있는 풍경처럼 작아진다)
  float el = clamp(asin(clamp(d.y, -1.0, 1.0)) * uPanoZ + uPanoY, -1.5, 1.5);
  vec2 u = vec2(fract(0.5 + atan(d.x, -d.z) * uPanoZ / 6.28318 + uPanoRot), clamp((0.5 - el / 3.14159 - 0.19444) * 2.0, 0.0005, 0.9995));
  float lod = max(0.0, log2(1304.0 * uPanoZ / uF)) + (uPass == 0 ? 1.0 : 0.0);   // 사진 1px 이 화면에서 몇 px 인가 (8192px 가 한 바퀴)
  float t = uTime;
  // 바람: 잎 무더기(0.4° 쯤)마다 박자가 다르고, 돌풍이 지나가며 세졌다 약해진다
  vec2 cell = u * vec2(900.0, 225.0);
  float n1 = skyN(cell), n2 = skyN(cell * 0.37 + 7.0), gust = 0.55 + 0.45 * sin(t * 0.31 + u.x * 31.0 + 2.0 * sin(t * 0.113));
  vec2 sw = vec2(sin(t * 1.9 + n1 * 6.283) * 0.6 + sin(t * 3.3 + n2 * 6.283) * 0.4, 0.45 * sin(t * 2.4 + n2 * 6.283 + 1.3));
  u += sw * (textureLod(uMask, u, 0.0).g * uAnim.z * gust) * vec2(1.0 / 360.0, 1.0 / 90.0);
  vec3 c = textureLod(uPano, u, lod).rgb;
  float m = textureLod(uMask, u, 0.0).r;
  if (m > 0.003) {
    float ph = fract(t / uAnim.y + 0.4 * skyN(u * vec2(28.0, 7.0)));           // 곳곳의 박자를 어긋나게 (한꺼번에 흐려졌다 또렷해지지 않게)
    vec2 fv = vec2(uAnim.x / 360.0 * (0.35 + 0.65 * clamp(1.0 - u.y / 0.6111, 0.0, 1.0)), 0.0);   // 높은 구름일수록 많이 흐른다
    vec3 sk = mix(skyAny(u - fv * (ph - 0.5), lod), skyAny(u - fv * (fract(ph + 0.5) - 0.5), lod), abs(2.0 * ph - 1.0));
    if (uAnim.w > 0.0) {                                                          // 별: 둘레보다 밝은 점이 저마다 깜박인다
      float h = hash(floor(u * vec2(2731.0, 683.0)));
      sk *= 1.0 + uAnim.w * 0.6 * sin(t * (1.5 + 3.0 * h) + h * 40.0) * smoothstep(0.03, 0.2, luma(c) - luma(textureLod(uFill, u, 1.0).rgb));
    }
    c = mix(c, sk, m);
  }
  return lin(c) * uPanoK;
}
// 열린 곳·창 너머: 벽 밖 몇 m 는 이 방 바닥과 같은 돌을 깐 마당(바깥 빛을 받는다), 멀어질수록 사진의 땅으로 넘어간다
vec3 outside(vec3 ro, vec3 d) {
  if (uLift > 0.0) return skyC(d.y < 0.0 ? vec3(d.x, d.y * uLift, d.z) : d);
  vec3 c = skyC(d);
  if (d.y >= 0.0) return c;
  vec3 G = ro + d * (-ro.y / d.y);
  float dw = max(uRoom.x > 0.0 ? abs(G.x) - uRoom.x - uRoom.z : -1e9, -G.z - uRoom.z);   // 벽 바깥 면에서 떨어진 거리
  if (dw > 9.0) return c;
  vec3 alb = lin(texture(uFloor, vec2(G.x / uTile + 0.5, G.z / uTile)).rgb) * uFloorTint * 0.85;
  vec3 E = uSkyE * 0.3 * (0.55 + 0.45 * smoothstep(0.0, 1.2, dw)) + (uKind == 2 ? uLight * max(uLamp.y, 0.0) * 0.9 : vec3(0.0));
  return mix(alb * E, c, smoothstep(3.0, 8.5, dw));
}`;

  // 방: uPass 0 = 바닥에 비칠 상(바닥 밑에 뒤집어 둔 카메라, 반 해상도), 1 = 최종 그림
  const FS_ROOM = `precision highp sampler2DArray;
uniform vec2 uRes, uFull;
uniform float uS, uYh, uYf, uF, uEye, uDist, uBump, uPlaster, uWallOne, uTile, uCells, uGloss, uF0, uBlurK, uExpo, uGrain, uVig, uSeed, uShadow, uSoft;
uniform vec3 uAmb, uWallCol, uFloorTint;
uniform vec4 uWallTile;
// 걸린 액자들 (가운데 그림 + 둘레의 것, 아홉까지). 벽 위 자리 (m), 그림 자리 (액자 그림 안 0~1), 깊이·턱 깊이 (m),
// 화면 크기 (최종 해상도 px: 액자 가로·세로, 그림 가로·세로),
// 판 (x: 둘레 묶음의 층 번호, 가운데 그림은 -1. y: 흐린 조회의 mip 보정, z: 그 흐림을 액자 그림 0~1 로 바꾸는 배율).
// 반복문 안이라 texture() 의 자동 단계를 쓰지 않는다: 또렷한 조회는 화면 크기로 기울기를 주고(textureGrad), 흐린 조회는 단계를 준다(textureLod)
uniform vec4 uObjA[9], uArtRA[9], uPxA[9];
uniform vec3 uDLA[9], uLayA[9];
uniform int uN, uPass, uDeco;
uniform vec4 uDecoP;
// 공간 (gallery-room.js 의 space): 벽 한 장이 아니라 방을 그린다. 그림은 늘 뒤 벽(z 0)에 걸린다
uniform vec4 uRoom;                  // 옆벽까지 x (0 이면 없음), 천장 높이 (0 이면 없음), 벽 두께, 문 너머 방의 깊이
uniform vec4 uOpA[2], uOpB[2];       // 뒤 벽의 문·창 둘: (x0, y0, x1, y1), (종류 0 없음·1 문·2 창, 아치, 창 칸의 폭, 높이 — 0 이면 50·62cm)
uniform vec4 uSdA[2], uSdB[2];       // 옆벽(0 왼쪽·1 오른쪽)에 되풀이되는 문·창: (첫 가운데 z, 폭, 아래 y, 위 y), (종류, 아치, 간격, 0)
uniform vec4 uSkyL;                  // 천창: 반폭 x, z0, z1, 밝기 (0 이면 없음)
uniform vec3 uSkyE, uFarCol, uFarLight;   // 창으로 드는 하늘빛, 옆방의 벽 색·빛
uniform vec2 uFarArt;                // 옆방 두 벽(왼쪽 문·오른쪽 문 너머)에 걸 그림: 걸린 액자 번호 (-1 이면 없음)   // 창밖 하늘 (위·지평선·지평선의 빛·구름), 창으로 드는 하늘빛, 문 너머 방의 벽 색·조명
uniform float uBench, uHaze, uBrick;   // uBrick: 옆벽을 흰 칠 벽돌로 (전망창)
float gHole;                         // 이 화소가 창밖을 얼마나 비추나 (0~1). 최종 그림에서는 그만큼 뚫어 두고, 뒤에서 창밖만 따로 움직여 그린다 (FS_OUT)
vec2 gFr;                            // 지금 화소 (최종 해상도 px, 위에서부터)
vec4 gOpR; float gOpArch, gOpKind;   // 옆벽 화소에서 가장 가까운 문·창 (scene 이 정한다. 둘레 몰딩을 그린다)
uniform sampler2D uWall, uWallN, uFloor, uFloorR, uRefl, uFr0, uArt0;
uniform sampler2DArray uFrX, uArtX;    // 둘레 액자 사진·그림: 층마다 하나씩 같은 크기로 늘려 담았다 (판이 늘어도 텍스처 자리 16 을 넘지 않게)
${ROOM.glsl}

vec4 frB(int i, vec2 u, float l) {          // 흐린 조회 (그림자·어둠). l 은 가운데 액자 사진 기준 단계. 둘레 판은 화면에서 같은 만큼 흐려지게 고친다
  vec3 k = uLayA[i];
  return k.x < 0.0 ? textureLod(uFr0, u, l) : textureLod(uFrX, vec3(u, k.x), l + k.y);
}
vec4 frS(int i, vec2 u) {                   // 또렷한 조회: 화면 1px 이 액자 사진 0~1 에서 얼마인가 (반 해상도에서는 두 배)
  float pk = uFull.x / uRes.x;
  vec2 dx = vec2(pk / uPxA[i].x, 0.0), dy = vec2(0.0, pk / uPxA[i].y);
  return uLayA[i].x < 0.0 ? textureGrad(uFr0, u, dx, dy) : textureGrad(uFrX, vec3(u, uLayA[i].x), dx, dy);
}
vec3 artS(int i, vec2 u) {
  float pk = uFull.x / uRes.x;
  vec2 dx = vec2(pk / uPxA[i].z, 0.0), dy = vec2(0.0, pk / uPxA[i].w);
  return (uLayA[i].x < 0.0 ? textureGrad(uArt0, u, dx, dy) : textureGrad(uArtX, vec3(u, uLayA[i].x), dx, dy)).rgb;
}
vec2 fuv(int i, vec2 p) { vec4 o = uObjA[i]; return vec2((p.x - o.x) / (o.z - o.x), (o.w - p.y) / (o.w - o.y)); }
float box(vec2 u, vec4 r, float k) { vec2 a = smoothstep(r.xy - k, r.xy + k, u) * (1.0 - smoothstep(r.zw - k, r.zw + k, u)); return a.x * a.y; }
float cover(int i, vec2 u, float lod) {     // 액자+그림이 이 자리를 얼마나 덮나 (lod 만큼 흐리게). 액자 사진 밖으로 멀어지면 서서히 0
  vec2 fade = smoothstep(vec2(-0.3), vec2(0.0), u) * smoothstep(vec2(1.3), vec2(1.0), u);
  if (fade.x * fade.y <= 0.0) return 0.0;
  // 그림은 안쪽보다 조금 넓게(uArtRA) 깔린다. 액자 사진의 구멍이 안쪽보다 넓은 곳에서 그림자에 밝은 줄이 생기지 않게 그것으로 덮는다
  return max(frB(i, clamp(u, 0.0, 1.0), lod).a, box(u, uArtRA[i], exp2(lod + uLayA[i].y) * uLayA[i].z)) * fade.x * fade.y;
}

// 벽 디자인 (gallery-room.js 의 deco): 미장 위에 몰딩·줄무늬·거푸집 자국을 그린다. k: 칠의 밝기, dn: 면의 기울기 (몰딩이 빛을 받게)
float rsd(vec2 q, vec2 hf, out vec2 g) {      // 사각형 테두리까지 거리 (안쪽 −). g: 테두리에서 바깥을 보는 방향 (모서리는 45° 로 맞댄다)
  vec2 d = abs(q) - hf;
  g = d.x > d.y ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y));
  return max(d.x, d.y);
}
float ridge(float sd, float w) { return abs(sd) < w ? sin(3.14159 * sd / w) : 0.0; }   // 볼록한 몰딩의 기울기: 가운데 0, 바깥쪽 +
void wallDeco(vec2 p, out float k, out vec2 dn) {
  k = 1.0; dn = vec2(0.0);
  vec2 g;
  if (uDeco == 1) {                // 징두리 판벽: 허리 몰딩 아래는 짙게 칠한 나무 판
    float H = uDecoP.x, mw = uDecoP.w;
    if (p.y < H + mw) {
      k = uDecoP.y;
      dn.y += 1.2 * ridge(p.y - H, mw) + 0.8 * ridge(p.y - 0.15, 0.022);
      float cx = floor(p.x / uDecoP.z + 0.5) * uDecoP.z, y0 = 0.27, y1 = H - 0.13;
      float sd = rsd(p - vec2(cx, 0.5 * (y0 + y1)), vec2(0.5 * uDecoP.z - 0.1, 0.5 * (y1 - y0)), g);
      dn += 0.9 * g * ridge(sd, 0.022);
      k *= 1.0 - 0.12 * smoothstep(0.0, 0.05, -sd);          // 판 안쪽은 조금 들어가 어둡다
    }
  } else if (uDeco == 2) {         // 줄무늬 벽지: 폭이 같은 두 색 줄, 경계에 가는 밝은 줄
    float w = uDecoP.x, u = abs(fract(p.x / (2.0 * w)) - 0.5) * 2.0 * w, e = 0.0015;
    k = mix(1.0, uDecoP.y, smoothstep(0.5 * w - e, 0.5 * w + e, u));
    k = mix(k, 1.3, 0.7 * (1.0 - smoothstep(0.5 * uDecoP.z, 0.5 * uDecoP.z + e, abs(u - 0.5 * w))));
  } else if (uDeco == 3) {         // 노출 콘크리트: 거푸집 판의 이음매와 폼타이 구멍 (판마다 여섯), 판마다 조금 다른 색
    vec2 sz = uDecoP.xy, c = p / sz + vec2(0.5, 0.0), q = (fract(c) - 0.5) * sz, d = 0.5 * sz - abs(q);
    float seam = 1.0 - smoothstep(0.0015, 0.006, min(d.x, d.y));
    k = (1.0 + 0.14 * (paneHash(floor(c)) - 0.5)) * (0.86 + 0.28 * paneNoise(p * 0.8 + 3.0)) * (1.0 - 0.32 * seam);
    vec2 hc = vec2(sz.x / 3.0, sz.y / 2.0), hq = (fract((q + 0.5 * sz) / hc) - 0.5) * hc;
    float r = length(hq), R = uDecoP.z;
    k *= mix(0.3, 1.0, smoothstep(R - 0.004, R, r));
    k *= 1.0 + 0.3 * (1.0 - smoothstep(0.0, 0.006, abs(r - R - 0.003))) * max(0.0, -hq.y / max(r, 1e-4));   // 구멍 아래 턱이 빛을 받는다
  } else if (uDeco == 4) {         // 몰딩 패널: 허리 몰딩 위아래로 몰딩 액자를 두른 벽 (가운데 패널 가운데가 x 0)
    float P1 = uDecoP.x, mw = uDecoP.z, R = uDecoP.w, cx = floor(p.x / P1 + 0.5) * P1, hw = 0.5 * (P1 - uDecoP.y);
    dn.y += 1.1 * ridge(p.y - R, 0.032) + 0.8 * ridge(p.y - 0.16, 0.024);
    float y0 = 0.3, y1 = R - 0.15;
    float sd = rsd(p - vec2(cx, 0.5 * (y0 + y1)), vec2(hw, 0.5 * (y1 - y0)), g);
    dn += 0.9 * g * ridge(sd, 0.7 * mw);
    y0 = R + 0.17; y1 = 4.3;
    sd = rsd(p - vec2(cx, 0.5 * (y0 + y1)), vec2(hw, 0.5 * (y1 - y0)), g);
    dn += g * (1.1 * ridge(sd, mw) + 0.7 * ridge(sd + 2.3 * mw, 0.45 * mw));    // 굵은 몰딩과 그 안쪽의 가는 줄
  }
}

// --- 공간: 문·창 ------------------------------------------------------------
// 벽 두께를 지나는 선분 a→b (벽 좌표) 가 문설주·턱에 닿는 자리 (0~1. 1 이면 그대로 지나간다). n: 닿은 면이 보는 쪽
float revealHit(vec2 a, vec2 b, vec4 r, float arch, out vec2 n) {
  vec2 g; n = vec2(0.0);
  if (openSd(b, r, arch, g) < 0.0) return 1.0;
  float lo = 0.0, hi = 1.0;
  for (int i = 0; i < 7; i++) { float m = 0.5 * (lo + hi); if (openSd(mix(a, b, m), r, arch, g) < 0.0) lo = m; else hi = m; }
  openSd(mix(a, b, hi), r, arch, g);
  n = -g;
  return lo;
}
${SKY_GLSL}
// 창 (유리를 낀 것): 벽 바깥 면 쪽에 끼운 나무 창. 두께가 있는 틀·창짝·창살을 거리 함수로 따라가 맞힌다 — 비스듬히 보면 옆면이 보인다.
// 창 좌표 p = (벽 위 가로, 높이, 바깥 면에서 방 쪽으로 들어온 깊이 m). 유리는 깊이 5cm 에 있다
float sdB2(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
vec4 gWr; float gWarch; vec2 gWp;    // 지금 창이 난 곳, 창 칸의 크기 (0 이면 보통)
float winSd(vec3 p) {
  vec2 g; float e = -openSd(p.xy, gWr, gWarch, g);                              // 뚫린 곳 가장자리에서 안쪽으로
  if (gWp.x < 0.0) {                                                             // 통유리: 짙은 금속 테두리 4cm 와 세로 멀리언 (폭 4cm, 깊이 10cm 의 핀)
    float wd0 = gWr.z - gWr.x, n = max(1.0, floor(wd0 / -gWp.x + 0.5)), c = wd0 / n;
    float dv = abs((fract((p.x - gWr.x) / c + 0.5) - 0.5) * c);
    return min(max(e - 0.04, abs(p.z - 0.055) - 0.05), sdB2(vec2(dv, p.z - 0.055), vec2(0.018, 0.05)) - 0.002);
  }
  float d = max(e - 0.045, abs(p.z - 0.05) - 0.05);                              // 문틀: 폭 4.5cm, 깊이 10cm
  d = min(d, sdB2(vec2(e - 0.068, p.z - 0.05), vec2(0.024, 0.028)) - 0.006);     // 창짝의 울거미 (둥글린 모)
  float wd = gWr.z - gWr.x, top = gWarch > 0.5 && gWarch < 1.5 ? gWr.w - 0.5 * wd : gWr.w;   // 아치가 시작되는 높이
  float px = gWp.x > 0.0 ? gWp.x : 0.5, py = gWp.y > 0.0 ? gWp.y : 0.62, n0 = gWp.x > 0.0 ? 1.0 : 2.0;   // 통창은 칸이 크고 한 줄이어도 된다
  float nx = max(n0, floor(wd / px + 0.5)), cx = wd / nx, ny = max(n0, floor((top - gWr.y) / py + 0.5)), cy = (top - gWr.y) / ny;
  float dv = abs((fract((p.x - gWr.x) / cx + 0.5) - 0.5) * cx);                  // 세로 살 (아치 속까지 올라간다)
  float dh = ny < 1.5 ? 9.0 : p.y < top + 0.02 ? abs((fract((p.y - gWr.y) / cy + 0.5) - 0.5) * cy) : 9.0;   // 가로 살 (아치가 시작되는 줄까지)
  if (gWarch > 1.5) { dv = abs(p.x - 0.5 * (gWr.x + gWr.z)); dh = abs(p.y - 0.5 * (gWr.y + gWr.w)); }   // 둥근 창은 열십자
  return min(d, sdB2(vec2(min(dv, dh), p.z - 0.05), vec2(0.008, 0.018)) - 0.005);   // 창살: 폭 2.6cm, 깊이 4.6cm
}
// 벽 안쪽 면의 qi 에서 바깥 면의 qo 로 가는 선 (길이 seg m) 이 창에서 만나는 것. 돌려주는 값: 틀·유리에 비친 것의 색 (선형, 가린 만큼 곱한 것), 가린 정도 (1 - 창밖이 비치는 정도)
// Nw·Tw: 벽이 방을 보는 쪽·벽 위 가로, pw: 이 자리에서 화면 1px 의 크기 (m),
// dk: 유리에 비친 것의 세기. 최종 그림은 창밖과 톤 매핑 뒤에 겹쳐지므로, 밝은 창밖 위에서 뿌옇게 뜨지 않게 창밖이 밝을수록 줄인다
vec4 window(vec2 qi, vec2 qo, float seg, vec4 r, float arch, vec3 rd, vec3 Nw, vec3 Tw, float pw, float dk) {
  float th = uRoom.z, t = 1.0 - 0.11 / th, dmin = 1e9, tm = t; bool hit = false;
  gWr = r; gWarch = arch;
  for (int i = 0; i < 44; i++) {
    float d = winSd(vec3(mix(qi, qo, t), th * (1.0 - t)));
    if (d < dmin) { dmin = d; tm = t; }
    if (d < 0.0004) { hit = true; break; }
    t += d / seg;
    if (t > 1.0) break;
  }
  float cov = hit ? 1.0 : clamp(1.0 - dmin / pw, 0.0, 1.0);                       // 스쳐 지나간 선은 그만큼만 (가장자리가 계단지지 않게)
  // 유리: 스칠수록 방이 비치고, 틀·살 둘레에 먼지가 끼어 바깥 빛에 뿌옇다
  vec3 V = -normalize(rd);
  vec2 qg = mix(qi, qo, 1.0 - 0.05 / th);
  float F = 0.04 + 0.96 * pow(1.0 - abs(dot(V, Nw)), 5.0);
  float grime = 0.2 * exp(-max(winSd(vec3(qg, 0.05)), 0.0) / 0.02) + 0.14 * paneNoise(qg * 2.6) * paneNoise(qg * 19.0);
  vec3 room = (uWallCol * 2.2 + 0.25) * (uAmb + uSkyE * 0.05) * (0.75 + 0.5 * paneNoise(qg * 0.9 + 2.0));
  float sheen = 0.4 + 0.6 * smoothstep(0.0, 0.5, sin((qg.x * 0.8 + qg.y) * 1.7 + 1.3));   // 방의 밝은 곳이 비스듬히 비친다
  vec4 res = vec4((room * (F + 0.07) * sheen + uSkyE * 0.05 * grime) * dk, 1.0 - (1.0 - F) * (1.0 - 0.6 * grime));
  if (cov <= 0.0) return res;
  // 틀·살: 흰 칠을 한 나무. 방을 보는 면은 방의 빛, 옆면은 창밖의 빛을 받는다 (역광이라 앞은 어둡고 옆이 밝다)
  vec3 p = vec3(mix(qi, qo, tm), th * (1.0 - tm)), n = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
    n += e * winSd(p + e * 0.0007);
  }
  n = normalize(n);
  float ao = 1.0;
  for (int i = 1; i <= 3; i++) { float h = 0.008 * float(i * i); ao -= (h - winSd(p + n * h)) / h * 0.22 / float(i); }
  ao = clamp(ao, 0.25, 1.0);
  vec3 Vl = vec3(dot(V, Tw), V.y, dot(V, Nw)), sunL = vec3(dot(uLamp, Tw), uLamp.y, dot(uLamp, Nw));
  vec3 alb = (gWp.x < 0.0 ? vec3(0.05, 0.044, 0.038) : vec3(0.74, 0.71, 0.64)) * (0.92 + 0.16 * paneNoise(vec2(p.x + p.y, p.z + p.x - p.y) * 60.0));   // 통유리는 짙은 청동빛 금속
  vec3 skyR = uSkyE * 0.2;                                                        // 창밖의 밝기 어림
  vec3 E = (mix(uAmb, vec3(luma(uAmb)), 0.6) * 1.3 + skyR * 0.12) * (0.5 + 0.5 * n.z) + skyR * (0.5 - 0.5 * n.z) * 1.6;   // 방 쪽 빛은 색을 덜고 (푸른 그늘빛에 틀이 파랗게 뜨지 않게), 창밖 빛이 조금 돌아 든다
  if (uKind == 2 && sunL.z < 0.0) E += uLight * max(dot(n, sunL), 0.0) * 0.5;
  vec3 R = reflect(-Vl, n);
  vec3 spec = skyR * (0.04 + 0.96 * pow(1.0 - max(dot(n, Vl), 0.0), 5.0)) * smoothstep(0.05, -0.35, R.z) * 0.8;   // 반광 칠에 비친 하늘
  if (gWp.x < 0.0) { E = mix(E, uAmb * 0.6, 0.6); spec *= 0.35; }               // 짙은 금속: 옆면이 하늘빛에 은색으로 뜨지 않게
  return mix(res, vec4((alb * E + spec) * ao, 1.0), cov);
}
// 문·창·천창으로 드는 빛 (하늘빛, 옆방의 빛): 뚫린 곳마다 그 가운데에 놓인 넓은 광원 하나로 친다
vec3 areaE(vec3 P, vec3 n, vec3 c, vec3 ns, float A, vec3 col) {
  vec3 v = c - P; float r2 = max(dot(v, v), 1e-4); vec3 l = v * inversesqrt(r2);
  return col * A * max(dot(ns, -l), 0.0) * max(dot(n, l), 0.0) / (3.14159 * r2 + A);
}
uniform float uPortalK;
vec3 portalA(vec3 P, vec3 n);
vec3 portal(vec3 P, vec3 n) { return portalA(P, n) * uPortalK; }   // 공간마다 문·창으로 드는 빛의 세기 (전망창은 큰 유리벽이라 세게)
vec3 portalA(vec3 P, vec3 n) {
  vec3 e = vec3(0.0), door = uFarLight * uFarCol * 1.5;
  for (int i = 0; i < 2; i++) {
    vec4 a = uOpA[i], b = uOpB[i];
    if (b.x > 0.5) {
      float wd = a.z - a.x; vec3 col = b.x > 1.5 ? uSkyE : door;
      if (wd > 3.0) {   // 통유리 (전망창): 점 하나로 치면 창 옆의 벽이 창을 비스듬히 봐 오히려 어두워진다 — 폭을 넷으로 나눈다.
        for (int k = 0; k < 4; k++) e += areaE(P, n, vec3(a.x + wd * (float(k) + 0.5) / 4.0, 0.5 * (a.y + a.w), 0.0), vec3(0, 0, 1), wd * (a.w - a.y) / 4.0, col);
        // 창 앞 바닥에서 튄 하늘빛: 창과 같은 면 (창 위 벽) 은 창에서 직접 빛을 못 받아 검게 죽는다
        e += areaE(P, n, vec3(0.5 * (a.x + a.z), 0.0, 1.6), vec3(0, 1, 0), wd * 3.0, col * 0.5);
      } else e += areaE(P, n, vec3(0.5 * (a.x + a.z), 0.5 * (a.y + a.w), 0.0), vec3(0, 0, 1), wd * (a.w - a.y), col);
    }
    a = uSdA[i]; b = uSdB[i];
    if (b.x > 0.5) {
      float sg = i == 0 ? -1.0 : 1.0;
      for (int k = 0; k < 3; k++) e += areaE(P, n, vec3(sg * uRoom.x, 0.5 * (a.z + a.w), a.x + float(k) * b.z), vec3(-sg, 0, 0), a.y * (a.w - a.z), b.x > 1.5 ? uSkyE : door);
    }
  }
  if (uSkyL.w > 0.0) e += areaE(P, n, vec3(0.0, uRoom.y, 0.5 * (uSkyL.y + uSkyL.z)), vec3(0, -1, 0), 2.0 * uSkyL.x * (uSkyL.z - uSkyL.y), uSkyE * uSkyL.w);
  return e;
}

// 벽 한 면. q: 벽 위 자리 (가로, 높이 m), P: 세상 자리, T·N: 벽의 가로 방향과 벽이 보는 쪽. back: 그림이 걸린 뒤 벽 (액자 그림자). L·D: 이 자리에 오는 빛 (lightAt)
vec3 trimCol() { return mix(uWallCol, vec3(luma(uWallCol)), 0.35) * 1.05 + 0.01; }   // 문틀·문설주의 칠 (벽 색을 조금 누른 것)
vec3 wallSurf(vec2 q, vec3 P, vec3 T, vec3 N, bool back, vec3 L, vec3 D) {
  vec2 tu = (q + uWallTile.zw) / uWallTile.x, tv = mat2(0.8, 0.6, -0.6, 0.8) * q / uWallTile.y + 0.37;   // 미장은 두 배율·각도를 섞어 질감 반복을 숨긴다
  float d1 = texture(uWall, tu).r;
  vec3 n1 = texture(uWallN, tu).xyz * 2.0 - 1.0;
  float det = mix(0.6 * d1 + 0.4 * texture(uWall, tv).r, d1, uWallOne);
  vec3 n = mix(0.6 * n1 + 0.4 * (texture(uWallN, tv).xyz * 2.0 - 1.0), n1, uWallOne);
  float dk; vec2 dn;
  wallDeco(q, dk, dn);
  float ao = 1.0;
  int wid = back ? 0 : T.z < 0.0 ? 1 : 2;                 // 액자가 걸린 벽 (0 뒤 벽 · 1 왼쪽 · 2 오른쪽)
  vec2 fp = back ? P.xy : vec2(T.z * P.z, P.y);          // 액자 좌표: 그 벽을 마주 본 사람의 오른쪽이 + (왼쪽 벽은 유리 쪽, 오른쪽 벽은 방 안쪽)
  bool brick = uBrick > 0.5 && !back;
  if (brick) {                                           // 흰 칠 벽돌: 길쭉한 벽돌 (24 × 6.4cm 자리, 줄눈 1cm 를 조금 들여 쳤다), 반 장씩 어긋나게 쌓기
    vec2 bs = vec2(0.24, 0.064);
    float row = floor(fp.y / bs.y);
    vec2 bq = vec2(fp.x / bs.x + 0.5 * mod(row, 2.0), fp.y / bs.y), cell = floor(bq), f = fract(bq) * bs, jd = min(f, bs - f);
    float dj = min(jd.x, jd.y) - 0.005;                  // 벽돌 가장자리까지 (안쪽 +)
    dk = (0.9 + 0.14 * paneHash(cell + 0.37)) * mix(1.0, 0.62, 1.0 - smoothstep(-0.0008, 0.0012, dj));   // 벽돌마다 칠이 먹은 정도가 조금 다르고, 들어간 줄눈은 어둡다
    vec2 gb = jd.x < jd.y ? vec2(f.x < 0.5 * bs.x ? -1.0 : 1.0, 0.0) : vec2(0.0, f.y < 0.5 * bs.y ? -1.0 : 1.0);
    dn = gb * 1.1 * step(0.0, dj) * (1.0 - smoothstep(0.0, 0.005, dj));   // 둥글게 닳은 모서리
    dn += (vec2(paneNoise(fp * 90.0), paneNoise(fp * 90.0 + 4.0)) - 0.5) * 0.5;   // 벽돌 겉의 오톨도톨함 (칠 밑)
  }
  if (uRoom.y > 0.0) {             // 방: 천장 돌림띠와 걸레받이, 모서리의 그늘
    dn.y += 0.9 * ridge(q.y - (uRoom.y - 0.05), 0.05) + 0.7 * ridge(q.y - (uRoom.y - 0.17), 0.035);
    if (uDeco != 1 && uDeco != 4 && !brick) { dn.y += 0.8 * ridge(q.y - 0.13, 0.02); dk *= mix(0.78, 1.0, step(0.13, q.y)); }
    ao *= 1.0 - 0.35 * exp(-(uRoom.y - q.y) / 0.3);
  }
  if (uRoom.x > 0.0) ao *= 1.0 - 0.35 * exp(-(back ? uRoom.x - abs(P.x) : P.z) / 0.3);
  float trim = 0.0;                             // 문·창 둘레의 칠한 문틀 (케이싱): 폭 10cm, 바깥 턱·가운데 홈, 벽에 지는 그늘 줄
  vec2 cg = vec2(0.0); float csd = 9.0;
  if (back) for (int i = 0; i < 2; i++) {
    vec2 g; float sd = uOpB[i].x > 0.5 && uOpB[i].z >= 0.0 ? openSd(q, uOpA[i], uOpB[i].y, g) : 9.0;   // 통유리(칸 폭 −)는 칠한 문틀 없이
    if (sd < csd) { csd = sd; cg = g; }
  }
  else if (gOpKind > 0.5) { vec2 g; csd = openSd(vec2(P.z, P.y), gOpR, gOpArch, g); cg = vec2(T.z * g.x, g.y); }   // 옆벽 (벽 좌표의 가로는 z 에 sg 를 곱한 쪽)
  if (csd > 0.0 && csd < 0.13 && q.y > 0.0) {
    const float cw = 0.1;
    if (csd < cw) {
      trim = 1.0;
      dn = cg * (1.1 * ridge(csd - 0.016, 0.016) - 0.5 * ridge(csd - 0.05, 0.012) + 0.9 * ridge(csd - 0.08, 0.02));
      ao *= 1.0 - 0.3 * exp(-csd / 0.006);                                    // 문설주와 만나는 안쪽 모서리
    } else ao *= 1.0 - 0.45 * exp(-(csd - cw) / 0.012);                      // 문틀이 벽에 드리운 그늘
  }
  n = normalize(vec3(n.xy * uBump + dn, max(n.z, 0.2)));
  vec3 nw = normalize(T * n.x + vec3(0.0, 1.0, 0.0) * n.y + N * n.z);
  vec3 alb = uWallCol * dk * (1.0 + (det - 0.5) * 2.4 * uPlaster);
  if (brick) alb = vec3(0.47, 0.458, 0.43) * dk * (1.0 + (det - 0.5) * 0.25);   // 흰 칠 (벽 색과 따로)
  if (trim > 0.5) { nw = normalize(T * dn.x + vec3(0.0, dn.y, 0.0) + N); alb = trimCol() * (1.0 + (det - 0.5) * 0.3); }
  float sh = 1.0;
  vec3 Lw = vec3(dot(L, T), L.y, max(dot(L, N), 0.02));    // 벽 좌표의 빛 (가로, 위, 벽 밖으로)
  for (int i = 0; i < 9; i++) {
    if (i >= uN) break;
    if (int(uDLA[i].z + 0.5) != wid) continue;
    sh *= 1.0 - uShadow * cover(i, fuv(i, fp + Lw.xy * (uDLA[i].x / Lw.z)), uSoft);   // 액자가 드리운 그림자 (길이 = 깊이 × 빛의 기울기)
    ao *= 1.0 - 0.5 * cover(i, fuv(i, fp), 6.0);                                       // 액자 둘레는 방의 빛도 덜 받는다
  }
  vec3 amb = (uAmb * (1.2 - 0.45 * smoothstep(0.0, 4.5, q.y)) + bounce(P) + portal(P, N)) * ao;   // 바닥에서 튄 빛이 아래쪽 벽을 조금 더 밝힌다
  vec3 c = alb * (D * max(dot(nw, L), 0.0) * sh + amb);
  return c * mix(0.12, 1.0, smoothstep(0.012, 0.017, q.y));           // 벽 밑동 15mm 그늘 줄눈
}

// 벽에 건 액자. p: 액자 좌표 (wallSurf 의 fp), wid: 벽, T·N: 그 벽의 가로·벽이 보는 쪽, off: 벽까지 (뒤 벽 0, 옆벽 uRoom.x)
// 액자는 벽에서 깊이 dl.x 만큼 나온 상자: 선이 벽에 닿은 자리 p 에서 눈 쪽으로 되짚어 앞면에 닿는 자리를 찾고, 앞면을 비껴가면 상자 옆면 (액자 두께) 을 그린다.
// e: 눈 쪽으로 벽에서 1m 나올 때 벽 좌표로 옮겨 가는 만큼 (비스듬히 볼수록 크다)
vec3 framed(vec2 p, vec3 c, int wid, vec3 T, vec3 N, float off, vec3 rd) {
  vec3 V = -normalize(rd);
  float cn = max(dot(V, N), 0.04);
  vec2 e = vec2(dot(V, T), V.y) / cn;
  for (int i = 0; i < 9; i++) {
    if (i >= uN) break;
    if (int(uDLA[i].z + 0.5) != wid) continue;
    vec3 dl = uDLA[i]; vec4 ar = uArtRA[i], o = uObjA[i];
    vec2 pf = p + e * dl.x, u = fuv(i, pf);                                    // 앞면에서의 자리
    bool front = all(greaterThanEqual(u, vec2(0.0))) && all(lessThanEqual(u, vec2(1.0)));
    if (front && frB(i, u, 0.0).a < 0.5 && box(u, ar, 0.0) <= 0.0) front = false;   // 액자 사진의 바깥 (투명한 곳)
    if (!front) {                                                              // 옆면: 벽(0)과 앞면(dl.x) 사이에서 선이 테 윤곽 (액자 사진이 불투명한 곳) 안으로 드는 눈 쪽 첫 자리
      vec2 es = vec2(abs(e.x) < 1e-5 ? 1e-5 : e.x, abs(e.y) < 1e-5 ? 1e-5 : e.y);
      vec2 a = (o.xy - p) / es, b = (o.zw - p) / es, sn = min(a, b), sx = max(a, b);
      float s0 = max(max(sn.x, sn.y), 0.0), s1 = min(min(sx.x, sx.y), dl.x);
      if (s0 >= s1) continue;                                                  // 상자 네모에도 안 든다
      float hi = s1, lo = s0, sh = -1.0;
      for (int k = 0; k <= 10; k++) {                                          // 눈 쪽에서 벽 쪽으로 걸어 들어간다
        float sk = mix(s1, s0, float(k) / 10.0);
        if (frB(i, fuv(i, p + e * sk), 0.0).a > 0.5) { sh = sk; lo = sk; break; }
        hi = sk;
      }
      if (sh < 0.0) continue;
      for (int k = 0; k < 5; k++) { float m = 0.5 * (lo + hi); if (frB(i, fuv(i, p + e * m), 0.0).a > 0.5) lo = m; else hi = m; }
      vec2 q = p + e * lo, uq = fuv(i, q), du = vec2(0.004, 0.0);
      vec2 ga = vec2(frB(i, uq + du, 1.0).a - frB(i, uq - du, 1.0).a, frB(i, uq + du.yx, 1.0).a - frB(i, uq - du.yx, 1.0).a);
      vec2 n2 = length(ga) > 1e-4 ? normalize(vec2(-ga.x, ga.y)) : normalize(sign(e) * vec2(1.0, 0.3));   // 윤곽 바깥쪽 (벽 좌표)
      vec3 nw = normalize(T * n2.x + vec3(0.0, n2.y, 0.0));
      vec4 fe = frB(i, uq - vec2(n2.x, -n2.y) * 0.02, 2.0);                    // 테 바깥 몰딩의 색
      vec3 fc = fe.a > 0.2 ? lin(fe.rgb / fe.a) : vec3(0.12, 0.08, 0.05);
      vec3 Ps = T * q.x + vec3(0.0, q.y, 0.0) - N * off + N * lo, Ls, Ds = lightAt(Ps, Ls);
      float ao = 0.55 + 0.45 * smoothstep(0.0, 0.02, lo);                      // 벽에 닿는 곳은 어둡다
      return fc * 0.8 * (Ds * max(dot(Ls, nw), 0.0) + (uAmb + bounce(Ps) + portal(Ps, nw)) * 1.1) * ao;
    }
    p = pf;
    vec3 Pw = T * p.x + vec3(0.0, p.y, 0.0) - N * off + N * dl.x;              // 액자 앞면의 세상 자리
    vec3 L, D = lightAt(Pw, L), E = D * max(dot(L, N), 0.0), amb = uAmb + bounce(Pw);
    L = vec3(dot(L, T), L.y, max(dot(L, N), 0.02));                            // 아래 그림자는 벽 좌표로
    float ia = box(u, ar, 0.0004);
    if (ia > 0.0) {
      vec2 au = (u - ar.xy) / (ar.zw - ar.xy);
      vec3 a = lin(artS(i, vec2(au.x, 1.0 - au.y)));
      float sh = 1.0 - 0.85 * frB(i, fuv(i, p + L.xy * (dl.y / L.z)), 2.0).a;   // 액자 턱이 그림에 드리운 그림자
      float ao = 1.0 - 0.4 * frB(i, u, 4.5).a;
      c = mix(c, a * (E * sh + amb * ao), ia);
    }
    vec4 f = frS(i, u);
    if (f.a > 0.002) {
      vec3 fc = lin(f.rgb / f.a);
      float hi = smoothstep(0.3, 0.85, luma(fc));
      c = mix(c, fc * 0.78 * (E * (1.0 + 0.35 * hi) + amb), f.a);          // 금박은 사진에서 밝은 곳(빛을 받는 면)이 조금 더 번쩍인다
    }
    return c;
  }
  return c;
}

vec3 floorC(vec3 P, float far, vec3 L, vec3 D) {      // 바닥. far: 문 너머의 방 (그 방의 빛을 받는다). L·D: 이 자리에 오는 빛
  vec2 tu = vec2(P.x / uTile + 0.5, P.z / uTile);
  vec3 alb = lin(texture(uFloor, tu).rgb) * uFloorTint;
  float rough = texture(uFloorR, tu).r;
  vec2 id = floor(tu * uCells);                                  // 판마다 살짝 다른 색·기울기. 곧은 판이 없는 바닥(uCells 0)은 고르게
  float on = step(0.5, uCells), h1 = mix(0.5, hash(id + 3.1), on), h2 = mix(0.5, hash(id + 17.3), on), h3 = mix(0.5, hash(id + 41.7), on);
  float z = far > 0.5 ? max(P.z + uRoom.z + uRoom.w, 0.3) : max(P.z, 0.0);   // 비치는 벽까지
  vec3 E; float edge = 1.0;
  vec3 Er = D * max(L.y, 0.0) + uAmb * 0.7 * (0.45 + 0.55 * exp(-max(P.z, 0.0) / 2.0)) + bounce(P) + portal(P, vec3(0.0, 1.0, 0.0));
  if (far > 0.5) {                               // 문턱과 그 너머: 벽 안쪽 면에서 멀어질수록 이 방의 빛에서 저쪽 빛으로 넘어간다
    vec3 Ef = far > 1.5 ? uSkyE * 0.3 + (uKind == 2 ? uLight * max(uLamp.y, 0.0) * 0.9 : vec3(0.0)) : uFarLight * (0.22 + 0.5 * exp(-z / 3.0));
    float dd = uRoom.x > 0.0 && abs(P.x) > uRoom.x ? abs(P.x) - uRoom.x : -P.z;    // 벽 안쪽 면에서 들어간 깊이
    E = mix(Er, Ef, smoothstep(-0.05, uRoom.z + 0.7, dd));
    if (dd > 0.0 && dd < uRoom.z) {               // 문지방: 결이 가로로 도는 판 한 장, 두 가장자리에 줄눈
      vec2 tw = vec2(dd / uTile * 3.0, (P.x + P.z) / uTile * 0.5 + 0.37);
      alb = mix(alb, lin(texture(uFloor, tw).rgb) * uFloorTint * 0.85, 0.85);
    }
    edge = 1.0 - 0.6 * exp(-abs(dd) / 0.004) - 0.6 * exp(-abs(dd - uRoom.z) / 0.004);
  } else {
    E = Er;
    edge = mix(0.5, 1.0, smoothstep(0.0, 0.15, P.z));
    if (uRoom.x > 0.0) edge *= mix(0.5, 1.0, smoothstep(0.0, 0.15, uRoom.x - abs(P.x)));
    if (uBench > 0.5) { vec2 bd = max(abs(P.xz - vec2(0.0, 2.9)) - vec2(0.86, 0.2), 0.0); edge *= 1.0 - 0.7 * exp(-length(bd) / 0.07); }   // 벤치 밑의 그늘
  }
  vec3 diff = alb * (1.0 + 0.12 * (h1 - 0.5)) * E * edge;
  // 거울상: 비친 것은 바닥 밑에 뒤집어 둔 카메라로 미리 그려 두었다 (uPass 0). 타일마다 아주 조금 기울어 비친 상이 어긋난다
  float t = uDist - P.z, cv = uEye / length(vec3(P.x, uEye, t));
  float Fr = uF0 + (1.0 - uF0) * pow(1.0 - cv, 5.0);
  float gl = uGloss * (1.0 - smoothstep(0.6, 0.75, rough)) * (0.8 + 0.4 * h3);
  float yw = uEye * z / t, path = length(vec2(z, yw));
  float bl = uBlurK * path * (0.8 + 0.8 * h1) * uS;             // 퍼짐 (px, 최종 해상도)
  vec2 m = vec2(gFr.x + (h2 - 0.5) * 0.003 * path * uS, 2.0 * uYf - gFr.y + (h3 - 0.5) * 0.004 * path * uS);
  float lod = log2(max(bl * 0.5 * 0.7, 1.0));
  vec3 r = vec3(0.0); float ws = 0.0;
  for (int i = -3; i <= 3; i++) {                                // 세로로 길게 번진다 (스치는 각도의 광택 반사)
    float k = float(i) / 3.0, w = 1.0 - 0.6 * abs(k);
    vec2 uv = vec2(m.x, m.y + k * bl * 2.2) / uFull;
    r += w * textureLod(uRefl, vec2(uv.x, 1.0 - uv.y), lod).rgb; ws += w;
  }
  r /= ws;
  return mix(diff, r, Fr * gl);
}

// 옆방의 벽: 이 방과 같은 미장·몰딩에 위에서 씻어 내리는 빛. pic: 그림 한 점의 자리 (벽 좌표), 없으면 x 가 -99.
// 그림은 이 방에 걸린 그림과 액자 사진을 그대로 쓴다 (멀어서 흐린 단계로 읽는다)
vec3 artB(int i, vec2 u, float l) { return (uLayA[i].x < 0.0 ? textureLod(uArt0, u, l) : textureLod(uArtX, vec3(u, uLayA[i].x), l)).rgb; }
vec3 farWall(vec2 q, vec2 pic) {
  vec2 tu = q / uWallTile.x + 0.31;
  float det = texture(uWall, tu).r;
  vec3 nn = texture(uWallN, tu).xyz * 2.0 - 1.0;
  float dk = mix(0.78, 1.0, step(0.13, q.y)), dn = nn.y * uBump + 0.8 * ridge(q.y - 0.13, 0.02);      // 걸레받이
  if (uRoom.y > 0.0) dn += 0.9 * ridge(q.y - (uRoom.y - 0.05), 0.05) + 0.7 * ridge(q.y - (uRoom.y - 0.17), 0.035);   // 돌림띠
  vec3 alb = uFarCol * dk * (1.0 + (det - 0.5) * 2.4 * uPlaster) * (0.88 + 0.14 * clamp(dn, -1.0, 1.0));   // 위에서 오는 빛에 몰딩·결이 반응
  vec2 dq = q - pic;
  vec3 e = uFarLight * (0.2 + 0.55 * exp(-pow((q.y - 2.4) / 1.7, 2.0)) + 1.5 * exp(-dot(dq, dq) / 1.1));
  if (uRoom.y > 0.0) e *= 1.0 - 0.3 * exp(-(uRoom.y - q.y) / 0.3);
  vec3 c = alb * e;
  int i = int(pic.x < 0.0 ? uFarArt.x : uFarArt.y);
  if (pic.x < -98.0 || i < 0) return c;
  vec4 o = uObjA[i];
  vec2 hf = 0.5 * vec2(o.z - o.x, o.w - o.y);
  hf *= min(1.0, 0.62 / hf.y);                                     // 옆방의 그림은 높이 1.24m 까지
  vec2 u = vec2((dq.x + hf.x) / (2.0 * hf.x), (hf.y - dq.y) / (2.0 * hf.y));
  vec2 d = abs(dq) - hf;
  float sd = max(d.x, d.y);
  if (sd > 0.0) return c * (1.0 - 0.45 * exp(-sd / 0.05) * step(dq.y, hf.y));   // 그림 아래·옆의 그림자
  vec4 ar = uArtRA[i];
  float ia = box(u, ar, 0.002);
  if (ia > 0.0) { vec2 au = (u - ar.xy) / (ar.zw - ar.xy); c = mix(c, lin(artB(i, vec2(au.x, 1.0 - au.y), 2.0)) * e, ia); }
  vec4 f = frB(i, u, 2.0);
  if (f.a > 0.002) c = mix(c, lin(f.rgb / f.a) * 0.78 * e * 1.15, f.a);
  return c;
}
vec3 revealC(vec3 P, vec3 n, float k, float kind, vec3 L, vec3 D) {      // 벽 두께의 옆면 (문설주·창턱): 방의 빛 + 바깥에서 드는 빛, 미장 결, 두 모서리의 그늘
  vec3 beyond = kind > 1.5 ? uSkyE * 0.55 : uFarLight * uFarCol * 1.3;   // 창 둘레의 벽 두께: 하늘빛을 받되 창보다 눈에 띄지 않게
  vec2 tu = (abs(n.y) > 0.5 ? P.xz : vec2(P.x + P.z, P.y)) / uWallTile.x + 0.17;
  float det = texture(uWall, tu).r;
  vec3 alb = kind < 1.5 ? trimCol() * (1.0 + (det - 0.5) * 0.3) : uWallCol * (1.0 + (det - 0.5) * 2.4 * uPlaster);   // 문은 칠한 문설주, 창은 미장
  float th = uRoom.z, ao = (1.0 - 0.35 * exp(-k * th / 0.03)) * (1.0 - 0.35 * exp(-(1.0 - k) * th / 0.03));
  if (P.y < 0.13 && kind < 1.5) ao *= 0.85;                                  // 문설주 밑동 (걸레받이 높이)
  ao *= mix(0.6, 1.0, smoothstep(0.0, 0.06, P.y));                            // 바닥과 만나는 곳
  float x = k * th;                                                            // 안쪽 면에서 (m)
  if (kind < 1.5) ao *= (1.0 - 0.3 * exp(-abs(x - 0.025) / 0.003)) * (1.0 - 0.3 * exp(-abs(th - x - 0.025) / 0.003));   // 양쪽 구슬 몰딩의 홈
  vec3 room = D * max(dot(n, L), 0.0) + uAmb * 1.5 + 1.4 * bounce(P) + portal(P, n);   // 이 방 쪽: 벽과 같은 빛에 바닥에서 튄 빛
  vec3 c = alb * mix(room, beyond * 0.9 + uAmb * 0.4, smoothstep(0.0, 1.0, k)) * ao;
  return c * (1.0 + 0.5 * exp(-x / 0.006) + 0.35 * exp(-(th - x) / 0.006));     // 둥글린 모서리가 빛을 받는다
}
vec3 ceilC(vec3 P) {            // 천장: 벽보다 무채색에 가깝게 칠했다. 천창은 젖빛 유리 칸
  if (uSkyL.w > 0.0 && abs(P.x) < uSkyL.x && P.z > uSkyL.y && P.z < uSkyL.z) {
    vec2 g = vec2(P.x + uSkyL.x, P.z - uSkyL.y) / 1.06, f = abs(fract(g) - 0.5);
    float pane = smoothstep(0.475, 0.455, max(f.x, f.y)) * step(0.06, min(uSkyL.x - abs(P.x), min(P.z - uSkyL.y, uSkyL.z - P.z)));
    return mix(uWallCol * uAmb * 0.4, uSkyE * uSkyL.w * (1.5 + 0.25 * paneNoise(P.xz * 0.7)), pane);
  }
  vec3 alb = mix(uWallCol, vec3(luma(uWallCol)), 0.55) * 1.2;
  float ao = (1.0 - 0.35 * exp(-P.z / 0.3)) * (uRoom.x > 0.0 ? 1.0 - 0.35 * exp(-(uRoom.x - abs(P.x)) / 0.3) : 1.0);
  return alb * (uAmb * 0.75 + 0.5 * bounce(P) + portal(P, vec3(0.0, -1.0, 0.0))) * ao;
}
// 상자와 만나는 자리 (없으면 -1). tmin 보다 앞이거나 상자 안에서 떠나면 치지 않는다
float boxHit(vec3 ro, vec3 rd, vec3 lo, vec3 hi, float tmin, out vec3 n) {
  vec3 inv = 1.0 / (rd + vec3(1e-6)), a = (lo - ro) * inv, b = (hi - ro) * inv, mn = min(a, b), mx = max(a, b);
  float tn = max(max(mn.x, mn.y), mn.z), tf = min(min(mx.x, mx.y), mx.z);
  n = tn == mn.x ? vec3(-sign(rd.x), 0.0, 0.0) : tn == mn.y ? vec3(0.0, -sign(rd.y), 0.0) : vec3(0.0, 0.0, -sign(rd.z));
  return (tn > tf || tn < tmin) ? -1.0 : tn;
}
// 그림 앞의 벤치: 단추로 누빈 가죽 방석(가운데가 조금 부푼다)을 호두나무 틀에 얹었다. 다리 넷, H 자 가로대. 거리 함수로 그린다
float sdRB(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
vec2 benchSd(vec3 P) {                          // x: 거리 (m), y: 0 가죽 · 1 나무
  vec3 p = P - vec3(0.0, 0.0, 2.9);
  float bul = 0.016 * max(1.0 - p.x * p.x / 0.81, 0.0) * max(1.0 - p.z * p.z / 0.053, 0.0);
  float cu = sdRB(p - vec3(0.0, 0.3975 + 0.5 * bul, 0.0), vec3(0.9, 0.0525 + 0.5 * bul, 0.23), 0.035);
  float w = sdRB(p - vec3(0.0, 0.318, 0.0), vec3(0.86, 0.027, 0.2), 0.006);                       // 방석을 받는 틀
  float tw = 0.021 + 0.013 * clamp(p.y / 0.29, 0.0, 1.0);                                          // 아래로 가늘어지는 다리
  w = min(w, sdRB(vec3(abs(p.x) - 0.79, p.y - 0.146, abs(p.z) - 0.165), vec3(tw, 0.146, tw), 0.004));
  w = min(w, sdRB(p - vec3(0.0, 0.085, 0.0), vec3(0.79, 0.013, 0.013), 0.004));                   // 가운데 가로대
  w = min(w, sdRB(vec3(abs(p.x) - 0.79, p.y - 0.085, p.z), vec3(0.015, 0.013, 0.165), 0.004));      // 양 끝 가로대
  return cu < w ? vec2(cu, 0.0) : vec2(w, 1.0);
}
// 선이 벤치에 닿는 곳 (rd 의 매개변수. 없으면 -1). 상자에 먼저 닿는 곳에서 시작해 거리 함수를 따라간다
float benchHit(vec3 ro, vec3 rd, float tmin, out vec3 n, out float mat) {
  vec3 nb; n = vec3(0.0, 1.0, 0.0); mat = 0.0;
  float t0 = boxHit(ro, rd, vec3(-0.95, 0.0, 2.64), vec3(0.95, 0.48, 3.16), tmin, nb);
  if (t0 < 0.0) {                                // 상자 안에서 출발 (바닥에 비친 상을 찍는 선)
    vec3 a = ro + rd * max(tmin, 0.0);
    if (any(lessThan(a, vec3(-0.95, 0.0, 2.64))) || any(greaterThan(a, vec3(0.95, 0.48, 3.16)))) return -1.0;
    t0 = max(tmin, 0.0);
  }
  float L = length(rd); vec3 d = rd / L; float t = t0 * L, hit = -1.0;
  for (int i = 0; i < 80; i++) {
    vec3 x = ro + d * t; vec2 h = benchSd(x);
    if (h.x < 0.0004 + 0.0004 * t) { hit = t; mat = h.y; break; }
    t += h.x;
    if (any(lessThan(x, vec3(-0.97, -0.02, 2.62))) || any(greaterThan(x, vec3(0.97, 0.5, 3.18)))) break;
  }
  if (hit < 0.0) return -1.0;
  vec3 x = ro + d * hit; n = vec3(0.0);
  for (int i = 0; i < 4; i++) {                  // 기울기 (네 점)
    vec3 e = 0.5773 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
    n += e * benchSd(x + e * 0.0006).x;
  }
  n = normalize(n);
  return hit / L;
}
vec3 benchC(vec3 P, vec3 n, vec3 L, vec3 D, vec3 rd, float mat) {
  vec3 p = P - vec3(0.0, 0.0, 2.9), V = -normalize(rd);
  float ao = 1.0;
  for (int i = 1; i <= 4; i++) { float h = 0.012 * float(i * i); ao -= (h - benchSd(P + n * h).x) * (0.9 / float(i * i)) / 0.012 * 0.12; }
  ao = clamp(ao, 0.0, 1.0) * (0.35 + 0.65 * smoothstep(0.0, 0.12, P.y));      // 바닥 가까이는 어둡다
  vec3 alb, Fs; float rough;
  if (mat < 0.5) {                                // 가죽: 짙은 코냑색. 위는 마름모로 누비고 단추를 박았다
    vec2 gu = abs(n.y) > 0.5 ? p.xz : abs(n.z) > 0.5 ? p.xy : p.zy;               // 면마다 그 면의 좌표로 (줄무늬가 안 생기게)
    float g = paneNoise(gu * 70.0) * 0.55 + paneNoise(gu * 210.0 + 5.0) * 0.45;
    alb = vec3(0.1, 0.046, 0.022) * (0.8 + 0.32 * g);
    rough = 0.36; Fs = vec3(0.045);
    if (n.y > 0.55 && abs(p.x) < 0.84 && abs(p.z) < 0.185) {
      float a = p.x / 0.15 + p.z / 0.16 + 0.5, b = p.x / 0.15 - p.z / 0.16 + 0.5;
      float la = abs(fract(0.5 * (a - 1.0) + 0.5) - 0.5) * 2.0, lb = abs(fract(0.5 * b + 0.5) - 0.5) * 2.0;   // 마름모 주름까지 (칸 단위)
      float cr = min(la, lb), fade = smoothstep(0.84, 0.74, abs(p.x)) * smoothstep(0.185, 0.15, abs(p.z));
      vec2 bA = vec2(floor((p.x + 0.75) / 0.3 + 0.5) * 0.3 - 0.75, -0.08), bB = vec2(floor((p.x + 0.6) / 0.3 + 0.5) * 0.3 - 0.6, 0.08);
      vec2 dA = p.xz - bA, dB = p.xz - bB, db = dot(dA, dA) < dot(dB, dB) ? dA : dB;
      float r = length(db);
      n = normalize(n + fade * vec3(-db.x, 0.0, -db.y) / max(r, 1e-3) * 0.55 * exp(-r / 0.045));     // 단추 쪽으로 꺼진다
      ao *= 1.0 - fade * (0.45 * exp(-cr / 0.05) + 0.5 * exp(-r / 0.014));
      if (r < 0.009 && fade > 0.5) { alb = vec3(0.05, 0.026, 0.015); rough = 0.25; }                   // 가죽 싼 단추
      ao *= 1.0 - fade * 0.15 * (1.0 - smoothstep(0.02, 0.07, r));
    }
    float pip = smoothstep(0.006, 0.0, abs(length(max(abs(p.xz) - vec2(0.9, 0.23) + 0.035, 0.0)) - 0.035) * step(0.405, P.y));
    ao *= 1.0 - 0.2 * pip;                         // 위 가장자리의 테두리 솔기
  } else {                                        // 호두나무: 길이 방향 결, 니스
    vec3 gp = abs(n.x) > 0.6 ? vec3(p.z, p.y, p.x) : p;
    float gr = paneNoise(vec2(gp.x * 6.0, (gp.y + gp.z) * 140.0 + paneNoise(gp.xz * 4.0) * 6.0));
    alb = mix(vec3(0.075, 0.042, 0.022), vec3(0.04, 0.022, 0.012), smoothstep(0.35, 0.8, gr));
    rough = 0.22; Fs = vec3(0.04);
  }
  vec3 H = normalize(L + V);
  float nl = max(dot(n, L), 0.0), nh = max(dot(n, H), 0.0), nv = max(dot(n, V), 1e-3);
  float a2 = rough * rough * rough * rough, dd = nh * nh * (a2 - 1.0) + 1.0;
  vec3 F = Fs + (1.0 - Fs) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  vec3 spec = F * a2 / (3.14159 * dd * dd) * 0.25 / max(nl * nv, 0.05) * nl;                       // GGX (가림은 대충)
  vec3 amb = uAmb * 0.8 + bounce(P) + portal(P, n);
  vec3 Fv = Fs + (1.0 - Fs) * pow(1.0 - nv, 5.0);
  return (alb * (D * nl + amb * ao) + D * spec * ao + amb * Fv * ao * 0.6 * (1.0 - rough)) * (n.y < -0.5 ? 0.25 : 1.0);
}

// 선 하나가 방에서 만나는 것의 색. refl: 바닥에 비칠 상 (바닥 밑에 뒤집어 둔 카메라에서 위로 가는 선. 바닥은 없는 것으로 친다)
// 먼저 무엇에 닿는지만 정하고(문·창을 지나면 그 너머의 것), 칠하는 함수는 한 번씩만 부른다 (여러 곳에서 부르면 셰이더 컴파일이 몇십 초로 불어난다)
vec3 scene(vec3 ro, vec3 rd, bool refl) {
  float tmin = refl ? (rd.y > 0.0 ? -ro.y / rd.y : 1e9) : 0.0;
  float t = -ro.z / rd.z; int s = 0;                       // 0 뒤 벽, 1 바닥, 2 천장, 3 왼쪽 벽, 4 오른쪽 벽, 5 문설주·턱, 6 창밖, 7 옆방의 벽, 8 옆방의 천장, 9 벤치
  if (!refl && rd.y < 0.0) { float u = -ro.y / rd.y; if (u < t) { t = u; s = 1; } }
  if (uRoom.y > 0.0 && rd.y > 0.0) { float u = (uRoom.y - ro.y) / rd.y; if (u < t) { t = u; s = 2; } }
  if (uRoom.x > 0.0 && abs(rd.x) > 1e-6) { float u = (sign(rd.x) * uRoom.x - ro.x) / rd.x; if (u < t) { t = u; s = rd.x < 0.0 ? 3 : 4; } }
  vec3 P = ro + rd * t, N = vec3(0.0, 0.0, 1.0);
  int s0; float bmat = 0.0;
  if (uBench > 0.5) {
    vec3 n1; float t1 = benchHit(ro, rd, tmin, n1, bmat);
    if (t1 > 0.0 && t1 < t) { t = t1; s = 9; P = ro + rd * t; N = n1; }
  }
  s0 = s; gOpKind = 0.0;
  float sg = s == 3 ? -1.0 : 1.0, k = 0.0, kind = 0.0, far = 0.0;
  vec2 q = P.xy, qi = P.xy, pic = vec2(-99.0); vec4 r = vec4(0.0); float arch = 0.0, pw = 0.0, seg = 1.0;
  gWp = vec2(0.0);
  if (s == 0 || s == 3 || s == 4) {                         // 벽의 문과 창: 지나가면 그 너머의 것으로 바꾼다
    bool side = s != 0; vec2 g, a2 = side ? vec2(P.z, P.y) : P.xy;
    if (side) {
      vec4 a = s == 3 ? uSdA[0] : uSdA[1], b = s == 3 ? uSdB[0] : uSdB[1];
      float zc = a.x + max(0.0, floor((P.z - a.x) / max(b.z, 0.1) + 0.5)) * b.z;
      r = vec4(zc - 0.5 * a.y, a.z, zc + 0.5 * a.y, a.w); arch = b.y; kind = b.x;
      gOpR = r; gOpArch = arch; gOpKind = kind;
    } else for (int i = 0; i < 2; i++) {
      if (uOpB[i].x > 0.5 && openSd(a2, uOpA[i], uOpB[i].y, g) < 0.0) { r = uOpA[i]; arch = uOpB[i].y; kind = uOpB[i].x; gWp = uOpB[i].zw; }
    }
    if (kind > 0.5 && openSd(a2, r, arch, g) < 0.0) {
      vec3 P2 = ro + rd * (side ? (sg * (uRoom.x + uRoom.z) - ro.x) / rd.x : (-uRoom.z - ro.z) / rd.z); vec2 n2;
      k = revealHit(a2, side ? vec2(P2.z, P2.y) : P2.xy, r, arch, n2);
      if (k < 1.0) {                                        // 벽 두께의 옆면. 문턱은 바닥이다
        P = mix(P, P2, k); N = side ? vec3(0.0, n2.y, n2.x) : vec3(n2, 0.0);
        if (n2.y > 0.5 && r.y < 0.01 && !refl) { s = 1; P.y = 0.0; far = kind > 2.5 ? 2.0 : 1.0; } else s = 5;   // 바깥으로 트인 곳의 문턱은 바깥 빛 (far 2)
      } else if (kind > 1.5) { s = 6; q = side ? vec2(P2.z, P2.y) : P2.xy; qi = a2; seg = length(P2 - P); pw = length(P2 - ro) / length(rd) / max(abs(dot(normalize(rd), side ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0))), 0.25); }   // 화면 1px = 선의 매개변수만큼 (m), 비스듬하면 늘어난다
      else {                                                // 문 너머의 방: 먼 벽·바닥·천장
        float zf = -(uRoom.z + uRoom.w), tw = side ? (sg * (uRoom.x + uRoom.z + 4.2) - ro.x) / rd.x : (zf - ro.z) / rd.z;
        s = 7;
        if (!refl && rd.y < 0.0) { float u = -ro.y / rd.y; if (u < tw) { tw = u; s = 1; far = 1.0; } }
        if (uRoom.y > 0.0 && rd.y > 0.0) { float u = (uRoom.y - ro.y) / rd.y; if (u < tw) { tw = u; s = 8; } }
        P = ro + rd * tw;
        q = side ? vec2(P.z, P.y) : P.xy;
        if (!side) pic = vec2(sign(P.x) * 0.5 * (uOpA[1].x + uOpA[1].z) * (uDist - zf) / uDist, 1.55);   // 문 가운데로 보이는 자리에 그림 한 점
      }
    }
  }
  vec3 c, L = vec3(0.0, 0.0, 1.0), D = vec3(0.0);
  bool back = s == 0;
  if (s <= 1 || s == 3 || s == 4 || s == 5 || s == 9) D = lightAt(P, L);       // 이 방의 빛을 받는 것들
  if (s == 1) c = floorC(P, far, L, D);
  else if (s == 2) c = ceilC(P);
  else if (s == 0 || s == 3 || s == 4) {
    c = wallSurf(back ? P.xy : vec2(sg * (uRoom.x + P.z), P.y), P, back ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, sg), back ? vec3(0.0, 0.0, 1.0) : vec3(-sg, 0.0, 0.0), back, L, D);
    if (uN > 0) c = back ? framed(P.xy, c, 0, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0), 0.0, rd) : framed(vec2(sg * P.z, P.y), c, s == 3 ? 1 : 2, vec3(0.0, 0.0, sg), vec3(-sg, 0.0, 0.0), uRoom.x, rd);
  }
  else if (s == 5) c = revealC(P, N, k, kind, L, D);
  else if (s == 6) {                                        // 창·트인 곳 너머. 최종 그림에서는 뚫어 두고 (gHole), 바닥에 비칠 상에는 지금의 창밖을 그려 넣는다
    vec3 Nw = s0 == 0 ? vec3(0.0, 0.0, 1.0) : vec3(-sg, 0.0, 0.0), Tw = s0 == 0 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec4 w = kind < 2.5 ? window(qi, q, seg, r, arch, rd, Nw, Tw, pw, refl ? 1.0 : 0.55 / (1.0 + 2.5 * luma(uSkyE))) : vec4(0.0);
    c = w.rgb;
    if (refl) c += (1.0 - w.a) * outside(ro, normalize(rd)) * (kind < 2.5 ? GLASS_TINT : vec3(1.0));
    else gHole = 1.0 - w.a;
  }
  else if (s == 7) c = farWall(q, pic);
  else if (s == 8) c = uFarCol * uFarLight * 0.3;
  else c = benchC(P, N, L, D, rd, bmat);
  if (uHaze > 0.0 && uKind == 2 && !refl) {                 // 창빛이 공기 속 먼지에 걸려 보이는 빛줄기
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 8; i++) acc += pane(ro + rd * t * ((float(i) + hash(gFr + float(i) * 7.3)) / 8.0));
    c += uLight * uHaze * 0.006 * (acc / 8.0) * length(rd) * t;
  }
  return c;
}

vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main() {
  vec2 fr = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uFull / uRes);   // 최종 해상도 px, 위에서부터
  gFr = fr;
  // 카메라는 눈높이에서 벽을 똑바로 본다. 비칠 상(uPass 0)은 바닥 밑에 뒤집어 둔 카메라로 그려서, 바닥이 화면 줄 2·uYf − y 에서 읽는다
  // (벽 한 장일 때는 벽을 바닥선에서 접은 것과 같고, 옆벽·문 너머처럼 깊이가 다른 것도 제자리에 비친다)
  bool refl = uPass == 0;
  gHole = 0.0;
  vec3 ro = vec3(0.0, refl ? -uEye : uEye, uDist);
  vec3 rd = vec3(fr.x - 0.5 * uFull.x, refl ? 2.0 * uYf - fr.y - uYh : uYh - fr.y, -uF);
  vec3 c = scene(ro, rd, refl);
  if (refl) { o = vec4(c, 1.0); return; }
  vec2 e = (fr / uFull - vec2(0.5, 0.55)) * vec2(uFull.x / uFull.y, 1.0);
  c *= max(0.0, 1.0 - uVig * dot(e, e));
  c = pow(aces(c * uExpo), vec3(1.0 / 2.2));
  float n = mix(40.0, 215.0, hash(gl_FragCoord.xy + uSeed)) / 255.0;            // Court 와 같은 필름 결 (겹치기)
  c = mix(c, mix(2.0 * c * n, 1.0 - 2.0 * (1.0 - c) * (1.0 - n), step(0.5, c)), uGrain);
  o = vec4(c, max(1.0 - gHole, max(c.r, max(c.g, c.b))));   // 창밖이 비칠 곳은 그만큼 투명하게 (색은 이미 가린 만큼 곱한 것)
}`;

  // 창밖만 그린다: 최종 그림의 뚫린 곳 뒤에서 1초에 스무 번 남짓 다시 그린다 (구름이 흐르고 풀·나무가 흔들린다). 카메라·노출·필름 결은 방과 같게
  const FS_OUT = `uniform vec2 uFull;
uniform float uYh, uF, uEye, uDist, uTile, uExpo, uGrain, uVig, uSeed, uGlass;
uniform vec3 uFloorTint, uSkyE, uLight, uLamp;
uniform vec4 uRoom;
uniform int uKind, uPass;
uniform sampler2D uFloor;
${SKY_GLSL}
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 fr = vec2(gl_FragCoord.x, uFull.y - gl_FragCoord.y);
  vec3 c = outside(vec3(0.0, uEye, uDist), normalize(vec3(fr.x - 0.5 * uFull.x, uYh - fr.y, -uF))) * mix(vec3(1.0), GLASS_TINT, uGlass);
  vec2 e = (fr / uFull - vec2(0.5, 0.55)) * vec2(uFull.x / uFull.y, 1.0);
  c *= max(0.0, 1.0 - uVig * dot(e, e));
  c = pow(aces(c * uExpo), vec3(1.0 / 2.2));
  float n = mix(40.0, 215.0, hash(gl_FragCoord.xy + uSeed)) / 255.0;
  c = mix(c, mix(2.0 * c * n, 1.0 - 2.0 * (1.0 - c) * (1.0 - n), step(0.5, c)), uGrain);
  o = vec4(c, 1.0);
}`;

  let gl = null, cv = null, vao, P = {}, T = {}, ANISO = null;
  let framesP = null;                // textures/gallery/frames.json (처음 쓸 때 한 번 읽는다)
  const allFrames = () => (framesP ||= fetch('textures/gallery/frames.json').then((r) => r.json()));
  // 쓸 액자: 설정에서 고른 것만 (frames 에 사진 번호. 고른 것이 없거나 하나도 안 맞으면 모두)
  async function frameList() {
    const all = await allFrames();
    if (!sel.frames.length) return all;
    const out = all.filter((f) => sel.frames.includes(String(parseInt(f.file, 10))));
    return out.length ? out : all;
  }
  let art = null;                    // 다 그린 그림 { tex, key, w, h }
  let frameTex = null;

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, HEAD + fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); loc[u.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, u.name); }   // 배열은 첫 칸 자리로 통째로 올린다
    return { p, loc };
  }
  function imgTex(img, { premul = false, wrap = gl.REPEAT, aniso = 0 } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (aniso && ANISO) gl.texParameterf(gl.TEXTURE_2D, ANISO.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    return t;
  }
  function target(w, h, fmt, mips = false) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb, w, h };
  }
  const drop = (...ts) => ts.forEach((x) => { if (!x) return; gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); });
  // 둘레 액자 묶음: 층마다 액자 사진 하나·그림 하나를 같은 크기(LAYER²)로 늘려 담는다. 비율은 셰이더가 액자 자리로 되돌린다
  const LAYER = 512, LAYERS = 8;
  let frArr = null, artArr = null, layerFb = null;
  function arrayTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(LAYER) + 1, gl.RGBA8, LAYER, LAYER, LAYERS);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (ANISO) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ANISO.TEXTURE_MAX_ANISOTROPY_EXT, 4);   // 늘려 담은 쪽이 흐려지지 않게
    return t;
  }
  function toLayer(arr, k, src) {
    layerFb ||= gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, layerFb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr, 0, k);
    run(P.copy, { fb: layerFb, w: LAYER, h: LAYER }, { uSrc: src });
  }
  function run(pr, to, u) {
    gl.useProgram(pr.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : cv.width, to ? to.h : cv.height);
    let unit = 0;
    for (const [k, val] of Object.entries(u)) {
      const l = pr.loc[k]; if (l == null) continue;
      if (val instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, val); gl.uniform1i(l, unit++); }
      else if (typeof val === 'number') gl.uniform1f(l, val);
      else if (typeof val === 'object' && 'int' in val) gl.uniform1i(l, val.int);
      else if (typeof val === 'object' && 'arr' in val) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, val.arr); gl.uniform1i(l, unit++); }   // 묶음: { arr }
      else if (typeof val === 'object' && 'v' in val) gl[`uniform${val.n}fv`](l, val.v);   // 배열: { v: 펼친 값, n: 칸마다 개수 }
      else gl[`uniform${val.length}fv`](l, val);
    }
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  async function ensureGL() {
    if (gl) return;
    cv = document.createElement('canvas');
    cv.className = 'on live';                           // 창밖을 움직여 그리는 판으로도 쓴다: 맨 아래에 깔고, 최종 그림(뚫린 곳이 투명한 2D 캔버스)을 그 위에 얹는다
    scene.prepend(cv);
    gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 + float targets needed');
    ANISO = gl.getExtension('EXT_texture_filter_anisotropic');
    vao = gl.createVertexArray();
    P = { prep: compile(FS_PREP), tensor: compile(FS_TENSOR), tblur: compile(FS_TBLUR), kuwa: compile(FS_KUWA), stroke: compile(FS_STROKE), dabs: compile(FS_DABS), finish: compile(FS_FINISH), copy: compile(FS_COPY), room: compile(FS_ROOM), out: compile(FS_OUT) };
    const one = document.createElement('canvas'); one.width = one.height = 1;
    T = { none: imgTex(one, { wrap: gl.CLAMP_TO_EDGE }) };
    frArr = arrayTex(); artArr = arrayTex();
  }
  // 고른 벽·바닥의 그림을 읽어 온다. 지금 것과 같으면 그대로 둔다
  async function ensureMaterials() {
    const dir = 'textures/gallery/', w = ROOM.find('wall', sel.wall), f = ROOM.find('floor', sel.floor);
    if (T.wallName !== w.tex) {
      const [a, b] = await Promise.all([load(`${dir}${w.tex}.jpg`), load(`${dir}${w.tex}_n.jpg`)]);
      if (T.wall) { gl.deleteTexture(T.wall); gl.deleteTexture(T.wallN); }
      Object.assign(T, { wall: imgTex(a), wallN: imgTex(b), wallName: w.tex });
    }
    const pn = ROOM.panoOf(sel);                       // 창밖 사진: 지금 하늘의 것 하나만 올려 둔다
    if (T.panoName !== pn) {
      const [a, b, c] = await Promise.all([load(`${dir}${pn}.jpg`), load(`${dir}${pn}-fill.jpg`), load(`${dir}${pn}-mask.jpg`)]);
      for (const k of ['pano', 'fill', 'mask']) if (T[k]) gl.deleteTexture(T[k]);
      Object.assign(T, { pano: imgTex(a, { aniso: 8 }), fill: imgTex(b), mask: imgTex(c), panoName: pn });
    }
    if (T.floorName !== f.tex) {
      const [a, b] = await Promise.all([load(`${dir}${f.tex}.jpg`), load(`${dir}${f.tex}_rough.jpg`)]);
      if (T.floor) { gl.deleteTexture(T.floor); gl.deleteTexture(T.floorR); }
      Object.assign(T, { floor: imgTex(a, { aniso: 12 }), floorR: imgTex(b, { aniso: 12 }), floorName: f.tex });
    }
  }

  // --- 커버 → 액자 고르기 → 유화 -----------------------------------------------------------------------

  // 유튜브 썸네일처럼 위아래(또는 좌우)에 띠가 붙은 커버는 띠를 뺀 부분을 쓴다 (원본 좌표 0~1).
  // 검은 띠는 어디 붙어 있든 뺀다. 음반 커버 영상은 회색(#404040) 띠를 붙이기도 해서, 가로로 긴 그림의 양옆에
  // 같은 색·같은 폭으로 붙은 고른 띠도 뺀다 (흰 여백이 디자인인 정사각 커버는 건드리지 않게 이 경우로만)
  function trim(img) {
    const s = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const line = (n, at) => {          // 한 줄의 평균 밝기, 고른가
      let sum = 0, sq = 0;
      for (let i = 0; i < n; i++) { const p = at(i) * 4, l = (d[p] + d[p + 1] + d[p + 2]) / 3; sum += l; sq += l * l; }
      const m = sum / n;
      return { m, flat: sq / n - m * m < 40 };
    };
    const dark = (x) => x.flat && x.m < 28;
    const row = (y) => line(w, (i) => y * w + i), col = (x) => line(h, (i) => i * w + x);
    let t = 0, b = h - 1, l = 0, r = w - 1;
    while (t < h / 3 && dark(row(t))) t++;
    while (b > h * 2 / 3 && dark(row(b))) b--;
    while (l < w / 3 && dark(col(l))) l++;
    while (r > w * 2 / 3 && dark(col(r))) r--;
    if (l === 0 && r === w - 1 && w > h * 1.15) {
      const c0 = col(0), c1 = col(w - 1), same = (x) => x.flat && Math.abs(x.m - c0.m) < 6;
      if (c0.flat && same(c1)) {
        let a = 0, z = w - 1;
        while (a < w / 3 && same(col(a))) a++;
        while (z > w * 2 / 3 && same(col(z))) z--;
        if (a > w * .03 && Math.abs(a - (w - 1 - z)) <= Math.max(2, w * .02)) { l = a; r = z; }
      }
    }
    c.width = c.height = 0;
    return [l / w, t / h, (r + 1) / w, (b + 1) / h];
  }

  // 커버 비율과 가장 가까운 액자 (로그 비율 차가 0.06 안이면 같은 후보로 보고 곡마다 다르게)
  function pickFrame(frames, ratio, h) {
    const d = (f) => Math.abs(Math.log(f.ratio / ratio));
    const best = Math.min(...frames.map(d));
    const near = frames.filter((f) => d(f) <= best + .06);
    return near[(h >>> 8) % near.length];
  }

  // 액자 안쪽 비율로 커버 가운데를 자른다
  function fit(box, r, fr) {
    const [ox0, oy0, ox1, oy1] = fr.open, ro = (ox1 - ox0) / (oy1 - oy0);
    let [x0, y0, x1, y1] = box;
    if (r > ro) { const k = (x1 - x0) * (1 - ro / r) / 2; x0 += k; x1 -= k; } else { const k = (y1 - y0) * (1 - r / ro) / 2; y0 += k; y1 -= k; }
    return [x0, y0, x1, y1];
  }

  // 이 곡의 붓질: 위젯에서 이 곡만 바꿔 건 것 > 설정에서 고른 것 > 곡 이름으로 고른 것. 곡만 바꾼 기록은 그때의 설정(g)일 때만 살린다
  // (설정에서 붓질을 새로 고르면 전부 그 붓질로 보여야 한다. 지우지는 않아서 설정을 되돌리면 곡마다 바꾼 것도 돌아온다)
  function styleOf(key) {
    const pick = store('gallery-pick')[key] || {}, b = sel.brush;
    if (pick.s != null && (pick.g ?? 'auto') === b) return STYLES[pick.s] || STYLES[0];
    return b === 'auto' ? STYLES[hash(key) % STYLES.length] : ROOM.find('brush', b);
  }

  // 커버 한 장: 띠를 빼고, 액자를 고르고(위젯에서 바꿔 건 적이 있으면 그것), 액자 안쪽 비율로 가운데를 자른다
  async function prepare(src, key) {
    const [img, frames] = await Promise.all([load(src), frameList()]);
    const box = trim(img);
    const r = ((box[2] - box[0]) * img.naturalWidth) / ((box[3] - box[1]) * img.naturalHeight);
    const h = hash(key), pick = store('gallery-pick')[key] || {};
    const fr = frames.find((f) => f.file === pick.f) || pickFrame(frames, r, h);
    return { img, box, r, crop: fit(box, r, fr), frame: fr, style: styleOf(key), key, seed: (h % 997) / 7.3 };
  }

  // 유화: 작업 해상도 = 화면에 보일 크기의 두 배 (붓 자국이 화면에서 2~4px 로 보이게)
  function paint(cover, px) {
    const fr = cover.frame, ro = (fr.open[2] - fr.open[0]) / (fr.open[3] - fr.open[1]);
    const long = Math.max(256, Math.min(1024, Math.round(px * 2)));
    const w = ro >= 1 ? long : Math.round(long * ro), h = ro >= 1 ? Math.round(long / ro) : long;
    const src = imgTex(cover.img, { wrap: gl.CLAMP_TO_EDGE });
    const out = target(w, h, gl.RGBA8, true);
    const st = cover.style;
    if (st.plain) {                 // 사진 그대로 (늘 걸어 둘 그림): 액자 안쪽 비율로 자르기만 한다
      run(P.prep, out, { uSrc: src, uCrop: cover.crop, uSize: [w, h], uWobble: 0, uSeed: 0 });
      gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
      gl.deleteTexture(src); gl.deleteFramebuffer(out.fb);
      return { tex: out.t, key: cover.key, px: long, style: st.id };
    }
    const a = target(w, h, gl.RGBA8), t1 = target(w, h, gl.RGBA16F), t2 = target(w, h, gl.RGBA16F), k = target(w, h, gl.RGBA8), s = target(w, h, gl.RGBA16F);
    const k0 = long / 600;          // 붓 크기는 작업 해상도에 비례 (화면에서 늘 비슷한 크기)
    run(P.prep, a, { uSrc: src, uCrop: cover.crop, uSize: [w, h], uWobble: st.wobble * k0, uSeed: cover.seed });
    run(P.tensor, t1, { uImg: a.t });
    run(P.tblur, t2, { uT: t1.t });
    run(P.kuwa, k, { uImg: a.t, uT: t2.t, uRadius: st.radius * k0, uHard: st.hard, uSharp: st.sharp });
    run(P.stroke, s, { uT: t2.t, uLen: Math.min(14, st.len * k0), uCell: st.cell * k0, uSeed: cover.seed });
    let img = k, height = s, spare = null;
    if (st.dabs) {                  // 나이프·점묘: 층마다 앞 층을 읽어 새 판에 그린다
      img = target(w, h, gl.RGBA16F); spare = target(w, h, gl.RGBA16F);
      let prev = k;
      st.dabs.layers.forEach(([cell, long2, wide, tol], i) => {
        run(P.dabs, img, { uImg: k.t, uPrev: prev.t, uT: t2.t, uCell: Math.max(2.5, cell * k0), uLong: long2, uWide: wide, uTol: tol, uSeed: cover.seed + i * 17, uLayer: i, uDots: st.dabs.dots, uGround: st.dabs.ground });
        prev = img; [img, spare] = [spare, img];
      });
      [img, spare] = [spare, img];  // 마지막에 그린 판
      height = img;
    }
    run(P.finish, out, { uImg: img.t, uSrc: a.t, uLine: st.line, uStroke: height.t, uHeightA: st.dabs ? 1 : 0, uStrokeAmt: st.stroke, uImpasto: st.impasto, uVarnish: st.varnish, uSat: st.sat, uContrast: st.contrast, uLift: st.lift });
    gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteTexture(src); drop(a, t1, t2, k, s, spare, st.dabs ? img : null);
    gl.deleteFramebuffer(out.fb);
    return { tex: out.t, key: cover.key, px: long, style: st.id };
  }

  // --- 장면 배치 --------------------------------------------------------------------------------------

  // 카메라와 벽: 화면 1px 과 벽의 m, 바닥선. 둘레 액자 무리가 들 수 있는 높이 band (m: 바닥 틈 ~ 붓글씨 5cm 아래)와 가운데에서 좌우로 쓸 수 있는 폭 half (m: 아이콘 자리까지)
  function view(W, H) {
    const S = GT.scale * H, p = GT.centre * H;
    const Yh = p - (GT.eye - GT.hang) * S, Yf = Yh + GT.eye * S;
    return { uS: S, uYh: Yh, uYf: Yf, uF: S * GT.dist, uEye: GT.eye, uDist: GT.dist,
      band: [GT.floorGap, EX.textBase - .1],
      half: Math.min((W / 2 - EX.icons * (W / innerWidth)) / S, ROOM.find('space', sel.space).half || 1e9),
      ...(ROOM.find('space', sel.space).hang === 'sides' ? { half: 4, style: 'cols' } : {}) };   // 옆벽에 걸 때: 양옆 기둥으로 짜서 둘로 가른다 (toSides)   // 문·창·옆벽이 있는 공간은 그 안쪽까지만
  }
  // 가운데 액자 크기: 안쪽 넓이를 GT.area × 설정의 크기로 (액자 사진 1px 이 몇 m 인가). 테두리가 넓어 무리가 들 높이를 넘으면 줄인다
  function mainMpp(fr, band) {
    const [ox0, oy0, ox1, oy1] = fr.open;
    return Math.min(Math.sqrt((GT.area * ROOM.pct2(sel.size)) / ((ox1 - ox0) * (oy1 - oy0))), (band[1] - band[0]) / fr.h);
  }
  // 가운데 그림의 크기 (자리는 geometry 가 살롱 배치로 정한다)
  function layout(W, H, fr) {
    const L = view(W, H), mpp = mainMpp(fr, L.band), [ox0, oy0, ox1, oy1] = fr.open, ow = ox1 - ox0, oh = oy1 - oy0;
    return Object.assign(L, { mpp, sizeM: [ow * mpp, oh * mpp], artPx: oh * mpp * L.uS * Math.max(1, ow / oh) });
  }
  // 액자 하나를 벽에 놓는다: 안쪽 가운데가 (ox, oy) (m), 액자 사진 1px 이 mpp (m)
  function placeFr(fr, mpp, ox, oy, S) {
    const [ox0, oy0, ox1, oy1] = fr.open, ow = ox1 - ox0, oh = oy1 - oy0, cx = (ox0 + ox1) / 2, cy = (oy0 + oy1) / 2;
    const border = Math.min(ox0, oy0, fr.w - ox1, fr.h - oy1) * mpp;
    const depth = Math.max(.035, Math.min(.11, border * .55)), bleed = .012;
    return {
      obj: [ox - cx * mpp, oy - (fr.h - cy) * mpp, ox + (fr.w - cx) * mpp, oy + cy * mpp],
      artR: [(ox0 - bleed * ow) / fr.w, (oy0 - bleed * oh) / fr.h, (ox1 + bleed * ow) / fr.w, (oy1 + bleed * oh) / fr.h],
      dl: [depth, depth * .4, 0], sizeM: [ow * mpp, oh * mpp], artPx: oh * mpp * S * Math.max(1, ow / oh), mpp,
    };
  }
  // 살롱 배치가 정한 바깥 사각형 [x0, y0, x1, y1] (m) 에 액자를 넣는다
  function placeIn(fr, r, S) {
    const mpp = (r[2] - r[0]) / fr.w, cx = (fr.open[0] + fr.open[2]) / 2, cy = (fr.open[1] + fr.open[3]) / 2;
    return placeFr(fr, mpp, r[0] + cx * mpp, r[3] - cy * mpp, S);
  }

  // --- 둘레의 액자 (살롱식 걸기) ----------------------------------------------------------------------------
  // 가운데 그림 둘레에 할 일·재생 정보 판, 늘 걸어 둘 그림, 지난 곡 그림을 고른 틈으로 촘촘히 건다 (gallery-salon.js). 씨앗이 곡이라 곡이 바뀌면 배치도 바뀐다.
  // 무엇을 몇 점, 어떤 방식·틈·크기로 걸지는 설정에서 고른다 (gallery-room.js 의 salon·todo·info·layout·gap·vary·around, 그리고 pins).
  // 위젯 창이 이 자리에 누를 곳을 두므로(gallery-frames.js) 화면 자리를 'gallery-frames' 로 알려 준다
  const EX = window.galleryExtra = Object.assign({
    textBase: 3.72,        // 위쪽 붓글씨(시각)의 밑줄 높이 (m, gallery-wall.js 의 BASE). 무리의 위 끝은 이보다 10cm 아래 (전에는 화면 위에서 20%, 약 3.7m)
    icons: 150,            // 바탕화면 아이콘 자리 (CSS px). 무리가 여기 닿지 않게
    tries: 1200,           // 배치를 몇 벌 짜 보고 고르나 (10~20ms)
  }, window.GALLERY_EXTRA || {});
  // 둘레 판마다: 넓이 [최소, 최대] (가운데 액자 넓이에 대한 비), 가로·세로 최대 (가운데 액자에 대한 비), 글 판은 안쪽 최소 크기 (m, 글씨가 들게), 무게 (글 판은 무겁게 친다)
  const SPEC = {
    todo: { kind: 'text', w8: 1.35, area: [.38, .62], maxRel: [.95, .95], minOpen: [.74, .64] },
    info: { kind: 'text', w8: 1.35, area: [.3, .5], maxRel: [.82, .85], minOpen: [.56, .58] },  // 늘 가운데 그림보다 작게 (넓이·가로·세로). 제목 두 줄이 드는 높이
    r1: { kind: 'art', w8: 1, area: [.24, .5], maxRel: [.9, .9] },
    r2: { kind: 'art', w8: 1, area: [.18, .42], maxRel: [.9, .9] },
    rN: { kind: 'art', w8: 1, area: [.1, .3], maxRel: [.8, .8] },                              // r3~r6 (아홉 점)
  };
  const TEXT_FR = ['3808', '3808-w1', '3808-w2', '189531', '189531-w1', '3826', '459507', '460300'].map((n) => `${n}.webp`);   // 글 판을 넣는 액자
  const RECENT_MAX = 6;                                // 지난 곡은 늘 여섯까지 적어 둔다 (적게 걸 때도. 수를 늘리면 바로 걸리게)
  const ART_MAX = 6;                                   // 둘레에 거는 그림 (늘 걸어 둘 그림 + 지난 곡) 은 여섯까지: 글 판 둘과 합쳐 묶음의 층 수(LAYERS)·핀 조명 수와 같다
  const PLAIN = { id: 'plain', plain: true, medium: 'Photograph' };   // 사진 그대로 거는 '붓질' (paint 가 자르기만 한다)
  const recentN = () => ROOM.find('salon', sel.salon).recent;
  let notes = { todos: [], hung: {} };                 // 위젯이 적는 할 일과 내린 액자 (앱 데이터의 gallery-notes.json)
  const isHung = (id) => notes.hung?.[id] !== false;
  let recent = [];                                     // 지난 곡 [{ key, title, artist, app, src }] (gallery-last.json 에 같이 둔다)
  const prepped = new Map();                           // 곡 → 커버를 읽고 액자를 고른 것 (prepare 결과)
  let recentC = [];                                    // 지금 걸 지난 곡 (읽지 못한 것은 빠진다)
  let pinsC = [], aroundC = [];                        // 늘 걸어 둘 그림, 둘레에 걸 그림 전부 (늘 걸어 둘 그림 먼저, 남는 자리에 지난 곡)
  const pinSrc = new Map();                            // 늘 걸어 둘 그림의 주소 → { src: 읽은 그림 (data: 주소), at: 물어본 때 }
  let pinRetry = 0, repick = false;                    // 못 읽은 그림을 다시 읽어 볼 타이머, 쓸 액자가 바뀌어 액자를 다시 골라야 하나
  const recentArt = new Map();                         // 둘레 그림 → 유화 { tex, sig } (그림·붓질·액자마다 한 번 그려 두고 다시 쓴다)
  let now = null;                                      // 마지막으로 받은 재생 정보 (재생 정보 판)
  const frameTexes = new Map();                        // 액자 사진 파일 → 텍스처
  let boards = {};                                     // 글 판 { id: { tex, sig } }
  const salonMemo = new Map();                         // 배치 기억 (hangSalon)

  async function frameTexOf(file) {
    if (!frameTexes.has(file)) frameTexes.set(file, imgTex(await load(`textures/gallery/frames/${file}`), { premul: true, wrap: gl.CLAMP_TO_EDGE }));
    return frameTexes.get(file);
  }
  // 늘 걸어 둘 그림 한 장을 읽는다. 앱에서는 Rust 가 받아 줄여 준다 (cover.rs 의 pin: 남의 사이트 그림은 웹뷰가 바로 못 읽는다). 미리보기에서는 주소 그대로.
  // 못 읽은 것은 1분 뒤에 다시 물어본다
  async function pinData(url) {
    if (!invoke) return url;
    const m = pinSrc.get(url);
    if (m && (m.src || Date.now() - m.at < 60000)) return m.src;
    let src = null;
    try { src = await invoke('gallery_pin', { src: url }); } catch {}
    pinSrc.set(url, { src, at: Date.now() });
    return src;
  }
  // 둘레에 걸 그림(늘 걸어 둘 그림, 지난 곡)을 읽고 액자를 고른다 (그림 자리를 정하려면 액자가 먼저 있어야 한다). 붓질은 지금 설정을 따른다
  // 실제로 걸 액자는 배치를 짠 뒤 geometry 가 정한다 (c.frame). c.own 은 '제각각'일 때의 액자
  async function prepAround() {
    const pins = [], rc = [];
    for (const url of sel.pins.slice(0, ART_MAX)) {
      const key = `pin:${url}`;
      let c = prepped.get(key);
      if (!c) {
        const src = await pinData(url);
        if (!src) continue;
        try { c = Object.assign(await prepare(src, key), { pin: true }); prepped.set(key, c); } catch { continue; }
      }
      c.style = sel.pinart === 'plain' ? PLAIN : styleOf(key);
      c.own ??= c.frame;
      pins.push(c);
    }
    if (pins.length < Math.min(sel.pins.length, ART_MAX) && !pinRetry) pinRetry = setTimeout(() => { pinRetry = 0; draw(); }, 65000);
    for (const r of recent.slice(0, Math.max(0, Math.min(recentN(), ART_MAX - pins.length)))) {
      let c = prepped.get(r.key);
      if (!c) { try { c = Object.assign(await prepare(r.src, r.key), r); prepped.set(r.key, c); } catch { continue; } }
      c.style = styleOf(c.key);
      c.own ??= c.frame;
      rc.push(c);
    }
    const keep = new Set([...recent.map((r) => r.key), ...sel.pins.map((u) => `pin:${u}`)]);
    for (const k of [...prepped.keys()]) if (!keep.has(k)) prepped.delete(k);
    pinsC = pins; recentC = rc; aroundC = [...pins, ...rc];
  }
  // 설정에서 쓸 액자가 바뀌면 걸려 있는 그림들의 액자를 다시 고른다 (위젯에서 바꿔 건 것이 아직 쓸 수 있으면 그것)
  async function repickFrames() {
    if (!repick) return;
    repick = false;
    const fl = await frameList(), picks = store('gallery-pick');
    const of = (c) => fl.find((f) => f.file === picks[c.key]?.f) || pickFrame(fl, c.r, hash(c.key));
    if (cover) {
      const fr = of(cover);
      if (fr !== cover.frame) { Object.assign(cover, { frame: fr, crop: fit(cover.box, cover.r, fr) }); if (art) { gl.deleteTexture(art.tex); art = null; } }
    }
    for (const c of prepped.values()) c.own = of(c);
  }
  const optOf = (f) => ({ r: f.w / f.h, open: [f.open[0] / f.w, f.open[1] / f.h, f.open[2] / f.w, f.open[3] / f.h], file: f.file });

  // 살롱 배치. 같은 곡·같은 판·같은 화면이면 늘 같은 배치라 다시 짜지 않는다 (최근 넷을 기억. '가운데와 같게'는 두 벌을 짜 볼 수 있어서).
  // 못 짜면 뒤의 것(오래된 곡)부터 하나씩 빼 본다
  function hangSalon(key, main, items, L) {
    const g = ROOM.find('gap', sel.gap).g, pick = ROOM.find('vary', sel.vary).pick, style = L.style || sel.layout;
    const sig = JSON.stringify([key, main, items.map((it) => [it.id, it.area, it.opts.map((o) => o.file)]), L.band, L.half, g, EX.tries, pick, style, sel.shuffle]);
    if (salonMemo.has(sig)) return salonMemo.get(sig);
    const seed = hash(`${key || 'empty'}${sel.shuffle ? `#${sel.shuffle}` : ''}`);   // 설정의 '다시 걸기' 가 씨앗을 바꾼다
    let lay = null;
    for (let n = items.length; n >= 0 && !lay; n--) {
      lay = window.GALLERY_SALON.salon({ main, items: items.slice(0, n), g, band: L.band, half: L.half, yAt: .5, seed, tries: EX.tries, pick, style });
    }
    salonMemo.set(sig, lay);
    if (salonMemo.size > 6) salonMemo.delete(salonMemo.keys().next().value);
    return lay;
  }
  // 설정이 '가운데와 같게'면 가운데 액자와 같은 사진에서 나온 판들 (넓힌 판 포함). 아니거나 가운데가 없으면 null
  const famOf = (f) => parseInt(f.file, 10);
  const sameFrames = (frames) => (sel.frame === 'same' && cover ? frames.filter((f) => famOf(f) === famOf(cover.frame)) : null);
  // 둘레에 걸 것과 고를 수 있는 액자. fs 가 있으면 모두 그 판들에서 고른다 (그림은 비율이 가장 가까운 판).
  // 글 판은 설정에서 뺄 수 있다. 크기: 그림은 설정의 '둘레 크기', 글 판은 '판 글씨' 크기를 따른다 (글씨가 들 만큼).
  // SPEC 의 비는 가운데 그림이 보통(100%)일 때의 것 — 가운데 크기를 바꿔도 둘레는 제 크기를 지키게 그만큼 나눈다
  function salonItems(frames, fs) {
    const tf = TEXT_FR.map((n) => frames.find((f) => f.file === n)).filter(Boolean);
    const text = (fs || (tf.length ? tf : frames)).map(optOf);
    const km = ROOM.pct2(sel.size), ka = ROOM.pct2(sel.around), ts = (sel.board || 100) / 100;
    const sized = (sp, k, t = 1) => ({ ...sp, area: [sp.area[0] * k / km, sp.area[1] * k / km], maxRel: sp.maxRel.map((v) => v * Math.max(1, t) / Math.sqrt(km)),
      ...(sp.minOpen ? { minOpen: sp.minOpen.map((v) => v * t) } : {}) });
    const out = [];
    if (sel.todo !== 'off') out.push({ id: 'todo', ...sized(SPEC.todo, ts * ts, ts), opts: text });
    if (sel.info !== 'off') out.push({ id: 'info', ...sized(SPEC.info, ts * ts, ts), opts: text });
    aroundC.forEach((c, i) => out.push({ id: `r${i + 1}`, ...sized(SPEC[`r${i + 1}`] || SPEC.rN, ka), opts: [optOf(fs ? pickFrame(fs, c.r, hash(c.key)) : c.own)], c }));
    return out;
  }

  // 옆벽에 거는 공간 (전망창): 양옆 기둥으로 짠 무리를 가운데 그림에서 갈라, 가운데 그림과 그 왼쪽 기둥은 오른쪽 벽에, 오른쪽 기둥은 왼쪽 벽에 건다.
  // 벽마다 화면에 보이는 길이 안에 (왼쪽 벽은 아이콘 자리를 빼고) 가운데 맞춰 놓고, 넘치면 그 무리만 줄인다.
  // 옆벽의 액자 좌표 u: 그 벽을 마주 본 사람의 오른쪽이 + (오른쪽 벽 u = z, 왼쪽 벽 u = −z)
  function toSides(lay, sp, L, W, dpr, wallOf) {
    const zAt = (lim) => L.uDist - L.uF * sp.side / (W / 2 - lim);          // 옆벽이 화면 끝에서 lim px 안쪽에 오는 깊이
    const spanR = [.35, Math.min(zAt(30 * dpr), L.uDist - 1.5)], spanL = [.35, Math.min(zAt((EX.icons + 30) * dpr), L.uDist - 1.5)];
    const mx = (lay.main[0] + lay.main[2]) / 2, A = [['main', lay.main]], B = [];
    for (const [id, q] of Object.entries(lay.items)) ((q.rect[0] + q.rect[2]) / 2 < mx ? A : B).push([id, q.rect]);
    const out = {};
    const put = (grp, span, w) => {
      if (!grp.length) return;
      const x0 = Math.min(...grp.map(([, r]) => r[0])), x1 = Math.max(...grp.map(([, r]) => r[2]));
      const y0 = Math.min(...grp.map(([, r]) => r[1])), y1 = Math.max(...grp.map(([, r]) => r[3]));
      const k = Math.min(1, (span[1] - span[0]) / (x1 - x0)), hw = (x1 - x0) * k / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      // 화면에 보이는 벽 (모서리 ~ 화면 끝) 의 가운데에 무리가 비쳐 보이게: 무리 양끝이 화면에 비친 자리의 가운데를 맞춘다 (가까운 쪽이 커 보이므로 m 로 가운데가 아니다)
      const sx = (z) => L.uF * sp.side / (L.uDist - z), lim = w === 2 ? 30 * dpr : (EX.icons + 30) * dpr, mid = (sx(0) + W / 2 - lim) / 2;
      let lo = span[0] + hw, hi = Math.max(lo, span[1] - hw);
      for (let t = 0; t < 30; t++) { const zc = (lo + hi) / 2; if ((sx(zc - hw) + sx(zc + hw)) / 2 < mid) lo = zc; else hi = zc; }
      const uc = (w === 2 ? 1 : -1) * (lo + hi) / 2;
      for (const [id, r] of grp) { out[id] = [uc + (r[0] - cx) * k, cy + (r[1] - cy) * k, uc + (r[2] - cx) * k, cy + (r[3] - cy) * k]; wallOf[id] = w; }
    };
    const wid = (g) => (g.length ? Math.max(...g.map(([, r]) => r[2])) - Math.min(...g.map(([, r]) => r[0])) : 0);
    const len = (sp2) => sp2[1] - sp2[0];
    if (!B.length || len(spanL) >= .75 * wid(B)) { put(A, spanR, 2); put(B, spanL, 1); }
    else if (len(spanR) >= .7 * wid([...A, ...B])) put([...A, ...B], spanR, 2);   // 왼쪽 벽이 아이콘 자리에 거의 가리는 화면: 모두 오른쪽 벽에
    else { put(A, spanR, 2); if (len(spanL) > .2) put(B, spanL, 1); else put([...A, ...B], spanR, 2); }   // 그래도 좁으면 (5:4·4:3) 다른 쪽 기둥을 줄여 건다 — 위젯(할 일 판)을 빼먹지 않게
    return { ...lay, main: out.main, items: Object.fromEntries(Object.entries(lay.items).filter(([id]) => out[id]).map(([id, q]) => [id, { ...q, rect: out[id] }])) };
  }
  // 액자 좌표 (u, y) 의 세상 자리, 벽: 0 뒤 · 1 왼쪽 · 2 오른쪽
  const worldOf = (u, y, w) => { const sd = ROOM.find('space', sel.space).side || 0; return w === 1 ? [-sd, y, -u] : w === 2 ? [sd, y, u] : [u, y, 0]; };
  // 액자 가운데를 조명이 겨눌 자리로: 뒤 벽은 [x, y], 옆벽은 [x, y, z, nx, nz] (gallery-room.js 의 lightU)
  const atOf = (sl) => {
    const w = sl.dl?.[2] || 0, u = (sl.obj[0] + sl.obj[2]) / 2, y = (sl.obj[1] + sl.obj[3]) / 2;
    return w ? [...worldOf(u, y, w), w === 1 ? 1 : -1, 0] : [u, y];
  };

  // 액자 자리 (m) 와 화면 자리. 가운데 그림이 없으면 빈 벽에 그만한 자리를 두고 둘레를 정한다
  async function geometry(W, H) {
    const L = view(W, H), S = L.uS, dpr = W / innerWidth, frames = await frameList();
    const mf = cover?.frame || null, mpp = mf ? mainMpp(mf, L.band) : 0;
    const main = mf ? { w: mf.w * mpp, h: mf.h * mpp } : { w: 1.56, h: 1.04 };
    // '가운데와 같게'로 다 걸 수 없으면 (판이 하나뿐인 460300 처럼 비율이 한 가지면 배치가 안 짜진다) 제각각으로 더 많이 걸리는 쪽을 쓴다
    const fam = sameFrames(frames), placed = (l) => (l ? Object.keys(l.items).length : -1);
    let items = salonItems(frames, fam), lay = hangSalon(cover?.key || '', main, items, L);
    if (fam && placed(lay) < items.length) {
      const i2 = salonItems(frames, null), l2 = hangSalon(cover?.key || '', main, i2, L);
      if (placed(l2) > placed(lay)) { items = i2; lay = l2; }
    }
    const sp = ROOM.find('space', sel.space), wallOf = {};      // 옆벽에 거는 공간: 무리를 둘로 갈라 두 옆벽에 (wallOf: 1 왼쪽 · 2 오른쪽)
    if (lay && sp.hang === 'sides') lay = toSides(lay, sp, L, W, dpr, wallOf);
    // 화면 자리 (CSS px, 화면 왼쪽 위부터)
    // 네 모서리를 화면에 비춘 것을 감싸는 네모 (옆벽은 사다리꼴이 된다)
    const css = (o, w = 0) => {
      const P = [[o[0], o[1]], [o[2], o[1]], [o[0], o[3]], [o[2], o[3]]].map(([u, y]) => { const [X, Y, Z] = worldOf(u, y, w), k = L.uF / (L.uDist - Z); return [(W / 2 + X * k) / dpr, (L.uYh - (Y - GT.eye) * k) / dpr]; });
      const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
      return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
    };
    const onWall = (o, w) => { if (o?.dl) o.dl = [o.dl[0], o.dl[1], w]; return o; };
    const slot = {}, ids = [];
    let M = null;
    if (lay) {
      M = mf ? onWall(placeIn(mf, lay.main, S), wallOf.main || 0) : { obj: lay.main };
      M.css = css(lay.main, wallOf.main || 0);
      for (const it of items) {
        const q = lay.items[it.id];
        if (!q) continue;
        const fr = frames.find((f) => f.file === q.opt.file);
        if (it.c && it.c.frame !== fr) Object.assign(it.c, { frame: fr, crop: fit(it.c.box, it.c.r, fr) });   // 둘레 그림은 이 액자 안쪽 비율로 그린다
        slot[it.id] = Object.assign(onWall(placeIn(fr, q.rect, S), wallOf[it.id] || 0), { id: it.id, kind: it.kind, fr, c: it.c || null, on: isHung(it.id), css: css(q.rect, wallOf[it.id] || 0) });
        ids.push(it.id);
      }
    } else if (mf) M = placeFr(mf, mpp, 0, GT.hang, S);       // 둘레를 걸 자리가 없으면 가운데 그림만 예전 자리에
    if (M && !M.css) M.css = css(M.obj);
    const mainAt = M?.dl ? atOf(M) : M ? [(M.obj[0] + M.obj[2]) / 2, (M.obj[1] + M.obj[3]) / 2] : [0, GT.hang];
    return { L, S, dpr, M, slot, ids, mainAt };
  }

  // --- 글 판: 할 일과 재생 정보. 흰 종이 대신, 둘레 그림과 어울리게 어두운 바탕에 밝은 물감으로 쓴 판을 그림처럼 옛 액자에 넣는다 -----
  // 2D 캔버스에 판을 그리고, 그림 단계 가운데 쿠와하라는 건너뛴다 (글씨가 뭉개지지 않게). 붓결·물감 두께·바니시는 가운데 그림의 붓질 값으로 입힌다.
  // 크기는 벽 위 m 로 정한다 (머리글 5cm, 할 일 8cm, 제목 8.5~13cm)
  const fmt = (t) => {             // 3:42, 한 시간이 넘으면 6:02:11
    t = Math.round(t || 0);
    if (t <= 0) return '';
    const p = (n) => String(n).padStart(2, '0'), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
    return h ? `${h}:${p(m)}:${p(t % 60)}` : `${m}:${p(t % 60)}`;
  };
  function boardData(id) {
    if (id === 'todo') return { items: (notes.todos || []).map((t) => ({ text: t.text, done: !!t.done })) };
    const np = now || (cover ? { title: cover.title, artist: cover.artist, app: cover.app, last: true } : null);
    if (!np) return { state: 'Nothing playing' };
    return { state: np.last ? 'Last played' : np.playing ? 'Now playing' : 'Paused', title: np.title || '', artist: np.artist || '', app: np.app || '', dur: fmt(np.duration) };
  }
  function ellipsis(g, t, w) {
    if (g.measureText(t).width <= w) return t;
    while (t.length > 1 && g.measureText(`${t}…`).width > w) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }
  function wrapLines(g, t, w, max) {           // 띄어쓰기에서 먼저 끊고, 안 되면 글자에서. max 줄을 넘으면 끝에 …
    const out = []; let line = '';
    for (const word of t.split(/(\s+)/)) {
      const test = line + word;
      if (g.measureText(test).width <= w || !line) { line = test; continue; }
      out.push(line.trim()); line = word.trimStart();
    }
    if (line) out.push(line.trim());
    const fixed = out.flatMap((l) => {             // 한 단어가 칸보다 길면 글자에서 끊는다
      if (g.measureText(l).width <= w) return [l];
      const parts = []; let cur = '';
      for (const ch of l) { if (g.measureText(cur + ch).width > w && cur) { parts.push(cur); cur = ch; } else cur += ch; }
      return cur ? [...parts, cur] : parts;
    });
    if (fixed.length > max) { fixed.length = max; fixed[max - 1] = ellipsis(g, `${fixed[max - 1]}…`, w); }
    return fixed;
  }
  // 판의 물감 (sRGB). 바탕은 옛 그림의 어두운 바탕색, 글씨는 바니시 아래 상아색, 머리글·줄은 낡은 금색
  const BOARD = {
    ground: { todo: [37, 31, 24], info: [41, 29, 25] },
    ink: 'rgb(236, 225, 202)', sub: 'rgb(206, 192, 164)', gold: 'rgb(196, 160, 98)', rule: 'rgba(196, 160, 98, .5)', mute: 'rgb(160, 142, 110)', done: 'rgba(236, 225, 202, .42)',
  };
  // 바탕: 고르지 않게 펴 바른 물감 (넓은 얼룩, 한 방향의 가는 붓결, 어두운 가장자리)
  function ground(g, w, h, rgb, seed) {
    let sd = seed; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    g.fillStyle = `rgb(${rgb.join(',')})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w, y = rnd() * h, r = (.25 + .35 * rnd()) * Math.max(w, h), up = rnd() < .5;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, up ? 'rgba(122, 98, 68, .1)' : 'rgba(8, 5, 3, .16)'); gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    g.lineCap = 'round';
    for (let i = 0, n = Math.round((w * h) / 260); i < n; i++) {          // 오른쪽 위로 비스듬한 붓결 (그림 붓질의 기본 방향과 같게)
      const x = rnd() * w, y = rnd() * h, len = (.04 + .1 * rnd()) * w, a = -.62 + (rnd() - .5) * .25;
      g.strokeStyle = rnd() < .5 ? `rgba(150, 120, 84, ${.025 + .03 * rnd()})` : `rgba(0, 0, 0, ${.04 + .04 * rnd()})`;
      g.lineWidth = .6 + 2.2 * rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    const v = g.createRadialGradient(w / 2, h * .45, Math.min(w, h) * .25, w / 2, h / 2, Math.max(w, h) * .75);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)'); v.addColorStop(1, 'rgba(0, 0, 0, .28)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }
  // 판 한 장 (w×h px, 1m = P px). 캔버스 왼쪽 위가 그림 자리 왼쪽 위
  function drawBoard(id, w, h, P) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), ts = (sel.board || 100) / 100, m = (v) => v * P * ts, data = boardData(id);   // 글씨·줄 간격은 설정의 글씨 크기만큼
    ground(g, w, h, BOARD.ground[id], id === 'todo' ? 11 : 23);
    const pad = .075 * P, inner = w - 2 * pad;
    let y = m(.1);
    g.textBaseline = 'alphabetic';
    const head = (id === 'todo' ? 'To do' : data.state).toUpperCase();   // 넓은 대문자를 띄어 쓴다. 판이 좁으면 띄우기·너비·크기 순으로 줄여 한 줄에 넣는다
    for (const [sz, sp, wide] of [[.05, .22, 1], [.05, .12, 1], [.05, .1, 0], [.045, .07, 0], [.04, .05, 0]]) {
      g.font = `700 ${m(sz)}px 'Archivo Wide', sans-serif`; g.fontStretch = wide ? 'ultra-expanded' : 'normal'; g.letterSpacing = `${m(sz) * sp}px`;
      if (g.measureText(head).width <= inner) break;
    }
    g.fillStyle = BOARD.gold; g.fillText(ellipsis(g, head, inner), pad, y);
    g.letterSpacing = '0px'; g.fontStretch = 'normal';
    y += m(.035);
    g.fillStyle = BOARD.rule; g.fillRect(pad, y, inner, Math.max(1, m(.004)));
    y += m(.05);
    if (id === 'todo') {
      const items = data.items, lh = m(.115), bs = m(.05), tx = pad + m(.085), tw = inner - m(.085), bottom = h - .07 * P;
      if (!items.length) { g.font = `italic ${m(.085)}px 'Instrument Serif', 'Pretendard Variable', serif`; g.fillStyle = BOARD.mute; g.fillText('Nothing to do yet', pad, y + m(.08)); }
      g.font = `450 ${m(.08)}px 'Pretendard Variable', sans-serif`;
      let shown = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i], lines = wrapLines(g, it.text, tw, 2), yb = y + m(.08);
        if (yb + lh * (lines.length - 1) > bottom - (i < items.length - 1 ? m(.08) : 0)) break;   // 마지막이 아니면 '+n more' 자리를 남긴다
        const col = it.done ? BOARD.done : BOARD.ink, by = yb - m(.058);
        g.strokeStyle = col; g.lineWidth = Math.max(1, m(.006)); g.strokeRect(pad, by, bs, bs);
        if (it.done) { g.lineWidth = Math.max(1, m(.007)); g.beginPath(); g.moveTo(pad + bs * .2, by + bs * .55); g.lineTo(pad + bs * .45, by + bs * .8); g.lineTo(pad + bs * .85, by + bs * .2); g.stroke(); }
        g.fillStyle = col;
        lines.forEach((l, k) => {
          g.fillText(l, tx, yb + k * lh);
          if (it.done) g.fillRect(tx, yb + k * lh - m(.026), g.measureText(l).width, Math.max(1, m(.005)));
        });
        y = yb + lh * (lines.length - 1) + m(.05); shown++;
      }
      if (shown < items.length) { g.font = `600 ${m(.055)}px 'Pretendard Variable', sans-serif`; g.fillStyle = BOARD.mute; g.fillText(`+${items.length - shown} more`, tx, Math.min(bottom, y + m(.06))); }
    } else if (data.title) {
      // 미술관 작품 라벨처럼 위에서부터: 제목(기울인 세리프, 세 줄 안에 드는 가장 큰 크기), 가수, 앱·길이
      const bottom = h - .07 * P, meta = [data.app, data.dur].filter(Boolean).join('  ·  ');
      const artF = `500 ${m(.068)}px 'Pretendard Variable', sans-serif`, serif = (sz) => `italic ${m(sz)}px 'Instrument Serif', 'Pretendard Variable', serif`;
      g.font = artF;
      let al = data.artist ? wrapLines(g, data.artist, inner, 2) : [];
      const tail = () => (al.length ? m(.085) + m(.09) * (al.length - 1) : 0) + (meta ? m(.08) : 0);   // 제목 아래 가수·앱 줄의 높이
      const fit = () => {
        for (let sz = .13; sz > .0749; sz -= .005) {
          g.font = serif(sz);
          const ls = wrapLines(g, data.title, inner, 99);
          if (ls.length <= 3 && m(sz) * 1.05 * ls.length <= bottom - y - tail()) return [sz, ls];
        }
        return null;
      };
      let t = fit();
      if (!t && al.length > 1) { g.font = artF; al = [ellipsis(g, data.artist, inner)]; t = fit(); }   // 가수를 한 줄로 줄여 제목 자리를 낸다
      if (!t) { g.font = serif(.075); t = [.075, wrapLines(g, data.title, inner, Math.max(1, Math.min(3, Math.floor((bottom - y - tail()) / (m(.075) * 1.05)))))]; }
      const [sz, lines] = t;
      g.font = serif(sz); g.fillStyle = BOARD.ink;
      for (const l of lines) { y += m(sz) * .95; g.fillText(l, pad, y); y += m(sz) * .1; }
      g.font = artF; g.fillStyle = BOARD.sub;
      al.forEach((l, k) => { y += k ? m(.09) : m(.085); g.fillText(l, pad, y); });
      if (meta) {
        y += m(.08);
        g.font = `600 ${m(.056)}px 'Pretendard Variable', sans-serif`; g.letterSpacing = `${m(.004)}px`; g.fillStyle = BOARD.mute;
        g.fillText(ellipsis(g, meta, inner), pad, Math.min(y, bottom)); g.letterSpacing = '0px';
      }
    }
    return c;
  }
  // 판에 그림과 같은 붓결·물감 두께·바니시를 입힌다 (쿠와하라·나이프·점묘는 건너뛴다)
  const boardStyle = () => { const st = cover?.style; return st && !st.dabs ? st : ROOM.find('brush', 'oil'); };
  function paintBoard(cnv, st) {
    const w = cnv.width, h = cnv.height, k0 = Math.max(w, h) / 600;
    const src = imgTex(cnv, { wrap: gl.CLAMP_TO_EDGE });
    const a = target(w, h, gl.RGBA8), t1 = target(w, h, gl.RGBA16F), t2 = target(w, h, gl.RGBA16F), sk = target(w, h, gl.RGBA16F), out = target(w, h, gl.RGBA8, true);
    run(P.prep, a, { uSrc: src, uCrop: [0, 0, 1, 1], uSize: [w, h], uWobble: 0, uSeed: 3 });
    run(P.tensor, t1, { uImg: a.t });
    run(P.tblur, t2, { uT: t1.t });
    run(P.stroke, sk, { uT: t2.t, uLen: Math.min(14, st.len * k0), uCell: st.cell * k0, uSeed: 3 });
    run(P.finish, out, { uImg: a.t, uSrc: a.t, uLine: 0, uStroke: sk.t, uHeightA: 0, uStrokeAmt: st.stroke, uImpasto: st.impasto, uVarnish: st.varnish, uSat: st.sat, uContrast: st.contrast, uLift: st.lift });
    gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteTexture(src); drop(a, t1, t2, sk); gl.deleteFramebuffer(out.fb);
    return out.t;
  }
  async function ensureBoard(sl) {
    const aw = (sl.artR[2] - sl.artR[0]) * sl.fr.w * sl.mpp, ah = (sl.artR[3] - sl.artR[1]) * sl.fr.h * sl.mpp;   // 그림 자리 (m)
    const P = LAYER / Math.max(aw, ah), w = Math.max(8, Math.round(aw * P)), h = Math.max(8, Math.round(ah * P));
    const st = boardStyle(), sig = JSON.stringify([w, h, boardData(sl.id), st.id, sel.board]);
    if (boards[sl.id]?.sig === sig) return boards[sl.id].tex;
    await Promise.all(['450 20px "Pretendard Variable"', '700 20px "Archivo Wide"', 'italic 20px "Instrument Serif"'].map((f) => document.fonts.load(f).catch(() => {})));
    const c = drawBoard(sl.id, w, h, P), tex = paintBoard(c, st);
    c.width = c.height = 0;
    if (boards[sl.id]) gl.deleteTexture(boards[sl.id].tex);
    boards[sl.id] = { tex, sig };
    return tex;
  }

  // 지난 곡 유화: 묶음 층 크기로 한 번 그려 두고 곡이 밀려도 다시 쓴다 (배치가 바뀌어도 그대로)
  function paintRecent(G) {
    for (const sl of Object.values(G.slot)) {
      if (sl.kind !== 'art' || !sl.on) continue;
      const sig = `${sl.c.style.id}|${sl.c.frame.file}`, a = recentArt.get(sl.c.key);
      if (a?.sig === sig) continue;
      if (a) gl.deleteTexture(a.tex);
      recentArt.set(sl.c.key, { tex: paint(sl.c, LAYER / 2).tex, sig });
    }
    for (const [k, a] of [...recentArt]) if (!prepped.has(k)) { gl.deleteTexture(a.tex); recentArt.delete(k); }
  }
  // 걸 것 목록: 가운데 그림 + 둘레에서 걸려 있는 것. 둘레는 액자 사진·그림을 묶음의 층에 옮겨 담는다
  async function hangList(G) {
    const { S, slot, M } = G, list = [];
    const Nm = cover ? cover.frame.w : 1000;                              // 흐린 조회의 기준: 가운데 액자 사진이 화면 1px 에 담는 화소
    const dpr = G.dpr, Rm = Nm / (M?.css ? M.css.w * dpr : 1.56 * S);
    const px = (sl, ar) => { const fw = sl.css.w * dpr, fh = sl.css.h * dpr; return [fw, fh, (ar[2] - ar[0]) * fw, (ar[3] - ar[1]) * fh]; };   // 화면에 비친 크기 (옆벽은 줄어든 만큼)
    if (cover && art && frameTex && M?.artR) list.push({ obj: M.obj, artR: M.artR, dl: M.dl, px: px(M, M.artR), lay: [-1, 0, .001], fr: frameTex, art: art.tex, pic: 1 });
    let k = 0;
    for (const id of G.ids) {
      const sl = slot[id];
      if (!sl.on || k >= LAYERS) continue;
      const a = sl.kind === 'text' ? await ensureBoard(sl) : recentArt.get(sl.c.key)?.tex;
      if (!a) continue;
      toLayer(frArr, k, await frameTexOf(sl.fr.file));
      toLayer(artArr, k, a);
      const q = px(sl, sl.artR);
      list.push({ obj: sl.obj, artR: sl.artR, dl: sl.dl, px: q, lay: [k, Math.log2(LAYER / Math.sqrt(q[0] * q[1]) / Rm), Nm / (1000 * LAYER)], pic: sl.kind === 'text' ? 0 : 1 });
      k++;
    }
    if (k) for (const t of [frArr, artArr]) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
    return list;
  }
  // 위젯에 화면 자리를 알린다 (누를 곳·Hang 밑그림). lamps: 둘레 핀 조명이 겨누는 곳, main: 가운데 그림 가운데 (붓글씨도 같은 빛을 받게)
  let framesMsg = null;
  function sendFrames(G) {
    const slots = Object.fromEntries(G.ids.map((id) => { const sl = G.slot[id]; return [id, { ...sl.css, on: sl.on }]; }));
    framesMsg = { slots, lamps: G.lamps, main: G.mainAt, w: innerWidth, h: innerHeight };
    window.__galleryFrames = { ...framesMsg, files: { main: cover?.frame.file, ...Object.fromEntries(G.ids.map((id) => [id, G.slot[id].fr?.file])) } };   // 미리보기에서 걸린 액자 확인용
    events?.emit('gallery-frames', framesMsg);
  }

  function room(W, H, lit, G, list) {
    const L = G.L;
    const wl = ROOM.find('wall', sel.wall), fl = ROOM.find('floor', sel.floor), li = ROOM.lamp(sel), gs = ROOM.find('gloss', sel.gloss);
    const u = Object.assign({}, L, ROOM.lightU(li, lit, G.mainAt, sel), {
      uFull: [W, H], uShadow: li.shadow, uSoft: li.soft,
      uWallCol: ROOM.paintRGB(sel), uWallTile: [...wl.tile, ...wl.off], uWallOne: wl.one, uBump: wl.bump, uPlaster: wl.plaster,
      uDeco: { int: wl.deco || 0 }, uDecoP: wl.decoP || [0, 0, 0, 0],
      uTile: fl.tile, uCells: fl.cells, uFloorTint: fl.tint, uGloss: fl.gloss * gs.k, uF0: gs.f0, uBlurK: fl.blur * gs.blur,
      uExpo: li.exposure, uGrain: sel.grain === 'off' ? 0 : GT.grain, uVig: li.vignette, uSeed: Math.random() * 100,
      uWall: T.wall, uWallN: T.wallN, uFloor: T.floor, uFloorR: T.floorR, uPano: T.pano, uFill: T.fill, uMask: T.mask, uTime: liveTime(),
    }, ROOM.lightX(li, G.lamps), ROOM.spaceU(sel, li, lit));
    skyWas = ROOM.skyId(sel);
    const col = (k, n) => ({ v: Array.from({ length: 9 }, (_, i) => list[i]?.[k] || Array(n).fill(0)).flat(), n });
    const m0 = list.find((x) => x.lay[0] < 0);
    const pics = list.map((x, i) => (x.pic ? i : -1)).filter((i) => i >= 0), far = [pics[1] ?? pics[0] ?? -1, pics[2] ?? pics[0] ?? -1];   // 옆방 두 벽에 걸 그림: 둘레의 그림(글 판 말고), 없으면 가운데 그림
    Object.assign(u, { uN: { int: list.length }, uObjA: col('obj', 4), uArtRA: col('artR', 4), uDLA: col('dl', 3), uPxA: col('px', 4), uLayA: col('lay', 3),
      uFr0: m0?.fr || T.none, uArt0: m0?.art || T.none, uFrX: { arr: frArr }, uArtX: { arr: artArr }, uFarArt: far });
    const half = target(Math.ceil(W / 2), Math.ceil(H / 2), gl.RGBA16F, true);
    run(P.room, half, Object.assign({}, u, { uRes: [half.w, half.h], uPass: { int: 0 }, uRefl: T.none }));
    gl.bindTexture(gl.TEXTURE_2D, half.t); gl.generateMipmap(gl.TEXTURE_2D);
    cv.width = W; cv.height = H;
    run(P.room, null, Object.assign(u, { uRes: [W, H], uPass: { int: 1 }, uRefl: half.t }));
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    out.getContext('2d').drawImage(cv, 0, 0);
    drop(half);
    live = { u, W, H, rects: liveRects(W, H, L) };      // 같은 판에 바로 창밖을 다시 그려 둔다 (화면에는 이 둘이 겹쳐 보인다)
    liveFrame(true);
    liveKick();
    return out;
  }

  // --- 창밖의 움직임: 창·트인 곳이 화면에서 차지하는 네모들만 1초에 스무 번 남짓 다시 그린다 (가려져 있거나 배터리면 쉰다) -----
  let live = null, liveRaf = 0, liveAt = 0;
  const liveTime = () => (performance.now() / 1000) % 7200;
  function liveRects(W, H, L) {
    const sp = ROOM.find('space', sel.space), th = sp.thick || .45, out = [];
    const add = (xs, ys, zs) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const X of xs) for (const Y of ys) for (const Z of zs) {
        const d = Math.max(L.uDist - Z, .4), x = W / 2 + (X * L.uF) / d, y = L.uYh - ((Y - L.uEye) * L.uF) / d;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2); x1 = Math.min(W, Math.ceil(x1) + 2); y1 = Math.min(H, Math.ceil(y1) + 2);
      if (x1 > x0 && y1 > y0) out.push([x0, y0, x1, y1]);
    };
    for (const o of sp.open || []) if (o && o[4] >= 2) add([o[0], o[2]], [o[1], o[3]], [0, -th]);
    (sp.sides || []).forEach((o, i) => {
      if (!o || o[4] < 2) return;
      const sg = i ? 1 : -1;
      for (let zc = o[0], k = 0; zc - o[1] / 2 < L.uDist - .4 && k < 8; zc += o[6], k++) add([sg * sp.side, sg * (sp.side + th)], [o[2], o[3]], [zc - o[1] / 2, zc + o[1] / 2]);
    });
    return out;
  }
  function liveFrame(full) {
    if (!gl || !live) return;
    const u = Object.assign({}, live.u, { uTime: liveTime() });
    if (full) { gl.disable(gl.SCISSOR_TEST); run(P.out, null, u); return; }
    gl.enable(gl.SCISSOR_TEST);
    for (const [x0, y0, x1, y1] of live.rects) { gl.scissor(x0, live.H - y1, x1 - x0, y1 - y0); run(P.out, null, u); }
    gl.disable(gl.SCISSOR_TEST);
  }
  function liveLoop(ts) {
    liveRaf = 0;
    if (!gl || !live || !live.rects.length || !active()) return;
    const b = document.body.classList;
    if (!busy && !b.contains('paused') && !b.contains('battery') && ts - liveAt > 45) { liveAt = ts; liveFrame(false); }
    liveRaf = requestAnimationFrame(liveLoop);
  }
  const liveKick = () => { if (!liveRaf) liveRaf = requestAnimationFrame(liveLoop); };

  // --- 언제 그리나: 테마가 gallery 일 때, 곡·재생 상태·화면 크기가 바뀌면. 화면이 가려져 있으면 다시 보일 때 --------------

  let cover = null;          // 지금 걸 커버 (prepare 결과)
  // 앱에서는 처음 그리기 전에 저장된 방을 읽는다. 설정에서 바꾸면 'gallery-room' 으로 다시 알려 준다
  const ready = invoke ? invoke('get_config').then((c) => { sel = ROOM.pick(c?.gallery); }).catch(() => {}) : Promise.resolve();
  let lit = GT.dimIdle, busy = false, dirty = false;
  let skyWas = '';           // 마지막으로 그린 창밖 하늘. 시각을 따라 바뀌면 다시 그린다 (5분마다 본다)
  setInterval(() => { if (active() && skyWas && ROOM.skyId(sel) !== skyWas) draw(); }, 300000);
  const active = () => root.dataset.theme === 'gallery';

  async function draw() {
    if (!active()) return;
    if (document.body.classList.contains('paused') || busy) { dirty = true; return; }
    busy = true; dirty = false;
    try {
      await ready;
      await ensureGL();
      await ensureMaterials();
      await repickFrames();
      const dpr = devicePixelRatio || 1, W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
      if (cover) {
        frameTex = await frameTexOf(cover.frame.file);
        const want = layout(W, H, cover.frame).artPx;
        if (!art || art.key !== cover.key || art.style !== cover.style.id || Math.abs(art.px - Math.max(256, Math.min(1024, Math.round(want * 2)))) > 64) {
          if (art) gl.deleteTexture(art.tex);
          art = paint(cover, want);
        }
      }
      await prepAround();
      const G = await geometry(W, H);
      paintRecent(G);
      G.lamps = G.ids.map((id) => G.slot[id]).filter((sl) => sl.on).map(atOf);
      const list = await hangList(G);
      show(room(W, H, ROOM.dimmed(sel, lit), G, list));
      sendFrames(G);
      if (cover) sendLabel(W, H);
    } catch (e) { console.error('gallery', e); }
    finally { busy = false; }
    if (dirty) draw();
  }
  // 새 그림을 위에 올려 서서히 나타나게 하고, 아래 그림은 다 덮인 뒤 메모리째 버린다
  function show(c) {
    const old = [...scene.querySelectorAll('canvas:not(.live)')];
    scene.append(c);
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('on')));
    setTimeout(() => old.forEach((x) => { x.remove(); x.width = x.height = 0; }), 1600);
  }
  // 다른 테마로 바뀌면 장면이 사라진 뒤 GL 과 그림을 모두 놓아준다 (gallery 가 아닐 때는 메모리를 쓰지 않는다)
  function release() {
    if (active() || !gl) return;
    scene.querySelectorAll('canvas').forEach((c) => { c.remove(); c.width = c.height = 0; });
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    gl = null; cv.width = cv.height = 0; cv = null; live = null; art = null; frameTex = null; T = {};
    frameTexes.clear(); boards = {}; recentArt.clear(); frArr = artArr = layerFb = null;   // 텍스처는 벽·바닥 그림과 함께 GL 과 같이 사라진다
  }

  // --- 작품 라벨: 위젯의 음악 탭(gallery-tab.js)이 미술관 작품 라벨처럼 보여 준다 -----------------------------------
  // 재료는 붓질에서, 크기는 방 안에 걸린 그림의 실제 크기(cm, 세로 × 가로)에서, 액자 연대는 메트로폴리탄 미술관 소장 기록에서.
  // 등록번호는 '날짜.그날 건 순서' (같은 날 같은 곡은 같은 번호). 위젯에서 재료·액자 줄을 누르면 다른 붓질·액자로 다시 건다 (곡마다 기억)
  const FRAME_DATE = { 459507: 'ca. 1680–1700', 189531: '17th–18th century', 3826: '1700–1800', 3808: '1830–70' };
  const events = window.__TAURI__?.event;
  function store(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(k)) || {};
      localStorage.setItem(k, JSON.stringify(v));
    } catch { return {}; }
  }
  function accession(k) {
    const d = new Date(), p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}.${p(d.getMonth() + 1)}${p(d.getDate())}`;
    let a = store('gallery-acc');
    if (a.d !== day) a = { d: day, n: 0, k: {} };
    if (!a.k[k]) { a.k[k] = ++a.n; store('gallery-acc', a); }
    return `${day}.${a.k[k]}`;
  }
  let label = null;
  function sendLabel(W, H) {
    const f = cover.frame, [w, h] = layout(W, H, f).sizeM, date = FRAME_DATE[parseInt(f.file, 10)];
    label = {
      key: cover.key, title: cover.title, artist: cover.artist, app: cover.app, medium: cover.style.medium,
      size: [(h * 100).toFixed(1), (w * 100).toFixed(1)],
      frame: `${f.finish === 'ebony' ? 'Ebonized' : 'Gilded'} frame${date ? `, ${date}` : ''}`, acc: accession(cover.key),
    };
    events?.emit('gallery-label', label);
  }
  // 비율이 가까운 액자 넷 (같은 액자를 넓힌 판은 가장 가까운 하나만)
  function nearFrames(frames, r) {
    const seen = new Set();
    return [...frames].sort((a, b) => Math.abs(Math.log(a.ratio / r)) - Math.abs(Math.log(b.ratio / r)))
      .filter((f) => { const id = parseInt(f.file, 10); return !seen.has(id) && seen.add(id); }).slice(0, 4);
  }
  async function rehang(cmd) {
    if (!cover || !active()) return;
    if (busy) { setTimeout(() => rehang(cmd), 300); return; }
    const picks = store('gallery-pick'), p = picks[cover.key] || {};
    if (cmd === 'style') {
      p.s = (STYLES.indexOf(cover.style) + 1) % STYLES.length;
      p.g = sel.brush;
      cover.style = STYLES[p.s];
    } else if (cmd === 'frame') {
      const near = nearFrames(await frameList(), cover.r);
      const next = near[(near.findIndex((f) => parseInt(f.file, 10) === parseInt(cover.frame.file, 10)) + 1) % near.length];
      Object.assign(cover, { frame: next, crop: fit(cover.box, cover.r, next) });
      p.f = next.file;
    } else return;
    picks[cover.key] = p;
    const keys = Object.keys(picks);
    keys.slice(0, Math.max(0, keys.length - 300)).forEach((k) => delete picks[k]);   // 오래된 곡부터 잊는다
    store('gallery-pick', picks);
    if (art) { gl.deleteTexture(art.tex); art = null; }
    draw();
  }
  events?.listen('gallery-cmd', (e) => rehang(e.payload?.cmd));
  function setRoom(g) {
    const was = sel;
    sel = ROOM.pick(g);
    if (String(was.frames) !== String(sel.frames)) repick = true;
    if (cover) cover.style = styleOf(cover.key);
    draw();
  }
  events?.listen('gallery-room', (e) => setRoom(e.payload));
  events?.listen('gallery-ask', () => { if (label) events.emit('gallery-label', label); if (framesMsg) events.emit('gallery-frames', framesMsg); });
  // 위젯에서 할 일을 적거나 액자를 내리고 걸면 (gallery-frames.js)
  function setNotes(n) { notes = { todos: n?.todos || [], hung: n?.hung || {} }; draw(); }
  events?.listen('gallery-notes', (e) => setNotes(e.payload));

  // --- 곡 ---------------------------------------------------------------------------------------------

  let key = '', seq = 0;
  let thumbed = false;       // 이 곡의 썸네일을 받아 걸었나. 크롬은 제목을 먼저, 커버를 조금 뒤에 알려서 받을 때까지 다시 묻는다
  async function hang(np) {
    const my = ++seq;
    let src = null;
    // 크롬(유튜브)이 넘겨주는 커버는 150×83 이라 흐리다. 제목·가수로 큰 원본을 찾고, 작은 커버와 같은 그림인지 대 보고 쓴다 (media.rs cover_art)
    if (invoke && (np.title || np.artist)) { try { src = await invoke('cover_art', { title: np.title || '', artist: np.artist || '', thumb: np.thumb || null }); } catch {} }
    src = src || np.thumb;
    if (!src || my !== seq) return;
    let next;
    try { next = await prepare(src, np.key); } catch { return; }
    if (my !== seq) return;
    if (cover && cover.key !== np.key && cover.src) {   // 걸려 있던 곡이 최근 곡 맨 앞으로
      const was = { key: cover.key, title: cover.title, artist: cover.artist, app: cover.app, src: cover.src };
      recent = [was, ...recent.filter((r) => r.key !== was.key)];
    }
    recent = recent.filter((r) => r.key !== np.key).slice(0, RECENT_MAX);
    cover = Object.assign(next, { title: np.title || '', artist: np.artist || '', app: np.app || '', src });
    // 건 그림째 앱 캐시에 적어 둔다 (큰 커버를 못 찾아 썸네일을 건 곡도 다시 켤 때 그대로 걸리게). 지난 곡도 같이
    if (invoke) invoke('gallery_last_save', { last: { key: np.key, title: np.title || '', artist: np.artist || '', app: np.app || '', src, recent } }).catch(() => {});
    draw();
  }
  function update(np) {
    const info = (x) => x && [x.key, x.playing, Math.round(x.duration || 0)].join('|');
    const infoChanged = info(np) !== info(now);
    now = np;
    const l = !np ? GT.dimIdle : np.playing ? 1 : GT.dimPaused;
    const changed = l !== lit;
    lit = l;
    if (np && (np.key !== key || (np.thumb && !thumbed))) { key = np.key; thumbed = !!np.thumb; hang(np); }
    if (changed || (infoChanged && np?.key === key && thumbed)) draw();       // 커버가 아직 없어 hang 이 그냥 돌아와도 조명은 바뀐다. 길이를 늦게 알려 주면 재생 정보만 다시
  }
  async function poll() {
    if (active() && !document.body.classList.contains('paused')) {
      try { update(await invoke('now_playing', { have: thumbed ? key : '' })); } catch {}
    }
    setTimeout(poll, 3000);
  }

  new MutationObserver(() => (active() ? draw() : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(() => { if (dirty && !document.body.classList.contains('paused')) draw(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(draw, 300); });
  window.galleryRedraw = draw;
  window.galleryRoom = (g) => setRoom({ ...sel, ...g });   // 미리보기 콘솔에서 방 바꾸기: galleryRoom({ light: 'dusk' })
  window.galleryRehang = rehang;   // 미리보기에서 위젯 없이 재료·액자 바꾸기를 해 본다: galleryRehang('frame')

  if (invoke) {
    // 켰을 때 아무것도 안 틀고 있으면 지난번에 건 그림을 (앱 캐시의 gallery-last.json 에서) 다시 건다.
    // 예전 판은 곡 정보만 localStorage 에 두고 큰 커버를 다시 찾았다: 그 기록만 있으면 그 길로
    (async () => {
      let last = await invoke('gallery_last').catch(() => null);
      if (!last?.src) {
        let old = null; try { old = JSON.parse(localStorage.getItem('gallery-last')); } catch {}
        if (old && (old.title || old.artist)) last = { ...old, src: await invoke('cover_art', { title: old.title || '', artist: old.artist || '', thumb: null }).catch(() => null) };
      }
      if (Array.isArray(last?.recent) && !recent.length) recent = last.recent.filter((r) => r?.src).slice(0, RECENT_MAX);
      if (!last?.src || cover || key) { if (recent.length) draw(); return; }
      const next = await prepare(last.src, last.key).catch(() => null);
      if (next && !cover && !key) { cover = Object.assign(next, { title: last.title || '', artist: last.artist || '', app: last.app || '', src: last.src }); draw(); }
    })();
    invoke('gallery_notes').then((n) => n && setNotes(n)).catch(() => {});
    poll();
  } else {
    // 미리보기: &recent=<그림>|<그림> &todos=할 일|~끝낸 일 &hide=todo,r1 &title=…&artist=…&dur=초
    recent = (q.get('recent') || '').split('|').filter(Boolean).map((src, i) => ({ key: `recent${i}:${src}`, title: '', artist: '', src }));
    notes = { todos: (q.get('todos') || '').split('|').filter(Boolean).map((t, i) => ({ id: String(i), text: t.replace(/^~/, ''), done: t.startsWith('~') })),
      hung: Object.fromEntries((q.get('hide') || '').split(',').filter(Boolean).map((id) => [id, false])) };
    window.galleryNotes = setNotes;
    const a = q.get('art');
    if (a) update({ key: q.get('key') || a, title: q.get('title') || 'preview', artist: q.get('artist') || '', app: q.get('app') || 'Chrome', duration: +q.get('dur') || 0, playing: q.get('playing') !== '0', thumb: a });
    else draw();
  }
  draw();
})();

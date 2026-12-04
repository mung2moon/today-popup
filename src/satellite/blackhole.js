// Satellite 배경: 블랙홀 — 알려진 블랙홀 표(HOLES)와 셰이더 (satellite.js 에서 나눔)

// --- 블랙홀: 사진 대신 빛이 휘는 길을 직접 따라가 그린다 (슈바르츠실트, 질량 M=1, 사건의 지평선 r=2) ---------------
// 화면 한 점마다 빛을 거꾸로 쏘아 휘는 길을 적분하고, 적도면의 강착 원반을 지날 때마다 원반 빛을 더한다.
// 원반: 안쪽이 뜨겁고(T ∝ r^-3/4), 다가오는 쪽은 도플러로 밝고 푸르게, 멀어지는 쪽은 어둡고 붉게. 케플러 속도로 소용돌이친다
// 무거워서 낮춘 해상도(HALF)로 그린 뒤 늘린다

// 알려진 블랙홀. size: 같은 거리 막대에서 화면에 보이는 크기, rin/rout: 원반 안·바깥 반지름(M), hot/cool: 원반 뜨거운·식은 색
export const HOLES = {
  // M87*: 65억 태양질량. 거대 타원은하 한가운데 — 누런 별빛 안개와 먼 은하들, 그리고 실제로 유명한 푸른 제트
  m87: { mass: 6.5e9, size: 1, rin: 6, rout: 25, hot: [1, .36, .1], cool: [.26, .09, .03], bright: 1.35, op: 1, glow: .01, dop: 2.3,
    sky: { gain: .05, tilt: 0, floor: .02, tint: 0 }, jet: 0 },
  // 가이아 BH1: 9.6 태양질량, 잠든 블랙홀 — 원반이 거의 없고 뒤의 별빛만 휜다. 지구에서 보는 은하수와 같은 하늘 + 해 같은 짝별 (Gaia BH1 A)
  gaia1: { mass: 9.6, size: .6, rin: 6, rout: 11, hot: [1, .6, .3], cool: [.6, .15, .05], bright: 0, op: 0,
    sky: { gain: .4, tilt: .55, hi: 'gaia1' }, star: { dir: [-.32, -.06, -1], col: [1, .9, .74], size: .02, glow: 1.2 } },
  // 아래 둘과 '없음'은 2026-12-01 추가. 수치는 NASA 자료(science.nasa.gov, svs.gsfc.nasa.gov)에서:
  // - 다가오는 쪽 기체가 더 밝고 멀어지는 쪽이 어둡다 (상대론적 도플러 비밍, SVS 13326) → dop 을 크게 (M87*·가이아는 예전 세기 1.6 그대로)
  // 궁수자리 A*: 우리 은하 한가운데, 태양의 약 430만 배, 2만 6천 광년. 둘레가 내는 빛이 다른 은하 중심 블랙홀보다 수십억 배 약하다 → 작고 어둑한 붉은 원반.
  //   하늘은 은하수 사진을 다시 쓴다 (은하 중심에서 본 하늘은 아님)
  //   둘레를 도는 별들(S 별: NASA 가 궤도를 좇아 질량을 잰 별들)과 가끔 번쩍이는 플레어(원반 위를 도는 뜨거운 점)를 더한다.
  //   stars: [긴 반지름, 짧은 반지름 (화면에서의 각, rad), 주기(초), 기울기, 처음 위상, 밝기] — 실제 16년 주기를 몇 분으로 줄였다
  sgra: { mass: 4.3e6, size: .85, rin: 6, rout: 17, hot: [1, .34, .1], cool: [.2, .06, .02], bright: .8, op: 1, glow: .006, dop: 3.2,
    sky: { gain: .22, tilt: .3, floor: .01, tint: 0, file: 'gaia1', hi: 'gaia1' }, jet: 0, spot: { r: 8.5, period: 46, gain: 3.2 },
    stars: [[.12, .05, 150, .4, 0, 1.1], [.19, .11, 260, 2.1, 1.7, .8], [.27, .09, 420, 1.2, 3.9, 1], [.16, .14, 330, 2.9, 5.1, .55], [.33, .2, 610, .1, 2.6, .7], [.23, .06, 380, 1.8, .9, .45]] },
  // 백조자리 X-1: 처음 확인된 블랙홀, 태양의 약 21배. 푸른 초거성 짝별(5.6일에 한 바퀴)의 바람에서 끌어온 기체가 원반이 된다.
  //   별 질량 블랙홀의 원반은 훨씬 뜨거워 X선으로 빛난다 → 푸른 흰빛 원반 (blue: 붉은 색 계단을 푸른 쪽으로 뒤집는다) + 크고 푸른 짝별
  cygx1: { mass: 21, size: .8, rin: 6, rout: 21, hot: [1, .36, .1], cool: [.26, .09, .03], bright: 1.3, op: 1, glow: .01, dop: 3.2, blue: 1,
    sky: { gain: .1, tilt: .55, floor: .01, tint: 0, file: 'gaia1', hi: 'gaia1' }, jet: 0, star: { dir: [-.75, .2, -1], col: [.5, .68, 1], size: .05, glow: .22, lum: 1.25 }, stream: 1 },   // stream: 짝별 쪽에서 원반 가장자리로 흘러드는 기체
  // sky.hi: 화면에 들어오는 앞쪽(경도 ±100°, 위도 ±50°)만 따로 둔 고해상도 조각 skyhi_<이름>.jpg (8192×4096, NASA Deep Star Maps 2020 의 16k 지도에서).
  //   전체 하늘 사진(3072px)만으로는 화면 한 픽셀에 사진 0.3픽셀꼴이라 흐렸다. 해상도 설정이 '낮음'이면 읽지 않는다 (GPU 메모리 128MB)
  // 없음: 블랙홀 없이 하늘만 (빛을 휘지 않는다)
  none: { mass: 9.6, size: .6, rin: 6, rout: 11, hot: [1, .6, .3], cool: [.6, .15, .05], bright: 0, op: 0, none: 1, sky: { gain: .5, tilt: .55, file: 'gaia1', hi: 'gaia1' } },
};
export const BH_FS = /* glsl */`
varying vec2 vUv;
uniform vec2 uRes;
uniform float uT, uTan;
uniform vec3 uCam, uFwd, uRight, uUp;
uniform vec2 uCtr;
uniform float uRin, uRout, uBright, uOp;
uniform vec3 uHot, uCool;
uniform float uSwirl;
uniform sampler2D tSky, tSkyHi;
uniform float uSkyGain, uTilt, uStarSize, uStarGlow, uJet, uHi, uFloor, uTint, uGlow, uVoid, uDop, uBlue, uNone, uStarLum, uStream, uSkyFade, uFade, uStarFade;
uniform vec4 uStars[6];                             // 둘레를 도는 별: 방향 + 밝기
uniform vec3 uSpot, uStrE, uStrF;                   // 플레어 (반지름, 위상(바퀴), 세기) · 기체 흐름의 양 끝
vec3 tone(vec3 c){ return mix(c, c.bgr * vec3(.92, 1., 1.08), uBlue); }   // 뜨거운(별 질량) 원반: 빨강·주황·크림 계단을 파랑·하늘·푸른 흰빛으로 뒤집는다
uniform vec3 uStarDir, uStarCol;
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
// 별: 칸마다 하나 있을까 말까. sz 는 칸에 대한 별 반지름, th 는 별이 있을 문턱 (높을수록 드물다)
vec3 sky(vec3 d, float sz, float th){
  vec3 p = d * 230., g = floor(p), f = fract(p) - .5;
  float h = h13(g);
  vec3 o = (vec3(h13(g + 5.), h13(g + 7.), h13(g + 9.)) - .5) * (1. - 2. * sz);   // 칸 가운데에 줄 서지 않게
  return vec3(.8, .86, 1.) * step(th, h) * smoothstep(sz, sz * .1, length(f - o)) * (.2 + .5 * h13(g + 2.));
}
// 떠다니는 옅은 가스: 방향 공간 3D 값 잡음 (휜 빛의 방향을 그대로 써서 블랙홀 곁에서는 렌즈로 일그러진다)
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
const float GAS = .018;   // 가스 세기
vec3 gas(vec3 d, float b){
  vec3 p = d * 7. + vec3(uT * .0015, 0., uT * .001);              // 아주 천천히 흐른다
  vec3 w = vec3(vn3(p * .7 + 3.), vn3(p * .7 + 9.), vn3(p * .7 + 17.)) - .5;
  p += w * 1.6;                                                    // 휘어 말린 구름 결
  float n = .5 * vn3(p) + .27 * vn3(p * 2.1 + 5.) + .15 * vn3(p * 4.3 + 11.) + .08 * vn3(p * 8.9 + 2.);
  float g = smoothstep(.42, .8, n) + .35 * smoothstep(.5, .9, vn3(p * 3.3 + 7.)) * smoothstep(.35, .7, n);   // 덩어리 + 가는 실
  float near = (.45 + .55 * exp(-b / 35.)) * smoothstep(7., 16., b);   // 그림자 곁 렌즈로 겹친 동심 물결은 지운다                         // 블랙홀 곁일수록 빛을 받아 밝다
  return vec3(1., .55, .28) * g * near * GAS * uBright;
}
// 블랙홀마다 실제 자리의 하늘 (정거원통 사진, 가운데가 블랙홀 바로 뒤). 휜 빛이 그대로 사진을 일그러뜨린다
vec3 skyImg(vec3 d){
  float ct = cos(uTilt), st = sin(uTilt);
  d.xy = mat2(ct, st, -st, ct) * d.xy;
  float lon = atan(d.x, -d.z), lat = asin(clamp(d.y, -1., 1.));
  vec3 c = texture2D(tSky, vec2(lon / 6.2832 + .5, lat / 3.1416 + .5)).rgb;
  if (uHi > 0.) {                                   // 화면 쪽(경도 ±100°, 위도 ±50°)은 고해상도 사진으로
    vec2 h = vec2(lon / 3.4907 + .5, lat / 1.7453 + .5);
    float w = smoothstep(0., .06, min(min(h.x, 1. - h.x), min(h.y, 1. - h.y)));
    if (w > 0.) c = mix(c, texture2D(tSkyHi, h).rgb, w);
  }
  c = max(c * uSkyGain - uFloor, 0.);              // 원반에 맞춘 노출: 하늘은 가라앉고 어두운 곳은 검정으로
  float l = dot(c, vec3(.3, .59, .11));
  return mix(c, l * uHot * 1.5, uTint);             // 원반 빛 쪽으로 색을 끌어당긴다
}
// 가까운 별: 원판 + 번지는 빛
vec3 nearStar(vec3 d){
  if (uStarSize <= 0.) return vec3(0.);
  float a = acos(clamp(dot(d, uStarDir), -1., 1.)), x = a / uStarSize;
  // 별 원판: 가장자리로 갈수록 어둡고 조금 붉다 (주연 감광 — 가장자리에서는 얕고 덜 뜨거운 층이 보인다). 겉은 아주 살짝 얼룩진다
  float mu = sqrt(max(1. - x * x, 0.));
  vec3 face = mix(vec3(1., .7, .46), vec3(1.), mu) * (.4 + .6 * mu) * (.95 + .1 * n2(d.xy / uStarSize * 5.));
  return uStarCol * (face * smoothstep(1., .94, x) * uStarLum + uStarGlow * (.5 * exp(-a / (uStarSize * 1.6)) + .05 * exp(-a / (uStarSize * 9.))));
}
// 둘레를 도는 별들: 작은 원판 + 번지는 빛. 휜 빛의 방향으로 찾으므로 블랙홀 뒤를 지날 때 늘어나거나 둘로 보인다
vec3 fieldStars(vec3 d){
  vec3 c = vec3(0.);
  for (int i = 0; i < 6; i++) {
    float w = uStars[i].w;
    if (w <= 0.) continue;
    float a = acos(clamp(dot(d, uStars[i].xyz), -1., 1.));
    vec3 tint = mix(vec3(.72, .84, 1.), vec3(1., .86, .7), fract(float(i) * .37 + .2));   // 대부분 젊고 푸른 별
    c += tint * w * (smoothstep(.0032, .0012, a) * 3. + .4 * exp(-a / .006) + .035 * exp(-a / .03));
  }
  return c;
}
// 둘레 방향으로 이어지는(주기 N칸) 값 잡음: 반지름 방향은 촘촘하게, 둘레 방향은 길게 늘여 줄기를 만든다
float np(vec2 p, float N){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  float y0 = mod(i.y, N), y1 = mod(i.y + 1., N);
  return mix(mix(h12(vec2(i.x, y0)), h12(vec2(i.x + 1., y0)), f.x), mix(h12(vec2(i.x, y1)), h12(vec2(i.x + 1., y1)), f.x), f.y); }
// 줄기 무늬: x = 굵은 줄기(둘레로 길고 군데군데 끊긴다), y = 밝은 가는 줄기
vec2 streak(float r, float a, float L){   // L: 잔무늬 세기 (렌즈로 심하게 눌린 상에서는 줄여 점무늬로 깨지지 않게)
  a += .025 * (np(vec2(r * .55 + 4., a * 5.), 5.) - .5);   // 줄기가 반지름에 따라 조금씩 휘어 자로 그은 선이 되지 않게
  r += .9 * (np(vec2(r * .25 + 8., a * 9.), 9.) - .5);     // 자리마다 줄기 간격(굵기)이 달라진다
  float n = .55 * np(vec2(r * .8, a * 12.), 12.) + .45 * mix(.5, np(vec2(r * 2. + 7., a * 29.), 29.), L);   // 반지름 1M 에 줄기 하나 남짓 (렌즈로 눌린 위쪽 호에서 깨지지 않게)
  n *= .75 + .4 * np(vec2(r * 1.3 + 1., a * 23.), 23.);
  n *= .6 + .6 * np(vec2(r * .5 + 5., a * 6.), 6.);   // 줄기가 한 바퀴 이어지지 않고 군데군데 끊긴다 (동심원 줄무늬 방지)
  n *= mix(1., .35 + .9 * smoothstep(.3, .6, np(vec2(r * 1.1 + 2., a * 53.), 53.)), L * mix(.4, 1., smoothstep(.35, .8, (r - uRin) / (uRout - uRin))));   // 줄기가 짧게 끊긴다 (바깥일수록 세게)
  n += .5 * (np(vec2(r * 6. + 11., a * 61.), 61.) - .5) * L;   // 가는 결 (둘레로 길게)                            // 둘레를 따라 시작했다 끊기는 변화
  float fil = pow(np(vec2(r * 1.7 + 3., a * 18.), 18.), 1.6) * 1.6 * L + .25 * (1. - L);
  return vec2(n, fil);
}
// 원반 (NASA SVS 시각화를 닮게 — 사실보다 보기 좋게): 반지름 방향으로 촘촘하고 둘레 방향으로 길게 늘어난 굵고 가는 줄기,
// 밝기는 바깥까지 고르게 (먼 쪽이 렌즈로 들려 올라간 위쪽 호가 두껍게 보이게), 도플러 비대칭은 약하게, 어두운 곳은 짙은 빨강 → 밝은 곳은 노랑
// 원반 바깥 가장자리를 구름처럼 흩뜨린다: 바깥으로 갈수록 덩어리진 잡음에 따라 듬성듬성 사라진다 (1 = 원반, 0 = 비었음)
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h12(i), h12(i + vec2(1., 0.)), f.x), mix(h12(i + vec2(0., 1.)), h12(i + 1.), f.x), f.y); }
// 원반 전체의 구름 덩어리 밀도 (약 0..1): 둘레를 따라 길게 늘어난 큰·중간·작은 덩어리를 겹친다. 원반과 함께 천천히 돈다
float dens(float r, vec3 q){
  float a = atan(q.z, q.x) / 6.2832 - uT * .0006;
  float w = np(vec2(r * .3 + 2., a * 5.), 5.);                 // 무늬를 휘게 하는 큰 흐름 (덩어리가 소용돌이처럼 비틀린다)
  r += (w - .5) * 1.; a += (w - .5) * .03;
  return .5 * np(vec2(r * .45, a * 6.), 6.) + .3 * np(vec2(r * 1.1 + 5., a * 14.), 14.) + .2 * np(vec2(r * 2.6 + 9., a * 30.), 30.);
}
float cloud(float r, vec3 q){
  float x = (r - uRin) / (uRout - uRin);
  float a = atan(q.z, q.x) - uT * .004;            // 원반과 함께 천천히 돈다
  vec2 p = vec2(cos(a), sin(a)) * r;
  float n = .5 * vn(p * .32) + .3 * vn(p * .75 + 7.1) + .2 * vn(p * 1.7 + 3.3);
  return 1. - smoothstep(.5, .95, x + (n - .5) * .6);
}
// 둘레로 주기 N 인 fbm (5겹, 겹마다 둘레 주기도 두 배라 한 바퀴 이음매가 없다)
// 멀리서 계단·깨짐 막기: 화면 한 픽셀이 원반 위에서 차지하는 크기(gPx, M)보다 잘게 반복되는 무늬는 평균(.5)으로 흐린다
float gPx = 0.;
float lodF(float f, float pr){ return 1. - smoothstep(.3, .9, gPx * f / pr); }   // f: 무늬 좌표 한 칸당 반복 수, pr: 무늬 좌표 한 칸의 실제 길이 (M)
float npL(vec2 p, float N, float f, float pr){ return mix(.5, np(p, N), lodF(f, pr)); }
float fbm3L(vec2 p, float N, float f, float pr){
  float s = 0., w = .5;
  for (int k = 0; k < 3; k++) { s += w * npL(p, N, f, pr); p = vec2(p.x * 2.03 + 1.7, p.y * 2.); N *= 2.; f *= 2.03; w *= .5; }
  return s / .875;
}
float fbmPL(vec2 p, float N, float f, float pr){
  float s = 0., w = .5;
  for (int k = 0; k < 4; k++) { s += w * npL(p, N, f, pr); p = vec2(p.x * 2.03 + 1.7, p.y * 2.); N *= 2.; f *= 2.03; w *= .5; }
  return s / .9375;
}
float fbm3(vec2 p, float N){   // 3겹 (휘기용, 가볍게)
  float s = 0., w = .5;
  for (int k = 0; k < 3; k++) { s += w * np(p, N); p = vec2(p.x * 2.03 + 1.7, p.y * 2.); N *= 2.; w *= .5; }
  return s / .875;
}
float fbmP(vec2 p, float N){   // 4겹
  float s = 0., w = .5;
  for (int k = 0; k < 4; k++) { s += w * np(p, N); p = vec2(p.x * 2.03 + 1.7, p.y * 2.); N *= 2.; w *= .5; }
  return s / .9375;
}
// 소용돌이 구름 결 (시험): 원반과 함께 도는 좌표, 반지름은 로그 (안쪽 결은 잘고 바깥 결은 크다).
// 안쪽이 빨리 도는 차등 회전(r^-1.5)으로 결이 나선으로 말린다. 오래 감기면 실처럼 가늘어지니
// 20초마다 새 무늬 한 벌로 교대한다 (두 벌이 반 주기 엇갈려 삼각형 가중치로 섞인다). 무늬 좌표를 무늬로 휘어 말린 덩어리를 만든다
const float SW_F = 3., SW_N = 10. * SW_F;
vec2 swirl(float r, float a, float L){
  const float P = 20.;   // (알갱이는 원반 면 좌표라 r 이 필요하다)
  float c = uT / P, u = log(r / uRin);
  float pr = r / (SW_F * 20.);                           // 무늬 좌표 x 한 칸 = 반지름 방향 실제 길이
  float om = .012 * pow(r / uRin, -1.5);                 // 바퀴/초 — 안쪽 한 바퀴 약 80초, 바깥은 8.5배 느리다
  vec2 acc = vec2(0.); float w2 = 0.;
  for (int e = 0; e < 2; e++) {
    float ce = c + float(e) * .5, fe = fract(ce), id = floor(ce);
    float ph = a - om * fe * P;                             // 이 벌이 태어난 뒤 돈 만큼 (바퀴)
    vec2 pp = vec2(u * SW_F * 20. + id * 7.31, ph * SW_N);   // 결 크기: SW_F 가 클수록 잘다 (2026-11-29 목성 같다는 말씀에 두 배로)
    pp.x += (fbm3L(pp * vec2(.25, 1.) + vec2(5.2, 0.), SW_N, .25, pr) - .5) * 1.5 * SW_F;   // 반지름 방향으로 크게 휘어 말린 덩어리
    pp.y += (npL(pp * vec2(.5, 1.) + vec2(9.7, 0.), SW_N, .5, pr) - .5) * 1.6 * SW_F;    // 둘레 방향으로도 조금
    float d = fbmPL(pp, SW_N, 1., pr);
    float fine0 = npL(vec2(pp.x * 3.1 + 3., pp.y * 2.), SW_N * 2., 3.1, pr);
    float rg = 1. - abs(2. * fbm3L(pp + vec2(3.3, 0.), SW_N, 1., pr) - 1.);                  // 능선 노이즈: 둥근 덩어리 대신 날카로운 주름
    float fb1 = npL(vec2(pp.x * 4. + 1., pp.y), SW_N, 4., pr), fb2 = npL(vec2(pp.x * 9. + 5., pp.y * 2.), SW_N * 2., 9., pr);   // 가는 실결: 반지름으로 촘촘하고 둘레로 길게 늘어진다 (사진처럼 흐르는 섬유, 반짝이 대신)
    float wisp = pow(clamp(d * 1.7 - .35, 0., 1.), 1.5) * (.8 + .3 * rg) * (.45 + .8 * fb1) * (.65 + .5 * fb2) * (.6 + .6 * fine0);   // 덩어리 안이 가는 실결로 갈라진다
    float fine = npL(vec2(pp.x * 2.6 + 3., pp.y * 3.), SW_N * 3., 2.6, pr);             // 가는 실결
    float wt = 1. - abs(2. * fe - 1.);
    acc += wt * vec2(wisp * 1.25, mix(.5, fine, .5) * L); w2 += wt * wt;   // 가는 밝은 줄은 약하게 (머리카락처럼 번들거리지 않게)
  }
  return (acc - vec2(.42, .5 * L)) / sqrt(max(w2, .25)) * .85 + vec2(.42, .5 * L);   // 섞으면 대비가 줄어드니 되살린다
}
float gSw = 1., gBend = 0.;   // 소용돌이 결 세기: 중앙 원반(곧게 온 빛) 1 → 렌즈로 크게 휜 위·아래 고리 0 (고리는 결 없이 매끈한 동심 줄로)
const float WHITE_BOOST = 2.;
const float BROWN = .8;   // 고리 바깥 갈색 결 세기
vec3 disk(float r, vec3 q, vec3 vd, float L){
  float x = (r - uRin) / (uRout - uRin);
  // 케플러 회전(안쪽이 빠르다)을 그대로 쌓으면 반지름마다 각이 벌어져 몇 분 뒤 무늬가 노이즈로 무너진다 →
  // 24초 주기 두 위상을 엇갈려 섞는다 (흐름 잡음). 어느 때든 벌어짐은 24초어치뿐
  float P = 24., f1 = fract(uT / P), w = smoothstep(0., 1., 1. - abs(1. - 2. * f1));
  float om = pow(r, -1.5) * 1.5, a0 = atan(q.z, q.x) / 6.2832;
  vec2 nf;
  if (uSwirl > .5) {
    float ar = a0 - uT * .0006;
    vec2 pl = vec2(.42 + .45 * (npL(vec2(r * 1.3 + 2., ar * 5.), 5., 1.3, 1.) - .5) + .15 * (npL(vec2(r * 3.1 + 7., ar * 9.), 9., 3.1, 1.) - .5),
                   (.5 + .5 * (npL(vec2(r * 2.6 + 5., ar * 7.), 7., 2.6, 1.) - .5)) * L);   // 매끈한 동심 줄 (고리용)
    nf = gSw > .01 ? mix(pl, swirl(r, a0, L), gSw) : pl;   // 기존 줄기는 계산하지 않는다 — 무겁다
  }
  else {
    vec2 nf1 = streak(r, a0 - om * f1 * P / 6.2832, L), nf2 = streak(r, a0 - om * fract(f1 + .5) * P / 6.2832 + .37, L);
    nf = (nf1 * w + nf2 * (1. - w) - .5) / sqrt(w * w + (1. - w) * (1. - w)) * .8 + .5;   // 섞으면 대비가 줄어드니 되살린다 (가운데에서 맥박치지 않게)
  }
  nf = clamp(nf, 0., 1.2);
  float n = nf.x, fil = nf.y;
  float prof = smoothstep(0., .12, x) * (1. - smoothstep(.6, 1., x));   // 바깥까지 고르게 — 렌즈로 들린 위쪽 호는 바깥 원반이 만든다
  vec3 tang = normalize(vec3(-q.z, 0., q.x));
  float beta = min(.35, inversesqrt(max(r - 2., 1.)) * .7);
  float g = sqrt(1. - beta * beta) / (1. - beta * dot(tang, -vd));   // 도플러 (약하게)
  float ex = mix(2.8, 1.7, uSwirl * gSw);   // 소용돌이 결은 대비를 낮춰 부드럽게 (센 대비면 가는 줄이 번들거린다)
  float I = prof * (.12 + 1.9 * pow(n, ex) * mix(1., .75, uSwirl * gSw) + 1.2 * fil) * pow(g, uDop) * uBright * .42;   // 어두운 줄은 거의 검게, 밝은 줄은 노랗게까지
  if (uSpot.z > 0.) {                               // 플레어: 원반 위를 도는 뜨거운 점 (한쪽으로 길게 늘어진다)
    float da = (fract(a0 - uSpot.y + .5) - .5) * 6.2832 * r;
    I *= 1. + uSpot.z * exp(-pow((r - uSpot.x) / .8, 2.) - pow(da / mix(1.2, 3.5, step(0., da)), 2.));
  }
  vec3 col = mix(uCool, uHot, smoothstep(.04, .45, I));         // 어두운 줄기는 짙게, 밝은 줄기는 뜨거운 색 (색은 선형값)
  col = mix(col, mix(uHot, vec3(1., .66, .3), .8), smoothstep(.36, 1.15, I));   // 가장 밝은 줄기 끝만 노랗게
  // 안쪽은 희게 타오르고 바깥은 붉게 식는다: 안쪽 가장자리 곁일수록 밝고 흰빛, 바깥으로 갈수록 어둡고 짙은 빨강
  float inn = 1. - smoothstep(0., .55, x);
  I *= mix(.55, 3., inn * inn);
  float h = inn * smoothstep(.15, 1., I);   // 뜨거운 정도: 빨강 → 주황 → 노랑 → 크림 (흰색을 바로 섞으면 분홍이 된다)
  vec3 warm = mix(vec3(1., .4, .1), vec3(1., .58, .24), smoothstep(0., .45, h));
  warm = mix(warm, vec3(1., .84, .6), smoothstep(.45, 1., h));
  col = mix(col, warm, smoothstep(0., .25, h));
  col = mix(col, uCool, smoothstep(.45, 1., x) * .5);
  // 입체감: 구름이 짙은 곳은 밝고 옅은 곳은 어둡게, 안쪽(뜨거운 쪽)을 향한 덩어리 면은 빛을 받아 밝고 바깥 면은 그늘진다
  float d = dens(r, q), lit = clamp(.5 + (d - dens(r + .7, q)) * 2.5, 0., 1.);
  I *= mix(1., mix(.45, 1.4, smoothstep(.37, .63, d)) * mix(.85, 1.15, lit), uVoid * (1. - uSwirl));   // (시험 결에서는 덩어리 감쇠를 약하게 — 결이 이미 덩어리를 만든다)   // 너무 세면 띠가 회색 얼룩·관처럼 보인다
  I *= mix(1., cloud(r, q), uVoid * (1. - .3 * uSwirl * gSw));   // 바깥은 구름처럼 흩어진다 (소용돌이 결에서는 약하게 — 큰 둥근 가스 덩어리가 된다)
  float wm = smoothstep(.45, 1.1, I) * (1. - smoothstep(0., .8, x));
  col = mix(col, vec3(1., .95, .93), wm);
  I *= 1. + WHITE_BOOST * wm * wm * (1. - smoothstep(0., .35, x));   // 흰 곳은 눈부시게 (톤매핑에서 하얗게 타고, 번짐으로 둘레까지 하얗게 물든다)   // 가장 뜨거운 곳은 흰빛 — 구름으로 어둡게 한 뒤의 밝기로 정한다 (먼저 정하면 흰 곳이 거의 안 남는다)
  vec3 res = col * I;
  if (uVoid > .5 && gSw < .99) {                    // 렌즈로 휜 고리 바깥쪽: 빛이 잦아드는 곳까지 옅은 갈색 결이 남는다 (참고 사진 위쪽 호 바깥)
    float ar = a0 - uT * .0006;
    float ob = (1. - gSw) * smoothstep(.3, .65, x) * (1. - smoothstep(.85, 1.05, x));
    float st = pow(npL(vec2(r * 5.3 + 1., ar * 4.), 4., 5.3, 1.), 1.5) * (.35 + .9 * np(vec2(r * 1.7 + 6., ar * 13.), 13.)) * (.6 + .6 * npL(vec2(r * 11. + 2., ar * 7.), 7., 11., 1.));
    res += vec3(.45, .2, .07) * BROWN * ob * st * uBright;
  }
  return tone(res);
}
// 원반 면을 매끈하게 눌러 본 반지름 (사실과 다름): 옆으로 .72, 앞쪽으로 .7 배로 눌러 띠가 옆으로 덜 길고 얇게.
// 먼 쪽(위쪽 호)과 안쪽 가장자리는 그대로. 한 함수로 고르게 바뀌어 줄무늬가 꺾이지 않는다
float rEff(vec2 qxz){
  vec2 cd = normalize(uCam.xz), sd = vec2(-cd.y, cd.x);
  float a = dot(qxz, cd), b = dot(qxz, sd), r = length(qxz);
    return mix(r, length(vec2(a, b / .72)), uVoid * smoothstep(uRin, uRout * .6, r));
}
// 두께 있는 원반: 원반 면을 지나는 곳 앞뒤로 판 두께만큼 4겹을 훑어 앞에서 뒤로 쌓는다.
// 층마다 덩어리 밀도(d3)가 달라 앞 덩어리가 뒤 줄기를 가린다 (평균하면 흐려진다). 덩어리가 짙은 곳은 빛을 받아 밝고,
// 층마다 결이 어긋나(sh) 줄기 굵기가 자리마다 다르다. 안쪽은 촘촘히 이어지고 바깥으로 갈수록 덩어리로 끊긴다
void diskVol(vec3 q, vec3 u, out float vr[3], out vec3 vq[3], out float vw[3]){
  float r0 = length(q.xz), H = .15 + .035 * r0, uy = max(abs(u.y), .04);
  float a0 = atan(q.z, q.x) / 6.2832 - uT * .0006;
  float sh = (np(vec2(r0 * .3 + 5.3, a0 * 7.), 7.) - .5) * 3.2 * smoothstep(.1, .4, (r0 - uRin) / (uRout - uRin));   // 층마다 결이 어긋나는 양 (±1.6M, 안쪽 가장자리는 어긋나지 않게 — 구멍 안을 읽어 어두워진다)
  float T = 1., ws = 0.;
  for (int k = 0; k < 3; k++) {
    float sk = float(k) - 1.;                                        // -1 (앞) .. 1 (뒤)
    vec3 pk = q + u * clamp(sk * H / uy, -2.2, 2.2);
    float rk = rEff(pk.xz), a = atan(pk.z, pk.x) / 6.2832 - uT * .0006;
    float xr = clamp((rk - uRin) / (uRout - uRin), 0., 1.);
    float d3 = .6 * np(vec2(rk * .9 + sk * 3.7, a * 17.), 17.) + .4 * np(vec2(rk * 2.3 + sk * 5.1 + 2., a * 41.), 41.);
    float al = .5 * (.5 + .7 * d3) * mix(1., smoothstep(.28, .62, d3), smoothstep(.15, .75, xr));   // 한 층이 다 가리지 않게 (뒤 층도 비친다). 바깥일수록 덩어리 사이로 뒤가 보인다
    al *= step(uRin, rk + sk * sh);                                                 // 구멍 안쪽을 읽은 층은 빼기
    vr[k] = rk + sk * sh; vq[k] = pk;
    vw[k] = T * al * (.8 + .45 * d3) * (.55 + .45 * T);     // 짙은 덩어리는 빛을 받아 밝고, 앞 덩어리 뒤에 숨은 층은 그늘진다
    ws += T * al; T *= 1. - al;
  }
  float sc = 1. / max(ws, 1e-4) * smoothstep(0., .6, 1. - T);
  for (int k = 0; k < 3; k++) vw[k] *= sc;
}
const float PXK = 1.5;
// 위쪽 고리 바깥 층: 원반 바깥 끝을 넘어 들쭉날쭉 번진 옅은 결 (고리가 너무 매끈하지 않게). 렌즈로 휜 빛(고리)에만, 가리지 않고 더하기만
const float FRINGE = .3, FR_OUT = 1.2;
vec3 fringe(float r, vec3 q, float s){
  float x = (r - uRin) / (uRout - uRin), ar = atan(q.z, q.x) / 6.2832 - uT * .0006;
  float edge = .95 + .12 * np(vec2(1.3, ar * 11.), 11.) + .08 * np(vec2(4.7, ar * 29.), 29.) + .08 * np(vec2(r * .8, ar * 53.), 53.);   // 바깥 끝이 자리마다 다르다
  float far = smoothstep(.0, .35, -dot(normalize(q.xz), normalize(uCam.xz)));   // 먼 쪽 한가운데일수록 (옆 끝에서 잘린 경계가 보이지 않게)
  float amt = smoothstep(.12, .3, gBend) * far * smoothstep(.4, .75, x) * (1. - smoothstep(edge - .25, edge, x));
  float t1 = npL(vec2(r * 1.6 + 4., ar * 9.), 9., 1.6, 1.), t2 = npL(vec2(r * 4.3 + 1., ar * 17.), 17., 4.3, 1.);
  float tex = (.2 + 1.6 * t1 * t1) * (.4 + .9 * t2);   // 줄 결이 또렷하게
  float cl = smoothstep(.35, .65, np(vec2(r * .5 + 2., ar * 7.), 7.));   // 군데군데 끊긴다
  return tone(mix(uCool, uHot, .5)) * amt * tex * (.15 + 1. * cl) * uBright * FRINGE;
}
const float RC0 = 4.5, RW0 = 1.94, BEND_LO = .2, BEND_HI = .55;
void main(){
  vec2 s = (vUv - .5) * vec2(uRes.x / uRes.y, 1.) * 2. - uCtr;
  vec3 v = normalize(uFwd + uTan * (s.x * uRight + s.y * uUp)), p = uCam, v0 = v;
  if (uNone > .5) { gl_FragColor = vec4((sky(v, .3, .997) + skyImg(v) + nearStar(v) + fieldStars(v)) * uFade, 1.); return; }   // 블랙홀 없음: 하늘만
  gPx = 2. / uRes.y * uTan * length(uCam) * PXK;   // 한 픽셀이 원반 위에서 차지하는 길이 (원반이 비스듬히 누워 반지름 방향은 더 길다 → PXK)
  vec3 hv = cross(p, v);
  // 화면에서 블랙홀 중심 기준 세로 방향 비율 (0 = 원반 띠 높이, 1 = 바로 위·아래)
  vec3 B = p - dot(p, v) * v;
  float sy = abs(B.y) / max(length(B), 1e-4);
  float h2 = dot(hv, hv);
  // 둘레 기체 빛은 그림자 앞을 탁하게 하지 않게 (그림자에 거의 닿는 빛, b < 약 6 에서는 빼기)
  float vd = mix(1., smoothstep(5.4, 6.4, sqrt(h2)), uVoid);
  vec3 col = vec3(0.);
  // 멀리서 본 빛: 반지름 120M 구 바깥은 거의 곧게 가니 구까지 한 번에 건너뛴다 (구를 비껴가면 따라가지 않는다) — 멀어질수록 대부분의 화소가 가벼워진다
  bool skip = false;
  if (length(p) > 120.) {
    float bp = -dot(p, v), d2 = dot(p, p) - bp * bp;
    if (bp < 0. || d2 > 14400.) skip = true; else p += v * (bp - sqrt(14400. - d2));
  }
  float tr = 1., rmin = 1e4, nc = 0., occ = 1., blk = 0., hz = 0., nh = 0., wg = 0., tb = 1., rq0 = 1e4;
  float sT = 0., sRm = 0., sB = 0., sN = 0., sRd = 0.; vec3 sQ = vec3(0.), sVm = vec3(0., 1., 0.), sV = vec3(0., 1., 0.), colA = vec3(0.);   // 칠할 원반 통과 자리 (루프 뒤에 칠한다)   // rq0: 원반 면을 처음 지난 반지름 (구멍 주머니를 부드럽게 칠하는 데 쓴다)   // tb: 앞 띠를 지난 뒤 남은 빛 (띠가 비치는 정도)   // wg: 원반 안쪽 구멍으로 지나 검게 칠한 빛 (호 옆구리와 띠 사이 날개)   // nh: 앞 원반 띠에 닿은 빛   // hz: 지평선에 빨려 든 빛   // blk: 검은 부분으로 끝난 빛 (지평선·원반 안쪽 구멍)
  for (int i = 0; i < 260; i++) {
    if (skip) break;
    float r = length(p);
    rmin = min(rmin, r);
    if (r < 2.03) { tr = 0.; blk = 1.; hz = 1.; break; }
    if (r > 140. && dot(p, v) > 0.) break;
    float dt = clamp(.045 * r, .012, 4.);
    v += -1.5 * h2 * p / pow(r, 5.) * dt;
    if (uGlow > 0.) {                                 // 원반 위아래로 떠 있는 뜨거운 기체: 원반 둘레가 번져 보이고 주변을 물들인다
      float rr = length(p.xz);
      float prof = smoothstep(uRin * .8, uRin * 1.4, rr) * exp(-(rr - uRin) / (uRout * .4));
      float hz = exp(-abs(p.y) / (.5 + .1 * rr));
      col += tr * vd * tone(mix(uCool, uHot, .55)) * uGlow * uBright * prof * hz * dt * .03;
    }
    if (uJet > 0.) {                                  // 제트: 원반 축을 따라 양쪽으로 뻗는 푸른 빛기둥
      float ay = abs(p.y), w = .35 + .045 * ay;
      col += tr * vd * vec3(.12, .3, 1.) * uJet * exp(-dot(p.xz, p.xz) / (w * w)) * smoothstep(8., 20., ay) * exp(-ay / 90.) * dt * .05;
    }
    if (uStream > 0.) {                               // 짝별 쪽에서 원반 가장자리로 흘러드는 기체 (별바람이 블랙홀 쪽으로 모인다)
      vec3 ab = uStrF - uStrE;
      float hh = clamp(dot(p - uStrE, ab) / dot(ab, ab), 0., 1.), along = hh * length(ab);   // along: 원반 가장자리에서 떨어진 거리 (M)
      vec3 dv = p - (uStrE + ab * hh);
      float wv = .45 + .028 * along, dn = exp(-dot(dv, dv) / (wv * wv));
      if (dn > .003) {
        float tw = .5 + n2(vec2(along * .3 + uT * .22, atan(dv.y, dv.x + 1e-4) * 1.3));   // 원반 쪽으로 흘러드는 결
        col += tr * vd * vec3(.4, .6, 1.) * uStream * dn * tw * exp(-along / 30.) * dt * .1;
      }
    }
    vec3 pn = p + v * dt;
    if (p.y * pn.y < 0.) {
      nc += 1.;
      if (nc < 1.5 || (wg > .5 && nc < 2.5)) {   // 구멍을 지난 빛은 두 번째 통과까지 본다 (띠와 아래 고리 사이 틈을 진짜 원반 상이 메운다)                                   // 원반 면을 처음 지난 곳만 본다 (두 번째 통과로 생기는 아래 고리는 그리지 않고, 화면에 따로 그린다 — 아래 참고)
        float k0 = p.y / (p.y - pn.y);
        vec3 vm = v + (-1.5 * h2 * p / pow(r, 5.)) * dt * (k0 - 1.);      // 교차 지점 쪽 속도로 다시 한 번
        vec3 q = p + normalize(vm) * length(v) * dt * k0;
        q.y = 0.;
        float rq = length(q.xz);
        if (nc < 1.5) rq0 = rq;
        bool near = dot(q.xz, uCam.xz) > 0.;
        float rd = rEff(q.xz);   // 눌러 본 반지름 — 원반 안팎과 무늬는 이것으로
        float ty = 0.;
        if (rq > uRin && rd < uRout) ty = 1.;                                              // 층 1·2: 앞 원반 띠와 렌즈로 들린 위쪽 호
        else if (uVoid > .5 && !near && rq > uRin && rd < uRout * FR_OUT) ty = 2.;          // 원반 바깥: 고리 바깥 층만
        else if (uVoid > .5 && rq <= uRin) {                                               // 층 2: 원반 안쪽 구멍으로 지나는 빛은 검게 (호와 그림자 사이 틈을 메운다)
          if (wg > .5) { tr = 0.; blk = 1.; break; }   // 두 번째도 구멍이면 검게
          wg = 1.;
        }
        if (ty > .5) { sT = ty; sQ = q; sVm = normalize(vm); sV = normalize(v); sRm = rmin; sN = near ? 1. : 0.; sRd = rd; sB = acos(clamp(dot(v0, sVm), -1., 1.)); colA = col; col = vec3(0.); }
      }
    }
    p = pn;
  }
  // 원반 빛은 한 루프에서 한꺼번에: 칠할 원반 자리(두께 층 3개 또는 1개)와 화면에 그리는 아래 고리(3개)를 목록에 적고 disk() 를 한 곳에서 부른다.
  // disk() 는 아주 큰 함수라 부르는 자리마다 컴파일러가 통째로 펼친다 — 일곱 군데에서 부르던 것을 한 군데로 (처음 컴파일 시간이 크게 준다)
  float dR[6], dL[6], dG[6], dW[6]; vec3 dQ[6], dV[6]; int dK[6]; int nD = 0;
  float sGsw = smoothstep(BEND_HI, BEND_LO, sB);   // 많이 휜 빛(고리)일수록 결이 옅어진다
  if (sT > .5 && sT < 1.5) {
    if (uVoid > .5 && uSwirl < .5) {
      float vr[3], vw[3]; vec3 vq[3];
      diskVol(sQ, sVm, vr, vq, vw);
      for (int k = 0; k < 3; k++) { dR[nD] = vr[k]; dQ[nD] = vq[k]; dV[nD] = sV; dL[nD] = 1.; dG[nD] = sGsw; dW[nD] = vw[k]; dK[nD] = 0; nD++; }
    } else { dR[nD] = sRd; dQ[nD] = sQ; dV[nD] = sV; dL[nD] = 1.; dG[nD] = sGsw; dW[nD] = 1.; dK[nD] = 0; nD++; }
  }
  float rmX = 0.;
  if (uVoid > .5) {                                   // 아래 고리 (아래 '가운데 검은 원과 층 3' 참고): 결이 흰 선 바로 바깥부터 이어진다
    float bX = sqrt(h2), LRX = RC0 - max(.3, 2. / uRes.y * uTan * length(uCam) * 6.);
    float ang = atan(B.y, dot(B, uRight));
    vec3 qr = vec3(cos(ang), 0., sin(ang));
    float rr = mix(uRin, uRout, clamp((bX - LRX) / (RW0 + RC0 - LRX), 0., 1.));
    float rsh = (np(vec2(rr * .3 + 5.3, ang / 6.2832 * 7.), 7.) - .5) * 2.4;
    rmX = smoothstep(.3, .7, np(vec2(rr * .9 + 3., ang / 6.2832 * 17.), 17.));
    float rp = mix(uRin, uRout, .08);   // 만나는 곳은 가장 뜨거운 안쪽 원반 빛 (참고 사진에서 가장 밝은 자리)
    dR[nD] = rr + rsh; dQ[nD] = qr * rr; dV[nD] = vec3(0., 1., 0.); dL[nD] = .3; dG[nD] = 0.; dW[nD] = 1.; dK[nD] = 1; nD++;   // 두 층이 덩어리로 겹친다
    dR[nD] = rr - rsh; dQ[nD] = qr * rr; dV[nD] = vec3(0., 1., 0.); dL[nD] = .3; dG[nD] = 0.; dW[nD] = 1.; dK[nD] = 2; nD++;
    dR[nD] = rp; dQ[nD] = qr * rp; dV[nD] = vec3(0., 1., 0.); dL[nD] = .6; dG[nD] = 0.; dW[nD] = 1.; dK[nD] = 3; nD++;   // 띠와 아래 고리 사이 주머니를 메울 안쪽 원반 빛 (결이 있는)
  }
  vec3 ecX = vec3(0.), rcA = vec3(0.), rcB = vec3(0.), rw = vec3(0.);
  for (int j = 0; j < nD; j++) {                      // 횟수가 실행 중에 정해져 펼쳐지지 않는다
    gSw = dG[j];
    vec3 dc = disk(dR[j], dQ[j], dV[j], dL[j]);
    if (dK[j] == 0) ecX += dc * dW[j]; else if (dK[j] == 1) rcA = dc; else if (dK[j] == 2) rcB = dc; else rw = dc;
  }
  vec3 rc = mix(rcA, rcB, rmX);   // 화면에 그린 고리는 도플러 없이 둘레 전체가 고르게 밝다
  if (sT > .5) {                                      // 적어 둔 원반 통과 자리를 칠한다 (앞 빛 colA 는 그대로, 뒤 빛 col 은 원반이 가린 만큼 o 배)
    gBend = sB;
    gSw = sGsw;
    bool near = sN > .5;
    vec3 q = sQ; float rd = sRd, o = 1.; vec3 sc = vec3(0.);
    if (sT < 1.5) {
      {
        {
          float keep = near ? smoothstep(3.15, 3.6, sRm) : 1.;   // 광자 구 곁을 스친 가시만 지운다
          sc += ecX * keep;
          if (uVoid > .5 && !near) sc += fringe(rd, q, gSw);
          float fe = uVoid > .5 ? 1. - cloud(rd, q) : smoothstep(uRout * .93, uRout, rd);   // 구름처럼 흩어진 곳은 비친다
          float dop = uVoid > .5 ? clamp(.35 + .9 * dens(rd, q), 0., 1.) * smoothstep(0., .12, (rd - uRin) / (uRout - uRin)) : 1.;
          if (near && uVoid > .5) dop = smoothstep(0., .12, (rd - uRin) / (uRout - uRin));   // 앞 띠는 거의 불투명 — 뒤 고리가 비쳐 보이지 않게   // 구름이 옅은 곳·안쪽 가장자리는 반쯤 비쳐 뒤 고리와 자연스럽게 겹친다
          if (near && uVoid > .5) { fe = 0.; dop *= smoothstep(.003, .06, dot(ecX, vec3(.3, .59, .11))); }   // 앞 띠는 자기 밝기만큼만 가린다 — 어두운 바깥 결 사이로 뒤 아래 고리가 비친다 (검은 띠로 가리지 않게)   // 검은 원·고리 앞에서는 비치지 않는다   // 앞 띠는 바깥 끝만 흩어져 비친다 (안쪽이 비치면 뒤 고리가 띠 위로 보인다)
          o = 1. - (near && uVoid > .5 ? 1. : uOp) * step(.5, keep) * (1. - fe) * dop;   // 앞 띠는 뒤 고리를 완전히 가린다
          if (near) nh = max(nh, step(.5, keep));   // (연속값으로 하면 띠 뒤로 검은 원 테두리가 비쳐 보인다)
          occ *= o;
          if (near) tb = o;   // 먼 쪽 원반은 빛이 잦아드는 바깥 끝에서 함께 옅어진다
        }
      }
    } else sc = fringe(rd, q, gSw);
    col = colA + sc + col * o; tr *= o;
  }
  vec3 dd = normalize(v);
  // 원반 안쪽 가장자리보다 블랙홀에 더 가까이 스친 빛 = 지평선과 원반 고리 사이로 보이는 하늘 → 검게 (NASA 시각화처럼). 고리 바깥은 그대로
  float inner = mix(1., smoothstep(uRin * 1.05, uRin * 1.35, rmin), uVoid);
  float bs = sqrt(h2), sk = smoothstep(10., 45., bs) * uVoid + (1. - uVoid);   // 블랙홀 곁에는 별이 드물다
  vec3 bg = vec3(0.);
  if (uSkyFade > .001) bg = inner * (sky(dd, .3, mix(.9993, .997, sk)) + skyImg(dd) + nearStar(dd) * uStarFade + fieldStars(dd) * uStarFade + gas(dd, bs) * uVoid) * uSkyFade;   // 우주 장면으로 물러나면 이 하늘은 옅어진다
  bg *= mix(1., smoothstep(.9, 1., occ), uVoid);   // 원반 뒤 별은 비치지 않게
  blk = max(blk, step(.5, tr) * (1. - inner));   // 그림자 곁을 스쳐 검게 칠한 하늘도 검은 부분
  // 가운데 검은 원과 층 3 (맨 아래) 아래 고리 — 화면(충돌 변수 b)에 그린다 (NASA 그림처럼, 사실은 아님)
  // 검은 원: 반지름 RC 안은 앞 원반 띠만 남기고 모두 검게 (위쪽 호 안쪽 가장자리가 옆에서 오므라들지 않고 완전한 원이 되게)
  // 아래 고리: 안쪽 RC, 두께는 위쪽 호의 3/5. 검은 원을 한 바퀴 두르는 맨 아래 층 — 앞 원반 띠와 위쪽 호에 가리고, 아래로는 반달, 옆구리에서는 위쪽 호와 이어진다
  float b = sqrt(h2), ra = 0., cap = hz * step(.5, occ);   // cap: 원반에 가리지 않고 지평선에 빨려 든 빛 (아래 고리는 그 위에도 그린다)
  const float RC = 4.5, RW = 1.94;   // RW: 아래 고리 두께 (위쪽 호 3.23 의 3/5)
  float cm = 0.;
  float pb = 2. / uRes.y * uTan * length(uCam);   // 화면 한 픽셀이 b 로 얼마인지
  float LR = RC - max(.3, pb * 6.);   // 흰 선: 고리에서 6px 이상 안쪽 — 흰 선과 고리 사이는 고리 빛이 차오르는 좁은 띠
  if (uVoid > .5) {
    cm = smoothstep(LR + .02, LR - .03, b) * (1. - nh);   // 검게 칠하는 건 흰 선 안쪽까지만
    col *= 1. - cm; tr *= 1. - cm; blk = max(blk, step(.5, cm));
    ra = smoothstep(LR, LR + .04, b) * mix(.4, 1., smoothstep(LR, RC, b)) * (1. - smoothstep(RC + RW - .8, RC + RW + .3, b));   // 흰 선 바로 바깥부터 고리 빛이 차오른다 (검은 틈 없이)   // 둘레 전체 — 위쪽은 호에 가리고, 옆구리 날개에서 위쪽 호와 이어진다
    bg = mix(bg, rc, ra);   // 아래 고리 빛 rc 와 안쪽 원반 빛 rw 는 위 원반 빛 루프에서 구했다
  }
  col += tr * bg;
  col = mix(col, rc, ra * max(cap, wg) * (1. - nh));   // 앞 띠를 지나온 빛에는 덧칠하지 않는다 (고리가 띠 위로 떠 보인다)
  // 띠와 아래 고리 사이 주머니(구멍을 지난 빛): 하얗게 타는 빛으로 채운다 (참고 사진처럼 만나는 곳이 가장 밝다).
  // 경계가 칼처럼 끊기지 않게 고리 쪽에서부터 서서히 차오르고, 안쪽 원반 결(rw)로 살짝 얼룩을 남긴다
  float pm = smoothstep(uRin * 1.6, uRin * .95, rq0) * mix(1., tb, nh) * smoothstep(RC, RC + RW * .35, b) * uVoid;   // 띠 안쪽 가장자리(반투명)도 비치는 만큼 흰빛이 보인다
  vec3 hot = mix(vec3(1., .95, .9) * 4., rw * 2.2, .12);   // 만나는 곳은 하얗게 타오른다 (번짐까지 희게)   // 안쪽 원반 결이 살짝 남은 흰빛
  col = mix(col, max(col, hot), pm);
  // 광자 고리: 검은 원 안에서 그림자를 두르는 가는 흰 원 (위아래 같은 반지름, 튀어나온 곳 없이)
  float lwid = max(1. / 280., pb * .8);             // 픽셀보다 얇아지면 폭은 픽셀로 두고 밝기를 낮춘다 (점선처럼 끊기지 않게)
  float an = atan(B.y, dot(B, uRight)) / 6.2832, tt = uT * .01;
  float lv = np(vec2(tt + 3.1, an * 9.), 9.), lv2 = np(vec2(tt * 1.7 + 8.4, an * 23.), 23.);
  float lw = lwid * (.6 + 1.3 * lv * lv + .5 * lv2);                 // 자리마다 굵기가 다르다 (사진처럼 고르지 않게)
  float lp = exp(-abs(b - LR) / lw) / (lwid * 280.) * (.45 + .8 * lv + .35 * lv2);
  lp += smoothstep(LR, LR - .05, b) * exp(-max(LR - b, 0.) / (.22 + .25 * lv)) * (.05 + .08 * lv2) * uVoid;   // 안쪽으로 스며드는 옅은 빛 번짐
  float dk = max(blk, step(.5, tr));   // 이 자리에 원반이 그려지지 않았다
  col += dk * vec3(1., .96, .9) * lp * 2.2 * sqrt(uBright) * uVoid;   // 원반 있는 블랙홀만
  float ins = smoothstep(LR, LR - .06, b) * uVoid;
  gl_FragColor = vec4(col * uFade, 1. - ins + ins * nh * .5);   // 알파: 바깥 1, 검은 원 0, 검은 원을 덮은 앞 띠 .5 (번짐 단계에서 띠 둘레만 원 안으로 번지게)   // 알파: 흰 선 안쪽만 번짐을 막는다   // 알파: 고리 안쪽 (빛 번짐이 덮지 않게 — 흰 선과 고리 사이 틈이 회색으로 뜨지 않게)
}`;

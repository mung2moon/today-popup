// Satellite: 우주 배경 위를 지나는 탐사선. 배경만 쓰는 테마 (기능은 나중에 배경에 맞춰 더한다).
// - 탐사선은 그리지 않는다: NASA 3D Resources 의 공개 모델(카시니·허블·보이저·제임스 웹·파커·ISS, models/*.glb, Draco 압축)을 그대로 띄운다
// - 배경은 넷 (설정에서 고른다): 토성 고리(실제 반지름대로 셰이더), 블랙홀(NASA SVS 시각화 사진), 중성자별(찬드라 그림), 지구(NASA 블루 마블 지도를 입힌 공)
//   고리 알갱이는 케플러 속도로 돌고, 사진은 몇 분에 걸쳐 아주 천천히 다가가고 돌고, 지구는 약 25분에 한 바퀴 돈다
// - 마지막에 필름처럼: 톤 곡선, 주변부 어둡게, 매 장면 바뀌는 그레인. 24fps 로 묶고 가려지면 멈춘다
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { DRACOLoader } from './vendor/three/DRACOLoader.js';

const root = document.documentElement;
const host = document.querySelector('.scene.satellite');
const q = new URLSearchParams(location.search);
const active = () => root.dataset.theme === 'satellite';
const T0 = +(q.get('t') || 0);                    // 미리보기: 시작 시각(초)을 건너뛴다
const FPS = 24;
// 원반 결: 기본은 소용돌이 구름(로그 반지름 fbm + 20초 교대, 2026-11-29 채택). 주소에 disk=old 를 붙이면 예전 줄기 결 + 두께 층(diskVol)
const SWIRL = new URLSearchParams(location.search).get('disk') === 'old' ? 0 : 1;
const GLOW = 1.3;   // 블랙홀 빛 번짐 세기
const HALF = 1;   // 무거운 배경(블랙홀)을 그리는 해상도 비율 — 반(.5)이면 가장자리가 뭉개져 올렸다

// 1 = 1000 km. 고리 무늬가 화면에서 흐르는 빠르기 (실제보다 약 15배: 1440px 화면에서 초당 5px 남짓)
const FLOW = 0.22;

// --- 고리 (토성 중심이 원점, 고리면 z=0) --------------------------------------------------

const RING_FS = /* glsl */`
varying vec2 vP;
uniform float uT, uSpoke;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n1(float x, float s){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(h12(vec2(i, s)), h12(vec2(i+1., s)), f); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
// 화면 한 칸보다 가는 결은 빼고 더한다 (멀리서 자글자글 끓지 않게). w: 한 픽셀이 덮는 반지름 폭
float lets(float r, float w, float f0, float k, float s){
  float a = .5, f = f0, t = 0.;
  for (int i = 0; i < 8; i++) { t += a * (n1(r*f, s + float(i)*7.1) - .5) * (1. - smoothstep(.25, .7, w*f)); f *= 2.17; a *= k; }
  return t;
}
float box(float r, float a, float b, float w){ return clamp((r-a)/w + .5, 0., 1.) * clamp((b-r)/w + .5, 0., 1.); }
float gap(float r, float c, float hw, float w){ return clamp((abs(r-c) - hw)/w + .5, 0., 1.); }

void main(){
  float r = length(vP), w = max(fwidth(r), 1e-4), th = atan(vP.y, vP.x);
  float we = max(w, .04);
  float C = box(r, 74.66, 92., we), B = box(r, 92., 117.58, we), D = box(r, 117.58, 122.17, we), A = box(r, 122.17, 136.77, we);
  float fz = (r - 140.22) / max(.06, w);          // pow() 는 음수 밑에서 NaN 이라 제곱으로
  float F = exp(-fz*fz) * min(1., .06/w);

  // 알갱이 덩어리: 반지름 쪽으로 짧고 도는 쪽으로 긴 결. 안쪽일수록 빨리 흐른다 (v ∝ r^-1/2)
  float s = th * r - ${FLOW.toFixed(4)} * sqrt(120./r) * uT;
  float clump = n2(vec2(r*6.3, s*.045)) * .6 + n2(vec2(r*17., s*.16)) * .4;
  float fine = lets(r, w, .7, .66, 1.);         // 수백~수십 km 고리결
  float wide = lets(r, w, .09, .55, 9.);        // 수천 km 띠
  // 광학 깊이 (실측 대략값: C 0.1, B 1~5, 간극 0.1, A 0.5)
  float tauB = mix(.7, 1.4, smoothstep(92., 99., r));
  tauB = mix(tauB, 2.6, smoothstep(99., 100., r)); tauB = mix(tauB, 4., smoothstep(104.5, 105.5, r)); tauB = mix(tauB, 1.9, smoothstep(109.5, 111., r));
  float tauA = mix(.75, .5, smoothstep(126., 131., r)) * gap(r, 133.59, .16, w) * gap(r, 136.53, .02, w);
  float tauC = .08 + .1 * smoothstep(84., 90., r) + .18 * step(.62, n1(r*.9, 3.));
  float tauD = .05 + .22 * max(0., lets(r, w, 1.6, .6, 5.)) + .1 * box(r, 120.9, 121.4, we);
  float tau = C*tauC + B*tauB*exp(fine*2.4 + wide*1.2) + D*tauD + A*tauA*exp(fine*1.6 + wide*.8) + F*.5;
  tau *= 1. + (B + A) * .2 * (clump - .5);
  // 바퀴살: B 고리 가운데에 자기장과 함께 도는 옅은 어두운 쐐기
  float sp = smoothstep(.6, .9, n2(vec2((th - uSpoke) * 140., r*.11))) * smoothstep(101., 105., r) * (1. - smoothstep(110., 114., r)) * .5;
  float alpha = 1. - exp(-tau / .8);

  // 색: 안쪽 B 는 짙은 주황, 바깥 B·A 는 노랑에 가까운 주황. 간극은 청록이 감도는 어둠
  // 밝은 결은 노랑, 어두운 결은 짙은 주황·갈색으로 번갈아 (사진처럼 띠가 또렷하게)
  vec3 rust = vec3(.55, .17, .04), orange = vec3(.95, .38, .08), amber = vec3(1., .62, .2), pale = vec3(1., .8, .45);
  float br = clamp(.5 + fine*2.2 + wide*1.6 + (clump - .5)*.25, 0., 1.);
  br = mix(br, .5 + (br - .5)*.6, A);
  vec3 col = mix(rust, orange, smoothstep(0., .45, br));
  col = mix(col, amber, smoothstep(.4, .75, br));
  col = mix(col, pale, smoothstep(.75, 1., br) * (.4 + .4*smoothstep(100., 115., r)));
  col = mix(col, vec3(.4, .3, .22), C);
  vec3 lit = col * alpha * (1. - .35*sp*B) * (B + A + C + F);
  lit += D * vec3(.022, .062, .068) * (.45 + 3.5 * max(0., lets(r, w, 1.6, .6, 5.)));   // 간극: 청록이 감도는 어둠과 가는 고리 몇 줄
  gl_FragColor = vec4(lit * .62, 1.);
}`;
const RING_VS = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// --- 탐사선 둘레 빛 (반사용 환경): 배경마다 빛나는 쪽(uN)과 색이 다르다. 해는 uSun 쪽에 -----------------

const ENV_FS = /* glsl */`
varying vec3 vD;
uniform vec3 uN, uSun, uCol, uSunC;
uniform float uSpread;
void main(){
  vec3 d = normalize(vD);
  float side = dot(d, uN);
  float band = .55 + .45 * sin(dot(d, vec3(9., 4., 13.)));
  vec3 c = uCol * smoothstep(uSpread, uSpread + .3, side) * band;
  c += uSunC * 60. * smoothstep(.9985, .9995, dot(d, uSun));
  c += vec3(.02, .018, .016);
  gl_FragColor = vec4(c, 1.);
}`;
const ENV_VS = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// --- 사진 배경 (블랙홀·중성자별): 화면 전체에 깔고 몇 분에 걸쳐 아주 천천히 다가가고 돈다 ------------------

const STARS = /* glsl */`
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// 화면 좌표(높이 1) 위의 드문 별. 사진 속 검은 곳에만 보이게 더한다
float stars(vec2 s, float px){
  vec2 p = s * 420., g = floor(p), f = fract(p) - .5;
  float h = h12(g);
  vec2 o = vec2(h12(g + 3.1), h12(g + 7.7)) - .5;
  float r = length(f - o * .7);
  return step(.992, h) * smoothstep(.09, .0, r) * (.25 + .75 * h12(g + 1.3));
}`;
const IMG_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tImg;
uniform vec2 uRes;
uniform float uImgA, uT, uMode, uReady;
${STARS}
void main(){
  float sa = uRes.x / uRes.y;
  vec2 s = (vUv - .5) * vec2(sa, 1.);
  vec3 c = vec3(0.);
  vec3 img = vec3(0.);
  if (uMode < .5) {
    // 블랙홀: 화면을 덮게 깔고 4~5분 주기로 4% 남짓 다가갔다 물러나며 아주 조금 기운다
    float z = 1.05 + .035 * sin(uT / 170.), a = .012 * sin(uT / 230.);
    vec2 p = mat2(cos(a), -sin(a), sin(a), cos(a)) * s / z + vec2(.015 * sin(uT / 140.), .01 * sin(uT / 190.));
    vec2 uv = uImgA > sa ? vec2(p.x / uImgA, p.y) : vec2(p.x / sa, p.y * uImgA / sa);
    uv += .5;
    img = texture2D(tImg, uv).rgb * step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
  } else {
    // 중성자별: 화면 왼쪽에 놓고 둘레(그림의 갈색 바탕)는 둥글게 지운다. 10분에 한 바퀴 돌고, 12초 주기로 아주 옅게 숨 쉰다
    vec2 ctr = vec2(-.26 * sa, .04);
    float size = .92, a = uT * 6.2832 / 600.;
    vec2 p = (s - ctr) / size;
    p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
    vec2 uv = p + .5;
    float m = 1. - smoothstep(.3, .49, length(p));
    img = texture2D(tImg, uv).rgb * m * (1. + .06 * sin(uT * .52));
  }
  float dark = 1. - smoothstep(.02, .12, dot(img, vec3(.3, .59, .11)));
  c = img * ${'${EXPO}'} + vec3(.8, .85, 1.) * stars(s, 1.) * dark * .55;
  gl_FragColor = vec4(c * uReady, 1.);
}`;
const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, .9999, 1.); }';

// --- 지구: NASA 블루 마블 지도를 공에 입혀 왼쪽 아래에 크게. 약 25분에 한 바퀴, 해 쪽만 밝고 가장자리에 대기 ------------

const EARTH_VS = 'varying vec3 vN, vV; varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vV = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }';
const EARTH_FS = /* glsl */`
varying vec3 vN, vV; varying vec2 vUv;
uniform sampler2D tMap; uniform vec3 uSun; uniform float uReady;
void main(){
  vec3 n = normalize(vN), v = normalize(vV);
  float d = dot(n, uSun);
  vec3 alb = texture2D(tMap, vUv).rgb;
  vec3 c = alb * (max(d, 0.) * 1.5 + .012);
  vec3 h = normalize(uSun + v);                               // 바다에 비친 해
  float sea = smoothstep(.12, .02, alb.g - alb.b * .6);
  c += vec3(1., .9, .75) * pow(max(dot(n, h), 0.), 60.) * sea * .5 * step(0., d);
  float rim = pow(1. - max(dot(n, v), 0.), 2.6);
  c += vec3(.22, .45, 1.) * rim * (.12 + 1.1 * smoothstep(-.25, .45, d));
  gl_FragColor = vec4(c * uReady, 1.);
}`;
const SKY_FS = /* glsl */`
varying vec2 vUv; uniform vec2 uRes;
${STARS}
void main(){ vec2 s = (vUv - .5) * vec2(uRes.x / uRes.y, 1.); gl_FragColor = vec4(vec3(.8, .85, 1.) * stars(s, 1.) * .55, 1.); }`;

// --- 블랙홀: 사진 대신 빛이 휘는 길을 직접 따라가 그린다 (슈바르츠실트, 질량 M=1, 사건의 지평선 r=2) ---------------
// 화면 한 점마다 빛을 거꾸로 쏘아 휘는 길을 적분하고, 적도면의 강착 원반을 지날 때마다 원반 빛을 더한다.
// 원반: 안쪽이 뜨겁고(T ∝ r^-3/4), 다가오는 쪽은 도플러로 밝고 푸르게, 멀어지는 쪽은 어둡고 붉게. 케플러 속도로 소용돌이친다
// 무거워서 낮춘 해상도(HALF)로 그린 뒤 늘린다

// 알려진 블랙홀. size: 같은 거리 막대에서 화면에 보이는 크기, rin/rout: 원반 안·바깥 반지름(M), hot/cool: 원반 뜨거운·식은 색
const HOLES = {
  // M87*: 65억 태양질량. 거대 타원은하 한가운데 — 누런 별빛 안개와 먼 은하들, 그리고 실제로 유명한 푸른 제트
  m87: { size: 1, rin: 6, rout: 25, hot: [1, .36, .1], cool: [.26, .09, .03], bright: 1.35, op: 1, glow: .01,
    sky: { gain: .05, tilt: 0, floor: .02, tint: 0 }, jet: 0 },
  // 가이아 BH1: 9.6 태양질량, 잠든 블랙홀 — 원반이 거의 없고 뒤의 별빛만 휜다. 지구에서 보는 은하수와 같은 하늘 + 해 같은 짝별 (Gaia BH1 A)
  gaia1: { size: .6, rin: 6, rout: 11, hot: [1, .6, .3], cool: [.6, .15, .05], bright: 0, op: 0,
    sky: { gain: .4, tilt: .55 }, star: { dir: [-.32, -.06, -1], col: [1, .9, .74], size: .02, glow: 1.2 } },
};
const BH_FS = /* glsl */`
varying vec2 vUv;
uniform vec2 uRes;
uniform float uT, uTan;
uniform vec3 uCam, uFwd, uRight, uUp;
uniform vec2 uCtr;
uniform float uRin, uRout, uBright, uOp;
uniform vec3 uHot, uCool;
uniform float uSwirl;
uniform sampler2D tSky, tSkyHi;
uniform float uSkyGain, uTilt, uStarSize, uStarGlow, uJet, uHi, uFloor, uTint, uGlow, uVoid;
uniform vec3 uStarDir, uStarCol;
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
vec3 sky(vec3 d){
  vec3 p = d * 230., g = floor(p), f = fract(p) - .5;
  float h = h13(g);
  return vec3(.8, .86, 1.) * step(.998, h) * smoothstep(.5, .05, length(f)) * (.2 + .5 * h13(g + 2.));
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
  float a = acos(clamp(dot(d, uStarDir), -1., 1.));
  return uStarCol * (smoothstep(uStarSize, uStarSize * .5, a) * 2.6 + uStarGlow * (.5 * exp(-a / (uStarSize * 1.6)) + .05 * exp(-a / (uStarSize * 9.))));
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
  float I = prof * (.12 + 1.9 * pow(n, ex) * mix(1., .75, uSwirl * gSw) + 1.2 * fil) * pow(g, 1.6) * uBright * .42;   // 어두운 줄은 거의 검게, 밝은 줄은 노랗게까지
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
  return res;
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
vec3 diskVol(vec3 q, vec3 u, vec3 vd, float L){
  float r0 = length(q.xz), H = .15 + .035 * r0, uy = max(abs(u.y), .04);
  float a0 = atan(q.z, q.x) / 6.2832 - uT * .0006;
  float sh = (np(vec2(r0 * .3 + 5.3, a0 * 7.), 7.) - .5) * 3.2 * smoothstep(.1, .4, (r0 - uRin) / (uRout - uRin));   // 층마다 결이 어긋나는 양 (±1.6M, 안쪽 가장자리는 어긋나지 않게 — 구멍 안을 읽어 어두워진다)
  vec3 acc = vec3(0.); float T = 1., ws = 0.;
  for (int k = 0; k < 3; k++) {
    float sk = float(k) - 1.;                                        // -1 (앞) .. 1 (뒤)
    vec3 pk = q + u * clamp(sk * H / uy, -2.2, 2.2);
    float rk = rEff(pk.xz), a = atan(pk.z, pk.x) / 6.2832 - uT * .0006;
    float xr = clamp((rk - uRin) / (uRout - uRin), 0., 1.);
    float d3 = .6 * np(vec2(rk * .9 + sk * 3.7, a * 17.), 17.) + .4 * np(vec2(rk * 2.3 + sk * 5.1 + 2., a * 41.), 41.);
    float al = .5 * (.5 + .7 * d3) * mix(1., smoothstep(.28, .62, d3), smoothstep(.15, .75, xr));   // 한 층이 다 가리지 않게 (뒤 층도 비친다). 바깥일수록 덩어리 사이로 뒤가 보인다
    al *= step(uRin, rk + sk * sh);                                                 // 구멍 안쪽을 읽은 층은 빼기
    vec3 c = disk(rk + sk * sh, pk, vd, L) * (.8 + .45 * d3) * (.55 + .45 * T);     // 짙은 덩어리는 빛을 받아 밝고, 앞 덩어리 뒤에 숨은 층은 그늘진다
    acc += T * al * c; ws += T * al; T *= 1. - al;
  }
  return acc / max(ws, 1e-4) * smoothstep(0., .6, 1. - T);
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
  return mix(uCool, uHot, .5) * amt * tex * (.15 + 1. * cl) * uBright * FRINGE;
}
const float RC0 = 4.5, RW0 = 1.94, BEND_LO = .2, BEND_HI = .55;
void main(){
  vec2 s = (vUv - .5) * vec2(uRes.x / uRes.y, 1.) * 2. - uCtr;
  vec3 v = normalize(uFwd + uTan * (s.x * uRight + s.y * uUp)), p = uCam, v0 = v;
  gPx = 2. / uRes.y * uTan * length(uCam) * PXK;   // 한 픽셀이 원반 위에서 차지하는 길이 (원반이 비스듬히 누워 반지름 방향은 더 길다 → PXK)
  vec3 hv = cross(p, v);
  // 화면에서 블랙홀 중심 기준 세로 방향 비율 (0 = 원반 띠 높이, 1 = 바로 위·아래)
  vec3 B = p - dot(p, v) * v;
  float sy = abs(B.y) / max(length(B), 1e-4);
  float h2 = dot(hv, hv);
  // 둘레 기체 빛은 그림자 앞을 탁하게 하지 않게 (그림자에 거의 닿는 빛, b < 약 6 에서는 빼기)
  float vd = mix(1., smoothstep(5.4, 6.4, sqrt(h2)), uVoid);
  vec3 col = vec3(0.);
  float tr = 1., rmin = 1e4, nc = 0., occ = 1., blk = 0., hz = 0., nh = 0., wg = 0., tb = 1., rq0 = 1e4;   // rq0: 원반 면을 처음 지난 반지름 (구멍 주머니를 부드럽게 칠하는 데 쓴다)   // tb: 앞 띠를 지난 뒤 남은 빛 (띠가 비치는 정도)   // wg: 원반 안쪽 구멍으로 지나 검게 칠한 빛 (호 옆구리와 띠 사이 날개)   // nh: 앞 원반 띠에 닿은 빛   // hz: 지평선에 빨려 든 빛   // blk: 검은 부분으로 끝난 빛 (지평선·원반 안쪽 구멍)
  for (int i = 0; i < 260; i++) {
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
      col += tr * vd * mix(uCool, uHot, .55) * uGlow * uBright * prof * hz * dt * .03;
    }
    if (uJet > 0.) {                                  // 제트: 원반 축을 따라 양쪽으로 뻗는 푸른 빛기둥
      float ay = abs(p.y), w = .35 + .045 * ay;
      col += tr * vd * vec3(.12, .3, 1.) * uJet * exp(-dot(p.xz, p.xz) / (w * w)) * smoothstep(8., 20., ay) * exp(-ay / 90.) * dt * .05;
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
        gBend = acos(clamp(dot(v0, normalize(vm)), -1., 1.));
        gSw = smoothstep(BEND_HI, BEND_LO, gBend);   // 많이 휜 빛(고리)일수록 결이 옅어진다
        bool near = dot(q.xz, uCam.xz) > 0.;
        float rd = rEff(q.xz);   // 눌러 본 반지름 — 원반 안팎과 무늬는 이것으로
        if (rq > uRin && rd < uRout) {                  // 층 1·2: 앞 원반 띠와 렌즈로 들린 위쪽 호
          float keep = near ? smoothstep(3.15, 3.6, rmin) : 1.;   // 광자 구 곁을 스친 가시만 지운다
          vec3 ec = uVoid > .5 && uSwirl < .5 ? diskVol(q, normalize(vm), normalize(v), 1.) : disk(rd, q, normalize(v), 1.);
          col += tr * ec * keep;
          if (uVoid > .5 && !near) col += tr * fringe(rd, q, gSw);
          float fe = uVoid > .5 ? 1. - cloud(rd, q) : smoothstep(uRout * .93, uRout, rd);   // 구름처럼 흩어진 곳은 비친다
          float dop = uVoid > .5 ? clamp(.35 + .9 * dens(rd, q), 0., 1.) * smoothstep(0., .12, (rd - uRin) / (uRout - uRin)) : 1.;
          if (near && uVoid > .5) dop = smoothstep(0., .12, (rd - uRin) / (uRout - uRin));   // 앞 띠는 거의 불투명 — 뒤 고리가 비쳐 보이지 않게   // 구름이 옅은 곳·안쪽 가장자리는 반쯤 비쳐 뒤 고리와 자연스럽게 겹친다
          if (near && uVoid > .5) { fe = 0.; dop *= smoothstep(.003, .06, dot(ec, vec3(.3, .59, .11))); }   // 앞 띠는 자기 밝기만큼만 가린다 — 어두운 바깥 결 사이로 뒤 아래 고리가 비친다 (검은 띠로 가리지 않게)   // 검은 원·고리 앞에서는 비치지 않는다   // 앞 띠는 바깥 끝만 흩어져 비친다 (안쪽이 비치면 뒤 고리가 띠 위로 보인다)
          float o = 1. - (near && uVoid > .5 ? 1. : uOp) * step(.5, keep) * (1. - fe) * dop;   // 앞 띠는 뒤 고리를 완전히 가린다
          if (near) nh = max(nh, step(.5, keep));   // (연속값으로 하면 띠 뒤로 검은 원 테두리가 비쳐 보인다)
          tr *= o; occ *= o;
          if (near) tb = tr;   // 먼 쪽 원반은 빛이 잦아드는 바깥 끝에서 함께 옅어진다
        } else if (uVoid > .5 && !near && rq > uRin && rd < uRout * FR_OUT) {   // 원반 바깥: 고리 바깥 층만
          col += tr * fringe(rd, q, gSw);
        } else if (uVoid > .5 && rq <= uRin) {          // 층 2: 원반 안쪽 구멍으로 지나는 빛은 검게 (호와 그림자 사이 틈을 메운다)
          if (wg > .5) { tr = 0.; blk = 1.; break; }   // 두 번째도 구멍이면 검게
          wg = 1.;
        }
      }
    }
    p = pn;
  }
  vec3 dd = normalize(v);
  // 원반 안쪽 가장자리보다 블랙홀에 더 가까이 스친 빛 = 지평선과 원반 고리 사이로 보이는 하늘 → 검게 (NASA 시각화처럼). 고리 바깥은 그대로
  float inner = mix(1., smoothstep(uRin * 1.05, uRin * 1.35, rmin), uVoid);
  vec3 bg = inner * (sky(dd) + skyImg(dd) + nearStar(dd));
  bg *= mix(1., smoothstep(.9, 1., occ), uVoid);   // 원반 뒤 별은 비치지 않게
  blk = max(blk, step(.5, tr) * (1. - inner));   // 그림자 곁을 스쳐 검게 칠한 하늘도 검은 부분
  // 가운데 검은 원과 층 3 (맨 아래) 아래 고리 — 화면(충돌 변수 b)에 그린다 (NASA 그림처럼, 사실은 아님)
  // 검은 원: 반지름 RC 안은 앞 원반 띠만 남기고 모두 검게 (위쪽 호 안쪽 가장자리가 옆에서 오므라들지 않고 완전한 원이 되게)
  // 아래 고리: 안쪽 RC, 두께는 위쪽 호의 3/5. 검은 원을 한 바퀴 두르는 맨 아래 층 — 앞 원반 띠와 위쪽 호에 가리고, 아래로는 반달, 옆구리에서는 위쪽 호와 이어진다
  float b = sqrt(h2), ra = 0., cap = hz * step(.5, occ);   // cap: 원반에 가리지 않고 지평선에 빨려 든 빛 (아래 고리는 그 위에도 그린다)
  const float RC = 4.5, RW = 1.94;   // RW: 아래 고리 두께 (위쪽 호 3.23 의 3/5)
  vec3 rc = vec3(0.), rw = vec3(0.);
  float cm = 0.;
  float pb = 2. / uRes.y * uTan * length(uCam);   // 화면 한 픽셀이 b 로 얼마인지
  float LR = RC - max(.3, pb * 6.);   // 흰 선: 고리에서 6px 이상 안쪽 — 흰 선과 고리 사이는 고리 빛이 차오르는 좁은 띠
  if (uVoid > .5) {
    cm = smoothstep(LR + .02, LR - .03, b) * (1. - nh);   // 검게 칠하는 건 흰 선 안쪽까지만
    col *= 1. - cm; tr *= 1. - cm; blk = max(blk, step(.5, cm));
    ra = smoothstep(LR, LR + .04, b) * mix(.4, 1., smoothstep(LR, RC, b)) * (1. - smoothstep(RC + RW - .8, RC + RW + .3, b));   // 흰 선 바로 바깥부터 고리 빛이 차오른다 (검은 틈 없이)   // 둘레 전체 — 위쪽은 호에 가리고, 옆구리 날개에서 위쪽 호와 이어진다
    float ang = atan(B.y, dot(B, uRight));
    vec3 qr = vec3(cos(ang), 0., sin(ang));
    float rr = mix(uRin, uRout, clamp((b - LR) / (RW + RC - LR), 0., 1.));   // 고리 결이 흰 선 바로 바깥부터 이어진다
    float rsh = (np(vec2(rr * .3 + 5.3, ang / 6.2832 * 7.), 7.) - .5) * 2.4, rm = smoothstep(.3, .7, np(vec2(rr * .9 + 3., ang / 6.2832 * 17.), 17.));
    gSw = 0.;
    rc = mix(disk(rr + rsh, qr * rr, vec3(0., 1., 0.), .3), disk(rr - rsh, qr * rr, vec3(0., 1., 0.), .3), rm);   // 화면에 그린 고리는 도플러 없이 둘레 전체가 고르게 밝다   // 두 층이 덩어리로 겹친다
    float rp = mix(uRin, uRout, .08);   // 만나는 곳은 가장 뜨거운 안쪽 원반 빛 (참고 사진에서 가장 밝은 자리)
    rw = disk(rp, qr * rp, vec3(0., 1., 0.), .6);   // 띠와 아래 고리 사이 주머니를 메울 안쪽 원반 빛 (결이 있는)
    bg = mix(bg, rc, ra);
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
  gl_FragColor = vec4(col, 1. - ins + ins * nh * .5);   // 알파: 바깥 1, 검은 원 0, 검은 원을 덮은 앞 띠 .5 (번짐 단계에서 띠 둘레만 원 안으로 번지게)   // 알파: 흰 선 안쪽만 번짐을 막는다   // 알파: 고리 안쪽 (빛 번짐이 덮지 않게 — 흰 선과 고리 사이 틈이 회색으로 뜨지 않게)
}`;
// 늘려 붙이기 + 빛 번짐: 밝은 곳만 골라 작게 줄여 가로·세로로 흐린 것(tGlow)을 더한다 — 밝은 원반 둘레가 은은하게 빛난다
const COPY_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc, tGlow, tHaze;
uniform float uGlowA;
const float HAZE = .45;   // 넓고 옅은 번짐 세기 (참고 사진처럼 블랙홀 둘레 하늘이 뿌옇게 밝다)
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  if (uGlowA > 0.) {
    vec4 g = texture2D(tGlow, vUv);
    float m = max(smoothstep(0., .45, texture2D(tSrc, vUv).a), smoothstep(.04, .35, g.a));   // 바깥·띠는 번지고, 검은 원 안은 띠 둘레만 번진다 (위쪽 가장자리는 그대로 검게)
    c += texture2D(tHaze, vUv).rgb * vec3(1., .5, .25) * uGlowA * HAZE * mix(.25, 1., m);   // 검은 원 안도 옅게 덮인다 (사진처럼 그림자도 살짝 뿌옇다)
    c += g.rgb * mix(vec3(1., .66, .4), vec3(1., .92, .8), smoothstep(.2, 1.2, dot(g.rgb, vec3(.3, .59, .11)))) * uGlowA * m;   // 센 번짐은 흰빛 (흰 곳이 하얗게 빛나 보이게)
  }
  gl_FragColor = vec4(c, 1.);
}`;
// 한 방향 가우스 흐림 (uTh > 0 이면 그보다 밝은 곳만 — 별·하늘 얼룩은 번지지 않게)
const BLUR_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uDir;
uniform float uTh;
// 알파: 첫 단계(uTh > 0)에서는 '검은 원을 덮은 앞 띠'(.5) 표시만 골라 함께 흐린다 → 띠 둘레에서 번짐이 원 안으로 들어가도 되는 정도
vec4 tap(vec2 o){ vec4 c = texture2D(tSrc, vUv + o);
  return uTh > 0. ? vec4(max(c.rgb - uTh, 0.), smoothstep(.12, 0., abs(c.a - .5))) : c; }
void main(){
  vec4 c = tap(vec2(0.)) * .2;
  c += (tap(uDir) + tap(-uDir)) * .175;
  c += (tap(uDir * 2.) + tap(-uDir * 2.)) * .12;
  c += (tap(uDir * 3.) + tap(-uDir * 3.)) * .065;
  c += (tap(uDir * 4.) + tap(-uDir * 4.)) * .04;
  gl_FragColor = c;
}`;

// --- 필름: 톤 곡선, 주변부, 그레인 --------------------------------------------------------

const POST_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uRes;
uniform float uSeed, uPx, uExpo, uBlur, uHue;
uniform vec2 uBlurC;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x + .03)) / (x*(2.43*x + .59) + .14), 0., 1.); }
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  if (uBlur > .002) {                                // 속도감: 블랙홀 중심에서 퍼지는 방사형 흐림 (가장자리일수록 길게)
    // 짧게(중심까지 거리의 최대 30%), 촘촘하게, 픽셀마다 시작점을 흔들어 겹친 자국 대신 매끈한 줄로
    vec2 dv = (vUv - uBlurC) * uBlur * .3 / 16.;
    float j = h12(gl_FragCoord.xy + uSeed);
    vec3 acc = vec3(0.);
    for (int i = 0; i < 16; i++) acc += texture2D(tSrc, vUv - dv * (float(i) + j)).rgb;
    c = acc / 16.;
  }
  // 번짐: 밝은 곳 둘레가 살짝 붉게 번진다 (필름 할레이션)
  vec2 o = 2.5 / uRes;
  vec3 g = texture2D(tSrc, vUv + vec2(o.x, 0.)).rgb + texture2D(tSrc, vUv - vec2(o.x, 0.)).rgb
         + texture2D(tSrc, vUv + vec2(0., o.y)).rgb + texture2D(tSrc, vUv - vec2(0., o.y)).rgb;
  c += max(g * .25 - .6, 0.) * vec3(.5, .18, .06);
  c *= uExpo;
  float Lc = dot(c, vec3(.2126, .7152, .0722));
  float Mc = max(c.r, max(c.g, c.b));
  c = mix(aces(c), c * aces(vec3(Mc)).r / max(Mc, 1e-5), uHue);   // 블랙홀: 가장 센 채널 기준으로 눌러 빨강·주황이 노랗게 바래거나 잘리지 않게
  float Lt = dot(c, vec3(.2126, .7152, .0722));
  c = mix(c, vec3(max(c.r, max(c.g, c.b))), smoothstep(.35, .75, Lt) * uHue * .9);   // 밝기 기준 — 진한 주황은 남기고 크림만 하얗게   // 블랙홀: 가장 밝은 곳은 하얗게 타오른다
  c = pow(c, mix(vec3(.9, .96, 1.04), vec3(1.), uHue));   // 그림자는 붉게, 밝은 데는 노랗게 (블랙홀은 색을 그대로)
  c = pow(c, vec3(1. / 2.2));
  vec2 v = vUv - .5; v.x *= uRes.x / uRes.y;
  c *= 1. - .6 * smoothstep(.3, 1.1, length(v));
  c += vec3(7., 6., 5.) / 255. * uHue * (1. - smoothstep(0., .08, dot(c, vec3(.3, .59, .11))));   // 블랙홀 하늘: 완전 검정 대신 아주 짙은 갈색 (참고 사진 색)
  // 그레인: 한 화소 알갱이 + 조금 더 굵은 덩어리, 장면마다 새로. 중간 밝기에서 가장 세다
  vec2 p = gl_FragCoord.xy / uPx + uSeed * vec2(131.7, 71.3);
  float gr = (h12(p) - .5) * 1.2 + (n2(p * .55) - .5) * .6 + (h12(p * 1.7 + 17.) - .5) * .5;
  float l = dot(c, vec3(.3, .59, .11));
  c += gr * (.028 + .034 * (1. - abs(l * 2. - 1.))) * mix(1., .4, uHue) * vec3(1., .97, .93);   // 처음(.075+.09)은 너무 거칠다는 말씀에 약 40% 로
  c = c * mix(.95, .985, uHue) + vec3(.03, .024, .02) * (1. - uHue);   // 필름 바탕: 검정이 아주 살짝 뜬다 (블랙홀은 거의 검정)
  gl_FragColor = vec4(c, 1.);
}`;
const POST_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// --- 고를 수 있는 것 (설정 Satellite 꾸미기: looks.satellite.bg·craft. 미리보기는 ?bg=&craft=) ------------------

// 탐사선: 모두 NASA 3D Resources 의 공개 모델 (models/SOURCES.txt)
const CRAFTS = { cassini: 'cassini', hubble: 'hubble', voyager: 'voyager', webb: 'webb', parker: 'parker', iss: 'iss' };
// 기체별 크기 보정 (보이저는 긴 자력계 막대 때문에 몸체가 너무 작아진다)
const GROW = { voyager: 1.35 };
// 배경마다: 탐사선 자리(pos: 화면 비율 좌표 -1~1, k: 탐사선을 감싼 공 반지름 / 화면 반높이), 해 방향(카메라 기준), 주변 빛의 방향·색, 노출
const BGS = {
  rings: { pos: [.3, .12], k: .68, sun: [-.62, .5, .6], sunI: 3.2, bounce: 0xff8a3a, bounceI: .9, envCol: [1, .5, .16], spread: -.02, expo: .9 },
  blackhole: { pos: [.62, -.55], near: [-.5, .12], k: .36, kNear: .26, sun: [-.2, .9, -.35], sunI: 2.4, sunCol: 0xff6420, sunC: [.05, .012, .002], bounce: 0x3a1206, bounceI: .35, follow: true, envN: [0, .7, -.7], envCol: [.3, .08, .015], spread: .45, expo: 1.15 },
  neutron: { pos: [.5, -.04], k: .55, sun: [-.9, .2, .35], sunI: 2.2, bounce: 0x8a8cff, bounceI: .7, envN: [-1, .1, -.2], envCol: [1.1, .7, .4], spread: .2, expo: 1.15 },
  earth: { pos: [.45, .3], k: .55, sun: [.85, .4, .3], sunI: 3.4, bounce: 0x6fa8ff, bounceI: 1.1, envN: [-.4, -.8, -.4], envCol: [.25, .45, 1], spread: .05, expo: 1 },
};
let want = { bg: q.get('bg') || 'rings', craft: q.get('craft') || 'cassini', hole: q.get('hole') || 'm87', dist: q.has('dist') ? +q.get('dist') : 0 };
const pick = (l, base = {}) => { const v = { ...base, ...(l || {}) }; return { bg: BGS[v.bg] ? v.bg : 'rings', craft: CRAFTS[v.craft] ? v.craft : 'cassini', hole: HOLES[v.hole] ? v.hole : 'm87', dist: Math.min(1, Math.max(0, +v.dist || 0)) }; };
want = pick(want);

// --- 장면 ---------------------------------------------------------------------------------

let S = null;                                     // 만들어진 장면 (테마를 떠나면 비운다)

function build() {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  renderer.autoClear = false;
  const px = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(px);

  // 탐사선 장면 (카메라 기준 좌표)
  const satScene = new THREE.Scene();
  const satCam = new THREE.PerspectiveCamera(24, 1, .1, 50);
  satCam.position.set(0, 0, 3.5);
  const sun = new THREE.DirectionalLight(0xfff2e0, 3.2);
  const bounce = new THREE.DirectionalLight(0xff8a3a, .9);
  satScene.add(sun, bounce);
  const pivot = new THREE.Group();
  satScene.add(pivot);

  const post = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false,
    uniforms: { tSrc: { value: null }, uRes: { value: new THREE.Vector2() }, uSeed: { value: 0 }, uPx: { value: px }, uExpo: { value: .9 }, uBlur: { value: 0 }, uHue: { value: 0 }, uBlurC: { value: new THREE.Vector2(.5, .5) } } });
  post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

  S = { canvas, renderer, satScene, satCam, pivot, sun, bounce, post, postCam, postMat, rt: null, env: null, model: null, craft: null, bg: null,
    w: 0, h: 0, dist: want.dist, kick: 0, half: null, sim: T0, last: 0, raf: 0, frames: 0, quadCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), texLoader: new THREE.TextureLoader() };
  S.copyMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: COPY_FS, depthWrite: false, depthTest: false, uniforms: { tSrc: { value: null }, tGlow: { value: null }, tHaze: { value: null }, uGlowA: { value: 0 } } });
  S.blurMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: BLUR_FS, depthWrite: false, depthTest: false, uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() }, uTh: { value: 0 } } });
  S.blur = new THREE.Scene();
  S.blur.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), S.blurMat));
  S.copy = new THREE.Scene();
  const cm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), S.copyMat);
  cm.frustumCulled = false;
  S.copy.add(cm);
  resize();
  apply();
}

// 설정이 바뀌면 바뀐 것만 다시 만든다
function apply() {
  if (!S) return;
  if (!S.bg || S.bg.kind !== want.bg) setBg(want.bg);
  if (S.craft !== want.craft) loadModel(want.craft);
}

function tex(url, done) {
  return S.texLoader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; done?.(t); });
}

function setBg(kind) {
  S.bg?.dispose();
  const P = BGS[kind], b = { kind, P };
  if (kind === 'rings') {
    b.scene = new THREE.Scene();
    b.cam = new THREE.PerspectiveCamera(24, S.w / S.h, 1, 3000);
    b.mat = new THREE.ShaderMaterial({ vertexShader: RING_VS, fragmentShader: RING_FS, uniforms: { uT: { value: 0 }, uSpoke: { value: 0 } } });
    b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(320, 320, 1, 1), b.mat));
    b.update = (t) => { aim(b.cam, t); b.mat.uniforms.uT.value = t; b.mat.uniforms.uSpoke.value = (t * .0016) % (Math.PI * 2); };
    aim(b.cam, 0);
    const m = new THREE.Matrix3().setFromMatrix4(b.cam.matrixWorldInverse);
    b.envN = new THREE.Vector3(0, 0, -1).applyMatrix3(m).normalize();   // 고리면 쪽 (탐사선 아래 뒤)
  } else if (kind === 'blackhole') {
    b.scene = new THREE.Scene();
    b.cam = S.quadCam;
    b.half = true;
    b.mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: BH_FS, depthWrite: false, uniforms: {
      uRes: { value: new THREE.Vector2(S.w, S.h) }, uT: { value: 0 }, uTan: { value: .36 }, uCam: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uCtr: { value: new THREE.Vector2() },
      uSwirl: { value: SWIRL }, uRin: { value: 6 }, uRout: { value: 24 }, uBright: { value: 1 }, uOp: { value: .8 }, uHot: { value: new THREE.Vector3() }, uCool: { value: new THREE.Vector3() },
      tSky: { value: null }, tSkyHi: { value: null }, uHi: { value: 0 }, uFloor: { value: 0 }, uTint: { value: 0 }, uGlow: { value: 0 }, uVoid: { value: 0 }, uSkyGain: { value: 0 }, uTilt: { value: 0 }, uStarSize: { value: 0 }, uStarGlow: { value: 0 }, uJet: { value: 0 },
      uStarDir: { value: new THREE.Vector3(0, 0, -1) }, uStarCol: { value: new THREE.Vector3() } } });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), b.mat);
    m.frustumCulled = false;
    b.scene.add(m);
    b.update = (t) => bhAim(b, t);
    b.dispose2 = () => { b.sky?.dispose(); b.skyHi?.dispose(); };
  } else if (kind === 'neutron') {
    b.scene = new THREE.Scene();
    b.cam = S.quadCam;
    b.mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: IMG_FS.replace('${EXPO}', '1.0'), depthWrite: false,
      uniforms: { tImg: { value: null }, uRes: { value: new THREE.Vector2(S.w, S.h) }, uImgA: { value: 1 }, uT: { value: 0 }, uMode: { value: kind === 'neutron' ? 1 : 0 }, uReady: { value: 0 } } });
    b.tex = tex(`textures/satellite/${kind}.jpg`, (t) => {
      b.mat.uniforms.tImg.value = t; b.mat.uniforms.uImgA.value = t.image.width / t.image.height; b.mat.uniforms.uReady.value = 1;
    });
    b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), b.mat));
    b.update = (t) => { b.mat.uniforms.uT.value = t; b.mat.uniforms.uRes.value.set(S.w, S.h); };
  } else {
    b.scene = new THREE.Scene();
    b.cam = new THREE.PerspectiveCamera(30, S.w / S.h, .1, 100);
    const sky = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: SKY_FS, depthWrite: false, uniforms: { uRes: { value: new THREE.Vector2(S.w, S.h) } } });
    const skyM = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sky);
    skyM.frustumCulled = false; skyM.renderOrder = -1;
    const sunE = new THREE.Vector3(...P.sun).normalize();
    b.mat = new THREE.ShaderMaterial({ vertexShader: EARTH_VS, fragmentShader: EARTH_FS, uniforms: { tMap: { value: null }, uSun: { value: sunE }, uReady: { value: 0 } } });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), b.mat);
    const earth = new THREE.Group();
    earth.add(globe);   // 대기는 EARTH_FS 의 가장자리 빛으로 (따로 껍질을 씌우면 떨어진 고리처럼 보였다)
    earth.position.set(-1.15, -1.35, -3.4);
    earth.rotation.set(.38, 0, .2);
    b.scene.add(skyM, earth);
    b.tex = tex('textures/satellite/earth.jpg', (t) => { b.mat.uniforms.tMap.value = t; b.mat.uniforms.uReady.value = 1; });
    b.update = (t) => { globe.rotation.y = -1.9 + t * .0042; sky.uniforms.uRes.value.set(S.w, S.h); };
  }
  b.envN = b.envN || new THREE.Vector3(...P.envN).normalize();
  b.dispose = () => { dispose(b.scene); b.tex?.dispose(); b.dispose2?.(); };
  S.bg = b;
  S.postMat.uniforms.uExpo.value = P.expo;
  S.postMat.uniforms.uHue.value = kind === 'blackhole' ? 1 : 0;
  const sunV = new THREE.Vector3(...P.sun).normalize();
  S.sunV = sunV;
  S.sun.position.copy(sunV).multiplyScalar(10);
  S.sun.intensity = P.sunI;
  S.sun.color.set(P.sunCol ?? 0xfff2e0);
  S.envAt = 0;
  S.bounce.color.set(P.bounce);
  S.bounce.intensity = P.bounceI;
  S.bounce.position.copy(b.envN).multiplyScalar(10);
  makeEnv(P, b.envN, sunV);
}

// 블랙홀 시점: 거리 막대(0 먼 구도 → 1 원반 바로 곁) 따라 카메라 거리·높이·기울기·화면 속 자리가 함께 바뀐다.
// 0: 블랙홀이 화면 위 가운데에 작게, 원반이 거의 옆에서 보인다. 1: 원반 앞쪽이 왼쪽 아래에서 화면을 가로지르고 그림자는 오른쪽에 크게 (사용자 레퍼런스 구도)
const ease = (x) => x * x * (3 - 2 * x);
const mix = (a, b, k) => a + (b - a) * k;
function bhAim(b, t) {
  const H = HOLES[want.hole], u = b.mat.uniforms, k = ease(S.dist);
  const D = Math.max(Math.exp(mix(Math.log(78), Math.log(31), k)) / H.size, H.rout * 1.3);   // 원반 안으로 들어가지 않게
  const dk = H.op > 0;   // 원반 있는 블랙홀만 참고 사진 구도 (가이아는 예전 구도 그대로)
  const el = THREE.MathUtils.degToRad(mix(4.5, dk ? 5.5 : 2.4, k) + .5 * Math.sin(t / 210));
  const az = .35 * Math.sin(t / 900) + mix(0, .5, k);
  const cam = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(D);
  const fwd = cam.clone().negate().normalize();
  let right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  let up = new THREE.Vector3().crossVectors(right, fwd);
  const roll = THREE.MathUtils.degToRad(mix(0, dk ? -64 : -22, k) + .8 * Math.sin(t / 260));
  const r2 = right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll));
  up = up.multiplyScalar(Math.cos(roll)).addScaledVector(right, -Math.sin(roll));
  right = r2;
  const asp = S.w / S.h;
  u.uCam.value.copy(cam); u.uFwd.value.copy(fwd); u.uRight.value.copy(right); u.uUp.value.copy(up);
  u.uTan.value = Math.tan(THREE.MathUtils.degToRad(mix(19, dk ? 20 : 22, k) + S.kick * 6));
  u.uCtr.value.set(mix(0, .5 * asp, k), mix(.42, dk ? .34 : .16, k));   // 원반 블랙홀: 띠 꼬리가 화면 아래 구석까지 이어지게 조금 위로
  u.uRes.value.set(S.w, S.h);
  u.uT.value = t;
  u.uRin.value = H.rin; u.uRout.value = H.rout; u.uBright.value = H.bright; u.uOp.value = H.op;
  u.uHot.value.set(...H.hot); u.uCool.value.set(...H.cool);
  if (b.skyFor !== want.hole) {                    // 블랙홀을 바꾸면 그 자리의 하늘 사진으로
    const name = b.skyFor = want.hole;
    S.texLoader.load(`textures/satellite/sky_${name}.jpg`, (tx) => {
      if (S?.bg !== b || b.skyFor !== name) return tx.dispose();
      tx.colorSpace = THREE.SRGBColorSpace; tx.generateMipmaps = false; tx.minFilter = THREE.LinearFilter; tx.needsUpdate = true;
      b.sky?.dispose(); b.sky = tx; u.tSky.value = tx;
    });
    b.skyHi?.dispose(); b.skyHi = null; u.tSkyHi.value = null;
    if (H.sky.hi) S.texLoader.load(`textures/satellite/skyhi_${name}.jpg`, (tx) => {
      if (S?.bg !== b || b.skyFor !== name) return tx.dispose();
      tx.colorSpace = THREE.SRGBColorSpace; tx.generateMipmaps = false; tx.minFilter = THREE.LinearFilter; tx.needsUpdate = true;
      b.skyHi = tx; u.tSkyHi.value = tx;
    });
  }
  u.uSkyGain.value = u.tSky.value ? H.sky.gain : 0; u.uHi.value = u.tSkyHi.value ? 1 : 0;
  u.uFloor.value = H.sky.floor || 0; u.uTint.value = H.sky.tint || 0; u.uGlow.value = H.glow || 0; u.uVoid.value = H.op > .5 ? 1 : 0;   // 원반이 있는 블랙홀만
  u.uTilt.value = H.sky.tilt; u.uJet.value = H.jet || 0;
  u.uStarSize.value = H.star?.size || 0; u.uStarGlow.value = H.star?.glow || 0;
  if (H.star) { u.uStarDir.value.set(...H.star.dir).normalize(); u.uStarCol.value.set(...H.star.col); }
  S.postMat.uniforms.uBlurC.value.set(.5 + u.uCtr.value.x / asp / 2, .5 + u.uCtr.value.y / 2);
}

// 고리 시점: 고리 반지름 R 위 높이에서 바깥쪽을 내려다본다. 몇 분에 걸쳐 반지름·기울기가 아주 조금 흐른다
function aim(cam, t) {
  const R = 119.6 + 2.2 * Math.sin(t / 260) + .8 * Math.sin(t / 97 + 1);
  const el = THREE.MathUtils.degToRad(57 + 2 * Math.sin(t / 340));
  const az = -.06 + .025 * Math.sin(t / 410);
  const T = new THREE.Vector3(R * Math.cos(az), R * Math.sin(az), 0);
  const out = new THREE.Vector3(Math.cos(az), Math.sin(az), 0);
  const D = 70;
  cam.position.copy(T).addScaledVector(out, -D * Math.cos(el)).add(new THREE.Vector3(0, 0, D * Math.sin(el)));
  cam.up.set(0, 0, 1);
  cam.lookAt(T);
  cam.rotateZ(THREE.MathUtils.degToRad(-33 + 1.5 * Math.sin(t / 300)));
  cam.updateMatrixWorld();
}

function makeEnv(P, n, sunV) {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({ vertexShader: ENV_VS, fragmentShader: ENV_FS, side: THREE.BackSide,
    uniforms: { uN: { value: n }, uSun: { value: sunV }, uSunC: { value: new THREE.Vector3(...(P.sunC || [1, .95, .88])) }, uCol: { value: new THREE.Vector3(...P.envCol).multiplyScalar(.9) }, uSpread: { value: P.spread } } })));
  const pm = new THREE.PMREMGenerator(S.renderer);
  S.env?.dispose();
  S.env = pm.fromScene(sc, 0, .1, 100);
  pm.dispose();
  dispose(sc);
  S.satScene.environment = S.env.texture;
}

function loadModel(name) {
  S.craft = name;
  const draco = new DRACOLoader().setDecoderPath('./vendor/three/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const mine = S;
  loader.load(`models/${CRAFTS[name]}.glb`, (g) => {
    draco.dispose();
    if (S !== mine || S.craft !== name) return dispose(g.scene);
    const m = g.scene;
    // ISS (B) 모델에는 본체 위로 떨어져 뜬 부품 묶음(isscombine, 원반처럼 보임)이 있어 뺀다
    if (name === 'iss') {
      const stray = [];
      m.traverse((o) => { if (o.isMesh && o.parent?.name === 'isscombine') stray.push(o); });   // 본체 위로 떨어져 뜬 원반 (bendedtru·pCylinder)
      stray.forEach((o) => { o.parent.remove(o); dispose(o); });
    }
    let meshes = 0;
    m.traverse((o) => { if (o.isMesh) meshes++; });
    if (!meshes) { console.error('satellite model has no meshes', name); return; }
    const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    m.position.sub(c);
    const holder = new THREE.Group();
    holder.add(m);
    holder.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
    holder.updateMatrixWorld(true);
    // 어느 쪽으로 돌아도 안 잘리게: 감싼 공의 반지름 (자리·크기는 frame 에서 화면 크기에 맞춰 정한다)
    let R = 0;
    const v = new THREE.Vector3();
    m.traverse((o) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position; for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); R = Math.max(R, v.length()); } });
    holder.userData.R = (R || .6);
    holder.userData.base = 1;
    m.scale.multiplyScalar(holder.scale.x); m.position.multiplyScalar(holder.scale.x); holder.scale.setScalar(1);
    m.traverse((o) => { if (o.material) [].concat(o.material).forEach((x) => { x.envMapIntensity = 1.4; }); });
    if (S.model) { S.pivot.remove(S.model); dispose(S.model); }
    S.pivot.add(holder);
    S.model = holder;
    host.dataset.ready = name;
  }, undefined, (e) => { console.error('satellite model', name, e); draco.dispose(); });
}

function dispose(o) {
  o.traverse((x) => {
    x.geometry?.dispose();
    [].concat(x.material || []).forEach((m) => { Object.values(m).forEach((v) => v?.isTexture && v.dispose()); m.dispose(); });
  });
}

function resize() {
  if (!S) return;
  const w = innerWidth, h = innerHeight;
  if (w === S.w && h === S.h) return;
  S.w = w; S.h = h;
  S.renderer.setSize(w, h, false);
  S.satCam.aspect = w / h;
  S.satCam.updateProjectionMatrix();
  if (S.bg?.cam?.isPerspectiveCamera) { S.bg.cam.aspect = w / h; S.bg.cam.updateProjectionMatrix(); }
  S.rt?.dispose();
  const px = S.renderer.getPixelRatio();
  S.rt = new THREE.WebGLRenderTarget(Math.round(w * px), Math.round(h * px), { type: THREE.HalfFloatType, samples: 4 });
  S.half?.dispose();
  S.half = new THREE.WebGLRenderTarget(Math.round(w * px * HALF), Math.round(h * px * HALF), { type: THREE.HalfFloatType });
  S.glow?.dispose(); S.glow2?.dispose();   // 빛 번짐용 작은 사본 둘 (화면의 1/10, 번갈아 흐린다)
  const gw = Math.max(8, Math.round(w * px / 10)), gh = Math.max(8, Math.round(h * px / 10));
  S.glow = new THREE.WebGLRenderTarget(gw, gh, { type: THREE.HalfFloatType });
  S.glow2 = new THREE.WebGLRenderTarget(gw, gh, { type: THREE.HalfFloatType });
  S.haze?.dispose(); S.haze2?.dispose();   // 넓고 옅은 번짐용 (화면의 1/40) — 블랙홀 바깥까지 뿌옇게 번지는 빛
  const hw = Math.max(4, Math.round(gw / 4)), hh = Math.max(4, Math.round(gh / 4));
  S.haze = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType });
  S.haze2 = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType });
  S.postMat.uniforms.uRes.value.set(w * px, h * px);
}

function frame(t, dt = 1 / FPS) {
  const { renderer, pivot, satCam, bg } = S;
  // 거리: 목표로 처음엔 빠르게, 끝엔 천천히 다가간다 (약 2초). 움직이는 빠르기만큼 흐림과 시야 넓힘
  const prev = S.dist;
  S.dist += (want.dist - S.dist) * (1 - Math.exp(-dt * 1.9));
  if (Math.abs(want.dist - S.dist) < .0005) S.dist = want.dist;
  const speed = Math.abs(S.dist - prev) / Math.max(dt, 1e-3);
  S.kick += (Math.min(1, speed * 1.6) - S.kick) * .35;
  S.postMat.uniforms.uBlur.value = bg.kind === 'blackhole' ? S.kick : 0;
  bg.update(t);
  // 탐사선: 긴 축을 따라 천천히 돌고(약 20분에 한 바퀴), 몇 분에 걸쳐 조금씩 떠간다. 자리는 배경마다
  // 자리: 화면 비율 좌표를 실제 위치로. 감싼 공(떠가는 폭 포함)이 화면 가장자리 6%·아래 작업 표시줄 자리 안쪽에 머물게 한다
  const hh = satCam.position.z * Math.tan(THREE.MathUtils.degToRad(satCam.fov / 2)), hw = hh * satCam.aspect;
  const R = S.model?.userData.R || .6, P0 = bg.P;
  const P = P0.near ? { pos: [mix(P0.pos[0], P0.near[0], ease(S.dist)), mix(P0.pos[1], P0.near[1], ease(S.dist))], k: mix(P0.k, P0.kNear, ease(S.dist)) } : P0;
  const sc = Math.min(P.k * hh, .42 * hw) / R * (GROW[S.craft] || 1) * .92;
  if (S.model) S.model.scale.setScalar(sc * S.model.userData.base);
  const rr = R * sc * 1.12 + .05;
  const lim = (v, a, b) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
  const x = lim(P.pos[0] * hw, -hw * .94 + rr, hw * .94 - rr), y = lim(P.pos[1] * hh, -hh * .86 + rr, hh * .94 - rr);
  pivot.position.set(x + .04 * Math.sin(t / 70), y + .03 * Math.sin(t / 53 + 2), 0);
  pivot.rotation.set(.45 + .06 * Math.sin(t / 90), .3 + t * .0052, -.32 + .05 * Math.sin(t / 120));
  satCam.lookAt(0, 0, 0);
  if (P0.follow && bg.mat?.uniforms.uCtr) {          // 블랙홀: 빛은 화면 속 원반 자리(탐사선 뒤쪽 멀리)에서 온다 — 원반 쪽 면만 주황으로, 반대쪽은 어둡게
    const c = bg.mat.uniforms.uCtr.value, asp = satCam.aspect;
    const L = new THREE.Vector3(c.x - x / hw * asp, c.y - y / hh, 0).normalize();
    L.z = -.6; L.normalize();
    S.sun.position.copy(L).multiplyScalar(10);
    S.bounce.position.set(-L.x, -L.y, 1).normalize().multiplyScalar(10);   // 반대쪽 아주 약한 채움 (모양만 읽히게)
    if (!S.envAt || (S.envL && S.envL.distanceTo(L) > .06 && t - S.envAt > .3)) {   // 반사 환경도 원반 쪽이 밝게 (무거우니 가끔만)
      S.envL = L.clone(); S.envAt = t || 1e-3;
      makeEnv(P0, L, L);
    }
  }

  renderer.setRenderTarget(S.rt);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  if (bg.half) {                                   // 무거운 배경은 낮춘 해상도(HALF)로 그려 늘린다
    renderer.setRenderTarget(S.half);
    renderer.render(bg.scene, bg.cam);
    renderer.setRenderTarget(S.rt);
    const cu = S.copyMat.uniforms, ga = bg.kind === 'blackhole' && HOLES[want.hole]?.op > 0 ? GLOW * mix(.35, 1, ease(S.dist)) : 0;   // 원반 있는 블랙홀만 (가이아는 밝은 하늘이 번져 뿌옇게 된다)
    cu.tSrc.value = S.half.texture;
    if (ga > 0) {                                   // 밝은 곳만 → 가로 → 세로 → 가로 → 세로로 흐린다 (두 번 돌려 넓고 부드럽게)
      const bu = S.blurMat.uniforms, gs = mix(.35, 1, ease(S.dist)), gx = gs / S.glow.width, gy = gs / S.glow.height;   // 멀리서는 작게 — 뿌연 안개가 되지 않게
      const pass = (src, dst, dx, dy, th) => { bu.tSrc.value = src.texture; bu.uDir.value.set(dx, dy); bu.uTh.value = th; renderer.setRenderTarget(dst); renderer.render(S.blur, S.quadCam); };
      pass(S.half, S.glow, gx * 1.2, 0, .5);
      pass(S.glow, S.glow2, 0, gy * 1.2, 0);
      pass(S.glow2, S.glow, gx * 1.6, 0, 0);
      pass(S.glow, S.glow2, 0, gy * 1.6, 0);   // 번짐 반경을 줄여 회색 안개가 되지 않게
      const hx = gs / S.haze.width, hy = gs / S.haze.height;   // 넓은 번짐: 다 흐린 번짐을 더 작게 줄여 크게 한 번 더
      pass(S.glow2, S.haze, hx, 0, 0);
      pass(S.haze, S.haze2, 0, hy, 0);
      pass(S.haze2, S.haze, hx * 2.2, 0, 0);
      pass(S.haze, S.haze2, 0, hy * 2.2, 0);
      renderer.setRenderTarget(S.rt);
    }
    cu.tGlow.value = ga > 0 ? S.glow2.texture : null; cu.uGlowA.value = ga; cu.tHaze.value = ga > 0 ? S.haze2.texture : null;
    renderer.render(S.copy, S.quadCam);
  } else renderer.render(bg.scene, bg.cam);
  renderer.clearDepth();
  renderer.render(S.satScene, satCam);
  renderer.setRenderTarget(null);
  S.postMat.uniforms.tSrc.value = S.rt.texture;
  S.postMat.uniforms.uSeed.value = (S.frames++ % 997) * .618;
  renderer.render(S.post, S.postCam);
  if (S.frames === 2) S.canvas.classList.add('on');
}

function loop(ts) {
  if (!S) return;
  S.raf = requestAnimationFrame(loop);
  const b = document.body.classList;
  if (b.contains('paused')) { S.last = ts; return; }
  const gap = 1000 / (b.contains('battery') ? 6 : FPS);
  if (ts - S.last < gap - 3) return;
  const dt = Math.min((ts - S.last) / 1000, .25);
  S.sim += dt;
  S.last = ts;
  frame(S.sim, dt);
}

function start() {
  if (!S) build();
  if (!S.raf) { S.last = performance.now(); S.raf = requestAnimationFrame(loop); }
}

// 테마를 떠나면 GPU 자원을 돌려준다 (장면이 사라지는 전환이 끝난 뒤)
function release() {
  if (active() || !S) return;
  cancelAnimationFrame(S.raf);
  const s = S;
  S = null;
  s.bg?.dispose(); dispose(s.satScene); dispose(s.post);
  s.env?.dispose(); s.rt?.dispose(); s.half?.dispose(); dispose(s.copy);
  s.renderer.dispose(); s.renderer.forceContextLoss();
  s.canvas.remove();
  delete host.dataset.ready;
}

// 설정의 꾸미기 값: 켤 때 한 번 읽고, 바뀌면 settings.js 가 'theme-look' 으로 알려 준다
const setLook = (looks) => { want = pick(looks?.satellite, want); apply(); };
const tauri = window.__TAURI__;
let ready = Promise.resolve();
if (tauri) {
  ready = Promise.race([tauri.core.invoke('get_config').then((c) => { want = pick(c?.looks?.satellite); }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  tauri.event.listen('theme-look', (e) => setLook(e.payload));
} else {
  window.__sat = () => ({ S, THREE, setLook });   // 미리보기에서만: 들여다보기용
}
let distSave = 0;
function wheel(dy) {
  if (!S || want.bg !== 'blackhole') return;
  want.dist = Math.min(1, Math.max(0, want.dist - dy * .0011));
  clearTimeout(distSave);
  distSave = setTimeout(() => tauri?.event.emit('satellite-dist', want.dist), 400);   // 설정 창이 받아 저장하고 막대를 맞춘다
}
if (tauri) tauri.event.listen('wall-wheel', (e) => wheel(e.payload));
addEventListener('wheel', (e) => wheel(e.deltaY), { passive: true });   // 미리보기, 또는 아이콘을 숨겨 배경 창이 직접 받을 때
addEventListener('resize', resize);
new MutationObserver(() => (active() ? ready.then(() => active() && start()) : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
if (active()) ready.then(() => active() && start());

// Satellite 배경: 토성 고리 (satellite.js 에서 나눔)

// 1 = 1000 km. 고리 무늬가 화면에서 흐르는 빠르기 (실제보다 약 15배: 1440px 화면에서 초당 5px 남짓)
const FLOW = 0.22;

// --- 고리 (토성 중심이 원점, 고리면 z=0) --------------------------------------------------

// 토성 몸통: 적도 반지름 60,268 km · 극 반지름 54,364 km (조금 납작하다)
const RE = '60.268', RP = '54.364';
const H12 = 'float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }';

// 뒤의 별 (화면 좌표). 고리의 성긴 곳(C 고리·카시니 간극·틈)과 고리 밖에서 비쳐 보인다 — 고리는 이 위에 반투명하게 얹힌다
export const RING_SKY_FS = /* glsl */`
uniform vec2 uRes;
${H12}
float starsR(vec2 q){ vec2 g = floor(q * 420.), f = fract(q * 420.) - .5; float h = h12(g); vec2 o = vec2(h12(g + 3.1), h12(g + 7.7)) - .5;
  return step(.988, h) * smoothstep(.1, 0., length(f - o * .6)) * (.3 + .7 * h12(g + 5.)); }
void main(){
  vec2 sc = (gl_FragCoord.xy / uRes - .5) * vec2(uRes.x / uRes.y, 1.);
  gl_FragColor = vec4(vec3(.8, .86, 1.) * starsR(sc) * .6, 1.);
}`;

// 토성 몸통 (2026-12-02 추가: 거리 막대를 멀리 두면 토성 전체가 보인다). 줄무늬 지도 + 햇빛 + 고리가 몸통에 드리우는 그림자
export const SATURN_VS = 'varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
export const SATURN_FS = /* glsl */`
varying vec3 vW; varying vec2 vUv;
uniform sampler2D tMap, tProf; uniform vec3 uSun; uniform float uReady, uProf;
void main(){
  vec3 n = normalize(vec3(vW.xy / (${RE} * ${RE}), vW.z / (${RP} * ${RP})));     // 납작한 공의 바깥쪽
  vec3 v = normalize(cameraPosition - vW);
  float d = dot(n, uSun), ndv = max(dot(n, v), 0.);
  vec3 base = uReady > .5 ? texture2D(tMap, vUv).rgb : vec3(.6, .47, .28);
  // 햇빛: 두꺼운 대기라 밤낮의 경계가 넓게 번지고, 가장자리로 갈수록 조금 어둡다
  float lit = smoothstep(-.1, .55, d) * mix(.72, 1., pow(max(d, 0.), .6));
  lit *= mix(.55, 1., pow(ndv, .45));
  // 고리 그림자: 이 자리에서 해 쪽으로 가는 빛이 고리면(z=0)을 지나는 곳의 고리 불투명도만큼 어둡다
  float sh = 1.;
  float tz = -vW.z / uSun.z;
  if (tz > 0. && uProf > .5) {
    float u = (length(vW.xy + uSun.xy * tz) - 73.) / 69.;
    if (u > 0. && u < 1.) sh = 1. - .88 * texture2D(tProf, vec2(u, .5)).a;
  }
  vec3 c = base * lit * sh;
  c += vec3(.5, .42, .3) * pow(1. - ndv, 4.) * smoothstep(-.05, .3, d) * .06;      // 가장자리의 옅은 대기 빛
  gl_FragColor = vec4(c * 1.25, 1.);
}`;

export const RING_FS = /* glsl */`
varying vec2 vP;
uniform float uT, uSpoke, uProf;
uniform sampler2D tProf;                            // 카시니가 잰 고리 (가로 = 반지름 73,000~142,000 km, RGB = 햇빛 받은 면의 색, A = 불투명도)
uniform vec3 uSun;                                  // 해 쪽 (고리면 좌표)
${H12}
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
  // 토성 몸통의 그림자: 이 자리에서 해 쪽으로 가는 빛이 몸통(납작한 공)에 막히면 어둡다. 가장자리는 조금 번진다
  vec3 sp3 = vec3(vP, 0.), sl = normalize(vec3(uSun.xy, uSun.z * ${RE} / ${RP}));
  float sb = dot(sp3, sl), shade = sb < 0. ? mix(.035, 1., smoothstep(${RE} - 1.2, ${RE} + 1.8, sqrt(max(dot(sp3, sp3) - sb * sb, 0.)))) : 1.;
  if (uProf > .5) {
    // 실제 고리: 색과 틈은 카시니 스캔에서 읽고(화면 한 칸보다 가는 고리결은 밉맵이 고르게 뭉갠다), 그 위에 흐르는 알갱이 결과 바퀴살만 옅게 얹는다
    float u = (r - 73.) / 69.;
    vec4 pr = texture2D(tProf, vec2(u, .5)) * step(0., u) * step(u, 1.);
    vec3 c = pr.rgb * (1. + (clump - .5) * .09 * smoothstep(.25, .8, pr.a)) * (1. - .3 * sp * B);
    c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.3);              // 채도를 조금 (사진의 옅은 모래색이 화면에서 회색으로 죽지 않게)
    gl_FragColor = vec4(c * 1.4 * shade, pr.a);     // 뒤(별·토성 몸통)가 고리의 성긴 만큼 비친다 (색에 이미 불투명도가 곱해져 있다)
    return;
  }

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
  gl_FragColor = vec4(lit * .62 * shade, clamp(alpha * (B + A + C + F) + D * .15, 0., 1.));   // 고리 사진을 읽기 전 잠깐만 쓰인다
}`;
export const RING_VS = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

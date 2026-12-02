// Satellite 배경들이 함께 쓰는 셰이더: 별, 화면을 덮는 네모, 탐사선 반사 환경, 늘려 붙이기·빛 번짐, 필름 (satellite.js 에서 나눔)

// --- 별: 화면 좌표(높이 1) 위의 드문 별 ---------------------------------------------------------------

export const STARS = /* glsl */`
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// 화면 좌표(높이 1) 위의 드문 별. 사진 속 검은 곳에만 보이게 더한다
float stars(vec2 s, float px){
  vec2 p = s * 420., g = floor(p), f = fract(p) - .5;
  float h = h12(g);
  vec2 o = vec2(h12(g + 3.1), h12(g + 7.7)) - .5;
  float r = length(f - o * .7);
  return step(.992, h) * smoothstep(.09, .0, r) * (.25 + .75 * h12(g + 1.3));
}`;
export const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, .9999, 1.); }';
export const SKY_FS = /* glsl */`
varying vec2 vUv; uniform vec2 uRes;
${STARS}
void main(){ vec2 s = (vUv - .5) * vec2(uRes.x / uRes.y, 1.); gl_FragColor = vec4(vec3(.8, .85, 1.) * stars(s, 1.) * .55, 1.); }`;

// --- 탐사선 둘레 빛 (반사용 환경): 배경마다 빛나는 쪽(uN)과 색이 다르다. 해는 uSun 쪽에 -----------------

export const ENV_FS = /* glsl */`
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
export const ENV_VS = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// 늘려 붙이기 + 빛 번짐: 밝은 곳만 골라 작게 줄여 가로·세로로 흐린 것(tGlow)을 더한다 — 밝은 원반 둘레가 은은하게 빛난다
export const COPY_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc, tGlow, tHaze;
uniform float uGlowA, uBlue;
vec3 tone(vec3 c){ return mix(c, c.bgr, uBlue); }   // 푸른 원반은 번짐도 푸르게 (그대로 두면 푸른빛을 주황 필터로 걸러 누런 테가 생긴다)
const float HAZE = .45;   // 넓고 옅은 번짐 세기 (참고 사진처럼 블랙홀 둘레 하늘이 뿌옇게 밝다)
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  if (uGlowA > 0.) {
    vec4 g = texture2D(tGlow, vUv);
    float m = max(smoothstep(0., .45, texture2D(tSrc, vUv).a), smoothstep(.04, .35, g.a));   // 바깥·띠는 번지고, 검은 원 안은 띠 둘레만 번진다 (위쪽 가장자리는 그대로 검게)
    c += texture2D(tHaze, vUv).rgb * tone(vec3(1., .5, .25)) * uGlowA * HAZE * mix(.25, 1., m);   // 검은 원 안도 옅게 덮인다 (사진처럼 그림자도 살짝 뿌옇다)
    c += g.rgb * tone(mix(vec3(1., .66, .4), vec3(1., .92, .8), smoothstep(.2, 1.2, dot(g.rgb, vec3(.3, .59, .11))))) * uGlowA * m;   // 센 번짐은 흰빛 (흰 곳이 하얗게 빛나 보이게)
  }
  gl_FragColor = vec4(c, 1.);
}`;
// 한 방향 가우스 흐림 (uTh > 0 이면 그보다 밝은 곳만 — 별·하늘 얼룩은 번지지 않게)
export const BLUR_FS = /* glsl */`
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

export const POST_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uRes;
uniform float uSeed, uPx, uExpo, uBlur, uHue, uGrain;   // uGrain: 필름 결 세기 (설정에서 끄면 0)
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
  c += gr * (.028 + .034 * (1. - abs(l * 2. - 1.))) * mix(1., .4, uHue) * vec3(1., .97, .93) * uGrain;   // 처음(.075+.09)은 너무 거칠다는 말씀에 약 40% 로
  c = c * mix(.95, .985, uHue) + vec3(.03, .024, .02) * (1. - uHue);   // 필름 바탕: 검정이 아주 살짝 뜬다 (블랙홀은 거의 검정)
  c += (h12(gl_FragCoord.xy) - .5) / 255. * (1. - uGrain);   // 결을 껐을 때: 어두운 하늘에 띠가 지지 않게, 움직이지 않는 아주 옅은 흩뿌림만 (눈에 보이지 않는다)
  gl_FragColor = vec4(c, 1.);
}`;
export const POST_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

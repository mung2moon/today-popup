// Satellite 배경: 중성자별 (satellite.js 에서 나눔)
import { STARS } from './common.js';

// --- 중성자별 (2026-12-01 다시 만듦. 예전에는 620px 그림 한 장을 늘려 깔았다) -----------------------------------
// 망원경 사진처럼 그린다. 중성자별은 지름 20km 남짓이라 겉모습이 찍힌 적이 없고, 실제로 찍히는 것은 펄서가 둘레에 만든 성운이다 (게 성운·돛자리 펄서):
// - 찬드라 X선: 눈부신 점(펄서) 둘레의 안쪽 고리(펄서 바람이 부딪히는 충격파), 그 바깥의 도넛 같은 가스 고리와 바깥으로 퍼지는 잔물결,
//   자전축을 따라 양쪽으로 뻗는 제트. 우리 쪽으로 다가오는 쪽이 더 밝다
// - 허블 가시광: 폭발 때 날아간 가스가 주황·붉은 실타래(필라멘트)로 성운 바깥을 감싼다. 안쪽은 푸른 빛(싱크로트론)이 찬다
// 모양은 사진이 아니라 셰이더로 그린 것이다 (특정 성운을 그대로 옮기지 않았다). 한때 3D 로 자기력선과 빛줄기를 그렸는데 도표 같아 버렸다
export const PWN_FS = /* glsl */`
varying vec2 vUv;
uniform vec2 uRes;
uniform float uT, uPass;                            // uPass 0: 성운 몸통만 (판에 그려 둔다) · 1: 그려 둔 몸통(tNeb) 위에 움직이는 것
uniform sampler2D tNeb;
${STARS}
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h12(i), h12(i + vec2(1., 0.)), f.x), mix(h12(i + vec2(0., 1.)), h12(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + vec2(17.3, 9.1); a *= .5; } return s / .96875; }
// 능선 잡음: 값이 꺾이는 자리가 가는 실이 된다 (앞 겹이 밝은 곳에서만 다음 겹이 붙어 실타래처럼 엉킨다)
float ridge(vec2 p){ float s = 0., a = .5, w = 1.;
  for (int i = 0; i < 5; i++) { float n = 1. - abs(2. * n2(p) - 1.); n *= n; s += a * n * w; w = clamp(n * 1.7, 0., 1.); p = p * 2.07 + vec2(5.2, 1.3); a *= .5; }
  return s; }
mat2 rot(float a){ return mat2(cos(a), -sin(a), sin(a), cos(a)); }
void main(){
  float sa = uRes.x / uRes.y;
  vec2 s = (vUv - .5) * vec2(sa, 1.), p = s - vec2(-.25 * sa, .02);     // 펄서는 화면 왼쪽
  vec3 col = vec3(0.);
  if (uPass < .5) {
  // 성운 몸통: 기울어진 타원. 아주 천천히 일렁인다 (무거워서 몇 초에 한 번만 다시 그린다)
  vec2 q = rot(-.5) * p;
  float rn = length(q * vec2(.85, 1.1)) / .64;
  vec2 w = vec2(fbm(q * 1.6 + 3.1 + uT * .0015), fbm(q * 1.6 + 11.7 - uT * .0015)) - .5;
  float edge = rn + (fbm(q * 2.3 + 30.) - .5) * .5;                     // 가장자리가 들쭉날쭉
  float shell = smoothstep(1.06, .62, edge) * smoothstep(-.1, .5, edge);   // 실타래는 바깥 껍질 쪽에 많고 한가운데는 성기다
  float f1 = ridge(q * 5.4 + w * 1.7), f2 = ridge(q * 12.5 + w * 3.2 + 7.);
  float web = pow(clamp(f1 * 1.7 - .8, 0., 1.), 1.25) * 1.1 + pow(clamp(f2 * 1.7 - .86, 0., 1.), 1.2) * .7;   // 능선 마루만 남겨 가는 실로
  col = mix(vec3(.95, .17, .04), vec3(1., .58, .2), clamp(f2 * 1.5, 0., 1.)) * web * shell * .75;   // 주황·붉은 실타래
  col += vec3(.16, .7, .46) * pow(clamp(ridge(q * 7.6 - w * 2.1 + 21.) * 1.7 - .9, 0., 1.), 1.3) * shell * .3;   // 군데군데 초록빛 실
  float hz = fbm(q * 1.3 + w * .9 + 40.);
  col += vec3(.09, .17, .6) * smoothstep(.95, 0., edge) * (.16 + .6 * hz) * .5 + vec3(.3, .1, .5) * smoothstep(1.05, .45, edge) * hz * .07;   // 안쪽에 옅게 찬 푸른 빛
  gl_FragColor = vec4(col, 1.);
  return;
  }
  col = texture2D(tNeb, vUv).rgb;
  // 펄서 바람 성운: 적도면의 고리를 비스듬히 본 타원 + 축 방향 제트 (e.x 가 축)
  vec2 e = rot(2.25) * p, d = vec2(e.x / .46, e.y);
  float rho = length(d), phi = atan(d.x, d.y);
  float boost = pow(1. + .72 * sin(phi), 2.) / 2.96;                         // 다가오는 쪽이 훨씬 밝다
  float ring0 = exp(-pow((rho - .05) / .006, 2.));                           // 안쪽 고리: 펄서 바람이 부딪히는 곳
  float arcs = smoothstep(.42, .8, n2(vec2(rho * 44. - uT * .03, phi * 1.25 + 2.)));   // 바깥으로 퍼져 나가는, 군데군데 끊긴 호 몇 줄
  float torus = exp(-pow((rho - .14) / .062, 2.)) * (.2 + .95 * arcs);
  col += vec3(.42, .7, 1.) * (ring0 * 1.5 + torus * .75) * boost;
  float jl = abs(e.x), sd = sign(e.x);
  float bend = .005 * sin(jl * 17. - uT * .15) * smoothstep(.05, .3, jl);    // 제트는 아주 조금 구불거린다
  float jet = exp(-pow((e.y - bend * sd) / (.0035 + .02 * jl), 2.)) * smoothstep(.02, .06, jl) * exp(-jl / (sd > 0. ? .3 : .16)) * (sd > 0. ? 1. : .45);
  col += vec3(.5, .76, 1.) * jet * (.5 + .7 * n2(vec2(jl * 26. - uT * .1, sd * 3.))) * .8;
  // 펄서: 눈부신 점과 번지는 빛
  float r0 = length(p);
  col += vec3(.86, .94, 1.) * (smoothstep(.005, .002, r0) * 7. + exp(-r0 / .006) * 2.2 + exp(-r0 / .028) * .35 + exp(-r0 / .12) * .03);
  col += vec3(.8, .85, 1.) * stars(s, 1.) * (1. - smoothstep(.02, .15, dot(col, vec3(.3, .59, .11)))) * .55;
  gl_FragColor = vec4(col, 1.);
}`;

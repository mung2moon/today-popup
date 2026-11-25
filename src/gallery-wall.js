// Gallery 위젯: 탭을 열면 벽에 붓으로 시각·날짜·날씨를 영어 손글씨로 칠한다.
// 붓은 벽과 같은 축척(gallery.js 의 GT.scale)으로 잰 실제 크기의 납작붓이다. 획마다 붓 자국을 촘촘히 찍어 물감 두께 지도에 쌓고,
// 벽과 같은 조명으로 그린다. 창은 투명해서 물감이 없는 곳은 벽이 그대로 보인다.
// 분이 바뀌면 바뀐 글자만 지우고 다시 칠한다. 날씨는 app.js 가 그리는 #weather 를 읽는다.
// 글씨 자리에 마우스를 올리면 안내가 뜨고, 누르면 닦아 낸다(숨기기). 빈 벽에서는 연필 밑그림이 보이고, 누르면 그대로 칠한다(열기)
(() => {
  const root = document.documentElement;
  const stage = document.getElementById('stage');
  const wrap = document.getElementById('wrap');
  const weatherEl = document.getElementById('weather');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  // 벽과 같은 값 (gallery.js 의 GT 중 이 창에 필요한 것). 두 창은 서로의 값을 모르므로 여기에 같은 값을 둔다. 조명은 gallery-room.js 를 같이 읽는다
  const ROOM = window.GALLERY_ROOM;
  const GT = { scale: .14, centre: .52, eye: 1.6, dist: 7.5, hang: 1.47, grain: .15 };
  let lamps = [], mainAt = null;                    // 바탕이 둘레 액자를 걸고 알려 준 핀 조명 자리와 가운데 그림 자리 (m, gallery.js 의 'gallery-frames')
  let sel = ROOM.pick(null);                        // 지금 고른 방. 아래에서 설정을 읽어 바꾼다
  const FILL = .8;                                  // 글씨 바로 위에서 벽을 스치듯 비추는 빛 (윗벽은 주변광만 받아 어둡다. 스치는 빛이라 물감 굴곡이 산다)
  // 물감: 어두운 벽에는 밝은 회색 (선형. 조명이 따뜻해서 살짝 차게 섞어야 벽 위에서 회색으로 보인다. 덜 섞인 물감이라 털 자국마다 진하기가 조금 다르다),
  // 밝은 벽(크림, 직접 고른 밝은 색)에는 먹색. 벽 색이 바뀌면 inkFor 가 다시 고른다
  const INK = { pale: [[.32, .34, .35], [.47, .5, .52]], dark: [[.016, .016, .018], [.04, .04, .045]] };
  let DEEP = INK.pale[0], LITE = INK.pale[1], lightWall = false;
  // 벽 위 실제 크기 (m). 액자 속 그림이 1m 남짓이니 시각 글자는 그 0.4배쯤, 붓은 6.5cm·2.2cm 납작붓.
  // speed: 1초에 칠하는 길이 (글자 높이의 몇 배)
  // 글씨 크기 (m). 2026-11-14: 천장이 있는 공간에서 돌림띠와 겹쳐 .42 → .34 로 줄이고, 시각 밑줄을 벽의 BASE 높이에 둔다 (위 끝 약 4.1m, 가장 낮은 돌림띠 아래 끝 4.43m)
  const SIZE = { big: { cap: .34, brush: .053, speed: 5 }, small: { cap: .115, brush: .018, speed: 9 } };
  const BASE = 3.72;                                 // 시각 밑줄의 높이 (m). gallery.js 의 EX.textBase 와 같게 (둘레 액자는 이보다 10cm 아래까지)
  const NIB = (35 * Math.PI) / 180;                 // 납작붓 날의 각도 (가로에서 위로). 획 방향에 따라 굵기가 달라진다

  // 손글씨 획: [폭, 획, 획, ...]. 획은 지나는 점들 "x,y x,y ..." (글자 높이 1, 바닥 0, 위가 +). 칠하는 순서·방향대로 적는다
  const G = {
    0: [.6, '.3,1 .12,.91 .04,.66 .04,.34 .12,.09 .3,0', '.3,1 .48,.91 .56,.66 .56,.34 .48,.09 .3,0'],
    1: [.42, '.3,1 .2,.89 .08,.8', '.31,1 .3,.5 .3,0'],
    2: [.6, '.06,.76 .15,.94 .31,1 .47,.95 .54,.79 .5,.6 .36,.42 .05,.02', '.04,0 .57,0'],
    3: [.58, '.06,.86 .2,.98 .35,1 .49,.93 .52,.77 .44,.61 .26,.53', '.26,.53 .46,.47 .55,.31 .52,.13 .39,.02 .23,0 .09,.05 .02,.16'],
    4: [.62, '.42,1 .22,.64 .02,.28', '.02,.28 .6,.28', '.46,.78 .45,0'],
    5: [.58, '.16,1 .1,.55', '.1,.55 .27,.62 .44,.59 .54,.44 .54,.21 .43,.05 .26,0 .1,.04 .02,.14', '.16,1 .54,1'],
    6: [.6, '.5,.93 .36,1 .2,.95 .09,.78 .04,.52 .06,.24 .16,.06 .31,0 .47,.06 .56,.22 .55,.4 .45,.54 .3,.58 .15,.53 .06,.4'],
    7: [.58, '.03,1 .56,1', '.56,1 .42,.66 .32,.34 .26,0'],
    8: [.6, '.3,.55 .14,.66 .09,.82 .17,.96 .31,1 .45,.96 .52,.82 .47,.66 .3,.55 .11,.42 .04,.22 .12,.06 .3,0 .48,.06 .56,.22 .5,.42 .3,.55'],
    9: [.6, '.53,.7 .46,.9 .3,1 .14,.93 .06,.74 .1,.54 .26,.44 .44,.48 .53,.62', '.53,.72 .52,.36 .44,.12 .3,0 .14,.03 .06,.12'],
    ':': [.2, '.09,.67 .11,.6', '.08,.14 .1,.07'],
    A: [.62, '.31,1 .17,.5 .02,0', '.31,1 .45,.5 .6,0', '.13,.33 .5,.33'],
    B: [.58, '.07,1 .07,0', '.07,1 .33,1 .47,.93 .51,.8 .45,.63 .29,.54 .07,.54', '.07,.54 .35,.54 .51,.46 .56,.28 .51,.1 .35,0 .07,0'],
    C: [.62, '.58,.84 .48,.96 .33,1 .16,.93 .06,.74 .03,.5 .06,.26 .16,.07 .33,0 .48,.04 .59,.16'],
    D: [.63, '.07,1 .07,0', '.07,1 .3,1 .48,.92 .58,.72 .6,.5 .57,.27 .47,.08 .3,0 .07,0'],
    E: [.54, '.07,1 .07,0', '.07,1 .5,1', '.07,.53 .41,.53', '.07,0 .52,0'],
    F: [.52, '.07,1 .07,0', '.07,1 .5,1', '.07,.53 .41,.53'],
    G: [.64, '.59,.84 .48,.96 .33,1 .16,.93 .06,.74 .03,.5 .06,.26 .16,.07 .33,0 .5,.05 .59,.2 .6,.42', '.36,.43 .62,.43'],
    H: [.64, '.07,1 .07,0', '.57,1 .57,0', '.07,.52 .57,.52'],
    I: [.16, '.08,1 .08,0'],
    J: [.5, '.42,1 .42,.26 .36,.08 .22,0 .08,.04 .02,.16'],
    K: [.6, '.07,1 .07,0', '.55,1 .07,.38', '.24,.57 .58,0'],
    L: [.52, '.07,1 .07,0', '.07,0 .5,0'],
    M: [.76, '.07,1 .06,0', '.07,1 .38,.2', '.69,1 .38,.2', '.69,1 .7,0'],
    N: [.64, '.07,1 .07,0', '.07,1 .57,0', '.57,1 .57,0'],
    O: [.68, '.34,1 .14,.92 .04,.7 .03,.3 .14,.08 .34,0', '.34,1 .54,.92 .64,.7 .65,.3 .54,.08 .34,0'],
    P: [.57, '.07,1 .07,0', '.07,1 .34,1 .5,.92 .55,.76 .5,.58 .34,.48 .07,.48'],
    Q: [.7, '.34,1 .14,.92 .04,.7 .03,.3 .14,.08 .34,0', '.34,1 .54,.92 .64,.7 .65,.3 .54,.08 .34,0', '.38,.22 .52,.1 .67,-.04'],
    R: [.6, '.07,1 .07,0', '.07,1 .34,1 .5,.92 .55,.76 .5,.6 .34,.5 .07,.5', '.3,.5 .44,.26 .58,0'],
    S: [.58, '.54,.86 .44,.97 .29,1 .13,.95 .06,.8 .11,.64 .28,.55 .45,.46 .55,.3 .52,.12 .38,.02 .22,0 .08,.05 .02,.16'],
    T: [.6, '.02,1 .58,1', '.3,1 .3,0'],
    U: [.64, '.07,1 .07,.32 .13,.1 .31,0', '.57,1 .57,.32 .51,.1 .31,0'],
    V: [.62, '.02,1 .31,0', '.6,1 .31,0'],
    W: [.84, '.02,1 .21,0', '.42,.84 .21,0', '.42,.84 .63,0', '.82,1 .63,0'],
    X: [.6, '.04,1 .58,0', '.56,1 .02,0'],
    Y: [.62, '.02,1 .31,.5', '.6,1 .31,.5', '.31,.52 .31,0'],
    Z: [.6, '.04,1 .56,1', '.56,1 .03,0', '.03,0 .58,0'],
    ',': [.18, '.1,.08 .08,-.06 .03,-.15'],
    '.': [.18, '.07,.08 .09,.02'],
    '°': [.32, '.13,1 .05,.93 .05,.8 .14,.73 .24,.79 .25,.93 .13,1'],
    '-': [.38, '.03,.44 .34,.44'],
    '/': [.42, '.4,1 .02,0'],
    ' ': [.3],
  };
  const GL = {};
  for (const [k, [w, ...ss]] of Object.entries(G)) GL[k] = { w, s: ss.map((s) => s.split(' ').map((p) => p.split(',').map(Number))) };
  const DIGIT = .6, TRACK = .16;                    // 시각 숫자는 폭을 같게 둔다 (분이 바뀌어도 다른 글자가 움직이지 않게)
  const tab = (line, c) => line === 'time' && c >= '0' && c <= '9';
  const adv = (line, c) => (tab(line, c) ? DIGIT : GL[c] ? GL[c].w : .3) + TRACK;

  const cv = document.createElement('canvas');
  cv.className = 'gw-canvas';
  cv.hidden = true;
  const spot = document.createElement('button');   // 글씨 자리: 누르면 칠하거나 닦는다
  spot.className = 'gw-spot';
  spot.hidden = true;
  spot.innerHTML = '<span class="gw-tip"></span>';
  const sk = document.createElement('canvas');      // 빈 벽에 마우스를 올렸을 때 보이는 연필 밑그림
  sk.className = 'gw-sketch';
  document.body.append(cv, spot, sk);
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) { root.classList.add('gw-nogl'); spot.remove(); sk.remove(); return; }
  const FLOAT = !!gl.getExtension('EXT_color_buffer_float');
  const HS = FLOAT ? 1 : 4;                         // 8비트로 쌓을 때는 두께를 4px 까지로 줄여 담는다

  // --- 셰이더 ----------------------------------------------------------------------
  const TRI = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

  // 붓 자국 하나: 납작붓 날 모양의 얇은 사각형. 획을 따라 촘촘히 찍으면 날이 쓸고 간 자리가 획이 된다
  const DAB_VS = `#version 300 es
layout(location = 0) in vec4 aD;    // 자리 x, y (창 CSS px), 획 안의 자리 u (0..1), 붓 날 각도
uniform vec2 uView;
uniform float uW, uT, uSw;
out vec2 vL;                        // x: 붓 날을 따라 -1..1, y: 붓 두께 방향 -1..1
out float vU;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 ax = vec2(cos(aD.w), sin(aD.w)), ay = vec2(-ax.y, ax.x);
  float w = uW * (1. + uSw * sin(3.1416 * aD.z));                  // 획 가운데서 더 눌러 조금 넓어진다
  vec2 e = vec2(w * .5 + 1., uT * .5 + 1.);
  vec2 p = aD.xy + ax * c.x * e.x + ay * c.y * e.y;
  vL = c * e / vec2(w * .5, uT * .5);
  vU = aD.z;
  gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.);
}`;

  // r: 물감 두께 (CSS px), g: 덮임, b: 물감 색 섞임 × 덮임. 같은 획 안에서는 큰 값을 남긴다 (MAX)
  const DAB_FS = `#version 300 es
precision highp float;
in vec2 vL;
in float vU;
uniform float uW, uLoad, uSeed, uHead, uLen, uNb, uHs;
uniform vec2 uAA;
out vec4 o;
float h1(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h1(i), h1(i + 1.), f); }
void main() {
  float s = vL.x, as = abs(s), d = vU * uLen;
  float br = .45 * n1(s * uNb + uSeed) + .35 * n1(s * uNb * 2.3 + uSeed * 1.7) + .2 * n1(s * uNb * 5.1 + uSeed * 2.9);   // 털 묶음마다 머금은 물감
  float lift = smoothstep(.88, 1., vU);                                             // 붓을 들며 닿는 폭이 조금 준다
  float ext = 1. - .12 * lift - .05 * n1(d / 2.2 + uSeed + sign(s) * 7.);           // 옆 가장자리는 조금 고르지 않다
  float cov = (1. - smoothstep(ext - uAA.x, ext + uAA.x, as)) * (1. - smoothstep(1. - uAA.y, 1. + uAA.y, abs(vL.y)));
  cov *= smoothstep(.3 * lift - .1, .3 * lift + .04, br);                           // 물감이 적은 털만 조금 일찍 떨어진다
  if (cov < .004) discard;
  float x = as / ext, load = uLoad * (1. - .35 * vU);
  float h = load * ((.8 + .3 * br) * (1. - .22 * x * x) + .25 * exp(-pow((x - .8) / .08, 2.)));    // 털 자국, 양옆으로 조금 밀려난 둑
  h *= 1. - smoothstep(.86, 1.01, x);                                               // 가장자리는 둥글게 내려간다
  float w2 = uW * uW, dh = (uHead - vU) * uLen;
  h += .55 * uLoad * exp(-d * d / (.05 * w2));                                      // 처음 댄 자리의 물감 덩어리
  h += .45 * uLoad * exp(-dh * dh / (.04 * w2));                                    // 붓 앞에 밀린 물감 (다 그으면 든 자리의 턱)
  h *= 1. + .22 * (n1(d / (uW * 1.2) + uSeed * 3.) - .5);                           // 눌러 편 물감의 큰 굴곡
  float tint = clamp(.5 + 1.3 * (n1(s * uNb * .7 + uSeed * 5.) - .5) + .4 * (n1(d / uW + uSeed * 2.) - .5), 0., 1.);
  o = vec4(h * cov / uHs, cov, tint * cov, cov);
}`;

  // 다 그은 획을 벽에 얹는다: 앞 획의 결은 반쯤 눌리고 그 위에 새 물감이 쌓인다 (섞기: ONE, ONE_MINUS_SRC_ALPHA)
  const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D uStk;
uniform float uK, uFade;
out vec4 o;
void main() {
  vec4 s = texelFetch(uStk, ivec2(gl_FragCoord.xy), 0) * uFade;
  o = vec4(s.rgb, uK * s.g);
}`;

  // 벽과 같은 조명으로 물감을 칠한다. 두께 지도에서 기울기·그림자·골을 읽는다
  const SHADE_FS = `#version 300 es
precision highp float;
uniform sampler2D uAcc;
uniform vec2 uRes, uWin, uScreen;
uniform float uDpr, uGlob, uSeed, uHs, uWipe;
uniform vec2 uWipeX;
uniform vec3 uDeep, uLite;
uniform float uS, uYh, uEye, uDist, uVig, uExpo, uGrain;
uniform vec3 uAmb, uFill;
out vec4 o;
${ROOM.glsl}

float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(float x) { float i = floor(x), f = fract(x); return mix(hash(vec2(i, 7.)), hash(vec2(i + 1., 7.)), f * f * (3. - 2. * f)); }
ivec2 sz;
vec4 A(ivec2 c) { return texelFetch(uAcc, clamp(c, ivec2(0), sz - 1), 0); }
float H(ivec2 c) { return A(c).r * uHs; }
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }

void main() {
  sz = textureSize(uAcc, 0);
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 a = A(c);
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;          // 창 CSS px, 위에서부터
  vec2 sp = q + uWin;
  vec2 p = vec2((sp.x - .5 * uScreen.x) / uS, uEye + (uYh - sp.y) / uS);    // 벽 위의 자리 (m)
  vec3 Lf = normalize(vec3(-.12 * p.x, 1., .42));                         // 글씨 바로 위에서 벽을 스치는 빛
  vec2 dir = normalize(Lf.xy);
  float tn = Lf.z / length(Lf.xy), h0 = a.r * uHs, sh = 0.;
  for (int i = 1; i <= 7; i++) {                                          // 빛 쪽 물감이 드리운 그림자
    float d = float(i) * .55;
    sh = max(sh, smoothstep(0., .45, H(c + ivec2(round(dir * d * uDpr))) - h0 - d * tn));
  }
  float C = clamp(a.g, 0., 1.);
  if (C < .003 && sh < .003) { o = vec4(0.); return; }
  float hl = H(c - ivec2(1, 0)), hr = H(c + ivec2(1, 0)), hd = H(c - ivec2(0, 1)), hu = H(c + ivec2(0, 1));
  vec3 n = normalize(vec3(-(hr - hl) * .5 * uDpr, -(hu - hd) * .5 * uDpr, 1.));   // 벽 좌표 (y 가 위)
  float cav = clamp(((hl + hr + hu + hd) * .25 - h0) * 1.5, 0., 1.);       // 털 자국 골에는 빛이 덜 든다
  vec3 alb = mix(uDeep, uLite, clamp(a.b / max(a.g, 1e-3), 0., 1.));
  vec3 P = vec3(p, 0.);
  vec3 L, direct = lightAt(P, L);
  vec3 V = normalize(vec3(0., uEye, uDist) - P);
  float lit = 1. - .85 * sh;
  vec3 E = (direct * max(dot(n, L), 0.) + uFill * max(dot(n, Lf), 0.)) * lit
         + (uAmb * (1.2 - .45 * smoothstep(0., 4.5, p.y)) + bounce(P)) * (.72 + .28 * dot(n, vec3(0., .48, .88)));
  E *= 1. - .5 * cav;
  // 광택: 아크릴은 말라도 번들거린다. 빛 쪽으로 기운 둑·턱에 작고 밝은 반사가 맺히고, 위를 향한 면에는 방이 비친다
  float F = .04 + .96 * pow(1. - max(dot(n, V), 0.), 5.);
  float nf = max(dot(n, normalize(Lf + V)), 0.), nl = max(dot(n, normalize(L + V)), 0.);
  vec3 R = reflect(-V, n);
  vec3 col = alb * E + F * (10. * (uFill * pow(nf, 220.) + direct * pow(nl, 220.)) + 2. * (uFill * pow(nf, 40.) + direct * pow(nl, 40.))) * lit
           + F * mix(vec3(.01), vec3(.2, .19, .17), smoothstep(-.35, .75, R.y)) * (uAmb / .22);
  vec2 e = (sp / uScreen - vec2(.5, .55)) * vec2(uScreen.x / uScreen.y, 1.);
  col *= max(0., 1. - uVig * dot(e, e));
  col = pow(aces(col * uExpo), vec3(1. / 2.2));
  float gn = mix(40., 215., hash(gl_FragCoord.xy + uSeed)) / 255.;
  col = mix(col, mix(2. * col * gn, 1. - 2. * (1. - col) * (1. - gn), step(.5, col)), uGrain);
  // 닦아 낼 때: 왼쪽부터 걸레가 지나간 자리는 비고, 가장자리는 걸레 결처럼 고르지 않다
  float edge = mix(uWipeX.x - 40., uWipeX.y + 40., uWipe) + 22. * (vn(q.y / 7.) - .5);
  float keep = uWipe > 0. ? smoothstep(edge - 12., edge + 12., q.x) : 1.;
  o = vec4(col * C, C + (1. - C) * .55 * sh) * uGlob * keep;
}`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); loc[u.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, u.name); }
    return { p, loc };
  }
  const PD = program(DAB_VS, DAB_FS), PC = program(TRI, COMP_FS), PS = program(TRI, SHADE_FS);

  function target(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, FLOAT ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, FLOAT ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb, w, h };
  }
  const drop = (...xs) => xs.forEach((x) => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); } });
  let acc = null, stk = null;                       // 벽에 쌓인 물감, 지금 긋는 획 하나
  const buf = gl.createBuffer(), vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, 16, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribDivisor(0, 1);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.bindVertexArray(null);

  const css = (c) => `rgb(${c.map((x) => Math.round(255 * x ** (1 / 2.2))).join(',')})`;
  function inkFor() {            // 벽이 밝으면 먹색 물감·먹색 밑그림, 어두우면 밝은 회색
    lightWall = ROOM.lightWall(sel);
    [DEEP, LITE] = lightWall ? INK.dark : INK.pale;
    root.style.setProperty('--gw-paint', css(lightWall ? [.05, .05, .055] : DEEP.map((v, i) => (v + LITE[i]) / 2)));
  }
  inkFor();

  // --- 상태 ----------------------------------------------------------------------
  let isOpen = false, tOpen = 0, tHide = 0, freeze = null, override = null, raf = 0;
  let glyphs = [], strokes = [], cur = {}, ghost = null, box = null;
  let lit = { from: .5, to: .5, t0: 0, ms: 1 };
  const ease = (k) => k * k * (3 - 2 * k);
  const val = (tw, now) => tw.from + (tw.to - tw.from) * ease(Math.min(1, (now - tw.t0) / tw.ms));
  const moving = (tw, now) => now - tw.t0 < tw.ms;
  const active = () => root.dataset.theme === 'gallery';
  const clock = () => freeze ?? performance.now() / 1000 - tOpen;   // 연 뒤로 흐른 초
  const rnd = (n) => Array.from({ length: n }, Math.random);
  function view() {                                 // 이 창은 화면 위쪽 가운데에 붙어 있다. 화면을 다 덮을 때(미리보기)는 창이 곧 화면이다
    const W = innerWidth, H = innerHeight, full = W >= screen.width - 1;
    const SW = full ? W : screen.width, SH = full ? H : screen.height;
    return { W, H, SW, SH, S: GT.scale * SH };     // S: 벽 1m 의 CSS px
  }

  // --- 글씨 ----------------------------------------------------------------------
  function texts() {
    const now = new Date(), o = override || {};
    const time = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
    const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).toUpperCase();
    let sky = '';
    if (!weatherEl.hidden) {
      const temp = weatherEl.querySelector('.temp')?.textContent.trim() || '';
      const word = weatherEl.querySelector('.desc')?.firstChild?.textContent.trim() || '';
      sky = `${temp} ${word}`.trim().toUpperCase();
    }
    return { time: o.time ?? time, date: o.date ?? date, sky: o.sky ?? sky };
  }
  // 시각은 홈 왼쪽에 오른쪽 맞춤, 날짜·날씨는 홈 오른쪽에 왼쪽 맞춤. 글자 자리는 기준점에서 글자 높이 단위로 둔다
  function glyph(line, i, str) {
    let xo = 0;
    if (line === 'time') for (let k = i; k < str.length; k++) xo -= adv(line, str[k]);
    else for (let k = 0; k < i; k++) xo += adv(line, str[k]);
    const ch = str[i];
    return { line, idx: i, ch, xo, r: rnd(5), sr: (GL[ch]?.s || []).map(() => rnd(40)), at: [], dur: [], fadeAt: null };
  }
  // 획마다 시작 시각과 걸리는 시간 (초). 큰 글씨는 한 자씩, 작은 글씨는 앞 글자가 끝나기 전에 다음 글자를 시작한다
  function plan(gs, start) {
    let t = start, end = start;
    for (const g of gs) {
      const big = g.line === 'time', sp = big ? SIZE.big.speed : SIZE.small.speed;
      let c = t;
      for (const pts of GL[g.ch]?.s || []) {
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        const d = .05 + len / sp;
        g.at.push(c); g.dur.push(d);
        c += d * .9 + .025;
      }
      end = Math.max(end, c);
      t = big ? c + .04 : t + .075;
    }
    return end;
  }

  function curve(pts, step) {                       // 점들을 지나는 매끈한 곡선을 step(px) 간격으로
    const P = [pts[0], ...pts, pts[pts.length - 1]], d = [];
    for (let i = 1; i < P.length - 2; i++) {
      const [a, b, c, e] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      for (let k = i === 1 ? 0 : 1; k <= 16; k++) {
        const t = k / 16, t2 = t * t, t3 = t2 * t;
        d.push([0, 1].map((j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - e[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + e[j]) * t3)));
      }
    }
    const cum = [0];
    for (let i = 1; i < d.length; i++) cum.push(cum[i - 1] + Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]));
    const len = cum[cum.length - 1], n = Math.max(1, Math.ceil(len / step)), out = [];
    for (let k = 0, j = 1; k <= n; k++) {
      const s = (k / n) * len;
      while (j < d.length - 1 && cum[j] < s) j++;
      const f = cum[j] > cum[j - 1] ? (s - cum[j - 1]) / (cum[j] - cum[j - 1]) : 0;
      out.push([d[j - 1][0] + (d[j][0] - d[j - 1][0]) * f, d[j - 1][1] + (d[j][1] - d[j - 1][1]) * f]);
    }
    return { out, len };
  }

  // 글자 하나의 획들 (창 CSS px). 손으로 쓴 것처럼 글자마다 크기·기울기·높이가 조금씩 다르고, 곧은 획도 살짝 휜다
  function glyphStrokes(g, cap, x, base) {
    const def = GL[g.ch];
    if (!def || !def.s.length) return [];
    const [r0, r1, r2, r3, r4] = g.r, sc = 1 + (r0 - .5) * .09, rot = (r1 - .5) * .05, sl = .07 + (r2 - .5) * .06, dy = (r3 - .5) * .07 * cap;
    const cx = def.w / 2, ox = tab(g.line, g.ch) ? (DIGIT - def.w) / 2 : 0, cs = Math.cos(rot), sn = Math.sin(rot);
    const map = ([px, py]) => {
      let u = (px - cx) * sc, v = (py - .5) * sc;
      u += v * sl;
      [u, v] = [u * cs - v * sn, u * sn + v * cs];
      return [x + (ox + cx + u + (r4 - .5) * .05) * cap, base - (.5 + v) * cap + dy];
    };
    return def.s.map((pts, j) => {
      const sr = g.sr[j];
      const jit = g.line === 'time' ? .025 : .04;    // 작은 글씨일수록 손이 덜 정확하다
      let P = pts.map(([a, b], i) => [a + (sr[(2 + 2 * i) % 30] - .5) * jit, b + (sr[(3 + 2 * i) % 30] - .5) * jit]);
      if (P.length === 2) {
        const [a, b] = P, k = (sr[0] - .5) * .05;
        P = [a, [(a[0] + b[0]) / 2 - (b[1] - a[1]) * k, (a[1] + b[1]) / 2 + (b[0] - a[0]) * k], b];
      }
      return P.map(map);
    });
  }

  function lay() {                                  // 줄마다 기준점 (창 CSS px)
    const { S: S0, SH } = view(), S = S0 * (sel.script || 100) / 100, capB = SIZE.big.cap * S, capS = SIZE.small.cap * S;   // 붓글씨 크기: 설정 (밑줄 높이는 그대로)
    const gx = Math.round(innerWidth / 2 - .25 * capB);
    const bt = Math.round(GT.centre * SH - (GT.eye - GT.hang) * S0 - (BASE - GT.hang) * S0);   // 벽의 BASE 높이가 화면에 오는 줄 (창은 화면 위 끝에 붙어 있다)
    return { S, anchor: { time: [gx, bt], date: [gx + .32 * capB, bt - capB + capS], sky: [gx + .32 * capB, bt] } };
  }
  function paths(g, L) {
    const sz = g.line === 'time' ? SIZE.big : SIZE.small, cap = sz.cap * L.S, [ax, by] = L.anchor[g.line];
    return { W: sz.brush * L.S, pts: glyphStrokes(g, cap, ax + g.xo * cap, by) };
  }
  function bounds(gs, L) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const g of gs) {
      const { W, pts } = paths(g, L);
      for (const s of pts) for (const [x, y] of s) { x0 = Math.min(x0, x - W); x1 = Math.max(x1, x + W); y0 = Math.min(y0, y - W); y1 = Math.max(y1, y + W); }
    }
    return x0 < x1 ? [x0, y0, x1, y1] : null;
  }
  function setSpot(b) {                             // 글씨(또는 칠할 자리) 위에 누를 곳을 놓는다
    if (b) box = b;
    if (!box) return;
    Object.assign(spot.style, { left: `${box[0] - 12}px`, top: `${box[1] - 8}px`, width: `${box[2] - box[0] + 24}px`, height: `${box[3] - box[1] + 16}px` });
  }

  // 숨은 동안: 지금 글씨의 밑그림을 미리 잡아 둔다. 누르면 이 밑그림 그대로 칠한다
  function prepGhost() {
    if (!active() || isOpen) return;
    const tx = texts(), key = JSON.stringify(tx);
    if (!ghost || ghost.key !== key) ghost = { key, gs: ['time', 'date', 'sky'].flatMap((line) => [...tx[line]].map((_, i) => glyph(line, i, tx[line]))) };
    const L = lay(), d = devicePixelRatio || 1;
    setSpot(bounds(ghost.gs, L));
    sk.width = Math.max(1, Math.round(innerWidth * d)); sk.height = Math.max(1, Math.round(innerHeight * d));
    const c = sk.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0);
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = lightWall ? 'rgba(40, 36, 30, .3)' : 'rgba(236, 232, 224, .22)';
    for (const g of ghost.gs) {
      const { pts } = paths(g, L);
      c.lineWidth = g.line === 'time' ? 1.1 : .8;
      for (const s of pts) {
        const { out } = curve(s, 1.5);
        c.beginPath();
        out.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
      }
    }
  }

  // 모든 글자의 붓 자국을 한 버퍼에 담는다 (열 때·글자가 바뀔 때·창 크기가 바뀔 때)
  function geom() {
    const L = lay(), d = devicePixelRatio || 1;
    const list = [], data = [];
    let total = 0;
    for (const g of glyphs) {
      const { W, pts: ps } = paths(g, L);
      const T = Math.max(1.3 / d, .28 * W), step = Math.min(.35, T / 3);
      ps.forEach((pts, j) => {
        const { out, len } = curve(pts, step), sr = g.sr[j], nib = NIB + (sr[30] - .5) * .2, tw = (sr[31] - .5) * .3;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        out.forEach(([x, y], k) => {
          const u = k / (out.length - 1);
          data.push(x, y, u, -(nib + tw * (u - .5)));
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        });
        const m = W / 2 + T + 3;
        list.push({ g, first: total, count: out.length, len, W, T, load: (g.line === 'time' ? .2 : .26) * W * (.8 + .4 * sr[32]), seed: sr[33] * 100, sw: .03 + .1 * sr[34],
          nb: Math.max(1.2, (W * d) / 5), t0: g.at[j], dur: g.dur[j],
          box: [Math.floor((x0 - m) * d), Math.floor((innerHeight - y1 - m) * d), Math.ceil((x1 - x0 + 2 * m) * d) + 2, Math.ceil((y1 - y0 + 2 * m) * d) + 2] });
        total += out.length;
      });
    }
    strokes = list.sort((a, b) => a.t0 - b.t0);
    setSpot(bounds(glyphs.filter((g) => g.fadeAt === null), L));
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data.length ? data : [0, 0, 0, 0]), gl.DYNAMIC_DRAW);
  }

  // --- 열기·닫기·바뀜 ---------------------------------------------------------------
  function paintIn() {
    if (!isOpen || !active()) return;
    tOpen = performance.now() / 1000 - (reduce.matches ? 100 : 0); tHide = 0;
    cur = texts();
    const gs = ghost && ghost.key === JSON.stringify(cur) ? ghost.gs : null;   // 밑그림을 봤으면 그대로 칠한다
    ghost = null;
    const mk = (line) => (gs ? gs.filter((g) => g.line === line) : [...cur[line]].map((_, i) => glyph(line, i, cur[line])));
    const T = mk('time'), D = mk('date'), K = mk('sky');
    const e1 = plan(T, .15), e2 = plan(D, e1 - .3);
    plan(K, (e1 - .3 + e2) / 2);
    glyphs = [...T, ...D, ...K];
    geom(); kick();
    if (reduce.matches) cv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }
  function paintOut() { tHide = performance.now() - (reduce.matches ? 1e4 : 0); kick(); }

  function refresh() {                              // 바뀐 글자만 지우고 다시 칠한다
    if (!isOpen && !tHide) { prepGhost(); return; }
    if (!isOpen || !active() || tHide || !glyphs.length) return;
    const next = texts(), t = clock();
    let start = t + .3;
    for (const line of ['time', 'date', 'sky']) {
      const a = cur[line], b = next[line];
      if (a === b) continue;
      let redo;
      if (line === 'time' && a.length === b.length) redo = (i) => a[i] !== b[i];   // 숫자 폭이 같아 자리가 그대로다
      else {
        let from = 0;
        if (line !== 'time') while (from < a.length && from < b.length && a[from] === b[from]) from++;
        redo = (i) => i >= from;
      }
      for (const g of glyphs) if (g.line === line && g.fadeAt === null && redo(g.idx)) g.fadeAt = t;
      const ng = [...b].map((_, i) => i).filter(redo).map((i) => glyph(line, i, b));
      start = plan(ng, start) + .1;
      glyphs.push(...ng);
      cur[line] = b;
    }
    geom(); kick();
  }
  let pend = 0;
  const soon = () => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; refresh(); }); };

  function sync() {
    const on = active(), open = on && !stage.classList.contains('hidden');
    cv.hidden = !on;
    if (open && !isOpen) { isOpen = true; paintIn(); } else if (!open && isOpen) {
      isOpen = false;
      if (on) paintOut(); else { glyphs = []; strokes = []; }
    }
    spot.hidden = !on;
    spot.classList.toggle('empty', !open);
    spot.querySelector('.gw-tip').textContent = open ? 'Wipe' : 'Paint';
    spot.setAttribute('aria-label', open ? 'Wipe the lettering off the wall' : 'Paint the time on the wall');
    if (on && !open && !tHide) prepGhost();
  }
  // 누른 뒤에는 마우스가 그 자리를 떠났다 돌아올 때까지 다음 안내(밑그림·Paint/Wipe)를 띄우지 않는다
  spot.addEventListener('click', () => { spot.classList.add('rest'); document.getElementById(isOpen ? 'tuck' : 'reveal').click(); });
  spot.addEventListener('pointerleave', () => spot.classList.remove('rest'));
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(sync).observe(stage, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(soon).observe(weatherEl, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  addEventListener('resize', () => { if (isOpen && glyphs.length) { geom(); kick(); } else if (!isOpen && !tHide) prepGhost(); });
  (function tick() {                                 // 분이 바뀌면 바뀐 숫자만 다시 칠한다
    setTimeout(() => { tick(); refresh(); }, 60000 - (Date.now() % 60000) + 40);
  })();

  // 설정에서 고른 방 (조명이 바뀌면 글씨도 그 빛으로 다시 그린다)
  const tauri = window.__TAURI__;
  tauri?.core?.invoke('get_config').then((c) => { sel = ROOM.pick(c?.gallery); inkFor(); kick(); }).catch(() => {});
  tauri?.event?.listen('gallery-room', (e) => { sel = ROOM.pick(e.payload); inkFor(); kick(); });
  tauri?.event?.listen('gallery-frames', (e) => {
    const l = e.payload?.lamps || [], m = e.payload?.main || null;
    if (JSON.stringify([l, m]) !== JSON.stringify([lamps, mainAt])) { lamps = l; mainAt = m; kick(); }
  });

  // 음악: 틀면 벽 조명이 밝아진다 (wings.js 가 받아 둔 재생 정보를 읽는다)
  setInterval(() => {
    if (!isOpen || !active()) return;
    const m = typeof mu === 'undefined' ? null : mu, want = m ? (m.playing ? 1 : .72) : .5;
    if (want !== lit.to) { const now = performance.now(); lit = { from: val(lit, now), to: want, t0: now, ms: 900 }; kick(); }
  }, 1000);

  // --- 그리기 ----------------------------------------------------------------------
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  function loop(now) { raf = 0; if (active() && draw(now)) raf = requestAnimationFrame(loop); }

  function build(t) {                               // t 초의 벽: 시작한 획을 차례로 찍어 쌓는다
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fb);
    gl.viewport(0, 0, acc.w, acc.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let busy = false;
    for (const s of strokes) {
      const fade = s.g.fadeAt === null ? 1 : Math.max(0, 1 - (t - s.g.fadeAt) / .35);
      if (s.g.fadeAt !== null) busy = true;
      if (t < s.t0) { busy = true; continue; }
      if (fade <= 0) continue;
      const k = (t - s.t0 - .04) / (s.dur - .04);   // 처음 0.04초는 붓을 대고 누른다
      if (k < 1) busy = true;
      const head = ease(Math.min(1, Math.max(0, k)));
      const n = Math.min(s.count, Math.round(head * (s.count - 1)) + 1);
      gl.scissor(...s.box);
      gl.bindFramebuffer(gl.FRAMEBUFFER, stk.fb);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(PD.p); gl.bindVertexArray(vao);
      gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      const u = PD.loc;
      gl.uniform2f(u.uView, innerWidth, innerHeight);
      gl.uniform1f(u.uW, s.W); gl.uniform1f(u.uT, s.T); gl.uniform1f(u.uSw, s.sw); gl.uniform1f(u.uLoad, s.load); gl.uniform1f(u.uSeed, s.seed);
      gl.uniform1f(u.uHead, head); gl.uniform1f(u.uLen, s.len); gl.uniform1f(u.uNb, s.nb); gl.uniform1f(u.uHs, HS);
      const d = devicePixelRatio || 1;
      gl.uniform2f(u.uAA, 2 / (s.W * d), 2 / (s.T * d));
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, s.first * 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fb);
      gl.useProgram(PC.p); gl.bindVertexArray(null);
      gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, stk.t);
      gl.uniform1i(PC.loc.uStk, 0); gl.uniform1f(PC.loc.uK, .55); gl.uniform1f(PC.loc.uFade, fade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    return busy;
  }

  function shade(now, gone) {
    const { W, SW, SH, S } = view(), d = devicePixelRatio || 1;
    const Yh = GT.centre * SH - (GT.eye - GT.hang) * S, lv = ROOM.dimmed(sel, val(lit, now)), amb = .4 + .6 * lv, li = ROOM.lamp(sel);   // 색온도·밝기를 입힌 조명 (바탕과 같게)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.useProgram(PS.p); gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, acc.t);
    const u = PS.loc;
    gl.uniform1i(u.uAcc, 0);
    gl.uniform2f(u.uRes, cv.width, cv.height); gl.uniform1f(u.uDpr, d);
    gl.uniform2f(u.uWin, W >= SW ? 0 : (SW - W) / 2, 0); gl.uniform2f(u.uScreen, SW, SH);
    gl.uniform1f(u.uGlob, 1); gl.uniform1f(u.uWipe, gone && ease(gone));
    gl.uniform2f(u.uWipeX, box ? box[0] : 0, box ? box[2] : innerWidth); gl.uniform1f(u.uSeed, Math.random() * 100); gl.uniform1f(u.uHs, HS);
    gl.uniform3fv(u.uDeep, DEEP); gl.uniform3fv(u.uLite, LITE);
    gl.uniform1f(u.uS, S); gl.uniform1f(u.uYh, Yh); gl.uniform1f(u.uEye, GT.eye); gl.uniform1f(u.uDist, GT.dist);
    gl.uniform1f(u.uVig, li.vignette); gl.uniform1f(u.uExpo, li.exposure); gl.uniform1f(u.uGrain, sel.grain === 'off' ? 0 : GT.grain);
    for (const [k, v] of Object.entries({ ...ROOM.lightU(li, lv, mainAt || GT.hang, sel), ...ROOM.lightX(li, lamps) })) {   // 가운데 그림을 겨눈 조명과 둘레 액자의 핀 조명 (바탕과 같은 빛)
      if (u[k] == null) continue;
      if (typeof v === 'number') gl.uniform1f(u[k], v);
      else if ('int' in v) gl.uniform1i(u[k], v.int);
      else if ('v' in v) gl[`uniform${v.n}fv`](u[k], v.v);
      else gl[`uniform${v.length}fv`](u[k], v);
    }
    gl.uniform3fv(u.uFill, li.color.map((v) => v * FILL * amb));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function draw(now) {
    const d = devicePixelRatio || 1, bw = Math.max(1, Math.round(innerWidth * d)), bh = Math.max(1, Math.round(innerHeight * d));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    if (!acc || acc.w !== bw || acc.h !== bh) { drop(acc, stk); acc = target(bw, bh); stk = target(bw, bh); }
    const gone = tHide ? Math.min(1, (now - tHide) / 700) : 0;   // 닦아 내기
    if (!glyphs.length || gone >= 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, bw, bh);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (gone >= 1) { glyphs = []; strokes = []; tHide = 0; prepGhost(); }
      return false;
    }
    const t = clock();
    if (glyphs.some((g) => g.fadeAt !== null && t - g.fadeAt > .4)) {   // 다 지운 글자는 버린다
      glyphs = glyphs.filter((g) => g.fadeAt === null || t - g.fadeAt <= .4);
      geom();
    }
    const busy = build(t);
    shade(now, gone);
    return freeze === null && (busy || (tHide && gone < 1) || moving(lit, now));
  }

  // 미리보기에서 칠하는 중간을 멈춰 보기: __gw.at(.5) / __gw.at(null) / __gw.replay() / __gw.text({ time: '9:41' })
  // 방 바꿔 보기 (조명·벽 색에 따라 글씨의 빛과 물감이 바뀐다): __gw.room({ paint: 'cream', light: 'leaf' })
  window.__gw = {
    at(s) { freeze = s; kick(); },
    replay() { if (isOpen) paintIn(); },
    text(o) { override = o; refresh(); },
    room(g) { sel = ROOM.pick({ ...sel, ...g }); inkFor(); kick(); },
  };
  sync();
})();

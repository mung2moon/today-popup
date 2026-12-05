// Glass: 물빛 위에 떠 있는 리퀴드 글래스 알약 하나, 그 안에 시계. 배경만 쓰는 테마 (2026-12-05 추가).
// - 유리: 둥근 알약의 거리장(SDF)으로 가장자리일수록 뒤를 크게 휘게 읽는다 (빨강·초록·파랑을 조금씩 다르게 → 무지개 테두리).
//   안쪽은 살짝 흐리고, 테두리에 가는 빛줄기, 커서 쪽 테두리가 더 밝게 빛난다. 알약 밑에는 옅은 그림자.
// - 커서: Rust(desktop.rs watch_pointer)가 1초에 60번 커서 자리를 알려 준다. 유리 뒤에 같은 모양의 '그림자 커서'를 그려,
//   커서가 알약 위를 지나가면 유리 속에서 휘어 보인다 (유리 밖에서는 그리지 않는다 — 진짜 커서와 겹치기만 하므로).
//   커서가 움직이면 뒤의 물(배경)이 그 자리에서 잔물결로 일렁인다.
// - 배경: textures/glass/bg.jpg 가 있으면 그 사진, 없으면 임시 무늬 (사진은 나중에 넣기로 함, 2026-12-05 사용자)
// - 가볍게: 평소 1초에 30장, 커서가 움직이는 동안 60장, 배터리면 15장, 바탕화면이 가려지면 멈춘다. 다른 테마로 가면 GPU 자원을 돌려준다
// - 유리 두 가지 (looks.glass.style): thick = 두껍고 투명한 입체 유리 (윗면은 그대로 비치고 둥근 베벨에서만 휨, 바닥에 무지개 코스틱),
//   thin = 첫 시안 (안쪽이 흐린 얇은 유리). 커밋 7858393 이 thin 만 있던 때
// - 설정 Glass 꾸미기: looks.glass.clock ('24' | '12'), style. 미리보기 wall.html?theme=glass&clock=12&style=thin
(() => {
  const root = document.documentElement, host = document.querySelector('.scene.glass');
  const tauri = window.__TAURI__, q = new URLSearchParams(location.search);
  const active = () => root.dataset.theme === 'glass';
  const BG = 'textures/glass/bg.jpg';
  const FPS = 30, MOVE_FPS = 60, BATTERY_FPS = 15;
  const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';

  const pick = (l, base = {}) => { const v = { ...base, ...(l || {}) }; return { clock: v.clock === '12' ? '12' : '24', style: v.style === 'thin' ? 'thin' : 'thick' }; };
  let want = pick({ clock: q.get('clock'), style: q.get('style') });

  const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

  const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;          // 캔버스 픽셀
uniform float uS;           // CSS 1px 이 캔버스 몇 픽셀인가
uniform vec4 uBox;          // 알약 가운데 xy, 반폭·반높이 (캔버스 픽셀, 아래가 0)
uniform vec3 uMouse;        // 커서 xy (캔버스 픽셀, 아래가 0), z = 화면 안에 있나
uniform float uVel;         // 최근 커서 빠르기 (0~1)
uniform float uTime;
uniform sampler2D uText, uBg;
uniform vec2 uBgRes;
uniform float uHasBg;
uniform float uThick;       // 1 = 두꺼운 유리 (사진 같은 입체), 0 = 얇은 유리 (첫 시안)

float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }

// 다각형까지의 거리 (안쪽이 음수). 커서 화살표 모양에 쓴다
float sdPoly(vec2 p, vec2 v[7]) {
  float d = dot(p - v[0], p - v[0]), s = 1.;
  for (int i = 0, j = 6; i < 7; j = i, i++) {
    vec2 e = v[j] - v[i], w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.;
  }
  return s * sqrt(d);
}

// 뒤의 물. 사진이 있으면 사진, 없으면 임시 무늬. lod 는 흐림 (사진의 밉맵 단계)
vec3 water(vec2 p, float lod) {
  // 커서가 지나간 자리의 잔물결
  vec2 dm = p - uMouse.xy;
  float r = length(dm) / uS;
  p += (r > .5 ? dm / (r * uS) : vec2(0.)) * sin(r * .09 - uTime * 7.) * exp(-r / 110.) * uVel * 7. * uS * uMouse.z;
  vec2 uv = p / uRes;
  if (uHasBg > .5) {
    float sa = uRes.x / uRes.y, ta = uBgRes.x / uBgRes.y;
    vec2 k = sa > ta ? vec2(1., ta / sa) : vec2(sa / ta, 1.);
    return textureLod(uBg, (uv - .5) * k + .5, lod).rgb;
  }
  // 임시 무늬: 짙은 물빛 바탕에 가는 빛줄기 격자 (굴절이 보이게)
  vec2 g = p / uS / 90. + vec2(sin(p.y / uS * .012 + uTime * .2), cos(p.x / uS * .01 - uTime * .15)) * .25;
  vec2 f = abs(fract(g) - .5);
  float line = smoothstep(.47 - lod * .02, .5, max(f.x, f.y));
  vec3 base = mix(vec3(.10, .20, .36), vec3(.30, .45, .66), uv.y * .7 + .15 * sin(uv.x * 5. + uTime * .1));
  return base + line * vec3(.75, .65, .8) * .6;
}

// 유리 뒤에만 그리는 그림자 커서 (Windows 기본 화살표 모양, 끝이 커서 자리)
vec4 ghost(vec2 p) {
  vec2 v[7] = vec2[7](vec2(0, 0), vec2(0, 17), vec2(4, 13), vec2(7, 20), vec2(9, 19), vec2(6, 12), vec2(12, 12));
  vec2 c = (p - uMouse.xy) / uS * vec2(1., -1.);
  float d = sdPoly(c, v);
  float a = smoothstep(.8, -.2, d - 1.) * uMouse.z;   // 흰 테두리까지
  vec3 col = mix(vec3(1.), vec3(0.), smoothstep(.4, -.4, d));
  return vec4(col, a);
}
vec3 behind(vec2 p, float lod) { vec4 g = ghost(p); return mix(water(p, lod), g.rgb, g.a); }

void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 c = uBox.xy, hb = uBox.zw;
  float R = hb.y;                                  // 알약: 짧은 쪽 반이 모서리 반지름
  float sd = sdBox(p - c, hb, R);
  float aa = 1.2 * uS;

  vec3 bg = water(p, 0.);
  if (uThick > .5) {
    // 두꺼운 유리의 그림자: 오른쪽 아래로, 넓고 옅게
    float sh = sdBox(p - c - vec2(6., -12.) * uS, hb, R);
    bg *= 1. - .2 * exp(-max(sh, 0.) / (24. * uS)) * smoothstep(-30. * uS, 0., sh);
    // 유리를 지나 모인 빛(코스틱): 왼쪽 위에서 온 빛이 오른쪽 아래 바닥에 무지개 띠로 맺힌다
    vec2 oc = vec2(16., -18.) * uS;
    vec2 q = p - c - oc;
    vec2 nc = normalize(q / hb);
    // 아래쪽 가장자리 전체를 따라 맺히고, 빛이 비스듬히 오는 오른쪽 끝에서 더 세다
    float side = smoothstep(-.15, .55, dot(nc, vec2(0., -1.))) * (.55 + .45 * smoothstep(-.6, .9, nc.x))
               + .6 * pow(smoothstep(.2, .95, dot(nc, normalize(vec2(1., -1.)))), 2.);
    float sq = sdBox(q, hb, R);
    vec3 band = vec3(exp(-pow((sq + 4. * uS) / (11. * uS), 2.)), exp(-pow((sq + 10. * uS) / (11. * uS), 2.)), exp(-pow((sq + 16. * uS) / (11. * uS), 2.)));
    band = mix(vec3(dot(band, vec3(.333))), band, .65);                                  // 무지개는 옅게, 흰빛에 섞어
    bg += band * side * .32 + side * .05 * smoothstep(0., -30. * uS, sq);
  } else {
    // 알약 밑 그림자: 아래로 조금 내려 옅게
    float sh = sdBox(p - c + vec2(0., 10. * uS), hb, R);
    bg *= 1. - .28 * exp(-max(sh, 0.) / (26. * uS)) * smoothstep(-20. * uS, 0., sh);
  }

  if (sd > aa) { o = vec4(bg, 1.); return; }

  // 바깥쪽을 가리키는 방향 (거리장의 기울기)
  vec2 e = vec2(1., 0.);
  vec2 n = normalize(vec2(sdBox(p - c + e, hb, R) - sdBox(p - c - e, hb, R), sdBox(p - c + e.yx, hb, R) - sdBox(p - c - e.yx, hb, R)) + 1e-5);
  float depth = max(-sd, 0.);
  vec2 toM = uMouse.xy - p;
  float mDist = length(toM) / uS;
  vec2 tuv = (p - (c - hb)) / (2. * hb);
  float t = texture(uText, tuv).a;
  float ts = texture(uText, tuv + vec2(0., 2.5 * uS) / (2. * hb)).a;

  if (uThick > .5) {
    // 두꺼운 유리: 윗면은 평평해 거의 그대로 비치고, 둥근 가장자리(베벨)에서만 크게 휜다
    float bev = hb.y * .42;
    float x = clamp(depth / bev, 0., 1.);
    float u = 1. - x;
    float sl = min(u / sqrt(max(1. - u * u, 1e-3)), 6.);   // 둥근 베벨의 기울기 (가장자리에서 가파르다)
    vec2 off = -n * sl / 6. * bev * .8 + (p - c) * -.035;   // 두께만큼 살짝 확대돼 보인다 (유리 뒤 커서가 어긋나 보이게)
    vec3 col;
    col.r = behind(p + off * 1.00, 0.).r;
    col.g = behind(p + off * 1.16, 0.).g;
    col.b = behind(p + off * 1.32, 0.).b;
    vec3 N = normalize(vec3(n * sl * .45, 1.));
    float fr = pow(1. - N.z, 2.);                         // 비스듬할수록 반사가 세다
    col = mix(col, vec3(.97, .98, 1.), .04 + fr * .55);
    // 빛: 왼쪽 위의 해, 그리고 커서 쪽 빛
    vec3 L1 = normalize(vec3(-.45, .65, .6));
    float spec = pow(max(dot(reflect(-L1, N), vec3(0., 0., 1.)), 0.), 40.) * 1.1;
    vec3 L2 = normalize(vec3(normalize(toM + 1e-3) * .75, .65));
    spec += pow(max(dot(reflect(-L2, N), vec3(0., 0., 1.)), 0.), 30.) * exp(-mDist / 300.) * .9 * uMouse.z;
    col += spec;
    float yy = (p.y - c.y) / hb.y;
    // 위쪽에 비친 바깥 조명 (천장의 넓은 조명이 비친 띠): 알약 안쪽 위에 좁은 알약 모양, 위는 밝고 아래로 갈수록 옅어지다 끝이 또렷하다
    vec2 hbx = vec2(hb.x - hb.y * .5, hb.y * .3);
    float hl = sdBox(p - c - vec2(0., hb.y * .5), hbx, hbx.y);
    float hv = clamp((p.y - (c.y + hb.y * .2)) / (hb.y * .6), 0., 1.);
    col += smoothstep(1.5 * uS, -1.5 * uS, hl) * (.03 + .42 * hv * hv) * smoothstep(0., 6. * uS, -hl + 3. * uS);
    col += .3 * exp(-pow((depth - bev * .92) / (1.4 * uS), 2.)) * smoothstep(.1, -.6, yy);   // 아래쪽 안에 비친 테두리 선
    col *= 1. - .3 * exp(-depth / (1.1 * uS));                                                // 바깥 윤곽의 가는 어두운 선
    col += exp(-depth / (1.8 * uS)) * (pow(max(dot(n, normalize(vec2(-.4, 1.))), 0.), 2.) * .7 + .12);
    col = mix(col, col * .72, ts * .45);
    col = mix(col, vec3(.99), t);
    o = vec4(mix(bg, col, smoothstep(aa, -aa, sd)), 1.);
    return;
  }

  float bevel = hb.y * .62;
  float k = 1. - clamp(depth / bevel, 0., 1.);
  float bend = k * k * k;                          // 가장자리일수록 크게 휜다
  float amp = bevel * .9;
  vec2 inward = -n * bend * amp;
  vec2 mag = (p - c) * -.06;                       // 안쪽은 살짝 확대
  float lod = 1.4;
  vec2 j = vec2(1.6, .9) * uS;
  vec3 col;
  col.r = (behind(p + mag + inward * 1.00 + j, lod).r + behind(p + mag + inward * 1.00 - j, lod).r) * .5;
  col.g = (behind(p + mag + inward * 1.07 + j.yx, lod).g + behind(p + mag + inward * 1.07 - j.yx, lod).g) * .5;
  col.b = (behind(p + mag + inward * 1.14 - j * vec2(1., -1.), lod).b + behind(p + mag + inward * 1.14 + j * vec2(1., -1.), lod).b) * .5;

  // 유리 빛: 조금 밝고 차갑게, 가장자리 안쪽은 살짝 어둡게
  col = mix(col, vec3(.85, .9, 1.), .07) * (1. - .18 * bend);
  // 테두리 빛줄기: 위·왼쪽 위에서 오는 빛 + 커서 쪽
  vec2 L = normalize(vec2(-.5, 1.));
  float rim = exp(-depth / (2.2 * uS));
  float spec = pow(max(dot(n, L), 0.), 3.) * .55 + .12;
  spec += pow(max(dot(n, normalize(toM + 1e-3)), 0.), 6.) * exp(-mDist / 260.) * .9 * uMouse.z;
  col += rim * spec;
  col += exp(-depth / (14. * uS)) * .05;          // 테두리 안쪽의 옅은 빛

  // 시계 글자 (유리 위에 얹힌 흰 글자와 아주 옅은 그림자)
  col = mix(col, col * .7, ts * .5);
  col = mix(col, vec3(.98, .98, 1.), t);

  float inside = smoothstep(aa, -aa, sd);
  o = vec4(mix(bg, col, inside), 1.);
}`;

  let cv = null, gl = null, U = {}, texT = null, texB = null, bgRes = [1, 1], hasBg = 0;
  let raf = 0, last = 0, sim = 0, shownMin = '', box = [0, 0, 1, 1], lastMove = -1e9;
  const mouse = { x: -1e4, y: -1e4, on: 0, vel: 0, px: 0, py: 0 };
  const tc = document.createElement('canvas'), tx = tc.getContext('2d');

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('glass shader', gl.getShaderInfoLog(s));
    return s;
  }
  function makeTex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return t;
  }

  function setup() {
    cv = document.createElement('canvas');
    host.append(cv);
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) { console.error('glass: WebGL2 없음'); return false; }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error('glass link', gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const k of ['uRes', 'uS', 'uBox', 'uMouse', 'uVel', 'uTime', 'uText', 'uBg', 'uBgRes', 'uHasBg', 'uThick']) U[k] = gl.getUniformLocation(prog, k);
    texT = makeTex(); texB = makeTex();
    loadBg();
    resize();
    return true;
  }

  // 배경 사진: 있으면 밉맵까지 만들어 쓴다 (없으면 임시 무늬)
  function loadBg() {
    const img = new Image();
    img.src = BG;
    img.decode().then(() => {
      if (!gl) return;
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      bgRes = [img.naturalWidth, img.naturalHeight]; hasBg = 1;
    }).catch(() => {});
  }

  const scale = () => Math.min(devicePixelRatio || 1, 2);
  function resize() {
    if (!cv) return;
    const s = scale(), w = Math.round(innerWidth * s), h = Math.round(innerHeight * s);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    shownMin = '';                                 // 알약 크기를 다시 잰다
  }

  function timeText() {
    const d = new Date();
    let h = d.getHours();
    if (want.clock === '12') h = h % 12 || 12;
    return `${want.clock === '12' ? h : String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  // 시계 글자를 알약 크기의 캔버스에 그려 올린다. 알약 크기는 글자 폭에 맞춘다 (1분에 한 번, 화면 크기가 바뀌면)
  function drawText() {
    const s = scale(), W = cv.width, H = cv.height;
    const ph = Math.round(Math.min(H * .19, W * .11));          // 알약 높이
    const fs = Math.round(ph * .56);
    const str = timeText();
    tx.font = `300 ${fs}px ${FONT}`;
    const tw = tx.measureText(str).width;
    const pw = Math.round(tw + ph * 1.15);
    box = [W / 2, H * .54, pw / 2, ph / 2];
    tc.width = pw; tc.height = ph;
    tx.clearRect(0, 0, pw, ph);
    tx.font = `300 ${fs}px ${FONT}`;
    tx.fillStyle = '#fff'; tx.textAlign = 'center'; tx.textBaseline = 'middle';
    tx.fillText(str, pw / 2, ph / 2 + fs * .04);
    gl.bindTexture(gl.TEXTURE_2D, texT);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    shownMin = str + want.clock + W + 'x' + H;
    void s;
  }

  function draw() {
    if (!gl) return;
    const key = timeText() + want.clock + cv.width + 'x' + cv.height;
    if (key !== shownMin) drawText();
    const s = scale();
    gl.uniform2f(U.uRes, cv.width, cv.height);
    gl.uniform1f(U.uS, s);
    gl.uniform4f(U.uBox, ...box);
    gl.uniform3f(U.uMouse, mouse.x, mouse.y, mouse.on);
    gl.uniform1f(U.uVel, mouse.vel);
    gl.uniform1f(U.uTime, sim);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texT); gl.uniform1i(U.uText, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texB); gl.uniform1i(U.uBg, 1);
    gl.uniform2f(U.uBgRes, bgRes[0], bgRes[1]);
    gl.uniform1f(U.uHasBg, hasBg);
    gl.uniform1f(U.uThick, want.style === 'thick' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop(ts) {
    if (!gl) { raf = 0; return; }
    raf = requestAnimationFrame(loop);
    const b = document.body.classList;
    if (b.contains('paused')) { last = ts; return; }
    const moving = ts - lastMove < 1500;
    const fps = b.contains('battery') ? BATTERY_FPS : moving ? MOVE_FPS : FPS;
    if (ts - last < 1000 / fps - 4) return;
    const dt = Math.min((ts - last) / 1000, .25);
    last = ts;
    sim += dt;
    // 커서 빠르기: 움직인 거리로 올리고 천천히 가라앉힌다
    const s = scale(), dx = (mouse.x - mouse.px) / s, dy = (mouse.y - mouse.py) / s;
    mouse.px = mouse.x; mouse.py = mouse.y;
    mouse.vel = Math.min(1, mouse.vel * Math.exp(-dt * 1.6) + Math.hypot(dx, dy) / 900);
    draw();
  }

  // 커서 자리 (CSS 픽셀, 창 왼쪽 위 기준) → 캔버스 픽셀 (아래가 0)
  function point(cx, cy) {
    if (!cv) return;
    const s = scale();
    mouse.x = cx * s; mouse.y = cv.height - cy * s;
    mouse.on = cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight ? 1 : 0;
    lastMove = performance.now();
  }
  if (tauri) tauri.event.listen('wall-pointer', (e) => { const [x, y] = e.payload; const d = devicePixelRatio || 1; point(x / d - screenX, y / d - screenY); });
  else addEventListener('pointermove', (e) => point(e.clientX, e.clientY));

  function start() {
    if (!gl && !setup()) return;
    tauri?.core.invoke('watch_pointer', { on: true }).catch(() => {});
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }
  function release() {
    if (active() || !cv) return;
    tauri?.core.invoke('watch_pointer', { on: false }).catch(() => {});
    cancelAnimationFrame(raf); raf = 0;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    cv = gl = texT = texB = null; U = {}; hasBg = 0; shownMin = '';
  }

  const setLook = (looks) => { want = pick(looks?.glass, want); if (active()) { start(); draw(); } };
  let ready = Promise.resolve();
  if (tauri) {
    ready = Promise.race([tauri.core.invoke('get_config').then((c) => { want = pick(c?.looks?.glass, want); }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    tauri.event.listen('theme-look', (e) => setLook(e.payload));
  }
  addEventListener('resize', () => { resize(); draw(); });
  new MutationObserver(() => (active() ? ready.then(() => active() && start()) : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (active()) ready.then(() => active() && start());
  // 미리보기: ?mx=700&my=480 이면 커서를 그 자리에 둔 것으로 (찍어 보기용)
  if (q.get('mx')) setInterval(() => { point(+q.get('mx'), +q.get('my')); mouse.vel = .6; }, 200);
})();

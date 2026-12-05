// Rain: 비 오는 날 창문. 김 서린 유리 너머로 바깥 풍경이 흐리게 보이고, 빗방울이 맺혔다 미끄러지며 그 자리만 맑게 비친다. 배경만 쓰는 테마 (2026-12-05 추가).
// - 원리: 화면을 격자로 나눠 칸마다 해시 난수로 물방울 하나씩 (저장하는 상태가 없다). 물방울 값을 높이로 보고 기울기만큼 사진을 비켜 읽어 굴절을 흉내 낸다.
//   흐림은 사진의 밉맵 단계를 골라 읽는다 (물방울·물방울이 지나간 자국은 낮은 단계 = 맑게, 나머지는 높은 단계 = 김 서림).
// - 빗방울 셰이더는 "Heartfelt" (Martijn Steinrucken aka BigWings, 2017, https://www.shadertoy.com/view/ltffzl) 를 옮긴 것이다.
//   라이선스 CC BY-NC-SA 3.0 (비상업·출처 표시·같은 조건). Lively Wallpaper 의 "Rain"(rocksdanister/rain) 도 같은 셰이더를 쓴다.
//   이 파일의 셰이더 부분은 같은 라이선스를 따른다. 창밖 사진·출처는 textures/rain/SOURCES.txt
// - 가볍게: 화면 CSS 픽셀 크기로 그린다 (물방울이 부드러워 기기 픽셀까지 필요 없다). 1초에 30장, 배터리면 15장, 바탕화면이 가려지면 멈춘다.
//   다른 테마로 가면 캔버스와 GPU 자원을 돌려준다
// - 설정 Rain 꾸미기: looks.rain.pic (도시·숲·바다), looks.rain.amount (보슬비·비·폭우).
//   미리보기는 wall.html?theme=rain&pic=forest&amount=heavy&t=30
(() => {
  const root = document.documentElement, host = document.querySelector('.scene.rain');
  const tauri = window.__TAURI__, q = new URLSearchParams(location.search);
  const active = () => root.dataset.theme === 'rain';

  const PICS = { city: 'textures/rain/city.jpg', forest: 'textures/rain/forest.jpg', sea: 'textures/rain/sea.jpg' };
  const AMOUNT = { light: .3, normal: .6, heavy: .92 };   // 빗방울 양 (셰이더 rainAmount)
  const FPS = 30, BATTERY_FPS = 15;

  const pick = (l, base = {}) => {
    const v = { ...base, ...(l || {}) };
    return { pic: PICS[v.pic] ? v.pic : 'city', amount: v.amount in AMOUNT ? v.amount : 'normal' };
  };
  let want = pick({ pic: q.get('pic'), amount: q.get('amount') });

  const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

  const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uRes, uTexRes;
uniform float uTime, uRain, uFade;
#define S(a, b, t) smoothstep(a, b, t)

// ---- Heartfelt (BigWings, CC BY-NC-SA 3.0) 의 빗방울 -----------------------------
vec3 N13(float p) {
  vec3 p3 = fract(vec3(p) * vec3(.1031, .11369, .13787));
  p3 += dot(p3, p3.yzx + 19.19);
  return fract(vec3((p3.x + p3.y) * p3.z, (p3.x + p3.z) * p3.y, (p3.y + p3.z) * p3.x));
}
float N(float t) { return fract(sin(t * 12345.564) * 7658.76); }
float Saw(float b, float t) { return S(0., b, t) * S(1., b, t); }

// 흘러내리는 큰 물방울 한 층: x = 물방울, y = 지나간 자국 (자국 자리는 김이 닦여 맑다)
vec2 DropLayer(vec2 uv, float t) {
  vec2 UV = uv;
  uv.y += t * .75;
  vec2 a = vec2(6., 1.), grid = a * 2.;
  vec2 id = floor(uv * grid);
  uv.y += N(id.x);                                   // 칸 줄마다 출발을 어긋나게
  id = floor(uv * grid);
  vec3 n = N13(id.x * 35.2 + id.y * 2376.1);
  vec2 st = fract(uv * grid) - vec2(.5, 0);
  float x = n.x - .5;
  float y = UV.y * 20.;
  float wiggle = sin(y + sin(y));                    // 좌우로 꾸불꾸불
  x += wiggle * (.5 - abs(x)) * (n.z - .5);
  x *= .7;
  float ti = fract(t + n.z);
  y = (Saw(.85, ti) - .5) * .9 + .5;                 // 천천히 맺혔다가 갑자기 미끄러진다
  vec2 p = vec2(x, y);
  float d = length((st - p) * a.yx);
  float mainDrop = S(.4, .0, d);
  float r = sqrt(S(1., y, st.y));
  float cd = abs(st.x - x);
  float trail = S(.23 * r, .15 * r * r, cd);
  float trailFront = S(-.02, .02, st.y - y);
  trail *= trailFront * r * r;
  y = UV.y;
  y = fract(y * 10.) + (st.y - .5);
  float dd = length(st - vec2(x, y));
  float droplets = S(.3, 0., dd);                    // 자국을 따라 남는 잔방울
  float m = mainDrop + droplets * r * trailFront;
  return vec2(m, trail);
}

// 제자리에 맺혔다 사라지는 작은 물방울
float StaticDrops(vec2 uv, float t) {
  uv *= 40.;
  vec2 id = floor(uv);
  uv = fract(uv) - .5;
  vec3 n = N13(id.x * 107.45 + id.y * 3543.654);
  vec2 p = (n.xy - .5) * .7;
  float d = length(uv - p);
  float fade = Saw(.025, fract(t + n.z));
  return S(.3, 0., d) * fract(n.z * 10.) * fade;
}

vec2 Drops(vec2 uv, float t, float l0, float l1, float l2) {
  float s = StaticDrops(uv, t) * l0;
  vec2 m1 = DropLayer(uv, t) * l1;
  vec2 m2 = DropLayer(uv * 1.85, t) * l2;
  float c = S(.3, 1., s + m1.x + m2.x);
  return vec2(c, max(m1.y * l0, m2.y * l1));
}
// ---- 여기까지 Heartfelt ------------------------------------------------------------

// 사진을 화면에 덮어 맞춘 자리 (가운데 기준, 남는 쪽을 자른다)
vec2 cover(vec2 UV) {
  float sa = uRes.x / uRes.y, ta = uTexRes.x / uTexRes.y;
  vec2 k = sa > ta ? vec2(1., ta / sa) : vec2(sa / ta, 1.);
  return (UV - .5) * k + .5;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec2 UV = gl_FragCoord.xy / uRes;
  float t = uTime * .05;                             // Lively 기본 빠르기 (0.2 × 0.25)
  uv *= 1.8;                                         // 물방울 크기 (작을수록 굵다)

  float staticDrops = S(-.5, 1., uRain) * 2.;
  float layer1 = S(.25, .75, uRain);
  float layer2 = S(.0, .5, uRain);
  vec2 c = Drops(uv, t, staticDrops, layer1, layer2);
  vec2 e = vec2(.001, 0.);
  float cx = Drops(uv + e, t, staticDrops, layer1, layer2).x;
  float cy = Drops(uv + e.yx, t, staticDrops, layer1, layer2).x;
  vec2 n = vec2(cx - c.x, cy - c.x) * .5;            // 물방울의 기울기 = 굴절해서 비켜 읽는 거리

  // 흐림: 밉맵 단계. 사진 폭이 화면을 덮는 배율만큼 더해 화면 크기와 상관없이 같은 흐림이 되게
  float base = log2(uTexRes.y / uRes.y);
  float maxBlur = mix(4.6, 6.2, uRain), minBlur = 1.2;
  float focus = mix(maxBlur - c.y * 2.5, minBlur, S(.1, .2, c.x));
  vec2 tuv = cover(UV + n);
  // 높은 단계를 그대로 읽으면 네모 결이 보여서, 둘레 네 곳을 더 읽어 섞는다
  float lod = max(0., focus + base);
  vec2 px = exp2(lod) / uTexRes * .6;
  vec3 col = textureLod(uTex, tuv, lod).rgb * .4
    + (textureLod(uTex, tuv + vec2(px.x, px.y * .3), lod).rgb + textureLod(uTex, tuv - vec2(px.x, px.y * .3), lod).rgb
     + textureLod(uTex, tuv + vec2(-px.x * .3, px.y), lod).rgb + textureLod(uTex, tuv - vec2(-px.x * .3, px.y), lod).rgb) * .15;

  // 흐린 날: 채도를 낮추고 조금 어둡고 푸르게 (물방울 속은 덜)
  float L = dot(col, vec3(.299, .587, .114));
  float dull = mix(.28, .12, S(.1, .2, c.x));
  col = mix(col, vec3(L), dull) * vec3(.93, .96, 1.) * mix(.95, 1.05, S(.1, .2, c.x));
  col *= 1. - dot(UV - .5, UV - .5) * .7;            // 가장자리 어둡게
  o = vec4(col * uFade, 1.);
}`;

  let cv = null, gl = null, prog = null, tex = null, U = {}, shown = '', texRes = [1, 1];
  let raf = 0, last = 0, sim = +(q.get('t') || 0), fade = 0, loading = 0;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('rain shader', gl.getShaderInfoLog(s));
    return s;
  }

  function setup() {
    cv = document.createElement('canvas');
    host.append(cv);
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) { console.error('rain: WebGL2 없음'); return false; }
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error('rain link', gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const k of ['uTex', 'uRes', 'uTexRes', 'uTime', 'uRain', 'uFade']) U[k] = gl.getUniformLocation(prog, k);
    resize();
    return true;
  }

  function resize() {
    if (!cv) return;
    const w = Math.max(1, Math.round(innerWidth)), h = Math.max(1, Math.round(innerHeight));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (gl) gl.viewport(0, 0, w, h);
  }

  // 창밖 사진을 읽어 밉맵까지 만든다. 다 되기 전에는 이전 사진(또는 검정)을 그대로 둔다
  function loadPic(name) {
    const id = ++loading, img = new Image();
    img.decoding = 'async';
    img.src = PICS[name];
    img.decode().catch(() => {}).then(() => {
      if (id !== loading || !gl || !img.naturalWidth) return;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (tex) gl.deleteTexture(tex);
      tex = t; texRes = [img.naturalWidth, img.naturalHeight]; shown = name;
      draw();
    });
  }

  function draw() {
    if (!gl || !tex) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(U.uTex, 0);
    gl.uniform2f(U.uRes, cv.width, cv.height);
    gl.uniform2f(U.uTexRes, texRes[0], texRes[1]);
    gl.uniform1f(U.uTime, sim);
    gl.uniform1f(U.uRain, AMOUNT[want.amount]);
    gl.uniform1f(U.uFade, fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop(ts) {
    if (!gl) { raf = 0; return; }
    raf = requestAnimationFrame(loop);
    const b = document.body.classList;
    if (b.contains('paused')) { last = ts; return; }
    if (ts - last < 1000 / (b.contains('battery') ? BATTERY_FPS : FPS) - 4) return;
    const dt = Math.min((ts - last) / 1000, .25);
    last = ts;
    if (!tex) return;
    sim += dt;
    fade = Math.min(1, fade + dt / 1.4);            // 처음 1.4초에 걸쳐 나타난다
    draw();
  }

  function start() {
    if (!gl && !setup()) return;
    if (shown !== want.pic) loadPic(want.pic);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }

  // 다른 테마로 바뀌면 장면이 사라진 뒤 캔버스와 GPU 자원을 돌려준다
  function release() {
    if (active() || !cv) return;
    cancelAnimationFrame(raf); raf = 0; loading++;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
    cv = gl = prog = tex = null; U = {}; shown = ''; fade = 0;
  }

  const setLook = (looks) => { want = pick(looks?.rain, want); if (active()) { start(); draw(); } };
  let ready = Promise.resolve();
  if (tauri) {
    ready = Promise.race([tauri.core.invoke('get_config').then((c) => { want = pick(c?.looks?.rain, want); }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    tauri.event.listen('theme-look', (e) => setLook(e.payload));
  }
  addEventListener('resize', () => { resize(); draw(); });
  new MutationObserver(() => (active() ? ready.then(() => active() && start()) : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (active()) ready.then(() => active() && start());
})();

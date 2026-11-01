// Court 위젯: 판 대신 클레이 코트 바닥에 흰 라인처럼 칠한 글씨 (날짜·날씨·할 일 목록).
// 글씨는 바닥 위(세상 좌표, 미터)에 놓고 바탕화면과 같은 카메라(court-cam.js)로 찍는다. 그래서 코트 라인과 같은 원근으로 눕는다.
// 빛은 배경 창(court.js)이 1분마다 보내는 '화면 위쪽 띠의 바닥색'을 한낮 흙색으로 나눠 얻는다. 숫자 조각의 그림자가 지나가면
// 글씨도 어두워지고, 밤에는 조명 색을 띤다. 창은 투명해서 흙이 덮인 만큼 바탕(진짜 흙)이 비친다.
// 도구는 여닫을 때만 지나간다: 열면 라인 브러시가 줄마다 쓸어 흙을 걷어 내고, 숨기면 드래그 매트가 띠마다 지나가며 흙으로 덮는다
// (다 덮이면 글씨는 남지 않는다). 할 일 줄을 누르면 그 줄 글자만 흙에 반쯤 덮이고(끝냄) 다시 누르면 걷힌다. 목록은 휠로 굴려 더 본다.
// 미리보기: court-preview.html?t=10:20 (배경과 겹쳐 보여 준다)
(() => {
  const root = document.documentElement;
  const stage = document.getElementById('stage');
  const weatherEl = document.getElementById('weather');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fixedT = new URLSearchParams(location.search).get('t');
  const active = () => root.dataset.theme === 'court';
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
  const ease = (k) => k * k * (3 - 2 * k);
  const rgba = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  function clockNow() {
    const d = new Date();
    if (fixedT) { const [h, m] = fixedT.split(':').map(Number); d.setHours(h, m); }
    return d;
  }

  // --- 바닥 위 배치 (세상 좌표, 미터) -------------------------------------------------------------
  const XL = -6.4, XR = 6.4;                          // 코트의 두 서비스 라인을 북쪽으로 늘인 선. 글씨 블록 양 끝을 맞춘다
  const Y = { head: 14, rule: 13.55, label: 12.95, list: 12.05 };   // 기준선 (코트 가운데에서 북쪽으로). list = 목록 첫 줄
  const SIZE = { head: .4, small: .34, tag: .32, item: .55 };   // 글자 크기 (em = m). 할 일은 모두 같은 크기
  const PITCH = .9, ROWS = 5;                         // 할 일 줄 간격 · 한 번에 보이는 줄 (더 있으면 다음 줄이 흙 속으로 흐려지며 비치고, 휠로 굴린다)
  const VIEW = [Y.list - ROWS * PITCH + .2, Y.list + .63];   // 목록이 보이는 띠 [아래, 위]. 아래 0.45m · 위 0.15m 는 흐려지는 자리
  const FIXED = ['head', 'rule', 'label', 'track'];   // 붙박인 칸. track = 목록 오른쪽의 굴림 막대 (할 일이 다 안 보일 때만)
  const DUST = { done: .72, hidden: 1 };            // 흙에 덮인 정도 (1 = 다 덮임). 끝낸 일의 글자 · 숨긴 탭 (완전히 사라진다)
  const INK = [238, 233, 222];                        // 흰 칠 (한낮 햇빛 아래 보이는 색)
  const CLAY = [183, 95, 73];                         // 한낮 햇빛 아래 흙색. 빛 = 바닥색 ÷ 이것 (court.js 기본값으로 그린 10:20 장면의 글씨 자리에서 그늘 아닌 곳의 중앙값)
  const NIGHT = [.86, .87, 1.55];                     // 배경 창이 없을 때 쓰는 밤빛 (21:40 장면의 같은 자리 ÷ CLAY)
  const FAM = { lat: '"Archivo Wide", "Pretendard Variable", sans-serif', kor: '"Pretendard Variable", "Malgun Gothic", sans-serif' };
  const BRISTLE = [62, 48, 38], WOOD = [158, 116, 72], HANDLE = [182, 142, 92], MESH = [40, 48, 44], ROPE = [214, 204, 172];

  // --- 화면 요소 -------------------------------------------------------------------------------
  const cv = document.createElement('canvas');
  cv.className = 'cl-canvas';
  cv.hidden = true;
  const spot = document.createElement('button');      // 글씨 자리: 숨었으면 블록 전체(쓸어 드러내기), 열렸으면 위 세 줄(덮기)
  spot.className = 'cl-spot';
  spot.hidden = true;
  spot.innerHTML = '<span class="cl-tip"></span>';
  document.body.append(cv, spot);
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) { root.classList.add('cl-nogl'); spot.remove(); return; }

  // --- 셰이더: 화면 점 → 원근 전 점 (court.js keystone 의 역) → 바닥에 칠한 층을 읽어 그 자리 빛을 곱한다 ------------
  const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;
  const FS = `#version 300 es
precision highp float;
uniform sampler2D uPaint, uObj, uL0, uL1;
uniform vec2 uRes, uWin, uScreen;
uniform float uDpr, uPersp, uLfrac, uMix, uSeed;
uniform vec3 uClay, uInk;
out vec4 o;
float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;      // 창 CSS px (위에서부터)
  vec2 s = q + uWin;                                                  // 화면 CSS px
  float W = uScreen.x, H = uScreen.y;
  float y = (sqrt(1. + 2. * uPersp * s.y / H) - 1.) * H / uPersp;     // 원근 전 줄
  float x = W * .5 + (s.x - W * .5) / (1. + uPersp * y / H);
  vec2 uv = (vec2(x, y) - uWin) * uDpr / uRes;
  vec4 p = texture(uPaint, uv), b = texture(uObj, uv);
  vec2 wq = uRes / uDpr;                                              // 창 가장자리에 걸린 도구 그림자는 부드럽게 사라진다
  float edge = smoothstep(0., 36., q.x) * smoothstep(0., 36., wq.x - q.x) * smoothstep(0., 24., wq.y - q.y);
  p *= edge; b *= edge;
  if (p.a + b.a < .003) { o = vec4(0.); return; }
  vec2 lu = vec2(s.x / W, s.y / (H * uLfrac));
  vec3 L = mix(texture(uL0, lu).rgb, texture(uL1, lu).rgb, uMix) * 255. / uClay;    // 그 자리에 닿는 빛 (1 = 한낮 해)
  float g = 1. + .07 * (hash(gl_FragCoord.xy + uSeed) - .5);                        // 필름 결
  vec3 ink = min(uInk / 255. * L * g, 1.) * p.a;
  vec3 obj = min(b.rgb * L * g, vec3(b.a));                                          // 미리 곱한 알파
  o = vec4(obj + ink * (1. - b.a), b.a + p.a * (1. - b.a));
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
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); loc[u.name] = gl.getUniformLocation(p, u.name); }
    return { p, loc };
  }
  const PR = program(VS, FS);
  function texture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }
  const tPaint = texture(), tObj = texture(), tL = [texture(), texture()];
  function upload(t, src, premul) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }

  // --- 빛: 배경 창이 보낸 바닥색 (바뀌면 배경처럼 0.9초 동안 섞어 넘어간다) --------------------------------------
  const light = { from: 0, to: 0, t0: 0, have: false, frac: .34 };
  function fallbackLight() {                        // 배경 창이 아직 없을 때: 해에 맞춘 한 가지 빛
    if (light.have) return;
    const { dayK } = courtSun(clockNow());
    const c = CLAY.map((v, i) => Math.round(clamp(v * mix(NIGHT[i], 1, dayK), 0, 255)));
    for (const t of tL) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...c, 255])); }
  }
  function takeLight(m) {
    if (!m?.url) return;
    const img = new Image();
    img.onload = () => {
      const next = light.have ? 1 - light.to : 0;
      upload(tL[next], img, false);
      if (light.have) Object.assign(light, { from: light.to, to: next, t0: performance.now() });
      else { upload(tL[1], img, false); Object.assign(light, { from: 0, to: 0, t0: 0, have: true }); }
      light.frac = m.frac || .34;
      kick();
    };
    img.src = m.url;
  }
  const lightMix = (now) => (light.from === light.to ? 1 : clamp((now - light.t0) / 900));
  window.__TAURI__?.event?.listen('court-light', (e) => takeLight(e.payload));
  addEventListener('message', (e) => { if (e.data?.type === 'court-light') takeLight(e.data); });   // 미리보기
  function askLight() {
    if (window.__TAURI__?.event) window.__TAURI__.event.emitTo('wall', 'court-light-ask').catch(() => {});
    else if (parent !== window) parent.postMessage({ type: 'court-light-ask' }, '*');
  }

  // --- 무늬: 바닥에 붙은 흙먼지 (세상 크기 2cm/px, 반복) ----------------------------------------------------
  function smooth(N, cell) {                         // N×N 값 잡음 0..1. cell px 마다 점 하나를 부드럽게 이었다 (가장자리가 이어져 반복해도 이음매가 없다)
    const n = N / cell, s = document.createElement('canvas');
    s.width = s.height = n + 2;
    const sg = s.getContext('2d'), sd = sg.createImageData(n + 2, n + 2), val = Array.from({ length: n * n }, Math.random);
    for (let y = 0; y < n + 2; y++) for (let x = 0; x < n + 2; x++) { const i = (y * (n + 2) + x) * 4; sd.data[i] = val[(y % n) * n + (x % n)] * 255; sd.data[i + 3] = 255; }
    sg.putImageData(sd, 0, 0);
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(s, .5, .5, n + 1, n + 1, 0, 0, N + cell, N + cell);
    const d = g.getImageData(0, 0, N, N).data, out = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) out[i] = d[i * 4] / 255;
    return out;
  }
  function tile(N, alpha) {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d'), d = g.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const a = alpha(i); d.data[i * 4 + 3] = Math.round(clamp(a) * 255); }
    g.putImageData(d, 0, 0);
    return c;
  }
  const PAT = (() => {
    const a = smooth(512, 2), b = smooth(512, 32), h = smooth(256, 2);
    const fine = tile(512, (i) => (Math.max(0, (a[i] - .62) * 2.2) + Math.max(0, (b[i] - .7) * 1.2)) * .7);   // 쓸고 나서도 군데군데 남은 흙
    const heavy = tile(256, (i) => .9 + .1 * h[i]);                                                           // 덮은 흙 (조금 고르지 않게)
    const marks = document.createElement('canvas');                                                            // 드래그 매트가 남긴 가는 결
    marks.width = 8; marks.height = 256;
    const mg = marks.getContext('2d');
    for (let y = 0; y < 256; y++) { const v = Math.random() * 2 - 1; mg.fillStyle = v > 0 ? `rgba(255,236,220,${v * .07})` : `rgba(30,10,4,${-v * .09})`; mg.fillRect(0, y, 8, 1); }
    return { fine, heavy, marks };
  })();
  const pattern = (c, img) => { const p = c.createPattern(img, 'repeat'); p.setTransform(new DOMMatrix().scale(.02)); return p; };

  // --- 글자 ------------------------------------------------------------------------------------
  const mc = document.createElement('canvas').getContext('2d');
  function setFont(c, r) { c.font = `${r.weight} 100px ${FAM[r.fam]}`; c.fontStretch = r.stretch; c.letterSpacing = `${r.track * 100}px`; }
  function measure(r) { setFont(mc, r); r.w = r.text ? (mc.measureText(r.text).width - r.track * 100) / 100 : 0; }
  // 글자 한 줄: 기준선 (x, y) m, 크기 size (em = m), 자간 track (em). 넘치면 72% 까지 줄이고, 그래도 넘치면 뒤를 줄임표로
  function run(text, fam, weight, size, x, y, { track = 0, align = 'left', stretch = 'normal', max = Infinity } = {}) {
    const r = { text, fam, weight, size, track, stretch, y };
    measure(r);
    if (r.w * r.size > max) {
      r.size = Math.max(r.size * .72, max / r.w);
      while (r.w * r.size > max && r.text.length > 1) { r.text = `${r.text.slice(0, -2)}…`; measure(r); }
    }
    r.x = align === 'right' ? x - r.w * r.size : x;
    return r;
  }
  const lat = (text, size, x, y, o = {}) => run(text, 'lat', 600, size, x, y, { stretch: 'expanded', ...o });
  const plain = (s) => String(s).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

  let today = window.todayData || null;
  function texts() {
    const now = clockNow(), day = (o) => now.toLocaleDateString('en-GB', o).replace(/,/g, '').toUpperCase();
    let sky = '';
    if (!weatherEl.hidden) {
      const temp = weatherEl.querySelector('.temp')?.textContent.trim() || '';
      const word = weatherEl.querySelector('.desc')?.firstChild?.textContent.trim() || '';
      sky = `${temp}  ${word}`.trim().toUpperCase();
    }
    return { date: day({ weekday: 'long', day: 'numeric', month: 'long' }), dateShort: day({ weekday: 'short', day: 'numeric', month: 'short' }), sky, todos: today?.todos || [] };
  }

  // 칸 = 같이 칠하고 덮는 글자 묶음. 위 세 칸(날짜·날씨, 줄, 라벨)은 제자리에, 할 일은 한 줄씩 칸이 되어 목록과 함께 굴러간다
  function finish(s) {
    s.rest = s.done ? DUST.done : 0;
    s.sig = JSON.stringify([s.runs.map((r) => [r.text, +r.x.toFixed(3), r.size]), s.bar, s.rest]);
    s.rect = rectOf(s);
    s.textRect = s.item ? rectOf({ runs: [s.runs[1]] }) : null;   // 끝내면 이 글자만 덮인다 (프로젝트 이름은 묶음 전체의 것)
    return s;
  }
  function layoutFixed(d) {
    const sky = lat(d.sky, SIZE.head, XR, Y.head, { track: .2, align: 'right', max: 5.6 });
    const room = XR - XL - sky.w * sky.size - (d.sky ? .9 : 0);
    let date = lat(d.date, SIZE.head, XL, Y.head, { track: .2 });
    if (date.w * date.size > room) date = lat(d.dateShort, SIZE.head, XL, Y.head, { track: .2, max: room });   // 길면 SUN 1 NOV
    const left = d.todos.filter((t) => !t.done).length;
    const tag = !d.todos.length ? 'TODAY' : left ? 'NEXT UP' : 'ALL DONE';
    return {
      head: finish({ runs: [date, sky] }),
      rule: finish({ runs: [], bar: [XL, XR, Y.rule - .025, Y.rule + .025] }),      // 코트 라인처럼 5cm 폭
      label: finish({ runs: [lat(tag, SIZE.small, XL, Y.label, { track: .24 }), lat(left ? `${left} LEFT` : '', SIZE.small, XR, Y.label, { track: .24, align: 'right' })] }),
      track: finish({ runs: [], bar: d.todos.length > ROWS ? [XR + .42, XR + .48, VIEW[0] + .5, VIEW[1] - .2] : null, track: true }),
    };
  }
  // 할 일은 WORKLOG 순서 그대로 (끝낸 일도 제자리에서 흙에 반쯤 덮인다). 프로젝트 이름은 묶음의 첫 줄에만 쓴다. 줄의 y 는 기준선 0 에서 잰다
  function layoutRows(d) {
    if (!d.todos.length) return [finish({ id: '-', runs: [run('오늘은 정해진 일이 없어요', 'kor', 500, SIZE.item, XL, 0, { max: XR - XL })] })];
    const tags = d.todos.map((t, i) => (t.project && t.project !== d.todos[i - 1]?.project ? t.project.toUpperCase() : ''));
    const tagW = tags.some(Boolean) ? clamp(Math.max(...tags.map((s) => lat(s, SIZE.tag, 0, 0, { track: .14 }).w * SIZE.tag)) + .8, 2.4, 5.2) : 0;
    return d.todos.map((t, i) => finish({
      id: String(t.id), item: t, done: !!t.done,
      runs: [lat(tags[i], SIZE.tag, XL, 0, { track: .14, max: tagW - .6 }), run(plain(t.text), 'kor', 500, SIZE.item, XL + tagW, 0, { max: XR - XL - tagW })],
    }));
  }
  function rectOf(s) {                              // 칸이 차지하는 바닥 [x0, x1, 아래 y, 위 y] (m, 여유 20cm)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of s.runs) {
      if (!r.text) continue;
      x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w * r.size); y0 = Math.min(y0, r.y - .22 * r.size); y1 = Math.max(y1, r.y + .84 * r.size);
    }
    if (s.bar) { x0 = Math.min(x0, s.bar[0]); x1 = Math.max(x1, s.bar[1]); y0 = Math.min(y0, s.bar[2]); y1 = Math.max(y1, s.bar[3]); }
    return x0 < x1 ? [x0 - .2, x1 + .2, y0 - .2, y1 + .2] : null;
  }

  // --- 칸 상태와 지나가는 도구 ------------------------------------------------------------------------
  // view: 지금 바닥에 칠해진 글자, dust: 지금 덮인 흙 (열림 0, 숨김 DUST.hidden), q: 차례로 지나갈 것 { tool: brush·drag·fade, to, dir, x0, x1, band, t0, dur }
  // 브러시·매트는 지나간 쪽이 to 만큼, 아직 안 지나간 쪽이 dust 만큼 덮여 있다. fade 는 칸 전체가 고르게 to 로 간다.
  // 끝낸 일은 따로: r 만큼 그 줄의 글자만 덮이고, 누르면 rf 동안 0.24초에 걸쳐 바뀐다 (도구는 지나가지 않는다)
  const blank = () => ({ runs: [], rest: 0, sig: '', rect: null, textRect: null });
  const fixed = Object.fromEntries(FIXED.map((k) => [k, { view: blank(), dust: DUST.hidden, q: [], r: 0, rf: null }]));
  let rows = [];                                    // 할 일 줄 칸 (i = 목록에서 몇 번째)
  let passes = [];                                  // 드래그 매트 (매트와 그 뒤에 남는 결을 그린다)
  let isOpen = false, laid = false;
  let scroll = 0, scrollTo = 0, wheelT = 0, lastT = 0;   // 목록을 굴린 양 (줄 단위). scrollTo 를 향해 부드럽게 따라간다
  const slots = () => [...FIXED.map((k) => fixed[k]), ...rows];
  const maxScroll = () => Math.max(0, rows.length - ROWS);
  const lane = (s) => (s.i !== undefined || s === fixed.track ? 1 : 0);   // 0 = 위 띠 (날짜·줄·라벨), 1 = 목록 띠
  const rowY = (s) => (s.i === undefined ? 0 : Y.list - (s.i - scroll) * PITCH);   // 칸의 기준선 (붙박인 칸은 0 = 제자리)
  const inView = (s) => s.i === undefined || (rowY(s) > VIEW[0] - .7 && rowY(s) < VIEW[1] + .3);
  const absRect = (s) => { const r = s.view.rect, y = rowY(s); return r && [r[0], r[1], r[2] + y, r[3] + y]; };
  const frontAt = (a, now) => { const k = ease(clamp((now - a.t0) / a.dur)); return a.dir > 0 ? mix(a.x0, a.x1, k) : mix(a.x1, a.x0, k); };
  const has = (v) => v.runs.some((r) => r.text) || !!v.bar;
  const sweepMs = (w) => 260 + w * 26;             // 라인 브러시: 1초에 약 38m (실제보다 빨리 감는다)
  const tooling = (now) => slots().some((s) => s.q.some((a) => a.tool !== 'fade')) || passes.some((p) => now < p.t0 + p.dur);
  function dustAt(s, now) {                         // 지금 칸이 덮인 정도 (fade 가 진행 중이면 그 사이 값)
    const a = s.q[0];
    return a?.tool === 'fade' && now >= a.t0 ? mix(s.dust, a.to, ease(clamp((now - a.t0) / a.dur))) : s.dust;
  }
  const rAt = (s, now) => (s.rf && now >= s.rf.t0 ? mix(s.rf.from, s.rf.to, ease(clamp((now - s.rf.t0) / s.rf.dur))) : s.r);
  function settle(s) { if (s.rf) { s.r = s.rf.to; s.rf = null; } }

  function brush(s, t0) {                           // 라인 브러시로 줄을 따라 쓸어 흙을 걷어 낸다
    const [x0, x1, yB, yT] = absRect(s);
    s.q.push({ tool: 'brush', to: 0, dir: 1, x0: x0 - .5, x1: x1 + .5, band: [yB, yT], t0, dur: sweepMs(x1 - x0) });
  }
  function drag(band, dir, t0, dur, x0 = XL - 2.7, x1 = XR + 2.7) {   // 드래그 매트 한 번 (뒤 가장자리가 x0 → x1)
    const p = { band, dir, x0, x1, t0, dur };
    passes.push(p);
    return p;
  }
  function openAll(now) {                           // 숨김 → 열기: 목록을 맨 위로 돌리고, 위 줄부터 차례로 브러시가 지나간다
    scroll = scrollTo = 0;
    let i = 0, end = now;
    const after = [];
    for (const s of slots()) {
      s.q = [];
      s.dust = DUST.hidden;
      settle(s);
      if (!has(s.view) || !inView(s) || reduce.matches) { s.dust = 0; continue; }
      if (s.i >= ROWS || s === fixed.track) { after.push(s); continue; }
      brush(s, now + 90 + i++ * 80);
      end = Math.max(end, s.q[0].t0 + s.q[0].dur * .5);
    }
    for (const s of after) s.q.push({ tool: 'fade', to: 0, t0: end, dur: 360 });   // 흐려지는 자리에 비치는 다음 줄과 굴림 막대는 브러시 없이 뒤따라 드러난다
    if (reduce.matches) cv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }
  function hideAll(now) {                           // 열기 → 숨김: 드래그 매트가 위 띠 → 목록 띠(돌아서)
    passes = passes.filter((p) => now < p.t0 + p.dur);
    [[VIEW[1] + .02, 14.6], [VIEW[0] - .1, VIEW[1] + .02]].forEach(([yB, yT], li) => {
      const dir = li ? -1 : 1, t0 = now + 40 + li * 480, p = reduce.matches ? null : drag([yB, yT], dir, t0, 560);
      for (const s of slots().filter((s) => lane(s) === li)) {
        s.dust = has(s.view) ? dustAt(s, now) : 0;
        s.q = [];
        settle(s);
        if (!p || !inView(s)) { s.dust = DUST.hidden; continue; }
        s.q.push({ tool: 'drag', to: DUST.hidden, dir, x0: p.x0, x1: p.x1, t0, dur: p.dur });
      }
    });
  }
  // 내용이 바뀌면 그 자리에서 바로 바꿔 칠한다 (도구는 여닫을 때만). 끝냄·되살림은 그 줄의 글자만 살짝 덮이거나 걷힌다
  function relayout(now = performance.now()) {
    if (!active()) return;
    const d = texts(), F = layoutFixed(d), old = new Map(rows.map((r) => [r.id, r]));
    for (const k of FIXED) if (fixed[k].view.sig !== F[k].sig) fixed[k].view = F[k];
    rows = layoutRows(d).map((nv, i) => {
      const r = old.get(nv.id) || { id: nv.id, view: blank(), dust: isOpen ? 0 : DUST.hidden, q: [], r: nv.rest, rf: null };
      r.i = i;
      if (r.view.sig === nv.sig) return r;
      const flip = old.has(nv.id) && r.view.rest !== nv.rest;
      r.view = nv;
      if (isOpen && laid && flip && !reduce.matches) r.rf = { from: rAt(r, now), to: nv.rest, t0: now, dur: 240 };
      else { r.r = nv.rest; r.rf = null; }
      return r;
    });
    scrollTo = clamp(scrollTo, 0, maxScroll());
    scroll = clamp(scroll, 0, maxScroll());
    laid = true;
    placeDom(); flat = true; kick();
  }
  function step(now) {                              // 다 지나간 도구는 결과를 남기고 빠진다
    for (const s of slots()) {
      while (s.q.length && now >= s.q[0].t0 + s.q[0].dur) s.dust = s.q.shift().to;
      if (s.rf && now >= s.rf.t0 + s.rf.dur) settle(s);
    }
    passes = passes.filter((p) => now < p.t0 + p.dur + 3200);
  }
  const busy = (now) => slots().some((s) => s.q.length || s.rf) || passes.length > 0 || lightMix(now) < 1 || scroll !== scrollTo || scrollTo !== Math.round(scrollTo);

  // 할 일 줄을 누르면: app.js 가 체크를 저장한다 (같은 할 일 객체의 done 이 바뀐다). 그다음 바뀐 칸만 다시 칠한다
  function toggle(r) {
    const it = r?.view.item;
    if (!it || !isOpen) return;
    const li = document.querySelector(`#todos li[data-id="${CSS.escape(String(it.id))}"]`);
    if (li) li.dispatchEvent(new PointerEvent('pointerdown'));
    else it.done = !it.done;
    relayout();
  }
  // 휠: 한 칸(100px) = 한 줄. 터치패드처럼 줄 사이에서 멈추면 가까운 줄에 맞춘다. 여닫는 동안은 굴리지 않는다
  addEventListener('wheel', (e) => {
    if (!active() || stage.classList.contains('setting')) return;
    e.stopPropagation();                             // Court 에는 '굴려서 펼치기'가 없다 (숨어 있어도 app.js 의 무대 휠 처리로 보내지 않는다)
    if (!isOpen || !maxScroll() || tooling(performance.now())) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
    scrollTo = clamp(scrollTo + px / 100, 0, maxScroll());
    wheelT = performance.now();
    btns.forEach((b) => b.classList.remove('rest'));
    kick();
  }, { capture: true, passive: true });
  function follow(now) {                            // scroll 이 scrollTo 를 따라간다 (0.08초 지수 감쇠 = 튀지 않는 스프링). 움직였으면 true
    const dt = Math.min(50, now - lastT);
    lastT = now;
    if (now - wheelT > 160) scrollTo = Math.round(scrollTo);
    if (scroll === scrollTo) return false;
    scroll += (scrollTo - scroll) * (1 - Math.exp(-dt / 80));
    if (Math.abs(scrollTo - scroll) < .002) scroll = scrollTo;
    return true;
  }

  // --- 그리기 ----------------------------------------------------------------------------------
  function view() {                                 // 이 창은 화면 위쪽 가운데에 붙어 있다. 화면을 다 덮을 때(인사)는 창이 곧 화면이다
    const W = innerWidth, H = innerHeight, full = W >= screen.width - 1;
    const SW = full ? W : screen.width, SH = full ? H : screen.height;
    return { W, H, SW, SH, wx: full ? 0 : (SW - W) / 2, wy: 0, d: devicePixelRatio || 1, cam: courtCamera(SW, SH) };
  }
  function toWorld(c, v, x0, y0, k) {               // 그리기 좌표 (a, b) → 바닥 (x0 + a·k, y0 − b·k) m, 원근 전 창 픽셀로
    const { S, CX, CY, TILT } = v.cam, ky = Math.cos(TILT), d = v.d;
    c.setTransform(S * k * d, 0, 0, S * ky * k * d, (CX + S * x0 - v.wx) * d, (CY - S * ky * y0 - v.wy) * d);
  }
  const proj = (v, x, y, z = 0) => { const [px, py] = v.cam.P(x, y, z); return [(px - v.wx) * v.d, (py - v.wy) * v.d]; };
  function poly(c, v, pts) { c.beginPath(); pts.forEach(([x, y, z = 0], i) => { const [px, py] = proj(v, x, y, z); i ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath(); c.fill(); }
  function bar(c, v, a, b, w) { const p = proj(v, ...a), q = proj(v, ...b); c.lineWidth = w * v.cam.S * v.d; c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); }
  function ink(c, v, vw, dy) {                      // 칸의 글자와 줄을 흰 칠로 (dy = 칸 기준선)
    for (const r of vw.runs) { if (!r.text) continue; setFont(c, r); toWorld(c, v, r.x, r.y + dy, r.size / 100); c.fillText(r.text, 0, 0); }
    if (!vw.bar) return;
    const [x0, x1, y0, y1] = vw.bar;
    toWorld(c, v, 0, dy, 1);
    if (!vw.track) { c.fillRect(x0, -y1, x1 - x0, y1 - y0); return; }
    // 굴림 막대: 옅게 칠한 길 위에 지금 보이는 만큼의 토막 (굴리면 따라 내려간다)
    const span = y1 - y0, len = Math.max(.6, span * ROWS / Math.max(ROWS, rows.length)), top = y1 - (span - len) * (maxScroll() ? scroll / maxScroll() : 0);
    c.globalAlpha = .2; c.fillRect(x0, -y1, x1 - x0, span);
    c.globalAlpha = 1; c.fillRect(x0, -top, x1 - x0, len);
  }

  const fp = document.createElement('canvas'), fo = document.createElement('canvas'), fs = document.createElement('canvas');   // 칠 · 도구 · 흙 덮개 (원근 전)
  function paint(v, now) {
    const c = fp.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.clearRect(0, 0, fp.width, fp.height);
    c.fillStyle = '#fff';
    for (const k of FIXED) ink(c, v, fixed[k].view, 0);
    c.save();                                        // 할 일 줄은 목록 띠 안에만
    toWorld(c, v, 0, 0, 1);
    c.beginPath(); c.rect(XL - 1, -VIEW[1], XR - XL + 2, VIEW[1] - VIEW[0]); c.clip();
    for (const r of rows) if (inView(r)) ink(c, v, r.view, rowY(r));
    c.restore();
    toWorld(c, v, 0, 0, 1);
    c.globalCompositeOperation = 'destination-out';
    for (const [y0, y1] of [[VIEW[0], VIEW[0] + .45], [VIEW[1], VIEW[1] - .15]]) {   // 목록 끝은 흙 속으로 흐려진다 (아래로 더 있으면 다음 줄이 비친다)
      const gr = c.createLinearGradient(0, -y0, 0, -y1);
      gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr;
      c.fillRect(XL - 1, -Math.max(y0, y1), XR - XL + 2, Math.abs(y1 - y0));
    }
    c.fillStyle = pattern(c, PAT.fine);              // 쓸고 나서도 군데군데 남은 흙
    c.fillRect(XL - 5, -16, XR - XL + 10, 10.5);
    // 덮인 흙: 칸마다 지금 덮인 정도. 도구가 지나가는 중이면 그 앞을 경계로 지나간 쪽과 아직인 쪽이 다르다
    const g = fs.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, fs.width, fs.height);
    toWorld(g, v, 0, 0, 1);
    const band = (s, [x0, x1, yB, yT], dy) => (s.i === undefined ? [x0, x1, yB + dy, yT + dy] : [x0, x1, Math.max(yB + dy, VIEW[0]), Math.min(yT + dy, VIEW[1])]);   // 할 일 줄의 흙은 목록 띠 밖(위 라벨)으로 번지지 않는다
    for (const s of slots()) {
      if (!inView(s)) continue;
      const a = s.q[0], on = a && now >= a.t0 && a.tool !== 'fade', dust = dustAt(s, now), done = rAt(s, now);
      if (s.view.rect && (on || dust > 0)) {
        const [x0, x1, yB, yT] = band(s, s.view.rect, rowY(s));
        if (yT > yB) {
          if (on) {
            const f = frontAt(a, now), e = a.tool === 'drag' ? .45 : .3;
            const gr = g.createLinearGradient(f - e * a.dir, 0, f + e * a.dir, 0);
            gr.addColorStop(0, `rgba(0,0,0,${a.to})`); gr.addColorStop(1, `rgba(0,0,0,${dust})`);
            g.fillStyle = gr;
          } else g.fillStyle = `rgba(0,0,0,${dust})`;
          g.fillRect(x0 - .4, -yT, x1 - x0 + .8, yT - yB);
        }
      }
      if (done > 0 && s.view.textRect) {            // 끝낸 일: 덮인 흙과 겹쳐 1 − (1−덮개)(1−끝냄) 만큼
        const [x0, x1, yB, yT] = band(s, s.view.textRect, rowY(s));
        if (yT > yB) { g.fillStyle = `rgba(0,0,0,${done})`; g.fillRect(x0, -yT, x1 - x0, yT - yB); }
      }
    }
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = pattern(g, PAT.heavy);
    g.fillRect(XL - 5, -16, XR - XL + 10, 10.5);
    g.globalCompositeOperation = 'source-over';      // 흙 무늬는 덜 덮인 곳의 결이다. 다 덮인 칸은 무늬 없이 남김없이 지운다
    g.fillStyle = '#000';
    for (const s of slots()) {
      const a = s.q[0];
      if (!inView(s) || !s.view.rect || (a && now >= a.t0 && a.tool !== 'fade') || dustAt(s, now) < 1) continue;
      const [x0, x1, yB, yT] = band(s, s.view.rect, rowY(s));
      if (yT > yB) g.fillRect(x0 - .4, -yT, x1 - x0 + .8, yT - yB);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(fs, 0, 0);
    c.globalCompositeOperation = 'source-over';
  }

  // 도구 그림자: court.js 와 같은 해(늘 낮게 떠 있다)와 밤 조명 (x, y, 높이 h → 바닥에서 밀려나는 양 m)
  function sunNow() {
    const { dayK, dev, golden } = courtSun(clockNow());
    return { dayK, sx: Math.sin(dev), sy: Math.cos(dev), long: 3.4 * (1 + .6 * golden),
      shade: dayK > .5 ? .42 * clamp(dayK / .35) : .34 * clamp((.45 - dayK) / .45) };
  }
  function cast(sun, x, y, h) {
    if (sun.dayK > .5) return [x + h * sun.long * sun.sx, y + h * sun.long * sun.sy, 0];
    const k = h / (9 - h);
    return [x + (x - 2) * k, y + (y + 27) * k, 0];
  }
  // 라인 브러시: 줄 높이만큼 넓은 솔, 등판, 뒤로 비스듬히 선 자루. 앞에는 쓸려 밀린 흙이 쌓인다
  function broom(c, v, a, f, sun) {
    const [yB, yT] = a.band, yc = (yB + yT) / 2, half = (yT - yB) / 2 + .08, X = (dx) => f + dx * a.dir;
    const fade = clamp(Math.min(f - a.x0, a.x1 - f) / 1.2);   // 줄 끝 밖에서는 스르르 나타나고 사라진다
    c.globalAlpha = fade;
    const head = [[X(0), yc - half], [X(.14), yc - half], [X(.14), yc + half], [X(0), yc + half]];
    const hb = [X(.07), yc, .16], ht = [X(-.85), yc - .5, 1.25];
    c.fillStyle = c.strokeStyle = `rgba(0,0,0,${sun.shade})`;
    poly(c, v, head.map(([x, y]) => cast(sun, x, y, .13)));
    c.lineCap = 'round';
    bar(c, v, cast(sun, ...hb), cast(sun, ...ht), .04);
    const pile = c.createRadialGradient(...proj(v, X(.3), yc), 0, ...proj(v, X(.3), yc), .5 * v.cam.S * v.d);
    pile.addColorStop(0, rgba(CLAY.map((x) => x * 1.08), .55)); pile.addColorStop(1, rgba(CLAY, 0));
    c.fillStyle = pile;
    poly(c, v, [[X(.14), yc - half], [X(.62), yc - half * .9], [X(.62), yc + half * .9], [X(.14), yc + half]]);
    c.fillStyle = rgba(BRISTLE);
    poly(c, v, head.map(([x, y]) => [x, y, .09]));
    c.fillStyle = rgba(WOOD);
    poly(c, v, [[X(.03), yc - half + .05, .15], [X(.11), yc - half + .05, .15], [X(.11), yc + half - .05, .15], [X(.03), yc + half - .05, .15]]);
    c.strokeStyle = rgba(HANDLE);
    bar(c, v, hb, ht, .035);
    c.globalAlpha = 1;
  }
  // 드래그 매트: 굵은 그물 판 (흙이 비친다) + 앞 막대 + 끄는 밧줄. 뒤에는 가는 결이 남았다가 흙이 가라앉으며 옅어진다
  function mat(c, v, p, f, now, sun) {
    const [yB, yT] = p.band, X = (dx) => f + dx * p.dir, len = 2.2;
    const fade = clamp(Math.min(f - p.x0, p.x1 - f) / 1.4);
    c.globalAlpha = fade;
    c.fillStyle = rgba(MESH, .5);
    poly(c, v, [[X(0), yB, .02], [X(len), yB, .02], [X(len), yT, .02], [X(0), yT, .02]]);
    c.strokeStyle = rgba(MESH.map((x) => x * .6), .55);
    c.lineCap = 'butt';
    for (let u = .1; u < len; u += .14) bar(c, v, [X(u), yB, .02], [X(u), yT, .02], .018);
    for (let y = yB + .07; y < yT; y += .14) bar(c, v, [X(0), y, .02], [X(len), y, .02], .018);
    c.strokeStyle = `rgba(0,0,0,${sun.shade * .8})`;
    bar(c, v, cast(sun, X(len), yB, .05), cast(sun, X(len), yT, .05), .06);
    c.strokeStyle = rgba([132, 136, 130]);
    bar(c, v, [X(len), yB, .05], [X(len), yT, .05], .06);
    c.strokeStyle = rgba(ROPE);
    c.lineCap = 'round';
    bar(c, v, [X(len), (yB + yT) / 2, .05], [X(len + 1.3), (yB + yT) / 2 + .25, .1], .03);
    c.globalAlpha = 1;
  }
  function tools(v, now) {
    const c = fo.getContext('2d'), sun = sunNow();
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, fo.width, fo.height);
    for (const p of passes) {                       // 매트가 지나간 자리의 결 (매트 뒤 가장자리까지)
      if (now < p.t0) continue;
      const f = frontAt(p, now), [yB, yT] = p.band, xa = p.dir > 0 ? p.x0 : f, xb = p.dir > 0 ? f : p.x1;
      toWorld(c, v, 0, 0, 1);
      c.globalAlpha = 1 - clamp((now - p.t0 - p.dur) / 3000);
      c.fillStyle = pattern(c, PAT.marks);
      c.fillRect(xa, -yT, xb - xa, yT - yB);
      c.globalAlpha = 1;
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (now < p.t0 + p.dur) mat(c, v, p, f, now, sun);
    }
    for (const s of slots()) {
      const a = s.q[0];
      if (a && a.tool === 'brush' && now >= a.t0 && now < a.t0 + a.dur) broom(c, v, a, frontAt(a, now), sun);
    }
  }

  let raf = 0, flat = true, seed = Math.random() * 100;
  const kick = () => { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } };
  function loop(now) { raf = 0; if (active() && draw(now)) raf = requestAnimationFrame(loop); }
  function draw(now) {
    const v = view(), bw = Math.max(1, Math.round(v.W * v.d)), bh = Math.max(1, Math.round(v.H * v.d));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; flat = true; }
    step(now);
    const rolled = follow(now);
    if (rolled) placeDom();
    const moving = rolled || slots().some((s) => s.q.some((a) => now >= a.t0) || (s.rf && now >= s.rf.t0)) || passes.length > 0;
    if (flat || moving) {                           // 바닥에 칠한 층은 바뀔 때만 다시 그린다 (빛만 바뀌면 셰이더만)
      for (const c of [fp, fo, fs]) if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
      paint(v, now); tools(v, now);
      upload(tPaint, fp, true); upload(tObj, fo, true);
      flat = moving;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, bw, bh);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(PR.p);
    const u = PR.loc;
    [tPaint, tObj, tL[light.from], tL[light.to]].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1i(u.uPaint, 0); gl.uniform1i(u.uObj, 1); gl.uniform1i(u.uL0, 2); gl.uniform1i(u.uL1, 3);
    gl.uniform2f(u.uRes, bw, bh); gl.uniform2f(u.uWin, v.wx, v.wy); gl.uniform2f(u.uScreen, v.SW, v.SH);
    gl.uniform1f(u.uDpr, v.d); gl.uniform1f(u.uPersp, v.cam.PERSP); gl.uniform1f(u.uLfrac, light.frac);
    gl.uniform1f(u.uMix, lightMix(now)); gl.uniform1f(u.uSeed, seed);
    gl.uniform3fv(u.uClay, CLAY); gl.uniform3fv(u.uInk, INK);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (lightMix(now) >= 1 && light.from !== light.to) light.from = light.to;
    const more = busy(now);
    if (!more) for (const c of [fp, fo, fs]) c.width = c.height = 0;   // 멈춰 있는 동안은 그리기 판의 메모리를 돌려준다 (칠한 결과는 GPU 텍스처에 남아 있다)
    return more;
  }

  // --- 누를 자리 (창 CSS px) ---------------------------------------------------------------------
  function screenRect(v, [x0, x1, yB, yT]) {
    const pts = [[x0, yB], [x1, yB], [x0, yT], [x1, yT]].map(([x, y]) => v.cam.warp(v.cam.P(x, y)));
    const xs = pts.map((p) => p[0] - v.wx), ys = pts.map((p) => p[1] - v.wy);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const setBox = (el, r, pad = 6) => Object.assign(el.style, { left: `${r[0] - pad}px`, top: `${r[1] - pad}px`, width: `${r[2] - r[0] + 2 * pad}px`, height: `${r[3] - r[1] + 2 * pad}px` });
  const btns = [];                                  // 할 일 줄 단추 (보이는 줄에 차례로 붙인다)
  function rowBtn(n) {
    if (!btns[n]) {
      const b = document.createElement('button');
      b.className = 'cl-line';
      b.hidden = true;
      b.innerHTML = '<span class="cl-tip"></span>';
      b.addEventListener('click', () => { b.classList.add('rest'); toggle(b.row); });
      b.addEventListener('pointerleave', () => b.classList.remove('rest'));   // 누른 뒤에는 마우스가 떠났다 돌아올 때까지 다음 안내를 띄우지 않는다
      spot.after(b);
      btns[n] = b;
    }
    return btns[n];
  }
  function placeDom() {
    const on = active() && !stage.classList.contains('setting'), v = view();
    const top = Y.head + .7 * SIZE.head + .25;
    spot.hidden = !on;
    if (on) setBox(spot, screenRect(v, isOpen ? [XL - .3, XR + .3, VIEW[1] + .02, top] : [XL - .3, XR + .3, VIEW[0] + .4, top]));
    spot.querySelector('.cl-tip').textContent = isOpen ? 'Cover' : 'Sweep';
    spot.setAttribute('aria-label', isOpen ? 'Cover the lines with clay' : 'Sweep the lines clean');
    let n = 0;
    if (on && isOpen) {
      for (const r of rows) {
        const k = r.i - scroll, y = rowY(r);
        if (!r.view.item || k < -.4 || k > ROWS - .6) continue;
        const b = rowBtn(n++);
        b.hidden = false;
        b.row = r;
        b.dataset.row = String(Math.round(k));
        setBox(b, screenRect(v, [XL - .2, XR + .2, y - .3 * SIZE.item, y + .86 * SIZE.item]), 0);
        b.querySelector('.cl-tip').textContent = r.view.item.done ? 'Undo' : 'Done';
        b.setAttribute('aria-label', `${r.view.item.done ? 'Bring back' : 'Mark done'}: ${plain(r.view.item.text)}`);
      }
    }
    for (let i = n; i < btns.length; i++) btns[i].hidden = true;
  }
  // 창 크기: 글씨 블록 + 도구가 드나드는 양옆 4.2m + 아래 띠. app.js 가 창 너비 = 무대 + 60, 높이 = 24 + 판 + 64 로 쓴다
  function size() {
    const SW = screen.width, SH = screen.height, cam = courtCamera(SW, SH);
    const pts = [[XL - 4.2, VIEW[0] - .3], [XR + 4.2, VIEW[0] - .3], [XL - 4.2, 15.6], [XR + 4.2, 15.6]].map(([x, y]) => cam.warp(cam.P(x, y)));
    const half = Math.max(...pts.map((p) => Math.abs(p[0] - SW / 2))) + 4, bottom = Math.max(...pts.map((p) => p[1])) + 8;
    stage.style.setProperty('--cl-w', `${Math.ceil(2 * half - 60)}px`);
    stage.style.setProperty('--cl-h', `${Math.max(60, Math.ceil(bottom - 88))}px`);
  }

  spot.addEventListener('click', () => { spot.classList.add('rest'); document.getElementById(isOpen ? 'tuck' : 'reveal').click(); });
  spot.addEventListener('pointerleave', () => spot.classList.remove('rest'));

  // --- 상태 맞추기 ------------------------------------------------------------------------------
  function sync() {
    const on = active(), open = on && !stage.classList.contains('hidden');
    cv.hidden = !on;
    if (!on) { isOpen = false; laid = false; spot.hidden = true; btns.forEach((b) => { b.hidden = true; }); return; }
    size();
    const now = performance.now();
    if (!laid) { fallbackLight(); askLight(); relayout(now); }
    if (open && !isOpen) { isOpen = true; openAll(now); } else if (!open && isOpen) { isOpen = false; hideAll(now); }
    placeDom();
    flat = true; kick();
  }
  document.addEventListener('today', (e) => { today = e.detail; relayout(); });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(sync).observe(stage, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(() => relayout()).observe(weatherEl, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  addEventListener('resize', () => { if (!active()) return; size(); placeDom(); flat = true; kick(); });
  (function tick() {                                 // 날짜가 바뀌면 다시 칠한다. 배경 창이 없으면 빛도 해를 따라
    setTimeout(() => { tick(); if (active()) { fallbackLight(); relayout(); kick(); } }, 60000 - (Date.now() % 60000) + 80);
  })();
  const refit = () => { if (active()) { laid = false; sync(); } };   // 글꼴이 늦게 읽히면 폭을 다시 잰다
  document.fonts.ready.then(refit);
  document.fonts.addEventListener('loadingdone', refit);
  window.__cl = { fixed, get rows() { return rows; }, get scroll() { return scroll; }, relayout, light };
  sync();
})();

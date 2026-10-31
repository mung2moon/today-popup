// Gallery 위젯: 탭을 열면 위에서부터 두꺼운 아크릴 물감 붓질이 벽에 칠해지고, 그 위에 시각·날짜·할 일이 물감 글씨로 올라온다.
// 벽(gallery.js)과 같은 조명 식으로 칠해서 벽에 실제로 바른 물감처럼 보이게 한다. 창은 투명해서 물감이 없는 곳은 벽이 그대로 보인다.
// 할 일 목록은 app.js 가 그리는 #todos 를 그대로 읽고, 누르면 그 줄에 pointerdown 을 넘겨 체크한다
(() => {
  const root = document.documentElement;
  const stage = document.getElementById('stage');
  const wrap = document.getElementById('wrap');
  const todosEl = document.getElementById('todos');
  const artEl = document.getElementById('muArt');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  // 벽과 같은 값 (gallery.js 의 GT 중 이 창에 필요한 것). 두 창은 서로의 값을 모르므로 여기에 같은 값을 둔다
  const GT = { scale: .14, centre: .52, eye: 1.6, dist: 7.5, hang: 1.47, lampH: 6.5, aim: 30, beam: 8.5, flag: 37, power: 105,
    warm: [1, .86, .7], ambient: .22, exposure: 1, grain: .15, vignette: .38 };
  const FILL = .38;                                 // 벽 글씨에 따로 비추는 빛 (윗벽은 가리개 때문에 거의 주변광만 받아서 그대로는 어둡다)
  const IVORY = [.84, .77, .63];                    // 글자 물감 (선형)
  const OXBLOOD = hsv(4 / 360, .55, .42);           // 커버 색을 모를 때

  const cv = document.createElement('canvas');
  cv.className = 'gw-canvas';
  cv.hidden = true;
  document.body.append(cv);
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  const hits = document.createElement('div');
  hits.className = 'gw-hits';
  wrap.append(hits);
  const txt = document.createElement('canvas');     // 글자 모양: 왼쪽 절반은 선명하게, 오른쪽 절반은 흐리게 (물감 두께로 쓴다)
  const tc = txt.getContext('2d');
  if (!gl) { root.classList.add('gw-nogl'); return; }

  const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

  const FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uView, uWin, uScreen;
uniform float uTime, uGone, uFade, uSeed;
uniform vec4 uBand;
uniform vec4 uSg[3], uSt[3];        // 붓질: (시작 x, 끝 x, 가운데 y, 반폭), (시작 시각, 걸리는 시간, 방향, 씨앗)
uniform vec4 uLn[6];                // 글자 줄 범위
uniform vec3 uLt[6];                // (시작 시각, 걸리는 시간, 마우스가 올라와 있나)
uniform vec4 uKg[3], uKt[3];        // 끝낸 일에 긋는 줄: 붓질과 같고 uKt.z 는 진하기
uniform int uNS, uNL, uNK;
uniform sampler2D uTex, uOld;
uniform vec3 uPaint, uIvory;
uniform float uS, uYh, uEye, uDist, uBeam, uFlag, uVig, uExpo, uGrain;
uniform vec3 uLamp, uAxis, uLight, uAmb, uFill;
out vec4 o;

float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}

// 붓질 하나. x: 덮임, y: 두께, z: 젖음 (붓 머리 앞에 모인 물감)
vec3 brush(vec2 q, vec4 g, vec4 t) {
  float L = g.y - g.x, s = t.w;
  float px = t.z > 0. ? q.x - g.x : g.y - q.x;                 // 붓이 지나온 거리 (px)
  float u = px / L;
  if (u < -.04 || u > 1.1) return vec3(0.);
  float yc = g.z + (u - .5) * (s - .5) * 9. + sin(u * 2.4 + s * 6.28) * 2.2;
  float w = g.w * (1. + .1 * exp(-px / 18.)) * (1. - .08 * smoothstep(.5, 1., u));
  float v = (q.y - yc) / w, av = abs(v);
  if (av > 1.15) return vec3(0.);
  float k = clamp((uTime - t.x) / t.y, 0., 1.);
  float head = (1. - pow(1. - k, 2.2)) * 1.12 * L;
  float fine = clamp(g.w / 4., 1., 12.);                        // 붓 폭에 맞춘 털 굵기
  float br = noise(vec2(v * fine + s * 41., px / 150.)) * .62 + noise(vec2(v * fine * 1.8 + s * 17., px / 55.)) * .38;
  float sd = sign(v);
  float e = 1. - .055 * noise(vec2(px / 7., s * 9. + sd * 4.)) - .02 * noise(vec2(px / 2.6, s * 3. + sd));
  float a = 1. - smoothstep(e - .045, e, av);                   // 옆 가장자리는 털 끝처럼 고르지 않다
  float dry = smoothstep(.45, 1., u);
  a *= smoothstep(dry * .8 - .08, dry * .8 + .05, br);          // 끝으로 갈수록 물감이 모자라 털 자국만 남는다
  float end = L * (.9 + .16 * noise(vec2(v * fine * .8 + s * 5., 7.)));
  a *= 1. - smoothstep(end - 6., end, px);
  a *= smoothstep(0., 3., px + 10. * (1. - av * av) - 6.);      // 붓을 댄 자리는 둥글다
  float front = head - 7. * v * v;
  a *= 1. - smoothstep(front - 2.5, front, px);                 // 붓이 아직 안 지나간 곳
  float z = (px - front + 5.) / 10.;
  float wet = exp(-z * z) * (1. - k);
  float h = mix(1.2, .45, u) + .9 * exp(-px * px / 400.)        // 처음 댄 자리의 물감 덩어리
          + .5 * smoothstep(.5, .9, av)                         // 양옆으로 밀려난 둑
          + .55 * (br - .5)                                     // 털 자국
          + 1.2 * wet * (1. - av * av);
  return vec3(a, max(h, .05) * a, wet * a);
}

float reveal(vec2 q, out float hov) {               // 글자는 줄마다 왼쪽부터 칠해진다
  hov = 0.;
  for (int i = 0; i < 6; i++) {
    if (i >= uNL) break;
    vec4 r = uLn[i];
    if (q.x > r.x - 12. && q.x < r.z + 12. && q.y > r.y - 9. && q.y < r.w + 9.) {
      hov = uLt[i].z;
      float f = (uTime - uLt[i].x) / uLt[i].y;
      return clamp((f * (r.z - r.x + 40.) - 20. - (q.x - r.x)) / 18., 0., 1.);
    }
  }
  return 1.;
}

vec2 glyph(sampler2D t, vec2 q) {
  vec2 uv = vec2(q.x / uView.x * .5, q.y / uView.y);
  return vec2(texture(t, uv).a, texture(t, uv + vec2(.5, 0.)).a);
}

// x: 두께, y: 덮임, z: 글자 물감 덮임, w: 젖음
vec4 field(vec2 q, out float hov) {
  float H = 0., A = 0., Wt = 0.;
  for (int i = 0; i < 3; i++) {
    if (i >= uNS) break;
    vec3 b = brush(q, uSg[i], uSt[i]);
    H = H * (1. - .3 * b.x) + b.y;                  // 나중 붓질이 앞 붓질의 결을 조금 덮는다
    A = max(A, b.x); Wt = max(Wt, b.z);
  }
  float r = reveal(q, hov);
  vec2 j = q + (vec2(noise(q * .45), noise(q * .45 + 9.)) - .5) * 1.2;      // 글자 가장자리도 붓으로 그은 듯 고르지 않게
  vec2 g = mix(glyph(uTex, j) * r, glyph(uOld, j), uFade);
  float ta = smoothstep(.3, .66, g.x + .2 * (noise(q * .7) - .5));
  H += (.85 * smoothstep(.04, .8, g.y) + .25 * g.x) * (1. + .3 * (noise(q * .9 + 3.) - .5));
  Wt = max(Wt, 3.2 * r * (1. - r) * g.x * (1. - uFade));
  float ka = 0.;
  for (int i = 0; i < 3; i++) {
    if (i >= uNK) break;
    vec3 b = brush(q, uKg[i], vec4(uKt[i].xy, 1., uKt[i].w)) * vec3(uKt[i].z, uKt[i].z, 1.);
    H += .8 * b.y; ka = max(ka, b.x); Wt = max(Wt, b.z);
  }
  float ia = max(ta, ka);
  return vec4(H, max(A, ia), ia, Wt);
}

float spot(vec3 dir) {
  float x = acos(clamp(dot(dir, uAxis), -1., 1.)) / uBeam;
  float flag = 1. - .85 * smoothstep(uFlag - .03, uFlag + .05, atan(-dir.z, -dir.y));
  return (exp(-.693 * x * x) + .05 * exp(-.077 * x * x)) * flag;
}
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }

void main() {
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uView / uRes);   // 창 CSS px, 위에서부터
  if (q.x < uBand.x - 36. || q.x > uBand.z + 36. || q.y > uBand.w + 36.) { o = vec4(0.); return; }
  float hov, hd;
  vec4 f = field(q, hov);
  float hx = field(q + vec2(1., 0.), hd).x, hy = field(q + vec2(0., 1.), hd).x;
  vec4 fu = field(q - vec2(0., 3.5), hd);           // 빛(위) 쪽 물감: 그림자
  float cut = mix(uBand.w + 30., uBand.y - 30., uGone);                     // 닫을 때는 아래부터 위로 걷힌다
  float keep = 1. - smoothstep(-10., 10., q.y - cut + 26. * (noise(vec2(q.x / 34., 5.)) - .5));
  float A = f.y * keep, sh = .36 * fu.y * keep * (1. - f.y);
  if (A + sh < .002) { o = vec4(0.); return; }
  vec3 n = normalize(vec3(-(hx - f.x) * 2.2, (hy - f.x) * 2.2, 1.));       // 벽 좌표 (y 가 위)
  float occ = clamp((fu.x - f.x - .2) / .9, 0., 1.);
  vec3 band = uPaint * (1. + .1 * (noise(q * vec2(.012, .05) + uBand.xy) - .5));
  vec3 alb = mix(band, uIvory * (1. + .1 * hov), f.z);
  vec2 sp = q + uWin;
  vec2 p = vec2((sp.x - .5 * uScreen.x) / uS, uEye + (uYh - sp.y) / uS);    // 벽 위의 자리 (m)
  vec3 P = vec3(p, 0.);
  vec3 Lv = uLamp - P; float r2 = dot(Lv, Lv); vec3 L = Lv * inversesqrt(r2);
  vec3 V = normalize(vec3(0., uEye, uDist) - P);
  vec3 direct = uLight * spot(-L) / r2;
  vec3 E = (direct + uFill) * max(dot(n, L), 0.) + uAmb * (1.2 - .45 * smoothstep(0., 4.5, p.y)) * (.72 + .28 * dot(n, vec3(0., .48, .88)));
  E *= 1. - .5 * occ;
  float nh = max(dot(n, normalize(L + V)), 0.);
  float ks = mix(.045, .5, f.w) + .05 * hov;        // 마른 새틴, 젖은 곳은 번들
  vec3 c = alb * E + (direct + uFill) * ks * pow(nh, mix(36., 150., f.w));
  vec2 e = (sp / uScreen - vec2(.5, .55)) * vec2(uScreen.x / uScreen.y, 1.);
  c *= max(0., 1. - uVig * dot(e, e));
  c = pow(aces(c * uExpo), vec3(1. / 2.2));
  float gn = mix(40., 215., hash(gl_FragCoord.xy + uSeed)) / 255.;
  c = mix(c, mix(2. * c * gn, 1. - 2. * (1. - c) * (1. - gn), step(.5, c)), uGrain);
  o = vec4(c * A, A + sh * (1. - A));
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
    return p;
  }
  const P = program(VS, FS);
  const U = {};
  const at = (n) => (n in U ? U[n] : (U[n] = gl.getUniformLocation(P, n)));
  function texture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return t;
  }
  let texCur = texture(), texOld = texture();

  // --- 색 ----------------------------------------------------------------------
  function hsv(h, s, v) {                           // → 선형 반사율
    const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map((c) => c ** 2.2);
  }
  const css = (c) => `rgb(${c.map((x) => Math.round(255 * x ** (1 / 2.2))).join(',')})`;

  // 커버에서 가장 많이 차지하는 진한 색의 색상만 가져오고, 밝기·채도는 미술관 벽 물감처럼 깊게 맞춘다
  function coverPaint(url) {
    return new Promise((res) => {
      const im = new Image();
      im.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = 24;
          const x = c.getContext('2d', { willReadFrequently: true });
          x.drawImage(im, 0, 0, 24, 24);
          const d = x.getImageData(0, 0, 24, 24).data, bins = new Float32Array(18), hs = [];
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
            if (mx - mn < .04) continue;
            let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn);
            h = ((h / 6) % 1 + 1) % 1;
            const w = ((mx - mn) / mx) ** 2 * mx;
            bins[Math.floor(h * 18) % 18] += w; hs.push([h, w]);
          }
          let best = 0;
          for (let i = 1; i < 18; i++) if (bins[i] > bins[best]) best = i;
          if (bins[best] < 4) return res(hsv(28 / 360, .3, .4));     // 흑백에 가까운 커버: 따뜻한 회갈색
          let sx = 0, sy = 0, sw = 0;
          for (const [h, w] of hs) {
            const dd = Math.abs(((h * 18 - best - .5 + 27) % 18) - 9);
            if (dd > 1.5) continue;
            sx += Math.cos(h * 2 * Math.PI) * w; sy += Math.sin(h * 2 * Math.PI) * w; sw += w;
          }
          const h = ((Math.atan2(sy, sx) / (2 * Math.PI)) % 1 + 1) % 1;
          res(hsv(h, .5, .42));
        } catch { res(null); }
      };
      im.onerror = () => res(null);
      im.src = url;
    });
  }

  // --- 상태 ----------------------------------------------------------------------
  let isOpen = false, L = null, seeds = [], tOpen = 0, tHide = 0, tFade = -1e9, freeze = null, hover = -1, raf = 0;
  const kept = new Set();                           // 펼쳐 둔 사이 체크한 일: 그 자리에 줄 그은 채로 남긴다
  const strikes = new Map();                        // 할 일 → { at, out }
  const lastDone = new Map();
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem('gw-paint')); } catch {}
  let paint = { from: stored || OXBLOOD, to: stored || OXBLOOD, t0: 0, ms: 1 };
  let lit = { from: .5, to: .5, t0: 0, ms: 1 };
  const ease = (k) => k * k * (3 - 2 * k);
  const val = (tw, now) => {
    const e = ease(Math.min(1, (now - tw.t0) / tw.ms));
    return Array.isArray(tw.to) ? tw.to.map((v, i) => tw.from[i] + (v - tw.from[i]) * e) : tw.from + (tw.to - tw.from) * e;
  };
  const moving = (tw, now) => now - tw.t0 < tw.ms;
  root.style.setProperty('--gw-paint', css(paint.to));
  const active = () => root.dataset.theme === 'gallery';
  const fontsReady = Promise.all([
    document.fonts.load('800 84px "GW Archivo"'), document.fonts.load('700 16px "Pretendard Variable"'),
  ]).catch(() => {});

  // --- 배치 ----------------------------------------------------------------------
  const FONT = {
    time: ['800 84px "GW Archivo"', 'semi-expanded', '-1px'],
    date: ['700 12px "GW Archivo"', 'expanded', '3.2px'],
    todo: ['700 16px "Pretendard Variable"', 'normal', '0px'],
    more: ['700 12px "Pretendard Variable"', 'normal', '.6px'],
  };
  const use = (k) => { const [f, st, ls] = FONT[k]; tc.font = f; tc.fontStretch = st; tc.letterSpacing = ls; };
  function fit(s, max) {
    if (tc.measureText(s).width <= max) return s;
    while (s.length > 1 && tc.measureText(`${s}…`).width > max) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  }
  function pick() {                                 // 안 한 일 세 개까지. 펼쳐 둔 사이 끝낸 일은 그 자리에 남긴다
    const all = [...todosEl.querySelectorAll('li:not(.group)')].map((li) => ({
      li, text: (li.querySelector('.t')?.textContent || '').trim(), done: li.classList.contains('done'),
    }));
    const shown = all.filter((x) => !x.done || kept.has(x.text)).slice(0, 3);
    return { shown, more: all.filter((x) => !x.done).length - shown.filter((x) => !x.done).length };
  }

  function layout(band) {
    const W = innerWidth, wr = wrap.getBoundingClientRect(), now = new Date(), two = (n) => String(n).padStart(2, '0');
    const time = `${two(now.getHours())}:${two(now.getMinutes())}`;
    const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '').toUpperCase();
    use('time'); const tm = tc.measureText(time), tw = tm.width, tAsc = Math.round(tm.actualBoundingBoxAscent);
    use('date'); const dw = tc.measureText(date).width;
    const colW = Math.max(tw, dw), gap = 52;
    const { shown, more } = pick();
    const room = band ? band.x1 - band.x0 - 100 - colW - gap : 360;
    if (band && shown.length && room < 120) band = null;        // 빈 띠에 할 일이 새로 생기면 띠를 다시 잡는다
    use('todo');
    const rows = shown.map((x) => { const s = fit(x.text, Math.min(360, band ? room : 360)); return { ...x, s, w: tc.measureText(s).width }; });
    const listW = rows.length ? Math.max(...rows.map((r) => r.w)) : 0;
    const cw = colW + (rows.length ? gap + listW : 0);
    const x0 = Math.round((band ? (band.x0 + band.x1) / 2 : W / 2) - cw / 2), cy = wr.top + wr.height / 2;
    const lines = [];
    // 왼쪽: 시각과 날짜
    const dAsc = 9, dGap = 16, tb = Math.round(cy - (tAsc + dGap + dAsc) / 2 + tAsc);
    lines.push({ k: 'time', s: time, x: x0, y: tb, r: [x0, tb - tAsc, x0 + tw, tb], t: [.62, .42] });
    lines.push({ k: 'date', s: date, x: x0 + 2, y: tb + dGap + dAsc, r: [x0 + 2, tb + dGap, x0 + 2 + dw, tb + dGap + dAsc], t: [1, .3] });
    // 오른쪽: 할 일
    const pitch = 30, n = rows.length + (more > 0 ? 1 : 0), lx = x0 + colW + gap;
    let y = Math.round(cy - ((n - 1) * pitch + 12) / 2 + 12);
    rows.forEach((r, i) => {
      lines.push({ k: 'todo', s: r.s, text: r.text, li: r.li, done: r.done, x: lx, y, w: r.w, r: [lx, y - 14, lx + r.w, y + 5], t: [.76 + i * .15, .26 + r.w / 1800] });
      y += pitch;
    });
    if (more > 0) {
      use('more'); const s = `+${more}`, w = tc.measureText(s).width, yy = y - 5;
      lines.push({ k: 'more', s, x: lx, y: yy, r: [lx, yy - 9, lx + w, yy], t: [.76 + rows.length * .15, .16] });
    }
    band ||= { x0: x0 - 50, x1: x0 + cw + 50, y0: -24, y1: wr.bottom + 12 };
    const end = Math.max(...lines.map((l) => l.t[0] + l.t[1]), .04 + 2 * .22 + .54) + .2;
    return { lines, band, end };
  }

  function brushes(b) {                             // 위에서부터 붓질 세 번, 번갈아 반대 방향으로
    const n = seeds.length, hgt = b.y1 - b.y0, hw = (hgt / (2 * n)) * 1.42;
    return seeds.map((r, i) => ({
      g: [b.x0 - 4 + (r[0] - .5) * 24, b.x1 + 4 + (r[1] - .5) * 24, b.y0 + (hgt * (2 * i + 1)) / (2 * n) + (r[2] - .5) * 6, hw * (.95 + r[3] * .1)],
      t: [.04 + i * .22, .46 + r[4] * .08, i % 2 ? -1 : 1, r[5]],
    }));
  }

  function raster() {
    const d = devicePixelRatio || 1, w = Math.max(1, Math.ceil(innerWidth * d));
    txt.width = w * 2; txt.height = Math.max(1, Math.ceil(innerHeight * d));
    for (const pass of [0, 1]) {
      tc.setTransform(d, 0, 0, d, pass * w, 0);
      tc.filter = pass ? `blur(${1.7 * d}px)` : 'none';
      tc.fillStyle = '#fff';
      for (const l of L.lines) {
        use(l.k);
        tc.globalAlpha = l.done ? .55 : l.k === 'more' ? .8 : 1;
        tc.fillText(l.s, l.x, l.y);
      }
    }
    tc.filter = 'none'; tc.globalAlpha = 1;
  }
  function upload(fade) {
    raster();
    [texCur, texOld] = [texOld, texCur];            // 지금 보이는 글자는 옛 글자로 남겨 두고 겹쳐 바꾼다
    gl.bindTexture(gl.TEXTURE_2D, texCur);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, txt);
    tFade = fade ? performance.now() : -1e9;
  }

  function placeHits() {
    const wr = wrap.getBoundingClientRect();
    hits.replaceChildren(...L.lines.map((l, i) => [l, i]).filter(([l]) => l.k === 'todo').map(([l, i]) => {
      const b = document.createElement('button');
      b.className = 'gw-hit';
      b.setAttribute('aria-label', l.done ? `${l.text} (끝냄)` : l.text);
      Object.assign(b.style, { left: `${l.r[0] - wr.left - 10}px`, top: `${l.r[1] - wr.top - 5}px`, width: `${l.r[2] - l.r[0] + 20}px`, height: `${l.r[3] - l.r[1] + 10}px` });
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (!l.done) kept.add(l.text);
        l.li.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      });
      b.addEventListener('pointerenter', () => { hover = i; kick(); });
      b.addEventListener('pointerleave', () => { if (hover === i) hover = -1; kick(); });
      return b;
    }));
  }

  // --- 열기·닫기·바뀜 ---------------------------------------------------------------
  async function paintIn() {
    await fontsReady;
    if (!isOpen || !active()) return;
    kept.clear(); strikes.clear(); lastDone.clear(); hover = -1;
    seeds = Array.from({ length: 3 }, () => Array.from({ length: 6 }, () => Math.random()));   // 열 때마다 붓 자국이 조금씩 다르다
    L = layout(null);
    for (const l of L.lines) if (l.k === 'todo') lastDone.set(l.text, l.done);
    upload(false);
    tOpen = performance.now() - (reduce.matches ? 1e5 : 0); tHide = 0;
    placeHits(); kick();
    if (reduce.matches) cv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }
  function paintOut() { tHide = performance.now() - (reduce.matches ? 1e4 : 0); hits.replaceChildren(); hover = -1; kick(); }

  let pend = 0;
  const soon = () => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; rebuild(); }); };
  function rebuild(fresh) {
    if (!isOpen || !active() || !L || tHide) return;
    const now = performance.now(), opening = (now - tOpen) / 1000 < L.end;
    L = layout(fresh ? null : L.band);
    for (const l of L.lines) if (l.k === 'todo') {
      const was = lastDone.get(l.text);
      if (was === false && l.done) strikes.set(l.text, { at: now, out: 0 });
      if (was === true && !l.done && strikes.has(l.text)) strikes.get(l.text).out = now;
      lastDone.set(l.text, l.done);
    }
    upload(!opening && !fresh);
    placeHits(); kick();
  }
  function sync() {
    const on = active(), open = on && !stage.classList.contains('hidden');
    cv.hidden = !on;
    if (open && !isOpen) { isOpen = true; paintIn(); } else if (!open && isOpen) {
      isOpen = false;
      if (on) paintOut(); else { L = null; hits.replaceChildren(); }
    }
  }
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(sync).observe(stage, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(soon).observe(todosEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => { if (isOpen && L) rebuild(true); });
  (function tick() {                                 // 분이 바뀌면 시각을 다시 칠한다 (겹쳐 바꾼다)
    setTimeout(() => { tick(); rebuild(); }, 60000 - (Date.now() % 60000) + 40);
  })();

  // 음악: 틀면 벽 조명이 밝아지고, 커버가 바뀌면 띠 물감 색도 커버를 따라간다 (wings.js 가 받아 둔 것을 읽는다)
  setInterval(() => {
    if (!isOpen || !active()) return;
    const m = typeof mu === 'undefined' ? null : mu, want = m ? (m.playing ? 1 : .72) : .5;
    if (want !== lit.to) { const now = performance.now(); lit = { from: val(lit, now), to: want, t0: now, ms: 900 }; kick(); }
  }, 1000);
  let lastArt = '';
  new MutationObserver(async () => {
    const url = (artEl.style.backgroundImage.match(/url\("?(.+?)"?\)$/) || [])[1] || '';
    if (!url || url === lastArt) return;            // 아무것도 안 틀면 마지막 색을 그대로 둔다 (벽도 마지막 그림을 걸어 둔다)
    lastArt = url;
    const c = await coverPaint(url);
    if (!c) return;
    const now = performance.now();
    paint = { from: val(paint, now), to: c, t0: now, ms: isOpen ? 1400 : 1 };
    root.style.setProperty('--gw-paint', css(c));
    try { localStorage.setItem('gw-paint', JSON.stringify(c)); } catch {}
    kick();
  }).observe(artEl, { attributes: true, attributeFilter: ['style'] });

  // --- 그리기 ----------------------------------------------------------------------
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  function loop(now) { raf = 0; if (active() && draw(now)) raf = requestAnimationFrame(loop); }

  function draw(now) {
    const d = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
    const bw = Math.max(1, Math.round(W * d)), bh = Math.max(1, Math.round(H * d));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    gl.viewport(0, 0, bw, bh);
    const gone = tHide ? Math.min(1, (now - tHide) / 380) : 0;
    if (!L || gone >= 1) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (gone >= 1) L = null; return false; }
    const t = freeze ?? (now - tOpen) / 1000, fade = Math.max(0, 1 - (now - tFade) / 650);
    // 이 창은 화면 위쪽 가운데에 붙어 있다. 화면을 다 덮을 때(미리보기)는 창이 곧 화면이다
    const full = W >= screen.width - 1, SW = full ? W : screen.width, SH = full ? H : screen.height;
    const S = GT.scale * SH, Yh = GT.centre * SH - (GT.eye - GT.hang) * S, lampZ = (GT.lampH - GT.hang) * Math.tan((GT.aim * Math.PI) / 180);
    const ax = [0, GT.hang - GT.lampH, -lampZ], al = Math.hypot(...ax), lv = val(lit, now), amb = .4 + .6 * lv;
    const B = brushes(L.band), sg = new Float32Array(12), st = new Float32Array(12);
    B.forEach((b, i) => { sg.set(b.g, i * 4); st.set(b.t, i * 4); });
    const ln = new Float32Array(24), lt = new Float32Array(18);
    L.lines.forEach((l, i) => { ln.set(l.r, i * 4); lt.set([l.t[0], l.t[1], i === hover ? 1 : 0], i * 3); });
    const kg = new Float32Array(12), kt = new Float32Array(12);
    let nk = 0, busy = false;
    for (const l of L.lines) {
      const s = l.k === 'todo' && strikes.get(l.text);
      if (!s || nk >= 3) continue;
      const a = s.out ? Math.max(0, 1 - (now - s.out) / 260) : 1;
      if (!a) { strikes.delete(l.text); continue; }
      busy ||= now - s.at < 500 || !!s.out;
      kg.set([l.x - 5, l.x + l.w + 5, l.y - 5.5, 2.4], nk * 4);
      kt.set([(s.at - tOpen) / 1000, .24, a, (l.text.length * .37) % 1], nk * 4);
      nk++;
    }
    gl.useProgram(P);
    gl.uniform2f(at('uRes'), bw, bh); gl.uniform2f(at('uView'), W, H);
    gl.uniform2f(at('uWin'), full ? 0 : (SW - W) / 2, 0); gl.uniform2f(at('uScreen'), SW, SH);
    gl.uniform1f(at('uTime'), t); gl.uniform1f(at('uGone'), ease(gone)); gl.uniform1f(at('uFade'), fade); gl.uniform1f(at('uSeed'), Math.random() * 100);
    gl.uniform4f(at('uBand'), L.band.x0, L.band.y0, L.band.x1, L.band.y1);
    gl.uniform4fv(at('uSg'), sg); gl.uniform4fv(at('uSt'), st); gl.uniform1i(at('uNS'), B.length);
    gl.uniform4fv(at('uLn'), ln); gl.uniform3fv(at('uLt'), lt); gl.uniform1i(at('uNL'), L.lines.length);
    gl.uniform4fv(at('uKg'), kg); gl.uniform4fv(at('uKt'), kt); gl.uniform1i(at('uNK'), nk);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texCur); gl.uniform1i(at('uTex'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texOld); gl.uniform1i(at('uOld'), 1);
    gl.uniform3fv(at('uPaint'), val(paint, now)); gl.uniform3fv(at('uIvory'), IVORY);
    gl.uniform1f(at('uS'), S); gl.uniform1f(at('uYh'), Yh); gl.uniform1f(at('uEye'), GT.eye); gl.uniform1f(at('uDist'), GT.dist);
    gl.uniform1f(at('uBeam'), (GT.beam * Math.PI) / 180); gl.uniform1f(at('uFlag'), (GT.flag * Math.PI) / 180);
    gl.uniform1f(at('uVig'), GT.vignette); gl.uniform1f(at('uExpo'), GT.exposure); gl.uniform1f(at('uGrain'), GT.grain);
    gl.uniform3f(at('uLamp'), 0, GT.lampH, lampZ); gl.uniform3f(at('uAxis'), ax[0] / al, ax[1] / al, ax[2] / al);
    gl.uniform3fv(at('uLight'), GT.warm.map((v) => v * GT.power * lv));
    gl.uniform3fv(at('uAmb'), [1, .93, .86].map((v) => v * GT.ambient * amb));
    gl.uniform3fv(at('uFill'), GT.warm.map((v) => v * FILL * amb));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return freeze === null && (t < L.end || fade > 0 || (tHide && gone < 1) || busy || moving(lit, now) || moving(paint, now));
  }

  // 미리보기에서 붓질 중간을 멈춰 보기: __gw.at(.5) / __gw.at(null) / __gw.replay()
  window.__gw = {
    at(s) { freeze = s; kick(); },
    replay() { if (isOpen) { tHide = 0; paintIn(); } },
  };
  sync();
})();

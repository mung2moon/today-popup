// Gallery 테마 배경: 미술관 벽에 지금 듣는 곡의 커버를 유화처럼 그려 옛 액자에 걸어 둔다 (wall.html 의 .scene.gallery).
// WebGL2 로 한 장을 그려 2D 캔버스에 옮기고 서서히 바꾼다. 곡·재생 상태·화면 크기가 바뀔 때만 그린다 (평소엔 GPU 를 쓰지 않는다).
// 세상 좌표(미터): x 오른쪽, y 위, z 벽에서 카메라 쪽. 벽 = z 0, 바닥 = y 0. 카메라는 눈높이에서 벽을 똑바로 본다 (세로선이 서는 건축 사진 구도)
// 치수 근거: 그림 가운데 1.47m(58인치 관례), 벽 밑동은 15mm 그늘 줄눈. 액자 사진은 메트로폴리탄 미술관 CC0 (textures/gallery/SOURCES.txt)
// 벽·바닥·조명·벽 색·붓질과 둘레 액자의 수·배치·크기는 gallery-room.js 의 표에서 고른다 (설정의 Gallery 묶음). 고르면 'gallery-room' 이벤트로 알려 준다
// 가운데 그림 둘레에는 할 일·재생 정보 판, 늘 걸어 둘 그림, 지난 곡 그림을 살롱식으로 건다 (gallery-salon.js)
// 미리보기(브라우저): wall.html?theme=gallery&art=<그림 주소>&key=<아무 글자>&playing=0&wall=panel&floor=marble&light=dusk&paint=green&brush=oil&salon=nine
//   그 밖의 고르기도 같은 이름으로: &temp=2700&level=high&layout=row&gap=wide&size=120&around=60&board=80&script=70&level=40&todo=off&pins=<그림>|<그림>&pinart=plain&frames=3808|3826&paint=custom&hex=%23445566
(() => {
  const scene = document.querySelector('.scene.gallery');
  const root = document.documentElement;
  const invoke = window.__TAURI__?.core?.invoke;
  const q = new URLSearchParams(location.search);
  const ROOM = window.GALLERY_ROOM;
  // 조절 값. 미리보기 콘솔에서 galleryTune.x = …; galleryRedraw() 로 움직여 보고 정한 값을 여기로 옮긴다
  const GT = window.galleryTune = Object.assign({
    scale: .14,          // 벽 1m 가 화면 높이의 몇 배인가 (작을수록 방이 크고 그림이 작다)
    centre: .52,         // 그림 가운데의 화면 높이 (위에서부터 비율). 위젯(위 40%) 바로 아래, 바닥에 그림 전체가 비칠 만큼 위
    eye: 1.6,            // 카메라 높이 (m)
    dist: 7.5,           // 카메라에서 벽까지 (m). 바닥 원근만 바꾼다
    hang: 1.47,          // 그림 가운데 높이 (m)
    area: 1.125,         // 그림(액자 안쪽) 넓이 (m²). 비율이 달라도 크기가 비슷해 보이게 넓이로 맞춘다
    clear: .41,          // 위젯 아래 끝 (화면 높이 비율). 액자 위 끝이 이보다 올라가면 낮춰 걸고, 그래도 넘치면 줄인다
    floorGap: .45,       // 낮춰 걸 때 액자 밑과 바닥 사이 최소 (m)
    grain: .15,          // 필름 결 (Court 와 같은 세기)
    dimPaused: .72, dimIdle: .5,
  }, window.GALLERY_TUNE || {});

  const STYLES = ROOM.brush.filter((b) => b.id !== 'auto');   // 붓질 (gallery-room.js)
  let sel = ROOM.pick(Object.fromEntries(q));                 // 지금 고른 방. 앱에서는 아래에서 설정을 읽어 바꾼다

  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  // 큰 사진(벽·바닥·창밖)은 뒤에서 미리 풀어 둔 비트맵으로 받는다. <img> 를 그대로 올리면 올리는 순간에 풀면서 화면이 멈춘다 (8192px 하늘 한 장에 0.3초쯤)
  const loadBmp = (src) => fetch(src).then((r) => { if (!r.ok) throw new Error(src); return r.blob(); }).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  const shut = (...bs) => bs.forEach((b) => b.close?.());
  const tick = () => new Promise((r) => setTimeout(r));   // 큰 사진을 올리는 사이사이 화면이 한 번 그려질 틈 (한꺼번에 올리면 0.2~0.3초 멈춘다)

  // --- WebGL ---------------------------------------------------------------------------------------

  const { VS, HEAD, FS_PREP, FS_TENSOR, FS_TBLUR, FS_KUWA, FS_STROKE, FS_DABS, FS_FINISH, FS_COPY, FS_ROOM, FS_OUT } = window.GALLERY_GLSL;   // 셰이더 글은 gallery-shaders.js

  let gl = null, cv = null, vao, P = {}, T = {}, ANISO = null;
  let framesP = null;                // textures/gallery/frames.json (처음 쓸 때 한 번 읽는다)
  const allFrames = () => (framesP ||= fetch('textures/gallery/frames.json').then((r) => r.json()));
  // 쓸 액자: 설정에서 고른 것만 (frames 에 사진 번호. 고른 것이 없거나 하나도 안 맞으면 모두)
  async function frameList() {
    const all = await allFrames();
    if (!sel.frames.length) return all;
    const out = all.filter((f) => sel.frames.includes(String(parseInt(f.file, 10))));
    return out.length ? out : all;
  }
  let art = null;                    // 다 그린 그림 { tex, key, w, h }
  let frameTex = null;

  // 셰이더는 열 개를 한꺼번에 맡겨 두고 다 될 때까지 기다린다. 하나씩 맡기고 바로 결과를 물으면 그동안 화면이 멈춘다 (테마가 넘어올 때 0.2~0.5초)
  async function compileAll(src) {
    const g = gl, par = g.getExtension('KHR_parallel_shader_compile');
    const begun = Object.entries(src).map(([k, fs]) => {
      const p = g.createProgram(), sh = [];
      for (const [type, text] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, HEAD + fs]]) {
        const s = g.createShader(type); g.shaderSource(s, text); g.compileShader(s); g.attachShader(p, s); sh.push(s);
      }
      g.linkProgram(p);
      return [k, p, sh];
    });
    if (par) while (gl === g && begun.some(([, p]) => !g.getProgramParameter(p, par.COMPLETION_STATUS_KHR))) await new Promise((r) => setTimeout(r, 8));
    if (gl !== g) throw new Error('gallery: released while compiling');
    return Object.fromEntries(begun.map(([k, p, sh]) => [k, compiled(p, sh)]));
  }
  function compiled(p, sh) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(sh.map((s) => gl.getShaderInfoLog(s)).join(' | ') + gl.getProgramInfoLog(p));
    const loc = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); loc[u.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, u.name); }   // 배열은 첫 칸 자리로 통째로 올린다
    return { p, loc };
  }
  // ch: 셰이더가 실제로 읽는 채널 수만큼만 올린다 (1 = R, 2 = RG, 4 = RGBA). mips: 늘 가장 큰 단계만 읽는 그림은 밉맵을 두지 않는다.
  // 이 노트북에서는 텍스처가 장부의 두 배쯤 메모리를 써서, 안 읽는 채널·밉맵을 빼는 것만으로 수십 MB 가 준다
  const FMT = { 1: ['R8', 'RED'], 2: ['RG8', 'RG'], 4: ['RGBA8', 'RGBA'] };
  function imgTex(img, { premul = false, wrap = gl.REPEAT, aniso = 0, ch = 4, mips = true } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl[FMT[ch][0]], gl[FMT[ch][1]], gl.UNSIGNED_BYTE, img);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (aniso && ANISO) gl.texParameterf(gl.TEXTURE_2D, ANISO.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    return t;
  }
  function target(w, h, fmt, mips = false) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb, w, h };
  }
  const drop = (...ts) => ts.forEach((x) => { if (!x) return; gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); });
  // 둘레 액자 묶음: 층마다 액자 사진 하나·그림 하나를 같은 크기(LAYER²)로 늘려 담는다. 비율은 셰이더가 액자 자리로 되돌린다
  const LAYER = 512, LAYERS = 8;
  let frArr = null, artArr = null, layerFb = null;
  function arrayTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(LAYER) + 1, gl.RGBA8, LAYER, LAYER, LAYERS);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (ANISO) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ANISO.TEXTURE_MAX_ANISOTROPY_EXT, 4);   // 늘려 담은 쪽이 흐려지지 않게
    return t;
  }
  function toLayer(arr, k, src) {
    layerFb ||= gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, layerFb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr, 0, k);
    run(P.copy, { fb: layerFb, w: LAYER, h: LAYER }, { uSrc: src });
  }
  function run(pr, to, u) {
    gl.useProgram(pr.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : cv.width, to ? to.h : cv.height);
    let unit = 0;
    for (const [k, val] of Object.entries(u)) {
      const l = pr.loc[k]; if (l == null) continue;
      if (val instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, val); gl.uniform1i(l, unit++); }
      else if (typeof val === 'number') gl.uniform1f(l, val);
      else if (typeof val === 'object' && 'int' in val) gl.uniform1i(l, val.int);
      else if (typeof val === 'object' && 'arr' in val) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, val.arr); gl.uniform1i(l, unit++); }   // 묶음: { arr }
      else if (typeof val === 'object' && 'v' in val) gl[`uniform${val.n}fv`](l, val.v);   // 배열: { v: 펼친 값, n: 칸마다 개수 }
      else gl[`uniform${val.length}fv`](l, val);
    }
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  async function ensureGL() {
    if (gl) return;
    cv = document.createElement('canvas');
    cv.className = 'on live';                           // 창밖을 움직여 그리는 판으로도 쓴다: 맨 아래에 깔고, 최종 그림(뚫린 곳이 투명한 2D 캔버스)을 그 위에 얹는다
    scene.prepend(cv);
    gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 + float targets needed');
    ANISO = gl.getExtension('EXT_texture_filter_anisotropic');
    vao = gl.createVertexArray();
    P = await compileAll({ prep: FS_PREP, tensor: FS_TENSOR, tblur: FS_TBLUR, kuwa: FS_KUWA, stroke: FS_STROKE, dabs: FS_DABS, finish: FS_FINISH, copy: FS_COPY, room: FS_ROOM, out: FS_OUT });
    const one = document.createElement('canvas'); one.width = one.height = 1;
    T = { none: imgTex(one, { wrap: gl.CLAMP_TO_EDGE }) };
    frArr = arrayTex(); artArr = arrayTex();
  }
  // 고른 벽·바닥의 그림을 읽어 온다. 지금 것과 같으면 그대로 둔다
  async function ensureMaterials() {
    const dir = 'textures/gallery/', w = ROOM.find('wall', sel.wall), f = ROOM.find('floor', sel.floor);
    if (T.wallName !== w.tex) {
      const [a, b] = await Promise.all([loadBmp(`${dir}${w.tex}.jpg`), loadBmp(`${dir}${w.tex}_n.jpg`)]);
      if (T.wall) { gl.deleteTexture(T.wall); gl.deleteTexture(T.wallN); }
      const wall = imgTex(a, { ch: 1 }); await tick(); const wallN = imgTex(b); await tick();   // 벽 결은 밝기(R)만 읽는다
      Object.assign(T, { wall, wallN, wallName: w.tex }); shut(a, b);
    }
    const pn = ROOM.panoOf(sel);                       // 창밖 사진: 지금 하늘의 것 하나만 올려 둔다
    if (T.panoName !== pn) {
      const [a, b, c] = await Promise.all([loadBmp(`${dir}${pn}.jpg`), loadBmp(`${dir}${pn}-fill.jpg`), loadBmp(`${dir}${pn}-mask.jpg`)]);
      for (const k of ['pano', 'fill', 'mask']) if (T[k]) gl.deleteTexture(T[k]);
      const pano = imgTex(a, { aniso: 8 }); await tick(); const fill = imgTex(b); await tick(); const mask = imgTex(c, { ch: 2, mips: false }); await tick();   // 가림판은 R·G 를 가장 큰 단계에서만 읽는다
      Object.assign(T, { pano, fill, mask, panoName: pn }); shut(a, b, c);
    }
    if (T.floorName !== f.tex) {
      const [a, b] = await Promise.all([loadBmp(`${dir}${f.tex}.jpg`), loadBmp(`${dir}${f.tex}_rough.jpg`)]);
      if (T.floor) { gl.deleteTexture(T.floor); gl.deleteTexture(T.floorR); }
      const floor = imgTex(a, { aniso: 12 }); await tick(); const floorR = imgTex(b, { aniso: 12, ch: 1 }); await tick();   // 거칠기는 R 만 읽는다
      Object.assign(T, { floor, floorR, floorName: f.tex }); shut(a, b);
    }
  }

  // --- 커버 → 액자 고르기 → 유화 -----------------------------------------------------------------------

  // 유튜브 썸네일처럼 위아래(또는 좌우)에 띠가 붙은 커버는 띠를 뺀 부분을 쓴다 (원본 좌표 0~1).
  // 검은 띠는 어디 붙어 있든 뺀다. 음반 커버 영상은 회색(#404040) 띠를 붙이기도 해서, 가로로 긴 그림의 양옆에
  // 같은 색·같은 폭으로 붙은 고른 띠도 뺀다 (흰 여백이 디자인인 정사각 커버는 건드리지 않게 이 경우로만)
  function trim(img) {
    const s = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const line = (n, at) => {          // 한 줄의 평균 밝기, 고른가
      let sum = 0, sq = 0;
      for (let i = 0; i < n; i++) { const p = at(i) * 4, l = (d[p] + d[p + 1] + d[p + 2]) / 3; sum += l; sq += l * l; }
      const m = sum / n;
      return { m, flat: sq / n - m * m < 40 };
    };
    const dark = (x) => x.flat && x.m < 28;
    const row = (y) => line(w, (i) => y * w + i), col = (x) => line(h, (i) => i * w + x);
    let t = 0, b = h - 1, l = 0, r = w - 1;
    while (t < h / 3 && dark(row(t))) t++;
    while (b > h * 2 / 3 && dark(row(b))) b--;
    while (l < w / 3 && dark(col(l))) l++;
    while (r > w * 2 / 3 && dark(col(r))) r--;
    if (l === 0 && r === w - 1 && w > h * 1.15) {
      const c0 = col(0), c1 = col(w - 1), same = (x) => x.flat && Math.abs(x.m - c0.m) < 6;
      if (c0.flat && same(c1)) {
        let a = 0, z = w - 1;
        while (a < w / 3 && same(col(a))) a++;
        while (z > w * 2 / 3 && same(col(z))) z--;
        if (a > w * .03 && Math.abs(a - (w - 1 - z)) <= Math.max(2, w * .02)) { l = a; r = z; }
      }
    }
    c.width = c.height = 0;
    return [l / w, t / h, (r + 1) / w, (b + 1) / h];
  }

  // 커버 비율과 가장 가까운 액자 (로그 비율 차가 0.06 안이면 같은 후보로 보고 곡마다 다르게)
  function pickFrame(frames, ratio, h) {
    const d = (f) => Math.abs(Math.log(f.ratio / ratio));
    const best = Math.min(...frames.map(d));
    const near = frames.filter((f) => d(f) <= best + .06);
    return near[(h >>> 8) % near.length];
  }

  // 액자 안쪽 비율로 커버 가운데를 자른다
  function fit(box, r, fr) {
    const [ox0, oy0, ox1, oy1] = fr.open, ro = (ox1 - ox0) / (oy1 - oy0);
    let [x0, y0, x1, y1] = box;
    if (r > ro) { const k = (x1 - x0) * (1 - ro / r) / 2; x0 += k; x1 -= k; } else { const k = (y1 - y0) * (1 - r / ro) / 2; y0 += k; y1 -= k; }
    return [x0, y0, x1, y1];
  }

  // 이 곡의 붓질: 위젯에서 이 곡만 바꿔 건 것 > 설정에서 고른 것 > 곡 이름으로 고른 것. 곡만 바꾼 기록은 그때의 설정(g)일 때만 살린다
  // (설정에서 붓질을 새로 고르면 전부 그 붓질로 보여야 한다. 지우지는 않아서 설정을 되돌리면 곡마다 바꾼 것도 돌아온다)
  function styleOf(key) {
    const pick = store('gallery-pick')[key] || {}, b = sel.brush;
    if (pick.s != null && (pick.g ?? 'auto') === b) return STYLES[pick.s] || STYLES[0];
    return b === 'auto' ? STYLES[hash(key) % STYLES.length] : ROOM.find('brush', b);
  }

  // 커버 한 장: 띠를 빼고, 액자를 고르고(위젯에서 바꿔 건 적이 있으면 그것), 액자 안쪽 비율로 가운데를 자른다
  async function prepare(src, key) {
    const [img, frames] = await Promise.all([load(src), frameList()]);
    const box = trim(img);
    const r = ((box[2] - box[0]) * img.naturalWidth) / ((box[3] - box[1]) * img.naturalHeight);
    const h = hash(key), pick = store('gallery-pick')[key] || {};
    const fr = frames.find((f) => f.file === pick.f) || pickFrame(frames, r, h);
    return { img, box, r, crop: fit(box, r, fr), frame: fr, style: styleOf(key), key, seed: (h % 997) / 7.3 };
  }

  // 유화: 작업 해상도 = 화면에 보일 크기의 두 배 (붓 자국이 화면에서 2~4px 로 보이게)
  function paint(cover, px) {
    const fr = cover.frame, ro = (fr.open[2] - fr.open[0]) / (fr.open[3] - fr.open[1]);
    const long = Math.max(256, Math.min(1024, Math.round(px * 2)));
    const w = ro >= 1 ? long : Math.round(long * ro), h = ro >= 1 ? Math.round(long / ro) : long;
    const src = imgTex(cover.img, { wrap: gl.CLAMP_TO_EDGE });
    const out = target(w, h, gl.RGBA8, true);
    const st = cover.style;
    if (st.plain) {                 // 사진 그대로 (늘 걸어 둘 그림): 액자 안쪽 비율로 자르기만 한다
      run(P.prep, out, { uSrc: src, uCrop: cover.crop, uSize: [w, h], uWobble: 0, uSeed: 0 });
      gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
      gl.deleteTexture(src); gl.deleteFramebuffer(out.fb);
      return { tex: out.t, key: cover.key, px: long, style: st.id };
    }
    const a = target(w, h, gl.RGBA8), t1 = target(w, h, gl.RGBA16F), t2 = target(w, h, gl.RGBA16F), k = target(w, h, gl.RGBA8), s = target(w, h, gl.RGBA16F);
    const k0 = long / 600;          // 붓 크기는 작업 해상도에 비례 (화면에서 늘 비슷한 크기)
    run(P.prep, a, { uSrc: src, uCrop: cover.crop, uSize: [w, h], uWobble: st.wobble * k0, uSeed: cover.seed });
    run(P.tensor, t1, { uImg: a.t });
    run(P.tblur, t2, { uT: t1.t });
    run(P.kuwa, k, { uImg: a.t, uT: t2.t, uRadius: st.radius * k0, uHard: st.hard, uSharp: st.sharp });
    run(P.stroke, s, { uT: t2.t, uLen: Math.min(14, st.len * k0), uCell: st.cell * k0, uSeed: cover.seed });
    let img = k, height = s, spare = null;
    if (st.dabs) {                  // 나이프·점묘: 층마다 앞 층을 읽어 새 판에 그린다
      img = target(w, h, gl.RGBA16F); spare = target(w, h, gl.RGBA16F);
      let prev = k;
      st.dabs.layers.forEach(([cell, long2, wide, tol], i) => {
        run(P.dabs, img, { uImg: k.t, uPrev: prev.t, uT: t2.t, uCell: Math.max(2.5, cell * k0), uLong: long2, uWide: wide, uTol: tol, uSeed: cover.seed + i * 17, uLayer: i, uDots: st.dabs.dots, uGround: st.dabs.ground });
        prev = img; [img, spare] = [spare, img];
      });
      [img, spare] = [spare, img];  // 마지막에 그린 판
      height = img;
    }
    run(P.finish, out, { uImg: img.t, uSrc: a.t, uLine: st.line, uStroke: height.t, uHeightA: st.dabs ? 1 : 0, uStrokeAmt: st.stroke, uImpasto: st.impasto, uVarnish: st.varnish, uSat: st.sat, uContrast: st.contrast, uLift: st.lift });
    gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteTexture(src); drop(a, t1, t2, k, s, spare, st.dabs ? img : null);
    gl.deleteFramebuffer(out.fb);
    return { tex: out.t, key: cover.key, px: long, style: st.id };
  }

  // --- 장면 배치 --------------------------------------------------------------------------------------

  // 카메라와 벽: 화면 1px 과 벽의 m, 바닥선. 둘레 액자 무리가 들 수 있는 높이 band (m: 바닥 틈 ~ 붓글씨 5cm 아래)와 가운데에서 좌우로 쓸 수 있는 폭 half (m: 아이콘 자리까지)
  function view(W, H) {
    const S = GT.scale * H, p = GT.centre * H;
    const Yh = p - (GT.eye - GT.hang) * S, Yf = Yh + GT.eye * S;
    return { uS: S, uYh: Yh, uYf: Yf, uF: S * GT.dist, uEye: GT.eye, uDist: GT.dist,
      band: [GT.floorGap, EX.textBase - .1],
      half: Math.min((W / 2 - EX.icons * (W / innerWidth)) / S, ROOM.find('space', sel.space).half || 1e9),
      ...(ROOM.find('space', sel.space).hang === 'sides' ? { half: 4, style: 'cols' } : {}) };   // 옆벽에 걸 때: 양옆 기둥으로 짜서 둘로 가른다 (toSides)   // 문·창·옆벽이 있는 공간은 그 안쪽까지만
  }
  // 가운데 액자 크기: 안쪽 넓이를 GT.area × 설정의 크기로 (액자 사진 1px 이 몇 m 인가). 테두리가 넓어 무리가 들 높이를 넘으면 줄인다
  function mainMpp(fr, band) {
    const [ox0, oy0, ox1, oy1] = fr.open;
    return Math.min(Math.sqrt((GT.area * ROOM.pct2(sel.size)) / ((ox1 - ox0) * (oy1 - oy0))), (band[1] - band[0]) / fr.h);
  }
  // 가운데 그림의 크기 (자리는 geometry 가 살롱 배치로 정한다)
  function layout(W, H, fr) {
    const L = view(W, H), mpp = mainMpp(fr, L.band), [ox0, oy0, ox1, oy1] = fr.open, ow = ox1 - ox0, oh = oy1 - oy0;
    return Object.assign(L, { mpp, sizeM: [ow * mpp, oh * mpp], artPx: oh * mpp * L.uS * Math.max(1, ow / oh) });
  }
  // 액자 하나를 벽에 놓는다: 안쪽 가운데가 (ox, oy) (m), 액자 사진 1px 이 mpp (m)
  function placeFr(fr, mpp, ox, oy, S) {
    const [ox0, oy0, ox1, oy1] = fr.open, ow = ox1 - ox0, oh = oy1 - oy0, cx = (ox0 + ox1) / 2, cy = (oy0 + oy1) / 2;
    const border = Math.min(ox0, oy0, fr.w - ox1, fr.h - oy1) * mpp;
    const depth = Math.max(.035, Math.min(.11, border * .55)), bleed = .012;
    return {
      obj: [ox - cx * mpp, oy - (fr.h - cy) * mpp, ox + (fr.w - cx) * mpp, oy + cy * mpp],
      artR: [(ox0 - bleed * ow) / fr.w, (oy0 - bleed * oh) / fr.h, (ox1 + bleed * ow) / fr.w, (oy1 + bleed * oh) / fr.h],
      dl: [depth, depth * .4, 0], sizeM: [ow * mpp, oh * mpp], artPx: oh * mpp * S * Math.max(1, ow / oh), mpp,
    };
  }
  // 살롱 배치가 정한 바깥 사각형 [x0, y0, x1, y1] (m) 에 액자를 넣는다
  function placeIn(fr, r, S) {
    const mpp = (r[2] - r[0]) / fr.w, cx = (fr.open[0] + fr.open[2]) / 2, cy = (fr.open[1] + fr.open[3]) / 2;
    return placeFr(fr, mpp, r[0] + cx * mpp, r[3] - cy * mpp, S);
  }

  // --- 둘레의 액자 (살롱식 걸기) ----------------------------------------------------------------------------
  // 가운데 그림 둘레에 할 일·재생 정보 판, 늘 걸어 둘 그림, 지난 곡 그림을 고른 틈으로 촘촘히 건다 (gallery-salon.js). 씨앗이 곡이라 곡이 바뀌면 배치도 바뀐다.
  // 무엇을 몇 점, 어떤 방식·틈·크기로 걸지는 설정에서 고른다 (gallery-room.js 의 salon·todo·info·layout·gap·vary·around, 그리고 pins).
  // 위젯 창이 이 자리에 누를 곳을 두므로(gallery-frames.js) 화면 자리를 'gallery-frames' 로 알려 준다
  const EX = window.galleryExtra = Object.assign({
    textBase: 3.72,        // 위쪽 붓글씨(시각)의 밑줄 높이 (m, gallery-wall.js 의 BASE). 무리의 위 끝은 이보다 10cm 아래 (전에는 화면 위에서 20%, 약 3.7m)
    icons: 150,            // 바탕화면 아이콘 자리 (CSS px). 무리가 여기 닿지 않게
    tries: 1200,           // 배치를 몇 벌 짜 보고 고르나 (10~20ms)
  }, window.GALLERY_EXTRA || {});
  // 둘레 판마다: 넓이 [최소, 최대] (가운데 액자 넓이에 대한 비), 가로·세로 최대 (가운데 액자에 대한 비), 글 판은 안쪽 최소 크기 (m, 글씨가 들게), 무게 (글 판은 무겁게 친다)
  const SPEC = {
    todo: { kind: 'text', w8: 1.35, area: [.38, .62], maxRel: [.95, .95], minOpen: [.74, .64] },
    info: { kind: 'text', w8: 1.35, area: [.3, .5], maxRel: [.82, .85], minOpen: [.56, .58] },  // 늘 가운데 그림보다 작게 (넓이·가로·세로). 제목 두 줄이 드는 높이
    r1: { kind: 'art', w8: 1, area: [.24, .5], maxRel: [.9, .9] },
    r2: { kind: 'art', w8: 1, area: [.18, .42], maxRel: [.9, .9] },
    rN: { kind: 'art', w8: 1, area: [.1, .3], maxRel: [.8, .8] },                              // r3~r6 (아홉 점)
  };
  const TEXT_FR = ['3808', '3808-w1', '3808-w2', '189531', '189531-w1', '3826', '459507', '460300'].map((n) => `${n}.webp`);   // 글 판을 넣는 액자
  const RECENT_MAX = 6;                                // 지난 곡은 늘 여섯까지 적어 둔다 (적게 걸 때도. 수를 늘리면 바로 걸리게)
  const ART_MAX = 6;                                   // 둘레에 거는 그림 (늘 걸어 둘 그림 + 지난 곡) 은 여섯까지: 글 판 둘과 합쳐 묶음의 층 수(LAYERS)·핀 조명 수와 같다
  const PLAIN = { id: 'plain', plain: true, medium: 'Photograph' };   // 사진 그대로 거는 '붓질' (paint 가 자르기만 한다)
  const recentN = () => ROOM.find('salon', sel.salon).recent;
  let notes = { todos: [], hung: {} };                 // 위젯이 적는 할 일과 내린 액자 (앱 데이터의 gallery-notes.json)
  const isHung = (id) => notes.hung?.[id] !== false;
  let recent = [];                                     // 지난 곡 [{ key, title, artist, app, src }] (gallery-last.json 에 같이 둔다)
  const prepped = new Map();                           // 곡 → 커버를 읽고 액자를 고른 것 (prepare 결과)
  let recentC = [];                                    // 지금 걸 지난 곡 (읽지 못한 것은 빠진다)
  let pinsC = [], aroundC = [];                        // 늘 걸어 둘 그림, 둘레에 걸 그림 전부 (늘 걸어 둘 그림 먼저, 남는 자리에 지난 곡)
  const pinSrc = new Map();                            // 늘 걸어 둘 그림의 주소 → { src: 읽은 그림 (data: 주소), at: 물어본 때 }
  let pinRetry = 0, repick = false;                    // 못 읽은 그림을 다시 읽어 볼 타이머, 쓸 액자가 바뀌어 액자를 다시 골라야 하나
  const recentArt = new Map();                         // 둘레 그림 → 유화 { tex, sig } (그림·붓질·액자마다 한 번 그려 두고 다시 쓴다)
  let now = null;                                      // 마지막으로 받은 재생 정보 (재생 정보 판)
  const frameTexes = new Map();                        // 액자 사진 파일 → 텍스처
  let boards = {};                                     // 글 판 { id: { tex, sig } }
  const salonMemo = new Map();                         // 배치 기억 (hangSalon)

  async function frameTexOf(file) {
    if (!frameTexes.has(file)) frameTexes.set(file, imgTex(await load(`textures/gallery/frames/${file}`), { premul: true, wrap: gl.CLAMP_TO_EDGE }));
    return frameTexes.get(file);
  }
  // 늘 걸어 둘 그림 한 장을 읽는다. 앱에서는 Rust 가 받아 줄여 준다 (cover.rs 의 pin: 남의 사이트 그림은 웹뷰가 바로 못 읽는다). 미리보기에서는 주소 그대로.
  // 못 읽은 것은 1분 뒤에 다시 물어본다
  async function pinData(url) {
    if (!invoke) return url;
    const m = pinSrc.get(url);
    if (m && (m.src || Date.now() - m.at < 60000)) return m.src;
    let src = null;
    try { src = await invoke('gallery_pin', { src: url }); } catch {}
    pinSrc.set(url, { src, at: Date.now() });
    return src;
  }
  // 둘레에 걸 그림(늘 걸어 둘 그림, 지난 곡)을 읽고 액자를 고른다 (그림 자리를 정하려면 액자가 먼저 있어야 한다). 붓질은 지금 설정을 따른다
  // 실제로 걸 액자는 배치를 짠 뒤 geometry 가 정한다 (c.frame). c.own 은 '제각각'일 때의 액자
  async function prepAround() {
    const pins = [], rc = [];
    for (const url of sel.pins.slice(0, ART_MAX)) {
      const key = `pin:${url}`;
      let c = prepped.get(key);
      if (!c) {
        const src = await pinData(url);
        if (!src) continue;
        try { c = Object.assign(await prepare(src, key), { pin: true }); prepped.set(key, c); } catch { continue; }
      }
      c.style = sel.pinart === 'plain' ? PLAIN : styleOf(key);
      c.own ??= c.frame;
      pins.push(c);
    }
    if (pins.length < Math.min(sel.pins.length, ART_MAX) && !pinRetry) pinRetry = setTimeout(() => { pinRetry = 0; draw(); }, 65000);
    for (const r of recent.slice(0, Math.max(0, Math.min(recentN(), ART_MAX - pins.length)))) {
      let c = prepped.get(r.key);
      if (!c) { try { c = Object.assign(await prepare(r.src, r.key), r); prepped.set(r.key, c); } catch { continue; } }
      c.style = styleOf(c.key);
      c.own ??= c.frame;
      rc.push(c);
    }
    const keep = new Set([...recent.map((r) => r.key), ...sel.pins.map((u) => `pin:${u}`)]);
    for (const k of [...prepped.keys()]) if (!keep.has(k)) prepped.delete(k);
    pinsC = pins; recentC = rc; aroundC = [...pins, ...rc];
  }
  // 설정에서 쓸 액자가 바뀌면 걸려 있는 그림들의 액자를 다시 고른다 (위젯에서 바꿔 건 것이 아직 쓸 수 있으면 그것)
  async function repickFrames() {
    if (!repick) return;
    repick = false;
    const fl = await frameList(), picks = store('gallery-pick');
    const of = (c) => fl.find((f) => f.file === picks[c.key]?.f) || pickFrame(fl, c.r, hash(c.key));
    if (cover) {
      const fr = of(cover);
      if (fr !== cover.frame) { Object.assign(cover, { frame: fr, crop: fit(cover.box, cover.r, fr) }); if (art) { gl.deleteTexture(art.tex); art = null; } }
    }
    for (const c of prepped.values()) c.own = of(c);
  }
  const optOf = (f) => ({ r: f.w / f.h, open: [f.open[0] / f.w, f.open[1] / f.h, f.open[2] / f.w, f.open[3] / f.h], file: f.file });

  // 살롱 배치. 같은 곡·같은 판·같은 화면이면 늘 같은 배치라 다시 짜지 않는다 (최근 넷을 기억. '가운데와 같게'는 두 벌을 짜 볼 수 있어서).
  // 못 짜면 뒤의 것(오래된 곡)부터 하나씩 빼 본다
  function hangSalon(key, main, items, L) {
    const g = ROOM.find('gap', sel.gap).g, pick = ROOM.find('vary', sel.vary).pick, style = L.style || sel.layout;
    const sig = JSON.stringify([key, main, items.map((it) => [it.id, it.area, it.opts.map((o) => o.file)]), L.band, L.half, g, EX.tries, pick, style, sel.shuffle]);
    if (salonMemo.has(sig)) return salonMemo.get(sig);
    const seed = hash(`${key || 'empty'}${sel.shuffle ? `#${sel.shuffle}` : ''}`);   // 설정의 '다시 걸기' 가 씨앗을 바꾼다
    let lay = null;
    for (let n = items.length; n >= 0 && !lay; n--) {
      lay = window.GALLERY_SALON.salon({ main, items: items.slice(0, n), g, band: L.band, half: L.half, yAt: .5, seed, tries: EX.tries, pick, style });
    }
    salonMemo.set(sig, lay);
    if (salonMemo.size > 6) salonMemo.delete(salonMemo.keys().next().value);
    return lay;
  }
  // 설정이 '가운데와 같게'면 가운데 액자와 같은 사진에서 나온 판들 (넓힌 판 포함). 아니거나 가운데가 없으면 null
  const famOf = (f) => parseInt(f.file, 10);
  const sameFrames = (frames) => (sel.frame === 'same' && cover ? frames.filter((f) => famOf(f) === famOf(cover.frame)) : null);
  // 둘레에 걸 것과 고를 수 있는 액자. fs 가 있으면 모두 그 판들에서 고른다 (그림은 비율이 가장 가까운 판).
  // 글 판은 설정에서 뺄 수 있다. 크기: 그림은 설정의 '둘레 크기', 글 판은 '판 글씨' 크기를 따른다 (글씨가 들 만큼).
  // SPEC 의 비는 가운데 그림이 보통(100%)일 때의 것 — 가운데 크기를 바꿔도 둘레는 제 크기를 지키게 그만큼 나눈다
  function salonItems(frames, fs) {
    const tf = TEXT_FR.map((n) => frames.find((f) => f.file === n)).filter(Boolean);
    const text = (fs || (tf.length ? tf : frames)).map(optOf);
    const km = ROOM.pct2(sel.size), ka = ROOM.pct2(sel.around), ts = (sel.board || 100) / 100;
    const sized = (sp, k, t = 1) => ({ ...sp, area: [sp.area[0] * k / km, sp.area[1] * k / km], maxRel: sp.maxRel.map((v) => v * Math.max(1, t) / Math.sqrt(km)),
      ...(sp.minOpen ? { minOpen: sp.minOpen.map((v) => v * t) } : {}) });
    const out = [];
    if (sel.todo !== 'off') out.push({ id: 'todo', ...sized(SPEC.todo, ts * ts, ts), opts: text });
    if (sel.info !== 'off') out.push({ id: 'info', ...sized(SPEC.info, ts * ts, ts), opts: text });
    aroundC.forEach((c, i) => out.push({ id: `r${i + 1}`, ...sized(SPEC[`r${i + 1}`] || SPEC.rN, ka), opts: [optOf(fs ? pickFrame(fs, c.r, hash(c.key)) : c.own)], c }));
    return out;
  }

  // 옆벽에 거는 공간 (전망창): 양옆 기둥으로 짠 무리를 가운데 그림에서 갈라, 가운데 그림과 그 왼쪽 기둥은 오른쪽 벽에, 오른쪽 기둥은 왼쪽 벽에 건다.
  // 벽마다 화면에 보이는 길이 안에 (왼쪽 벽은 아이콘 자리를 빼고) 가운데 맞춰 놓고, 넘치면 그 무리만 줄인다.
  // 옆벽의 액자 좌표 u: 그 벽을 마주 본 사람의 오른쪽이 + (오른쪽 벽 u = z, 왼쪽 벽 u = −z)
  function toSides(lay, sp, L, W, dpr, wallOf) {
    const zAt = (lim) => L.uDist - L.uF * sp.side / (W / 2 - lim);          // 옆벽이 화면 끝에서 lim px 안쪽에 오는 깊이
    const spanR = [.35, Math.min(zAt(30 * dpr), L.uDist - 1.5)], spanL = [.35, Math.min(zAt((EX.icons + 30) * dpr), L.uDist - 1.5)];
    const mx = (lay.main[0] + lay.main[2]) / 2, A = [['main', lay.main]], B = [];
    for (const [id, q] of Object.entries(lay.items)) ((q.rect[0] + q.rect[2]) / 2 < mx ? A : B).push([id, q.rect]);
    const out = {};
    const put = (grp, span, w) => {
      if (!grp.length) return;
      const x0 = Math.min(...grp.map(([, r]) => r[0])), x1 = Math.max(...grp.map(([, r]) => r[2]));
      const y0 = Math.min(...grp.map(([, r]) => r[1])), y1 = Math.max(...grp.map(([, r]) => r[3]));
      const k = Math.min(1, (span[1] - span[0]) / (x1 - x0)), hw = (x1 - x0) * k / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      // 화면에 보이는 벽 (모서리 ~ 화면 끝) 의 가운데에 무리가 비쳐 보이게: 무리 양끝이 화면에 비친 자리의 가운데를 맞춘다 (가까운 쪽이 커 보이므로 m 로 가운데가 아니다)
      const sx = (z) => L.uF * sp.side / (L.uDist - z), lim = w === 2 ? 30 * dpr : (EX.icons + 30) * dpr, mid = (sx(0) + W / 2 - lim) / 2;
      let lo = span[0] + hw, hi = Math.max(lo, span[1] - hw);
      for (let t = 0; t < 30; t++) { const zc = (lo + hi) / 2; if ((sx(zc - hw) + sx(zc + hw)) / 2 < mid) lo = zc; else hi = zc; }
      const uc = (w === 2 ? 1 : -1) * (lo + hi) / 2;
      for (const [id, r] of grp) { out[id] = [uc + (r[0] - cx) * k, cy + (r[1] - cy) * k, uc + (r[2] - cx) * k, cy + (r[3] - cy) * k]; wallOf[id] = w; }
    };
    const wid = (g) => (g.length ? Math.max(...g.map(([, r]) => r[2])) - Math.min(...g.map(([, r]) => r[0])) : 0);
    const len = (sp2) => sp2[1] - sp2[0];
    if (!B.length || len(spanL) >= .75 * wid(B)) { put(A, spanR, 2); put(B, spanL, 1); }
    else if (len(spanR) >= .7 * wid([...A, ...B])) put([...A, ...B], spanR, 2);   // 왼쪽 벽이 아이콘 자리에 거의 가리는 화면: 모두 오른쪽 벽에
    else { put(A, spanR, 2); if (len(spanL) > .2) put(B, spanL, 1); else put([...A, ...B], spanR, 2); }   // 그래도 좁으면 (5:4·4:3) 다른 쪽 기둥을 줄여 건다 — 위젯(할 일 판)을 빼먹지 않게
    return { ...lay, main: out.main, items: Object.fromEntries(Object.entries(lay.items).filter(([id]) => out[id]).map(([id, q]) => [id, { ...q, rect: out[id] }])) };
  }
  // 액자 좌표 (u, y) 의 세상 자리, 벽: 0 뒤 · 1 왼쪽 · 2 오른쪽
  const worldOf = (u, y, w) => { const sd = ROOM.find('space', sel.space).side || 0; return w === 1 ? [-sd, y, -u] : w === 2 ? [sd, y, u] : [u, y, 0]; };
  // 액자 가운데를 조명이 겨눌 자리로: 뒤 벽은 [x, y], 옆벽은 [x, y, z, nx, nz] (gallery-room.js 의 lightU)
  const atOf = (sl) => {
    const w = sl.dl?.[2] || 0, u = (sl.obj[0] + sl.obj[2]) / 2, y = (sl.obj[1] + sl.obj[3]) / 2;
    return w ? [...worldOf(u, y, w), w === 1 ? 1 : -1, 0] : [u, y];
  };

  // 액자 자리 (m) 와 화면 자리. 가운데 그림이 없으면 빈 벽에 그만한 자리를 두고 둘레를 정한다
  async function geometry(W, H) {
    const L = view(W, H), S = L.uS, dpr = W / innerWidth, frames = await frameList();
    const mf = cover?.frame || null, mpp = mf ? mainMpp(mf, L.band) : 0;
    const main = mf ? { w: mf.w * mpp, h: mf.h * mpp } : { w: 1.56, h: 1.04 };
    // '가운데와 같게'로 다 걸 수 없으면 (판이 하나뿐인 460300 처럼 비율이 한 가지면 배치가 안 짜진다) 제각각으로 더 많이 걸리는 쪽을 쓴다
    const fam = sameFrames(frames), placed = (l) => (l ? Object.keys(l.items).length : -1);
    let items = salonItems(frames, fam), lay = hangSalon(cover?.key || '', main, items, L);
    if (fam && placed(lay) < items.length) {
      const i2 = salonItems(frames, null), l2 = hangSalon(cover?.key || '', main, i2, L);
      if (placed(l2) > placed(lay)) { items = i2; lay = l2; }
    }
    const sp = ROOM.find('space', sel.space), wallOf = {};      // 옆벽에 거는 공간: 무리를 둘로 갈라 두 옆벽에 (wallOf: 1 왼쪽 · 2 오른쪽)
    if (lay && sp.hang === 'sides') lay = toSides(lay, sp, L, W, dpr, wallOf);
    // 화면 자리 (CSS px, 화면 왼쪽 위부터)
    // 네 모서리를 화면에 비춘 것을 감싸는 네모 (옆벽은 사다리꼴이 된다)
    const css = (o, w = 0) => {
      const P = [[o[0], o[1]], [o[2], o[1]], [o[0], o[3]], [o[2], o[3]]].map(([u, y]) => { const [X, Y, Z] = worldOf(u, y, w), k = L.uF / (L.uDist - Z); return [(W / 2 + X * k) / dpr, (L.uYh - (Y - GT.eye) * k) / dpr]; });
      const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
      return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
    };
    const onWall = (o, w) => { if (o?.dl) o.dl = [o.dl[0], o.dl[1], w]; return o; };
    const slot = {}, ids = [];
    let M = null;
    if (lay) {
      M = mf ? onWall(placeIn(mf, lay.main, S), wallOf.main || 0) : { obj: lay.main };
      M.css = css(lay.main, wallOf.main || 0);
      for (const it of items) {
        const q = lay.items[it.id];
        if (!q) continue;
        const fr = frames.find((f) => f.file === q.opt.file);
        if (it.c && it.c.frame !== fr) Object.assign(it.c, { frame: fr, crop: fit(it.c.box, it.c.r, fr) });   // 둘레 그림은 이 액자 안쪽 비율로 그린다
        slot[it.id] = Object.assign(onWall(placeIn(fr, q.rect, S), wallOf[it.id] || 0), { id: it.id, kind: it.kind, fr, c: it.c || null, on: isHung(it.id), css: css(q.rect, wallOf[it.id] || 0) });
        ids.push(it.id);
      }
    } else if (mf) M = placeFr(mf, mpp, 0, GT.hang, S);       // 둘레를 걸 자리가 없으면 가운데 그림만 예전 자리에
    if (M && !M.css) M.css = css(M.obj);
    const mainAt = M?.dl ? atOf(M) : M ? [(M.obj[0] + M.obj[2]) / 2, (M.obj[1] + M.obj[3]) / 2] : [0, GT.hang];
    return { L, S, dpr, M, slot, ids, mainAt };
  }

  // --- 글 판: 할 일과 재생 정보. 흰 종이 대신, 둘레 그림과 어울리게 어두운 바탕에 밝은 물감으로 쓴 판을 그림처럼 옛 액자에 넣는다 -----
  // 2D 캔버스에 판을 그리고, 그림 단계 가운데 쿠와하라는 건너뛴다 (글씨가 뭉개지지 않게). 붓결·물감 두께·바니시는 가운데 그림의 붓질 값으로 입힌다.
  // 크기는 벽 위 m 로 정한다 (머리글 5cm, 할 일 8cm, 제목 8.5~13cm)
  const fmt = (t) => {             // 3:42, 한 시간이 넘으면 6:02:11
    t = Math.round(t || 0);
    if (t <= 0) return '';
    const p = (n) => String(n).padStart(2, '0'), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
    return h ? `${h}:${p(m)}:${p(t % 60)}` : `${m}:${p(t % 60)}`;
  };
  function boardData(id) {
    if (id === 'todo') return { items: (notes.todos || []).map((t) => ({ text: t.text, done: !!t.done })) };
    const np = now || (cover ? { title: cover.title, artist: cover.artist, app: cover.app, last: true } : null);
    if (!np) return { state: 'Nothing playing' };
    return { state: np.last ? 'Last played' : np.playing ? 'Now playing' : 'Paused', title: np.title || '', artist: np.artist || '', app: np.app || '', dur: fmt(np.duration) };
  }
  function ellipsis(g, t, w) {
    if (g.measureText(t).width <= w) return t;
    while (t.length > 1 && g.measureText(`${t}…`).width > w) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }
  function wrapLines(g, t, w, max) {           // 띄어쓰기에서 먼저 끊고, 안 되면 글자에서. max 줄을 넘으면 끝에 …
    const out = []; let line = '';
    for (const word of t.split(/(\s+)/)) {
      const test = line + word;
      if (g.measureText(test).width <= w || !line) { line = test; continue; }
      out.push(line.trim()); line = word.trimStart();
    }
    if (line) out.push(line.trim());
    const fixed = out.flatMap((l) => {             // 한 단어가 칸보다 길면 글자에서 끊는다
      if (g.measureText(l).width <= w) return [l];
      const parts = []; let cur = '';
      for (const ch of l) { if (g.measureText(cur + ch).width > w && cur) { parts.push(cur); cur = ch; } else cur += ch; }
      return cur ? [...parts, cur] : parts;
    });
    if (fixed.length > max) { fixed.length = max; fixed[max - 1] = ellipsis(g, `${fixed[max - 1]}…`, w); }
    return fixed;
  }
  // 판의 물감 (sRGB). 바탕은 옛 그림의 어두운 바탕색, 글씨는 바니시 아래 상아색, 머리글·줄은 낡은 금색
  const BOARD = {
    ground: { todo: [37, 31, 24], info: [41, 29, 25] },
    ink: 'rgb(236, 225, 202)', sub: 'rgb(206, 192, 164)', gold: 'rgb(196, 160, 98)', rule: 'rgba(196, 160, 98, .5)', mute: 'rgb(160, 142, 110)', done: 'rgba(236, 225, 202, .42)',
  };
  // 바탕: 고르지 않게 펴 바른 물감 (넓은 얼룩, 한 방향의 가는 붓결, 어두운 가장자리)
  function ground(g, w, h, rgb, seed) {
    let sd = seed; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    g.fillStyle = `rgb(${rgb.join(',')})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w, y = rnd() * h, r = (.25 + .35 * rnd()) * Math.max(w, h), up = rnd() < .5;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, up ? 'rgba(122, 98, 68, .1)' : 'rgba(8, 5, 3, .16)'); gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    g.lineCap = 'round';
    for (let i = 0, n = Math.round((w * h) / 260); i < n; i++) {          // 오른쪽 위로 비스듬한 붓결 (그림 붓질의 기본 방향과 같게)
      const x = rnd() * w, y = rnd() * h, len = (.04 + .1 * rnd()) * w, a = -.62 + (rnd() - .5) * .25;
      g.strokeStyle = rnd() < .5 ? `rgba(150, 120, 84, ${.025 + .03 * rnd()})` : `rgba(0, 0, 0, ${.04 + .04 * rnd()})`;
      g.lineWidth = .6 + 2.2 * rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    const v = g.createRadialGradient(w / 2, h * .45, Math.min(w, h) * .25, w / 2, h / 2, Math.max(w, h) * .75);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)'); v.addColorStop(1, 'rgba(0, 0, 0, .28)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }
  // 판 한 장 (w×h px, 1m = P px). 캔버스 왼쪽 위가 그림 자리 왼쪽 위
  function drawBoard(id, w, h, P) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), ts = (sel.board || 100) / 100, m = (v) => v * P * ts, data = boardData(id);   // 글씨·줄 간격은 설정의 글씨 크기만큼
    ground(g, w, h, BOARD.ground[id], id === 'todo' ? 11 : 23);
    const pad = .075 * P, inner = w - 2 * pad;
    let y = m(.1);
    g.textBaseline = 'alphabetic';
    const head = (id === 'todo' ? 'To do' : data.state).toUpperCase();   // 넓은 대문자를 띄어 쓴다. 판이 좁으면 띄우기·너비·크기 순으로 줄여 한 줄에 넣는다
    for (const [sz, sp, wide] of [[.05, .22, 1], [.05, .12, 1], [.05, .1, 0], [.045, .07, 0], [.04, .05, 0]]) {
      g.font = `700 ${m(sz)}px 'Archivo Wide', sans-serif`; g.fontStretch = wide ? 'ultra-expanded' : 'normal'; g.letterSpacing = `${m(sz) * sp}px`;
      if (g.measureText(head).width <= inner) break;
    }
    g.fillStyle = BOARD.gold; g.fillText(ellipsis(g, head, inner), pad, y);
    g.letterSpacing = '0px'; g.fontStretch = 'normal';
    y += m(.035);
    g.fillStyle = BOARD.rule; g.fillRect(pad, y, inner, Math.max(1, m(.004)));
    y += m(.05);
    if (id === 'todo') {
      const items = data.items, lh = m(.115), bs = m(.05), tx = pad + m(.085), tw = inner - m(.085), bottom = h - .07 * P;
      if (!items.length) { g.font = `italic ${m(.085)}px 'Instrument Serif', 'Pretendard Variable', serif`; g.fillStyle = BOARD.mute; g.fillText('Nothing to do yet', pad, y + m(.08)); }
      g.font = `450 ${m(.08)}px 'Pretendard Variable', sans-serif`;
      let shown = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i], lines = wrapLines(g, it.text, tw, 2), yb = y + m(.08);
        if (yb + lh * (lines.length - 1) > bottom - (i < items.length - 1 ? m(.08) : 0)) break;   // 마지막이 아니면 '+n more' 자리를 남긴다
        const col = it.done ? BOARD.done : BOARD.ink, by = yb - m(.058);
        g.strokeStyle = col; g.lineWidth = Math.max(1, m(.006)); g.strokeRect(pad, by, bs, bs);
        if (it.done) { g.lineWidth = Math.max(1, m(.007)); g.beginPath(); g.moveTo(pad + bs * .2, by + bs * .55); g.lineTo(pad + bs * .45, by + bs * .8); g.lineTo(pad + bs * .85, by + bs * .2); g.stroke(); }
        g.fillStyle = col;
        lines.forEach((l, k) => {
          g.fillText(l, tx, yb + k * lh);
          if (it.done) g.fillRect(tx, yb + k * lh - m(.026), g.measureText(l).width, Math.max(1, m(.005)));
        });
        y = yb + lh * (lines.length - 1) + m(.05); shown++;
      }
      if (shown < items.length) { g.font = `600 ${m(.055)}px 'Pretendard Variable', sans-serif`; g.fillStyle = BOARD.mute; g.fillText(`+${items.length - shown} more`, tx, Math.min(bottom, y + m(.06))); }
    } else if (data.title) {
      // 미술관 작품 라벨처럼 위에서부터: 제목(기울인 세리프, 세 줄 안에 드는 가장 큰 크기), 가수, 앱·길이
      const bottom = h - .07 * P, meta = [data.app, data.dur].filter(Boolean).join('  ·  ');
      const artF = `500 ${m(.068)}px 'Pretendard Variable', sans-serif`, serif = (sz) => `italic ${m(sz)}px 'Instrument Serif', 'Pretendard Variable', serif`;
      g.font = artF;
      let al = data.artist ? wrapLines(g, data.artist, inner, 2) : [];
      const tail = () => (al.length ? m(.085) + m(.09) * (al.length - 1) : 0) + (meta ? m(.08) : 0);   // 제목 아래 가수·앱 줄의 높이
      const fit = () => {
        for (let sz = .13; sz > .0749; sz -= .005) {
          g.font = serif(sz);
          const ls = wrapLines(g, data.title, inner, 99);
          if (ls.length <= 3 && m(sz) * 1.05 * ls.length <= bottom - y - tail()) return [sz, ls];
        }
        return null;
      };
      let t = fit();
      if (!t && al.length > 1) { g.font = artF; al = [ellipsis(g, data.artist, inner)]; t = fit(); }   // 가수를 한 줄로 줄여 제목 자리를 낸다
      if (!t) { g.font = serif(.075); t = [.075, wrapLines(g, data.title, inner, Math.max(1, Math.min(3, Math.floor((bottom - y - tail()) / (m(.075) * 1.05)))))]; }
      const [sz, lines] = t;
      g.font = serif(sz); g.fillStyle = BOARD.ink;
      for (const l of lines) { y += m(sz) * .95; g.fillText(l, pad, y); y += m(sz) * .1; }
      g.font = artF; g.fillStyle = BOARD.sub;
      al.forEach((l, k) => { y += k ? m(.09) : m(.085); g.fillText(l, pad, y); });
      if (meta) {
        y += m(.08);
        g.font = `600 ${m(.056)}px 'Pretendard Variable', sans-serif`; g.letterSpacing = `${m(.004)}px`; g.fillStyle = BOARD.mute;
        g.fillText(ellipsis(g, meta, inner), pad, Math.min(y, bottom)); g.letterSpacing = '0px';
      }
    }
    return c;
  }
  // 판에 그림과 같은 붓결·물감 두께·바니시를 입힌다 (쿠와하라·나이프·점묘는 건너뛴다)
  const boardStyle = () => { const st = cover?.style; return st && !st.dabs ? st : ROOM.find('brush', 'oil'); };
  function paintBoard(cnv, st) {
    const w = cnv.width, h = cnv.height, k0 = Math.max(w, h) / 600;
    const src = imgTex(cnv, { wrap: gl.CLAMP_TO_EDGE });
    const a = target(w, h, gl.RGBA8), t1 = target(w, h, gl.RGBA16F), t2 = target(w, h, gl.RGBA16F), sk = target(w, h, gl.RGBA16F), out = target(w, h, gl.RGBA8, true);
    run(P.prep, a, { uSrc: src, uCrop: [0, 0, 1, 1], uSize: [w, h], uWobble: 0, uSeed: 3 });
    run(P.tensor, t1, { uImg: a.t });
    run(P.tblur, t2, { uT: t1.t });
    run(P.stroke, sk, { uT: t2.t, uLen: Math.min(14, st.len * k0), uCell: st.cell * k0, uSeed: 3 });
    run(P.finish, out, { uImg: a.t, uSrc: a.t, uLine: 0, uStroke: sk.t, uHeightA: 0, uStrokeAmt: st.stroke, uImpasto: st.impasto, uVarnish: st.varnish, uSat: st.sat, uContrast: st.contrast, uLift: st.lift });
    gl.bindTexture(gl.TEXTURE_2D, out.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteTexture(src); drop(a, t1, t2, sk); gl.deleteFramebuffer(out.fb);
    return out.t;
  }
  async function ensureBoard(sl) {
    const aw = (sl.artR[2] - sl.artR[0]) * sl.fr.w * sl.mpp, ah = (sl.artR[3] - sl.artR[1]) * sl.fr.h * sl.mpp;   // 그림 자리 (m)
    const P = LAYER / Math.max(aw, ah), w = Math.max(8, Math.round(aw * P)), h = Math.max(8, Math.round(ah * P));
    const st = boardStyle(), sig = JSON.stringify([w, h, boardData(sl.id), st.id, sel.board]);
    if (boards[sl.id]?.sig === sig) return boards[sl.id].tex;
    await Promise.all(['450 20px "Pretendard Variable"', '700 20px "Archivo Wide"', 'italic 20px "Instrument Serif"'].map((f) => document.fonts.load(f).catch(() => {})));
    const c = drawBoard(sl.id, w, h, P), tex = paintBoard(c, st);
    c.width = c.height = 0;
    if (boards[sl.id]) gl.deleteTexture(boards[sl.id].tex);
    boards[sl.id] = { tex, sig };
    return tex;
  }

  // 지난 곡 유화: 묶음 층 크기로 한 번 그려 두고 곡이 밀려도 다시 쓴다 (배치가 바뀌어도 그대로)
  function paintRecent(G) {
    for (const sl of Object.values(G.slot)) {
      if (sl.kind !== 'art' || !sl.on) continue;
      const sig = `${sl.c.style.id}|${sl.c.frame.file}`, a = recentArt.get(sl.c.key);
      if (a?.sig === sig) continue;
      if (a) gl.deleteTexture(a.tex);
      recentArt.set(sl.c.key, { tex: paint(sl.c, LAYER / 2).tex, sig });
    }
    for (const [k, a] of [...recentArt]) if (!prepped.has(k)) { gl.deleteTexture(a.tex); recentArt.delete(k); }
  }
  // 걸 것 목록: 가운데 그림 + 둘레에서 걸려 있는 것. 둘레는 액자 사진·그림을 묶음의 층에 옮겨 담는다
  async function hangList(G) {
    const { S, slot, M } = G, list = [];
    const Nm = cover ? cover.frame.w : 1000;                              // 흐린 조회의 기준: 가운데 액자 사진이 화면 1px 에 담는 화소
    const dpr = G.dpr, Rm = Nm / (M?.css ? M.css.w * dpr : 1.56 * S);
    const px = (sl, ar) => { const fw = sl.css.w * dpr, fh = sl.css.h * dpr; return [fw, fh, (ar[2] - ar[0]) * fw, (ar[3] - ar[1]) * fh]; };   // 화면에 비친 크기 (옆벽은 줄어든 만큼)
    if (cover && art && frameTex && M?.artR) list.push({ obj: M.obj, artR: M.artR, dl: M.dl, px: px(M, M.artR), lay: [-1, 0, .001], fr: frameTex, art: art.tex, pic: 1 });
    let k = 0;
    for (const id of G.ids) {
      const sl = slot[id];
      if (!sl.on || k >= LAYERS) continue;
      const a = sl.kind === 'text' ? await ensureBoard(sl) : recentArt.get(sl.c.key)?.tex;
      if (!a) continue;
      toLayer(frArr, k, await frameTexOf(sl.fr.file));
      toLayer(artArr, k, a);
      const q = px(sl, sl.artR);
      list.push({ obj: sl.obj, artR: sl.artR, dl: sl.dl, px: q, lay: [k, Math.log2(LAYER / Math.sqrt(q[0] * q[1]) / Rm), Nm / (1000 * LAYER)], pic: sl.kind === 'text' ? 0 : 1 });
      k++;
    }
    if (k) for (const t of [frArr, artArr]) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
    return list;
  }
  // 위젯에 화면 자리를 알린다 (누를 곳·Hang 밑그림). lamps: 둘레 핀 조명이 겨누는 곳, main: 가운데 그림 가운데 (붓글씨도 같은 빛을 받게)
  let framesMsg = null;
  function sendFrames(G) {
    const slots = Object.fromEntries(G.ids.map((id) => { const sl = G.slot[id]; return [id, { ...sl.css, on: sl.on }]; }));
    framesMsg = { slots, lamps: G.lamps, main: G.mainAt, w: innerWidth, h: innerHeight };
    window.__galleryFrames = { ...framesMsg, files: { main: cover?.frame.file, ...Object.fromEntries(G.ids.map((id) => [id, G.slot[id].fr?.file])) } };   // 미리보기에서 걸린 액자 확인용
    events?.emit('gallery-frames', framesMsg);
  }

  function room(W, H, lit, G, list) {
    const L = G.L;
    const wl = ROOM.find('wall', sel.wall), fl = ROOM.find('floor', sel.floor), li = ROOM.lamp(sel), gs = ROOM.find('gloss', sel.gloss);
    const u = Object.assign({}, L, ROOM.lightU(li, lit, G.mainAt, sel), {
      uFull: [W, H], uShadow: li.shadow, uSoft: li.soft,
      uWallCol: ROOM.paintRGB(sel), uWallTile: [...wl.tile, ...wl.off], uWallOne: wl.one, uBump: wl.bump, uPlaster: wl.plaster,
      uDeco: { int: wl.deco || 0 }, uDecoP: wl.decoP || [0, 0, 0, 0],
      uTile: fl.tile, uCells: fl.cells, uFloorTint: fl.tint, uGloss: fl.gloss * gs.k, uF0: gs.f0, uBlurK: fl.blur * gs.blur,
      uExpo: li.exposure, uGrain: sel.grain === 'off' ? 0 : GT.grain, uVig: li.vignette, uSeed: Math.random() * 100,
      uWall: T.wall, uWallN: T.wallN, uFloor: T.floor, uFloorR: T.floorR, uPano: T.pano, uFill: T.fill, uMask: T.mask, uTime: liveTime(),
    }, ROOM.lightX(li, G.lamps), ROOM.spaceU(sel, li, lit));
    skyWas = ROOM.skyId(sel);
    const col = (k, n) => ({ v: Array.from({ length: 9 }, (_, i) => list[i]?.[k] || Array(n).fill(0)).flat(), n });
    const m0 = list.find((x) => x.lay[0] < 0);
    const pics = list.map((x, i) => (x.pic ? i : -1)).filter((i) => i >= 0), far = [pics[1] ?? pics[0] ?? -1, pics[2] ?? pics[0] ?? -1];   // 옆방 두 벽에 걸 그림: 둘레의 그림(글 판 말고), 없으면 가운데 그림
    Object.assign(u, { uN: { int: list.length }, uObjA: col('obj', 4), uArtRA: col('artR', 4), uDLA: col('dl', 3), uPxA: col('px', 4), uLayA: col('lay', 3),
      uFr0: m0?.fr || T.none, uArt0: m0?.art || T.none, uFrX: { arr: frArr }, uArtX: { arr: artArr }, uFarArt: far });
    const half = target(Math.ceil(W / 2), Math.ceil(H / 2), gl.RGBA16F, true);
    run(P.room, half, Object.assign({}, u, { uRes: [half.w, half.h], uPass: { int: 0 }, uRefl: T.none }));
    gl.bindTexture(gl.TEXTURE_2D, half.t); gl.generateMipmap(gl.TEXTURE_2D);
    cv.width = W; cv.height = H;
    run(P.room, null, Object.assign(u, { uRes: [W, H], uPass: { int: 1 }, uRefl: half.t }));
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    out.getContext('2d').drawImage(cv, 0, 0);
    drop(half);
    live = { u, W, H, rects: liveRects(W, H, L) };      // 같은 판에 바로 창밖을 다시 그려 둔다 (화면에는 이 둘이 겹쳐 보인다)
    liveFrame(true);
    liveKick();
    return out;
  }

  // --- 창밖의 움직임: 창·트인 곳이 화면에서 차지하는 네모들만 1초에 스무 번 남짓 다시 그린다 (가려져 있거나 배터리면 쉰다) -----
  let live = null, liveRaf = 0, liveAt = 0;
  const liveTime = () => (performance.now() / 1000) % 7200;
  function liveRects(W, H, L) {
    const sp = ROOM.find('space', sel.space), th = sp.thick || .45, out = [];
    const add = (xs, ys, zs) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const X of xs) for (const Y of ys) for (const Z of zs) {
        const d = Math.max(L.uDist - Z, .4), x = W / 2 + (X * L.uF) / d, y = L.uYh - ((Y - L.uEye) * L.uF) / d;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2); x1 = Math.min(W, Math.ceil(x1) + 2); y1 = Math.min(H, Math.ceil(y1) + 2);
      if (x1 > x0 && y1 > y0) out.push([x0, y0, x1, y1]);
    };
    for (const o of sp.open || []) if (o && o[4] >= 2) add([o[0], o[2]], [o[1], o[3]], [0, -th]);
    (sp.sides || []).forEach((o, i) => {
      if (!o || o[4] < 2) return;
      const sg = i ? 1 : -1;
      for (let zc = o[0], k = 0; zc - o[1] / 2 < L.uDist - .4 && k < 8; zc += o[6], k++) add([sg * sp.side, sg * (sp.side + th)], [o[2], o[3]], [zc - o[1] / 2, zc + o[1] / 2]);
    });
    return out;
  }
  function liveFrame(full) {
    if (!gl || !live) return;
    const u = Object.assign({}, live.u, { uTime: liveTime() });
    if (full) { gl.disable(gl.SCISSOR_TEST); run(P.out, null, u); return; }
    gl.enable(gl.SCISSOR_TEST);
    for (const [x0, y0, x1, y1] of live.rects) { gl.scissor(x0, live.H - y1, x1 - x0, y1 - y0); run(P.out, null, u); }
    gl.disable(gl.SCISSOR_TEST);
  }
  function liveLoop(ts) {
    liveRaf = 0;
    if (!gl || !live || !live.rects.length || !active()) return;
    const b = document.body.classList;
    if (!busy && !b.contains('paused') && !b.contains('battery') && ts - liveAt > 45) { liveAt = ts; liveFrame(false); }
    liveRaf = requestAnimationFrame(liveLoop);
  }
  const liveKick = () => { if (!liveRaf) liveRaf = requestAnimationFrame(liveLoop); };

  // --- 언제 그리나: 테마가 gallery 일 때, 곡·재생 상태·화면 크기가 바뀌면. 화면이 가려져 있으면 다시 보일 때 --------------

  let cover = null;          // 지금 걸 커버 (prepare 결과)
  // 앱에서는 처음 그리기 전에 저장된 방을 읽는다. 설정에서 바꾸면 'gallery-room' 으로 다시 알려 준다
  const ready = invoke ? invoke('get_config').then((c) => { sel = ROOM.pick(c?.gallery); }).catch(() => {}) : Promise.resolve();
  let lit = GT.dimIdle, busy = false, dirty = false;
  let skyWas = '';           // 마지막으로 그린 창밖 하늘. 시각을 따라 바뀌면 다시 그린다 (5분마다 본다)
  setInterval(() => { if (active() && skyWas && ROOM.skyId(sel) !== skyWas) draw(); }, 300000);
  const active = () => root.dataset.theme === 'gallery';

  async function draw() {
    if (!active()) return;
    if (document.body.classList.contains('paused') || busy) { dirty = true; return; }
    busy = true; dirty = false;
    try {
      await ready;
      await ensureGL();
      await ensureMaterials();
      await repickFrames();
      const dpr = devicePixelRatio || 1, W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
      if (cover) {
        frameTex = await frameTexOf(cover.frame.file);
        const want = layout(W, H, cover.frame).artPx;
        if (!art || art.key !== cover.key || art.style !== cover.style.id || Math.abs(art.px - Math.max(256, Math.min(1024, Math.round(want * 2)))) > 64) {
          if (art) gl.deleteTexture(art.tex);
          art = paint(cover, want);
        }
      }
      await prepAround();
      const G = await geometry(W, H);
      paintRecent(G);
      G.lamps = G.ids.map((id) => G.slot[id]).filter((sl) => sl.on).map(atOf);
      const list = await hangList(G);
      show(room(W, H, ROOM.dimmed(sel, lit), G, list));
      sendFrames(G);
      if (cover) sendLabel(W, H);
    } catch (e) { console.error('gallery', e); }
    finally { busy = false; }
    if (dirty) draw();
  }
  // 새 그림을 위에 올려 서서히 나타나게 하고, 아래 그림은 다 덮인 뒤 메모리째 버린다
  function show(c) {
    const old = [...scene.querySelectorAll('canvas:not(.live)')];
    scene.append(c);
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('on')));
    setTimeout(() => old.forEach((x) => { x.remove(); x.width = x.height = 0; }), 1600);
  }
  // 다른 테마로 바뀌면 장면이 사라진 뒤 GL 과 그림을 모두 놓아준다 (gallery 가 아닐 때는 메모리를 쓰지 않는다)
  function release() {
    if (active() || !gl) return;
    scene.querySelectorAll('canvas').forEach((c) => { c.remove(); c.width = c.height = 0; });
    // GL 을 놓기만 하면(loseContext) GPU 메모리가 돌아오지 않는다 (테마를 오갈수록 수백 MB 씩 쌓였다).
    // 텍스처·프로그램을 하나씩 지우고, 그것이 GPU 쪽에 실제로 전해진(flush) 뒤에 놓는다
    const g = gl, del = (t) => { if (t instanceof WebGLTexture) g.deleteTexture(t); };
    Object.values(T).forEach(del); frameTexes.forEach(del); del(frArr); del(artArr); del(art?.tex);
    Object.values(boards).forEach((b) => del(b?.tex)); recentArt.forEach((a) => del(a?.tex));
    if (layerFb) g.deleteFramebuffer(layerFb);
    Object.values(P || {}).forEach((p) => p?.p && g.deleteProgram(p.p));
    if (vao) g.deleteVertexArray(vao);
    g.flush();
    setTimeout(() => g.getExtension('WEBGL_lose_context')?.loseContext(), 500);
    P = {}; vao = null; ANISO = null;   // 프로그램·확장 객체가 남아 있으면 GL 전체(올리기 버퍼·화면 버퍼 수백 MB)가 치워지지 않는다
    gl = null; cv.width = cv.height = 0; cv = null; live = null; art = null; frameTex = null; T = {};
    frameTexes.clear(); boards = {}; recentArt.clear(); frArr = artArr = layerFb = null;   // 텍스처는 벽·바닥 그림과 함께 GL 과 같이 사라진다
  }

  // --- 작품 라벨: 위젯의 음악 탭(gallery-tab.js)이 미술관 작품 라벨처럼 보여 준다 -----------------------------------
  // 재료는 붓질에서, 크기는 방 안에 걸린 그림의 실제 크기(cm, 세로 × 가로)에서, 액자 연대는 메트로폴리탄 미술관 소장 기록에서.
  // 등록번호는 '날짜.그날 건 순서' (같은 날 같은 곡은 같은 번호). 위젯에서 재료·액자 줄을 누르면 다른 붓질·액자로 다시 건다 (곡마다 기억)
  const FRAME_DATE = { 459507: 'ca. 1680–1700', 189531: '17th–18th century', 3826: '1700–1800', 3808: '1830–70' };
  const events = window.__TAURI__?.event;
  function store(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(k)) || {};
      localStorage.setItem(k, JSON.stringify(v));
    } catch { return {}; }
  }
  function accession(k) {
    const d = new Date(), p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}.${p(d.getMonth() + 1)}${p(d.getDate())}`;
    let a = store('gallery-acc');
    if (a.d !== day) a = { d: day, n: 0, k: {} };
    if (!a.k[k]) { a.k[k] = ++a.n; store('gallery-acc', a); }
    return `${day}.${a.k[k]}`;
  }
  let label = null;
  function sendLabel(W, H) {
    const f = cover.frame, [w, h] = layout(W, H, f).sizeM, date = FRAME_DATE[parseInt(f.file, 10)];
    label = {
      key: cover.key, title: cover.title, artist: cover.artist, app: cover.app, medium: cover.style.medium,
      size: [(h * 100).toFixed(1), (w * 100).toFixed(1)],
      frame: `${f.finish === 'ebony' ? 'Ebonized' : 'Gilded'} frame${date ? `, ${date}` : ''}`, acc: accession(cover.key),
    };
    events?.emit('gallery-label', label);
  }
  // 비율이 가까운 액자 넷 (같은 액자를 넓힌 판은 가장 가까운 하나만)
  function nearFrames(frames, r) {
    const seen = new Set();
    return [...frames].sort((a, b) => Math.abs(Math.log(a.ratio / r)) - Math.abs(Math.log(b.ratio / r)))
      .filter((f) => { const id = parseInt(f.file, 10); return !seen.has(id) && seen.add(id); }).slice(0, 4);
  }
  async function rehang(cmd) {
    if (!cover || !active()) return;
    if (busy) { setTimeout(() => rehang(cmd), 300); return; }
    const picks = store('gallery-pick'), p = picks[cover.key] || {};
    if (cmd === 'style') {
      p.s = (STYLES.indexOf(cover.style) + 1) % STYLES.length;
      p.g = sel.brush;
      cover.style = STYLES[p.s];
    } else if (cmd === 'frame') {
      const near = nearFrames(await frameList(), cover.r);
      const next = near[(near.findIndex((f) => parseInt(f.file, 10) === parseInt(cover.frame.file, 10)) + 1) % near.length];
      Object.assign(cover, { frame: next, crop: fit(cover.box, cover.r, next) });
      p.f = next.file;
    } else return;
    picks[cover.key] = p;
    const keys = Object.keys(picks);
    keys.slice(0, Math.max(0, keys.length - 300)).forEach((k) => delete picks[k]);   // 오래된 곡부터 잊는다
    store('gallery-pick', picks);
    if (art) { gl.deleteTexture(art.tex); art = null; }
    draw();
  }
  events?.listen('gallery-cmd', (e) => rehang(e.payload?.cmd));
  function setRoom(g) {
    const was = sel;
    sel = ROOM.pick(g);
    if (String(was.frames) !== String(sel.frames)) repick = true;
    if (cover) cover.style = styleOf(cover.key);
    draw();
  }
  events?.listen('gallery-room', (e) => setRoom(e.payload));
  events?.listen('gallery-ask', () => { if (label) events.emit('gallery-label', label); if (framesMsg) events.emit('gallery-frames', framesMsg); });
  // 위젯에서 할 일을 적거나 액자를 내리고 걸면 (gallery-frames.js)
  function setNotes(n) { notes = { todos: n?.todos || [], hung: n?.hung || {} }; draw(); }
  events?.listen('gallery-notes', (e) => setNotes(e.payload));

  // --- 곡 ---------------------------------------------------------------------------------------------

  let key = '', seq = 0;
  let thumbed = false;       // 이 곡의 썸네일을 받아 걸었나. 크롬은 제목을 먼저, 커버를 조금 뒤에 알려서 받을 때까지 다시 묻는다
  async function hang(np) {
    const my = ++seq;
    let src = null;
    // 크롬(유튜브)이 넘겨주는 커버는 150×83 이라 흐리다. 제목·가수로 큰 원본을 찾고, 작은 커버와 같은 그림인지 대 보고 쓴다 (media.rs cover_art)
    if (invoke && (np.title || np.artist)) { try { src = await invoke('cover_art', { title: np.title || '', artist: np.artist || '', thumb: np.thumb || null }); } catch {} }
    src = src || np.thumb;
    if (!src || my !== seq) return;
    let next;
    try { next = await prepare(src, np.key); } catch { return; }
    if (my !== seq) return;
    if (cover && cover.key !== np.key && cover.src) {   // 걸려 있던 곡이 최근 곡 맨 앞으로
      const was = { key: cover.key, title: cover.title, artist: cover.artist, app: cover.app, src: cover.src };
      recent = [was, ...recent.filter((r) => r.key !== was.key)];
    }
    recent = recent.filter((r) => r.key !== np.key).slice(0, RECENT_MAX);
    cover = Object.assign(next, { title: np.title || '', artist: np.artist || '', app: np.app || '', src });
    // 건 그림째 앱 캐시에 적어 둔다 (큰 커버를 못 찾아 썸네일을 건 곡도 다시 켤 때 그대로 걸리게). 지난 곡도 같이
    if (invoke) invoke('gallery_last_save', { last: { key: np.key, title: np.title || '', artist: np.artist || '', app: np.app || '', src, recent } }).catch(() => {});
    draw();
  }
  function update(np) {
    const info = (x) => x && [x.key, x.playing, Math.round(x.duration || 0)].join('|');
    const infoChanged = info(np) !== info(now);
    now = np;
    const l = !np ? GT.dimIdle : np.playing ? 1 : GT.dimPaused;
    const changed = l !== lit;
    lit = l;
    if (np && (np.key !== key || (np.thumb && !thumbed))) { key = np.key; thumbed = !!np.thumb; hang(np); }
    if (changed || (infoChanged && np?.key === key && thumbed)) draw();       // 커버가 아직 없어 hang 이 그냥 돌아와도 조명은 바뀐다. 길이를 늦게 알려 주면 재생 정보만 다시
  }
  async function poll() {
    if (active() && !document.body.classList.contains('paused')) {
      try { update(await invoke('now_playing', { have: thumbed ? key : '' })); } catch {}
    }
    setTimeout(poll, 3000);
  }

  new MutationObserver(() => (active() ? draw() : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  new MutationObserver(() => { if (dirty && !document.body.classList.contains('paused')) draw(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(draw, 300); });
  window.galleryRedraw = draw;
  window.galleryRoom = (g) => setRoom({ ...sel, ...g });   // 미리보기 콘솔에서 방 바꾸기: galleryRoom({ light: 'dusk' })
  window.galleryRehang = rehang;   // 미리보기에서 위젯 없이 재료·액자 바꾸기를 해 본다: galleryRehang('frame')

  if (invoke) {
    // 켰을 때 아무것도 안 틀고 있으면 지난번에 건 그림을 (앱 캐시의 gallery-last.json 에서) 다시 건다.
    // 예전 판은 곡 정보만 localStorage 에 두고 큰 커버를 다시 찾았다: 그 기록만 있으면 그 길로
    (async () => {
      let last = await invoke('gallery_last').catch(() => null);
      if (!last?.src) {
        let old = null; try { old = JSON.parse(localStorage.getItem('gallery-last')); } catch {}
        if (old && (old.title || old.artist)) last = { ...old, src: await invoke('cover_art', { title: old.title || '', artist: old.artist || '', thumb: null }).catch(() => null) };
      }
      if (Array.isArray(last?.recent) && !recent.length) recent = last.recent.filter((r) => r?.src).slice(0, RECENT_MAX);
      if (!last?.src || cover || key) { if (recent.length) draw(); return; }
      const next = await prepare(last.src, last.key).catch(() => null);
      if (next && !cover && !key) { cover = Object.assign(next, { title: last.title || '', artist: last.artist || '', app: last.app || '', src: last.src }); draw(); }
    })();
    invoke('gallery_notes').then((n) => n && setNotes(n)).catch(() => {});
    poll();
  } else {
    // 미리보기: &recent=<그림>|<그림> &todos=할 일|~끝낸 일 &hide=todo,r1 &title=…&artist=…&dur=초
    recent = (q.get('recent') || '').split('|').filter(Boolean).map((src, i) => ({ key: `recent${i}:${src}`, title: '', artist: '', src }));
    notes = { todos: (q.get('todos') || '').split('|').filter(Boolean).map((t, i) => ({ id: String(i), text: t.replace(/^~/, ''), done: t.startsWith('~') })),
      hung: Object.fromEntries((q.get('hide') || '').split(',').filter(Boolean).map((id) => [id, false])) };
    window.galleryNotes = setNotes;
    const a = q.get('art');
    if (a) update({ key: q.get('key') || a, title: q.get('title') || 'preview', artist: q.get('artist') || '', app: q.get('app') || 'Chrome', duration: +q.get('dur') || 0, playing: q.get('playing') !== '0', thumb: a });
    else draw();
  }
  draw();
})();

// Satellite: 우주 배경 위를 지나는 탐사선. 배경만 쓰는 테마 (기능은 나중에 배경에 맞춰 더한다).
// - 탐사선은 그리지 않는다: NASA 3D Resources 의 공개 모델(카시니·허블·보이저·제임스 웹·파커·ISS, models/*.glb, Draco 압축)을 그대로 띄운다. '없음'도 고를 수 있다
// - 배경은 넷 (설정에서 고른다). 셰이더와 자료 설명은 배경마다 satellite/ 아래 파일에 있다:
//     rings.js 토성 고리 · blackhole.js 블랙홀 (알려진 블랙홀 표 HOLES) · neutron.js 중성자별 · earth.js 지구 · common.js 함께 쓰는 것 (별·필름·빛 번짐)
// - 이 파일은 장면을 만들고 그리는 일만 한다: 설정 읽기(want) → 장면(S) 만들기 → 배경 만들기(make*) → 한 장 그리기(frame) → 되풀이(loop) → 놓아주기(release)
// - 마지막에 필름처럼: 톤 곡선, 주변부 어둡게, 매 장면 바뀌는 그레인. 1초에 30장(설정에서 15·30·60), 가려지면 멈춘다
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { DRACOLoader } from './vendor/three/DRACOLoader.js';
import { QUAD_VS, SKY_FS, ENV_FS, ENV_VS, COPY_FS, BLUR_FS, POST_FS, POST_VS } from './satellite/common.js';
import { RING_FS, RING_VS, RING_SKY_FS, SATURN_VS, SATURN_FS } from './satellite/rings.js';
import { EARTH_VS, EARTH_FS, AIR_FS } from './satellite/earth.js';
import { PWN_FS } from './satellite/neutron.js';
import { HOLES, BH_FS } from './satellite/blackhole.js';

const root = document.documentElement;
const host = document.querySelector('.scene.satellite');
const q = new URLSearchParams(location.search);
const active = () => root.dataset.theme === 'satellite';
const T0 = +(q.get('t') || 0);                    // 미리보기: 시작 시각(초)을 건너뛴다
// 화질 (설정 Satellite 꾸미기: looks.satellite.fps·res·saver. 미리보기는 ?fps=&res=&saver=)
// - 프레임: 15·30·60. 60Hz 화면에서 고르게 나오는 값만 둔다 (예전 24 는 20 으로 떨어져 끊겨 보였다)
// - 해상도: px = 화면 픽셀 비율의 위 끝, bg = 무거운 배경(블랙홀)을 그리는 비율
// - 절전: 켜면(또는 '배터리일 때'로 두고 전원이 빠지면) 15프레임·낮은 해상도로 그린다
const FPS_SET = [15, 30, 60], FPS = 30;
const RES = { low: { px: 1, bg: .75 }, high: { px: 1.5, bg: 1 }, ultra: { px: 2, bg: 1 } };
const SAVERS = ['off', 'battery', 'on'], SAVE = { fps: 15, res: 'low' };
// 원반 결: 기본은 소용돌이 구름(로그 반지름 fbm + 20초 교대, 2026-11-29 채택). 주소에 disk=old 를 붙이면 예전 줄기 결 + 두께 층(diskVol)
const SWIRL = q.get('disk') === 'old' ? 0 : 1;
const GLOW = 1.3;   // 블랙홀 빛 번짐 세기
const HALF = +(q.get('half') || 1);   // 무거운 배경(블랙홀)을 그리는 해상도 비율 — 반(.5)이면 가장자리가 뭉개져 올렸다


// --- 고를 수 있는 것 (설정 Satellite 꾸미기: looks.satellite.bg·craft. 미리보기는 ?bg=&craft=) ------------------

// 탐사선: 모두 NASA 3D Resources 의 공개 모델 (models/SOURCES.txt)
const CRAFTS = { cassini: 'cassini', hubble: 'hubble', voyager: 'voyager', webb: 'webb', parker: 'parker', iss: 'iss' };
// 기체별 크기 보정 (보이저는 긴 자력계 막대 때문에 몸체가 너무 작아진다)
const GROW = { voyager: 1.35 };
// 배경마다: 탐사선 자리(pos: 화면 비율 좌표 -1~1, k: 탐사선을 감싼 공 반지름 / 화면 반높이), 해 방향(카메라 기준), 주변 빛의 방향·색, 노출
const BGS = {
  rings: { pos: [.5, .2], k: .42, near: [.3, .12], kNear: .68, sun: [-.62, .5, .6], sunI: 3.2, bounce: 0xe9c79c, bounceI: .9, envCol: [1, .8, .58], spread: -.02, expo: .9 },
  blackhole: { pos: [.62, -.55], near: [-.5, .12], k: .36, kNear: .26, sun: [-.2, .9, -.35], sunI: 2.4, sunCol: 0xff6420, sunC: [.05, .012, .002], bounce: 0x3a1206, bounceI: .35, follow: true, envN: [0, .7, -.7], envCol: [.3, .08, .015], spread: .45, expo: 1.15 },
  neutron: { pos: [.5, -.04], k: .55, sun: [-.9, .2, .35], sunI: 2.2, sunCol: 0xbcd2ff, bounce: 0x8a8cff, bounceI: .7, envN: [-1, .1, -.2], envCol: [.45, .6, 1.2], spread: .2, expo: 1.1 },
  earth: { pos: [.45, .3], k: .55, sun: [.9, -.05, -.4], sunI: 3.4, bounce: 0x6fa8ff, bounceI: 1.1, envN: [-.4, -.8, -.4], envCol: [.25, .45, 1], spread: .05, expo: 1 },
};
// 잠시 꺼 둔 배경: 중성자별 (2026-12-02, 모양이 마음에 들지 않아서. 코드는 그대로 두고 고를 수만 없게 — 설정의 선택지도 뺐다). 미리보기 주소에 all 을 붙이면 볼 수 있다
const OFF = q.has('all') ? {} : { neutron: 1 };
// 거리 막대는 배경마다 따로 (0 멀리 → 1 가까이): 블랙홀 dist · 토성 distR (0 토성 전체 → 1 고리 바로 위) · 지구 distE (0 예전 구도 → 1 더 가까이). 바탕화면 휠로도 바꾼다
const DIST = { blackhole: 'dist', rings: 'distR', earth: 'distE' };
const unit = (x) => Math.min(1, Math.max(0, +x || 0));
const goal = () => want[DIST[want.bg]] || 0;      // 지금 배경의 거리 목표
const qd = q.has('dist') ? +q.get('dist') : 0;
let want = { bg: q.get('bg') || 'rings', craft: q.get('craft') || 'cassini', hole: q.get('hole') || 'm87', dist: qd, distR: qd, distE: qd, fps: q.get('fps'), res: q.get('res'), saver: q.get('saver'), grain: q.get('grain') };
const pick = (l, base = {}) => { const v = { ...base, ...(l || {}) }; return { bg: BGS[v.bg] && !OFF[v.bg] ? v.bg : 'rings', distR: unit(v.distR), distE: unit(v.distE), craft: CRAFTS[v.craft] || v.craft === 'none' ? v.craft : 'cassini', hole: HOLES[v.hole] ? v.hole : 'm87', fps: FPS_SET.includes(+v.fps) ? +v.fps : FPS, res: RES[v.res] ? v.res : 'high', saver: SAVERS.includes(v.saver) ? v.saver : 'off', grain: v.grain === 'off' ? 'off' : 'on', dist: Math.min(1, Math.max(0, +v.dist || 0)) }; };
want = pick(want);

// --- 장면 ---------------------------------------------------------------------------------

let S = null;                                     // 만들어진 장면 (테마를 떠나면 비운다)

function build() {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'low-power' })   // 화면에는 마지막 필름 단계만 그리니 깊이 버퍼가 필요 없다;
  renderer.autoClear = false;
  const Q = quality(), px = Q.px;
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
    uniforms: { tSrc: { value: null }, uRes: { value: new THREE.Vector2() }, uSeed: { value: 0 }, uPx: { value: px }, uExpo: { value: .9 }, uBlur: { value: 0 }, uHue: { value: 0 }, uGrain: { value: 1 }, uBlurC: { value: new THREE.Vector2(.5, .5) } } });
  post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

  S = { canvas, renderer, satScene, satCam, pivot, sun, bounce, post, postCam, postMat, rt: null, env: null, model: null, craft: null, bg: null,
    w: 0, h: 0, dist: goal(), kick: 0, half: null, sim: T0, last: 0, raf: 0, frames: 0, quadCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), warm: null, pm: null, px, fps: Q.fps, sv: Q.sv, base: Q.bg, scale: Q.bg, slow: 0, upAt: 0, raisedAt: -1e9 };
  S.copyMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: COPY_FS, depthWrite: false, depthTest: false, uniforms: { tSrc: { value: null }, tGlow: { value: null }, tHaze: { value: null }, uGlowA: { value: 0 }, uBlue: { value: 0 } } });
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

// 지금 쓸 화질: 절전이면 프레임·해상도를 낮춘 값
const saving = () => want.saver === 'on' || (want.saver === 'battery' && document.body.classList.contains('battery'));
function quality() {
  const sv = saving(), r = RES[sv ? SAVE.res : want.res];
  return { sv, fps: sv ? Math.min(want.fps, SAVE.fps) : want.fps, px: Math.min(devicePixelRatio || 1, r.px), bg: HALF * r.bg };
}
// 설정·전원이 바뀌면 프레임은 바로, 해상도는 판(렌더 타깃)을 다시 만들어 맞춘다
function applyQuality() {
  if (!S) return;
  const Q = quality();
  S.fps = Q.fps; S.sv = Q.sv;
  if (Q.px === S.px && Q.bg === S.base) return;
  S.px = Q.px; S.base = S.scale = Q.bg; S.slow = 0;
  S.renderer.setPixelRatio(Q.px);
  S.postMat.uniforms.uPx.value = Q.px;
  S.w = 0; resize();
  delete host.dataset.scale;
}

// 설정이 바뀌면 바뀐 것만 다시 만든다
function apply() {
  if (!S) return;
  applyQuality();
  S.postMat.uniforms.uGrain.value = want.grain === 'off' ? 0 : 1;   // 필름 결 (설정에서 끌 수 있다)
  if (!S.bg || S.bg.kind !== want.bg || (S.bg.kind === 'earth' && S.bg.q !== earthHi())) setBg(want.bg);
  if (S.craft !== want.craft) loadModel(want.craft);
  fitTargets();                                   // 탐사선을 넣거나 뺐으면 그림판도 그에 맞게
}

// 사진은 뒤에서 미리 풀어 둔 비트맵으로 받는다. <img> 로 올리면 올리는 순간에 풀면서 화면이 멈춘다 (3072px 하늘 한 장에 0.2초쯤).
// 다 올린 뒤에는 비트맵을 닫아 메모리를 돌려준다 (GPU 에 한 벌 있으면 된다)
const bmpLoader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
function loadTex(url, done) {
  const mine = S;
  bmpLoader.load(url, (bmp) => {
    if (S !== mine) return bmp.close();
    const t = new THREE.Texture(bmp);
    t.colorSpace = THREE.SRGBColorSpace;
    t.onUpdate = () => { t.onUpdate = null; bmp.close(); };
    done(t);
    t.needsUpdate = true;
  }, undefined, (e) => console.error('satellite texture', url, e));
}
// GPU 가 압축된 채로 쓰는 텍스처 (BC1, tools/make_earth_hi.py 가 만든 .bc1). 풀지 않고 올라가므로 같은 메모리로 훨씬 큰 지도를 쓸 수 있다
// (한 픽셀에 0.5바이트 — 사진은 4바이트). 이 PC 가 지원하지 않으면 fail 을 불러 사진으로 돌아간다
const canBc1 = (size) => S.renderer.capabilities.maxTextureSize >= size && S.renderer.extensions.has('WEBGL_compressed_texture_s3tc_srgb');
function loadBc1(url, done, fail) {
  const mine = S;
  fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status)))).then((buf) => {
    if (S !== mine) return;
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x4d314342) throw new Error('not a BC1M file');   // 'BC1M'
    let w = dv.getUint32(4, true), h = dv.getUint32(8, true), off = 16;
    const mips = [];
    for (let i = dv.getUint32(12, true); i > 0; i--) {
      const len = Math.ceil(w / 4) * Math.ceil(h / 4) * 8;
      mips.push({ data: new Uint8Array(buf, off, len), width: w, height: h });
      off += len; w >>= 1; h >>= 1;
    }
    const t = new THREE.CompressedTexture(mips, mips[0].width, mips[0].height, THREE.RGB_S3TC_DXT1_Format);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    // 다 올린 뒤에는 받은 것(85MB)을 바로 놓는다 (GPU 에 한 벌 있으면 된다). 참조만 끊으면 쓰레기 수거가 올 때까지 한참 남아 있어서, 버퍼를 직접 비운다 (transfer)
    t.onUpdate = () => { t.onUpdate = null; t.mipmaps = []; try { buf.transfer?.(0); } catch {} };
    done(t);
    t.needsUpdate = true;
  }).catch((e) => { console.error('satellite texture', url, e); if (S === mine) fail?.(); });
}
function tex(b, url, done) {   // 배경 b 의 사진 하나 (배경이 바뀌었으면 버린다)
  loadTex(url, (t) => { if (S.bg !== b) return t.dispose(); t.anisotropy = 4; b.tex = t; done(t); });
}

// --- 배경마다: b 에 장면(scene)·카메라(cam)·갱신(update)을 채운다 --------------------------------------------
// 토성 고리 (실제 반지름대로. 색과 틈은 카시니 스캔)
function makeRings(b, P) {
  b.scene = new THREE.Scene();
  b.cam = new THREE.PerspectiveCamera(24, S.w / S.h, 1, 3000);
  // 해 쪽 (고리면 좌표): 고리면 위 20도. 멀리서 볼 때 몸통이 오른쪽 앞에서 빛을 받고, 몸통 그림자는 가까이 볼 자리(고리의 +x 쪽)를 비켜 간다
  const sunW = new THREE.Vector3(-.604, -.72, .342).normalize();
  // 뒤의 별 → 토성 몸통 → 고리(반투명) 순으로 그린다
  const sky = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: RING_SKY_FS, depthWrite: false, depthTest: false, uniforms: { uRes: { value: new THREE.Vector2(1, 1) } } });
  const skyM = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sky);
  skyM.frustumCulled = false; skyM.renderOrder = -1;
  b.mat = new THREE.ShaderMaterial({ vertexShader: RING_VS, fragmentShader: RING_FS, transparent: true, premultipliedAlpha: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uSpoke: { value: 0 }, uProf: { value: 0 }, tProf: { value: null }, uSun: { value: sunW } } });
  const body = new THREE.ShaderMaterial({ vertexShader: SATURN_VS, fragmentShader: SATURN_FS, uniforms: { tMap: { value: null }, tProf: { value: null }, uSun: { value: sunW }, uReady: { value: 0 }, uProf: { value: 0 } } });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 96), body);
  globe.rotation.x = Math.PI / 2;                 // 공의 극(y)을 고리면의 수직(z)으로
  globe.scale.set(60.268, 54.364, 60.268);        // 적도·극 반지름 (1 = 1000 km)
  tex(b, 'textures/satellite/ring_profile.png', (t) => { for (const m of [b.mat, body]) { m.uniforms.tProf.value = t; m.uniforms.uProf.value = 1; } });
  // 몸통 지도는 몸통이 처음 보일 때 읽는다 (고리 가까이에만 머물면 끝내 읽지 않는다 — GPU 메모리 90MB 쯤)
  const loadMap = () => { b.asked = true; loadTex('textures/satellite/saturn.jpg', (t) => { if (S?.bg !== b) return t.dispose(); t.anisotropy = 8; b.map = t; body.uniforms.tMap.value = t; body.uniforms.uReady.value = 1; }); };
  b.dispose2 = () => b.map?.dispose();
  b.scene.add(skyM, globe, new THREE.Mesh(new THREE.PlaneGeometry(320, 320, 1, 1), b.mat));
  const sunC = new THREE.Vector3();
  b.solid = () => globe.visible;                  // 몸통이 보이는 동안은 가장자리를 다듬어야 한다 (fitTargets)
  b.update = (t) => {
    const k = ease(S.dist);
    aim(b.cam, t, k);
    b.mat.uniforms.uT.value = t; b.mat.uniforms.uSpoke.value = (t * .0016) % (Math.PI * 2);
    globe.rotation.y = t * .0021;                 // 줄무늬가 아주 천천히 돈다
    const px = S.renderer.getPixelRatio(); sky.uniforms.uRes.value.set(S.w * px, S.h * px);
    const vis = S.dist < .995;                    // 고리 바로 위에서는 몸통이 카메라 뒤에 있다
    if (globe.visible !== vis) { globe.visible = vis; fitTargets(); }
    if (vis && !b.asked) loadMap();
    // 탐사선이 받는 햇빛: 멀리서는 토성과 같은 쪽에서, 고리 가까이에서는 예전 그대로
    sunC.copy(sunW).transformDirection(b.cam.matrixWorldInverse).lerp(S.sunV, k).normalize();
    S.sun.position.copy(sunC).multiplyScalar(10);
  };
  globe.visible = goal() < .995;
  if (globe.visible) loadMap();
  aim(b.cam, 0);
  const m = new THREE.Matrix3().setFromMatrix4(b.cam.matrixWorldInverse);
  b.envN = new THREE.Vector3(0, 0, -1).applyMatrix3(m).normalize();   // 고리면 쪽 (탐사선 아래 뒤)
}

// 블랙홀 (빛이 휘는 길을 따라가 그린다. 무거워서 따로 낮출 수 있는 판에 그린다)
function makeBlackhole(b, P) {
  b.scene = new THREE.Scene();
  b.cam = S.quadCam;
  b.half = true;
  b.mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: BH_FS, depthWrite: false, uniforms: {
    uRes: { value: new THREE.Vector2(S.w, S.h) }, uT: { value: 0 }, uTan: { value: .36 }, uCam: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
    uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uCtr: { value: new THREE.Vector2() },
    uSwirl: { value: SWIRL }, uRin: { value: 6 }, uRout: { value: 24 }, uBright: { value: 1 }, uOp: { value: .8 }, uHot: { value: new THREE.Vector3() }, uCool: { value: new THREE.Vector3() },
    tSky: { value: null }, tSkyHi: { value: null }, uHi: { value: 0 }, uFloor: { value: 0 }, uTint: { value: 0 }, uGlow: { value: 0 }, uVoid: { value: 0 }, uSkyGain: { value: 0 }, uTilt: { value: 0 }, uStarSize: { value: 0 }, uStarGlow: { value: 0 }, uJet: { value: 0 }, uDop: { value: 1.6 }, uBlue: { value: 0 }, uNone: { value: 0 }, uStarLum: { value: 2.6 }, uStream: { value: 0 },
    uStars: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(0, 0, -1, 0)) }, uSpot: { value: new THREE.Vector3() }, uStrE: { value: new THREE.Vector3() }, uStrF: { value: new THREE.Vector3(0, 0, -1) },
    uStarDir: { value: new THREE.Vector3(0, 0, -1) }, uStarCol: { value: new THREE.Vector3() } } });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), b.mat);
  m.frustumCulled = false;
  b.scene.add(m);
  b.update = (t) => bhAim(b, t);
  b.dispose2 = () => { b.sky?.dispose(); b.skyHi?.dispose(); };
}

// 중성자별 (펄서와 그 둘레의 성운)
function makeNeutron(b, P) {
  b.scene = new THREE.Scene();
  b.cam = S.quadCam;
  b.mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: PWN_FS, depthWrite: false, uniforms: { uRes: { value: new THREE.Vector2(S.w, S.h) }, uT: { value: 0 }, uPass: { value: 1 }, tNeb: { value: null } } });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), b.mat);
  m.frustumCulled = false;
  b.scene.add(m);
  // 성운 몸통은 판(b.neb)에 그려 두고 8초에 한 번만 다시 그린다 (그사이 일렁임은 눈에 안 보일 만큼 작다)
  b.update = (t) => {
    const u = b.mat.uniforms, px = S.renderer.getPixelRatio(), W = Math.round(S.w * px), H = Math.round(S.h * px);
    u.uT.value = t; u.uRes.value.set(S.w, S.h);
    if (!b.neb || b.neb.width !== W || b.neb.height !== H) { b.neb?.dispose(); b.neb = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false }); b.nebAt = -1e9; }
    if (Math.abs(t - b.nebAt) > 8) {
      const was = S.renderer.getRenderTarget();
      u.uPass.value = 0; u.tNeb.value = null;
      S.renderer.setRenderTarget(b.neb); S.renderer.render(b.scene, b.cam); S.renderer.setRenderTarget(was);
      b.nebAt = t;
    }
    u.uPass.value = 1; u.tNeb.value = b.neb.texture;
  };
  b.dispose2 = () => b.neb?.dispose();
}

// 지구
const EARTH_NEAR = { zoom: 2, left: 8, down: 10 };   // 가장 가까이: 확대 배율, 고개를 돌리는 각(도)
function makeEarth(b, P) {
  b.scene = new THREE.Scene();
  b.cam = new THREE.PerspectiveCamera(30, S.w / S.h, .1, 100);
  const sky = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: SKY_FS, depthWrite: false, uniforms: { uRes: { value: new THREE.Vector2(S.w, S.h) } } });
  const skyM = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sky);
  skyM.frustumCulled = false; skyM.renderOrder = -1;
  const sunE = new THREE.Vector3(...P.sun).normalize();
  b.mat = new THREE.ShaderMaterial({ vertexShader: EARTH_VS, fragmentShader: EARTH_FS, uniforms: { tMap: { value: null }, tNight: { value: null }, uSun: { value: sunE }, uReady: { value: 0 }, uNight: { value: 0 }, uT: { value: 0 } } });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 96), b.mat);
  const air = new THREE.Mesh(new THREE.SphereGeometry(1.045, 128, 64), new THREE.ShaderMaterial({ vertexShader: EARTH_VS, fragmentShader: AIR_FS, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: { uSun: { value: sunE } } }));
  const earth = new THREE.Group();
  earth.add(globe, air);   // 대기는 EARTH_FS 의 가장자리 빛으로 (따로 껍질을 씌우면 떨어진 고리처럼 보였다)
  earth.position.set(-.95, -1.12, -3.);
  earth.rotation.set(.38, 0, .2);
  b.scene.add(skyM, earth);
  // 낮 지도는 해상도 설정이 낮음(또는 절전)이면 예전 3840px 사진, 아니면 16384px 압축 지도 (사진으로는 8192px 만 돼도 GPU 메모리를 400MB 가까이 더 썼다)
  b.q = earthHi();
  b.texs = [];
  const keep = (t, done) => { if (S?.bg !== b) return t.dispose(); b.texs.push(t); done(t); };
  const day = (t) => keep(t, () => { t.anisotropy = 8; b.mat.uniforms.tMap.value = t; b.mat.uniforms.uReady.value = 1; });
  const photo = () => loadTex(`textures/satellite/${b.q ? 'earth_6k' : 'earth'}.jpg`, day);
  // 높음·매우 높음: 16384px 압축 지도 (확대해도 선명하다, 2026-12-02). 지원하지 않는 PC 는 6144px 사진으로
  if (b.q && canBc1(16384)) loadBc1('textures/satellite/earth_16k.bc1', day, photo); else photo();
  // 밤 불빛은 흑백이라 한 채널(R8)로 올린다 (네 채널로 올리면 네 배). 색 공간 변환이 없으므로 밝기 곡선은 셰이더가 푼다 (earth.js)
  loadTex('textures/satellite/earth_night.jpg', (t) => keep(t, () => { t.format = THREE.RedFormat; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; b.mat.uniforms.tNight.value = t; b.mat.uniforms.uNight.value = 1; }));
  b.dispose2 = () => b.texs.forEach((t) => t.dispose());
  // 거리 막대 (distE): 0 = 예전 구도, 1 = 지구의 가장자리 쪽으로 고개를 돌리며 두 배쯤 당겨 본다 (지도가 6144px 이라 그보다 당기면 흐려진다)
  b.update = (t) => {
    globe.rotation.y = -1.9 + t * .0042; b.mat.uniforms.uT.value = t; sky.uniforms.uRes.value.set(S.w, S.h);
    const k = ease(S.dist), zoom = mix(1, EARTH_NEAR.zoom, k);
    b.cam.rotation.set(THREE.MathUtils.degToRad(EARTH_NEAR.down) * -k, THREE.MathUtils.degToRad(EARTH_NEAR.left) * k, 0);
    if (b.cam.zoom !== zoom) { b.cam.zoom = zoom; b.cam.updateProjectionMatrix(); }
  };
}
const MAKE = { rings: makeRings, blackhole: makeBlackhole, neutron: makeNeutron, earth: makeEarth };

const earthHi = () => want.res !== 'low' && !saving();
function setBg(kind) {
  S.bg?.dispose();
  const P = BGS[kind], b = { kind, P };
  MAKE[kind](b, P);
  b.envN = b.envN || new THREE.Vector3(...P.envN).normalize();
  b.dispose = () => { dispose(b.scene); b.tex?.dispose(); b.dispose2?.(); };
  S.bg = b;
  S.dist = goal();                                // 거리는 배경마다 따로라, 배경을 바꾸면 그 배경의 값에서 바로 시작한다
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
  fitTargets();
  warmAll();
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
  const hiName = want.res !== 'low' && !saving() ? H.sky.hi : null, skyKey = `${want.hole}|${hiName || ''}`;
  if (b.skyFor !== skyKey) {                       // 블랙홀을 바꾸면 그 자리의 하늘 사진으로 (해상도 설정이 바뀌어도)
    const name = want.hole; b.skyFor = skyKey;
    loadTex(`textures/satellite/sky_${H.sky.file || name}.jpg`, (tx) => {
      if (S?.bg !== b || b.skyFor !== skyKey) return tx.dispose();
      tx.generateMipmaps = false; tx.minFilter = THREE.LinearFilter;
      b.sky?.dispose(); b.sky = tx; u.tSky.value = tx;
    });
    b.skyHi?.dispose(); b.skyHi = null; u.tSkyHi.value = null;
    if (hiName) loadTex(`textures/satellite/skyhi_${hiName}.jpg`, (tx) => {
      if (S?.bg !== b || b.skyFor !== skyKey) return tx.dispose();
      tx.generateMipmaps = false; tx.minFilter = THREE.LinearFilter;
      b.skyHi = tx; u.tSkyHi.value = tx;
    });
  }
  u.uSkyGain.value = u.tSky.value ? H.sky.gain : 0; u.uHi.value = u.tSkyHi.value ? 1 : 0;
  u.uFloor.value = H.sky.floor || 0; u.uTint.value = H.sky.tint || 0; u.uGlow.value = H.glow || 0; u.uVoid.value = H.op > .5 ? 1 : 0;   // 원반이 있는 블랙홀만
  u.uTilt.value = H.sky.tilt; u.uJet.value = H.jet || 0; u.uDop.value = H.dop || 1.6; u.uBlue.value = H.blue || 0; u.uNone.value = H.none || 0;
  u.uStarSize.value = H.star?.size || 0; u.uStarGlow.value = H.star?.glow || 0;
  if (H.star) { u.uStarDir.value.set(...H.star.dir).normalize(); u.uStarCol.value.set(...H.star.col); }
  u.uStarLum.value = H.star?.lum || 2.6;
  // 둘레를 도는 별: 블랙홀 둘레 하늘에서 제각각 타원을 그린다 (카메라가 보는 블랙홀 자리 기준)
  const st = u.uStars.value, ov = new THREE.Vector3();
  for (let i = 0; i < st.length; i++) {
    const o = H.stars?.[i];
    if (!o) { st[i].w = 0; continue; }
    const ph = t / o[2] * 6.2832 + o[4], ca = Math.cos(o[3]), sa = Math.sin(o[3]), ex = o[0] * Math.cos(ph), ey = o[1] * Math.sin(ph);
    ov.copy(fwd).addScaledVector(right, ex * ca - ey * sa).addScaledVector(up, ex * sa + ey * ca).normalize();
    st[i].set(ov.x, ov.y, ov.z, o[5]);
  }
  // 플레어: 가끔 번쩍였다 잦아든다
  if (H.spot) u.uSpot.value.set(H.spot.r, t / H.spot.period, H.spot.gain * Math.max(0, Math.sin(t / 19) * .7 + Math.sin(t / 7.3) * .3) ** 2);
  else u.uSpot.value.set(0, 0, 0);
  // 기체 흐름: 짝별 쪽 먼 곳에서 원반 바깥 가장자리로 (원반이 도는 쪽으로 조금 비껴 닿는다)
  u.uStream.value = H.stream && H.star ? H.stream : 0;
  if (u.uStream.value) {
    const sd = u.uStarDir.value, th = Math.atan2(sd.z, sd.x) + .55;
    u.uStrE.value.set(Math.cos(th), 0, Math.sin(th)).multiplyScalar(H.rout * .9);
    u.uStrF.value.copy(sd).multiplyScalar(400);
  }
  S.postMat.uniforms.uBlurC.value.set(.5 + u.uCtr.value.x / asp / 2, .5 + u.uCtr.value.y / 2);
}

// 토성 시점. k = 1 (고리 가까이): 고리 반지름 R 위 높이에서 바깥쪽을 내려다본다. 몇 분에 걸쳐 반지름·기울기가 아주 조금 흐른다
// k = 0 (멀리): 토성 전체가 화면 왼쪽에 들어오게 멀리서 비스듬히 본다. 그 사이는 토성 위를 지나 고리로 날아드는 길
const SAT_FAR = { D: 700, el: 17, roll: -16, x: .34, y: .1 };   // 거리(천 km)·고리면 위 높이각·기울임, 토성을 화면 가운데에서 비켜 놓는 정도(화면 반폭·반높이 비율)
function aim(cam, t, k = 1) {
  const R = 119.6 + 2.2 * Math.sin(t / 260) + .8 * Math.sin(t / 97 + 1);
  const el = THREE.MathUtils.degToRad(mix(SAT_FAR.el, 57, k) + 2 * Math.sin(t / 340) * mix(.4, 1, k));
  const az = -.06 + .025 * Math.sin(t / 410);
  const T = new THREE.Vector3(R * Math.cos(az), R * Math.sin(az), 0).multiplyScalar(k);
  const out = new THREE.Vector3(Math.cos(az), Math.sin(az), 0);
  const D = Math.exp(mix(Math.log(SAT_FAR.D), Math.log(70), k));
  cam.position.copy(T).addScaledVector(out, -D * Math.cos(el)).add(new THREE.Vector3(0, 0, D * Math.sin(el)));
  cam.up.set(0, 0, 1);
  cam.lookAt(T);
  cam.rotateZ(THREE.MathUtils.degToRad(mix(SAT_FAR.roll, -33, k) + 1.5 * Math.sin(t / 300)));
  if (k < 1) {                                    // 멀리서는 토성을 왼쪽으로 비켜 놓는다 (오른쪽은 탐사선 자리)
    const hh = D * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (1 - k);
    cam.translateX(SAT_FAR.x * hh * cam.aspect);
    cam.translateY(SAT_FAR.y * hh);
  }
  cam.updateMatrixWorld();
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
}

function makeEnv(P, n, sunV) {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({ vertexShader: ENV_VS, fragmentShader: ENV_FS, side: THREE.BackSide,
    uniforms: { uN: { value: n }, uSun: { value: sunV }, uSunC: { value: new THREE.Vector3(...(P.sunC || [1, .95, .88])) }, uCol: { value: new THREE.Vector3(...P.envCol).multiplyScalar(.9) }, uSpread: { value: P.spread } } })));
  S.pm ||= new THREE.PMREMGenerator(S.renderer);   // 하나를 두고 다시 쓴다 (매번 새로 만들면 그때마다 셰이더를 다시 지어 잠깐 멈춘다)
  S.env?.dispose();
  S.env = S.pm.fromScene(sc, 0, .1, 100);
  dispose(sc);
  S.satScene.environment = S.env.texture;
}

function loadModel(name) {
  S.craft = name;
  if (name === 'none') {                          // 탐사선 없음: 배경만. 띄워 둔 것은 치운다 (읽는 중이던 것은 아래 S.craft 확인에 걸려 버려진다)
    if (S.model) { S.pivot.remove(S.model); dispose(S.model); S.model = null; }
    host.dataset.ready = name;
    return;
  }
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
    holder.visible = false;                       // 셰이더가 다 지어진 뒤에 보인다 (처음 그리는 순간에 지으면 화면이 멈춘다)
    S.pivot.add(holder);
    S.model = holder;
    const show = () => { if (S !== mine || S.model !== holder) return; holder.visible = true; host.dataset.ready = name; };
    warm([[S.rt, S.satScene, S.satCam]]).then(show, show);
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
  const px = S.renderer.getPixelRatio();
  fitTargets(true);
  S.postMat.uniforms.uRes.value.set(w * px, h * px);
}

// 그림판(렌더 타깃)은 지금 장면에 필요한 만큼만 둔다. 이 노트북에서는 GPU 메모리가 장부의 두 배쯤 들어서, 안 쓰는 판을 두면 수백 MB 가 헛돈다
// - 가장 큰 판(S.rt)의 계단 지우기(MSAA 4배)와 깊이 버퍼는 입체가 있을 때만 — 탐사선이 있거나 배경이 지구이거나 토성 몸통이 보일 때.
//   없으면 화면을 덮는 네모만 그리므로 둘 다 쓸 데가 없다 (높음 해상도에서 약 140MB, 매우 높음에서 약 250MB)
// - 낮춘 해상도 판(half)과 빛 번짐 판들(glow·haze)은 블랙홀 배경에서만
function fitTargets(force) {
  if (!S || !S.w) return;
  const px = S.renderer.getPixelRatio(), W = Math.round(S.w * px), H = Math.round(S.h * px);
  const solid = want.craft !== 'none' || S.bg?.kind === 'earth' || !!S.bg?.solid?.(), heavy = !!S.bg?.half;
  const opt = { type: THREE.HalfFloatType, depthBuffer: false };   // 화면을 덮는 네모 하나만 그리는 판들은 깊이 버퍼가 필요 없다
  const rtKey = `${W}x${H}|${solid}`, hfKey = heavy ? `${W}x${H}|${S.scale}` : '';
  if (force || S.rtKey !== rtKey) {
    S.rt?.dispose();
    S.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: solid ? 4 : 0, depthBuffer: solid });
    S.rtKey = rtKey;
  }
  if (force || S.hfKey !== hfKey) {
    for (const k of ['half', 'glow', 'glow2', 'haze', 'haze2']) { S[k]?.dispose(); S[k] = null; }
    if (heavy) {
      S.half = new THREE.WebGLRenderTarget(Math.round(W * S.scale), Math.round(H * S.scale), opt);
      const gw = Math.max(8, Math.round(W / 10)), gh = Math.max(8, Math.round(H / 10));     // 빛 번짐용 작은 사본 둘 (화면의 1/10, 번갈아 흐린다)
      S.glow = new THREE.WebGLRenderTarget(gw, gh, opt); S.glow2 = new THREE.WebGLRenderTarget(gw, gh, opt);
      const hw = Math.max(4, Math.round(gw / 4)), hh = Math.max(4, Math.round(gh / 4));     // 넓고 옅은 번짐용 (화면의 1/40) — 블랙홀 바깥까지 뿌옇게 번지는 빛
      S.haze = new THREE.WebGLRenderTarget(hw, hh, opt); S.haze2 = new THREE.WebGLRenderTarget(hw, hh, opt);
    }
    S.hfKey = hfKey;
  }
}

function frame(t, dt = 1 / FPS) {
  const { renderer, pivot, satCam, bg } = S;
  // 거리: 목표로 처음엔 빠르게, 끝엔 천천히 다가간다 (약 2초). 움직이는 빠르기만큼 흐림과 시야 넓힘
  const prev = S.dist;
  const to = goal();
  S.dist += (to - S.dist) * (1 - Math.exp(-dt * 1.9));
  if (Math.abs(to - S.dist) < .0005) S.dist = to;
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
    cu.tSrc.value = S.half.texture; cu.uBlue.value = (bg.kind === 'blackhole' && HOLES[want.hole]?.blue) || 0;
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

// 셰이더를 뒤에서 미리 지어 둔다. 처음 그리는 순간에 지으면 다 될 때까지 화면이 멈춘다 (블랙홀 셰이더는 0.3초쯤).
// 판(렌더 타깃)에 그리는지 화면에 그리는지에 따라 다른 셰이더가 지어지므로, 실제로 그릴 때와 같은 판을 걸어 놓고 맡긴다
function warm(pairs) {
  const r = S.renderer, was = r.getRenderTarget(), mats = new Set();
  for (const [rt, scene, cam] of pairs) { r.setRenderTarget(rt); r.compile(scene, cam).forEach((m) => mats.add(m)); }
  r.setRenderTarget(was);
  // 다 지어졌는지는 직접 묻는다. three 의 compileAsync 는 기다리는 사이에 재질이 버려지면(탐사선·배경을 바꾸면) 오류로 멈춰 화면이 영영 검게 남았다.
  // 버려진 재질은 건너뛰고, 그래도 8초가 넘으면 그냥 그린다
  return new Promise((ok) => {
    const t0 = performance.now();
    (function poll() {
      let busy = false;
      try { mats.forEach((m) => { const pr = r.properties.get(m).currentProgram; if (pr && !pr.isReady()) busy = true; }); } catch {}
      if (busy && performance.now() - t0 < 8000) setTimeout(poll, 10); else ok();
    })();
  });
}
function warmAll() {
  const mine = S, bg = S.bg;
  const done = () => { if (S === mine && mine.warm === job) mine.warm = null; };
  const pairs = [[bg.half ? S.half : S.rt, bg.scene, bg.cam], [S.rt, S.satScene, S.satCam], [null, S.post, S.postCam]];
  if (bg.half) pairs.push([S.glow, S.blur, S.quadCam], [S.rt, S.copy, S.quadCam]);   // 늘려 붙이기·빛 번짐은 블랙홀에서만 쓴다
  const job = warm(pairs).then(done, done);
  S.warm = job;
}

// GPU 가 못 따라올 때(다른 프로그램이 GPU 를 쓰거나 절전으로 느려졌을 때) 블랙홀 배경만 조금 낮은 해상도로 그려 움직임이 끊기지 않게 한다.
// 탐사선과 마지막 필름 단계는 그대로다. 여유가 생기면 다시 올리고, 올리자마자 또 느려지면 한동안(10분) 올리지 않는다
function pace(real, gap, ts) {
  if (!S.bg?.half) return;
  S.slow = real > gap * 1.3 ? S.slow + real : Math.max(0, S.slow - real);
  let k = S.scale;
  if (S.slow > 1500 && k > S.base * .5) { k = Math.max(S.base * .5, k - .17); S.upAt = ts + (ts - S.raisedAt < 30000 ? 600000 : 90000); }
  else if (k < S.base && S.slow === 0 && ts > S.upAt) { k = Math.min(S.base, k + .17); S.upAt = ts + 90000; S.raisedAt = ts; }
  if (k === S.scale) return;
  S.scale = k; S.slow = 0;
  fitTargets();
  host.dataset.scale = k.toFixed(2);
}

function loop(ts) {
  if (!S) return;
  S.raf = requestAnimationFrame(loop);
  const b = document.body.classList;
  if (b.contains('paused') || S.warm) { S.last = ts; return; }   // 셰이더가 다 지어질 때까지는 그리지 않는다
  if (saving() !== S.sv) applyQuality();        // 전원을 꽂거나 뺐다 (절전 '배터리일 때')
  const gap = 1000 / S.fps;
  if (ts - S.last < gap - 6) return;             // 60Hz 화면의 반 칸(8ms)보다 조금 작게: 15·30·60 이 각각 4·2·1칸마다 고르게 나온다
  pace(ts - S.last, gap, ts);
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
  s.env?.dispose(); s.pm?.dispose(); s.rt?.dispose(); s.half?.dispose(); dispose(s.copy);
  s.glow?.dispose(); s.glow2?.dispose(); s.haze?.dispose(); s.haze2?.dispose(); dispose(s.blur);
  // GL 을 놓기만 하면(forceContextLoss) GPU 메모리가 돌아오지 않는다 (테마를 오갈수록 수백 MB 씩 쌓였다).
  // 지운 것이 GPU 쪽에 실제로 전해져야(flush) 돌아오므로: 다 지우고 → 화면 버퍼를 줄이고 → 전한 뒤 → 조금 있다가 놓는다
  s.renderer.dispose();
  s.renderer.setSize(1, 1, false);
  const gl = s.renderer.getContext();
  gl.flush();
  setTimeout(() => s.renderer.forceContextLoss(), 500);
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
  const key = DIST[want.bg];
  if (!S || !key) return;
  want[key] = unit(want[key] - dy * .0011);
  clearTimeout(distSave);
  distSave = setTimeout(() => tauri?.event.emit('satellite-dist', { key, value: want[key] }), 400);   // 설정 창이 받아 저장하고 막대를 맞춘다
}
if (tauri) tauri.event.listen('wall-wheel', (e) => wheel(e.payload));
addEventListener('wheel', (e) => wheel(e.deltaY), { passive: true });   // 미리보기, 또는 아이콘을 숨겨 배경 창이 직접 받을 때
addEventListener('resize', resize);
new MutationObserver(() => (active() ? ready.then(() => active() && start()) : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
if (active()) ready.then(() => active() && start());

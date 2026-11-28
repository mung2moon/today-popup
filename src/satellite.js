// Satellite: 토성 고리 위를 지나는 카시니 탐사선. 배경만 쓰는 테마 (기능은 나중에 배경에 맞춰 더한다).
// - 탐사선은 그리지 않는다: NASA 3D Resources 의 공개 모델 "Cassini-Huygens (A)" (models/cassini.glb, Draco 압축) 를 그대로 띄운다
// - 고리는 실제 반지름(km)대로 C·B 고리, 카시니 간극, A 고리(엥케·킬러 간극), F 고리를 셰이더로 그린다.
//   고리 알갱이는 케플러 속도(안쪽이 빠르게)로 돌고, 바퀴살(spoke)은 자기장을 따라 통째로 돈다. 시점도 몇 분에 걸쳐 천천히 흐른다
// - 마지막에 필름처럼: 톤 곡선, 주변부 어둡게, 매 장면 바뀌는 그레인. 24fps 로 묶고 가려지면 멈춘다
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { DRACOLoader } from './vendor/three/DRACOLoader.js';

const root = document.documentElement;
const host = document.querySelector('.scene.satellite');
const q = new URLSearchParams(location.search);
const active = () => root.dataset.theme === 'satellite';
const T0 = +(q.get('t') || 0);                    // 미리보기: 시작 시각(초)을 건너뛴다
const FPS = 24;

// 1 = 1000 km. 고리 무늬가 화면에서 흐르는 빠르기 (실제보다 약 15배: 1440px 화면에서 초당 5px 남짓)
const FLOW = 0.22;

// --- 고리 (토성 중심이 원점, 고리면 z=0) --------------------------------------------------

const RING_FS = /* glsl */`
varying vec2 vP;
uniform float uT, uSpoke;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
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
  gl_FragColor = vec4(lit * .62, 1.);
}`;
const RING_VS = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// --- 탐사선 둘레 빛 (반사용 환경): 뒤쪽 아래로 고리가 주황빛으로 깔리고, 왼쪽 위에서 해 ---------------

const ENV_FS = /* glsl */`
varying vec3 vD;
uniform vec3 uN, uSun;
void main(){
  vec3 d = normalize(vD);
  float below = -dot(d, uN);                       // 고리면 쪽
  float band = .55 + .45 * sin(dot(d, vec3(9., 4., 13.)));
  vec3 c = vec3(1., .5, .16) * .9 * smoothstep(-.02, .25, below) * band;
  c += vec3(1., .95, .88) * 60. * smoothstep(.9985, .9995, dot(d, uSun));
  c += vec3(.02, .018, .016);
  gl_FragColor = vec4(c, 1.);
}`;
const ENV_VS = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

// --- 필름: 톤 곡선, 주변부, 그레인 --------------------------------------------------------

const POST_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uRes;
uniform float uSeed, uPx;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x + .03)) / (x*(2.43*x + .59) + .14), 0., 1.); }
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  // 번짐: 밝은 곳 둘레가 살짝 붉게 번진다 (필름 할레이션)
  vec2 o = 2.5 / uRes;
  vec3 g = texture2D(tSrc, vUv + vec2(o.x, 0.)).rgb + texture2D(tSrc, vUv - vec2(o.x, 0.)).rgb
         + texture2D(tSrc, vUv + vec2(0., o.y)).rgb + texture2D(tSrc, vUv - vec2(0., o.y)).rgb;
  c += max(g * .25 - .6, 0.) * vec3(.5, .18, .06);
  c = aces(c * .9);
  c = pow(c, vec3(.9, .96, 1.04));                 // 그림자는 붉게, 밝은 데는 노랗게
  c = pow(c, vec3(1. / 2.2));
  vec2 v = vUv - .5; v.x *= uRes.x / uRes.y;
  c *= 1. - .6 * smoothstep(.3, 1.1, length(v));
  // 그레인: 한 화소 알갱이 + 조금 더 굵은 덩어리, 장면마다 새로. 중간 밝기에서 가장 세다
  vec2 p = gl_FragCoord.xy / uPx + uSeed * vec2(131.7, 71.3);
  float gr = (h12(p) - .5) * 1.2 + (n2(p * .55) - .5) * .6 + (h12(p * 1.7 + 17.) - .5) * .5;
  float l = dot(c, vec3(.3, .59, .11));
  c += gr * (.028 + .034 * (1. - abs(l * 2. - 1.))) * vec3(1., .97, .93);   // 처음(.075+.09)은 너무 거칠다는 말씀에 약 40% 로
  c = c * .95 + vec3(.03, .024, .02);              // 필름 바탕: 검정이 아주 살짝 뜬다
  gl_FragColor = vec4(c, 1.);
}`;
const POST_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// --- 장면 ---------------------------------------------------------------------------------

let S = null;                                     // 만들어진 장면 (테마를 떠나면 비운다)

function build() {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  renderer.autoClear = false;
  const px = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(px);

  // 고리 장면: 카메라는 고리면 위에서 바깥쪽을 내려다본다
  const ringScene = new THREE.Scene();
  const ringCam = new THREE.PerspectiveCamera(24, 1, 1, 3000);
  const ringMat = new THREE.ShaderMaterial({ vertexShader: RING_VS, fragmentShader: RING_FS, uniforms: { uT: { value: 0 }, uSpoke: { value: 0 } } });
  ringMat.extensions = { derivatives: true };
  ringScene.add(new THREE.Mesh(new THREE.PlaneGeometry(320, 320, 1, 1), ringMat));

  // 탐사선 장면 (카메라 기준 좌표). 해는 왼쪽 위 앞에서
  const satScene = new THREE.Scene();
  const satCam = new THREE.PerspectiveCamera(24, 1, .1, 50);
  satCam.position.set(0, 0, 3.5);
  const sunV = new THREE.Vector3(-.62, .5, .6).normalize();
  const sun = new THREE.DirectionalLight(0xfff2e0, 3.2);
  sun.position.copy(sunV).multiplyScalar(10);
  satScene.add(sun);
  const bounce = new THREE.DirectionalLight(0xff8a3a, .9);
  satScene.add(bounce);
  const pivot = new THREE.Group();
  satScene.add(pivot);

  const post = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = new THREE.ShaderMaterial({ vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false,
    uniforms: { tSrc: { value: null }, uRes: { value: new THREE.Vector2() }, uSeed: { value: 0 }, uPx: { value: px } } });
  post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

  S = { canvas, renderer, ringScene, ringCam, ringMat, satScene, satCam, pivot, bounce, sunV, post, postCam, postMat, rt: null, env: null, model: null, w: 0, h: 0, sim: T0, last: 0, raf: 0, frames: 0 };
  resize();
  aim(0);
  makeEnv();
  loadModel();
}

// 시점: 고리 반지름 R 위 높이에서 바깥쪽을 내려다본다. 몇 분에 걸쳐 반지름·기울기가 아주 조금 흐른다
function aim(t) {
  const { ringCam } = S;
  const R = 119.6 + 2.2 * Math.sin(t / 260) + .8 * Math.sin(t / 97 + 1);
  const el = THREE.MathUtils.degToRad(57 + 2 * Math.sin(t / 340));
  const az = -.06 + .025 * Math.sin(t / 410);
  const T = new THREE.Vector3(R * Math.cos(az), R * Math.sin(az), 0);
  const out = new THREE.Vector3(Math.cos(az), Math.sin(az), 0);
  const D = 70;
  ringCam.position.copy(T).addScaledVector(out, -D * Math.cos(el)).add(new THREE.Vector3(0, 0, D * Math.sin(el)));
  ringCam.up.set(0, 0, 1);
  ringCam.lookAt(T);
  ringCam.rotateZ(THREE.MathUtils.degToRad(-33 + 1.5 * Math.sin(t / 300)));
  ringCam.updateMatrixWorld();
}

// 고리면의 법선을 카메라 좌표로 (탐사선 반사·되비침 방향)
function ringNormalV() {
  const m = new THREE.Matrix3().setFromMatrix4(S.ringCam.matrixWorldInverse);
  return new THREE.Vector3(0, 0, 1).applyMatrix3(m).normalize();
}

function makeEnv() {
  const { renderer } = S;
  const nV = ringNormalV();
  S.bounce.position.copy(nV).multiplyScalar(-10);
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({ vertexShader: ENV_VS, fragmentShader: ENV_FS, side: THREE.BackSide,
    uniforms: { uN: { value: nV }, uSun: { value: S.sunV } } })));
  const pm = new THREE.PMREMGenerator(renderer);
  S.env = pm.fromScene(sc, 0, .1, 100);
  pm.dispose();
  sc.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  S.satScene.environment = S.env.texture;
}

function loadModel() {
  const draco = new DRACOLoader().setDecoderPath('./vendor/three/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const mine = S;
  loader.load('models/cassini.glb', (g) => {
    draco.dispose();
    if (S !== mine) return dispose(g.scene);
    const m = g.scene;
    const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    m.position.sub(c);
    const holder = new THREE.Group();
    holder.add(m);
    holder.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
    m.traverse((o) => { if (o.material) o.material.envMapIntensity = 1.4; });
    S.pivot.add(holder);
    S.model = holder;
    host.dataset.ready = '1';
  }, undefined, (e) => { console.error('cassini', e); draco.dispose(); });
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
  S.ringCam.aspect = S.satCam.aspect = w / h;
  S.ringCam.updateProjectionMatrix(); S.satCam.updateProjectionMatrix();
  S.rt?.dispose();
  const px = S.renderer.getPixelRatio();
  S.rt = new THREE.WebGLRenderTarget(Math.round(w * px), Math.round(h * px), { type: THREE.HalfFloatType, samples: 4 });
  S.postMat.uniforms.uRes.value.set(w * px, h * px);
}

function frame(t) {
  const { renderer, ringMat, pivot, satCam } = S;
  aim(t);
  ringMat.uniforms.uT.value = t;
  ringMat.uniforms.uSpoke.value = (t * .0016) % (Math.PI * 2);   // 바퀴살: 고리 알갱이보다 조금 느리게 통째로
  // 탐사선: 긴 축을 따라 천천히 돌고, 몇 분에 걸쳐 조금씩 떠간다. 화면 가운데에서 조금 오른쪽 위
  pivot.position.set(.2 + .05 * Math.sin(t / 70), .06 + .035 * Math.sin(t / 53 + 2), 0);
  pivot.rotation.set(.45 + .06 * Math.sin(t / 90), .3 + t * .0052, -.32 + .05 * Math.sin(t / 120));   // 한 바퀴 약 20분
  satCam.lookAt(0, 0, 0);

  renderer.setRenderTarget(S.rt);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(S.ringScene, S.ringCam);
  renderer.clearDepth();
  renderer.render(S.satScene, satCam);
  renderer.setRenderTarget(null);
  S.postMat.uniforms.tSrc.value = S.rt.texture;
  S.postMat.uniforms.uSeed.value = (S.frames++ % 997) * .618;
  renderer.render(S.post, S.postCam);
  if (S.frames === 2) S.canvas.classList.add('on');
}

function loop(ts) {
  if (!S) return;
  S.raf = requestAnimationFrame(loop);
  const b = document.body.classList;
  if (b.contains('paused')) { S.last = ts; return; }
  const gap = 1000 / (b.contains('battery') ? 6 : FPS);
  if (ts - S.last < gap - 3) return;
  S.sim += Math.min((ts - S.last) / 1000, .25);
  S.last = ts;
  frame(S.sim);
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
  dispose(s.ringScene); dispose(s.satScene); dispose(s.post);
  s.env?.dispose(); s.rt?.dispose();
  s.renderer.dispose(); s.renderer.forceContextLoss();
  s.canvas.remove();
  delete host.dataset.ready;
}

if (!window.__TAURI__) window.__sat = () => ({ S, THREE });   // 미리보기에서만: 들여다보기용
addEventListener('resize', resize);
new MutationObserver(() => (active() ? start() : setTimeout(release, 1200))).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
if (active()) start();

// Satellite 블랙홀에서 훨씬 멀리 물러난 장면 (거리 막대 0 아래, z = -거리 = 0..1).
// 실제 하늘 위치(적경·적위)와 거리로 은하·성운·은하단을 놓는다. 좌표: 적도 좌표계(광년), 원점은 고른 블랙홀.
// - M87*: 제트 → M87 은하(구상성단 무리) → 처녀자리 은하단 → 우리 은하 쪽까지
// - 가이아 BH1: 짝별 궤도 → 둘레 별 → 태양과 성운들 → 우리 은하 전체 → 국부 은하군
// 카메라는 블랙홀 시점(거리 0)에서 그대로 이어받아, 몇 개의 고정 구도 사이를 로그 거리로 옮겨 간다.
// 그리기: 물체마다 화면을 향한 사각형 하나 (은하·성운·별 모양은 조각 셰이더가 만든다), 더해 칠한다.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const LY = 9.4607e15, GM_SUN = 1476.6;                 // 1 광년(m), 태양질량 하나의 중력 반지름 GM/c² (m)
const dir = (raH, decD) => { const a = raH * 15 * D2R, b = decD * D2R; return new THREE.Vector3(Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)); };
const at = (raH, decD, ly) => dir(raH, decD).multiplyScalar(ly);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NGP = dir(12.8572, 27.1283), GCD = dir(17.7611, -28.9362), GC_LY = 26670;   // 은하 북극, 은하 중심 방향, 태양-은하 중심 거리
function skyBasis(n) { const E = V(0, 0, 1).cross(n).normalize(); return { E, N: n.clone().cross(E).normalize() }; }   // n 자리 하늘의 동·북
// 원반 은하의 축: 하늘 위 긴축 방향각(PA, 북→동)과 기울기(0 = 정면)
function diskAxis(p, pa, inc) {
  const n = p.clone().normalize(), { E, N } = skyBasis(n);
  const a = N.clone().multiplyScalar(Math.cos(pa * D2R)).addScaledVector(E, Math.sin(pa * D2R));
  const b = n.clone().cross(a).normalize();
  return n.clone().multiplyScalar(-Math.cos(inc * D2R)).addScaledVector(b, Math.sin(inc * D2R)).normalize();
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());
const randDir = (r) => { const z = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - z * z); return V(s * Math.cos(a), s * Math.sin(a), z); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ease5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const ALWAYS = [-99, -98, 98, 99];
const FARG = [2.2, 3.6, 98, 99];
const FARL = [3.8, 4.6, 98, 99];   // 가이아 쪽 은하수 밖 은하들   // 먼 은하: 블랙홀 곁에서는 숨기고 (하늘 속 얼룩으로 보여 어색하다) 은하 크기쯤 물러나면 나타난다
// 별 색 (온도 대충): 0 붉은 → 1 푸른
const starCol = (x) => (x < .5 ? [1, .62 + .5 * x, .38 + .9 * x] : [1.15 - .5 * x, .9 + .05 * x, .82 + .3 * x]);

// 종류: 0 별, 1 타원은하, 2 나선은하, 3 발광 성운, 4 반사 성운, 5 행성상 성운, 6 초신성 잔해, 7 불규칙 은하, 8 밝은 핵(점광원), 9 가까이서 본 별(원반)
const ROLL = +(new URLSearchParams(location.search).get('roll') ?? -.6);   // M87 제트 단계에서 화면을 기울이는 각 (라디안) — 곧게 선 제트가 화면을 반으로 가르며 다이얼을 지나지 않게 대각선으로
const ROLL1 = +(new URLSearchParams(location.search).get('roll1') ?? .6);   // 키 .1 에서는 그중 60% 만 (블랙홀 곁을 빠르게 지나는 곳에서 휙 돌지 않게)
const K = { star: 0, ell: 1, spiral: 2, neb: 3, refl: 4, pn: 5, snr: 6, irr: 7, core: 8, sun: 9 };

// --- 장면 자료 ---------------------------------------------------------------------------------------

// 둘레 별 껍질: 반지름 Rs 안에 n 개. 껍질 크기쯤의 거리에서만 보인다 (더 멀면 은하 빛이 대신한다)
function shell(objs, r, c, Rs, n, flat, axis, bright = 1) {
  const lo = Math.log10(Rs);
  for (let i = 0; i < n; i++) {
    const tail = (i * .618034) % 1 < .35 ? 1 + 2.2 * Math.pow((i * .414214) % 1, 2) : 1;   // 셋에 하나는 바깥으로 흩어져 가장자리가 무르다
    let p = randDir(r).multiplyScalar(Rs * Math.cbrt(r()) * tail);
    if (flat && axis) { const h = p.dot(axis); p.addScaledVector(axis, -h + h * flat); }
    const t = r();
    objs.push({ p: p.add(c), r: 0, kind: K.star, col: starCol(t * t), I: (.35 + .9 * r() * r()) * bright, seed: r(), win: [lo - 1.5, lo - 1.0, lo + .15, lo + .6] });
  }
}

function buildM87(H) {
  const P = at(12.5137, 12.3911, 53.5e6);                      // M87 (적경 12h30m49s, 적위 +12°23′, 5350만 광년)
  const n = P.clone().normalize(), { E, N } = skyBasis(n);
  // 제트: 하늘 위 방향각 288°(서북서), 시선에서 17° — 거의 지구 쪽을 향한다. 블랙홀 원반 축 = 제트
  const sky = N.clone().multiplyScalar(Math.cos(288 * D2R)).addScaledVector(E, Math.sin(288 * D2R));
  const J = n.clone().negate().multiplyScalar(Math.cos(17 * D2R)).addScaledVector(sky, Math.sin(17 * D2R)).normalize();
  const zb = n.clone().negate().addScaledVector(J, -n.clone().negate().dot(J)).normalize(), xb = J.clone().cross(zb).normalize();
  const rot = new THREE.Matrix3().set(xb.x, J.x, zb.x, xb.y, J.y, zb.y, xb.z, J.z, zb.z);   // 블랙홀 좌표 → 적도 좌표
  const rel = (v) => v.clone().sub(P);
  const objs = [], r = rng(87);
  // 블랙홀 핵 (작아지면 점으로) + 은하 몸통 + 구상성단
  objs.push({ p: V(0, 0, 0), r: .02, kind: K.core, col: [1, .8, .58], I: 2.2, win: [.5, 1.2, 9, 9.5],
    label: { name: 'M87*', sub: 'SUPERMASSIVE BLACK HOLE · 6.5 BILLION SUNS', win: [-.6, 2.9], pri: 9 } });
  objs.push({ p: V(0, 0, 0), r: 2.2e5, kind: K.ell, col: [1, .86, .66], I: .5, q: .9, axis: J.clone(), win: [.9, 2.6, 9, 9.5],
    label: { name: 'M87', sub: 'GIANT ELLIPTICAL GALAXY · VIRGO A', win: [4.25, 7.4], pri: 9 } });
  objs.push({ p: J.clone(), r: 0, kind: -1, win: ALWAYS, label: { name: 'RELATIVISTIC JET', sub: 'ABOUT 17,000 LIGHT YEARS LONG', win: [1.2, 3.9], pri: 7, alongR: .25 } });   // 지구에서는 비스듬히 보여 약 5천 광년. 이름표 자리는 제트 위 카메라 거리의 1/4 (늘 화면 안)
  for (let i = 0; i < 1600; i++) {                              // 구상성단 약 1만 2천 개 중 일부: 가운데 몰리고 멀리까지 퍼진다
    const d = 6000 * Math.pow(r(), -.55) * (.4 + r());
    if (d > 3.2e5) continue;
    objs.push({ p: randDir(r).multiplyScalar(d), r: 60, kind: K.star, col: [1, .84, .62], I: .3 + .4 * r(), win: [3.4, 4.2, 6.6, 7.2], seed: r() });
  }
  for (let k = 0; k <= 4; k++) shell(objs, r, V(0, 0, 0), Math.pow(10, k), 1000, 0, null, .9);   // M87 안쪽 별 (누런 별빛)
  // 처녀자리 은하단의 밝은 은하들 (적경 h, 적위 °, 거리 만 광년, 종류, 지름 광년, 방향각, 기울기)
  const V_GAL = [
    ['M84', 12.4177, 12.8869, 6000, 'ell', 1.0e5, 'LENTICULAR · MARKARIAN\'S CHAIN'], ['M86', 12.4366, 12.9461, 5200, 'ell', 1.35e5, 'ELLIPTICAL · MARKARIAN\'S CHAIN'],
    ['M49', 12.4963, 8.0006, 5600, 'ell', 1.6e5, 'BRIGHTEST VIRGO GALAXY'], ['M60', 12.7278, 11.5528, 5700, 'ell', 1.2e5, 'ELLIPTICAL'],
    ['M89', 12.5944, 12.5564, 5000, 'ell', 8e4, 'ELLIPTICAL'], ['M59', 12.7006, 11.6469, 4900, 'ell', 9e4, 'ELLIPTICAL'],
    ['M85', 12.4233, 18.1911, 6000, 'ell', 1.1e5, 'LENTICULAR'],
    ['M58', 12.6288, 11.8181, 6200, 'spiral', 1.0e5, 'BARRED SPIRAL', 95, 48], ['M90', 12.6138, 13.1628, 5400, 'spiral', 1.2e5, 'SPIRAL', 23, 65],
    ['M91', 12.5907, 14.4964, 5200, 'spiral', 9e4, 'BARRED SPIRAL', 0, 35], ['M88', 12.5331, 14.4206, 5000, 'spiral', 1.1e5, 'SPIRAL', 140, 63],
    ['M99', 12.3138, 14.4164, 5000, 'spiral', 8.5e4, 'SPIRAL', 0, 20], ['M100', 12.3819, 15.8225, 5500, 'spiral', 1.07e5, 'GRAND-DESIGN SPIRAL', 30, 27],
    ['M98', 12.2301, 14.9003, 4400, 'spiral', 1.25e5, 'SPIRAL', 155, 74], ['M61', 12.3653, 4.4736, 5200, 'spiral', 1.0e5, 'SPIRAL', 0, 18],
    ['NGC 4438', 12.4627, 13.0089, 5400, 'spiral', 8.5e4, 'THE EYES', 27, 75],
  ];
  for (const [name, ra, de, d, kind, diam, sub, pa, inc] of V_GAL) {
    const p = rel(at(ra, de, d * 1e4)), s = r();
    const lum = diam / 1.1e5, pri = { M49: 8, M86: 7, M60: 7, M84: 6, M100: 6, M88: 6, M85: 6 }[name] || 5;   // 대략 밝기 순 (M49 가 가장 밝다)
    const o = { p, r: diam * .6, kind: K[kind], seed: s, win: FARG, minR: .01 + .006 * lum, label: { name, sub, win: [6.0, 7.35], pri } };   // 이름 붙은 은하는 화면에서 너무 작아지지 않게 (모양이 보이게)
    if (kind === 'ell') Object.assign(o, { r: diam * 1.8, col: [1, .85, .66], I: .5, q: .7 + .3 * r(), axis: randDir(r) });   // 타원은하는 M87 과 같은 기준: 넓게 퍼진 둘레 빛까지 (지름의 1.8배 판), 같은 표면 밝기
    else Object.assign(o, { col: [.85, .9, 1], I: .9 * lum, axis: diskAxis(p.clone().add(P), pa, inc) });
    objs.push(o);
  }
  for (let i = 0; i < 380; i++) {                               // 어두운 왜소 은하들 (은하단은 시선 방향으로 길쭉하다)
    const p = V(gauss(r) * 2.2e6, gauss(r) * 2.2e6, gauss(r) * 2.2e6).addScaledVector(n, gauss(r) * 4e6);
    const ir = r() < .3;                                         // 처녀자리 왜소은하는 매끈한 왜소 타원(dE)이 대부분, 나머지는 푸른 불규칙(dIrr) — 팔 있는 나선은 없다
    objs.push({ p, r: (6e3 + 2.2e4 * r() * r()) * (ir ? 1.2 : 1), kind: ir ? K.irr : K.ell, col: ir ? [.8, .88, 1] : [1, .87, .7], I: ir ? .5 : .7, q: .6 + .4 * r(), axis: randDir(r), seed: r(), win: FARG });
  }
  objs.push({ p: V(0, 0, 0).addScaledVector(n, 1e6), r: 0, kind: -1, win: ALWAYS, label: { name: 'VIRGO CLUSTER', sub: 'ABOUT 2,000 GALAXIES', win: [7.3, 8.6], pri: 7 } });
  // 우리 은하와 국부 은하군 (지구 = 적도 좌표 원점)
  const MW = rel(GCD.clone().multiplyScalar(GC_LY));
  objs.push({ p: MW, r: 6e4, kind: K.spiral, col: [.9, .92, 1], I: 5, axis: NGP.clone(), seed: .31, win: FARG,   // 끝 장면에서 몇 px 점이라 밝게
    label: { name: 'MILKY WAY', sub: 'YOU ARE HERE · 53.5 MILLION LIGHT YEARS', win: [7.3, 9], pri: 10 } });
  objs.push({ p: rel(at(.7122, 41.2692, 2.54e6)), r: 1.1e5, kind: K.spiral, col: [.95, .9, .95], I: 1.1, axis: diskAxis(at(.7122, 41.2692, 1), 38, 77), seed: .7, win: ALWAYS,
    label: { name: 'ANDROMEDA', sub: 'M31', win: [7.75, 9], pri: 4 } });
  // 국부 초은하단: 처녀자리 은하단을 가운데 두고 초은하면(북극 적경 18h55m, 적위 +15.7°)을 따라 납작하게 퍼진 은하 무리들 (우리 은하도 이 판의 바깥쪽에 있다)
  const sgp = dir(18.9169, 15.705), e1 = new THREE.Vector3(0, 0, 1).cross(sgp).normalize(), e2 = sgp.clone().cross(e1);
  const gal = (p, I) => { const sp = r() < .55; objs.push({ p, r: (1.5e4 + 5e4 * r()) * (sp ? 1.5 : 1), kind: sp ? K.spiral : K.ell, col: sp ? [.8, .88, 1] : [1, .86, .7], I, q: .6 + .4 * r(), axis: randDir(r), seed: r(), win: FARG }); };
  const inPlane = (sc, th) => { const a = r() * 6.2832, d = Math.min(1.1e8, -sc * Math.log(1 - .97 * r())); return e1.clone().multiplyScalar(Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d).addScaledVector(sgp, gauss(r) * th); };
  for (let g = 0; g < 40; g++) {                                // 은하군 40 개 (각 6~25 개)
    const c = inPlane(3.5e7, 4e6), m = 6 + Math.floor(19 * r() * r());
    for (let i = 0; i < m; i++) gal(c.clone().add(V(gauss(r), gauss(r), gauss(r)).multiplyScalar(1.5e6)), 1.2);
  }
  for (let i = 0; i < 260; i++) gal(inPlane(4.5e7, 6e6), 1);     // 판을 따라 흩어진 은하
  for (let i = 0; i < 300; i++) gal(randDir(r).multiplyScalar(1.2e8 + 1.6e8 * Math.cbrt(r())), .8);   // 더 먼 배경 (사방)
  // 카메라 구도 (z: 거리 막대 0 아래 깊이, L: log10 거리 광년). 0 번은 블랙홀 시점에서 이어받는다
  const keys = [
    { z: 0 },
    { z: .1, L: 1.1, T: V(0, 0, 0), dir: zb.clone().lerp(xb, .25).normalize(), fov: 26, sway: .06, roll: ROLL * ROLL1 },
    { z: .3, L: 3.35, T: J.clone().multiplyScalar(700), dir: slerpV(zb.clone().lerp(xb, .25).normalize(), n.clone().negate().lerp(xb, .3).normalize(), .5), fov: 28, sway: .08, roll: ROLL },
    { z: .5, L: 5.05, T: V(0, 0, 0), dir: slerpV(zb.clone().lerp(xb, .25).normalize(), n.clone().negate().lerp(xb, .3).normalize(), .88), fov: 30, sway: .08 },
    { z: .76, L: 7.05, T: n.clone().multiplyScalar(-6e5), dir: n.clone().negate().lerp(xb, .2).normalize(), fov: 30, sway: .05 },
    { z: 1, L: 7.98, T: P.clone().multiplyScalar(-.5), dir: n.clone().negate().lerp(xb, .75).normalize(), fov: 30, sway: .04 },
  ];
  return { objs, rot, keys, mLy: H.mass * GM_SUN / LY, bhFade: [1.0, 1.45], skyFade: [-.9, .55], name: 'm87',
    jet: { J: J.clone(), L: 17000 } };
}

function buildGaia(H) {
  const P = at(17.4781, -.5811, 1560);                          // 가이아 BH1 (뱀주인자리, 1,560 광년)
  const rel = (v) => v.clone().sub(P);
  const yb = NGP.clone(), toSun = P.clone().negate().normalize();
  const zb = toSun.clone().addScaledVector(yb, -toSun.dot(yb)).normalize(), xb = yb.clone().cross(zb).normalize();
  const rot = new THREE.Matrix3().set(xb.x, yb.x, zb.x, xb.y, yb.y, zb.y, xb.z, yb.z, zb.z);
  const objs = [], r = rng(1);
  const AU = 1.581e-5;
  // 블랙홀 화면에 그리던 짝별 방향 그대로, 1.4 AU 에 해 같은 별 (Gaia BH1 A)
  const cDir = V(-.32, -.06, -1).normalize().applyMatrix3(rot);
  const comp = cDir.clone().multiplyScalar(1.4 * AU);
  objs.push({ p: comp, r: 2 * 7.4e-8, kind: K.sun, col: [1, .9, .74], I: 2.2, win: [-7.6, -6.6, 3.3, 3.8],   // 하늘 짝별에서 넘겨받는다 (starWeight). GAIA BH1 이름표가 꺼질 때까지 점으로 남아 자리를 가리킨다
    label: { name: 'GAIA BH1 A', sub: 'SUN-LIKE STAR · ORBITS EVERY 186 DAYS', win: [-6.9, -1.6], pri: 8 } });
  objs.push({ p: V(0, 0, 0), r: 0, kind: -1, win: ALWAYS, label: { name: 'GAIA BH1', sub: 'DORMANT BLACK HOLE · 9.6 SUNS', win: [-6.9, 3.4], pri: 9 } });
  for (let k = 1; k <= 3; k++) shell(objs, r, V(0, 0, 0), Math.pow(10, k), 700, k === 3 ? .3 : 0, NGP, 1);   // 천 광년 별은 원반 두께만큼 납작하게 (블랙홀 둘레에 공처럼 뭉쳐 보이지 않게)
  shell(objs, r, P.clone().multiplyScalar(-.5), 1e4, 1800, .12, NGP, 1);
  // 태양과 이웃 성운들 (지구 기준 적경 h, 적위 °, 거리 광년, 종류, 지름 광년, 색)
  objs.push({ p: rel(V(0, 0, 0)), r: 2 * 4.6e-8, kind: K.sun, col: [1, .93, .8], I: 2.2, win: [-12, -11, 5.9, 6.4], seed: .2,   // 은하가 다 보일 때까지 작은 점으로 남아 이름표가 가리킨다
    label: { name: 'SUN', sub: '1,560 LIGHT YEARS FROM GAIA BH1', win: [2.3, 5.6], pri: 10 } });   // 은하 중심 이름표와 한 점으로 겹치기 전까지
  const NEB = [
    ['ORION NEBULA', 5.5881, -5.3911, 1344, 'neb', 24, [1, .42, .5], 'STAR NURSERY · M42', .85, 0], ['HORSEHEAD', 5.6831, -2.4583, 1375, 'neb', 16, [1, .28, .3], 'IC 434', .45, 4],
    ['RHO OPHIUCHI', 16.4264, -23.4472, 460, 'refl', 36, [.55, .7, 1], 'CLOUD COMPLEX'], ['PLEIADES', 3.79, 24.1167, 444, 'refl', 20, [.5, .65, 1], 'STAR CLUSTER · M45'],
    ['LAGOON NEBULA', 18.0603, -24.3867, 4100, 'neb', 110, [1, .36, .52], 'M8', .5, 3], ['TRIFID NEBULA', 18.0397, -23.03, 4100, 'neb', 42, [1, .34, .42], 'M20', 1, 2],
    ['EAGLE NEBULA', 18.3133, -13.8167, 5700, 'neb', 70, [1, .5, .38], 'PILLARS OF CREATION · M16', .8, 0], ['OMEGA NEBULA', 18.3406, -16.1767, 5500, 'neb', 40, [1, .4, .5], 'M17', .6, 0],
    ['CARINA NEBULA', 10.7524, -59.8678, 8500, 'neb', 230, [1, .5, .32], 'NGC 3372', .75, 3], ['ROSETTE NEBULA', 6.5333, 4.95, 5200, 'neb', 130, [1, .3, .38], 'NGC 2237', 1, 1],
    ['NORTH AMERICA', 20.9881, 44.5289, 2200, 'neb', 90, [1, .32, .36], 'NGC 7000', .8, 4], ['HELIX NEBULA', 22.494, -20.8372, 655, 'pn', 2.5, [.4, .85, .9], 'PLANETARY NEBULA'],
    ['RING NEBULA', 18.8931, 33.0292, 2570, 'pn', 1.3, [.4, .85, .9], 'M57'], ['CRAB NEBULA', 5.5755, 22.0145, 6500, 'snr', 11, [.6, .75, 1], 'SUPERNOVA OF 1054'],
    ['VEIL NEBULA', 20.85, 30.7, 2400, 'snr', 130, [.45, .8, 1], 'SUPERNOVA REMNANT'],
  ];
  for (const [name, ra, de, d, kind, diam, col, sub, q = 1, st = 0] of NEB) {
    const near = d < 1000;
    objs.push({ p: rel(at(ra, de, d)), r: diam * 1.25, kind: K[kind], col, I: kind === 'pn' ? 1.6 : kind === 'snr' ? 1.2 : 1, seed: st + .98 * r(), q, axis: V(Math.sin(ra * 12.9), Math.cos(de * 7.1), Math.sin(ra * 3 + de)).normalize(), win: [1.6, 2.6, 5.4, 6.2],   // 씨앗의 정수 부분 = 무늬
      label: { name, sub, win: near ? [2.4, 4.3] : [3.55, 4.9], pri: near ? 6 : 5 } });
  }
  // 우리 은하 (은하 중심 = 궁수자리 A*), 마젤란 구름, 안드로메다·삼각형자리 은하, 더 먼 은하들
  const GCp = rel(GCD.clone().multiplyScalar(GC_LY));
  objs.push({ p: GCp, r: 2500, kind: K.core, col: [1, .85, .6], I: .8, win: [3.9, 4.6, 9, 9.5],
    label: { name: 'GALACTIC CENTER', sub: 'SAGITTARIUS A*', win: [4.6, 5.6], pri: 7 } });
  objs.push({ p: GCp.clone(), r: 5e4, kind: -1, win: ALWAYS, label: { name: 'MILKY WAY', sub: '100,000 LIGHT YEARS ACROSS', win: [5.55, 7.4], pri: 9 } });
  objs.push({ p: rel(at(5.3931, -69.7561, 1.6e5)), r: 7e3, kind: K.irr, col: [.8, .88, 1], I: 1.2, seed: .4, axis: randDir(r), win: FARL,
    label: { name: 'LARGE MAGELLANIC CLOUD', sub: '160,000 LIGHT YEARS', win: [5.0, 6.6], pri: 5 } });
  objs.push({ p: rel(at(.8792, -72.8286, 2e5)), r: 3.5e3, kind: K.irr, col: [.8, .88, 1], I: 1.1, seed: .8, axis: randDir(r), win: FARL,
    label: { name: 'SMALL MAGELLANIC CLOUD', sub: '200,000 LIGHT YEARS', win: [5.2, 6.6], pri: 4 } });
  objs.push({ p: rel(at(.7122, 41.2692, 2.54e6)), r: 1.1e5, kind: K.spiral, col: [.95, .9, .95], I: 1.1, axis: diskAxis(at(.7122, 41.2692, 1), 38, 77), seed: .7, win: FARL,
    label: { name: 'ANDROMEDA', sub: 'M31 · 2.5 MILLION LIGHT YEARS', win: [6.1, 7.6], pri: 8 } });
  objs.push({ p: rel(at(1.5642, 30.66, 2.73e6)), r: 3e4, kind: K.spiral, col: [.85, .92, 1], I: 1, axis: diskAxis(at(1.5642, 30.66, 1), 23, 55), seed: .2, win: FARL,
    label: { name: 'TRIANGULUM', sub: 'M33', win: [6.3, 7.6], pri: 4 } });
  for (let i = 0; i < 500; i++) {
    const p = randDir(r).multiplyScalar(6e6 + 6e7 * Math.cbrt(r()));
    const sp = r() < .55;
    objs.push({ p: rel(p), r: (1.5e4 + 4e4 * r()) * (sp ? 1.5 : 1), kind: sp ? K.spiral : K.ell, col: sp ? [.8, .88, 1] : [1, .86, .7], I: .8, q: .6 + .4 * r(), axis: randDir(r), seed: r(), win: FARL });
  }
  const e1 = P.clone().negate().sub(GCp).normalize();            // 은하 중심 → 태양 (은하면 위)
  const e1p = e1.clone().addScaledVector(NGP, -e1.dot(NGP)).normalize(), e2 = NGP.clone().cross(e1p).normalize();
  const M31 = rel(at(.7122, 41.2692, 2.54e6)), sunP = rel(V(0, 0, 0));
  const lg = M31.clone().sub(sunP).normalize(), lgSide = lg.clone().cross(NGP).normalize();
  const keys = [
    { z: 0 },
    { z: .2, L: -4.25, T: comp.clone().multiplyScalar(.35), dir: yb.clone().multiplyScalar(.35).addScaledVector(zb, .937).normalize(), fov: 28, sway: .08 },   // 궤도면 위 약 20° — 더 높이면 물러나는 동안 짝별이 화면 위 끝(다이얼 밑)으로 밀려 나갔다 돌아온다
    { z: .42, L: 1.4, T: V(0, 0, 0), dir: yb.clone().multiplyScalar(.45).addScaledVector(zb, .89).normalize(), fov: 30, sway: .08 },
    { z: .6, L: 3.45, T: sunP.clone().multiplyScalar(.5), dir: NGP.clone().multiplyScalar(.75).addScaledVector(e1p, .66).normalize(), fov: 30, sway: .07 },
    { z: .78, L: 4.45, T: sunP.clone().addScaledVector(e1p, -8000), dir: NGP.clone().multiplyScalar(.8).addScaledVector(e1p, .6).normalize(), fov: 30, sway: .06 },
    { z: .91, L: 5.15, T: GCp.clone(), dir: NGP.clone().multiplyScalar(.82).addScaledVector(e1p, .57).normalize(), fov: 30, sway: .05 },
    { z: 1, L: 6.45, T: sunP.clone().lerp(M31, .5), dir: NGP.clone().multiplyScalar(.82).addScaledVector(e1p, .57).addScaledVector(lgSide, .4).normalize(), fov: 30, sway: .04 },
  ];
  return { objs, rot, keys, mLy: H.mass * GM_SUN / LY, bhFade: [2.6, 3.0], skyFade: [2.2, 3.3], tiltFade: [-2, 2.2], name: 'gaia1',
    milky: { C: GCp, e1: e1p, e2, n: NGP.clone(), sun: sunP }, orbit: { c: V(0, 0, 0), a: 1.4 * AU, e: .45, u: cDir.clone(), n: yb.clone() } };
}

// --- 셰이더 ------------------------------------------------------------------------------------------

const CAM = /* glsl */`
uniform vec3 uCam, uFwd, uRight, uUp;
uniform float uTan, uAsp, uL, uR, uPxH, uW;
uniform vec2 uCtr;
vec4 clipOf(vec3 rel){ float z = dot(rel, uFwd); return vec4((dot(rel, uRight) / uTan + uCtr.x * z) / uAsp, dot(rel, uUp) / uTan + uCtr.y * z, 0., z); }`;
const NOISE = /* glsl */`
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p, int o){ float s = 0., a = .5; for (int i = 0; i < 6; i++) { if (i >= o) break; s += a * vn(p); p = p * 2.03 + 17.1; a *= .5; } return s; }`;

const OBJ_VS = /* glsl */`
attribute vec3 iPos, iCol, iAxis;
attribute vec4 iA;     // 반지름(광년), 종류, 씨앗, 밝기
attribute vec4 iWin;   // log10 거리 창: 나타나기 시작·다 나타남·사라지기 시작·다 사라짐
attribute vec2 iQ;     // 타원은하 납작함, 화면 최소 반지름 (화면 높이 반에 대한 비 — 이름 붙은 은하가 한두 픽셀 점이 되지 않게)
${CAM}
varying vec2 vL; varying vec3 vCol; varying float vKind, vSeed, vI, vPx;
void main(){
  vec3 rel = iPos - uCam;
  float z = dot(rel, uFwd), kind = iA.y;
  float w = smoothstep(iWin.x, iWin.y, uL) * (1. - smoothstep(iWin.z, iWin.w, uL)) * uW;
  vec4 c = clipOf(rel);
  if (z <= 0. || w < .002 || kind < -.5) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float rPx = max(iA.x / (z * uTan) * uPxH, iQ.y * uPxH);         // 화면에서의 반지름 (픽셀)
  vec3 vd = rel / length(rel);
  vec2 m2 = vec2(dot(iAxis, uRight), dot(iAxis, uUp));
  float cs = abs(dot(iAxis, vd)), ratio = 1.;
  if (kind > .5 && kind < 1.5) ratio = sqrt(iQ.x * iQ.x * (1. - cs * cs) + cs * cs);   // 납작한 타원체를 비스듬히 본 모양
  else if (kind > 1.5 && kind < 2.5 || kind > 6.5 && kind < 7.5) ratio = max(cs, .12);   // 원반: 기울어진 만큼 눌린 타원
  else if (kind > 2.5 && kind < 4.5) ratio = iQ.x;                   // 성운: 저마다 길쭉한 정도
  vec2 mi = length(m2) > 1e-4 ? normalize(m2) : vec2(0., 1.), ma = vec2(mi.y, -mi.x);
  float minPx = kind < .5 ? 1.7 : 1.4;
  float rp = kind < .5 ? minPx * 2.2 : max(rPx, minPx), rq = max(rp * ratio, 1.1);
  float I = iA.w * w, pt = 0.;
  if (kind < .5) I *= min(1.6, pow(uR * .7 / length(rel), 2.));     // 별: 가까운 것만 밝다 (어느 거리에서나 비슷한 빽빽함)
  else if (kind > 8.5) { if (rPx < 3.) { rp = 7.; rq = rp; I *= min(1.6, pow(uR * .7 / length(rel), 2.) + .25); } else { rp = rPx * 1.6; rq = rp; } }
  else if (kind > 7.5) { rp = max(rPx, 4.); rq = rp; }             // 밝은 핵: 작아져도 또렷한 점
  else if (kind < 2.5 || kind > 6.5 && kind < 7.5) {                 // 은하: 4px 보다 작으면 흐린 점 (빛이 한 픽셀에 몰려 사라지지 않게)
    if (rPx < 4.) { I *= max(rPx / 4., .06); rp = 2.6 + 1.4 * min(1., rPx / 2.); rq = rp; pt = 1.; }
    if (kind < 1.5) I *= min(1., .15 + 1.5 * length(rel) / iA.x) * min(1., pow(.9 * uPxH / max(rPx, 1.), 1.2));   // 타원은하가 화면보다 크면 옅게 — 화면 크기 비율의 거듭제곱으로 (밝기가 자릿수마다 고르게 변해 물러날 때 헤일로가 한순간에 켜지지 않는다) // (그 안·곁에서는 별 껍질이 은하를 보여 준다 — 화면 가득 베이지 안개가 되지 않게)
  }
  else I *= min(1., rPx * sqrt(ratio) / minPx);                     // 성운 등: 점보다 작으면 어둡게
  if (I < 1e-4) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 off = (ma * position.x * rp + mi * position.y * rq) / uPxH;   // 화면 단위 (세로 반 = 1)
  gl_Position = vec4(c.xy + vec2(off.x / uAsp, off.y) * c.w, 0., c.w);
  vL = pt > .5 ? position.xy : vec2(position.x, position.y * rq / max(rp * ratio, 1e-6));
  vCol = iCol; vKind = kind; vSeed = iA.z; vI = I; vPx = kind > 8.5 && rPx < 3. ? 0. : pt > .5 ? -1. : rp;
}`;

const OBJ_FS = /* glsl */`
varying vec2 vL; varying vec3 vCol; varying float vKind, vSeed, vI, vPx;
${NOISE}
void main(){
  float r = length(vL);
  if (r > 1.) discard;
  vec3 c = vec3(0.);
  vec2 sd = vec2(fract(vSeed) * 91.7, fract(vSeed) * 37.3);
  int o = vPx > 40. ? 5 : vPx > 10. ? 3 : 1;                        // 작으면 무늬를 줄인다
  if (vPx < -.5) {                                                  // 멀어서 작게 보이는 은하: 흐린 점
    c = vCol * (exp(-r * r * 14.) * 1.3 + exp(-r * r * 4.) * .2);
  } else if (vKind < .5) {                                          // 별
    c = vCol * (exp(-r * r * 22.) * 1.6 + .12 * exp(-r * r * 5.));
  } else if (vKind < 1.5) {                                         // 타원은하: 세르식 빛 분포 (가운데가 아주 밝다)
    float x = max(r, .003) / .16;
    c = vCol * (exp(-3.67 * (sqrt(x) - 1.)) * .05 + exp(-r * r * 9.) * .16 + exp(-r * r * 3.5) * .07) * smoothstep(1., .3, r);
  } else if (vKind < 2.5) {                                         // 나선은하: 원반 + 두 팔 + 팽대부, 팔에 별 무리와 분홍 성운
    float th = atan(vL.y, vL.x) + vSeed * 6.283, lr = log(max(r, .015));
    float arm = pow(.5 + .5 * cos(2. * (th - lr / .32)), 3.);
    float n = o > 1 ? fbm(vL * 7. + sd, o) : .5;
    float disk = exp(-r / .2) * smoothstep(1., .7, r);
    vec3 armC = vec3(.62, .78, 1.) * (.25 + 1.6 * arm * smoothstep(.3, .7, n));
    float hii = o > 2 ? smoothstep(.72, .85, fbm(vL * 19. + sd * 1.7, 3)) * arm : 0.;
    c = disk * (vec3(1., .9, .75) * .35 + armC + vec3(1., .35, .5) * hii * 2.) * .9 + vec3(1., .86, .62) * exp(-r * r / .005) * 1.6;
    c *= vCol;
  } else if (vKind < 3.5) {                                         // 발광 성운: 붉은 수소 구름, 가운데는 청록 산소 빛
    int on = max(o, 3);                                             // 작아도 덩어리 결은 남긴다 (둥근 분홍 공이 되지 않게)
    vec2 wq = vL + .45 * vec2(fbm(vL * 1.3 + sd.yx, 2) - .5, fbm(vL * 1.3 - sd, 2) - .5);   // 좌표를 휘어 찢긴 구름 모양
    float n = fbm(wq * 2.4 + sd, on), n2 = fbm(wq * 5.1 - sd, max(on - 1, 2));
    float sh = smoothstep(1., .1, r + .95 * (n - .5));
    c = mix(vCol, vec3(.35, .85, .85), smoothstep(.45, .75, n2) * smoothstep(.7, 0., r) * .7) * sh * pow(n, 2.2) * 2.4;
    float st = floor(vSeed), th = atan(vL.y, vL.x) + fract(vSeed) * 6.283;
    float core = 1.;
    if (st > .5 && st < 1.5) { c *= smoothstep(.14, .46, r + .2 * (n - .5)); core = 0.; }   // 장미: 가운데가 비고 (별 무리가 바람으로 밀어냈다) 두꺼운 고리
    else if (st > 1.5 && st < 2.5) {                                // 삼렬: 가운데서 뻗는 세 갈래 어두운 먼지 띠, 위쪽은 푸른 반사 성운
      float a = mod(th, 2.0944) - 1.0472, lane = exp(-a * a / .03) * smoothstep(.03, .12, r) * smoothstep(.8, .45, r);
      c *= 1. - .85 * lane;
      c = mix(c, vec3(.3, .5, 1.) * dot(c, vec3(.33)) * 1.3, smoothstep(.2, .55, vL.y + .25 * (n - .5)));
    } else if (st > 2.5 && st < 3.5) {                              // 석호·용골: 구름을 가로지르는 굽은 어두운 먼지 띠
      float dl = vL.y - .25 * vL.x - .15 * vL.x * vL.x - .25 * (n2 - .5);
      c *= 1. - .85 * exp(-dl * dl / .008);
    } else if (st > 3.5) {                                          // 북아메리카·말머리: 한쪽이 어두운 먼지로 파여 있다
      c *= 1. - .95 * smoothstep(.5, .15, length(vL - vec2(.32, -.36)) + .3 * (n - .5));
      core = .3;
    }
    c += vec3(1., .95, .9) * exp(-r * r * 60.) * .5 * core;         // 가운데 어린 별 무리
    c *= smoothstep(1., .62, r);                                    // 가장자리가 사각형 끝에서 딱 잘리지 않게
    if (st > .5 && st < 1.5) for (int i = 0; i < 6; i++) { vec2 sp = vec2(h12(sd + float(i)), h12(sd - float(i) * 1.7)) * .36 - .18; c += vec3(.85, .92, 1.) * exp(-dot(vL - sp, vL - sp) * 1500.) * 1.6; }   // 장미 가운데 별 무리 (NGC 2244)
  } else if (vKind < 4.5) {                                         // 반사 성운: 푸른 안개 + 밝은 별 몇
    float n = fbm(vL * 2.2 + sd, o);
    c = vCol * smoothstep(1., .1, r + .5 * (n - .5)) * n * n * 1.5;
    for (int i = 0; i < 5; i++) { vec2 sp = vec2(h12(sd + float(i)), h12(sd - float(i) * 1.3)) * 1.1 - .55; c += vec3(.8, .9, 1.) * exp(-dot(vL - sp, vL - sp) * 900.) * 2.; }
  } else if (vKind < 5.5) {                                         // 행성상 성운: 붉은 테두리 고리, 청록 속
    float n = o > 1 ? fbm(vL * 4. + sd, 3) : .5;
    float ring = exp(-pow((r - .55 - .1 * (n - .5)) / .13, 2.));
    c = vec3(1., .35, .3) * ring * 1.4 + vCol * exp(-r * r / .1) * .8;
  } else if (vKind < 6.5) {                                         // 초신성 잔해: 가는 실 같은 껍질
    float th = atan(vL.y, vL.x), f = 1. - abs(2. * fbm(vL * 2.6 + sd, max(o, 2)) - 1.);
    float shell = exp(-pow((r - .7 - .22 * (f - .5) - .06 * sin(th * 2. + vSeed * 6.283)) / .09, 2.));   // 반지름이 자리마다 흔들려 둥근 고리가 아니다
    float arc = smoothstep(.38, .68, fbm(vec2(cos(th), sin(th)) * 1.8 + sd, 3));   // 껍질이 군데군데 끊긴다 (괄호 두 개처럼 대칭이 되지 않게)
    c = mix(vec3(1., .42, .38), vCol, smoothstep(.3, .7, fbm(vL * 2.2 + sd.yx, 2))) * shell * arc * pow(f, 3.) * 1.4;   // 색은 자리마다 얼룩지게 (빨강·파랑이 번갈아 도는 점선 고리가 되지 않게)
  } else if (vKind < 7.5) {                                         // 불규칙 은하: 덩어리진 푸른 빛
    float n = fbm(vL * 3. + sd, o);
    c = vCol * exp(-r * r * 3.) * (.3 + 1.3 * smoothstep(.45, .75, n)) * .9 + vec3(1., .4, .5) * smoothstep(.78, .86, fbm(vL * 13. + sd, 2)) * exp(-r * r * 3.);
  } else if (vKind < 8.5) {                                         // 밝은 핵
    c = vCol * (exp(-r * r * 40.) * 2. + exp(-r * 5.) * .25);
  } else {                                                          // 가까이서 본 별: 둥근 원반 (가장자리 어둡게) + 둘레 빛
    if (vPx < .5) c = vCol * (exp(-r * r * 60.) * 2.5 + exp(-r * r * 9.) * .35 + exp(-r * 4.) * .08);   // 작게 보이면 빛나는 점과 둘레 빛
    else {
      float d = r * 1.6, mu = sqrt(max(0., 1. - d * d));               // 사각형 반지름 = 별 반지름 1.6 배
      c = vCol * (step(d, 1.) * (.45 + .55 * mu) * 3. + exp(-max(d - 1., 0.) * 4.) * .5 * step(1., d));
    }
  }
  gl_FragColor = vec4(c * vI, 1.);
}`;

// 제트: 블랙홀에서 제트 축을 따라 뻗는 띠 (화면을 향해 비튼다). 바탕은 가늘고, 마디(knot)들이 밝다
const JET_VS = /* glsl */`
attribute float aS, aV;
uniform vec3 uJ, uSide;
uniform float uLen;
${CAM}
varying float vS, vD, vPxLy;
float wid(float s){ return .02 * abs(s) + 2e-4; }
void main(){
  vec3 p0 = uJ * aS * uLen;
  float z = max(dot(p0 - uCam, uFwd), 1e-9);
  float pxLy = z * uTan / uPxH;                                      // 그 깊이에서 한 픽셀의 길이
  float W = max(wid(aS * uLen) * 3., pxLy * 3.);
  vec3 p = p0 + uSide * aV * W;
  gl_Position = clipOf(p - uCam);
  vS = aS * uLen; vD = aV * W; vPxLy = pxLy;
}`;
const JET_FS = /* glsl */`
uniform float uLen, uJetI;
varying float vS, vD, vPxLy;
float wid(float s){ return .02 * abs(s) + 2e-4; }
void main(){
  float s = vS, w = wid(s), we = max(w, vPxLy * .7);
  float prof = exp(-vD * vD / (we * we) * 2.) * (w / we);           // 픽셀보다 가늘면 빛의 양을 지켜 어둡게
  float f = s / uLen;
  float I = .35 * exp(-abs(f) * 1.3);
  // 허블 사진의 마디: HST-1, D, E, F, I, A(가장 밝다), B, C, G
  const int NK = 9;
  float kp[9]; kp[0] = .043; kp[1] = .15; kp[2] = .3; kp[3] = .42; kp[4] = .55; kp[5] = .62; kp[6] = .72; kp[7] = .87; kp[8] = .95;
  float ka[9]; ka[0] = 1.2; ka[1] = .7; ka[2] = .5; ka[3] = .6; ka[4] = .5; ka[5] = 1.6; ka[6] = 1.; ka[7] = .7; ka[8] = .35;
  for (int i = 0; i < NK; i++) I += ka[i] * exp(-pow((f - kp[i]) / .018, 2.));
  if (s < 0.) I *= .03;                                               // 반대쪽 제트는 멀어지며 어둡다
  I *= smoothstep(1.05, .95, f) * smoothstep(.006, .03, abs(s));   // 밑동은 그림자(반지름 약 0.005 광년) 바깥에서부터 — 검은 원 위로 선이 지나가지 않게
  vec3 c = vec3(.45, .66, 1.) * I * prof * uJetI;
  gl_FragColor = vec4(c, 1.);
}`;

// 우리 은하 원반 (가이아 쪽): 은하면에 누운 판. 막대, 네 팔(페르세우스·방패-켄타우루스 굵게), 오리온 갈래(태양 곁), 먼지 띠, 분홍 성운
const MW_VS = /* glsl */`
uniform vec3 uC, uE1, uE2;
${CAM}
varying vec2 vP;
void main(){ vP = position.xy; gl_Position = clipOf(uC + uE1 * position.x + uE2 * position.y - uCam); }`;
const MW_FS = /* glsl */`
uniform float uMwI;
uniform float uPx;
varying vec2 vP;
${NOISE}
void main(){
  vec2 p = vP / 1000.;                                               // 천 광년
  float r = length(p), th = atan(p.y, p.x);
  float disk = exp(-r / 11.) * smoothstep(58., 40., r);
  float lr = log(max(r, .5) / 26.7) / .2126;                          // 나선 꼬임 (기울기 12°)
  float ph = 4. * (th - lr) + 3.1416;                                 // 태양 자리 = 팔과 팔 사이
  float a4 = pow(.5 + .5 * cos(ph), 4.), a2 = pow(.5 + .5 * cos(.5 * ph + .4), 6.);
  float arms = (.5 * a4 + .9 * a2) * smoothstep(6., 12., r);
  float sp = exp(-pow((r - 26.7) / 3.5, 2.)) * exp(-pow(th / .45, 2.)) * pow(.5 + .5 * cos(ph + 3.1416), 3.) * .55;   // 오리온 갈래 (태양 곁의 짧은 팔)
  vec2 bq = vec2(cos(.47) * p.x - sin(.47) * p.y, sin(.47) * p.x + cos(.47) * p.y);   // 막대: 태양-중심 선에서 27°, 가까운 끝이 은경 +쪽 (uE2 는 은경 270° 쪽이라 각이 +)
  float bar = exp(-pow(bq.x / 14., 2.) - pow(bq.y / 4.5, 2.));
  float bulge = exp(-r * r / 8.);
  int o = uPx > 4. ? 5 : 3;
  float n = fbm(p * .35, o), n2 = fbm(p * 1.3 + 7., o);
  float dust = smoothstep(.25, .0, abs(.5 + .5 * cos(ph + .55) - .85)) * smoothstep(8., 14., r) * .65 * n2;
  vec3 c = vec3(1., .88, .7) * disk * .55 + vec3(.6, .76, 1.) * (arms + sp) * disk * (.5 + 1.4 * n) * 1.6;
  c += vec3(1., .75, .45) * (bar * 1.4 + bulge * 1.1);   // 막대가 팽대부보다 또렷하게 (위에서 본 우리 은하는 막대 나선은하)
  c += vec3(1., .35, .5) * smoothstep(.68, .8, n2) * (arms + sp) * disk * 1.6;
  c *= 1. - dust;
  float fw = smoothstep(120., 500., uPx);                             // 가까이(수천 광년 폭)서 내려다볼 때: 수백 광년 크기의 별 구름과 먼지 띠 (고른 회색 막이 되지 않게)
  if (fw > 0.) {
    vec2 wq = p * 4. + 1.2 * vec2(fbm(p * 1.7 + 9.1, 3), fbm(p * 1.7 - 4.3, 3));   // 좌표를 휘어 먼지가 그물이 아니라 흐르는 갈래로
    float m1 = fbm(p * 5. + 3.1, 4), m2 = 1. - abs(2. * fbm(wq, 4) - 1.);
    vec3 fc = c * (.7 + .6 * m1) * (1. - .35 * smoothstep(.8, .97, m2)) + vec3(1., .35, .5) * smoothstep(.76, .86, m1) * disk * .2;   // 결은 은은하게 (세면 비스듬히 본 바닥 무늬처럼 읽힌다)
    c = mix(c, fc, fw);
  }
  gl_FragColor = vec4(c * uMwI, 1.);
}`;

const LINE_VS = /* glsl */`${CAM}
void main(){ gl_Position = clipOf(position - uCam); }`;
const LINE_FS = 'uniform float uA; void main(){ gl_FragColor = vec4(vec3(1., .8, .6) * uA, 1.); }';

// --- 장면 ------------------------------------------------------------------------------------------

const BLEND = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true };

export class Cosmos {
  constructor(labelHost) {
    this.uni = { uCam: { value: V(0, 0, 0) }, uFwd: { value: V(0, 0, -1) }, uRight: { value: V(1, 0, 0) }, uUp: { value: V(0, 1, 0) },
      uTan: { value: .4 }, uAsp: { value: 1.6 }, uL: { value: 0 }, uR: { value: 1 }, uPxH: { value: 450 }, uW: { value: 1 }, uCtr: { value: new THREE.Vector2() } };
    this.scene = new THREE.Scene();
    this.labelHost = labelHost;
    this.labels = [];
    this.hole = null;
  }

  // 블랙홀 하나의 자료를 만든다. bhCam(t) → 거리 0 블랙홀 시점 (블랙홀 좌표, M 단위)
  setHole(name, H, bhCam) {
    if (this.hole === name) return;
    this.clear();
    this.hole = name;
    this.bhCam = bhCam;
    const D = name === 'm87' ? buildM87(H) : buildGaia(H);
    this.D = D;
    this.rotT = D.rot.clone().transpose();
    const objs = D.objs.filter((o) => o.kind >= 0), n = objs.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ax = new Float32Array(n * 3), a = new Float32Array(n * 4), win = new Float32Array(n * 4), qq = new Float32Array(n * 2);
    objs.forEach((o, i) => {
      pos.set([o.p.x, o.p.y, o.p.z], i * 3); col.set(o.col || [1, 1, 1], i * 3);
      const x = o.axis || V(0, 0, 1); ax.set([x.x, x.y, x.z], i * 3);
      a.set([o.r, o.kind, o.seed ?? (i * .618) % 1, o.I ?? 1], i * 4); win.set(o.win || ALWAYS, i * 4); qq.set([o.q ?? 1, o.minR || 0], i * 2);
    });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3)); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 3));
    g.setAttribute('iAxis', new THREE.InstancedBufferAttribute(ax, 3)); g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('iWin', new THREE.InstancedBufferAttribute(win, 4)); g.setAttribute('iQ', new THREE.InstancedBufferAttribute(qq, 2));
    g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: OBJ_VS, fragmentShader: OBJ_FS, uniforms: this.uni, ...BLEND }));
    m.frustumCulled = false;
    this.scene.add(m);
    if (D.jet) {                                                   // 제트: 블랙홀 곁 아주 가는 곳부터 끝까지 (길이를 로그 간격으로 나눠 가까이서도 정밀하게)
      const S = [], VV = [], idx = [];
      const steps = [];
      for (let k = 0; k <= 48; k++) steps.push(Math.pow(10, -7 + 7 * k / 48));
      const ss = [...steps.map((x) => -x * .3).reverse(), 0, ...steps];
      ss.forEach((s, i) => { S.push(s, s); VV.push(-1, 1); if (i) { const b = i * 2; idx.push(b - 2, b - 1, b, b - 1, b + 1, b); } });
      const jg = new THREE.BufferGeometry();
      jg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(S.length * 3), 3));
      jg.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1)); jg.setAttribute('aV', new THREE.Float32BufferAttribute(VV, 1));
      jg.setIndex(idx);
      this.jetU = { uJ: { value: D.jet.J }, uSide: { value: V(1, 0, 0) }, uLen: { value: D.jet.L }, uJetI: { value: 0 } };
      const jm = new THREE.Mesh(jg, new THREE.ShaderMaterial({ vertexShader: JET_VS, fragmentShader: JET_FS, uniforms: { ...this.uni, ...this.jetU }, ...BLEND, side: THREE.DoubleSide }));
      jm.frustumCulled = false;
      this.scene.add(jm);
    }
    if (D.milky) {
      const M = D.milky;
      this.mwU = { uC: { value: M.C }, uE1: { value: M.e1 }, uE2: { value: M.e2 }, uMwI: { value: 0 }, uPx: { value: 1 } };
      const mg = new THREE.PlaneGeometry(1.3e5, 1.3e5, 8, 8);
      const mm = new THREE.Mesh(mg, new THREE.ShaderMaterial({ vertexShader: MW_VS, fragmentShader: MW_FS, uniforms: { ...this.uni, ...this.mwU }, ...BLEND, side: THREE.DoubleSide }));
      mm.frustumCulled = false;
      this.scene.add(mm);
    }
    if (D.orbit) {                                                 // 짝별 궤도 (이심률 .45 타원, 블랙홀이 한 초점)
      const O = D.orbit, w = O.n.clone().cross(O.u).normalize(), pts = [];
      for (let i = 0; i <= 256; i++) {
        const nu = i / 256 * 6.2832 , rr = O.a * (1 - O.e * O.e) / (1 + O.e * Math.cos(nu - Math.acos(-O.e)));   // 짝별(nu = 0, 거리 a)이 타원 위에 오게: 근점에서 116.7° 지난 자리
        pts.push(O.u.clone().multiplyScalar(Math.cos(nu) * rr).addScaledVector(w, Math.sin(nu) * rr));
      }
      const lg = new THREE.BufferGeometry().setFromPoints(pts);
      this.lineU = { uA: { value: 0 } };
      const l = new THREE.Line(lg, new THREE.ShaderMaterial({ vertexShader: LINE_VS, fragmentShader: LINE_FS, uniforms: { ...this.uni, ...this.lineU }, ...BLEND }));
      l.frustumCulled = false;
      this.scene.add(l);
    }
    // 이름표
    for (const o of D.objs) if (o.label) {
      const el = document.createElement('div');
      el.className = 'cl';
      el.innerHTML = `<i></i><b>${o.label.name}</b><span>${o.label.sub}</span>`;
      this.labelHost.appendChild(el);
      this.labels.push({ o, el, on: false, side: null, w: 7.4 * Math.max(o.label.name.length * 1.15, o.label.sub.length * .82) + 26 });
    }
    const ls = this.labels;
    document.fonts?.ready.then(() => { for (const l of ls) { const w = l.el.getBoundingClientRect().width; if (w > 10) l.w = Math.ceil(w); } });
    // 거리 곡선: 블랙홀 쪽(거리 0~1)은 bhKnots 로 채운다 → knots(d) 에서 log10 광년
    this.spline = null;
  }

  // 각 키의 up: 앞 키의 up 을 방향이 돈 만큼만 돌려 이어받는다 (쓸데없는 굴림이 없다)
  prepKeys() {
    const b = this.bhCam(0), keys = this.D.keys;
    let pd = b.cam.clone().normalize().applyMatrix3(this.D.rot), pu = b.up.clone().applyMatrix3(this.D.rot);
    for (const k of keys.slice(1)) {
      const q = new THREE.Quaternion().setFromUnitVectors(pd, k.dir);
      pu = pu.clone().applyQuaternion(q); pu.addScaledVector(k.dir, -pu.dot(k.dir)).normalize();
      k.upT = k.roll ? pu.clone().applyAxisAngle(k.dir, k.roll) : pu; pd = k.dir;   // roll: 이 키에서만 화면을 기울인다 (다음 키는 기울이지 않은 쪽에서 이어받는다)
    }
  }
  // 거리 막대 전체(-1~1)에 걸친 log10 거리(광년) — 끊김 없이 이어지는 단조 3차 곡선 (중간에 멈칫하지 않는다)
  setKnots(bhKnots) {
    const k = [...this.D.keys.slice(1).map((x) => [-x.z, x.L]).reverse(), ...bhKnots.map(([d, ln]) => [d, Math.log10(Math.exp(ln) * this.D.mLy)])];
    k.sort((a, b) => a[0] - b[0]);
    this.spline = monotone(k.map((x) => x[0]), k.map((x) => x[1]));
    this.prepKeys();
  }
  logR(d) { return this.spline(d); }

  // 물러난 깊이 z(0~1)에서의 카메라 (적도 좌표, 광년)
  cam(z, t) {
    const keys = this.D.keys, L = this.logR(-z), R = Math.pow(10, L);
    const b = this.bhCam(t), mLy = this.D.mLy, rot = this.D.rot;
    const k0 = { L: this.logR(0), T: V(0, 0, 0), dir: b.cam.clone().normalize().applyMatrix3(rot), up: b.up.clone().applyMatrix3(rot), fov: b.fov, ctr: b.ctr, sway: 0 };
    const ks = [k0, ...keys.slice(1)];
    let i = 0;
    while (i < ks.length - 2 && L > ks[i + 1].L) i++;
    const A = ks[i], B = ks[i + 1];
    // 목표점: 거리에 대한 비율 T/R 을 log 거리(L)에 대해 3차 에르미트로 — 화면에서 보이는 목표점 이동(T/R)이 자릿수마다 고르게 퍼진다
    // (R 에 대해 보간하면 키 사이 움직임이 키 바로 앞 0.3 자릿수에 몰려 휙 빨라졌다 멈췄다)
    const T = herm(ks.map((k) => k.T.clone().divideScalar(Math.pow(10, k.L))), ks.map((k) => k.L), i, L, true).multiplyScalar(R);   // (넘치지 않게 — 목표점이 키를 지나쳤다 돌아오지 않는다)
    const ups = [k0.up, ...keys.slice(1).map((k) => k.upT)];
    const dirv = herm(ks.map((k) => k.dir), ks.map((k) => k.L), i, L).normalize();
    const upv = herm(ups, ks.map((k) => k.L), i, L);
    const sL = Math.min(1, Math.max(0, (L - A.L) / (B.L - A.L)));
    const sw = (A.sway + (B.sway - A.sway) * sL) * Math.sin(t / 640 + 1.3);
    dirv.applyAxisAngle(upv.clone().normalize(), sw).normalize();
    const fov = hermS(ks.map((k) => k.fov), ks.map((k) => k.L), i, L);
    const e0 = ease5(Math.min(1, Math.max(0, (L - k0.L) / (ks[1].L + .5 * (ks[2].L - ks[1].L) - k0.L))));   // 블랙홀 화면의 가운데 비킴은 첫 키를 넘어 다음 구간 가운데까지 천천히 푼다 (첫 키에서 화면 속 움직임이 모두 멈추지 않게)
    const ctr = [(k0.ctr?.[0] || 0) * (1 - e0), (k0.ctr?.[1] || 0) * (1 - e0)];
    const pos = T.clone().addScaledVector(dirv, R), fwd = dirv.clone().negate();
    const right = fwd.clone().cross(upv).normalize(), up = right.clone().cross(fwd).normalize();
    return { pos, fwd, right, up, fov, ctr, L, R, mLy, z };
  }
  // 우주 카메라를 블랙홀 좌표·M 단위로 (블랙홀 셰이더가 같은 카메라로 그리게)
  toBH(c) {
    const m = this.rotT;
    return { cam: c.pos.clone().applyMatrix3(m).divideScalar(c.mLy), fwd: c.fwd.clone().applyMatrix3(m), right: c.right.clone().applyMatrix3(m), up: c.up.clone().applyMatrix3(m) };
  }
  bhWeight(L) { const [a, b] = this.D.bhFade; return 1 - smooth(a, b, L); }
  skyWeight(L) { const [a, b] = this.D.skyFade; return 1 - smooth(a, b, L); }
  tiltScale(L) { const f = this.D.tiltFade; return f ? 1 - smooth(f[0], f[1], L) : 1; }
  // 블랙홀 화면 하늘의 짝별(렌즈로 휜다) → 우주 장면의 짝별: 렌즈가 거의 안 휘는 거리(블랙홀에서 수만 M)에서, 같은 자리·같은 크기로 바꾼다
  starWeight(L) { return 1 - smooth(-7.6, -6.6, L); }
  starScale(L) { return 1 - (1 - .335) * smooth(-9.4, -7.6, L); }   // 하늘 짝별 반지름 .02 → 우주 장면 짝별이 보이는 크기 (.0067)
  distLy(d) { return d >= 0 ? Math.pow(10, this.logR(d)) : this.cam(-d, 0).pos.length(); }

  render(renderer, c, tan, asp, pxH, w) {
    const u = this.uni;
    u.uCam.value.copy(c.pos); u.uFwd.value.copy(c.fwd); u.uRight.value.copy(c.right); u.uUp.value.copy(c.up);
    u.uTan.value = tan; u.uAsp.value = asp; u.uL.value = c.L; u.uR.value = c.R; u.uPxH.value = pxH; u.uW.value = w; u.uCtr.value.set(c.ctr[0], c.ctr[1]);
    if (this.jetU) {
      const view = c.pos.clone().negate().normalize();
      this.jetU.uSide.value.copy(this.jetU.uJ.value).cross(view).normalize();
      this.jetU.uJetI.value = smooth(-1.1, .2, c.L) * (1 - smooth(6.2, 7.2, c.L)) * .5;
    }
    if (this.mwU) { this.mwU.uMwI.value = smooth(2.1, 3.4, c.L) * (.15 + .45 * smooth(3.5, 4.7, c.L)); this.mwU.uPx.value = 1.3e5 / Math.max(c.R, 1) / tan * pxH / 128; }   // 은하수 세기: 하늘 사진(skyFade)과 겹치며 이어받는다
    if (this.lineU) this.lineU.uA.value = smooth(-5.6, -4.9, c.L) * (1 - smooth(-3.6, -2.8, c.L)) * .35 * w;
    renderer.render(this.scene, CAM_DUMMY);
  }

  // 이름표: 화면 안·크기 창 안에 있는 것만, 우선순위대로 겹치지 않게 (최대 7개)
  // cf: 가는 길에서 앞으로 0.6초 동안의 카메라들 [{ c, tan, dt }] — 그사이 창이 닫히거나, 화면 밖·다이얼 밑으로 가거나, 점보다 작아질 이름표는 새로 켜지 않는다
  // (한두 장면만 켜졌다 꺼지거나 켜자마자 휙 날아가는 이름표가 없게)
  placeLabels(c, tan, asp, W, H, show, idle = false, cf = null) {
    const cand = [], out = [], t0 = performance.now();
    const winV = (a, b, L) => smooth(a - .25, a + .15, L) * (1 - smooth(b - .15, b + .25, L));
    const proj = (o, c, tan) => {   // 이름표 기준점의 화면 자리와 물체의 화면 반지름
      const rel = (o.label.alongR ? o.p.clone().multiplyScalar(o.label.alongR * c.R) : o.p.clone()).sub(c.pos), z = rel.dot(c.fwd);
      if (z <= 0) return null;
      return { x: W / 2 + (rel.dot(c.right) / (z * tan) + c.ctr[0]) * H / 2, y: H / 2 - (rel.dot(c.up) / (z * tan) + c.ctr[1]) * H / 2, rPx: o.r / (z * tan) * H / 2 };
    };
    const inView = (x, y) => !(x < 30 || x > W - 30 || y < 40 || y > H - 50 || y < 110 && Math.abs(x - W / 2) < 230);   // 다이얼 밑은 비운다
    const tiny = (o, rPx, on) => o.kind >= 0 && o.label.pri < 9 && o.r > 0 && rPx < (on ? 1.2 : 1.6);   // 화면에서 안 보이는 작은 천체에는 이름표를 달지 않는다
    for (const l of this.labels) {
      const o = l.o, [a, b] = o.label.win;
      let vis = show ? winV(a, b, c.L) : 0;
      let x = 0, y = 0, rPx = 0;
      if (vis > .02) {
        const q = proj(o, c, tan);
        if (!q) vis = 0;
        else {
          ({ x, y, rPx } = q);
          if (!inView(x, y)) { vis = 0; out.push({ l, x, y, rPx }); }
        }
      }
      if (vis > .02 && tiny(o, rPx, l.on)) vis = 0;
      if (vis > .02) {
        let ok = true, sp = 0;                       // ok: 0.6초 뒤에도 보일 것, sp: 그동안 화면에서 움직일 빠르기 (px/s)
        if (cf) {                                    // 0.6초 동안 몇 자리를 짚어 본다 (가는 길에 다이얼 밑을 지나갔다 돌아오는 것도 잡게)
          let px = x, py = y;
          for (const g of cf) {
            const f = !g.end && winV(a, b, g.c.L) >= .3 && proj(o, g.c, g.tan);
            if (!f || !inView(f.x, f.y) || tiny(o, f.rPx, false)) { ok = false; break; }
            sp = Math.max(sp, Math.hypot(f.x - px, f.y - py) / g.dt); px = f.x; py = f.y;
          }
        }
        const tr = ok ? 9 : 0, young = l.on && t0 - (l.tOn || 0) < 500;
        cand.push({ l, x, y, rPx, vis, tr, sp, sc: o.label.pri + (o.kind >= 0 ? Math.min(2, rPx / 20) : 0) + (l.on ? 1.2 : 0) + (young ? 50 : 0) });   // 켠 지 0.5초 안 된 것은 자리를 먼저 받는다
      }
      else if (l.on) { l.el.style.opacity = 0; l.on = false; l.off = performance.now(); }
    }
    cand.sort((p, q) => q.sc - p.sc);   // 우선순위 + 보이는 크기 + 떠 있던 것 덤 (둘이 번갈아 깜빡이지 않게)
    const kept = [], dots = [], anchors = [], now = performance.now();   // dots: 이미 놓인 이름표의 물체 가운데 (가리지 않는다)
    const ov = (a, q) => a[0] < q[2] && a[2] > q[0] && a[1] < q[3] && a[3] > q[1];
    const put = (k, flip, dx) => {
      const left = flip ? k.x - dx - k.l.w : k.x + dx;
      return { flip, dx, left, box: [left - 8, k.y - 10, left + k.l.w + 8, k.y + 24] };
    };
    const move = (k, f) => {   // 사라지는 중에도 물체를 따라간다 (제자리에서 흐려지며 떨어져 나오지 않게)
      const el = k.l.el;
      el.classList.toggle('flip', f.flip);
      el.style.transform = f.flip ? `translate(${Math.round(k.x - f.dx)}px, ${Math.round(k.y - 7)}px) translateX(-100%)` : `translate(${Math.round(f.left)}px, ${Math.round(k.y - 7)}px)`;
      el.style.setProperty('--tick', `${Math.round(f.dx - 8)}px`);
    };
    cand.forEach((k) => {
      const l = k.l, dx = Math.min(Math.max(k.rPx * .72, 10), 240) + 22;   // 물체 가장자리 조금 바깥에서 글자가 시작한다 (가는 선으로 잇는다)
      const free = (f) => f.box[0] > 6 && f.box[2] < W - 6 && !kept.some((q) => ov(f.box, q)) && !dots.some((d) => ov(f.box, d));
      const first = l.side !== null && (l.on || now - (l.off || 0) < 700) ? l.side : k.x + dx + l.w > W - 24;   // 떠 있던(또는 사라지는 중인) 이름표는 있던 쪽부터
      let f = put(k, first, dx);
      if (!free(f)) {
        const g = put(k, !first, dx);
        l.blk ??= now;
        if (!l.on) f = free(g) ? g : null;
        else if (now - l.blk < 300) { }                                        // 잠깐 막힌 것은 버틴다 (좌우로 뒤집히며 튀지 않게)
        else if (free(g)) f = g;
        else if (now - (l.tOn || 0) < 500) { } else f = null;
      } else l.blk = null;
      if (f && !l.on && now - (l.off || 0) < 500) f = null;                     // 막 꺼진 것은 0.5초 뒤에 다시 켠다 (깜빡임 방지)
      if (f && !l.on && (k.tr < .7 || k.sp > 700)) f = null;                    // 곧 사라질 것, 휙 지나가는 것은 켜지 않는다 (읽을 수 없이 한두 장면만 보인다)
      if (f && l.on && k.sp > 1400 && now - (l.tOn || 0) >= 500) f = null;       // 떠 있던 것도 곧 너무 빨리 날아가면 접는다
      if (f && anchors.some((a) => Math.hypot(a[0] - k.x, a[1] - k.y) < (l.on ? 18 : 30))) f = null;   // 거의 한 점을 가리키는 이름표는 하나만 (떠 있던 것은 더 가까워져야 접는다 — 경계에서 깜빡이지 않게)
      if (!f && l.on && kept.length < 7 && now - (l.tOn || 0) < 500) f = put(k, l.side ?? first, dx);   // 켠 지 0.5초가 안 된 것은 유지
      const a = idle ? (k.vis > .35 ? 1 : 0) : k.vis;   // 멈춰 있을 때는 반쯤 흐린 채로 남지 않게
      if (!f || kept.length >= 7 || !(a > 0)) {           // (보이지 않게 된 것은 자리를 차지하지 않는다)
        if (l.on) { l.el.style.opacity = 0; l.on = false; l.off = now; }
        if (now - (l.off || 0) < 700) move(k, f || put(k, l.side ?? first, dx));
        return;
      }
      kept.push(f.box); dots.push([k.x - 7, k.y - 7, k.x + 7, k.y + 7]); anchors.push([k.x, k.y]);
      if (!l.on) l.tOn = now;
      l.side = f.flip;
      move(k, f);
      l.el.style.opacity = (a * .92).toFixed(3);
      l.on = true;
    });
    for (const k of out) if (performance.now() - (k.l.off || 0) < 700) move(k, put(k, k.x + 40 + k.l.w > W - 24, Math.min(Math.max(k.rPx * .72, 10), 240) + 22));
  }
  hideLabels() { for (const l of this.labels) if (l.on) { l.el.style.opacity = 0; l.on = false; } }

  clear() {
    this.scene.traverse((x) => { x.geometry?.dispose(); x.material?.dispose?.(); });
    this.scene.clear();
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.jetU = this.mwU = this.lineU = null;
    this.hole = null;
  }
}
const CAM_DUMMY = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// 키 사이 3차 에르미트 (양 끝 기울기 0): 키를 지날 때 멈추지 않고 빠르기가 이어진다.
// 키의 기울기는 성분마다 양쪽 구간 기울기의 가중 조화평균 (Fritsch–Butland) — 구간 길이가 수십 배 달라도 긴 구간의 기울기가 짧은 구간에 넘쳐
// 키 바로 앞에서 휙 빨라지지 않는다 (양쪽 방향이 다르면 0)
// lim 이 아니면 세 점을 지나는 포물선의 기울기 (짧은 구간 쪽 기울기를 더 따른다 — 방향처럼 한쪽이 멈춰 있어도 키에서 서지 않는다)
function herm(P, X, i, x, lim) {
  const n = P.length, h = X[i + 1] - X[i], s = Math.min(1, Math.max(0, (x - X[i]) / h));
  const fb = (a, b, h0, h1) => (a * b <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b));
  const tg = (j) => {
    if (j <= 0 || j >= n - 1) return P[j].clone().multiplyScalar(0);
    const h0 = X[j] - X[j - 1], h1 = X[j + 1] - X[j], a = P[j].clone().sub(P[j - 1]).divideScalar(h0), b = P[j + 1].clone().sub(P[j]).divideScalar(h1);
    if (!lim) return a.multiplyScalar(h1 / (h0 + h1)).addScaledVector(b, h0 / (h0 + h1));
    return a.set(fb(a.x, b.x, h0, h1), fb(a.y, b.y, h0, h1), fb(a.z, b.z, h0, h1));
  };
  const s2 = s * s, s3 = s2 * s;
  return P[i].clone().multiplyScalar(2 * s3 - 3 * s2 + 1).addScaledVector(tg(i), (s3 - 2 * s2 + s) * h)
    .addScaledVector(P[i + 1], -2 * s3 + 3 * s2).addScaledVector(tg(i + 1), (s3 - s2) * h);
}
function hermS(P, X, i, x) { return herm(P.map((v) => V(v, 0, 0)), X, i, x).x; }
function slerpV(a, b, t) { return a.clone().applyQuaternion(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(a, b), t)); }
// 단조 3차 보간 (Fritsch–Carlson): 점들을 지나며 오르내림이 없고 기울기가 이어진다
function monotone(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

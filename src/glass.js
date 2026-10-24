// 진짜 유리 (사진 배경 테마 전용). app.js 다음에 읽는다.
// 위젯 창과 바탕화면 배경 창은 서로 다른 창이라, 판의 backdrop-filter 는 원래 뒤의 사진을 볼 수 없다.
// 사진 테마는 뒤에 깔린 사진을 정확히 알기 때문에, 위젯 창 안에 같은 사진을 화면 좌표에 맞춰 한 장 더 깔고(#glassBack)
// 판이 그 사진을 실제로 굴절시킨다. 깔린 사진은 바탕화면과 픽셀까지 같아서 눈에 띄지 않는다.
// 테마는 CSS 변수로 켠다: --glass-photo: 'wallpapers/xxx.jpg' (+ --glass-base: 위쪽 빈 곳 배경)
// 굴절·반사광은 아래 glassMaps 가 물리 계산으로 만든다
const glassRoot = document.documentElement;
const glassBack = document.createElement('div');
glassBack.id = 'glassBack';
glassBack.innerHTML = '<i class="gb-base"></i><i class="gb-photo"></i>';
document.body.prepend(glassBack);
const glassSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
glassSvg.setAttribute('width', '0'); glassSvg.setAttribute('height', '0');
glassSvg.style.position = 'absolute';
document.body.append(glassSvg);

let glassPhoto = '';
const glassSizes = new WeakMap();      // 판마다 마지막으로 지도를 만든 크기
let glassN = 0;

// 위젯 창은 화면 위쪽 가운데에 있다 (place 명령). 창 안 좌표 → 화면 좌표로 맞춘다
function alignBack() {
  const sw = screen.width, sh = screen.height;
  Object.assign(glassBack.style, { left: `${-(sw - innerWidth) / 2}px`, width: `${sw}px`, height: `${sh}px` });
  glassBack.querySelector('.gb-photo').style.cssText = `background-image:url(${glassPhoto});height:${sw / 2}px`;
}

// --- 굴절 지도와 반사광 지도: 물리 계산 (kube.io 'Liquid Glass in the browser' 방식) -----------------
// 유리 단면: 가장자리 띠(BEZEL) 안에서 스쿼클 볼록면 h(x) = T·(1−(1−x)^4)^(1/4), x = 가장자리에서 안쪽으로 잰 거리/BEZEL.
// 위에서 곧게 내려오는 빛이 그 면에서 스넬의 법칙(공기 1 → 유리 1.5)으로 꺾이고, 유리 바닥까지 남은 두께만큼 옆으로 밀린다.
// 볼록면이라 안쪽(가운데)으로 밀린다. 밀린 거리를 최댓값으로 나눠 빨강(가로)·초록(세로)에 담고, 최댓값은 필터 세기(scale)가 된다.
// 반사광: 표면 법선과 왼쪽 위에서 오는 빛 방향의 각도로 테두리만 밝힌다 (반대편은 약하게)
const BEZEL = 30, THICK = 46, IOR = 1.5;
const LIGHT = [-Math.SQRT1_2, -Math.SQRT1_2];          // 빛: 왼쪽 위에서
const surf = (x) => Math.pow(1 - Math.pow(1 - x, 4), 0.25);
const surfD = (x) => { const e = 1e-3; return (surf(Math.min(1, x + e)) - surf(Math.max(0, x - e))) / (Math.min(1, x + e) - Math.max(0, x - e)); };

function glassMaps(w, h, rad) {
  const disp = new Float32Array(w * h * 2);
  const spec = new Float32Array(w * h);
  let max = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 둥근 사각형: 가장자리까지 거리 d 와 바깥 방향 (ox, oy)
      const px = x + .5, py = y + .5;
      const cx = Math.min(Math.max(px, rad), w - rad), cy = Math.min(Math.max(py, rad), h - rad);
      let ox = px - cx, oy = py - cy, d;
      if (ox || oy) { const l = Math.hypot(ox, oy); d = rad - l; ox /= l; oy /= l; }
      else {
        const e = [px, w - px, py, h - py]; d = Math.min(...e);
        const i = e.indexOf(d); ox = [-1, 1, 0, 0][i]; oy = [0, 0, -1, 1][i];
      }
      if (d < 0 || d >= BEZEL) continue;
      const t = d / BEZEL;
      const slope = THICK / BEZEL * surfD(t);              // 표면 기울기 (가장자리 쪽으로 내려간다)
      const th1 = Math.atan(slope);                        // 입사각 = 법선과 수직선의 각
      const th2 = Math.asin(Math.sin(th1) / IOR);          // 굴절각
      const shift = THICK * surf(t) * Math.tan(th1 - th2); // 유리 바닥까지 가며 옆으로 밀린 거리
      const o = (y * w + x) * 2;
      disp[o] = -ox * shift; disp[o + 1] = -oy * shift;    // 안쪽으로
      max = Math.max(max, shift);
      // 반사광: 법선의 수평 성분 방향이 빛 쪽을 향할수록, 면이 기울수록 밝다
      const facing = -(ox * LIGHT[0] + oy * LIGHT[1]) * -1; // 빛을 향한 정도 (-1..1)
      const tilt = Math.sin(th1);
      spec[y * w + x] = Math.pow(Math.max(0, facing), 1.6) * Math.pow(tilt, 3) + Math.pow(Math.max(0, -facing), 2) * Math.pow(tilt, 3) * .35;
    }
  }
  const mk = (fill) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); const im = ctx.createImageData(w, h); fill(im.data); ctx.putImageData(im, 0, 0); return c.toDataURL(); };
  const dispUrl = mk((a) => { for (let i = 0; i < w * h; i++) { a[i * 4] = 128 + disp[i * 2] / (max || 1) * 127; a[i * 4 + 1] = 128 + disp[i * 2 + 1] / (max || 1) * 127; a[i * 4 + 2] = 128; a[i * 4 + 3] = 255; } });
  const specUrl = mk((a) => { for (let i = 0; i < w * h; i++) { a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = 255; a[i * 4 + 3] = Math.min(255, spec[i] * 255); } });
  return { dispUrl, specUrl, max };
}

// 색 갈라짐 (liquid-glass-react 방식): 빨강은 그대로, 초록은 5%, 파랑은 10% 덜 휜다
const CH = [[1, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], [.95, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], [.9, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']];
function lensFor(el) {
  const r = el.getBoundingClientRect();
  const w = Math.round(r.width), h = Math.round(r.height);
  if (!w || !h) return;
  const prev = glassSizes.get(el);
  if (prev && prev.w === w && prev.h === h) return;
  const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const id = prev?.id || `lens${glassN++}`;
  glassSizes.set(el, { w, h, id });
  const { dispUrl, specUrl, max } = glassMaps(w, h, rad);
  let f = glassSvg.querySelector(`#${id}`);
  if (!f) { f = document.createElementNS('http://www.w3.org/2000/svg', 'filter'); f.id = id; glassSvg.append(f); }
  for (const [k, v] of Object.entries({ x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  f.innerHTML = `<feImage href="${dispUrl}" x="0" y="0" width="${w}" height="${h}" result="map"/>`
    + CH.map(([k, m], i) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${(max * 2 * k).toFixed(1)}" xChannelSelector="R" yChannelSelector="G" result="d${i}"/><feColorMatrix in="d${i}" type="matrix" values="${m}" result="c${i}"/>`).join('')
    + '<feBlend in="c0" in2="c1" mode="screen" result="c01"/><feBlend in="c01" in2="c2" mode="screen" result="glass"/>'
    + `<feImage href="${specUrl}" x="0" y="0" width="${w}" height="${h}" result="spec"/><feBlend in="spec" in2="glass" mode="screen"/>`;
  el.style.backdropFilter = `url(#${id}) blur(1.2px) saturate(1.3) brightness(1.04)`;
}

const glassRO = new ResizeObserver((entries) => { if (glassPhoto) entries.forEach((e) => lensFor(e.target)); });
function glassUpdate() {
  const photo = getComputedStyle(glassRoot).getPropertyValue('--glass-photo').trim().replace(/^['"]|['"]$/g, '');
  glassPhoto = photo;
  glassRoot.classList.toggle('real-glass', !!photo);
  const els = document.querySelectorAll('.panel.glass, .wing.glass');
  if (!photo) { els.forEach((el) => { el.style.backdropFilter = ''; glassRO.unobserve(el); }); return; }
  alignBack();
  els.forEach((el) => { glassRO.observe(el); lensFor(el); });
}
new MutationObserver(glassUpdate).observe(glassRoot, { attributes: true, attributeFilter: ['data-theme'] });
addEventListener('resize', () => glassPhoto && alignBack());
glassUpdate();

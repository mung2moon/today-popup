// 진짜 유리 (사진 배경 테마 전용). app.js 다음에 읽는다.
// 위젯 창과 바탕화면 배경 창은 서로 다른 창이라, 판의 backdrop-filter 는 원래 뒤의 사진을 볼 수 없다.
// 사진 테마는 뒤에 깔린 사진을 정확히 알기 때문에, 위젯 창 안에 같은 사진을 화면 좌표에 맞춰 한 장 더 깔고(#glassBack)
// 판이 그 사진을 실제로 굴절시킨다. 깔린 사진은 바탕화면과 픽셀까지 같아서 눈에 띄지 않는다.
// 테마는 CSS 변수로 켠다: --glass-photo: 'wallpapers/xxx.jpg' (+ --glass-base: 위쪽 빈 곳 배경)
// 굴절: 판마다 크기에 맞는 '굴절 지도'(가장자리로 갈수록 안쪽으로 휨)를 만들어 SVG 필터로 건다. 빨강·초록·파랑을 조금씩 다르게 휘어 색이 갈라진다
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

function lensMap(w, h, rad, band) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 둥근 사각형 가장자리까지 거리 d 와 바깥 방향 (dx, dy)
      const cx = Math.min(Math.max(x, rad), w - rad), cy = Math.min(Math.max(y, rad), h - rad);
      let dx = x - cx, dy = y - cy, d;
      if (dx || dy) { const l = Math.hypot(dx, dy); d = rad - l; dx /= l; dy /= l; }
      else {
        const e = [x, w - x, y, h - y]; d = Math.min(...e);
        const i = e.indexOf(d); dx = [-1, 1, 0, 0][i]; dy = [0, 0, -1, 1][i];
      }
      const t = Math.max(0, 1 - Math.max(0, d) / band), k = t * t * t;   // 가장자리 띠에서만, 끝으로 갈수록 세게
      const o = (y * w + x) * 4;
      img.data[o] = 128 + dx * k * 127; img.data[o + 1] = 128 + dy * k * 127; img.data[o + 2] = 128; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

const CH = [[56, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], [64, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], [72, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']];
function lensFor(el) {
  const r = el.getBoundingClientRect();
  const w = Math.round(r.width), h = Math.round(r.height);
  if (!w || !h) return;
  const prev = glassSizes.get(el);
  if (prev && prev.w === w && prev.h === h) return;
  const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const id = prev?.id || `lens${glassN++}`;
  glassSizes.set(el, { w, h, id });
  let f = glassSvg.querySelector(`#${id}`);
  if (!f) { f = document.createElementNS('http://www.w3.org/2000/svg', 'filter'); f.id = id; glassSvg.append(f); }
  for (const [k, v] of Object.entries({ x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  f.innerHTML = `<feImage href="${lensMap(w, h, rad, 30)}" x="0" y="0" width="${w}" height="${h}" result="map"/>`
    + CH.map(([s, m], i) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="d${i}"/><feColorMatrix in="d${i}" type="matrix" values="${m}" result="c${i}"/>`).join('')
    + '<feBlend in="c0" in2="c1" mode="screen" result="c01"/><feBlend in="c01" in2="c2" mode="screen"/>';
  el.style.backdropFilter = `url(#${id}) blur(1.5px) saturate(1.3) brightness(1.04)`;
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

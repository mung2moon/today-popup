// 간유리 판 (사진 배경 테마 전용). app.js 다음에 읽는다.
// 판이 뒤의 사진을 실시간으로 흐리게 하면(backdrop-filter + SVG 필터) 그래픽 메모리를 약 300MB 더 쓴다 (2026-10-24 실측).
// 배경 사진은 움직이지 않으므로, 판 뒤에 보일 모습(흐림·채도·밝기·고운 결)을 미리 만든 그림(tools/make_frost.py)을
// 판마다 '그 판이 놓인 화면 위치'에 맞춰 바탕으로 깐다. 실시간 계산이 없어 메모리를 거의 쓰지 않는다.
// 테마는 CSS 변수로 켠다: --glass-frost: 'wallpapers/xxx-frost.jpg' (+ --glass-frost-base: 사진 위쪽 빈 곳 색, 같은 밝기로)
const glassRoot = document.documentElement;
let glassFrost = '';

// 판 하나: 화면 좌표에서 사진은 화면 너비에 맞춰 아래에 붙어 있다 (wall.css 의 사진 배경과 같은 배치).
// 위젯 창은 화면 위쪽 가운데에 있으므로 창 안 좌표에 (화면 너비 − 창 너비)/2 를 더하면 화면 좌표다
function frostFor(el) {
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  const sw = screen.width, sh = screen.height;
  const x = r.left + (sw - innerWidth) / 2, y = r.top;
  const photoH = sw / 2;
  el.style.backgroundImage = `url(${glassFrost}), var(--glass-frost-base)`;
  el.style.backgroundSize = `${sw}px ${photoH}px, ${sw}px ${sh}px`;
  el.style.backgroundPosition = `${-x}px ${sh - photoH - y}px, ${-x}px ${-y}px`;
  el.style.backgroundRepeat = 'no-repeat';
}

const glassEls = () => document.querySelectorAll('.panel.glass, .wing.glass, .more.glass');
function frostAll() { if (glassFrost) glassEls().forEach(frostFor); }

function glassUpdate() {
  glassFrost = getComputedStyle(glassRoot).getPropertyValue('--glass-frost').trim().replace(/^['"]|['"]$/g, '');
  glassRoot.classList.toggle('real-glass', !!glassFrost);
  if (!glassFrost) {
    glassEls().forEach((el) => { el.style.backgroundImage = el.style.backgroundSize = el.style.backgroundPosition = el.style.backgroundRepeat = ''; });
    return;
  }
  frostAll();
}

// 판의 자리가 바뀌는 때: 테마가 바뀔 때, 크기가 바뀔 때, 패널이 열리고 내려앉은 뒤(움직이는 동안은 판과 함께 움직인다)
new MutationObserver(glassUpdate).observe(glassRoot, { attributes: true, attributeFilter: ['data-theme'] });
const glassRO = new ResizeObserver(frostAll);
glassEls().forEach((el) => glassRO.observe(el));
new MutationObserver(() => setTimeout(frostAll, 650)).observe($('stage'), { attributes: true, attributeFilter: ['class'] });
addEventListener('resize', frostAll);
glassUpdate();

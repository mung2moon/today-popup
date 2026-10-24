// Court 테마 판의 빛 (themes/court.css 가 이 값을 쓴다). court-sun.js 다음에 읽는다.
// 바탕화면 그림과 같은 해를 따라 1분마다: --ct-k (1 낮 ~ 0 밤), --ct-gold (해 지기 전 노란 기운), 판 그림자 방향.
// 그림자는 바탕의 숫자 그림자처럼 해 반대쪽(위·옆)으로, 밤에는 남쪽 조명이라 곧장 위로 진다.
// 미리보기: index.html?theme=court&t=20:30
(() => {
  const root = document.documentElement;
  const fixed = new URLSearchParams(location.search).get('t');
  let pinned = null;     // 조절판이 넘긴 시각 (그 뒤 1분마다 다시 그려도 그 시각을 지킨다)
  function update(at) {
    if (root.dataset.theme !== 'court') return;
    if (at && typeof at.getHours === 'function') pinned = new Date(+at);   // 다른 창(조절판)에서 만든 Date 도 받는다
    let now = pinned || new Date();
    if (fixed && !pinned) { const [h, m] = fixed.split(':').map(Number); now.setHours(h, m); }
    const { dayK, dev, golden } = courtSun(now);
    const sx = Math.sin(dev) * 22 * dayK, sy = -(Math.cos(dev) * 8 * dayK + 10 * (1 - dayK));
    root.style.setProperty('--ct-k', dayK.toFixed(3));
    root.style.setProperty('--ct-gold', (golden * dayK).toFixed(3));
    root.style.setProperty('--ct-shx', `${sx.toFixed(1)}px`);
    root.style.setProperty('--ct-shy', `${sy.toFixed(1)}px`);
  }
  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  setInterval(update, 60_000);
  update();
  window.courtTabAt = update;   // 조절판(court-tune.html)이 다시 읽지 않고 시각만 바꿔 볼 때
})();

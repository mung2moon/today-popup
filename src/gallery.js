// Gallery 테마 배경: 지금 재생 중인 곡의 커버를 액자에 건다 (wall.html 의 .scene.gallery).
// 3초마다 곡을 묻고, 곡이 바뀌면 커버의 위아래·좌우 검은 띠를 잘라 낸 뒤 그 비율로 액자 크기를 바꾼다.
// 미리보기(브라우저): wall.html?theme=gallery&art=wallpapers/livery.jpg&title=…&artist=…
(() => {
  const $ = (id) => document.getElementById(id);
  const scene = document.querySelector('.scene.gallery');
  const art = $('glArt');
  const invoke = window.__TAURI__?.core?.invoke;
  let key = '';
  let shown = false;    // 한 번이라도 커버를 걸었는지 (아무것도 안 틀면 마지막 그림을 그대로 둔다)
  let ratio = 1;

  // 액자 안쪽 크기: 높이 24vh · 너비 38vw 안에 커버 비율대로 (액자 아래가 바닥에 닿지 않고, 위가 위젯에 닿지 않는다)
  function fit(to = ratio) {
    ratio = to || 1;
    const r = Math.min(2.4, Math.max(.5, ratio));
    const ah = Math.min(innerHeight * .24, innerWidth * .38 / r);
    scene.style.setProperty('--aw', `${(ah * r).toFixed(1)}px`);
    scene.style.setProperty('--ah', `${ah.toFixed(1)}px`);
  }

  // 유튜브 썸네일처럼 위아래(또는 좌우)에 검은 띠가 붙은 커버는 띠를 잘라 낸다
  function trim(img) {
    const s = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    // 한 줄이 거의 같은 어두운 색이면 띠다
    const bar = (n, at) => {
      let sum = 0, sq = 0;
      for (let i = 0; i < n; i++) { const p = at(i) * 4, l = (d[p] + d[p + 1] + d[p + 2]) / 3; sum += l; sq += l * l; }
      const m = sum / n;
      return m < 28 && sq / n - m * m < 40;
    };
    let t = 0, b = h - 1, l = 0, r = w - 1;
    while (t < h / 3 && bar(w, (i) => t * w + i)) t++;
    while (b > h * 2 / 3 && bar(w, (i) => b * w + i)) b--;
    while (l < w / 3 && bar(h, (i) => i * w + l)) l++;
    while (r > w * 2 / 3 && bar(h, (i) => i * w + r)) r--;
    if (t === 0 && l === 0 && b === h - 1 && r === w - 1) return { src: img.src, ratio: w / h };
    const sx = l / s, sy = t / s, sw = (r - l + 1) / s, sh = (b - t + 1) / s;
    const o = document.createElement('canvas');
    o.width = Math.round(sw); o.height = Math.round(sh);
    o.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, o.width, o.height);
    return { src: o.toDataURL('image/jpeg', .92), ratio: sw / sh };
  }

  function hang(src) {
    const img = new Image();
    img.onload = () => {
      let out;
      try { out = trim(img); } catch { out = { src, ratio: img.naturalWidth / img.naturalHeight }; }
      fit(out.ratio);
      const layer = document.createElement('div');
      layer.className = 'next';
      layer.style.backgroundImage = `url("${out.src}")`;
      art.append(layer);
      requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('on')));
      // 다 나타나면 아래 그림으로 옮기고 겹친 층을 치운다
      setTimeout(() => { art.style.backgroundImage = layer.style.backgroundImage; layer.remove(); }, 1500);
      shown = true;
    };
    img.src = src;
  }

  function show(np) {
    if (!np) {
      scene.style.setProperty('--lit', shown ? .55 : .4);
      $('glNote').textContent = 'Nothing playing';
      key = '';
      return;
    }
    scene.style.setProperty('--lit', np.playing ? 1 : .72);
    $('glArtist').textContent = np.artist || np.app || 'Unknown artist';
    $('glTitle').textContent = np.title || 'Untitled';
    $('glNote').textContent = `${np.playing ? 'Now playing' : 'Paused'}${np.app ? ` · ${np.app}` : ''}`;
    if (np.key !== key) {
      key = np.key;
      if (np.thumb) hang(np.thumb);
    }
  }

  const active = () => document.documentElement.dataset.theme === 'gallery' && !document.body.classList.contains('paused');
  async function poll() {
    if (active()) {
      try { show(await invoke('now_playing', { have: key })); } catch {}
    }
    setTimeout(poll, 3000);
  }

  fit(1);
  addEventListener('resize', () => fit());
  if (invoke) {
    poll();
  } else {
    const q = new URLSearchParams(location.search);
    show({ key: 'demo', title: q.get('title') || 'Kind of Blue', artist: q.get('artist') || 'Miles Davis', app: 'Spotify', playing: q.get('playing') !== '0', thumb: q.get('art') });
  }
})();

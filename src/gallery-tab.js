// Gallery 테마의 음악 탭을 미술관 작품 라벨로 (themes/gallery.css). wings.js 다음에 읽는다.
// 화가·제목은 지금 재생 정보(wings.js 의 mu)에서, 재료·크기·액자·등록번호는 바탕의 gallery.js 가 그림을 걸 때 보내는 'gallery-label' 에서.
// 아무것도 안 틀면 벽에 남아 있는 그림의 라벨을 'Last on view' 로 보여 준다.
// 재료 줄을 누르면 다른 붓질로 다시 그리고, 액자 줄을 누르면 비율이 맞는 다른 액자로 바꿔 건다 (gallery.js 가 곡마다 기억).
// 바탕 그림을 꺼 두었으면(설정 '아이콘 뒤 배경') 라벨 대신 원래 썸네일과 판 바탕을 쓴다 (.gl-nowall)
(() => {
  const root = document.documentElement;
  const tauri = window.__TAURI__;
  const music = document.getElementById('music');
  const on = () => root.dataset.theme === 'gallery';

  const el = document.createElement('div');
  el.className = 'gl-label';
  el.innerHTML = `<p class="gl-artist"></p><p class="gl-title"></p>
    <button class="gl-med" data-cmd="style" title="다른 붓질로 다시 그리기"></button>
    <p class="gl-dim"></p>
    <button class="gl-frame" data-cmd="frame" title="다른 액자로 바꿔 걸기"></button>
    <p class="gl-credit"></p><p class="gl-acc"></p>`;
  music.querySelector('.mu-bar').before(el);
  const put = (sel, text) => { const n = el.querySelector(sel); if (n.textContent !== text) n.textContent = text; };

  let label = null;
  function render() {
    if (!on()) return;
    const np = typeof mu !== 'undefined' ? mu : null;      // wings.js 가 2초마다 받는 재생 정보
    const L = !np ? label : label && label.key === np.key ? label : null;
    const who = np || label;
    if (music.classList.contains('gl-last') !== (!np && !!label)) music.classList.toggle('gl-last', !np && !!label);
    put('.gl-artist', who?.artist || '');
    put('.gl-title', who?.title || 'The gallery is quiet');
    put('.gl-med', L ? L.medium : np ? 'Hanging the work…' : '');
    put('.gl-dim', L ? `${L.size[0]} × ${L.size[1]} cm` : '');
    put('.gl-frame', L ? L.frame : '');
    put('.gl-credit', who?.app ? `On loan from ${who.app}` : '');
    put('.gl-acc', L?.acc || '');
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cmd]');
    if (!b || !label || !b.textContent) return;
    el.classList.add('gl-busy');                             // 다시 그려 걸 때까지 흐리게
    setTimeout(() => el.classList.remove('gl-busy'), 4000);
    tauri?.event?.emit('gallery-cmd', { cmd: b.dataset.cmd });
  });
  tauri?.event?.listen('gallery-label', (e) => { label = e.payload; el.classList.remove('gl-busy'); render(); });

  // 곡이 바뀌거나(제목), 재생이 멈추면(.idle) 다시 쓴다
  new MutationObserver(render).observe(document.getElementById('muTitle'), { childList: true, characterData: true, subtree: true });
  new MutationObserver(render).observe(music, { attributes: true, attributeFilter: ['class'] });

  function enter() {
    if (!on()) return;
    tauri?.event?.emit('gallery-ask');                       // 바탕이 먼저 그림을 걸어 두었으면 라벨을 다시 받는다
    tauri?.core?.invoke('get_config').then((c) => root.classList.toggle('gl-nowall', c?.wall === false)).catch(() => {});
    render();
  }
  new MutationObserver(enter).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  enter();

  // 미리보기(브라우저, dev-mock.js): 바탕이 없으니 예시 라벨을 쓴다
  if (window.__MOCK__) {
    label = { key: 'Interstellar Overdrive|Pink Floyd - Topic|Chrome', medium: 'Oil on canvas, alla prima', size: ['79.6', '141.3'],
      frame: 'Gilded frame, ca. 1680–1700', acc: '2026.1031.12', title: 'Rainy Day Jazz Piano', artist: 'Pink Floyd - Topic', app: 'Chrome' };
    setTimeout(render, 500);
  }
})();

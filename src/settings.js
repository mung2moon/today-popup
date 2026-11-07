// 설정 창. app.js 다음에 읽는다 (invoke·$·stage·refresh 같은 것을 같이 쓴다).
// 한 쪽에 자주 바꾸는 것(테마·배경·인사·날씨 지역·이름·할 일 파일)을 모으고, 거의 안 바꾸는 것은 '더 보기'에 접어 둔다.
// 바꾸는 즉시 config.json 에 저장하고 위젯에 반영한다. 다시 켤 필요가 없다.
const gear = $('gear');
const sheet = $('settings');
let cfg = null;
let setOpen = false;
let saveTimer;

// 창 크기: 판은 테마와 상관없이 같은 폭으로 무대 가운데에 뜬다. 높이 = 위 여백 24 + 판 높이 + 그림자 여유 (판이 패널 위로 16px 올라가 있다)
const SET_W = 560;
function settingsWidth() { return setOpen ? SET_W + 60 : 0; }
function settingsHeight() {
  return setOpen ? 24 - 16 + parseFloat(getComputedStyle(sheet).getPropertyValue('--set-h')) + 48 : 0;
}

const THEME_NAMES = [['livery', 'Livery 121'], ['court', 'Court'], ['gallery', 'Gallery'], ['viola', 'Viola'], ['frost', 'Frost'], ['', '돌아가며']];
const ROOM = window.GALLERY_ROOM;
const ROOM_ROWS = [['wall', '벽'], ['floor', '바닥'], ['light', '조명'], ['paint', '벽 색'], ['brush', '붓질']];
const showRoom = () => !cfg.theme || cfg.theme === 'gallery';   // 돌아가며 쓸 때도 Gallery 가 나온다

// --- 그리기 -------------------------------------------------------------------

const text = (k, v, attrs = '') => `<input type="text" data-k="${k}" value="${esc(v ?? '')}" spellcheck="false" ${attrs}>`;
const row = (label, note, control) => `<div class="srow"><div class="lab"><b>${label}</b>${note ? `<small>${note}</small>` : ''}</div>${control}</div>`;
const toggle = (k, label, note) => row(label, note, `<button class="switch" role="switch" data-toggle="${k}" aria-checked="${!!cfg[k]}" aria-label="${label}"></button>`);
const field = (label, input, hint = '') => `<div class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</div>`;

// 고르는 칸 앞의 작은 견본: 벽·바닥은 실제 재질 그림, 벽 색은 조명 받은 색, 조명은 벽에 떨어진 모양
function swatch(part, x) {
  if (part === 'wall' || part === 'floor') return `<i style="background-image:url(textures/gallery/${x.tex}.jpg)"></i>`;
  if (part === 'paint') return `<i style="background:rgb(${x.rgb.map((v) => Math.round(255 * (v * 1.6) ** (1 / 2.2))).join(',')})"></i>`;
  if (part === 'light') return `<i class="lt-${x.id}"></i>`;
  return '';
}
const roomRow = ([part, label]) => `<div class="rrow"><b>${label}</b><div class="chips c-${part}" role="radiogroup" aria-label="${label}">${ROOM[part].map((x) =>
  `<button class="chip" role="radio" data-room="${part}" data-id="${x.id}" aria-checked="${cfg.gallery[part] === x.id}">${swatch(part, x)}${x.name}</button>`).join('')}</div></div>`;

function renderSettings() {
  $('setPage').innerHTML = `
    <section class="sec">
      <h3>테마</h3>
      <div class="themes">${THEME_NAMES.map(([k, n]) =>
        `<button class="tcard t-${k || 'cycle'}" role="radio" data-theme-pick="${k}" aria-checked="${(cfg.theme || '') === k}"><i></i>${n}</button>`).join('')}</div>
      <div class="group">
        ${toggle('wall', '아이콘 뒤 테마 배경', '끄면 Windows 배경 화면이 그대로 보입니다.')}
        ${toggle('greet', '잠금 풀 때 인사', '켜면 화면 가운데에 인사가 잠깐 나온 뒤 위젯이 내려옵니다.')}
      </div>
    </section>
    <section class="sec" id="roomSec"${showRoom() ? '' : ' hidden'}>
      <h3>Gallery 전시실</h3>
      <div class="group">${ROOM_ROWS.map(roomRow).join('')}</div>
      <small class="note">붓질의 '곡마다'는 곡 이름으로 하나를 골라 걸고, 그 밖의 것은 모든 곡을 그 붓질로 그립니다.</small>
    </section>
    <section class="sec">
      <h3>날씨 지역</h3>
      <div class="place">
        <input type="text" id="placeQ" value="${esc(cfg.weather.name)}" placeholder="도시 이름 (예: 천안, Busan, Tokyo)" spellcheck="false" autocomplete="off">
        <div class="found" id="found" hidden></div>
      </div>
      <small class="note" id="placeNote">이름을 쓰면 찾아 드립니다. 목록에서 골라야 바뀝니다.</small>
    </section>
    <section class="sec">
      <h3>이름과 할 일</h3>
      <div class="group">
        ${row('이름', '인사말에 나옵니다.', text('name', cfg.name, 'class="short"'))}
        ${row('할 일 파일', esc(cfg.worklog), '<button class="mini" data-open="worklog">열기</button>')}
      </div>
      <small class="note">할 일은 이 파일 맨 위 기록의 "다음에 할 것" 입니다. 고치면 1분 안에 위젯에 반영됩니다.</small>
    </section>
    <details class="sec more-set"${moreOpen ? ' open' : ''}>
      <summary>더 보기 <small>파일 경로 · 뉴스 · 핀 보드</small></summary>
      ${field('WORKLOG 파일', text('worklog', cfg.worklog))}
      ${field('프로젝트 폴더', `<div class="row with-btn">${text('projects_dir', cfg.projects_dir)}<button class="mini" data-open="projects">열기</button></div>`,
        '이 폴더 안 각 프로젝트의 README 3번째 줄을 상태로 읽습니다.')}
      ${field('뉴스 세 칸', `<div class="feeds news-rows">${cfg.news.map((n, i) =>
        `<div class="row">${text(`news.${i}.label`, n.label, 'placeholder="이름"')}${text(`news.${i}.query`, n.query, 'placeholder="검색어"')}</div>`).join('')}</div>`,
        'Livery 테마에서 펼친 영역에 나옵니다. Google 뉴스 검색어: <code>@world</code> 세계 주요 기사, <code>when:7d</code> 최근 7일, <code>site:</code> 사이트 지정.')}
      ${field('핀 보드 피드', `<div class="feeds">${cfg.picks.map((p, i) =>
        `<div class="row">${text(`picks.${i}.source`, p.source, 'placeholder="이름"')}${text(`picks.${i}.url`, p.url, 'placeholder="RSS 주소"')}`
        + `<button class="mini del" data-del="${i}" aria-label="지우기">✕</button></div>`).join('')}</div>`
        + '<div><button class="mini" data-add>+ 피드 추가</button></div>',
        'Livery 테마에서 펼친 영역의 핀 보드가 이 RSS 피드들의 기사 사진으로 채워집니다.')}
    </details>`;
}
let moreOpen = false;
$('setPage').addEventListener('toggle', (e) => { if (e.target.matches('.more-set')) moreOpen = e.target.open; }, true);

// --- 값 바꾸기 ------------------------------------------------------------------

// "news.0.query" 처럼 점으로 이은 자리에 넣는다
function setPath(obj, path, v) {
  const keys = path.split('.');
  const last = keys.pop();
  const box = keys.reduce((o, k) => o[k], obj);
  box[last] = typeof box[last] === 'number' ? (Number.isFinite(+v) ? +v : box[last]) : v;
}

$('setPage').addEventListener('change', (e) => {
  const k = e.target.dataset.k;
  if (k) { setPath(cfg, k, e.target.value.trim()); commit(); }
});
$('setPage').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.k) e.target.blur(); });

$('setPage').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.toggle) {
    cfg[t.dataset.toggle] = !cfg[t.dataset.toggle];
    t.setAttribute('aria-checked', cfg[t.dataset.toggle]);
    commit();
  } else if ('themePick' in t.dataset) {
    cfg.theme = t.dataset.themePick || null;
    $('setPage').querySelectorAll('.tcard').forEach((c) => c.setAttribute('aria-checked', c === t));
    $('roomSec').hidden = !showRoom();
    save();                                               // 테마는 기다리지 않고 바로 바꾼다
  } else if (t.dataset.room) {
    cfg.gallery[t.dataset.room] = t.dataset.id;
    t.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-checked', c === t));
    save();                                               // 뒤에 보이는 방이 바로 바뀌게
  } else if (t.dataset.open) {
    invoke('open_path', { which: t.dataset.open }).catch(() => {});
  } else if ('add' in t.dataset) {
    cfg.picks.push({ source: '', url: '' });
    renderSettings();
    $('setPage').querySelector(`[data-k="picks.${cfg.picks.length - 1}.source"]`).focus();
  } else if (t.dataset.del) {
    cfg.picks.splice(+t.dataset.del, 1);
    renderSettings();
    commit();
  }
});

// --- 날씨 지역 찾기: 쓰는 동안 잠깐 멈추면 찾고, 목록에서 고르면 바뀐다 ---------------------------
let findTimer, findGen = 0;
function showFound(list, q) {
  const box = $('found');
  if (!box) return;
  box.hidden = !list;
  if (!list) return;
  box.innerHTML = list.length
    ? list.map((p, i) => `<button data-i="${i}"><b>${esc(p.name)}</b><small>${esc(p.detail)}</small></button>`).join('')
    : `<p>'${esc(q)}' 을(를) 찾지 못했습니다. 영어 이름이나 '시'를 붙여 보세요.</p>`;
  box.list = list;
}
function pickPlace(p) {
  cfg.weather = { name: p.name, lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3) };
  $('placeQ').value = p.name;
  $('placeNote').textContent = `${p.name} · ${p.detail} (${cfg.weather.lat}, ${cfg.weather.lon})`;
  showFound(null);
  commit();
}
$('setPage').addEventListener('input', (e) => {
  if (e.target.id !== 'placeQ') return;
  clearTimeout(findTimer);
  const q = e.target.value.trim();
  if (!q) return showFound(null);
  findTimer = setTimeout(async () => {
    const gen = ++findGen;
    $('placeNote').textContent = '찾는 중…';
    let list = [];
    try { list = await invoke('find_place', { query: q }); } catch {}
    if (gen !== findGen || !setOpen) return;
    $('placeNote').textContent = '목록에서 고르면 바뀝니다.';
    showFound(list, q);
  }, 350);
});
$('setPage').addEventListener('pointerdown', (e) => {         // blur 보다 먼저 고른다
  const b = e.target.closest('#found button');
  if (b) { e.preventDefault(); pickPlace($('found').list[+b.dataset.i]); }
});
$('setPage').addEventListener('keydown', (e) => {
  if (e.target.id !== 'placeQ') return;
  if (e.key === 'Enter') { const l = $('found')?.list; if (l?.length && !$('found').hidden) pickPlace(l[0]); e.preventDefault(); }
});
$('setPage').addEventListener('focusout', (e) => {          // 고르지 않고 나가면 원래 이름으로
  if (e.target.id !== 'placeQ') return;
  setTimeout(() => { if (setOpen && document.activeElement?.id !== 'placeQ') { e.target.value = cfg.weather.name; showFound(null); } }, 150);
});

// 저장은 잠깐 모아서 한 번에. 저장된 뒤 바뀐 것만 위젯에 반영한다
let saved = null;
function commit() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

async function save() {
  clearTimeout(saveTimer);
  const next = structuredClone(cfg);
  next.picks = next.picks.filter((p) => p.url);           // 주소 없는 줄은 저장하지 않는다
  if (JSON.stringify(next) === JSON.stringify(saved)) return;
  const prev = saved;
  try {
    await invoke('save_config', { cfg: next });
  } catch (err) {
    $('saved').textContent = `저장 못 함: ${err}`;
    $('saved').classList.add('show');
    return;
  }
  saved = next;
  $('saved').textContent = '저장됨';
  $('saved').classList.add('show');
  setTimeout(() => $('saved').classList.remove('show'), 1400);
  applyConfig(prev, next);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function applyConfig(prev, next) {
  if (prev.theme !== next.theme) {
    pinnedTheme = next.theme;
    if (next.theme) document.documentElement.dataset.theme = next.theme;   // 고르면 바로 그 테마로
    tellWall();
    requestAnimationFrame(fitWindow);                     // 테마마다 무대 폭이 달라 창을 다시 맞춘다 (안 맞추면 잘린다)
  }
  if (prev.name !== next.name || prev.worklog !== next.worklog || prev.projects_dir !== next.projects_dir || prev.theme !== next.theme) {
    lastToday = '';
    refresh();
  }
  if (prev.wall !== next.wall) invoke(next.wall ? 'start_wall' : 'stop_wall').then(() => next.wall && tellWall()).catch(() => {});
  if (!same(prev.news, next.news)) refreshNews();
  if (!same(prev.weather, next.weather)) refreshWeather();
  if (!same(prev.picks, next.picks)) setupPins();          // 다음에 펼칠 때 새 피드로
  if (!same(prev.gallery, next.gallery)) window.__TAURI__.event?.emit('gallery-room', next.gallery);   // 배경과 글씨가 같이 받는다
}

// --- 열기·닫기: 알약이 그 자리에서 판이 된다 --------------------------------------------

async function openSettings() {
  if (setOpen || welcoming || stage.classList.contains('hidden')) return;
  cfg = await invoke('get_config');
  cfg.gallery = ROOM.pick(cfg.gallery);
  saved = structuredClone(cfg);
  if (expanded || stage.classList.contains('peeking') || stage.classList.contains('dragging')) { resetSheet(); emptySheet(); }
  setOpen = true;
  stage.classList.add('setting');
  await place(Math.max(openW(), settingsWidth()), Math.max(openHeight(), settingsHeight()));
  await wait(30);
  moreOpen = false;
  renderSettings();
  $('setPage').scrollTop = 0;
  // 알약 자리·모양에서 시작한다 (알약이 판 밖에 있으면 판 오른쪽 위 모서리에서)
  sheet.classList.remove('on', 'settled');
  sheet.hidden = false;
  const r = sheet.getBoundingClientRect();
  const g = gear.getBoundingClientRect();
  const gl = Math.min(Math.max(g.left, r.left), r.right - g.width), gt = Math.min(Math.max(g.top, r.top), r.bottom - g.height);
  sheet.style.setProperty('--btn-bg', getComputedStyle(gear).backgroundColor);
  sheet.style.setProperty('--from', `inset(${gt - r.top}px ${r.right - gl - g.width}px ${r.bottom - gt - g.height}px ${gl - r.left}px round ${g.height / 2}px)`);
  void sheet.offsetWidth;
  await frame();
  if (!setOpen) return;
  sheet.classList.add('on');
  setTimeout(() => { if (setOpen) sheet.classList.add('settled'); }, 650);
}

function closeSettings(now = false) {
  if (!setOpen) return;
  setOpen = false;
  save();
  document.activeElement?.blur?.();
  // 그림자를 거두고 잘라 내기를 되살린 다음에 줄여야 알약 쪽으로 이어서 줄어든다
  sheet.classList.remove('settled');
  void sheet.offsetWidth;
  sheet.classList.remove('on');
  stage.classList.remove('setting');
  if (now) { sheet.hidden = true; return fitWindow(); }
  setTimeout(() => { if (!setOpen) { sheet.hidden = true; if (!window.afterSettings?.()) fitWindow(); } }, 450);   // 배경만 쓰는 테마는 다시 숨는다
}

gear.addEventListener('click', openSettings);
$('setClose').addEventListener('click', () => closeSettings());
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSettings(); });

// 설정 창. app.js 다음에 읽는다 (invoke·$·stage·refresh 같은 것을 같이 쓴다).
// 바꾸는 즉시 config.json 에 저장하고 위젯에 반영한다. 다시 켤 필요가 없다.
const gear = $('gear');
const sheet = $('settings');
let cfg = null;
let setOpen = false;
let saveTimer;

// 창 높이: 위 여백 24 + 판 높이 + 그림자 여유 (판이 패널 위로 16px 올라가 있다)
function settingsHeight() {
  return setOpen ? 24 - 16 + parseFloat(getComputedStyle(sheet).getPropertyValue('--set-h')) + 48 : 0;
}

const TABS = [['general', '일반'], ['theme', '테마'], ['news', '뉴스'], ['pins', '핀 보드'], ['weather', '날씨'], ['files', '파일']];
const THEME_NAMES = [['glass', '밝은 유리'], ['orchard', 'Orchard'], ['neoc', 'NEO C'], ['spectrum', 'Spectrum'], ['aurora', 'Aurora'], ['riso', 'Riso'],
  ['atomic', 'Atomic'], ['groovy', 'Groovy 70s'], ['synthwave', 'Synthwave'], ['win95', 'Windows 95'], ['film', "Film '67"], ['livery', 'Livery 121'], ['court', 'Court']];

// --- 그리기 -------------------------------------------------------------------

const text = (k, v, attrs = '') => `<input type="text" data-k="${k}" value="${esc(v ?? '')}" spellcheck="false" ${attrs}>`;
const field = (label, input, hint = '') => `<div class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</div>`;

const PAGES = {
  general: () => field('이름', text('name', cfg.name), '인사말에 나옵니다.')
    + `<div class="switch-row"><button class="switch" role="switch" data-toggle="wall" aria-checked="${cfg.wall}" aria-label="아이콘 뒤 배경"></button>`
    + '<div><b>아이콘 뒤 테마 배경</b><small class="note">끄면 Windows 배경 화면이 그대로 보입니다.</small></div></div>',
  theme: () => field('테마', `<div class="themes">${
    [['', '잠금 풀 때마다 바꾸기', 'cycle'], ...THEME_NAMES.map(([k, n]) => [k, n, k])].map(([k, n, c]) =>
      `<button class="tcard t-${c}" role="radio" data-theme-pick="${k}" aria-checked="${(cfg.theme || '') === k}"><i></i>${n}</button>`).join('')
  }</div>`, '하나를 고르면 그 테마로 고정합니다. 맨 앞을 고르면 잠금을 풀 때마다 다음 테마로 넘어갑니다.'),
  news: () => `<div class="feeds news-rows">${cfg.news.map((n, i) =>
    field(`${i + 1}번 칸`, `<div class="row">${text(`news.${i}.label`, n.label, 'placeholder="이름"')}${text(`news.${i}.query`, n.query, 'placeholder="검색어"')}</div>`)).join('')}</div>`
    + '<small class="note">Google 뉴스 검색어를 씁니다. <code>@world</code> 는 세계 주요 기사, <code>when:7d</code> 는 최근 7일, <code>site:</code> 는 사이트 지정.</small>',
  pins: () => field('디자인 피드', `<div class="feeds">${cfg.picks.map((p, i) =>
    `<div class="row">${text(`picks.${i}.source`, p.source, 'placeholder="이름"')}${text(`picks.${i}.url`, p.url, 'placeholder="RSS 주소"')}`
    + `<button class="mini del" data-del="${i}" aria-label="지우기">✕</button></div>`).join('')}</div>`,
  '펼친 영역의 핀 보드가 이 RSS 피드들의 기사 사진으로 채워집니다.')
    + '<div><button class="mini" data-add>+ 피드 추가</button></div>',
  weather: () => field('지역 이름', text('weather.name', cfg.weather.name))
    + field('위도 · 경도', `<div class="row latlon"><input type="number" step="0.001" data-k="weather.lat" value="${cfg.weather.lat}">`
      + `<input type="number" step="0.001" data-k="weather.lon" value="${cfg.weather.lon}"></div>`, '지도 앱에서 그 자리를 길게 누르면 나오는 숫자 두 개입니다.'),
  files: () => field('WORKLOG 파일', text('worklog', cfg.worklog), '맨 위 기록의 "다음에 할 것" 을 할 일로 보여줍니다.')
    + field('프로젝트 폴더', text('projects_dir', cfg.projects_dir), '이 폴더 안 각 프로젝트의 README 3번째 줄을 상태로 읽습니다.'),
};

let tab = 'general';
function renderSettings() {
  $('setNav').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}" aria-selected="${k === tab}">${n}</button>`).join('');
  $('setPage').innerHTML = PAGES[tab]();
}

$('setNav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  renderSettings();
});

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
    commit();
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
  }
  if (prev.name !== next.name || prev.worklog !== next.worklog || prev.projects_dir !== next.projects_dir || prev.theme !== next.theme) {
    lastToday = '';
    refresh();
  }
  if (prev.wall !== next.wall) invoke(next.wall ? 'start_wall' : 'stop_wall').then(() => next.wall && tellWall()).catch(() => {});
  if (!same(prev.news, next.news)) refreshNews();
  if (!same(prev.weather, next.weather)) refreshWeather();
  if (!same(prev.picks, next.picks)) setupPins();          // 다음에 펼칠 때 새 피드로
}

// --- 열기·닫기: 알약이 그 자리에서 판이 된다 --------------------------------------------

async function openSettings() {
  if (setOpen || welcoming || stage.classList.contains('hidden')) return;
  cfg = await invoke('get_config');
  saved = structuredClone(cfg);
  if (expanded || stage.classList.contains('peeking') || stage.classList.contains('dragging')) { resetSheet(); emptySheet(); }
  setOpen = true;
  stage.classList.add('setting');
  await place(openW(), Math.max(openHeight(), settingsHeight()));
  await wait(30);
  tab = 'general';
  renderSettings();
  // 알약 자리·모양에서 시작한다
  sheet.classList.remove('on', 'settled');
  sheet.hidden = false;
  const r = sheet.getBoundingClientRect();
  const g = gear.getBoundingClientRect();
  sheet.style.setProperty('--btn-bg', getComputedStyle(gear).backgroundColor);
  sheet.style.setProperty('--from', `inset(${g.top - r.top}px ${r.right - g.right}px ${r.bottom - g.bottom}px ${g.left - r.left}px round ${g.height / 2}px)`);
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
  setTimeout(() => { if (!setOpen) { sheet.hidden = true; fitWindow(); } }, 450);
}

gear.addEventListener('click', openSettings);
$('setClose').addEventListener('click', () => closeSettings());
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSettings(); });

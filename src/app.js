const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const more = $('more');

// 열린 창 너비: 무대 너비 + 그림자 여유. 좌우 탭이 있는 테마는 무대가 더 넓다.
// Gallery 는 둘레 액자에 누를 곳이 있어서 그 자리까지 덮는다 (gallery-frames.js)
const framesSize = () => window.galleryFramesSize?.() || [0, 0];
const openW = () => Math.max(stage.offsetWidth + 60, framesSize()[0]);
const HIDDEN = [440, 64];         // 숨었을 때 창 크기: 알약이 내려올 자리만

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// **굵게** 와 `코드` 만 해석한다
const md = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const pad = (n) => String(n).padStart(2, '0');

// --- 인사말 -----------------------------------------------------------------

const POOL = {
  morning: ['Good Morning', 'Rise and shine', 'Welcome back', 'Hello again'],
  afternoon: ['Good Afternoon', 'Welcome back', 'Hello again', 'Nice to see you'],
  evening: ['Good Evening', 'Welcome back', 'Hello again', 'Nice to see you'],
  night: ['Still up', 'Good Evening', 'Welcome back', 'Late night'],
};
const partOfDay = (h) => (h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening');

// 켤 때마다 다음 인사말로 넘어간다 (순서는 브라우저 저장소에 기억, 없으면 첫 번째)
function nextGreeting() {
  const list = POOL[partOfDay(new Date().getHours())];
  let i = 0;
  try { i = Number(localStorage.getItem('greet-i') || 0); localStorage.setItem('greet-i', i + 1); } catch {}
  return list[i % list.length];
}

// --- 그리기: 기본 패널 --------------------------------------------------------

const CHECK = '<span class="box"><svg viewBox="0 0 14 14"><path d="M2.5 7.5l3 3 6-7"/></svg></span>';

const KINDS = [['wait', '배송 대기'], ['active', '진행 중'], ['plan', '계획 중'], ['paused', '중단'], ['done', '완료됨']];
let pinnedTheme = null;
let lastToday = '';

function render(t) {
  // 1분마다 다시 받지만, 바뀐 게 없으면 목록을 새로 만들지 않는다 (스크롤 위치·체크 모션 유지)
  const key = JSON.stringify(t);
  if (key === lastToday) return;
  lastToday = key;
  $('name').textContent = t.name;
  pinnedTheme = t.theme || null;

  const todos = $('todos');
  todos.innerHTML = '';
  // 여러 프로젝트가 섞여 있으면 프로젝트 이름으로 묶는다
  const groups = new Set(t.todos.map((x) => x.project)).size > 1;
  let last;
  for (const item of t.todos) {
    if (groups && item.project !== last) {
      const g = document.createElement('li');
      g.className = 'group';
      g.textContent = item.project || '기타';
      todos.append(g);
      last = item.project;
    }
    const li = document.createElement('li');
    li.className = item.done ? 'done' : '';
    li.dataset.id = item.id;
    li.innerHTML = `${CHECK}<span class="t">${md(item.text)}</span>`;
    li.addEventListener('pointerdown', () => {
      item.done = !item.done;
      li.classList.toggle('done', item.done);
      invoke('set_check', { id: item.id, done: item.done, date: item.date, project: item.project, text: item.text });
      lastToday = '';
      summary(t);
    });
    todos.append(li);
  }
  if (!t.todos.length) todos.innerHTML = '<div class="empty">WORKLOG 에 "다음에 할 것" 이 없습니다.</div>';
  scrollFade(todos);

  const projects = $('projects');
  projects.innerHTML = t.projects.map((p) => `<li>${esc(p.name)} <span class="s ${p.kind}">${esc(p.label)}</span></li>`).join('');
  scrollFade(projects);

  // 상태별 개수 막대 (테마에 따라 보여준다)
  const n = Object.fromEntries(KINDS.map(([k]) => [k, t.projects.filter((p) => p.kind === k).length]));
  const max = Math.max(1, ...Object.values(n));
  $('stats').innerHTML = KINDS.map(([k, label]) =>
    `<div class="bar ${k}" style="--h:${n[k] / max}"><b>${n[k]}</b><i></i><span>${label}</span></div>`).join('');

  summary(t);
  // 판 없이 그리는 테마(court-lines.js)가 같은 할 일 객체를 받아 간다. 늦게 읽히는 스크립트는 todayData 를 본다
  window.todayData = t;
  document.dispatchEvent(new CustomEvent('today', { detail: t }));
}

// 목록이 넘치면 끝을 흐리게 해서 스크롤된다는 걸 알린다
function scrollFade(list) {
  const fade = () => list.classList.toggle('fade', list.scrollTop + list.clientHeight < list.scrollHeight - 4);
  list.onscroll = fade;
  requestAnimationFrame(fade);
}

function summary(t) {
  const left = t.todos.filter((x) => !x.done).length;
  $('left').textContent = left;
  $('countNum').textContent = left;
  $('doneNum').textContent = t.todos.length - left;
  $('progressFill').style.width = t.todos.length ? `${(1 - left / t.todos.length) * 100}%` : '0%';
  $('headline').innerHTML = !t.todos.length ? '오늘은<br>정해진 일이 없어요.'
    : left ? `오늘 할 일<br>${left}가지가 남았어요.` : '다 끝냈어요.<br>잘하셨어요.';
}

let lastMinute = '';
function tick() {
  const d = new Date();
  const minute = `${d.getHours()}:${d.getMinutes()}`;
  if (minute === lastMinute) return;
  lastMinute = minute;
  $('clock').innerHTML = `<span class="h">${pad(d.getHours())}</span><span class="c">:</span><span class="m">${pad(d.getMinutes())}</span>`;
  $('date').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
  $('greet').textContent = { morning: 'Good Morning', afternoon: 'Good Afternoon', evening: 'Good Evening', night: 'Good Evening' }[partOfDay(d.getHours())];
}

// --- 날씨 -------------------------------------------------------------------

const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11.1 3.5 3.5 0 0 0 7 18z';
const CLOUD_UP = 'M7 14h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 7.1 3.5 3.5 0 0 0 7 14z';
const ICON = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z"/>',
  partly: '<path d="M8 2.5v1.2M3.2 7.5H2M4.6 4.1l.8.8M12.2 4.1l-.8.8"/><path d="M5.4 10.6A3.3 3.3 0 1 1 11 7.2"/><path d="M9 20h8.5a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.6 13.4 3.3 3.3 0 0 0 9 20z"/>',
  cloud: `<path d="${CLOUD}"/>`,
  rain: `<path d="${CLOUD_UP}"/><path d="M9 17.5l-1 2.5M13 17.5l-1 2.5M17 17.5l-1 2.5"/>`,
  snow: `<path d="${CLOUD_UP}"/><path d="M8 18.5h.01M12 20h.01M16 18.5h.01" stroke-width="2.6"/>`,
  storm: `<path d="${CLOUD_UP}"/><path d="M12.5 15l-2 3h3l-2 3.5"/>`,
  fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
};

// WMO 날씨 코드 → 아이콘·말 (영어)
function sky(code, isDay) {
  if (code === 0) return [isDay ? 'sun' : 'moon', 'Clear'];
  if (code <= 2) return [isDay ? 'partly' : 'cloud', 'Partly cloudy'];
  if (code === 3) return ['cloud', 'Cloudy'];
  if (code === 45 || code === 48) return ['fog', 'Fog'];
  if (code >= 51 && code <= 57) return ['rain', 'Drizzle'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', 'Rain'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow'];
  if (code >= 95) return ['storm', 'Thunderstorm'];
  return ['cloud', 'Cloudy'];
}

function renderWeather(w) {
  const box = $('weather');
  box.hidden = !w;
  if (!w) return;
  const [icon, word] = sky(w.code, w.is_day);
  box.innerHTML = `<svg viewBox="0 0 24 24">${ICON[icon]}</svg>`
    + `<span class="temp">${Math.round(w.temp)}°</span>`
    + `<span class="desc">${word}<br><span class="hl">${Math.round(w.high)}° / ${Math.round(w.low)}°</span></span>`;
}

// --- 그리기: 확장 영역 ---------------------------------------------------------

function renderNews(items) {
  const box = $('news');
  box.innerHTML = items.map((n, i) => `<a href="#" class="tile" data-i="${i}">`
    + `<em>${esc(n.label)}${n.source ? ' · ' + esc(n.source) : ''}</em><span>${esc(n.title)}</span></a>`).join('');
  box.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    invoke('open_link', { link: items[a.dataset.i].link });
  }));
  fitWindow();
}

// --- 핀 보드: 가구·제품을 이미지 중심으로, 스크롤하면 다음 쪽을 계속 붙인다 --------------

const PIN_COLS = 4;
const PIN_MAX = 2000;                           // 화면 밖 사진은 내려놓으므로 많이 쌓아도 메모리는 일정하다
let pinCols = [];
let pinPage = 0;
let pinBusy = false;
let pinGen = 0;                                  // 비울 때마다 1 씩: 비우기 전에 시작한 받기 결과는 버린다
const pinSeen = new Set();

// 앱 안에서는 큰 사진을 줄여 주는 주소(thumb.localhost)로 받는다. 일반 브라우저 미리보기에선 원래 주소
const thumb = (url) => (window.__MOCK__ ? url : `http://thumb.localhost/?u=${encodeURIComponent(url)}`);

function setupPins() {
  pinGen++;
  pinWatch.disconnect();
  pinBusy = false;
  const box = $('pins');
  box.innerHTML = '';
  pinCols = Array.from({ length: PIN_COLS }, () => {
    const c = document.createElement('div');
    c.className = 'col';
    box.append(c);
    return c;
  });
  pinPage = 0;
  pinSeen.clear();
}

// 화면 밖 사진 내려놓기: 보이는 곳에서 1.5화면 넘게 멀어진 핀은 사진(디코딩된 비트맵)을 떼어
// 메모리를 돌려준다. 자리 높이는 그대로라 스크롤이 튀지 않고, 다시 가까워지면 캐시에서 바로 붙인다
const pinWatch = new IntersectionObserver((entries) => {
  for (const { target: a, isIntersecting } of entries) {
    const ph = a.querySelector('.ph');
    const img = ph.querySelector('img');
    if (isIntersecting && !img) {
      const back = new Image();
      back.decoding = 'async';
      back.referrerPolicy = 'no-referrer';
      back.src = thumb(a.dataset.src);
      ph.append(back);
    } else if (!isIntersecting && img) {
      img.remove();
    }
  }
}, { root: more, rootMargin: '150% 0px' });

// 자리 먼저(스켈레톤): 이미지가 들어갈 자리와 글 두 줄을 회색으로 그려 두고 빛이 지나가게 한다.
// 이미지가 오면 그 자리 높이를 실제 비율로 부드럽게 맞추고 사진을 보여준다
const GUESS = [4 / 3, 1, 3 / 4, 5 / 4, 2 / 3];   // 비율을 모를 때 자리 모양 (세로/가로)
let guessI = 0;

function skeleton() {
  const a = document.createElement('a');
  a.href = '#';
  a.className = 'pin skeleton';
  a.innerHTML = `<span class="ph" style="aspect-ratio:${GUESS[guessI++ % GUESS.length]}"></span>`
    + '<span class="cap"><em></em><b></b></span>';
  pinCols.reduce((m, c) => (c.offsetHeight < m.offsetHeight ? c : m)).append(a);
  return a;
}

function fillPin(a, p) {
  return new Promise((res) => {
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { a.remove(); res(); };
    img.onload = () => {
      if (!img.naturalWidth) { a.remove(); return res(); }
      const ph = a.querySelector('.ph');
      const from = ph.offsetHeight;
      const to = ph.offsetWidth * img.naturalHeight / img.naturalWidth;
      img.width = img.naturalWidth;
      img.height = img.naturalHeight;
      // 자리 높이를 실제 비율로 옮긴 뒤 사진을 보여준다
      ph.style.aspectRatio = 'auto';
      ph.style.height = `${from}px`;
      requestAnimationFrame(() => { ph.style.height = `${to}px`; });
      ph.append(img);
      a.querySelector('.cap').innerHTML = `<em>${esc(p.source)}</em><b>${esc(p.title)}</b>`;
      a.classList.remove('skeleton');
      a.dataset.src = p.image;
      pinWatch.observe(a);
      a.addEventListener('click', (e) => { e.preventDefault(); invoke('open_link', { link: p.link }); });
      res();
    };
    img.src = thumb(p.image);
  });
}

async function loadPins() {
  if (pinBusy || pinSeen.size >= PIN_MAX) return;
  pinBusy = true;
  const gen = pinGen;
  const pending = Array.from({ length: 8 }, skeleton);   // 목록을 받는 동안에도 자리를 먼저 보여준다
  fitWindow();
  let items = [];
  try { items = await invoke('pins', { page: pinPage + 1 }); } catch {}
  if (gen !== pinGen) return;                    // 받는 사이 접혀서 보드를 비웠다
  if (items.length) pinPage++;
  items = items.filter((p) => !pinSeen.has(p.link) && pinSeen.add(p.link));
  const cards = items.map((_, k) => pending[k] || skeleton());
  pending.slice(items.length).forEach((a) => a.remove());    // 못 받았으면 남은 자리를 치운다
  fitWindow();
  await Promise.all(items.map((p, k) => fillPin(cards[k], p)));
  if (gen === pinGen) pinBusy = false;
}

const totop = $('totop');
// 맨 위에 '닿은 때'. 스크롤 관성으로 올라와 닿자마자 접히지 않게, 닿고 잠시 뒤부터만 당기기를 받는다
let atTopSince = 0;
more.addEventListener('scroll', () => {
  atTopSince = more.scrollTop <= 0 ? atTopSince || performance.now() : 0;
  if (more.scrollTop + more.clientHeight > more.scrollHeight - 900) loadPins();
  totop.classList.toggle('show', more.scrollTop > 600);   // 한 화면쯤 내려가면 맨 위로 버튼
}, { passive: true });
totop.addEventListener('click', () => more.scrollTo({ top: 0, behavior: 'smooth' }));

// --- 창 크기 ----------------------------------------------------------------

let expanded = false;
let busy = false;

// 위 여백 24 + 패널 + 손잡이 32 + 그림자 32 (+ 펼쳤으면 확장 영역)
const openHeight = () => Math.max(24 + $('wrap').offsetHeight + 32 + 32, framesSize()[1]);
// 확장 영역은 화면 높이 안에서 스크롤된다
const moreMax = () => Math.max(240, screen.height - openHeight() - 40);
const fullHeight = () => {
  more.style.setProperty('--more-max', `${moreMax()}px`);
  return openHeight() + more.offsetHeight;
};
const place = (width, height) => invoke('place', { width, height });

function fitWindow() {
  if (stage.classList.contains('hidden')) return;
  const h = expanded || stage.classList.contains('peeking') || stage.classList.contains('dragging') ? fullHeight() : openHeight();
  place(Math.max(openW(), window.settingsWidth?.() || 0), Math.max(h, window.settingsHeight?.() || 0));   // 설정 창이 열려 있으면 그 크기까지
}

// --- 열기·숨기기·펼치기 ---------------------------------------------------------

async function open() {
  await place(openW(), openHeight());
  await wait(30);                               // 창이 커진 다음 그려야 잘리지 않는다
  stage.classList.remove('hidden');
  tellWall();
}

// 아이콘 뒤 배경 창에 테마·장면(Finestra 의 창)과 패널 상태를 알린다 (패널이 숨으면 배경에 시계가 나온다)
const tellWall = () => window.__TAURI__.event?.emit('wall-state', {
  theme: document.documentElement.dataset.theme, scene: document.documentElement.dataset.scene || null,
  open: !stage.classList.contains('hidden') || welcoming,
});
window.__TAURI__.event?.listen('wall-ready', tellWall);

// 설정 손잡이: 화면 오른쪽 위 구석의 작은 창(corner.html). 어느 테마든, 위젯이 숨어 있어도 여기서 설정을 연다.
// 처음에는 배경 창을 만든 뒤에 만든다 (창 둘을 한꺼번에 만들면 가끔 시작하지 못했다)
const BARE = ['gallery', 'court'];             // 판 없이 배경 위에 직접 그리는 테마
// 위젯 없이 배경과 시계만 쓰는 테마 (README '앞으로 테마 만드는 원칙'). 평소엔 창을 거의 없애고, 설정을 열 때만 키운다
const WALL_ONLY = ['frost', 'loggia', 'cielo'];
const wallOnly = () => WALL_ONLY.includes(document.documentElement.dataset.theme);
// 설정을 닫은 뒤 settings.js 가 부른다: 배경만 쓰는 테마면 다시 숨고 true (창 크기는 hide 가 정한다)
window.afterSettings = () => {
  if (!wallOnly() || stage.classList.contains('hidden')) return false;
  hide();
  return true;
};
let cornerOn = false;
function tellCorner() {
  if (cornerOn) return;
  cornerOn = true;
  invoke('corner', { show: true }).catch(() => { cornerOn = false; });
}
window.__TAURI__.event?.listen('open-settings', async () => {
  if (stage.classList.contains('setting')) return window.closeSettings?.();   // 열려 있으면 다시 눌러 닫는다
  if (stage.classList.contains('hidden')) { await open(); await wait(450); }
  window.openSettings?.();
});

// 확장 영역을 접힌 상태로 되돌린다 (숨기기·접기·잠금 해제 인사가 같이 쓴다)
function resetSheet() {
  expanded = false; peeking = false; drag = 0;
  stage.classList.remove('expanded', 'settled', 'peeking', 'dragging');
  more.style.removeProperty('--reveal');
  $('grabber').setAttribute('aria-label', '더 보기');
}

// 들어가는 모션이 끝난 뒤 확장 영역을 비우고 창을 줄인다. 핀 보드를 비워 메모리를 돌려준다 (다시 펼치면 첫 쪽부터)
function emptySheet() {
  more.hidden = true;
  more.scrollTop = 0;
  totop.classList.remove('show');
  if (pinPage || pinBusy) setupPins();
}

async function hide() {
  window.closeSettings?.(true);
  resetSheet();
  stage.classList.add('hidden');
  tellWall();
  await wait(450);
  if (!stage.classList.contains('hidden')) return;
  emptySheet();
  // Gallery·Court 는 숨어도 배경의 글씨 자리를 눌러 다시 여므로 창 크기를 그대로 둔다.
  // 배경만 쓰는 테마는 다시 열 손잡이도 없으니 창을 거의 없앤다 (투명한 창이 바탕화면 아이콘을 가리지 않게)
  await place(...(BARE.includes(document.documentElement.dataset.theme) ? [openW(), openHeight()] : wallOnly() ? [1, 1] : HIDDEN));
}

// 버튼으로 펼치기: 창을 먼저 늘리고 끝까지 펼친다
async function expand() {
  if (expanded || busy || stage.classList.contains('hidden')) return;
  busy = true;
  await makeRoom();
  await wait(30); await frame();
  commitExpand();
}

async function collapse() {
  if (!expanded || busy) return;
  busy = true;
  resetSheet();
  await wait(450);
  if (!expanded) {
    emptySheet();
    await place(openW(), openHeight());
  }
  busy = false;
}

$('tuck').addEventListener('click', hide);
$('reveal').addEventListener('click', open);
$('grabber').addEventListener('click', () => (expanded ? collapse() : expand()));

// --- 위로 당겨 접기 (Apple HIG·Material 의 시트 닫기처럼) --------------------------
// 맨 위에서 위로 더 굴리면 펼친 영역의 '안쪽 내용'(뉴스·핀)만 저항을 받으며 끌려 내려오고 (판은 제자리),
// 기준을 넘긴 채 멈추면 접힌다.
// 기준 전에 멈추면 제자리로 돌아간다. 스크롤 관성으로 맨 위에 닿은 직후 0.4초는 당기기로 치지 않는다
const PULL_SETTLE = 400;                         // ms: 맨 위에 닿고 이만큼 지나야 당기기 시작
const PULL_ARM = 220;                            // px: 이만큼 당기면 '놓으면 접힘'
let pull = 0;
let pullTimer;
// 멀리 당길수록 덜 따라온다. d 는 끌려 내려오는 최대 거리(px): 기준(220)에서 약 45px, 아무리 당겨도 80px 안
const rubber = (x, d = 80, c = 0.55) => (x * d * c) / (d + c * x);

function pullBy(dy) {
  pull = Math.max(0, pull + dy);
  more.classList.add('pulling');
  more.style.setProperty('--pull', `${rubber(pull)}px`);
  more.style.setProperty('--pullp', Math.min(1, pull / PULL_ARM));   // '접기' 글자 진하기
  stage.classList.toggle('armed', pull >= PULL_ARM);
  clearTimeout(pullTimer);
  pullTimer = setTimeout(releasePull, 180);      // 휠이 멈추면 '놓은' 것으로 본다
}

function releasePull() {
  const go = pull >= PULL_ARM;
  pull = 0;
  stage.classList.remove('armed');
  more.classList.remove('pulling');
  more.style.setProperty('--pull', '0px');       // 제자리로 (스프링 곡선은 CSS 전환)
  more.style.setProperty('--pullp', 0);
  if (go) collapse();
}

// 열린 창에서 아래로 굴리면 펼친다. 할 일 목록 안에서는 목록이 먼저 스크롤된다
stage.addEventListener('wheel', (e) => {
  if (stage.classList.contains('setting')) return;   // 설정 창 안에서는 그 안만 스크롤한다
  // 펼친 영역 안: 그 안을 스크롤하고, 맨 위에 멈춘 뒤 위로 더 당길 때만 접기로 간다
  if (expanded && e.target.closest('#more')) {
    const atTop = more.scrollTop <= 0;
    if (e.deltaY < 0 && atTop && (pull > 0 || performance.now() - atTopSince > PULL_SETTLE)) pullBy(-e.deltaY);
    else if (e.deltaY > 0 && pull > 0) pullBy(-e.deltaY);   // 당기다 반대로 굴리면 되돌린다
    return;
  }
  const list = e.target.closest('#todos, #projects');
  if (list && list.scrollHeight > list.clientHeight) {
    const atEnd = e.deltaY > 0 ? list.scrollTop + list.clientHeight >= list.scrollHeight - 2 : list.scrollTop <= 0;
    if (!atEnd) return;
  }
  if (e.deltaY > 0 || drag > 0) dragOut(e.deltaY);
}, { passive: true });

// --- 휠로 끌어내 펼치기 + 손잡이에 올리면 살짝 보여주기 ------------------------------
// 위로 당겨 접기의 거울: 아래로 굴린 만큼 확장 영역이 위에서부터 드러나고(멀수록 덜 따라옴),
// 기준을 넘긴 채 멈추면 끝까지 펼쳐지고, 덜 굴렸으면 들어간다. 도중에 위로 굴리면 되돌아간다
const OPEN_ARM = 160;                            // px: 이만큼 굴리고 멈추면 펼친다
const PEEK = 64;                                 // px: 손잡이에 머물렀을 때 드러나는 높이 (아래 36px 는 흐려진다)
const PEEK_DWELL = 350;                          // ms: 이만큼 머물러야 보여준다 (지나가는 마우스에는 반응하지 않음)
let peekTimer;
let drag = 0;
let dragTimer;
let peeking = false;
const setReveal = (px) => more.style.setProperty('--reveal', `${px}px`);

// 창을 먼저 늘려 둔다 (확장 영역이 들어갈 자리). 이미 늘렸으면 그대로
async function makeRoom() {
  more.hidden = false;
  await place(openW(), fullHeight());
}

function dragOut(dy) {
  if (expanded || busy || welcoming || stage.classList.contains('hidden') || stage.classList.contains('setting')) return;
  if (!stage.classList.contains('dragging')) {
    stage.classList.add('dragging');
    makeRoom();
  }
  drag = Math.max(0, drag + dy);
  setReveal(Math.max(peeking ? PEEK : 0, rubber(drag, 300, 1)));
  clearTimeout(dragTimer);
  dragTimer = setTimeout(releaseDrag, 180);      // 휠이 멈추면 '놓은' 것으로 본다
}

function releaseDrag() {
  const go = drag >= OPEN_ARM;
  drag = 0;
  stage.classList.remove('dragging');
  if (go) return commitExpand();
  setReveal(peeking ? PEEK : 0);
  if (!peeking) settleClosed();
}

// 끝까지 펼친다 (창은 이미 늘어나 있다: 끌기·살짝 보여주기·버튼 모두 여기로)
function commitExpand() {
  expanded = true; busy = true;
  stage.classList.add('expanded');
  stage.classList.remove('peeking', 'dragging');
  more.style.removeProperty('--reveal');
  $('grabber').setAttribute('aria-label', '접기');
  setTimeout(() => { busy = false; if (expanded) stage.classList.add('settled'); }, 600);
  if (!pinPage) loadPins();
  fitWindow();
}

// 들어가는 모션이 끝난 뒤 창을 줄인다 (그사이 다시 끌거나 올렸으면 그대로)
async function settleClosed() {
  await wait(450);
  if (expanded || peeking || stage.classList.contains('dragging') || stage.classList.contains('hidden')) return;
  stage.classList.remove('peeking');
  emptySheet();
  // 그사이 설정 창이 열렸으면 창 크기는 설정 창이 정한다 (여기서 줄이면 설정 창 아래가 잘린다:
  // 손잡이 줄에 올렸다가 0.65초 안에 설정을 누를 때)
  if (!stage.classList.contains('setting')) await place(openW(), openHeight());
}

// 손잡이 줄이나 드러난 부분 위에 있는 동안 살짝 보여준다
const peekZone = [document.querySelector('.handle-row'), more];
peekZone.forEach((el) => {
  el.addEventListener('mouseenter', () => {
    if (expanded || welcoming || stage.classList.contains('hidden') || stage.classList.contains('setting')) return;
    peeking = true;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(peek, stage.classList.contains('peeking') ? 0 : PEEK_DWELL);
  });
  el.addEventListener('mouseleave', () => {
    peeking = false;
    clearTimeout(peekTimer);
    setTimeout(() => {
      if (peeking || expanded || stage.classList.contains('dragging')) return;
      setReveal(0);
      stage.classList.remove('peeking');
      settleClosed();
    }, 200);                                     // 손잡이에서 드러난 부분으로 옮겨 가는 사이엔 닫지 않는다
  });
});

async function peek() {
  if (!peeking || expanded || welcoming || stage.classList.contains('hidden')) return;
  await makeRoom();
  if (!peeking || expanded) return;
  stage.classList.add('peeking');
  if (!stage.classList.contains('dragging')) setReveal(PEEK);
}
// 드러난 부분을 누르면 펼친다 (안의 링크로 가지 않는다)
more.addEventListener('click', (e) => {
  if (expanded) return;
  e.preventDefault(); e.stopPropagation();
  commitExpand();
}, true);

// --- 테마 -------------------------------------------------------------------

// 잠금을 풀 때마다 다음 테마로. 주소에 ?theme=이름 을 붙이면 그 테마로 고정 (미리보기용)
// Finestra 는 창 테마 묶음이다. 설정에서 고른 창(looks.finestra.pick) 하나, 또는 돌아가며 (잠금을 풀 때마다 다음 창).
//   Frost·Loggia 는 그 테마 그대로, Cielo·Bianca·Ocra·Marina 는 cielo 테마의 장면이다 (배경 창에 wall-state 의 scene 으로 알린다)
const THEMES = ['livery', 'court', 'gallery', 'viola', 'finestra'];
const WINDOWS = ['cielo', 'bianca', 'ocra', 'marina', 'frost', 'loggia'];
const OLD_WINDOW = ['frost', 'loggia', 'cielo'];           // 묶기 전에 설정에 고정해 둔 이름도 그대로 쓴다
const windowTheme = (w) => (w === 'frost' || w === 'loggia' ? w : 'cielo');
function nextWindow(looks) {
  const pick = looks?.finestra?.pick;
  if (WINDOWS.includes(pick)) return pick;
  let i = 0;
  try { i = Number(localStorage.getItem('window-i') || 0); localStorage.setItem('window-i', i + 1); } catch {}
  return WINDOWS[i % WINDOWS.length];
}
// 테마 이름 → 실제로 그릴 테마와 장면
function resolveTheme(t, looks) {
  if (t === 'finestra') { const w = nextWindow(looks); return { theme: windowTheme(w), scene: w }; }
  return { theme: t, scene: OLD_WINDOW.includes(t) ? t : null };
}
function setTheme({ theme, scene }) {
  const r = document.documentElement;
  r.dataset.theme = theme;
  if (scene) r.dataset.scene = scene; else delete r.dataset.scene;
}
function nextTheme(looks) {
  const fixed = new URLSearchParams(location.search).get('theme') || pinnedTheme;
  if (fixed && (THEMES.includes(fixed) || OLD_WINDOW.includes(fixed))) return resolveTheme(fixed, looks);   // 지운 테마 이름이 설정에 남아 있으면 무시하고 순환
  let i = 0;
  try { i = Number(localStorage.getItem('theme-i') || 0); localStorage.setItem('theme-i', i + 1); } catch {}
  return resolveTheme(THEMES[i % THEMES.length], looks);
}

// --- 처음 켤 때 인사 ----------------------------------------------------------

async function intro(name, delay) {
  const box = $('intro');
  const g = nextGreeting();
  $('introGreet').textContent = `${g},`;
  // 한 글자씩 나눠 둔다 (테마에 따라 글자 타일로 보여준다)
  const nm = g === 'Still up' ? `${name}?` : name;
  $('introName').innerHTML = [...nm].map((c, i) => `<span class="ch" style="--k:${i}">${esc(c)}</span>`).join('');
  $('introSub').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  await place(screen.width, screen.height);     // 화면 전체를 비우고 가운데에
  await wait(30);
  box.hidden = false;
  // 창이 커지고 글꼴이 읽혀 실제로 화면에 그려진 뒤에 시작해야 올라오는 게 보인다.
  // 잠금을 풀 때는 윈도우의 잠금 화면이 걷히는 동안 기다린다
  await document.fonts.ready;
  await wait(delay);
  await frame(); await frame();
  box.classList.add('in');
  await wait(2200);
  box.classList.add('out');
  await wait(650);
  box.hidden = true;
  box.className = 'intro';
}

// --- 시작 -------------------------------------------------------------------

async function refresh() { render(await invoke('today')); }
async function refreshNews() {
  let items = [];
  try { items = await invoke('news'); } catch {}
  renderNews(items);
  if (!items.length) setTimeout(refreshNews, 60_000);   // 로그인 직후엔 네트워크가 아직 없을 수 있다
}
async function refreshWeather() {
  let w = null;
  try { w = await invoke('weather'); } catch {}
  renderWeather(w);
  if (!w) setTimeout(refreshWeather, 60_000);
}
// 테마 글꼴을 미리 읽어 둔다. 처음 쓰는 글꼴로 테마가 바뀌면 그 순간 글자가 잠깐 사라졌다 나타난다 (font-display: block)
['Archivo Wide', 'Plex Mono', 'Anton', 'Instrument Serif']
  .forEach((f) => document.fonts.load(`700 16px "${f}"`).catch(() => {}));
tick();
setInterval(tick, 10_000);
setInterval(refresh, 60_000);                   // WORKLOG·README 가 바뀌면 1분 안에 반영
setInterval(refreshNews, 30 * 60_000);
setInterval(refreshWeather, 30 * 60_000);
refreshWeather();
refreshNews();
setupPins();
// 켤 때와 잠금을 풀 때: 화면 가운데 인사 → 위에서 패널이 내려온다
let welcoming = false;
async function welcome(delay = 300) {
  if (welcoming) return;
  welcoming = true;
  window.closeSettings?.(true);
  resetSheet();
  stage.classList.add('hidden');
  emptySheet();
  const cfg = await invoke('get_config').catch(() => null);
  setTheme(nextTheme(cfg?.looks));              // 패널이 숨어 있을 때 바꾼다 (Finestra 는 설정에서 고른 창)
  tellWall();                                   // 배경도 같은 테마로. 인사 중에는 시계를 띄우지 않는다
  refresh();                                    // 자리를 비운 사이 바뀐 WORKLOG 반영
  if (cfg?.greet !== false) await intro($('name').textContent, delay);   // 설정에서 인사를 끄면 위젯만 내려온다
  if (wallOnly()) await place(1, 1);            // 배경만 쓰는 테마: 인사 뒤에 위젯을 내리지 않는다
  else await open();
  welcoming = false;
  if (wallOnly()) tellWall();
  invoke('start_wall').catch(() => {}).finally(tellCorner);   // 아이콘 뒤 배경은 위젯이 자리 잡은 뒤에 (이미 있으면 그대로), 구석 손잡이는 그 뒤에
}

window.__TAURI__.event?.listen('unlock', () => welcome(900));

// 인터넷이 다시 연결되면 바로 새로 받는다 (켤 때 끊겨 있었어도 시간·할 일은 그대로 보인다)
window.addEventListener('online', () => { refreshNews(); refreshWeather(); if (expanded && !pinPage) loadPins(); });

refresh().then(() => welcome());

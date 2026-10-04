const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const more = $('more');

const OPEN_W = 1180;              // 패널 1120 + 그림자 여유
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

function render(t) {
  $('name').textContent = t.name;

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
    li.innerHTML = `${CHECK}<span class="t">${md(item.text)}</span>`;
    li.addEventListener('pointerdown', () => {
      item.done = !item.done;
      li.classList.toggle('done', item.done);
      invoke('set_check', { id: item.id, done: item.done, date: item.date, project: item.project, text: item.text });
      summary(t);
    });
    todos.append(li);
  }
  if (!t.todos.length) todos.innerHTML = '<div class="empty">WORKLOG 에 "다음에 할 것" 이 없습니다.</div>';
  scrollFade(todos);

  const projects = $('projects');
  projects.innerHTML = t.projects.map((p) => `<li>${esc(p.name)} <span class="s ${p.kind}">${esc(p.label)}</span></li>`).join('');
  scrollFade(projects);

  summary(t);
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
  $('headline').innerHTML = !t.todos.length ? '오늘은<br>정해진 일이 없어요.'
    : left ? `오늘 할 일<br>${left}가지가 남았어요.` : '다 끝냈어요.<br>잘하셨어요.';
}

function tick() {
  const d = new Date();
  $('clock').innerHTML = `${pad(d.getHours())}<span>:</span>${pad(d.getMinutes())}`;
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

// WMO 날씨 코드 → 아이콘·말
function sky(code, isDay) {
  if (code === 0) return [isDay ? 'sun' : 'moon', '맑음'];
  if (code <= 2) return [isDay ? 'partly' : 'cloud', '구름 조금'];
  if (code === 3) return ['cloud', '흐림'];
  if (code === 45 || code === 48) return ['fog', '안개'];
  if (code >= 51 && code <= 57) return ['rain', '이슬비'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', '비'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', '눈'];
  if (code >= 95) return ['storm', '뇌우'];
  return ['cloud', '흐림'];
}

let lastWeather = null;

// 인사 아랫줄: 날짜 · 날씨 (날씨를 아직 못 받았으면 날짜만, 받는 대로 채운다)
function introSub() {
  const date = esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }));
  const w = lastWeather && sky(lastWeather.code, lastWeather.is_day);
  $('introSub').innerHTML = date + (w ? `<span class="dot">·</span><svg viewBox="0 0 24 24">${ICON[w[0]]}</svg>${Math.round(lastWeather.temp)}°` : '');
}

function renderWeather(w) {
  if (w) lastWeather = w;
  if (w && !$('intro').hidden) introSub();
  const box = $('weather');
  box.hidden = !w;
  if (!w) return;
  const [icon, word] = sky(w.code, w.is_day);
  box.innerHTML = `<svg viewBox="0 0 24 24">${ICON[icon]}</svg>`
    + `<span class="temp">${Math.round(w.temp)}°</span>`
    + `<span class="desc">${word}<br>${Math.round(w.high)}° / ${Math.round(w.low)}°</span>`;
}

// --- 그리기: 확장 영역 ---------------------------------------------------------

function linkTiles(box, items) {
  box.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    invoke('open_link', { link: items[a.dataset.i].link });
  }));
}

function renderPicks(items) {
  const box = $('picks');
  box.innerHTML = items.map((p, i) => `<a href="#" class="tile pick" data-i="${i}">`
    + '<span class="img"></span>'
    + `<span class="txt"><em>${esc(p.source)}</em><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p></span></a>`).join('');
  // 주소에 이미 % 인코딩이 들어 있을 수 있어 문자열을 다시 만지지 않고 그대로 넣는다
  box.querySelectorAll('.img').forEach((el, i) => { el.style.backgroundImage = `url("${items[i].image.replace(/"/g, '%22')}")`; });
  linkTiles(box, items);
  fitWindow();
}

function renderNews(items) {
  const box = $('news');
  box.innerHTML = items.map((n, i) => `<a href="#" class="tile" data-i="${i}">`
    + `<em>${esc(n.label)}${n.source ? ' · ' + esc(n.source) : ''}</em><span>${esc(n.title)}</span></a>`).join('');
  linkTiles(box, items);
  fitWindow();
}

// --- 창 크기 ----------------------------------------------------------------

let expanded = false;
let busy = false;

// 위 여백 24 + 패널 + 손잡이 32 + 그림자 32 (+ 펼쳤으면 확장 영역)
const openHeight = () => 24 + $('wrap').offsetHeight + 32 + 32;
const fullHeight = () => openHeight() + more.offsetHeight;
const place = (width, height) => invoke('place', { width, height });

function fitWindow() {
  if (stage.classList.contains('hidden')) return;
  place(OPEN_W, expanded ? fullHeight() : openHeight());
}

// --- 열기·숨기기·펼치기 ---------------------------------------------------------

async function open() {
  await place(OPEN_W, openHeight());
  await wait(30);                               // 창이 커진 다음 그려야 잘리지 않는다
  stage.classList.remove('hidden');
}

async function hide() {
  expanded = false;
  stage.classList.remove('expanded');
  stage.classList.add('hidden');
  await wait(450);                              // 들어가는 모션이 끝난 뒤 창을 줄인다
  if (stage.classList.contains('hidden')) {
    more.hidden = true;
    await place(...HIDDEN);
  }
}

async function expand() {
  if (expanded || busy || stage.classList.contains('hidden')) return;
  busy = true; expanded = true;
  more.hidden = false;
  await place(OPEN_W, fullHeight());            // 창을 먼저 늘리고
  await wait(30); await frame();
  stage.classList.add('expanded');              // 그다음 위에서 아래로 펼친다
  setTimeout(() => { busy = false; }, 450);
}

async function collapse() {
  if (!expanded || busy) return;
  busy = true; expanded = false;
  stage.classList.remove('expanded');
  await wait(450);                              // 접히는 모션이 끝난 뒤 창을 줄인다
  if (!expanded) {
    more.hidden = true;
    await place(OPEN_W, openHeight());
  }
  busy = false;
}

$('tuck').addEventListener('click', hide);
$('reveal').addEventListener('click', open);
$('grabber').addEventListener('click', () => (expanded ? collapse() : expand()));

// 열린 창에서 아래로 굴리면 펼치고, 위로 굴리면 접는다. 할 일 목록 안에서는 목록이 먼저 스크롤된다
stage.addEventListener('wheel', (e) => {
  const list = e.target.closest('#todos, #projects');
  if (list && list.scrollHeight > list.clientHeight) {
    const atEnd = e.deltaY > 0 ? list.scrollTop + list.clientHeight >= list.scrollHeight - 2 : list.scrollTop <= 0;
    if (!atEnd) return;
  }
  if (e.deltaY > 0) expand(); else if (e.deltaY < 0) collapse();
}, { passive: true });

// --- 처음 켤 때 인사 ----------------------------------------------------------

async function intro(name) {
  const box = $('intro');
  const g = nextGreeting();
  await Promise.race([weatherReady, wait(700)]);   // 켤 때는 날씨를 잠깐 기다려 본다
  const title = g === 'Still up' ? `Still up, ${name}?` : `${g}, ${name}`;
  $('introTitle').innerHTML = title.split(' ').map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join('');
  introSub();
  await place(screen.width, screen.height);     // 화면 전체를 비우고 가운데에
  await wait(30);
  box.hidden = false;
  await frame();
  box.classList.add('in');
  await wait(2600);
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
async function refreshPicks() {
  let items = [];
  try { items = await invoke('picks'); } catch {}
  renderPicks(items);
  if (!items.length) setTimeout(refreshPicks, 60_000);
}

tick();
setInterval(tick, 10_000);
setInterval(refresh, 60_000);                   // WORKLOG·README 가 바뀌면 1분 안에 반영
setInterval(refreshNews, 30 * 60_000);
setInterval(refreshWeather, 30 * 60_000);
setInterval(refreshPicks, 60 * 60_000);
const weatherReady = refreshWeather();
refreshNews();
refreshPicks();
// 켤 때와 잠금을 풀 때: 화면 가운데 인사 → 위에서 패널이 내려온다
let welcoming = false;
async function welcome() {
  if (welcoming) return;
  welcoming = true;
  expanded = false;
  stage.classList.remove('expanded');
  stage.classList.add('hidden');
  more.hidden = true;
  refresh();                                    // 자리를 비운 사이 바뀐 WORKLOG 반영
  await intro($('name').textContent);
  await open();
  welcoming = false;
}

window.__TAURI__.event?.listen('unlock', welcome);

// 인터넷이 다시 연결되면 바로 새로 받는다 (켤 때 끊겨 있었어도 시간·할 일은 그대로 보인다)
window.addEventListener('online', () => { refreshNews(); refreshWeather(); refreshPicks(); });

refresh().then(welcome);

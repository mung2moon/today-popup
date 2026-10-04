const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
const stage = $('stage');

const OPEN_W = 1180;              // 패널 1120 + 그림자 여유
const HIDDEN = [440, 64];         // 숨었을 때 창 크기: 알약이 내려올 자리만
const SHOW_PROJECTS = 8;

// --- 그리기 ----------------------------------------------------------------

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// **굵게** 와 `코드` 만 해석한다
const md = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

const CHECK = '<span class="box"><svg viewBox="0 0 14 14"><path d="M2.5 7.5l3 3 6-7"/></svg></span>';

function render(t) {
  $('name').textContent = t.name;

  const todos = $('todos');
  todos.innerHTML = '';
  for (const item of t.todos) {
    const li = document.createElement('li');
    li.className = item.done ? 'done' : '';
    li.innerHTML = `${CHECK}<span class="t">${md(item.text)}</span>`;
    li.addEventListener('pointerdown', () => {
      item.done = !item.done;
      li.classList.toggle('done', item.done);
      invoke('set_check', { id: item.id, done: item.done });
      summary(t);
    });
    todos.append(li);
  }
  const fade = () => todos.classList.toggle('more', todos.scrollTop + todos.clientHeight < todos.scrollHeight - 4);
  todos.onscroll = fade;
  requestAnimationFrame(fade);
  if (!t.todos.length) todos.innerHTML = '<div class="empty">WORKLOG 에 "다음에 할 것" 이 없습니다.</div>';

  // 기록 날짜와 며칠 전인지. 일주일 넘게 묵었으면 빨갛게
  const age = $('age');
  if (t.date) {
    const d = new Date(t.date.slice(0, 10) + 'T00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((today - d) / 864e5);
    const ago = days === 0 ? '오늘' : days === 1 ? '어제' : `${days}일 전`;
    age.textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 기록 · ${ago}`;
    age.classList.toggle('stale', days >= 7);
  } else {
    age.textContent = 'WORKLOG 없음';
  }

  $('pcount').textContent = `${t.projects.length}개`;
  $('projects').innerHTML = t.projects.slice(0, SHOW_PROJECTS)
    .map((p) => `<li>${esc(p.name)} <span class="s ${p.kind}">${esc(p.label)}</span></li>`).join('');

  summary(t);
}

function summary(t) {
  const left = t.todos.filter((x) => !x.done).length;
  $('left').textContent = left;
  $('headline').innerHTML = !t.todos.length ? '오늘은<br>정해진 일이 없어요.'
    : left ? `오늘 할 일<br>${left}가지가 남았어요.` : '다 끝냈어요.<br>잘하셨어요.';
}

const pad = (n) => String(n).padStart(2, '0');
function tick() {
  const d = new Date();
  $('clock').innerHTML = `${pad(d.getHours())}<span>:</span>${pad(d.getMinutes())}`;
  $('date').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
  const h = d.getHours();
  $('greet').textContent = h < 5 || h >= 18 ? 'Good Evening' : h < 12 ? 'Good Morning' : 'Good Afternoon';
}

// 뉴스: 칸마다 한 건. 하나도 못 받으면(오프라인) 띠를 숨긴다
function renderNews(items) {
  const box = $('news');
  box.hidden = !items.length;
  box.innerHTML = `<div class="label">오늘의 뉴스<small>30분마다 새로</small></div>`
    + items.map((n, i) => `<a href="#" data-i="${i}"><em>${esc(n.label)}${n.source ? ' · ' + esc(n.source) : ''}</em>${esc(n.title)}</a>`).join('');
  box.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    invoke('open_link', { link: items[a.dataset.i].link });
  }));
  if (!stage.classList.contains('hidden')) invoke('place', { width: OPEN_W, height: openHeight() });
}

async function refreshNews() {
  let items = [];
  try { items = await invoke('news'); } catch {}
  renderNews(items);
  if (!items.length) setTimeout(refreshNews, 60_000);   // 로그인 직후엔 네트워크가 아직 없을 수 있다
}

// --- 열기·숨기기 -------------------------------------------------------------

const openHeight = () => $('wrap').offsetHeight + 18 + 50; // 위 여백 + 그림자·숨기기 버튼
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open() {
  await invoke('place', { width: OPEN_W, height: openHeight() });
  await wait(30);                               // 창이 커진 다음 그려야 잘리지 않는다
  stage.classList.remove('hidden');
}

async function hide() {
  stage.classList.add('hidden');
  await wait(450);                              // 들어가는 모션이 끝난 뒤 창을 줄인다
  if (stage.classList.contains('hidden')) await invoke('place', { width: HIDDEN[0], height: HIDDEN[1] });
}

$('tuck').addEventListener('click', hide);
$('reveal').addEventListener('click', open);

// --- 시작 -------------------------------------------------------------------

async function refresh() { render(await invoke('today')); }

tick();
setInterval(tick, 10_000);
setInterval(refresh, 60_000);                   // WORKLOG·README 가 바뀌면 1분 안에 반영
setInterval(refreshNews, 30 * 60_000);
refresh().then(() => setTimeout(open, 400));    // 켜질 때 위에서 내려온다
refreshNews();

// 좌우 작은 탭. app.js 다음에 읽는다.
// 왼쪽: 프로젝트 칸. 탭이 있는 테마에서는 판 안의 프로젝트 카드를 왼쪽 탭으로 옮기고, 아니면 제자리로 돌려놓는다
const leftWing = document.querySelector('.wing.left');
const projectsCard = document.querySelector('.card.projects');
const panelEl = document.querySelector('.panel');
function placeProjects() {
  const wings = getComputedStyle(leftWing).display !== 'none';
  if (wings && projectsCard.parentElement !== leftWing) leftWing.prepend(projectsCard);
  else if (!wings && projectsCard.parentElement !== panelEl) panelEl.append(projectsCard);
}
// 테마가 바뀔 때마다 (켤 때·잠금 해제·설정에서 고를 때 모두 data-theme 이 바뀐다)
new MutationObserver(placeProjects).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
placeProjects();

// 오른쪽: 지금 재생 중인 음악. 탭이 보이는 테마이고 패널이 열려 있을 때만 2초마다 묻는다.
const music = $('music');
let muKey = '';
let muThumb = false;    // 이 곡의 커버를 받았나. 크롬은 제목을 먼저, 커버를 조금 뒤에 알려서 받을 때까지 다시 묻는다
let mu = null;          // 마지막으로 받은 재생 정보
let muAt = 0;           // 받은 시각 (재생 중이면 그 뒤로 흐른 시간만큼 진행 막대를 민다)

const PLAY = 'M8 5l11 7-11 7z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';
const wingsShown = () => getComputedStyle(music).display !== 'none' && !stage.classList.contains('hidden');

async function pollMusic() {
  if (!wingsShown()) return;
  let np = null;
  try { np = await invoke('now_playing', { have: muThumb ? muKey : '' }); } catch {}
  mu = np; muAt = performance.now();
  music.classList.toggle('idle', !np);
  if (!np) {
    muKey = ''; muThumb = false;
    setTitle('Nothing playing');
    $('muArtist').textContent = '';
    $('muApp').textContent = '';
    $('muArt').style.backgroundImage = '';
    $('muArt').classList.add('empty');
    $('muBar').style.width = '0';
    return;
  }
  if (np.key !== muKey || (np.thumb && !muThumb)) {
    if (np.key !== muKey) {
      setTitle(np.title);
      $('muArtist').textContent = np.artist;
      $('muApp').textContent = np.app;
    }
    muKey = np.key; muThumb = !!np.thumb;
    $('muArt').style.backgroundImage = np.thumb ? `url("${np.thumb}")` : '';
    $('muArt').classList.toggle('empty', !np.thumb);
  }
  $('muIcon').setAttribute('d', np.playing ? PAUSE : PLAY);
  drawBar();
}

// 제목이 칸보다 길면 흘러가게: 제목 뒤에 간격(48px)과 같은 제목을 하나 더 붙이고, 제목 하나+간격만큼 왼쪽으로 민다.
// 다 밀린 자리가 처음 모습과 같아서 끊김 없이 다시 시작한다 (처음에서 멈춤 18%, 초당 30px)
function setTitle(text) {
  const span = $('muTitle');
  const box = span.parentElement;
  span.textContent = text;
  box.classList.remove('roll');
  requestAnimationFrame(() => {
    const w = span.scrollWidth;
    if (w - box.clientWidth <= 2) return;
    span.innerHTML = `${esc(text)}<i></i>${esc(text)}`;
    const dist = w + 48;
    box.style.setProperty('--d', `${-dist}px`);
    box.style.setProperty('--t', `${dist / 30 / .82}s`);
    box.classList.add('roll');
  });
}

function drawBar() {
  if (!mu || !mu.duration) { $('muBar').style.width = '0'; return; }
  const pos = mu.position + (mu.playing ? (performance.now() - muAt) / 1000 : 0);
  $('muBar').style.width = `${Math.min(100, (pos / mu.duration) * 100)}%`;
}

music.querySelector('.mu-ctl').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'toggle' && mu) {      // 누르자마자 아이콘부터 바꾼다 (응답을 기다리지 않는다)
    mu.playing = !mu.playing;
    $('muIcon').setAttribute('d', mu.playing ? PAUSE : PLAY);
  }
  await invoke('media_control', { action: b.dataset.act }).catch(() => {});
  setTimeout(pollMusic, 400);
});

setInterval(pollMusic, 2000);
setInterval(() => { if (mu?.playing && wingsShown()) drawBar(); }, 1000);
pollMusic();

// 숨기기·설정 버튼: 판 위쪽 가장자리에 왔을 때만 보인다. 설정은 그중 오른쪽 구석에서만
const wrapEl = $('wrap');
const gearEl = $('gear');
wrapEl.addEventListener('mousemove', (e) => {
  const r = wrapEl.getBoundingClientRect();
  const top = e.clientY - r.top < 48;
  const g = gearEl.getBoundingClientRect();
  wrapEl.classList.toggle('near-top', top);
  wrapEl.classList.toggle('near-gear', top && Math.abs(e.clientX - (g.left + g.width / 2)) < 90);
});
wrapEl.addEventListener('mouseleave', () => wrapEl.classList.remove('near-top', 'near-gear'));


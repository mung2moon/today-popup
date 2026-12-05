// 설정 창. app.js 다음에 읽는다 (invoke·$·stage·refresh·THEMES 같은 것을 같이 쓴다).
// 맨 위 공통 칸에는 테마와 처음 인사 둘만 둔다 (테마는 둥근 네모 타일 줄, 인사는 아이콘·이름·큰 스위치 한 줄).
// 그 아래 '○○ 꾸미기'에서 고른 테마에만 있는 기능을 바꾸고, 거의 안 바꾸는 것은 맨 아래 '더 보기'에 접어 둔다.
// 바꾸는 즉시 config.json 에 저장하고 위젯·배경에 반영한다. 다시 켤 필요가 없다.
const gear = $('gear');
const sheet = $('settings');
document.body.appendChild(sheet);   // 무대(가운데 정렬로 옮겨 놓은 상자) 밖으로: 서랍은 창 오른쪽에 붙는다
let cfg = null;
let setOpen = false;
let saveTimer;

// 창 크기: 설정은 화면 오른쪽에서 나오는 서랍 (폭 560 + 여백, 높이는 작업 표시줄 위까지). 가운데 벽이 가려지지 않아 바뀌는 것을 보며 고른다
const SET_W = 560, SET_GAP = 16;
function settingsWidth() { return setOpen ? SET_W + 2 * SET_GAP : 0; }
function settingsHeight() { return setOpen ? screen.availHeight : 0; }

const THEME_NAMES = [['court', 'Court'], ['gallery', 'Gallery'], ['satellite', 'Satellite'], ['nebula', 'Nebula'], ['rain', 'Rain'], ['glass', 'Glass'], ['', '돌아가며']];
const NAME = Object.fromEntries(THEME_NAMES);
const ROOM = window.GALLERY_ROOM;
// 쓸 액자를 고르는 칸의 이름: 메트로폴리탄 미술관 소장 기록의 연대 (gallery.js 의 FRAME_DATE 와 같다). 목록은 열 때 frames.json 에서 읽는다
const FRAME_NAME = { 459507: '1680–1700', 189531: '17–18세기', 3826: '1700–1800', 3808: '1830–70', 460300: '세로 금박' };
let frameFams = [];                                        // frames.json 에 있는 액자 사진 번호 (넓힌 판은 한 번호로)

// 테마마다 고유한 기능 (config.looks.<테마>). 기본값은 받아 쓰는 쪽(wall.js·court-sun.js)의 기본값과 같다.
// Gallery 전시실은 예전부터 config.gallery 에, 펼친 영역의 뉴스·핀 보드는 config.news·picks 에 있다 ('더 보기')
const LOOK0 = {
  satellite: { bg: 'rings', craft: 'cassini', hole: 'm87', dist: 0, distR: 0, distE: 0, fps: 30, res: 'high', saver: 'off', grain: 'on' },
  court: { sun: 'real' },
  nebula: { pic: 'cliffs', motion: 'slow' },
  rain: { pic: 'city', amount: 'normal' },
  glass: { clock: '24', style: 'thick' },
};
const look = (t) => ({ ...LOOK0[t], ...(cfg.looks?.[t] || {}) });
let lookPick = null;                                       // 돌아가며 쓸 때 꾸미려고 고른 테마
function lookTheme() {
  if (THEMES.includes(cfg.theme)) return cfg.theme;
  if (lookPick) return lookPick;
  const now = document.documentElement.dataset.theme;
  return THEMES.includes(now) ? now : THEMES[0];
}
// 꾸미기 버튼이 바꾸는 테마
const lookTarget = () => lookTheme();

// --- 그리기 -------------------------------------------------------------------

const CHECK_SVG = '<svg viewBox="0 0 12 12"><path d="M2.7 6.3l2.2 2.2 4.4-4.9"/></svg>';
const CYCLE_SVG = '<svg viewBox="0 0 24 24"><path d="M18.6 9.4A7 7 0 0 0 6 7.6M5.4 14.6A7 7 0 0 0 18 16.4"/><path d="M18.9 4.6v4.9h-4.9M5.1 19.4v-4.9h4.9"/></svg>';
const GREET_SVG = '<svg viewBox="0 0 24 24"><path d="M12 4.2c4.6 0 8.3 3.1 8.3 6.9S16.6 18 12 18c-1 0-2-.15-2.9-.43L5 19.6l1.3-3.3C4.7 15 3.7 13.2 3.7 11.1c0-3.8 3.7-6.9 8.3-6.9z"/><path d="M8.9 11.7c.8.95 1.85 1.45 3.1 1.45s2.3-.5 3.1-1.45"/></svg>';

const text = (k, v, attrs = '') => `<input type="text" data-k="${k}" value="${esc(v ?? '')}" spellcheck="false" ${attrs}>`;
const lab = (label, note) => `<div class="lab"><b>${label}</b>${note ? `<small>${note}</small>` : ''}</div>`;
const row = (label, note, control, cls = '') => `<div class="srow${cls}">${lab(label, note)}${control}</div>`;
const sw = (attrs, on, label) => `<button class="switch" role="switch" ${attrs} aria-checked="${!!on}" aria-label="${label}"></button>`;
const toggle = (k, label, note) => row(label, note, sw(`data-toggle="${k}"`, cfg[k], label));
const field = (label, input, hint = '') => `<div class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</div>`;

// 알약 고르기: 고른 칸 밑으로 둥근 손잡이(::before)가 미끄러진다. 몇 번째인지는 --i
function seg(label, attr, opts, cur) {
  const i = Math.max(0, opts.findIndex(([v]) => String(v) === String(cur)));
  return `<div class="s-seg" role="radiogroup" aria-label="${label}" style="--n:${opts.length};--i:${i}">${opts.map(([v, n], j) =>
    `<button role="radio" ${attr} data-v="${v}" aria-checked="${j === i}">${n}</button>`).join('')}</div>`;
}
// 둥근 네모 타일 (첨부 이미지의 App Icon 줄): 고른 것은 굵은 테두리와 오른쪽 위 체크 동그라미. 여럿 고르는 줄은 role 이 checkbox
const tile = (cls, attrs, on, name, art = '', role = 'radio') =>
  `<button class="s-tile ${cls}" role="${role}" ${attrs} aria-checked="${on}"><span class="art"><i>${art}</i><em class="badge">${CHECK_SVG}</em></span><span class="nm">${name}</span></button>`;

// 고르는 칸 앞의 작은 견본: 벽·바닥은 실제 재질 그림, 벽 색은 조명 받은 색, 조명은 벽에 떨어진 모양
// 무늬를 셰이더가 그리는 벽(징두리·줄무늬·콘크리트·몰딩)은 미장 그림 위에 그 무늬를 작게 얹는다
const LINE = 'linear-gradient(rgba(255,255,255,.5),rgba(255,255,255,.5))';
const WALL_OVER = {
  dado: 'linear-gradient(transparent 54%, rgba(0,0,0,.6) 54% 60%, rgba(0,0,0,.38) 60%)',
  stripe: 'repeating-linear-gradient(90deg, rgba(0,0,0,.42) 0 3.5px, transparent 3.5px 7px)',
  concrete: 'radial-gradient(circle, rgba(0,0,0,.6) 1.1px, transparent 1.6px) 2px 1px / 10px 12px, linear-gradient(rgba(0,0,0,.45) 1px, transparent 1px) 0 13px / 100% 12px, linear-gradient(90deg, rgba(0,0,0,.45) 1px, transparent 1px) 14px 0 / 20px 100%',
  boiserie: `${LINE} 50% 6px / 14px 1px no-repeat, ${LINE} 50% 21px / 14px 1px no-repeat, ${LINE} 7px 50% / 1px 16px no-repeat, ${LINE} 20px 50% / 1px 16px no-repeat`,
};
function swatch(part, x) {
  if (part === 'wall' && WALL_OVER[x.id]) return `<i style="background:${WALL_OVER[x.id]}, url(textures/gallery/${x.tex}.jpg) 50% 50% / 150px"></i>`;
  if (part === 'wall' || part === 'floor') return `<i style="background-image:url(textures/gallery/${x.tex}.jpg)"></i>`;
  if (part === 'paint') return x.rgb ? `<i style="background:rgb(${x.rgb.map((v) => Math.round(255 * Math.min(1, v * 1.6) ** (1 / 2.2))).join(',')})"></i>` : `<i class="pt-custom" style="background:${cfg.gallery.hex}"></i>`;
  if (part === 'light') return `<i class="lt-${x.id}"></i>`;
  return '';
}
const roomRow = ([part, label]) => `<div class="rrow"><b>${label}</b><div class="chips c-${part}" role="radiogroup" aria-label="${label}">${ROOM[part].map((x) =>
  `<button class="chip" role="radio" data-room="${part}" data-id="${x.id}" aria-checked="${cfg.gallery[part] === x.id}">${swatch(part, x)}${x.name}</button>`).join('')}</div></div>`;
const roomRows = (list) => list.map(roomRow).join('');

// 벽 색 직접 고르기: 색상·채도·밝기 막대 (창 안에서 다 되게. 색 고르는 팝업은 바탕화면에 붙은 창에서 믿을 수 없다). 값은 #rrggbb 로 저장한다
function hexToHsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, Math.round(l * 100)];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round((h * 60 + 360) % 360), Math.round(s * 100), Math.round(l * 100)];
}
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
function hslRow() {
  const [h, s, l] = hexToHsl(cfg.gallery.hex);
  const bar = (k, name, min, max, v) => `<label class="bar b-${k}"><span>${name}</span><input type="range" min="${min}" max="${max}" value="${v}" data-hsl="${k}" aria-label="벽 색 ${name}"></label>`;
  return `<div class="rrow hsl"${cfg.gallery.paint === 'custom' ? '' : ' hidden'}><b>직접</b><div class="bars" style="--h:${h};--s:${s}%;--l:${l}%">
    ${bar('h', '색상', 0, 360, h)}${bar('s', '채도', 0, 100, s)}${bar('l', '밝기', 4, 88, l)}</div></div>`;
}
// 색온도·밝기 막대: 맨 왼쪽(0)이 자동. 색온도 막대는 그 빛의 색으로 칠한다
const tempRGB = (K) => { const c = ROOM.lamp({ light: 'spot', temp: K, level: 0 }).color, m = Math.max(...c); return `rgb(${c.map((v) => Math.round(255 * (v / m) ** (1 / 2.2))).join(',')})`; };
// 자동이 있는 막대는 맨 왼쪽 한 칸이 자동 (lo = min - step)
const SLIDE = Object.fromEntries(Object.entries({ temp: ['색온도', 'K', '조명대로'], level: ['밝기', '%', '자동'], size: ['크기', '%'], around: ['크기', '%'], board: ['판 글씨', '%'], script: ['붓글씨', '%'] })
  .map(([k, [name, unit, auto]]) => { const R = ROOM.SLIDE[k]; return [k, { name, auto, step: R.step, lo: R.auto ? R.min - R.step : R.min, hi: R.max, show: (v) => `${v}${unit}` }]; }));
const slideText = (k, v) => (v > 0 ? SLIDE[k].show(v) : SLIDE[k].auto);
function slideRow(k) {
  const S = SLIDE[k], v = +cfg.gallery[k] || 0;
  const bg = k === 'temp' ? ` style="background:linear-gradient(90deg, rgba(128,128,128,.35) 0 ${(100 * 100 / (S.hi - S.lo)).toFixed(1)}%, ${[1800, 2700, 3500, 4300, 5200, 6500].map((K) => tempRGB(K)).join(', ')})"` : '';
  return `<div class="rrow"><b>${S.name}</b><label class="bar b-${k}"><span class="sv">${slideText(k, v)}</span><input type="range" min="${S.lo}" max="${S.hi}" step="${S.step}" value="${v > 0 ? v : S.lo}" data-slide="${k}" aria-label="${S.name}"${bg}></label></div>`;
}

// 쓸 액자: 여럿 고른다 (frames 가 비어 있으면 모두). 하나는 꼭 남긴다
const framesOn = () => (cfg.gallery.frames.length ? cfg.gallery.frames.filter((f) => frameFams.includes(f)) : frameFams);
function frameChips() {
  const on = framesOn().length ? framesOn() : frameFams;
  return `<div class="rrow"><b>쓸 액자</b><div class="chips c-frames" role="group" aria-label="쓸 액자">${frameFams.map((f) =>
    `<button class="chip" role="checkbox" data-frames="${f}" aria-checked="${on.includes(f)}"><i style="background-image:url(textures/gallery/frames/${f}.webp)"></i>${FRAME_NAME[f] || f}</button>`).join('')}</div></div>`;
}
// 늘 걸어 둘 그림: 주소 줄들 (여섯까지)
function pinRows() {
  const pins = cfg.gallery.pins;
  return `<div class="feeds pins">${pins.map((u, i) =>
    `<div class="row">${text(`gallery.pins.${i}`, u, 'placeholder="https://… 또는 C:\\Users\\…\\그림.jpg"')}<button class="mini del" data-pin-del="${i}" aria-label="지우기">✕</button></div>`).join('')}</div>
    <div><button class="mini" data-pin-add${pins.length >= ROOM.PIN_MAX ? ' disabled' : ''}>+ 그림 추가</button></div>`;
}
function galleryBody() {
  return `<div class="s-card rooms">
      <div class="s-cap"><b>공간</b><small>그림이 걸린 벽 둘레의 방</small></div>
      ${roomRows([['space', '공간'], ['sky', '창밖 하늘'], ['bench', '벤치'], ['haze', '빛줄기']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>방</b><small>벽과 바닥</small></div>
      ${roomRows([['wall', '벽'], ['paint', '벽 색']])}${hslRow()}${roomRows([['floor', '바닥'], ['gloss', '바닥 반사']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>조명</b><small>창빛은 벽과 바닥에 창 그림자를 떨어뜨립니다</small></div>
      ${roomRows([['light', '조명']])}${slideRow('temp')}${slideRow('level')}${roomRows([['dim', '멈추면']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>가운데 그림</b><small>지금 듣는 곡</small></div>
      ${roomRows([['brush', '붓질']])}${slideRow('size')}${roomRows([['grain', '필름 결']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>둘레 액자</b><small>자리가 모자라면 오래된 곡부터 빠집니다</small></div>
      ${roomRows([['layout', '배치'], ['gap', '틈'], ['vary', '바꾸기']])}
      <div class="rrow"><b>다시 걸기</b><div class="chips"><button class="chip" data-reshuffle>배치 새로 짜기</button></div></div>
      ${roomRows([['salon', '지난 곡']])}${slideRow('around')}${roomRows([['todo', '할 일 판'], ['info', '재생 정보']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>글씨</b><small>할 일·재생 정보 판의 글씨와 벽 위의 붓글씨</small></div>
      ${slideRow('board')}${slideRow('script')}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>액자</b><small>고른 액자 안에서 그림 비율에 맞는 것을 겁니다</small></div>
      ${frameChips()}${roomRows([['frame', '둘레 액자']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>늘 걸어 둘 그림</b><small>${ROOM.PIN_MAX}점까지 · 지난 곡보다 먼저 걸립니다</small></div>
      <div class="pinbox">${pinRows()}</div>
      ${roomRows([['pinart', '그리기']])}
    </div>
    <small class="note">붓질의 '곡마다'는 곡 이름으로 하나를 골라 걸고, 그 밖의 것은 모든 곡을 그 붓질로 그립니다. 색온도·밝기 막대를 맨 왼쪽으로 두면 자동 — 조명마다 정해 둔 색·밝기입니다.
      늘 걸어 둘 그림은 인터넷 주소(http·https)나 이 PC 의 파일 경로를 적습니다. 인터넷 그림은 한 번 받아 일주일 동안 PC 에 둡니다.
      공간의 '벽'은 벽 한 장만 보는 처음 모습이고, 나머지는 옆벽·천장·문·창이 생깁니다 (문·창이 있으면 둘레 액자가 쓸 자리가 줄어듭니다). 창밖 하늘의 '자동'은 창빛 조명이면 그 빛에, 전등이면 지금 시각에 맞춥니다. 빛줄기는 창빛 조명에서만 보입니다.
      할 일 판·재생 정보를 '빼기'로 하면 그 자리 없이 배치를 다시 짭니다 (벽에서 Take down 으로 잠깐 내리는 것과 다릅니다).</small>`;
}

// 테마마다 고유한 기능: 테마 하나에 함수 하나 (L = 그 테마의 꾸미기 값, look(t))
function courtBody(L) {
  return `<div class="s-card">${row('해', '숫자 조형물의 그림자와 코트의 빛',
      seg('해', 'data-look="sun"', [['real', '실제 해 따라'], ['day', '늘 낮'], ['night', '늘 밤']], L.sun), ' stack')}</div>
      <small class="note">늘 낮은 밤에도 해가 떠 있고 그림자가 하루에 한 번 아침에서 저녁 쪽으로 돕니다. 늘 밤은 코트 조명만 켜집니다.</small>`;
}
function nebulaBody(L) {
  return `<div class="s-card">${row('움직임', '사진이 흐르고 다가오는 빠르기', seg('움직임', 'data-look="motion"',
      [['off', '멈춤'], ['slow', '느리게'], ['normal', '보통']], L.motion), ' stack')}</div>
      <small class="note">Webb 망원경이 찍은 용골자리 성운의 '우주 절벽' (NASA, ESA, CSA, STScI). 바탕화면이 가려지면 멈추고, 배터리로 쓸 때는 더 드물게 움직입니다.</small>`;
}
function rainBody(L) {
  return `<div class="s-card">${row('창밖', '김 서린 유리 너머로 흐리게 보이는 풍경', seg('창밖', 'data-look="pic"',
      [['city', '도시의 노을'], ['forest', '숲 골짜기'], ['sea', '바다']], L.pic), ' stack')}
      ${row('비', '창에 맺히는 빗방울의 양', seg('비', 'data-look="amount"',
      [['light', '보슬비'], ['normal', '비'], ['heavy', '폭우']], L.amount), ' stack')}</div>
      <small class="note">빗방울은 셰이더 "Heartfelt"(BigWings, CC BY-NC-SA 3.0)를 옮긴 것입니다. 사진은 Poly Haven (CC0). 바탕화면이 가려지면 멈추고, 배터리로 쓸 때는 1초에 15장만 그립니다.</small>`;
}
function glassBody(L) {
  return `<div class="s-card">${row('유리', '두껍게는 투명한 입체 유리, 얇게는 안이 흐린 유리', seg('유리', 'data-look="style"', [['thick', '두껍게'], ['thin', '얇게']], L.style))}
      ${row('시계', '유리 알약 속 시각', seg('시계', 'data-look="clock"', [['24', '24시간'], ['12', '12시간']], L.clock))}</div>
      <small class="note">커서가 유리 위를 지나가면 유리 속에서 휘어 보이고, 뒤의 물이 일렁입니다. 배경 사진은 아직 임시 무늬입니다.</small>`;
}
function satelliteBody(L) {
  // 블랙홀·거리 줄(only-bh·only-rings·only-earth)은 그 배경일 때만 보인다: 카드의 data-bg 를 보고 settings.css 가 감춘다 (배경을 고르면 아래 누름 처리에서 data-bg 를 바꾼다)
  // 중성자별은 잠시 꺼 두었다 (2026-12-02, 모양이 마음에 들지 않아서. satellite.js 의 OFF 와 함께 되살린다). 예전에 골라 둔 값이면 토성으로 보인다
  const bg = L.bg === 'neutron' ? 'rings' : L.bg;
  const dist = (key, name, far, near, cls) => row(name, key === 'dist' ? '바탕화면 위쪽 다이얼을 휠로 돌리고 클릭해도 됩니다. 0 아래로 가면 은하·은하단까지 물러납니다' : '바탕화면에서 마우스 휠로도 바꿉니다 (위로 굴리면 다가감)', `<label class="bar b-dist"><span>${far}</span><input type="range" min="${key === 'dist' ? -100 : 0}" max="100" value="${Math.round((L[key] || 0) * 100)}" data-look-range="${key}" aria-label="${name}"><span>${near}</span></label>`, ' stack ' + cls);
  return `<div class="s-card" data-bg="${bg}">${row('배경', '탐사선 뒤의 우주. 사진과 지도는 NASA 공개 자료', seg('배경', 'data-look="bg"',
      [['rings', '토성'], ['blackhole', '블랙홀'], ['earth', '지구']], bg), ' stack')}
      ${row('탐사선', 'NASA 공개 3D 모델', seg('탐사선', 'data-look="craft"',
      [['cassini', '카시니'], ['hubble', '허블'], ['voyager', '보이저'], ['webb', '제임스 웹'], ['parker', '파커'], ['iss', 'ISS'], ['none', '없음']], L.craft), ' stack')}
      ${row('블랙홀', '알려진 블랙홀마다 크기와 원반 색이 다릅니다', seg('블랙홀', 'data-look="hole"',
      [['m87', 'M87*'], ['gaia1', '가이아 BH1'], ['sgra', '궁수자리 A*'], ['cygx1', '백조자리 X-1'], ['none', '없음']], L.hole), ' stack only-bh')}
      ${dist('dist', '블랙홀과의 거리', '멀리', '가까이', 'only-bh')}
      ${dist('distR', '토성과의 거리', '토성 전체', '고리 가까이', 'only-rings')}
      ${dist('distE', '지구와의 거리', '멀리', '가까이', 'only-earth')}
      ${row('프레임', '1초에 몇 장을 그릴지. 높을수록 부드럽고 전기를 더 씁니다', seg('프레임', 'data-look="fps"',
      [[15, '15'], [30, '30'], [60, '60']], L.fps), ' stack')}
      ${row('해상도', '낮음은 가볍고 조금 흐립니다. 매우 높음은 화면 픽셀 그대로 그려 무겁습니다', seg('해상도', 'data-look="res"',
      [['low', '낮음'], ['high', '높음'], ['ultra', '매우 높음']], L.res), ' stack')}
      ${row('절전', '켜지면 15프레임·낮은 해상도로 그립니다', seg('절전', 'data-look="saver"',
      [['off', '끔'], ['battery', '배터리일 때'], ['on', '항상']], L.saver), ' stack')}
      ${row('필름 결', '옛 필름 사진처럼 화면에 자글거리는 알갱이', seg('필름 결', 'data-look="grain"', [['on', '켬'], ['off', '끔']], L.grain))}</div>
      <small class="note">고르면 뒤의 배경이 바로 바뀝니다.</small>`;
}
const LOOK_BODY = { court: courtBody, nebula: nebulaBody, rain: rainBody, glass: glassBody, gallery: () => galleryBody(), satellite: satelliteBody };
function lookBody(t) { return LOOK_BODY[t] ? LOOK_BODY[t](look(t)) : ''; }
function lookHtml() {
  const t = lookTheme();
  const pinned = THEMES.includes(cfg.theme);
  const pick = pinned ? '' : seg('꾸밀 테마', 'data-look-theme', THEMES.map((k) => [k, NAME[k]]), t);
  return `<div class="s-head"><h3>${NAME[t]} 꾸미기</h3><small>${pick ? '돌아가며 나오는 테마마다 따로' : '이 테마에만 있는 것'}</small></div>
    ${pick}<div class="s-body">${lookBody(t)}</div>`;
}
const renderLook = () => { $('lookSec').innerHTML = lookHtml(); };

function renderSettings() {
  $('setPage').innerHTML = `
    <section class="sec common">
      <div class="s-card">
        <div class="s-cap"><b>테마</b></div>
        <div class="s-tiles s-themes" role="radiogroup" aria-label="테마">${THEME_NAMES.map(([k, n]) =>
          tile(`t-${k || 'cycle'}`, `data-theme-pick="${k}"`, (cfg.theme || '') === k, n, k ? '' : CYCLE_SVG)).join('')}</div>
      </div>
      <div class="s-card">
        <div class="srow s-greet"><span class="s-icon">${GREET_SVG}</span>${lab('처음 인사', '잠금을 풀면 화면 가운데에 인사가 잠깐 나온 뒤 위젯이 내려옵니다.')}${sw('data-toggle="greet"', cfg.greet, '처음 인사')}</div>
      </div>
    </section>
    <section class="sec look" id="lookSec">${lookHtml()}</section>
    <details class="sec more-set"${moreOpen ? ' open' : ''}>
      <summary>더 보기 <small>이름 · 날씨 지역 · 할 일 파일 · 폴더 · 아이콘 뒤 배경 · 뉴스 · 핀 보드</small></summary>
      <div class="more-body">
      <div class="s-card">
        ${row('이름', '인사말에 나옵니다.', text('name', cfg.name, 'class="short"'))}
        ${toggle('wall', '아이콘 뒤 테마 배경', '끄면 Windows 배경 화면이 그대로 보입니다.')}
      </div>
      <div class="field"><span>날씨 지역</span>
        <div class="place">
          <input type="text" id="placeQ" value="${esc(cfg.weather.name)}" placeholder="도시 이름 (예: 천안, Busan, Tokyo)" spellcheck="false" autocomplete="off">
          <div class="found" id="found" hidden></div>
        </div>
        <small id="placeNote">이름을 쓰면 찾아 드립니다. 목록에서 골라야 바뀝니다.</small>
      </div>
      ${field('할 일 파일', `<div class="row with-btn">${text('worklog', cfg.worklog)}<button class="mini" data-open="worklog">열기</button></div>`,
        '할 일은 이 파일 맨 위 기록의 "다음에 할 것" 입니다. 고치면 1분 안에 위젯에 반영됩니다.')}
      ${field('프로젝트 폴더', `<div class="row with-btn">${text('projects_dir', cfg.projects_dir)}<button class="mini" data-open="projects">열기</button></div>`,
        '이 폴더 안 각 프로젝트의 README 3번째 줄을 상태로 읽습니다.')}
      <div class="s-card fields">
        ${field('뉴스 세 칸', `<div class="feeds news-rows">${cfg.news.map((n, i) =>
          `<div class="row">${text(`news.${i}.label`, n.label, 'placeholder="이름"')}${text(`news.${i}.query`, n.query, 'placeholder="검색어"')}</div>`).join('')}</div>`,
          '패널을 펼치면 나옵니다. Google 뉴스 검색어: <code>@world</code> 세계 주요 기사, <code>when:7d</code> 최근 7일, <code>site:</code> 사이트 지정.')}
        ${field('핀 보드 피드', `<div class="feeds">${cfg.picks.map((p, i) =>
          `<div class="row">${text(`picks.${i}.source`, p.source, 'placeholder="이름"')}${text(`picks.${i}.url`, p.url, 'placeholder="RSS 주소"')}`
          + `<button class="mini del" data-del="${i}" aria-label="지우기">✕</button></div>`).join('')}</div>`
          + '<div><button class="mini" data-add>+ 피드 추가</button></div>',
          '펼친 영역의 핀 보드가 이 RSS 피드들의 기사 사진으로 채워집니다.')}
      </div>
      </div>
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
// Satellite 거리 막대 (배경마다 하나: dist 블랙홀 · distR 토성 · distE 지구): 움직이는 대로 배경이 따라가고 잠깐 멈추면 저장한다
const DIST_KEYS = ['dist', 'distR', 'distE'];
$('setPage').addEventListener('input', (e) => {
  const key = e.target.dataset.lookRange;
  if (!DIST_KEYS.includes(key)) return;
  cfg.looks = { ...cfg.looks, satellite: { ...look('satellite'), [key]: +e.target.value / 100 } };
  window.__TAURI__.event?.emit('theme-look', cfg.looks);
  commit();
});
// 바탕화면 휠로 바꾼 거리 (satellite.js 가 { key, value } 로 알린다): 설정이 열려 있으면 막대를 맞추고, 닫혀 있으면 설정 파일에만 넣는다
window.__TAURI__.event?.listen('satellite-dist', async (e) => {
  const p = typeof e.payload === 'object' && e.payload ? e.payload : { key: 'dist', value: e.payload };
  const key = DIST_KEYS.includes(p.key) ? p.key : 'dist', d = Math.min(1, Math.max(key === 'dist' ? -1 : 0, +p.value || 0));   // 블랙홀만 0 아래 (은하·은하단까지 물러나기)
  if (cfg) {
    cfg.looks = { ...cfg.looks, satellite: { ...look('satellite'), [key]: d } };
    const r = $('setPage').querySelector(`[data-look-range="${key}"]`);
    if (r) r.value = Math.round(d * 100);
    commit();
    return;
  }
  const c = await invoke('get_config').catch(() => null);
  if (!c) return;
  c.looks = { ...(c.looks || {}), satellite: { ...LOOK0.satellite, ...(c.looks?.satellite || {}), [key]: d } };
  invoke('save_config', { cfg: c }).catch(() => {});
});
// Gallery 벽 색 막대: 움직이는 동안 견본을 바꾸고, 잠깐 멈추면 저장해 벽을 다시 칠한다
$('setPage').addEventListener('input', (e) => {
  const k = e.target.dataset.slide;
  if (k) {                                       // 색온도·밝기 막대: 맨 왼쪽이면 0 (자동)
    const v = +e.target.value, val = SLIDE[k].auto && v <= SLIDE[k].lo ? 0 : v;
    cfg.gallery[k] = val;
    e.target.parentElement.querySelector('.sv').textContent = slideText(k, val);
    commit();
    return;
  }
  if (!e.target.dataset.hsl) return;
  const box = e.target.closest('.bars'), [h, s, l] = ['h', 's', 'l'].map((k) => +box.querySelector(`[data-hsl="${k}"]`).value);
  cfg.gallery.hex = hslToHex(h, s, l);
  box.style.cssText = `--h:${h};--s:${s}%;--l:${l}%`;
  const sw0 = $('setPage').querySelector('.pt-custom');
  if (sw0) sw0.style.background = cfg.gallery.hex;
  commit();
});

// 고르기 묶음(타일 줄·알약) 안에서 하나만 고른 상태로. 알약은 손잡이 자리(--i)도 옮긴다
function radio(btn) {
  const box = btn.parentElement;
  box.querySelectorAll(':scope > [role="radio"]').forEach((b) => b.setAttribute('aria-checked', b === btn));
  if (box.classList.contains('s-seg')) box.style.setProperty('--i', [...box.children].indexOf(btn));
}
const val = (s) => (/^-?\d+$/.test(s) ? +s : s);

// 위젯·배경을 이 테마로 보여 준다 (돌아가며 쓸 때 꾸미려고 고른 테마. 다음 잠금 해제부터는 다시 돌아간다)
const shownOf = (t) => ({ theme: t, scene: null });
function showTheme(t) {
  const r = document.documentElement, s = shownOf(t);
  if (r.dataset.theme === s.theme && (r.dataset.scene || null) === s.scene) return;
  setTheme(s);
  tellWall();
  requestAnimationFrame(fitWindow);
  lastToday = '';
  refresh();
}

$('setPage').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.toggle) {
    cfg[t.dataset.toggle] = !cfg[t.dataset.toggle];
    t.setAttribute('aria-checked', cfg[t.dataset.toggle]);
    commit();
  } else if ('themePick' in t.dataset) {
    const k = t.dataset.themePick;
    cfg.theme = k || null;
    lookPick = null;
    radio(t);
    renderLook();
    save();                                               // 테마는 기다리지 않고 바로 바꾼다
  } else if ('lookTheme' in t.dataset) {
    lookPick = t.dataset.v;
    radio(t);
    $('lookSec').querySelector('.s-head h3').textContent = `${NAME[lookPick]} 꾸미기`;
    $('lookSec').querySelector('.s-body').innerHTML = lookBody(lookPick);
    showTheme(lookPick);
  } else if (t.dataset.look) {
    const th = lookTarget(), k = t.dataset.look, L = look(th);
    let v;
    if (t.getAttribute('role') === 'switch') { v = !L[k]; t.setAttribute('aria-checked', v); }
    else { v = val(t.dataset.v); radio(t); }
    if (k === 'bg') t.closest('.s-card')?.setAttribute('data-bg', v);   // Satellite: 블랙홀 전용 줄을 보이거나 감춘다
    cfg.looks = { ...cfg.looks, [th]: { ...L, [k]: v } };
    save();                                               // 뒤에 보이는 배경이 바로 바뀌게
  } else if (t.dataset.room) {
    cfg.gallery[t.dataset.room] = t.dataset.id;
    radio(t);
    if (t.dataset.room === 'paint') $('setPage').querySelector('.hsl').hidden = t.dataset.id !== 'custom';
    save();
  } else if (t.dataset.frames) {                          // Gallery 쓸 액자: 여럿 고른다. 하나는 꼭 남기고, 다 고르면 '모두'(빈 목록)로 적는다
    const f = t.dataset.frames;
    let on = framesOn();
    if (on.includes(f)) { if (on.length > 1) on = on.filter((x) => x !== f); } else on = frameFams.filter((x) => x === f || on.includes(x));
    cfg.gallery.frames = on.length === frameFams.length ? [] : on;
    t.parentElement.querySelectorAll('[data-frames]').forEach((b) => b.setAttribute('aria-checked', on.includes(b.dataset.frames)));
    save();
  } else if ('reshuffle' in t.dataset) {                  // Gallery 둘레 액자를 다른 배치로 (씨앗을 바꾼다)
    cfg.gallery.shuffle = (cfg.gallery.shuffle || 0) + 1;
    save();
  } else if ('pinAdd' in t.dataset) {
    if (cfg.gallery.pins.length >= ROOM.PIN_MAX) return;
    cfg.gallery.pins.push('');
    $('setPage').querySelector('.pinbox').innerHTML = pinRows();
    $('setPage').querySelector(`[data-k="gallery.pins.${cfg.gallery.pins.length - 1}"]`).focus();
  } else if (t.dataset.pinDel) {
    cfg.gallery.pins.splice(+t.dataset.pinDel, 1);
    $('setPage').querySelector('.pinbox').innerHTML = pinRows();
    commit();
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
  if (next.gallery?.pins) next.gallery.pins = next.gallery.pins.filter(Boolean);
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

// 위젯 창의 Court 빛·코트 글씨 그림자도 배경과 같은 해를 따른다 (court-sun.js)
function widgetSun(looks) {
  window.COURT_SUN = looks?.court?.sun || 'real';
  window.courtTabAt?.();
}
invoke('get_config').then((c) => widgetSun(c?.looks)).catch(() => {});

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function applyConfig(prev, next) {
  if (prev.theme !== next.theme) {
    pinnedTheme = next.theme;
    if (next.theme) setTheme(shownOf(next.theme));         // 고르면 바로 그 테마로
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
  if (!same(prev.looks, next.looks)) {                     // 테마 꾸미기: 배경 창(wall.js·court.js)이 받아 바로 다시 그린다
    window.__TAURI__.event?.emit('theme-look', next.looks);
    widgetSun(next.looks);
  }
}

// --- 열기·닫기: 알약이 그 자리에서 판이 된다 --------------------------------------------

async function openSettings() {
  if (setOpen || welcoming || stage.classList.contains('hidden')) return;
  cfg = await invoke('get_config');
  cfg.gallery = ROOM.pick(cfg.gallery);
  if (!frameFams.length) {          // Gallery 의 '쓸 액자' 칸에 보일 액자들 (사용자가 지운 액자는 나오지 않게 파일에서 읽는다)
    try { frameFams = [...new Set((await (await fetch('textures/gallery/frames.json')).json()).map((f) => String(parseInt(f.file, 10))))]; } catch {}
  }
  cfg.looks = cfg.looks && typeof cfg.looks === 'object' ? cfg.looks : {};
  lookPick = null;
  saved = structuredClone(cfg);
  if (expanded || stage.classList.contains('peeking') || stage.classList.contains('dragging')) { resetSheet(); emptySheet(); }
  setOpen = true;
  stage.classList.add('setting');
  await place(settingsWidth(), settingsHeight());
  await wait(30);
  moreOpen = false;
  renderSettings();
  $('setPage').scrollTop = 0;
  // 화면 오른쪽 밖에서 밀려 들어온다
  sheet.classList.remove('on', 'settled');
  sheet.hidden = false;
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

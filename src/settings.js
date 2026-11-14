// 설정 창. app.js 다음에 읽는다 (invoke·$·stage·refresh·THEMES 같은 것을 같이 쓴다).
// 맨 위 공통 칸에는 테마와 처음 인사 둘만 둔다 (테마는 둥근 네모 타일 줄, 인사는 아이콘·이름·큰 스위치 한 줄).
// 그 아래 '○○ 꾸미기'에서 고른 테마에만 있는 기능을 바꾸고, 거의 안 바꾸는 것은 맨 아래 '더 보기'에 접어 둔다.
// 바꾸는 즉시 config.json 에 저장하고 위젯·배경에 반영한다. 다시 켤 필요가 없다.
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

const THEME_NAMES = [['livery', 'Livery 121'], ['court', 'Court'], ['gallery', 'Gallery'], ['viola', 'Viola'], ['finestra', 'Finestra'], ['', '돌아가며']];
const NAME = Object.fromEntries(THEME_NAMES);
// Finestra: 창 테마 묶음 (app.js 의 WINDOWS·windowTheme). 고른 창은 looks.finestra.pick ('cycle' 이면 잠금을 풀 때마다 다음 창)
const WINDOW_NAMES = [['cielo', 'Cielo'], ['bianca', 'Bianca'], ['ocra', 'Ocra'], ['marina', 'Marina'], ['frost', 'Frost'], ['loggia', 'Loggia']];
const isWindow = (t) => t === 'finestra' || OLD_WINDOW.includes(t);
const ROOM = window.GALLERY_ROOM;
// 쓸 액자를 고르는 칸의 이름: 메트로폴리탄 미술관 소장 기록의 연대 (gallery.js 의 FRAME_DATE 와 같다). 목록은 열 때 frames.json 에서 읽는다
const FRAME_NAME = { 459507: '1680–1700', 189531: '17–18세기', 3826: '1700–1800', 3808: '1830–70', 460300: '세로 금박' };
let frameFams = [];                                        // frames.json 에 있는 액자 사진 번호 (넓힌 판은 한 번호로)

// 테마마다 고유한 기능 (config.looks.<테마>). 기본값은 받아 쓰는 쪽(wall.js·court-sun.js·frost.js·loggia.js·cielo.js)의 기본값과 같다.
// Gallery 전시실은 예전부터 config.gallery 에, Livery 뉴스·핀 보드는 config.news·picks 에 있다
// Cielo 의 skies 는 랜덤으로 돌릴 날씨들 (여럿 고른다. 하나면 그 날씨로 고정). 창과 하늘만 두는 테마라 꽃잎·낙엽은 없다
const CIELO_SKIES = ['clear', 'clouds', 'fog', 'rain', 'storm', 'snow', 'aurora', 'meteor', 'bow'];
const LOOK0 = {
  livery: { clock: 24, date: true },
  viola: { clock: 24, date: true },
  court: { sun: 'real' },
  frost: { photo: 'cycle', hand: 'plain', motion: true },
  loggia: { time: 'real', season: 'real', sky: 'random', pace: 'often', motion: true },
  cielo: { skies: CIELO_SKIES, time: 'real', season: 'real', pace: 'often', motion: true },
  finestra: { pick: 'cycle' },
};
const cieloSkies = (L) => { const s = (Array.isArray(L.skies) ? L.skies : CIELO_SKIES).filter((x) => CIELO_SKIES.includes(x)); return s.length ? s : CIELO_SKIES; };
const FROST_PHOTOS = [['twilight', '박명'], ['peaks', '설산'], ['coast', '해안'], ['lake', '호수'], ['valley', '골짜기']];   // frost.js PHOTOS 순서
const look = (t) => ({ ...LOOK0[t], ...(cfg.looks?.[t] || {}) });
let lookPick = null;                                       // 돌아가며 쓸 때 꾸미려고 고른 테마
function lookTheme() {
  if (THEMES.includes(cfg.theme)) return cfg.theme;
  if (OLD_WINDOW.includes(cfg.theme)) return 'finestra';   // 묶기 전에 고정해 둔 frost·loggia·cielo
  if (lookPick) return lookPick;
  const now = document.documentElement.dataset.theme;
  if (OLD_WINDOW.includes(now)) return 'finestra';
  return THEMES.includes(now) ? now : THEMES[0];
}
// Finestra 에서 고른 창. 아직 안 골랐으면 묶기 전에 고정해 둔 테마, 그것도 없으면 돌아가며
function finPick() {
  const p = cfg.looks?.finestra?.pick;
  if (p === 'cycle' || WINDOWS.includes(p)) return p;
  return OLD_WINDOW.includes(cfg.theme) ? cfg.theme : 'cycle';
}
// 지금 꾸미는 창: 고른 창, 돌아가며면 지금 보이는 창 (창 테마가 아니면 Cielo)
function finShown() {
  const p = finPick(), r = document.documentElement;
  if (p !== 'cycle') return p;
  return OLD_WINDOW.includes(r.dataset.theme) ? r.dataset.scene || r.dataset.theme : 'cielo';
}
// 꾸미기 버튼이 바꾸는 테마: Finestra 는 그 창의 테마 (Cielo·Bianca·Ocra·Marina 는 날씨 등을 같이 쓴다)
const lookTarget = () => { const t = lookTheme(); return t === 'finestra' ? windowTheme(finShown()) : t; };

// --- 그리기 -------------------------------------------------------------------

const CHECK_SVG = '<svg viewBox="0 0 12 12"><path d="M2.7 6.3l2.2 2.2 4.4-4.9"/></svg>';
const CYCLE_SVG = '<svg viewBox="0 0 24 24"><path d="M18.6 9.4A7 7 0 0 0 6 7.6M5.4 14.6A7 7 0 0 0 18 16.4"/><path d="M18.9 4.6v4.9h-4.9M5.1 19.4v-4.9h4.9"/></svg>';
const GREET_SVG = '<svg viewBox="0 0 24 24"><path d="M12 4.2c4.6 0 8.3 3.1 8.3 6.9S16.6 18 12 18c-1 0-2-.15-2.9-.43L5 19.6l1.3-3.3C4.7 15 3.7 13.2 3.7 11.1c0-3.8 3.7-6.9 8.3-6.9z"/><path d="M8.9 11.7c.8.95 1.85 1.45 3.1 1.45s2.3-.5 3.1-1.45"/></svg>';

// Loggia 날씨 타일의 그림 (무지개는 타일 바탕이 곧 그림이다)
const SKY_SVG = {
  random: CYCLE_SVG,
  clear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6"/></svg>',
  clouds: '<svg viewBox="0 0 24 24"><path d="M7.2 18a4 4 0 0 1-.5-8 5.4 5.4 0 0 1 10.4-.9A4.5 4.5 0 0 1 17 18z"/></svg>',
  fog: '<svg viewBox="0 0 24 24"><path d="M4 9c2.7-1.6 5.3-1.6 8 0s5.3 1.6 8 0M4 14c2.7-1.6 5.3-1.6 8 0s5.3 1.6 8 0M7 19c1.7-1 3.3-1 5 0s3.3 1 5 0"/></svg>',
  rain: '<svg viewBox="0 0 24 24"><path d="M7.2 14.5a3.6 3.6 0 0 1-.4-7.2 5 5 0 0 1 9.6-.8 4.1 4.1 0 0 1-.1 8z"/><path d="M8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/></svg>',
  storm: '<svg viewBox="0 0 24 24"><path d="M7.2 14.5a3.6 3.6 0 0 1-.4-7.2 5 5 0 0 1 9.6-.8 4.1 4.1 0 0 1-.1 8"/><path d="M12.8 12l-2.6 4.4h3.6L11.2 21"/></svg>',
  snow: '<svg viewBox="0 0 24 24"><path d="M12 3.5v17M4.6 7.75l14.8 8.5M19.4 7.75l-14.8 8.5M12 7l-2-2M12 7l2-2M12 17l-2 2M12 17l2 2"/></svg>',
  aurora: '<svg viewBox="0 0 24 24"><path d="M4 19c0-6 1.5-10 3.5-13M9.5 19c0-5 1-10 3-14M15 19c0-5 1-9 3.5-12"/></svg>',
  meteor: '<svg viewBox="0 0 24 24"><path d="M19.5 4.5L9 15M14 4.5L7 11.5M19.5 10l-5 5"/><circle cx="6.8" cy="17.2" r="2.2"/></svg>',
  bow: '',
  petals: '<svg viewBox="0 0 24 24"><path d="M12 5.5c3 2.4 3.6 6.4 0 9.5-3.6-3.1-3-7.1 0-9.5z"/><path d="M12 15c-3.4 2.4-6.6 1.5-8-1.7 2.3-2 5.5-1.5 8 1.7zM12 15c3.4 2.4 6.6 1.5 8-1.7-2.3-2-5.5-1.5-8 1.7z"/></svg>',
  leaves: '<svg viewBox="0 0 24 24"><path d="M5.5 18.5C5 11 9.5 6 19 5c.4 8.5-4 14-13.5 13.5z"/><path d="M5.5 18.5L14 10"/></svg>',
};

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
  if (part === 'temp') {             // 색온도: 그 빛의 색 (가장 밝은 채널을 1 로)
    if (!x.k) return '<i class="tp-auto"></i>';
    const c = ROOM.lamp({ light: 'spot', temp: x.id, level: 'normal' }).color, m = Math.max(...c);
    return `<i style="background:rgb(${c.map((v) => Math.round(255 * (v / m) ** (1 / 2.2))).join(',')})"></i>`;
  }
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
      ${roomRows([['light', '조명'], ['temp', '색온도'], ['level', '밝기'], ['dim', '멈추면']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>가운데 그림</b><small>지금 듣는 곡</small></div>
      ${roomRows([['brush', '붓질'], ['size', '크기'], ['grain', '필름 결']])}
    </div>
    <div class="s-card rooms">
      <div class="s-cap"><b>둘레 액자</b><small>자리가 모자라면 오래된 곡부터 빠집니다</small></div>
      ${roomRows([['layout', '배치'], ['gap', '틈'], ['vary', '바꾸기']])}
      <div class="rrow"><b>다시 걸기</b><div class="chips"><button class="chip" data-reshuffle>배치 새로 짜기</button></div></div>
      ${roomRows([['salon', '지난 곡'], ['around', '크기'], ['todo', '할 일 판'], ['info', '재생 정보']])}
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
    <small class="note">붓질의 '곡마다'는 곡 이름으로 하나를 골라 걸고, 그 밖의 것은 모든 곡을 그 붓질로 그립니다. 색온도의 '조명대로'는 조명마다 정해 둔 색입니다.
      늘 걸어 둘 그림은 인터넷 주소(http·https)나 이 PC 의 파일 경로를 적습니다. 인터넷 그림은 한 번 받아 일주일 동안 PC 에 둡니다.
      공간의 '벽'은 벽 한 장만 보는 처음 모습이고, 나머지는 옆벽·천장·문·창이 생깁니다 (문·창이 있으면 둘레 액자가 쓸 자리가 줄어듭니다). 창밖 하늘의 '자동'은 창빛 조명이면 그 빛에, 전등이면 지금 시각에 맞춥니다. 빛줄기는 창빛 조명에서만 보입니다.
      할 일 판·재생 정보를 '빼기'로 하면 그 자리 없이 배치를 다시 짭니다 (벽에서 Take down 으로 잠깐 내리는 것과 다릅니다).</small>`;
}

// Finestra: 창 고르기 + 그 창의 꾸미기
const finNote = (p) => (p === 'cycle' ? '잠금을 풀 때마다 다음 창' : '이 창만 나옵니다');
function finBody() {
  const p = finPick(), w = finShown();
  return `<div class="s-card">
      <div class="s-cap"><b>창</b><small>${finNote(p)}</small></div>
      <div class="s-tiles s-fin" role="radiogroup" aria-label="창">
        ${tile('f-cycle', 'data-fin="cycle"', p === 'cycle', '돌아가며', CYCLE_SVG)}
        ${WINDOW_NAMES.map(([k, n]) => tile(`f-${k}`, `data-fin="${k}"`, p === k, n)).join('')}
      </div>
    </div>
    <div class="s-sub">${lookBody(windowTheme(w))}</div>`;
}

// 테마마다 고유한 기능
function lookBody(t) {
  if (t === 'finestra') return finBody();
  const L = look(t);
  if (t === 'livery' || t === 'viola') {
    const clock = t === 'livery'
      ? row('차 뒤 시계', '패널을 닫으면 차 뒤에서 솟는 큰 시계', seg('시계', 'data-look="clock"', [[24, '24시간'], [12, '12시간']], L.clock))
      : row('벽 시계', '차 뒤 흰 벽에 인쇄된 큰 시계', seg('시계', 'data-look="clock"', [[24, '24시간'], [12, '12시간']], L.clock));
    let html = `<div class="s-card">${clock}${row('날짜', '시계 위의 요일과 날짜', sw('data-look="date"', L.date, '날짜'))}</div>`;
    if (t === 'livery') {
      html += `<div class="s-card fields">
        ${field('뉴스 세 칸', `<div class="feeds news-rows">${cfg.news.map((n, i) =>
          `<div class="row">${text(`news.${i}.label`, n.label, 'placeholder="이름"')}${text(`news.${i}.query`, n.query, 'placeholder="검색어"')}</div>`).join('')}</div>`,
          '패널을 펼치면 나옵니다. Google 뉴스 검색어: <code>@world</code> 세계 주요 기사, <code>when:7d</code> 최근 7일, <code>site:</code> 사이트 지정.')}
        ${field('핀 보드 피드', `<div class="feeds">${cfg.picks.map((p, i) =>
          `<div class="row">${text(`picks.${i}.source`, p.source, 'placeholder="이름"')}${text(`picks.${i}.url`, p.url, 'placeholder="RSS 주소"')}`
          + `<button class="mini del" data-del="${i}" aria-label="지우기">✕</button></div>`).join('')}</div>`
          + '<div><button class="mini" data-add>+ 피드 추가</button></div>',
          '펼친 영역의 핀 보드가 이 RSS 피드들의 기사 사진으로 채워집니다.')}
      </div>`;
    }
    return html;
  }
  if (t === 'court') {
    return `<div class="s-card">${row('해', '숫자 조형물의 그림자와 코트의 빛',
      seg('해', 'data-look="sun"', [['real', '실제 해 따라'], ['day', '늘 낮'], ['night', '늘 밤']], L.sun), ' stack')}</div>
      <small class="note">늘 낮은 밤에도 해가 떠 있고 그림자가 하루에 한 번 아침에서 저녁 쪽으로 돕니다. 늘 밤은 코트 조명만 켜집니다.</small>`;
  }
  if (t === 'gallery') return galleryBody();
  if (t === 'loggia') {
    const skies = [['random', '랜덤'], ...window.LOGGIA.STATES.map((s) => [s.id, s.ko])];
    return `<div class="s-card">
        <div class="s-cap"><b>날씨</b><small>랜덤: 몇 분마다 서서히 바뀝니다</small></div>
        <div class="s-tiles s-skies" role="radiogroup" aria-label="날씨">
          ${skies.map(([id, n]) => tile(`s-sky w-${id}`, `data-look="sky" data-v="${id}"`, L.sky === id, n, SKY_SVG[id])).join('')}
        </div>
        <div class="srow s-pace">${lab('바뀌는 빠르기', '가끔 15분 · 자주 4분 · 아주 자주 1분 반')}${seg('바뀌는 빠르기', 'data-look="pace"', [['slow', '가끔'], ['often', '자주'], ['fast', '아주 자주']], L.pace)}</div>
      </div>
      <div class="s-card">
        ${row('시간', '실제 시간이면 지금 시각의 해와 달을 따릅니다', seg('시간', 'data-look="time"', [['real', '실제 시간'], ['dawn', '새벽'], ['day', '낮'], ['dusk', '노을'], ['night', '밤']], L.time), ' stack')}
        ${row('계절', '해의 높이, 구름, 창밖 나무 색이 달라집니다', seg('계절', 'data-look="season"', [['real', '실제 계절'], ['spring', '봄'], ['summer', '여름'], ['autumn', '가을'], ['winter', '겨울']], L.season), ' stack')}
        ${row('움직임', '끄면 창밖이 거의 멈추고 CPU 를 덜 씁니다.', sw('data-look="motion"', L.motion, '움직임'))}
      </div>
      <small class="note">오로라·유성우를 고르면 밤이 되고, 무지개를 고르면 낮이 됩니다.</small>`;
  }
  if (t === 'cielo') {
    const s = cieloSkies(L), ko = Object.fromEntries(window.LOGGIA.STATES.map((x) => [x.id, x.ko]));
    return `<div class="s-card">
        <div class="s-cap"><b>날씨</b><small>고른 것 중에서 몇 분마다 서서히 바뀝니다. 하나만 고르면 그 날씨로 둡니다</small></div>
        <div class="s-tiles s-skies s-multi" role="group" aria-label="날씨">
          ${tile('s-sky w-random', 'data-look="skies" data-v="all"', s.length === CIELO_SKIES.length, '모두', SKY_SVG.random, 'checkbox')}
          ${CIELO_SKIES.map((id) => tile(`s-sky w-${id}`, `data-look="skies" data-v="${id}"`, s.includes(id), ko[id], SKY_SVG[id], 'checkbox')).join('')}
        </div>
        <div class="srow s-pace"${s.length < 2 ? ' hidden' : ''}>${lab('바뀌는 빠르기', '가끔 15분 · 자주 4분 · 아주 자주 1분 반')}${seg('바뀌는 빠르기', 'data-look="pace"', [['slow', '가끔'], ['often', '자주'], ['fast', '아주 자주']], L.pace)}</div>
      </div>
      <div class="s-card">
        ${row('시간', '실제 시간이면 지금 시각의 해와 달을 따릅니다', seg('시간', 'data-look="time"', [['real', '실제 시간'], ['dawn', '새벽'], ['day', '낮'], ['dusk', '노을'], ['night', '밤']], L.time), ' stack')}
        ${row('계절', '해의 높이와 철마다 잘 나오는 날씨가 달라집니다', seg('계절', 'data-look="season"', [['real', '실제 계절'], ['spring', '봄'], ['summer', '여름'], ['autumn', '가을'], ['winter', '겨울']], L.season), ' stack')}
        ${row('움직임', '끄면 하늘이 거의 멈추고 CPU 를 덜 씁니다.', sw('data-look="motion"', L.motion, '움직임'))}
      </div>
      <small class="note">철이 아닌 날씨(여름의 눈 같은 것)도 골라 두면 가끔 나옵니다. 오로라·유성우만 고르면 밤이 되고, 무지개만 고르면 낮이 됩니다.</small>`;
  }
  // frost
  return `<div class="s-card">
      <div class="s-cap"><b>창밖 사진</b><small>돌아가며: 잠금을 풀 때마다 다음 사진</small></div>
      <div class="s-tiles" role="radiogroup" aria-label="창밖 사진">
        ${tile('s-ph s-ph-cycle', 'data-look="photo" data-v="cycle"', L.photo === 'cycle', '돌아가며', CYCLE_SVG)}
        ${FROST_PHOTOS.map(([f, n], i) => tile('s-ph', `data-look="photo" data-v="${i}" style="--img:url(wallpapers/frost-${f}-thumb.jpg)"`, String(L.photo) === String(i), n)).join('')}
      </div>
    </div>
    <div class="s-card">
      ${row('글씨체', '유리에 손가락으로 쓰는 시각', seg('글씨체', 'data-look="hand"', [['plain', '반듯하게'], ['wobbly', '삐뚤빼뚤']], L.hand))}
      ${row('별과 오로라 움직임', '끄면 창밖이 멈추고 CPU 를 덜 씁니다.', sw('data-look="motion"', L.motion, '별과 오로라 움직임'))}
    </div>`;
}
function lookHtml() {
  const t = lookTheme();
  const pinned = THEMES.includes(cfg.theme) || OLD_WINDOW.includes(cfg.theme);
  const pick = pinned ? '' : seg('꾸밀 테마', 'data-look-theme', THEMES.map((k) => [k, NAME[k].replace(' 121', '')]), t);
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
          tile(`t-${k || 'cycle'}`, `data-theme-pick="${k}"`, (cfg.theme || '') === k || (k === 'finestra' && isWindow(cfg.theme)), n, k ? '' : CYCLE_SVG)).join('')}</div>
      </div>
      <div class="s-card">
        <div class="srow s-greet"><span class="s-icon">${GREET_SVG}</span>${lab('처음 인사', '잠금을 풀면 화면 가운데에 인사가 잠깐 나온 뒤 위젯이 내려옵니다.')}${sw('data-toggle="greet"', cfg.greet, '처음 인사')}</div>
      </div>
    </section>
    <section class="sec look" id="lookSec">${lookHtml()}</section>
    <details class="sec more-set"${moreOpen ? ' open' : ''}>
      <summary>더 보기 <small>이름 · 날씨 지역 · 할 일 파일 · 폴더 · 아이콘 뒤 배경</small></summary>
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
// Gallery 벽 색 막대: 움직이는 동안 견본을 바꾸고, 잠깐 멈추면 저장해 벽을 다시 칠한다
$('setPage').addEventListener('input', (e) => {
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
// Finestra 는 고른 창 (돌아가며면 지금 보이는 창, 창 테마가 아니면 Cielo)
const shownOf = (t) => (isWindow(t) ? { theme: windowTheme(finShown()), scene: finShown() } : { theme: t, scene: null });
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
    if (k === 'finestra' && !cfg.looks.finestra?.pick) cfg.looks = { ...cfg.looks, finestra: { pick: finPick() } };   // 묶기 전에 고정해 둔 창은 그 창으로
    cfg.theme = k || null;
    lookPick = null;
    radio(t);
    renderLook();
    save();                                               // 테마는 기다리지 않고 바로 바꾼다
  } else if (t.dataset.fin) {                             // Finestra 창 고르기: 고른 창을 바로 보여 준다 (돌아가며는 지금 창 그대로)
    const w = t.dataset.fin;
    cfg.looks = { ...cfg.looks, finestra: { ...look('finestra'), pick: w } };
    if (OLD_WINDOW.includes(cfg.theme)) cfg.theme = 'finestra';
    radio(t);
    t.closest('.s-card').querySelector('.s-cap small').textContent = finNote(w);
    showTheme('finestra');
    $('lookSec').querySelector('.s-sub').innerHTML = lookBody(windowTheme(finShown()));
    save();
  } else if ('lookTheme' in t.dataset) {
    lookPick = t.dataset.v;
    radio(t);
    $('lookSec').querySelector('.s-head h3').textContent = `${NAME[lookPick]} 꾸미기`;
    $('lookSec').querySelector('.s-body').innerHTML = lookBody(lookPick);
    showTheme(lookPick);
  } else if (t.dataset.look === 'skies') {                 // Cielo 날씨: 여럿 고른다. 모두는 다 고르고, 하나는 꼭 남긴다
    const th = lookTarget(), L = look(th), v = t.dataset.v;
    let s = cieloSkies(L);
    if (v === 'all') s = CIELO_SKIES;
    else if (s.includes(v)) { if (s.length > 1) s = s.filter((x) => x !== v); }
    else s = CIELO_SKIES.filter((x) => x === v || s.includes(x));
    t.parentElement.querySelectorAll('[data-look="skies"]').forEach((b) =>
      b.setAttribute('aria-checked', b.dataset.v === 'all' ? s.length === CIELO_SKIES.length : s.includes(b.dataset.v)));
    t.closest('.s-card').querySelector('.s-pace').hidden = s.length < 2;
    cfg.looks = { ...cfg.looks, [th]: { ...L, skies: s } };
    save();
  } else if (t.dataset.look) {
    const th = lookTarget(), k = t.dataset.look, L = look(th);
    let v;
    if (t.getAttribute('role') === 'switch') { v = !L[k]; t.setAttribute('aria-checked', v); }
    else { v = val(t.dataset.v); radio(t); }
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
    if (next.theme) setTheme(shownOf(next.theme));         // 고르면 바로 그 테마로 (Finestra 는 고른 창)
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
  if (!same(prev.looks, next.looks)) {                     // 테마 꾸미기: 배경 창(wall.js·court.js·frost.js·loggia.js)이 받아 바로 다시 그린다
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

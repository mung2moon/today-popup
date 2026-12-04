// Gallery 방의 재료표: 벽·바닥·조명·벽 색·붓질과 둘레 액자의 수·배치·크기처럼 고를 수 있는 것을 여기 모은다.
// 세 곳이 같이 읽는다: gallery.js(배경), gallery-wall.js(벽과 같은 빛으로 칠하는 글씨), settings.js(설정의 고르기).
// 고른 값은 config.json 의 gallery 에 이름으로 저장한다. 없거나 모르는 이름이면 맨 앞 것을 쓴다 (def 가 붙은 것이 있으면 그것).
// 이름으로 고르지 않는 것 넷도 같이 둔다: hex(직접 고른 벽 색), pins(늘 걸어 둘 그림 주소), frames(쓸 액자), shuffle(다시 걸기 횟수)
// 미리보기 콘솔에서 GALLERY_ROOM.light[1].power = …; galleryRedraw() 로 움직여 보고 정한 값을 여기로 옮긴다
window.GALLERY_ROOM = (() => {
  // 벽: 재질의 결만 있고 색은 paint 가 칠한다. 어느 벽에 어느 색이든 어울리게.
  //  tile: 그림 한 장이 덮는 벽 (m). 미장은 두 배율·각도를 섞어 반복을 숨기고, 무늬가 곧은 것은 섞지 않는다 (one: 1)
  //  plaster: 결이 색을 흔드는 세기, bump: 굴곡이 빛을 흔드는 세기, off: 그림을 미는 양 (m)
  const wall = [
    { id: 'plaster', name: '미장', tex: 'wall', tile: [3.2, 1.9], one: 0, off: [0, 0], plaster: .35, bump: .18 },
    { id: 'panel', name: '나무 패널', tex: 'wall-panel', tile: [4.4, 4.4], one: 1, off: [2.2, -.082], plaster: .22, bump: 1 },   // 판 가운데가 그림 가운데, 아래 가로대가 바닥에 온다
    { id: 'silk', name: '직물', tex: 'wall-silk', tile: [1.9, 1.9], one: 1, off: [0, 0], plaster: .55, bump: .4 },
    // 아래 넷은 미장 그림 위에 셰이더가 무늬를 그린다 (gallery.js 의 wallDeco). deco: 무늬 종류, decoP: 그 치수 (m)
    { id: 'dado', name: '징두리 판벽', tex: 'wall', tile: [3.2, 1.9], one: 0, off: [0, 0], plaster: .28, bump: .14, deco: 1, decoP: [.98, .58, 1.2, .034] },      // 허리 몰딩 높이, 아래쪽 칠의 밝기, 판 간격, 몰딩 반폭
    { id: 'stripe', name: '줄무늬 벽지', tex: 'wall', tile: [3.2, 1.9], one: 0, off: [0, 0], plaster: .2, bump: .1, deco: 2, decoP: [.115, .66, .009, 0] },         // 줄 폭, 어두운 줄의 밝기, 경계의 가는 줄 폭
    { id: 'concrete', name: '노출 콘크리트', tex: 'wall', tile: [5.6, 3.3], one: 0, off: [0, 0], plaster: .5, bump: .1, deco: 3, decoP: [1.8, .9, .014, 0] },       // 거푸집 판 폭·높이, 폼타이 구멍 반지름
    { id: 'boiserie', name: '몰딩 패널', tex: 'wall', tile: [3.2, 1.9], one: 0, off: [0, 0], plaster: .16, bump: .08, deco: 4, decoP: [2.5, .36, .04, .95] },      // 패널 간격, 패널 사이 벽, 몰딩 반폭, 허리 몰딩 높이
  ];
  //  tile: 그림 한 장이 덮는 바닥 (m), cells: 그 안의 판 수 (판마다 살짝 다른 색·기울기. 0 이면 판이 곧지 않아 쓰지 않는다)
  //  tint: 사진 색에 곱하는 값, gloss: 반사 세기, blur: 반사 흐림 (빛이 퍼지는 각, rad)
  const floor = [
    { id: 'granite', name: '화강암', tex: 'floor', tile: 3, cells: 5, tint: [1, 1, 1], gloss: .85, blur: .012 },
    { id: 'parquet', name: '헤링본 마루', tex: 'floor-parquet', tile: 3.4, cells: 0, tint: [.72, .64, .56], gloss: .6, blur: .02 },
    { id: 'marble', name: '체크 대리석', tex: 'floor-marble', tile: 3, cells: 4, tint: [.9, .88, .86], gloss: .8, blur: .009 },
  ];
  // 조명. kind 0 핀 조명, 1 트랙 조명, 2 창으로 드는 빛 (해·달).
  //  color·power: 빛의 색과 세기, ambient·fill: 방 안을 도는 빛의 세기와 색 (선형), shadow·soft: 액자 그림자의 진하기와 흐림 (mip 단계)
  const light = [
    // 치수 근거: 조명은 수직에서 30° 로 그림 가운데를 겨눈다(CCI Notes 2/3), 그림과 주변의 밝기 비 1:10 남짓(ERCO 의 강한 대비). 3000K 쯤
    { id: 'spot', name: '핀 조명', kind: 0, color: [1, .86, .7], power: 105, ambient: .22, fill: [1, .93, .86], shadow: .9, soft: 2.5, exposure: 1, vignette: .38,
      lampH: 6.5, aim: 30, beam: 8.5, flag: 37 },   // lampH: 높이 (m), aim: 기운 각, beam: 빛이 반으로 줄어드는 각, flag: 갓 가리개 (수직에서 이보다 눕는 빛을 줄인다)
    // 전시실의 트랙 조명: 벽 가까이 줄지은 조명이 벽을 씻어 내리고, 먼 트랙의 조명 하나가 그림을 겨눈다. 그림이 벽보다 서너 배 밝아 벽의 재질도 같이 보인다
    { id: 'track', name: '트랙 조명', kind: 1, color: [1, .9, .78], power: 100, ambient: .16, fill: [1, .93, .86], shadow: .85, soft: 3, exposure: 1, vignette: .4,
      lampH: 6.5, aim: 30, beam: 7.5, flag: 45,
      row: { gap: 2.5, high: 5.6, off: .9, edge: [27, 35], power: 2.6 } },   // 줄지은 조명: 간격, 높이, 벽에서 떨어진 거리 (m), 빛 원뿔의 가장자리가 시작·끝나는 각 (수직에서), 세기. 하나는 그림 바로 위에 온다
    // 왼쪽 벽의 창으로 낮게 드는 저녁 해: 2500K 쯤. 그림자는 푸른 하늘빛
    { id: 'dusk', name: '저녁 창빛', kind: 2, color: [1, .55, .24], power: 1.8, ambient: .16, fill: [.6, .68, 1], shadow: .94, soft: 1.5, exposure: 1, vignette: .42,
      sun: [-.7, .3, .65], winX: 11, patch: [-.1, 2.66, 6.6, 4.6], panes: [3, 2], bar: .05 },   // patch: 벽에 떨어지는 창 그림 (가운데 x·y, 폭, 높이). 그림이 한 칸에 들게 잡았다. panes: 창살 칸 수, bar: 창살 절반 두께 (m)
    // 저녁 창빛의 형제들. side: 창이 난 벽 (-1 왼쪽, 1 오른쪽), arch: 칸마다 위가 둥근 아치, leaf: 나뭇잎 그늘 [진하기, 잎 크기의 역수], tint: 색유리의 진하기
    // 아침: 오른쪽 벽의 세로로 긴 창 둘로 드는 옅은 금빛. 그늘은 맑은 하늘빛
    { id: 'morning', name: '아침 창빛', kind: 2, color: [1, .8, .54], power: 1.7, ambient: .2, fill: [.7, .82, 1], shadow: .92, soft: 1.5, exposure: 1, vignette: .4,
      side: 1, sun: [.72, .4, .56], winX: 11, patch: [.2, 2.55, 5.4, 4.5], panes: [2, 3], bar: .045 },
    // 블라인드: 가까운 창의 가로 살 사이로 드는 늦은 오후 빛. 창이 가까워야 줄이 번지지 않는다
    { id: 'blinds', name: '블라인드', kind: 2, color: [1, .7, .42], power: 1.85, ambient: .17, fill: [.64, .72, 1], shadow: .94, soft: 1.5, exposure: 1, vignette: .42,
      sun: [-.7, .27, .66], winX: 3.4, patch: [.4, 2.5, 6.6, 4.4], panes: [1, 15], bar: .075, slat: .17 },   // slat: 실제 창에 걸 때의 살 간격 (m)
    // 아치 창: 로지아처럼 아치 셋이 나란한 창
    { id: 'arch', name: '아치 창', kind: 2, color: [1, .62, .3], power: 1.8, ambient: .16, fill: [.62, .7, 1], shadow: .94, soft: 1.5, exposure: 1, vignette: .42,
      sun: [-.72, .28, .63], winX: 11, patch: [-.1, 2.75, 7.4, 4.9], panes: [3, 1], bar: .2, arch: 1 },
    // 나뭇잎 그늘: 창살 없는 큰 창 밖의 나무가 빛을 잘게 가린다
    { id: 'leaf', name: '나뭇잎 그늘', kind: 2, color: [1, .86, .62], power: 1.9, ambient: .2, fill: [.7, .86, .88], shadow: .92, soft: 1.5, exposure: 1, vignette: .4,
      sun: [-.6, .46, .65], winX: 11, patch: [0, 2.7, 8, 5], panes: [1, 1], bar: 0, leaf: [.93, 2.4] },
    // 달빛: 높이 뜬 달. 어둡고 푸르다
    { id: 'moon', name: '달빛', kind: 2, color: [.5, .66, 1], power: 1.15, ambient: .1, fill: [.45, .56, 1], shadow: .95, soft: 1.5, exposure: 1.2, vignette: .5,
      sun: [-.56, .54, .63], winX: 11, patch: [-.1, 2.55, 5.6, 4.6], panes: [2, 3], bar: .045 },
    // 색유리: 작은 칸마다 색이 다른 유리. 멀어서 색이 서로 번진다
    { id: 'glass', name: '색유리', kind: 2, color: [1, .9, .76], power: 2.1, ambient: .15, fill: [.78, .8, 1], shadow: .94, soft: 1.5, exposure: 1, vignette: .42,
      sun: [-.7, .33, .63], winX: 11, patch: [-.1, 2.7, 6.6, 4.8], panes: [7, 6], bar: .03, tint: .78 },
  ];
  // 벽 색 (선형). 앞의 셋은 옛 그림 전시실의 어두운 색, 뒤는 2026-11-13 에 더한 것. 'custom' 은 설정에서 직접 고른 색 (hex)
  const paint = [
    { id: 'charcoal', name: '먹회색', rgb: [.11, .1, .092] },
    { id: 'oxblood', name: '옥스블러드', rgb: [.09, .027, .028] },
    { id: 'green', name: '짙은 녹색', rgb: [.033, .066, .052] },
    { id: 'navy', name: '네이비', rgb: [.024, .04, .09] },
    { id: 'plum', name: '자두', rgb: [.07, .03, .062] },
    { id: 'teal', name: '청록', rgb: [.02, .078, .082] },
    { id: 'pompeii', name: '폼페이 레드', rgb: [.2, .038, .026] },
    { id: 'terracotta', name: '테라코타', rgb: [.21, .085, .045] },
    { id: 'ochre', name: '오커', rgb: [.23, .15, .045] },
    { id: 'sage', name: '세이지', rgb: [.13, .16, .11] },
    { id: 'slate', name: '회청', rgb: [.1, .13, .17] },
    { id: 'taupe', name: '토프', rgb: [.2, .17, .14] },
    { id: 'cream', name: '크림', rgb: [.46, .42, .34] },
    { id: 'custom', name: '직접' },
  ];
  // 붓질. '곡마다' 면 곡 이름으로 하나를 고른다 (같은 곡은 늘 같은 그림)
  //  radius: 쿠와하라 반경, wobble: 가장자리 일렁임, len·cell: 붓 자국 길이·굵기 (px, 긴 변 600px 기준), stroke: 붓 자국 결, impasto: 물감 두께 그늘, varnish: 누런 바니시,
  //  line: 쿠와하라가 지운 가는 선(흰 바탕의 줄눈·글씨 획)을 가는 붓으로 다시 긋는 세기
  const brush = [
    { id: 'auto', name: '곡마다' },
    { id: 'oil', name: '유화', medium: 'Oil on canvas', radius: 6, hard: 2, sharp: 4, wobble: 2.2, stroke: 1, len: 9, cell: 2, impasto: 1, varnish: .5, sat: .72, contrast: .97, lift: .05, line: .8 },
    { id: 'master', name: '옛 거장', medium: 'Oil on panel, varnished', radius: 7, hard: 2.5, sharp: 4, wobble: 1.6, stroke: .6, len: 7, cell: 1.7, impasto: .7, varnish: .85, sat: .62, contrast: 1.08, lift: .07, line: .85 },
    { id: 'impression', name: '인상파', medium: 'Oil on canvas, alla prima', radius: 4.5, hard: 1.5, sharp: 3, wobble: 2.8, stroke: 1.3, len: 6, cell: 2.6, impasto: 1.2, varnish: .25, sat: .85, contrast: .95, lift: .04, line: .6 },
    // 쿠와하라 그림 위에 붓질을 한 층씩 얹는 둘 (gallery.js 의 FS_DABS). layers: [칸 크기 px, 길이, 폭 (칸 크기의 배), 앞 층과 이만큼 다른 곳에만 얹는다]
    { id: 'knife', name: '나이프', medium: 'Oil on canvas, palette knife', radius: 7, hard: 2.5, sharp: 4, wobble: 1.2, stroke: .5, len: 6, cell: 3, impasto: 1.5, varnish: .3, sat: .9, contrast: 1.02, lift: .03, line: .15,
      dabs: { dots: 0, ground: 0, layers: [[13, 1.8, .6, 0], [7.5, 1.7, .55, .06], [4.5, 1.5, .5, .08]] } },
    { id: 'point', name: '점묘', medium: 'Oil on canvas, divisionist', radius: 4, hard: 1.5, sharp: 3, wobble: .6, stroke: 0, len: 4, cell: 2, impasto: .5, varnish: .12, sat: 1, contrast: 1, lift: .02, line: 0,
      dabs: { dots: 1, ground: .6, layers: [[8, 1, .8, 0], [6, 1, .62, 0]] } },
  ];

  // 둘레 액자 수: 가운데 그림 둘레에 할 일·재생 정보와 지난 곡 몇 점을 살롱식으로 건다 (gallery.js·gallery-salon.js). recent: 지난 곡 몇 점
  const salon = [
    { id: 'three', name: '없음', recent: 0 },
    { id: 'five', name: '둘', recent: 2, def: 1 },
    { id: 'seven', name: '넷', recent: 4 },
    { id: 'nine', name: '여섯', recent: 6 },
  ];
  // 둘레 액자 종류: mix 는 그림마다 비율이 가장 가까운 액자, same 은 가운데 그림과 같은 액자(같은 사진과 그 넓힌 판 가운데 비율이 가까운 것)
  const frame = [
    { id: 'mix', name: '제각각' },
    { id: 'same', name: '가운데와 같게' },
  ];

  // --- 2026-11-13 에 더한 고르기 ---
  // 조명 색온도 (K). auto 는 조명마다 정해 둔 색. 밝기는 색을 바꿔도 그대로다 (lamp)
  // 색온도·밝기는 막대 (숫자). 0 이 자동 — 색온도는 조명마다 정해 둔 색, 밝기는 조명마다 정해 둔 밝기
  // 막대로 고르는 값 (숫자). auto: 0 이 자동 — 색온도는 조명마다 정해 둔 색, 밝기는 조명마다 정해 둔 밝기. 아니면 def 가 처음 값
  //  size: 가운데 그림, around: 둘레 액자, board: 할 일·재생 정보 판의 글씨, script: 위의 붓글씨 (모두 % , 길이 기준). old: 예전 고르기 값을 옮긴다
  const SLIDE = {
    temp: { min: 1800, max: 6500, step: 100, auto: true },
    level: { min: 5, max: 200, step: 5, auto: true, old: { normal: 0, low: 62, high: 145 } },
    size: { min: 25, max: 160, step: 5, def: 100, old: { normal: 100, small: 82, large: 116 } },
    around: { min: 25, max: 160, step: 5, def: 100, old: { normal: 100, small: 84, large: 114 } },
    board: { min: 40, max: 170, step: 5, def: 100 },
    script: { min: 25, max: 150, step: 5, def: 100 },
  };
  function slideVal(k, v) {
    const S = SLIDE[k];
    if (S.old && v in S.old) v = S.old[v];
    if (!(Number.isFinite(+v) && +v > 0)) return S.auto ? 0 : S.def;
    return Math.min(S.max, Math.max(S.min, Math.round(+v)));
  }
  const pct2 = (v) => (v / 100) ** 2;           // 길이 % → 넓이 배율
  const dim = [{ id: 'on', name: '어둡게' }, { id: 'off', name: '그대로' }];
  // 바닥 반사: gloss·blur 에 곱한다
  const gloss = [
    { id: 'normal', name: '보통', k: 1, blur: 1, f0: .04 },
    { id: 'matte', name: '은은하게', k: .4, blur: 1.8, f0: .04 },
    { id: 'mirror', name: '거울처럼', k: 1.18, blur: .35, f0: .16 },   // f0: 똑바로 내려다볼 때의 반사율. 거울처럼은 가까운 바닥(벤치 앞)에도 비친 상이 보이게 높였다
  ];
  // 필름 결
  const grain = [{ id: 'on', name: '켬' }, { id: 'off', name: '끔' }];
  // 가운데 그림 크기: 넓이에 곱한다 (자리가 모자라면 들어가는 만큼만 커진다)
  // 둘레 배치를 짜는 방식 (gallery-salon.js 의 style)
  const layout = [
    { id: 'mix', name: '자동' },
    { id: 'bands', name: '두 줄 띠' },
    { id: 'cluster', name: '기둥과 띠' },
    { id: 'cols', name: '양옆 기둥' },
    { id: 'row', name: '한 줄' },
  ];
  // 액자 사이 틈 (m)
  const gap = [
    { id: 'normal', name: '보통', g: .14 },
    { id: 'tight', name: '좁게', g: .085 },
    { id: 'wide', name: '넓게', g: .22 },
  ];
  // 배치 고르기: song 은 점수 높은 다섯 가운데 곡마다 하나, best 는 늘 가장 고른 것
  const vary = [{ id: 'song', name: '곡마다 새로', pick: 5 }, { id: 'best', name: '가장 고른 것만', pick: 1 }];
  // 할 일 판·재생 정보 판을 걸까 (빼면 그 자리 없이 배치를 짠다. 벽에서 잠깐 내리는 Take down 과는 다르다)
  const todo = [{ id: 'on', name: '걸기' }, { id: 'off', name: '빼기' }];
  const info = [{ id: 'on', name: '걸기' }, { id: 'off', name: '빼기' }];
  // 늘 걸어 둘 그림을 어떻게 그릴까: oil 은 지난 곡처럼 유화로 (붓질 설정을 따른다), plain 은 사진 그대로
  const pinart = [{ id: 'oil', name: '유화로' }, { id: 'plain', name: '사진 그대로' }];

  // --- 2026-11-14 에 더한 것: 공간 ---
  // 그림이 걸린 벽(뒤 벽, z 0) 둘레를 어떻게 지을까. 값이 없으면 벽 한 장을 똑바로 본 그림 (처음의 Gallery).
  //  side: 옆벽까지 (m. 화면에 보이려면 화면 반폭 5.7m 보다 작아야 한다), ceil: 천장 높이 (붓글씨가 4.3m 까지 오므로 그보다 높게),
  //  thick: 벽 두께, far: 문 너머 방의 깊이, half: 둘레 액자가 쓸 수 있는 반폭 (문·창·옆벽에 닿지 않게)
  //  open: 뒤 벽의 문·창 [x0, y0, x1, y1, 종류(1 문 · 2 창 · 3 유리 없이 트인 곳), 아치] 둘까지 (0 번이 왼쪽. 문이 하나면 1 번에)
  //  sides: 옆벽 [왼쪽, 오른쪽] 에 되풀이되는 문·창 [첫 가운데 z, 폭, 아래, 위, 종류, 아치, 간격] (없으면 null)
  //  skylight: 천창 [반폭 x, z0, z1, 밝기]
  //  open 의 7·8 번째 값: 창 칸의 폭·높이 (m. 없으면 50·62cm 칸). 폭이 음수면 짙은 금속 멀리언의 통유리 (가로 살·칠한 문틀 없이, 칸 폭은 그 절댓값)
  //  hang: 'sides' 면 그림을 뒤 벽 대신 두 옆벽에 건다 (가운데 그림과 그 한쪽 기둥은 오른쪽 벽, 다른 쪽 기둥은 왼쪽 벽). brick: 옆벽을 흰 칠 벽돌로
  const space = [
    { id: 'wall', name: '벽' },
    { id: 'room', name: '방', side: 4.9, ceil: 4.7 },
    { id: 'doors', name: '이어진 방', side: 5.2, ceil: 4.7, thick: .5, far: 8, half: 3.2, open: [[-4.72, 0, -3.48, 2.7, 1, 0], [3.48, 0, 4.72, 2.7, 1, 0]] },
    { id: 'windows', name: '창가', side: 5.2, ceil: 4.7, thick: .45, half: 3.2, open: [[-4.75, .75, -3.45, 3.75, 2, 1], [3.45, .75, 4.75, 3.75, 2, 1]] },
    { id: 'arches', name: '창과 문', side: 5.2, ceil: 4.7, thick: .5, far: 8, half: 3.2, open: [[-4.75, .75, -3.45, 3.75, 2, 1], [3.45, 0, 4.75, 3.05, 1, 1]] },   // 왼쪽은 아치 창, 오른쪽은 아치 문
    { id: 'corridor', name: '복도', side: 3.1, ceil: 4.6, thick: .5, half: 2.75, sides: [[1.3, 1.3, .7, 3.4, 2, 1, 2.3], [2.4, 1.2, 0, 2.6, 1, 0, 3.6]] },
    { id: 'cloister', name: '회랑', side: 3.1, ceil: 4.6, thick: .6, half: 2.75, sides: [[1.55, 1.9, 0, 3.7, 3, 1, 2.6], null] },   // 왼쪽이 바깥으로 트인 아치 (종류 3: 유리 없는 창)
    { id: 'skylit', name: '천창', side: 4.9, ceil: 4.9, skylight: [3.2, .8, 6.4, .4] },
    // 2026-12-02 '창밖의 풍경이 메인이 되는 공간' (사용자가 보낸 미술관 사진: 뒤 벽 전체가 바닥부터의 통유리, 그림은 흰 칠 벽돌 옆벽에).
    //  2층 방: 창밖에 마당을 깔지 않고, 땅은 그만큼 아래에 있는 것으로 (lift: 0 이 아니면 마당 없음. 1 보다 작으면 내려다보는 각을 줄인다 — 위아래 배율이 꺾여 1 로 둠, 비평 1바퀴), hi: 높은 곳에서 찍은 사진 (SKY_HI),
    //  portal: 큰 유리벽으로 드는 하늘빛을 이만큼 세게 (빛이 닿지 않는 쪽도 너무 어둡지 않게)
    //  뒤 벽은 옆벽에서 옆벽까지 유리 일곱 칸 (짙은 금속 멀리언), 유리 위 3.5m 부터는 벽이라 붓글씨가 거기 든다
    { id: 'vista', name: '전망창', side: 3.0, ceil: 4.7, thick: .16, hang: 'sides', brick: 1, hi: 1, lift: 1, portal: 2.2, open: [null, [-3.0, .05, 3.0, 3.5, 2, 0, -.86, 9]] },
  ];
  // 창밖 하늘. auto: 창빛 조명이면 그 빛에 맞는 하늘, 전등이면 지금 시각의 하늘
  const sky = [
    { id: 'auto', name: '자동' },
    { id: 'dawn', name: '새벽' },
    { id: 'day', name: '낮' },
    { id: 'dusk', name: '노을' },
    { id: 'night', name: '밤' },
  ];
  //  e: 창으로 방에 드는 하늘빛
  //  pano: 창밖 사진 (Poly Haven CC0 HDRI 의 Tonemapped JPG 에서 위 55°~아래 35° 띠를 8192×2048 로. tools/make_gallery_assets.py).
  //        <pano>-fill 은 나무·땅을 하늘 색으로 메운 판, <pano>-mask 는 가림판 (R 하늘, G 흔들릴 풀·나무) — 창밖을 움직이는 데 쓴다
  //  k: 사진 밝기를 방의 빛 단위로 (색을 조금 물들이기도. 2026-11-25 '창문이 너무 밝아' 로 0.6 배쯤 낮췄다), rot: 사진을 돌려 창으로 보일 곳 (한 바퀴 1)
  //  zoom: 넓혀 보기 — 방향의 각을 이만큼 벌려 창 하나에 사진이 넓게 담기게 (rot 은 이걸 곱한 뒤의 돌림)
  //  anim: 창밖의 움직임 [구름이 흐르는 폭 (도), 그 주기 (초), 풀·나무가 흔들리는 크기 (도), 별의 깜박임]
  //  사진 (2026-11-25, 유명한 곳): dawn 베네치아 산마르코 소광장 — 뒤 벽 창에 두칼레 궁전과 해 뜨는 석호, 옆 창에 종탑
  //        day 로마 콜로세움 — 뒤 벽 창에 콜로세움, dusk 베네치아 석호의 해넘이, night 바티칸 성 베드로 광장 — 왼쪽 창에 대성당
  const SKY = {
    dawn: { e: [2.6, 2.3, 2.6], pano: 'sky-dawn', k: [.63, .58, .54], rot: -.01, zoom: 2.4, anim: [5, 46, .09, 0] },
    day: { e: [4.2, 4.8, 5.8], pano: 'sky-day', k: [.62, .62, .62], rot: .19, zoom: 2.4, anim: [6, 40, .11, 0] },
    dusk: { e: [3, 1.8, 1.3], pano: 'sky-dusk', k: [.6, .41, .33], rot: -.09, zoom: 2.2, anim: [5, 50, .08, 0] },
    night: { e: [.06, .09, .2], pano: 'sky-night', k: [.11, .14, .23], rot: -.01, zoom: 2.4, anim: [1.2, 60, .05, 1] },
  };
  // 전망창 (2층의 통유리 방) 창밖: 높은 곳에서 찍은 사진 (2026-12-02 '박물관이 2층에 있다는 컨셉으로, 랜드마크보다 나무·도시·바다').
  //  dawn 나무 위 테라스에서 내려다본 숲 골짜기와 해 뜰 녘, day 해변 아파트 발코니에서 본 바다, dusk 요하네스버그 도심 옥상의 노을, night 언덕 위에서 본 호수와 은하수.
  //  창이 커서 넓혀 보기를 줄였다 (2.4 → 1.25)
  const SKY_HI = {
    // 창밖이 이 방의 주인공: 유리 너머가 옆벽보다 밝게 (작은 창 공간의 k .6 을 물려받으면 역광 통유리가 벽보다 어둡다 — 비평 1바퀴)
    dawn: { ...SKY.dawn, pano: 'sky-hi-dawn', k: [2.0, 1.75, 1.5], rot: .09, zoom: 1.25, anim: [5, 46, .08, 0] },     // 숲 골짜기, 지평선에 해 뜰 녘 빛
    day: { ...SKY.day, pano: 'sky-hi-day', k: [1.6, 1.62, 1.65], rot: .3, zoom: 1.25, anim: [6, 40, .1, 0] },       // 바다, 높이 뜬 해 (u .59 의 발코니를 피해 .8 가운데)
    dusk: { ...SKY.dusk, pano: 'sky-hi-dusk', k: [2.0, 1.7, 1.6], rot: -.12, zoom: 1.25, anim: [5, 50, 0, 0] },
    night: { ...SKY.night, pano: 'sky-hi-night', k: [.3, .32, .4], rot: -.4, zoom: 1.25, yoff: .12, anim: [1.2, 60, .03, 1] },
  };
  const skyOf = (sel) => (find('space', sel.space).hi ? SKY_HI : SKY)[skyId(sel)];
  const SKY_OF_LIGHT = { dusk: 'dusk', arch: 'dusk', blinds: 'dusk', morning: 'dawn', leaf: 'day', glass: 'day', moon: 'night' };
  // 그림 앞의 벤치, 창빛이 공기에 걸려 보이는 빛줄기
  const bench = [{ id: 'off', name: '없음' }, { id: 'on', name: '벤치' }];
  const haze = [{ id: 'off', name: '끔' }, { id: 'on', name: '켬' }];

  const parts = { wall, floor, light, paint, brush, salon, frame, dim, gloss, grain, layout, gap, vary, todo, info, pinart, space, sky, bench, haze };
  const find = (part, id) => parts[part].find((x) => x.id === id) || parts[part].find((x) => x.def) || parts[part][0];
  const PIN_MAX = 6;
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('|') : []).map((x) => String(x).trim()).filter(Boolean);
  // 설정(또는 미리보기 주소의 값)을 쓸 수 있는 모양으로. 모르는 값은 기본값이 된다
  function pick(g) {
    const out = Object.fromEntries(Object.keys(parts).map((k) => [k, find(k, g?.[k]).id]));
    out.hex = /^#[0-9a-f]{6}$/i.test(g?.hex || '') ? g.hex.toLowerCase() : '#33414f';
    out.pins = list(g?.pins).slice(0, PIN_MAX);
    out.frames = list(g?.frames);
    out.shuffle = Math.max(0, Math.floor(+g?.shuffle || 0));
    for (const k in SLIDE) out[k] = slideVal(k, g?.[k]);
    return out;
  }
  const rad = (d) => (d * Math.PI) / 180;
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

  // 벽 색 (선형). 직접 고른 색은 설정의 견본(빛 받은 색 = 칠 × 1.6)이 고른 색이 되게 1.6 으로 나눈다
  const hexLin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  const paintRGB = (sel) => (sel.paint === 'custom' ? hexLin(sel.hex).map((v) => v / 1.6) : find('paint', sel.paint).rgb);
  const lum = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  const lightWall = (sel) => lum(paintRGB(sel)) > .2;       // 밝은 벽: 붓글씨를 어두운 물감으로 쓴다 (gallery-wall.js)

  // 색온도 → 빛의 색 (선형). 흑체 색(Tanner Helland 근사)을 그대로 쓰면 너무 진해서, 눈이 조명에 반쯤 적응한 것으로 본다:
  // 4300K 를 흰색으로 두고 차이를 0.45 제곱으로 줄인다 (3000K 가 핀 조명의 [1, .86, .7] 근처). like 와 같은 밝기로 맞춘다
  function kelvin(K) {
    const t = K / 100;
    const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -.1332047592);
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -.0755148492);
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    return [r, g, b].map((v) => Math.pow(Math.min(255, Math.max(1, v)) / 255, 2.2));
  }
  function tempColor(K, like) {
    const a = kelvin(K), w = kelvin(4300);
    let c = a.map((v, i) => Math.pow(v / w[i], .45));
    const m = Math.max(...c); c = c.map((v) => v / m);
    const k = lum(like) / lum(c);
    return c.map((v) => v * k);
  }
  // 고른 조명에 색온도·밝기를 입힌 것. 전등(핀·트랙)은 방 안을 도는 빛도 같이 물들고, 창빛의 그늘(하늘빛)은 그대로 둔다
  function lamp(sel) {
    const l = find('light', sel.light), K = +sel.temp || 0, k = (+sel.level || 0) > 0 ? sel.level / 100 : 1;
    const out = { ...l, power: l.power * k, ambient: l.ambient * Math.pow(k, .85) };   // 방 안을 도는 빛은 조금 덜 바뀐다
    if (K > 0) {
      out.color = tempColor(K, l.color);
      if (l.kind < 2) { const f = tempColor(K, l.fill); out.fill = l.fill.map((v, i) => .3 * v + .7 * f[i]); }
    }
    return out;
  }
  // 재생 상태에 따른 밝기 (1 재생, 낮을수록 멈춤): '그대로' 면 늘 1
  const dimmed = (sel, v) => (sel.dim === 'off' ? 1 : v);

  // 지금 창밖에 보일 하늘의 이름
  function skyId(sel, now = new Date()) {
    if (sel.sky !== 'auto') return sel.sky;
    const l = find('light', sel.light), h = now.getHours() + now.getMinutes() / 60;
    if (l.kind === 2) return SKY_OF_LIGHT[l.id] || 'day';
    return h < 5.5 ? 'night' : h < 7.5 ? 'dawn' : h < 17 ? 'day' : h < 19.5 ? 'dusk' : 'night';
  }
  // 공간을 셰이더에 넣을 모양으로 (gallery.js 의 FS_ROOM). l: lamp(sel), lit: 재생 상태에 따른 밝기
  // 문 너머의 방은 벽 색을 조금 돌린 색으로 칠하고 (이어진 전시실마다 색이 다르듯), 이 방 조명과 같은 색의 빛을 켠다
  function spaceU(sel, l, lit) {
    const sp = find('space', sel.space), k = skyOf(sel), z4 = [0, 0, 0, 0], c = paintRGB(sel), m = Math.max(...l.color);
    const op = [0, 1].map((i) => sp.open?.[i]), sd = [0, 1].map((i) => sp.sides?.[i]);
    return {
      uRoom: [sp.side || 0, sp.ceil || 0, sp.thick || .45, sp.far || 8],
      uOpA: { v: op.flatMap((o) => (o ? o.slice(0, 4) : z4)), n: 4 }, uOpB: { v: op.flatMap((o) => (o ? [o[4], o[5], o[6] || 0, o[7] || 0] : z4)), n: 4 },
      uSdA: { v: sd.flatMap((o) => (o ? o.slice(0, 4) : z4)), n: 4 }, uSdB: { v: sd.flatMap((o) => (o ? [o[4], o[5], o[6], 0] : z4)), n: 4 },
      uSkyL: sp.skylight || z4,
      uSkyE: k.e, uPanoK: k.k, uPanoRot: k.rot, uPanoZ: k.zoom || 1, uPanoY: k.yoff || 0, uAnim: k.anim,
      uFarCol: [.55 * c[0] + .45 * c[1], .55 * c[1] + .45 * c[2], .55 * c[2] + .45 * c[0]].map((v) => v * 1.3),
      uFarLight: l.color.map((v) => (v / m) * 1.3 * (.5 + .5 * lit)),
      uGlass: [...op, ...sd].some((o) => o && o[4] === 2) ? 1 : 0,
      uBench: sel.bench === 'on' ? 1 : 0, uHaze: sel.haze === 'on' ? 1 : 0, uBrick: sp.brick ? 1 : 0,
      uLift: sp.lift || 0, uPortalK: sp.portal || 1,
    };
  }

  // 조명 값을 셰이더에 넣을 모양으로. lit: 재생 상태에 따른 밝기 (1 재생, 낮을수록 멈춤),
  // at: 가운데 그림의 가운데 [x, y] (m). 살롱식으로 걸면 가운데 그림도 옆으로 옮겨 가서 조명이 따라간다 (숫자 하나면 x 0 에 그 높이)
  //  옆벽에 건 그림은 [x, y, z, nx, nz] (세상 자리와 벽이 보는 쪽): 조명이 그 벽 앞 천장에서 겨눈다
  const aimAt = (l, a) => {                    // 겨눌 자리 → 조명 자리와 빛의 축
    const [x, y, z = 0, nx = 0, nz = 1] = a, off = (l.lampH - y) * Math.tan(rad(l.aim)), lamp = [x + nx * off, l.lampH, z + nz * off];
    return { lamp, axis: unit([x - lamp[0], y - lamp[1], z - lamp[2]]) };
  };
  function lightU(l, lit, at, sel) {
    const a = Array.isArray(at) ? at : [0, at], [hx, hy] = a, side = Math.abs(a[3] || 0) > .5;
    const u = { uKind: { int: l.kind }, uLight: l.color.map((v) => v * l.power * lit), uAmb: l.fill.map((v) => v * l.ambient * (.4 + .6 * lit)) };
    if (l.kind < 2) {
      const { lamp, axis } = aimAt(l, a);
      Object.assign(u, { uLamp: lamp, uAxis: axis, uBeam: rad(l.beam), uFlag: rad(l.flag) });
      if (side) Object.assign(u, { uFlag: rad(89), uRowK: 0 });   // 옆벽: 갓 가리개는 뒤 벽 기준이라 끄고, 뒤 벽을 따라 늘어선 줄 조명도 끈다
      else if (l.row) Object.assign(u, { uRow: [l.row.gap, l.row.high, l.row.off], uRowX: hx, uRowCut: l.row.edge.map((d) => Math.cos(rad(d))).reverse(), uRowK: l.row.power / l.power });
      return u;
    }
    // 창: 벽의 점 (x, y) 에서 해 쪽으로 간 선이 창 벽 (x = X) 과 만나는 자리 (z, y). 벽에 떨어질 그림(patch)에서 거꾸로 창의 자리를 구한다
    Object.assign(u, { uTint: l.tint || 0, uLeaf: l.leaf || [.34, 1], uSlat: l.slat || 0, uApN: { int: 0 }, uBounce: .07 });
    const real = sel && sunPath(l, sel, hx, hy);
    if (real) { const { kL, ...rest } = real; u.uLight = u.uLight.map((v) => v * kL); return Object.assign(u, rest); }
    const s = unit(l.sun), X = (l.side || -1) * l.winX, [cx, cy, w, h] = l.patch;
    const tz = (x) => ((X - x) / s[0]) * s[2], z0 = tz(cx - w / 2), z1 = tz(cx + w / 2), y = cy + ((X - cx) / s[0]) * s[1];
    return Object.assign(u, { uLamp: s, uWinX: X, uBar: l.bar, uPaneN: l.panes, uPatch: [cx, cy, 0], uPane: [Math.min(z0, z1), Math.max(z0, z1), y - h / 2, y + h / 2],
      uArch: l.arch ? 1 : 0 });
  }
  // 창빛이 공간에 실제로 난 창(유리창·트인 곳·천창)으로 들게: 해의 높이는 조명의 것을 따르고, 방향은 그 창을 지나 빛이 보이는 곳에 떨어지게 정한다.
  //  옆벽의 창: 빛이 가운데 그림에 닿게 (창 여럿 가운데 해 높이가 가장 덜 바뀌는 것으로). 천창: 천창을 지나 그림에 닿게.
  //  뒤 벽의 창: 해가 벽 너머에 있어 빛이 바닥에 길게 눕는다 (창이 하나면 방 가운데 쪽으로). 창이 없는 공간이면 null (보이지 않는 창의 빛)
  function sunPath(l, sel, hx, hy) {
    const sp = find('space', sel.space), th = sp.thick || .45, s0 = unit(l.sun), e0 = Math.asin(s0[1]), sgn = Math.sign(s0[0]) || -1, aps = [];
    for (const o of sp.open || []) if (o && o[4] >= 2) aps.push({ o, A: o.slice(0, 4), B: [0, 0, -th, o[5]], C: [0, 1, o[4], Math.abs(o[6] || 0)] });
    (sp.sides || []).forEach((o, i) => {
      if (!o || o[4] < 2) return;
      const sg = i ? 1 : -1;
      aps.push({ o, sg, A: [o[0] - o[1] / 2, o[2], o[0] + o[1] / 2, o[3]], B: [1, sg * sp.side, sg * (sp.side + th), o[5]], C: [o[6], 8, o[4], 0] });
    });
    if (sp.skylight) { const [xh, z0, z1] = sp.skylight; aps.push({ sky: 1, A: [-xh, z0, xh, z1], B: [2, sp.ceil, sp.ceil + .2, 0], C: [0, 1, 4, 0] }); }
    if (!aps.length) return null;
    const side = aps.find((a) => a.sg), sky = aps.find((a) => a.sky), back = aps.filter((a) => !a.sg && !a.sky);
    let s, patch = [hx, hy, 0], bounceK = .07, kL = 1;   // kL: 바닥의 어두운 돌에 떨어진 빛 무늬가 보이게 해를 세게
    if (side) {
      const { o, sg } = side, dx = sg * sp.side - hx, yTop = o[5] ? o[3] - o[1] / 2 : o[3];
      let best = null;
      for (let k = 0; k < 6; k++) {
        const zc = o[0] + k * o[6], hd = Math.hypot(dx, zc), phi = Math.atan2(zc, Math.abs(dx));
        if (zc > 7) break;
        const yA = Math.min(Math.max(hy + hd * Math.tan(e0), o[2] + .4), Math.max(yTop - .2, o[2] + .4)), e = Math.atan2(yA - hy, hd);
        const score = Math.abs(e - e0) + .6 * Math.max(0, phi - rad(55)) + (e < rad(4) ? 1 : 0);
        if (!best || score < best.score) best = { score, v: [dx, yA - hy, zc] };
      }
      s = unit(best.v);
    } else if (sky) {
      const [xh, z0, z1] = sp.skylight, hd = (sp.ceil - hy) / Math.tan(Math.max(e0, rad(20)));
      // 그림이 천창 그림자의 가운데쯤 오게 (천창 가운데보다 조금 먼 곳을 겨눈다): 해가 낮은 조명이라도 빛 무늬가 벽 아래까지 내려온다
      const wx = sgn * Math.min(hd * .35, xh - .5), wz = Math.min(Math.max(Math.sqrt(Math.max(hd * hd - wx * wx, 0)), z0 + .5), (z0 + z1) / 2 + .8);
      s = unit([wx - hx, sp.ceil - hy, wz]);
    } else {
      // 빛이 바닥에 눕는다: 비스듬히 들어 (한쪽 창의 빛은 방 가운데로, 다른 쪽은 옆벽에), 해를 높여 (빛 무늬가 짧고 밝게)
      const e = Math.max(e0, rad(34)), phi = rad(32), wc = (a) => (a.A[0] + a.A[2]) / 2;
      const sx = back.length === 1 ? Math.sign(wc(back[0])) || sgn : sgn;
      s = [sx * Math.cos(e) * Math.sin(phi), Math.sin(e), -Math.cos(e) * Math.cos(phi)];
      const at = back.map((a) => { const t = (a.A[1] + a.A[3]) / 2 / s[1]; return [wc(a) - s[0] * t, 0, -s[2] * t]; }).filter((p) => !sp.side || Math.abs(p[0]) < sp.side - .3);
      patch = at.length ? at.reduce((p, q) => p.map((v, i) => v + q[i] / at.length), [0, 0, 0]) : [0, 0, 2];
      bounceK = .16; kL = 1.7;                     // 벽에 곧장 드는 빛이 없어서, 바닥의 빛 무늬가 튀어 방을 밝히는 몫이 크다
    }
    const pad = (k) => ({ v: [0, 1, 2, 3].flatMap((i) => (aps[i] ? aps[i][k] : [0, 0, 0, 0])), n: 4 });
    return { kL, uLamp: s, uPatch: patch, uBounce: bounceK, uApN: { int: Math.min(4, aps.length) }, uApA: pad('A'), uApB: pad('B'), uApC: pad('C') };
  }

  // 작은 액자마다 하나씩 더하는 핀 조명 (창빛에는 없다). at: 액자 가운데 [[x, y], ...] (m). 가운데 그림이 주인공이라 조금 약하고 넓다.
  // 여덟까지. 넷보다 많으면 빛 웅덩이가 겹쳐 무리 전체가 밝아지므로 하나하나를 줄인다 (넷일 때와 모은 빛이 비슷하게)
  const XMAX = 8;
  function lightX(l, at) {
    const n = l.kind < 2 ? Math.min(XMAX, at.length) : 0, lamp = [], axis = [];
    for (let i = 0; i < XMAX; i++) {
      const q = aimAt(l, at[i] || [0, 1.5]);
      lamp.push(...q.lamp); axis.push(...q.axis);
    }
    return { uXLamp: { v: lamp, n: 3 }, uXAxis: { v: axis, n: 3 }, uXN: { int: n }, uXK: .3 * Math.sqrt(4 / Math.max(4, n)), uXBeam: rad(l.beam * 1.45) };
  }

  // 벽 어느 자리에 오는 빛. L 에 빛이 오는 방향을 돌려준다. 받는 빛의 세기 = 돌려준 값 × max(n·L, 0)
  const glsl = `
uniform int uKind;
uniform vec3 uLamp, uAxis, uLight, uRow;
uniform float uBeam, uFlag, uWinX, uBar, uRowK, uRowX, uArch, uTint;
uniform vec2 uPaneN, uRowCut, uLeaf;
uniform vec4 uPane;
uniform vec3 uPatch;                 // 창빛이 가장 밝게 떨어진 곳 (둘레로 튀는 빛의 가운데)
uniform int uApN;                    // 공간에 난 창 (0 이면 보이지 않는 옆 창 하나로 친다): 넷까지
uniform vec4 uApA[4], uApB[4], uApC[4];   // 벽 위 자리 (u0, v0, u1, v1), (면 0 뒤 벽 z·1 옆벽 x·2 천장 y, 안쪽 면, 바깥 면, 아치), (되풀이 간격, 수, 종류 2 창·3 트인 곳·4 천창, 0)
uniform float uSlat, uBounce;        // 블라인드 살 간격 (m, 실제 창에 걸 때), 창빛이 튀어 둘레를 밝히는 몫
uniform vec3 uXLamp[8], uXAxis[8];   // 가운데 둘레의 작은 액자마다 겨눈 핀 조명 (gallery.js 가 걸린 것만 켠다)
uniform float uXK, uXBeam;
uniform int uXN;
float paneHash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float paneNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(paneHash(i), paneHash(i + vec2(1, 0)), f.x), mix(paneHash(i + vec2(0, 1)), paneHash(i + vec2(1, 1)), f.x), f.y);
}
float spotA(vec3 dir, vec3 axis, float beam) {      // 조명에서 나가는 방향의 빛 세기: 부드러운 중심 + 반사갓이 흘리는 넓은 빛
  float x = acos(clamp(dot(dir, axis), -1.0, 1.0)) / beam;
  float flag = 1.0 - 0.85 * smoothstep(uFlag - 0.03, uFlag + 0.05, atan(-dir.z, -dir.y));   // 위쪽 가리개: 수직에서 uFlag 보다 눕는 빛을 줄인다
  return (exp(-0.693 * x * x) + 0.05 * exp(-0.077 * x * x)) * flag;
}
float spotK(vec3 dir) { return spotA(dir, uAxis, uBeam); }
vec3 spotsX(vec3 P) {        // 작은 액자들의 핀 조명: 빛이 오는 방향 × 세기 (여럿이면 더해서 한 방향으로 본다)
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uXN) break;
    vec3 v = uXLamp[i] - P; float r2 = dot(v, v); vec3 l = v * inversesqrt(r2);
    acc += l * (uXK * spotA(-l, uXAxis[i], uXBeam) / r2);
  }
  return acc;
}
vec3 jewel(vec2 id) {        // 색유리 한 칸의 색: 루비·코발트·호박·에메랄드와 맑은 유리
  float h = paneHash(id + 3.0);
  return h < 0.2 ? vec3(1.5, 0.2, 0.14) : h < 0.42 ? vec3(0.2, 0.42, 1.7) : h < 0.62 ? vec3(1.35, 0.9, 0.16) : h < 0.78 ? vec3(0.16, 1.15, 0.5) : vec3(1.0, 0.96, 0.88);
}
float openSd(vec2 q, vec4 r, float arch, out vec2 g) {   // 뚫린 곳의 테두리까지 (안쪽 −). g: 테두리에서 바깥을 보는 방향. 아치는 위가 반원
  vec2 c = vec2(0.5 * (r.x + r.z), 0.5 * (r.y + r.w)), hf = vec2(0.5 * (r.z - r.x), 0.5 * (r.w - r.y));
  float yc = r.w - hf.x;
  if (arch > 0.5 && q.y > yc) { vec2 d = q - vec2(c.x, yc); float l = length(d); g = d / max(l, 1e-4); return l - hf.x; }
  vec2 d = abs(q - c) - hf;
  if (arch > 0.5) d.y = r.y - q.y;
  g = d.x > d.y ? vec2(sign(q.x - c.x), 0.0) : vec2(0.0, sign(q.y - c.y));
  return max(d.x, d.y);
}
vec2 apQ(vec3 p, int ax) { return ax == 0 ? p.xy : ax == 1 ? p.zy : p.xz; }
float apW(vec3 p, int ax) { return ax == 0 ? p.z : ax == 1 ? p.x : p.y; }
float leafK(vec2 q) { float l = 0.62 * paneNoise(q * 0.8 * uLeaf.y) + 0.38 * paneNoise(q * 2.1 * uLeaf.y + 7.0); return mix(1.0 - uLeaf.x, 1.0, smoothstep(0.3, 0.62, l)); }
vec3 paneV(vec3 P);
// 실제 창: 이 자리에서 해 쪽으로 간 선이 벽 두께의 안·바깥 면에서 모두 뚫린 곳 안이면 빛을 받는다 (벽 두께가 창 둘레에 그늘을 만든다).
// 유리창은 문틀·창짝 (테두리에서 10cm) 과 창살 (gallery.js 의 winSd 와 같은 칸), 천창은 1.06m 칸의 살이 가린다. 가장자리는 창까지 거리만큼 번진다
vec3 paneReal(vec3 P) {
  vec3 best = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= uApN) break;
    vec4 r = uApA[i], b = uApB[i], c = uApC[i];
    int ax = int(b.x + 0.5);
    float sd = apW(uLamp, ax);
    if (abs(sd) < 1e-4) continue;
    float pp = apW(P, ax), tI = (b.y - pp) / sd, tO = (b.z - pp) / sd;
    if (tO <= 0.0 || tI < -0.002) continue;
    float tG = (b.z + 0.05 * sign(b.y - b.z) - pp) / sd;
    vec2 qO = apQ(P + uLamp * tO, ax), qI = apQ(P + uLamp * tI, ax), qG = apQ(P + uLamp * tG, ax), g;
    if (c.y > 1.5) { float w = r.z - r.x, k = clamp(floor((qG.x - r.x - 0.5 * w) / c.x + 0.5), 0.0, c.y - 1.0); r.xz += k * c.x; }
    float e = 0.0055 * tG + 0.003;
    float m = (1.0 - smoothstep(-e, e, openSd(qO, r, b.w, g))) * (1.0 - smoothstep(-e, e, openSd(qI, r, b.w, g)));
    if (m <= 0.0) continue;
    vec2 cid = vec2(0.0), cs = vec2(1.0);
    if (c.z < 2.5) {                                   // 유리창
      m *= 1.0 - smoothstep(-e, e, openSd(qG, r, b.w, g) + (c.w > 0.0 ? 0.04 : 0.1));
      float wd = r.z - r.x, top = b.w > 0.5 && b.w < 1.5 ? r.w - 0.5 * wd : r.w;
      bool big = c.w > 0.0;                              // 통유리: 칸 폭 c.w, 가로 살 없이 (gallery.js 의 winSd 와 같게)
      float nx = big ? max(1.0, floor(wd / c.w + 0.5)) : max(2.0, floor(wd / 0.5 + 0.5)), ny = big ? 1.0 : max(2.0, floor((top - r.y) / 0.62 + 0.5));
      cs = vec2(wd / nx, (top - r.y) / ny);
      vec2 cq = (qG - r.xy) / cs;
      float dv = abs(fract(cq.x + 0.5) - 0.5) * cs.x, dh = !big && qG.y < top + 0.02 ? abs(fract(cq.y + 0.5) - 0.5) * cs.y : 9.0;
      float mw = big ? 0.02 : 0.013;                    // 통유리 멀리언 앞면 4cm
      m *= smoothstep(mw - e, mw + e, min(dv, dh)) * 0.9;
      cid = floor(cq);
    } else if (c.z > 3.5) {                            // 천창
      vec2 gq = (qG - r.xy) / 1.06, f = abs(fract(gq) - 0.5);
      m *= (1.0 - smoothstep(0.465 - e, 0.465 + e, max(f.x, f.y))) * (1.0 - smoothstep(-e, e, -min(min(qG.x - r.x, r.z - qG.x), min(qG.y - r.y, r.w - qG.y)) + 0.06)) * 0.88;
      cid = floor(gq); cs = vec2(1.06);
    }
    if (uSlat > 0.0 && ax != 2) m *= smoothstep(0.26 - 0.5 * e / uSlat, 0.26 + 0.5 * e / uSlat, abs(fract(qG.y / uSlat) - 0.5));   // 블라인드: 살이 반쯤 가린다
    m *= leafK(qG);
    vec3 col = vec3(m);
    if (uTint > 0.0 && c.z != 3.0) col *= mix(vec3(1.0), jewel(cid + 0.37 * floor(qG / (cs * 0.5))), uTint);   // 색유리: 창살 칸을 넷으로 나눠 색을 다르게 (유리 없이 트인 곳은 그대로)
    best = max(best, col);
  }
  return best;
}
vec3 pane(vec3 P) { return uApN > 0 ? paneReal(P) : paneV(P); }
vec3 paneV(vec3 P) {          // 이 자리에서 해 쪽으로 간 선이 옆 벽(x = uWinX)의 창을 지나면 1. 창살은 가는 띠, 가장자리는 창까지 거리만큼 번진다 (해의 시직경)
  float t = (uWinX - P.x) / uLamp.x;
  vec2 q = vec2(P.z + t * uLamp.z, P.y + t * uLamp.y), lo = uPane.xz, hi = uPane.yw, e = vec2(0.0055 * t);
  vec2 a = smoothstep(lo - e, lo + e, q) * (1.0 - smoothstep(hi - e, hi + e, q));
  vec2 cell = (hi - lo) / uPaneN, cq = (q - lo) / cell, d = abs(fract(cq + 0.5) - 0.5) * cell;
  vec2 b = smoothstep(vec2(uBar) - e, vec2(uBar) + e, d);
  float m = a.x * a.y * b.x * b.y;
  if (uArch > 0.5) {         // 칸마다 위가 둥근 아치 (반지름 = 칸 폭의 반 − 창살)
    float r = 0.5 * cell.x - uBar, yc = hi.y - r;
    if (q.y > yc) m *= 1.0 - smoothstep(r - e.x, r + e.x, length(vec2((fract(cq.x) - 0.5) * cell.x, q.y - yc)));
  }
  m *= leafK(q);              // 창밖 나뭇가지와 유리 얼룩이 빛을 가린다 (uLeaf.x 만큼)
  if (uTint <= 0.0) return vec3(m);
  vec2 ek = clamp(e / cell, 0.02, 0.5), f = fract(cq - 0.5), i0 = floor(cq - 0.5), w = smoothstep(0.5 - ek, 0.5 + ek, f);   // 이웃 칸의 색이 번져 섞인다
  vec3 g = mix(mix(jewel(i0), jewel(i0 + vec2(1, 0)), w.x), mix(jewel(i0 + vec2(0, 1)), jewel(i0 + vec2(1, 1)), w.x), w.y);
  return m * mix(vec3(1.0), g, uTint);
}
vec3 bounce(vec3 P) {        // 창빛이 벽과 바닥에서 튀어 둘레를 따뜻하게 물들인다
  if (uKind != 2) return vec3(0.0);
  vec3 d = P - uPatch;
  return uLight * uBounce * exp(-dot(d, d) / 22.0);
}
vec3 lightAt(vec3 P, out vec3 L) {
  if (uKind == 2) { L = uLamp; return uLight * pane(P); }
  vec3 v = uLamp - P; float r2 = dot(v, v);
  L = v * inversesqrt(r2);
  float k = spotK(-L) / r2;
  if (uKind == 0 && uXN == 0) return uLight * k;
  vec3 acc = k * L + spotsX(P);
  if (uKind == 0) { L = normalize(acc); return uLight * length(acc); }          // 트랙: 아래를 보는 빛 원뿔이 벽을 잘라 위가 둥근 부채꼴이 되고, 조명에서 멀어지는 만큼 아래로 옅어진다
  for (int i = -4; i <= 4; i++) {
    vec3 w = vec3(float(i) * uRow.x + uRowX, uRow.y, uRow.z) - P;   // 줄의 하나는 가운데 그림 바로 위에
    float s = inversesqrt(dot(w, w));
    acc += w * s * (uRowK * s * s * smoothstep(uRowCut.x, uRowCut.y, w.y * s));
  }
  L = normalize(acc);
  return uLight * length(acc);
}
`;

  const panoOf = (sel) => skyOf(sel).pano;
  return { ...parts, parts, find, pick, panoOf, lamp, SLIDE, pct2, dimmed, paintRGB, lightWall, lightU, lightX, skyId, spaceU, glsl, PIN_MAX };
})();

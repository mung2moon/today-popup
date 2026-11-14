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
      sun: [-.7, .27, .66], winX: 3.4, patch: [.4, 2.5, 6.6, 4.4], panes: [1, 15], bar: .075 },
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
  const temp = [
    { id: 'auto', name: '조명대로' },
    { id: '2200', name: '촛불 2200K', k: 2200 },
    { id: '2700', name: '전구 2700K', k: 2700 },
    { id: '3000', name: '3000K', k: 3000 },
    { id: '4000', name: '4000K', k: 4000 },
    { id: '5000', name: '5000K', k: 5000 },
    { id: '6500', name: '한낮 6500K', k: 6500 },
  ];
  // 조명 밝기: k 는 조명, amb 는 방 안을 도는 빛에 곱한다
  const level = [
    { id: 'normal', name: '보통', k: 1, amb: 1 },
    { id: 'low', name: '어둡게', k: .62, amb: .7 },
    { id: 'high', name: '밝게', k: 1.45, amb: 1.5 },
  ];
  // 음악이 멈추면 조명을 낮출까
  const dim = [{ id: 'on', name: '어둡게' }, { id: 'off', name: '그대로' }];
  // 바닥 반사: gloss·blur 에 곱한다
  const gloss = [
    { id: 'normal', name: '보통', k: 1, blur: 1 },
    { id: 'matte', name: '은은하게', k: .4, blur: 1.8 },
    { id: 'mirror', name: '거울처럼', k: 1.18, blur: .35 },
  ];
  // 필름 결
  const grain = [{ id: 'on', name: '켬' }, { id: 'off', name: '끔' }];
  // 가운데 그림 크기: 넓이에 곱한다 (자리가 모자라면 들어가는 만큼만 커진다)
  const size = [
    { id: 'normal', name: '보통', k: 1 },
    { id: 'small', name: '작게', k: .68 },
    { id: 'large', name: '크게', k: 1.35 },
  ];
  // 둘레 액자 크기: 넓이 범위에 곱한다. 글 판은 글씨가 읽혀야 해서 줄이지는 않는다
  const around = [
    { id: 'normal', name: '보통', k: 1 },
    { id: 'small', name: '작게', k: .7 },
    { id: 'large', name: '크게', k: 1.3 },
  ];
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
  //  open: 뒤 벽의 문 [x0, y0, x1, y1, 종류(1 문), 아치] 둘까지 (0 번이 왼쪽. 문이 하나면 1 번에)
  //  sides: 옆벽 [왼쪽, 오른쪽] 에 되풀이되는 문 [첫 가운데 z, 폭, 아래, 위, 종류, 아치, 간격] (없으면 null)
  //  win: 해가 드는 창 (2026-11-14 둘째). 옆벽 하나에 되풀이된다. 보이는 창과 벽·바닥에 떨어지는 빛이 같은 값에서 나온다 —
  //    side -1 왼쪽 벽, z 첫 창 가운데, w 폭, y [아래, 위], gap 간격, shape 0 네모 · 1 위가 둥근 아치 · 2 동그라미,
  //    panes [가로 칸, 세로 칸], bar 창살 반두께, open 유리 없이 트인 곳, blind 블라인드 (밝은 살)
  //  lights: 이 공간에 맞는 조명 (첫째가 기본, 없으면 모두). 창이 있는 공간은 그 창으로 드는 빛만 쓴다
  //  sun: 조명마다 해가 몇 번째 창(k)을 지나 뒤 벽의 [x, y] 에 닿는가. 해의 방향은 이것에서 구한다 (창과 빛 자리가 늘 맞게)
  //  skylight: 천창 [반폭 x, z0, z1, 밝기]
  const LAMPS = ['spot', 'track'];
  const space = [
    { id: 'wall', name: '벽 한 장' },
    { id: 'room', name: '닫힌 방', side: 4.9, ceil: 4.7, lights: LAMPS },
    { id: 'doors', name: '이어진 방', side: 5.2, ceil: 4.7, thick: .5, far: 8, half: 3.2, open: [[-4.72, 0, -3.48, 2.7, 1, 0], [3.48, 0, 4.72, 2.7, 1, 0]], lights: ['track', 'spot'] },
    { id: 'skylit', name: '천창', side: 4.9, ceil: 4.9, skylight: [3.2, .8, 6.4, .4], lights: LAMPS },
    // 높은 격자 창: 철제 틀에 작은 유리가 3×6 칸. 천장 가까이까지 올라간다
    { id: 'windows', name: '높은 격자 창', side: 3.8, ceil: 4.9, thick: .42, half: 3.25, lights: ['dusk', 'morning'],
      win: { side: -1, z: 1.75, w: 1.5, y: [.55, 4.2], gap: 3, shape: 0, panes: [3, 6], bar: .016 }, sun: { dusk: [0, .5, 1.75], morning: [0, -.7, .95] } },
    // 복도: 왼쪽 벽에 열십자 살의 네모 창이 줄지어 있고, 오른쪽 벽에 문
    { id: 'corridor', name: '복도', side: 3.1, ceil: 4.6, thick: .5, half: 2.75, lights: ['morning', 'dusk'], sides: [null, [2.4, 1.2, 0, 2.6, 1, 0, 3.6]],
      win: { side: -1, z: 1.45, w: 1.7, y: [1.05, 2.75], gap: 2.7, shape: 0, panes: [2, 2], bar: .028 }, sun: { morning: [0, -.3, .7], dusk: [1, .2, 1.6] } },
    // 블라인드 창: 넓은 창 하나에 가로 살 블라인드
    { id: 'blinds', name: '블라인드 창', side: 4.3, ceil: 4.7, thick: .4, half: 3.6, lights: ['dusk', 'morning'],
      win: { side: -1, z: 2.5, w: 3.1, y: [.85, 3.5], gap: 99, shape: 0, panes: [1, 18], bar: .042, blind: 1 }, sun: { dusk: [0, .3, 1.8], morning: [0, -.4, 1.2] } },
    // 둥근 창: 높이 난 동그란 창 (열십자 살). 달빛도 든다
    { id: 'oculus', name: '둥근 창', side: 3.6, ceil: 5, thick: .6, half: 3.1, lights: ['dusk', 'morning', 'moon'],
      win: { side: -1, z: 1.3, w: 1.4, y: [2.75, 4.15], gap: 2.9, shape: 2, panes: [2, 2], bar: .022 }, sun: { dusk: [0, .4, 2.1], morning: [0, -.5, 1.3], moon: [0, -.1, 1.7] } },
    // 열주 회랑: 왼쪽이 네모난 돌기둥 사이로 뜰에 트였다 (유리 없음). 뜰의 나무 그늘도 든다
    { id: 'cloister', name: '열주 회랑', side: 3.1, ceil: 4.6, thick: .6, half: 2.75, lights: ['dusk', 'morning', 'leaf'],
      win: { side: -1, z: 1.55, w: 2, y: [0, 3.55], gap: 2.6, shape: 0, panes: [1, 1], bar: 0, open: 1 }, sun: { dusk: [0, .4, 1.5], morning: [0, -.6, .6], leaf: [0, 0, 1] } },
  ];
  // 하늘 이름 (창밖 하늘은 조명에서 정한다: 창빛이면 그 빛의 하늘, 전등이면 지금 시각의 하늘)
  const sky = [{ id: 'auto', name: '자동' }];
  //  top·hor: 하늘 위쪽·지평선의 밝기 (선형, 방 안의 빛과 같은 단위), glow: 지평선에 깔린 빛, cloud: 구름, stars: 별, e: 창으로 방에 드는 하늘빛
  const SKY = {
    dawn: { top: [.2, .32, .62], hor: [1.2, .8, .62], glow: [.8, .4, .22], cloud: [1.25, .8, .7], stars: 0, e: [2.6, 2.3, 2.6] },
    day: { top: [.2, .42, .95], hor: [.9, 1.05, 1.3], glow: [.15, .15, .15], cloud: [1.5, 1.5, 1.5], stars: 0, e: [4.2, 4.8, 5.8] },
    dusk: { top: [.14, .19, .46], hor: [1.5, .6, .2], glow: [1.3, .45, .1], cloud: [1.15, .42, .28], stars: 0, e: [3, 1.8, 1.3] },
    night: { top: [.004, .008, .024], hor: [.016, .026, .055], glow: [.008, .01, .018], cloud: [.02, .026, .04], stars: .5, e: [.06, .09, .2] },
  };
  const SKY_OF_LIGHT = { dusk: 'dusk', arch: 'dusk', blinds: 'dusk', morning: 'dawn', leaf: 'day', glass: 'day', moon: 'night' };
  // 그림 앞의 벤치, 창빛이 공기에 걸려 보이는 빛줄기
  const bench = [{ id: 'off', name: '없음' }, { id: 'on', name: '벤치' }];
  const haze = [{ id: 'off', name: '끔' }, { id: 'on', name: '켬' }];

  const parts = { wall, floor, light, paint, brush, salon, frame, temp, level, dim, gloss, grain, size, around, layout, gap, vary, todo, info, pinart, space, sky, bench, haze };
  const find = (part, id) => parts[part].find((x) => x.id === id) || parts[part].find((x) => x.def) || parts[part][0];
  const PIN_MAX = 6;
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('|') : []).map((x) => String(x).trim()).filter(Boolean);
  // 설정(또는 미리보기 주소의 값)을 쓸 수 있는 모양으로. 모르는 값은 기본값이 된다
  // 공간에 맞는 조명들 (공간이 정하지 않았으면 모두)
  const lightsOf = (spaceId) => { const ls = find('space', spaceId).lights; return ls ? ls.map((id) => find('light', id)) : light; };
  function pick(g) {
    const out = Object.fromEntries(Object.keys(parts).map((k) => [k, find(k, g?.[k]).id]));
    const ok = lightsOf(out.space);
    if (!ok.some((x) => x.id === out.light)) out.light = ok[0].id;   // 공간에 맞지 않는 조명은 그 공간의 기본 조명으로
    out.hex = /^#[0-9a-f]{6}$/i.test(g?.hex || '') ? g.hex.toLowerCase() : '#33414f';
    out.pins = list(g?.pins).slice(0, PIN_MAX);
    out.frames = list(g?.frames);
    out.shuffle = Math.max(0, Math.floor(+g?.shuffle || 0));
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
    const l = find('light', sel.light), t = find('temp', sel.temp), lv = find('level', sel.level);
    const out = { ...l, power: l.power * lv.k, ambient: l.ambient * lv.amb, space: find('space', sel.space) };   // 창이 있는 공간이면 창빛이 그 창으로 든다 (lightU)
    if (t.k) {
      out.color = tempColor(t.k, l.color);
      if (l.kind < 2) { const f = tempColor(t.k, l.fill); out.fill = l.fill.map((v, i) => .3 * v + .7 * f[i]); }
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
    const sp = find('space', sel.space), k = SKY[skyId(sel)], z4 = [0, 0, 0, 0], c = paintRGB(sel), m = Math.max(...l.color);
    const op = [0, 1].map((i) => sp.open?.[i]), sd = [0, 1].map((i) => sp.sides?.[i]), gp = [[1, 1, .02, 0], [1, 1, .02, 0]];
    const w = sp.win;
    if (w) {                       // 해가 드는 창은 옆벽의 되풀이 문·창 자리 하나를 쓴다. 창살은 uSdC 로 (빛과 같은 값)
      const i = w.side < 0 ? 0 : 1;
      sd[i] = [w.z, w.w, w.y[0], w.y[1], w.open ? 3 : 2, w.shape || 0, w.gap];
      gp[i] = [...w.panes, Math.max(w.bar, .012), w.blind ? 1 : 0];
    }
    return {
      uSdC: { v: gp.flat(), n: 4 },
      uRoom: [sp.side || 0, sp.ceil || 0, sp.thick || .45, sp.far || 8],
      uOpA: { v: op.flatMap((o) => (o ? o.slice(0, 4) : z4)), n: 4 }, uOpB: { v: op.flatMap((o) => (o ? [o[4], o[5], 0, 0] : z4)), n: 4 },
      uSdA: { v: sd.flatMap((o) => (o ? o.slice(0, 4) : z4)), n: 4 }, uSdB: { v: sd.flatMap((o) => (o ? [o[4], o[5], o[6], 0] : z4)), n: 4 },
      uSkyL: sp.skylight || z4,
      uSkyTop: k.top, uSkyHor: k.hor, uSkyGlow: k.glow, uSkyCloud: k.cloud, uSkyE: k.e, uStars: k.stars,
      uFarCol: [.55 * c[0] + .45 * c[1], .55 * c[1] + .45 * c[2], .55 * c[2] + .45 * c[0]].map((v) => v * 1.3),
      uFarLight: l.color.map((v) => (v / m) * 1.3 * (.5 + .5 * lit)),
      uBench: sel.bench === 'on' ? 1 : 0, uHaze: sel.haze === 'on' ? 1 : 0,
    };
  }

  // 조명 값을 셰이더에 넣을 모양으로. lit: 재생 상태에 따른 밝기 (1 재생, 낮을수록 멈춤),
  // at: 가운데 그림의 가운데 [x, y] (m). 살롱식으로 걸면 가운데 그림도 옆으로 옮겨 가서 조명이 따라간다 (숫자 하나면 x 0 에 그 높이)
  function lightU(l, lit, at) {
    const [hx, hy] = Array.isArray(at) ? at : [0, at];
    const u = { uKind: { int: l.kind }, uLight: l.color.map((v) => v * l.power * lit), uAmb: l.fill.map((v) => v * l.ambient * (.4 + .6 * lit)) };
    if (l.kind < 2) {
      const z = (l.lampH - hy) * Math.tan(rad(l.aim)), ax = unit([0, hy - l.lampH, -z]);
      Object.assign(u, { uLamp: [hx, l.lampH, z], uAxis: ax, uBeam: rad(l.beam), uFlag: rad(l.flag) });
      if (l.row) Object.assign(u, { uRow: [l.row.gap, l.row.high, l.row.off], uRowX: hx, uRowCut: l.row.edge.map((d) => Math.cos(rad(d))).reverse(), uRowK: l.row.power / l.power });
      return u;
    }
    const sp = l.space;
    if (sp?.win) {
      // 공간의 창으로 드는 빛: 해는 k 번째 창 가운데에서 뒤 벽의 [x, y] 로 온다. 창은 옆벽 안쪽 면(x = X)과 바깥 면에서 한 번씩 봐서 벽 두께가 빛을 깎는다
      const w = sp.win, [k, ax, ay] = sp.sun?.[l.id] || [0, 0, 1.8], X = w.side * sp.side, zc = w.z + k * w.gap;
      const s = unit([X - ax, (w.y[0] + w.y[1]) / 2 - ay, zc]);
      return Object.assign(u, { uLamp: s, uWinX: X, uBar: w.bar, uPaneN: w.panes, uPatch: [ax, ay], uPane: [w.z - w.w / 2, w.z + w.w / 2, w.y[0], w.y[1]],
        uArch: [0, 2, 3][w.shape || 0], uTint: 0, uLeaf: l.leaf || [.2, 1], uWinRep: [w.gap, sp.thick || .45] });
    }
    // 창: 벽의 점 (x, y) 에서 해 쪽으로 간 선이 창 벽 (x = X) 과 만나는 자리 (z, y). 벽에 떨어질 그림(patch)에서 거꾸로 창의 자리를 구한다
    const s = unit(l.sun), X = (l.side || -1) * l.winX, [cx, cy, w, h] = l.patch;
    const tz = (x) => ((X - x) / s[0]) * s[2], z0 = tz(cx - w / 2), z1 = tz(cx + w / 2), y = cy + ((X - cx) / s[0]) * s[1];
    return Object.assign(u, { uLamp: s, uWinX: X, uBar: l.bar, uPaneN: l.panes, uPatch: [cx, cy], uPane: [Math.min(z0, z1), Math.max(z0, z1), y - h / 2, y + h / 2],
      uArch: l.arch ? 1 : 0, uTint: l.tint || 0, uLeaf: l.leaf || [.34, 1], uWinRep: [0, 0] });
  }

  // 작은 액자마다 하나씩 더하는 핀 조명 (창빛에는 없다). at: 액자 가운데 [[x, y], ...] (m). 가운데 그림이 주인공이라 조금 약하고 넓다.
  // 여덟까지. 넷보다 많으면 빛 웅덩이가 겹쳐 무리 전체가 밝아지므로 하나하나를 줄인다 (넷일 때와 모은 빛이 비슷하게)
  const XMAX = 8;
  function lightX(l, at) {
    const n = l.kind < 2 ? Math.min(XMAX, at.length) : 0, lamp = [], axis = [];
    for (let i = 0; i < XMAX; i++) {
      const [x, y] = at[i] || [0, 1.5], z = (l.lampH - y) * Math.tan(rad(l.aim));
      lamp.push(x, l.lampH, z); axis.push(...unit([0, y - l.lampH, -z]));
    }
    return { uXLamp: { v: lamp, n: 3 }, uXAxis: { v: axis, n: 3 }, uXN: { int: n }, uXK: .3 * Math.sqrt(4 / Math.max(4, n)), uXBeam: rad(l.beam * 1.45) };
  }

  // 벽 어느 자리에 오는 빛. L 에 빛이 오는 방향을 돌려준다. 받는 빛의 세기 = 돌려준 값 × max(n·L, 0)
  const glsl = `
uniform int uKind;
uniform vec3 uLamp, uAxis, uLight, uRow;
uniform float uBeam, uFlag, uWinX, uBar, uRowK, uRowX, uArch, uTint;
uniform vec2 uPaneN, uPatch, uRowCut, uLeaf;
uniform vec4 uPane;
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
uniform vec2 uWinRep;        // 공간의 창: 되풀이 간격 (0 이면 창 하나), 벽 두께. 벽 한 장일 때는 0
float winM(float X, vec3 P, bool bars, out vec2 q, out vec2 cq, out vec2 cell) {   // 해 쪽으로 간 선이 x = X 면의 창 자리를 지나면 1
  float t = max((X - P.x) / uLamp.x, 0.0);
  q = vec2(P.z + t * uLamp.z, P.y + t * uLamp.y);
  vec2 lo = uPane.xz, hi = uPane.yw, e = vec2(0.0055 * t + 0.002);
  if (uWinRep.x > 0.0) q.x -= max(0.0, floor((q.x - 0.5 * (lo.x + hi.x)) / uWinRep.x + 0.5)) * uWinRep.x;   // 되풀이되는 창은 첫 창으로 접는다
  vec2 a = smoothstep(lo - e, lo + e, q) * (1.0 - smoothstep(hi - e, hi + e, q));
  cell = (hi - lo) / uPaneN; cq = (q - lo) / cell;
  vec2 d = abs(fract(cq + 0.5) - 0.5) * cell, b = bars ? smoothstep(vec2(uBar) - e, vec2(uBar) + e, d) : vec2(1.0);
  float m = a.x * a.y * b.x * b.y;
  if (uArch > 0.5 && uArch < 1.5) {         // 칸마다 위가 둥근 아치 (반지름 = 칸 폭의 반 − 창살)
    float r = 0.5 * cell.x - uBar, yc = hi.y - r;
    if (q.y > yc) m *= 1.0 - smoothstep(r - e.x, r + e.x, length(vec2((fract(cq.x) - 0.5) * cell.x, q.y - yc)));
  } else if (uArch > 1.5) {                 // 창 전체가 아치 (2) 나 동그라미 (3)
    float r = 0.5 * (hi.x - lo.x), yc = uArch > 2.5 ? 0.5 * (lo.y + hi.y) : hi.y - r;
    if (uArch > 2.5 || q.y > yc) m *= 1.0 - smoothstep(r - e.x, r + e.x, length(vec2(q.x - 0.5 * (lo.x + hi.x), q.y - yc)));
  }
  return m;
}
vec3 pane(vec3 P) {          // 이 자리에서 해 쪽으로 간 선이 옆 벽(x = uWinX)의 창을 지나면 1. 창살은 가는 띠, 가장자리는 창까지 거리만큼 번진다 (해의 시직경)
  vec2 q, cq, cell, q2, c2, l2;
  float m = winM(uWinX, P, true, q, cq, cell);
  if (uWinRep.y > 0.0 && m > 0.0) m *= winM(uWinX + sign(uWinX) * uWinRep.y, P, false, q2, c2, l2);   // 벽 두께: 바깥 면의 창 자리도 지나야 한다
  float leaf = 0.62 * paneNoise(q * 0.8 * uLeaf.y) + 0.38 * paneNoise(q * 2.1 * uLeaf.y + 7.0);   // 창밖 나뭇가지와 유리 얼룩이 빛을 가린다 (uLeaf.x 만큼)
  m *= mix(1.0 - uLeaf.x, 1.0, smoothstep(0.3, 0.62, leaf));
  if (uTint <= 0.0) return vec3(m);
  vec2 ek = clamp(vec2(0.0055 * max((uWinX - P.x) / uLamp.x, 0.0)) / cell, 0.02, 0.5), f = fract(cq - 0.5), i0 = floor(cq - 0.5), w = smoothstep(0.5 - ek, 0.5 + ek, f);   // 이웃 칸의 색이 번져 섞인다
  vec3 g = mix(mix(jewel(i0), jewel(i0 + vec2(1, 0)), w.x), mix(jewel(i0 + vec2(0, 1)), jewel(i0 + vec2(1, 1)), w.x), w.y);
  return m * mix(vec3(1.0), g, uTint);
}
vec3 bounce(vec3 P) {        // 창빛이 벽과 바닥에서 튀어 둘레를 따뜻하게 물들인다
  if (uKind != 2) return vec3(0.0);
  vec3 d = P - vec3(uPatch, 0.0);
  return uLight * 0.07 * exp(-dot(d, d) / 22.0);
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

  return { ...parts, parts, find, pick, lightsOf, lamp, dimmed, paintRGB, lightWall, lightU, lightX, skyId, spaceU, glsl, PIN_MAX };
})();

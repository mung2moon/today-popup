// Loggia 하늘의 달력·날씨표. 바탕(loggia.js)과 설정(settings.js)이 같이 읽는다.
// 무엇을 정하나: 해·달의 자리(지금 시각·계절·날씨 지역에서), 계절의 섞임, 이 시각에 무슨 날씨인가(랜덤이면 시각에서 바로 계산).
// 랜덤 날씨는 타이머가 아니라 시각의 함수다: 시간을 칸(pace 초)으로 자르고 칸 번호를 씨앗으로 고른다.
// 그래서 바탕화면이 덮였다가 다시 보여도 멈췄던 데서 이어지지 않고 그 시각의 날씨가 바로 나온다.
window.LOGGIA = (() => {
  const R = Math.PI / 180;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const hash = (a, b = 0) => {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 7) | 0, 0xc2b2ae35);
    h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2f); h ^= h >>> 13; h = Math.imul(h, 0x165667b1); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };

  // --- 날씨표 ------------------------------------------------------------------------------------
  // 값은 [낮은 끝, 높은 끝] 이면 칸마다 그 사이에서 고르고, 숫자면 그대로. 없는 값은 0.
  //   cover 구름 양, kind 구름 모양(0 낮고 납작 ~ 1 뭉게구름 ~ 1.5 소나기구름), dark 구름이 어두운 정도, cirrus 높은 새털구름
  //   rain·snow 내리는 양, fog 안개, aurora 오로라, meteor 유성, bow 무지개, petals·leaves 날리는 것, bolt 번개, wind 바람 세기
  const BASE = { cover: 0, kind: .5, dark: 0, cirrus: 0, rain: 0, snow: 0, fog: 0, aurora: 0, meteor: 0, bow: 0, petals: 0, leaves: 0, bolt: 0, wind: 1 };
  const STATES = [
    { id: 'clear', ko: '맑음', en: 'Clear sky', cover: [.08, .24], kind: .85, cirrus: [.25, .7], wind: [.5, 1] },
    { id: 'clouds', ko: '구름', en: 'Drifting clouds', cover: [.36, .5], kind: .9, cirrus: [.1, .45], wind: [.8, 1.4] },
    { id: 'fog', ko: '안개', en: 'Fog', cover: [.55, .75], kind: .1, dark: .08, fog: [.72, 1], wind: [.3, .6] },
    { id: 'rain', ko: '비', en: 'Rain', cover: [.86, 1], kind: .3, dark: [.42, .62], rain: [.35, 1], wind: [.8, 1.6] },
    { id: 'storm', ko: '천둥번개', en: 'Thunderstorm', cover: [.95, 1], kind: 1.5, dark: [.78, .95], rain: [.72, 1], bolt: 1, wind: [1.6, 2.4] },
    { id: 'snow', ko: '눈', en: 'Snow', cover: [.85, 1], kind: .15, dark: [.1, .28], snow: [.3, 1], wind: [.4, 1.8] },
    { id: 'aurora', ko: '오로라', en: 'Aurora', cover: [0, .1], kind: .3, aurora: [.75, 1], wind: [.3, .6], night: 1 },
    { id: 'meteor', ko: '유성우', en: 'Meteor shower', cover: [0, .08], kind: .3, meteor: 1, wind: [.3, .6], night: 1 },
    { id: 'bow', ko: '무지개', en: 'Rainbow', cover: [.5, .62], kind: .6, dark: .42, bow: 1, wind: [.6, 1], day: 1 },
    { id: 'petals', ko: '꽃잎', en: 'Drifting petals', cover: [.1, .4], kind: .7, cirrus: [.2, .5], petals: [.6, 1], wind: [1, 1.8] },
    { id: 'leaves', ko: '낙엽', en: 'Falling leaves', cover: [.15, .5], kind: .7, cirrus: [.1, .4], leaves: [.6, 1], wind: [1.4, 2.2] },
  ];
  const byId = Object.fromEntries(STATES.map((s) => [s.id, s]));

  // 얼마나 자주 나오나: [봄, 여름, 가을, 겨울]. 맑음·구름 외의 몫이 2/3 쯤 되게 잡았다 (꽤 자주 보이게)
  const WEIGHT = {
    clear: [3, 3, 3.5, 3], clouds: [3, 3, 3, 2.5], fog: [1.2, .8, 1.5, 1.2],
    rain: [3, 3.5, 2.5, .4], storm: [1.4, 3.2, 1.2, .2], snow: [.4, 0, .7, 6.5],
    aurora: [2.6, 2.6, 2.6, 2.6], meteor: [1.8, 1.8, 1.8, 1.8], bow: [1.2, 1.8, 1, .2],
    petals: [3.5, 0, 0, 0], leaves: [0, 0, 3.5, .3],
  };

  // 칸 길이 (초). 전환은 칸 앞부분에서 서서히
  const PACE = { slow: 900, often: 240, fast: 90 };

  // --- 계절 -------------------------------------------------------------------------------------
  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const FIX_DOY = { spring: 110, summer: 201, autumn: 293, winter: 20 };      // 계절을 고정하면 해의 길을 이 날로 (4/20, 7/20, 10/20, 1/20)
  const doyOf = (d) => Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  // 달력의 네 봉우리 사이를 잇는다 → [봄, 여름, 가을, 겨울] (합 1). 11월 초면 가을 쪽에 겨울이 조금 섞인다
  function seasonOfDoy(doy) {
    const peak = [106, 197, 288, 15 + 365], w = [0, 0, 0, 0];
    const x = doy < peak[0] ? doy + 365 : doy;
    for (let i = 0; i < 4; i++) {
      const a = peak[i], b = peak[(i + 1) % 4] + (i === 3 ? 365 : 0);
      if (x >= a && x < b) { const t = smooth(a + (b - a) * .3, b - (b - a) * .3, x); w[i] = 1 - t; w[(i + 1) % 4] = t; return w; }
    }
    return [0, 0, 0, 1];
  }
  const seasonW = (d, look) => (SEASONS.includes(look.season) ? SEASONS.map((s) => +(s === look.season)) : seasonOfDoy(doyOf(d)));

  // --- 해·달 -----------------------------------------------------------------------------------
  // 창은 남쪽을 본다고 친다. 시야가 좁아서 해의 방위·높이를 그대로 쓰면 해가 창에 거의 안 보이므로,
  // 방위는 0.3배로 눌러 해가 왼쪽 창에서 떠서 오른쪽 창으로 지게 하고, 높이도 0.62배로 눌러 겨울 한낮엔 창 위쪽에 걸리고 여름 한낮엔 창 위로 벗어나게 한다
  const AZ_K = .3, EL_K = .62;
  function sunPos(d, lat, lon, doy) {
    const g = 2 * Math.PI / 365 * (doy - 1);
    const eqt = 229.18 * (.000075 + .001868 * Math.cos(g) - .032077 * Math.sin(g) - .014615 * Math.cos(2 * g) - .040849 * Math.sin(2 * g));
    const decl = .006918 - .399912 * Math.cos(g) + .070257 * Math.sin(g) - .006758 * Math.cos(2 * g) + .000907 * Math.sin(2 * g);
    const min = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    const tst = min + eqt + 4 * lon + d.getTimezoneOffset();
    const ha = (tst / 4 - 180) * R;
    return polar(lat * R, decl, ha);
  }
  function polar(lat, decl, ha) {
    const sinE = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
    const el = Math.asin(clamp(sinE, -1, 1));
    const az = Math.atan2(-Math.sin(ha) * Math.cos(decl), Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(ha));
    return { el: el / R, az: (az / R + 360) % 360 };
  }
  // 달: 위상은 삭망월로, 자리는 해보다 위상만큼 늦게 뜨는 것으로 어림 (몇 도 오차는 창밖에서 보이지 않는다)
  const moonAge = (d) => { const jd = d.getTime() / 864e5 + 2440587.5; return (((jd - 2451550.1) / 29.530588853) % 1 + 1) % 1; };
  function moonPos(d, lat, lon, doy, age) {
    const min = d.getHours() * 60 + d.getMinutes() + d.getTimezoneOffset() + 4 * lon;
    const ha = (min / 4 - 180 - age * 360) * R;
    const decl = 23.44 * R * Math.sin(2 * Math.PI * ((doy - 81) / 365 + age));
    return polar(lat * R, decl, ha);
  }
  // 창 쪽 방향 벡터 (방 좌표: x 오른쪽, y 위, z 방 안쪽. 창밖은 z < 0). a: 왼쪽(-)~오른쪽(+) 각, e: 높이 (도)
  const dirOf = (a, e) => [Math.sin(a * R) * Math.cos(e * R), Math.sin(e * R), -Math.cos(a * R) * Math.cos(e * R)];
  const squeeze = (p) => { const rel = ((p.az - 180 + 540) % 360) - 180; return [rel * AZ_K, p.el > 0 ? p.el * EL_K : p.el]; };

  // 시간을 고정했을 때 해·달의 자리 [왼쪽-오른쪽 각, 높이]. 새벽은 왼쪽 창, 노을은 오른쪽 창
  const FIX_TIME = {
    dawn: { sun: [-24, 6], moon: [20, 12] },
    day: { sun: [-7, 44], moon: [40, -30] },
    dusk: { sun: [23, 6.5], moon: [-16, 9] },
    night: { sun: [10, -34], moon: [6, 15] },
  };

  // --- 지금 날씨 ---------------------------------------------------------------------------------
  // only: 이 날씨들 안에서만 고른다 (없으면 모두. Cielo 가 설정에서 고른 것). floor: 고른 것은 철이 아니어도 적어도 이만큼의 몫을 받는다
  function rawPick(i, sw, night, only = null, floor = 0) {
    const w = STATES.map((s) => {
      if (only && !only.includes(s.id)) return 0;
      if (s.night && !night) return 0;
      if (s.day && night) return 0;
      return Math.max(WEIGHT[s.id].reduce((acc, v, k) => acc + v * sw[k], 0), floor);
    });
    const sum = w.reduce((a, b) => a + b, 0);
    if (sum <= 0) return only?.length ? only[Math.floor(hash(i, 1) * only.length)] : 'clear';   // 고른 것이 모두 지금(낮·밤)은 못 나오는 것: env 가 낮·밤을 맞춘다
    let x = hash(i, 1) * sum;
    for (let k = 0; k < w.length; k++) { x -= w[k]; if (x <= 0) return STATES[k].id; }
    return 'clear';
  }
  // 칸 i 의 날씨. 앞 칸과 같은 특별한 날씨가 이어지지 않게 하고, 낮에 비가 그치면 무지개가 잘 뜬다
  function pickAt(i, sw, nightAt, only = null, floor = 0) {
    const night = nightAt(i);
    let id = rawPick(i, sw, night, only, floor);
    const before = rawPick(i - 1, sw, nightAt(i - 1), only, floor);
    const calm = ['clouds', 'clear'].filter((x) => !only || only.includes(x));
    if (before === id && id !== 'clear' && id !== 'clouds' && calm.length) id = calm[hash(i, 2) < .5 ? 0 : calm.length - 1];
    if ((before === 'rain' || before === 'storm') && !night && hash(i, 3) < .42 && (!only || only.includes('bow'))) id = 'bow';
    return id;
  }
  function paramsOf(id, seed) {
    const s = byId[id] || byId.clear, out = { ...BASE };
    Object.keys(BASE).forEach((k, n) => {
      const v = s[k];
      if (Array.isArray(v)) out[k] = lerp(v[0], v[1], hash(seed, 40 + n));
      else if (v != null) out[k] = v;
    });
    return out;
  }
  const mixP = (a, b, t, late) => {
    const out = {};
    for (const k in BASE) {
      // 구름이 먼저 몰려오고 비·눈·번개는 그 뒤에 온다. 그칠 때는 비·눈이 먼저 그친다
      const fall = k === 'rain' || k === 'snow' || k === 'bolt' || k === 'petals' || k === 'leaves' || k === 'aurora' || k === 'meteor' || k === 'bow';
      const f = fall ? (b[k] > a[k] ? smooth(late, 1, t) : smooth(0, 1 - late, t)) : smooth(0, .8, t);
      out[k] = lerp(a[k], b[k], f);
    }
    return out;
  };

  // 지금 하늘 전체. look: { time, season, sky, pace, only?, floor? }, now: ms, place: { lat, lon }
  function env(now, look, place, slotBias = 0) {
    const d = new Date(now);
    const only = Array.isArray(look.only) && look.only.some((x) => byId[x]) ? look.only.filter((x) => byId[x]) : null, floor = look.floor || 0;
    const lat = place?.lat ?? 37.57, lon = place?.lon ?? 126.98;
    const doy = SEASONS.includes(look.season) ? FIX_DOY[look.season] : doyOf(d);
    const sw = seasonW(d, look);
    const fix = FIX_TIME[look.time];

    const L = (PACE[look.pace] || PACE.often) * 1000;
    const sunElAt = (ms) => {                      // 칸이 시작할 때 밤인가. 시간을 고정했으면 그 시간으로
      if (fix) return fix.sun[1];
      const dd = new Date(ms);
      return sunPos(dd, lat, lon, SEASONS.includes(look.season) ? FIX_DOY[look.season] : doyOf(dd)).el;
    };
    const nightAt = (i) => sunElAt(i * L) < -5;

    // 날씨: 하나 고정이면 그것, 랜덤이면 칸마다
    let P, id, prevId = null, tr = 1;
    if (look.sky && look.sky !== 'random' && byId[look.sky]) {
      id = look.sky;
      P = paramsOf(id, 12345);
      for (const k of ['rain', 'snow', 'petals', 'leaves', 'cover']) if (P[k] > 0 && byId[id][k]) P[k] = byId[id][k][1] * (k === 'cover' ? 1 : .8);   // 고정이면 충분히 보이게
    } else {
      const i = Math.floor(now / L) + slotBias;
      id = pickAt(i, sw, nightAt, only, floor);
      prevId = pickAt(i - 1, sw, nightAt, only, floor);
      const age = (now / L + slotBias - i) * L / 1000;
      const dur = Math.min(55, L / 1000 * .25);
      tr = clamp(age / dur);
      P = mixP(paramsOf(prevId, i - 1), paramsOf(id, i), tr, .45);
    }

    // 해·달
    let sunA, sunE, moonA, moonE, age = moonAge(d);
    if (fix) {
      [sunA, sunE] = fix.sun; [moonA, moonE] = fix.moon;
      if (look.time === 'night' && Math.abs(age - .5) > .42) age = .3;       // 늘 밤인데 삭이면 달이 안 보이니 초승달쯤으로
    } else {
      [sunA, sunE] = squeeze(sunPos(d, lat, lon, doy));
      [moonA, moonE] = squeeze(moonPos(d, lat, lon, doy, age));
    }
    // 밤에만 보이는 것을 고정으로 골랐는데 낮이면, 고른 것을 보여 주려고 밤으로 만든다
    const random = !(look.sky && look.sky !== 'random' && byId[look.sky]);
    const nightOnly = (random ? only?.every((x) => byId[x].night) : byId[look.sky]?.night) && sunE > -14;   // 랜덤 후보가 모두 밤 것이어도
    if (nightOnly) { sunE = -34; sunA = 10; moonA = 6; moonE = 15; if (Math.abs(age - .5) > .42) age = .3; }
    const dayOnly = (random ? only?.every((x) => byId[x].day) : byId[look.sky]?.day) && sunE < 14;
    if (dayOnly) { sunE = 30; sunA = -12; }

    return {
      id, prevId, tr, P, season: sw, moonAge: age, sunA, sunE, moonA, moonE,
      sunDir: dirOf(sunA, sunE), moonDir: dirOf(moonA, moonE), label: labelOf(id, sunE, sw),
    };
  }

  const dayPart = (e) => (e < -6 ? 'night' : e < 7 ? 'twilight' : 'day');
  function labelOf(id, e, sw) {
    const s = byId[id] || byId.clear;
    const m = sw.indexOf(Math.max(...sw));
    const part = dayPart(e);
    const when = part === 'night' ? 'night' : part === 'twilight' ? 'twilight' : ['spring', 'summer', 'autumn', 'winter'][m] + ' day';
    return s.id === 'clear' && part === 'night' ? 'Clear night' : `${s.en}, ${when}`;
  }

  return { STATES, byId, BASE, SEASONS, PACE, hash, clamp, lerp, smooth, env, seasonW, dirOf, moonAge, sunPos };
})();

// Court 테마의 해. 바탕화면(court.js)과 위젯 판(court-tab.js)이 같이 쓴다.
// 해는 늘 낮게 떠 있다고 가정하고(그림자가 화면 대부분을 채우게), 실제 일출·일몰 사이에 방향만 돈다.
// 일출·일몰은 서울 기준으로 날마다 계산한다 (NOAA 근사식, 몇 분 오차)
const COURT_LAT = 37.57, COURT_LON = 126.98;

// 설정의 Court 꾸미기 (looks.court.sun): 'real' 실제 해 따라 · 'day' 늘 낮 (24시간 동안 그림자가 아침→저녁으로 한 번 돈다) · 'night' 늘 밤 (조명).
// 바탕 창(court.js)과 위젯 창(settings.js)이 각자 window.COURT_SUN 에 넣는다
function courtSun(d = new Date(), mode = window.COURT_SUN || 'real') {
  const R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const g = 2 * Math.PI / 365 * (doy - 1);
  const eqt = 229.18 * (.000075 + .001868 * Math.cos(g) - .032077 * Math.sin(g) - .014615 * Math.cos(2 * g) - .040849 * Math.sin(2 * g));
  const decl = .006918 - .399912 * Math.cos(g) + .070257 * Math.sin(g) - .006758 * Math.cos(2 * g) + .000907 * Math.sin(2 * g);
  const lat = COURT_LAT * R;
  const ha = Math.acos(Math.cos(90.833 * R) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl)) / R;
  const tz = -d.getTimezoneOffset();
  const rise = (720 - 4 * (COURT_LON + ha) - eqt + tz) / 60, set = (720 - 4 * (COURT_LON - ha) - eqt + tz) / 60;
  const h = d.getHours() + d.getMinutes() / 60;
  if (mode === 'night') return { rise, set, dayK: 0, dev: 0, golden: 0 };
  if (mode === 'day') {
    const f = h / 24;
    return { rise, set, dayK: 1, dev: (-55 + 110 * f) * R, golden: clamp(1 - Math.min(f, 1 - f) * 24 / 2.5, 0, 1) };
  }
  return {
    rise, set,
    dayK: clamp(Math.min(h - (rise - .5), (set + .5) - h), 0, 1),              // 1 = 낮, 0 = 밤. 일출·일몰 앞뒤 30분씩 섞인다
    dev: clamp(-55 + 110 * (h - rise) / (set - rise), -55, 55) * R,           // 그림자가 기우는 각도 (아침 = 서쪽 = 왼쪽)
    golden: clamp(1 - Math.min(h - rise, set - h) / 2.5, 0, 1),               // 해 뜬 직후·지기 전 2.5시간은 더 노랗게
  };
}

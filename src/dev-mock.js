// 앱 밖(일반 브라우저)에서 열었을 때만 쓰는 예시 데이터. 화면을 빨리 확인하려는 용도다.
if (!window.__TAURI__) {
  const data = {
    today: {
      name: 'Jimin',
      todos: [
        { id: '1', project: 'fado-cage', text: 'Beeplastic 답장 확인하기', done: false },
        { id: '2', project: 'fado-cage', text: '아코박스 투명 색판인지 확인하기', done: false },
        { id: '3', project: 'fado-cage', text: 'JLCCNC 금속 견적 받기 (선택)', done: true },
        { id: '4', project: 'desk-clock', text: 'JLCPCB 결제하기', done: false },
        { id: '6', project: 'fado-cage', text: '나사봉·스페이서·캡너트 주문하기', done: false },
        { id: '5', project: 'fado-cage', text: '판 두께 맞춰 도면 다시 뽑기', done: false },
      ],
      projects: [
        ['desk-clock', '진행 중', 'active'], ['fado-cage', '배송 대기', 'wait'], ['flix-drone', '진행 중', 'active'],
        ['today-popup', '진행 중', 'active'], ['sand-toy', '계획 중', 'plan'], ['kakao-adblock', '진행 중', 'active'],
        ['gimbal-tracker', '중단', 'paused'], ['desk-monitor', '보관', 'done'], ['oled-video', '완료됨', 'done'], ['tray', '완료됨', 'done'],
      ].map(([name, label, kind]) => ({ name, label, kind })),
    },
    weather: { temp: 16.4, high: 24, low: 14, code: 51, is_day: false },
    news: [
      { label: 'World', source: 'Reuters', title: 'Example: the biggest world story of the day goes here', link: '#' },
      { label: 'Cars', source: 'Carscoops', title: 'Example: Citroen is reviving the iconic 2CV as an affordable EV', link: '#' },
      { label: 'Making', source: 'All3DP', title: 'Example: Bambu Lab launches PETG Matte with PLA-like printing', link: '#' },
    ],
  };
  // 설정 창: 저장하면 이 안에만 남는다
  data.get_config = {
    name: 'Jimin', worklog: 'C:\dev\WORKLOG.md', projects_dir: 'C:\dev', theme: null, wall: true, greet: true, gallery: { wall: 'plaster', floor: 'granite', light: 'spot', paint: 'charcoal', brush: 'auto' },
    news: data.news.map((n) => ({ label: n.label, query: n.label === 'World' ? '@world' : `${n.label} when:7d` })),
    weather: { name: '천안', lat: 36.815, lon: 127.114 },
    picks: [{ source: 'Dezeen', url: 'https://www.dezeen.com/design/furniture/feed/' }, { source: 'Yanko Design', url: 'https://www.yankodesign.com/feed/' }],
    looks: {},
  };
  data.save_config = ({ cfg }) => { data.get_config = cfg; };
  data.find_place = ({ query }) => (query === '없음' ? [] : [{ name: `${query}시`, detail: '충청남도, 대한민국', lat: 36.8151, lon: 127.1139 }, { name: query, detail: '강원도, 조선민주주의인민공화국', lat: 38.499, lon: 126.901 }]);
  data.open_path = () => {};
  data.now_playing = ({ have }) => {
    const key = 'Interstellar Overdrive|Pink Floyd - Topic|Chrome';
    return { key, title: 'Rainy Day Jazz Piano Vinyl Set // Smooth & Cozy [4K / 50 minutes of mellow music]', artist: 'Pink Floyd - Topic', app: 'Chrome', playing: true, position: 142, duration: 581,
      thumb: have === key ? null : 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#3a2418"/><circle cx="160" cy="90" r="60" fill="#e0432e"/></svg>') };
  };
  data.media_control = () => {};
  // 체크는 이 안에만 남는다. 창 크기는 미리보기 틀(court-preview.html)이 받아 iframe 크기를 맞춘다
  data.set_check = ({ id, done }) => { const t = data.today.todos.find((x) => x.id === id); if (t) t.done = done; };
  data.place = ({ width, height }) => { if (parent !== window) parent.postMessage({ type: 'mock-place', width, height }, '*'); };
  window.__MOCK__ = true;
  // 핀 보드: 쪽마다 비율이 제각각인 예시 이미지 24장
  data.pins = () => Array.from({ length: 24 }, (_, i) => {
    const h = 160 + ((i * 97) % 220), hue = (i * 47) % 360;
    return { source: ['Dezeen', 'Yanko Design', 'designboom'][i % 3], title: `Example pin ${i + 1}: a chair, a lamp or a shelf`,
      link: `#${Math.random()}`,
      image: 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="${h}"><rect width="240" height="${h}" fill="hsl(${hue},30%,80%)"/></svg>`) };
  });
  window.__TAURI__ = { core: { invoke: async (cmd, args) => (typeof data[cmd] === 'function' ? data[cmd](args) : cmd in data ? structuredClone(data[cmd]) : undefined) } };
}
if (window.__MOCK__) {
  // 바탕화면 대신: 파란 하늘 + 초록 언덕
  document.documentElement.style.background =
    'radial-gradient(140% 60% at 30% 118%, #5f9a2f 0 45%, transparent 45.3%), radial-gradient(30% 12% at 20% 22%, rgba(255,255,255,.85), transparent 70%), linear-gradient(#2f6fe0, #7fb0f2 70%)';
}

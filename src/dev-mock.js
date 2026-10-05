// 앱 밖(일반 브라우저)에서 열었을 때만 쓰는 예시 데이터. 화면을 빨리 확인하려는 용도다.
if (!window.__TAURI__) {
  const img = (hue) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="224"><rect width="224" height="224" fill="hsl(${hue},25%,82%)"/><rect x="62" y="70" width="100" height="84" rx="10" fill="hsl(${hue},20%,62%)"/></svg>`);
  const data = {
    today: {
      name: 'Jimin', date: '2026-09-25 (금)',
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
        ['today-popup', '진행 중', 'active'], ['sand-toy', '계획 중', 'plan'], ['tray', '배송 대기', 'wait'],
        ['kakao-adblock', '완료됨', 'done'], ['oled-video', '완료됨', 'done'],
      ].map(([name, label, kind]) => ({ name, label, kind })),
    },
    weather: { place: '천안', temp: 16.4, high: 24, low: 14, code: 51, is_day: false },
    news: [
      { label: 'World', source: 'Reuters', title: 'Example: the biggest world story of the day goes here', link: '#' },
      { label: 'Cars', source: 'Carscoops', title: 'Example: Citroen is reviving the iconic 2CV as an affordable EV', link: '#' },
      { label: 'Making', source: 'All3DP', title: 'Example: Bambu Lab launches PETG Matte with PLA-like printing', link: '#' },
    ],
    picks: [
      { source: 'Dezeen', title: 'Five innovative and practical modular furniture designs', summary: 'Modular pieces that are both practical and surprising, from plywood shelving to stackable seating.', image: img(30), link: '#' },
      { source: 'Yanko Design', title: 'A 1908 building’s discarded fragments turned into furniture', summary: 'A renovation across New York left salvaged stone and timber that became a small furniture series.', image: img(200), link: '#' },
      { source: 'designboom', title: 'Back to the desk with creative workspace essentials', summary: 'Objects designed to foster creative momentum and turn the daily desk setup into something inspiring.', image: img(120), link: '#' },
    ],
  };
  window.__MOCK__ = true;
  // 핀 보드: 쪽마다 비율이 제각각인 예시 이미지 24장
  data.pins = () => Array.from({ length: 24 }, (_, i) => {
    const h = 160 + ((i * 97) % 220), hue = (i * 47) % 360;
    return { source: ['Dezeen', 'Yanko Design', 'designboom'][i % 3], title: `Example pin ${i + 1}: a chair, a lamp or a shelf`,
      summary: '', link: `#${Math.random()}`,
      image: 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="${h}"><rect width="240" height="${h}" fill="hsl(${hue},30%,80%)"/></svg>`) };
  });
  window.__TAURI__ = { core: { invoke: async (cmd, args) => (typeof data[cmd] === 'function' ? data[cmd](args) : cmd in data ? structuredClone(data[cmd]) : undefined) } };
}
if (window.__MOCK__) {
  // 바탕화면 대신: 파란 하늘 + 초록 언덕
  document.documentElement.style.background =
    'radial-gradient(140% 60% at 30% 118%, #5f9a2f 0 45%, transparent 45.3%), radial-gradient(30% 12% at 20% 22%, rgba(255,255,255,.85), transparent 70%), linear-gradient(#2f6fe0, #7fb0f2 70%)';
}

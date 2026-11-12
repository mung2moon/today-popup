// Gallery 둘레의 액자 (위젯 창). 그림은 바탕 창(gallery.js)이 그리고, 여기는 그 자리에 누를 곳을 둔다.
// 바탕 창은 아이콘 층 아래라 마우스를 받지 못해서, 이 테마에서는 위젯 창을 액자 자리까지 키운다 (app.js 의 openW·openHeight).
// 몇 점을 어디에 걸지는 바탕이 살롱식으로 짜서 'gallery-frames' 로 알려 준다 (다섯 점: 할 일·재생 정보·지난 곡 둘, 아홉 점: 지난 곡 여섯까지)
//  - 액자에 마우스를 올리면 아래에 'Take down', 누르면 내려진다. 빈 자리에 올리면 연필 밑그림과 'Hang', 누르면 다시 건다
//  - 할 일 액자는 누르면 그 자리에 액자보다 큰 판이 열려 적는다: Enter 로 더하기, 줄을 누르면 끝냄·되돌림, × 로 지우기. Esc·바깥 누르기로 닫는다
//  - 저장: 앱 데이터의 gallery-notes.json ({ todos, hung }). 바뀌면 'gallery-notes' 로 바탕에 알려 다시 그리게 한다
(() => {
  const tauri = window.__TAURI__;
  const root = document.documentElement;
  const active = () => root.dataset.theme === 'gallery';
  const SLOTS = ['todo', 'info', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  const NAME = { todo: 'To do', info: 'Now playing', r1: 'Last played', r2: 'Before that' };
  const ED = { w: 300, h: 340, pad: 8 };   // 할 일 적는 판의 가장 작은 크기 (CSS px). 액자가 이보다 작으면 판이 액자 밖으로 커진다

  let notes = { todos: [], hung: {} };
  let msg = null;                        // 바탕이 보낸 자리 { slots: { id: { x, y, w, h, on } }, w, h } (화면 CSS px)
  const isHung = (id) => notes.hung?.[id] !== false;

  const box = document.createElement('div');
  box.className = 'gf';
  box.innerHTML = SLOTS.map((id) => `<div class="gf-slot" data-id="${id}" hidden>
      <button class="gf-hit" aria-label="${NAME[id] || 'Earlier'}"></button>
      <button class="gf-tip" data-act="toggle"></button>
    </div>`).join('');
  const stageEl = document.getElementById('stage');
  stageEl.after(box);                    // .stage.setting ~ .gf 로 설정이 열리면 감춘다
  const slot = (id) => box.querySelector(`.gf-slot[data-id="${id}"]`);

  // 할 일 적기: 액자 위에 그림과 같은 칠한 판을 크게 얹는다 (적는 동안만. 닫으면 바탕이 새로 그린 판이 보인다)
  const ed = document.createElement('div');
  ed.className = 'gf-ed';
  ed.hidden = true;
  ed.innerHTML = `<div class="gf-paper"><h3>To do</h3><ul></ul>
    <form><input type="text" maxlength="120" placeholder="Write a task" aria-label="할 일 적기" autocomplete="off" spellcheck="false"></form></div>`;
  slot('todo').append(ed);
  const list = ed.querySelector('ul'), input = ed.querySelector('input');

  // --- 자리 ---------------------------------------------------------------------------------------
  // 위젯 창은 화면 위쪽 가운데에 붙어 있다: 화면 자리 → 창 자리는 가로로 (화면 폭 - 창 폭) / 2 만큼.
  // 화면 폭은 바탕 창의 폭을 쓴다 (바탕 창이 화면을 덮는다)
  const screenW = () => msg?.w || screen.width;
  function layoutSlots() {
    const on = active() && msg;
    box.hidden = !on;
    if (!on) return;
    const dx = (screenW() - innerWidth) / 2;
    for (const id of SLOTS) {
      const s = msg.slots[id], el = slot(id);
      if (!s) { el.hidden = true; if (id === 'todo') closeEd(); continue; }
      el.hidden = false;
      Object.assign(el.style, { left: `${s.x - dx}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` });
      const hung = isHung(id);
      el.classList.toggle('off', !hung);
      el.querySelector('.gf-tip').textContent = hung ? 'Take down' : 'Hang';
      if (id === 'todo') placeEd(s.x - dx, s.y, s.w, s.h);
    }
  }
  // 적는 판: 액자 가운데에 맞춰 열되 창 안에 들게 민다. 판은 할 일 액자의 자식이라 자리는 액자에서 잰다
  function placeEd(x, y, w0, h0) {
    const w = Math.max(w0, ED.w), h = Math.max(h0, ED.h);
    const left = Math.min(Math.max(x + (w0 - w) / 2, ED.pad), innerWidth - w - ED.pad);
    const top = Math.min(Math.max(y + (h0 - h) / 2, ED.pad), innerHeight - h - ED.pad);
    Object.assign(ed.style, { left: `${left - x}px`, top: `${top - y}px`, width: `${w}px`, height: `${h}px` });
  }
  // 위젯 창이 덮어야 할 크기 [폭, 높이] (CSS px). Gallery 가 아니거나 자리를 모르면 0
  window.galleryFramesSize = () => {
    if (!active() || !msg) return [0, 0];
    const mid = screenW() / 2;
    let w = 0, h = 0;
    for (const s of Object.values(msg.slots)) { w = Math.max(w, Math.abs(s.x - mid), Math.abs(s.x + s.w - mid)); h = Math.max(h, s.y + s.h); }
    return [Math.ceil(2 * w + 40), Math.ceil(h + 44)];   // 아래 'Take down' 자리까지
  };
  let lastSize = '';
  function refit() {
    layoutSlots();
    const sz = window.galleryFramesSize().join('x');
    if (sz === lastSize || !active() || stageEl.classList.contains('setting')) return;
    lastSize = sz;
    if (typeof place === 'function') place(Math.max(openW(), 1), Math.max(openHeight(), 1)).then(layoutSlots).catch(() => {});
  }

  // --- 저장 ---------------------------------------------------------------------------------------
  function save() {
    tauri?.core.invoke('gallery_notes_save', { notes }).catch(() => {});
    tauri?.event?.emit('gallery-notes', notes);
    layoutSlots();
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // --- 할 일 적기 ---------------------------------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function renderList() {
    list.innerHTML = notes.todos.map((t) => `<li data-id="${t.id}" class="${t.done ? 'done' : ''}">
      <button class="gf-check" aria-label="${t.done ? '되돌리기' : '끝냄'}"><i></i><span>${esc(t.text)}</span></button>
      <button class="gf-del" aria-label="지우기">×</button></li>`).join('');
  }
  function openEd() {
    if (!ed.hidden) return;
    renderList();
    ed.hidden = false;
    slot('todo').classList.add('editing');
    requestAnimationFrame(() => input.focus());
  }
  function closeEd() {
    if (ed.hidden) return;
    const t = input.value.trim();
    if (t) { notes.todos.push({ id: uid(), text: t, done: false }); input.value = ''; save(); }
    ed.hidden = true;
    slot('todo').classList.remove('editing');
  }
  ed.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!t) return;
    notes.todos.push({ id: uid(), text: t, done: false });
    input.value = '';
    renderList(); save();
    list.lastElementChild?.scrollIntoView({ block: 'nearest' });
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing) { input.value = ''; closeEd(); } });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    const i = notes.todos.findIndex((t) => t.id === li.dataset.id);
    if (i < 0) return;
    if (e.target.closest('.gf-del')) notes.todos.splice(i, 1);
    else notes.todos[i].done = !notes.todos[i].done;
    renderList(); save();
    input.focus();
  });
  document.addEventListener('pointerdown', (e) => { if (!ed.hidden && !e.target.closest?.('.gf-slot[data-id="todo"]')) closeEd(); }, true);
  addEventListener('blur', closeEd);     // 바탕화면이나 다른 창을 누르면 위젯 창이 초점을 잃는다

  // --- 누르기 -------------------------------------------------------------------------------------
  box.addEventListener('click', (e) => {
    const el = e.target.closest('.gf-slot');
    if (!el || e.target.closest('.gf-ed')) return;     // 적는 판 안을 누른 것은 판이 받는다
    const id = el.dataset.id, hung = isHung(id);
    if (id === 'todo' && hung && !e.target.closest('.gf-tip')) { openEd(); return; }
    if (id === 'todo') closeEd();
    notes.hung = { ...notes.hung, [id]: !hung };
    el.classList.add('rest');            // 누른 뒤 마우스가 머무는 동안은 다음 안내를 띄우지 않는다
    save();
  });
  box.addEventListener('pointerleave', (e) => e.target.classList?.remove('rest'), true);

  // --- 받기 ---------------------------------------------------------------------------------------
  function setMsg(m) { msg = m; refit(); }
  if (tauri) {
    tauri.core.invoke('gallery_notes').then((n) => { if (n) notes = { todos: n.todos || [], hung: n.hung || {} }; layoutSlots(); }).catch(() => {});
    tauri.event?.listen('gallery-frames', (e) => setMsg(e.payload));
    tauri.event?.emit('gallery-ask');     // 바탕이 먼저 그렸으면 자리를 다시 받는다
  }
  new MutationObserver(() => { lastSize = ''; if (!active()) closeEd(); refit(); if (active()) tauri?.event?.emit('gallery-ask'); })
    .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('resize', layoutSlots);
  window.galleryFramesTest = (m, n) => { if (n) notes = n; setMsg(m); };   // 미리보기: 바탕 창의 window.__galleryFrames 를 넣어 본다
})();

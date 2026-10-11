// 가상 시계: 모든 프레임(무대·위젯·배경)의 시간을 촬영 스크립트가 한 프레임씩 넘긴다.
// 실제로는 한 장 찍는 데 수십 ms 가 걸려도, 영상 속 움직임은 정확히 60fps 로 고르게 나온다.
// setTimeout·rAF·Date·performance.now 를 바꾸고, CSS 애니메이션·전환은 멈춰 두고 시각을 직접 맞춘다.
(() => {
  if (window === window.top) {
    const realTimeout = window.setTimeout.bind(window);
    const born = new WeakMap();
    const vt = window.__vt = {
      now: 0,
      base: new Date(2026, 9, 11, 9, 41, 12).getTime(),   // 영상 속 시각: 일요일 아침 9:41
      timers: [], rafs: [], seq: 0, docs: new Set(),
      // to(ms) 까지 시간을 넘긴다. 타이머마다 마이크로태스크를 비워 await 사슬이 같은 프레임 안에서 이어진다
      async advance(to) {
        for (;;) {
          let next = null;
          for (const t of vt.timers) if (t.at <= to && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
          if (!next) break;
          vt.now = Math.max(vt.now, next.at);
          if (next.every) next.at += next.every; else vt.timers.splice(vt.timers.indexOf(next), 1);
          try { next.fn(); } catch (e) { console.error(e); }
          await new Promise((r) => realTimeout(r, 0));
        }
        vt.now = to;
        const rafs = vt.rafs; vt.rafs = [];
        for (const r of rafs) { try { r.fn(to); } catch (e) { console.error(e); } }
        await new Promise((r) => realTimeout(r, 0));
        vt.seek();
      },
      seek() {
        for (const doc of vt.docs) {
          if (!doc.defaultView) { vt.docs.delete(doc); continue; }
          for (const a of doc.getAnimations()) {
            if (!born.has(a)) born.set(a, vt.now);
            a.pause();
            a.currentTime = vt.now - born.get(a);
          }
        }
      },
    };
  }
  const vt = window.top.__vt;
  const RealDate = window.Date;
  class VDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(vt.base + vt.now); }
    static now() { return vt.base + vt.now; }
  }
  window.Date = VDate;
  performance.now = () => vt.now;
  const add = (fn, ms, every, args) => {
    const id = ++vt.seq;
    vt.timers.push({ id, at: vt.now + Math.max(0, +ms || 0), every, fn: () => fn(...args) });
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, 0, args);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, Math.max(1, +ms || 1), args);
  window.clearTimeout = window.clearInterval = (id) => { vt.timers = vt.timers.filter((t) => t.id !== id); };
  window.requestAnimationFrame = (fn) => { const id = ++vt.seq; vt.rafs.push({ id, fn }); return id; };
  window.cancelAnimationFrame = (id) => { vt.rafs = vt.rafs.filter((r) => r.id !== id); };
  vt.docs.add(document);
})();

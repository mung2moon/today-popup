// 살롱식 걸기: 가운데 그림 둘레에 액자 여럿을 고른 틈으로 촘촘히, 거울 대칭 없이 건다 (Gallery 둘레 액자. gallery.js 가 부른다)
// 미술관 걸기 관례에서 가져온 규칙:
//  1. 가장 큰 그림을 먼저 걸고 그 둘레로 넓혀 간다. 다른 액자는 모두 그보다 작다
//  2. 틈은 어디나 같다 (g). 이웃끼리 위·아래 또는 좌·우 선을 맞춘다
//  3. 무리 전체의 바깥선이 대략 직사각형이 되게 (빈 곳이 적게)
//  4. 거울 대칭 대신 무게로 맞춘다: 한쪽의 큰 것 하나를 다른 쪽의 작은 것 둘로 받는다. 글 판은 그림보다 무겁게 친다
//  5. 같은 크기·같은 비율을 나란히 두지 않는다. 글 판 둘은 붙이지 않는다. 거의 맞았다 만 선·조금 넓은 틈을 만들지 않는다
// 짜는 법은 넷: 띠 두 줄(사용자가 보낸 살롱 벽 사진의 짜임), 기둥·띠, 양옆 기둥만, 한 줄. 설정에서 고르고(style), 'mix' 는 앞의 둘을 섞는다.
// 여러 벌을 짜 보고 점수가 높은 것 가운데서 고른다.
// 같은 씨앗이면 같은 배치. 씨앗을 가운데 곡으로 정하면 곡이 바뀔 때마다 배치가 바뀐다
// 좌표는 m: x 오른쪽, y 위. 사각형은 [x0, y0, x1, y1] (y0 이 아래)
(function (root) {
  const EPS = 1e-6, TOL = 1e-3;
  function rng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const pickW = (r, ws) => { let t = r() * ws.reduce((a, b) => a + b, 0); for (let i = 0; i < ws.length; i++) if ((t -= ws[i]) < 0) return i; return ws.length - 1; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const split = (r, n) => { const v = Array.from({ length: n }, () => .6 + r()), t = v.reduce((a, b) => a + b, 0); return v.map((x) => x / t); };   // n 칸으로 나누는 비 (한쪽이 너무 작지 않게)

  // 자리: L1·R1 = 가운데 바로 옆 기둥, L2·R2 = 그 바깥 기둥, T·B = 가운데 위·아래 띠
  const PLACE = ['L1', 'R1', 'T', 'B', 'L2', 'R2'], PLACE_W = [.27, .27, .17, .09, .1, .1];
  const COLS_W = [.3, .3, 0, 0, .2, .2];                 // 양옆 기둥만 (위·아래 띠 없이)

  // 무작위로 한 벌 짜 본다. 크기·자리 조건을 못 맞추면 null
  function build(o, r) {
    const { main, items, g } = o, A = main.w * main.h;
    const order = items.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const grp = Object.fromEntries(PLACE.map((p) => [p, []]));
    const cap = o.cap || 2;
    const pw = o.places || PLACE_W;
    for (const i of order) grp[PLACE[pickW(r, PLACE.map((p, k) => (grp[p].length < cap ? pw[k] : 0)))]].push(i);
    for (const [a, b] of [['L1', 'L2'], ['R1', 'R2']]) if (!grp[a].length && grp[b].length) [grp[a], grp[b]] = [grp[b], grp[a]];

    const opt = items.map((it) => it.opts[Math.floor(r() * it.opts.length)]);
    const ok = (i, w, h) => {
      const it = items[i], a = (w * h) / A, op = opt[i];
      if (!(w > 0 && h > 0) || a < it.area[0] - EPS || a > it.area[1] + EPS) return false;
      if (it.maxRel && (w > it.maxRel[0] * main.w + EPS || h > it.maxRel[1] * main.h + EPS)) return false;
      if (it.minOpen && (w * (op.open[2] - op.open[0]) < it.minOpen[0] - EPS || h * (op.open[3] - op.open[1]) < it.minOpen[1] - EPS)) return false;
      return true;
    };
    const rnd = (i) => { const a = lerp(items[i].area[0], items[i].area[1], r()) * A, k = opt[i].r; return [Math.sqrt(a * k), Math.sqrt(a / k)]; };

    const M = { i: -1, x0: -main.w / 2, y0: -main.h / 2, x1: main.w / 2, y1: main.h / 2 };
    const rects = [M], sig = [];
    // 띠 (가운데 위·아래): 가운데 액자의 가로를 기준으로
    for (const p of ['T', 'B']) {
      const ids = grp[p]; if (!ids.length) continue;
      const al = ['span', 'center', 'left', 'right'][pickW(r, [.36, .3, .17, .17])], same = r() < .6, inner = r() < .75;
      const ks = ids.map((i) => opt[i].r), Wm = M.x1 - M.x0, n = ids.length, L = Wm - g * (n - 1);
      let sz;
      if (al === 'span') {
        if (same) { const h = L / ks.reduce((a, k) => a + k, 0); sz = ks.map((k) => [h * k, h]); }
        else { const f = split(r, n); sz = ks.map((k, j) => [f[j] * L, (f[j] * L) / k]); }
      } else {
        sz = ids.map(rnd);
        if (same) sz = sz.map((s0, j) => [sz[0][1] * ks[j], sz[0][1]]);
      }
      if (!ids.every((i, k) => ok(i, ...sz[k]))) return null;
      const rowW = sz.reduce((a, s) => a + s[0], 0) + g * (ids.length - 1), rowH = Math.max(...sz.map((s) => s[1]));
      let x = al === 'span' || al === 'left' ? M.x0 : al === 'right' ? M.x1 - rowW : -rowW / 2;
      ids.forEach((i, k) => {
        const [w, h] = sz[k], yy = inner ? 0 : (rowH - h) / 2;      // 가운데 액자 쪽 변을 맞추거나, 띠 가운데에
        const y0 = p === 'T' ? M.y1 + g + yy : M.y0 - g - yy - h;
        rects.push({ i, x0: x, y0, x1: x + w, y1: y0 + h }); x += w + g;
      });
      sig.push(`${p}:${ids.join('')}:${al}${same ? 's' : ''}${inner ? 'i' : 'c'}`);
    }
    // 기둥 (옆): 가운데 액자(또는 위아래 띠까지 친 가운데 줄)의 세로를 기준으로 맞추고, 겹치는 것들 바로 바깥에 붙인다
    const core = { y0: Math.min(...rects.map((q) => q.y0)), y1: Math.max(...rects.map((q) => q.y1)) };
    for (const p of ['L1', 'R1', 'L2', 'R2']) {
      const ids = grp[p]; if (!ids.length) continue;
      const side = p[0] === 'L' ? -1 : 1;
      const ref = core.y1 - core.y0 > M.y1 - M.y0 + EPS && r() < .4 ? core : M;
      const al = ['span', 'top', 'bottom', 'center'][pickW(r, [.46, .23, .23, .08])], same = r() < .6, inner = r() < .7;
      const ks = ids.map((i) => opt[i].r), n = ids.length, H = ref.y1 - ref.y0, L = H - g * (n - 1);
      let sz;
      if (al === 'span') {
        if (same) { const w = L / ks.reduce((a, k) => a + 1 / k, 0); sz = ks.map((k) => [w, w / k]); }
        else { const f = split(r, n); sz = ks.map((k, j) => [f[j] * L * k, f[j] * L]); }
      } else {
        sz = ids.map(rnd);
        if (same) sz = sz.map((s0, j) => [sz[0][0], sz[0][0] / ks[j]]);
      }
      if (!ids.every((i, k) => ok(i, ...sz[k]))) return null;
      const colH = sz.reduce((a, s) => a + s[1], 0) + g * (ids.length - 1), colW = Math.max(...sz.map((s) => s[0]));
      const top = al === 'span' || al === 'top' ? ref.y1 : al === 'bottom' ? ref.y0 + colH : (ref.y0 + ref.y1) / 2 + colH / 2;
      let y = top;
      const ys = sz.map(([, h]) => { const v = [y - h, y]; y -= h + g; return v; });
      let edge = side < 0 ? M.x0 - g : M.x1 + g;
      for (const [y0, y1] of ys) for (const q of rects) {
        if (q.y1 + g <= y0 + TOL || q.y0 - g >= y1 - TOL) continue;   // 세로로 틈 이상 떨어져 있으면 막지 않는다
        edge = side < 0 ? Math.min(edge, q.x0 - g) : Math.max(edge, q.x1 + g);
      }
      ids.forEach((i, k) => {
        const [w] = sz[k], [y0, y1] = ys[k], off = inner ? 0 : (colW - w) / 2;
        const x0 = side < 0 ? edge - off - w : edge + off;
        rects.push({ i, x0, y0, x1: x0 + w, y1 });
      });
      sig.push(`${p}:${ids.join('')}:${al}${same ? 's' : ''}${inner ? 'i' : 'c'}${ref === core ? 'k' : ''}`);
    }
    return { rects, opt, sig: sig.join(' ') };
  }

  // 띠 두 줄 (사진의 짜임): 가로 선 하나를 두고, 가운데 그림이 든 띠는 그 선에 밑변을 맞춰 얹고(옆에는 하나 또는 위아래 둘씩),
  // 다른 띠는 그 선에 윗변을 맞춰 한 줄로 단다. 다른 띠는 위 띠 폭에 꼭 맞추거나(양옆 바깥선이 곧게) 가운데·한쪽에 맞춘다
  function buildBands(o, r) {
    const { main, items, g } = o, A = main.w * main.h, n = items.length;
    const order = items.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const opt = items.map((it) => it.opts[Math.floor(r() * it.opts.length)]);
    const ok = (i, w, h) => {
      const it = items[i], a = (w * h) / A, op = opt[i];
      if (!(w > 0 && h > 0) || a < it.area[0] - EPS || a > it.area[1] + EPS) return false;
      if (it.maxRel && (w > it.maxRel[0] * main.w + EPS || h > it.maxRel[1] * main.h + EPS)) return false;
      if (it.minOpen && (w * (op.open[2] - op.open[0]) < it.minOpen[0] - EPS || h * (op.open[3] - op.open[1]) < it.minOpen[1] - EPS)) return false;
      return true;
    };
    const rnd = (i) => { const a = lerp(items[i].area[0], items[i].area[1], r()) * A, k = opt[i].r; return [Math.sqrt(a * k), Math.sqrt(a / k)]; };
    const up = r() < .85;                                  // 가운데 그림이 선 위에 (사진처럼). 아니면 선 아래에 달린다
    const sgn = up ? 1 : -1;                               // 가운데 띠가 선에서 자라는 쪽
    const maxOther = Math.max(0, n - 1);
    const nOther = n < 2 ? 0 : pickW(r, Array.from({ length: maxOther + 1 }, (_, k) => (k === 0 ? .06 : Math.exp(-Math.pow(k - n / 2, 2) / 2))));
    const other = order.slice(0, nOther), mid = order.slice(nOther);
    // 가운데 띠: 왼쪽·오른쪽으로 나누고, 바깥으로 가며 칸을 짓는다 (칸 = 하나, 또는 위아래 둘)
    const sides = [[], []];
    for (const i of mid) sides[r() < .5 ? 0 : 1].push(i);
    const rects = [], sig = [up ? 'U' : 'D'];
    const M = { i: -1, x0: -main.w / 2, x1: main.w / 2, y0: up ? g / 2 : -g / 2 - main.h, y1: up ? g / 2 + main.h : -g / 2 };
    rects.push(M);
    let bx0 = M.x0, bx1 = M.x1;
    for (const [s, ids] of sides.entries()) {
      const dir = s === 0 ? -1 : 1;
      let edge = dir < 0 ? M.x0 - g : M.x1 + g, k = 0;
      const sg = [];
      while (k < ids.length) {
        const two = ids.length - k >= 2 && r() < .38, cell = ids.slice(k, k + (two ? 2 : 1)); k += cell.length;
        const same = r() < .6, inner = r() < .7;
        let sz = cell.map(rnd);
        if (two && same) sz[1] = [sz[0][0], sz[0][0] / opt[cell[1]].r];
        if (!cell.every((i, j) => ok(i, ...sz[j]))) return null;
        const cw = Math.max(...sz.map((q) => q[0]));
        let y = up ? g / 2 : -g / 2;
        cell.forEach((i, j) => {
          const [w, h] = sz[j], off = inner ? 0 : (cw - w) / 2;
          const x0 = dir < 0 ? edge - off - w : edge + off;
          const y0 = up ? y : y - h;
          rects.push({ i, x0, y0, x1: x0 + w, y1: y0 + h });
          y += sgn * (h + g);
        });
        edge += dir * (cw + g);
        sg.push(cell.join('+') + (two ? (same ? 's' : '') : '') + (inner ? '' : 'c'));
      }
      if (dir < 0) bx0 = Math.min(bx0, edge + g); else bx1 = Math.max(bx1, edge - g);
      sig.push((s ? 'R' : 'L') + sg.join(','));
    }
    // 다른 띠: 한 줄
    if (other.length) {
      let sz = other.map(rnd);
      const same = r() < .35;
      if (same) sz = sz.map((q, j) => [sz[0][1] * opt[other[j]].r, sz[0][1]]);
      let al = ['span', 'band', 'main', 'left', 'right'][pickW(r, [.42, .22, .14, .11, .11])];
      const gaps = g * (other.length - 1);
      if (al === 'span') {
        const k2 = (bx1 - bx0 - gaps) / sz.reduce((a, q) => a + q[0], 0);
        const sz2 = sz.map(([w, h]) => [w * k2, h * k2]);
        if (other.every((i, j) => ok(i, ...sz2[j]))) sz = sz2; else al = 'band';
      }
      if (!other.every((i, j) => ok(i, ...sz[j]))) return null;
      const rw = sz.reduce((a, q) => a + q[0], 0) + gaps;
      let x = al === 'span' || al === 'left' ? bx0 : al === 'right' ? bx1 - rw : al === 'main' ? -rw / 2 : (bx0 + bx1) / 2 - rw / 2;
      other.forEach((i, j) => {
        const [w, h] = sz[j];
        const y0 = up ? -g / 2 - h : g / 2;
        rects.push({ i, x0: x, y0, x1: x + w, y1: y0 + h });
        x += w + g;
      });
      sig.push(`O${other.join('')}:${al}${same ? 's' : ''}`);
    }
    return { rects, opt, sig: sig.join(' ') };
  }

  // 한 줄: 가운데 그림 양옆으로 한 줄에 건다 (미술관의 한 줄 걸기). 가운데 높이·밑변·윗변 가운데 하나에 맞추고, 무게가 가벼운 쪽에 다음 것을 건다
  function buildRow(o, r) {
    const { main, items, g } = o, A = main.w * main.h;
    const order = items.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const opt = items.map((it) => it.opts[Math.floor(r() * it.opts.length)]);
    const al = ['center', 'bottom', 'top'][pickW(r, [.6, .25, .15])], same = r() < .35;
    const M = { i: -1, x0: -main.w / 2, y0: -main.h / 2, x1: main.w / 2, y1: main.h / 2 };
    const rects = [M];
    let xl = M.x0 - g, xr = M.x1 + g, wl = 0, wr = 0, h0 = 0;
    for (const i of order) {
      const it = items[i], k = opt[i].r, a = lerp(it.area[0], it.area[1], r()) * A;
      let w = Math.sqrt(a * k), h = Math.sqrt(a / k);
      if (same && h0) { h = h0; w = h * k; }               // 높이를 맞춘 줄
      h0 ||= h;
      const ar = (w * h) / A, op = opt[i];
      if (ar < it.area[0] - EPS || ar > it.area[1] + EPS) return null;
      if (it.maxRel && (w > it.maxRel[0] * main.w + EPS || h > it.maxRel[1] * main.h + EPS)) return null;
      if (it.minOpen && (w * (op.open[2] - op.open[0]) < it.minOpen[0] - EPS || h * (op.open[3] - op.open[1]) < it.minOpen[1] - EPS)) return null;
      const y0 = al === 'center' ? -h / 2 : al === 'bottom' ? M.y0 : M.y1 - h, wt = w * h * (it.w8 ?? 1);
      if (wl < wr || (wl === wr && r() < .5)) { rects.push({ i, x0: xl - w, y0, x1: xl, y1: y0 + h }); xl -= w + g; wl += wt; }
      else { rects.push({ i, x0: xr, y0, x1: xr + w, y1: y0 + h }); xr += w + g; wr += wt; }
    }
    return { rects, opt, sig: `row:${al}${same ? 's' : ''}:${rects.slice(1).map((q) => (q.x0 < 0 ? 'L' : 'R') + q.i).join('')}` };
  }

  // 화면에 맞춰 옮기고 점수를 매긴다 (클수록 좋다)
  function finish(o, b) {
    const { g, items } = o;
    const ext = (R) => [Math.min(...R.map((q) => q.x0)), Math.min(...R.map((q) => q.y0)), Math.max(...R.map((q) => q.x1)), Math.max(...R.map((q) => q.y1))];
    let [bx0, by0, bx1, by1] = ext(b.rects);
    const bw = bx1 - bx0, bh = by1 - by0;
    if (bw > 2 * o.half + EPS || bh > o.band[1] - o.band[0] + EPS) return null;
    const dx = -(bx0 + bx1) / 2, dy = lerp(o.band[0] + bh / 2, o.band[1] - bh / 2, o.yAt ?? .5) - (by0 + by1) / 2;
    const R = b.rects.map((q) => ({ ...q, x0: q.x0 + dx, x1: q.x1 + dx, y0: q.y0 + dy, y1: q.y1 + dy }));
    [bx0, by0, bx1, by1] = ext(R);
    const area = (q) => (q.x1 - q.x0) * (q.y1 - q.y0), wt = (q) => (q.i < 0 ? 1 : items[q.i].w8 ?? 1);
    let sa = 0, sw = 0, mx = 0, my = 0;
    for (const q of R) { const a = area(q), w = a * wt(q); sa += a; sw += w; mx += (w * (q.x0 + q.x1)) / 2; my += (w * (q.y0 + q.y1)) / 2; }
    mx /= sw; my /= sw;
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, M = R[0];
    const fill = sa / (bw * bh), asp = bw / bh;
    const bal = Math.abs(mx - cx) / bw, vbal = (my - cy) / bh, mOff = Math.abs((M.x0 + M.x1) / 2 - cx) / bw;
    let align = 0, line = 0, near = 0, awk = 0, twin = 0, textAdj = 0;
    for (let a = 0; a < R.length; a++) for (let c = a + 1; c < R.length; c++) {
      const P = R[a], Q = R[c];
      const gx = Math.max(Q.x0 - P.x1, P.x0 - Q.x1), gy = Math.max(Q.y0 - P.y1, P.y0 - Q.y1);
      const ovY = Math.min(P.y1, Q.y1) - Math.max(P.y0, Q.y0), ovX = Math.min(P.x1, Q.x1) - Math.max(P.x0, Q.x0);
      let adj = false;
      const edges = (ds) => { for (const d of ds) { const e = Math.abs(d); if (e < TOL) align++; else if (e < .1) near++; } };
      if (ovY > TOL && Math.abs(gx - g) < TOL) { adj = true; edges([P.y1 - Q.y1, P.y0 - Q.y0]); }
      else if (ovY > TOL && gx > g + TOL && gx < 2.4 * g) awk++;
      if (ovX > TOL && Math.abs(gy - g) < TOL) { adj = true; edges([P.x0 - Q.x0, P.x1 - Q.x1]); }
      else if (ovX > TOL && gy > g + TOL && gy < 2.4 * g) awk++;
      if (!adj) for (const d of [P.y1 - Q.y1, P.y0 - Q.y0]) { const e = Math.abs(d); if (e < TOL) line++; else if (e < .06) near += .4; }   // 떨어진 것끼리 같은 높이 선
      if (adj) {
        const ra = area(P) / area(Q), rr = (P.x1 - P.x0) / (P.y1 - P.y0) / ((Q.x1 - Q.x0) / (Q.y1 - Q.y0));
        if (Math.abs(Math.log(ra)) < .12 && Math.abs(Math.log(rr)) < .12) twin++;
        if (P.i >= 0 && Q.i >= 0 && items[P.i].kind === 'text' && items[Q.i].kind === 'text') textAdj++;
      }
    }
    // 바깥선: 네 변마다 그 변에 닿은 액자가 덮는 길이 / 변 길이
    const cover = (sel, lo, hi, len) => {
      const iv = R.filter(sel).map((q) => [lo(q), hi(q)]).sort((a, b) => a[0] - b[0]);
      let tot = 0, cur = null;
      for (const [a, b] of iv) { if (!cur || a > cur[1]) { if (cur) tot += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b); }
      if (cur) tot += cur[1] - cur[0];
      return tot / len;
    };
    const hug = .5 * g;
    const outline = (cover((q) => q.x0 < bx0 + hug, (q) => q.y0, (q) => q.y1, bh) + cover((q) => q.x1 > bx1 - hug, (q) => q.y0, (q) => q.y1, bh)
      + cover((q) => q.y0 < by0 + hug, (q) => q.x0, (q) => q.x1, bw) + cover((q) => q.y1 > by1 - hug, (q) => q.x0, (q) => q.x1, bw)) / 4;
    // 붙은 정도: 이웃과 틈 g 로 마주한 길이 / (가로 + 세로). 귀퉁이만 닿은 액자는 떠 보인다
    let loose = 0;
    for (const q of R.slice(1)) {
      let t = 0;
      for (const p of R) {
        if (p === q) continue;
        const gx = Math.max(p.x0 - q.x1, q.x0 - p.x1), gy = Math.max(p.y0 - q.y1, q.y0 - p.y1);
        if (Math.abs(gx - g) < TOL) t += Math.max(0, Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0));
        if (Math.abs(gy - g) < TOL) t += Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0));
      }
      loose += Math.max(0, .32 - t / (q.x1 - q.x0 + q.y1 - q.y0));
    }
    const aspPen = o.style === 'row' ? 0 : asp < 1.2 ? (1.2 - asp) * 2 : asp > 2.4 ? (asp - 2.4) * 2 : 0;   // 한 줄은 본디 가로로 길다
    const score = 4.5 * fill + 1.2 * outline - 4 * loose - aspPen - 7 * bal - 3 * Math.abs(vbal + .02) - 4 * Math.max(0, mOff - .05)
      + .12 * align + .05 * line - .35 * near - .8 * awk - .6 * twin - .7 * textAdj;
    if (mOff > .16) return null;
    return { rects: R, opt: b.opt, sig: b.sig, score, stat: { fill, outline, loose, asp, bal, vbal, mOff, align, line, near, awk, twin, textAdj, bw, bh } };
  }

  // o = { main: { w, h }, items: [{ id, kind: 'art'|'text', w8, opts: [{ r: 바깥 가로/세로, open: 안쪽 [x0,y0,x1,y1] (바깥 0~1) }],
  //        area: [최소, 최대] (가운데 액자 넓이에 대한 비), maxRel: [가로, 세로] (가운데 액자에 대한 비), minOpen: [가로, 세로] (m) }],
  //       g, band: [아래, 위] (m), half (가운데에서 좌우로 쓸 수 있는 폭, m), yAt (무리를 쓸 수 있는 높이 어디에: 0 아래 ~ 1 위), seed, tries, pick,
  //       style: 'mix'(띠 두 줄 80% + 기둥·띠) | 'bands' | 'cluster'(기둥·띠) | 'cols'(양옆 기둥) | 'row'(한 줄) }
  // 돌려주는 것: { main: [x0,y0,x1,y1], items: { id: { rect, opt } }, score, sig, stat } 또는 null
  function salon(o) {
    const r = rng(o.seed), best = new Map();
    const style = o.style || 'mix', oc = style === 'cols' ? { ...o, places: COLS_W, cap: 3 } : o;
    for (let t = 0; t < (o.tries || 800); t++) {
      const b = style === 'row' ? buildRow(o, r) : style === 'cols' ? build(oc, r) : (style === 'bands' || (style === 'mix' && r() < .8)) ? buildBands(o, r) : build(o, r);
      if (!b) continue;
      const f = finish(o, b); if (!f) continue;
      const prev = best.get(f.sig);
      if (!prev || prev.score < f.score) best.set(f.sig, f);
    }
    const list = [...best.values()].sort((a, b) => b.score - a.score);
    if (!list.length) return null;
    const top = list.slice(0, o.pick || 5), f = top[pickW(r, top.map((_, k) => Math.pow(.72, k)))];
    const box = (q) => [q.x0, q.y0, q.x1, q.y1];
    const out = { main: box(f.rects[0]), items: {}, score: f.score, sig: f.sig, stat: f.stat, ranked: list.length };
    for (const q of f.rects.slice(1)) out.items[o.items[q.i].id] = { rect: box(q), opt: f.opt[q.i] };
    return out;
  }

  const api = { salon, rng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GALLERY_SALON = api;
})(typeof window !== 'undefined' ? window : globalThis);

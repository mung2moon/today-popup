# Gallery 테마의 벽·바닥 질감과 액자 그림을 만든다. 결과는 src/textures/gallery/ 에 저장한다 (작아서 git 에 둔다)
#   python tools/make_gallery_assets.py
# - 질감: Poly Haven(CC0) 사진. 바닥은 광택 화강암 슬래브(5×5 격자), 벽은 미장 벽의 고운 결 + 결의 기울기(노멀맵)
# - 액자: 메트로폴리탄 미술관 Open Access(CC0)의 실제 옛 액자 사진. 배경과 안쪽을 오려 내고,
#   흑백 사진은 밝기를 금박(또는 흑단) 색으로 옮긴다. 사진의 조명 기울기는 걷어 낸다 (배경이 위에서 다시 비춘다).
#   흔한 커버 비율(1:1, 3:2, 16:9)은 같은 액자의 장식 띠를 한 주기씩 이어 붙여 넓힌 판을 따로 만든다
import io, json, os, urllib.request
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'textures', 'gallery')
CACHE = os.path.join(os.path.dirname(__file__), '..', 'tools', '.cache')   # 받은 원본 (git 에 넣지 않는다)
UA = {'User-Agent': 'Mozilla/5.0 today-popup gallery assets'}

def blur(a, sigma):
    """큰 반경 가우스 흐림. 줄인 판에서 흐리고 다시 키운다 (원본 크기에서 돌리면 몇 분 걸린다)"""
    k = max(1, int(sigma // 6))
    h, w = a.shape
    small = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k).mean((1, 3)).astype(np.float32)
    small = ndi.gaussian_filter(small, sigma / k, mode='nearest')
    return np.asarray(Image.fromarray(small, 'F').resize((w, h), Image.BILINEAR))

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()

def cached(name, url):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        os.makedirs(CACHE, exist_ok=True)
        open(p, 'wb').write(get(url))
    return p

# --- 질감 -----------------------------------------------------------------------------------------

def polyhaven(asset, kind):
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    f = files[kind]['2k']; ext = 'jpg' if 'jpg' in f else 'png'
    return Image.open(cached(f'{asset}_{kind}.{ext}', f[ext]['url']))

def textures():
    # 바닥: 2.3m 에 5×5 장. 색은 그대로 두고 (짙은 회색 화강암 + 갈색 줄눈) 밝기만 고르게
    floor = np.asarray(polyhaven('granite_tile', 'Diffuse').convert('RGB'), np.float32)
    big = blur(floor.mean(2), 300)[..., None]
    floor = floor / (big / big.mean())
    Image.fromarray(np.clip(floor, 0, 255).astype(np.uint8)).save(os.path.join(ROOT, 'floor.jpg'), quality=86)
    rough = polyhaven('granite_tile', 'Rough').convert('L').resize((512, 512), Image.LANCZOS)
    rough.save(os.path.join(ROOT, 'floor_rough.jpg'), quality=88)
    # 벽: 미장 벽(3.2m)의 결. 큰 얼룩은 대부분 지우고 고운 결 + 중간 크기 얼룩 조금 (평균 128)
    wall = polyhaven('plastered_wall_04', 'Diffuse').convert('L')
    a = np.asarray(wall, np.float32)
    low = np.asarray(wall.filter(ImageFilter.GaussianBlur(30)), np.float32)
    big = np.asarray(wall.filter(ImageFilter.GaussianBlur(260)), np.float32)
    d = (a - low) + (low - big) * .35
    d = d / (d.std() + 1e-6) * 16 + 128
    Image.fromarray(np.clip(d, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(ROOT, 'wall.jpg'), quality=88)
    polyhaven('plastered_wall_04', 'nor_gl').convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(ROOT, 'wall_n.jpg'), quality=90)
    print('textures ok')

# --- 액자 -----------------------------------------------------------------------------------------

# finish: gilt(흑백 → 금박), color(컬러 사진 그대로), ebony(흑단)
# outer: rect(바깥이 곧은 사각형) / mask(장식이 튀어나온 실루엣)
# crop: 원본 px 로 잘라 낼 바깥 상자 (박물관 라벨 떼기). inset: 바깥 사각형을 안으로 깎을 양 (1000px 기준 좌·상·우·하)
# open_fix: 자동으로 찾은 안쪽 사각형을 원본 px 로 고칠 양 (좌·상·우·하)
# widen: 만들 넓힌 판의 목표 비율과 이어 붙일 자리(안쪽 폭에 대한 비율)
FRAMES = [
    dict(id=459507, finish='color', outer='rect', widen=[(1.5, [.5]), (16 / 9, [.5])]),
    dict(id=189531, finish='gilt', outer='mask', tone=.82, widen=[(1.5, [.27, .73])]),
    dict(id=460300, finish='gilt', outer='mask'),
    dict(id=460759, finish='gilt', outer='rect', widen=[(1.0, [.5])]),
    dict(id=3826, finish='gilt', outer='rect', tone=.9, crop=(0, 0, 1820, 1940), widen=[(16 / 9, [.5])]),
    dict(id=461304, finish='ebony', outer='rect', inset=(2, 7, 2, 2), open_fix=(0, -124, 0, 0)),   # 위는 고리 자국까지 깎고, 안쪽 위 모서리는 뒤판 그늘 경계가 아니라 실제 턱(y≈668)으로
    dict(id=3808, finish='gilt', outer='rect', widen=[(1.0, [.5]), (1.5, [.5])]),
]

# 금박: 깊은 홈(붉은 볼 바탕이 비치는 갈색) → 올리브 금 → 밝은 금 → 반짝임
GILT = [(0, (18, 9, 4)), (.16, (52, 31, 12)), (.36, (112, 78, 33)), (.56, (165, 125, 58)), (.74, (205, 169, 92)), (.88, (232, 206, 136)), (1, (255, 243, 205))]
EBONY = [(0, (6, 5, 5)), (.25, (17, 15, 14)), (.5, (36, 32, 29)), (.75, (74, 67, 60)), (.92, (135, 125, 112)), (1, (215, 205, 190))]

def lut(t, stops):
    xs = np.array([s[0] for s in stops]); out = np.zeros(t.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = np.interp(t, xs, [s[1][c] for s in stops])
    return out

def met_image(oid):
    o = json.loads(get(f'https://collectionapi.metmuseum.org/public/collection/v1/objects/{oid}'))
    return o, Image.open(cached(f'met_{oid}.jpg', o['primaryImage'])).convert('RGB')

def analyze(im):
    """1000px 에서: 액자 마스크(바깥 배경 = 테두리에 닿은 매끈한 곳)와 안쪽 사각형(가운데서 처음 만나는 강한 모서리)"""
    s = 1000 / max(im.size)
    g = np.asarray(im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS).convert('L'), np.float32) / 255
    h, w = g.shape
    gs = ndi.gaussian_filter(g, 1.0)
    gm = np.hypot(ndi.sobel(gs, 0), ndi.sobel(gs, 1))
    band = np.zeros_like(g, bool); b = max(4, int(.012 * min(h, w)))
    band[:b] = band[-b:] = True; band[:, :b] = band[:, -b:] = True
    gt = max(np.percentile(gm[band], 90) * 2.2, .02)
    lo = np.percentile(gs[band], 3) - .18
    lab, _ = ndi.label((ndi.maximum_filter(gm, 3) < gt) & (gs > lo))
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    frame = ndi.binary_fill_holes(ndi.binary_closing(~np.isin(lab, list(edge)), iterations=2))
    def biggest(m):
        l, n = ndi.label(m)
        return m if n < 2 else l == (np.argmax(ndi.sum(m, l, range(1, n + 1))) + 1)
    frame = biggest(ndi.binary_opening(biggest(frame), iterations=2))   # 액자에 닿은 가는 선(선반 모서리)을 끊는다
    for _ in range(5):   # 둘레에 남은 배경 띠를 걷는다
        near = ndi.binary_dilation(~frame, iterations=2) & frame
        frame &= ~(near & (gm < gt * 1.4) & (gs > lo + .1))
    frame = biggest(ndi.binary_opening(frame, iterations=1))
    cy, cx = h // 2, w // 2
    gb = ndi.gaussian_filter(gm, 1.0)
    px = gb[int(cy - .18 * h): int(cy + .18 * h)].mean(0); py = gb[:, int(cx - .18 * w): int(cx + .18 * w)].mean(1)
    def first_edge(p, c, step):
        core = np.median(p[max(0, c - 40): c + 40])
        half = p[:c][::-1] if step < 0 else p[c:]
        i = int(np.argmax(half > max(core * 5, .25 * half.max())))
        return c - i if step < 0 else c + i
    ax0, ay0, ax1, ay1 = first_edge(px, cx, -1), first_edge(py, cy, -1), first_edge(px, cx, 1), first_edge(py, cy, 1)
    op = [ax0 / s, ay0 / s, ax1 / s, ay1 / s]
    return frame, s, op

def outer_rect(mask, inset):
    rows, cols = mask.mean(1), mask.mean(0)
    ys = np.where(rows > .6 * rows.max())[0]; xs = np.where(cols > .6 * cols.max())[0]
    l, t, r, b = inset
    return xs[0] + l, ys[0] + t, xs[-1] + 1 - r, ys[-1] + 1 - b

def recolor(rgb, alpha, finish, tone):
    """사진의 조명 기울기를 걷고(액자 크기의 1/5 보다 큰 밝기 변화) 마감 색을 입힌다"""
    lum = rgb.mean(2)
    m = alpha > .5
    sig = max(rgb.shape[:2]) / 5
    num = blur(np.where(m, lum, 0), sig); den = blur(m.astype(np.float32), sig) + 1e-4
    flat = lum / np.maximum(num / den, 1) * lum[m].mean()
    if finish == 'color':
        out = rgb * (flat / np.maximum(lum, 1))[..., None]
        return np.clip(out, 0, 255)
    v = flat[m]
    lo, hi = np.percentile(v, 1.5), np.percentile(v, 99.6)
    t = np.clip((flat - lo) / (hi - lo), 0, 1) ** (1.0 / tone)
    return lut(t, EBONY if finish == 'ebony' else GILT)

def period(lum, bands, x0, x1, max_lag):
    """가로 띠들의 x0..x1 에서 장식 무늬의 반복 주기(px). 자기상관이 한 번 떨어진 뒤 가장 높이 다시 솟는 자리.
    민무늬 몰딩처럼 끝까지 안 떨어지면 아무 주기나 이어 붙여도 같으니 짧게 잡는다"""
    L = x1 - x0
    ac = 0
    for a, b in bands:
        s = ndi.gaussian_filter(lum[a:b, x0:x1], 2.5)          # 금박 결·JPEG 잡음은 지우고 장식 크기만 남긴다
        s = s - ndi.gaussian_filter1d(s, L / 10, axis=1)
        F = np.fft.rfft(s, 2 * L, axis=1)
        ac = ac + np.fft.irfft(F * np.conj(F), axis=1)[:, :L].sum(0)
    ac = ac / (L - np.arange(L)); ac = ac / ac[0]
    top = min(L // 3, max_lag)
    drop = np.where(ac[:top] < .25)[0]
    if not len(drop):
        return max(8, L // 16), 1.0
    lo = drop[0]
    peaks = [p for p in range(lo + 1, top - 1) if ac[p] >= ac[p - 1] and ac[p] >= ac[p + 1]]
    if not peaks:
        return max(8, L // 16), 0.0
    p = max(peaks, key=lambda q: ac[q])
    return int(p), float(ac[p])

def seam_cost(lum, bands, x, P):
    return sum(np.abs(lum[a:b, x - P: x - P + 3] - lum[a:b, x: x + 3]).mean() for a, b in bands)

def splice(a, xc, p, k):
    """a 의 xc 자리에 [xc-p, xc) 기둥 묶음을 k 번 끼운다. 묶음이 시작하는 이음매(xc-1 → xc-p)는 앞쪽 f 기둥을
    '묶음 바로 앞 원본 기둥'과 서서히 섞어 넘긴다 (끝 이음매 xc-1 → xc 는 원래 이웃이라 그대로 매끈하다)"""
    f = max(2, min(p // 2, 48))
    w = ((np.arange(f) + .5) / f).reshape((1, f) + (1,) * (a.ndim - 2))
    block = a[:, xc - p: xc].copy()
    lead = a[:, xc - f: xc] * (1 - w) + a[:, xc - p - f: xc - p] * w      # 왼쪽 끝 → 묶음 앞 원본으로
    parts = [a[:, :xc - f], lead]
    for i in range(k):
        b = block.copy()
        if i < k - 1:      # 다음 묶음으로 넘어가는 이음매도 같은 식으로
            b[:, p - f:] = block[:, p - f:] * (1 - w) + a[:, xc - p - f: xc - p] * w
        parts.append(b)
    return np.concatenate(parts + [a[:, xc:]], 1)

def widen(rgba, op, target, cuts):
    """안쪽 폭의 cuts 자리에서 위·아래 띠의 무늬를 한 주기씩 이어 붙여 안쪽 비율을 target 에 맞춘다.
    이음 자리는 정한 자리 근처에서 '주기만큼 앞 기둥'과 가장 닮은 기둥으로 옮긴다 (이음매가 안 보이게)"""
    x0, y0, x1, y1 = op
    lum = rgba[..., :3].mean(2)
    ow, oh = x1 - x0, y1 - y0
    bands = [(0, y0), (y1, lum.shape[0])]
    room = int(min(cuts) * ow - .06 * ow)            # 이음 자리에서 왼쪽 기둥(옆 변)까지 남는 폭
    P, conf = period(lum, bands, x0 + ow // 10, x1 - ow // 10, room)
    out, add = rgba, 0
    need = (target * oh - ow) / len(cuts)          # 이음 자리 하나가 맡을 폭
    for c in sorted(cuts, reverse=True):          # 오른쪽 자리부터 넣어야 앞자리 좌표가 그대로다
        xc0 = int(x0 + ow * c)
        if conf >= .3:      # 되풀이 장식: 주기의 정수배만 넣는다
            w = max(4, P // 2)
            _, xc, p = min((seam_cost(lum, bands, x, p), x, p) for p in range(max(6, P - 3), P + 4) for x in range(xc0 - w, xc0 + w))
            k = max(1, round(need / p))
        else:               # 민무늬나 손으로 깎아 고르지 않은 장식: 필요한 폭을 통째로 (넣을 자리가 모자라면 나눠서)
            k = int(np.ceil(need / room)); p = int(round(need / k)); w = 40
            _, xc = min((seam_cost(lum, bands, x, p), x) for x in range(xc0 - w, xc0 + w))
        out = splice(out, xc, p, k); lum = splice(lum, xc, p, k)
        add += k * p
    return out, (x0, y0, x1 + add, y1), (P, round(conf, 2))

def frames():
    os.makedirs(os.path.join(ROOT, 'frames'), exist_ok=True)
    meta, sources = [], []
    for f in FRAMES:
        o, im = met_image(f['id'])
        if f.get('crop'): im = im.crop(f['crop'])
        mask_s, s, op = analyze(im)
        if f['outer'] == 'mask':
            mask_s = ndi.binary_erosion(mask_s, iterations=3)   # 사진 배경이 번진 테두리
        mask = np.asarray(Image.fromarray((mask_s * 255).astype(np.uint8)).resize(im.size, Image.BILINEAR), np.float32) / 255
        mask = ndi.gaussian_filter(mask, 1.2)
        mask = np.clip((mask - .5) * 3 + .5, 0, 1)
        if f['outer'] == 'rect':
            ox0, oy0, ox1, oy1 = [int(round(v / s)) for v in outer_rect(mask_s, f.get('inset', (2, 2, 2, 2)))]
            mask = np.zeros_like(mask); mask[oy0:oy1, ox0:ox1] = 1
        else:
            ys, xs = np.where(mask > .5); ox0, oy0, ox1, oy1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
        x0, y0, x1, y1 = [int(round(v + d)) for v, d in zip(op, f.get('open_fix', (0, 0, 0, 0)))]
        mask[y0:y1, x0:x1] = 0
        # 바깥 상자로 자르고 (여백 2%) 출력 크기로
        pad = int(.02 * max(ox1 - ox0, oy1 - oy0))
        bx0, by0, bx1, by1 = max(0, ox0 - pad), max(0, oy0 - pad), min(im.width, ox1 + pad), min(im.height, oy1 + pad)
        rgb = np.asarray(im, np.float32)[by0:by1, bx0:bx1]
        a = mask[by0:by1, bx0:bx1]
        col = recolor(rgb, a, f['finish'], f.get('tone', 1))
        rgba = np.concatenate([col, a[..., None] * 255], 2)
        opening = (x0 - bx0, y0 - by0, x1 - bx0, y1 - by0)
        variants = [(rgba, opening, None)]
        for target, cuts in f.get('widen', []):
            v, vop, P = widen(rgba, opening, target, cuts)
            variants.append((v, vop, (target, P)))
        for i, (v, vop, info) in enumerate(variants):
            sc = 1000 / max(v.shape[:2])
            img = Image.fromarray(np.clip(v, 0, 255).astype(np.uint8), 'RGBA')
            img = img.resize((round(img.width * sc), round(img.height * sc)), Image.LANCZOS)
            name = f"{f['id']}{'' if i == 0 else f'-w{i}'}.webp"
            img.save(os.path.join(ROOT, 'frames', name), quality=88, method=6)
            vx0, vy0, vx1, vy1 = [round(c * sc, 1) for c in vop]
            meta.append(dict(file=name, w=img.width, h=img.height, open=[vx0, vy0, vx1, vy1], ratio=round((vx1 - vx0) / (vy1 - vy0), 3), finish=f['finish']))
            print(name, img.size, 'ratio', meta[-1]['ratio'], '' if not info else f'(target {info[0]:.2f}, period/conf {info[1]})')
        sources.append(f"{f['id']:<8} {o.get('title')}, {o.get('objectDate') or '?'} — {o.get('department')}  https://www.metmuseum.org/art/collection/search/{f['id']}")
    json.dump(meta, open(os.path.join(ROOT, 'frames.json'), 'w'), indent=1)
    with open(os.path.join(ROOT, 'SOURCES.txt'), 'w', encoding='utf-8') as fp:
        fp.write('Gallery 테마 질감과 액자 — 모두 CC0 (출처 표시 의무 없음). tools/make_gallery_assets.py 로 다시 만든다.\n\n')
        fp.write('floor.jpg, floor_rough.jpg  Poly Haven granite_tile (Charlotte Baglioni)\n')
        fp.write('wall.jpg, wall_n.jpg        Poly Haven plastered_wall_04 (Rob Tuytel)\n\n')
        fp.write('frames/ — The Metropolitan Museum of Art, Open Access (CC0). 흑백 사진은 금박/흑단 색으로 옮겼고, -w 판은 장식 띠를 이어 붙여 넓힌 것\n')
        fp.write('\n'.join(sources) + '\n')

if __name__ == '__main__':
    os.makedirs(ROOT, exist_ok=True)
    textures()
    frames()

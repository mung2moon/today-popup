# Gallery 테마의 벽·바닥 질감과 액자 그림, 창밖 사진을 만든다. 결과는 src/textures/gallery/ 에 저장한다 (작아서 git 에 둔다)
#   python tools/make_gallery_assets.py
# - 질감: Poly Haven(CC0) 사진. 바닥은 광택 화강암 슬래브(5×5 격자), 벽은 미장 벽의 고운 결 + 결의 기울기(노멀맵).
#   설정에서 고르는 다른 벽(나무 패널·직물)과 바닥(헤링본 마루·체크 대리석)은 materials() 가 만든다. 벽은 색을 뺀 결만 남긴다 (색은 gallery.js 가 칠한다)
# - 액자: 메트로폴리탄 미술관 Open Access(CC0)의 실제 옛 액자 사진. 배경과 안쪽을 오려 내고,
#   흑백 사진은 밝기를 금박(또는 흑단) 색으로 옮긴다. 사진의 조명 기울기는 걷어 낸다 (배경이 위에서 다시 비춘다).
#   흔한 커버 비율(1:1, 3:2, 16:9)은 같은 액자의 장식 띠를 한 주기씩 이어 붙여 넓힌 판을 따로 만든다
import sys, io, json, os, urllib.request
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

# --- 설정에서 고르는 벽·바닥 --------------------------------------------------------------------------
# 벽 그림은 shader 의 p / 크기 좌표에 바로 쓴다: 그림의 아래쪽 행이 벽의 위쪽이 아니라, 행이 늘수록 벽 위로 간다 (그래서 뒤집어 저장한다)

def normals(im):
    return np.asarray(im.convert('RGB'), np.float32) / 127.5 - 1

def height(n):
    """노멀맵을 적분해 높이로 (Frankot-Chellappa). 천은 색이 고르고 무늬가 굴곡에만 있어서 높이로 무늬를 되살린다"""
    h, w = n.shape[:2]
    fx, fy = np.meshgrid(np.fft.fftfreq(w), np.fft.fftfreq(h))
    gx, gy = -n[..., 0] / np.maximum(n[..., 2], .2), n[..., 1] / np.maximum(n[..., 2], .2)     # 그림 아래쪽이 +행이라 y 는 부호를 바꾼다
    d = 2j * np.pi * (fx ** 2 + fy ** 2); d[0, 0] = 1
    H = (fx * np.fft.fft2(gx) + fy * np.fft.fft2(gy)) / d
    H[0, 0] = 0
    return np.real(np.fft.ifft2(H)).astype(np.float32)

def detail(a, sigma, std=16):
    """큰 얼룩을 지우고 평균 128, 표준편차 std 로 맞춘다"""
    d = a - ndi.gaussian_filter(a, sigma, mode='wrap')
    return np.clip(d / (d.std() + 1e-6) * std + 128, 0, 255)

def save_wall(name, det, nor, px):
    """det: 결(0~255), nor: 법선(-1~1). 둘 다 그림 방향 그대로 받아 벽 방향으로 뒤집어 저장한다"""
    det, nor = det[::-1], nor[::-1]
    Image.fromarray(det.astype(np.uint8)).resize((px, px), Image.LANCZOS).save(os.path.join(ROOT, f'wall-{name}.jpg'), quality=88)
    rgb = np.clip((nor + 1) * 127.5, 0, 255).astype(np.uint8)
    Image.fromarray(rgb).resize((px, px), Image.LANCZOS).save(os.path.join(ROOT, f'wall-{name}_n.jpg'), quality=90)

def save_floor(name, diffuse, rough, shift=(0, 0)):
    """밝기만 고르게 한다 (화강암과 같이). shift 는 줄눈을 벽선·가운데에 맞추려고 그림을 미는 양 (px)"""
    a = np.asarray(diffuse.convert('RGB'), np.float32)
    big = ndi.gaussian_filter(a.mean(2), 300, mode='wrap')[..., None]
    a = np.roll(a / (big / big.mean()), shift, (0, 1))
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(os.path.join(ROOT, f'floor-{name}.jpg'), quality=86)
    r = Image.fromarray(np.roll(np.asarray(rough.convert('L')), shift, (0, 1))).resize((512, 512), Image.LANCZOS)
    r.save(os.path.join(ROOT, f'floor-{name}_rough.jpg'), quality=88)

def grid_shift(g, n):
    """g 를 n 칸으로 나누는 줄눈이 0 에 오게 미는 양. 밝기가 가장 크게 뛰는 자리들을 주기로 접어 찾는다"""
    p = g.shape[0] // n
    e = np.abs(np.diff(ndi.gaussian_filter1d(g, 2), append=g[:1])).reshape(n, p).sum(0)
    return -int(np.argmax(ndi.gaussian_filter1d(e, 2, mode='wrap')))

def materials():
    # 나무 패널: 가로로 긴 판을 세워 벽 판넬(boiserie)로 쓴다. 나뭇결은 칠에 묻히게 약하게, 판 둘레 홈은 남긴다
    d = np.asarray(polyhaven('wooden_panels', 'Diffuse').convert('L'), np.float32)
    n = normals(polyhaven('wooden_panels', 'nor_gl'))
    d = np.rot90(d)
    n = np.rot90(n); n = np.stack([-n[..., 1], n[..., 0], n[..., 2]], -1)    # 그림을 돌렸으니 기울기 방향도 같이 돌린다
    save_wall('panel', detail(d, 24), n, 1536)
    # 직물: 무늬가 천 굴곡에만 있다. 굴곡을 적분해 같은 색 안의 짙고 옅은 무늬로
    n = normals(polyhaven('quatrefoil_jacquard_fabric', 'nor_gl').resize((2048, 2048), Image.LANCZOS))
    h = height(n)
    save_wall('silk', detail(ndi.gaussian_filter(h, 2, mode='wrap'), 60), n, 1024)
    # 헤링본 마루
    save_floor('parquet', polyhaven('herringbone_parquet', 'Diffuse'), polyhaven('herringbone_parquet', 'Rough'))
    # 체크 대리석: 한 판에 4×4 칸. 줄눈이 벽선과 화면 가운데에 오게 민다
    im = polyhaven('floor_tiles_06', 'Diffuse')
    g = np.asarray(im.convert('L'), np.float32)
    save_floor('marble', im, polyhaven('floor_tiles_06', 'Rough'), (grid_shift(g.mean(1), 4), grid_shift(g.mean(0), 4)))
    print('materials ok')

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
    dict(id=3826, finish='gilt', outer='rect', tone=.9, crop=(0, 0, 1820, 1940), widen=[(16 / 9, [.5])]),
    dict(id=461304, finish='ebony', outer='rect', dark=60, tone=2.2, inset=(4, 7, 6, 10), open_fix=(-12, -124, 12, 12), widen=[(1.0, [.5])]),   # 오른쪽 벽에 진 그림자가 액자로 잡혀 dark 로 뗀다. 사진이 어두워 tone 으로 결을 살린다. 안쪽은 벽이 비치는 가는 줄까지 판다. 위는 고리 자국까지 깎고, 안쪽 위 모서리는 뒤판 그늘 경계가 아니라 실제 턱(y≈668)으로. 1:1 은 흰 커버가 돋보이는 검은 액자로도
    dict(id=3808, finish='gilt', outer='rect', open_fix=(-41, -79, 35, 38), widen=[(1.0, [.5]), (1.5, [.5])]),   # 사진 속 액자에 흰 판지가 비뚤게 끼워져 있어, 판지 가장자리가 아니라 액자 안쪽 턱으로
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

def fit_line(t, v):
    """v = k·t + c 를 맞춘다. 튀는 점(고리 자국·그림자)은 몇 번 걸러 낸다"""
    t, v = t.astype(float), v.astype(float)
    for _ in range(4):
        k, c = np.polyfit(t, v, 1)
        r = np.abs(v - (k * t + c))
        keep = r <= max(1.5, np.percentile(r, 85))
        t, v = t[keep], v[keep]
    return k, c

def outer_quad(im, mask):
    """액자 바깥 네 변(가운데 70%)에 직선을 맞춰 네 모서리(왼위·오위·오아래·왼아래, 1000px)와 변마다 기운 각(°)을 낸다.
    변 자리는 마스크 경계 둘레(±20px)에서 가장 바깥의 센 밝기 턱으로 옮긴다 (마스크는 액자 밑에 진 그림자까지 품기도 한다)"""
    h, w = mask.shape
    gs = ndi.gaussian_filter(np.asarray(im.resize((w, h), Image.LANCZOS).convert('L'), np.float32) / 255, 1.0)
    gx, gy = np.abs(ndi.sobel(gs, 1)), np.abs(ndi.sobel(gs, 0))
    rows, cols = np.where(mask.any(1))[0], np.where(mask.any(0))[0]
    y0, y1, x0, x1 = rows[0], rows[-1], cols[0], cols[-1]
    ty = np.arange(int(y0 + .15 * (y1 - y0)), int(y1 - .15 * (y1 - y0)))
    tx = np.arange(int(x0 + .15 * (x1 - x0)), int(x1 - .15 * (x1 - x0)))
    def snap(prof, p, outward):
        a = max(0, p - 20); seg = prof[a: p + 21]
        strong = np.where(seg >= .6 * seg.max())[0]
        return a + (strong[0] if outward < 0 else strong[-1])
    L = fit_line(ty, np.array([snap(gx[y], mask[y].argmax(), -1) for y in ty]))                 # x = k·y + c
    R = fit_line(ty, np.array([snap(gx[y], w - 1 - mask[y, ::-1].argmax(), 1) for y in ty]))
    T = fit_line(tx, np.array([snap(gy[:, x], mask[:, x].argmax(), -1) for x in tx]))          # y = k·x + c
    B = fit_line(tx, np.array([snap(gy[:, x], h - 1 - mask[::-1, x].argmax(), 1) for x in tx]))
    def meet(V, H):
        y = (H[0] * V[1] + H[1]) / (1 - H[0] * V[0])
        return V[0] * y + V[1], y
    return np.array([meet(L, T), meet(R, T), meet(R, B), meet(L, B)]), [np.degrees(np.arctan(k)) for k in (L[0], R[0], T[0], B[0])]

def rectify(im, q):
    """벽에 건 채 비스듬히 찍은 사진: 액자 바깥 네 모서리(q, 원본 px)가 곧은 직사각형이 되게 원근을 편다.
    직사각형은 마주 보는 변 길이의 평균, 가운데는 그대로. 바깥에서 끌어오는 자리는 가장자리 색으로 채운다 (검은 띠가 안 생기게)"""
    tw = (np.hypot(*(q[1] - q[0])) + np.hypot(*(q[2] - q[3]))) / 2
    th = (np.hypot(*(q[3] - q[0])) + np.hypot(*(q[2] - q[1]))) / 2
    cx, cy = q.mean(0)
    dst = [(cx - tw / 2, cy - th / 2), (cx + tw / 2, cy - th / 2), (cx + tw / 2, cy + th / 2), (cx - tw / 2, cy + th / 2)]
    pad = int(.06 * max(im.size))
    A, b = [], []
    for (x, y), (u, v) in zip(dst, q + pad):                    # 나온 판 (x, y) → 둘레를 덧댄 원본 (u, v)
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; b += [u, v]
    co = np.linalg.solve(np.array(A), np.array(b))
    big = Image.fromarray(np.pad(np.asarray(im), ((pad, pad), (pad, pad), (0, 0)), mode='edge'))
    return big.transform(im.size, Image.PERSPECTIVE, tuple(co), Image.BICUBIC)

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

def body(im, mask, s, dark):
    """검은 액자는 벽에 진 그림자까지 매끈한 덩어리로 잡힌다. 밝기 dark(0~255) 보다 어두운 곳만 액자로 남긴다"""
    if not dark: return mask
    g = np.asarray(im.resize(mask.shape[::-1], Image.LANCZOS).convert('L'), np.float32)
    m = ndi.binary_closing(mask & (ndi.gaussian_filter(g, 1) < dark), iterations=4)
    lab, n = ndi.label(m)
    return ndi.binary_fill_holes(lab == 1 + np.argmax(ndi.sum(m, lab, range(1, n + 1))))

def frames():
    os.makedirs(os.path.join(ROOT, 'frames'), exist_ok=True)
    meta, sources = [], []
    for f in FRAMES:
        o, im = met_image(f['id'])
        if f.get('crop'): im = im.crop(f['crop'])
        if f['outer'] == 'rect':      # 곧은 사각 액자인데 변이 기울어 찍혔으면 원근부터 편다 (안 펴면 바깥 띠가 쐐기꼴, 넓힌 판 이음매에 턱)
            m, s, _ = analyze(im)
            q, deg = outer_quad(im, body(im, m, s, f.get('dark')))
            if max(map(abs, deg)) > .25:
                im = rectify(im, q / s)
                print(f['id'], 'rectified (L R T B deg)', [round(float(d), 2) for d in deg])
        mask_s, s, op = analyze(im)
        if f['outer'] == 'mask':
            mask_s = ndi.binary_erosion(mask_s, iterations=3)   # 사진 배경이 번진 테두리
        mask = np.asarray(Image.fromarray((mask_s * 255).astype(np.uint8)).resize(im.size, Image.BILINEAR), np.float32) / 255
        mask = ndi.gaussian_filter(mask, 1.2)
        mask = np.clip((mask - .5) * 3 + .5, 0, 1)
        if f['outer'] == 'rect':      # 편 사진의 네 변 (마스크 덩어리가 아니라 실제 모서리) 에서 inset 만큼 안으로
            q, _ = outer_quad(im, body(im, mask_s, s, f.get('dark')))
            l, t, r, b = f.get('inset', (2, 2, 2, 2))
            box = ((q[0, 0] + q[3, 0]) / 2 + l, (q[0, 1] + q[1, 1]) / 2 + t, (q[1, 0] + q[2, 0]) / 2 - r, (q[2, 1] + q[3, 1]) / 2 - b)
            ox0, oy0, ox1, oy1 = [int(round(v / s)) for v in box]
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
        fp.write('wall.jpg, wall_n.jpg        Poly Haven plastered_wall_04 (Rob Tuytel)\n')
        fp.write('wall-panel.jpg, _n.jpg      Poly Haven wooden_panels (Dimitrios Savva)\n')
        fp.write('wall-silk.jpg, _n.jpg       Poly Haven quatrefoil_jacquard_fabric (colormass, Rico Cilliers)\n')
        fp.write('floor-parquet.jpg, _rough   Poly Haven herringbone_parquet (Jenelle van Heerden, Sergej Majboroda)\n')
        fp.write('floor-marble.jpg, _rough    Poly Haven floor_tiles_06 (Rob Tuytel)\n\n')
        fp.write('frames/ — The Metropolitan Museum of Art, Open Access (CC0). 흑백 사진은 금박/흑단 색으로 옮겼고, -w 판은 장식 띠를 이어 붙여 넓힌 것\n')
        fp.write('\n'.join(sources) + '\n')

# --- 창밖 사진 ---------------------------------------------------------------------------------------
# Poly Haven(CC0) 야외 HDRI 의 원본 해상도 'Tonemapped JPG' (8192×4096) 에서 창으로 보이는 띠(지평선 아래 35°~위 55°)만 잘라
# 8192×2048 JPEG 로. 화면에서 1.5배 남짓 늘어나 보인다 (2K 전체는 6배). 방의 빛 단위로 바꾸는 배율은 gallery-room.js 의 SKY 에 (k)
# 유명한 곳으로 (2026-11-25): 새벽 베네치아 산마르코 소광장의 해돋이, 낮 로마 콜로세움, 노을 베네치아 석호의 해넘이, 밤 바티칸 성 베드로 광장
PANOS = {'dawn': 'venice_sunrise', 'day': 'colosseum', 'dusk': 'venice_sunset', 'night': 'st_peters_square_night'}
# 전망창(2층의 통유리 방) 창밖: 높은 곳에서 찍은 나무·바다·도시·밤 호수 (2026-12-02 사용자 허락을 받아 받음). sky-hi-<이름>.jpg
PANOS_HI = {'dawn': 'treetop_balcony', 'day': 'illovo_beach_balcony', 'dusk': 'sunset_jhbcentral', 'night': 'qwantani_night'}
PANO_BAND = (55, -35)   # 위·아래 끝 (도)

def pano_layers(band):
    """창밖이 움직이게 하는 데 쓰는 판 둘 (4096×1024 띠에서).
    하늘만 남긴 판: 하늘이 아닌 곳(나무·땅)을 둘레 하늘 색으로 메운 것 — 구름을 흘릴 때 나무 뒤에서도 하늘이 나온다.
    가림판: R 하늘, G 바람에 흔들릴 것(풀·나무)의 흔들림 크기"""
    rgb = np.asarray(band, np.float32) / 255; H, W, _ = rgb.shape
    Y = rgb @ np.array([.299, .587, .114], np.float32)
    hz = round(H * PANO_BAND[0] / (PANO_BAND[0] - PANO_BAND[1]))               # 지평선 줄
    ref = ndi.gaussian_filter1d(np.median(Y[:H // 4], 0), 60, mode='wrap')     # 기둥마다 하늘 밝기
    # 하늘: 그 기둥의 하늘 밝기에 가깝고(나무·땅은 어둡다) 지평선 조금 아래까지, 위 끝에서 이어진 것만
    cand = Y > .62 * ref[None]
    cand[hz + 12:] = False
    lab, _ = ndi.label(np.concatenate([cand, cand[:, :8]], 1))                 # 좌우가 이어진 사진
    sky = np.isin(lab, np.unique(lab[0][lab[0] > 0]))[:, :W]
    sky = ndi.binary_fill_holes(sky | (np.arange(H)[:, None] < 4))
    sky[hz + 12:] = False
    known = ndi.binary_erosion(sky, iterations=2).astype(np.float32)
    src = rgb * known[..., None]; fill = src.copy(); done = known > 0
    for sg in (2, 4, 8, 16, 32, 64, 128, 256):                                 # 가까운 하늘부터 점점 넓게 흐려 메운다
        num = np.stack([ndi.gaussian_filter(src[..., c], (sg, sg), mode=('nearest', 'wrap')) for c in range(3)], -1)
        den = ndi.gaussian_filter(known, (sg, sg), mode=('nearest', 'wrap'))
        ok = (den > .02) & ~done
        fill[ok] = num[ok] / den[ok][:, None]; done |= ok
    fill[~done] = fill[done].mean(0)
    # 흔들릴 것: 하늘이 아닌 것 중 뚜렷이 초록인 것 (잎). 건물·돌·그늘은 흔들리면 안 되니 어둡다고 넣지 않는다. 지평선 위로 올라갈수록 크게
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    veg = ndi.binary_opening((~sky) & (g - np.maximum(r, b) > .02) & (Y < .75), iterations=1)
    up = np.clip((hz - np.arange(H)[:, None]) / (H * .08), 0, 1)
    amp = ndi.gaussian_filter(veg.astype(np.float32) * (.3 + .7 * up), 2.5)
    mask = np.stack([ndi.gaussian_filter(sky.astype(np.float32), .8), amp, np.zeros_like(amp)], -1)
    u8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    return u8(fill), u8(mask)

def panoramas(panos=None, prefix='sky'):
    Image.MAX_IMAGE_PIXELS = None
    for name, asset in (panos or PANOS).items():
        f = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))['tonemapped']
        im = Image.open(cached(f'{asset}_tonemapped.jpg', f['url'])).convert('RGB')
        w, h = im.size
        y0, y1 = round(h * (90 - PANO_BAND[0]) / 180), round(h * (90 - PANO_BAND[1]) / 180)
        band = im.crop((0, y0, w, y1)).resize((8192, 2048), Image.LANCZOS)
        band.save(os.path.join(ROOT, f'{prefix}-{name}.jpg'), quality=86, optimize=True)
        fill, mask = pano_layers(band.resize((4096, 1024), Image.LANCZOS))
        fill.save(os.path.join(ROOT, f'{prefix}-{name}-fill.jpg'), quality=86, optimize=True)
        mask.save(os.path.join(ROOT, f'{prefix}-{name}-mask.jpg'), quality=90, optimize=True)
        sky = np.asarray(band.crop((0, 0, 8192, round(2048 * 50 / 90))), np.float32) / 255   # 하늘 띠 (5° 위까지)
        lum = (sky ** 2.2) @ np.array([.2126, .7152, .0722], np.float32)
        print(name, 'median sky lin', round(float(np.median(lum)), 4))

if __name__ == '__main__':
    os.makedirs(ROOT, exist_ok=True)
    if sys.argv[1:] == ['hi']:                 # 전망창 창밖만 다시: python tools/make_gallery_assets.py hi
        panoramas(PANOS_HI, 'sky-hi'); sys.exit()
    textures()
    materials()
    frames()
    panoramas()

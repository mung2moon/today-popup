"""
Viola 테마의 배경 재료를 만든다 (사진과 결과물은 git 에 올리지 않는다).

입력  src/wallpapers/viola-src.webp   흰 스튜디오에서 옆으로 찍은 디아블로 (Bring a Trailer 경매 사진, 1925x1283)
출력  src/wallpapers/viola.webp       화면 비율(16:10)로 넓힌 사진. 차 길이가 화면 폭의 CAR_SHARE 가 되게 가운데에, 바퀴 밑이 화면 아래에서
                                      GROUND 높이에 오게 둔다. 모자란 왼쪽·오른쪽·위는 사진 가장자리의 벽 색을 이어 칠하고,
                                      남는 바닥(사진에서 차 아래는 그림자 없는 흰 바닥)은 잘라 낸다
      src/wallpapers/viola-car.webp   같은 크기에 차만 오린 그림 (rembg isnet-general-use).
                                      반투명한 가장자리에 섞인 흰 배경을 빼 두어, 어두운 시계 앞에서도 흰 테두리가 없다
끝으로 wall.css 에 옮길 값(시계가 숨는 선의 높이와 그 높이에서 차가 가리는 폭)을 화면 폭 % 로 찍는다.

다시 만들기: python tools/make_viola_assets.py [사진 경로]
"""
import os
import sys

import numpy as np
from PIL import Image
from rembg import new_session, remove
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WALL = os.path.join(ROOT, 'src', 'wallpapers')
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(WALL, 'viola-src.webp')
CAR_SHARE = 0.70        # 차 길이 / 화면 폭 (15~85vw). 코끝이 왼쪽 아이콘 열(약 140px / 1440)에서 멀다
GROUND = 7.5            # 바퀴 밑의 높이, 화면 아래에서 화면 폭의 %
ASPECT = 10 / 16        # 화면 높이 / 폭
SEAM = 24               # 사진 가장자리에서 이어 칠한 색으로 넘어가는 폭(px)

photo = Image.open(SRC).convert('RGB')
I = np.asarray(photo).astype(np.float32)
H, W = I.shape[:2]

# --- 1. 차 마스크 ---------------------------------------------------------------
mask = remove(photo, session=new_session('isnet-general-use'), only_mask=True)
a = np.asarray(mask).astype(np.float32) / 255
a[a < 0.02] = 0

# --- 2. 가장자리 색 빼기 -----------------------------------------------------------
# 가장자리 픽셀은 차 색 F 와 뒤 배경 B 가 섞인 값이다: I = F·a + B·(1-a).
# B 는 차에서 4px 넘게 떨어진 배경만 모아 주변으로 흐리게 펼쳐 얻는다 (차 깊숙한 곳은 쓰지 않는다)
bg = ~ndimage.binary_dilation(a > 0, iterations=4)
wsum = ndimage.gaussian_filter(bg.astype(np.float32), 8)
B = np.stack([ndimage.gaussian_filter(I[..., c] * bg, 8) for c in range(3)], -1) / np.maximum(wsum, 1e-4)[..., None]
edge = (a > 0) & (a < 0.98)
F = I.copy()
F[edge] = ((I - B * (1 - a)[..., None]) / np.maximum(a, 0.05)[..., None])[edge]
F = F.clip(0, 255)

# --- 3. 화면 비율로 넓힌 판 ----------------------------------------------------------
ys, xs = np.nonzero(a > 0.5)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
cw = int(round((x1 - x0 + 1) / CAR_SHARE))
ch = int(round(cw * ASPECT))
ox = int(round(cw / 2 - (x0 + x1 + 1) / 2))     # 차를 가운데에
oy = int(round(ch - GROUND / 100 * cw)) - y1      # 바퀴 밑을 GROUND 에 (모자란 위는 이어 칠하고, 남는 바닥은 자른다)
assert 0 <= ox and ox + W <= cw and oy >= 0 and oy + H >= ch, (cw, ch, ox, oy)
H = ch - oy                                       # 화면 아래로 넘치는 바닥 줄을 버린다
I = I[:H]
a = a[:H]

rng = np.random.default_rng(7)
plate = np.zeros((ch, cw, 3), np.float32)
plate[oy:, ox:ox + W] = I

# 왼쪽·오른쪽: 줄마다 사진 가장자리 SEAM px 의 평균색. 벽(밝기 252 아래)은 바깥으로 갈수록 아주 조금 어두워진다 (사진의 조명 감쇠를 잇는다)
def side(cols, width, outward):
    dark = 0.02 * width / 100                                              # 넓게 칠할수록 가장자리 쪽 감쇠도 그만큼 이어진다
    prof = ndimage.gaussian_filter1d(cols.mean(1), 2, axis=0)              # (H, 3)
    wall = prof.mean(1, keepdims=True) < 252
    t = (np.arange(1, width + 1) / max(width, 1))[None, :, None]           # 0 → 1 (바깥 끝)
    t = t if outward == 1 else t[:, ::-1]
    return prof[:, None, :] * (1 - dark * t * wall[:, None, :])

plate[oy:, :ox] = side(I[:, :SEAM], ox, -1)
plate[oy:, ox + W:] = side(I[:, -SEAM:], cw - ox - W, 1)

# 위: 칸마다 넓힌 판의 맨 위 SEAM 줄 평균색, 위로 갈수록 아주 조금 어둡게 (100px 마다 1.5%)
if oy:
    top = ndimage.gaussian_filter1d(plate[oy:oy + SEAM].mean(0), 3, axis=0)   # (cw, 3)
    t = (np.arange(oy, 0, -1) / oy)[:, None, None]
    plate[:oy] = top[None] * (1 - 0.015 * oy / 100 * t)

# 이음매: 사진 안쪽 SEAM px 에서 이어 칠한 색과 사진을 부드럽게 섞는다
def ease(d):
    d = np.clip(d / SEAM, 0, 1)
    return d * d * (3 - 2 * d)

yy, xx = np.mgrid[0:H, 0:W]
k = ease(np.minimum.reduce([xx + 0.5, W - xx - 0.5] + ([yy + 0.5] if oy else [])))[..., None]
fill = plate[oy:, ox:ox + W].copy()
fill[:, :SEAM] = plate[oy:, ox - 1:ox][:, :, :] if ox else fill[:, :SEAM]
fill[:, -SEAM:] = plate[oy:, ox + W:ox + W + 1] if ox + W < cw else fill[:, -SEAM:]
if oy:
    fill[:SEAM] = plate[oy - 1:oy, ox:ox + W]
plate[oy:, ox:ox + W] = I * k + fill * (1 - k)

# 이어 칠한 곳에는 사진과 비슷한 알갱이를 조금
noise = rng.normal(0, 0.8, plate.shape).astype(np.float32)
outside = np.ones((ch, cw), bool)
outside[oy:, ox:ox + W] = False
plate[outside] += noise[outside]

Image.fromarray(plate.clip(0, 255).round().astype(np.uint8)).save(os.path.join(WALL, 'viola.webp'), quality=92, method=6)

car = np.zeros((ch, cw, 4), np.float32)
car[oy:, ox:ox + W, :3] = F[:H]
car[oy:, ox:ox + W, 3] = a * 255
Image.fromarray(car.round().astype(np.uint8), 'RGBA').save(os.path.join(WALL, 'viola-car.webp'), quality=92, alpha_quality=100, method=6)

# --- 4. wall.css 에 옮길 값 ------------------------------------------------------------
A = np.zeros((ch, cw), np.float32)
A[oy:, ox:ox + W] = a
vw = lambda px: px / cw * 100                     # 화면 폭 기준 %
print(f'판 {cw}x{ch}, 사진 자리 x {ox}..{ox + W}, y {oy}..{ch}')
print(f'차 x {vw(x0 + ox):.1f}..{vw(x1 + ox):.1f}vw, 지붕 bottom {vw(ch - (y0 + oy)):.2f}vw, 바닥 bottom {vw(ch - (y1 + oy)):.2f}vw')
print('높이(bottom vw) : 그 줄에서 차가 끊김 없이 가리는 폭 (vw)')
for y in range(y0 + oy + 10, y1 + oy, 12):
    row = A[y] > 0.5
    # 가장 긴 연속 구간
    best, start, run = (0, 0, 0), None, 0
    for x, v in enumerate(np.append(row, False)):
        if v and start is None:
            start = x
        if not v and start is not None:
            if x - start > best[0]:
                best = (x - start, start, x - 1)
            start = None
    print(f'  {vw(ch - y):6.2f} : {vw(best[1]):5.1f} .. {vw(best[2]):5.1f}  ({vw(best[0]):4.1f})')
print('차 윗선 (가로 vw : 그 자리 차 지붕·보닛의 높이, bottom vw)')
cols = A > 0.5
print('  ' + '  '.join(f'{x:.0f}:{vw(ch - np.argmax(cols[:, int(x / 100 * cw)])):.1f}' for x in np.arange(16, 85, 4) if cols[:, int(x / 100 * cw)].any()))

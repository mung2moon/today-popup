# -*- coding: utf-8 -*-
# 카시니가 고리를 가로질러 찍은 두 장(NASA/JPL/SSI)에서 반지름 방향 곡선을 뽑아 고리 텍스처(8192×1 RGBA)를 만든다.
#   PIA11142 "A Full Sweep of Saturn's Rings"  — 햇빛 받은 면, 자연색  → RGB (고리의 색·밝기)
#   PIA08389 "Expanse of Ice"                  — 햇빛 받지 않은 면     → 불투명도를 어림하는 데 (빽빽한 B 고리는 뒤에서 보면 어둡다)
# 가로 좌표 → 반지름은 알려진 틈·가장자리 자리(NASA Saturnian Rings Fact Sheet 의 반지름)를 이어 맞춘다 (사진이 비스듬해 눈금이 고르지 않다).
# 텍스처의 가로는 반지름 73,000 ~ 142,000 km.
import sys
import numpy as np
import cv2

lit_jpg, unlit_jpg, out_png, preview = sys.argv[1:5]
R0, R1, N = 73000., 142000., 8192
r = R0 + (np.arange(N) + .5) / N * (R1 - R0)


def profile(path):
    im = cv2.imread(path).astype(np.float32)
    h = im.shape[0]
    return np.median(im[h // 2 - 12:h // 2 + 12], axis=0)          # (w, 3) BGR — 가운데 줄 둘레(고리가 세로로 곧은 곳)


def sample(prof, marks):
    """marks: [(x, 반지름 km)] 를 이어 반지름마다 x 를 정하고 그 자리의 값을 읽는다"""
    xs = np.array([m[0] for m in marks], np.float64); rs = np.array([m[1] for m in marks], np.float64)
    x = np.interp(r, rs, xs)
    # 맨 안·맨 바깥 눈금은 끝 구간의 기울기로 이어 간다
    k0 = (xs[1] - xs[0]) / (rs[1] - rs[0]); k1 = (xs[-1] - xs[-2]) / (rs[-1] - rs[-2])
    x = np.where(r < rs[0], xs[0] + (r - rs[0]) * k0, x); x = np.where(r > rs[-1], xs[-1] + (r - rs[-1]) * k1, x)
    x = np.clip(x, 0, prof.shape[0] - 1.001)
    i = np.floor(x).astype(int); f = (x - i)[:, None]
    return prof[i] * (1 - f) + prof[i + 1] * f


lit_p, un_p = profile(lit_jpg), profile(unlit_jpg)
# 햇빛 받지 않은 면에서 엔케 틈 자리: 어림한 곳 둘레에서 가장 어두운 곳
Lu = un_p.mean(axis=1); enc = 9600 + int(np.argmin(Lu[9600:10000]))
print('unlit Encke at', enc)
LIT = [(1109, 74658), (1675, 77870), (3302, 87491), (8102, 117580), (8463, 119967), (10582, 133589), (11065, 136775), (11612, 140220)]
UNL = [(442, 74658), (954, 77870), (2489, 87491), (7257, 117580), (7632, 119967), (enc, 133589), (10310, 136775), (10880, 140220)]
lit = sample(lit_p, LIT); un = sample(un_p, UNL)

inside = ((r > 74400) & (r < 137000)) | ((r > 139900) & (r < 140550))
l = np.clip(lit.mean(axis=1) / 205., 0, 1) * inside
u = np.clip(un.mean(axis=1) / 205., 0, 1) * inside
alpha = np.clip(1 - np.exp(-2.4 * l ** 1.5) + .3 * l * (1 - u), 0, 1)
alpha[(r > 139900)] = np.clip(l[(r > 139900)] * 2.5, 0, .5)             # F 고리: 가늘고 성기다
rgba = np.zeros((1, N, 4), np.uint8)
rgba[0, :, :3] = np.clip(lit * inside[:, None] + .5, 0, 255).astype(np.uint8)   # BGR 그대로 (imwrite 가 BGRA)
rgba[0, :, 3] = np.clip(alpha * 255 + .5, 0, 255).astype(np.uint8)
cv2.imwrite(out_png, rgba)
# 눈으로 볼 띠: 위는 색, 아래는 불투명도
strip = np.zeros((120, 2048, 3), np.uint8)
small = cv2.resize(rgba, (2048, 1), interpolation=cv2.INTER_AREA)
strip[:60] = small[0, :, :3][None]; strip[60:] = small[0, :, 3][None, :, None]
cv2.imwrite(preview, strip)
for name, rr in [('C inner', 74658), ('Maxwell', 87491), ('B mid', 105000), ('Huygens', 117680), ('A mid', 128000), ('Encke', 133589), ('A outer', 136775), ('F', 140220)]:
    i = int((rr - R0) / (R1 - R0) * N)
    print('%-8s r=%6d  rgb=%s alpha=%.2f' % (name, rr, rgba[0, i, 2::-1].tolist(), rgba[0, i, 3] / 255))

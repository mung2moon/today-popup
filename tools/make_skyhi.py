# -*- coding: utf-8 -*-
# NASA Deep Star Maps 2020 (milkyway_2020_16k_gal.exr → exr_cache.py 로 푼 mw16k.npy)에서
# 블랙홀 배경의 고해상도 앞쪽 조각 skyhi_gaia1.jpg (경도 ±100°, 위도 ±50°, 8192×4096)를 만든다.
# 자리·색·밝기는 이미 쓰고 있는 sky_gaia1.jpg (3072×1536, 같은 지도를 줄이고 가로로 민 것)에 맞춘다 — 경계에서 티 없이 이어지게.
import os, sys
import numpy as np
import cv2

npy, base_jpg, out_jpg = sys.argv[1], sys.argv[2], sys.argv[3]
OUT_W, OUT_H = 8192, 4096
mm = np.load(npy, mmap_mode='r')
H, W = mm.shape[:2]
base = cv2.imread(base_jpg, cv2.IMREAD_COLOR)           # BGR uint8, sRGB
bh, bw = base.shape[:2]

# 전체를 기존 사진 크기로 줄인 것 (선형값)
q = np.empty((H // 4, W // 4, 3), np.float32)
for y in range(0, H, 256):
    q[y // 4:(y + 256) // 4] = np.asarray(mm[y:y + 256], dtype=np.float32).reshape(64, 4, W // 4, 4, 3).mean(axis=(1, 3))
small = cv2.resize(q, (bw, bh), interpolation=cv2.INTER_AREA)
del q

# 1) 가로로 얼마나 밀려 있나: 밝기 순위(곡선과 무관)로 견준다
def rank(x):
    r = np.empty(x.size, np.float32); r[np.argsort(x.ravel())] = np.linspace(-1, 1, x.size, dtype=np.float32)
    return r.reshape(x.shape)
ra, rb = rank(cv2.resize(small.mean(axis=2), (1536, 768), interpolation=cv2.INTER_AREA)), rank(cv2.resize(base.mean(axis=2).astype(np.float32), (1536, 768), interpolation=cv2.INTER_AREA))
A = np.fft.rfft(ra, axis=1); B = np.fft.rfft(rb, axis=1)
cc = np.fft.irfft((np.conj(A) * B).sum(axis=0), n=1536) / np.sqrt((ra * ra).sum() * (rb * rb).sum())
s2 = int(np.argmax(cc)); print('coarse shift %d/1536 (%.2f deg) rank corr %.4f' % (s2, s2 * 360 / 1536, float(cc[s2])))
# 3072 눈금에서 한 픽셀씩 다듬는다
ga, gb = rank(small.mean(axis=2)), rank(base.mean(axis=2).astype(np.float32))
best = max(((float((np.roll(ga, s, axis=1) * gb).sum()), s) for s in range(2 * s2 - 6, 2 * s2 + 7)))
s = best[1] % bw
print('shift %d/%d px (%.3f deg), rank corr %.4f' % (s, bw, s * 360 / bw, best[0] / float(np.sqrt((ga * ga).sum() * (gb * gb).sum()))))
small = np.roll(small, s, axis=1)                        # 이제 small[x] 가 base[x] 와 같은 자리

# 2) 채널마다 선형값 → 기존 사진의 8비트 값으로 가는 곡선 (단조 증가 LUT)
luts = []
for ch in range(3):
    x = np.log(np.maximum(small[:, :, ch].ravel(), 1e-6)); yv = base[:, :, ch].ravel().astype(np.float32)
    lo, hi = np.percentile(x, .05), np.percentile(x, 99.995)
    edges = np.linspace(lo, hi, 257)
    idx = np.clip(np.digitize(x, edges) - 1, 0, 255)
    order = np.argsort(idx, kind='stable'); idx_s = idx[order]; y_s = yv[order]
    starts = np.searchsorted(idx_s, np.arange(256)); ends = np.searchsorted(idx_s, np.arange(256), side='right')
    med = np.full(256, np.nan, np.float32)
    for k in range(256):
        if ends[k] - starts[k] >= 20: med[k] = np.median(y_s[starts[k]:ends[k]])
    ok = ~np.isnan(med)
    centers = (edges[:-1] + edges[1:]) / 2
    med = np.maximum.accumulate(np.interp(centers, centers[ok], med[ok]))
    luts.append((centers, med))
    print('ch', ch, 'lut', [round(float(v), 1) for v in med[::51]])

def tone(img):
    out = np.empty(img.shape, np.float32)
    for ch in range(3):
        c, m = luts[ch]
        out[:, :, ch] = np.interp(np.log(np.maximum(img[:, :, ch].astype(np.float32), 1e-6)), c, m)
    return out

fit = tone(small)
err = np.abs(fit - base.astype(np.float32))
print('fit mean abs err (0-255): %.2f  p95: %.2f' % (float(err.mean()), float(np.percentile(err, 95))))
cv2.imwrite(os.path.join(os.path.dirname(out_jpg), 'check_fit.jpg'), np.hstack([np.clip(fit, 0, 255).astype(np.uint8)[468:1068, 836:1636], base[468:1068, 836:1636]]))

# 3) 앞쪽 조각 (기존 사진의 가운데 기준 ±100° × ±50°): 16k 지도에서 가운데 열은 (bw/2 - s) 자리
cw, chh = int(round(W * 200 / 360)), int(round(H * 100 / 180))
xc = int(round((bw / 2 - s) * W / bw)) % W
cols = (np.arange(xc - cw // 2, xc - cw // 2 + cw)) % W
cy0 = (H - chh) // 2
print('crop center col', xc, 'of', W, '->', (OUT_W, OUT_H))
hi_img = np.empty((OUT_H, OUT_W, 3), np.uint8)
STEP = 256
for oy in range(0, OUT_H, STEP):
    sy0, sy1 = oy * chh / OUT_H, (oy + STEP) * chh / OUT_H
    a0, a1 = max(0, int(sy0) - 2), min(chh, int(np.ceil(sy1)) + 2)
    src = np.asarray(mm[cy0 + a0:cy0 + a1], dtype=np.float32)[:, cols]
    part = cv2.resize(src, (OUT_W, int(round((a1 - a0) * OUT_H / chh))), interpolation=cv2.INTER_AREA)
    off = int(round((sy0 - a0) * OUT_H / chh))
    hi_img[oy:oy + STEP] = np.clip(tone(part[off:off + STEP]) + .5, 0, 255).astype(np.uint8)
cv2.imwrite(out_jpg, hi_img, [cv2.IMWRITE_JPEG_QUALITY, 90])
print('saved', out_jpg, os.path.getsize(out_jpg) // 1024, 'KB')

# 4) 경계 확인: 조각을 기존 사진 크기로 줄여 같은 자리와 비교
bcw, bch = int(round(bw * 200 / 360)), int(round(bh * 100 / 180))
bx0, by0 = (bw - bcw) // 2, (bh - bch) // 2
down = cv2.resize(hi_img, (bcw, bch), interpolation=cv2.INTER_AREA).astype(np.float32)
ref = base[by0:by0 + bch, bx0:bx0 + bcw].astype(np.float32)
d = np.abs(down - ref)
print('hi vs base in the crop: mean abs diff %.2f, p95 %.2f' % (float(d.mean()), float(np.percentile(d, 95))))
# 눈으로 볼 조각: 은하 중심 둘레 1:1 (왼쪽 새 사진, 오른쪽 기존 사진을 같은 크기로 늘린 것)
gx = int((bw / 2 - 20.7 * bw / 360 - bx0) * OUT_W / bcw); gy = OUT_H // 2
a = hi_img[gy - 300:gy + 300, gx - 400:gx + 400]
bx = int(bw / 2 - 20.7 * bw / 360); r = base[bh // 2 - 300 * bch // OUT_H - 1:bh // 2 + 300 * bch // OUT_H + 1, bx - 400 * bcw // OUT_W - 1:bx + 400 * bcw // OUT_W + 1]
cv2.imwrite(os.path.join(os.path.dirname(out_jpg), 'check_sharp.jpg'), np.hstack([a, cv2.resize(r, (800, 600), interpolation=cv2.INTER_LINEAR)]))

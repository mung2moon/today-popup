# -*- coding: utf-8 -*-
# 지구 고화질 텍스처 만들기 (2026-12-02). 사용: python -I make_earth_hi.py <day.jpg> <night.jpg> <outdir>
#   day.jpg   = NASA Blue Marble Next Generation, world.topo.bathy.200407.3x21600x10800.jpg
#   night.jpg = NASA Black Marble 2016, BlackMarble_2016_3km.jpg
# 만드는 것:
#   earth_16k.bc1   낮 지도 16384x8192, GPU 가 압축된 채로 쓰는 형식(BC1 = DXT1, 한 픽셀에 0.5바이트) + 밉맵.
#                   압축을 풀지 않고 GPU 에 올라가므로 6144px 사진(픽셀마다 4바이트)보다 2.7배 선명하면서 메모리는 비슷하다.
#                   담는 꼴: 'BC1M' · 가로 · 세로 · 단계 수 (각 u32, 작은 끝 먼저) 뒤에 단계별 블록을 큰 것부터 이어 붙임. 줄은 아래에서 위로 (WebGL 의 v=0 이 아래)
#   earth_night.jpg 밤 불빛 8192x4096 흑백 (짙은 남색 바탕을 빼고 불빛의 밝기만)
import sys, struct, os
import numpy as np, cv2

day_path, night_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
W, H = 16384, 8192


def q565(c):                                        # (N,3) 0~255 RGB → 5·6·5 비트 값과, 그것을 다시 편 0~255 색
    r = np.clip(np.rint(c[:, 0] * (31 / 255)), 0, 31).astype(np.uint16)
    g = np.clip(np.rint(c[:, 1] * (63 / 255)), 0, 63).astype(np.uint16)
    b = np.clip(np.rint(c[:, 2] * (31 / 255)), 0, 31).astype(np.uint16)
    back = np.stack([(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)], 1).astype(np.float32)
    return (r << 11) | (g << 5) | b, back


def weights(px, e0, e1):                            # 각 픽셀이 e0→e1 선 위 네 자리(0, 1/3, 2/3, 1) 중 어디에 가까운지 (0~3)
    ax = e1 - e0
    den = np.maximum((ax * ax).sum(1), 1e-6)
    t = ((px - e0[:, None, :]) * ax[:, None, :]).sum(2) / den[:, None]
    return np.clip(np.rint(t * 3), 0, 3)


CODE = np.array([0, 2, 3, 1], np.uint32)            # 자리(0~3) → BC1 의 2비트 값 (0 = c0, 1 = c1, 2 = c0 쪽 1/3, 3 = c1 쪽 1/3)
SHIFT = (np.arange(16, dtype=np.uint32) * 2)[None, :]


def encode(img):                                    # RGB uint8 (h, w, 3), h·w 는 4의 배수 → (h/4 * w/4, 8) 바이트
    h, w = img.shape[:2]
    res = np.empty((h // 4, w // 4, 8), np.uint8)
    step = 512
    for y0 in range(0, h, step):
        s = img[y0:y0 + step]
        sh = s.shape[0]
        px = s.reshape(sh // 4, 4, w // 4, 4, 3).transpose(0, 2, 1, 3, 4).reshape(-1, 16, 3).astype(np.float32)
        m = px.mean(1)
        d = px - m[:, None, :]
        cov = np.einsum('nij,nik->njk', d, d)
        v = px.max(1) - px.min(1) + 1e-3            # 주축: 색 범위의 대각선에서 시작해 몇 번 다듬는다
        for _ in range(4):
            v = np.einsum('njk,nk->nj', cov, v)
            v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
        t = (d * v[:, None, :]).sum(2)
        e0 = m + v * t.max(1)[:, None]
        e1 = m + v * t.min(1)[:, None]
        for it in range(2):                         # 자리를 정하고 → 그 자리에 가장 잘 맞는 양 끝 색을 다시 구한다 (최소제곱)
            c0, b0 = q565(e0)
            c1, b1 = q565(e1)
            if it == 1: break
            k = weights(px, b0, b1) / 3.
            a = 1. - k
            saa, sab, sbb = (a * a).sum(1), (a * k).sum(1), (k * k).sum(1)
            pa, pb = (a[:, :, None] * px).sum(1), (k[:, :, None] * px).sum(1)
            det = saa * sbb - sab * sab
            ok = det > 1e-3
            n0 = (pa * sbb[:, None] - pb * sab[:, None]) / np.where(ok, det, 1.)[:, None]
            n1 = (pb * saa[:, None] - pa * sab[:, None]) / np.where(ok, det, 1.)[:, None]
            e0 = np.where(ok[:, None], np.clip(n0, 0, 255), e0)
            e1 = np.where(ok[:, None], np.clip(n1, 0, 255), e1)
        swap = c0 < c1                              # 네 색 방식은 c0 > c1 이어야 한다
        c0s, c1s = np.where(swap, c1, c0), np.where(swap, c0, c1)
        b0s, b1s = np.where(swap[:, None], b1, b0), np.where(swap[:, None], b0, b1)
        k = weights(px, b0s, b1s).astype(np.int64)
        bits = (CODE[k] << SHIFT).sum(1, dtype=np.uint64).astype(np.uint32)
        bits[c0s == c1s] = 0                        # 한 색 블록: 모두 c0
        blk = np.empty((px.shape[0], 8), np.uint8)
        blk[:, 0] = c0s & 255; blk[:, 1] = c0s >> 8; blk[:, 2] = c1s & 255; blk[:, 3] = c1s >> 8
        blk[:, 4:8] = bits.view(np.uint8).reshape(-1, 4)
        res[y0 // 4:(y0 + sh) // 4] = blk.reshape(sh // 4, w // 4, 8)
        print('  encode', w, y0 + sh, '/', h, flush=True)
    return res


def decode(blocks):                                 # 검사용: 블록 → RGB uint8
    hb, wb = blocks.shape[:2]
    b = blocks.reshape(-1, 8)
    c0 = b[:, 0].astype(np.uint16) | (b[:, 1].astype(np.uint16) << 8)
    c1 = b[:, 2].astype(np.uint16) | (b[:, 3].astype(np.uint16) << 8)
    un = lambda c: np.stack([((c >> 11) << 3) | ((c >> 11) >> 2), (((c >> 5) & 63) << 2) | (((c >> 5) & 63) >> 4), ((c & 31) << 3) | ((c & 31) >> 2)], 1).astype(np.float32)
    p0, p1 = un(c0), un(c1)
    pal = np.stack([p0, p1, (2 * p0 + p1) / 3, (p0 + 2 * p1) / 3], 1)
    bits = b[:, 4:8].copy().view(np.uint32).reshape(-1)
    idx = (bits[:, None] >> SHIFT) & 3
    px = np.take_along_axis(pal, idx[:, :, None].astype(np.int64).repeat(3, 2), 1)
    return np.clip(np.rint(px), 0, 255).astype(np.uint8).reshape(hb, wb, 4, 4, 3).transpose(0, 2, 1, 3, 4).reshape(hb * 4, wb * 4, 3)


# --- 낮 지도
day = cv2.imread(day_path)
print('day', day.shape, flush=True)
day = cv2.resize(day, (W, H), interpolation=cv2.INTER_AREA)
day = np.ascontiguousarray(day[::-1, :, ::-1])      # 아래에서 위로, BGR → RGB
levels = []
img = day
while True:
    blocks = encode(img)
    levels.append((img.shape[1], img.shape[0], blocks))
    if len(levels) == 1:                            # 검사: 풀어서 원래와 견준다
        y, x = H - 2800, 11600                      # (뒤집힌 줄) 아시아 쯤
        ref = img[y:y + 512, x:x + 768]
        dec = decode(blocks[y // 4:(y + 512) // 4, x // 4:(x + 768) // 4])
        err = np.abs(ref.astype(np.float32) - dec.astype(np.float32))
        print('check: mean abs err %.2f, PSNR %.1f dB' % (err.mean(), 10 * np.log10(255 ** 2 / np.mean(err ** 2))), flush=True)
        cv2.imwrite(os.path.join(out, '_bc1_check.png'), np.hstack([ref, dec])[::-1, :, ::-1])
    if img.shape[1] <= 16: break
    img = cv2.resize(img, (img.shape[1] // 2, img.shape[0] // 2), interpolation=cv2.INTER_AREA)
with open(os.path.join(out, 'earth_16k.bc1'), 'wb') as f:
    f.write(b'BC1M' + struct.pack('<III', W, H, len(levels)))
    for w, h, b in levels: f.write(b.tobytes())
print('earth_16k.bc1', os.path.getsize(os.path.join(out, 'earth_16k.bc1')) // 2 ** 20, 'MB,', len(levels), 'levels', flush=True)
del day, img, levels

# --- 밤 불빛: 바다·땅의 짙은 남색 바탕을 빼고 불빛의 밝기만 남긴다 (불빛은 노르스름해서 R,G 가 크다)
n = cv2.imread(night_path).astype(np.float32)
l = np.maximum(n[:, :, 2], n[:, :, 1]) - n[:, :, 0] * .55
l = np.clip((l - 10.) / 200., 0, 1) ** .8
l = cv2.resize(l, (8192, 4096), interpolation=cv2.INTER_AREA)
cv2.imwrite(os.path.join(out, 'earth_night.jpg'), np.clip(l * 255 + .5, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
print('earth_night.jpg', os.path.getsize(os.path.join(out, 'earth_night.jpg')) // 1024, 'KB', flush=True)

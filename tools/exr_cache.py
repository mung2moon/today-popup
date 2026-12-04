# -*- coding: utf-8 -*-
# EXR(스캔라인·ZIP·HALF B,G,R)을 한 번 풀어 float16 원시 파일로 둔다 (여러 번 다시 읽지 않게)
import sys, struct, zlib
import numpy as np

exr, out = sys.argv[1], sys.argv[2]


def read_header(f):
    magic, ver = struct.unpack('<II', f.read(8))
    assert magic == 0x01312f76 and (ver >> 8) == 0
    def rs():
        b = b''
        while True:
            c = f.read(1)
            if c == b'\0': return b.decode()
            b += c
    info = {}
    while True:
        name = rs()
        if not name: break
        rs(); size = struct.unpack('<i', f.read(4))[0]; data = f.read(size)
        if name == 'channels':
            i = 0; ch = []
            while data[i] != 0:
                j = data.index(b'\0', i); ch.append((data[i:j].decode(), struct.unpack('<i', data[j + 1:j + 5])[0])); i = j + 1 + 16
            info['channels'] = ch
        elif name == 'compression': info['compression'] = data[0]
        elif name == 'dataWindow': info['win'] = struct.unpack('<4i', data)
    return info


with open(exr, 'rb') as f:
    info = read_header(f)
    assert info['compression'] == 3 and [c for c, t in info['channels']] == ['B', 'G', 'R'] and all(t == 1 for c, t in info['channels']), info
    x0, y0, x1, y1 = info['win']; W, H = x1 - x0 + 1, y1 - y0 + 1
    n = (H + 15) // 16
    offs = struct.unpack('<%dQ' % n, f.read(8 * n))
    mm = np.lib.format.open_memmap(out, mode='w+', dtype=np.float16, shape=(H, W, 3))
    for o in offs:
        f.seek(o)
        y, size = struct.unpack('<ii', f.read(8))
        raw = f.read(size)
        rows = min(16, H - (y - y0)); want = rows * W * 3 * 2
        if size != want:
            t = np.frombuffer(zlib.decompress(raw), np.uint8)
            d = ((np.cumsum(t, dtype=np.int64) - 128 * np.arange(t.size, dtype=np.int64)) & 255).astype(np.uint8)
            buf = np.empty(want, np.uint8); h = (want + 1) // 2
            buf[0::2] = d[:h]; buf[1::2] = d[h:]
        else:
            buf = np.frombuffer(raw, np.uint8)
        mm[y - y0:y - y0 + rows] = np.transpose(buf.view('<f2').reshape(rows, 3, W), (0, 2, 1))
    mm.flush()
print('cached', out, (H, W, 3))

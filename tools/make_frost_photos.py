"""
Frost 테마의 창밖 사진을 만든다 (사진은 git 에 올리지 않는다).

원본은 Unsplash 에서 받아 tools/.cache/frost/ 에 둔다 (2026-11-08 사용자가 고른 세 장, 무료 라이선스)
  southpole  NOAA — Atmospheric Research Observatory, South Pole, Antarctica (퍼블릭 도메인)   unsplash.com/photos/WWVD4wXRX38
  houses     Jonatan Pie — Iceland (Unsplash 라이선스)                                         unsplash.com/photos/9KZ0dP7CTPE
  twilight   Ken Cheung — Iceland (Unsplash 라이선스)                                          unsplash.com/photos/MsQDkYw-PTk
출력 src/wallpapers/frost-<이름>.jpg   폭 3200px (화면 2880px 보다 조금 크게), JPEG 품질 90.
                                      줄이기만 하고 색·밝기는 그대로 둔다 (밝기·오로라 범위는 frost.js 의 PHOTOS 에서 맞춘다)

다시 만들기: python tools/make_frost_photos.py
"""
import os
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', '.cache', 'frost')
WALL = os.path.join(ROOT, 'src', 'wallpapers')
WIDTH = 3200

PHOTOS = {
    'southpole': 'photo-1562743338-51caec0b0e65',
    'houses': 'photo-1483310354109-4c18fe172a1c',
    'twilight': 'photo-1612686635542-2244ed9f8ddc',
}

os.makedirs(CACHE, exist_ok=True)
os.makedirs(WALL, exist_ok=True)
for name, pid in PHOTOS.items():
    src = os.path.join(CACHE, pid + '.jpg')
    if not os.path.exists(src):
        req = urllib.request.Request('https://images.unsplash.com/' + pid, headers={'User-Agent': 'today-popup/0.1'})
        with urllib.request.urlopen(req, timeout=60) as r, open(src, 'wb') as f:
            f.write(r.read())
    im = Image.open(src)
    im.load()
    im = im.convert('RGB')
    h = round(im.height * WIDTH / im.width)
    out = im.resize((WIDTH, h), Image.LANCZOS) if im.width > WIDTH else im
    dst = os.path.join(WALL, f'frost-{name}.jpg')
    out.save(dst, quality=90, subsampling=0, optimize=True)
    print(f'{name}: {im.width}x{im.height} {os.path.getsize(src) // 1024}KB -> {out.width}x{out.height} {os.path.getsize(dst) // 1024}KB')

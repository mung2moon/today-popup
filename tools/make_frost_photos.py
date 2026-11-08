"""
Frost 테마의 창밖 사진을 만든다 (사진은 git 에 올리지 않는다).

원본은 Unsplash 에서 받아 tools/.cache/frost/ 에 둔다 (2026-11-08 사용자가 고른 다섯 장, Unsplash 라이선스, 모두 카메라 정보가 있는 실제 사진)
  기지 안에서 내다보는 설정이라 건물·사람·불빛이 보이는 사진은 쓰지 않는다 (남극점 기지·설원의 집 사진은 3차 수정에서 뺌)
  twilight  Ken Cheung — Iceland, 박명의 오로라 띠와 얼어붙은 강                      unsplash.com/photos/MsQDkYw-PTk
  peaks     Daphne Fecheyr — 푸른 박명의 설산과 청록 오로라                           unsplash.com/photos/_75FrWi1KL4
  coast     Lightscape — Tromsø, Norway, 눈 덮인 해안과 얼어 가는 만                  unsplash.com/photos/Eeaf2izntuM
  lake      Vincent Guth — Mývatn, Iceland, 눈 쌓인 바위와 잔잔한 물                  unsplash.com/photos/Sdc35GnHgvI
  valley    Jonatan Pie — Thórsmörk, Iceland, 눈 덮인 골짜기와 오로라 빛줄기, 달     unsplash.com/photos/7FfG8zcPcXU
출력 src/wallpapers/frost-<이름>.jpg   폭 3200px (화면 2880px 보다 조금 크게), JPEG 품질 90.
     src/wallpapers/frost-<이름>-thumb.jpg  폭 320px (설정 창의 사진 고르기 칸)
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
    'twilight': 'photo-1612686635542-2244ed9f8ddc',
    'peaks': 'photo-1675889335550-97b8f3658388',
    'coast': 'photo-1531366599837-ce0c0e17657c',
    'lake': 'photo-1473425021274-58232d06e88b',
    'valley': 'photo-1488703480497-dfcccd4894d1',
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
    thumb = os.path.join(WALL, f'frost-{name}-thumb.jpg')
    im.resize((320, round(im.height * 320 / im.width)), Image.LANCZOS).save(thumb, quality=84, optimize=True)
    print(f'{name}: {im.width}x{im.height} {os.path.getsize(src) // 1024}KB -> {out.width}x{out.height} {os.path.getsize(dst) // 1024}KB, thumb {os.path.getsize(thumb) // 1024}KB')

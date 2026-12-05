"""Rain 테마 창밖 사진을 만든다: Gallery 의 높은 곳 파노라마(Poly Haven, CC0)에서 16:9 한 장씩 잘라 낸다.
창밖은 김 서린 유리 너머라 흐리게 보이므로 해상도는 2048 폭이면 충분하다.
실행: python tools/make_rain_assets.py   (today-popup 폴더에서)
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'src', 'textures', 'gallery')
OUT = os.path.join(HERE, '..', 'src', 'textures', 'rain')
# 이름: (파노라마, 가운데 u(0~1), 지평선이 잘라 낸 사진의 몇 % 높이에 오게, 지평선이 파노라마의 몇 % 높이에 있나)
PICS = {
    'city': ('sky-hi-dusk.jpg', .41, .52, .56),    # 요하네스버그 옥상의 노을 (sunset_jhbcentral)
    'forest': ('sky-hi-dawn.jpg', .70, .50, .65),  # 나무 위 테라스에서 본 숲 골짜기 (treetop_balcony)
    'sea': ('sky-hi-day.jpg', .87, .50, .62),      # 바닷가 아파트 발코니에서 본 바다 (illovo_beach_balcony)
}
W, H = 2048, 1152

os.makedirs(OUT, exist_ok=True)
for name, (f, u, at, hz) in PICS.items():
    im = Image.open(os.path.join(SRC, f)).convert('RGB')
    pw, ph = im.size
    x0 = int(u * pw - W / 2) % pw
    y0 = max(0, min(ph - H, int(hz * ph - at * H)))
    wide = Image.new('RGB', (pw * 2, ph)); wide.paste(im, (0, 0)); wide.paste(im, (pw, 0))   # 이음매를 넘어 잘라도 되게
    wide.crop((x0, y0, x0 + W, y0 + H)).save(os.path.join(OUT, name + '.jpg'), quality=88)
    print(name, x0, y0)

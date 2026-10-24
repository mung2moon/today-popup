"""사진 테마의 '간유리' 바탕을 미리 만든다.

위젯 판이 실시간으로 뒤를 흐리게 하면(backdrop-filter) 그래픽 메모리를 약 300MB 더 쓴다.
배경 사진은 움직이지 않으므로, 판 뒤에 보일 모습(흐림 14px·채도 1.4·밝기 0.82 + 고운 결)을 한 번 만들어 두고
판마다 화면 위치에 맞춰 깐다 (src/glass.js).

    python tools/make_frost.py src/wallpapers/livery.jpg src/wallpapers/livery-frost.jpg
"""
import sys
from PIL import Image, ImageEnhance, ImageFilter
import random

src, out = sys.argv[1], sys.argv[2]
SCREEN_W = 1440            # 화면 너비(논리 px). 사진은 화면 너비에 맞춰 깔린다 (wall.css)
W = 736                    # 흐린 그림이라 작게 저장해도 된다
im = Image.open(src).convert('RGB')
im = im.resize((W, round(W * im.height / im.width)), Image.LANCZOS)
sigma = 14 / (SCREEN_W / W)                         # CSS blur(14px) 를 이 크기로 옮긴 값
im = im.filter(ImageFilter.GaussianBlur(sigma))
im = ImageEnhance.Color(im).enhance(1.4)
im = ImageEnhance.Brightness(im).enhance(0.82)
# 고운 결: 아주 옅은 잡음 (실시간 feTurbulence 대신)
rnd = random.Random(3)
px = im.load()
for y in range(im.height):
    for x in range(im.width):
        n = rnd.randint(-5, 5)
        r, g, b = px[x, y]
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
im.save(out, quality=86)
print(out, im.size)

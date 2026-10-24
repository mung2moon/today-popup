# Court 테마의 바닥·숫자 질감을 만든다. Poly Haven(CC0) 사진을 받아서 색을 빼고 '결'(평균 회색 128)만 남긴다.
# 색은 court.js 가 칠하고, 이 결을 겹치기(overlay)로 얹는다. 결과는 src/textures/court/ 에 저장한다 (작아서 git 에 둔다)
#   python tools/make_court_textures.py
import io, json, os, urllib.request
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'textures', 'court')
# 이름: (Poly Haven 질감, 넓은 얼룩을 지우는 흐림 반경, 중간 크기 무늬를 남기는 비율, 세기, 저장 크기)
#  - 근접 질감은 알갱이만 (넓은 얼룩을 대부분 지운다), 드론 질감(_wide)은 비질·미끄럼 자국 같은 중간 무늬를 살린다
SPEC = {
    'clay':      ('baseball_playground', 40, .6, 22, 1024),   # 야구장 내야 흙 (3m 한 장)
    'hard':      ('clean_asphalt',       40, .4, 16, 1024),   # 깨끗한 아스팔트 (2.1m)
    'stone':     ('beige_wall_001',      40, .5, 18, 1024),   # 미장 벽 (숫자 표면)
    'clay_wide': ('dirt_aerial_03',      None, 1, 22, 2048),  # 드론으로 찍은 다진 흙 (25m)
    'hard_wide': ('aerial_asphalt_01',   None, 1, 22, 2048),  # 드론으로 찍은 포장면 (30m)
}

def get(url):   # Poly Haven API 는 User-Agent 가 없으면 403 을 준다
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'today-popup texture script'})).read()

def fetch(asset):
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    return Image.open(io.BytesIO(get(files['Diffuse']['2k']['jpg']['url']))).convert('L')

os.makedirs(OUT, exist_ok=True)
for name, (asset, low_r, keep, strength, size) in SPEC.items():
    im = fetch(asset)
    a = np.asarray(im, dtype=np.float32)
    if low_r:
        big = np.asarray(im.filter(ImageFilter.GaussianBlur(220)), dtype=np.float32)
        low = np.asarray(im.filter(ImageFilter.GaussianBlur(low_r)), dtype=np.float32)
        d = (a - low) + (low - big) * keep
    else:
        d = a - np.asarray(im.filter(ImageFilter.GaussianBlur(500)), dtype=np.float32)
    d = d / (d.std() + 1e-6) * strength + 128
    out = Image.fromarray(np.clip(d, 0, 255).astype(np.uint8)).resize((size, size), Image.LANCZOS)
    out.save(os.path.join(OUT, f'{name}.jpg'), quality=86)
    print(name, asset)

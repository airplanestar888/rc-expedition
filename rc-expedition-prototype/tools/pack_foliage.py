
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
import json
from PIL import Image

BASE = 'https://dl.polyhaven.org/file/ph-assets/Models'
ASSETS = [
    ('fern_02', 'fern_02', 'fern', 768),
    ('tree_small_02', 'tree_small_02_leaves', 'canopy', 768),
]
TARGET = Path(__file__).resolve().parents[1] / 'public' / 'forest'

def load(url):
    with urlopen(url, timeout=35) as reply:
        return Image.open(BytesIO(reply.read()))

def pack(entry):
    asset, texture, name, maximum = entry
    diffuse = f'{BASE}/jpg/1k/{asset}/{texture}_diff_1k.jpg'
    alpha = f'{BASE}/jpg/1k/{asset}/{texture}_alpha_1k.jpg'
    image = load(diffuse).convert('RGB')
    mask = load(alpha).convert('L').resize(image.size)
    # Remove compression noise in the transparent portion of the scan.
    image.putalpha(mask.point([0 if n < 10 else n for n in range(256)]))
    image.thumbnail((maximum,maximum), Image.Resampling.LANCZOS)
    image.save(TARGET / f'{name}-foliage.webp', quality=84, method=6)
    return {'atlas':name,'asset':asset,'page':f'https://polyhaven.com/a/{asset}','license':'CC0-1.0',
            'pixels':list(image.size),'sourceFiles':[diffuse,alpha]}

def main():
    TARGET.mkdir(parents=True,exist_ok=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        sources=list(pool.map(pack,ASSETS))
    (TARGET/'foliage-sources.json').write_text(json.dumps(sources,indent=2)+'\n',encoding='utf8')
    for row in sources:
        print(row['atlas'],row['pixels'])

if __name__=='__main__':
    main()


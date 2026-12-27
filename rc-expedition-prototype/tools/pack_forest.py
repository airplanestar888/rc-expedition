
"""Build the local visual texture packs from Poly Haven's CC0 downloads."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
import argparse
import json
import subprocess
from tempfile import TemporaryDirectory

from PIL import Image

BASE = 'https://dl.polyhaven.org/file/ph-assets'
TARGET = Path(__file__).resolve().parents[1] / 'public' / 'forest'
SETS = {
    'soil': ('forest_ground_04', 768, 512),
    'litter': ('forest_leaves_04', 768, 512),
    'mud': ('mud_forest', 768, 512),
    'stone': ('mossy_rock', 768, 512),
    'bark': ('bark_brown_01', 896, 640),
}
SKY = 'mossy_forest'

def download(url):
    with urlopen(url, timeout=50) as response:
        return response.read()

def tex_url(slug, channel):
    return f'{BASE}/Textures/jpg/1k/{slug}/{slug}_{channel}_1k.jpg'

def load_map(slug, channel, size):
    data = download(tex_url(slug, channel))
    return Image.open(BytesIO(data)).convert('RGB').resize((size,size), Image.Resampling.LANCZOS)

def compact_channel(channel, size):
    # The scalar maps change slowly at this scale. Coarser scalar alpha
    # leaves the detailed RGB budget for the visible color and normal maps.
    lut = [round(round(v / 255 * 15) / 15 * 255) for v in range(256)]
    return channel.resize((176, 176), Image.Resampling.LANCZOS).resize(
        (size, size), Image.Resampling.BILINEAR).point(lut)

def pack(item):
    kind, (slug, albedo_size, normal_size) = item
    arm = load_map(slug, 'arm', albedo_size)
    albedo = load_map(slug, 'diff', albedo_size)
    normal = load_map(slug, 'nor_gl', normal_size)
    occlusion, roughness, _ = arm.split()
    albedo.putalpha(compact_channel(roughness, albedo_size))
    normal.putalpha(compact_channel(occlusion, normal_size))
    albedo.save(TARGET / f'{kind}-color.webp', quality=77, method=5)
    normal.save(TARGET / f'{kind}-detail.webp', quality=86, method=5)
    return {
        'material': kind, 'asset': slug, 'page': f'https://polyhaven.com/a/{slug}',
        'license': 'CC0-1.0', 'albedoRoughness': albedo_size, 'normalOcclusion': normal_size,
        'sourceFiles': [tex_url(slug,c) for c in ('diff','arm','nor_gl')],
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--blender', type=Path, help='Blender executable for the 512-pixel HDRI.')
    args = parser.parse_args()
    TARGET.mkdir(parents=True, exist_ok=True)
    hdr_url = f'{BASE}/HDRIs/hdr/1k/{SKY}_1k.hdr'
    with ThreadPoolExecutor(max_workers=6) as pool:
        sky = pool.submit(download,hdr_url)
        sources = list(pool.map(pack,SETS.items()))
        hdr = sky.result()
    if args.blender:
        with TemporaryDirectory() as work:
            src = Path(work) / 'original.hdr'
            dst = Path(work) / 'forest-light.hdr'
            src.write_bytes(hdr)
            expr = (f"import bpy; i=bpy.data.images.load({str(src)!r}); "
                    f"i.scale(512, 256); i.filepath_raw={str(dst)!r}; i.file_format='HDR'; i.save()")
            subprocess.run([str(args.blender), '-b', '--python-exit-code', '1', '--python-expr', expr], check=True)
            hdr = dst.read_bytes()
    (TARGET / 'forest-light.hdr').write_bytes(hdr)
    sources.append({'asset': SKY, 'page':f'https://polyhaven.com/a/{SKY}',
                    'license':'CC0-1.0', 'width':512 if args.blender else 1024, 'sourceFiles':[hdr_url]})
    (TARGET / 'sources.json').write_text(json.dumps(sources,indent=2)+'\n',encoding='utf-8')
    print('Prepared', sum(p.stat().st_size for p in TARGET.iterdir() if p.is_file()), 'bytes of forest assets')

if __name__=='__main__':
    main()


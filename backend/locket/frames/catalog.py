"""Public-source metadata extraction and immutable local PNG frame assets."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
from urllib.parse import urljoin,urlsplit

from PIL import Image,UnidentifiedImageError

SOURCE_URL='https://heylocket.xyz/tuy-chinh?tab=frames'
ORIGIN='https://heylocket.xyz'
MAX_IMAGE_BYTES=8*1024*1024
_SHA=re.compile(r'[a-f0-9]{64}')
_KEY=re.compile(r'[a-zA-Z0-9_-]{1,120}')
_IMAGE=re.compile(r'/uploads/frames/[a-zA-Z0-9_-]+\.png')


def image_path(sha):
    if not isinstance(sha,str) or not _SHA.fullmatch(sha):
        raise ValueError('invalid_frame_checksum')
    root=Path(os.environ.get('LOCKET_FRAMES_ROOT') or Path(__file__).resolve().parents[2]/'storage'/'locket-frames').resolve()
    return root/(sha+'.png')


def resolve_image_path(sha):
    """Prefer persistent overrides; ship default PNGs with the application."""
    runtime = image_path(sha)
    bundled = Path(__file__).resolve().with_name('assets') / (sha + '.png')
    return runtime if runtime.is_file() or not bundled.is_file() else bundled


def image_url(sha):
    image_path(sha)
    return '/api/frames/images/'+sha+'.png'


def validate_source_url(value):
    if not isinstance(value,str) or any(ord(c)<33 for c in value):
        raise ValueError('invalid_frame_source')
    url=urljoin(ORIGIN,value)
    parts=urlsplit(url)
    if parts.scheme!='https' or parts.netloc!='heylocket.xyz' or parts.query or parts.fragment or not _IMAGE.fullmatch(parts.path):
        raise ValueError('invalid_frame_source')
    return url


def _catalogs(value):
    if isinstance(value,dict):
        if isinstance(value.get('catalog'),list):
            yield value['catalog']
        for child in value.values():
            yield from _catalogs(child)
    elif isinstance(value,list):
        for child in value:
            yield from _catalogs(child)


def parse_catalog(html):
    """Decode Next hydration data as JSON; never evaluate source JavaScript."""
    decoder=json.JSONDecoder()
    rows=[]
    for script in re.findall(r'<script\b[^>]*>(.*?)</script>',html,re.S|re.I):
        for marker in re.finditer(r'self\.__next_f\.push\(',script):
            try:
                chunk,_=decoder.raw_decode(script[marker.end():].lstrip())
            except ValueError:
                continue
            if not isinstance(chunk,list) or len(chunk)<2 or not isinstance(chunk[1],str):
                continue
            for line in chunk[1].splitlines():
                _,separator,encoded=line.partition(':')
                if not separator:continue
                try: value=json.loads(encoded)
                except ValueError:continue
                for catalog in _catalogs(value):
                    if catalog and all(isinstance(item,dict) and 'url' in item for item in catalog):
                        rows.extend(catalog)
    frames={}
    for row in rows:
        key=row.get('uid') or row.get('id')
        name=row.get('name') or row.get('title')
        category=row.get('categoryName') or row.get('category') or 'Khác'
        if not isinstance(key,str) or not _KEY.fullmatch(key) or not isinstance(name,str) or not name.strip() or len(name)>160:
            raise ValueError('invalid_frame_metadata')
        if not isinstance(category,str) or not category.strip() or len(category)>80:
            raise ValueError('invalid_frame_category')
        frame=dict(source_key=key,name=name.strip(),category=category.strip(),source_url=validate_source_url(row['url']),sort_order=len(frames))
        if key in frames:
            if any(frame[k]!=frames[key][k] for k in ('name','category','source_url')):
                raise ValueError('conflicting_frame_id')
            continue
        frames[key]=frame
    if not frames:raise ValueError('frame_catalog_not_found')
    return list(frames.values())


def validate_png(data):
    if not isinstance(data,bytes) or not data or len(data)>MAX_IMAGE_BYTES:
        raise ValueError('invalid_frame_size')
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.format!='PNG' or img.width!=img.height or not 64<=img.width<=4096 or getattr(img,'is_animated',False):
                raise ValueError('invalid_frame_dimensions')
            if 'A' not in img.getbands() and 'transparency' not in img.info:
                raise ValueError('frame_transparency_required')
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            img.load()
    except (UnidentifiedImageError,OSError,SyntaxError,Image.DecompressionBombError) as exc:
        raise ValueError('invalid_frame_png') from exc
    return hashlib.sha256(data).hexdigest()

"""Catalog extraction and PNG validation without network or real databases."""
import hashlib
import io
import json
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))


def html_catalog(rows):
    payload='8:'+json.dumps(['$', 'component', None, {'catalog':rows}],ensure_ascii=False)
    return '<script>self.__next_f.push('+json.dumps([1,payload])+')</script>'


def row(**changes):
    return {'id':'frame_test','name':'Khung thử','categoryName':'Dễ thương',
            'url':'/uploads/frames/frame_test.png',**changes}


def png(size=(128,128),mode='RGBA'):
    output=io.BytesIO()
    Image.new(mode,size).save(output,format='PNG')
    return output.getvalue()


def test_extracts_the_real_next_catalog_with_unicode_and_canonical_urls():
    from locket.frames.catalog import parse_catalog
    frames=parse_catalog(html_catalog([row()]))
    assert frames==[{'source_key':'frame_test','name':'Khung thử','category':'Dễ thương',
                    'source_url':'https://heylocket.xyz/uploads/frames/frame_test.png','sort_order':0}]


@pytest.mark.parametrize('url',['https://evil.invalid/a.png','http://heylocket.xyz/uploads/frames/a.png',
    '/uploads/frames/../secret.png','/uploads/frames/test.svg','https://heylocket.xyz:8443/uploads/frames/a.png'])
def test_catalog_refuses_unapproved_image_locations(url):
    from locket.frames.catalog import parse_catalog
    with pytest.raises(ValueError):
        parse_catalog(html_catalog([row(url=url)]))


def test_deduplicates_identical_catalogs_but_rejects_conflicting_ids():
    from locket.frames.catalog import parse_catalog
    assert len(parse_catalog(html_catalog([row(),row()])))==1
    with pytest.raises(ValueError):
        parse_catalog(html_catalog([row(),row(name='Different')]))


def test_png_is_square_and_content_addressed(tmp_path,monkeypatch):
    from locket.frames.catalog import validate_png,image_path,image_url
    data=png()
    sha=validate_png(data)
    assert sha==hashlib.sha256(data).hexdigest()
    monkeypatch.setenv('LOCKET_FRAMES_ROOT',str(tmp_path))
    assert image_path(sha)==tmp_path/(sha+'.png')
    assert image_url(sha)=='/api/frames/images/'+sha+'.png'
    for invalid in ['../x','a'*63,'A'*64,'g'*64]:
        with pytest.raises(ValueError):image_path(invalid)


@pytest.mark.parametrize('data',[b'not png',png((128,256)),png((16,16)),png(mode='RGB')])
def test_invalid_or_nontransparent_frames_are_rejected(data):
    from locket.frames.catalog import validate_png
    with pytest.raises(ValueError):validate_png(data)

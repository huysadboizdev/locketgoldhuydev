"""Preview/import the approved public HeyLocket Widget frame catalog.

Default is read-only preview. --apply requires an explicitly named existing DB.
Downloaded PNGs are validated and stored by checksum; historical files stay intact.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'backend'))
from locket.frames.catalog import SOURCE_URL,MAX_IMAGE_BYTES,parse_catalog,validate_png,image_path


class ApprovedRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        from urllib.parse import urlsplit
        parts=urlsplit(newurl)
        if parts.scheme!='https' or parts.netloc!='heylocket.xyz':
            raise ValueError('Source redirected outside the approved host')
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def fetch(url,limit):
    opener=urllib.request.build_opener(ApprovedRedirects())
    request=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 (LocketFramesCatalogImporter/1.0)'})
    with opener.open(request,timeout=25) as response:
        data=response.read(limit+1)
    if len(data)>limit:raise ValueError('Source response exceeds size limit')
    return data


def download(frame):
    data=fetch(frame['source_url'],MAX_IMAGE_BYTES)
    sha=validate_png(data)
    target=image_path(sha)
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists():
        if validate_png(target.read_bytes())!=sha:
            raise ValueError('Stored frame checksum mismatch')
    else:
        descriptor,name=tempfile.mkstemp(prefix=sha+'.',suffix='.tmp',dir=target.parent)
        temporary=Path(name)
        try:
            with os.fdopen(descriptor,'wb') as output:
                output.write(data)
            try:
                temporary.replace(target)
            except OSError:
                # Windows may reject simultaneous replacements after another
                # download has already published the identical asset.
                if not target.is_file() or validate_png(target.read_bytes())!=sha:
                    raise
        finally:
            temporary.unlink(missing_ok=True)
    return {**frame,'sha256':sha,'bytes':len(data)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--database',type=Path)
    parser.add_argument('--expected-count',type=int,default=53)
    args=parser.parse_args()
    if args.apply and (args.database is None or not args.database.is_file()):
        parser.error('--apply requires --database pointing at an existing database')
    frames=parse_catalog(fetch(SOURCE_URL,2400000).decode('utf-8'))
    if len(frames)!=args.expected_count:
        raise ValueError(f'Expected {args.expected_count} frames, found {len(frames)}; review source changes first')
    print(json.dumps({'source':SOURCE_URL,'frame_count':len(frames),'categories':sorted({f['category'] for f in frames}),'apply':args.apply}))
    if not args.apply:return
    with ThreadPoolExecutor(max_workers=4) as pool:
        imported=list(pool.map(download,frames))
    from locket.frames.storage import migrate
    conn=sqlite3.connect(args.database.resolve().as_uri()+'?mode=rw',uri=True,isolation_level=None)
    conn.row_factory=sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    migrate(conn)
    now=time.time()
    try:
        conn.execute('BEGIN IMMEDIATE')
        for frame in imported:
            conn.execute('''INSERT INTO locket_frames(source_key,name,category,sha256,source_url,is_active,sort_order,created_at,updated_at)
                VALUES(?,?,?,?,?,1,?,?,?) ON CONFLICT(source_key) DO UPDATE SET
                name=excluded.name,category=excluded.category,sha256=excluded.sha256,source_url=excluded.source_url,
                sort_order=excluded.sort_order,updated_at=excluded.updated_at''',
                (frame['source_key'],frame['name'],frame['category'],frame['sha256'],frame['source_url'],frame['sort_order'],now,now))
        conn.execute('COMMIT')
    except Exception:
        if conn.in_transaction:conn.execute('ROLLBACK')
        raise
    finally:conn.close()
    manifest=ROOT/'backend'/'locket'/'frames'/'seed_catalog.json'
    manifest.write_text(json.dumps({'source':SOURCE_URL,'frames':imported},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'imported':len(imported),'total_bytes':sum(f['bytes'] for f in imported),'asset_root':str(image_path(imported[0]['sha256']).parent),'manifest':str(manifest)}))


if __name__=='__main__':main()

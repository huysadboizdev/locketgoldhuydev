"""Install the packaged default catalog into an empty database, without HTTP."""
import json
from pathlib import Path
import time

from .catalog import validate_png, validate_source_url


def seed_default_catalog(conn):
    # Existing entries, including a fully hidden catalog, are admin-owned.
    if conn.execute('SELECT 1 FROM locket_frames LIMIT 1').fetchone():
        return 0
    root = Path(__file__).resolve().parent
    snapshot = json.loads((root / 'seed_catalog.json').read_text(encoding='utf-8'))
    frames = snapshot.get('frames')
    if not isinstance(frames, list) or not frames:
        raise ValueError('Packaged frame catalog is empty')
    prepared, keys = [], set()
    # Validate the complete package before inserting any rows. Never writes to
    # the source tree, which is read-only under the production systemd service.
    for item in frames:
        key, sha = item['source_key'], item['sha256']
        if key in keys or not isinstance(key, str) or not key or not isinstance(sha, str) or len(sha) != 64 or any(c not in '0123456789abcdef' for c in sha):
            raise ValueError('Invalid packaged frame identity')
        keys.add(key)
        data = (root / 'assets' / (sha + '.png')).read_bytes()
        if validate_png(data) != sha or len(data) != item['bytes']:
            raise ValueError('Packaged frame checksum mismatch')
        name, category, sort_order = item['name'], item['category'], item['sort_order']
        if (not isinstance(name, str) or not 1 <= len(name) <= 160
                or not isinstance(category, str) or not 1 <= len(category) <= 80
                or type(sort_order) is not int or sort_order < 0):
            raise ValueError('Invalid packaged frame metadata')
        prepared.append((key, name, category, sha, validate_source_url(item['source_url']), sort_order))
    conn.execute('BEGIN IMMEDIATE')
    try:
        # Another process may have installed or customized the catalog while
        # this process was validating the packaged images.
        if conn.execute('SELECT 1 FROM locket_frames LIMIT 1').fetchone():
            conn.commit()
            return 0
        now = time.time()
        conn.executemany('''INSERT INTO locket_frames
            (source_key,name,category,sha256,source_url,is_active,sort_order,created_at,updated_at)
            VALUES(?,?,?,?,?,1,?,?,?)''', [(*row, now, now) for row in prepared])
        conn.commit()
        return len(prepared)
    except BaseException:
        conn.rollback()
        raise

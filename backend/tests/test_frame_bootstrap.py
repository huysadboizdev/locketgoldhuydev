"""Deploy with an empty database and no runtime images, completely offline."""
import hashlib
import json
from pathlib import Path
import sqlite3
from concurrent.futures import ThreadPoolExecutor
import threading
from unittest.mock import patch

import pytest

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def fresh(tmp_path, monkeypatch):
    from locket.frames.storage import migrate
    from locket import db
    monkeypatch.setenv('LOCKET_FRAMES_ROOT', str(tmp_path / 'empty-runtime'))
    conn = sqlite3.connect(tmp_path / 'fresh.db', isolation_level=None)
    conn.row_factory = sqlite3.Row
    migrate(conn)
    monkeypatch.setattr(db, 'get_conn', lambda: conn)
    with patch('requests.request', side_effect=AssertionError('Bootstrap must be offline')):
        yield conn
    conn.close()


def test_empty_deploy_serves_all_bundled_frames_and_exact_pngs(fresh):
    from flask import Flask
    from locket.frames import bp
    from locket.frames.bootstrap import seed_default_catalog
    assert seed_default_catalog(fresh) == 53
    app = Flask('frame-deploy')
    app.register_blueprint(bp)
    client = app.test_client()
    result = client.get('/api/frames').get_json()
    assert len(result['items']) == 53
    assert len(result['categories']) == 4
    for item in result['items']:
        response = client.get(item['image_url'])
        assert response.status_code == 200
        assert response.mimetype == 'image/png'
        assert hashlib.sha256(response.data).hexdigest() == item['image_url'].split('/')[-1][:-4]
        response.close()
    from locket.frames.notifications import _photo
    checksum = result['items'][0]['image_url'].split('/')[-1][:-4]
    assert hashlib.sha256(_photo({'frame_sha256':checksum})).hexdigest() == checksum
    assert seed_default_catalog(fresh) == 0
    assert fresh.execute('SELECT COUNT(*) FROM frame_notification_events').fetchone()[0] == 0


def test_bootstrap_preserves_existing_catalog_and_hidden_entries(fresh):
    from locket.frames.bootstrap import seed_default_catalog
    fresh.execute('''INSERT INTO locket_frames
        (source_key,name,category,sha256,source_url,is_active,created_at,updated_at)
        VALUES('custom','Admin name','Mine',?,'https://example.invalid/old.png',0,1,1)''', ('a'*64,))
    before = [dict(row) for row in fresh.execute('SELECT * FROM locket_frames')]
    assert seed_default_catalog(fresh) == 0
    assert [dict(row) for row in fresh.execute('SELECT * FROM locket_frames')] == before


def test_bundled_assets_are_complete_and_match_the_manifest():
    from locket.frames import catalog
    manifest = json.loads(Path(catalog.__file__).with_name('seed_catalog.json').read_text(encoding='utf-8'))
    for item in manifest['frames']:
        data = Path(catalog.__file__).with_name('assets').joinpath(item['sha256']+'.png').read_bytes()
        assert len(data) == item['bytes']
        assert catalog.validate_png(data) == item['sha256']


def test_runtime_images_take_priority_and_historical_missing_images_stay_missing(fresh, tmp_path):
    from locket.frames import catalog
    manifest = json.loads(Path(catalog.__file__).with_name('seed_catalog.json').read_text(encoding='utf-8'))
    sha = manifest['frames'][0]['sha256']
    assert catalog.resolve_image_path(sha) == Path(catalog.__file__).with_name('assets') / (sha+'.png')
    runtime = catalog.image_path(sha)
    runtime.parent.mkdir(parents=True)
    runtime.write_bytes(b'local-priority')
    assert catalog.resolve_image_path(sha) == runtime
    assert catalog.resolve_image_path('a'*64) == catalog.image_path('a'*64)


def test_two_startups_seed_once_without_duplicates(fresh):
    from locket.frames.bootstrap import seed_default_catalog
    path = fresh.execute('PRAGMA database_list').fetchone()['file']
    gate = threading.Barrier(2)
    def start(_):
        conn = sqlite3.connect(path, isolation_level=None, timeout=15)
        try:
            gate.wait(timeout=10)
            return seed_default_catalog(conn)
        finally:
            conn.close()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(start, range(2))) == [0, 53]
    assert fresh.execute('SELECT COUNT(*) FROM locket_frames').fetchone()[0] == 53


def test_corrupt_packaged_image_does_not_insert_a_partial_catalog(fresh, tmp_path, monkeypatch):
    from locket.frames import bootstrap
    package = tmp_path / 'broken-package'
    (package / 'assets').mkdir(parents=True)
    original = Path(bootstrap.__file__).parent
    manifest = json.loads((original / 'seed_catalog.json').read_text(encoding='utf-8'))
    manifest['frames'] = manifest['frames'][:2]
    (package / 'seed_catalog.json').write_text(json.dumps(manifest), encoding='utf-8')
    for index, item in enumerate(manifest['frames']):
        name = item['sha256'] + '.png'
        (package / 'assets' / name).write_bytes((original / 'assets' / name).read_bytes() if index == 0 else b'corrupt')
    monkeypatch.setattr(bootstrap, '__file__', str(package / 'bootstrap.py'))
    with pytest.raises(ValueError):
        bootstrap.seed_default_catalog(fresh)
    assert fresh.execute('SELECT COUNT(*) FROM locket_frames').fetchone()[0] == 0


def test_actual_application_startup_installs_defaults_offline(tmp_path, monkeypatch):
    values = {'PYTHON_DOTENV_DISABLED':'1', 'LOCKET_DB':str(tmp_path / 'application.db'),
              'LOCKET_FRAMES_ROOT':str(tmp_path / 'missing-runtime'), 'EMAIL':'', 'PASSWORD':'',
              'TELEGRAM_BOT_TOKEN':'', 'TELEGRAM_CHAT_ID':''}
    for name in ('LUNAKEY_WORKER_ENABLED','NETFLIX_WORKER_ENABLED','NETFLIX_TELEGRAM_WORKER_ENABLED',
                 'FRAME_NOTIFICATION_WORKER_ENABLED','SPOTIFY_COMPLETION_WORKER_ENABLED'):
        values[name] = '0'
    for key, value in values.items():
        monkeypatch.setenv(key, value)
    from locket import create_app, db
    db.close_conn()
    try:
        with patch.object(db, '_migrate_legacy_files'), patch('requests.request', side_effect=AssertionError('Startup must be offline')):
            app = create_app()
            client = app.test_client()
            data = client.get('/api/frames').get_json()
            assert len(data['items']) == 53
            with client.get(data['items'][0]['image_url']) as response:
                assert response.status_code == 200
            assert not (tmp_path / 'missing-runtime').exists()
    finally:
        db.close_conn()

"""Importer file publication tests with fake HTTP bytes and temporary assets only."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import io
from pathlib import Path
import sys
import threading

import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))


@pytest.fixture
def importer(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("frame_importer_under_test", ROOT / "scripts" / "import_locket_frames.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setenv("LOCKET_FRAMES_ROOT", str(tmp_path))
    output = io.BytesIO()
    Image.new("RGBA", (128, 128), (150, 90, 210, 100)).save(output, format="PNG")
    data = output.getvalue()
    monkeypatch.setattr(module, "fetch", lambda url, limit: data)
    return module, data


def test_concurrent_duplicate_bytes_publish_one_asset_without_shared_temp_race(importer, tmp_path, monkeypatch):
    module, data = importer
    checksum = hashlib.sha256(data).hexdigest()
    target = tmp_path / (checksum + ".png")
    original_exists, original_replace = Path.exists, Path.replace
    both_checked, both_written = threading.Barrier(2), threading.Barrier(2)
    temporary_paths = []

    def concurrent_exists(path):
        existed = original_exists(path)
        if path == target:
            both_checked.wait(timeout=10)
        return existed

    def concurrent_replace(path, destination):
        if destination == target:
            temporary_paths.append(path)
            both_written.wait(timeout=10)
        return original_replace(path, destination)

    monkeypatch.setattr(Path, "exists", concurrent_exists)
    monkeypatch.setattr(Path, "replace", concurrent_replace)
    frames = [{"source_key": f"frame-{i}", "source_url": f"https://example.invalid/frame-{i}.png"} for i in range(2)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(module.download, frames))
    assert [result["sha256"] for result in results] == [checksum, checksum]
    assert len(set(temporary_paths)) == 2
    assert target.read_bytes() == data
    assert list(tmp_path.iterdir()) == [target]


def test_failed_asset_publication_removes_its_temporary_file(importer, tmp_path, monkeypatch):
    module, _ = importer
    def failed_replace(path, destination):
        raise OSError("simulated publication failure")
    monkeypatch.setattr(Path, "replace", failed_replace)
    with pytest.raises(OSError, match="simulated publication failure"):
        module.download({"source_key": "frame-1", "source_url": "https://example.invalid/frame-1.png"})
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("identical", [True, False])
def test_publication_error_is_accepted_only_for_identical_existing_asset(importer, tmp_path, monkeypatch, identical):
    module, data = importer
    other = io.BytesIO()
    Image.new("RGBA", (128, 128), (0, 0, 0, 0)).save(other, format="PNG")
    checksum = hashlib.sha256(data).hexdigest()
    target = tmp_path / (checksum + ".png")
    def competing_publication(path, destination):
        destination.write_bytes(data if identical else other.getvalue())
        raise PermissionError("simulated concurrent replacement")
    monkeypatch.setattr(Path, "replace", competing_publication)
    frame = {"source_key": "frame-1", "source_url": "https://example.invalid/frame-1.png"}
    if identical:
        assert module.download(frame)["sha256"] == checksum
        assert target.read_bytes() == data
    else:
        with pytest.raises(PermissionError, match="simulated concurrent replacement"):
            module.download(frame)
    assert list(tmp_path.iterdir()) == [target]

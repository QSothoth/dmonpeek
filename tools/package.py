"""Produce a stable store upload with manifest.json at its root."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
version = json.loads((dist / "manifest.json").read_text())["version"]
out = root / f"dmonpeek-{version}.zip"
with ZipFile(out, "w") as archive:
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            entry = ZipInfo(path.relative_to(dist).as_posix())
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
with ZipFile(out) as archive:
    assert archive.testzip() is None
print(out)

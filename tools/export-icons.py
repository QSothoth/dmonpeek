"""Rebuild the Chrome icon set from the inline mark using Inkscape."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

icons = Path(__file__).resolve().parents[1] / "icons"
mark = (icons / "mark.svg").read_text().replace("currentColor", "#e2f5d9")
with TemporaryDirectory() as directory:
    source = Path(directory) / "tile.svg"
    source.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
                      '<rect x="1" y="1" width="30" height="30" rx="8" fill="#254f40"/>'
                      + mark.replace('viewBox="0 0 24 24"', 'x="2" y="2" width="28" height="28" viewBox="0 0 24 24"')
                      + '</svg>')
    for size in (16, 32, 48, 128):
        subprocess.run(["inkscape", str(source), "-w", str(size), "-h", str(size),
                        "-o", str(icons / f"{size}.png")], check=True)

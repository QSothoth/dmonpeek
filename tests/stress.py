"""Run each unpacked build against the same large corpus in a fresh Chrome profile."""
import argparse
import csv
import os
import statistics
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
import browser as fixture
from stress_samples import generate


def exercise(page, name, marker):
    row = page.get_by_text(name, exact=True).first
    row.click()
    eye = page.get_by_role("button", name="Preview with DmonPeek", exact=True)
    box = eye.bounding_box()
    start = time.perf_counter()
    page.mouse.click(box["x"]+22, box["y"]+22)
    dialog = page.get_by_role("dialog", name=name, exact=True)
    frame = dialog.frame_locator("iframe")
    body = frame.locator("body")
    consent = dialog.get_by_role("button", name="Continue preview")
    # Include download/consent time but exclude a human response delay.
    while not body.locator(":scope > :not(style):not(script)").first.is_visible():
        if consent.is_visible():
            consent.click()
        if time.perf_counter()-start > 45:
            raise TimeoutError(dialog.inner_text()[:300])
        time.sleep(.002)
    elapsed = round((time.perf_counter()-start)*1000, 1)
    assert body.evaluate("(b,m) => b.textContent.includes(m)", marker), name
    if name.endswith((".stl", ".obj")):
        assert frame.locator("img").evaluate_all("async imgs => {await Promise.all(imgs.map(i=>i.decode()));return imgs.length}") == 3
    elif name.endswith((".gpx", ".geojson")):
        assert frame.locator("path").count()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    return elapsed


def run(build, context, server, samples, rounds, writer):
    hosts = ",".join(f"MAP {h} 127.0.0.1:{server.server_port}" for h in
                     ("drive.google.com","drive.usercontent.google.com"))
    with context.chromium.launch_persistent_context("", executable_path=os.environ["CHROMIUM"],
        channel="chromium", headless=True, ignore_default_args=["--disable-extensions"],
        args=["--ignore-certificate-errors","--no-proxy-server","--host-resolver-rules="+hosts,
              "--load-extension="+str(build),"--disable-extensions-except="+str(build)]) as browser:
        page = browser.new_page()
        for name, marker in samples.items():
            cold, warm = [], []
            for _ in range(rounds):
                page.goto(fixture.DRIVE+"/drive/folders/samples")
                cold.append(exercise(page, name, marker))
                warm.append(exercise(page, name, marker))
            row = [build.name,name,(fixture.FIXTURES/name).stat().st_size,
                   statistics.median(cold),statistics.median(warm),cold,warm]
            print(*row[:5], flush=True)
            writer.writerow(row)
        # Immediately close a heavy model and open a different report.
        page.goto(fixture.DRIVE+"/drive/folders/samples")
        page.get_by_text("binary-tetrahedron.stl", exact=True).first.dblclick()
        page.keyboard.press("Escape")
        exercise(page, "workbook.ipynb", samples["workbook.ipynb"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("builds", type=Path, nargs="+")
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--csv", type=Path, required=True)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory, args.csv.open("w") as output, sync_playwright() as pw:
        folder = Path(directory)
        samples = generate(folder)
        fixture.FIXTURES = folder
        writer = csv.writer(output)
        writer.writerow(["build","file","bytes","cold_ms","reopen_ms","cold_runs","reopen_runs"])
        with fixture.drive_server(folder) as server:
            for build in args.builds:
                run(build.resolve(), pw, server, samples, args.rounds, writer)
                output.flush()

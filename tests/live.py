"""Test an unpacked build against a public Drive folder containing tests/fixtures."""

import argparse
import json
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import expect, sync_playwright

from browser import DRIVE, FILES, ROOT, check_geometry, check_interaction


def navigate(page, url):
    for attempt in range(12):
        response = page.goto(url, wait_until="domcontentloaded")
        if response.status not in (502, 503, 504):
            break
        page.wait_for_timeout(1000)
    assert response.ok, f"Drive returned HTTP {response.status}"


def open_file(page, name):
    dialog = page.get_by_role("dialog", name=name, exact=True)
    expect(dialog).to_be_visible()
    if name.endswith((".eml", ".msg")):
        # Drive sometimes asks for confirmation before providing these fixtures.
        consent = dialog.get_by_role("button", name="Continue preview")
        expect(consent.or_(dialog.locator("iframe:visible"))).to_be_visible(timeout=20000)
        if consent.is_visible():
            expect(dialog.get_by_role("status")).to_contain_text("cannot scan")
            consent.click()
    return dialog, dialog.frame_locator('iframe[title="File contents"]')


def run(folder_url, browser_path, mapping=None):
    if not re.fullmatch(r"https://drive\.google\.com/drive/folders/[\w-]+(?:\?[^#]*)?", folder_url):
        raise ValueError("Supply a public Google Drive fixture folder URL")
    if mapping is not None and set(mapping) != set(FILES):
        raise ValueError("The ID mapping must contain exactly the test fixture filenames")
    dist = ROOT / "dist"
    if not (dist / "manifest.json").is_file():
        raise FileNotFoundError("Build the extension with npm run build")
    with tempfile.TemporaryDirectory() as profile, sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            profile, executable_path=browser_path, channel="chromium", headless=True,
            ignore_default_args=["--disable-extensions"],
            args=["--enable-unsafe-extension-debugging", f"--disable-extensions-except={dist}",
                  f"--load-extension={dist}"])
        try:
            folder = context.new_page()
            navigate(folder, folder_url)
            file_page = context.new_page()
            for name, markers in FILES.items():
                row = folder.locator("[data-id][data-tooltip]").filter(
                    has=folder.get_by_text(name, exact=True)).first
                if mapping is None:
                    expect(row).to_be_attached(timeout=15000)
                file_id = mapping[name] if mapping is not None else row.get_attribute("data-id")
                if not re.fullmatch(r"[\w-]+", file_id or ""):
                    raise ValueError(f"Missing Drive ID for {name}")
                key = None if mapping is not None else row.get_attribute("data-resource-key")
                suffix = "?" + urlencode({"resourcekey": key}) if key else ""
                navigate(file_page, f"{DRIVE}/file/d/{file_id}/view{suffix}")
                dialog, frame = open_file(file_page, name)
                for marker in markers:
                    expect(frame.locator("body")).to_contain_text(marker, timeout=20000)
                if name == "interactive-sample.html":
                    check_interaction(file_page, frame)
                if name.endswith((".obj", ".stl")):
                    check_geometry(frame)
                if name.endswith((".geojson", ".gpx")):
                    expect(frame.locator("svg path").first).to_be_attached()
                assert dialog.locator("iframe").get_attribute("sandbox") == ""
                dialog.get_by_role("button", name="Close").click()
                expect(dialog).to_be_hidden()
                print(f"PASS live Drive: {name}", flush=True)

            # Exercise a real Drive folder row, in addition to direct-file URLs.
            folder.get_by_text("field-report.html", exact=True).first.dblclick()
            _, frame = open_file(folder, "field-report.html")
            expect(frame.get_by_role("heading", name="North Sound field survey")).to_be_visible(timeout=20000)
            print("PASS live Drive: folder selection", flush=True)
        finally:
            context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder_url")
    parser.add_argument("--browser", default=os.getenv("CHROMIUM"),
                        help="Chrome for Testing executable or set CHROMIUM")
    parser.add_argument("--ids", type=Path, help="Optional JSON object mapping fixture filenames to public Drive file IDs")
    args = parser.parse_args()
    run(args.folder_url, args.browser, json.loads(args.ids.read_text()) if args.ids else None)

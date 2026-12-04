"""Drive folder pointer workflow. Run against the public folder of synthetic samples."""
import argparse
import os
import tempfile

from playwright.sync_api import expect, sync_playwright
from browser import ROOT, check_interaction


def exercise(page, rounds, close_immediately=False):
    files = [
        ("field-report.html", "North Sound field survey"),
        ("field.geojson", "Test meadow"),
        ("interactive-sample.html", "Select a station"),
    ]
    eye = page.get_by_role("button", name="Preview with DmonPeek", exact=True)
    for turn in range(rounds):
        for name, marker in files:
            label = page.get_by_text(name, exact=True).first
            label.scroll_into_view_if_needed()
            label.click()
            expect(eye).to_be_visible(timeout=5000)
            pos = eye.bounding_box()
            x, y = pos["x"] + pos["width"] / 2, pos["y"] + pos["height"] / 2
            page.mouse.move(x, y, steps=16)
            # Observe every rendered frame under a stationary pointer.
            stable = eye.evaluate("""async (el,[x,y])=>{
              const rect=el.getBoundingClientRect();
              for (let i = 0; i < 24; i++) {
                await new Promise(requestAnimationFrame);
                const now = el.getBoundingClientRect();
                const target = el.getRootNode().elementFromPoint(x, y);
                if(!el.isConnected || Math.abs(rect.x-now.x)>1 || Math.abs(rect.y-now.y)>1 ||
                   !el.contains(target)) return false;
              }
              return true;
            }""", [x,y])
            assert stable, f"Unstable pointer target: {name}"
            page.mouse.down()
            page.mouse.up()
            dialog = page.get_by_role("dialog", name=name, exact=True)
            expect(dialog).to_be_visible(timeout=5000)
            frame = dialog.frame_locator('iframe[title="File contents"]')
            if not close_immediately:
                expect(frame.locator("body")).to_contain_text(marker, timeout=20000)
                if name == "interactive-sample.html":
                    check_interaction(page, frame)
            if turn % 2:
                page.keyboard.press("Escape")
            else:
                dialog.get_by_role("button", name="Close", exact=True).click()
            expect(dialog).to_be_hidden()
            print(f"PASS round {turn+1}: {name}, pointer open and close", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder")
    parser.add_argument("--rounds",type=int,default=4)
    parser.add_argument("--close-immediately", action="store_true", help="Exercise switching while file reads are pending")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        dist=str(ROOT/"dist")
        ctx=p.chromium.launch_persistent_context(tmp,executable_path=os.environ.get("CHROMIUM"),
            headless=True,channel="chromium",ignore_default_args=["--disable-extensions"],
            viewport={"width":1280,"height":800},
            args=["--load-extension="+dist,"--disable-extensions-except="+dist])
        page=ctx.new_page()
        page.set_default_timeout(6000)
        from live import navigate
        navigate(page, args.folder)
        exercise(page,args.rounds,args.close_immediately)
        ctx.close()

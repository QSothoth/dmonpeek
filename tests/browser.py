"""Exercise the packaged extension in Chromium against a local TLS Drive fixture."""

import html
import os
import ssl
import subprocess
import tempfile
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
DRIVE = "https://drive.google.com"
DOWNLOAD = "https://drive.usercontent.google.com/download"
FILES = {
    "field-report.html": ["North Sound field survey", "East Inlet", "14.8 °C"],
    "interactive-sample.html": ["Station readings","Select a station"],
    "legacy.htm": ["Legacy field memo", "west shore"],
    "observation.eml": ["Field notes · 潮汐", "Morgan Chen", "Tide reached the marker.", "notes.txt"],
    "workshop.msg": ["Workshop archive", "Morgan Chen", "agenda.txt", "The workshop opens at noon."],
    "field-notes.epub": ["Field Notes", "North shore", "South shore", "Return by the ferry."],
    "pyramid.obj": ["6 triangles"],
    "tetrahedron.stl": ["4 triangles"],
    "binary-tetrahedron.stl": ["4 triangles"],
    "workbook.ipynb": ["River survey", "12 stations surveyed"],
    "trail.gpx": ["Ridge trail", "3 coordinates"],
    "field.geojson": ["Test meadow", "5 coordinates"],
    "schedule.ics": ["Field survey", "2026-12-04 09:30:00 Asia/Shanghai"],
    "contact.vcf": ["Morgan Example", "morgan@example.invalid"],
    "interview.srt": ["The lantern is lit.", "00:00:02,750"],
    "interview.vtt": ["The signal is clear.", "00:03.500"],
    "subscriptions.opml": ["Field notes", "Research journals", "Coastal Review"],
}
IDS = {str(i): name for i, name in enumerate(FILES, start=1)}
IDS.update(dict(denied="denied.html", oversized="huge.html", unsupported="ordinary.pdf"))


def direct(file_id):
    return f"{DRIVE}/file/d/{file_id}/view?authuser=2&resourcekey=sample-key"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def respond(self, body, content_type, status=200, headers=()):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for key, value in headers:
            self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        url = urlsplit(self.path)
        if self.headers.get("Host") == "drive.usercontent.google.com" and url.path == "/download":
            query = parse_qs(url.query)
            file_id = query.get("id", [""])[0]
            self.server.requests.append((file_id, query))
            if file_id == "denied" or file_id not in IDS:
                self.respond(b"Access denied", "text/html", 403)
                return
            if IDS[file_id].endswith((".eml", ".msg")) and query.get("confirm") != ["t"]:
                warning = (f'<form id="download-form" action="{DOWNLOAD}" method="get">'
                           f'<input type="hidden" name="id" value="{file_id}">'
                           '<input type="hidden" name="export" value="download">'
                           '<input type="hidden" name="confirm" value="t">'
                           '<input type="hidden" name="uuid" value="fixture-token"></form>')
                self.respond(warning.encode(), "text/html")
                return
            payload = bytes(8 * 1024 * 1024 + 1) if file_id == "oversized" else (FIXTURES / IDS[file_id]).read_bytes()
            self.respond(payload, "application/octet-stream", headers=[
                ("Content-Disposition", 'attachment; filename="' + IDS[file_id] + '"')
            ])
            return
        if url.path == "/tracker.gif":
            self.server.tracker_hits += 1
        if url.path.startswith("/file/d/"):
            name = IDS[url.path.split("/")[3]]
            body = f"<title>{html.escape(name)} - Google Drive</title><body></body>"
        elif url.path == "/drive/folders/samples":
            rows = "".join(
                f'<tr role="row" tabindex="-1" data-id="{file_id}"><td><div data-id="{file_id}">'
                f'<span><strong>{name}</strong></span></div></td><td>Sample</td></tr>'
                for file_id, name in IDS.items() if name in FILES
            )
            body = ('<title>Samples - Google Drive</title><style>table{width:100%;border-collapse:collapse}'
                    'td{height:48px;padding:0 20px}tr:hover{background:#eee}</style>'
                    f'<table>{rows}</table>')
        elif url.path == "/drive/u/2/my-drive":
            body = '<title>My Drive - Google Drive</title><button data-id="1" data-name="field-report.html">field-report.html</button>'
        else:
            self.respond(b"", "text/plain", 404)
            return
        lang = "zh-CN" if parse_qs(url.query).get("hl") == ["zh-CN"] else "en"
        self.respond((f'<!doctype html><html lang="{lang}">' + body + "</html>").encode(), "text/html; charset=utf-8")


@contextmanager
def drive_server(tmp):
    # Use the normal HTTPS names and port in Chrome. The host resolver maps them
    # to an ephemeral localhost port, including fetches made by the MV3 worker.
    cert, key = tmp / "cert.pem", tmp / "key.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                    "-keyout", str(key), "-out", str(cert), "-days", "1",
                    "-subj", "/CN=drive.google.com"], check=True, capture_output=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.requests = []
    server.tracker_hits = 0
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def open_preview(page):
    expect(page.get_by_role("dialog")).to_be_visible()
    return page.frame_locator('iframe[title="File contents"]')


def check_interaction(page, frame):
    expect(frame.locator("svg path")).to_be_visible()
    page.get_by_role("button", name="Enable interaction").click()
    expect(frame.locator('iframe[title="Report"][srcdoc]')).to_be_attached(timeout=15000)
    reader = frame.frame_locator('iframe[title="Report"]')
    expect(reader.locator("#station")).to_have_text("North inlet", timeout=15000)
    reader.get_by_role("button", name="Next station").click()
    expect(reader.locator("#station")).to_have_text("South inlet")
    page.get_by_role("button", name="Static view").click()
    expect(frame.locator("#station")).to_have_text("Select a station")


def check_drive_controls(page):
    page.goto(DRIVE + "/drive/folders/samples")
    first, second = (page.get_by_role("row").nth(i) for i in range(2))
    eye = page.get_by_role("button", name="Preview with DmonPeek")
    first.click()
    first.evaluate("row => row.setAttribute('aria-selected', 'false')")
    expect(eye).to_be_hidden()
    second.evaluate("row => {row.setAttribute('aria-selected','true'); row.focus()}")
    eye.click()
    expect(page.get_by_role("dialog")).to_have_accessible_name("interactive-sample.html")
    page.keyboard.press("Escape")
    expect(second).to_be_focused()

    page.evaluate("""() => {
      const modal = document.createElement("dialog");
      modal.innerHTML = '<button role="checkbox">Drive setting</button>';
      document.body.append(modal);
      modal.showModal();
    }""")
    page.keyboard.press("Space")
    expect(page.get_by_role("dialog", name="interactive-sample.html")).to_be_hidden()
    page.keyboard.press("Escape")
    first.evaluate("""row => {
      row.dataset.mimeType = "application/vnd.google-apps.folder";
      row.querySelector("strong").textContent = "Archive.html";
    }""")
    first.dblclick()
    expect(page.get_by_role("dialog", name="Archive.html")).to_be_hidden()

    page.goto(direct("denied") + "&hl=zh-CN")
    expect(page.get_by_role("status")).to_contain_text("download")
    page.get_by_role("button", name="Retry").click()
    expect(page.get_by_role("status")).to_contain_text("download")
    page.get_by_role("button", name="Close").click()
    page.get_by_role("button", name="Preview with DmonPeek").click()
    expect(page.get_by_role("status")).to_contain_text("download")
    print("PASS deselection, focus return, Drive controls, folder names and direct-link recovery", flush=True)


def check_geometry(frame):
    images = []
    for label in ("Isometric view", "Front view", "Top view"):
        image = frame.get_by_alt_text(label, exact=True)
        resolution = image.evaluate("""async image => {
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const colors = new Set();
          for (let i = 0; i < pixels.length; i += 4) colors.add(pixels.subarray(i,i+4).join(','));
          return [canvas.width, canvas.height, colors.size];
        }""")
        assert resolution[:2] == [640, 420] and resolution[2] >= 2, (label, resolution)
        images.append(image.get_attribute("src"))
    return images


def run(tmp, server):
    suffixes = {Path(name).suffix[1:] for name in FILES}
    declared = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {formats} from './src/formats.js'; console.log(Object.keys(formats).join(' '))"],
        cwd=ROOT, text=True).split()
    assert suffixes == set(declared), (suffixes, declared)
    assert set(FILES) == {p.name for p in FIXTURES.iterdir() if p.is_file()}, "Every fixture needs expected content"
    with sync_playwright() as playwright:
        dist = ROOT / "dist"
        mapping = ", ".join(f"MAP {domain} 127.0.0.1:{server.server_port}" for domain in
                            ("drive.google.com", "drive.usercontent.google.com"))

        def launch(locale):
            return playwright.chromium.launch_persistent_context(
                str(tmp / locale), executable_path=os.environ.get("CHROMIUM"), channel="chromium",
                ignore_default_args=["--disable-extensions"], headless=True,
                viewport={"width": 1280, "height": 800}, locale=locale,
                env={**os.environ, "LANGUAGE": locale, "LANG": locale.replace("-", "_") + ".UTF-8"},
                args=["--lang=" + locale, "--no-sandbox", "--no-proxy-server", "--disable-background-networking",
                      "--ignore-certificate-errors", "--host-resolver-rules=" + mapping,
                      "--disable-extensions-except=" + str(dist), "--load-extension=" + str(dist)],
            )

        context = launch("en-US")
        try:
            page = context.new_page()
            page.set_default_timeout(6000)
            from folder_flow import exercise
            page.goto(DRIVE + "/drive/folders/samples")
            exercise(page, 4)
            check_drive_controls(page)
            geometry = {}
            for file_id, name in IDS.items():
                if name not in FILES:
                    continue
                page.goto(direct(file_id))
                frame = open_preview(page)
                expect(page.get_by_role("dialog")).to_have_accessible_name(name)
                if name.endswith((".eml", ".msg")):
                    expect(page.get_by_role("status")).to_contain_text("cannot scan")
                    assert "confirm" not in server.requests[-1][1]
                    page.get_by_role("button", name="Continue preview").click()
                for wanted in FILES[name]:
                    expect(frame.locator("body")).to_contain_text(wanted)
                assert page.locator("iframe").get_attribute("sandbox") == ""
                received_id, query = server.requests[-1]
                assert (received_id, query["resourcekey"], query["authuser"]) == (file_id, ["sample-key"], ["2"])
                if name == "interactive-sample.html":
                    check_interaction(page, frame)
                if name.endswith((".obj", ".stl")):
                    geometry[name] = check_geometry(frame)
                elif name.endswith((".srt", ".vtt")):
                    expect(frame.locator("ol > li")).to_have_count(2)
                elif name.endswith(".opml"):
                    expect(frame.locator("ul ul").first).to_be_visible()
                elif name.endswith((".gpx", ".geojson")):
                    expect(frame.locator("svg path").first).to_be_attached()
                    if name.endswith(".geojson"):
                        expect(frame.locator(".atlas footer")).to_contain_text("°")
                        page.screenshot(path=ROOT / "store" / "geography.png")
                elif name.endswith(".eml"):
                    assert frame.get_by_alt_text("Map").get_attribute("src").startswith("data:image/png;base64,")
                    assert not frame.get_by_alt_text("Remote").get_attribute("src")
                elif name == "field-report.html":
                    expect(frame.get_by_role("table").get_by_role("row")).to_have_count(4)
                    page.screenshot(path=ROOT / "store" / "preview.png")
                    page.evaluate("document.body.replaceWith(document.createElement('body'))")
                    expect(frame.get_by_role("heading", name="North Sound field survey")).to_be_visible()
                page.get_by_role("button", name="Close").click()
                expect(page.get_by_role("dialog")).to_be_hidden()
                print("PASS", name, flush=True)
            assert geometry["tetrahedron.stl"] == geometry["binary-tetrahedron.stl"]
            assert geometry["pyramid.obj"] != geometry["tetrahedron.stl"]
            assert server.tracker_hits == 0
            for file_id, message in (("denied", "permission"), ("oversized", "8 MiB")):
                page.goto(direct(file_id))
                open_preview(page)
                expect(page.get_by_role("status")).to_contain_text(message)
                expect(page.locator("iframe")).to_be_hidden()
                page.keyboard.press("Escape")
                expect(page.get_by_role("dialog")).to_be_hidden()
            page.goto(direct("unsupported"))
            expect(page.get_by_role("button", name="Preview file")).to_have_count(0)
            page.goto(DRIVE + "/drive/u/2/my-drive")
            page.get_by_role("button", name="field-report.html").click()
            expect(page.get_by_role("dialog")).to_be_hidden()
            expect(page.get_by_role("button", name="Preview file")).to_have_count(0)
            eye = page.get_by_role("button", name="Preview with DmonPeek")
            expect(eye).to_be_visible()
            expect(eye).to_have_text("")
            pos = eye.bounding_box()
            page.mouse.move(pos["x"] + 22, pos["y"] + 22)
            page.mouse.down()
            page.mouse.move(140, 190, steps=20)
            page.mouse.up()
            expect(page.get_by_role("dialog")).to_be_hidden()
            assert abs(eye.bounding_box()["x"] + 22 - 140) <= 1
            page.reload()
            page.get_by_role("button", name="field-report.html").click()
            assert abs(eye.bounding_box()["x"] + 22 - 140) <= 1
            eye.click()
            expect(open_preview(page).get_by_role("heading", name="North Sound field survey")).to_be_visible()
            dialog = page.get_by_role("dialog")
            expect(dialog.get_by_text("DmonPeek", exact=True)).to_be_visible()
            card = dialog.bounding_box()
            body = dialog.locator("iframe").bounding_box()
            assert body["x"] >= card["x"] + 15
            count = len(server.requests)
            dialog.get_by_role("button", name="Full screen", exact=True).click()
            page.wait_for_function("!!document.fullscreenElement")
            expect(dialog.get_by_role("button", name="Exit full screen")).to_be_visible()
            dialog.get_by_role("button", name="Exit full screen").click()
            page.wait_for_function("!document.fullscreenElement")
            dialog.get_by_role("button", name="Reload file").click()
            expect(open_preview(page).get_by_role("heading", name="North Sound field survey")).to_be_visible()
            assert len(server.requests) == count + 1
            page.mouse.click(2, 2)
            expect(page.get_by_role("dialog")).to_be_hidden()
            eye.click()
            expect(open_preview(page).get_by_role("heading", name="North Sound field survey")).to_be_visible()
            assert len(server.requests) == count + 1, "reopening should reuse the recent preview"
            page.keyboard.press("Escape")
            expect(page.get_by_role("button", name="field-report.html")).to_be_focused()
            for _ in range(2):
                page.keyboard.press("Space")
                frame = open_preview(page)
                expect(frame.get_by_role("heading", name="North Sound field survey")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.get_by_role("dialog")).to_be_hidden()
            page.get_by_role("button", name="field-report.html").dblclick()
            expect(page.get_by_role("dialog")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.get_by_role("button", name="field-report.html")).to_be_focused()
            page.keyboard.press("Space")
            expect(page.get_by_role("dialog")).to_be_visible()
            page.keyboard.press("Escape")
            page.set_viewport_size({"width": 390, "height": 700})
            page.keyboard.press("Space")
            frame = open_preview(page)
            expect(frame.get_by_role("heading", name="North Sound field survey")).to_be_visible()
            assert page.get_by_role("dialog").bounding_box()["width"] <= 370
            expect(page.get_by_role("button", name="Close")).to_be_in_viewport()
            geo_id = next(i for i, n in IDS.items() if n == "field.geojson")
            page.goto(direct(geo_id) + "&hl=zh-CN")
            expect(page.frame_locator('iframe[title="File contents"]').locator("footer")).to_contain_text("Geographic extent")
            page.get_by_role("button", name="Close").click()
            print("PASS English Chrome on Chinese Drive, coordinate bounds, double-click and Space", flush=True)
            print("PASS permission, size, unsupported file, folder selection, Escape, reopen and narrow viewport", flush=True)
        finally:
            context.close()

        for locale, close, retry in (("zh-CN", "关闭预览", "重试"), ("zh-TW", "关闭预览", "重试"),
                                     ("fr", "Close", "Retry")):
            with launch(locale) as localized:
                page = localized.new_page()
                page.goto(direct("denied"))
                expect(page.get_by_role("button", name=retry, exact=True)).to_be_visible()
                page.get_by_role("button", name=close, exact=True).click()
                expect(page.get_by_role("dialog")).to_be_hidden()
                print(f"PASS {locale} Chrome on English Drive", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        with drive_server(tmp) as server:
            run(tmp, server)

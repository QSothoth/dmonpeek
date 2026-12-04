"""Generate valid, bounded stress documents without committing large binaries."""
import json
import math
import struct
import subprocess
from zipfile import ZipFile

from browser import FIXTURES, FILES, ROOT

LAST = "Final observation 7391"
NOTE = "Survey record: north inlet, moderate current and clear visibility. " * 12


def generate(folder):
    folder.mkdir(exist_ok=True)
    markers = {}
    lines = [f"Station {i}: {NOTE}" for i in range(2400)] + [LAST]
    paragraphs = "".join(f"<p>{line}</p>" for line in lines)
    points = [[round(i / 2000, 5), round(math.sin(i / 500), 6)] for i in range(90000)]
    for name in FILES:
        out = folder / name
        source = FIXTURES / name
        ext = out.suffix
        marker = LAST
        if ext in (".html", ".htm"):
            text = source.read_text()
            index = text.lower().find("</body>")
            if index < 0:
                index = text.lower().find("</html>")
            if index < 0:
                index = len(text)
            out.write_text(text[:index] + paragraphs + text[index:])
        elif ext == ".eml":
            from email import policy
            from email.parser import BytesParser
            mail = BytesParser(policy=policy.SMTP).parsebytes(source.read_bytes())
            part = mail.get_body(preferencelist=("html",))
            part.set_content(part.get_content() + paragraphs, subtype="html")
            out.write_bytes(mail.as_bytes())
        elif ext == ".msg":
            script = """
              const fs=require('fs'), cfb=require('cfb');
              const file=cfb.read(fs.readFileSync(process.argv[1]));
              const body=cfb.find(file,'__substg1.0_1000001F');
              body.content=Buffer.concat([body.content,Buffer.from(fs.readFileSync(0,'utf8'),'utf16le')]);
              body.size=body.content.length;
              fs.writeFileSync(process.argv[2],cfb.write(file,{type:'buffer'}));
            """
            subprocess.run(["node", "-e", script, str(source), str(out)], cwd=ROOT,
                           input="\n".join(lines), text=True, check=True)
        elif ext == ".epub":
            with ZipFile(source) as src, ZipFile(out, "w") as dest:
                for key in src.namelist():
                    data = src.read(key)
                    if key.endswith("south.xhtml"):
                        data = data.replace(b"</body>", paragraphs.encode() + b"</body>")
                    dest.writestr(key, data)
        elif ext == ".ipynb":
            book = json.loads(source.read_text())
            book["cells"].extend(dict(cell_type="markdown", metadata={}, id=f"stress{i}", source=line)
                                 for i, line in enumerate(lines))
            out.write_text(json.dumps(book))
        elif ext == ".geojson":
            out.write_text(json.dumps(dict(type="LineString", coordinates=points)))
            marker = "90000 coordinates"
        elif ext == ".gpx":
            out.write_text("<gpx><trk><trkseg>" + "".join(f'<trkpt lat="{y}" lon="{x}"/>' for x,y in points)
                           + "</trkseg></trk></gpx>")
            marker = "90000 coordinates"
        elif ext in (".vcf", ".ics", ".srt", ".vtt", ".opml"):
            rows = []
            for i, line in enumerate(lines):
                if ext == ".vcf":
                    rows.append(f"BEGIN:VCARD\nVERSION:4.0\nFN:Person {i}\nNOTE:{line}\nEND:VCARD\n")
                elif ext == ".ics":
                    rows.append(f"BEGIN:VEVENT\nUID:event{i}@example.invalid\nDTSTAMP:20260101T000000Z\nDTSTART:20260102T000000Z\nSUMMARY:Survey {i}\nDESCRIPTION:{line}\nEND:VEVENT\n")
                elif ext == ".opml":
                    rows.append(f'<outline text="{line}"/>')
                else:
                    start = f"00:{i//60:02}:{i%60:02}"
                    rows.append(f"{i+1}\n{start}.000 --> {start}.900\n{line}\n\n")
            body = "".join(rows)
            if ext == ".ics":
                body = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//DmonPeek//EN\n" + body + "END:VCALENDAR\n"
            elif ext == ".opml":
                body = '<opml version="2.0"><head><title>Survey</title></head><body>' + body + "</body></opml>"
            elif ext == ".vtt":
                body = "WEBVTT\n\n" + body
            elif ext == ".srt":
                body = body.replace(".000 -->", ",000 -->").replace(".900\n", ",900\n")
            out.write_text(body)
        else:
            total = 32000
            marker = "32,000 triangles"
            binary = name.startswith("binary")
            with out.open("wb") as stream:
                if binary:
                    stream.write(bytes(80) + struct.pack("<I", total))
                elif ext == ".stl":
                    stream.write(b"solid survey\n")
                for i in range(total):
                    x,y = i % 200, i // 200
                    z = round(math.sin(x/17) * math.cos(y/13), 4)
                    corners = [(x,y,z),(x+1,y,z),(x,y+1,z)]
                    if binary:
                        stream.write(struct.pack("<12fH",0,0,1,*sum(corners,()),0))
                    else:
                        keyword = "v" if ext == ".obj" else "vertex"
                        vertices = "".join(f"{keyword} {a} {b} {c}\n" for a,b,c in corners)
                        row = (vertices + "f -3 -2 -1\n" if ext == ".obj" else
                               "facet normal 0 0 1\nouter loop\n" + vertices + "endloop\nendfacet\n")
                        stream.write(row.encode())
                if ext == ".stl" and not binary:
                    stream.write(b"endsolid survey\n")
        assert source.stat().st_size < out.stat().st_size <= 8*1024*1024, name
        markers[name] = marker
    return markers

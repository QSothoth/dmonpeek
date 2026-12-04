import * as CFB from "cfb";
import { Unzip, UnzipInflate } from "fflate";

const expandedLimit = 16 * 1024 * 1024;

function unpackBook(bytes) {
  const files = new Map();
  let expanded = 0;
  let entries = 0;
  const zip = new Unzip((file) => {
    if (++entries > 4096) throw Error("This EPUB contains too many files.");
    if (file.name.endsWith("/")) return;
    const chunks = [];
    let length = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      expanded += chunk.length;
      if (expanded > expandedLimit)
        throw Error("Expanded EPUB exceeds 16 MiB.");
      chunks.push(chunk);
      length += chunk.length;
      if (!final) return;
      const data = new Uint8Array(length);
      let offset = 0;
      for (const part of chunks) {
        data.set(part, offset);
        offset += part.length;
      }
      files.set(file.name, data);
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096)
    zip.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  return files;
}

function readXml(files, path) {
  const data = files.get(path);
  if (!data) throw Error("Missing EPUB resource: " + path);
  const text = new TextDecoder().decode(data);
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (xml.getElementsByTagName("parsererror").length)
    throw Error("Invalid EPUB document: " + path);
  return xml;
}

function resolveEntry(base, href) {
  if (!href) return null;
  const url = new URL(href, new URL(base, "https://epub.invalid/"));
  if (url.origin !== "https://epub.invalid") return null;
  return decodeURIComponent(url.pathname.slice(1));
}

function rasterUrl(bytes, type) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 32768)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return "data:" + type + ";base64," + btoa(parts.join(""));
}

function epubPreview(bytes, clean, escape) {
  const files = unpackBook(bytes);
  const container = readXml(files, "META-INF/container.xml");
  const path = container
    .getElementsByTagNameNS("*", "rootfile")[0]
    ?.getAttribute("full-path");
  const book = readXml(files, path);
  const title = book.getElementsByTagNameNS("*", "title")[0]?.textContent;
  const items = new Map();
  const types = new Map();
  for (const item of book.getElementsByTagNameNS("*", "item")) {
    const href = resolveEntry(path, item.getAttribute("href"));
    items.set(item.getAttribute("id"), href);
    types.set(href, item.getAttribute("media-type"));
  }
  const chapters = [];
  let outputLength = 0;
  const serializer = new XMLSerializer();
  for (const ref of book.getElementsByTagNameNS("*", "itemref")) {
    const chapterPath = items.get(ref.getAttribute("idref"));
    if (types.get(chapterPath) !== "application/xhtml+xml") continue;
    const chapter = readXml(files, chapterPath);
    const body = chapter.getElementsByTagNameNS("*", "body")[0];
    if (!body) throw Error("An EPUB chapter has no body.");
    for (const img of body.getElementsByTagNameNS("*", "img")) {
      const path = resolveEntry(chapterPath, img.getAttribute("src"));
      const type = types.get(path);
      if (files.has(path) && /^image\/(jpeg|gif|png|webp|avif)$/.test(type)) {
        const data = files.get(path);
        outputLength += Math.ceil((data.length * 4) / 3);
        if (outputLength > expandedLimit * 2)
          throw Error("This EPUB is too large to display.");
        img.setAttribute("src", rasterUrl(data, type));
      }
    }
    const content = [...body.childNodes]
      .map((n) => serializer.serializeToString(n))
      .join("");
    outputLength += content.length;
    if (outputLength > expandedLimit * 2)
      throw Error("This EPUB is too large to display.");
    chapters.push("<section>" + clean(content) + "</section>");
  }
  if (!chapters.length)
    throw Error("This EPUB has no readable XHTML chapters.");
  return (
    (title ? "<h1>" + escape(title) + "</h1>" : "") + chapters.join("<hr>")
  );
}

function msgPreview(bytes, clean, escape) {
  if (
    ![0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
      (v, i) => bytes[i] === v,
    )
  )
    throw Error("Invalid Outlook MSG file.");
  const archive = CFB.read(bytes, { type: "array" });
  const root = archive.FullPaths[0];
  const streams = new Map(
    archive.FullPaths.map((path, i) => [
      path.slice(root.length).toUpperCase(),
      archive.FileIndex[i].content,
    ]),
  );
  function property(id, base = "") {
    const prefix = base + "__SUBSTG1.0_" + id;
    for (const [type, charset] of [
      ["001F", "utf-16le"],
      ["001E", "windows-1252"],
    ]) {
      const data = streams.get(prefix + type);
      if (data)
        return new TextDecoder(charset)
          .decode(Uint8Array.from(data))
          .replace(/\x00+$/g, "");
    }
    return "";
  }
  const subject = property("0037");
  const sender = [property("0C1A"), property("5D01") || property("0C1F")]
    .filter(Boolean)
    .join(" ");
  const recipients = property("0E04");
  const plain = property("1000");
  const binaryHtml = streams.get("__SUBSTG1.0_10130102");
  const html =
    property("1013") ||
    (binaryHtml && new TextDecoder().decode(Uint8Array.from(binaryHtml)));
  if (!subject && !sender && !plain && !html)
    throw Error("This MSG has no readable message content.");
  const attachments = [...streams.keys()]
    .filter((p) => /^__ATTACH_VERSION1\.0_#[0-9A-F]{8}\/$/.test(p))
    .map(
      (base) =>
        property("3707", base) ||
        property("3704", base) ||
        "Untitled attachment",
    );
  const rows = [
    ["From", sender],
    ["To", recipients],
    ["Attachments", attachments.join(" · ")],
  ];
  return (
    "<header><h1>" +
    escape(subject || "(No subject)") +
    "</h1>" +
    rows
      .filter(([, v]) => v)
      .map(([k, v]) => "<p><b>" + k + "</b> " + escape(v) + "</p>")
      .join("") +
    "</header><hr>" +
    (html
      ? clean(html)
      : "<pre>" + escape(plain || "(No plain-text or HTML body)") + "</pre>")
  );
}

export function archivePreview(ext, bytes, clean, escape) {
  if (ext === "epub") return epubPreview(bytes, clean, escape);
  if (ext === "msg") return msgPreview(bytes, clean, escape);
  throw Error("Unsupported archive type.");
}

// These limits keep a large transcript or outline from creating an unbounded DOM.
const maxItems = 3000;
const maxDepth = 32;
const timing =
  /^((?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})[ \t]+-->[ \t]+((?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})(?:[ \t].*)?$/;
const entities = {
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: " ",
  lrm: "\u200e",
  rlm: "\u200f",
};

function transcript(source, webVtt, escape) {
  const blocks = source
    .trim()
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/);
  if (webVtt && !/^WEBVTT(?:[ \t\n]|$)/.test(blocks[0]))
    throw Error("Invalid WebVTT header.");
  const cues = [];
  let truncated = false;
  for (const block of blocks) {
    const lines = block.split("\n");
    if (webVtt && /^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]))
      continue;
    const start = timing.test(lines[0]) ? 0 : 1;
    const match = timing.exec(lines[start] || "");
    if (!match) continue;
    if (cues.length === maxItems) {
      truncated = true;
      break;
    }
    const text = lines
      .slice(start + 1)
      .join("\n")
      .replace(/<v(?:\.[\w-]+)*\s+([^<>]+)>/gi, "$1: ")
      .replace(/<\/?(?:v|c|i|b|u|font|ruby|rt|lang)\b[^<>]*>|<[\d:.]+>/gi, "")
      .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, entity) => entities[entity]);
    cues.push(
      "<li><small>" +
        match[1] +
        " – " +
        match[2] +
        '</small><div style="white-space:pre-wrap">' +
        escape(text) +
        "</div></li>",
    );
  }
  if (!cues.length) throw Error("No subtitle cues were found.");
  const lists = [];
  for (let i = 0; i < cues.length; i += 64) {
    const group = cues.slice(i, i + 64);
    lists.push('<ol start="' + (i + 1) + '" class="record-group" style="--group-height:' +
      group.length * 72 + 'px">' + group.join("") + "</ol>");
  }
  return (
    "<h1>Transcript</h1>" + lists.join("") +
    (truncated ? "<p>Showing the first 3,000 cues.</p>" : "")
  );
}

function outline(source, escape) {
  if (/<!DOCTYPE/i.test(source))
    throw Error("Outline documents with a DOCTYPE are unsupported.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const root = doc.documentElement;
  const body = root.querySelector(":scope > body");
  if (root.localName !== "opml" || !body || doc.querySelector("parsererror"))
    throw Error("Invalid OPML outline.");
  let count = 0;
  let truncated = false;
  function list(parent, depth) {
    const items = [];
    for (const node of parent.children) {
      if (node.localName !== "outline") continue;
      if (count >= maxItems || depth > maxDepth) {
        truncated = true;
        break;
      }
      count++;
      const label =
        node.getAttribute("text") || node.getAttribute("title") || "(Untitled)";
      const feed = node.getAttribute("xmlUrl");
      items.push(
        "<li>" +
          escape(label) +
          (feed ? "<div><small>" + escape(feed) + "</small></div>" : "") +
          list(node, depth + 1) +
          "</li>",
      );
    }
    return items.length ? "<ul>" + items.join("") + "</ul>" : "";
  }
  const title =
    root.querySelector(":scope > head > title")?.textContent || "Outline";
  const items = list(body, 1);
  return (
    "<h1>" +
    escape(title) +
    "</h1>" +
    (items || "<p>Empty outline.</p>") +
    (truncated ? "<p>Outline preview limit reached.</p>" : "")
  );
}

export function collectionsPreview(ext, text, _clean, escape) {
  if (ext === "opml") return outline(text, escape);
  if (ext === "vtt" || ext === "srt")
    return transcript(text, ext === "vtt", escape);
  throw Error("Unsupported collection format.");
}

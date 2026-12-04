import DOMPurify from "dompurify";
import PostalMime from "postal-mime";

import { formats, extension } from "./formats.js";
import { archivePreview } from "./archives.js";
import { structuredPreview } from "./structured.js";
import { collectionsPreview } from "./collections.js";
import readingStyles from "./reading.css";

const previewers = {
  archive: archivePreview,
  structured: structuredPreview,
  collection: collectionsPreview,
};
const policy =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";
const escape = (text) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function clean(html, embedded, info) {
  // Plain markup needs no resource remapping, extracted CSS or script controls.
  // Both paths apply exactly the same DOMPurify policy.
  if (!/<(?:style|img|link|script)\b|\son\w+\s*=/i.test(html)) return sanitize(html);
  // Template contents stay inert until serialization into the sandbox.
  const template = document.createElement("template");
  template.innerHTML = html;
  if (info) {
    info.interactive = [...template.content.querySelectorAll("script:not([src])")].some(
      node => !node.type || /^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(node.type)
    ) || (/\son\w+\s*=/i.test(html) && [...template.content.querySelectorAll("*")].some(
      node => node.getAttributeNames().some(name => /^on/i.test(name))
    ));
    info.external = !!template.content.querySelector('script[src]:not([src^="data:"]),link[rel~="stylesheet"][href]:not([href^="data:"])');
  }
  const sheet = [...template.content.querySelectorAll("style")]
    .map((node) => node.textContent)
    .join("\n");
  // Scripts are used only by the separate, opt-in interactive reader. Avoid
  // copying inline data bundles into the static sanitizer's input.
  for (const node of template.content.querySelectorAll("script,style")) node.remove();
  for (const img of template.content.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    const local = src.startsWith("cid:") && embedded?.get(src.slice(4));
    if (local) img.setAttribute("src", local);
    else if (!/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(src))
      img.removeAttribute("src");
  }
  return "<style>" + sheet.replace(/</g, "\\3c ") + "</style>" + sanitize(template.innerHTML);
}
function sanitize(html) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: [
      "style",
      "form",
      "input",
      "button",
      "textarea",
      "select",
      "audio",
      "video",
      "source",
      "link",
      "meta",
      "base",
      "foreignObject",
      "animate",
      "set",
    ],
    FORBID_ATTR: ["href", "srcset", "background", "action", "ping", "target"],
  });
}

export async function render(name, bytes, info) {
  let body;
  const ext = extension(name);
  const family = formats[ext];
  if (family === "model") {
    body = info.model;
  } else if (previewers[family]) {
    body = await previewers[family](ext, info.source ?? bytes, clean, escape);
  } else if (ext === "eml") {
    const mail = await PostalMime.parse(bytes, {
      attachmentEncoding: "base64",
    });
    const embedded = new Map();
    for (const file of mail.attachments) {
      if (
        file.contentId &&
        /^image\/(png|jpeg|gif|webp|avif)$/i.test(file.mimeType)
      )
        embedded.set(
          file.contentId.replace(/^<|>$/g, ""),
          "data:" + file.mimeType + ";base64," + file.content,
        );
    }
    const address = (a) => [a?.name, a?.address].filter(Boolean).join(" ");
    const rows = [
      ["From", address(mail.from)],
      ["To", mail.to?.map(address).join(", ")],
      ["Date", mail.date],
    ];
    body =
      "<header><h1>" +
      escape(mail.subject || "(No subject)") +
      "</h1>" +
      rows
        .filter(([, v]) => v)
        .map(([k, v]) => "<p><b>" + k + "</b> " + escape(v) + "</p>")
        .join("") +
      (mail.attachments.length
        ? "<p><b>Attachments</b> " +
          mail.attachments
            .map((f) => escape(f.filename || f.mimeType))
            .join(" · ") +
          "</p>"
        : "") +
      "</header><hr>" +
      (mail.html
        ? clean(mail.html, embedded)
        : "<pre>" + escape(mail.text) + "</pre>");
  } else if (ext === "html" || ext === "htm") {
    body = clean(info.source, undefined, info);
  } else {
    throw Error("Unsupported file format.");
  }
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><style>' +
    readingStyles +
    '</style></head><body class="' +
    (ext === "html" || ext === "htm" ? "report" : "reading") +
    '">' +
    body +
    "</body></html>"
  );
}

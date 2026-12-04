import { formats, extension } from "./formats.js";
import { modelPreview } from "./models.js";
import { decodeReport } from "./decode-report.js";
const limit = 8 * 1024 * 1024;

// Accept only the confirmation form of Google's download service. The next
// request is built from the original file ID and the two validated values.
function scanConfirmation(html, id) {
  const form = /<form\b([^>]*)>([\s\S]*?)<\/form>/i.exec(html);
  if (!form) return;
  const attr = (tag, key) =>
    new RegExp("(?:^|\\s)" + key + '="([^"]*)"', "i").exec(tag)?.[1];
  if (
    attr(form[1], "id") !== "download-form" ||
    attr(form[1], "action") !==
      "https://drive.usercontent.google.com/download" ||
    attr(form[1], "method")?.toLowerCase() !== "get"
  )
    return;
  const fields = new Map();
  for (const [tag] of form[2].matchAll(/<input\b[^>]*>/gi)) {
    if (attr(tag, "type") === "hidden")
      fields.set(attr(tag, "name"), attr(tag, "value"));
  }
  const confirm = fields.get("confirm");
  const uuid = fields.get("uuid");
  if (
    fields.get("id") === id &&
    fields.get("export") === "download" &&
    confirm &&
    /^[\w-]{1,128}$/.test(confirm) &&
    uuid &&
    /^[\w-]{1,128}$/.test(uuid)
  )
    return { confirm, uuid };
}

async function readFile(request, sender, controller) {
  const page = new URL(sender.url);
  if (
    page.origin !== "https://drive.google.com" ||
    sender.frameId !== 0 ||
    !/^[\w-]{1,200}$/.test(request.id)
  )
    throw Error("Invalid Drive file.");
  const url = new URL("https://drive.usercontent.google.com/download");
  url.searchParams.set("id", request.id);
  url.searchParams.set("export", "download");
  const account =
    page.pathname.match(/\/u\/(\d+)\//)?.[1] ||
    page.searchParams.get("authuser");
  if (account && /^\d+$/.test(account))
    url.searchParams.set("authuser", account);
  if (request.key && /^[\w-]{1,200}$/.test(request.key))
    url.searchParams.set("resourcekey", request.key);

  if (request.confirmation) {
    for (const key of ["confirm", "uuid"]) {
      const value = request.confirmation[key];
      if (typeof value !== "string" || !/^[\w-]{1,128}$/.test(value))
        throw Error("Invalid confirmation from Drive.");
      url.searchParams.set(key, value);
    }
  }
  let timer;
  function resetTimeout() {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 30000);
  }
  resetTimeout();
  try {
    const options = {
      credentials: "include",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    };
    let response = await fetch(url, options);
    for (const delay of [350, 900, 1800]) {
      if (![502, 503, 504].includes(response.status)) break;
      await response.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, delay));
      response = await fetch(url, options);
    }
    if ([502, 503, 504].includes(response.status))
      throw Error("unavailable");
    const denied =
      "permission";
    if (!response.ok) throw Error(denied);
    const attachment = /^attachment\b/i.test(
      response.headers.get("content-disposition") || "",
    );
    if (
      !attachment &&
      (request.confirmation ||
        !/^text\/html\b/i.test(response.headers.get("content-type") || ""))
    )
      throw Error(denied);
    const ceiling = attachment ? limit : 65536;
    const tooLarge = attachment
      ? "size"
      : denied;
    if (Number(response.headers.get("content-length")) > ceiling)
      throw Error(tooLarge);
    const reader = response.body.getReader();
    let lastUpdate = 0;
    let total = 0;
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetTimeout();
      total += value.length;
      if (total > ceiling) throw Error(tooLarge);
      chunks.push(value);
      if (attachment && performance.now() - lastUpdate > 250 && sender.tab?.id != null) {
        lastUpdate = performance.now();
        chrome.tabs.sendMessage(sender.tab.id, { type: "preview-progress", ticket: request.ticket, bytes: total },
          { documentId: sender.documentId }).catch(() => {});
      }
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (!attachment) {
      const confirmation = scanConfirmation(
        new TextDecoder().decode(bytes),
        request.id,
      );
      if (!confirmation) throw Error(denied);
      return { confirmation };
    }
    if (/\.html?$/i.test(request.name)) return { source: decodeReport(bytes) };
    if (/\.(stl|obj)$/i.test(request.name)) {
      clearTimeout(timer);
      try {
        return { model: await modelPreview(request.name.split(".").pop().toLowerCase(), bytes, controller.signal) };
      } catch (error) {
        return { renderError: error.message };
      }
    }
    const family = formats[extension(request.name)];
    if (family === "collection" || family === "structured") {
      if (family === "collection" && total > 4 * 1024 * 1024)
        return { renderError: "Subtitle and outline previews support files up to 4 MiB." };
      const encoding = family === "collection" && bytes[0] === 255 && bytes[1] === 254
        ? "utf-16le" : family === "collection" && bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
      return { source: new TextDecoder(encoding).decode(bytes) };
    }
    if (bytes.toBase64) return { data: bytes.toBase64() };
    // Chrome versions before typed-array base64 support can encode in native code.
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(new Blob([bytes]));
    });
    return { data };
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

// A document owns one active preview, even when several Drive tabs are open.
const active = new Map();
chrome.runtime.onMessage.addListener((request, sender, reply) => {
  const key = sender.documentId;
  if (!key || sender.frameId !== 0) return;
  const previous = active.get(key);
  if (request?.type === "cancel-preview") {
    if (previous?.ticket === request.ticket) previous.controller.abort();
    return;
  }
  if (request?.type !== "preview") return;
  previous?.controller.abort();
  const job = { controller: new AbortController(), ticket: request.ticket };
  active.set(key, job);
  readFile(request, sender, job.controller)
    .then(reply, error => reply({ error: ["permission", "size"].includes(error.message) ? error.message : "unavailable" }))
    .finally(() => { if (active.get(key) === job) active.delete(key); });
  return true;
});

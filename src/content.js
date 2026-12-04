import { ui } from "./locale.js";
import { render } from "./render.js";
import { supported } from "./formats.js";
import styles from "./viewer.css";
import entryStyles from "./entry.css";
import { makeMovable } from "./drag.js";
import mark from "../icons/mark.svg";

const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
};
const host = el("div");
const root = host.attachShadow({ mode: "open" });
const css = el("style", styles);
const dialog = el("dialog");
dialog.setAttribute("aria-labelledby", "dmonpeek-name");
const bar = el("header");
const name = el("strong");
name.id = "dmonpeek-name";
const close = el("button");
close.className = "back";
close.title = ui("Close", "关闭预览");
close.setAttribute("aria-label", close.title);
close.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const toggle = el("button");
toggle.hidden = true;
const dependency = el("span");
dependency.className = "dependency";
dependency.hidden = true;
const proceed = el("button", ui("Continue preview", "继续预览"));
proceed.hidden = true;
const status = el("p");
status.setAttribute("role", "status");
let frame = el("iframe");
frame.title = "File contents";
frame.setAttribute("sandbox", "");
frame.referrerPolicy = "no-referrer";
const brand = el("span");
brand.className = "brand";
brand.innerHTML = mark;
brand.append(el("span", "DmonPeek"));
brand.title = "DmonPeek";
function tool(label, path) {
  const button = el("button");
  button.className = "back";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  return button;
}
const reload = tool(ui("Reload file", "重新加载文件"), "M20 7v5h-5 M19.5 11a7.5 7.5 0 1 0-1.6 6");
const expand = tool(ui("Full screen", "全屏"), "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5");
let ownsFullscreen = false;
function expanded(active) {
  dialog.classList.toggle("expanded", active);
  expand.title = active ? ui("Exit full screen", "退出全屏") : ui("Full screen", "全屏");
  expand.setAttribute("aria-label", expand.title);
  expand.setAttribute("aria-pressed", String(active));
}
expand.onclick = async () => {
  const active = !dialog.classList.contains("expanded");
  expanded(active);
  if (active && !document.fullscreenElement) {
    try { await document.documentElement.requestFullscreen(); ownsFullscreen = true; }
    catch { /* The viewport still expands when the browser denies fullscreen. */ }
  } else if (!active && ownsFullscreen && document.fullscreenElement) await document.exitFullscreen();
};
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && ownsFullscreen) { ownsFullscreen = false; expanded(false); }
});
dialog.addEventListener("cancel", event => {
  if (dialog.classList.contains("expanded")) { event.preventDefault(); expand.click(); }
});
bar.append(brand, name, dependency, toggle, reload, expand, close);
dialog.append(bar, status, proceed, frame);
root.append(css, dialog);
document.documentElement.append(host);
for (const type of ["click", "dblclick", "pointerdown", "pointerup"]) {
  host.addEventListener(type, (event) => event.stopPropagation());
}

function fromRow(row) {
  if (!row || row.matches('[data-mime-type^="application/vnd.google-apps."]') ||
      row.querySelector('[data-mime-type^="application/vnd.google-apps."]')) return;
  const id = row.dataset.id;
  const named = row.querySelector("[data-tooltip],[data-name]");
  const names = [
    row.dataset.name,
    row.getAttribute("data-tooltip"),
    named?.dataset.name,
    named?.getAttribute("data-tooltip"),
    ...row.innerText.split("\n"),
    row.getAttribute("aria-label"),
  ];
  const fileName = names.find((n) => n && supported(n.trim()));
  if (id && fileName)
    return { id, name: fileName.trim(), key: row.dataset.resourceKey };
}

let chosen;
let clickedRow;
const eyeHost = el("span");
const eyeRoot = eyeHost.attachShadow({mode:"open"});
const eye = el("button");
eye.type = "button";
eye.title = ui("Click to preview · Drag to move", "点击预览 · 拖动调整位置");
eye.setAttribute("aria-label", ui("Preview with DmonPeek", "DmonPeek 预览"));
eye.innerHTML = mark;
eyeRoot.append(el("style", entryStyles), eye);
// Keep the action outside Drive's virtualized rows. Editing the filename cell
// changes its hover layout and lets Drive discard a button during a click.
document.documentElement.append(eyeHost);
eyeHost.hidden = true;
makeMovable(eyeHost, eye);
function fileRow(node) {
  return node?.closest?.('[role="row"][data-id],tr[data-id]') || node?.closest?.("[data-id]");
}
function placeEye() {
  if (!eyeHost.isConnected) document.documentElement.append(eyeHost);
  eyeHost.hidden = dialog.open || !currentFile();
}
for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick"]) {
  eyeHost.addEventListener(type, event => event.stopPropagation());
}
eye.onclick = event => {
  if (event.isTrusted) openFile(currentFile(), selectedRow() || eye);
};
let activeFile;
let recent;
let retainedStaticFrame = false;
let expiry;
let openedLink;
// Drive appends viewer parameters after a page has already opened.
const locationKey = () =>
  location.pathname +
  (location.pathname === "/open"
    ? new URLSearchParams(location.search).get("id")
    : "");
let previousUrl = locationKey();
let generation = 0;
let returnFocus;
let report;
let staticPage;
let bridgeKey;
let interactive = false;
window.addEventListener("message", (event) => {
  if (
    !bridgeKey ||
    event.source !== frame.contentWindow ||
    event.data?.type !== "dmonpeek-reader" ||
    event.data.key !== bridgeKey ||
    !event.ports[0]
  )
    return;
  bridgeKey = undefined;
  event.ports[0].postMessage(report);
  event.ports[0].close();
});
function setMode(active) {
  interactive = active;
  toggle.textContent = active
    ? ui("Static view", "静态预览")
    : ui("Enable interaction", "启用交互");
  toggle.title = active
    ? toggle.textContent
    : ui(
        "Run this report’s embedded scripts in an isolated viewer",
        "在隔离视图中运行此报告的内嵌脚本",
      );
  const next = el("iframe");
  next.title = frame.title;
  next.referrerPolicy = "no-referrer";
  next.setAttribute("sandbox", active ? "allow-scripts" : "");
  if (active) {
    bridgeKey = crypto.randomUUID();
    next.src = chrome.runtime.getURL("reader.html") + "#" + bridgeKey;
  } else {
    bridgeKey = undefined;
    next.srcdoc = staticPage;
  }
  frame.replaceWith(next);
  frame = next;
}
toggle.onclick = (event) => {
  if (event.isTrusted && report) setMode(!interactive);
};
function currentFile() {
  const url = new URL(location.href);
  const id =
    url.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] ||
    (url.pathname === "/open" ? url.searchParams.get("id") : "");
  if (id) {
    const fileName = document.title
      .replace(
        /\s+[-–—]\s+(?:Google Drive|Google 云端硬盘|Google 雲端硬碟|云端硬盘|雲端硬碟).*$/i,
        "",
      )
      .trim();
    if (supported(fileName))
      return { id, name: fileName, key: url.searchParams.get("resourcekey") };
    if (chosen?.id === id) return chosen;
    return;
  }
  return fromRow(selectedRow());
}
function selectedRow() {
  const selected = document.querySelectorAll('[data-id][aria-selected="true"]');
  if (selected.length) {
    const rows = [...new Set([...selected].map(fileRow))];
    return rows.length === 1 ? rows[0] : undefined;
  }
  if (clickedRow?.isConnected && !clickedRow.hasAttribute("aria-selected") &&
      clickedRow.dataset.id === chosen?.id)
    return clickedRow;
}

function refresh() {
  // Drive can replace its entire app body while a file viewer is starting.
  if (!host.isConnected) {
    document.documentElement.append(host);
    if (dialog.open && !dialog.matches(":modal")) {
      dialog.removeAttribute("open");
      dialog.showModal();
    }
  }
  if (previousUrl !== locationKey()) {
    chosen = clickedRow = undefined;
    openedLink = undefined;
    previousUrl = locationKey();
    if (dialog.open) {
      dialog.close();
      return;
    }
  }
  placeEye();
  if (!dialog.open && (/^\/file\/d\//.test(location.pathname) || location.pathname === "/open")) {
    const file = currentFile();
    if (file && openedLink !== file.id) {
      openedLink = file.id;
      openFile(file, document.activeElement);
    }
  }
}
document.addEventListener(
  "click",
  (event) => {
    if (event.composedPath().includes(host) || event.composedPath().includes(eyeHost)) return;
    clickedRow = fileRow(event.target);
    chosen = fromRow(clickedRow);
    refresh();
  },
  true,
);
document.addEventListener(
  "dblclick",
  (event) => {
    if (
      !event.isTrusted ||
      dialog.open ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (event.target.closest?.(
        "input,textarea,[contenteditable=true],a,button,[role=button]",
      ) &&
        !event.target.closest?.("[data-id]")?.matches("button,[role=button]"))
    )
      return;
    const row = fileRow(event.target);
    const file = fromRow(row);
    if (!file) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openFile(file, row);
  },
  true,
);
let pending = false;
new MutationObserver(() => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    refresh();
  });
}).observe(document, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["aria-selected", "data-name", "data-id"],
});
window.addEventListener("popstate", refresh);
refresh();

document.addEventListener(
  "keydown",
  (event) => {
    if (
      !event.isTrusted ||
      event.defaultPrevented ||
      event.key !== " " ||
      event.repeat ||
      dialog.open ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (event.target.closest?.("input,textarea,select,button,a,[contenteditable=true],[role=textbox]") && !event.target.matches?.("[data-id]"))
    )
      return;
    const target = event.target;
    const row = selectedRow();
    if (target.closest?.('dialog,[aria-modal="true"],[role="dialog"],[role="menu"],[role="listbox"],[role="checkbox"],[role="switch"],[role="menuitem"],[role="combobox"]') ||
        (target !== document.body && target !== document.documentElement && fileRow(target) !== row) ||
        (!row && target !== document.body && target !== document.documentElement))
      return;
    const file = currentFile();
    if (!file) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openFile(file, document.activeElement);
  },
  true,
);
function openFile(file, opener) {
  if (!file || dialog.open) return;
  returnFocus = opener;
  dependency.hidden = true;
  const ticket = ++generation;
  activeFile = file;
  name.title = name.textContent = file.name;
  const cached = recent?.key === previewKey(file) && Date.now() < recent.until;
  if (cached) {
    display(recent);
  } else {
    status.hidden = false;
    status.textContent = ui("Opening file…", "正在打开文件…");
    frame.hidden = true;
  }
  dialog.inert = false;
  dialog.showModal();
  placeEye();
  close.focus();
  if (!cached) showFile(file, ticket);
}
function previewKey(file) {
  return JSON.stringify([location.href, file.id, file.key, file.name]);
}
function forget() {
  clearTimeout(expiry);
  recent = undefined;
  dialog.classList.remove("retained");
  if (retainedStaticFrame) {
    frame.removeAttribute("srcdoc");
    retainedStaticFrame = false;
  }
}
window.addEventListener("pagehide", forget);
reload.onclick = () => {
  if (!activeFile) return;
  forget();
  report = staticPage = bridgeKey = undefined;
  frame.removeAttribute("src");
  frame.removeAttribute("srcdoc");
  frame.hidden = dependency.hidden = toggle.hidden = true;
  status.hidden = false;
  showFile(activeFile, ++generation);
};
chrome.runtime.onMessage.addListener(message => {
  if (message.type === "preview-progress" && message.ticket === generation && dialog.open)
    status.textContent = ui("Receiving file", "正在接收文件") + " · " + (message.bytes / 1048576).toFixed(1) + " MiB";
});
function display(preview) {
  staticPage = preview.page;
  report = preview.report;
  dependency.hidden = !preview.external;
  toggle.hidden = !report;
  if (!retainedStaticFrame) setMode(false);
  retainedStaticFrame = false;
  frame.hidden = false;
  status.hidden = true;
}
async function showFile(file, ticket, confirmation) {
  proceed.hidden = true;
  proceed.onclick = null;
  status.textContent = ui("Opening file…", "正在打开文件…");
  const key = previewKey(file);
  forget();
  status.textContent = ui("Requesting file from Drive…", "正在向云端硬盘请求文件…");
  try {
    const result = await chrome.runtime.sendMessage({
      type: "preview", ticket,
      ...file,
      confirmation,
    });
    if (generation !== ticket) return;
    if (result.error) {
      const errors = {
        unavailable: ui("Google Drive is temporarily unavailable. Try again.", "Google 云端硬盘暂时无法提供文件，请重试。"),
        permission: ui("Check the active Google account and the file’s download permission.", "请检查当前 Google 账号是否有权限下载此文件。"),
        size: ui("Preview supports files up to 8 MiB.", "预览支持最大 8 MiB 的文件。"),
      };
      throw Object.assign(Error(errors[result.error] || ui("Drive could not open this file.", "云端硬盘无法打开此文件。")),
        { fromDrive: true, retry: result.error !== "size" });
    }
    if (result.confirmation) {
      status.textContent = ui(
        "Google Drive cannot scan this file for viruses. Continue only if you trust the file.",
        "Google 云端硬盘无法扫描此文件。请确认你信任该文件后再继续。",
      );
      proceed.textContent = ui("Continue preview", "继续预览");
      proceed.hidden = false;
      proceed.onclick = (event) => {
        if (event.isTrusted && generation === ticket)
          showFile(file, ticket, result.confirmation);
      };
      return;
    }
    let bytes;
    if (result.renderError) throw Error(result.renderError);
    if (result.data !== undefined) {
      if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(result.data);
      else {
        const binary = atob(result.data);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      }
    }
    status.textContent = ui("Preparing preview…", "正在排版预览…");
    await new Promise(resolve => setTimeout(resolve, 0));
    if (generation !== ticket) return;
    const info = { source: result.source, model: result.model };
    const page = await render(file.name, bytes, info);
    if (generation !== ticket) return;
    dependency.textContent = ui("External assets unavailable", "外部资源未加载");
    dependency.title = ui("Only embedded assets are available.", "此预览使用文件内嵌的资源。");
    const preview = { page, report: info.interactive ? info.source : undefined, external: info.external };
    if (page.length + (preview.report?.length || 0) <= 12 * 1024 * 1024) {
      recent = { ...preview, key, until: Date.now() + 60000 };
      expiry = setTimeout(forget, 60000);
    }
    display(preview);
  } catch (error) {
    if (generation !== ticket) return;
    status.textContent = error.fromDrive ? error.message :
      ui(error.message, "无法预览此文件，请检查文件格式和内容。");
    if (error.retry) {
      proceed.textContent = ui("Retry", "重试");
      proceed.hidden = false;
      proceed.onclick = event => {
        if (event.isTrusted && generation === ticket) showFile(file, ticket);
      };
    }
  }
}
let outsideDown = false;
function onBackdrop(event) {
  if (event.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
}
dialog.addEventListener("pointerdown", event => { outsideDown = onBackdrop(event); });
dialog.addEventListener("click", event => {
  if (outsideDown && onBackdrop(event)) dialog.close();
  outsideDown = false;
});
close.onclick = () => dialog.close();
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  activeFile = undefined;
  expanded(false);
  if (ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  chrome.runtime.sendMessage({ type: "cancel-preview", ticket: generation }).catch(() => {});
  generation++;
  retainedStaticFrame = Boolean(!interactive && recent && recent.page === staticPage);
  dialog.classList.toggle("retained", retainedStaticFrame);
  dialog.inert = true;
  report = staticPage = bridgeKey = undefined;
  toggle.hidden = true;
  interactive = false;
  frame.setAttribute("sandbox", "");
  frame.removeAttribute("src");
  proceed.hidden = true;
  proceed.onclick = null;
  if (!retainedStaticFrame) frame.removeAttribute("srcdoc");
  refresh();
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
});

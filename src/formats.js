// Each suffix below has a rendered fixture in the browser suite.
export const formats = Object.freeze({
  html: "document",
  htm: "document",
  eml: "document",
  epub: "archive",
  msg: "archive",
  stl: "model",
  obj: "model",
  ipynb: "structured",
  gpx: "structured",
  geojson: "structured",
  ics: "structured",
  vcf: "structured",
  srt: "collection",
  vtt: "collection",
  opml: "collection",
});
export function extension(name) {
  return name.trim().split(".").pop()?.toLowerCase();
}
export function supported(name) {
  return name.includes(".") && Object.hasOwn(formats, extension(name));
}

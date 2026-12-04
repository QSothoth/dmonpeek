import { build } from "esbuild";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
const out = "dist";
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const result = await build({
  metafile: true,
  entryPoints: ["src/content.js", "src/worker.js"],
  bundle: true,
  outdir: out,
  format: "iife",
  target: "chrome120",
  loader: { ".css": "text", ".svg": "text" },
  legalComments: "eof",
});
await cp("src/reader.html", path.join(out, "reader.html"));
await cp("manifest.json", path.join(out, "manifest.json"));
await cp("icons", path.join(out, "icons"), { recursive: true });
await cp("LICENSE", path.join(out, "LICENSE"));
// Include the notices of packages actually bundled in the two entry points.
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
for (const name of packages) {
  const pkg = path.join("node_modules", name);
  const dest = path.join(out, "licenses", name);
  await mkdir(dest, { recursive: true });
  for (const file of await readdir(pkg)) {
    if (/^(licen[cs]e|copying|notice)(?:[.-]|$)/i.test(file)) {
      await cp(path.join(pkg, file), path.join(dest, file));
    }
  }
}

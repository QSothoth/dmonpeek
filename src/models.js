// All three readers produce triangles of [x,y,z] vertices in file coordinates.
const maxTriangles = 60000;

function checkSize(count) {
  if (count > maxTriangles)
    throw Error("Model previews support up to 60,000 triangles.");
}
function point(values) {
  const xyz = values.slice(0, 3).map(Number);
  if (
    xyz.length !== 3 ||
    !xyz.every(Number.isFinite) ||
    xyz.some((n) => Math.abs(n) > 1e100)
  )
    throw Error("The model has invalid coordinates.");
  return xyz;
}

function readStl(bytes) {
  if (bytes.length >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    if (bytes.length === 84 + count * 50) {
      checkSize(count);
      return Array.from({ length: count }, (_, index) =>
        [0, 1, 2].map((corner) => {
          const offset = 96 + index * 50 + corner * 12;
          return point(
            [0, 4, 8].map((delta) => view.getFloat32(offset + delta, true)),
          );
        }),
      );
    }
  }
  const triangles = [];
  let corners = [];
  for (const line of new TextDecoder().decode(bytes).split(/\r\n|[\r\n]/)) {
    const [keyword, ...values] = line.trim().split(/\s+/);
    if (keyword.toLowerCase() === "vertex") {
      if (corners.length === 3)
        throw Error("An STL facet needs three vertices.");
      corners.push(point(values));
    }
    if (keyword.toLowerCase() === "endfacet") {
      if (corners.length !== 3)
        throw Error("An STL facet needs three vertices.");
      checkSize(triangles.length + 1);
      triangles.push(corners);
      corners = [];
    }
  }
  if (corners.length) throw Error("The STL file ends inside a facet.");
  return triangles;
}

function readObj(bytes) {
  const vertices = [],
    triangles = [];
  const text = new TextDecoder().decode(bytes).replace(/\\\r?\n/g, " ");
  for (const line of text.split(/\r\n|[\r\n]/)) {
    const [keyword, ...values] = line.split("#", 1)[0].trim().split(/\s+/);
    if (keyword === "v") vertices.push(point(values));
    if (keyword !== "f") continue;
    if (values.length < 3)
      throw Error("An OBJ face needs at least three vertices.");
    checkSize(triangles.length + values.length - 2);
    const face = values.map((reference) => {
      const index = Number(reference.split("/", 1)[0]);
      const vertex = vertices[index > 0 ? index - 1 : vertices.length + index];
      if (!Number.isSafeInteger(index) || !index || !vertex)
        throw Error("Invalid OBJ vertex reference.");
      return vertex;
    });
    for (let i = 2; i < face.length; i++)
      triangles.push([face[0], face[i - 1], face[i]]);
  }
  return triangles;
}

// Orthographic projections: screen right, screen up and camera depth.
const views = {
  Isometric: ([x, y, z]) => [
    (x - y) / Math.sqrt(2),
    (2 * z - x - y) / Math.sqrt(6),
    (x + y + z) / Math.sqrt(3),
  ],
  Front: ([x, y, z]) => [x, z, -y],
  Top: ([x, y, z]) => [x, y, z],
};

async function draw(triangles, project, signal) {
  const canvas = new OffscreenCanvas(640, 420);
  const context = canvas.getContext("2d");
  const faces = [];
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity;
  for (const triangle of triangles) {
    const vertices = triangle.map(project);
    for (const [x, y] of vertices) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    const [a, b, c] = vertices;
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const length = Math.hypot(
      cross,
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
    );
    const shade = length
      ? Math.round(168 + (55 * Math.abs(cross)) / length)
      : 168;
    faces.push({ vertices, depth: (a[2] + b[2] + c[2]) / 3, shade });
  }
  faces.sort((a, b) => a.depth - b.depth);
  const width = right - left,
    height = top - bottom;
  const scale = Math.min(
    width ? 588 / width : Infinity,
    height ? 368 / height : Infinity,
  );
  const fit = Number.isFinite(scale) ? scale : 1;
  let rendered = 0;
  for (const { vertices, shade } of faces) {
    if (++rendered % 4096 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    context.beginPath();
    vertices.forEach(([x, y], index) => {
      const px = 320 + (x - left - width / 2) * fit,
        py = 210 - (y - bottom - height / 2) * fit;
      if (index) context.lineTo(px, py);
      else context.moveTo(px, py);
    });
    context.closePath();
    context.fillStyle = "rgb(" + [shade - 18, shade - 6, shade].join(",") + ")";
    context.strokeStyle = "#666f74";
    context.lineWidth = 0.65;
    context.fill();
    context.stroke();
  }
  const image = await canvas.convertToBlob({ type: "image/png" });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(image);
  });
}

export async function modelPreview(ext, bytes, signal) {
  const triangles = ext === "stl" ? readStl(bytes) : readObj(bytes);
  if (!triangles.length)
    throw Error("This model has no triangle faces to display.");
  const panels = [];
  for (const [label, project] of Object.entries(views)) {
    signal.throwIfAborted();
    panels.push(
      '<figure style="margin:0"><img style="width:100%" src="' +
      (await draw(triangles, project, signal)) +
      '" alt="' +
      label +
      ' view"><figcaption>' +
      label +
      "</figcaption></figure>"
    );
  }
  return (
    "<p>" +
    triangles.length.toLocaleString("en-US") +
    " " +
    (triangles.length === 1 ? "triangle" : "triangles") +
    '</p><section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:20px">' +
    panels.join("") +
    "</section>"
  );
}

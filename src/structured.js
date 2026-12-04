import { groupedSections } from "./reading-groups.js";
import { ui } from "./locale.js";
// All geometry and notebook outputs are drawn from bytes already in the browser.
const joinText = (value) =>
  Array.isArray(value) ? value.join("") : String(value ?? "");

function notebook(source, clean, escape) {
  const book = JSON.parse(source);
  if (book.nbformat !== 4 || !Array.isArray(book.cells))
    throw Error("A version 4 Jupyter notebook is required.");
  function output(item) {
    const data = item.data || {};
    for (const format of ["image/png", "image/jpeg"]) {
      const value = joinText(data[format]).replace(/\s/g, "");
      if (value && /^[a-zA-Z0-9+/]+=*$/.test(value))
        return (
          '<img alt="Notebook output" src="data:' +
          format +
          ";base64," +
          value +
          '">'
        );
    }
    if (data["text/html"]) return clean(joinText(data["text/html"]));
    const text = item.text ?? item.traceback?.join("\n") ?? data["text/plain"];
    if (text === undefined)
      return "<p>Output unavailable in static preview.</p>";
    return (
      "<pre>" + escape(joinText(text).replace(/\x1b\[[0-9;]*m/g, "")) + "</pre>"
    );
  }
  const cells = book.cells.map((cell) => {
    const value = joinText(cell.source);
    if (cell.cell_type === "markdown") {
      return value
        .split(/\r?\n\s*\r?\n/)
        .map((block) => {
          const heading = /^(#{1,6})\s+([^\n]+)$/.exec(block);
          if (!heading)
            return (
              '<p style="white-space:pre-wrap">' + escape(block) + "</p>"
            );
          const tag = "h" + heading[1].length;
          return "<" + tag + ">" + escape(heading[2]) + "</" + tag + ">";
        })
        .join("");
    }
    const outputs =
      cell.cell_type === "code" && Array.isArray(cell.outputs)
        ? cell.outputs.map(output).join("")
        : "";
    return (
      "<section><pre><code>" +
      escape(value) +
      "</code></pre>" +
      outputs +
      "</section>"
    );
  });
  return groupedSections(cells, 88) || "<p>Empty notebook.</p>";
}

function gpx(source) {
  const xml = new DOMParser().parseFromString(source, "application/xml");
  if (
    xml.documentElement.localName !== "gpx" ||
    xml.querySelector("parsererror")
  )
    throw Error("Invalid GPX document.");
  const series = [];
  const find = (root, name) => [...root.getElementsByTagNameNS("*", name)];
  const coord = (node) =>
    [node.getAttribute("lon"), node.getAttribute("lat")].map((v) =>
      v?.trim() ? Number(v) : NaN,
    );
  for (const [group, points] of [
    ["trkseg", "trkpt"],
    ["rte", "rtept"],
  ]) {
    for (const node of find(xml, group))
      series.push({ points: find(node, points).map(coord) });
  }
  for (const node of find(xml, "wpt")) series.push({ points: [coord(node)] });
  return {
    series,
    names: find(xml, "name")
      .slice(0, 12)
      .map((node) => node.textContent),
  };
}

function geojson(source) {
  const series = [],
    names = [];
  function visit(node, depth = 0) {
    if (!node) return;
    if (depth > 48) throw Error("Geometry is nested too deeply for preview.");
    switch (node.type) {
      case "FeatureCollection":
        return node.features.forEach((x) => visit(x, depth + 1));
      case "Feature":
        if (typeof node.properties?.name === "string")
          names.push(node.properties.name);
        return visit(node.geometry, depth + 1);
      case "GeometryCollection":
        return node.geometries.forEach((x) => visit(x, depth + 1));
      case "Point":
        series.push({ points: [node.coordinates] });
        break;
      case "MultiPoint":
        node.coordinates.forEach((p) => series.push({ points: [p] }));
        break;
      case "LineString":
        series.push({ points: node.coordinates });
        break;
      case "MultiLineString":
        node.coordinates.forEach((points) => series.push({ points }));
        break;
      case "Polygon":
        series.push({ rings: node.coordinates });
        break;
      case "MultiPolygon":
        node.coordinates.forEach((rings) => series.push({ rings }));
        break;
      default:
        throw Error("Unknown GeoJSON geometry.");
    }
  }
  visit(JSON.parse(source));
  return { series, names };
}

// A fitted longitude/latitude diagram. Rings share a path so polygon holes remain visible.
async function mapPreview({ series, names }, escape) {
  let west = Infinity,
    east = -Infinity,
    north = -Infinity,
    south = Infinity,
    count = 0;
  for (const shape of series) {
    for (const line of shape.rings || [shape.points]) {
      for (const point of line) {
        if (
          !Array.isArray(point) ||
          !Number.isFinite(point[0]) ||
          !Number.isFinite(point[1]) ||
          Math.abs(point[0]) > 180 ||
          Math.abs(point[1]) > 90
        )
          throw Error("Invalid geographic coordinate.");
        const [x, y] = point;
        west = Math.min(west, x);
        east = Math.max(east, x);
        north = Math.max(north, y);
        south = Math.min(south, y);
        if (++count > 150000)
          throw Error("Preview supports up to 150,000 coordinates.");
      }
    }
  }
  if (!count) return "<p>No geographic coordinates.</p>";
  const xRatio = Math.max(0.01, Math.cos(((north + south) * Math.PI) / 360));
  const scale = Math.min(
    680 / ((east - west) * xRatio || 1e-9),
    300 / (north - south || 1e-9),
  );
  const project = ([x, y]) => [
    (360 + (x - (east + west) / 2) * scale * xRatio).toFixed(2),
    (170 - (y - (north + south) / 2) * scale).toFixed(2),
  ];
  const drawLine = (line) =>
    line.length ? "M" + line.map((p) => project(p).join(",")).join("L") : "";
  async function pointLayer(start, end) {
    // Draw every marker at twice the SVG resolution without allocating a DOM
    // element for each coordinate. Small and mixed geometries stay vector.
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 680;
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    const stamp = document.createElement("canvas");
    stamp.width = stamp.height = 20;
    const dot = stamp.getContext("2d");
    dot.arc(10, 10, 8, 0, Math.PI * 2);
    dot.fillStyle = "#245e53";
    dot.fill();
    dot.lineWidth = 4;
    dot.strokeStyle = "#146c70";
    dot.stroke();
    for (let index = start; index < end; index++) {
      if (index !== start && (index - start) % 2048 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      const [lon, lat] = series[index].points[0];
      ctx.drawImage(stamp, 355 + (lon - (east + west) / 2) * scale * xRatio,
        165 - (lat - (north + south) / 2) * scale, 10, 10);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const image = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return '<image width="720" height="340" href="' + image + '"/>';

  }
  function vector(shape) {
    if (shape.rings)
      return (
        '<path fill="#c7dcd6" fill-rule="evenodd" d="' +
        shape.rings.map((r) => drawLine(r) + "Z").join("") +
        '"/>'
      );
    if (shape.points.length === 1) {
      const [x, y] = project(shape.points[0]);
      return '<circle cx="' + x + '" cy="' + y + '" r="4" fill="#245e53"/>';
    }
    return '<path fill="none" d="' + drawLine(shape.points) + '"/>';
  }
  const layers = [];
  for (let i = 0; i < series.length;) {
    let end = i;
    while (end < series.length && series[end].points?.length === 1) end++;
    if (end - i > 2000) {
      layers.push(await pointLayer(i, end));
      i = end;
    } else {
      do { layers.push(vector(series[i++])); } while (i < end);
    }
  }
  const drawing = layers.join("");
  const coord = (value, lat) =>
    Math.abs(value).toFixed(3) +
    "°" +
    (lat ? (value < 0 ? "S" : "N") : value < 0 ? "W" : "E");
  const cx = (west + east) / 2,
    cy = (north + south) / 2;
  const title = names.find(Boolean) || ui("Geographic overview", "地理概览");
  const extent =
    coord(west, false) +
    " – " +
    coord(east, false) +
    " · " +
    coord(south, true) +
    " – " +
    coord(north, true);
  const geometry = series.some((s) => s.rings)
    ? ui("Polygon", "多边形")
    : series.some((s) => s.points.length > 1)
      ? ui("Track", "轨迹")
      : ui("Point", "地点");
  const grid = [];
  for (const x of [90, 270, 450, 630]) {
    const lon = cx + (x - 360) / (scale * xRatio);
    if (Math.abs(lon) <= 180)
      grid.push(
        '<path d="M' +
          x +
          ' 0v340"/><text x="' +
          x +
          '" y="359" text-anchor="middle">' +
          coord(lon, false) +
          "</text>",
      );
  }
  for (const y of [60, 170, 280]) {
    const lat = cy + (170 - y) / scale;
    if (Math.abs(lat) <= 90)
      grid.push(
        '<path d="M0 ' +
          y +
          'h720"/><text x="730" y="' +
          (y + 4) +
          '">' +
          coord(lat, true) +
          "</text>",
      );
  }
  return (
    '<article class="atlas"><header><h1>' +
    escape(title) +
    "</h1><p>" +
    geometry +
    " · " +
    ui(
      count + (count === 1 ? " coordinate" : " coordinates"),
      count + " 个坐标",
    ) +
    "</p></header>" +
    '<svg role="img" aria-label="' +
    ui("Coordinate map", "经纬度图") +
    '" viewBox="-12 -14 826 388"><rect width="720" height="340" rx="3" fill="#f0f5f6"/>' +
    '<g class="graticule">' +
    grid.join("") +
    '</g><g stroke="#146c70" stroke-width="2">' +
    drawing +
    "</g>" +
    '<g transform="translate(30 22)"><path d="M0 24V4m-5 8 5-9 5 9" stroke="#364a53" fill="none"/><text x="0" y="-3" text-anchor="middle">N</text></g></svg>' +
    "<footer><span>" +
    ui("Geographic extent", "经纬度范围") +
    "</span><p>" +
    extent +
    "</p></footer></article>"
  );
}

function cards(source, ext, escape) {
  const calendar = ext === "ics",
    target = calendar ? "VEVENT" : "VCARD";
  const stack = [],
    items = [];
  let current;
  for (const line of source
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")) {
    const field = /^((?:[^":]|"[^"]*")*):(.*)$/.exec(line);
    if (!field) continue;
    const key = field[1].split(";")[0].split(".").pop().toUpperCase(),
      value = field[2];
    if (key === "BEGIN") {
      stack.push(value.toUpperCase());
      if (stack.at(-1) === target) current = new Map();
    } else if (key === "END") {
      if (stack.at(-1) !== value.toUpperCase())
        throw Error("Invalid calendar or contact structure.");
      if (current && stack.at(-1) === target) {
        items.push(current);
        current = undefined;
      }
      stack.pop();
    } else if (current && stack.at(-1) === target) {
      const details = current.get(key) || [];
      const tz = /;TZID=(?:"([^"]+)"|([^;:]+))/i.exec(field[1]);
      details.push({ value, tz: tz?.[1] || tz?.[2] });
      current.set(key, details);
    }
  }
  if (stack.length || !items.length)
    throw Error(
      calendar
        ? "No complete calendar events found."
        : "No complete contacts found.",
    );
  const unquote = (value) =>
    value.replace(/\\([nN,;\\])/g, (_, ch) =>
      ch.toLowerCase() === "n" ? "\n" : ch,
    );
  const fields = calendar
    ? [
        ["DTSTART", "Starts"],
        ["DTEND", "Ends"],
        ["LOCATION", "Location"],
        ["DESCRIPTION", "Description"],
        ["RRULE", "Recurrence"],
      ]
    : [
        ["EMAIL", "Email"],
        ["TEL", "Phone"],
        ["ORG", "Organization"],
        ["TITLE", "Title"],
        ["ADR", "Address"],
        ["NOTE", "Note"],
      ];
  return groupedSections(items.map((item) => {
      const title =
        item.get(calendar ? "SUMMARY" : "FN")?.[0]?.value ||
        (calendar ? "Event" : "Contact");
      const rows = fields.flatMap(([key, label]) =>
        (item.get(key) || []).map(({ value, tz }) => {
          if (key === "DTSTART" || key === "DTEND") {
            value = value.replace(
              /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/,
              (_, y, m, d, h, min, s, z) =>
                y +
                "-" +
                m +
                "-" +
                d +
                (h
                  ? " " + h + ":" + min + (s ? ":" + s : "") + (z ? " UTC" : "")
                  : ""),
            );
            if (tz) value += " " + tz;
          }
          if (key === "ADR" || key === "ORG")
            value = value
              .split(/(?<!\\);/)
              .filter(Boolean)
              .join(", ");
          return (
            "<dt>" +
            label +
            '</dt><dd style="white-space:pre-wrap">' +
            escape(unquote(value)) +
            "</dd>"
          );
        }),
      );
      return (
        "<section><h2>" +
        escape(unquote(title)) +
        "</h2><dl>" +
        rows.join("") +
        "</dl></section>"
      );
    }), 160);
}

export function structuredPreview(ext, source, clean, escape) {
  if (ext === "ipynb") return notebook(source, clean, escape);
  if (ext === "gpx") return mapPreview(gpx(source), escape);
  if (ext === "geojson") return mapPreview(geojson(source), escape);
  if (ext === "ics" || ext === "vcf") return cards(source, ext, escape);
  throw Error("Unsupported structured file.");
}

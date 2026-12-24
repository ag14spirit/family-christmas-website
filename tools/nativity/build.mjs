/*
  Reads assets/js/nativity/art.js and writes:

    assets/js/nativity/layers.js          merged outlines, used by nativity.html
    downloads/nativity-paper.pdf          print and cut out
    downloads/nativity-cnc-laser.zip      SVG and DXF, one per sheet
    downloads/nativity-3d-print.zip       STL, one per sheet

  One board unit is 0.01 in at full size, so the wooden version is 11 x 11.5 in.
*/

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ClipperLib from "clipper-lib";
import opentype from "opentype.js";
import PDFDocument from "pdfkit";
import Module from "manifold-3d";
import { zipSync, strToU8 } from "fflate";
import { BOARD, LAYERS, PAPER_STAR } from "../../assets/js/nativity/art.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "downloads");
const require = createRequire(import.meta.url);
const FONT = require.resolve("@fontsource/marcellus/files/marcellus-latin-400-normal.woff");
const STAMP = new Date("2026-12-24T12:00:00Z"); // fixed, so rebuilds don't churn

/* ---------- polygon work ---------- */

const C = ClipperLib;
const S = 1000;
const NZ = C.PolyFillType.pftNonZero;
const toInt = (loop) => loop.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
const fromInt = (loop) => loop.map(({ X, Y }) => [+(X / S).toFixed(1), +(Y / S).toFixed(1)]);

function wind(loop, positive) {
  if (C.Clipper.Orientation(loop) !== positive) loop.reverse();
  return loop;
}

function combine(type, a, b = []) {
  const c = new C.Clipper();
  c.StrictlySimple = true;
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(type, out, NZ, NZ);
  return out;
}
const union = (a, b) => combine(C.ClipType.ctUnion, a, b);
const intersect = (a, b) => combine(C.ClipType.ctIntersection, a, b);
const subtract = (a, b) => combine(C.ClipType.ctDifference, a, b);

function offset(paths, r) {
  const o = new C.ClipperOffset(2, 0.03 * S);
  o.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  o.Execute(out, r * S);
  return out;
}

// Drop anything thinner than 2r, but leave honest corners sharp.
const dropThin = (p, r) => intersect(p, offset(offset(p, -r), r * 1.6));
// Fill any gap narrower than 2r and round inside corners to radius r, which is
// exactly what a round cutter of that radius leaves behind.
const cutterSafe = (p, r) => offset(offset(p, r), -r);

const area = (paths) => paths.reduce((sum, p) => sum + C.Clipper.Area(p), 0) / (S * S);

// Paths to [{ outer, holes }]
function pieces(paths) {
  const c = new C.Clipper();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, NZ, NZ);
  return C.JS.PolyTreeToExPolygons(tree).map(({ outer, holes }) => ({ outer, holes }));
}

// Remove points that carry no shape, so machines get smooth, light paths.
function simplify(loop, tolerance) {
  const n = loop.length;
  let far = 0, best = -1;
  loop.forEach((p, i) => {
    const d = Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]);
    if (d > best) [best, far] = [d, i];
  });
  const keep = new Set([0, far]);
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = loop[a], [bx, by] = loop[b % n];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = loop[i];
      const d = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at > 0) {
      keep.add(at);
      stack.push([a, at], [at, b]);
    }
  }
  return loop.filter((_, i) => keep.has(i));
}

function clipLines(lines, paths) {
  const out = [];
  for (const { pts, w } of lines) {
    const c = new C.Clipper();
    c.AddPath(toInt(pts), C.PolyType.ptSubject, false);
    c.AddPaths(paths, C.PolyType.ptClip, true);
    const tree = new C.PolyTree();
    c.Execute(C.ClipType.ctIntersection, tree, NZ, NZ);
    for (const p of C.Clipper.OpenPathsFromPolyTree(tree)) {
      const loop = fromInt(p);
      const length = loop.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - loop[i - 1][0], q[1] - loop[i - 1][1]) : 0), 0);
      if (length > 8) out.push({ pts: loop, w: +w.toFixed(1) });
    }
  }
  return out;
}

/* ---------- lettering as outlines ---------- */

const fontFile = fs.readFileSync(FONT);
const font = opentype.parse(fontFile.buffer.slice(fontFile.byteOffset, fontFile.byteOffset + fontFile.byteLength));

function lettering(text) {
  const size = 46, track = 5, scale = size / font.unitsPerEm;
  const glyphs = [...text].map((ch) => font.charToGlyph(ch));
  const step = (g, i) =>
    g.advanceWidth * scale + track + (glyphs[i + 1] ? font.getKerningValue(g, glyphs[i + 1]) * scale : 0);
  let x = BOARD.w / 2 - (glyphs.reduce((s, g, i) => s + step(g, i), 0) - track) / 2;
  const loops = [];
  glyphs.forEach((g, i) => {
    let cur = [];
    // Contours may or may not end with a close command, so close on any break.
    const flush = () => {
      if (cur.length > 2) loops.push(cur);
      cur = [];
    };
    for (const c of g.getPath(x, 1108, size).commands) {
      const [px, py] = cur[cur.length - 1] ?? [];
      const n = 8;
      if (c.type === "M") {
        flush();
        cur = [[c.x, c.y]];
      }
      else if (c.type === "L") cur.push([c.x, c.y]);
      else if (c.type === "Z") flush();
      else for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        cur.push(c.type === "Q"
          ? [u * u * px + 2 * u * t * c.x1 + t * t * c.x, u * u * py + 2 * u * t * c.y1 + t * t * c.y]
          : [u ** 3 * px + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x,
             u ** 3 * py + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y]);
      }
    }
    flush();
    x += step(g, i);
  });
  if (!loops.length) throw new Error("The lettering came out empty");
  return pieces(combine(C.ClipType.ctUnion, loops.map(toInt)))
    .map(({ outer, holes }) => ({ outer: fromInt(outer), holes: holes.map(fromInt) }));
}

/* ---------- merge each sheet ---------- */

function merge(layer) {
  let all = [];
  for (const { outer, holes } of layer.cuts) {
    const solid = [wind(toInt(outer), true)];
    const shape = holes.length ? subtract(solid, holes.map((h) => wind(toInt(h), true))) : solid;
    all = union(all, shape);
  }
  return all;
}

function finish(paths, name, tolerance) {
  const found = pieces(paths);
  const big = found.filter((p) => area([p.outer]) > 60);
  if (big.length !== 1) throw new Error(`${name}: ${big.length} separate pieces; every part must touch its sheet`);
  return {
    outer: simplify(fromInt(big[0].outer), tolerance),
    holes: big[0].holes.filter((h) => Math.abs(area([h])) > 40).map((h) => simplify(fromInt(h), tolerance)),
  };
}

const CUTTER = 3.2; // radius: a 1/16 in bit at full size, with a little room
const raw = LAYERS.map(merge);

const wood = LAYERS.map((layer, i) => {
  const paths = cutterSafe(dropThin(raw[i], 4), CUTTER);
  return {
    name: layer.name,
    wood: layer.wood,
    grain: layer.grain,
    cuts: [finish(paths, layer.name, 0.12)],
    grooves: clipLines(layer.grooves, offset(paths, -3))
      .map((g) => ({ ...g, pts: g.pts.length > 2 ? simplify([...g.pts], 0.12) : g.pts })),
    inscription: layer.inscription ? lettering(layer.inscription) : [],
  };
});

// Paper: bolder shapes, wider rims, and no openings too fiddly for scissors.
const arch = (inset) => {
  const r = 550 - inset, pts = [];
  for (let i = 0; i <= 96; i++) {
    const a = Math.PI + (i / 96) * Math.PI;
    pts.push([550 + Math.cos(a) * r, 550 + Math.sin(a) * r]);
  }
  return pts;
};
const board = raw[0];
const RIM = { 6: 54, 7: 42 };
const paper = LAYERS.map((layer, i) => {
  let paths = raw[i];
  if (RIM[i]) {
    const opening = [wind(toInt([...arch(RIM[i]), [1100 - RIM[i], 1150], [RIM[i], 1150]]), true)];
    paths = union(paths, subtract(board, opening));
  }
  paths = i === 1
    ? cutterSafe(subtract(board, [wind(toInt(PAPER_STAR), true)]), 3)
    : cutterSafe(dropThin(intersect(offset(paths, 3), board), 6), 6);
  const shape = finish(paths, `${layer.name} (paper)`, 0.15);
  const small = shape.holes.filter((h) => Math.abs(area([toInt(h)])) <= 1500 && Math.abs(area([toInt(h)])) > 150 && i !== 3);
  shape.holes = shape.holes.filter((h) => Math.abs(area([toInt(h)])) > 1500);
  // Little stars and windows become shapes to color in.
  const drawn = [1, 2, 5].includes(i)
    ? wood[i].cuts[0].holes.filter((h) => Math.abs(area([toInt(h)])) < 1500)
    : small;
  return { ...wood[i], cuts: [shape], drawn };
});

/* ---------- spacer ring for lights ---------- */

// The same ring goes behind sheet 2 and behind sheet 3. A light strip sticks to
// its inside wall, and the cord leaves through a gap low on the right side.
const WALL = 40, GAP = [1015, 1061];
const spacer = (() => {
  const hollow = offset(board, -WALL);
  // Room for a strip and its glue, plus a margin for looking in from the side.
  const strip = subtract(hollow, offset(hollow, -40));
  for (const i of [1, 2])
    if (area(subtract(strip, raw[i])) > 1) throw new Error(`Lights would show around ${LAYERS[i].name}`);
  // Soft inside corners, so a strip can follow them.
  const ring = subtract(cutterSafe(subtract(board, hollow), 25),
    [wind(toInt([[1000, GAP[0]], [1110, GAP[0]], [1110, GAP[1]], [1000, GAP[1]]]), true)]);
  return { name: "Spacer ring for lights", cuts: [finish(ring, "Spacer ring", 0.12)], grooves: [], inscription: [] };
})();
const stripUnits = offset(board, -WALL)[0].reduce((s, p, i, l) => {
  const q = l[(i + 1) % l.length];
  return s + Math.hypot(q.X - p.X, q.Y - p.Y) / S;
}, 0) - (GAP[1] - GAP[0]);

/* ---------- writers ---------- */

const d = (loop, close = true) => "M" + loop.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join("L") + (close ? "Z" : "");
const shapePath = ({ outer, holes }) => [outer, ...holes].map((l) => d(l)).join("");
const slug = (layer, i) => `${i + 1}-${layer.name.toLowerCase().replaceAll(" ", "-")}`;

function svg(layer) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="11in" height="11.5in" viewBox="0 0 ${BOARD.w} ${BOARD.h}">
  <title>${layer.name}</title>
  <g id="CUT" fill="none" stroke="#ff0000" stroke-width="0.5">
    <path d="${layer.cuts.map(shapePath).join("")}"/>
  </g>
${layer.grooves.length ? `  <g id="ENGRAVE" fill="none" stroke="#0000ff" stroke-width="0.5">
    ${layer.grooves.map((g) => `<path d="${d(g.pts, false)}"/>`).join("\n    ")}
  </g>\n` : ""}${layer.inscription.length ? `  <g id="LETTERING" fill="#000000" fill-rule="evenodd">
    <path d="${layer.inscription.map(shapePath).join("")}"/>
  </g>\n` : ""}</svg>
`;
}

// Plain R12 polylines, in millimeters: the dialect old and new CAM tools share.
function dxf(layer) {
  const MM = 0.254;
  const out = [];
  const put = (...pairs) => { for (let i = 0; i < pairs.length; i += 2) out.push(String(pairs[i]), String(pairs[i + 1])); };
  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4,
    9, "$EXTMIN", 10, 0, 20, 0, 9, "$EXTMAX", 10, 279.4, 20, 292.1, 0, "ENDSEC");
  put(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LTYPE", 70, 1,
    0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0, 0, "ENDTAB",
    0, "TABLE", 2, "LAYER", 70, 3);
  for (const [name, color] of [["CUT", 1], ["ENGRAVE", 5], ["LETTERING", 7]])
    put(0, "LAYER", 2, name, 70, 0, 62, color, 6, "CONTINUOUS");
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  const line = (pts, name, closed) => {
    put(0, "POLYLINE", 8, name, 66, 1, 10, 0, 20, 0, 30, 0, 70, closed ? 1 : 0);
    for (const [x, y] of pts)
      put(0, "VERTEX", 8, name, 10, (x * MM).toFixed(4), 20, ((BOARD.h - y) * MM).toFixed(4), 30, 0);
    put(0, "SEQEND", 8, name);
  };
  for (const c of layer.cuts) [c.outer, ...c.holes].forEach((l) => line(l, "CUT", true));
  for (const g of layer.grooves) line(g.pts, "ENGRAVE", false);
  for (const c of layer.inscription) [c.outer, ...c.holes].forEach((l) => line(l, "LETTERING", true));
  put(0, "ENDSEC", 0, "EOF");
  return out.join("\r\n") + "\r\n";
}

const manifold = await Module();
manifold.setup();

// 200 mm tall sheets, 3 mm thick, with lines and letters sunk 0.8 mm.
function stl(layer, THICK = 3) {
  const MM = 200 / BOARD.h, SINK = 0.8;
  // Turning y the right way up reverses each loop, so reverse it back.
  const flat = (loop) => loop.map(([x, y]) => [x * MM, (BOARD.h - y) * MM]).reverse();
  const section = (loops) => new manifold.CrossSection(loops, "Positive");
  const all = (c) => c.flatMap(({ outer, holes }) => [outer, ...holes].map(flat));
  let solid = section(all(layer.cuts)).extrude(THICK);

  // Grooves at least 1 mm wide, so a 0.4 mm nozzle can leave them open.
  const o = new C.ClipperOffset(2, 0.05 * S);
  let sunk = [];
  for (const g of layer.grooves) {
    o.Clear();
    o.AddPath(toInt(g.pts), C.JoinType.jtRound, C.EndType.etOpenRound);
    const wide = new C.Paths();
    o.Execute(wide, (Math.max(g.w, 1.05 / MM) / 2) * S);
    sunk = union(sunk, wide);
  }
  // The font's thin strokes need the same help.
  for (const c of layer.inscription)
    sunk = union(sunk, offset([c.outer, ...c.holes].map(toInt).map((l, i) => wind(l, i === 0)), 1.1));
  if (sunk.length) {
    // Leave a printable wall beside every edge, and no two grooves that only
    // just touch: either would make a wall with no thickness.
    const sheet = layer.cuts.flatMap((c) => [wind(toInt(c.outer), true), ...c.holes.map((h) => wind(toInt(h), false))]);
    sunk = dropThin(intersect(cutterSafe(sunk, 1.5), offset(sheet, -4.5)), 1);
    const cutter = section(sunk.map(fromInt).map(flat)).extrude(SINK + 1).translate([0, 0, THICK - SINK]);
    solid = solid.subtract(cutter);
  }
  // Merge specks too small to survive the STL format's rounding.
  solid = solid.simplify(0.005);
  const status = solid.status();
  if (status !== "NoError" || solid.isEmpty()) throw new Error(`${layer.name}: bad solid (${status})`);
  if (solid.decompose().length !== 1) throw new Error(`${layer.name}: solid fell apart`);

  const { vertProperties: v, numProp, triVerts: t } = solid.getMesh();
  const buf = Buffer.alloc(84 + (t.length / 3) * 50);
  buf.write(`nativity ${layer.name}`, 0);
  buf.writeUInt32LE(t.length / 3, 80);
  for (let i = 0, at = 84; i < t.length; i += 3, at += 50) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((a) => v[t[i + k] * numProp + a]));
    const u = p[1].map((x, a) => x - p[0][a]), w = p[2].map((x, a) => x - p[0][a]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1;
    [...n.map((x) => x / len), ...p.flat()].forEach((x, k) => buf.writeFloatLE(x, at + k * 4));
  }
  return buf;
}

const PAPER_COLORS = ["yellow", "cream or light blue", "tan", "light brown", "brown", "white", "dark brown", "black or dark green"];

function pdf(file) {
  const doc = new PDFDocument({
    size: "LETTER", margin: 0, autoFirstPage: false, lang: "en-US", displayTitle: true,
    info: { Title: "A Nativity in Eight Layers: print and cut", Author: "McKenna Family", CreationDate: STAMP, ModDate: STAMP },
  });
  const stream = fs.createWriteStream(file);
  doc.pipe(stream);
  doc.registerFont("m", FONT);
  const PW = 612, PH = 792, W = 527; // 186 mm wide: clear of the margins on Letter and A4

  doc.addPage();
  doc.font("m").fillColor("#222").fontSize(28).text("A Nativity in Eight Layers", 60, 54);
  doc.fontSize(14).text("Print it, cut it out, and stack it up.", 60, 92);
  doc.image(path.join(ROOT, "tools/nativity/cover.jpg"), 60, 126, { width: 250 });
  doc.fontSize(14).text("You need", 334, 126);
  doc.fontSize(12).text(
    ["Heavy paper or card stock", "Scissors", "A craft knife, for a grown-up", "Glue stick, or foam tape for more depth", "Crayons, if you like"].join("\n"),
    334, 150, { width: 220, lineGap: 5 });
  const steps = [
    "Print pages 2 to 9. Any scale works, as long as every page uses the same one.",
    "Color the pieces now, while they are flat. Or print each layer on colored paper. A color is suggested on every page.",
    "Cut around the heavy outside line.",
    "Cut away the gray parts and keep the white. A grown-up can start each gray part with the craft knife, then scissors can finish it. Layer 1 has no gray parts.",
    "Start with layer 1 face up. Glue layer 2 on top, then layer 3, and keep going to layer 8. Line up the outside edges each time.",
    "For a deeper scene, use foam tape or small squares of cardboard between the layers in place of glue.",
  ];
  let y = 412;
  steps.forEach((s, i) => {
    doc.fontSize(16).text(`${i + 1}`, 60, y - 2);
    doc.fontSize(12.5).text(s, 84, y, { width: 468, lineGap: 3 });
    y = doc.y + 9;
  });
  doc.fontSize(12).text("Easiest layers to cut: 1, 2 and 3. Trickiest: 5, 6 and 7. The thin lines are for drawing, not cutting.", 60, y + 8, { width: 492 });

  paper.forEach((layer, i) => {
    doc.addPage();
    const k = W / BOARD.w, left = (PW - W) / 2, top = 92;
    doc.font("m").fillColor("#222").fontSize(18).text(`Layer ${i + 1} of 8: ${layer.name}`, left, 40);
    doc.fontSize(11.5).text(
      `${layer.cuts[0].holes.length ? "Cut away the gray. Keep the white." : "Cut around the outside line only."} Paper color idea: ${PAPER_COLORS[i]}.`,
      left, 64);
    doc.save().translate(left, top).scale(k);
    for (const h of layer.cuts[0].holes) doc.path(d(h)).fill("#d4d4d4");
    doc.lineJoin("round").lineCap("round");
    doc.strokeColor("#777").lineWidth(2);
    for (const g of layer.grooves) doc.path(d(g.pts, false)).stroke();
    for (const h of layer.drawn) doc.path(d(h)).stroke();
    for (const c of layer.inscription) doc.path(shapePath(c)).lineWidth(1).stroke();
    doc.strokeColor("#111").lineWidth(3.2);
    doc.path(shapePath(layer.cuts[0])).stroke();
    doc.restore();
    doc.fontSize(10).fillColor("#444").text("mckennafam.com/nativity", left, PH - 62, { lineBreak: false });
  });
  doc.end();
  return new Promise((done) => stream.on("finish", done));
}

/* ---------- write everything ---------- */

const CNC_NOTES = `A NATIVITY IN EIGHT LAYERS: CNC AND LASER FILES

Finished size: 11 x 11.5 in (279.4 x 292.1 mm). Each sheet fits 12 x 12 in stock.
Eight sheets, numbered back to front. 1/8 in stock gives a 1 in deep piece; 1/4 in gives 2 in.

SVG files are sized in inches. DXF files are R12, in millimeters.
Each file holds one sheet. Pick whichever format your software prefers.

  CUT        red    closed lines. Cut all the way through.
  ENGRAVE    blue   open center lines. V-carve or score, about 1/32 in (0.8 mm) deep.
  LETTERING  black  closed outlines on sheet 8. V-carve, pocket, or laser engrave.

CNC
  - The lines are the finished edge. Cut outside the outer line and inside the
    openings, with your own tool compensation.
  - Inside corners and gaps suit a 1/16 in (1.6 mm) bit at full size.
    For a 1/8 in bit, scale every sheet to 200 percent.
  - Use tabs or tape to hold the waste in the openings.
  - The narrowest parts are about 5/64 in (2 mm). Plywood holds up better there than solid wood.

LASER
  - Allow for kerf if you want exact edges. Nothing here interlocks, so it is optional.

ASSEMBLY
  - Every sheet has the same outside shape. Glue them in order, lining up the edges.
  - The picture on the website uses maple, ash, oak, cherry, beech, maple, walnut, dark walnut.

LIGHTS (OPTIONAL)
  - The spacer ring makes room for LED strips. See LIGHTS.txt.

These files have been checked by software but not yet test cut. Try sheet 7 in
scrap first: it has the smallest details.
`;

const PRINT_NOTES = `A NATIVITY IN EIGHT LAYERS: 3D PRINTING FILES

Eight STL files in millimeters, numbered back to front.
Each sheet is 191.3 x 200 x 3 mm and lies flat. The finished stack is 24 mm deep.

  - No supports needed. Print face up, as the files are oriented.
  - 0.4 mm nozzle, 0.2 mm layers is a good start.
  - Fits a bed of 200 x 200 mm or more, if the whole bed is printable. Scale all
    eight by the same amount for a smaller one, but not much below 80 percent.
  - Lines and letters are sunk 0.8 mm. For contrasting letters on sheet 8,
    change filament at 2.2 mm: the lower color shows through.
  - Wood-filled filament in a few shades looks closest to the website.
  - Glue the sheets in order, lining up the outside edges.
  - Optional lights: the spacer ring makes room for LED strips. See LIGHTS.txt.

These files have been checked by software but not yet test printed. Sheet 7 has
the smallest details, so try that one first.
`;

const both = (mm) => `${(mm / 304.8).toFixed(1)} ft (${(mm / 1000).toFixed(2)} m)`;

const lights = ({ make, strip, depth, extra }) => `LIGHTING THE NATIVITY FROM BEHIND

Two hollow spaces hold the light: one makes the star shine, the other makes the
sky glow behind Bethlehem. The spacer ring creates both. The sheets in front
hide the ring and the lights.

YOU NEED
${make}
  - Warm white LED strip, 2700K to 3000K, 5 V with a USB plug, 8 to 10 mm wide.
    One run around a ring takes about ${both(strip)}, so ${both(strip * 2)} for both.
    You can use two strips, or one strip that leaves the first gap and enters the
    second. Cut strips only at their marked cut lines.
  - Glue, and double-sided tape for sheet 1.

THE STACK, SEEN FROM ABOVE

  back    1  Backing
          =  SPACER A   lights inside: the star shines
          2  Star
          =  SPACER B   lights inside: the sky glows
          3  Bethlehem
          4  Hills
          5  Stable
          6  Holy Family
          7  Shepherds and Kings
  front   8  Frame

Finished depth: ${depth}

STEPS
  1. Plug in the strip and check that all of it lights up.
  2. Glue sheets 3 to 8 together in order. Let the glue dry.
  3. Glue spacer B to the back of sheet 3, lining up the outside edges. Seen from
     the front, the cord gap is low on the right.
  4. Stick the strip to the inside wall of spacer B. Start at the gap, go all the
     way around, and lay the cord in the gap. Face the lights toward the middle.
  5. Plug it in again, look from the front, and fix any dark spots now. Unplug it.
  6. Glue sheet 2 to the back of spacer B.
  7. Glue spacer A to the back of sheet 2, with its gap in the same place. Add
     its strip the same way.
  8. Tape sheet 1 on last. Tape lets you open the back if a light fails there.

TIPS
  - Light needs pale surfaces to bounce off. Keep the fronts of sheets 1 and 2 and
    the insides of the spacers light wood, white, or cream.
  - If you see separate dots of light, turn the strip to face the back sheet, or
    lay a strip of baking parchment or frosted film loosely over it.
  - Want only one light? Use spacer B alone. The sky will glow but the star won't.

SAFETY
  - Use low-voltage LED strips only. Never use candles or string lights that
    plug straight into a wall outlet.
  - Don't run a strip while it is wound on its reel, and don't cover the cord gap.
${extra}  - Run it for an hour while you watch, and feel the back. It should be no more
    than slightly warm. Unplug it when nobody is home.

This spacer and these steps have not been test built yet. Lay everything out dry
before you glue.
`;

const CNC_LIGHTS = lights({
  make: `  - Spacer rings, stacked until each space is 1/2 in deep:
      1/8 in stock: cut 8 rings, 4 for each space
      1/4 in stock: cut 4 rings, 2 for each space
    The file is spacer-ring-for-lights, in the svg and dxf folders.`,
  strip: stripUnits * 0.254,
  depth: "2 in with 1/8 in stock, 3 in with 1/4 in stock.",
  extra: "",
});
const PRINT_LIGHTS = lights({
  make: `  - Two spacer rings. Print spacer-ring-for-lights.stl twice. Each is 12 mm tall.
    White filament works best.`,
  strip: stripUnits * (200 / BOARD.h),
  depth: "48 mm.",
  extra: `  - PLA starts to soften near 60 C (140 F). Choose a low-power strip, or print
    the spacers in PETG.
`,
});

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(ROOT, "assets/js/nativity/layers.js"),
  `/* Made by tools/nativity/build.mjs from art.js. Edit art.js, not this file. */\n` +
  `export const BOARD = ${JSON.stringify(BOARD)};\nexport const LAYERS = [\n${wood.map((l) => JSON.stringify(l)).join(",\n")}\n];\n`);

const zip = (name, files) => fs.writeFileSync(path.join(OUT, name),
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : new Uint8Array(v)])),
    { level: 9, mtime: STAMP }));

const cnc = { "nativity-cnc-laser/READ ME.txt": CNC_NOTES.replaceAll("\n", "\r\n") };
const print = { "nativity-3d-print/READ ME.txt": PRINT_NOTES.replaceAll("\n", "\r\n") };
wood.forEach((layer, i) => {
  cnc[`nativity-cnc-laser/svg/${slug(layer, i)}.svg`] = svg(layer);
  cnc[`nativity-cnc-laser/dxf/${slug(layer, i)}.dxf`] = dxf(layer);
  print[`nativity-3d-print/${slug(layer, i)}.stl`] = stl(layer);
});
cnc["nativity-cnc-laser/LIGHTS.txt"] = CNC_LIGHTS.replaceAll("\n", "\r\n");
cnc["nativity-cnc-laser/svg/spacer-ring-for-lights.svg"] = svg(spacer);
cnc["nativity-cnc-laser/dxf/spacer-ring-for-lights.dxf"] = dxf(spacer);
print["nativity-3d-print/LIGHTS.txt"] = PRINT_LIGHTS.replaceAll("\n", "\r\n");
print["nativity-3d-print/spacer-ring-for-lights.stl"] = stl(spacer, 12);
zip("nativity-cnc-laser.zip", cnc);
zip("nativity-3d-print.zip", print);
await pdf(path.join(OUT, "nativity-paper.pdf"));

wood.forEach((l, i) => {
  const before = area(raw[i]);
  const after = area(pieces(l.cuts.flatMap((c) => [wind(toInt(c.outer), true), ...c.holes.map((h) => wind(toInt(h), false))])).flatMap((p) => [p.outer, ...p.holes]));
  console.log(`${i + 1} ${l.name}: ${LAYERS[i].cuts.length} shapes -> 1 piece, ${l.cuts[0].holes.length} openings (paper ${paper[i].cuts[0].holes.length}), ` +
    `${[l.cuts[0].outer, ...l.cuts[0].holes].flat().length} points, area ${((after / before - 1) * 100).toFixed(2)}%`);
});
for (const f of fs.readdirSync(OUT)) console.log(f, (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + " KB");

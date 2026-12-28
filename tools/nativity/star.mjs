/*
  Draws downloads/star-paper.pdf: a star of Bethlehem that gets its shape from
  creases alone. One big star and two small ones, with nothing to glue.

      npm install
      npm run star

  All sizes are millimeters on a Letter page. Every fold is one straight line
  through the middle, so the points can be any length: change REACH or NOTCH
  and the pattern and the picture follow. The build folds the star in 3D and
  stops if the paper would have to stretch.
*/
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { AUTHOR } from "./brand.mjs";

const require = createRequire(import.meta.url);
const FONT = require.resolve("@fontsource/marcellus/files/marcellus-latin-400-normal.woff");
const OUT = path.resolve(import.meta.dirname, "../../downloads/star-paper.pdf");
const STAMP = new Date("2024-12-25T12:00:00Z"); // fixed, so rebuilding changes nothing

/* ---------- The star ---------- */

// How far each point reaches, clockwise from the top. The long one is the tail.
const REACH = [78, 36, 62, 36, 120, 36, 62, 36];
const NOTCH = 23; // from the middle to the inner corners
const STEP = Math.PI / 8;

// Points and inner corners in turn, as [distance, angle]. Even ones are points.
const rays = Array.from({ length: 16 }, (_, i) => [i % 2 ? NOTCH : REACH[i / 2], i * STEP]);
const flat = ([r, a]) => [r * Math.sin(a), -r * Math.cos(a)];

/* ---------- Fold it up and check it ---------- */

// The middle comes toward you and everything slopes away from it, the inner
// corners more steeply than the points. Paper doesn't stretch, so the slope of
// the inner corners sets the slope of the points.
const DEEP = 0.62; // slope of the inner corners, in radians
const SHALLOW = (() => {
  // Solve cos(STEP) = cos a cos b cos(STEP) + sin a sin b for the smaller b.
  const p = Math.cos(DEEP) * Math.cos(STEP), q = Math.sin(DEEP);
  return Math.atan2(q, p) - Math.acos(Math.cos(STEP) / Math.hypot(p, q));
})();
const folded = rays.map(([r, a], i) => {
  const s = i % 2 ? DEEP : SHALLOW;
  return [r * Math.cos(s) * Math.sin(a), -r * Math.cos(s) * Math.cos(a), -r * Math.sin(s)];
});

{
  const check = (ok, why) => { if (!ok) throw new Error(`The star won't fold: ${why}`); };
  const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  check(SHALLOW > 0 && SHALLOW < DEEP, "the points don't stand out from the inner corners");
  rays.forEach((ray, i) => {
    const j = (i + 1) % 16;
    check(Math.abs(gap(flat(ray), flat(rays[j])) - gap(folded[i], folded[j])) < 1e-9, "an edge changes length");
  });
  // Opposite rays share a fold, so each one must be the same kind of ray.
  check(rays.length % 4 === 0, "a fold changes direction in the middle");
  check(Math.min(...REACH) * Math.cos(STEP) > NOTCH, "a point is shorter than the inner corners");
}

/* ---------- Drawing ---------- */

const MM = 72 / 25.4;
const doc = new PDFDocument({
  size: "LETTER", margin: 0, lang: "en-US", displayTitle: true,
  info: { Title: "A Star to Cut and Fold", Author: AUTHOR, CreationDate: STAMP, ModDate: STAMP },
});
const stream = fs.createWriteStream(OUT);
doc.pipe(stream);
doc.registerFont("m", FONT);
doc.font("m").scale(MM).lineJoin("round").lineCap("round");

const poly = (pts) => "M" + pts.map((p) => p.map((v) => v.toFixed(3)).join(" ")).join("L") + "Z";
const words = (s, x, y, size, color = "#222", opts = { lineBreak: false }) =>
  doc.fillColor(color).fontSize(size).text(s, x, y, opts);

// Dashes fold back, dots fold forward.
function crease(a, b, back) {
  doc.save();
  if (back) doc.lineCap("butt").dash(3.4, { space: 1.6 }).lineWidth(0.4);
  else doc.lineCap("round").dash(0.01, { space: 1.5 }).lineWidth(0.6);
  doc.moveTo(...a).lineTo(...b).strokeColor("#333").stroke();
  doc.restore();
}

function drawStar(cx, cy, k) {
  const pts = rays.map((ray) => flat(ray).map((v) => v * k));
  doc.save().translate(cx, cy);
  // Shade one side of every point, like a compass rose.
  for (let i = 0; i < 16; i += 2) doc.path(poly([[0, 0], pts[i], pts[i + 1]])).fill("#ececec");
  for (let i = 0; i < 8; i++) crease(pts[i], pts[i + 8], i % 2 === 0);
  doc.path(poly(pts)).lineWidth(0.7).strokeColor("#111").stroke();
  doc.restore();
}

// The finished star, drawn from the folded pattern and lit from the upper left.
function drawPicture(cx, cy, k) {
  const turn = 0.42, tilt = 0.12;
  const see = ([x, y, z]) => {
    const u = x * Math.cos(turn) + z * Math.sin(turn), d = -x * Math.sin(turn) + z * Math.cos(turn);
    return [u, y * Math.cos(tilt) + d * Math.sin(tilt), -y * Math.sin(tilt) + d * Math.cos(tilt)];
  };
  const tips = folded.map(see);
  const light = [-0.55, -0.6, 0.58];
  const facets = tips.map((a, i) => {
    const b = tips[(i + 1) % 16];
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const len = Math.hypot(...n);
    n = n.map((v) => v / len);
    if (n[2] < 0) throw new Error("The picture shows the back of a facet");
    const lit = Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
    return { a, b, lit, depth: a[2] + b[2] };
  });
  doc.save().translate(cx, cy).scale(k);
  for (const { a, b, lit } of facets.sort((p, q) => p.depth - q.depth)) {
    const mix = (lo, hi) => Math.round(lo + (hi - lo) * lit);
    doc.path(poly([[0, 0], a.slice(0, 2), b.slice(0, 2)])).lineWidth(0.5)
      .fillAndStroke([mix(150, 255), mix(98, 222), mix(22, 120)], "#7a5a1c");
  }
  doc.restore();
}

/* ---------- The page: 215.9 x 279.4, kept 10 mm in from the edges ---------- */

words("A Star to Cut and Fold", 10, 10, 8.4);
words("“When they saw the star, they were overjoyed.” Matthew 2:10 (NIV)", 10, 21, 4.6, "#555");

const CX = 72, CY = 118;
drawStar(CX, CY, 1);
drawStar(CX - 35, CY + 66, 0.42);
drawStar(CX + 35, CY + 66, 0.42);
drawPicture(173, 66, 0.4);

const RX = 142, RW = 205.9 - RX;
let y = 126;
words("You need paper, scissors and crayons. No glue.", RX, y, 4.6, "#555", { width: RW, lineGap: 0.5 });
y = doc.y + 4;
const steps = [
  ["Color the stars and cut them out."],
  ["Fold on each dashed line with the printing outside. Crease it hard and open it.", true],
  ["Fold on each dotted line with the printing inside. Crease it and open it.", false],
  ["Pinch each point along its dashed line. Push in the corners between, and the middle pops up."],
  ["To hang it, tape a thread to the back."],
];
steps.forEach(([s, back], i) => {
  words(`${i + 1}`, RX, y - 0.8, 6);
  if (back !== undefined) {
    crease([RX + 7, y + 2.6], [RX + 35, y + 2.6], back);
    y += 6;
  }
  words(s, RX + 7, y, 4.6, "#222", { width: RW - 7, lineGap: 0.5 });
  y = doc.y + 3;
});
if (y > 269) throw new Error("The steps run off the page.");

doc.end();
await new Promise((done) => stream.on("finish", done));
console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);

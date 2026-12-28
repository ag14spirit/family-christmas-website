/*
  Draws downloads/manger-paper.pdf: a one-page manger to cut, fold and glue.

      npm install
      npm run manger

  All sizes are millimeters on a Letter page turned sideways. Change the
  numbers in "The trough" and the pattern, the legs and the little picture of
  the finished manger follow. The pattern is folded up in 3D before anything is
  written, and the build stops if the pieces would not meet.
*/
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { AUTHOR } from "./brand.mjs";

const require = createRequire(import.meta.url);
const FONT = require.resolve("@fontsource/marcellus/files/marcellus-latin-400-normal.woff");
const OUT = path.resolve(import.meta.dirname, "../../downloads/manger-paper.pdf");
const STAMP = new Date("2025-12-25T12:00:00Z"); // fixed, so rebuilding changes nothing

/* ---------- The trough ---------- */

const L = 86;       // length
const B = 34;       // width of the bottom
const T = 68;       // width across the top
const H = 34;       // depth
const TAB = 11;     // glue tabs
const FLARE = (T - B) / 2;
const S = Math.hypot(H, FLARE); // height of a side, measured along its slope

// The pattern lies flat with its middle at 0,0. x runs along the trough.
const x0 = L / 2, y0 = B / 2;
const flip = (pts, sx, sy) => pts.map(([x, y]) => [x * sx, y * sy]);
const base = [[-x0, -y0], [x0, -y0], [x0, y0], [-x0, y0]];
const side = [[-x0, y0], [x0, y0], [x0, y0 + S], [-x0, y0 + S]];
const end = [[x0, -y0], [x0, y0], [x0 + H, T / 2], [x0 + H, -T / 2]];
const tab = [[x0, y0], [x0 + TAB, y0 + TAB], [x0 + TAB, y0 + S - 8], [x0, y0 + S]];

// One quarter of the outside edge, from the rim of the end to the rim of the side.
const quarter = [[x0 + H, T / 2], [x0, y0], [x0 + TAB, y0 + TAB], [x0 + TAB, y0 + S - 8], [x0, y0 + S]];
const trough = [
  ...quarter,
  ...flip(quarter, -1, 1).reverse(),
  ...flip(quarter, -1, -1),
  ...flip(quarter, 1, -1).reverse(),
];

/* ---------- The legs, a panel glued over each end ---------- */

// Flat paper legs buckle under the trough's own weight. Here both long edges
// fold out, so each leg is an angle, stiff from the rim to the floor. The folds
// must stay straight, upright and unbroken where they pass the trough's bottom.
const ABOVE = 4, BELOW = 27;                // past the rim, and under the trough
const REACH = 18, HALF = 7;                 // lean of each X board, and half its width
const EDGE = 9;                             // the folded edges
const LEG_H = ABOVE + H + BELOW;
const at = (t) => -ABOVE + t * LEG_H;       // y, measured down from the rim
const near = (REACH - HALF) / (2 * REACH);  // where the boards' inner edges cross
const PANEL = REACH + HALF, W = PANEL + EDGE;
const panel = [
  [-PANEL, at(0)], [HALF - REACH, at(0)], [0, at(near)], [REACH - HALF, at(0)], [PANEL, at(0)],
  [PANEL, at(1)], [REACH - HALF, at(1)], [0, at(1 - near)], [HALF - REACH, at(1)], [-PANEL, at(1)],
];
const edge = [[PANEL, at(0)], [W, at(0) + 5], [W, at(1)], [PANEL, at(1)]];
const gap = [[PANEL, at(0)], [HALF, at(0.5)], [PANEL, at(1)]]; // beside the X
const legs = [
  ...panel.slice(1, 4), ...edge, ...panel.slice(6, 9),
  ...flip(edge, -1, 1).reverse(),
];

/* ---------- The baby: fold the blanket over the front ---------- */

const K = 0.88;
const FOLD = 11 * K, FOLD_X = [13 * K, 47 * K], TIP = 20 * K;
const baby = `M${13 * K} ${-FOLD} L${20 * K} ${-FOLD - TIP + 2} Q${22 * K} ${-FOLD - TIP} ${25 * K} ${-FOLD - TIP}
  L${34 * K} ${-FOLD - TIP + 1} Q${37 * K} ${-FOLD - TIP + 1} ${38.5 * K} ${-FOLD - TIP + 4} L${47 * K} ${-FOLD}
  C${54 * K} ${-10 * K} ${62 * K} ${-8 * K} ${62 * K} 0 C${62 * K} ${8 * K} ${54 * K} ${10 * K} ${47 * K} ${FOLD}
  L${38.5 * K} ${FOLD + TIP - 4} Q${37 * K} ${FOLD + TIP - 1} ${34 * K} ${FOLD + TIP - 1}
  L${25 * K} ${FOLD + TIP} Q${22 * K} ${FOLD + TIP} ${20 * K} ${FOLD + TIP - 2} L${13 * K} ${FOLD}
  C${8 * K} ${11 * K} ${6 * K} ${12.5 * K} 0 ${12.5 * K} C${-17 * K} ${12.5 * K} ${-17 * K} ${-12.5 * K} 0 ${-12.5 * K}
  C${6 * K} ${-12.5 * K} ${8 * K} ${-11 * K} ${13 * K} ${-FOLD} Z`;

const HAY = { w: 82, h: 42, slit: 12, step: 82 / 14 };

/* ---------- Fold it up and check it ---------- */

const lean = Math.atan2(FLARE, H);
// Printed side out: the page faces down and every panel turns up. z is up.
const foldSide = ([x, y]) => { // y >= y0
  const d = y - y0;
  return [x, y0 + d * Math.sin(lean), d * Math.cos(lean)];
};
const foldEnd = ([x, y]) => [x0, y, x - x0]; // x >= x0
const foldTab = ([x, y]) => {
  // Turn about the side's end edge until the tab lies flat inside the end.
  const [, ey, ez] = foldSide([x0, y]);
  const d = x - x0;
  return [x0, ey - d * Math.cos(lean), ez + d * Math.sin(lean)];
};
const foldLegs = ([x, y]) => // the edges turn out, away from the trough
  [x0 + 0.3 + Math.max(0, Math.abs(x) - PANEL), Math.max(-PANEL, Math.min(PANEL, x)), H - y];

{
  const near0 = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])) < 1e-6;
  const check = (ok, why) => { if (!ok) throw new Error(`The manger won't fold: ${why}`); };
  check(near0(foldSide([x0, y0 + S]), foldEnd([x0 + H, T / 2])), "a side and an end miss at the rim");
  for (const p of tab) {
    const [, y, z] = foldTab(p);
    check(z >= -1e-6 && z <= H + 1e-6, "a tab sticks out past the rim or the bottom");
    check(y >= 0 && y <= y0 + (z / H) * FLARE + 1e-6, "a tab crosses the middle or the side");
  }
  check(FOLD_X[1] - FOLD_X[0] > 0 && TIP < 2 * FOLD, "the blanket is wider than the baby");
  check(74 * K < L && 2 * FOLD < B, "the baby doesn't fit in the trough");
  check(HAY.w < L, "the hay doesn't fit in the trough");
  check(at(1) > H + 15, "the legs are too short to lift the trough");
  check(at(1 - near) > H + 5, "the notch between the feet cuts into the part that holds the trough");

  // Will it stand on copy paper? 80 g/m2, 0.1 mm thick, and a cautious stiffness.
  const t = 0.1, E = 2000, gram = 0.00981;
  const load = (80 * 0.279 * 0.216 * gram) / 2;     // the whole page, on two ends
  const foot = PANEL - (REACH - HALF);              // the wider side of each angle
  const holds = 2 * (foot + EDGE) * t * 0.43 * (Math.PI ** 2 * E) / (12 * (1 - 0.3 ** 2)) * (t / foot) ** 2;
  check(holds > 4 * load, "the legs would buckle on copy paper");
  console.log(`Each end carries under ${(load / gram).toFixed(1)} g and buckles near ${(holds / gram).toFixed(0)} g.`);
}

/* ---------- Drawing ---------- */

const MM = 72 / 25.4;
const doc = new PDFDocument({
  size: "LETTER", layout: "landscape", margin: 0, lang: "en-US", displayTitle: true,
  info: { Title: "A Manger to Cut and Fold", Author: AUTHOR, CreationDate: STAMP, ModDate: STAMP },
});
const stream = fs.createWriteStream(OUT);
doc.pipe(stream);
doc.registerFont("m", FONT);
doc.font("m").scale(MM).lineJoin("round").lineCap("round");

const poly = (pts) => "M" + pts.map((p) => p.map((v) => v.toFixed(3)).join(" ")).join("L") + "Z";
const cut = (p) => doc.path(typeof p === "string" ? p : poly(p)).lineWidth(0.7).strokeColor("#111").stroke();
const line = (a, b, w = 0.25, color = "#888") =>
  doc.moveTo(...a).lineTo(...b).lineWidth(w).strokeColor(color).stroke();
const fold = (a, b) => {
  doc.save().lineCap("butt").dash(2.2, { space: 1.4 });
  line(a, b, 0.4, "#333");
  doc.restore();
};
const words = (s, x, y, size, color = "#222", opts = {}) =>
  doc.fillColor(color).fontSize(size).text(s, x, y, { lineBreak: false, ...opts });
const middle = (s, x, y, size, color) => {
  doc.fontSize(size);
  words(s, x - doc.widthOfString(s) / 2, y - size * 0.6, size, color);
};
const move = (x, y, draw) => { doc.save().translate(x, y); draw(); doc.restore(); };

// Repeatable scatter for the straw and the wood grain.
let seed = 25;
const rand = (a, b) => {
  seed = (seed * 16807) % 2147483647;
  return a + (seed / 2147483647) * (b - a);
};

function drawTrough() {
  for (const sy of [1, -1]) {
    // Three boards on each side, with a little grain and a nail at each end.
    for (const k of [1, 2]) line([-x0, sy * (y0 + (S * k) / 3)], [x0, sy * (y0 + (S * k) / 3)], 0.35, "#666");
    for (let k = 0; k < 3; k++) {
      const mid = y0 + (S * (k + 0.5)) / 3;
      for (let i = 0; i < 4; i++) {
        const x = rand(-x0 + 8, x0 - 30), y = sy * (mid + rand(-4, 4)), w = rand(12, 24);
        doc.moveTo(x, y).bezierCurveTo(x + w / 3, y + rand(-1, 1), x + (2 * w) / 3, y + rand(-1, 1), x + w, y)
          .lineWidth(0.2).strokeColor("#999").stroke();
      }
      for (const sx of [1, -1]) doc.circle(sx * (x0 - 3.5), sy * mid, 0.6).lineWidth(0.25).strokeColor("#666").stroke();
    }
  }
  for (const sx of [1, -1]) {
    // Where the legs go: their outline, kept inside the end.
    doc.save().path(poly(flip(end, sx, 1))).clip();
    doc.path(poly(panel.map(([x, y]) => [sx * (x0 + H - y), x]))).lineWidth(0.3).fillAndStroke("#ececec", "#aaa");
    doc.restore();
    move(sx * (x0 + H - 5), 0, () => {
      doc.rotate(sx * 90);
      middle("legs", 0, 0, 4, "#777");
    });
    for (const sy of [1, -1]) {
      doc.path(poly(flip(tab, sx, sy))).fill("#ececec");
      move(sx * (x0 + TAB / 2), sy * (y0 + S / 2 + 1), () => {
        doc.rotate(sx * 90);
        middle("glue", 0, 0, 4, "#777");
      });
      fold([sx * x0, sy * y0], [sx * x0, sy * (y0 + S)]);
    }
    fold([sx * x0, -y0], [sx * x0, y0]);
  }
  for (const sy of [1, -1]) fold([-x0, sy * y0], [x0, sy * y0]);
  cut(trough);
  words("Made by", -37, -8.5, 4.6);
  line([-16, -3.6], [37, -3.6], 0.3, "#555");
  words("Christmas", -37, 3.5, 4.6);
  line([-14, 8.4], [37, 8.4], 0.3, "#555");
}

function drawLegs() {
  for (const s of [1, -1]) {
    doc.path(poly(flip(gap, s, 1))).lineWidth(0.35).fillAndStroke("#ececec", "#666");
    for (const o of [-3, 1.5]) {
      const p = (t) => [s * (-REACH + 2 * REACH * t + o), at(t)];
      line(p(0.05), p(0.3), 0.2, "#999");
      line(p(0.7), p(0.95), 0.2, "#999");
    }
    fold([s * PANEL, at(0)], [s * PANEL, at(1)]);
  }
  cut(legs);
}

function face(c = "#444") {
  // Asleep, with the top of the head to the left.
  doc.circle(-2 * K, 0, 8.6 * K).lineWidth(0.35).strokeColor(c).stroke();
  for (const s of [1, -1]) {
    doc.moveTo(-1.6 * K, s * 1.9 * K).quadraticCurveTo(0.6 * K, s * 3.4 * K, -1.6 * K, s * 4.9 * K).stroke();
  }
  doc.moveTo(2.4 * K, -1.7 * K).quadraticCurveTo(4.2 * K, 0, 2.4 * K, 1.7 * K).stroke();
  doc.moveTo(-10.4 * K, 0).bezierCurveTo(-7 * K, -2.5 * K, -5.5 * K, 1 * K, -7.5 * K, 1.2 * K).stroke();
}

function drawBaby() {
  face();
  middle("God with us", (FOLD_X[0] + FOLD_X[1]) / 2, 0, 4.8, "#444");
  for (const s of [1, -1]) fold([FOLD_X[0], s * FOLD], [FOLD_X[1], s * FOLD]);
  cut(baby);
}

function drawHay() {
  const { w, h, slit, step } = HAY;
  for (let i = 0; i < 46; i++) {
    const x = rand(5, w - 14), y = rand(slit + 2, h - slit - 2);
    const dx = rand(5, 10), dy = rand(-3, 3);
    line([x, y], [x + dx, Math.min(h - slit, Math.max(slit, y + dy))], 0.25, "#888");
  }
  for (let x = step; x < w - 1; x += step) {
    line([x, 0], [x, slit], 0.5, "#111");
    line([x, h], [x, h - slit], 0.5, "#111");
  }
  cut([[0, 0], [w, 0], [w, h], [0, h]]);
}

// The finished manger, drawn from the folded pattern.
function drawPicture(cx, cy, scale) {
  const turn = 0.62, tilt = 0.62;
  const see = ([x, y, z]) => {
    const u = x * Math.cos(turn) - y * Math.sin(turn), v = x * Math.sin(turn) + y * Math.cos(turn);
    return [cx + u * scale, cy + (v * Math.sin(tilt) - z * Math.cos(tilt)) * scale];
  };
  const face3 = (pts, fill, ink = "#4a3a2c") =>
    doc.path(poly(pts.map(see))).lineWidth(0.25).fillAndStroke(fill, ink);
  const back = (pts) => pts.map(([x, y, z]) => [x, -y, z]);
  const left = (pts) => pts.map(([x, y, z]) => [-x, y, z]);
  const boards = (fix) => {
    for (const k of [1, 2]) {
      const y = y0 + (S * k) / 3;
      line(see(fix(foldSide([-x0, y]))), see(fix(foldSide([x0, y]))), 0.2, "#4a3a2c");
    }
  };

  doc.ellipse(cx, cy + 27 * scale * Math.cos(tilt), 50 * scale, 26 * scale).fill("#eeeae4");
  const stand = (fix) => {
    face3(fix(flip(edge, -1, 1).map(foldLegs)), "#7a5530");
    face3(fix(panel.map(foldLegs)), "#94693c");
    for (const s of [1, -1]) face3(fix(flip(gap, s, 1).map(foldLegs)), "#6b4a2a");
    face3(fix(edge.map(foldLegs)), "#a0733f");
  };
  stand(left);
  face3(base.map(([x, y]) => [x, y, 0]), "#a87c4c");
  face3(back(side.map(foldSide)), "#c79a63");
  boards((p) => [p[0], -p[1], p[2]]);
  face3(left(end.map(foldEnd)), "#b98a54");

  // Hay: a rumpled bed with stalks over the edges.
  const bed = [];
  const n = 26, hw = (z) => y0 + (z / H) * FLARE;
  for (let i = 0; i <= n; i++) bed.push([-x0 + 2 + (i / n) * (L - 4), -hw(24), i % 2 ? 30 : 23]);
  for (let i = n; i >= 0; i--) bed.push([-x0 + 2 + (i / n) * (L - 4), hw(24), i % 2 ? 29 : 22]);
  face3(bed, "#ecd27a", "#b08f33");
  for (let i = 0; i < 44; i++) {
    const x = rand(-38, 28), y = rand(-24, 24);
    line(see([x, y, 24]), see([x + rand(4, 9), y + rand(-4, 4), 26]), 0.18, "#b08f33");
  }

  // The baby, wrapped, lying along the trough.
  const lie = (pts, z) => pts.map(([x, y]) => [x - 22, y, z]);
  const ring = (px, r, z) => lie(Array.from({ length: 40 }, (_, i) =>
    [px + r * Math.cos((i / 20) * Math.PI), r * Math.sin((i / 20) * Math.PI)]), z);
  const bundle = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 24) * Math.PI;
    return [27 * K + 34 * K * Math.cos(a), (10.5 + (Math.cos(a) < 0 ? 1 : -1.5)) * K * Math.sin(a)];
  });
  face3(lie(bundle, 28), "#d8dfe6", "#55616b");
  face3(lie(bundle, 32), "#fbfbf9", "#55616b");
  face3(ring(0, 12.5 * K, 33), "#fbfbf9", "#55616b");
  face3(ring(-1, 8.6 * K, 34), "#eec7a2", "#8a5f3f");
  const stroke3 = (pts) => {
    lie(pts, 34).map(see).forEach((p, i) => (i ? doc.lineTo(...p) : doc.moveTo(...p)));
    doc.lineWidth(0.25).strokeColor("#5b3d28").stroke();
  };
  for (const s of [1, -1]) stroke3([[-1, s * 1.9], [0.3, s * 2.7], [0.3, s * 3.7], [-1, s * 4.6]]);
  stroke3([[3, -1.6], [3.9, 0], [3, 1.6]]);
  for (const [a, b] of [[[13, -9], [36, 8]], [[13, 9], [27, -1]], [[36, 8], [47, -7]]]) {
    line(see(lie([a.map((v) => v * K)], 32)[0]), see(lie([b.map((v) => v * K)], 32)[0]), 0.25, "#8a959e");
  }

  face3(side.map(foldSide), "#b98a54");
  boards((p) => p);
  face3(end.map(foldEnd), "#a87c4c");
  stand((p) => p);
}

/* ---------- The page: 279.4 x 215.9, kept 10 mm in from the edges ---------- */

words("A Manger to Cut and Fold", 10, 10, 8.4);
words("“She wrapped him in cloths and placed him in a manger” Luke 2:7 (NIV)", 119, 13, 4.6, "#555");

const TOP = 27 + ABOVE;
move(10 + W, TOP, drawLegs);
move(10 + 3 * W + 5, TOP, drawLegs);
middle("legs", 10 + W, TOP + at(0.92), 4.2, "#555");
middle("legs", 10 + 3 * W + 5, TOP + at(0.92), 4.2, "#555");
move(167, 56, drawBaby);
middle("baby", 166, 74, 4.2, "#555");
drawPicture(247, 54, 0.4);

const TW = L + 2 * H;
move(10 + TW / 2, 205.5 - (B + 2 * S) / 2, drawTrough);

const RX = 10 + TW + 9;
const steps = [
  "Color the pieces. Cut along the heavy lines.",
  "Trough: fold the dashed lines so the printing is outside. Glue the tabs inside the ends.",
  "Legs: fold both edges toward you. Glue one over each gray shape and let it dry.",
  "Snip the short lines on the hay. Ruffle it and tuck it in.",
  "Fold the blanket over the baby, one side at a time. Lay him in the manger.",
];
let y = 87;
words("You need paper, scissors, glue and crayons.", RX, y, 4.2, "#555");
y += 8;
steps.forEach((s, i) => {
  words(`${i + 1}`, RX, y - 0.7, 5.4);
  doc.fillColor("#222").fontSize(4.2).text(s, RX + 6, y, { width: 259 + 10 - RX - 6, lineGap: 0.4 });
  y = doc.y + 1.5;
});
move(RX + 2, 205.5 - HAY.h, drawHay);
words("hay", RX + 2, 205.5 - HAY.h - 6.4, 4.2, "#555");

if (y > 205.5 - HAY.h - 5) throw new Error("The steps run into the hay.");
doc.end();
await new Promise((done) => stream.on("finish", done));
console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);

/*
  Draws downloads/nativity-easy.pdf: the paper nativity for younger children.
  Eleven big shapes to color, cut out and glue. Every piece is one cut around
  the outside.

      npm install
      npm run easy

  The arches are solid and stack from largest to smallest, so nobody has to cut
  the middle out of a frame. From the front it looks the same.

  Units are millimeters, printed at full size. Figures are drawn around (0,0) at
  the middle of their base, with y going up as it gets smaller.
*/
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { AUTHOR, LINK } from "./brand.mjs";

const require = createRequire(import.meta.url);
const FONT = require.resolve("@fontsource/marcellus/files/marcellus-latin-400-normal.woff");
const OUT = path.resolve(import.meta.dirname, "../../downloads/nativity-easy.pdf");
const STAMP = new Date("2026-12-27T12:00:00Z"); // fixed, so rebuilding changes nothing

const MM = 72 / 25.4;
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const arch = (w, h) => `M${-w / 2} 0V${w / 2 - h}A${w / 2} ${w / 2} 0 0 1 ${w / 2} ${w / 2 - h}V0Z`;

const star = (() => {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12.5 : 25, a = (i * Math.PI) / 5;
    points.push(`${(r * Math.sin(a)).toFixed(2)} ${(-20.2 - r * Math.cos(a)).toFixed(2)}`);
  }
  return `M${points.join("L")}Z`;
})();

/*
  cut:   the outline to cut along
  fills: [color, shape] painted in order on the cover picture
  lines: drawn inside the piece, to color up to
  at:    where the piece sits on the finished card
*/
const SKIN = "#e8b98f", STRAW = "#f0cd62", WOOD = "#a9713f";
const pieces = {
  card: { name: "Card", color: "dark purple", tint: "#4b3f5c", at: [93, 186], cut: "M-93 0V-186H93V0Z", lines: [] },
  big: { name: "Big arch", color: "dark blue", tint: "#44598a", at: [93, 186], cut: arch(164, 168), lines: [] },
  middle: { name: "Middle arch", color: "purple", tint: "#8b6aa8", at: [93, 186], cut: arch(140, 149), lines: [] },
  small: { name: "Small arch", color: "light blue", tint: "#a9c6d6", at: [93, 186], cut: arch(116, 130), lines: [] },
  wall: {
    name: "Stable", color: "yellow, with brown posts", tint: "#f6d79a", at: [93, 186], cut: "M-50 0V-66H50V0Z",
    fills: [[WOOD, "M-50 0V-66H-41V0Z"], [WOOD, "M41 0V-66H50V0Z"]],
    lines: ["M-41 0V-66", "M41 0V-66"],
  },
  roof: {
    name: "Roof", color: "yellow or brown", tint: STRAW, at: [93, 127], cut: "M-64 0L0 -46L64 0Z",
    lines: ["M-40 -4L-34 -18", "M-24 -4L-18 -27", "M-8 -4L-5 -34", "M8 -4L5 -34", "M24 -4L18 -27", "M40 -4L34 -18"],
  },
  star: { name: "Star", color: "yellow", tint: "#f7d13d", at: [93, 57], cut: star, lines: [] },
  joseph: {
    name: "Joseph", color: "green", tint: "#4d9464", at: [66, 186],
    cut: "M-19 0V-42C-19 -57 -11 -66 0 -66C11 -66 19 -57 19 -42V0Z",
    fills: [
      ["#8dc09a", "M-19 0V-29C-8 -24 8 -24 19 -29V0Z"],
      [SKIN, circle(3, -46, 11.5)],
      ["#6f4a30", "M-8.5 -46C-7 -38 13 -38 14.5 -46C15.5 -34 10 -29 3 -29C-4 -29 -9.5 -34 -8.5 -46Z"],
    ],
    lines: [
      "M-8.5 -46A11.5 11.5 0 0 1 14.5 -46",
      "M-8.5 -46C-7 -38 13 -38 14.5 -46C15.5 -34 10 -29 3 -29C-4 -29 -9.5 -34 -8.5 -46Z",
      "M-19 -29C-14 -27 -9 -25.6 -3 -25.3H3C9 -25.6 14 -27 19 -29",
      "M-3 -48.5q2 1.8 4 0", "M5 -48.5q2 1.8 4 0",
    ],
  },
  mary: {
    name: "Mary", color: "red or pink", tint: "#c9504f", at: [120, 186],
    cut: "M-18 0V-37C-18 -51 -10 -59 0 -59C10 -59 18 -51 18 -37V0Z",
    fills: [["#eba3a0", "M-10 0C-12 -12 -11 -22 -3 -28C5 -22 8 -12 7 0Z"], [SKIN, circle(-3, -39, 11)]],
    lines: [
      circle(-3, -39, 11), "M-10 0C-12 -12 -11 -22 -3 -28C5 -22 8 -12 7 0",
      "M-10 -40q2 1.8 4 0", "M-2 -40q2 1.8 4 0", "M-6 -34q2.5 2.4 5 0",
    ],
  },
  baby: {
    name: "Baby Jesus", color: "yellow hay, brown wood, blue blanket", tint: WOOD, at: [93, 186],
    cut: "M-15 0L-24 -21C-26 -27 -20 -29 -17 -29C-15 -39 -4 -43 6 -41C15 -39 19 -34 19 -29C23 -28 26 -26 24 -21L15 0Z",
    fills: [
      ["#7fb2d3", "M-17 -27C-15 -39 -4 -43 6 -41C15 -39 19 -34 19 -29V-25H-17Z"],
      [SKIN, "M3.6 -26C2 -30 2.4 -38.5 9 -38.8C15.6 -38.5 16.4 -31 14.5 -26Z"],
      [STRAW, "M-24 -21C-26 -27 -20 -29 -17 -29C-6 -25 8 -25 19 -29C23 -28 26 -26 24 -21L23 -18L17 -16L12 -19L6 -15L0 -19L-6 -15L-12 -19L-17 -16L-23 -18Z"],
    ],
    lines: [
      "M-17 -29C-6 -25 8 -25 19 -29", "M-23 -18L-17 -16L-12 -19L-6 -15L0 -19L6 -15L12 -19L17 -16L23 -18",
      "M3.6 -26C2 -30 2.4 -38.5 9 -38.8C15.6 -38.5 16.4 -31 14.5 -27.5",
      "M6 -33q1.3 1.2 2.6 0", "M10.4 -33q1.3 1.2 2.6 0", "M-18 -8H18",
    ],
  },
  sheep: {
    name: "Sheep", color: "white, with a tan face", tint: "#fffaf0", at: [158, 184],
    cut: "M-13 0V-6C-23 -7 -27 -15 -24 -22C-26 -34 -14 -40 -5 -36C4 -40 23 -35 24 -21C25 -12 21 -6 14 -6V0Z",
    fills: [["#d9b48a", "M-13 0V-6H14V0Z"], ["#d9b48a", circle(-10, -21, 10)]],
    lines: [
      circle(-10, -21, 10), "M-13 -6H14", "M0.5 0V-6",
      "M-18.8 -25.6c1 -4 5.4 -3.4 5.9 0c0.8 -3.2 5 -3.2 5.8 0c0.5 -3.4 4.9 -4 5.9 0",
      "M7 -28q4 -4 7 0", "M8 -17q4 -4 7 0", "M15 -22q3 -3 6 0",
      "M-11.6 -16q1.6 1.6 3.2 0",
    ],
    dots: [[-13.5, -21], [-6.5, -21]],
  },
};

const ORDER = ["card", "big", "middle", "small", "wall", "roof", "star", "joseph", "mary", "baby", "sheep"];

// What goes on each printed page: [piece, x of its middle, y of its base].
const PAGES = [
  [["card", 108, 220]],
  [["big", 108, 210]],
  [["middle", 108, 180], ["roof", 108, 244]],
  [["small", 108, 168], ["star", 65, 232], ["sheep", 147, 229]],
  [["wall", 108, 104], ["joseph", 56, 186], ["mary", 108, 186], ["baby", 160, 186]],
];

const doc = new PDFDocument({
  size: "LETTER", margin: 0, autoFirstPage: false, lang: "en-US", displayTitle: true,
  info: { Title: "An Easy Nativity to Cut and Glue", Author: AUTHOR, CreationDate: STAMP, ModDate: STAMP },
});
const stream = fs.createWriteStream(OUT);
doc.pipe(stream);
doc.registerFont("m", FONT);

const inside = (piece, color, weight) => {
  doc.save().path(piece.cut).clip().strokeColor(color).lineWidth(weight);
  for (const line of piece.lines) doc.path(line).stroke();
  for (const [x, y] of piece.dots ?? []) doc.circle(x, y, 1.1).fill(color);
  doc.restore();
};

doc.addPage();
doc.font("m").fillColor("#222").fontSize(28).text("An Easy Nativity to Cut and Glue", 60, 48);
doc.fontSize(14).text("Eleven big pieces for little hands.", 60, 86);
doc.save().translate(60, 122).scale(270 / 186).rect(0, 0, 186, 186).clip().lineJoin("round").lineCap("round");
for (const key of ORDER) {
  const piece = pieces[key];
  doc.save().translate(...piece.at);
  if (key !== "card") doc.save().translate(1, 1.4).fillOpacity(0.22).path(piece.cut).fill("#000").restore();
  doc.fillOpacity(1).path(piece.cut).fill(piece.tint);
  doc.save().path(piece.cut).clip();
  for (const [color, shape] of piece.fills ?? []) doc.path(shape).fill(color);
  doc.restore();
  inside(piece, "#4a3a2c", 0.6);
  doc.restore();
}
doc.restore();
doc.fillColor("#222").fontSize(14).text("You need", 360, 124);
doc.fontSize(12).text(["Paper", "Crayons or markers", "Child-safe scissors", "A glue stick"].join("\n"), 360, 148, { lineGap: 5 });
doc.fontSize(14).text("Want it to pop up?", 360, 254);
doc.fontSize(12).text("Put small pieces of foam tape behind the roof, the people and the sheep in place of glue.",
  360, 278, { width: 190, lineGap: 3 });
const steps = [
  "Print pages 2 to 6 at the same size.",
  "Color the pieces. Use any colors you like.",
  "Cut along the heavy lines.",
  "Glue the arches onto the card: big, then middle, then small. Line up the bottom edges.",
  "Glue on the stable, with its bottom edge at the bottom of the card. Then add the roof and the star.",
  "Glue on Joseph and Mary, then Baby Jesus in the middle. Put the sheep in the corner.",
];
let y = 424;
steps.forEach((step, i) => {
  doc.fontSize(17).text(`${i + 1}`, 60, y - 3);
  doc.fontSize(13).text(step, 86, y, { width: 466, lineGap: 3 });
  y = doc.y + 11;
});
doc.fontSize(12).text("The card, stable and roof are all straight lines, so they are good ones to start with. To skip the most coloring, print pages 2 and 3 on colored paper.", 60, y + 6, { width: 492 });

PAGES.forEach((page) => {
  doc.addPage();
  for (const [key, x, base] of page) {
    const piece = pieces[key];
    const half = page.length > 2 && key !== "wall" ? 26 : 45; // room for the words
    doc.save().scale(MM).translate(x, base).lineJoin("round").lineCap("round");
    inside(piece, "#777", 0.6);
    doc.path(piece.cut).strokeColor("#111").lineWidth(1.1).stroke();
    doc.restore();
    doc.font("m").fillColor("#222").fontSize(13)
      .text(piece.name, (x - 45) * MM, (base + 3) * MM, { width: 90 * MM, align: "center" });
    doc.fontSize(10.5).fillColor("#444")
      .text(`Color idea: ${piece.color}`, (x - half) * MM, doc.y + 1, { width: 2 * half * MM, align: "center" });
  }
  doc.fontSize(10).fillColor("#444").text(LINK, 60, 748, { lineBreak: false });
});
doc.end();
await new Promise((done) => stream.on("finish", done));
console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);

/*
  Cutting patterns for the layered nativity. This is the file to edit.

  After a change, run the build in tools/nativity. It merges each sheet into
  one clean outline (layers.js, which the page loads) and rewrites the
  downloads, so the page, the paper, and the files for machines all match.

  Plain geometry, no 3D library. Everything is drawn on a 1100 x 1150 board
  with y pointing down, like an SVG. Each layer is one sheet of wood:

    cuts     closed outlines that are left standing, each with optional holes
    grooves  open lines carved part way into the face, { pts, w }

  Outlines are lists of "x,y" points joined by a smooth curve. A point that
  ends in "!" is a hard corner.
*/

export const BOARD = { w: 1100, h: 1150 };
const CX = 550;

/* ---------- drawing helpers ---------- */

function parse(str) {
  return str.trim().split(/\s+/).map((token) => {
    const corner = token.endsWith("!");
    const [x, y] = token.replace("!", "").split(",").map(Number);
    return { x, y, corner };
  });
}

// Catmull-Rom style curve through the points, sampled to a polyline. Tangents
// are limited by the shorter neighbouring span so tight details don't overshoot.
function curve(str, closed) {
  const p = parse(str);
  const n = p.length;
  const at = (i) => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
  const tangent = (i) => {
    const a = at(i - 1), b = at(i), c = at(i + 1);
    if (b.corner) return [0, 0];
    const dx = c.x - a.x, dy = c.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const near = Math.min(
      Math.hypot(b.x - a.x, b.y - a.y) || Infinity,
      Math.hypot(c.x - b.x, c.y - b.y) || Infinity
    );
    return [(dx / len) * near, (dy / len) * near];
  };
  const out = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const a = at(i), b = at(i + 1);
    if (a.corner && b.corner) {
      out.push([a.x, a.y]);
      continue;
    }
    const ta = tangent(i), tb = tangent(i + 1);
    const steps = Math.max(3, Math.min(14, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 5)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t;
      const h2 = 3 * t2 - 2 * t3, h3 = t3 - t2;
      out.push([
        h0 * a.x + h1 * ta[0] + h2 * b.x + h3 * tb[0],
        h0 * a.y + h1 * ta[1] + h2 * b.y + h3 * tb[1],
      ]);
    }
  }
  if (!closed) out.push([p[n - 1].x, p[n - 1].y]);
  return out;
}

const cut = (str, holes = []) => ({ outer: curve(str, true), holes });
const groove = (str, w = 5) => ({ pts: curve(str, false), w });
const box = (x0, y0, x1, y1) => ({
  outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  holes: [],
});

function ring(cx, cy, rx, ry = rx, steps = 40) {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
}

// Move a figure drawn around (0,0) at its feet onto the board.
export function place(figure, x, y, scale = 1, flip = false) {
  const map = ([px, py]) => [x + px * scale * (flip ? -1 : 1), y + py * scale];
  return {
    cuts: figure.cuts.map((c) => ({
      outer: c.outer.map(map),
      holes: c.holes.map((h) => h.map(map)),
    })),
    grooves: figure.grooves.map((g) => ({ pts: g.pts.map(map), w: g.w * scale })),
  };
}

function layer(name, options, ...parts) {
  const cuts = [], grooves = [];
  for (const part of parts) {
    if (part.outer) cuts.push(part);
    else if (part.pts) grooves.push(part);
    else {
      cuts.push(...part.cuts);
      grooves.push(...part.grooves);
    }
  }
  return { name, ...options, cuts, grooves };
}

/* ---------- the arched sheet ---------- */

function arch(inset, steps = 96) {
  const r = CX - inset;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = Math.PI + (i / steps) * Math.PI;
    return [CX + Math.cos(a) * r, 550 + Math.sin(a) * r];
  });
}

const OUTLINE = [
  ...arch(0),
  ...curve("1100,1128! 1093,1143 1078,1150! 22,1150! 7,1143 0,1128!", false),
];

// A full sheet with an arched window. The window's lower edge is the ground:
// a curve running from the left side to the right.
function sheet(inset, ground) {
  const inner = arch(inset);
  const floor = curve(ground, false).reverse();
  return { outer: OUTLINE, holes: [[...inner, ...floor]] };
}

/* ---------- star ---------- */

function star(x, y, { up, side, down, diagonal, waist }) {
  const reach = [up, diagonal, side, diagonal, down, diagonal, side, diagonal];
  const pts = [];
  reach.forEach((r, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const b = a + Math.PI / 8;
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    pts.push([x + Math.cos(b) * waist, y + Math.sin(b) * waist]);
  });
  return pts;
}

function spark(x, y, r) {
  return Array.from({ length: 8 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const d = i % 2 ? r * 0.46 : r;
    return [x + Math.cos(a) * d, y + Math.sin(a) * d];
  });
}

const drill = (x, y) => ring(x, y, 5, 5, 20);

/* ---------- figures: feet at 0,0 and facing right ---------- */

const mary = {
  cuts: [
    cut(`-64,8! -60,-30 -48,-78 -36,-122 -30,-150 -25,-180 -9,-204 14,-208 32,-196
         39,-180 42,-168 40,-156 33,-148 30,-138 38,-126 52,-117 64,-126 75,-140
         79,-126 70,-102 52,-86 47,-68 60,-42 67,-16 68,8!`),
  ],
  grooves: [
    groove("12,-207 21,-188 19,-166 29,-150 31,-138", 5),
    groove("16,-150 2,-128 6,-104 24,-92 52,-88", 5),
    groove("-20,-140 -28,-88 -42,-34 -46,-8", 4),
    groove("-4,-112 -10,-66 -20,-8", 4),
    groove("22,-84 14,-48 12,-8", 4),
    groove("42,-66 42,-36 46,-8", 4),
  ],
};

const joseph = {
  cuts: [
    cut(`-50,8! -48,-60 -46,-130 -43,-190 -35,-221 -20,-235 -19,-247 -22,-264
         -13,-285 6,-293 24,-286 31,-270 35,-257 33,-240 27,-226 19,-217!
         30,-203 37,-182 56,-168 72,-170 80,-160 72,-149 54,-145 40,-137
         43,-90 49,-40 52,8!`),
    box(65, -262, 77, 8),
  ],
  grooves: [
    groove("12,-292 15,-272 5,-252 1,-236 -18,-228", 5),
    groove("12,-260 14,-246 32,-244", 4),
    groove("-32,-214 -8,-196 6,-168 30,-150 52,-147", 5),
    groove("-28,-178 -30,-110 -34,-8", 4),
    groove("0,-158 -4,-100 -6,-8", 4),
    groove("24,-140 22,-90 26,-8", 4),
  ],
};

const HEAD = [-22, -100];
const manger = {
  cuts: [
    // trough, legs, hay
    cut("-66,-62! 66,-62! 51,-20! -51,-20!"),
    cut("-54,8! -39,8! -27,-26! -44,-26!"),
    cut("54,8! 39,8! 27,-26! 44,-26!"),
    cut(`-66,-58! -76,-72! -62,-70! -64,-84! -48,-76! -30,-82! 40,-82! 52,-88! 54,-76!
         70,-79! 63,-68! 69,-62! 66,-58!`),
    // the child, wrapped, with a cut-out halo
    cut("-20,-72 -14,-94 6,-101 30,-96 50,-86 55,-76 46,-68 10,-66"),
    { outer: ring(HEAD[0], HEAD[1], 14, 15, 28), holes: [] },
    { outer: ring(HEAD[0], HEAD[1], 32), holes: [ring(HEAD[0], HEAD[1], 22).reverse()] },
    box(-26, -84, -18, -70),
  ],
  grooves: [
    groove("-58,-42! 58,-42!", 4),
    groove("-10,-96 -4,-84 -8,-68", 4),
    groove("4,-100 16,-86 14,-68", 3.5),
    groove("22,-97 34,-86 33,-68", 3.5),
    groove("-52,-72! -40,-60!", 3),
    groove("56,-74! 46,-60!", 3),
  ],
};

const shepherd = {
  cuts: [
    cut(`-52,8! -52,-50 -48,-130 -44,-190 -35,-220 -20,-234 -20,-246 -25,-262
         -16,-286 6,-294 25,-286 31,-270 35,-257 32,-240 25,-228 18,-220!
         31,-206 38,-184 56,-172 70,-174 78,-164 70,-152 52,-148 40,-140
         43,-90 47,-46 44,-40! 40,-36! 42,8!`),
    // crook
    cut(`63,8! 63,-262 60,-292 70,-320 94,-330 116,-318 121,-294 114,-274! 102,-278! 107,-294
         103,-309 92,-316 80,-309 74,-292 75,-262 75,8!`),
  ],
  grooves: [
    groove("-23,-270 0,-276 28,-274", 5),
    groove("14,-272 10,-252 2,-236 -18,-226", 5),
    groove("-34,-212 -8,-194 8,-168 30,-152 52,-150", 5),
    groove("-46,-122 0,-114 40,-120", 6),
    groove("-26,-112 -30,-60 -34,-6", 4),
    groove("0,-108 -2,-60 -4,-6", 4),
    groove("22,-110 22,-60 22,-6", 4),
  ],
};

const boy = {
  cuts: [
    cut(`-46,8! -46,-60 -42,-120 -38,-170 -28,-194 -16,-204 -16,-214 -21,-230
         -12,-252 8,-258 26,-250 31,-234 34,-222 30,-208 20,-200! 30,-188
         36,-170 40,-120 42,-60 40,8!`),
    // lamb in his arms
    cut(`-4,-150 6,-164 24,-168 42,-172 50,-190 62,-198 76,-192 88,-180 84,-172 72,-172
         66,-158 62,-138 44,-126 16,-128 0,-136`),
    cut("56,-192 46,-198 38,-192 44,-184 56,-184"),
  ],
  grooves: [
    groove("14,-257 16,-236 6,-216 -14,-202", 5),
    groove("-4,-150 6,-164 24,-168 42,-172 52,-180", 5),
    groove("-28,-180 -20,-150 0,-136 16,-128 44,-126 62,-138", 5),
    groove("14,-150 24,-156 32,-148 42,-154", 3.5),
    groove("-22,-128 -26,-70 -28,-6", 4),
    groove("6,-116 6,-60 6,-6", 4),
  ],
};

const casket = (x, y) => ({
  cuts: [cut(`${x - 19},${y}! ${x + 19},${y}! ${x + 19},${y - 20}! ${x + 12},${y - 32}!
              ${x - 12},${y - 32}! ${x - 19},${y - 20}!`)],
  grooves: [groove(`${x - 16},${y - 19}! ${x + 16},${y - 19}!`, 3.5)],
});

const kingStanding = {
  cuts: [
    cut(`-58,8! -54,-80 -48,-160 -44,-205 -34,-230 -18,-242 -17,-254 -20,-268
         -18,-286! -28,-322! -8,-304! 6,-332! 18,-304! 39,-320!
         30,-285! 34,-271 32,-252 26,-236 18,-224! 31,-210 39,-192 56,-182 78,-184
         84,-174 74,-162 52,-156 41,-146 46,-80 57,8!`),
    ...casket(68, -180).cuts,
  ],
  grooves: [
    groove("-18,-286! 30,-285!", 5),
    groove("10,-284 10,-262 2,-244 -16,-236", 5),
    groove("12,-262 16,-250 32,-250", 4),
    groove("-34,-222 -10,-204 6,-178 30,-160 52,-157", 5),
    groove("-6,-196 -14,-130 -30,-60 -36,-6", 5),
    groove("16,-162 14,-90 18,-6", 4),
    ...casket(68, -180).grooves,
  ],
};

const kingTurban = {
  cuts: [
    cut(`-56,8! -52,-80 -47,-160 -43,-205 -33,-230 -18,-242 -17,-254 -20,-268
         -27,-284 -22,-304 -6,-314 0,-328 8,-314 26,-308 36,-292 31,-278 34,-266
         32,-250 25,-236 18,-226! 31,-210 39,-192 56,-182 76,-186 84,-174 74,-162
         52,-156 41,-146 46,-80 55,8!`),
    // jar
    cut(`54,-180! 84,-180! 90,-196 82,-212 76,-218! 80,-228! 58,-228! 62,-218! 56,-212
         48,-196`),
  ],
  grooves: [
    groove("-24,-288 0,-300 32,-298", 4.5),
    groove("-22,-276 6,-282 32,-280", 4.5),
    groove("10,-278 10,-260 2,-244 -16,-236", 5),
    groove("-34,-222 -10,-204 6,-178 30,-160 52,-157", 5),
    groove("-18,-176 -24,-100 -32,-6", 4),
    groove("6,-168 4,-90 2,-6", 4),
    groove("26,-150 26,-90 32,-6", 4),
    groove("50,-202! 88,-202!", 3.5),
  ],
};

const kingKneeling = {
  cuts: [
    cut(`-84,8! -74,-20 -56,-70 -44,-120 -34,-148 -18,-162 -17,-172 -20,-186
         -18,-203! -28,-238! -8,-220! 5,-248! 17,-220! 38,-236!
         29,-202! 33,-188 31,-171 25,-156 17,-145! 30,-134 54,-124 74,-126 80,-116
         70,-104 48,-98 40,-90 60,-80 70,-62 66,-34 74,-10 76,8!`),
    ...casket(64, -122).cuts,
  ],
  grooves: [
    groove("-18,-203! 29,-202!", 5),
    groove("10,-201 10,-182 2,-166 -16,-157", 5),
    groove("12,-181 16,-169 31,-169", 4),
    groove("-30,-142 -8,-124 14,-104 48,-98", 5),
    groove("-22,-122 -36,-70 -58,-6", 5),
    groove("2,-106 -6,-60 -24,-6", 4),
    groove("40,-90 28,-62 16,-6", 4),
    groove("62,-74 46,-44 46,-6", 4),
    ...casket(64, -122).grooves,
  ],
};

function fleece(cx, cy, rx, ry, bumps) {
  const steps = bumps * 7;
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    const puff = 1 + 0.13 * Math.abs(Math.sin((a * bumps) / 2));
    return [cx + Math.cos(a) * rx * puff, cy + Math.sin(a) * ry * puff];
  });
}

const sheep = {
  cuts: [
    { outer: fleece(0, -48, 42, 26, 12), holes: [] },
    box(-29, -30, -15, 8),
    box(14, -30, 28, 8),
    cut("30,-66 38,-82 52,-84 64,-74 72,-60 66,-52 54,-54 42,-50 34,-54"),
    cut("40,-76 28,-82 20,-76 28,-70 40,-70"),
  ],
  grooves: [
    groove("36,-52 32,-66 40,-80", 4.5),
    groove("-24,-54 -16,-62 -8,-54", 4),
    groove("-4,-42 4,-50 12,-42", 4),
    groove("-26,-36 -18,-43 -10,-36", 4),
    groove("6,-60 14,-66 21,-58", 4),
  ],
};

const sheepGrazing = {
  cuts: [
    ...sheep.cuts.slice(0, 3),
    cut("30,-58 44,-50 54,-34 60,-16 54,-6 44,-10 38,-24 28,-36"),
    cut("42,-46 52,-54 60,-48 54,-41 46,-40"),
  ],
  grooves: [groove("28,-36 32,-46 32,-58", 4.5), ...sheep.grooves.slice(1)],
};

/* ---------- landscape ---------- */

function palm(height, lean = 0) {
  const t = -height, x = lean;
  const frond = (dx, dy, sag) => {
    const mx = x + dx * 0.55, my = t + dy - sag;
    return cut(`${x},${t + 5}! ${mx},${my} ${x + dx},${t + dy + sag}! ${mx - dx * 0.04},${my + 21} ${x},${t + 11}!`);
  };
  return {
    cuts: [
      cut(`-11,10! ${x * 0.4 - 7},${t * 0.5} ${x - 6},${t}! ${x + 6},${t}! ${x * 0.4 + 7},${t * 0.5} 11,10!`),
      frond(-62, 0, 20), frond(62, 0, 20),
      frond(-50, -30, 12), frond(50, -30, 12),
      frond(-40, 34, 20), frond(40, 34, 20),
      frond(-14, -52, 2), frond(18, -50, 2),
    ],
    grooves: [],
  };
}

const dome = (x, y, r) => cut(`${x - r},${y + 4}! ${x - r},${y} ${x - r * 0.72},${y - r * 0.72}
  ${x},${y - r} ${x + r * 0.72},${y - r * 0.72} ${x + r},${y} ${x + r},${y + 4}!`);

function house(x0, y0, x1, y1, windows = []) {
  const h = box(x0, y0, x1, y1);
  h.holes = windows.map(([x, y]) =>
    curve(`${x - 5},${y + 9}! ${x - 5},${y - 3} ${x},${y - 9} ${x + 5},${y - 3} ${x + 5},${y + 9}!`, true)
  );
  return h;
}

export const cloud = {
  cuts: [
    cut(`-160,34! -160,-40! -118,-52 -84,-34 -72,-46 -44,-56 -18,-40 -12,-20
         14,-28 38,-14 40,6 66,4 92,18! 60,26 10,30`),
  ],
  grooves: [
    groove("-52,2 -30,-6 -22,-24 -40,-36 -58,-26 -54,-14", 4.5),
    groove("-4,16 16,10 22,-4 8,-13 -4,-4", 4),
    groove("-130,12 -96,8 -88,-14 -104,-28", 4.5),
  ],
};

function tuft(x, y, s = 1) {
  const at = (px, py) => `${x + px * s},${y + py * s}!`;
  const blade = (a, b, tx, ty) => {
    const mx = x + (a + tx) * 0.5 * s, my = y + ty * 0.62 * s;
    return cut(`${at(a, 14)} ${mx - 7 * s},${my} ${at(tx, ty)} ${mx + 7 * s},${my + 3 * s} ${at(b, 14)}`);
  };
  return {
    cuts: [blade(-24, -4, -42, -40), blade(-10, 10, -2, -66), blade(4, 24, 40, -46)],
    grooves: [],
  };
}

// Light spreading from the manger, carved into the hillside behind it.
export const rays = Array.from({ length: 17 }, (_, i) => {
  const a = Math.PI * (1.04 + (0.92 * i) / 16);
  const from = 62, to = i % 2 ? 178 : 250;
  const p = (r) => `${528 + Math.cos(a) * r},${855 + Math.sin(a) * r}!`;
  return groove(`${p(from)} ${p(to)}`, i % 2 ? 3.5 : 5);
});

const beam = (x0, y0, x1, y1, w) => {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = (-(y1 - y0) / len) * (w / 2), ny = ((x1 - x0) / len) * (w / 2);
  return {
    outer: [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]],
    holes: [],
  };
};

export const stable = {
  cuts: [
    cut("550,500! 862,712! 846,738! 550,540! 254,738! 238,712!"),
    box(292, 690, 316, 970),
    box(784, 690, 808, 970),
    box(300, 694, 800, 712),
    box(541, 525, 559, 700),
    beam(550, 640, 440, 700, 13),
    beam(550, 640, 660, 700, 13),
    beam(306, 770, 366, 706, 13),
    beam(794, 770, 734, 706, 13),
  ],
  grooves: [
    groove("550,520! 250,724!", 4),
    groove("550,520! 850,724!", 4),
    groove("304,722 302,800 306,880 303,940", 3),
    groove("796,722 798,810 794,880 797,940", 3),
    groove("330,703 460,701 640,704 770,702", 3),
  ],
};

export const ox = {
  cuts: [
    cut(`330,1010! 336,880 368,836 420,818 448,806 464,800 458,786 464,766! 474,784
         486,797 504,806 524,828 538,848 534,862 518,866 500,858 488,872 484,910 488,1010!`),
    cut("462,802 444,792 432,800 442,812 460,814"),
  ],
  grooves: [
    groove("462,816 454,808 444,801", 3.5),
    groove("496,822 501,820", 6),
    groove("510,846 522,842 530,836", 3.5),
    groove("474,850 466,880 470,930", 4),
  ],
};

export const donkey = {
  cuts: [
    cut(`786,1010! 780,850 750,806 700,790 668,770 660,752 672,716! 652,734 644,752
         634,712! 626,738 628,762 612,786 588,818 578,836 584,850 602,852 624,838
         642,846 648,880 646,1010!`),
  ],
  grooves: [
    groove("664,776 690,796 720,804", 4),
    groove("618,794 623,792", 6),
    groove("592,830 600,838 610,838", 3.5),
    groove("656,846 664,880 660,930", 4),
    groove("660,742 663,730", 3.5),
  ],
};

// A fuller star for the paper version, easier to cut with scissors.
export const PAPER_STAR = star(CX, 272, { up: 140, side: 128, down: 250, diagonal: 92, waist: 56 });

/* ---------- the stack, back to front ---------- */

export const LAYERS = [
  layer("Backing", { wood: "maple", grain: 0 }, { outer: OUTLINE, holes: [] }),

  layer("Star", { wood: "ash", grain: 0 }, {
    outer: OUTLINE,
    holes: [
      star(CX, 268, { up: 128, side: 112, down: 268, diagonal: 66, waist: 33 }),
      spark(396, 196, 21), spark(706, 204, 18), spark(306, 330, 18), spark(796, 326, 22),
      spark(420, 412, 17), spark(684, 420, 18),
      drill(476, 160), drill(628, 164), drill(752, 272), drill(362, 262), drill(446, 318), drill(652, 330),
    ],
  }),

  layer("Bethlehem", { wood: "oak", grain: 0 },
    sheet(132, "132,680 260,668 400,690 550,700 700,690 850,672 968,684"),
    place(cloud, 262, 470, 0.95),
    place(cloud, 846, 432, 0.9, true),
    house(150, 634, 196, 700, [[173, 660]]),
    house(192, 606, 244, 700, [[208, 632], [228, 632]]),
    dome(218, 606, 20),
    house(240, 640, 290, 700, [[264, 662]]),
    house(286, 618, 316, 700, [[301, 642]]),
    house(806, 626, 846, 700, [[826, 650]]),
    house(842, 646, 888, 700, [[865, 666]]),
    dome(865, 646, 16),
    house(884, 612, 916, 700, [[900, 638]]),
    house(912, 640, 954, 700, [[934, 662]])
  ),

  layer("Hills", { wood: "cherry", grain: 0 },
    sheet(106, "106,716 190,700 290,716 400,752 550,730 700,752 820,722 920,700 994,712"),
    place(palm(170, 14), 158, 712, 0.95),
    place(palm(196, -16), 938, 708, 0.95),
    place(palm(130, 12), 880, 708, 0.8),
    ...rays,
    groove("112,760 180,738 240,746 290,770", 4),
    groove("990,752 930,734 860,742 812,764", 4)
  ),

  layer("Stable", { wood: "beech", grain: 0 },
    sheet(82, "82,884 180,868 300,930 430,944 550,940 680,944 800,930 920,870 1018,880"),
    stable, place(ox, 10, -38), place(donkey, -6, -34),
    groove("90,930 170,908 250,940", 4),
    groove("1010,926 930,906 850,940", 4)
  ),

  layer("Holy Family", { wood: "maple", grain: 1 },
    sheet(60, "60,948 160,936 300,950 550,956 800,950 940,936 1040,948"),
    place(mary, 398, 952, 1.02),
    place(manger, 546, 954, 1.05),
    place(joseph, 713, 952, 0.98, true),
    place(boy, 240, 944, 0.98),
    place(kingTurban, 906, 944, 0.92, true)
  ),

  layer("Shepherds and Kings", { wood: "walnut", grain: 1 },
    sheet(42, "42,992 180,984 340,1002 550,1010 760,1002 920,984 1058,992"),
    place(shepherd, 124, 988, 1),
    place(sheep, 262, 996, 0.95),
    place(sheepGrazing, 366, 1004, 0.8, true),
    place(kingKneeling, 806, 998, 0.98, true),
    place(kingStanding, 990, 988, 0.98, true)
  ),

  layer("Frame", { wood: "darkWalnut", grain: 1, inscription: "GLORY TO GOD IN THE HIGHEST" },
    sheet(24, "24,1032 180,1020 380,1034 550,1040 720,1034 920,1020 1076,1032"),
    tuft(80, 1022), tuft(436, 1036, 0.8), tuft(700, 1036, 0.9), tuft(1018, 1024)
  ),
];

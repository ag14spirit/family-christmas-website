/*
  Turns the outlines in layers.js (made from art.js) into a stack of solid wood sheets.

  - Each sheet is extruded to a real thickness and stacked face to face.
  - Grain is computed from the position inside the board, so it runs through
    the cut edges the way it does in real timber. There are no image textures.
  - Grooves are drawn once into a small depth map per sheet and lit as V-cuts.
  - The backlight is painted, not simulated: each sheet glows where the sheet in
    front hides a light strip, using a blurred copy of that sheet's outline.
  - Frames are drawn only when something changes, so an idle page costs nothing.
*/

import * as THREE from "./three.min.js";
import { BOARD, LAYERS } from "./layers.js";

const UNIT = 100; // board units per world unit
const W = BOARD.w / UNIT, H = BOARD.h / UNIT;
const THICK = 0.2;
const SPREAD_GAP = 1.15;
const MAP_W = 2048, MAP_H = Math.round((MAP_W * BOARD.h) / BOARD.w);
const AO_W = 275, AO_H = 288;

// base and dark are the two tones the grain moves between.
const WOODS = {
  maple:      { base: "#efe0c2", dark: "#d9c29b", rings: 2.2, rough: 0.6 },
  ash:        { base: "#dcc7a2", dark: "#c2a67c", rings: 2.6, rough: 0.64 },
  oak:        { base: "#c6a57c", dark: "#a98759", rings: 3.0, rough: 0.66 },
  cherry:     { base: "#ab805c", dark: "#8f6646", rings: 2.1, rough: 0.58 },
  beech:      { base: "#87614a", dark: "#6b4a36", rings: 2.4, rough: 0.62 },
  walnut:     { base: "#604636", dark: "#463125", rings: 2.6, rough: 0.56 },
  darkWalnut: { base: "#46332a", dark: "#31231c", rings: 2.4, rough: 0.52 },
};

// How strongly the hidden lights reach each sheet, back to front.
const GLOW = [2.6, 1.35, 0.9, 0.6, 0.3, 0.62, 0.08, 0];

/* ---------- geometry ---------- */

function clean(points) {
  const out = [];
  for (const [x, y] of points) {
    const p = new THREE.Vector2((x - BOARD.w / 2) / UNIT, (BOARD.h / 2 - y) / UNIT);
    if (!out.length || out[out.length - 1].distanceTo(p) > 0.004) out.push(p);
  }
  if (out[0].distanceTo(out[out.length - 1]) < 0.004) out.pop();
  return out;
}

function solid({ outer, holes }) {
  const shape = new THREE.Shape(clean(outer));
  shape.holes = holes.map((h) => new THREE.Path(clean(h)));
  return new THREE.ExtrudeGeometry(shape, {
    depth: THICK - 0.014,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelOffset: -0.014,
    bevelSegments: 1,
    curveSegments: 1,
  });
}

/* ---------- maps ---------- */

function trace(ctx, points) {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

function dataTexture(data, w, h) {
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Depth of every groove, 0 at the face and 1 at the bottom of the V.
function grooveMap(layer) {
  const canvas = document.createElement("canvas");
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.scale(MAP_W / BOARD.w, MAP_H / BOARD.h);
  ctx.lineCap = ctx.lineJoin = "round";
  const grey = (v) => `rgb(${v},${v},${v})`;

  if (layer.inscription.length) {
    // Fill at full depth, then walk the outline from wide to narrow so depth
    // falls to nothing at the letter's edge: the profile a V-bit leaves.
    ctx.beginPath();
    for (const { outer, holes } of layer.inscription)
      for (const loop of [outer, ...holes]) {
        trace(ctx, loop);
        ctx.closePath();
      }
    ctx.fillStyle = grey(255);
    ctx.fill("evenodd");
    ctx.globalCompositeOperation = "source-atop";
    for (let d = 3; d > 0; d -= 0.4) {
      ctx.lineWidth = d * 2;
      ctx.strokeStyle = grey(Math.round(255 * (d / 3.4)));
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  ctx.globalCompositeOperation = "lighten";
  const steps = 6;
  for (let s = 1; s <= steps; s++) {
    ctx.strokeStyle = grey(Math.round((255 * s) / steps));
    for (const { pts, w } of layer.grooves) {
      ctx.lineWidth = Math.max(0.5, w * 1.15 * (1 - (s - 1) / steps));
      ctx.beginPath();
      trace(ctx, pts);
      ctx.stroke();
    }
  }

  const { data } = ctx.getImageData(0, 0, MAP_W, MAP_H);
  const out = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    const from = (MAP_H - 1 - y) * MAP_W, to = y * MAP_W;
    for (let x = 0; x < MAP_W; x++) {
      const i = (from + x) * 4;
      out[to + x] = (data[i] * data[i + 3]) / 255;
    }
  }
  canvas.width = canvas.height = 0;
  return dataTexture(out, MAP_W, MAP_H);
}

// Blurred outline of the sheet in front. A tight blur is the shade it leaves
// while they touch; a wide one is where light hidden behind it spills out.
function contactMap(layerInFront, radius) {
  const canvas = document.createElement("canvas");
  canvas.width = AO_W;
  canvas.height = AO_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.scale(AO_W / BOARD.w, AO_H / BOARD.h);
  ctx.fillStyle = "#fff";
  for (const { outer, holes } of layerInFront.cuts) {
    ctx.beginPath();
    for (const loop of [outer, ...holes]) {
      trace(ctx, loop);
      ctx.closePath();
    }
    ctx.fill("evenodd");
  }
  const { data } = ctx.getImageData(0, 0, AO_W, AO_H);
  let a = new Float32Array(AO_W * AO_H);
  for (let y = 0; y < AO_H; y++)
    for (let x = 0; x < AO_W; x++)
      a[y * AO_W + x] = data[((AO_H - 1 - y) * AO_W + x) * 4 + 3];

  const blur = (src, stride, count, lineStride, lines, r) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) {
      const at = (i) => src[l * lineStride + Math.max(0, Math.min(count - 1, i)) * stride];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < count; i++) {
        out[l * lineStride + i * stride] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return out;
  };
  for (let pass = 0; pass < 3; pass++) {
    a = blur(a, 1, AO_W, AO_W, AO_H, radius);
    a = blur(a, AO_W, AO_H, 1, AO_W, radius);
  }
  return dataTexture(Uint8Array.from(a), AO_W, AO_H);
}

/* ---------- wood ---------- */

const GLSL_WOOD = /* glsl */ `
  uniform vec3 uBase, uDark;
  uniform float uSeed, uRings, uGrain, uContact, uHasContact, uGlow, uInlay, uLit, uIsBacking;
  uniform sampler2D uGroove, uContactMap, uSpillMap;
  varying vec3 vBoard;
  varying vec3 vFace;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Fade a pattern out as its cells shrink below a pixel.
  float legible(float cells) { return 1.0 - smoothstep(0.35, 0.95, cells); }

  vec2 boardUv() { return vBoard.xy / vec2(${W.toFixed(2)}, ${H.toFixed(2)}) + 0.5; }

  // x: ring tone, y: fibre tone, z: pores
  vec3 woodGrain(vec3 p) {
    vec3 q = uGrain > 0.5 ? p : vec3(p.y, p.x, p.z); // x runs along the grain
    q += vec3(uSeed * 17.3, uSeed * 5.1, 0.0);
    float wander = noise(vec2(q.x * 0.16, q.y * 0.35)) * 1.5
                 + noise(vec2(q.x * 0.5, q.y * 1.1)) * 0.28;
    float across = q.y - uSeed * 5.1 + sin(uSeed * 9.0) * 2.4;
    float r = length(vec2(across + wander, 1.6 + q.z * 0.9 + q.x * 0.035)) * uRings;
    float w = fwidth(r);
    float ring = fract(r);
    ring = smoothstep(0.0, 0.82, ring) * (1.0 - smoothstep(0.9, 1.0, ring));
    ring = mix(0.42, ring, legible(w * 1.6));
    ring *= 0.65 + 0.35 * hash(vec2(floor(r), uSeed));

    vec2 f1 = vec2(q.x * 1.3, (q.y + wander * 0.25) * 34.0 + q.z * 30.0);
    vec2 f2 = vec2(q.x * 2.6, (q.y + wander * 0.25) * 90.0 + q.z * 70.0);
    float fibre = mix(0.5, noise(f1), legible(fwidth(f1.y))) * 0.6
                + mix(0.5, noise(f2), legible(fwidth(f2.y))) * 0.4;

    vec2 pc = vec2(q.x * 5.0, (q.y + wander * 0.25) * 62.0 + q.z * 50.0);
    float pores = smoothstep(0.80, 0.95, noise(pc)) * legible(fwidth(pc.y));
    return vec3(ring, fibre, pores);
  }
`;

function woodMaterial(layer, index, front) {
  const wood = WOODS[layer.wood];
  const uniforms = {
    uBase: { value: new THREE.Color(wood.base) },
    uDark: { value: new THREE.Color(wood.dark) },
    uSeed: { value: index * 0.731 + 0.37 },
    uRings: { value: wood.rings },
    uGrain: { value: layer.grain },
    uGroove: { value: grooveMap(layer) },
    uContactMap: { value: front ? contactMap(front, 2) : null },
    uSpillMap: { value: front ? contactMap(front, 24) : null },
    uHasContact: { value: front ? 1 : 0 },
    uContact: { value: 1 },
    uGlow: { value: GLOW[index] },
    uIsBacking: { value: index === 0 ? 1 : 0 },
    uLit: { value: 0 },
    uInlay: { value: layer.inscription.length ? 1 : 0 },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: wood.rough, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBoard;\nvarying vec3 vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBoard = position;\nvFace = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + GLSL_WOOD)
      .replace("#include <color_fragment>", /* glsl */ `
        float isFace = smoothstep(0.85, 0.99, vFace.z);
        vec3 grain = woodGrain(vBoard);
        float tone = grain.x * 0.62 + (grain.y - 0.5) * 0.55 + 0.12;
        vec3 wood = mix(uBase, uDark, clamp(tone, 0.0, 1.0));
        wood *= 1.0 - grain.z * 0.16;
        // Broad drift in colour, as across any real board.
        wood *= 0.95 + 0.1 * noise(vBoard.xy * 0.45 + uSeed * 9.0);

        float groove = texture2D(uGroove, boardUv()).r * isFace;
        // Dark wood hides a carved line, so the lettering is filled with maple.
        wood = mix(wood * (1.0 - 0.5 * groove), vec3(0.78, 0.62, 0.40), uInlay * smoothstep(0.12, 0.45, groove));

        // Cut edges: end grain drinks more finish, and the core ply shows.
        float edge = 1.0 - smoothstep(0.1, 0.6, abs(vFace.z));
        float ply = smoothstep(0.055, 0.07, vBoard.z) * (1.0 - smoothstep(0.125, 0.14, vBoard.z));
        wood *= mix(1.0, 0.8 - 0.1 * ply, edge);

        if (uHasContact > 0.5) {
          float shade = texture2D(uContactMap, boardUv()).r;
          wood *= 1.0 - 0.5 * shade * uContact * isFace * (1.0 - 0.75 * uLit);
        }
        diffuseColor.rgb = wood;
      `)
      .replace("#include <roughnessmap_fragment>", /* glsl */ `
        float roughnessFactor = clamp(roughness + (grain.y - 0.5) * 0.22 + groove * 0.2 + edge * 0.15, 0.0, 1.0);
      `)
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        {
          vec2 e = vec2(1.0 / ${MAP_W}.0, 1.0 / ${MAP_H}.0);
          vec2 uv = boardUv();
          vec2 slope = vec2(
            texture2D(uGroove, uv + vec2(e.x, 0.0)).r - texture2D(uGroove, uv - vec2(e.x, 0.0)).r,
            texture2D(uGroove, uv + vec2(0.0, e.y)).r - texture2D(uGroove, uv - vec2(0.0, e.y)).r
          ) * isFace;
          normal = normalize(normal + normalMatrixF * vec3(slope * 1.5, 0.0));
        }
      `)
      .replace("#include <emissivemap_fragment>", /* glsl */ `
        // The backing sheet catches a little warmth behind the star.
        vec2 fromStar = vBoard.xy - vec2(0.0, 3.07);
        float nearStar = exp(-dot(fromStar, fromStar) * 0.35);
        totalEmissiveRadiance += uIsBacking * vec3(1.0, 0.72, 0.38) * 0.75 * nearStar;

        // Backlight: strongest beside the hidden strips, softer in the open.
        const vec3 LAMP = vec3(1.0, 0.56, 0.2);
        float spill = uHasContact > 0.5 ? texture2D(uSpillMap, boardUv()).r : 0.0;
        spill = 0.42 + 1.35 * pow(spill, 0.85) * mix(0.55, 1.0, uContact);
        spill += nearStar * 0.45 * (1.0 - uIsBacking);
        vec3 lit = LAMP * diffuseColor.rgb * uGlow * spill * isFace;
        // Cut edges catch the light from behind; the lettering lets it through.
        lit += LAMP * diffuseColor.rgb * edge * (0.12 + 0.5 * uGlow);
        lit += LAMP * uInlay * smoothstep(0.12, 0.45, groove) * 0.55;
        totalEmissiveRadiance += lit * uLit;
      `)
      .replace("void main() {", "uniform mat3 normalMatrixF;\nvoid main() {");
    shader.uniforms.normalMatrixF = uniforms.normalMatrixF;
  };
  uniforms.normalMatrixF = { value: new THREE.Matrix3() };
  material.userData.uniforms = uniforms;
  return material;
}

/* ---------- scene ---------- */

// The canvas is transparent so the page's own background shows behind the wood.
// `bleed` is how many pixels of the canvas, top and bottom, are kept clear for
// the glow to fade out in.
export function createNativity(canvas, { onReady, bleed = 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 100);

  // Nothing solid is drawn behind the piece: only the shadow it casts, and the
  // light leaking out around its back.
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 80),
    new THREE.MeshStandardMaterial({ transparent: true, blending: 0 /* NoBlending */, toneMapped: false, dithering: true })
  );
  const wallLit = { value: 0 };
  wall.material.onBeforeCompile = (shader) => {
    shader.uniforms.uLit = wallLit;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vWall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall = position.xy;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vWall;\nuniform float uLit;")
      .replace("void main() {", "#include <shadowmask_pars_fragment>\nvoid main() {")
      .replace("#include <opaque_fragment>", /* glsl */ `
        vec2 q = abs(vWall - vec2(0.0, -2.75)) - vec2(5.5, 3.0);
        float box = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float away = max(0.0, vWall.y > 0.25 ? length(vWall - vec2(0.0, 0.25)) - 5.5 : box);
        float fade = 1.0 - smoothstep(0.0, 2.4, away);
        vec3 halo = vec3(1.0, 0.47, 0.13) * 0.3 * exp(-away * 2.0) * fade * fade * uLit;
        // Premultiplied: the halo adds light, the shadow takes it away.
        gl_FragColor = vec4(halo, (1.0 - getShadowMask()) * mix(0.75, 0.2, uLit));
      `);
  };
  wall.position.z = -0.02;
  wall.receiveShadow = true;
  scene.add(wall);

  const key = new THREE.DirectionalLight("#fff0dc", 2.5);
  key.position.set(-7, 11, 13);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
  key.shadow.radius = 5;
  key.shadow.intensity = 0.72;
  key.shadow.normalBias = 0.015;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const fill = new THREE.DirectionalLight("#dfe8ff", 0.45);
  fill.position.set(9, 2, 10);
  const sky = new THREE.HemisphereLight("#fff6ea", "#857566", 1.5);
  scene.add(fill, sky);
  const ROOM = [[key, 2.5, 0.42], [fill, 0.45, 0.16], [sky, 1.5, 0.3]]; // [light, day, evening]

  const sheets = LAYERS.map((layer, i) => {
    const group = new THREE.Group();
    const material = woodMaterial(layer, i, LAYERS[i + 1]);
    for (const piece of layer.cuts) {
      const mesh = new THREE.Mesh(solid(piece), material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.userData.uniforms = material.userData.uniforms;
    scene.add(group);
    return group;
  });

  /* view state: "goal" is where the visitor asked to be, "now" eases to it */
  const goal = { yaw: 0, pitch: 0, spread: 0, lit: 0 };
  const now = { ...goal };
  const LIMIT = { yaw: 0.95, pitch: 0.42 };
  let frame = 0, last = 0, stackedAt = -1;

  function layout() {
    if (stackedAt === now.spread) return;
    stackedAt = now.spread;
    sheets.forEach((sheet, i) => {
      sheet.position.z = i * (THICK + 0.02 + now.spread * SPREAD_GAP);
      sheet.userData.uniforms.uContact.value = Math.max(0, 1 - now.spread * 7);
    });
    renderer.shadowMap.needsUpdate = true;
  }

  const DAY = new THREE.Color("#fff6ea"), EVENING = new THREE.Color("#ffd29a");
  function light() {
    const t = now.lit * now.lit * (3 - 2 * now.lit);
    for (const [lamp, day, evening] of ROOM) lamp.intensity = day + (evening - day) * t;
    sky.color.copy(DAY).lerp(EVENING, t);
    for (const sheet of sheets) sheet.userData.uniforms.uLit.value = t;
    wallLit.value = t;
  }

  function aim() {
    const depth = (LAYERS.length - 1) * (THICK + now.spread * SPREAD_GAP);
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const clear = Math.max(0.5, 1 - (2 * bleed) / (canvas.clientHeight || 1));
    // Room for the board plus whatever depth swings into view as it turns.
    const wide = W * Math.cos(now.yaw) + depth * Math.abs(Math.sin(now.yaw)) + 1.1;
    const tall = H + depth * Math.abs(Math.sin(now.pitch)) + 1.2;
    const dist = Math.max(tall / 2 / (half * clear), wide / 2 / (half * camera.aspect)) + depth * 0.55
      + Math.abs(Math.sin(now.yaw)) * W * 0.4; // the near edge looms as it turns
    const target = new THREE.Vector3(0, 0, depth / 2);
    camera.position.set(
      Math.sin(now.yaw) * Math.cos(now.pitch) * dist,
      Math.sin(now.pitch) * dist,
      Math.cos(now.yaw) * Math.cos(now.pitch) * dist
    ).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    for (const sheet of sheets)
      sheet.userData.uniforms.normalMatrixF.value.getNormalMatrix(camera.matrixWorldInverse);
  }

  function draw(time) {
    frame = 0;
    const dt = last ? Math.min(0.05, (time - last) / 1000) : 0.016;
    let moving = false;
    for (const k in goal) {
      const gap = goal[k] - now[k];
      if (Math.abs(gap) < 0.0004) now[k] = goal[k];
      else {
        now[k] += gap * (1 - Math.exp(-dt * (k === "spread" ? 4.2 : k === "lit" ? 2.6 : 9)));
        moving = true;
      }
    }
    layout();
    light();
    aim();
    renderer.render(scene, camera);
    last = moving ? time : 0;
    if (moving) request();
  }
  const request = () => { frame ||= requestAnimationFrame(draw); };

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Draw in the same task, or the cleared canvas shows for a frame.
    layout();
    light();
    aim();
    renderer.render(scene, camera);
  }

  canvas.addEventListener("webglcontextrestored", () => {
    renderer.shadowMap.needsUpdate = true;
    request();
  });

  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  const api = {
    LIMIT,
    get goal() { return { ...goal }; },
    set(next, { instant = false } = {}) {
      if ("yaw" in next) goal.yaw = clamp(next.yaw, LIMIT.yaw);
      if ("pitch" in next) goal.pitch = clamp(next.pitch, LIMIT.pitch);
      if ("spread" in next) goal.spread = Math.max(0, Math.min(1, next.spread));
      if ("lit" in next) goal.lit = next.lit ? 1 : 0;
      if (instant) Object.assign(now, goal);
      request();
    },
  };
  onReady?.(api);
  new ResizeObserver(resize).observe(canvas);
  resize();
  return api;
}

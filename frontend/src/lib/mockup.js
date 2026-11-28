// Realistic logo-on-product mockups, rendered entirely in the browser (no AI service, ₹0).
//  - Perspective warp: the logo is mapped into any 4-corner area with a true projective transform.
//  - Lighting: the product photo's own highlights/shadows modulate the logo so it looks printed ON it.
//  - Finishes: colour print, laser engraving (dark / light), emboss, gold / silver foil.

export const EFFECTS = {
  print: "Colour print",
  engrave_dark: "Laser engraving – dark (wood, leather, plastic)",
  engrave_light: "Laser engraving – light (coated metal bottles)",
  emboss: "Embossing / debossing",
  foil_gold: "Gold foil",
  foil_silver: "Silver foil",
};

export const SIZE = 900; // internal canvas size (square); corners are stored as 0–1 fractions of it

// ---------- geometry ----------
// Projective map from the unit square to quad [TL, TR, BR, BL] (Heckbert).
const squareToQuad = (q) => {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3, f = y0;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; };
};

// Draw src triangle (s0,s1,s2) of `img` onto dest triangle (d0,d1,d2).
const drawTriangle = (ctx, img, s, d) => {
  const [[x0, y0], [x1, y1], [x2, y2]] = s;
  const [[u0, v0], [u1, v1], [u2, v2]] = d;
  // expand dest triangle slightly to hide hairline seams
  const cx = (u0 + u1 + u2) / 3, cy = (v0 + v1 + v2) / 3;
  const grow = (x, y) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * 0.6, y + (dy / l) * 0.6]; };
  const [e0, e1, e2] = [grow(u0, v0), grow(u1, v1), grow(u2, v2)];
  const den = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
  if (Math.abs(den) < 1e-9) return;
  const a = (u0 * (y1 - y2) + u1 * (y2 - y0) + u2 * (y0 - y1)) / den;
  const b = (v0 * (y1 - y2) + v1 * (y2 - y0) + v2 * (y0 - y1)) / den;
  const c = (u0 * (x2 - x1) + u1 * (x0 - x2) + u2 * (x1 - x0)) / den;
  const dd = (v0 * (x2 - x1) + v1 * (x0 - x2) + v2 * (x1 - x0)) / den;
  const e = (u0 * (x1 * y2 - x2 * y1) + u1 * (x2 * y0 - x0 * y2) + u2 * (x0 * y1 - x1 * y0)) / den;
  const f = (v0 * (x1 * y2 - x2 * y1) + v1 * (x2 * y0 - x0 * y2) + v2 * (x0 * y1 - x1 * y0)) / den;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(...e0); ctx.lineTo(...e1); ctx.lineTo(...e2); ctx.closePath(); ctx.clip();
  ctx.transform(a, b, c, dd, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
};

export const drawPerspective = (ctx, img, quad, steps = 14) => {
  const map = squareToQuad(quad);
  const W = img.width, H = img.height;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const u0 = i / steps, u1 = (i + 1) / steps, v0 = j / steps, v1 = (j + 1) / steps;
      const p00 = map(u0, v0), p10 = map(u1, v0), p11 = map(u1, v1), p01 = map(u0, v1);
      const s00 = [u0 * W, v0 * H], s10 = [u1 * W, v0 * H], s11 = [u1 * W, v1 * H], s01 = [u0 * W, v1 * H];
      drawTriangle(ctx, img, [s00, s10, s11], [p00, p10, p11]);
      drawTriangle(ctx, img, [s00, s11, s01], [p00, p11, p01]);
    }
  }
};

export const quadSize = (q) => {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return { w: (d(q[0], q[1]) + d(q[3], q[2])) / 2, h: (d(q[0], q[3]) + d(q[1], q[2])) / 2 };
};

export const centroid = (q) => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];

export const transformQuad = (q, { scale = 1, angle = 0, dx = 0, dy = 0 } = {}) => {
  const [cx, cy] = centroid(q);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return q.map(([x, y]) => {
    const rx = (x - cx) * scale, ry = (y - cy) * scale;
    return [cx + rx * cos - ry * sin + dx, cy + rx * sin + ry * cos + dy];
  });
};

export const pointInQuad = (pt, q) => {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [xi, yi] = q[i], [xj, yj] = q[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

// Default centred rectangle matching the logo's aspect ratio (fractions 0–1).
export const defaultCorners = (aspect = 2.5, width = 0.36) => {
  const w = width, h = Math.min(0.5, w / Math.max(aspect, 0.2));
  const x0 = 0.5 - w / 2, y0 = 0.5 - h / 2;
  return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
};

// ---------- logo preparation ----------
const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Draw the logo into a canvas with the area's aspect ratio (contain-fit, transparent padding),
 *  optionally removing a white background and recolouring it to a single colour. */
export const prepareLogo = (logo, areaAspect, { removeWhite = true, color = null, align = "center" } = {}) => {
  const H = 400, W = Math.max(40, Math.round(H * Math.min(Math.max(areaAspect, 0.2), 8)));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const s = Math.min(W / logo.width, H / logo.height);
  const free = W - logo.width * s;
  const x = align === "left" ? 0 : align === "right" ? free : free / 2;
  ctx.drawImage(logo, x, (H - logo.height * s) / 2, logo.width * s, logo.height * s);
  if (removeWhite || color) {
    try {
      const img = ctx.getImageData(0, 0, W, H);
      const d = img.data;
      const rgb = hexToRgb(color);
      for (let i = 0; i < d.length; i += 4) {
        if (removeWhite) {
          const min = Math.min(d[i], d[i + 1], d[i + 2]);
          if (min > 238) d[i + 3] = 0;
          else if (min > 215) d[i + 3] = Math.round(d[i + 3] * ((238 - min) / 23)); // soft edge
        }
        if (rgb && d[i + 3] > 0) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; }
      }
      ctx.putImageData(img, 0, 0);
    } catch { /* logo from another origin: use as is */ }
  }
  return c;
};

// ---------- rendering ----------
/** Draw the product photo contain-fit on a white square canvas. */
export const drawBase = (ctx, base, size = SIZE) => {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  if (!base) return;
  const s = Math.min(size / base.width, size / base.height);
  ctx.drawImage(base, (size - base.width * s) / 2, (size - base.height * s) / 2, base.width * s, base.height * s);
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Render the full mockup onto `canvas` (SIZE x SIZE).
 * corners: 4 points as 0–1 fractions [TL, TR, BR, BL]. Returns { realistic: bool }.
 */
export const renderMockup = (canvas, { base, logo, corners, effect = "print", color = null, opacity = 1, removeWhite = true }) => {
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  drawBase(ctx, base, SIZE);
  return { realistic: applyLayer(ctx, logo, corners, { effect, color, opacity, removeWhite }) };
};

/** Render a product photo with several layers (logos and texts) applied in order. */
export const renderLayers = (canvas, base, layers = []) => {
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  drawBase(ctx, base, SIZE);
  let realistic = true;
  for (const l of layers) {
    if (!l.img || !l.corners) continue;
    realistic = applyLayer(ctx, l.img, l.corners, l) && realistic;
  }
  return { realistic };
};

/** Apply one logo/text image onto the product already drawn on ctx. Returns false if only a flat overlay was possible. */
export const applyLayer = (ctx, logo, corners, { effect = "print", color = null, opacity = 1, removeWhite = true, align = "center" } = {}) => {
  const S = SIZE;
  if (!logo || !corners) return true;

  const quad = corners.map(([x, y]) => [x * S, y * S]);
  const { w, h } = quadSize(quad);
  const single = effect !== "print" ? null : color; // finishes other than print ignore logo colours
  const prepared = prepareLogo(logo, w / Math.max(h, 1), { removeWhite, color: single, align });

  const layer = document.createElement("canvas");
  layer.width = S; layer.height = S;
  const lctx = layer.getContext("2d", { willReadFrequently: true });
  drawPerspective(lctx, prepared, quad);

  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const bx = clamp(Math.floor(Math.min(...xs)) - 3, 0, S - 1), by = clamp(Math.floor(Math.min(...ys)) - 3, 0, S - 1);
  const bw = clamp(Math.ceil(Math.max(...xs)) + 3, 1, S) - bx, bh = clamp(Math.ceil(Math.max(...ys)) + 3, 1, S) - by;
  if (bw <= 0 || bh <= 0) return true;

  let baseData;
  try {
    baseData = ctx.getImageData(bx, by, bw, bh);
  } catch {
    // product photo can't be read (no CORS): fall back to a flat overlay
    ctx.globalAlpha = opacity; ctx.drawImage(layer, 0, 0); ctx.globalAlpha = 1;
    return false;
  }
  const L = lctx.getImageData(bx, by, bw, bh).data;
  const B = baseData.data;

  // average brightness of the surface under the logo -> relative lighting factor
  let sum = 0, n = 0;
  for (let i = 0; i < B.length; i += 4) {
    if (L[i + 3] > 20) { sum += 0.299 * B[i] + 0.587 * B[i + 1] + 0.114 * B[i + 2]; n++; }
  }
  const mean = n ? sum / n : 128;
  const alphaAt = (x, y) => (x < 0 || y < 0 || x >= bw || y >= bh ? 0 : L[(y * bw + x) * 4 + 3] / 255);
  const foil = effect === "foil_gold" ? [222, 184, 74] : effect === "foil_silver" ? [205, 208, 214] : null;

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = (y * bw + x) * 4;
      const la = L[i + 3] / 255;
      if (la <= 0.003 && effect !== "emboss") continue;
      const a = la * opacity;
      const r = B[i], g = B[i + 1], b = B[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const rel = clamp((lum + 12) / (mean + 12), 0.5, 1.45); // local light/shadow on the surface
      let tr, tg, tb;
      if (effect === "print") {
        tr = L[i] * rel; tg = L[i + 1] * rel; tb = L[i + 2] * rel;
      } else if (effect === "engrave_dark") {
        tr = r * 0.32; tg = g * 0.3; tb = b * 0.28;
      } else if (effect === "engrave_light") {
        const v = clamp(205 * rel, 120, 245);
        tr = r * 0.25 + v * 0.75; tg = g * 0.25 + v * 0.75; tb = b * 0.25 + v * 0.75;
      } else if (foil) {
        const shine = clamp(0.55 + 0.75 * (rel - 0.5) + 0.25 * Math.pow(rel, 3), 0.45, 1.6);
        tr = foil[0] * shine; tg = foil[1] * shine; tb = foil[2] * shine;
      } else if (effect === "emboss") {
        const hl = Math.max(0, la - alphaAt(x - 2, y - 2)); // lit edge (top-left)
        const sh = Math.max(0, la - alphaAt(x + 2, y + 2)); // shadow edge (bottom-right)
        const k = 1 - 0.1 * la * opacity;
        B[i] = clamp(r * k + 85 * hl * opacity - 75 * sh * opacity, 0, 255);
        B[i + 1] = clamp(g * k + 85 * hl * opacity - 75 * sh * opacity, 0, 255);
        B[i + 2] = clamp(b * k + 85 * hl * opacity - 75 * sh * opacity, 0, 255);
        continue;
      }
      B[i] = clamp(r * (1 - a) + tr * a, 0, 255);
      B[i + 1] = clamp(g * (1 - a) + tg * a, 0, 255);
      B[i + 2] = clamp(b * (1 - a) + tb * a, 0, 255);
    }
  }
  ctx.putImageData(baseData, bx, by);
  return true;
};

// ---------- text ----------
// Only fonts already on the page or built into devices (no extra downloads, so the site stays fast).
export const FONTS = {
  jakarta: ["Modern (site font)", "'Plus Jakarta Sans', system-ui, sans-serif"],
  arial: ["Clean sans", "Arial, Helvetica, sans-serif"],
  trebuchet: ["Rounded sans", "'Trebuchet MS', Verdana, sans-serif"],
  impact: ["Bold display", "Impact, 'Arial Black', sans-serif"],
  georgia: ["Classic serif", "Georgia, 'Times New Roman', serif"],
  times: ["Formal serif", "'Times New Roman', Times, serif"],
  courier: ["Typewriter", "'Courier New', Courier, monospace"],
  script: ["Handwritten", "'Brush Script MT', 'Segoe Script', 'Apple Chancery', cursive"],
};

/** Draw text (up to 3 lines) on a transparent canvas, sized tightly to the text. */
export const textToCanvas = ({ text = "", font = "jakarta", bold = false, italic = false, align = "center", color = "#111111" }) => {
  const lines = String(text).split("\n").map((l) => l.trimEnd()).filter((l, i, a) => l || a.length === 1).slice(0, 3);
  const px = 120, lh = px * 1.22;
  const fam = (FONTS[font] || FONTS.jakarta)[1];
  const spec = `${italic ? "italic " : ""}${bold ? "700" : "500"} ${px}px ${fam}`;
  const m = document.createElement("canvas").getContext("2d");
  m.font = spec;
  const widths = lines.map((l) => m.measureText(l || " ").width);
  const W = Math.max(40, Math.ceil(Math.max(...widths) + px * 0.3)), H = Math.ceil(lines.length * lh + px * 0.15);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.font = spec; ctx.fillStyle = color || "#111111"; ctx.textBaseline = "middle";
  ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";
  const x = align === "left" ? px * 0.15 : align === "right" ? W - px * 0.15 : W / 2;
  lines.forEach((l, i) => ctx.fillText(l, x, px * 0.075 + lh * (i + 0.5)));
  return c;
};

/** Fit a rectangle of the given aspect inside a (perspective) zone, centred; returns 4 corners. */
export const fitInZone = (zone, aspect, fill = 0.92, align = "center", v = 0.5) => {
  const S = 1000;
  const { w, h } = quadSize(zone.map(([x, y]) => [x * S, y * S]));
  let fw = 1, fh = 1;
  if (w / Math.max(h, 1e-6) > aspect) fw = (h * aspect) / w; else fh = w / Math.max(aspect, 1e-6) / h;
  fw *= fill; fh *= fill;
  const u0 = align === "left" ? 0.04 : align === "right" ? 0.96 - fw : (1 - fw) / 2;
  const v0 = Math.min(Math.max(v - fh / 2, 0), 1 - fh);
  const [p00, p10, p11, p01] = zone;
  const at = (u, t) => [ // bilinear point inside the zone
    (1 - u) * (1 - t) * p00[0] + u * (1 - t) * p10[0] + u * t * p11[0] + (1 - u) * t * p01[0],
    (1 - u) * (1 - t) * p00[1] + u * (1 - t) * p10[1] + u * t * p11[1] + (1 - u) * t * p01[1],
  ];
  return [at(u0, v0), at(u0 + fw, v0), at(u0 + fw, v0 + fh), at(u0, v0 + fh)];
};

export const quadArea = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;

/** A neutral "YOUR LOGO" sample used in admin when setting a product's logo area. */
export const sampleLogo = () => {
  const c = document.createElement("canvas");
  c.width = 640; c.height = 240;
  const x = c.getContext("2d");
  x.fillStyle = "#c8102e"; x.beginPath(); x.arc(120, 120, 96, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#fff"; x.font = "bold 120px Arial"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("L", 120, 128);
  x.fillStyle = "#1b1b1b"; x.font = "bold 92px Arial"; x.textAlign = "left"; x.fillText("YOUR LOGO", 236, 128);
  return c;
};

/** Watermark strip so downloaded previews aren't mistaken for production proofs. */
export const stampWatermark = (canvas, text = "MOCKUP PREVIEW — not a final production proof · Amazing Groups") => {
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, canvas.height - 40, canvas.width, 40);
  ctx.fillStyle = "#fff"; ctx.font = "600 18px Outfit, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  ctx.fillText(text, canvas.width / 2, canvas.height - 14);
};

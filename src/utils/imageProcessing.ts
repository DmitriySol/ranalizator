import type { Point, ImageTransform } from '../types';

const DEFAULT_SENSITIVITY = 0.6;

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

/**
 * Render the transformed image to an offscreen canvas (downscaled for performance).
 */
export function renderTransformedToCanvas(
  image: HTMLImageElement,
  transform: ImageTransform,
  maxSize = 900
): { canvas: HTMLCanvasElement; scale: number } | null {
  const rot = ((transform.rotation % 360) + 360) % 360;
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;

  let scale = 1;
  const maxDim = Math.max(iw, ih);
  if (maxDim > maxSize) scale = maxSize / maxDim;
  const sw = Math.round(iw * scale);
  const sh = Math.round(ih * scale);
  const outW = rot === 90 || rot === 270 ? sh : sw;
  const outH = rot === 90 || rot === 270 ? sw : sh;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, outW);
  canvas.height = Math.max(1, outH);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.save();
  ctx.filter = `brightness(${transform.brightness}) contrast(${transform.contrast})`;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  if (transform.flipH) ctx.scale(-1, 1);
  if (transform.flipV) ctx.scale(1, -1);
  const dw = rot === 90 || rot === 270 ? outH : outW;
  const dh = rot === 90 || rot === 270 ? outW : outH;
  ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  return { canvas, scale };
}

/**
 * Estimate the typical healthy skin tone: mode of (R, G, B) in likely skin regions.
 */
function estimateSkinTone(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { medR: number; medG: number; medB: number; medV: number; stdV: number } | null {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const vs: number[] = [];

  const step = Math.max(1, Math.floor(Math.min(width, height) / 200));

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const [h, s, v] = rgbToHsv(r, g, b);
      const isSkinLike =
        ((h >= 0 && h <= 55) || h >= 335) &&
        s >= 0.08 &&
        s <= 0.6 &&
        v >= 0.3 &&
        v <= 0.95 &&
        r >= g &&
        g >= b * 0.75;
      if (isSkinLike) {
        rs.push(r);
        gs.push(g);
        bs.push(b);
        vs.push(v);
      }
    }
  }

  if (vs.length < 30) return null;
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  vs.sort((a, b) => a - b);
  const mid = Math.floor(vs.length / 2);
  const medV = vs[mid];
  // Std deviation of V among skin pixels
  let sumSq = 0;
  for (const v of vs) sumSq += (v - medV) * (v - medV);
  const stdV = Math.sqrt(sumSq / vs.length);

  return {
    medR: rs[mid],
    medG: gs[mid],
    medB: bs[mid],
    medV,
    stdV,
  };
}

/**
 * Compute Otsu threshold on a "wound-likeness" score histogram.
 * Returns threshold in [0..255].
 */
function otsuThreshold(hist: number[]): number {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return 128;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > maxVar) {
      maxVar = varBetween;
      threshold = i;
    }
  }
  return threshold;
}

/**
 * Compute a "wound-likeness" score for each pixel in [0..255].
 * Higher score = more likely to be wound (differs from skin).
 * Score combines:
 *   - darkness relative to skin
 *   - redness relative to skin
 *   - saturation of red/brown hues
 *   - "not-skin" penalty
 */
function computeWoundScore(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  skin: { medR: number; medG: number; medB: number; medV: number; stdV: number } | null
): Uint8ClampedArray {
  const score = new Uint8ClampedArray(width * height);

  const skinR = skin?.medR ?? 200;
  const skinG = skin?.medG ?? 160;
  const skinB = skin?.medB ?? 140;
  const skinV = skin?.medV ?? 0.7;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const idx = y * width + x;

      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);

      // Skip near-white paper / rulers / specular highlights
      if (minC > 230 && maxC - minC < 20) {
        score[idx] = 0;
        continue;
      }

      const [h, s, v] = rgbToHsv(r, g, b);

      // 1. Darkness delta vs skin (0..1)
      const darkDelta = Math.max(0, (skinV - v) / Math.max(0.15, skinV));
      // 2. Redness delta: how much more red-shifted vs skin
      const skinRedness = (skinR - skinG) / 255;
      const pxRedness = (r - g) / 255;
      const redDelta = Math.max(0, pxRedness - skinRedness);
      // 3. RGB distance from skin (normalized)
      const dr = r - skinR;
      const dg = g - skinG;
      const db = b - skinB;
      const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db) / 441; // 441 = sqrt(3*255^2)

      // 4. Hue-based boosts
      let hueBoost = 0;
      // Red / pink (fresh wound, granulation)
      const inRed = h <= 25 || h >= 340;
      if (inRed && s > 0.15) hueBoost += 0.35 * s;
      // Brown/orange (scab)
      if (h >= 5 && h <= 45 && s > 0.15 && v < 0.6) hueBoost += 0.3;
      // Yellow (slough)
      if (h >= 35 && h <= 65 && s > 0.2) hueBoost += 0.2;
      // Very dark = necrosis boost
      if (v < 0.3) hueBoost += 0.35 * (0.3 - v) / 0.3;
      // Almost black
      if (v < 0.18) hueBoost += 0.4;

      // 5. Skin-like penalty: if pixel looks like typical skin, subtract
      let skinPenalty = 0;
      const isSkinLike =
        ((h >= 0 && h <= 50) || h >= 335) &&
        s >= 0.1 &&
        s <= 0.55 &&
        v >= skinV * 0.75 &&
        v <= 0.95 &&
        r > g &&
        rgbDist < 0.15;
      if (isSkinLike) skinPenalty = 0.6;

      // Combine
      let total =
        0.35 * darkDelta +
        0.25 * redDelta * 3 +
        0.2 * rgbDist +
        0.35 * hueBoost -
        skinPenalty;

      total = Math.max(0, Math.min(1, total));
      score[idx] = Math.round(total * 255);
    }
  }

  return score;
}

/**
 * Create a binary mask using: Otsu threshold on the wound-score map, biased by sensitivity.
 *
 * sensitivity 0..1: at 0 = very strict (only obvious wounds), at 1 = permissive.
 */
function createWoundMask(imageData: ImageData, sensitivity: number): Uint8Array {
  const { data, width, height } = imageData;
  const mask = new Uint8Array(width * height);

  const skin = estimateSkinTone(data, width, height);
  const score = computeWoundScore(data, width, height, skin);

  // Build histogram (skip zeros — background/skin)
  const hist = new Array(256).fill(0);
  for (let i = 0; i < score.length; i++) {
    if (score[i] > 0) hist[score[i]]++;
  }

  // Otsu threshold
  const otsu = otsuThreshold(hist);

  // Sensitivity shifts the threshold: higher sensitivity = lower threshold = more pixels
  // At sens=0.5 → use Otsu directly. At sens=1 → threshold = otsu * 0.5.
  const sensBias = 1.4 - sensitivity * 0.9; // 1.4..0.5
  let threshold = Math.max(30, Math.min(220, Math.round(otsu * sensBias)));

  // If Otsu produced a very low value (image with big obvious wound), keep it
  // If Otsu produced very high value (mostly skin), also lower a bit at high sens
  if (sensitivity > 0.7 && threshold > 100) {
    threshold = Math.max(60, threshold - 30);
  }

  for (let i = 0; i < score.length; i++) {
    if (score[i] >= threshold) mask[i] = 1;
  }

  return mask;
}

function morphology(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const dilate = (src: Uint8Array) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dy = -radius; dy <= radius && !hit; dy++) {
          for (let dx = -radius; dx <= radius && !hit; dx++) {
            if (dx * dx + dy * dy > radius * radius) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            if (src[ny * w + nx]) hit = 1;
          }
        }
        out[y * w + x] = hit;
      }
    }
    return out;
  };
  const erode = (src: Uint8Array) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let miss = 0;
        for (let dy = -radius; dy <= radius && !miss; dy++) {
          for (let dx = -radius; dx <= radius && !miss; dx++) {
            if (dx * dx + dy * dy > radius * radius) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
              miss = 1;
              break;
            }
            if (!src[ny * w + nx]) miss = 1;
          }
        }
        out[y * w + x] = miss ? 0 : 1;
      }
    }
    return out;
  };
  let m = erode(dilate(mask));
  m = dilate(erode(m));
  return m;
}

function connectedComponents(
  mask: Uint8Array,
  w: number,
  h: number
): { labels: Int32Array; sizes: Int32Array } {
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  let nextLabel = 1;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    while (parent[x] !== root) {
      const t = parent[x];
      parent[x] = root;
      x = t;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    }
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const nbrs: number[] = [];
      if (x > 0 && labels[i - 1]) nbrs.push(labels[i - 1]);
      if (y > 0 && labels[i - w]) nbrs.push(labels[i - w]);
      if (x > 0 && y > 0 && labels[i - w - 1]) nbrs.push(labels[i - w - 1]);
      if (x < w - 1 && y > 0 && labels[i - w + 1]) nbrs.push(labels[i - w + 1]);
      if (nbrs.length === 0) {
        labels[i] = nextLabel;
        parent[nextLabel] = nextLabel;
        nextLabel++;
      } else {
        const l = Math.min(...nbrs);
        labels[i] = l;
        for (const n of nbrs) if (n !== l) union(n, l);
      }
    }
  }

  const sizes = new Int32Array(nextLabel);
  for (let i = 0; i < w * h; i++) {
    if (mask[i]) {
      labels[i] = find(labels[i]);
      sizes[labels[i]]++;
    } else {
      labels[i] = 0;
    }
  }
  return { labels, sizes };
}

function traceContour(
  labels: Int32Array,
  w: number,
  h: number,
  target: number
): Point[] {
  let sx = -1, sy = -1;
  outer: for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (labels[y * w + x] === target) {
        sx = x;
        sy = y;
        break outer;
      }
    }
  }
  if (sx < 0) return [];

  const dirs = [
    [0, -1], [1, -1], [1, 0], [1, 1],
    [0, 1], [-1, 1], [-1, 0], [-1, -1],
  ];

  const points: Point[] = [];
  let cx = sx;
  let cy = sy;
  // Moore neighbourhood tracing. Scan clockwise from the previous background
  // neighbour; carry that neighbour across the step into the next pixel.
  let backX = sx - 1;
  let backY = sy;
  let firstX = -1;
  let firstY = -1;
  for (let step = 0; step < 8 * w * h; step++) {
    const start = dirs.findIndex(([dx, dy]) => cx + dx === backX && cy + dy === backY);
    let next = -1;
    for (let offset = 1; offset <= 8; offset++) {
      const direction = (start + offset) % 8;
      const nx = cx + dirs[direction][0];
      const ny = cy + dirs[direction][1];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && labels[ny * w + nx] === target) {
        next = direction;
        break;
      }
    }
    if (next < 0) return [];
    const nx = cx + dirs[next][0];
    const ny = cy + dirs[next][1];
    if (cx === sx && cy === sy && nx === firstX && ny === firstY) return points;
    if (step === 0) { firstX = nx; firstY = ny; }
    points.push({x: cx, y: cy});
    const previous = dirs[(next + 7) % 8];
    backX = cx + previous[0];
    backY = cy + previous[1];
    cx = nx;
    cy = ny;
  }
  return [];
}

function rdp(points: Point[], eps: number): Point[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const rec = (lo: number, hi: number) => {
    let maxD = 0;
    let idx = -1;
    const a = points[lo];
    const b = points[hi];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    for (let k = lo + 1; k < hi; k++) {
      const p = points[k];
      let d: number;
      if (lenSq === 0) d = Math.hypot(p.x - a.x, p.y - a.y);
      else {
        const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
        d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
      }
      if (d > maxD) {
        maxD = d;
        idx = k;
      }
    }
    if (maxD > eps && idx !== -1) {
      keep[idx] = 1;
      rec(lo, idx);
      rec(idx, hi);
    }
  };
  rec(0, points.length - 1);
  return points.filter((_, i) => keep[i]);
}

export interface AutoDetectResult {
  points: Point[];
  pixelCount: number;
}

/**
 * Return a preview of the mask overlaid on the image as a data URL,
 * useful for user debugging when auto-detection fails.
 */
export function getDetectionPreview(
  image: HTMLImageElement,
  transform: ImageTransform,
  sensitivity: number
): { dataUrl: string; foundPixels: number } | null {
  const rendered = renderTransformedToCanvas(image, transform);
  if (!rendered) return null;
  const { canvas } = rendered;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let mask = createWoundMask(imageData, sensitivity);
  const morphR = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 140));
  mask = morphology(mask, canvas.width, canvas.height, morphR);

  // Overlay mask in red on the image
  let foundPixels = 0;
  const overlay = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      const p = i * 4;
      // Red highlight (mix with original)
      overlay.data[p] = Math.min(255, overlay.data[p] * 0.4 + 255 * 0.6);
      overlay.data[p + 1] = Math.floor(overlay.data[p + 1] * 0.4);
      overlay.data[p + 2] = Math.floor(overlay.data[p + 2] * 0.4);
      foundPixels++;
    }
  }
  ctx.putImageData(overlay, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), foundPixels };
}

/**
 * Auto-detects the wound and returns polygon points in ORIGINAL (pre-transform) image coordinates.
 */
export function autoDetectWound(
  image: HTMLImageElement,
  transform: ImageTransform,
  sensitivity: number = DEFAULT_SENSITIVITY
): AutoDetectResult | null {
  const rendered = renderTransformedToCanvas(image, transform);
  if (!rendered) return null;
  const { canvas, scale } = rendered;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let mask = createWoundMask(imageData, sensitivity);
  // Slightly larger kernel to fuse adjacent wound tissue patches (necrosis + edge inflammation)
  const morphR = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 140));
  mask = morphology(mask, canvas.width, canvas.height, morphR);

  const { labels, sizes } = connectedComponents(mask, canvas.width, canvas.height);
  let bestLabel = 0;
  let bestSize = 0;
  for (let i = 1; i < sizes.length; i++) {
    if (sizes[i] > bestSize) {
      bestSize = sizes[i];
      bestLabel = i;
    }
  }
  // Minimum size: at least 0.05% of the image area, or 30 pixels
  const minSize = Math.max(30, Math.floor(canvas.width * canvas.height * 0.0005));
  if (bestLabel === 0 || bestSize < minSize) return null;

  const contour = traceContour(labels, canvas.width, canvas.height, bestLabel);
  if (contour.length < 3) return null;

  const eps = Math.max(1.2, Math.min(canvas.width, canvas.height) / 220);
  const simplified = rdp(contour, eps);
  if (simplified.length < 3) return null;

  // Convert from downscaled post-transform coords to pre-transform original coords
  const originalPts = renderedToOriginal(simplified, image, transform, scale);

  return {
    points: originalPts,
    pixelCount: Math.round(bestSize / (scale * scale)),
  };
}

/**
 * Convert rendered (downscaled, post-transform) points back to original image coordinates.
 * Uses the same inverse matrix as ImageCanvas.displayToOriginal at zoom=1 (renderScale replaces zoom).
 */
function renderedToOriginal(
  pts: Point[],
  image: HTMLImageElement,
  transform: ImageTransform,
  renderScale: number
): Point[] {
  const rot = ((transform.rotation % 360) + 360) % 360;
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  const isRotated = rot === 90 || rot === 270;
  // dispW/dispH are the canvas dimensions at renderScale
  const dispW = (isRotated ? ih : iw) * renderScale;
  const dispH = (isRotated ? iw : ih) * renderScale;
  const dw = iw * renderScale;
  const dh = ih * renderScale;

  return pts.map((p) => {
    // Points are in rendered (downscaled) canvas coords, already post-transform.
    // Step 1: reverse translate(dispW/2, dispH/2)
    const cx = p.x - dispW / 2;
    const cy = p.y - dispH / 2;
    // Step 2: reverse rotation
    const theta = (-rot * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const rx = cos * cx - sin * cy;
    const ry = sin * cx + cos * cy;
    // Step 3: reverse flip
    const sx = transform.flipH ? -rx : rx;
    const sy = transform.flipV ? -ry : ry;
    // Step 4: reverse draw offset and downscale
    const ox = (sx + dw / 2) / renderScale;
    const oy = (sy + dh / 2) / renderScale;
    return { x: ox, y: oy };
  });
}

export { DEFAULT_SENSITIVITY };

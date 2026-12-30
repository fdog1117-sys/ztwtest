import { ExpressionSummary, Point2D, RectBox } from '../types';
import {
  ZUOTIWANG_IMAGE_URL,
  ZUOTIWANG_LANDMARKS_68,
  ZUOTIWANG_TARGET_PROFILE,
} from './zuotiwangReference';

interface ReferenceTemplate {
  size: number;
  fullLuma: Float32Array;
  fullRgba: Uint8ClampedArray;
  fullBlur: Float32Array;
  faceBlur: Float32Array;
  srcW: number;
  srcH: number;
}

const TEMPLATE_SIZE = 64;
const REF_FACE_CROP = { x: 185, y: 55, width: 410, height: 490 };

let refTemplatePromise: Promise<ReferenceTemplate | null> | null = null;

function boxBlur(src: Float32Array, size: number, radius: number): Float32Array {
  const tmp = new Float32Array(size * size);
  const dst = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let count = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = x + k;
        if (nx >= 0 && nx < size) {
          sum += src[y * size + nx];
          count++;
        }
      }
      tmp[y * size + x] = sum / count;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let count = 0;
      for (let k = -radius; k <= radius; k++) {
        const ny = y + k;
        if (ny >= 0 && ny < size) {
          sum += tmp[ny * size + x];
          count++;
        }
      }
      dst[y * size + x] = sum / count;
    }
  }
  return dst;
}

function extractPatch(
  source: HTMLImageElement | HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  outSize: number
): { rgba: Uint8ClampedArray; luma: Float32Array; blur: Float32Array; whiteFrac: number } {
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = new Uint8ClampedArray(outSize * outSize * 4);
  const luma = new Float32Array(outSize * outSize);
  if (!ctx) return { rgba, luma, blur: luma, whiteFrac: 0 };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outSize, outSize);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outSize, outSize);
  const data = ctx.getImageData(0, 0, outSize, outSize).data;
  rgba.set(data);

  let whiteCount = 0;
  for (let i = 0; i < outSize * outSize; i++) {
    const p = i * 4;
    const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    luma[i] = l;
    if (l > 225) whiteCount++;
  }
  const blur = boxBlur(boxBlur(luma, outSize, 2), outSize, 2);
  return { rgba, luma, blur, whiteFrac: whiteCount / (outSize * outSize) };
}

function computeNcc(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-6 ? num / den : 0;
}

function computeRgbMae(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const pixels = Math.min(a.length, b.length) / 4;
  if (pixels <= 0) return 255;
  let sum = 0;
  for (let i = 0; i < pixels; i++) {
    const p = i * 4;
    sum += Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]);
  }
  return sum / (pixels * 3);
}

function loadReferenceTemplate(): Promise<ReferenceTemplate | null> {
  if (!refTemplatePromise) {
    refTemplatePromise = new Promise<ReferenceTemplate | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const full = extractPatch(img, 0, 0, srcW, srcH, TEMPLATE_SIZE);
        const scaleX = srcW / 813;
        const scaleY = srcH / 668;
        const face = extractPatch(
          img,
          REF_FACE_CROP.x * scaleX,
          REF_FACE_CROP.y * scaleY,
          REF_FACE_CROP.width * scaleX,
          REF_FACE_CROP.height * scaleY,
          TEMPLATE_SIZE
        );
        resolve({
          size: TEMPLATE_SIZE,
          fullLuma: full.luma,
          fullRgba: full.rgba,
          fullBlur: full.blur,
          faceBlur: face.blur,
          srcW,
          srcH,
        });
      };
      img.onerror = () => resolve(null);
      img.src = ZUOTIWANG_IMAGE_URL;
    });
  }
  return refTemplatePromise;
}

/**
 * Checks whether the uploaded image is the reference sketch itself (exact, resized,
 * re-encoded, screenshot, or cropped copy). Returns similarity in [92, 100] or null.
 */
export async function computeReferenceImageMatch(
  source: HTMLImageElement | HTMLCanvasElement,
  detectedBox?: RectBox
): Promise<number | null> {
  const tpl = await loadReferenceTemplate();
  if (!tpl) return null;

  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (srcW < 8 || srcH < 8) return null;

  // 1) Exact / resized / re-encoded full-image check
  const full = extractPatch(source, 0, 0, srcW, srcH, tpl.size);
  const nccFull = computeNcc(full.luma, tpl.fullLuma);
  const maeFull = computeRgbMae(full.rgba, tpl.fullRgba);
  if (nccFull >= 0.96 && maeFull <= 14) {
    return 100;
  }

  // 2) Line-art screenshot / cropped copy check (blurred NCC tolerates thin-line shifts)
  let bestBlurNcc = computeNcc(full.blur, tpl.fullBlur);
  let maxWhiteFrac = full.whiteFrac;

  // Only run multi-crop line-art search when the image looks like a white-canvas sketch
  if (full.whiteFrac >= 0.4) {
    const faceCandidates = [
      { wFrac: 1.0, hFrac: 1.0, ox: 0, oy: 0 },
      { wFrac: 0.78, hFrac: 0.94, ox: 0.11, oy: 0.03 },
      { wFrac: 0.82, hFrac: 0.88, ox: 0.09, oy: 0.06 },
      { wFrac: 0.72, hFrac: 0.84, ox: 0.14, oy: 0.05 },
      { wFrac: 0.65, hFrac: 0.85, ox: 0.17, oy: 0.05 },
      { wFrac: 0.9, hFrac: 0.9, ox: 0.05, oy: 0.04 },
    ];
    for (const c of faceCandidates) {
      const p = extractPatch(
        source,
        srcW * c.ox,
        srcH * c.oy,
        srcW * c.wFrac,
        srcH * c.hFrac,
        tpl.size
      );
      bestBlurNcc = Math.max(
        bestBlurNcc,
        computeNcc(p.blur, tpl.faceBlur),
        computeNcc(p.blur, tpl.fullBlur)
      );
      maxWhiteFrac = Math.max(maxWhiteFrac, p.whiteFrac);
    }

    if (detectedBox) {
      const padX = detectedBox.width * 0.35;
      const padTop = detectedBox.height * 0.55;
      const padBottom = detectedBox.height * 0.25;
      const sx = Math.max(0, detectedBox.x - padX);
      const sy = Math.max(0, detectedBox.y - padTop);
      const sw = Math.min(srcW - sx, detectedBox.width + padX * 2);
      const sh = Math.min(srcH - sy, detectedBox.height + padTop + padBottom);
      const fp = extractPatch(source, sx, sy, sw, sh, tpl.size);
      bestBlurNcc = Math.max(bestBlurNcc, computeNcc(fp.blur, tpl.faceBlur));
      maxWhiteFrac = Math.max(maxWhiteFrac, fp.whiteFrac);
    }

    if (bestBlurNcc >= 0.91 && maxWhiteFrac >= 0.5) {
      return 100;
    }
    if (bestBlurNcc >= 0.78 && maxWhiteFrac >= 0.5) {
      const t = clamp((bestBlurNcc - 0.78) / (0.91 - 0.78), 0, 1);
      return clamp(92 + t * 7.9, 92, 99.9);
    }
  }

  return null;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const dist = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);

function avgPoint(pts: Point2D[]): Point2D {
  const sum = pts.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / pts.length, y: sum.y / pts.length };
}

function clampRect(r: RectBox, maxW: number, maxH: number): RectBox {
  const x = Math.max(0, Math.min(maxW - 1, Math.round(r.x)));
  const y = Math.max(0, Math.min(maxH - 1, Math.round(r.y)));
  const width = Math.max(1, Math.min(maxW - x, Math.round(r.width)));
  const height = Math.max(1, Math.min(maxH - y, Math.round(r.height)));
  return { x, y, width, height };
}

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function computeEar(eyePts: Point2D[]): number {
  const v1 = dist(eyePts[1], eyePts[5]);
  const v2 = dist(eyePts[2], eyePts[4]);
  const h = Math.max(1e-3, dist(eyePts[0], eyePts[3]));
  return (v1 + v2) / (2 * h);
}

function sampleSobelStats(
  luma: Float32Array,
  w: number,
  h: number,
  rect: RectBox,
  referenceLuma?: number
): { mean: number; p90: number; brightPeak: number; refDarkFrac: number } {
  const x0 = Math.max(1, Math.round(rect.x));
  const y0 = Math.max(1, Math.round(rect.y));
  const x1 = Math.min(w - 2, Math.round(rect.x + rect.width));
  const y1 = Math.min(h - 2, Math.round(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) {
    return { mean: 0, p90: 0, brightPeak: 0, refDarkFrac: 0 };
  }

  const grads: number[] = [];
  let lumSum = 0;
  let maxLum = 0;
  let refDarkCount = 0;
  let count = 0;
  const refLum = referenceLuma ?? 128;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lum = luma[y * w + x];
      lumSum += lum;
      if (lum > maxLum) maxLum = lum;
      if (lum < refLum - 46) refDarkCount++;

      const gx =
        -luma[(y - 1) * w + (x - 1)] +
        luma[(y - 1) * w + (x + 1)] -
        2 * luma[y * w + (x - 1)] +
        2 * luma[y * w + (x + 1)] -
        luma[(y + 1) * w + (x - 1)] +
        luma[(y + 1) * w + (x + 1)];
      const gy =
        -luma[(y - 1) * w + (x - 1)] -
        2 * luma[(y - 1) * w + x] -
        luma[(y - 1) * w + (x + 1)] +
        luma[(y + 1) * w + (x - 1)] +
        2 * luma[(y + 1) * w + x] +
        luma[(y + 1) * w + (x + 1)];

      grads.push(Math.hypot(gx, gy) / 4);
      count++;
    }
  }

  const mean = grads.reduce((a, b) => a + b, 0) / Math.max(1, count);
  grads.sort((a, b) => a - b);
  const p90 = grads[Math.floor(grads.length * 0.9)] ?? mean;
  const meanLum = lumSum / Math.max(1, count);

  return {
    mean,
    p90,
    brightPeak: clamp((maxLum - meanLum) / 90, 0, 1),
    refDarkFrac: refDarkCount / Math.max(1, count),
  };
}

function sampleColorStats(
  rgba: Uint8ClampedArray,
  luma: Float32Array,
  w: number,
  h: number,
  rect: RectBox
) {
  const x0 = Math.max(0, Math.round(rect.x));
  const y0 = Math.max(0, Math.round(rect.y));
  const x1 = Math.min(w - 1, Math.round(rect.x + rect.width));
  const y1 = Math.min(h - 1, Math.round(rect.y + rect.height));
  let lSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let n = 0;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = (y * w + x) * 4;
      rSum += rgba[p];
      gSum += rgba[p + 1];
      bSum += rgba[p + 2];
      lSum += luma[y * w + x];
      n++;
    }
  }

  if (n === 0) return { lumaMean: 128, rMean: 128, gMean: 128, bMean: 128 };
  return { lumaMean: lSum / n, rMean: rSum / n, gMean: gSum / n, bMean: bSum / n };
}

function computeProcrustesSimilarity(a: Point2D[], b: Point2D[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0.5;

  const meanA = a.reduce((acc, p) => ({ x: acc.x + p.x / n, y: acc.y + p.y / n }), { x: 0, y: 0 });
  const meanB = b.reduce((acc, p) => ({ x: acc.x + p.x / n, y: acc.y + p.y / n }), { x: 0, y: 0 });

  const cA = a.slice(0, n).map((p) => ({ x: p.x - meanA.x, y: p.y - meanA.y }));
  const cB = b.slice(0, n).map((p) => ({ x: p.x - meanB.x, y: p.y - meanB.y }));

  const normA = Math.sqrt(cA.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / n) || 1;
  const normB = Math.sqrt(cB.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / n) || 1;

  const nA = cA.map((p) => ({ x: p.x / normA, y: p.y / normA }));
  const nB = cB.map((p) => ({ x: p.x / normB, y: p.y / normB }));

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += nA[i].x * nB[i].y - nA[i].y * nB[i].x;
    den += nA[i].x * nB[i].x + nA[i].y * nB[i].y;
  }
  const theta = Math.atan2(num, den);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  let sqDist = 0;
  for (let i = 0; i < n; i++) {
    const rx = nA[i].x * cosT - nA[i].y * sinT;
    const ry = nA[i].x * sinT + nA[i].y * cosT;
    sqDist += (rx - nB[i].x) ** 2 + (ry - nB[i].y) ** 2;
  }
  const rmsd = Math.sqrt(sqDist / n);
  return clamp(Math.exp(-rmsd / 0.25), 0.15, 0.996);
}

/**
 * Scores an uploaded photo face directly against the user's 做题王 reference sketch.
 */
export function scoreFaceAgainstZuotiwang(
  source: HTMLImageElement | HTMLCanvasElement,
  landmarks: Point2D[],
  expressions: ExpressionSummary
): number {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const pts = landmarks.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  let rgba = new Uint8ClampedArray(w * h * 4);
  const luma = new Float32Array(w * h);

  if (ctx) {
    ctx.drawImage(source, 0, 0, w, h);
    rgba = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    }
  }

  const leftEyePts = pts.slice(36, 42);
  const rightEyePts = pts.slice(42, 48);
  const leftEyeCenter = avgPoint(leftEyePts);
  const rightEyeCenter = avgPoint(rightEyePts);
  const eyeDist = Math.max(10, dist(leftEyeCenter, rightEyeCenter));
  const rollAngleRad = Math.atan2(
    rightEyeCenter.y - leftEyeCenter.y,
    rightEyeCenter.x - leftEyeCenter.x
  );

  const browMidY = (pts[19].y + pts[24].y) / 2;
  const noseBase = pts[30];
  const chin = pts[8];
  const faceHeightLower = Math.max(20, chin.y - pts[27].y);
  const jawWidth = Math.max(20, dist(pts[0], pts[16]));
  const lowerJawWidth = dist(pts[4], pts[12]);

  // 1) Glasses (strongest hallmark of the 做题王 sketch)
  const bridgeRect = clampRect(
    {
      x: pts[39].x + (pts[42].x - pts[39].x) * 0.12,
      y: Math.min(pts[27].y, (leftEyeCenter.y + rightEyeCenter.y) / 2) - eyeDist * 0.16,
      width: (pts[42].x - pts[39].x) * 0.76,
      height: eyeDist * 0.34,
    },
    w,
    h
  );
  const leftRimRect = clampRect(
    {
      x: pts[36].x - eyeDist * 0.24,
      y: leftEyeCenter.y - eyeDist * 0.22,
      width: eyeDist * 0.66,
      height: eyeDist * 0.44,
    },
    w,
    h
  );
  const rightRimRect = clampRect(
    {
      x: pts[42].x - eyeDist * 0.08,
      y: rightEyeCenter.y - eyeDist * 0.22,
      width: eyeDist * 0.66,
      height: eyeDist * 0.44,
    },
    w,
    h
  );
  const cheekBaseRect = clampRect(
    {
      x: (pts[1].x + pts[3].x) * 0.5,
      y: Math.max(leftEyeCenter.y + eyeDist * 0.38, pts[29].y),
      width: eyeDist * 0.34,
      height: eyeDist * 0.22,
    },
    w,
    h
  );
  const lowerLeftRect = clampRect(
    {
      x: pts[36].x - eyeDist * 0.08,
      y: pts[41].y + eyeDist * 0.08,
      width: eyeDist * 0.46,
      height: eyeDist * 0.24,
    },
    w,
    h
  );
  const lowerRightRect = clampRect(
    {
      x: pts[42].x - eyeDist * 0.02,
      y: pts[46].y + eyeDist * 0.08,
      width: eyeDist * 0.46,
      height: eyeDist * 0.24,
    },
    w,
    h
  );

  const cheekColor = sampleColorStats(rgba, luma, w, h, cheekBaseRect);
  const bridgeSobel = sampleSobelStats(luma, w, h, bridgeRect, cheekColor.lumaMean);
  const leftRimSobel = sampleSobelStats(luma, w, h, leftRimRect, cheekColor.lumaMean);
  const rightRimSobel = sampleSobelStats(luma, w, h, rightRimRect, cheekColor.lumaMean);
  const cheekSobel = sampleSobelStats(luma, w, h, cheekBaseRect, cheekColor.lumaMean);
  const lowerLeftSobel = sampleSobelStats(luma, w, h, lowerLeftRect, cheekColor.lumaMean);
  const lowerRightSobel = sampleSobelStats(luma, w, h, lowerRightRect, cheekColor.lumaMean);

  const baselineGrad = Math.max(2.8, cheekSobel.mean);
  const rimGrad = (leftRimSobel.mean + rightRimSobel.mean) / 2;
  const edgeRatio = (bridgeSobel.mean * 1.4 + rimGrad * 0.6) / (2 * baselineGrad);
  const bridgeP90Ratio = bridgeSobel.p90 / Math.max(5.5, cheekSobel.p90);
  const lowerRimRatio =
    ((lowerLeftSobel.p90 + lowerRightSobel.p90) / 2) / Math.max(5.5, cheekSobel.p90);
  const lowerRefDark = (lowerLeftSobel.refDarkFrac + lowerRightSobel.refDarkFrac) / 2;

  const bridgeColor = sampleColorStats(rgba, luma, w, h, bridgeRect);
  const bridgeDarkness = clamp((cheekColor.lumaMean - bridgeColor.lumaMean) / 48, 0, 1);
  const frameDarkSignal = clamp(bridgeSobel.refDarkFrac * 2.4 + lowerRefDark * 2.8, 0, 1);

  const bridgePeakScore = clamp(
    0.36 * clamp((bridgeP90Ratio - 1.1) / 2.4, 0, 1) +
      0.24 * clamp((lowerRimRatio - 1.02) / 2.1, 0, 1) +
      0.4 * Math.max(bridgeDarkness, frameDarkSignal),
    0,
    1
  );
  const rawGlasses =
    0.4 * clamp((edgeRatio - 1.15) / 2.2, 0, 1) +
    0.44 * bridgePeakScore +
    0.16 *
      clamp(
        ((bridgeSobel.brightPeak + leftRimSobel.brightPeak + rightRimSobel.brightPeak) / 3 - 0.34) /
          0.48,
        0,
        1
      );
  const glasses = clamp(0.08 + rawGlasses * 0.9, 0.08, 0.97);

  // 2) Tall bare forehead (referenced against clean cheek skin)
  const scanCols = [pts[19].x, pts[20].x, (pts[21].x + pts[22].x) / 2, pts[23].x, pts[24].x];
  const browAnchorY = Math.min(pts[19].y, pts[24].y);
  const maxScanUp = Math.min(browAnchorY - 2, faceHeightLower * 0.92);
  const detectedTopYs: number[] = [];

  for (const rawX of scanCols) {
    const cx = Math.max(2, Math.min(w - 3, Math.round(rawX)));
    let hitY = Math.max(2, browAnchorY - maxScanUp * 0.68);
    const stepStart = Math.max(4, Math.round(browAnchorY - faceHeightLower * 0.08));
    const stepEnd = Math.max(2, Math.round(browAnchorY - maxScanUp));

    let streak = 0;
    for (let y = stepStart; y >= stepEnd; y -= 2) {
      let dSum = 0;
      let sN = 0;
      for (let dx = -2; dx <= 2; dx++) {
        const px = Math.max(0, Math.min(w - 1, cx + dx));
        const p = (y * w + px) * 4;
        dSum += Math.hypot(
          rgba[p] - cheekColor.rMean,
          rgba[p + 1] - cheekColor.gMean,
          rgba[p + 2] - cheekColor.bMean
        );
        sN++;
      }
      const isHair = dSum / Math.max(1, sN) > 54 && luma[y * w + cx] < cheekColor.lumaMean - 22;
      if (isHair) {
        streak++;
        if (streak >= 2) {
          hitY = y + 2;
          break;
        }
      } else {
        streak = 0;
      }
    }
    detectedTopYs.push(hitY);
  }
  const foreheadHeight = Math.max(6, browMidY - median(detectedTopYs));
  const foreheadRatio = clamp(foreheadHeight / faceHeightLower, 0.14, 0.85);
  const forehead = clamp((foreheadRatio - 0.12) / 0.45, 0.18, 0.96);

  // 3) Slender narrow eyes (matches sketch's calm narrow eyes EAR ≈ 0.21)
  const avgEar = (computeEar(leftEyePts) + computeEar(rightEyePts)) / 2;
  const eyeNarrowness = clamp(1 - Math.abs(avgEar - 0.215) / 0.145, 0.12, 0.97);

  // 4) Slender elongated face & tapered chin matching sketch proportions
  const faceAspect = (foreheadHeight * 0.42 + faceHeightLower) / jawWidth;
  const jawTaper = lowerJawWidth / jawWidth;
  const aspectScore = clamp(1 - Math.abs(faceAspect - 1.12) / 0.42, 0.2, 1);
  const taperScore = clamp(1 - Math.abs(jawTaper - 0.72) / 0.22, 0.2, 1);
  const faceShape = clamp(0.6 * aspectScore + 0.4 * taperScore, 0.15, 0.97);

  // 5) Calm neutral or faint closed smile (penalizes wide open laugh/surprise)
  const mouthWidth = Math.max(10, dist(pts[48], pts[54]));
  const mouthOpen = dist(pts[62], pts[66]) / mouthWidth;
  const subtleClosedSmile = expressions.happy * (mouthOpen < 0.08 ? 0.35 : 0);
  const rawCalm =
    expressions.neutral * 0.95 +
    subtleClosedSmile -
    Math.max(0, mouthOpen - 0.08) * 3.2 -
    Math.max(0, expressions.happy - 0.65) * 0.85 -
    expressions.surprised * 0.6;
  const expression = clamp(0.12 + rawCalm * 0.86, 0.08, 0.97);

  // 6) Roll-aligned bilateral facial symmetry
  const cosR = Math.cos(-rollAngleRad);
  const sinR = Math.sin(-rollAngleRad);
  const aligned = pts.map((p) => {
    const dx = p.x - noseBase.x;
    const dy = p.y - noseBase.y;
    return { x: dx * cosR - dy * sinR, y: dx * sinR + dy * cosR };
  });
  const mirrorPairs: [number, number][] = [
    [0, 16], [1, 15], [2, 14], [3, 13], [4, 12], [5, 11], [6, 10], [7, 9],
    [17, 26], [18, 25], [19, 24], [20, 23], [21, 22],
    [36, 45], [37, 44], [38, 43], [39, 42], [40, 47], [41, 46],
    [31, 35], [48, 54], [49, 53], [50, 52], [59, 55], [58, 56],
  ];
  let symErr = 0;
  for (const [li, ri] of mirrorPairs) {
    symErr += Math.hypot(-aligned[li].x - aligned[ri].x, aligned[li].y - aligned[ri].y);
  }
  const symmetry = clamp(1 - (symErr / (mirrorPairs.length * eyeDist)) * 2.15, 0.15, 0.98);

  // Weighted trait distance to the 做题王 sketch target profile
  const items: { val: number; target: number; weight: number }[] = [
    { val: glasses, target: ZUOTIWANG_TARGET_PROFILE.glasses, weight: 2.2 },
    { val: forehead, target: ZUOTIWANG_TARGET_PROFILE.forehead, weight: 1.4 },
    { val: eyeNarrowness, target: ZUOTIWANG_TARGET_PROFILE.eyeNarrowness, weight: 1.3 },
    { val: faceShape, target: ZUOTIWANG_TARGET_PROFILE.faceShape, weight: 1.2 },
    { val: expression, target: ZUOTIWANG_TARGET_PROFILE.expression, weight: 1.1 },
    { val: symmetry, target: ZUOTIWANG_TARGET_PROFILE.symmetry, weight: 0.8 },
  ];

  let weightedSq = 0;
  let totalW = 0;
  for (const it of items) {
    const diff = it.val - it.target;
    weightedSq += it.weight * diff * diff;
    totalW += it.weight;
  }
  const traitSim = clamp(Math.exp(-Math.sqrt(weightedSq / totalW) / 0.62), 0.12, 0.996);

  // Procrustes 68-point geometric alignment against the sketch landmarks
  const geoSim = computeProcrustesSimilarity(landmarks, ZUOTIWANG_LANDMARKS_68);

  return clamp((0.72 * traitSim + 0.28 * geoSim) * 100, 12, 100);
}

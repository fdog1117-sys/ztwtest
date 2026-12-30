import * as faceapi from '@vladmandic/face-api';
import { ExpressionSummary, FaceMatchResult, Point2D, RectBox } from '../types';
import { scoreFaceAgainstZuotiwang } from './matcher';

let modelsPromise: Promise<void> | null = null;
let loaded = false;

export async function ensureModelsLoaded(): Promise<void> {
  if (loaded) return;
  if (!modelsPromise) {
    modelsPromise = (async () => {
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri('./models'),
        faceapi.nets.tinyFaceDetector.loadFromUri('./models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('./models'),
        faceapi.nets.faceExpressionNet.loadFromUri('./models'),
      ]);
      loaded = true;
    })().catch((err) => {
      modelsPromise = null;
      throw err;
    });
  }
  return modelsPromise;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法加载图片'));
    img.src = src;
  });
}

function normalizeExpressions(expr: faceapi.FaceExpressions): ExpressionSummary {
  return {
    neutral: expr.neutral ?? 0,
    happy: expr.happy ?? 0,
    sad: expr.sad ?? 0,
    angry: expr.angry ?? 0,
    fearful: expr.fearful ?? 0,
    disgusted: expr.disgusted ?? 0,
    surprised: expr.surprised ?? 0,
  };
}

export async function detectFacesInImage(
  source: HTMLImageElement | HTMLCanvasElement
): Promise<FaceMatchResult[]> {
  await ensureModelsLoaded();

  let detections = await faceapi
    .detectAllFaces(source, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
    .withFaceLandmarks()
    .withFaceExpressions();

  if (!detections || detections.length === 0) {
    detections = await faceapi
      .detectAllFaces(
        source,
        new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.25 })
      )
      .withFaceLandmarks()
      .withFaceExpressions();
  }

  if (!detections || detections.length === 0) {
    return [];
  }

  const imageWidth =
    source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const imageHeight =
    source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const sorted = [...detections].sort(
    (a, b) =>
      b.detection.box.width * b.detection.box.height -
      a.detection.box.width * a.detection.box.height
  );

  return sorted.map((det, idx) => {
    const rawBox = det.detection.box;
    const box: RectBox = {
      x: rawBox.x,
      y: rawBox.y,
      width: rawBox.width,
      height: rawBox.height,
    };
    const landmarks: Point2D[] = det.landmarks.positions.map((p) => ({ x: p.x, y: p.y }));
    const expressions = normalizeExpressions(det.expressions);
    const similarity = scoreFaceAgainstZuotiwang(source, landmarks, expressions);

    return {
      index: idx,
      box,
      landmarks,
      similarity,
      imageWidth,
      imageHeight,
    };
  });
}

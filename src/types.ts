export interface Point2D {
  x: number;
  y: number;
}

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExpressionSummary {
  neutral: number;
  happy: number;
  sad: number;
  angry: number;
  fearful: number;
  disgusted: number;
  surprised: number;
}

export interface FaceMatchResult {
  index: number;
  box: RectBox;
  landmarks: Point2D[];
  similarity: number; // 0..100
  imageWidth: number;
  imageHeight: number;
}

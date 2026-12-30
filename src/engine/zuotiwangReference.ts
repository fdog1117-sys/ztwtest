import { Point2D } from '../types';

export const ZUOTIWANG_IMAGE_URL = './zuotiwang.jpg';

/**
 * Canonical 68-point facial landmark template digitized from the 813×668 做题王 reference sketch:
 * - Elongated slender face tapering cleanly to chin
 * - Tall bare buzzcut forehead
 * - Prominent dark rectangular glasses
 * - Narrow horizontal eyes
 * - Calm neutral / subtle closed-mouth smile
 */
export const ZUOTIWANG_LANDMARKS_68: Point2D[] = [
  // Jawline (0..16)
  { x: 266, y: 268 },
  { x: 270, y: 300 },
  { x: 276, y: 332 },
  { x: 285, y: 364 },
  { x: 298, y: 396 },
  { x: 314, y: 426 },
  { x: 334, y: 454 },
  { x: 358, y: 482 },
  { x: 385, y: 502 },
  { x: 414, y: 482 },
  { x: 440, y: 454 },
  { x: 462, y: 426 },
  { x: 480, y: 396 },
  { x: 494, y: 364 },
  { x: 503, y: 332 },
  { x: 510, y: 300 },
  { x: 514, y: 268 },

  // Left eyebrow (17..21)
  { x: 268, y: 232 },
  { x: 290, y: 222 },
  { x: 312, y: 220 },
  { x: 334, y: 224 },
  { x: 354, y: 232 },

  // Right eyebrow (22..26)
  { x: 416, y: 232 },
  { x: 438, y: 224 },
  { x: 460, y: 220 },
  { x: 482, y: 222 },
  { x: 502, y: 232 },

  // Nose bridge (27..30)
  { x: 387, y: 262 },
  { x: 387, y: 290 },
  { x: 388, y: 318 },
  { x: 388, y: 344 },

  // Nose base (31..35)
  { x: 356, y: 352 },
  { x: 372, y: 358 },
  { x: 388, y: 362 },
  { x: 404, y: 358 },
  { x: 420, y: 352 },

  // Left eye (36..41) - narrow horizontal eye (EAR ≈ 0.21)
  { x: 294, y: 269 },
  { x: 311, y: 263 },
  { x: 329, y: 263 },
  { x: 346, y: 269 },
  { x: 329, y: 274 },
  { x: 311, y: 274 },

  // Right eye (42..47) - narrow horizontal eye (EAR ≈ 0.21)
  { x: 428, y: 269 },
  { x: 445, y: 263 },
  { x: 463, y: 263 },
  { x: 480, y: 269 },
  { x: 463, y: 274 },
  { x: 445, y: 274 },

  // Outer lip (48..59) - calm subtle closed smile
  { x: 335, y: 405 },
  { x: 354, y: 403 },
  { x: 372, y: 404 },
  { x: 386, y: 406 },
  { x: 400, y: 404 },
  { x: 418, y: 403 },
  { x: 436, y: 405 },
  { x: 418, y: 413 },
  { x: 400, y: 416 },
  { x: 386, y: 417 },
  { x: 372, y: 416 },
  { x: 354, y: 413 },

  // Inner lip (60..67) - closed mouth
  { x: 340, y: 407 },
  { x: 368, y: 409 },
  { x: 386, y: 410 },
  { x: 404, y: 409 },
  { x: 431, y: 407 },
  { x: 404, y: 410 },
  { x: 386, y: 411 },
  { x: 368, y: 410 },
];

export const ZUOTIWANG_TARGET_PROFILE = {
  glasses: 0.82,
  forehead: 0.78,
  eyeNarrowness: 0.82,
  faceShape: 0.82,
  expression: 0.84,
  symmetry: 0.86,
} as const;

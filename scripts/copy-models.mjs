import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'node_modules', '@vladmandic', 'face-api', 'model');
const destDir = path.join(rootDir, 'public', 'models');

const prefixes = [
  'ssd_mobilenetv1_model',
  'tiny_face_detector_model',
  'face_landmark_68_model',
  'face_expression_model',
];

if (!fs.existsSync(srcDir)) {
  console.error('Model source directory not found:', srcDir);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });

for (const file of fs.readdirSync(srcDir)) {
  if (prefixes.some((p) => file.startsWith(p))) {
    fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
    console.log('Copied:', file);
  }
}

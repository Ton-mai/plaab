// คัดลอก wasm ของ MediaPipe จาก node_modules มาไว้ใน public/
// เพื่อให้เว็บโหลดจากโดเมนตัวเอง ไม่ต้องพึ่ง CDN และเวอร์ชันตรงกับ package-lock เสมอ
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const to = join(root, 'public/mediapipe');
const files = [
  'vision_wasm_module_internal.js', // ใช้ใน Web Worker
  'vision_wasm_module_internal.wasm',
  'vision_wasm_internal.js', // ใช้ตอนถอยมารันบน main thread
  'vision_wasm_internal.wasm',
];

mkdirSync(to, { recursive: true });
for (const file of files) {
  const src = join(from, file);
  const dst = join(to, file);
  const fresh =
    existsSync(dst) &&
    statSync(dst).size === statSync(src).size &&
    statSync(dst).mtimeMs >= statSync(src).mtimeMs;
  if (!fresh) copyFileSync(src, dst);
}

for (const model of ['ssd_mobilenet_v2.tflite', 'pose_landmarker_lite.task']) {
  if (existsSync(join(root, 'public/models', model))) continue;
  console.error(`ไม่พบ public/models/${model} ดูวิธีโหลดใน README`);
  process.exit(1);
}

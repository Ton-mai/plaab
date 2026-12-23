import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig, type Plugin } from 'vite';
import { CONFIG } from './src/config.ts';

/** ใส่ CSP เฉพาะตอน build: เบราว์เซอร์จะไม่ยอมให้หน้าเว็บติดต่อโดเมนอื่น */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src 'self' blob:",
    ["connect-src 'self'", ...CONFIG.network.allowedOrigins].join(' '),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'plaab-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  };
}

/** ไฟล์ที่เครื่องส่วนใหญ่ไม่ใช้: เก็บเมื่อถูกเรียกจริงเท่านั้น */
const ON_DEMAND = [/^mediapipe\/vision_wasm_internal\./, /\.woff$/, /^icon-/];

/** สร้าง sw.js จากไฟล์ที่ build ได้จริง พร้อมแฮชของแต่ละไฟล์ */
function offline(): Plugin {
  let outDir = '';
  return {
    name: 'plaab-offline',
    apply: 'build',
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => join(entry.parentPath, entry.name).slice(outDir.length + 1).replaceAll('\\', '/'))
        .sort();
      const manifest = Object.fromEntries(
        files.map((path) => {
          const hash = createHash('sha256').update(readFileSync(join(outDir, path))).digest('base64');
          return [path, [`sha256-${hash}`, !ON_DEMAND.some((pattern) => pattern.test(path))]];
        }),
      );
      const source = readFileSync(resolve(import.meta.dirname, 'src/pwa/sw.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), source.replace('= __FILES__;', () => `= ${JSON.stringify(manifest)};`));
    },
  };
}

export default defineConfig(({ mode }) => ({
  // path สัมพัทธ์ จึงใช้ได้กับ GitHub Pages ทุกชื่อ repo โดยไม่ต้องแก้
  base: './',
  plugins: [contentSecurityPolicy(), offline(), ...(mode === 'phone' ? [basicSsl()] : [])],
  build: { target: ['chrome100', 'safari16.4'], chunkSizeWarningLimit: 800 },
  worker: { format: 'es' },
  server: { port: 5173 },
  preview: { port: 4173 },
}));
